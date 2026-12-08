# Status and History: Admin Operations

Dated decisions and local evidence for [spec 005](spec.md). Requirements live in the spec and contract only.

## Decisions

- **2026-12-07, owner decision**: operator revocation is a separate admin service and the fifth Lambda. It holds no Cognito or DynamoDB permissions.
- **2026-12-07, owner decision**: access owns the Cognito admin calls through native `disableUser`; billing owns `revokeEntitlement`.
- **2026-12-07, design decision**: no `revokeSubject`. Revoking token families would not end already-issued access JWTs, and refresh already re-checks billing eligibility, so a family revoke adds no protection. Access JWTs stay valid to `exp`, as [002 authorization](../002-authentication-api-access/contracts/authorization.md) states.
- **2026-12-07, design decision**: billing alias ARNs are read from SSM and must match the convention ARN. This check detects drift. It does not allow renaming a function.
- **2026-12-08, design decision**: the admin log group and telemetry policy live in `infra/admin/runtime.yaml`, not in the observability stack. The admin service deploys without the observability stack and without its outputs.
- **2026-12-08, owner decision**: revocation does not disable the Cognito user. It ends the paid term in billing only, so the subscriber can sign in again and buy a new plan. Superseded later on 2026-12-08: admin signs the user out through access's `signOutUser`.
- **2026-12-08, owner decision (supersedes the 12-08 decision that left Cognito unchanged)**: revocation ends the paid term in billing, then signs the user out of Cognito through access's `signOutUser`. The Cognito user stays enabled. The subscriber's next refresh fails, and their next sign-in opens the plan page. Access's `disableUser` is renamed `signOutUser` and no longer disables users. The access role loses `AdminDisableUser` in the template.
- **2026-12-08, design decision**: a new paid term replaces a revoked entitlement. Activation used to reject any new payment while the old `valid_until` was in the future, so a re-purchase would have stalled at `paid_term_conflict`. The conflict check now applies only to an allowed entitlement.
- **2026-12-08, design decision**: admin reads the access Cognito issuer from SSM at runtime. Its deploy inputs are `Environment`, `ReleaseId` and `TracingMode`, and production always traces. The use case is in `admin/revoke-user.ts`, separate from the AWS adapters in `admin/handler.ts`.

## Local evidence (not deployed)

- Typecheck clean; 434 tests pass on Node 24, including the billing-then-access revocation, refusal, alias and redaction tests, and access's sign-out-only native operation, and a purchase after revocation that activates a new term. That purchase test fails with `paid_term_conflict` without the activation fix.
- `infra/admin/runtime.yaml`, `infra/admin/publication.yaml`, `infra/access/publication.yaml` and `infra/observability/template.yaml` pass `sam validate --lint`.
- The admin zip builds with `npm run build:admin`.

## Not run

- Deploy the admin publication stack and the access publication stack, which removes the unused revocation role. The observability stack is not needed for admin.
- Create the `admin-publish` GitHub environment, variable and secret.
- Publish an `admin-…` release and deploy `mcp-admin-runtime-test`.
- Live: refused refresh and token issuance after revocation, the Cognito refresh token ended, a new sign-in opens the plan page, and a new purchase after revocation activates a new term. CloudWatch and X-Ray delivery for the admin function.
- Infrastructure: the template no longer gives the access role `cognito-idp:AdminDisableUser`. The access template change and the admin change are not deployed. Deploy access before admin, because admin now sends `signOutUser`.
- The test subscriber was disabled in Cognito by the earlier revocation. Re-enabling it is a manual Cognito change and has not been done.
