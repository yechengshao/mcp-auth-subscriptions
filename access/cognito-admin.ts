import { AdminDisableUserCommand, AdminUserGlobalSignOutCommand, CognitoIdentityProviderClient, ListUsersCommand } from '@aws-sdk/client-cognito-identity-provider';
import type { Telemetry } from '../observability/telemetry.js';

/** Cognito administration. Only the access service holds these permissions; operators reach them through the native disableUser operation. */
export interface CognitoAdmin {
  findUsernames(subject: string): Promise<string[]>;
  disable(username: string): Promise<void>;
  signOut(username: string): Promise<void>;
}

const issuerPattern = /^https:\/\/cognito-idp\.([a-z0-9-]+)\.amazonaws\.com\/([a-z]{2}-[a-z]+-\d_[A-Za-z0-9]+)$/;
const subjectPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

/** The user pool and region are read from the Cognito issuer this service already validates, so no extra configuration is needed. */
export function userPoolFromIssuer(issuer: string): { region: string; userPoolId: string } {
  const match = issuerPattern.exec(issuer);
  if (!match) throw new Error('invalid_cognito_issuer');
  return { region: match[1]!, userPoolId: match[2]! };
}

/** The issuer is parsed on first use, so a malformed issuer can only fail native operations, never the HTTP path. */
export function cognitoAdmin(issuer: string, telemetry: Telemetry): CognitoAdmin {
  let target: { client: CognitoIdentityProviderClient; userPoolId: string } | undefined;
  const pool = () => {
    if (!target) {
      const { region, userPoolId } = userPoolFromIssuer(issuer);
      target = { client: new CognitoIdentityProviderClient({ region }), userPoolId };
    }
    return target;
  };
  return {
    async findUsernames(subject) {
      if (!subjectPattern.test(subject)) throw new Error('invalid_identity');
      const { client, userPoolId } = pool();
      const users = await telemetry.dependency('cognito.request', () => client.send(new ListUsersCommand({ UserPoolId: userPoolId,
        Filter: `sub = "${subject}"`, Limit: 2 })));
      return (users.Users ?? []).map(user => user.Username).filter((name): name is string => typeof name === 'string');
    },
    async disable(username) {
      const { client, userPoolId } = pool();
      await telemetry.dependency('cognito.request', () => client.send(new AdminDisableUserCommand({ UserPoolId: userPoolId, Username: username })));
    },
    async signOut(username) {
      const { client, userPoolId } = pool();
      await telemetry.dependency('cognito.request', () => client.send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: username })));
    },
  };
}
