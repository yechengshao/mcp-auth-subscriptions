import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRevokeOptions, revokeAccess } from '../../scripts/revoke_access.js';

const argv = ['--issuer', 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture', '--subject', 'owner_fixture',
  '--user-pool-id', 'ca-central-1_fixture', '--region', 'ca-central-1', '--reason', 'Customer cancelled early', '--operator', 'ops_fixture'];

test('operator options are required, pinned to the user pool issuer, and bounded', () => {
  const parsed = parseRevokeOptions(argv);
  assert.equal(parsed.confirm, false);
  assert.equal(parsed.billingFunction, 'mcp-billing-test');
  assert.throws(() => parseRevokeOptions(argv.slice(0, -2)), /missing_operator/);
  assert.throws(() => parseRevokeOptions(argv.map(value => value === 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_fixture' ? 'https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_other' : value)), /issuer_pool_mismatch/);
  assert.throws(() => parseRevokeOptions(argv.map(value => value === 'owner_fixture' ? 'owner"fixture' : value)), /invalid_subject/);
  assert.throws(() => parseRevokeOptions([...argv, '--confirm']), /usage/);
});

test('a dry run prints the plan and never calls AWS', async () => {
  const clients = { lambda: { send: async () => { throw new Error('must not call'); } }, cognito: { send: async () => { throw new Error('must not call'); } } };
  const result = await revokeAccess(parseRevokeOptions(argv), clients as never);
  assert.equal(result.mode, 'dry_run');
  const plan = (result as { plan: { cognito: { actions: string[] } } }).plan;
  assert.deepEqual(plan.cognito.actions, ['AdminDisableUser', 'AdminUserGlobalSignOut']);
});

test('confirmed revocation ends the subscription first, then disables and signs out the Cognito user', async () => {
  const calls: string[] = [];
  const clients = {
    lambda: { send: async (command: { input: { Payload: Uint8Array; FunctionName: string } }) => {
      calls.push(`lambda:${command.input.FunctionName}`);
      const request = JSON.parse(new TextDecoder().decode(command.input.Payload));
      assert.equal(request.operation, 'revokeEntitlement');
      assert.deepEqual(request.input, { reason: 'Customer cancelled early', operator: 'ops_fixture' });
      return { Payload: new TextEncoder().encode(JSON.stringify({ outcome: 'ok', payload: { outcome_detail: 'revoked' } })) };
    } },
    cognito: { send: async (command: { constructor: { name: string }; input: { Username?: string; Filter?: string } }) => {
      calls.push(command.constructor.name);
      if (command.constructor.name === 'ListUsersCommand') return { Users: [{ Username: 'Google_fixture' }] };
      assert.equal(command.input.Username, 'Google_fixture');
      return {};
    } },
  };
  const result = await revokeAccess({ ...parseRevokeOptions(argv), confirm: true }, clients as never);
  assert.equal(result.mode, 'revoked');
  assert.deepEqual(calls, ['lambda:mcp-billing-test', 'ListUsersCommand', 'AdminDisableUserCommand', 'AdminUserGlobalSignOutCommand']);
});

test('a billing refusal stops before any Cognito change', async () => {
  const calls: string[] = [];
  const clients = {
    lambda: { send: async () => ({ Payload: new TextEncoder().encode(JSON.stringify({ outcome: 'denied' })) }) },
    cognito: { send: async (command: { constructor: { name: string } }) => { calls.push(command.constructor.name); return {}; } },
  };
  await assert.rejects(revokeAccess({ ...parseRevokeOptions(argv), confirm: true }, clients as never), /billing_revocation_failed:denied/);
  assert.deepEqual(calls, []);
});
