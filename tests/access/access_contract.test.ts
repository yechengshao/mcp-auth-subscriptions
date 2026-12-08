import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { accessDependencyGrants, authorizerLogPolicy } from '../../access/contracts/infrastructure.js';
import { loadTemplate } from '../support/template.js';

/** The gateway deployment's logical ID changes each release, so tests find it by type. */
function deploymentOf(template: { Resources: Record<string, any> }): any {
  const deployments = Object.values(template.Resources).filter((resource: any) => resource.Type === 'AWS::ApiGateway::Deployment');
  assert.equal(deployments.length, 1, 'the gateway has exactly one deployment');
  return deployments[0];
}
test('access cross-stack grants target only the entitlement table and exact billing alias', () => {
  const grants = accessDependencyGrants('arn:aws:dynamodb:us-east-1:000000000000:table/entitlements', 'arn:aws:lambda:us-east-1:000000000000:function:billing:live');
  assert.deepEqual(grants[0]!.Action, ['dynamodb:GetItem','dynamodb:ConditionCheckItem']);
  assert.equal(grants[1]!.Resource.endsWith(':live'), true);
  assert.throws(() => accessDependencyGrants(grants[0]!.Resource, 'arn:aws:lambda:us-east-1:111111111111:function:billing:live'));
  assert.throws(() => accessDependencyGrants(grants[0]!.Resource, 'arn:aws:lambda:us-east-1:000000000000:function:billing:*'));
});
test('authorizer policy cannot read state/secrets or invoke protected services', () => {
  const statements = authorizerLogPolicy('arn:aws:logs:us-east-1:000000000000:log-group:/aws/lambda/authorizer', true);
  const actions = statements.flatMap(statement => statement.Action);
  assert.deepEqual(actions, ['logs:CreateLogStream','logs:PutLogEvents','xray:PutTraceSegments','xray:PutTelemetryRecords']);
});
test('access state has retention and selective TTL, with no activation transport or broad write IAM', () => {
  const source = readFileSync('infra/access/storage.yaml', 'utf8');
  for (const requirement of ['DeletionPolicy: Retain','UpdateReplacePolicy: Retain','DeletionProtectionEnabled: true','AttributeName: delete_after']) assert.ok(source.includes(requirement));
  for (const prohibited of ['StreamSpecification','GlobalSecondaryIndexes','AWS::SQS','AWS::Pipes','AWS::StepFunctions','dynamodb:Scan','dynamodb:*','Resource: "*"']) assert.equal(source.includes(prohibited), false);
  assert.match(source, /dynamodb:GetItem[\s\S]*dynamodb:PutItem[\s\S]*dynamodb:ConditionCheckItem/);
  assert.equal(source.includes('dynamodb:UpdateItem'), false);
});
test('Cognito create-mode template retains a self-registering public code-flow client with a Google federation', () => {
  const template = readFileSync('infra/access/auth.yaml', 'utf8');
  for (const requirement of ['DeletionPolicy: Retain','AllowAdminCreateUserOnly: false','GenerateSecret: false',
    'AllowedOAuthFlowsUserPoolClient: true','- code','- openid','- email','PreventUserExistenceErrors: ENABLED',
    'CognitoCallbackUriParameterName','CognitoLogoutUriParameterName','AWS::SSM::Parameter::Value<String>','AWS::Cognito::UserPoolDomain',
    'AWS::Cognito::UserPoolIdentityProvider','ProviderName: Google','ProviderType: Google','- COGNITO','- Google',
    'GoogleClientSecret','NoEcho: true']) assert.ok(template.includes(requirement), requirement);
  for (const prohibited of ['Implicit','selfSignUp','AllowAdminCreateUserOnly: true']) assert.equal(template.includes(prohibited), false);
});
test('prepared authorizer function has only the telemetry role and no public or service invoke surface', () => {
  const template = loadTemplate('infra/access/authorizer.yaml');
  // Source resources: role, its own telemetry policy, SAM function (SAM adds its version and live alias at transform time), and the published alias and function-name parameters (publish-only, no grant).
  assert.equal(Object.keys(template.Resources).length, 5);
  assert.equal(template.Resources.AliasParameter.Type, 'AWS::SSM::Parameter');
  assert.deepEqual(template.Resources.Role.Properties.ManagedPolicyArns, [{ Ref: 'AuthorizerTelemetryPolicy' }]);
  assert.deepEqual(template.Resources.Function.Properties.Architectures, ['arm64']);
  const variables = Object.keys(template.Resources.Function.Properties.Environment.Variables);
  assert.deepEqual(variables, ['MCP_SERVICE','MCP_ENVIRONMENT','MCP_RELEASE']);
  assert.equal(template.Parameters.AuthorizerConfig, undefined);
  assert.equal(template.Parameters.JwksUri, undefined);
  const text = JSON.stringify(template);
  for (const forbidden of ['AWS::Lambda::Url','AWS::Lambda::Permission','dynamodb:','ssm:','lambda:InvokeFunction','apigateway:','kms:']) assert.equal(text.includes(forbidden), false);
});

