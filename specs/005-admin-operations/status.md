# Status and History: Admin Operations

Dated decisions and local evidence for [spec 005](spec.md). Requirements live in the spec and contract only.

## Decisions

- **2026-12-07, owner decision**: operator revocation is a separate admin service and the fifth Lambda. It holds no Cognito or DynamoDB permissions.
- **2026-12-07, owner decision**: access owns the Cognito admin calls through native `disableUser`; billing owns `revokeEntitlement`.
- **2026-12-07, design decision**: no `revokeSubject`. Revoking token families would not end already-issued access JWTs, and refresh already re-checks billing eligibility, so a family revoke adds no protection. Access JWTs stay valid to `exp`, as [002 authorization](../002-authentication-api-access/contracts/authorization.md) states.
- **2026-12-07, design decision**: billing alias ARNs are read from SSM and must match the convention ARN. This check detects drift. It does not allow renaming a function.
- **2026-12-08, design decision**: the admin log group and telemetry policy live in `infra/admin/runtime.yaml`, not in the observability stack. The admin service deploys without the observability stack and without its outputs.
- **2026-12-08, design decision**: admin reads the access Cognito issuer from SSM at runtime. Its deploy inputs are `Environment`, `ReleaseId` and `TracingMode`, and production always traces. The use case is in `admin/revoke-user.ts`, separate from the AWS adapters in `admin/handler.ts`.

## Local evidence (not deployed)

- Typecheck clean; 410 tests pass on Node 24, including the admin order, refusal, alias and redaction tests.
- `infra/admin/runtime.yaml`, `infra/admin/publication.yaml`, `infra/access/publication.yaml` and `infra/observability/template.yaml` pass `sam validate --lint`.
- The admin zip builds with `npm run build:admin`.

## Not run

- Deploy the admin publication stack and the access publication stack, which removes the unused revocation role. The observability stack is not needed for admin.
- Create the `admin-publish` GitHub environment, variable and secret.
- Publish an `admin-…` release and deploy `mcp-admin-runtime-test`.
- Live: refused refresh and sign-in after revocation, and one Cognito user disabled. CloudWatch and X-Ray delivery for the admin function.
