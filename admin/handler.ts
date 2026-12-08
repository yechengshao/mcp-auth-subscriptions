import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { createTtlCache } from '../contracts/ttl-cache.js';
import { configFromEnvironment } from '../observability/config.js';
import { Telemetry } from '../observability/telemetry.js';
import { revokeUser, type RevocationPorts, type RevocationRequest } from './revoke-user.js';

/**
 * Admin adapters and composition. The revocation decision lives in revoke-user.ts; this module only reads
 * published configuration (the alias ARNs and the access issuer) and invokes the billing and access aliases.
 * It holds no Cognito or DynamoDB permissions of its own, and it never logs the operator's free-text reason.
 */
export type Service = 'billing' | 'access';
export interface AliasTargets { billing: string; access: string }
export interface AliasSource { read(parameterName: string): Promise<string | undefined> }

const environmentPattern = /^(development|test|production)$/;
const regionPattern = /^[a-z]{2}(-[a-z]+)+-\d$/;
const accountPattern = /^[0-9]{12}$/;
const issuerPattern = /^https:\/\/cognito-idp\.[a-z0-9-]+\.amazonaws\.com\/[a-z]{2}-[a-z]+-\d_[A-Za-z0-9]+$/;
const cacheMilliseconds = 300_000;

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
  }), { ttlMs: cacheMilliseconds });
}

/** The access stack publishes the Cognito issuer; admin reads it at runtime instead of taking it as a deploy input. */
export async function resolveIssuer(source: AliasSource, environment: string): Promise<string> {
  if (!environmentPattern.test(environment)) throw new Error('invalid_alias_context');
  const value = await source.read(`/mcp/${environment}/access/cognito-issuer`);
  if (!value || !issuerPattern.test(value)) throw new Error('invalid_issuer_parameter');
  return value;
}

async function invokeAlias(lambda: LambdaClient, aliasArn: string, payload: Record<string, unknown>) {
  const invoked = await lambda.send(new InvokeCommand({ FunctionName: aliasArn, InvocationType: 'RequestResponse',
    Payload: new TextEncoder().encode(JSON.stringify(payload)) }));
  if (invoked.FunctionError) throw new Error('downstream_invocation_failed');
  return JSON.parse(new TextDecoder().decode(invoked.Payload ?? new Uint8Array())) as Record<string, unknown>;
}

export interface AdminDependencies {
  environment: string; region: string; accountId: string;
  lambda: LambdaClient; ssm: SSMClient; telemetry: Telemetry;
}

/** Composes one admin handler from its clients. Alias and issuer reads are cached; each downstream call is a timed dependency. */
export function createAdminHandler(deps: AdminDependencies) {
  const { environment, region, accountId, lambda, ssm, telemetry } = deps;
  const source: AliasSource = {
    read: name => telemetry.dependency('ssm.alias', async () => (await ssm.send(new GetParameterCommand({ Name: name }))).Parameter?.Value),
  };
  const loadAliases = aliasTargetsLoader(environment, region, accountId, source);
  const loadIssuer = createTtlCache(() => resolveIssuer(source, environment), { ttlMs: cacheMilliseconds });
  return async function revoke(request: RevocationRequest) {
    const result = await telemetry.observe('admin.revokeUser', { correlationId: request.correlation_id }, async () => {
      const issuer = await loadIssuer();
      const ports: RevocationPorts = {
        revokeEntitlement: payload => telemetry.dependency('lambda.invoke_billing', async () => invokeAlias(lambda, (await loadAliases()).billing, payload)),
        signOutUser: payload => telemetry.dependency('lambda.invoke_access', async () => invokeAlias(lambda, (await loadAliases()).access, payload)),
      };
      return revokeUser({ environment, issuer }, request, ports);
    });
    telemetry.log('transition', 'admin.revokeUser', result.outcome === 'revoked' ? 'user_revoked' : 'revocation_refused', { reason: result.outcome });
    return result;
  };
}

let revoke: ReturnType<typeof createAdminHandler> | undefined;

/** Lambda entry point: wires the real AWS clients from the function environment, once per execution environment. */
export async function handler(request: RevocationRequest) {
  if (!revoke) {
    const region = process.env.AWS_REGION ?? '';
    revoke = createAdminHandler({
      environment: process.env.MCP_ENVIRONMENT ?? '', region, accountId: process.env.ADMIN_ACCOUNT_ID ?? '',
      lambda: new LambdaClient({ region }), ssm: new SSMClient({ region, maxAttempts: 2 }),
      telemetry: new Telemetry(configFromEnvironment('admin', process.env)),
    });
  }
  return revoke(request);
}
