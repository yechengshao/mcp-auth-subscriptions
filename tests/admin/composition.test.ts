import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LambdaClient } from '@aws-sdk/client-lambda';
import type { SSMClient } from '@aws-sdk/client-ssm';
import { createAdminHandler } from '../../admin/handler.js';
import type { RevocationRequest } from '../../admin/revoke-user.js';
import { Telemetry } from '../../observability/telemetry.js';

const account = '503098479806';
const region = 'ca-central-1';
const issuer = 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture';

function fixture(overrides: Record<string, string> = {}) {
  const parameters: Record<string, string> = {
    '/mcp/test/billing/alias-arn': `arn:aws:lambda:${region}:${account}:function:mcp-billing-test:live`,
    '/mcp/test/access/alias-arn': `arn:aws:lambda:${region}:${account}:function:mcp-access-test:live`,
    '/mcp/test/access/cognito-issuer': issuer,
    ...overrides,
  };
  const invocations: string[] = [];
  let entitlementActive = true;
  // Billing answers revoked once, then already_disabled, as the entitlement operation does.
  const billingReply = () => {
    const outcome_detail = entitlementActive ? 'revoked' : 'already_disabled';
    entitlementActive = false;
    return { schema_version: 1, outcome: 'ok', payload: { allowed: false, outcome_detail } };
  };
  const ssm = { send: async (command: { input: { Name: string } }) => ({ Parameter: { Value: parameters[command.input.Name] } }) };
  const lambda = {
    send: async (command: { input: { FunctionName: string; Payload: Uint8Array } }) => {
      const payload = JSON.parse(new TextDecoder().decode(command.input.Payload)) as { operation: string };
      invocations.push(`${payload.operation}@${command.input.FunctionName.split(':').at(-2)}`);
      const body = payload.operation === 'revokeEntitlement' ? billingReply() : { outcome: 'signed_out' };
      return { Payload: new TextEncoder().encode(JSON.stringify(body)) };
    },
  };
  const telemetryLines: string[] = [];
  const telemetry = new Telemetry({ service: 'admin', environment: 'test', release: 'admin-test' },
    { sink: line => { telemetryLines.push(line); } });
  const handle = createAdminHandler({ environment: 'test', region, accountId: account,
    lambda: lambda as unknown as LambdaClient, ssm: ssm as unknown as SSMClient, telemetry });
  return { handle, invocations, telemetryLines };
}

const request: RevocationRequest = { schema_version: 1, operation: 'revokeUser', environment: 'test', correlation_id: 'corr_redaction',
  identity: { issuer, subject: 'SUBJECT_SECRET' }, input: { reason: 'REASON_SECRET cancelled early', operator: 'OPERATOR_SECRET' } };

test('a revocation runs billing then access, and logs one transition without the reason, operator or subject', async () => {
  const { handle, invocations, telemetryLines } = fixture();
  const result = await handle(request);
  assert.equal(result.outcome, 'revoked');
  assert.deepEqual(invocations, ['revokeEntitlement@mcp-billing-test', 'signOutUser@mcp-access-test']);
  const output = telemetryLines.join('\n');
  for (const secret of ['REASON_SECRET', 'OPERATOR_SECRET', 'SUBJECT_SECRET']) assert.equal(output.includes(secret), false);
  assert.ok(output.includes('corr_redaction'));
  assert.equal(telemetryLines.filter(line => line.includes('user_revoked')).length, 1);
});

test('a repeated revocation still returns revoked, because billing answers already_disabled and sign-out is idempotent', async () => {
  const { handle, invocations } = fixture();
  assert.equal((await handle(request)).outcome, 'revoked');
  const again = await handle(request);
  assert.equal(again.outcome, 'revoked');
  assert.equal(again.billing_detail, 'already_disabled');
  assert.deepEqual(invocations, [
    'revokeEntitlement@mcp-billing-test', 'signOutUser@mcp-access-test',
    'revokeEntitlement@mcp-billing-test', 'signOutUser@mcp-access-test',
  ]);
});

test('a billing alias that names another function stops before any invoke', async () => {
  const wrong = fixture({ '/mcp/test/billing/alias-arn': `arn:aws:lambda:${region}:${account}:function:mcp-access-test:live` });
  await assert.rejects(wrong.handle(request), /invalid_alias_parameter/);
  assert.deepEqual(wrong.invocations, []);
});

test('a broken access alias parameter stops before billing is invoked, so no half revocation starts', async () => {
  const broken = fixture({ '/mcp/test/access/alias-arn': 'not-an-alias' });
  await assert.rejects(broken.handle(request), /invalid_alias_parameter/);
  assert.deepEqual(broken.invocations, []);
});

test('the issuer comes from the access parameter: another issuer is refused, and a malformed published value stops before any invoke', async () => {
  const other = fixture();
  await assert.rejects(other.handle({ ...request, identity: { ...request.identity,
    issuer: 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_other' } }), /invalid_identity/);
  assert.deepEqual(other.invocations, []);
  const malformed = fixture({ '/mcp/test/access/cognito-issuer': 'not-an-issuer' });
  await assert.rejects(malformed.handle(request), /invalid_issuer_parameter/);
  assert.deepEqual(malformed.invocations, []);
});

test('a correlation ID outside the contract pattern is refused before any downstream call', async () => {
  const { handle, invocations } = fixture();
  await assert.rejects(handle({ ...request, correlation_id: 'bad id with spaces' }), /invalid_correlation_id/);
  assert.deepEqual(invocations, []);
});
