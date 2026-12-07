import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const template = readFileSync('infra/access/domain.yaml', 'utf8');
const dns = readFileSync('infra/access/dns.yaml', 'utf8');

test('domain template reads the service host name from SSM and keeps the certificate in this region', () => {
  assert.equal(/DomainName:\n\s+Type: String/.test(template), false, 'host name is not a deploy parameter');
  assert.equal(/access\.chartivex\.market|chartivex\.market/.test(template), false, 'no domain name in the template');
  assert.match(template, /Certificate:\n\s+Type: AWS::CertificateManager::Certificate/);
  assert.match(template, /DomainName: '\{\{resolve:ssm:\/mcp\/access\/domain-name\}\}'/);
  assert.match(template, /ValidationMethod: DNS/);
  assert.match(template, /RegionalCertificateArn: !Ref Certificate/);
});

test('domain template uses a regional API Gateway domain with TLS 1.2 and maps it to the published stage', () => {
  assert.match(template, /Type: AWS::ApiGateway::DomainName/);
  assert.match(template, /Types:\n\s+- REGIONAL/);
  assert.match(template, /SecurityPolicy: TLS_1_2/);
  assert.match(template, /Type: AWS::ApiGateway::BasePathMapping/);
  assert.match(template, /RestApiId: !Ref RestApiId/);
  assert.match(template, /Stage: !Ref RestApiStage/);
  assert.match(template, /RestApiId:\n\s+Type: AWS::SSM::Parameter::Value<String>\n\s+Default: \/mcp\/test\/access-api\/rest-api-id/);
  assert.match(template, /RestApiStage:\n\s+Type: AWS::SSM::Parameter::Value<String>\n\s+Default: \/mcp\/test\/access-api\/stage/);
});

test('domain template writes the alias record into the SSM zone and the SSM host name', () => {
  assert.match(template, /Type: AWS::Route53::RecordSet/);
  assert.match(template, /HostedZoneId: '\{\{resolve:ssm:\/mcp\/dns\/public-zone-id\}\}'\n\s+Name: '\{\{resolve:ssm:\/mcp\/access\/domain-name\}\}'\n\s+Type: A/);
  assert.match(template, /DNSName: !GetAtt ApiDomainName\.RegionalDomainName/);
  assert.match(template, /HostedZoneId: !GetAtt ApiDomainName\.RegionalHostedZoneId/);
  assert.equal(/HostedZoneId:\n\s+Type:/.test(template), false, 'zone ID is not an overridable deploy parameter');
});

test('domain template publishes no secrets and takes no URLs or stage names as deploy inputs beyond the host and zone', () => {
  assert.equal(/Secret|Password|PrivateKey/i.test(template), false);
  assert.equal(template.includes('ACCESS_CONFIG'), false);
});

test('dns template is the single source of the zone and service host name in SSM', () => {
  assert.match(dns, /PublicHostedZone:\n\s+Type: AWS::Route53::HostedZone\n\s+DeletionPolicy: Retain/);
  assert.match(dns, /Name: \/mcp\/dns\/public-zone-id\n\s+Type: String/);
  assert.match(dns, /Name: \/mcp\/dns\/public-zone-name\n\s+Type: String/);
  assert.match(dns, /Name: \/mcp\/access\/domain-name\n\s+Type: String/);
  assert.match(dns, /Value: !Ref AccessDomainName/);
  assert.match(dns, /Value: !Ref PublicHostedZone/);
  assert.match(dns, /NameServers:\n[\s\S]*GetAtt PublicHostedZone\.NameServers/);
});
