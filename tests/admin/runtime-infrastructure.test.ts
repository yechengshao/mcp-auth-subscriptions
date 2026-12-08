import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTemplate } from '../support/template.js';

const template = loadTemplate('infra/admin/runtime.yaml');

test('admin runtime owns its log group and telemetry policy, so deploying it needs no observability stack', () => {
  assert.equal(template.Parameters.TelemetryPolicyArn, undefined);
  assert.deepEqual(template.Resources.Role.Properties.ManagedPolicyArns, [{ Ref: 'AdminTelemetryPolicy' }]);
  const group = template.Resources.AdminLogGroup;
  assert.equal(group.Type, 'AWS::Logs::LogGroup');
  assert.equal(group.DeletionPolicy, 'Retain');
  assert.equal(group.UpdateReplacePolicy, 'Retain');
  assert.deepEqual(group.Properties.LogGroupName, { 'Fn::Sub': '/aws/lambda/mcp-admin-${Environment}' });
  assert.deepEqual(group.Properties.RetentionInDays, { 'Fn::If': ['Production', 14, 3] });
  // The group must exist before the function does, so its finite retention is never replaced by a default.
  assert.equal(template.Resources.Function.DependsOn, 'AdminLogGroup');
});

test('admin telemetry policy grants only its own log streams and export-only X-Ray rights', () => {
  const statements = template.Resources.AdminTelemetryPolicy.Properties.PolicyDocument.Statement;
  assert.deepEqual(statements[0].Action, ['logs:CreateLogStream', 'logs:PutLogEvents']);
  assert.deepEqual(statements[0].Resource, {
    'Fn::Sub': 'arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/mcp-admin-${Environment}:log-stream:*',
  });
  const [condition, xray, none] = statements[1]['Fn::If'];
  assert.equal(condition, 'TracingActive');
  assert.deepEqual(xray.Action, ['xray:PutTraceSegments', 'xray:PutTelemetryRecords']);
  assert.equal(xray.Resource, '*');
  assert.deepEqual(none, { Ref: 'AWS::NoValue' });
  assert.deepEqual(template.Conditions.TracingActive, { 'Fn::Or': [
    { 'Fn::Equals': [{ Ref: 'TracingMode' }, 'Active'] },
    { 'Fn::Equals': [{ Ref: 'Environment' }, 'production'] },
  ] });
});

test('admin deploy inputs are only the environment, the release and the nonproduction tracing opt-in; the issuer is read from access at runtime', () => {
  assert.deepEqual(Object.keys(template.Parameters).sort(), ['Environment', 'ReleaseId', 'TracingMode']);
  assert.deepEqual(template.Resources.Function.Properties.Tracing, { 'Fn::If': ['TracingActive', 'Active', 'PassThrough'] });
  const variables = template.Resources.Function.Properties.Environment.Variables;
  assert.equal(variables.ADMIN_ISSUER, undefined);
  const ssmResources = JSON.stringify(template.Resources.Role.Properties.Policies[0].PolicyDocument.Statement[1].Resource);
  assert.equal(ssmResources.includes('/access/cognito-issuer'), true);
});

test('admin role keeps no Cognito or DynamoDB permissions and reaches only the billing and access aliases', () => {
  const role = JSON.stringify(template.Resources.Role);
  for (const forbidden of ['cognito-idp:', 'dynamodb:', 'kms:', 'stripe']) assert.equal(role.includes(forbidden), false);
  assert.equal(JSON.stringify(template.Resources.Role).includes(':function:mcp-billing-'), true);
  assert.equal(JSON.stringify(template.Resources.Role).includes(':function:mcp-access-'), true);
});
