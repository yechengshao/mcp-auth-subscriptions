# Contract: Billing-Owned Entitlements for Access

**Status**: Logical boundary; planned physical keys/operations are defined in [storage operations](storage-operations.md), not yet deployed. Separate billing Lambda/DynamoDB and issuer-side subscription enforcement and token-only authorization are confirmed. [Onboarding contract](checkout-onboarding.md), [access token contract](../../002-authentication-api-access/contracts/authorization.md), [onboarding contract](../../002-authentication-api-access/contracts/onboarding-workflow.md).

## Ownership and trusted identity

Billing verifies Stripe events/reconciles authoritative provider state and writes orders/customer/subscription/event/projection records. Access coordinator verifies upstream Cognito login, preserves OAuth transactions and calls billing internally with immutable `(identity_issuer, identity_subject)`. Derive that pair only from verified login/grant state, never browser customer/subject/email. The access issuer resolves it through the verified access-owned grant; downstream service JWT issuer is not the Cognito ownership issuer. MCP has no Stripe, DynamoDB, OAuth or signing configuration/dependencies/IAM.

Billing owns writes and status→paid-validity policy. Access coordinator/token issuer gets narrowly scoped GetItem/transaction ConditionCheckItem read access to the entitlement interface only, not arbitrary payment/customer/event data. Access's separate state owns grants/revocation and native subscriber-key bindings; billing does not write keys, mint tokens or decide their cryptographic expiry. Spec 002 owns REST webhook/method/integration/invocation resources; spec 003 defines the billing alias and webhook operation/raw-body verification.

Provider-to-projection cases follow the [lifecycle reducer contract](subscription-lifecycle.md), with eligibility policy remaining in spec FR-007.

## Logical current-read model

| Field | Meaning |
|---|---|
| identity_issuer, identity_subject | Verified immutable Cognito identity key |
| allowed | Billing policy eligibility, not native key readiness |
| plan_id | Approved stable catalog tier; never an arbitrary client/Stripe metadata override |
| duration_option_id / service_term | Purchased allowed duration and immutable term rule; expiry derives from verified payment |
| catalog_version | Immutable purchased catalog release and parameter version reference |
| subscription_id | Application ID of the current paid term, new for each paid purchase, renewal or upgrade; used for owner-scoped management and access's upgrade calls only, never as a native key or payment identifier |
| usage_mapping | Purchased usage_plan_id/rest_api_id/stage snapshot from verified order; no subscriber key |
| valid_until | Explicit UTC paid access expiry, checked without relying on database deletion |
| revision | Monotonic committed decision revision, including meaningful plan/status/validity changes |
| updated_at | Trusted processing/reconciliation observation time |

