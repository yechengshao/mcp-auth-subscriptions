# Access implementation and next steps

This implementation increment now includes the local OAuth/session coordinator,
token exchange and refresh use cases, request-driven subscriber provisioning,
browser onboarding, and paid subscription management with quote-gated upgrades.
Cloud deployment, native integration acceptance, the REST gateway/cutover and
durable recovery acceptance remain unfinished.

The authorizer targets the managed Node.js 24.x ARM64 runtime. It is built and packaged with AWS SAM
(`sam build` bundles `authorizer/handler.ts` with esbuild; `sam package` uploads the bundle); the access HTTP runtime remains image-based.

| Implemented code | Responsibility |
|---|---|
| authorizer/handler.ts | Direct REST REQUEST Lambda; exact ARN, JWT signature/claims/scope and usage-key response |
| security/service-token.ts | Shared closed service-token claims and lifetime/subscription bounds |
| security/jwks.ts | Public-only RSA JWKS validation, bounded fixed-source cache and unknown-kid refresh |
| access/signing.ts | KMS-backed RS256 signing (digest-only `kms:Sign`) with a cached public-key verification check |
| access/store.ts | Strong access/entitlement reads, access-only conditional transactions and profile race recovery |
| access/usage_bindings.ts | Port-driven subscriber key provisioning, plan association/migration, revision checks and uncertain-effect recovery |
| access/adapters/api-gateway.ts | Native API Gateway SDK adapter with one-attempt mutations and exact read-back only for recovery/conflict cases |
| access/provisioning.ts | Validated composition root for provisioner, deployed REST target and bounded SDK/work budgets |
| access/tokens.ts and access/grants.ts | One-use code exchange, paid-bound signed tokens, rotating refresh families and revocation |
| access/onboarding.ts | Idempotent plan/checkout continuation, payment status, activation and original callback resume |
| access/management.ts | Owner-scoped subscription management, server-priced upgrade quotes, upgrade confirmation, support-only financial requests and post-payment binding activation |
| access/http/ | Thin Express inbound adapters for OAuth, session, onboarding and billing browser routes |
| access/handler.ts | Lambda composition root wiring DynamoDB, Cognito, KMS signing, billing alias and API Gateway ports |
| infra/access/auth.yaml | Retained Cognito create-mode pool, admin-only enrollment, public code-flow client and fixed callbacks |
| infra/access/storage.yaml | Retained on-demand AccessState, selective TTL and exact item-action policy |
| infra/access/authorizer.yaml | SAM function (esbuild bundle, managed Node.js 24.x ARM64) with auto-published `live` alias and telemetry-only role; no gateway or public invoke grant |
| infra/access/runtime.yaml | Access container Lambda, scoped dependency IAM, X-Ray configuration and retained version/alias |

The browser management routes use the same verified Cognito session and CSRF
mechanism as onboarding. Upgrade amounts come from Billing's immutable quote; the
browser can only confirm the returned quote ID. The entitlement projection carries
the stable application `subscription_id`, so Access can make an owner-scoped Billing
call without reading payment records. After verified payment, a bounded management
status request reuses the subscriber key and applies the current usage plan; a closed
page can resume on a later management login. Downgrade, cancellation, refund and
ambiguous-credit cases only display the configured support contact.

## Local verification

Run `npm ci` and `npm run check` at the repository root. The authorizer template test
checks the SAM template, its esbuild entry point, the alias wiring and the absence of
hand-published artifact parameters. `npm ci` installs `esbuild` as a dev dependency;
the build also needs the AWS SAM CLI (`aws-sam-cli`) on the PATH. Build the authorizer locally with:

```sh
npm run build:authorizer
```

The output is `.aws-sam/build/`. This is local build evidence only. No artifact
publication, cloud deployment or live AWS/provider request has run.

## Separate publication setup

`infra/access/publication.yaml` prepares two independent publisher identities:
one can push immutable, scan-on-push Access images to its retained ECR repository;
the other can add authorizer SAM packages only under the versioned S3 prefix
`access/authorizer/*`. Neither publisher can deploy Lambda, change a gateway,
read/write application data, publish Billing artifacts, or alter the other
component's artifacts. The template reuses the account's existing GitHub OIDC
provider and does not create a duplicate provider.

