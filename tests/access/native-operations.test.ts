import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Telemetry } from '../../observability/telemetry.js';
import { disableUser, isNativeOperationEvent, runNativeOperation, type DisableUserRequest, type NativeConfig } from '../../access/native-operations.js';
import { cognitoAdmin, userPoolFromIssuer, type CognitoAdmin } from '../../access/cognito-admin.js';

const issuer = 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture';
const config: NativeConfig = { environment: 'test', issuer };
const telemetry = new Telemetry({ service: 'access', environment: 'test', release: 'native-fixture' }, { sink: () => undefined });
const request: DisableUserRequest = { schema_version: 1, operation: 'disableUser', environment: 'test', correlation_id: 'corr_fixture',
  identity: { issuer, subject: 'owner_fixture' }, input: { reason: 'Customer cancelled early', operator: 'ops_fixture' } };

function cognito(calls: string[], overrides: Partial<CognitoAdmin> = {}): CognitoAdmin {
  return {
    async findUsernames() { calls.push('find'); return ['Google_fixture']; },
    async disable(username) { calls.push(`disable:${username}`); },
    async signOut(username) { calls.push(`signout:${username}`); },
    ...overrides,
  };
}

test('disableUser disables the one matching Cognito user and ends their sessions', async () => {
  const calls: string[] = [];
  const result = await disableUser(config, request, cognito(calls), telemetry);
  assert.deepEqual(result, { outcome: 'disabled', correlation_id: 'corr_fixture' });
  assert.deepEqual(calls, ['find', 'disable:Google_fixture', 'signout:Google_fixture']);
});

test('a missing or ambiguous Cognito user is reported and nothing is disabled', async () => {
  for (const usernames of [[], ['a', 'b']]) {
    const calls: string[] = [];
    const result = await disableUser(config, request, cognito(calls, { async findUsernames() { return usernames; } }), telemetry);
    assert.deepEqual(result, { outcome: 'cognito_user_not_found', correlation_id: 'corr_fixture' });
    assert.deepEqual(calls, []);
  }
});

test('requests for another environment or issuer, a malformed subject or a short reason are refused before any Cognito call', async () => {
  const calls: string[] = [];
  const refused: unknown[] = [
    { ...request, environment: 'prod' },
    { ...request, identity: { issuer: 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_other', subject: 'owner_fixture' } },
    { ...request, identity: { issuer, subject: 'owner"fixture' } },
    { ...request, input: { reason: 'no', operator: 'ops_fixture' } },
    { ...request, correlation_id: 'not valid' },
    { ...request, operation: 'revokeUser' },
  ];
  for (const value of refused) await assert.rejects(disableUser(config, value as DisableUserRequest, cognito(calls), telemetry));
  assert.deepEqual(calls, []);
});

test('an event is native only when it carries an operation and no HTTP shape', () => {
  assert.equal(isNativeOperationEvent(request), true);
  assert.equal(isNativeOperationEvent({ httpMethod: 'POST', path: '/logout', operation: 'disableUser' }), false);
  assert.equal(isNativeOperationEvent({ httpMethod: 'GET', path: '/onboarding' }), false);
  assert.equal(isNativeOperationEvent([request]), false);
  assert.equal(isNativeOperationEvent(null), false);
});

test('only disableUser is dispatched natively; any other operation name is refused', async () => {
  await assert.rejects(runNativeOperation({ ...request, operation: 'revokeSubject' }, config, cognito([]), telemetry), /unsupported_operation/);
  const result = await runNativeOperation(request, config, cognito([]), telemetry);
  assert.equal(result.outcome, 'disabled');
});

test('the user pool and region come from the validated Cognito issuer', () => {
  assert.deepEqual(userPoolFromIssuer(issuer), { region: 'ca-central-1', userPoolId: 'ca-central-1_fixture' });
  assert.throws(() => userPoolFromIssuer('https://example.com/ca-central-1_fixture'), /invalid_cognito_issuer/);
  assert.throws(() => userPoolFromIssuer(`${issuer}/extra`), /invalid_cognito_issuer/);
});

test('a malformed issuer does not fail construction, so only native operations can fail on it', async () => {
  const admin = cognitoAdmin('https://example.com/not-a-pool', telemetry);
  await assert.rejects(admin.findUsernames('owner_fixture'), /invalid_cognito_issuer/);
});
