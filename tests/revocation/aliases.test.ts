import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aliasTargetsLoader, expectedAlias, resolveAlias, type AliasSource } from '../../revocation/handler.js';

const region = 'ca-central-1';
const accountId = '503098479806';
const billing = `arn:aws:lambda:${region}:${accountId}:function:mcp-billing-test:live`;
const access = `arn:aws:lambda:${region}:${accountId}:function:mcp-access-test:live`;

function source(values: Record<string, string | undefined>, reads: string[] = []): AliasSource {
  return { async read(name) { reads.push(name); return values[name]; } };
}

test('the expected alias is the live alias of this environment\'s own function in this account and region', () => {
  assert.equal(expectedAlias('billing', 'test', region, accountId), billing);
  assert.equal(expectedAlias('access', 'test', region, accountId), access);
});

test('an alias that names another function, account, region, environment or version is refused', async () => {
  const wrong = [
    `arn:aws:lambda:${region}:${accountId}:function:mcp-billing-prod:live`,
    `arn:aws:lambda:${region}:111111111111:function:mcp-billing-test:live`,
    `arn:aws:lambda:us-east-1:${accountId}:function:mcp-billing-test:live`,
    `arn:aws:lambda:${region}:${accountId}:function:mcp-billing-test`,
    `arn:aws:lambda:${region}:${accountId}:function:mcp-billing-test:2`,
    `arn:aws:lambda:${region}:${accountId}:function:mcp-access-test:live`,
    '',
  ];
  for (const value of wrong) {
    await assert.rejects(resolveAlias(source({ '/mcp/test/billing/alias-arn': value }), 'billing', 'test', region, accountId), /invalid_alias_parameter/);
  }
});

test('a missing parameter is refused, not guessed', async () => {
  await assert.rejects(resolveAlias(source({}), 'access', 'test', region, accountId), /invalid_alias_parameter/);
});

test('the published parameter names follow the environment path', async () => {
  const reads: string[] = [];
  const load = aliasTargetsLoader('test', region, accountId, source({ '/mcp/test/billing/alias-arn': billing, '/mcp/test/access/alias-arn': access }, reads));
  assert.deepEqual(await load(), { billing, access });
  assert.deepEqual(reads.sort(), ['/mcp/test/access/alias-arn', '/mcp/test/billing/alias-arn']);
});

test('a malformed environment, region or account is refused before any read', async () => {
  const reads: string[] = [];
  const bad: Array<[string, string, string]> = [['staging', region, accountId], ['test', 'ca central', accountId], ['test', region, '12345']];
  for (const [environment, regionValue, account] of bad) {
    await assert.rejects(resolveAlias(source({}, reads), 'billing', environment, regionValue, account), /invalid_alias_context/);
  }
  assert.deepEqual(reads, []);
});
