import { correlationIdPattern } from '../contracts/patterns.js';
import type { Telemetry } from '../observability/telemetry.js';
import type { CognitoAdmin } from './cognito-admin.js';

/**
 * Native operations are invoked by IAM-restricted callers (the operator revocation function), never through the gateway.
 * The HTTP path rejects any event that carries an `operation` field, so the two entry points cannot be confused.
 */
export interface NativeConfig { environment: string; issuer: string }

export interface SignOutUserRequest {
  schema_version: 1; operation: 'signOutUser'; environment: string; correlation_id: string;
  identity: { issuer: string; subject: string }; input: { reason: string; operator: string };
}

export interface SignOutUserResult { outcome: 'signed_out' | 'cognito_user_not_found'; correlation_id: string }

const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

export function isNativeOperationEvent(event: unknown): boolean {
  return typeof event === 'object' && event !== null && !Array.isArray(event) && 'operation' in event && !('httpMethod' in event);
}

/**
 * Ends the user's Cognito sessions and refresh tokens. The Cognito user stays enabled, so the subscriber can sign in again.
 * Repeating it is safe: Cognito accepts a sign-out that is already in effect.
 */
export async function signOutUser(config: NativeConfig, request: SignOutUserRequest, cognito: CognitoAdmin,
  telemetry: Telemetry): Promise<SignOutUserResult> {
  if (request?.operation !== 'signOutUser' || request.schema_version !== 1 || request.environment !== config.environment) {
    throw new Error('invalid_native_request');
  }
  if (typeof request.correlation_id !== 'string' || !correlationIdPattern.test(request.correlation_id)) throw new Error('invalid_native_request');
  if (request.identity?.issuer !== config.issuer || !identifier.test(request.identity.subject ?? '')) throw new Error('invalid_identity');
  if (!identifier.test(request.input?.operator ?? '') || typeof request.input.reason !== 'string' ||
      request.input.reason.length < 3 || request.input.reason.length > 200) throw new Error('invalid_reason_or_operator');
  const correlationId = request.correlation_id;
  return telemetry.observe('native.signOutUser', { correlationId }, async () => {
    const usernames = await cognito.findUsernames(request.identity.subject);
    if (usernames.length !== 1) return { outcome: 'cognito_user_not_found', correlation_id: correlationId };
    await cognito.signOut(usernames[0]!);
    return { outcome: 'signed_out', correlation_id: correlationId };
  });
}

export async function runNativeOperation(event: unknown, config: NativeConfig, cognito: CognitoAdmin, telemetry: Telemetry) {
  if ((event as { operation?: unknown }).operation !== 'signOutUser') throw new Error('unsupported_operation');
  return signOutUser(config, event as SignOutUserRequest, cognito, telemetry);
}
