import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Telemetry } from '../../observability/telemetry.js';
import { signOutUser, isNativeOperationEvent, runNativeOperation, type SignOutUserRequest, type NativeConfig } from '../../access/native-operations.js';
import { cognitoAdmin, userPoolFromIssuer, type CognitoAdmin } from '../../access/cognito-admin.js';

const issuer = 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture';
const config: NativeConfig = { environment: 'test', issuer };
const telemetry = new Telemetry({ service: 'access', environment: 'test', release: 'native-fixture' }, { sink: () => undefined });
const request: SignOutUserRequest = { schema_version: 1, operation: 'signOutUser', environment: 'test', correlation_id: 'corr_fixture',
  identity: { issuer, subject: 'owner_fixture' }, input: { reason: 'Customer cancelled early', operator: 'ops_fixture' } };

function cognito(calls: string[], overrides: Partial<CognitoAdmin> = {}): CognitoAdmin {
  return {
    async findUsernames() { calls.push('find'); return ['Google_fixture']; },
    async signOut(username) { calls.push(`signout:${username}`); },
    ...overrides,
  };
}

test('signOutUser ends the one matching Cognito user\'s sessions and makes no other change', async () => {
  const calls: string[] = [];
  const result = await signOutUser(config, request, cognito(calls), telemetry);
  assert.deepEqual(result, { outcome: 'signed_out', correlation_id: 'corr_fixture' });
  assert.deepEqual(calls, ['find', 'signout:Google_fixture']);
});

test('a missing or ambiguous Cognito user is reported and no session is ended', async () => {
  for (const usernames of [[], ['a', 'b']]) {
    const calls: string[] = [];
    const result = await signOutUser(config, request, cognito(calls, { async findUsernames() { return usernames; } }), telemetry);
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
  for (const value of refused) await assert.rejects(signOutUser(config, value as SignOutUserRequest, cognito(calls), telemetry));
  assert.deepEqual(calls, []);
});

test('an event is native only when it carries an operation and no HTTP shape', () => {
  assert.equal(isNativeOperationEvent(request), true);
  assert.equal(isNativeOperationEvent({ httpMethod: 'POST', path: '/logout', operation: 'signOutUser' }), false);
  assert.equal(isNativeOperationEvent({ httpMethod: 'GET', path: '/onboarding' }), false);
  assert.equal(isNativeOperationEvent([request]), false);
  assert.equal(isNativeOperationEvent(null), false);
});

test('only signOutUser is dispatched natively; any other operation name, including the retired disableUser, is refused', async () => {
  for (const operation of ['disableUser', 'revokeSubject']) {
    await assert.rejects(runNativeOperation({ ...request, operation }, config, cognito([]), telemetry), /unsupported_operation/);
  }
  const result = await runNativeOperation(request, config, cognito([]), telemetry);
  assert.equal(result.outcome, 'signed_out');
});

test('the access service has no path that disables a Cognito user', () => {
  assert.equal('disable' in cognitoAdmin(issuer, telemetry), false);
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
