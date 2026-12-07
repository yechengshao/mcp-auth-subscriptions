import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revokeUser, type RevocationConfig, type RevocationRequest, type RevocationPorts } from '../../revocation/handler.js';

const config: RevocationConfig = { environment: 'test', issuer: 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture',
  userPoolId: 'ca-central-1_fixture', billingFunction: 'mcp-billing-test' };
const request: RevocationRequest = { schema_version: 1, operation: 'revokeUser', environment: 'test', correlation_id: 'corr_fixture',
  identity: { issuer: config.issuer, subject: 'owner_fixture' }, input: { reason: 'Customer cancelled early', operator: 'ops_fixture' } };

function ports(overrides: Partial<RevocationPorts> = {}, calls: string[] = []): RevocationPorts {
  return {
    async revokeEntitlement(payload) { calls.push(`billing:${String((payload as { operation: string }).operation)}`);
      return { outcome: 'ok', payload: { outcome_detail: 'revoked' } }; },
    async findUsernames() { calls.push('find'); return ['Google_fixture']; },
    async disable(username) { calls.push(`disable:${username}`); },
    async signOut(username) { calls.push(`signout:${username}`); },
    ...overrides,
  };
}

test('a revocation ends the billing entitlement first, then disables and signs out the Cognito user', async () => {
  const calls: string[] = [];
  const result = await revokeUser(config, request, ports({}, calls));
  assert.deepEqual(result, { outcome: 'revoked', billing_detail: 'revoked', correlation_id: 'corr_fixture' });
  assert.deepEqual(calls, ['billing:revokeEntitlement', 'find', 'disable:Google_fixture', 'signout:Google_fixture']);
});

test('a billing refusal leaves Cognito untouched', async () => {
  const calls: string[] = [];
  const result = await revokeUser(config, request, ports({ async revokeEntitlement() { return { outcome: 'denied' }; } }, calls));
  assert.equal(result.outcome, 'billing_refused');
  assert.deepEqual(calls, []);
});

test('a missing or ambiguous Cognito user is reported, not guessed', async () => {
  const result = await revokeUser(config, request, ports({ async findUsernames() { return []; } }));
  assert.equal(result.outcome, 'cognito_user_not_found');
  const ambiguous = await revokeUser(config, request, ports({ async findUsernames() { return ['a', 'b']; } }));
  assert.equal(ambiguous.outcome, 'cognito_user_not_found');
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