test('access HTTP runtime is digest-pinned, traced, and constrained to its three dependencies', () => {
  const template = loadTemplate('infra/access/runtime.yaml');
  const role = template.Resources.Role.Properties;
  assert.deepEqual(role.ManagedPolicyArns, [{ Ref: 'AccessTelemetryPolicy' }]);
  const statements = role.Policies[0].PolicyDocument.Statement.filter((value: Record<string, unknown>) => value.Effect === 'Allow');
  const state = statements.find((value: Record<string, unknown>) => JSON.stringify(value.Resource) === JSON.stringify({ Ref: 'StateTableArn' }));
  const entitlement = statements.find((value: Record<string, unknown>) => JSON.stringify(value.Resource) === JSON.stringify({ Ref: 'EntitlementTableArn' }));
  assert.deepEqual(state?.Action, ['dynamodb:GetItem','dynamodb:PutItem','dynamodb:ConditionCheckItem']);
  assert.deepEqual(entitlement?.Action, ['dynamodb:GetItem','dynamodb:ConditionCheckItem']);
  assert.ok(statements.some((value: Record<string, unknown>) => value.Action === 'lambda:InvokeFunction' &&
    JSON.stringify(value.Resource) === JSON.stringify({ 'Fn::Sub': 'arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:mcp-billing-${Environment}:live' })));
  assert.ok(statements.some((value: Record<string, unknown>) => value.Action === 'ssm:GetParameter' &&
    JSON.stringify(value.Resource) === JSON.stringify({ 'Fn::Sub': 'arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:parameter/mcp/${Environment}/billing/alias-arn' })));
  assert.equal(JSON.stringify(template).includes('BillingAliasArn'), false);
  const sign = statements.find((value: Record<string, unknown>) => value.Action === 'kms:Sign');
  const publicKey = statements.find((value: Record<string, unknown>) => value.Action === 'kms:GetPublicKey');
  assert.deepEqual(sign?.Resource, { Ref: 'SigningKeyArn' });
  assert.deepEqual(sign?.Condition, { StringEquals: { 'kms:SigningAlgorithm': 'RSASSA_PKCS1_V1_5_SHA_256' } });
  assert.deepEqual(publicKey?.Resource, { Ref: 'SigningKeyArn' });
  assert.equal(JSON.stringify(template).includes('secretsmanager'), false);
  assert.equal(JSON.stringify(template).includes('SigningKmsKeyArn'), false);
  const functionProperties = template.Resources.Function.Properties;
  assert.equal(functionProperties.PackageType, 'Image');
  assert.deepEqual(functionProperties.Architectures, ['arm64']);
  assert.equal(functionProperties.Timeout, 30);
  assert.deepEqual(functionProperties.TracingConfig.Mode, { 'Fn::If': ['TracingActive', 'Active', 'PassThrough'] });
  assert.equal(functionProperties.Code.ImageUri.Ref, 'ImageUri');
  assert.equal(template.Resources.Alias.Properties.Name, 'live');
  assert.equal(JSON.stringify(template).includes('AWS::ApiGateway::RestApi'), false);
  assert.equal(JSON.stringify(template).includes('AWS::Lambda::Permission'), false);
});

