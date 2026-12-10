# Deployment runbook: access and billing

Use this runbook to deploy the access and billing stacks into a new AWS account, or
to repeat a deployment. It covers the manual steps (see [manual steps](manual-steps.md))
and the order the stacks must be deployed in. It contains no secrets and no
account-specific values: fill those in from your own account.

## 0. Rules

- Every AWS resource is created from a template in `infra/`. Do not create resources
  by hand, except SecureString parameters, which CloudFormation cannot create.
- Deploy inputs come from the approved path (the publication workflows and their
  repository variables). Local shells are for inspection and for the commands below
  when the approved path is not available, with explicit approval.
- Never paste secret keys, webhook secrets or passwords into chat or into command
  arguments. Pass only parameter names or ARNs.
- Every live action needs explicit approval. Record each approval, the stack name and
  the outputs in your deployment log.

## 0a. Parameter naming

Stacks that produce a value other stacks need publish it as an SSM String parameter
named `/mcp/<environment>/<component>/<name>`, for example `/mcp/test/billing/alias-arn`.
Consumers read the parameter by name instead of receiving the value at deploy time.
Parameters are created by the same template that owns the resource, so they change
with it. Only non-secret values belong here; secrets stay in SecureString parameters.
This is the Service Decoupling principle in the project constitution (section
"Service Decoupling", version 1.7.0).

Published parameters (`<env>` is `test` for now):

| Parameter | Published by | Deployed state |
|---|---|---|
| `/mcp/<env>/billing/alias-arn` | `infra/billing/runtime.yaml` | Live (`mcp-billing-test`) |
| `/mcp/<env>/billing/state-table-name` | `infra/billing/storage.yaml` | Live (`mcp-billing-storage`) |
| `/mcp/<env>/billing/entitlements-table-name` | `infra/billing/storage.yaml` | Live (`mcp-billing-storage`) |
| `/mcp/<env>/billing/state-stream-arn` | `infra/billing/storage.yaml` | Live (`mcp-billing-storage`) |
| `/mcp/<env>/access/alias-arn` | `infra/access/runtime.yaml` | Deployed 2026-11-26 (`mcp-access-runtime-test`) |
| `/mcp/<env>/authorizer/alias-arn` | `infra/access/authorizer.yaml` | Deployed 2026-11-26 (`mcp-authorizer-test`) |
| `/mcp/<env>/access-api/usage-plan-id` | `infra/access/gateway.yaml` | Deployed 2026-11-26 (`mcp-access-gateway-test`) |

| `/mcp/<env>/access/state-table-name` | `infra/access/storage.yaml` | Live (`mcp-access-storage`) |
| `/mcp/<env>/access/signing-key-arn` | `infra/access/signing.yaml` | Live (`mcp-access-signing`) |
| `/mcp/<env>/access/user-pool-arn` | `infra/access/auth.yaml` | Not yet deployed; deploy `mcp-access-auth` before `mcp-access-runtime-test` |
| `/mcp/<env>/alarms/topic-arn` | `infra/observability/alarm-topic.yaml` | Live (`mcp-alarms-test`) |

Not yet published: alarm topic and observability policy ARNs.

## 0b. Production account (decided, steps 3 and 4 open)

Status: option B decided 2026-12-09. Infrastructure changes made for this decision are listed under Bootstrap record. Open steps are listed after it.

Current state (checked live on 2026-12-10 in the management account; stacks and SSM parameters in
the member accounts were not inspected): the test stacks and the production mail stack (`mcp-mail`,
`Environment=production`) run in the management account of the AWS Organization. The organization has
three accounts: the management account, `chartivex-market` in the `production` OU, and
`tradingview-chat` in the `non-production` OU. Both OUs have their guardrail policy attached, with AWS's default `FullAWSAccess` alongside it
(checked live on 2026-12-10). No parameters exist under
`/mcp/production/` in the management account.

Options:

- **A. Production in the management account.** Production stacks run beside the test stacks,
  separated by environment name, SSM path and Stripe account. Nothing new to set up, but AWS
  advises against running workloads in the management account.
