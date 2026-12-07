import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateOperation } from '../../billing/contracts/validate.js';
import { validateResult } from '../../billing/contracts/results.js';
import { operation } from '../fixtures/contracts.js';

const revoke = { ...operation, operation: 'revokeEntitlement', input: { reason: 'Customer cancelled early', operator: 'ops_fixture' } };

test('revokeEntitlement accepts a bounded operator reason and identifier and rejects other input', () => {
  validateOperation(revoke, 'test');
  assert.throws(() => validateOperation({ ...revoke, input: { reason: 'no', operator: 'ops_fixture' } }, 'test'));
  assert.throws(() => validateOperation({ ...revoke, input: { reason: 'Customer cancelled early', operator: 'ops fixture' } }, 'test'));
  assert.throws(() => validateOperation({ ...revoke, input: { reason: 'Customer cancelled early', operator: 'ops_fixture', allowed: true } }, 'test'));
});

test('revokeEntitlement results are only the disabled outcome', () => {
  const ok = { schema_version: 1, correlation_id: 'corr_fixture', outcome: 'ok', retryable: false, message: 'Request completed.',
    payload: { allowed: false, outcome_detail: 'revoked' } };
  validateResult(ok, 'revokeEntitlement');
  validateResult({ ...ok, payload: { allowed: false, outcome_detail: 'already_disabled' } }, 'revokeEntitlement');
  assert.throws(() => validateResult({ ...ok, payload: { allowed: true, outcome_detail: 'revoked' } }, 'revokeEntitlement'));
  assert.throws(() => validateResult({ ...ok, payload: { allowed: false, outcome_detail: 'other' } }, 'revokeEntitlement'));
});
