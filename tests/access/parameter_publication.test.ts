import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadTemplate } from '../support/template.js';

const load = (path: string) => loadTemplate(path);
const parameterOf = (template: any, logicalId: string) => template.Resources[logicalId].Properties;

test('producers publish their consumer-facing values under the /mcp/<environment>/<component>/<name> convention', () => {
  const access = parameterOf(load('infra/access/runtime.yaml'), 'AccessAliasParameter');
  assert.deepEqual(access.Name, { 'Fn::Sub': '/mcp/${Environment}/access/alias-arn' });
  assert.deepEqual(access.Value, { Ref: 'Alias' });

  const authorizer = parameterOf(load('infra/access/authorizer.yaml'), 'AliasParameter');
  assert.deepEqual(authorizer.Name, { 'Fn::Sub': '/mcp/${Environment}/authorizer/alias-arn' });
  assert.deepEqual(authorizer.Value, { Ref: 'FunctionAliaslive' });

  const gateway = load('infra/access/gateway.yaml');
  assert.deepEqual(parameterOf(gateway, 'UsagePlanIdParameter').Name, { 'Fn::Sub': '/mcp/${Environment}/access-api/usage-plan-id' });
  assert.deepEqual(parameterOf(gateway, 'UsagePlanIdParameter').Value, { Ref: 'BasicUsagePlan' });
  assert.deepEqual(gateway.Parameters.Environment.AllowedValues, ['development', 'test', 'production']);
});

test('billing storage publishes table names and stream ARN for later consumers, with an environment input', () => {
  const storage = load('infra/billing/storage.yaml');
  assert.deepEqual(storage.Parameters.Environment.AllowedValues, ['development', 'test', 'production']);
  assert.deepEqual(parameterOf(storage, 'StateTableNameParameter').Name, { 'Fn::Sub': '/mcp/${Environment}/billing/state-table-name' });
  assert.deepEqual(parameterOf(storage, 'StateTableNameParameter').Value, { Ref: 'BillingState' });
  assert.deepEqual(parameterOf(storage, 'EntitlementsTableNameParameter').Value, { Ref: 'BillingEntitlements' });
  assert.deepEqual(parameterOf(storage, 'StateStreamArnParameter').Value, { 'Fn::GetAtt': ['BillingState', 'StreamArn'] });
});

test('alarm topic publishes its ARN under the shared convention', () => {
  const alarms = load('infra/observability/alarm-topic.yaml');
  assert.deepEqual(alarms.Parameters.Environment.AllowedValues, ['development', 'test', 'production']);
  assert.deepEqual(parameterOf(alarms, 'AlarmTopicArnParameter').Name, { 'Fn::Sub': '/mcp/${Environment}/alarms/topic-arn' });
  assert.deepEqual(parameterOf(alarms, 'AlarmTopicArnParameter').Value, { Ref: 'AlarmTopic' });
});

test('access storage and signing publish their table name and signing key ARN under the shared convention', () => {
  const signing = load('infra/access/signing.yaml');
  assert.deepEqual(signing.Parameters.Environment.AllowedValues, ['development', 'test', 'production']);
  assert.deepEqual(parameterOf(signing, 'SigningKeyArnParameter').Name, { 'Fn::Sub': '/mcp/${Environment}/access/signing-key-arn' });
  assert.deepEqual(parameterOf(signing, 'SigningKeyArnParameter').Value, { 'Fn::GetAtt': ['SigningKey', 'Arn'] });
  const storage = readFileSync('infra/access/storage.yaml', 'utf8');
  assert.ok(storage.includes("Name: !Sub '/mcp/${Environment}/access/state-table-name'"));
  assert.ok(storage.includes('Value: !Ref AccessState'));
  assert.ok(storage.includes('Environment:\n    Type: String'));
});

test('the user pool ARN is published by the auth stack and read by the access runtime from SSM, not passed as a deploy input', () => {
  const auth = load('infra/access/auth.yaml');
  assert.equal(auth.Resources.UserPoolArnParameter.Type, 'AWS::SSM::Parameter');
  const publish = auth.Resources.UserPoolArnParameter.Properties;
  assert.deepEqual(publish.Name, { 'Fn::Sub': '/mcp/${Environment}/access/user-pool-arn' });
  assert.deepEqual(publish.Value, { 'Fn::GetAtt': ['UserPool', 'Arn'] });
  const runtime = load('infra/access/runtime.yaml');
  assert.equal(runtime.Parameters.UserPoolArn.Type, 'AWS::SSM::Parameter::Value<String>');
  assert.equal(runtime.Parameters.UserPoolArn.Default, '/mcp/test/access/user-pool-arn');
});

test('access runtime and authorizer set no reserved concurrency until the account quota allows it', () => {
  const runtime = load('infra/access/runtime.yaml');
  const authorizer = load('infra/access/authorizer.yaml');
  assert.equal(runtime.Parameters.ReservedConcurrency, undefined);
  for (const template of [runtime, authorizer]) {
    for (const resource of Object.values<any>(template.Resources)) {
      if (resource.Type === 'AWS::Lambda::Function') assert.equal(resource.Properties.ReservedConcurrentExecutions, undefined);
    }
  }
});

