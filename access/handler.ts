import { readFileSync } from 'node:fs';
import { configure as serverlessExpress } from '@codegenie/serverless-express';
import { AccessStore } from './store.js';
import { CognitoIdentity } from './identity.js';
import { BrowserSessions } from './sessions.js';
import { createAccessApp } from './app.js';
import { accessClientConfigVersion, accessCookieName, validateAccessConfiguration, type AccessConfiguration } from './config.js';
import { withAccessHttpTelemetry, Telemetry } from './observability.js';
import { configFromEnvironment, type Operation } from '../observability/config.js';
import type { HttpEvent, HttpResult, InvocationContext } from '../observability/adapters.js';
import type { OAuthExtension } from './http/types.js';
import { createOAuthExtension } from './http/oauth-extension.js';
import { AccessTokens } from './tokens.js';
import { awsSigningBackend, createServiceTokenSigner, createSigningKeys, type PublicKeySource } from './signing.js';
import { BillingAliasInvoker } from './adapters/billing.js';
import { createBillingAliasResolver } from './billing-alias.js';
import { createUsageBindingProvisioner } from './provisioning.js';
import { createRestApiTarget } from './rest-api-target.js';
import { readCognitoSettings } from './cognito-settings.js';
import { readPublicUrls } from './public-urls.js';
import { Onboarding } from './onboarding.js';
import { Management } from './management.js';
import { cognitoAdmin } from './cognito-admin.js';
import { isNativeOperationEvent, runNativeOperation } from './native-operations.js';
const routeOperations: Record<string, Operation> = { '/authorize': 'http.authorize', '/login': 'http.login', '/oauth/cognito/callback': 'http.callback',
  '/billing': 'http.billing', '/billing/checkout': 'http.billing', '/billing/return': 'http.billing',
  '/billing/plans': 'http.billing', '/billing/status': 'http.billing', '/billing/portal': 'http.billing',
  '/onboarding': 'http.status', '/onboarding/status': 'http.status', '/logout': 'http.login', '/token': 'http.token',
  '/revoke': 'http.token', '/onboarding/resume': 'http.resume', '/register': 'http.register' };
