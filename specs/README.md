# Authentication and Subscription Specs

Counts below are as of 2026-11-10; the linked task files are authoritative.

| Feature | Owns | Status |
|---|---|---|
| [001 — MCP service](../../tradingview-mcp/specs/001-add-lambda-deployment/spec.md) | Existing tools, finite Lambda transport/health, provider environment, ECR/publication/IAM | Legacy HTTP delivered locally; 44/58 tasks checked ([task list](../../tradingview-mcp/specs/001-add-lambda-deployment/tasks.md)); REST/live follow-up pending |
| [002 — Access](002-authentication-api-access/spec.md) | Cognito, Node.js onboarding with durable state, OAuth tokens, REST API/authorizer and subscriber usage plans | Local implementation complete; 24/25 tasks checked ([task list](002-authentication-api-access/tasks.md)); T013 live acceptance not run (blocked on live prerequisites) |
| [003 — Billing](003-billing-subscriptions/spec.md) | Separate billing Lambda/DynamoDB, plan/order/Stripe, entitlements and durable decision history | Local implementation complete; 13/14 tasks checked ([task list](003-billing-subscriptions/tasks.md)); image published (run 45482349557); B014 live Stripe/AWS gate blocked on prerequisites |
| [005 — Admin operations](005-admin-operations/spec.md) | Operator-only native revocation: billing entitlement, then Cognito sign-out through access (the user is not disabled); admin release and IAM | Local implementation; not deployed; live acceptance not run |

```mermaid
flowchart LR
    Client[ChatGPT / Claude] --> Login[Cognito login]
    Login --> Onboarding[Express handlers / DynamoDB progress]
    Onboarding --> Billing[Plan / order / Stripe]
    Billing -->|Verified committed entitlement| Onboarding
    Onboarding -->|Usage binding ready / OAuth code exchange| Client
    Client -->|Bearer| Gateway[REST API / authorizer]
    Gateway -->|Signed token / metering| MCP[MCP service]
```

Eligible subscribers skip purchase. Billing commits trusted entitlement; browser requests advance persisted onboarding; short endpoints complete code/token exchange. Clients send bearer credentials; the authorizer supplies the per-subscriber usage key from the validated signed token. Native quotas are best effort.

This project uses Node.js and Express on AWS Lambda for authentication and subscription billing and owns access infrastructure; see the [runtime plan](002-authentication-api-access/plan.md). The separate MCP service has no authentication/billing/workflow logic or related permissions. Its nine provider settings use native Lambda environment variables without a retrieval hook. Login and billing-management eligibility follow [access FR-003/FR-004](002-authentication-api-access/spec.md#functional-requirements).

REST uses a new named-stage endpoint; legacy HTTP commands/report v1 remain separate until secured cutover. Local-only testing does not establish live host/payment/gateway/recovery acceptance. The active feature in this project is 003; spec 002 remains the linked access workstream. The service project retains feature 001.

Read [client flow](002-authentication-api-access/contracts/client-onboarding.md), [workflow](002-authentication-api-access/contracts/onboarding-workflow.md), [REST gateway](002-authentication-api-access/contracts/rest-gateway.md), [service handoff](../../tradingview-mcp/specs/001-add-lambda-deployment/contracts/rest-migration.md) or [billing interface](003-billing-subscriptions/contracts/entitlements.md) for technical details. [History](../../tradingview-mcp/specs/scope-migration.md) records earlier decisions and validation.

The [background delivery contract](002-authentication-api-access/contracts/background-delivery.md) defines five Lambdas total: MCP, access (HTTP/on-demand provisioning), authorizer, billing and admin (operator-only native invoke); billing SQS/Pipe and replay schedule add no functions.

Data ownership has two domains and three physical tables: access owns AccessState; billing owns BillingState and BillingEntitlements. The entitlement projection separates eligibility reads from payment/customer data; verified updates commit atomically across billing tables.

[Future enhancements](future-work.md) tracks the deferred subscription/setup-confirmation email; it is not part of current implementation acceptance.

[Monitoring implementation and remaining runtime/live gates](../observability/README.md).
