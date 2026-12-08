# Contract: Admin `revokeUser`

Requirements: [spec 005](../spec.md). Downstream operations: [billing `revokeEntitlement`](../../003-billing-subscriptions/contracts/entitlements.md#operator-revocation) and [access `disableUser`](../../002-authentication-api-access/contracts/service-integration.md#native-operations).

## Invocation

- Native Lambda invoke of `mcp-admin-<env>:live` only. No HTTP route exists.
- Payload: `schema_version: 1`, `operation: "revokeUser"`, `environment`, optional `correlation_id` (`^[A-Za-z0-9_-]{1,64}$`; generated when absent), `identity: { issuer, subject }`, `input: { reason, operator }`.
- `environment` must equal the function's `MCP_ENVIRONMENT`. `identity.issuer` must equal the Cognito issuer that access publishes at `/mcp/<env>/access/cognito-issuer`, read at runtime.
- `subject` and `operator` match `^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`. `reason` is 3 to 200 characters.
- Any violation fails the invocation before a downstream call.

## Alias resolution

Before the first downstream call, the function reads `/mcp/<env>/billing/alias-arn` and `/mcp/<env>/access/alias-arn`. Each value must equal `arn:aws:lambda:<region>:<account>:function:mcp-<service>-<env>:live`, with the function's region and `ADMIN_ACCOUNT_ID`. Values are cached for 300 seconds. A failed read is not cached, and a mismatch stops the operation.

The access issuer is read from `/mcp/<env>/access/cognito-issuer` under the same cache rule. It must have the form `https://cognito-idp.<region>.amazonaws.com/<user-pool-id>`; any other value stops the operation before any invoke.

## Sequence

1. `revokeEntitlement` on the billing alias, with the same correlation ID and idempotency key. The step continues only when the top-level `outcome` is `ok`.
2. `disableUser` on the access alias, with the same identity, correlation ID, reason and operator. This runs only after step 1 continues.

A `FunctionError` from either call fails the invocation. The admin service does not retry internally; the operator reruns the request.

## Response

| `outcome` | Meaning | Cognito changed |
|---|---|---|
| `revoked` | Billing ended eligibility; access disabled the user and ended their sessions | Yes |
| `billing_refused` | Billing returned a non-`ok` outcome; access was not called | No |
| `cognito_user_not_found` | Billing ended eligibility; zero or several Cognito users matched; nothing was disabled | No |
| `access_refused` | Access returned an outcome other than `disabled` or `cognito_user_not_found` | Unknown; rerun |

Responses carry `correlation_id` and, where present, `billing_detail` (billing's `outcome_detail`). Responses never carry tokens.

## Repeat behaviour

Rerun the same request after any outcome other than `revoked`, or after an invocation error. On a repeat, billing returns `already_disabled` with top-level `ok`, so the sequence continues to access. Access disable and sign-out are idempotent.

## Logging

Each invocation that reaches a downstream decision writes one transition log: operation `admin.revokeUser`, outcome `user_revoked` or `revocation_refused`, and `reason` set to the response `outcome`. Dependency timings are recorded for `ssm.alias`, `lambda.invoke_billing` and `lambda.invoke_access`. The operator's free text is never logged. A request refused before any call writes no transition log; the invocation error reports it.

## Permissions

The admin role may invoke the billing and access `live` aliases, read the two alias parameters and the access issuer parameter, and use its telemetry policy. It holds no Cognito, DynamoDB, KMS or Stripe permission.

## Test pins

- Order: billing first, then access, with the same correlation ID and reason.
- A billing refusal leaves access unchanged.
- A zero or ambiguous Cognito match is reported, not guessed.
- An access refusal after billing succeeded is reported with the rerun guidance.
- Invalid input is refused before any call.
- A mismatched alias, or a failed alias read, stops before any invoke.
- Only `revokeUser` is accepted.
- A correlation ID outside the pattern is refused before any call.
- A repeated revocation returns `revoked`, with billing answering `already_disabled`.
- The transition log carries no reason, operator or subject.
- The issuer comes from access's parameter; another issuer, or a malformed published value, stops before any invoke.

## Deploy inputs

`Environment` selects the environment, `ReleaseId` records the release, and `TracingMode` is the nonproduction tracing opt-in. Production always traces, as the [observability contract](../../002-authentication-api-access/contracts/observability.md) requires. The Cognito issuer and the alias ARNs are read from SSM at runtime.