test('access Lambda image uses the managed runtime, production install and excludes tests from the artifact', () => {
  const dockerfile = readFileSync('access/Dockerfile', 'utf8');
  assert.match(dockerfile, /ARG NODE_BUILD_IMAGE[\s\S]*ARG LAMBDA_RUNTIME_IMAGE\s+FROM \$\{NODE_BUILD_IMAGE\}/);
  assert.match(dockerfile, /FROM \$\{NODE_BUILD_IMAGE\}[\s\S]*FROM \$\{LAMBDA_RUNTIME_IMAGE\}/);
  assert.match(dockerfile, /npm ci/);
  assert.match(dockerfile, /npm prune --omit=dev/);
  assert.match(dockerfile, /rm -rf dist\/tests/);
  assert.match(dockerfile, /\/app\/dist\/billing\/contracts/);
  assert.doesNotMatch(dockerfile, /\/app\/dist \.\/dist/);
  assert.match(dockerfile, /dist\/access\/handler\.handler/);
  // dist/contracts/schema.js resolves its JSON schema relative to dist/, so the file must sit at the same relative path.
  assert.match(dockerfile, /COPY --from=build \/app\/specs\/003-billing-subscriptions\/contracts\/service-term\.schema\.json \.\/dist\/specs\/003-billing-subscriptions\/contracts\/service-term\.schema\.json/);
  // The image URI is read from SSM at deploy time; the workflow only writes a digest-pinned URI there.
  assert.equal(loadTemplate('infra/access/runtime.yaml').Parameters.ImageUri?.Type, 'AWS::SSM::Parameter::Value<String>');
  assert.match(readFileSync('access/Dockerfile.dockerignore', 'utf8'), /node_modules/);
});
test('access templates use no cross-stack imports, so stack outputs reach other stacks only as parameters', () => {
  for (const file of ['auth.yaml', 'authorizer.yaml', 'publication.yaml', 'runtime.yaml', 'storage.yaml']) {
    assert.equal(readFileSync(`infra/access/${file}`, 'utf8').includes('ImportValue'), false, file);
  }
});

test('no access template declares a queue, pipe, dead-letter route, event-source mapping or replay schedule', () => {
  const forbidden = ['AWS::SQS::', 'AWS::Pipes::', 'AWS::Lambda::EventSourceMapping', 'AWS::Events::Rule', 'AWS::Scheduler::',
    'AWS::StepFunctions::', 'DeadLetterConfig', 'OnFailure', 'DestinationConfig', 'ScheduleExpression', 'EventSourceArn'];
  const templates = readdirSync('infra/access').filter(file => /\.(yaml|json)$/.test(file));
  assert.ok(templates.length >= 5, 'access templates must be present');
  for (const file of templates) {
    const text = readFileSync(`infra/access/${file}`, 'utf8');
    for (const token of forbidden) assert.equal(text.includes(token), false, `${file} must not contain ${token}`);
  }
});

test('access provisioning retries and budgets are finite and bounded', async () => {
  const { validateAccessBudgets } = await import('../../access/contracts/configuration.js');
  const budgets = { schema_version: 1, provisioning_budget_ms: 10_000, sdk_timeout_ms: 3_000, lease_seconds: 60,
    max_attempts: 5, backoff_min_ms: 2_000, backoff_max_ms: 30_000 };
  validateAccessBudgets(budgets);
  for (const change of [{ max_attempts: 0 }, { max_attempts: 1_000 }, { backoff_max_ms: 10_000_000 }, { provisioning_budget_ms: 1 }]) {
    assert.throws(() => validateAccessBudgets({ ...budgets, ...change }));
  }
});