test('access runtime reads the signing key ARN from SSM and derives the public JWK from KMS, with no stored public key', () => {
  const runtime = load('infra/access/runtime.yaml');
  const statements = runtime.Resources.Role.Properties.Policies[0].PolicyDocument.Statement;
  const ssmRead = statements.find((s: any) => s.Action === 'ssm:GetParameter' &&
    JSON.stringify(s.Resource).includes('/access/signing-key-arn'));
  assert.deepEqual(ssmRead.Resource, { 'Fn::Sub': 'arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter/mcp/${Environment}/access/signing-key-arn' });
  assert.ok(statements.some((s: any) => s.Action === 'kms:GetPublicKey' && s.Resource.Ref === 'SigningKeyArn'));
  assert.deepEqual(runtime.Resources.Function.Properties.Environment.Variables.ACCESS_SIGNING_KEY_ARN_PARAMETER,
    { 'Fn::Sub': '/mcp/${Environment}/access/signing-key-arn' });
  const signing = load('infra/access/signing.yaml');
  assert.equal(Object.values<any>(signing.Resources).some(r => r.Type === 'AWS::SSM::Parameter' && JSON.stringify(r).includes('PublicKey')), false);
});

test('access runtime reads the REST API ID from SSM at runtime instead of taking it as a deploy input', () => {
  const runtime = load('infra/access/runtime.yaml');
  assert.equal(runtime.Parameters.ProvisioningConfigJson, undefined);
  assert.deepEqual(runtime.Resources.Function.Properties.Environment.Variables.ACCESS_STAGE_PARAMETER, { 'Fn::Sub': '/mcp/${Environment}/access-api/stage' });
  const statements = runtime.Resources.Role.Properties.Policies[0].PolicyDocument.Statement;
  assert.ok(statements.some((s: any) => s.Action === 'ssm:GetParameter' && JSON.stringify(s.Resource).includes('/access-api/rest-api-id')));
  assert.deepEqual(runtime.Resources.Function.Properties.Environment.Variables.ACCESS_REST_API_ID_PARAMETER,
    { 'Fn::Sub': '/mcp/${Environment}/access-api/rest-api-id' });
  assert.equal(JSON.stringify(runtime).includes('"Ref":"RestApiId"'), false);
});

test('the Cognito settings are published by the auth stack and read by the access runtime, not passed in AccessConfigJson', () => {
  const auth = readFileSync('infra/access/auth.yaml', 'utf8');
  assert.match(auth, /Environment:\n\s+Type: String\n\s+AllowedValues:\n\s+- development\n\s+- test\n\s+- production/);
  assert.match(auth, /CognitoIssuerParameter:[\s\S]*?Name: !Sub '\/mcp\/\$\{Environment\}\/access\/cognito-issuer'/);
  assert.match(auth, /CognitoClientIdParameter:[\s\S]*?Value: !Ref PublicOAuthClient/);
  assert.equal(auth.includes('CognitoCallbackParameter:'), false, 'the auth stack no longer owns the callback parameter');
  assert.match(auth, /CallbackURLs:\n\s+- !Ref CognitoCallbackUriParameterName/);
  assert.match(auth, /LogoutURLs:\n\s+- !Ref CognitoLogoutUriParameterName/);
  const runtime = load('infra/access/runtime.yaml');
  const vars = runtime.Resources.Function.Properties.Environment.Variables;
  assert.deepEqual(vars.ACCESS_COGNITO_DOMAIN_PARAMETER, { 'Fn::Sub': '/mcp/${Environment}/access/cognito-domain' });
  assert.equal(runtime.Parameters.AccessConfigJson, undefined);
  assert.equal(runtime.Resources.Function.Properties.Environment.Variables.ACCESS_CONFIG_JSON, undefined);
});

test('public issuer and resource URLs are published as placeholders from a template, updated by redeploy not by hand', () => {
  const template = readFileSync('infra/access/public-urls.yaml', 'utf8');
  assert.match(template, /IssuerUrl:\n\s+Type: String\n\s+Default: https:\/\/access\.chartivex\.market\n/);
  assert.match(template, /ResourceUrl:\n\s+Type: String\n\s+Default: https:\/\/access\.chartivex\.market\/mcp\n/);
  assert.match(template, /Name: !Sub '\/mcp\/\$\{Environment\}\/access\/issuer-url'/);
  assert.match(template, /Name: !Sub '\/mcp\/\$\{Environment\}\/access\/resource-url'/);
  assert.match(template, /AllowedPattern: '\^\(UNSET\|https:/);
  assert.match(template, /CognitoCallbackUriParameter:[\s\S]*?DeletionPolicy: Retain[\s\S]*?Name: !Sub '\/mcp\/\$\{Environment\}\/access\/cognito-callback-uri'/);
  assert.match(template, /CognitoLogoutUriParameter:[\s\S]*?Name: !Sub '\/mcp\/\$\{Environment\}\/access\/cognito-logout-uri'/);
});

test('gateway publishes its REST API ID and stage so billing can match plan mappings to this deployment', () => {
  const gateway = load('infra/access/gateway.yaml');
  assert.deepEqual(parameterOf(gateway, 'RestApiStageParameter').Name, { 'Fn::Sub': '/mcp/${Environment}/access-api/stage' });
  assert.deepEqual(parameterOf(gateway, 'RestApiStageParameter').Value, { Ref: 'StageName' });
});

test('gateway resolves producer aliases from SSM at deploy time instead of taking ARNs', () => {
  const gateway = load('infra/access/gateway.yaml');
  const expected: Record<string, string> = {
    ServiceAliasParameter: '/mcp/test/service/alias-arn',
    AccessAliasParameter: '/mcp/test/access/alias-arn',
    BillingWebhookAliasParameter: '/mcp/test/billing/alias-arn',
    AuthorizerAliasParameter: '/mcp/test/authorizer/alias-arn',
  };
  for (const [name, parameterName] of Object.entries(expected)) {
    assert.equal(gateway.Parameters[name].Type, 'AWS::SSM::Parameter::Value<String>');
    assert.equal(gateway.Parameters[name].Default, parameterName);
  }
  for (const name of ['ServiceAliasArn', 'AccessAliasArn', 'BillingWebhookAliasArn', 'AuthorizerAliasArn']) {
    assert.equal(JSON.stringify(gateway).includes(name), false, name);
  }
});
