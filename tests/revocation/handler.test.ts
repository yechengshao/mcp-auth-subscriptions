import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revokeUser, type RevocationConfig, type RevocationRequest, type RevocationPorts } from '../../revocation/handler.js';

const config: RevocationConfig = { environment: 'test', issuer: 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture',
  billingFunction: 'mcp-billing-test', accessFunction: 'mcp-access-test' };
const request: RevocationRequest = { schema_version: 1, operation: 'revokeUser', environment: 'test', correlation_id: 'corr_fixture',
  identity: { issuer: config.issuer, subject: 'owner_fixture' }, input: { reason: 'Customer cancelled early', operator: 'ops_fixture' } };

function ports(overrides: Partial<RevocationPorts> = {}, calls: string[] = []): RevocationPorts {
  return {
    async revokeEntitlement(payload) { calls.push(`billing:${String((payload as { operation: string }).operation)}`);
      return { outcome: 'ok', payload: { outcome_detail: 'revoked' } }; },
    async disableUser(payload) { calls.push(`access:${String((payload as { operation: string }).operation)}`); return { outcome: 'disabled' }; },
    ...overrides,
  };
}

test('a revocation ends the billing entitlement first, then asks the access service to disable the user', async () => {
  const calls: string[] = [];
  const result = await revokeUser(config, request, ports({}, calls));
  assert.deepEqual(result, { outcome: 'revoked', billing_detail: 'revoked', correlation_id: 'corr_fixture' });
  assert.deepEqual(calls, ['billing:revokeEntitlement', 'access:disableUser']);
});

test('the same correlation id and reason reach both services', async () => {
  const seen: Record<string, unknown>[] = [];
  await revokeUser(config, request, ports({
    async revokeEntitlement(payload) { seen.push(payload); return { outcome: 'ok', payload: { outcome_detail: 'revoked' } }; },
    async disableUser(payload) { seen.push(payload); return { outcome: 'disabled' }; },
  }));
  assert.equal(seen.length, 2);
  for (const payload of seen) {
    assert.equal(payload.correlation_id, 'corr_fixture');
    assert.deepEqual(payload.identity, request.identity);
    assert.deepEqual(payload.input, request.input);
  }
});

test('a billing refusal leaves the access service untouched', async () => {
  const calls: string[] = [];
  const result = await revokeUser(config, request, ports({ async revokeEntitlement() { return { outcome: 'denied' }; } }, calls));
  assert.equal(result.outcome, 'billing_refused');
  assert.deepEqual(calls, []);
});

test('a missing or ambiguous Cognito user, reported by the access service, is not guessed', async () => {
  const result = await revokeUser(config, request, ports({ async disableUser() { return { outcome: 'cognito_user_not_found' }; } }));
  assert.equal(result.outcome, 'cognito_user_not_found');
});

test('an access refusal after billing succeeded is reported, so the operator can retry the whole revocation', async () => {
  const result = await revokeUser(config, request, ports({ async disableUser() { return { outcome: 'invalid_native_request' }; } }));
  assert.deepEqual(result, { outcome: 'access_refused', access_outcome: 'invalid_native_request', billing_detail: 'revoked', correlation_id: 'corr_fixture' });
});

test('requests for another environment, issuer, malformed subject or short reason are refused before any call', async () => {
  const calls: string[] = [];
  const refused = [
    { ...request, environment: 'prod' },
    { ...request, identity: { issuer: 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_other', subject: 'owner_fixture' } },
    { ...request, identity: { issuer: config.issuer, subject: 'owner"fixture' } },
    { ...request, input: { reason: 'no', operator: 'ops_fixture' } },
    { ...request, input: { reason: 'Customer cancelled early', operator: 'ops fixture' } },
  ];
  for (const value of refused) await assert.rejects(revokeUser(config, value, ports({}, calls)));
  assert.deepEqual(calls, []);
});
