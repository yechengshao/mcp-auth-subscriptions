# MCP Auth and Subscriptions Constitution

## Core Principles

### Concise, Precise Documentation

- Each `spec.md` MUST target 500 words; `spec.md` and `plan.md` MUST each stay under
  800 words unless essential requirements require more. Any exception MUST include a
  brief justification in the affected document.
- Each requirement MUST have one authoritative location; other documents MUST link
  to it instead of repeating it.
- Each task MUST use one actionable sentence, adding paths and dependencies only
  when necessary. A task line SHOULD stay under 60 words including its paths,
  dependencies and requirement references; move acceptance detail to the contracts.
- `tasks.md` SHOULD stay under 2,500 words. Exceeding that budget requires a brief
  justification in the file, as specs do.
- `tasks.md` MUST hold only task lines and their checkbox state; progress evidence and verification logs belong in `docs/` or a feature status file, and specs state requirements only.
- Documents MUST describe current decisions and omit generic advice,
  conversational history, and redundant summaries; retain history only when needed
  for compatibility or migration.
- Brevity MUST NOT remove security boundaries, failure behavior, testable acceptance
  criteria, or necessary implementation details.
- Revisions MUST preserve existing requirement/task IDs and completion states.

### Idempotent, Resumable Operations

- User workflows MUST allow safe retries and reconnection using durable server-side
  state; completion MUST NOT depend on keeping a browser, HTTP request or Lambda
  invocation open through payment, propagation or human delays.
- Each request MUST perform bounded work and return a completed, pending, denied or
  retryable outcome. Pending responses MUST identify how to resume and provide
  bounded retry/backoff guidance; no detached post-return work or process-local timer
  may carry required progress.
- Retries, concurrent requests and duplicate/reordered events MUST NOT duplicate
  purchases, charges, native usage keys, provisioning effects or credential grants.
  Use stable operation identity, conditional state/revision checks and recoverable
  leases where needed; repeated calls may return the same result, current progress
  or a safe rejection rather than repeat an effect.
- Uncertain external effects MUST be reconciled against authoritative provider and
  persisted state before retrying; a timeout alone is not proof that an effect failed.
  Security one-use codes and rotating refresh credentials MUST retain replay rejection.
- Confirmed payment/subscription state MUST survive browser closure, expired login
  continuations and application retries. Eligible reconnect MUST reuse the existing
  subscription rather than require another purchase; expired continuations require
  fresh authorization and MUST NOT be revived or extended by retries.
- Prefer request-driven retry/resume for access activation. Background queues or
  schedules MAY be used when work must progress without user requests, such as
  payment reconciliation, but their necessity and recovery guarantees MUST be explicit.
  Retryability MUST NOT bypass current eligibility, ownership, CSRF or expiry checks.

### Proportionate Design

- Build the simplest mechanism the current requirements need. Add versioning, dual-running, or migration only when a specific change requires it, and record that trigger in the affected contract.
- Prefer additive changes (new optional fields, nothing removed or changed in meaning) until a breaking change is unavoidable.

### Hexagonal Architecture

- Lambda entrypoints MUST compose dependencies and adapt invocation data; they MUST NOT contain workflow decisions.
- HTTP routes and native-event handlers MUST validate their transport, call application use cases and map results to protocol responses.
- Application and domain logic MUST depend on local ports, not Express or cloud-provider SDKs; outbound adapters implement those ports, with dependency direction pointing inward.
- Keep AWS integrations, provider calls and telemetry at explicit boundaries. This pattern MUST NOT create a separate Lambda for each layer or require a class for every function.
- Validate use cases independently of live cloud services, and validate adapters at their integration boundaries.

### Infrastructure as Code

- Every AWS resource MUST be defined in a CloudFormation template in the repository and created or changed only by deploying that template. Resources MUST NOT be created by hand in the console or by ad hoc CLI commands.
- Deployments MUST use reviewed template versions and MUST NOT use root account credentials.
- Account-level bootstrap (for example, enabling billing or SSO) is the only exception and MUST be documented.
- **Templates are YAML.** Each CloudFormation template is written directly in YAML in `infra/`, using short-form intrinsics. No TypeScript, script or other generator produces or renders a template; Lambda code is not affected by this rule.
- **Deploy inputs are minimal.** A template takes a deploy input only for release identity (`ReleaseId`) or for a value the resource must have at creation. Other non-secret configuration is a code constant or a template default, with per-environment values selected by `Environment`. A value owned by another component is read from its SSM parameter, as Service Decoupling requires. Any other deploy input MUST have its reason recorded in the component's contract.

### Service Decoupling