function configuredJson(environmentName: string, pathName: string): unknown {
  const source = process.env[environmentName];
  if (source !== undefined) {
    if (source.length > 16_384) throw new Error('invalid_access_configuration');
    return JSON.parse(source) as unknown;
  }
  const path = process.env[pathName];
  if (!path) throw new Error('invalid_access_configuration');
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}
function assertRuntimeEnvironmentSize(source: Record<string, string | undefined>) {
  const keys = ['MCP_SERVICE', 'MCP_ENVIRONMENT', 'MCP_RELEASE', 'ACCESS_STATE_TABLE', 'BILLING_ENTITLEMENTS_TABLE',
    'ACCESS_AWS_ACCOUNT_ID', 'BILLING_ALIAS_PARAMETER_NAME', 'ACCESS_ISSUER_PARAMETER', 'ACCESS_RESOURCE_PARAMETER', 'ACCESS_SIGNING_KEY_ARN_PARAMETER', 'ACCESS_REST_API_ID_PARAMETER',
    'ACCESS_STAGE_PARAMETER', 'ACCESS_TOKEN_TTL_SECONDS', 'ACCESS_COGNITO_ISSUER_PARAMETER', 'ACCESS_COGNITO_CLIENT_ID_PARAMETER',
    'ACCESS_COGNITO_DOMAIN_PARAMETER', 'ACCESS_COGNITO_CALLBACK_PARAMETER'];
  const size = keys.reduce((total, key) => total + Buffer.byteLength(key) + Buffer.byteLength(source[key] ?? '') + 2, 0);
  if (size > 3800) throw new Error('invalid_access_configuration');
}
export async function composeAccessHandler(config: AccessConfiguration, sessions: BrowserSessions, publicKeys: PublicKeySource,
  telemetry: Telemetry, extension?: OAuthExtension) {
  const app = await createAccessApp(config, sessions, publicKeys, extension);
  const proxy = serverlessExpress({ app, eventSourceName: 'AWS_API_GATEWAY_V1', respondWithErrors: false, logSettings: { level: 'none' } });
  return async (event: unknown, context: InvocationContext): Promise<HttpResult> => {
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('invalid_access_event');
    const value = event as HttpEvent & Record<string, any>;
    if (typeof value.httpMethod !== 'string' || typeof value.path !== 'string' || !value.path.startsWith('/') || value.path.length > 2048 ||
        value.version !== undefined || value.routeKey !== undefined || value.Records !== undefined || value.operation !== undefined || value.source !== undefined || (value.requestContext as Record<string, unknown> | undefined)?.http !== undefined) throw new Error('invalid_access_event');
    const operation = routeOperations[value.path] ?? (value.path.startsWith('/billing/orders/') ||
      value.path.startsWith('/billing/subscriptions/') ? 'http.billing' : 'http.discovery');
    const observed = withAccessHttpTelemetry(telemetry, operation, async () => {
      const result = await proxy(value, context as any, () => undefined);
      if (!result) throw new Error('invalid_access_response');
      return result as HttpResult;
    });
    return observed(value, context);
  };
}
interface AccessRuntime { http: Awaited<ReturnType<typeof composeAccessHandler>>; native: (event: unknown) => Promise<unknown> }
let initialized: Promise<AccessRuntime> | undefined;
export async function handler(event: unknown, context: InvocationContext) {
  try {
    if (!initialized) initialized = (async () => {
      assertRuntimeEnvironmentSize(process.env);
      const state = process.env.ACCESS_STATE_TABLE, entitlements = process.env.BILLING_ENTITLEMENTS_TABLE;
      const signingKeyParameter = process.env.ACCESS_SIGNING_KEY_ARN_PARAMETER, restApiParameter = process.env.ACCESS_REST_API_ID_PARAMETER;
      const stageParameter = process.env.ACCESS_STAGE_PARAMETER;
      const accountId = process.env.ACCESS_AWS_ACCOUNT_ID, billingAliasParameter = process.env.BILLING_ALIAS_PARAMETER_NAME;
      if (!state || !entitlements || !signingKeyParameter || !restApiParameter || !stageParameter || !accountId || !billingAliasParameter) {
        throw new Error('invalid_access_configuration');
      }
      const telemetryForSettings = new Telemetry(configFromEnvironment('access', process.env));
      const cognito = await readCognitoSettings({
        issuer: process.env.ACCESS_COGNITO_ISSUER_PARAMETER ?? '', clientId: process.env.ACCESS_COGNITO_CLIENT_ID_PARAMETER ?? '',
        domain: process.env.ACCESS_COGNITO_DOMAIN_PARAMETER ?? '', callbackUri: process.env.ACCESS_COGNITO_CALLBACK_PARAMETER ?? '',
      }, telemetryForSettings);
      const publicUrls = await readPublicUrls({ issuer: process.env.ACCESS_ISSUER_PARAMETER ?? '', resource: process.env.ACCESS_RESOURCE_PARAMETER ?? '' }, telemetryForSettings);
      const config = validateAccessConfiguration({ environment: process.env.MCP_ENVIRONMENT, issuer: publicUrls.issuer, resource: publicUrls.resource,
        clientConfigVersion: accessClientConfigVersion, cookieName: accessCookieName, cognito } as unknown as AccessConfiguration);
      if (config.environment !== process.env.MCP_ENVIRONMENT) throw new Error('invalid_access_configuration');
      const telemetry = new Telemetry(configFromEnvironment('access', process.env));
      const store = new AccessStore(config.environment, state, entitlements, telemetry);
      const sessions = new BrowserSessions(config, store, new CognitoIdentity(config.cognito, telemetry), telemetry);
      const trust = { issuer: config.issuer, resource: config.resource,
        clockSkewSeconds: 5 };
      const keys = createSigningKeys(awsSigningBackend(signingKeyParameter, telemetry));
      const restApiTarget = createRestApiTarget(restApiParameter, stageParameter);
      const tokens = new AccessTokens(store, createServiceTokenSigner(trust, keys), {
        ...trust, accessTtlSeconds: Number(process.env.ACCESS_TOKEN_TTL_SECONDS ?? '3600'), target: restApiTarget,
      }, telemetry);
      const billingAliasArn = await createBillingAliasResolver(billingAliasParameter, accountId)();
      const billing = new BillingAliasInvoker(telemetry, { environment: config.environment, accountId, aliasArn: billingAliasArn });
      const provisioner = createUsageBindingProvisioner(store, telemetry, restApiTarget);
      const onboarding = new Onboarding(store, billing, provisioner, telemetry);
      const management = new Management(store, billing, provisioner, telemetry);
      const extension = createOAuthExtension({ config, sessions, tokens, onboarding, management, telemetry });
      const admin = cognitoAdmin(config.cognito.issuer, telemetry);
      const nativeConfig = { environment: config.environment, issuer: config.cognito.issuer };
      return { http: await composeAccessHandler(config, sessions, keys, telemetry, extension),
        native: (event: unknown) => runNativeOperation(event, nativeConfig, admin, telemetry) };
    })().catch(() => { initialized = undefined; throw new Error('access_configuration_failed'); });
    const runtime = await initialized;
    if (isNativeOperationEvent(event)) return await runtime.native(event);
    return await runtime.http(event, context);
  } catch { throw new Error('access_invocation_failed'); }
}
