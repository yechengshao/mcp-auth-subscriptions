import { randomUUID } from 'node:crypto';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { createTtlCache } from '../contracts/ttl-cache.js';
import { configFromEnvironment } from '../observability/config.js';
import { Telemetry } from '../observability/telemetry.js';

/**
 * Admin service: operator actions. Invoked natively (IAM-restricted to operators), never through the public gateway.
 * It only orchestrates: billing ends the entitlement, then the access service disables the Cognito user.
 * It holds no Cognito or DynamoDB permissions of its own, and it never logs the operator's free-text reason.
 * Existing access tokens last until they expire (up to the access token TTL), because access tokens are self-contained JWTs.
 */
export interface RevocationConfig { environment: string; issuer: string }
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

export type Service = 'billing' | 'access';
export interface AliasTargets { billing: string; access: string }
export interface AliasSource { read(parameterName: string): Promise<string | undefined> }

const environmentPattern = /^(development|test|production)$/;
const regionPattern = /^[a-z]{2}(-[a-z]+)+-\d$/;
const accountPattern = /^[0-9]{12}$/;
const aliasCacheMilliseconds = 300_000;

/** The only alias a service may publish: its own function, in this account and region, on the live alias. */
export function expectedAlias(service: Service, environment: string, region: string, accountId: string): string {
  if (!environmentPattern.test(environment) || !regionPattern.test(region) || !accountPattern.test(accountId)) {
    throw new Error('invalid_alias_context');
  }
  return `arn:aws:lambda:${region}:${accountId}:function:mcp-${service}-${environment}:live`;
}

/** Reads the alias that the owning runtime stack publishes and fails closed unless it is exactly the expected alias. */
export async function resolveAlias(source: AliasSource, service: Service, environment: string, region: string, accountId: string): Promise<string> {
  const expected = expectedAlias(service, environment, region, accountId);
  const value = await source.read(`/mcp/${environment}/${service}/alias-arn`);
  if (value !== expected) throw new Error('invalid_alias_parameter');
  return value;
}

export function aliasTargetsLoader(environment: string, region: string, accountId: string, source: AliasSource): () => Promise<AliasTargets> {
  return createTtlCache(async () => ({
    billing: await resolveAlias(source, 'billing', environment, region, accountId),
    access: await resolveAlias(source, 'access', environment, region, accountId),
  }), { ttlMs: aliasCacheMilliseconds });
}

async function invokeAlias(lambda: LambdaClient, aliasArn: string, payload: Record<string, unknown>) {
  const invoked = await lambda.send(new InvokeCommand({ FunctionName: aliasArn, InvocationType: 'RequestResponse',
    Payload: new TextEncoder().encode(JSON.stringify(payload)) }));
  if (invoked.FunctionError) throw new Error('downstream_invocation_failed');
  return JSON.parse(new TextDecoder().decode(invoked.Payload ?? new Uint8Array())) as Record<string, unknown>;
}

let loader: (() => Promise<AliasTargets>) | undefined;
let telemetry: Telemetry | undefined;

/** Lambda entry point: wires the real AWS clients from configuration in the function environment. */
export async function handler(request: RevocationRequest) {
  const environment = process.env.MCP_ENVIRONMENT ?? '';
  const region = process.env.AWS_REGION ?? '';
  const config: RevocationConfig = { environment, issuer: process.env.ADMIN_ISSUER ?? '' };
  telemetry ??= new Telemetry(configFromEnvironment('admin', process.env));
  const observed = telemetry;
  const lambda = new LambdaClient({ region });
  const ssm = new SSMClient({ region, maxAttempts: 2 });
  loader ??= aliasTargetsLoader(environment, region, process.env.ADMIN_ACCOUNT_ID ?? '', {
    read: name => observed.dependency('ssm.alias', async () => (await ssm.send(new GetParameterCommand({ Name: name }))).Parameter?.Value),
  });
  const loadAliases = loader;
  const result = await observed.observe('admin.revokeUser', { correlationId: request.correlation_id }, () => revokeUser(config, request, {
    revokeEntitlement: payload => observed.dependency('lambda.invoke_billing', async () => invokeAlias(lambda, (await loadAliases()).billing, payload)),
    disableUser: payload => observed.dependency('lambda.invoke_access', async () => invokeAlias(lambda, (await loadAliases()).access, payload)),
  }));
  observed.log('transition', 'admin.revokeUser', result.outcome === 'revoked' ? 'user_revoked' : 'revocation_refused', { reason: result.outcome });
  return result;
}