Before running either workflow, an operator must deploy that publication template
and create the GitHub `access-publish` and `authorizer-publish` environments. In
GitHub, restrict both environments to `main` and configure required reviewers if
desired. Set these environment variables from the template outputs and approved
immutable build configuration:

| GitHub environment | Variables | Environment secret |
|---|---|---|
| `access-publish` | `ACCESS_ECR_REPOSITORY_URI`, `AWS_REGION`, `NODE_BUILD_IMAGE`, `LAMBDA_RUNTIME_IMAGE` | `ACCESS_PUBLISH_ROLE_ARN` |
| `authorizer-publish` | `AUTHORIZER_ARTIFACT_BUCKET`, `AWS_REGION` | `AUTHORIZER_PUBLISH_ROLE_ARN` |

Manually dispatch **Publish Access Lambda image** or **Publish authorizer SAM
package** from `main` with a new release label. Each workflow runs the required
checks and produces evidence with its source commit and immutable digest or S3
object version. A ZIP upload uses a unique workflow-attempt key and the version ID
returned by S3, so the Lambda renderer can pin the precise object. These workflows
were run earlier for the access image and the earlier authorizer ZIP (see the status table in
`authentication-api-access.md`); that ZIP run predates the SAM migration. They do not deploy an Access Lambda, activate an
authorizer version, or change API Gateway.

## Authorizer configuration for later deployment

The authorizer is built and packaged by AWS SAM. `infra/access/authorizer.yaml` is a SAM
template (`Transform: AWS::Serverless-2016-10-31`) whose function uses `BuildMethod: esbuild`
with entry point `authorizer/handler.ts`. `sam build` bundles the handler and its shared
modules, and `sam package` uploads the bundle to the release prefix and writes a packaged
template that points at it.

```sh
npm run build:authorizer
sam package --template-file .aws-sam/build/template.yaml \
  --s3-bucket 'mcp-release-artifacts' --s3-prefix 'authorizer/test/REPLACE_WITH_RELEASE' \
  --output-template-file /tmp/authorizer-packaged.json
sam deploy --template-file /tmp/authorizer-packaged.json --stack-name 'mcp-authorizer-test' \
  --capabilities CAPABILITY_IAM --parameter-overrides \
  Environment=test FunctionName='REPLACE_WITH_FUNCTION_NAME' ReleaseId='REPLACE_WITH_RELEASE_ID'
```

Provide FunctionName, Environment and ReleaseId. The template creates its own telemetry policy,
scoped to the `/aws/lambda/<FunctionName>` log streams, and reads no observability output. The
observability stack creates that log group, so a new environment deploys observability first. When
updating an environment that still holds the older policies, deploy this stack first so it detaches
them; observability can then remove them. `ReleaseId` sets `MCP_RELEASE`; use a new value for each
release. SAM publishes a new Lambda version when the bundled code changes and moves the
`live` alias to it. The template takes no artifact location or hash inputs. The deployment
identity needs write access to the release prefix for `sam package` and the permissions
`sam deploy` requires; the Lambda execution role needs no artifact access. The function name must match the log group observability creates. `TracingMode` is an optional
nonproduction opt-in (default PassThrough); production always traces. Do not substitute a
storage/signing/billing policy. No Function URL exists.

The authorizer's route list is code (`authorizer/handler.ts`): `POST mcp` and
`GET health`, each requiring `mcp:invoke`. Gateway-owned invoke permission, REQUEST identity
source, TTL 0, AUTHORIZER key source and paid REST methods are owned by `infra/access/gateway.yaml`, deployed
2026-11-26.

`infra/access/auth.yaml` always creates a new user pool. It never reuses or modifies an
existing pool, so no read-only comparison is needed.

The authorizer's route list is code (`authorizer/handler.ts`): `POST mcp` and
`GET health`, each requiring `mcp:invoke`. The authorizer matches the request's method
and path to that list and checks the token's scope; it does not check the account,
region, REST API ID or stage (amendment 2026-11-26 in `specs/002-authentication-api-access/contracts/authorization.md`).
The authorizer permits no ANY or path wildcard. Public OAuth/discovery and Stripe routes
must not use this paid authorizer.

