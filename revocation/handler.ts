import { randomUUID } from 'node:crypto';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';

/**
 * Operator revocation. Invoked natively (IAM-restricted to operators), never through the public gateway.
 * It only orchestrates: billing ends the entitlement, then the access service disables the Cognito user.
 * It holds no Cognito or DynamoDB permissions of its own.
 * Existing access tokens last until they expire (up to the access token TTL), because access tokens are self-contained JWTs.
 */
export interface RevocationConfig { environment: string; issuer: string; billingFunction: string; accessFunction: string }
export interface RevocationRequest {
  schema_version: 1; operation: 'revokeUser'; environment: string; correlation_id?: string;
  identity: { issuer: string; subject: string }; input: { reason: string; operator: string };
}
export interface RevocationPorts {
  revokeEntitlement(payload: Record<string, unknown>): Promise<{ outcome?: string; payload?: { outcome_detail?: string } }>;
  disableUser(payload: Record<string, unknown>): Promise<{ outcome?: string }>;
}

const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

export async function revokeUser(config: RevocationConfig, request: RevocationRequest, ports: RevocationPorts) {
  if (request.operation !== 'revokeUser' || request.environment !== config.environment) throw new Error('invalid_revocation_request');
  if (request.identity?.issuer !== config.issuer || !identifier.test(request.identity.subject ?? '')) throw new Error('invalid_identity');
  if (!identifier.test(request.input?.operator ?? '') || typeof request.input.reason !== 'string' ||
      request.input.reason.length < 3 || request.input.reason.length > 200) throw new Error('invalid_reason_or_operator');
  const correlationId = request.correlation_id ?? randomUUID();
  const billing = await ports.revokeEntitlement({ schema_version: 1, operation: 'revokeEntitlement', environment: config.environment,
    correlation_id: correlationId, idempotency_key: correlationId, identity: request.identity,
    input: { reason: request.input.reason, operator: request.input.operator } });
  if (billing.outcome !== 'ok') return { outcome: 'billing_refused', billing_outcome: billing.outcome ?? 'unknown', correlation_id: correlationId };
  const access = await ports.disableUser({ schema_version: 1, operation: 'disableUser', environment: config.environment,
    correlation_id: correlationId, identity: request.identity, input: { reason: request.input.reason, operator: request.input.operator } });
  if (access.outcome === 'cognito_user_not_found') {
    return { outcome: 'cognito_user_not_found', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
  }
  if (access.outcome !== 'disabled') {
    return { outcome: 'access_refused', access_outcome: access.outcome ?? 'unknown', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
  }
  return { outcome: 'revoked', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
}

async function invokeAlias(lambda: LambdaClient, functionName: string, payload: Record<string, unknown>) {
  const invoked = await lambda.send(new InvokeCommand({ FunctionName: functionName, Qualifier: 'live', InvocationType: 'RequestResponse',
    Payload: new TextEncoder().encode(JSON.stringify(payload)) }));
  if (invoked.FunctionError) throw new Error('downstream_invocation_failed');
  return JSON.parse(new TextDecoder().decode(invoked.Payload ?? new Uint8Array())) as Record<string, unknown>;
}

/** Lambda entry point: wires the real AWS clients from configuration in the function environment. */
export async function handler(request: RevocationRequest) {
  const config: RevocationConfig = {
    environment: process.env.MCP_ENVIRONMENT ?? '', issuer: process.env.REVOCATION_ISSUER ?? '',
    billingFunction: process.env.REVOCATION_BILLING_FUNCTION ?? '', accessFunction: process.env.REVOCATION_ACCESS_FUNCTION ?? '',
  };
  const lambda = new LambdaClient({ region: process.env.AWS_REGION ?? '' });
  return revokeUser(config, request, {
    revokeEntitlement: payload => invokeAlias(lambda, config.billingFunction, payload),
    disableUser: payload => invokeAlias(lambda, config.accessFunction, payload),
  });
}