test('signing key template creates one retained RSA 2048 signing key in KMS with no key material parameters', () => {
  const template = loadTemplate('infra/access/signing.yaml');
  assert.equal(template.Parameters.SigningKeyJson, undefined);
  const key = template.Resources.SigningKey;
  assert.equal(key.Type, 'AWS::KMS::Key');
  assert.equal(key.DeletionPolicy, 'Retain');
  assert.equal(key.UpdateReplacePolicy, 'Retain');
  assert.equal(key.Properties.KeySpec, 'RSA_2048');
  assert.equal(key.Properties.KeyUsage, 'SIGN_VERIFY');
  assert.deepEqual(key.Properties.KeyPolicy.Statement.map((value: Record<string, unknown>) => value.Action), ['kms:*']);
  assert.equal(template.Resources.SigningKeyAliasResource.Type, 'AWS::KMS::Alias');
  assert.deepEqual(template.Outputs.SigningKeyArn.Value, { 'Fn::GetAtt': ['SigningKey', 'Arn'] });
  // Parameter Store may hold only the key ARN (non-secret). No key material or secret-bearing parameter is allowed.
  const ssm = Object.values(template.Resources).filter((value: any) => value.Type === 'AWS::SSM::Parameter') as any[];
  assert.equal(ssm.length, 1);
  assert.deepEqual(ssm[0].Properties.Value, { 'Fn::GetAtt': ['SigningKey', 'Arn'] });
  const text = JSON.stringify(template);
  assert.equal(text.includes('secretsmanager'), false);
});