Use the physical base-table key/resource/read policy in the storage-operation contract before implementing adapters. Require consistent reads; an eventually consistent index or TTL deletion is not authorization. Missing/denied/expired/malformed/unavailable projection fails closed for login, token issuance and refresh. `allowed=true` still requires access-owned unrevoked grant/current ready key binding before credentials are issued/refreshed. The authorizer relies on the signed JWT alone within the [access revocation bounds](../../002-authentication-api-access/contracts/authorization.md#denial-and-revocation), without entitlement reads.

Current plan/revision changes invalidate stale activation work. Access must reconcile the matching tier/native usage-plan association and refresh the client token when its plan/revision observations differ. Billing need not provision native keys to commit a paid entitlement; delayed native association is activation pending in access. Expiry/revocation blocks issuance/refresh regardless of delayed key cleanup; outstanding tokens follow the linked access revocation bounds.

## Bootstrap and recovery

Billing storage bootstrap needs no Cognito ID or processor/gateway alias; supply its exact read interface to access. Base REST API precedes callback URLs/functions; gateway methods/stage follow exact alias outputs. Purchase-only enrollment operations use the coordinator's scoped IAM invocation with verified identity; management additionally enforces [access FR-004](../../002-authentication-api-access/spec.md#functional-requirements), including current-paid checks on existing sessions/links. Stripe webhook verifies signature over exact received bytes and does not require human login/native API key.

Signed event verification precedes writes. Commit durable event outcome, subscription state and projection consistently; duplicates/reordering/concurrent workers cannot regress state or acknowledge partial success. Reconcile to authoritative provider state after uncertain outcomes. A short-lived transaction request idempotency token alone is not the durable provider event ledger. Paid subscription persists if the OAuth transaction expires; fresh sign-in reuses the entitlement without another charge.

## Acceptance and sources

Local tests cover plan/expiry/revision transitions, exact identity binding, unpaid enrollment, duplicate/reordered/concurrent event recovery, payment-after-continuation expiry, pending native activation and zero MCP calls on denied access. Signed token/code/refresh behavior belongs to access. Live Stripe/Cognito/REST/DB evidence remains separate and not_run under local-only instruction.

[Stripe webhook verification/retries/order](https://docs.stripe.com/webhooks), [subscription lifecycle](https://docs.stripe.com/billing/subscriptions/webhooks), [DynamoDB transaction semantics](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html). Catalog/eligibility defaults are project policy assumptions awaiting billing technical planning.

## Durable activation delivery

Billing atomically commits a sanitized activation-outbox record with its decision. Include opaque event/order references, verified identity binding, committed revision and status for scoped internal readers; exclude payment secrets and OAuth credentials. No access activation consumer/queue/Pipe is provisioned; billing never writes access state or invokes access transitions. Access reads current entitlement on requests; the outbox is durable decision history, not an access wakeup transport. Physical table/key/transaction/stream/filter/read grants follow the storage-operation contract; deployment outputs remain prerequisites for live adapters.

Billing work-stream/SQS delivery may duplicate or expire; billing owns durable reconciliation work and scheduled replay. Access need not receive every decision-history event: status/resume, new login and token operations consistently read current entitlement and verify their own revision/binding. Browser closure pauses binding preparation, not verified payment. Late payment survives OAuth expiry and is reused on fresh authorization.

Purchased mapping snapshots follow the [shared catalog contract](plan-catalog.md); access reads the current entitlement snapshot rather than resolving old purchases through the latest catalog.

Subscriptions are application-owned paid terms under [manual renewal](manual-renewal.md), not automatically recurring Stripe subscriptions. Expiry requires a new confirmed purchase; background reconciliation cannot charge for another term.

## Operator revocation

Billing exposes `revokeEntitlement` for the admin service only ([005 contract](../../005-admin-operations/contracts/revoke-user.md)). It arrives through the IAM-restricted native invoke. Billing skips the subscriber-ownership check for this operation, because the request names the identity it revokes.

- **Input**: `identity`, `correlation_id`, `idempotency_key`, and `input.reason` (3 to 200 characters) with `input.operator`. The envelope carries `idempotency_key`, but repeats are safe because the entitlement state answers them (`already_disabled`) and the revision checks reject concurrent writes.
- **Allowed entitlement**: commits three writes with expected revisions. The entitlement becomes `allowed: false` at revision+1. The subscription becomes `state: revoked, revoked: true` at its revision+1. A `HISTORY#<16-digit revision>` row records `allowed: false` with the subscription snapshot.
- **No change needed**: when no entitlement exists, or `allowed` is not `true`, the response is top-level `ok` with `payload.outcome_detail: already_disabled` and no writes.
- **Repair required**: when the entitlement is allowed but its subscription row is missing or already revoked, the operation throws `revocation_repair_required` and writes nothing. Repair the records before rerunning.
- **Success**: top-level `ok` with `payload: { allowed: false, outcome_detail: revoked }`.

After the commit, issuance, refresh and billing management deny ([002 authorization](../../002-authentication-api-access/contracts/authorization.md)). Access JWTs already issued stay valid until `exp`. Refunds, Stripe subscription cancellation and term extension are not part of this operation.

A later purchase is not blocked by a revoked term. Activation rejects a new paid term with `paid_term_conflict` only while the current entitlement is `allowed` and unexpired. A revoked entitlement keeps its `valid_until`, so the new term replaces it at the next revision and runs from its own payment time. Access then signs the user out of Cognito. The Cognito user stays enabled (005 policy, 2026-12-08).
