import { randomUUID } from 'node:crypto';
import { AdminDisableUserCommand, AdminUserGlobalSignOutCommand, CognitoIdentityProviderClient, ListUsersCommand } from '@aws-sdk/client-cognito-identity-provider';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';

/**
 * Operator revocation. Invoked natively (IAM-restricted to operators), never through the public gateway.
 * Order matters: billing turns the entitlement off first, and Cognito is changed only after billing confirms.
 * Existing access tokens last until they expire (up to the access token TTL), because token families are not indexed by user.
 */
export interface RevocationConfig { environment: string; issuer: string; userPoolId: string; billingFunction: string }
export interface RevocationRequest {
  schema_version: 1; operation: 'revokeUser'; environment: string; correlation_id?: string;
  identity: { issuer: string; subject: string }; input: { reason: string; operator: string };
}
export interface RevocationPorts {
  revokeEntitlement(payload: Record<string, unknown>): Promise<{ outcome?: string; payload?: { outcome_detail?: string } }>;
  findUsernames(subject: string): Promise<string[]>;
  disable(username: string): Promise<void>;
  signOut(username: string): Promise<void>;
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
  const usernames = await ports.findUsernames(request.identity.subject);
  if (usernames.length !== 1) return { outcome: 'cognito_user_not_found', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
  await ports.disable(usernames[0]!);
  await ports.signOut(usernames[0]!);
  return { outcome: 'revoked', billing_detail: billing.payload?.outcome_detail, correlation_id: correlationId };
}

/** Lambda entry point: wires the real AWS clients from configuration in the function environment. */
export async function handler(request: RevocationRequest) {
  const config: RevocationConfig = {
    environment: process.env.MCP_ENVIRONMENT ?? '', issuer: process.env.REVOCATION_ISSUER ?? '',
    userPoolId: process.env.REVOCATION_USER_POOL_ID ?? '', billingFunction: process.env.REVOCATION_BILLING_FUNCTION ?? '',
  };
  const region = process.env.AWS_REGION ?? '';
  const lambda = new LambdaClient({ region });
  const cognito = new CognitoIdentityProviderClient({ region });
  return revokeUser(config, request, {
    async revokeEntitlement(payload) {
      const invoked = await lambda.send(new InvokeCommand({ FunctionName: config.billingFunction, InvocationType: 'RequestResponse',
        Payload: new TextEncoder().encode(JSON.stringify(payload)) }));
      return JSON.parse(new TextDecoder().decode(invoked.Payload ?? new Uint8Array()));
    },
    async findUsernames(subject) {
      const users = await cognito.send(new ListUsersCommand({ UserPoolId: config.userPoolId, Filter: `sub = "${subject}"`, Limit: 2 }));
      return (users.Users ?? []).map(user => user.Username).filter((name): name is string => typeof name === 'string');
    },
    async disable(username) { await cognito.send(new AdminDisableUserCommand({ UserPoolId: config.userPoolId, Username: username })); },
    async signOut(username) { await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: config.userPoolId, Username: username })); },
  });
}
