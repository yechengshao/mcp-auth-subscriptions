import { randomUUID } from 'node:crypto';
import { AdminDisableUserCommand, AdminUserGlobalSignOutCommand, CognitoIdentityProviderClient, ListUsersCommand } from '@aws-sdk/client-cognito-identity-provider';
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';

/** Operator revocation: ends the subscription in billing, then disables the Cognito user and signs them out.
 * Dry run unless --confirm is passed. Token families are not indexed by user, so existing access tokens last until
 * they expire (up to the access token TTL), while refresh and new sign-in are blocked immediately. */
export interface RevokeOptions {
  issuer: string; subject: string; reason: string; operator: string; userPoolId: string; region: string;
  environment: string; billingFunction: string; confirm: boolean;
}

const identifier = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const poolId = /^[a-z]{2}(-[a-z]+)+-\d_[A-Za-z0-9]+$/;
const region = /^[a-z]{2}(-[a-z]+)+-\d$/;

function fail(message: string): never { throw new Error(message); }

export function parseRevokeOptions(argv: string[]): RevokeOptions {
  const values = new Map<string, string>();
  let confirm = false;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index] ?? '';
    if (flag === '--confirm') { confirm = true; continue; }
    if (!flag.startsWith('--') || index + 1 >= argv.length) fail(`usage: revoke_access --issuer URL --subject SUB --user-pool-id ID --region REGION --reason TEXT --operator ID [--environment test] [--billing-function NAME] [--confirm]`);
    values.set(flag.slice(2), argv[index + 1] ?? '');
    index += 1;
  }
  const get = (name: string) => { const value = values.get(name); if (value === undefined) fail(`missing_${name.replace(/-/g, '_')}`); return value; };
  const userPoolId = get('user-pool-id'), regionValue = get('region'), subject = get('subject'), issuer = get('issuer');
  const reason = get('reason'), operator = get('operator');
  if (!poolId.test(userPoolId) || !region.test(regionValue)) fail('invalid_cognito_target');
  if (issuer !== `https://cognito-idp.${regionValue}.amazonaws.com/${userPoolId}`) fail('issuer_pool_mismatch');
  if (!identifier.test(subject)) fail('invalid_subject');
  if (!identifier.test(operator)) fail('invalid_operator');
  if (reason.length < 3 || reason.length > 200) fail('invalid_reason');
  return {
    issuer, subject, reason, operator, userPoolId, region: regionValue, confirm,
    environment: values.get('environment') ?? 'test', billingFunction: values.get('billing-function') ?? `mcp-billing-${values.get('environment') ?? 'test'}`,
  };
}

export async function revokeAccess(options: RevokeOptions, clients = {
  lambda: new LambdaClient({ region: options.region }),
  cognito: new CognitoIdentityProviderClient({ region: options.region }),
}) {
  const plan = { billing: { function: options.billingFunction, operation: 'revokeEntitlement' },
    cognito: { user_pool_id: options.userPoolId, filter: `sub = ${options.subject}`, actions: ['AdminDisableUser', 'AdminUserGlobalSignOut'] } };
  if (!options.confirm) return { mode: 'dry_run', plan };
  const correlationId = randomUUID();
  const invoked = await clients.lambda.send(new InvokeCommand({ FunctionName: options.billingFunction, InvocationType: 'RequestResponse',
    Payload: new TextEncoder().encode(JSON.stringify({ schema_version: 1, operation: 'revokeEntitlement', environment: options.environment,
      correlation_id: correlationId, idempotency_key: correlationId, identity: { issuer: options.issuer, subject: options.subject },
      input: { reason: options.reason, operator: options.operator } })) }));
  const billing = JSON.parse(new TextDecoder().decode(invoked.Payload ?? new Uint8Array())) as { outcome?: string; payload?: { outcome_detail?: string } };
  if (billing.outcome !== 'ok') fail(`billing_revocation_failed:${billing.outcome ?? 'unknown'}`);
  const users = await clients.cognito.send(new ListUsersCommand({ UserPoolId: options.userPoolId, Filter: `sub = "${options.subject}"`, Limit: 2 }));
  const username = users.Users?.length === 1 ? users.Users[0]?.Username : undefined;
  if (!username) fail('cognito_user_not_found_or_ambiguous');
  await clients.cognito.send(new AdminDisableUserCommand({ UserPoolId: options.userPoolId, Username: username }));
  await clients.cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: options.userPoolId, Username: username }));
  return { mode: 'revoked', correlation_id: correlationId, billing: billing.payload?.outcome_detail, cognito: 'disabled_and_signed_out' };
}

if (process.argv[1]?.endsWith('/revoke_access.js')) {
  try {
    const result = await revokeAccess(parseRevokeOptions(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'revoke_access_failed'}\n`);
    process.exitCode = 2;
  }
}