The JWKS is served by the access runtime at `<issuer>/jwks.json` and is derived from
the KMS signing key ARN. Its shape is
`{"keys":[{"kty":"RSA","kid":"YOUR_KEY_ID","alg":"RS256","use":"sig","n":"BASE64URL_MODULUS","e":"AQAB"}]}`.
Up to ten unique opaque key IDs and RSA 2048–8192-bit keys are accepted. No private
RSA fields, octet keys, certificate/key URLs or token-supplied key source is used.
The service-token header is RS256 with kid and typ=at+jwt. Cache age is at most
300 seconds; HTTP fetches abort after three seconds and cap bodies at 32 KiB.
Unknown-key refresh/negative caching is bounded and rate-limited. Publish and
verify new public keys before switching signers, allow for cache propagation,
and retain old public keys for at least 3600+30 seconds after last possible old
issuance, including deployment/cache overlap and rollback.

Invalid credentials produce Unauthorized; a signed token lacking route scope
returns an exact Deny policy. Trusted-key failures remain infrastructure failures,
not evidence that a valid token was correctly rejected. Logs contain sanitized
operation/correlation/native AWS tracking metadata, never bearer/usage keys.

## Signing and state adapters

The access signer accepts only an exact KMS key ARN. `infra/access/signing.yaml` creates a
retained RSA 2048 `SIGN_VERIFY` key with alias `alias/mcp-access-signing` and publishes
its ARN to `/mcp/<env>/access/signing-key-arn`; no operator generates or handles private
key material. At runtime the access service reads that ARN, calls `GetPublicKey` on it,
derives the public JWK and a stable `kid`, and caches the JWK in execution-environment
memory (no time-based refresh). The ARN is read once per environment, so a changed
parameter takes effect in new environments after a runtime redeploy. A failed read is
not cached and fails the request. `/jwks.json` publishes the same derived JWK. `Sign` (`RSASSA_PKCS1_V1_5_SHA_256`,
`MessageType` `DIGEST`) runs for each token, sending only a SHA-256 digest of the JWS
signing input. IAM grants belong to access alone: `kms:Sign` (conditioned on the
algorithm), `kms:GetPublicKey` on the exact key ARN, and `ssm:GetParameter` on
`/mcp/<env>/access/signing-key-arn`. The parameter is a Standard String, so no
`kms:Decrypt` is needed.

Concurrent public-key fetches share one three-second attempt, and each KMS call has the
same deadline. A failed fetch stops signing and publishing; it never signs with a stale
or unverified key. Public-key publishing uses the JWK derived from the same ARN.
Signing is **not** proof of paid eligibility: `AccessTokens` validates code/grant,
entitlement and configured binding, then commits consumption/rotation with current
revision guards before releasing credentials. Do not consume a credential just to
load a key; dependency outages must not become replay revocations.

The access state adapter writes only AccessState. BillingEntitlements participates
only in strongly consistent reads and transaction ConditionCheck operations.
Profiles and bindings have no TTL. Codes/refresh/session namespaces and selective
cleanup follow the existing access storage contract. SDK errors retain retry
semantics and are sanitized by the shared telemetry boundaries.

Both runtimes use DynamoDB transactions. IAM authorization is scoped by the
item-level actions on each participating table; there is no separate
`dynamodb:TransactWriteItems` IAM action. Access has only GetItem and
ConditionCheckItem on the entitlement projection, with no PutItem or UpdateItem
permission there. Billing owns the entitlement write and transaction that commits
it with billing state.

## Access provisioning increment

The provisioning use case now stores a stable random candidate key in the subscriber binding before calling API Gateway, creates or reuses the native key, and associates it with the purchased usage plan. Renewals with the same mapping update the entitlement snapshot without another AWS mutation; tier upgrades reuse the same key and move its usage-plan association after checking the current entitlement. Successful mutation responses are persisted with a conditional check against the billing-owned entitlement revision. Routine successful setup does not issue a read-back probe.

Transient definite failures preserve the candidate and provide bounded retry state. An unknown CreateApiKey response is reconciled by the exact deterministic key name and persisted value. An uncertain result that cannot be resolved is held in `repair_required`; the code does not blindly create a second key or repeat a possibly live association mutation. API Gateway client retries are disabled, reads/page counts are bounded, and failures are sanitized through the native CloudWatch/X-Ray dependency boundary. Local fixtures exercise key reuse, upgrade movement, entitlement revision changes and uncertain create/remove/association outcomes.

