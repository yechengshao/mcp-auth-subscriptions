# Feature Specification: Admin Operations

**Feature**: 005-admin-operations
**Status**: Local implementation; not deployed; live acceptance not run
**Related**: [002 access](../002-authentication-api-access/spec.md), [003 billing](../003-billing-subscriptions/spec.md)

## Purpose

Operators need one native action that ends a subscriber's current paid term and signs them out of Cognito. It does not disable the Cognito user: the subscriber can sign in again and buy a new plan (operator policy, 2026-12-08). The action runs in its own admin service. It is not reachable through the public gateway, and it does not sit inside the access or billing services.

## Users and access

- Operators invoke admin operations with IAM permission on the admin `live` alias, granted through the operator invoke policy. No HTTP route, browser session or subscriber can reach them.
- Subscribers have no self-service path in this feature. Refunds, cancellations and other financial requests stay under the billing support policy in [003](../003-billing-subscriptions/contracts/manual-renewal.md).

## Requirements

- **AR-001**: The admin service exposes one operation now, `revokeUser`. Adding an operation requires an amendment to this spec.
- **AR-002**: `revokeUser` requires the environment, the access-published Cognito issuer, a subject, a reason of 3 to 200 characters and an operator identifier. Invalid requests are refused before any downstream call.
- **AR-003**: The order is fixed. Billing ends the entitlement first, because billing is authoritative. Access then signs the user out of Cognito, which ends their Cognito sessions and refresh tokens. The Cognito user stays enabled, so a revoked subscriber can sign in again and buy a new plan. If billing refuses, Cognito is not changed.
- **AR-004**: Every step is safe to repeat. A repeated run returns the same outcome without duplicate billing decisions.
- **AR-005**: The admin service holds no Cognito or DynamoDB permissions. It reaches billing and access only through their live aliases.
- **AR-006**: Each downstream alias ARN is read from `/mcp/<env>/<service>/alias-arn`. The value must equal the expected `mcp-<service>-<env>:live` ARN for this account and region. Any other value stops the operation before any downstream call.
- **AR-007**: Logs carry the operation outcome code and correlation ID only. They never carry the reason, the operator, the subject, tokens or downstream payloads.
- **AR-008**: Access tokens already issued remain valid until they expire, at most one hour, as [002 authorization](../002-authentication-api-access/contracts/authorization.md) states. Revocation stops refresh and token issuance, because access reads the billing entitlement at each of them. Sign-out ends the user's Cognito sessions and refresh tokens. No revoke-all of token families is provided.
- **AR-009**: The admin ZIP is published by its own publisher role, from the `admin-publish` GitHub environment, into its own release bucket. Deployment needs separate approval.

## Accepted limits

- Access JWTs stay valid until `exp`, at most one hour after issuance.
- Operator identity is IAM only. No operator list or audit table exists.
- The Cognito user is found by subject. If zero or several users match, nothing is signed out and the outcome says so.
- A revoked subscriber's next sign-in starts onboarding, which shows the plan page. The billing page does not offer plan selection to a subscriber with no paid term.

## Out of scope

Refunds, partial revocation, subscriber-initiated cancellation, read or query operations, disabling or re-enabling Cognito users, an audit table, and any admin HTTP or UI surface.

## Success criteria

- Tests pin the billing-then-access order, refusals, repeatability, alias validation, logging redaction, the billing-refusal path, that revocation never disables a Cognito user, and that a purchase after revocation activates a new term. These run locally.
- Live: after revocation, one test subscriber is refused at refresh and token issuance, a new sign-in reaches the plan page, and a new purchase activates a new term. This has not run.

## Contract

The operation contract is in [contracts/revoke-user.md](contracts/revoke-user.md). The billing operation is in [003 entitlements](../003-billing-subscriptions/contracts/entitlements.md#operator-revocation). The access operation is in [002 service integration](../002-authentication-api-access/contracts/service-integration.md#native-operations).