- **B. Hybrid inside the existing organization: a production member account and a non-production
  member account.** The lighter split that AWS's Security Blog suggests for small teams. The
  management account runs no workloads. Production gets its own GitHub OIDC trust, SES identity
  and DNS plan, and the production mail stack moves to it.
- **C. One account per environment per application.** The strongest isolation. The Security
  Blog warns that it multiplies IAM setup.

AWS guidance:

- Well-Architected SEC01-BP01 separates workloads into accounts, grouped by environment and
  sensitivity: [SEC01-BP01](https://docs.aws.amazon.com/wellarchitected/latest/framework/sec_securely_operate_multi_accounts.html).
- The whitepaper covers the benefits of multiple accounts: [Organizing Your AWS Environment](https://docs.aws.amazon.com/whitepapers/latest/organizing-your-aws-environment/benefits-of-using-multiple-aws-accounts).
- Organizations best practices keep non-production accounts free of production dependencies:
  [AWS Organizations best practices](https://aws.amazon.com/organizations/getting-started/best-practices/).
- The Security Blog describes the IAM overhead and the hybrid option:
  [guidelines for accounts, users and groups](https://aws.amazon.com/blogs/security/guidelines-for-when-to-use-accounts-users-and-groups).
- AWS does not charge per account; charges come from resources used.

Working recommendation: option B, inside the existing organization. This replaces the earlier
suggestion of option A, which was based on this repository's `Environment` design rather than on
AWS guidance.

Plan for option B:

1. Done: create the production member account `chartivex-market` under the `production` OU. Its
   root email uses the owner's mailbox.
2. Done: attach service control policies to both OUs. They limit regions to `ca-central-1` and
   `us-east-1` (for ACM certificates), exempt a list of global services, and block leaving the
   organization. Policies don't apply to the management account.
3. Open: give the production account its own GitHub OIDC provider and publish roles.
4. Open: move the test stacks to `tradingview-chat`. Move the production mail stack with its SES
   identity and DNS re-verified. After that, the management account handles only Organizations and
   billing.

Steps 1 and 2 don't touch the test stacks.

Bootstrap record (2026-12-09):

- The existing organization was imported into the CloudFormation stack `mcp-organization` in
  `us-east-1`, with an import-only change set that contains the `Organization` resource. Organizations
  is hosted in `us-east-1`.
- The `SERVICE_CONTROL_POLICY` policy type was not enabled on the organization root, so the guardrail
  policies could not be created. It was enabled with one `EnablePolicyType` call on the root, which
  CloudFormation cannot make. This is the documented bootstrap exception to the Infrastructure as Code
  rule. On its own it restricts nothing: the root gets AWS's default `FullAWSAccess` policy, and the
  organization has no member accounts.
- A first update that added the OUs and policies rolled back, because the policy type was not enabled
  then. After the policy type was enabled, the update `production-account-and-ous` completed. It
  created two OUs (`chartivex.market` and `tradingview.chat`), their guardrail policies, and the
  production account `chartivex-market`. The `chartivex.mobile` OU was created by the same update and
  then removed by the update `remove-chartivex-mobile`, because it had no accounts. The mailbox prefix was passed at deploy
  time, so the root email is not in the repository. The account ID is in the stack outputs. The test
  account `tradingview-chat` was then created by the change set `add-test-account` in the
  `non-production` OU.
- The two OUs were then renamed by the change set `rename-ous` from `chartivex.market` to `production`
  and from `tradingview.chat` to `non-production`, so each OU name is its environment. The change
  set modified only the two OUs and their two guardrail policies; no resource was replaced. The
  account names `chartivex-market` and `tradingview-chat` are unchanged, because CloudFormation
  cannot rename an account in place without failing the stack.
- Read-only access for verification: the template `infra/identity/member-access.yaml` (stack
  `mcp-identity-member-access`, region `ca-central-1`) was reviewed as the change set
  `member-read-access`. It adds one permission set, `ReadOnlyMemberAccess`, and two assignments that
  give the `AdministratorAccess` Identity Center group that permission set on both member accounts.
  The change set was executed on 2026-12-10. The stack is `CREATE_COMPLETE`, and Identity Center
  shows the group assigned to both member accounts with the permission set.
- Named-user access: the template now also has two assignments for a named user, whose identity
  store ID is passed as `PersonalUserId`. These are not deployed. They need an update change set once
  the user exists, and the owner must confirm which user gets the access.

Status: option B is decided and steps 1 and 2 are done. The `production` OU holds the production
account `chartivex-market`, and the `non-production` OU holds the test account `tradingview-chat`.
Both OUs have their guardrail policies. The root emails use the owner's mailbox with a `+` tag. The
mailbox prefix is passed at deploy time and is not stored in the repository.

Still to do:

- Step 3: create the GitHub OIDC provider and publish roles in `chartivex-market`.
- Step 4: move the test stacks to `tradingview-chat`, and move the production mail stack with its SES
  identity and DNS re-verified. Until then, both still run in the management account.
- Sign in to the root user of each new account and enable MFA. This has not been checked yet.

## 1. Inputs to collect

Replace these values per account. Nothing here is copied from this project.

| Input | Where it comes from | Used by |
|---|---|---|
| AWS account ID and region | Your account | All stacks, ARNs |
| Environment name (`test` or `production`) | You choose | Every stack |
| GitHub OIDC provider ARN | Existing account provider (do not create a second one) | `infra/billing/publication.yaml`, `infra/access/publication.yaml` |
| GitHub subject prefix `repo:<owner>@<id>/<repo>@<id>` | Your repo owner and repo IDs | Both publication stacks |
| Release bucket for the authorizer SAM package | You create it | `sam package` (publish workflow and deploy) |
| Google OAuth client ID and client secret | Google Cloud console | `infra/access/auth.yaml` (secret is NoEcho) |
| Callback and logout URLs for your real hosts | Your domain | `infra/access/auth.yaml` |
| Stripe account ID (`acct_...`) | Stripe Dashboard | Billing runtime |
| Stripe products and prices with their metadata (`plan_id`, `duration_option_id`, `usage_plan_id`, `rest_api_id`, `stage`, `term_*`, `environment`) | Stripe Dashboard, test mode first | Stripe is the plan and price authority; see the plan-catalog contract |
| Support email | You choose | Billing runtime |
| HTTPS success and cancel URLs | Your access service | Billing runtime |
| Stripe secret key parameter name | You create it (SecureString) | Billing runtime |
| Stripe webhook secret parameter name | You create it after the webhook endpoint exists (SecureString) | Billing runtime |

## 2. Manual steps before deploying

Complete the steps in [manual steps](manual-steps.md) that apply to your account, in
this order:

1. Create the Stripe test account and the one-time prices. Record the price IDs.
2. Store the Stripe secret key as a SecureString. Record the parameter name only.
3. Confirm the GitHub `billing-publish` environment and its variables (see
   [billing setup](billing-setup.md), section 5).

## 3. Deploy order

Deploy in this order. Each stack's outputs feed the next stack's parameters. Record
every output, including ARNs.

Deploy in this order. Each stack's outputs feed the next stack through SSM, so a stack
only needs to exist before the stacks that read its values. Record every output.

| Order | Stack and template | Purpose | Publishes to SSM (`/mcp/<env>/...`) |
|---|---|---|---|
| 1 | `mcp-access-auth`, `infra/access/auth.yaml` | Cognito pool, PKCE client, Google IdP | `access/cognito-issuer`, `cognito-client-id`, `cognito-domain`, `cognito-callback-uri`, `user-pool-arn` |
| 2 | `mcp-access-signing`, `infra/access/signing.yaml` | KMS RS256 signing key | `access/signing-key-arn` |
| 3 | `mcp-access-storage` (`infra/access/storage.yaml`) and `mcp-billing-storage` (`infra/billing/storage.yaml`) | Access and billing tables, stream | `access/state-table-name` and billing table names |
| 4 | `mcp-observability-test` (`infra/observability/template.yaml`), after step 11 | Log groups, X-Ray sampling rule, alarms and dashboard | Nothing; reads the names steps 3, 7, 9, 10 and 11 publish |
| 5 | `mcp-access-publication` (`infra/access/publication.yaml`) | GitHub OIDC publish roles, ECR repo, release bucket | `access/image-uri` (placeholder), role permissions for the publish workflows |
| 6 | Publish workflows, run from `main` with an approved environment | Access image and authorizer SAM package | `access/image-uri`; the authorizer package uploads to its release prefix (no SSM parameters) |
| 7 | `mcp-billing-test` (`infra/billing/runtime.yaml`) | Billing Lambda with `live` alias, queue, DLQ | `billing/alias-arn` |
| 8 | `mcp-access-public-urls-test` (`infra/access/public-urls.yaml`) | Issuer, resource and metadata URLs | `access/issuer-url`, `access/resource-url`, `access/resource-metadata-url` |
| 9 | `mcp-access-runtime-test` (`infra/access/runtime.yaml`) | Access Lambda with `live` alias | `access/alias-arn` |
| 10 | `mcp-authorizer-test` (`infra/access/authorizer.yaml`) | Authorizer Lambda built and packaged by SAM | `authorizer/alias-arn` |
| 11 | `mcp-access-gateway-test` (`infra/access/gateway.yaml`) | REST API, stage, methods, logging role | `access-api/rest-api-id`, `access-api/stage`, `access-api/usage-plan-id` |
| 12 | `mcp-access-domain-test` (`infra/access/domain.yaml`) | Certificate, regional custom domain, Route 53 alias | Nothing; reads the REST API ID and stage |

Notes on the order:

- Steps 1 to 3 can run in any order. Step 4 reads the names that steps 3, 7, 9, 10 and 11
  publish, so it runs after step 11. It creates the log groups with finite retention, so it must
  be deployed before the first invoke of any runtime. Each runtime creates its own telemetry
  policy, so retiring the older policies needs no special order. Step 8 must run before step 11, because the gateway reads
  `access/resource-metadata-url` when it deploys.
- Step 5 must run before step 6, because the publish role may write only the parameters
  `publication.yaml` grants it. The publish workflows run only from `main` and need an
  approval on their GitHub environment (`access-publish`, `authorizer-publish`).
- Step 7 (billing alias) must exist before the access runtime invokes it (step 9).
- Step 4 deploys with the placeholder REST API ID. After step 11, update the observability
  stack so it uses the real ID from `access-api/rest-api-id`. Its execution log group is
  named by that ID, and an empty log group created by API Gateway must be removed first so
  the stack can create it with retention.
- Step 12 is last. The domain only maps the hostname to the gateway's stage.
- The gateway creates its own access log group, `/aws/apigateway/mcp-access-<stage>/access`,
  and the account-level CloudWatch logging role. No extra stack or second pass is needed.

Example deploy command for one stack. Run it only through the approved path, or with
explicit approval, and substitute your own stack name and parameter values:

```sh
aws cloudformation deploy \
  --region <region> \
  --stack-name <stack-name> \
  --template-file <template-path> \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides Environment=<environment> <Key>=<Value>
```

## 2a. Public issuer, resource and metadata URLs

`infra/access/public-urls.yaml` (stack `mcp-access-public-urls-test`) publishes three values:

- `/mcp/<env>/access/issuer-url`: `https://access.chartivex.market`
- `/mcp/<env>/access/resource-url`: `https://access.chartivex.market/mcp`
- `/mcp/<env>/access/resource-metadata-url`: `https://access.chartivex.market/.well-known/oauth-protected-resource`

The access runtime refuses to start on an `UNSET` or non-HTTPS value. The gateway reads the
metadata URL at deploy time and bakes it into the 401 `WWW-Authenticate` header, so a change
to that URL needs a gateway redeploy. The issuer has no path, so the gateway has no
issuer-path discovery routes. These values are defaults in the template, not deploy inputs.

## 3a. Stripe plans and prices (manual, per environment)

Stripe is the authority for plans, durations and the usage-plan mapping. Nothing here is generated by a script; a person creates the objects in the Stripe Dashboard for the environment's account and mode, and records them below. Test mode first. Production uses the live account and is repeated only after the test path is verified and approved.

Prerequisites:
- The gateway stack is deployed and each usage plan ID has been read from its SSM parameter (`/mcp/<env>/access-api/...`) or the gateway stack outputs. Copy the exact ID; do not retype it from memory.
- The `rest_api_id` and `stage` match the deployed gateway (`/mcp/<env>/access-api/rest-api-id` and the stage input).
- The Stripe account ID (`acct_...`) matches `STRIPE_ACCOUNT_ID`, and the mode matches `STRIPE_LIVE` (test keys for test, live keys for production).

Procedure, per billing plan:

1. **Create the product.** Name it for the plan. Add product metadata:
   - `plan_id`: the stable plan identifier, for example `basic` (letters, digits, `_` or `-`, at most 128 characters)
   - `tier_order`: a unique integer across plans in this environment (`1` is the lowest tier)
   - `enabled_for_purchase`: `false` until verified, then `true`
   - `actions`: comma list of `purchase`, `renewal`, `upgrade`, for example `purchase,renewal`
   - `environment`: `test` or `production`, matching the deployment
   Set the description to the customer-facing text. Do not add recurring prices.
2. **Create one one-time price per duration option** on that product. Use mode `payment` (one-time, no recurring). Set the amount in minor units and the currency in lowercase three-letter code (for example `1000` and `cad` for 10.00 CAD). Add price metadata:
   - `plan_id`: must equal the product's `plan_id`
   - `duration_option_id`: stable and unique within the plan, for example `m1` or `m12`
   - `term_unit`: `day`, `month` or `year`
   - `term_count`: the number of units, within the limits of the service-term contract (day 1–3650, month 1–120, year 1–10)
   - `term_semantics`: `utc_fixed_days` for day, `utc_calendar_clamp` for month and year
   - `label`: the customer-facing label, at most 200 characters
   - `usage_plan_id`: the usage plan ID for this plan (from step above)
   - `rest_api_id`: the deployed REST API ID
   - `stage`: the deployed stage name
   - `enabled_for_purchase`: `false` until verified, then `true`
   - `environment`: the same value as the product
3. **Keep all durations of one plan on the same usage mapping.** Every price of a plan must carry the same `usage_plan_id`, `rest_api_id` and `stage`. A plan whose prices disagree is removed from the listing.
4. **Do not reuse a `duration_option_id` within one plan.** Two prices with the same ID cancel each other out.
5. **Do not create objects in the other mode or environment.** A test-mode object is never listed in production, and the reverse.
6. **Run the read-only verifier.** With the Stripe secret key in the environment (never in chat), run `npm run verify:stripe-catalog -- <environment> <aws_account_id> <region> <stripe_account> <live> <rest_api_id> <stage>`. It prints counts and one line per excluded object with a reason code, and exits non-zero if anything is excluded or nothing is sellable. It makes only GET requests.
7. **Verify on the plan page.** Load the billing plan page for this environment and check: each plan appears with the right name, description and tier; each duration shows the right label, amount, currency and term; no plan is missing. The page never shows usage-plan IDs, REST API IDs or stages, so check those in the Stripe Dashboard metadata.
8. **Enable.** Set `enabled_for_purchase` to `true` on the product and its prices only after step 6 passes. Re-check the page after enabling.

Rules after publication:
- Never edit the metadata of a price that has been used for a quote or purchase. To change a mapping, create a new price with the new metadata, set the old price to inactive, and leave it in place for existing orders.
- Deactivate a plan by setting its `enabled_for_purchase` to `false`. Existing subscriptions keep their snapshot.
- The billing runtime reads the REST API ID and the stage from `/mcp/<env>/access-api/rest-api-id` and `/mcp/<env>/access-api/stage`, which the gateway stack publishes. No stage input is needed.
- Keep a record of each price ID, its plan and duration, and the approval, in the manual-steps table.

## 4. Verify after each stack

- The stack reaches `CREATE_COMPLETE` or `UPDATE_COMPLETE`, and its outputs match the
  table above.
- `cfn-lint` passes on the template (CI runs this on every change).
- After the gateway deploys, run the read-only access verifier. It sends GET requests only.
  Pass the execute-api stage URL as the base, and the public issuer and resource URLs:
  `node dist/scripts/verify_access.js https://<rest-api-id>.execute-api.ca-central-1.amazonaws.com/<stage> https://access.chartivex.market https://access.chartivex.market/mcp`
  The metadata and login checks use the public issuer host. The checks that need paid
  subscribers or a browser login report `not_run`.
- Run `npm run verify:billing` locally. It reports the current test counts and which
  evidence tests pass; live checks stay `not_run` until they are performed.

## 5. Stripe webhook, after step 11

1. In Stripe test mode, create a webhook endpoint at `<stage URL>/webhooks/stripe`.
2. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`
   and `checkout.session.expired`.
3. Store the signing secret as a SecureString at the webhook parameter name.
4. Send a test event from the Stripe Dashboard and confirm the response is 200.

## 6. Rollback

- Stacks with retained resources (tables, ECR repository, KMS key, Lambda versions)
  keep their data. Rolling back a stack reverts its configuration, not its stored data.
- Signing key rotation and rollback: see the access setup guide, "Signing and key
  rotation". Keep the old public key published until its tokens expire.
- Billing: keep the previous Lambda version. Point the `live` alias back to it through
  the renderer output, not by editing the alias by hand.
- Stripe: disable the webhook endpoint in the Dashboard to stop deliveries.

## 7. Values to replace for a new account

The repository files contain this project's values in these places. Replace them
before deploying anywhere else:

- `infra/access/publication.params.json` and `infra/billing/publication.params.json`:
  the OIDC provider ARN, the GitHub subject prefix and the artifact bucket name.
- Any ARN or account ID inside `docs/` examples (use your own when following them).
- The Cognito callback and logout URLs in `infra/access/auth.yaml` parameters.
- The Stripe account ID, support email and return URLs.

Do not copy another account's stack outputs, parameter names or secrets. Each account
records its own.

## 8. Public site publishing (spec 004)

Stack `mcp-site` (`infra/site/site.yaml`, `ca-central-1`) hosts the four public pages
(`site/`) through a private S3 bucket and a CloudFront distribution. Its outputs are not
secrets:

| Name | Where it goes | Value (account 503098479806, as of 2026-12-08) |
|---|---|---|
| `SITE_BUCKET` | variable | `mcp-site-sitebucket-bk2x0ibl9ci8` |
| `SITE_DISTRIBUTION_ID` | variable | `EALOD22U1K6MM` |
| `SITE_PUBLISH_ROLE_ARN` | variable | `arn:aws:iam::503098479806:role/mcp-site-SitePublisherRole-8btbgfiYPyqD` |
| `AWS_REGION` | variable | `ca-central-1` |

Set these as variables on the `site-publish` GitHub environment, which needs the owner
as required reviewer and is restricted to `main`. They are variables, not secrets.

Publishing: a push to `main` that changes `site/` or `.github/workflows/publish-site.yml`
runs `verify-pages` (exactly the four pages, no `[` in any page), then waits for approval
on `site-publish` before it syncs the bucket and invalidates CloudFront. Check the
published pages after each run.

Rollback: re-run the publish workflow from an earlier commit on `main` (with approval),
or revert the commit on `main` and approve the new run.

## Related documents

- [Manual steps](manual-steps.md): the list of tasks a person does by hand, with status.
- [Billing setup](billing-setup.md): full billing guide, including budgets and the webhook.
- [Authentication and API access](authentication-api-access.md): access guide, including
  signing key rotation.
