import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BillingService } from '../../billing/service.js';
import { Telemetry } from '../../observability/telemetry.js';
import { catalog as catalogFixture, entitlement, environment, identity, now } from '../fixtures/contracts.js';
import { budgets, FakeQueue, FakeStripe, handlerConfig, MemoryBillingRepository, stripeAccount } from '../fixtures/billing_memory.js';

function setup() {
  const telemetry = new Telemetry({ service: 'billing', environment: 'test', release: 'revoke_fixture' } as never,
    { sink: () => undefined, now: () => now * 1000 });
  const repo = new MemoryBillingRepository(environment);
  const readCatalog = async () => ({ catalog: catalogFixture, ssm_version: 1 }) as never;
  const service = new BillingService(repo, new FakeStripe(), new FakeQueue(), readCatalog, stripeAccount, handlerConfig.supportEmail, budgets, telemetry, () => now);
  return { repo, service };
}

const revoke = { schema_version: 1, operation: 'revokeEntitlement', environment, correlation_id: 'corr_fixture', idempotency_key: 'corr_fixture',
  identity, input: { reason: 'Customer cancelled early', operator: 'ops_fixture' } };

test('operator revocation turns the entitlement off, revokes the paid term, records history, and does nothing on repeat', async () => {
  const { repo, service } = setup();
  await repo.commit([
    { row: { ...entitlement } },
    { row: { PK: repo.key(identity, 'SUB#subscription_fixture').PK, SK: 'SUB#subscription_fixture', entity_type: 'subscription', schema_version: 1,
      revision: 1, environment, identity, subscription_id: 'subscription_fixture', order_id: 'order_fixture', term_id: 'order_fixture',
      snapshot: { plan_id: 'basic' }, state: 'paid', revoked: false, paid_through: entitlement.valid_until } },
  ]);

  const first = await service.revokeEntitlement(revoke as never);
  assert.equal(first.outcome, 'ok');
  assert.deepEqual(first.payload, { allowed: false, outcome_detail: 'revoked' });

  const row = await repo.get(repo.key(identity, 'ENTITLEMENT'));
  assert.equal(row?.allowed, false);
  assert.equal(row?.revision, 2);
  const subscription = await repo.get(repo.key(identity, 'SUB#subscription_fixture'));
  assert.equal(subscription?.revoked, true);
  assert.equal(subscription?.state, 'revoked');
  assert.equal(subscription?.revision, 2);
  const history = await repo.get(repo.key(identity, 'HISTORY#0000000000000002'));
  assert.equal(history?.allowed, false);
  assert.equal(history?.decision_revision, 2);

  const repeat = await service.revokeEntitlement({ ...revoke, correlation_id: 'corr_repeat' } as never);
  assert.deepEqual(repeat.payload, { allowed: false, outcome_detail: 'already_disabled' });
  assert.equal((await repo.get(repo.key(identity, 'ENTITLEMENT')))?.revision, 2);
});
