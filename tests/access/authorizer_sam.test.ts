import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTemplate } from '../support/template.js';

const template = loadTemplate('infra/access/authorizer.yaml');
const fn = template.Resources.Function;

test('authorizer template is a SAM template that builds the handler from source with esbuild', () => {
  assert.equal(template.Transform, 'AWS::Serverless-2016-10-31');
  assert.equal(fn.Type, 'AWS::Serverless::Function');
  assert.equal(fn.Metadata.BuildMethod, 'esbuild');
  assert.deepEqual(fn.Metadata.BuildProperties.EntryPoints, ['authorizer/handler.ts']);
  assert.equal(fn.Metadata.BuildProperties.Format, 'cjs');
  assert.equal(fn.Properties.CodeUri, '../..');
  assert.equal(fn.Properties.Handler, 'handler.handler');
  assert.equal(fn.Properties.Runtime, 'nodejs24.x');
  assert.deepEqual(fn.Properties.Architectures, ['arm64']);
});

test('authorizer publishes its live alias through SAM and keeps the consumer parameter', () => {
  assert.equal(fn.Properties.AutoPublishAlias, 'live');
  assert.deepEqual(template.Resources.AliasParameter.Properties.Value, { Ref: 'FunctionAliaslive' });
  assert.deepEqual(template.Outputs.AuthorizerAliasArn.Value, { Ref: 'FunctionAliaslive' });
});

test('authorizer keeps its telemetry-only role, environment and derived tracing', () => {
  assert.deepEqual(template.Resources.Role.Properties.ManagedPolicyArns, [{ Ref: 'AuthorizerTelemetryPolicy' }]);
  assert.deepEqual(fn.Properties.Tracing, { 'Fn::If': ['TracingActive', 'Active', 'PassThrough'] });
  assert.deepEqual(Object.keys(fn.Properties.Environment.Variables), ['MCP_SERVICE', 'MCP_ENVIRONMENT', 'MCP_RELEASE']);
});

test('authorizer no longer reads a hand-published ZIP location or pins a hand-computed hash', () => {
  for (const removed of ['ArtifactBucket', 'ArtifactKey', 'ArtifactVersion', 'PackageSha256']) {
    assert.equal(template.Parameters[removed], undefined, removed);
  }
  assert.equal(template.Resources.Version, undefined);
  assert.equal(JSON.stringify(template).includes('artifact-sha256'), false);
});
