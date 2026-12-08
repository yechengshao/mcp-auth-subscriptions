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
- **2026-12-08, owner decision**: a rerun of an old revocation after a new purchase still ends the new term. This is the documented operator rule in the contract's repeat behaviour. Binding the revoke to a subscription ID is deferred until revokes are rerun routinely.
- **2026-12-08, correction**: the admin template description now says admin signs the user out and the user stays enabled. The text-only change shipped as `admin-2026-12-08.4`.

## Evidence

- Typecheck clean; 434 tests pass on Node 24, including the billing-then-access revocation, refusal, alias and redaction tests, access's sign-out-only native operation, and a purchase after revocation that activates a new term. That purchase test fails with `paid_term_conflict` without the activation fix.
- `infra/admin/runtime.yaml`, `infra/admin/publication.yaml`, `infra/access/publication.yaml` and `infra/observability/template.yaml` pass `sam validate --lint`.
- The admin zip builds with `npm run build:admin`.
- Deployed to test on 2026-12-08 from commit `58765b5` on `main`. Access and billing were built from `915a8d0`.
  - Access `access-2026-12-08.2`, live alias version 24.
  - Billing `billing-2026-12-08.2`, live alias version 11.
  - Admin `admin-2026-12-08.4`, live alias version 3.
  - The earlier `access-2026-12-08.1` and `billing-2026-12-08.1` tags were built from older commits and were not reused, because ECR tags are immutable.
- Deploy order held: access, then billing, then admin. Admin sends `signOutUser`, which access must accept first.
- The test subscriber's Cognito user was re-enabled on 2026-12-08 at 21:00 UTC after the earlier disable.
- A revocation of the test subscriber returned `revoked` at 21:04:23 UTC. A new basic term activated at 21:05:26 UTC (revision 5), as shown by the entitlement record.
- The unattributed `/token` call at 16:28:31 UTC was a normal refresh-token rotation for the owner's own Cognito account, served by `access-2026-12-08.1`. It was not related to the revocation.

## Not verified

- Live refused refresh after revocation, checked directly against the endpoints. The owner ran a sign-in test and reported it correct, but no recorded test run covers the refused refresh itself.
- CloudWatch and X-Ray delivery for the admin function.
- Subscription-bound revocation, which is deferred (see the decision above).
