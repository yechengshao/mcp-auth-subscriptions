import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revokeUser, type RevocationConfig, type RevocationRequest, type RevocationPorts } from '../../admin/revoke-user.js';

const config: RevocationConfig = { environment: 'test', issuer: 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture' };
const request: RevocationRequest = { schema_version: 1, operation: 'revokeUser', environment: 'test', correlation_id: 'corr_fixture',
  identity: { issuer: config.issuer, subject: 'owner_fixture' }, input: { reason: 'Customer cancelled early', operator: 'ops_fixture' } };

function ports(overrides: Partial<RevocationPorts> = {}, calls: string[] = []): RevocationPorts {
  return {
    async revokeEntitlement(payload) { calls.push(`billing:${String((payload as { operation: string }).operation)}`);
      return { outcome: 'ok', payload: { outcome_detail: 'revoked' } }; },
    async signOutUser(payload) { calls.push(`access:${String((payload as { operation: string }).operation)}`); return { outcome: 'signed_out' }; },
    ...overrides,
  };
}

test('a revocation ends the billing entitlement, then signs the user out of Cognito', async () => {
  const calls: string[] = [];
  const result = await revokeUser(config, request, ports({}, calls));
  assert.deepEqual(result, { outcome: 'revoked', billing_detail: 'revoked', correlation_id: 'corr_fixture' });
  assert.deepEqual(calls, ['billing:revokeEntitlement', 'access:signOutUser']);
});

test('the same correlation id, identity and reason reach both services', async () => {
  const seen: Record<string, unknown>[] = [];
  await revokeUser(config, request, ports({
    async revokeEntitlement(payload) { seen.push(payload); return { outcome: 'ok', payload: { outcome_detail: 'revoked' } }; },
    async signOutUser(payload) { seen.push(payload); return { outcome: 'signed_out' }; },
  }));
  assert.equal(seen.length, 2);
  for (const payload of seen) {
    assert.equal(payload.correlation_id, 'corr_fixture');
    assert.deepEqual(payload.identity, request.identity);
    assert.deepEqual(payload.input, request.input);
  }
});

test('a billing refusal is reported, and access is not called', async () => {
  const calls: string[] = [];
  const result = await revokeUser(config, request, ports({
    async revokeEntitlement() { calls.push('billing'); return { outcome: 'denied' }; },
    async signOutUser() { calls.push('access'); return { outcome: 'signed_out' }; },
  }));
  assert.deepEqual(result, { outcome: 'billing_refused', billing_outcome: 'denied', correlation_id: 'corr_fixture' });
  assert.deepEqual(calls, ['billing']);
});

test('a missing or ambiguous Cognito user, reported by access, is not guessed; billing still stands', async () => {
  const result = await revokeUser(config, request, ports({ async signOutUser() { return { outcome: 'cognito_user_not_found' }; } }));
  assert.deepEqual(result, { outcome: 'cognito_user_not_found', billing_detail: 'revoked', correlation_id: 'corr_fixture' });
});

test('an access refusal after billing succeeded is reported, so the operator can rerun the whole revocation', async () => {
  const result = await revokeUser(config, request, ports({ async signOutUser() { return { outcome: 'invalid_native_request' }; } }));
  assert.deepEqual(result, { outcome: 'access_refused', access_outcome: 'invalid_native_request', billing_detail: 'revoked', correlation_id: 'corr_fixture' });
});

test('a repeated revocation reports revoked, with billing detail already_disabled', async () => {
  const result = await revokeUser(config, request, ports({
    async revokeEntitlement() { return { outcome: 'ok', payload: { outcome_detail: 'already_disabled' } }; },
  }));
  assert.deepEqual(result, { outcome: 'revoked', billing_detail: 'already_disabled', correlation_id: 'corr_fixture' });
});

test('requests for another environment, issuer, malformed subject, short reason or bad correlation id are refused before any call', async () => {
  const calls: string[] = [];
  const refused = [
    { ...request, environment: 'prod' },
    { ...request, identity: { issuer: 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_other', subject: 'owner_fixture' } },
    { ...request, identity: { issuer: config.issuer, subject: 'owner"fixture' } },
    { ...request, input: { reason: 'no', operator: 'ops_fixture' } },
    { ...request, input: { reason: 'Customer cancelled early', operator: 'ops fixture' } },
    { ...request, correlation_id: 'bad id with spaces' },
  ];
  for (const value of refused) await assert.rejects(revokeUser(config, value, ports({}, calls)));
  assert.deepEqual(calls, []);
});
