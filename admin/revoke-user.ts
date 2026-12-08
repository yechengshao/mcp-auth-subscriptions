import { randomUUID } from 'node:crypto';

/**
 * Revocation use case: the decision and its order. It depends only on the ports below, so it runs without AWS.
 * Billing ends the entitlement first; access then signs the user out of Cognito, only after billing answers ok.
 * The Cognito user stays enabled, so the subscriber can sign in again and buy a new plan (operator policy, 2026-12-08).
 * Access refuses refresh and token issuance once the entitlement is not allowed.
 * Access tokens already issued last until they expire, because access tokens are self-contained JWTs.
 */
export interface RevocationConfig { environment: string; issuer: string }
export interface RevocationRequest {
  schema_version: 1; operation: 'revokeUser'; environment: string; correlation_id?: string;
  identity: { issuer: string; subject: string }; input: { reason: string; operator: string };
}
export interface RevocationPorts {
  revokeEntitlement(payload: Record<string, unknown>): Promise<{ outcome?: string; payload?: { outcome_detail?: string } }>;
  signOutUser(payload: Record<string, unknown>): Promise<{ outcome?: string }>;
}

const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const correlationPattern = /^[A-Za-z0-9_-]{1,64}$/;

export async function revokeUser(config: RevocationConfig, request: RevocationRequest, ports: RevocationPorts) {
  if (request.operation !== 'revokeUser' || request.environment !== config.environment) throw new Error('invalid_revocation_request');
  if (request.identity?.issuer !== config.issuer || !identifier.test(request.identity.subject ?? '')) throw new Error('invalid_identity');
  if (!identifier.test(request.input?.operator ?? '') || typeof request.input.reason !== 'string' ||
      request.input.reason.length < 3 || request.input.reason.length > 200) throw new Error('invalid_reason_or_operator');
  if (request.correlation_id !== undefined && (typeof request.correlation_id !== 'string' || !correlationPattern.test(request.correlation_id))) {
    throw new Error('invalid_correlation_id');
  }
  const correlationId = request.correlation_id ?? randomUUID();
  const billing = await ports.revokeEntitlement({ schema_version: 1, operation: 'revokeEntitlement', environment: config.environment,
    correlation_id: correlationId, idempotency_key: correlationId, identity: request.identity,
    input: { reason: request.input.reason, operator: request.input.operator } });
  if (billing.outcome !== 'ok') return { outcome: 'billing_refused', billing_outcome: billing.outcome ?? 'unknown', correlation_id: correlationId };
  const access = await ports.signOutUser({ schema_version: 1, operation: 'signOutUser', environment: config.environment,
    correlation_id: correlationId, identity: request.identity, input: { reason: request.input.reason, operator: request.input.operator } });
  if (access.outcome === 'cognito_user_not_found') {
    return { outcome: 'cognito_user_not_found', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
  }
  if (access.outcome !== 'signed_out') {
    return { outcome: 'access_refused', access_outcome: access.outcome ?? 'unknown', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
  }
  return { outcome: 'revoked', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
}
