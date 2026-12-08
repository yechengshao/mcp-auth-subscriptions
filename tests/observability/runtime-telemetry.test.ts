import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTemplate } from '../support/template.js';

// Each function runtime owns its telemetry policy, scoped to its own log streams, and derives tracing
// from its environment. No runtime reads a telemetry value from another stack.
const load = (file: string): any => loadTemplate(file);

const functionRuntimes = [
  { file: 'infra/access/runtime.yaml', policy: 'AccessTelemetryPolicy', tracing: (t: any) => t.Resources.Function.Properties.TracingConfig.Mode },
  { file: 'infra/access/authorizer.yaml', policy: 'AuthorizerTelemetryPolicy', tracing: (t: any) => t.Resources.Function.Properties.Tracing },
  { file: 'infra/billing/runtime.yaml', policy: 'BillingTelemetryPolicy', tracing: (t: any) => t.Resources.Function.Properties.TracingConfig.Mode },
];

const tracingActive = { 'Fn::Or': [
  { 'Fn::Equals': [{ Ref: 'TracingMode' }, 'Active'] },
  { 'Fn::Equals': [{ Ref: 'Environment' }, 'production'] },
] };

test('each function runtime attaches its own telemetry policy and reads no telemetry value from observability', () => {
  for (const { file, policy } of functionRuntimes) {
    const template = load(file);
    assert.equal(template.Parameters.TelemetryPolicyArn, undefined, file);
    assert.equal(template.Parameters.LambdaTracingMode, undefined, file);
    assert.equal(JSON.stringify(template).includes('ImportValue'), false, file);
    assert.equal(template.Resources[policy]?.Type, 'AWS::IAM::ManagedPolicy', file);
    const roles = Object.values(template.Resources).filter((resource: any) => resource.Type === 'AWS::IAM::Role') as any[];
    assert.ok(roles.some(role => role.Properties.ManagedPolicyArns?.some((arn: unknown) => JSON.stringify(arn) === JSON.stringify({ Ref: policy }))), file);
  }
});

test('each telemetry policy grants only its own function log streams and conditional export-only X-Ray rights', () => {
  for (const { file, policy } of functionRuntimes) {
    const telemetry = load(file).Resources[policy];
    const statements = telemetry.Properties.PolicyDocument.Statement;
    assert.equal(statements.length, 2, file);
    assert.deepEqual(statements[0].Action, ['logs:CreateLogStream', 'logs:PutLogEvents'], file);
    assert.deepEqual(statements[0].Resource, { 'Fn::Sub': 'arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${FunctionName}:log-stream:*' }, file);
    const [condition, xray, none] = statements[1]['Fn::If'];
    assert.equal(condition, 'TracingActive', file);
    assert.deepEqual(xray, { Effect: 'Allow', Action: ['xray:PutTraceSegments', 'xray:PutTelemetryRecords'], Resource: '*' }, file);
    assert.deepEqual(none, { Ref: 'AWS::NoValue' }, file);
    const text = JSON.stringify(telemetry);
    for (const forbidden of ['dynamodb:', 'lambda:InvokeFunction', 'ssm:', 'kms:']) assert.equal(text.includes(forbidden), false, `${file} ${forbidden}`);
  }
});

test('each function derives its tracing from the environment and keeps TracingMode only as the nonproduction opt-in', () => {
  for (const runtime of functionRuntimes) {
    const template = load(runtime.file);
    assert.deepEqual(template.Conditions.TracingActive, tracingActive, runtime.file);
    assert.deepEqual(runtime.tracing(template), { 'Fn::If': ['TracingActive', 'Active', 'PassThrough'] }, runtime.file);
    assert.deepEqual(template.Parameters.TracingMode.AllowedValues, ['Active', 'PassThrough'], runtime.file);
    assert.equal(template.Parameters.TracingMode.Default, 'PassThrough', runtime.file);
  }
});

test('the gateway stage traces in production by derivation, with TracingEnabled as the nonproduction opt-in', () => {
  const gateway = load('infra/access/gateway.yaml');
  assert.deepEqual(gateway.Conditions.TracingActive, { 'Fn::Or': [
    { 'Fn::Equals': [{ Ref: 'TracingEnabled' }, 'true'] },
    { 'Fn::Equals': [{ Ref: 'Environment' }, 'production'] },
  ] });
  assert.deepEqual(gateway.Resources.Stage.Properties.TracingEnabled, { 'Fn::If': ['TracingActive', true, false] });
});