test('REST gateway: paid MCP and health are the only API-key methods, every route uses the intended alias, and HTTP API fields stay out', () => {
  const text = readFileSync('infra/access/gateway.yaml', 'utf8');
  const template = loadTemplate('infra/access/gateway.yaml');
  for (const forbidden of ['ProtocolType', 'PayloadFormatVersion', 'AutoDeploy', 'AWS::Lambda::Url', 'FunctionUrl']) assert.equal(text.includes(forbidden), false);
  const plans = Object.entries(template.Resources).filter(([, value]: [string, any]) => value.Type === 'AWS::ApiGateway::UsagePlan') as [string, any][];
  assert.equal(plans.length, 1, 'exactly one usage plan, owned by the gateway stack');
  assert.deepEqual(plans[0]![1].Properties.ApiStages, [{ ApiId: { Ref: 'RestApi' }, Stage: { Ref: 'StageName' } }]);
  assert.equal(template.Outputs.BasicUsagePlanId.Value.Ref, plans[0]![0]);
  assert.deepEqual(plans[0]![1].Properties.Throttle, { RateLimit: 5, BurstLimit: 10 });
  assert.deepEqual(plans[0]![1].Properties.Quota, { Limit: 10000, Period: 'MONTH' });
  const methods = Object.entries(template.Resources).filter(([, value]: [string, any]) => value.Type === 'AWS::ApiGateway::Method') as [string, any][];
  assert.equal(methods.length, 26);
  const register = template.Resources.MRegister;
  assert.equal(register.Properties.HttpMethod, 'POST');
  assert.equal(register.Properties.AuthorizationType, 'NONE', 'registration is public and bypasses the MCP authorizer');
  assert.equal(register.Properties.ApiKeyRequired, undefined, 'registration needs no usage-plan API key');
  assert.deepEqual(register.Properties.ResourceId, { Ref: 'ResRegister' });
  assert.equal(template.Resources.ResRegister.Properties.PathPart, 'register');
  const deployment = deploymentOf(template);
  assert.ok(deployment.DependsOn.includes('MRegister'), 'the deployment waits for the registration method');
  const paid = methods.filter(([, value]) => value.Properties.AuthorizationType === 'CUSTOM').map(([name]) => name).sort();
  assert.deepEqual(paid, ['MHealth', 'MMcp']);
  for (const [name, value] of methods) {
    const properties = value.Properties;
    if (paid.includes(name)) { assert.equal(properties.ApiKeyRequired, true); assert.deepEqual(properties.AuthorizerId, { Ref: 'Authorizer' }); }
    else assert.equal(properties.ApiKeyRequired, undefined);
    assert.equal(properties.Integration.Type, 'AWS_PROXY');
    assert.equal(properties.Integration.TimeoutInMillis, 29000);
    assert.equal(properties.Integration.IntegrationHttpMethod, 'POST');
  }
  const aliasOf = (name: string) => JSON.stringify(template.Resources[name].Properties.Integration.Uri);
  assert.ok(aliasOf('MMcp').includes('${ServiceAliasParameter}') && aliasOf('MHealth').includes('${ServiceAliasParameter}'));
  assert.ok(aliasOf('MStripeWebhook').includes('${BillingWebhookAliasParameter}'));
  for (const [name] of methods.filter(([name]) => !['MMcp', 'MHealth', 'MStripeWebhook'].includes(name))) assert.ok(aliasOf(name).includes('${AccessAliasParameter}'), name);
  assert.deepEqual(template.Resources.Authorizer.Properties.Type, 'REQUEST');
  assert.equal(template.Resources.Authorizer.Properties.AuthorizerResultTtlInSeconds, 0);
  assert.equal(template.Resources.Authorizer.Properties.IdentitySource, 'method.request.header.Authorization');
  for (const name of ['AuthorizerAliasInvokePermission', 'ServiceInvokePermission', 'AccessInvokePermission', 'BillingWebhookInvokePermission']) {
    assert.equal(template.Resources[name].Properties.Principal, 'apigateway.amazonaws.com');
    assert.deepEqual(template.Resources[name].Properties.SourceAccount, { Ref: 'AWS::AccountId' });
  }
  assert.equal(template.Resources.Stage.Properties.MethodSettings[0].DataTraceEnabled, false);
  assert.equal(template.Resources.Stage.Properties.MethodSettings[0].LoggingLevel, 'ERROR');
  assert.deepEqual([...deploymentOf(template).DependsOn].sort(), methods.map(([name]) => name).sort());
  assert.equal(template.Resources.GatewayUnauthorizedResponse.Properties.StatusCode, '401');
});

test('access functions keep their log groups in observability; the gateway owns only its access log group and publishes the REST API ID', () => {
  for (const file of ['infra/access/runtime.yaml', 'infra/access/authorizer.yaml']) {
    const template = loadTemplate(file);
    assert.equal(Object.values(template.Resources).some((value: any) => value.Type === 'AWS::Logs::LogGroup'), false, file);
  }
  const gateway = loadTemplate('infra/access/gateway.yaml');
  const groups = Object.entries(gateway.Resources).filter(([, value]: [string, any]) => value.Type === 'AWS::Logs::LogGroup');
  assert.deepEqual(groups.map(([name]) => name), ['AccessLogGroup']);
  assert.deepEqual(gateway.Resources.AccessLogGroup.Properties.LogGroupName, { 'Fn::Sub': '/aws/apigateway/mcp-access-${StageName}/access' });
  assert.deepEqual(gateway.Resources.Stage.Properties.AccessLogSetting.DestinationArn, { 'Fn::GetAtt': ['AccessLogGroup', 'Arn'] });
  assert.equal(gateway.Parameters.AccessLogGroupArn, undefined);
  assert.deepEqual(gateway.Resources.RestApiIdParameter.Properties.Name, { 'Fn::Sub': '/mcp/${Environment}/access-api/rest-api-id' });
  assert.deepEqual(gateway.Resources.RestApiIdParameter.Properties.Value, { Ref: 'RestApi' });
});