- **Publish, don't pass.** A stack MUST NOT receive another service's ARN, URL or name as a deploy-time input when its owner can publish that value. The owning stack publishes it as an SSM String parameter named `/mcp/<environment>/<component>/<name>`, created in the same template as the resource.
- **Secrets are separate.** Secrets MUST NOT be published this way. They stay in SecureString parameters, read by name.
- **Read at runtime by default.** A consumer reads a published value at runtime, cached, with `ssm:GetParameter` granted on that exact parameter name. Deploy-time parameter types are allowed only where a resource must have the value at creation.
- **Stable contracts.** Cross-service calls go through a Lambda alias or a URL, never a version. IAM grants name the exact alias or parameter.
- **No new deploy-order loops.** A loop is removed by moving the dependency to runtime, by creating a permission in the later stack, or by a documented two-pass update. Any new loop needs a recorded exception.
- **Proportionate.** Parameter Store is the registry. No other discovery service is added unless a requirement calls for health checks or live registration.

## Documentation Scope

Apply these rules to future generated or revised specifications, plans, tasks, and
supporting contracts. Keep requirements in specifications, implementation decisions
in plans/contracts, and execution steps in task lists. Add supporting documents or
diagrams only when they clarify necessary detail without repeating existing content.
- A change that alters behavior, configuration, or infrastructure MUST update the
  authoritative contract or specification in the same change. Code, templates, and
  contracts MUST agree before merge; a contract that no longer matches the code is a
  defect. Where practical, a test MUST pin the contract wording the code relies on.

## Compliance Review

Before finishing an artifact, check its word budget, remove repetition, and confirm
that requirements, task states, and essential security/failure details remain intact.
Review retry/concurrency, uncertain-effect recovery, browser closure and reconnect
acceptance without weakening replay protection or duplicating paid effects.
This adoption does not automatically rewrite existing feature documents.

## Governance

These rules govern Spec Kit documentation in this project. Amendments MUST record
the changed rule, rationale, version, and amendment date. Use a major version for
incompatible rule changes, a minor version for new or expanded principles, and a
patch version for clarifications. Reviews MUST check compliance with this constitution.

## Amendment Record

- **1.1.0 — 2026-11-06**: Added Idempotent, Resumable Operations and corresponding
  compliance review. Rationale: users must be able to retry or reconnect without
  holding requests open, losing confirmed payment or repeating side effects; keep
  autonomous payment recovery distinct from request-driven access activation.
- **1.2.0 — 2026-11-10**: Added Hexagonal Architecture. Rationale: separate Lambda/HTTP transport, workflow decisions and AWS/provider integrations so each boundary remains replaceable and reviewable without multiplying functions.
- **1.3.0 — 2026-11-10**: Added soft length budgets for task lines (under 60 words) and `tasks.md` (under 2,500 words), with justification required to exceed them. Rationale: the access task list had grown to paragraphs of acceptance detail, obscuring task status.
- **1.2.1 — 2026-11-10**: Clarified that `tasks.md` holds only task lines and checkbox state, with progress evidence in `docs/` or a status file. Rationale: task files had accumulated dated evidence logs, which made counts and status drift out of sync.
- **1.4.0 — 2026-11-13**: Added Infrastructure as Code: AWS resources only from CloudFormation templates, no root credentials, documented bootstrap exceptions. Rationale: first deployments are at risk of console-created or untracked resources.
- **1.5.0 — 2026-11-23**: Added Proportionate Design: build the simplest mechanism the current requirements need, and add versioning, dual-running, or migration only when a specific change requires it. Rationale: the project is small and pre-production; mechanisms for hypothetical changes add maintenance cost before they add value. Compatibility rules become additive-only until a breaking change is planned.
- **1.6.0 — 2026-11-23**: Added to Documentation Scope: a change that alters behavior, configuration, or infrastructure updates its authoritative contract in the same change, and code, templates, and contracts agree before merge. Rationale: a signing-key change left SSM wording in three contracts and the implementation doc, so the documents no longer described the deployed design.
- **1.7.0 — 2026-11-25**: Added Service Decoupling: services publish consumer-facing values as `/mcp/<environment>/<component>/<name>` SSM parameters and read them at runtime, with exact-name IAM grants and no new deploy-order loops. Rationale: copying ARNs between stacks at deploy time coupled deploy order and caused stale values; the billing and access loops showed the cost.
- **1.9.0 — 2026-12-07**: Added the Templates are YAML rule to Infrastructure as Code: each template is written directly in YAML, with no generator rendering it. Rationale: generated templates hid the deployed shape behind TypeScript code and a second committed JSON copy.
- **1.8.0 — 2026-11-26**: Added the Deploy inputs are minimal rule to Infrastructure as Code: a deploy input only for release identity or a value needed at resource creation; other configuration as code constants or template defaults; other components' values read from SSM; any other input needs a recorded reason. Rationale: the access runtime still took about ten deploy inputs, several of them values that another component publishes, so deploy commands carried values that drifted from their owners.

**Version**: 1.9.0 | **Ratified**: 2026-11-04 | **Last Amended**: 2026-12-07