The onboarding status and resume use cases call this provisioner after checking
current billing-owned eligibility. The Lambda composition and least-privilege IAM
policy are now present. The API-key value is returned only to token issuance and is
never rendered to the browser or written to logs. Native AWS mutations remain
idempotent and recover uncertain outcomes; local tests do not prove propagation or
live AWS behavior. Container build, deployment and live API Gateway acceptance are
still pending.

## OAuth and onboarding implementation

The runtime composes discovery metadata, Cognito login/callback, shared browser
sessions, token/revocation handlers and onboarding controllers through the
`OAuthExtension`. HTTP modules remain thin adapters over session, token and
onboarding use cases; DynamoDB, Cognito, KMS, billing Lambda and API Gateway are
outbound adapters selected at startup. The status poll is a same-origin,
CSRF-protected `POST`; the browser return never trusts Stripe query parameters and
uses a top-level resume `POST` before the 303 to the registered AI callback.

The tests cover registered-client/PKCE validation, callback state binding,
session rotation, cancellation, CSRF, metadata readiness, idempotent Checkout
recovery, payment-pending and activation-ready transitions, original-state callback
issuance, one-use code exchange, refresh rotation/replay revocation, provisioning
retries and a simulated payment-to-refresh journey. The Cognito HTTP exchange,
Stripe events, DynamoDB conditional transactions and API Gateway mutations are
simulated locally; no end-to-end live provider or host behavior is established.

The container definition and Lambda runtime template are present. A local Docker
daemon is unavailable in this environment, so the ARM64 image has not been built or
smoke-tested here. The authorizer SAM build check is local and separate. No
artifact has been published, no AWS resource has been deployed, and live client,
host, webhook, usage-plan and X-Ray delivery checks remain pending. Billing
implementation/setup is documented separately in [billing setup](billing-setup.md).

## Read-only REST cutover preparation

`scripts/prepare_gateway_cutover.ts` validates a manually collected manifest of the
legacy HTTP endpoint, target REST deployment, exact version-alias integrations and
rollback prerequisites. It emits a review artifact marked as unexecuted and does
not query AWS, modify either gateway, publish artifacts or change client settings.
The old endpoint must remain secured and retained, and a rollback plan plus client
configuration backup digest are required.

```sh
npm run prepare:gateway-cutover -- /path/to/reviewed-cutover-input.json
```

Use current independently verified cloud values as input; the validator cannot
prove that a manually supplied manifest matches AWS. It rejects duplicate or
catch-all routes, wrong-owner aliases and an unprotected MCP/health integration.
The actual REST gateway template and live cutover remain separate unfinished work.

To build the Access image locally, use the Dockerfile directly with immutable
Node.js 24 build and ARM64 Lambda runtime references pinned by SHA-256 digest.
This does not push to ECR or deploy. The release workflow
(`.github/workflows/publish-access-image.yml`) runs the same Dockerfile, validates
the pins itself, and writes the release evidence:

```sh
docker buildx build --platform linux/arm64 --load \
  --build-arg 'NODE_BUILD_IMAGE=node:24-bookworm-slim@sha256:REPLACE_WITH_64_HEX_DIGEST' \
  --build-arg 'LAMBDA_RUNTIME_IMAGE=public.ecr.aws/lambda/nodejs:24-arm64@sha256:REPLACE_WITH_64_HEX_DIGEST' \
  --tag 'access-local:REPLACE_WITH_RELEASE' \
  --file access/Dockerfile .
```

After a separately authorized publish, use the ECR repository URI **with its
registry digest** as `ImageUri` for `infra/access/runtime.yaml`. A local Docker
image ID is not an ECR digest.

Billing workflows now depend on repository, queue, payment-provider and telemetry dependencies rather than concrete AWS or Stripe adapters. Webhook transport validation stays in the handler; verified-event deduplication and reconciliation run in `BillingService`. Shared schema primitives, identity partitioning, canonical JSON and the billing-owned entitlement projection live in `contracts/`, so Access no longer imports Billing implementation modules. Persistence rows remain an explicit shared storage contract; packaged and live adapter acceptance is still pending.
