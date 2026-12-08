# Contract: Admin `revokeUser`

Requirements: [spec 005](../spec.md). Downstream operations: [billing `revokeEntitlement`](../../003-billing-subscriptions/contracts/entitlements.md#operator-revocation) and access `signOutUser` ([002 service integration](../../002-authentication-api-access/contracts/service-integration.md#native-operations)).

## Invocation

- Native Lambda invoke of `mcp-admin-<env>:live` only. No HTTP route exists.
- Payload: `schema_version: 1`, `operation: "revokeUser"`, `environment`, optional `correlation_id` (`^[A-Za-z0-9_-]{1,64}$`; generated when absent), `identity: { issuer, subject }`, `input: { reason, operator }`.
- `environment` must equal the function's `MCP_ENVIRONMENT`. `identity.issuer` must equal the Cognito issuer that access publishes at `/mcp/<env>/access/cognito-issuer`, read at runtime.
- `subject` and `operator` match `^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`. `reason` is 3 to 200 characters.
- Any violation fails the invocation before a downstream call.

## Alias resolution

Before the first downstream call, the function reads `/mcp/<env>/billing/alias-arn` and `/mcp/<env>/access/alias-arn`. Each value must equal `arn:aws:lambda:<region>:<account>:function:mcp-<service>-<env>:live`, with the function's region and `ADMIN_ACCOUNT_ID`. Values are cached for 300 seconds. A failed read is not cached, and a mismatch stops the operation before any invoke.

The access issuer is read from `/mcp/<env>/access/cognito-issuer` under the same cache rule. It must have the form `https://cognito-idp.<region>.amazonaws.com/<user-pool-id>`; any other value stops the operation before any invoke.

## Sequence

1. `revokeEntitlement` on the billing alias, with the correlation ID and idempotency key. The step continues only when the top-level `outcome` is `ok`.
2. `signOutUser` on the access alias, with the same identity, correlation ID, reason and operator. It runs only after step 1 continues. Access finds the Cognito user by `sub`, requires exactly one match, and runs `AdminUserGlobalSignOut`. It does not disable the user.

A `FunctionError` from either call fails the invocation. The admin service does not retry internally; the operator reruns the request.

After a `revoked` outcome the subscriber's next refresh fails, because the entitlement is not allowed and the Cognito refresh token is revoked. Their next sign-in goes through onboarding, which shows the plan page. Access JWTs already issued stay valid until `exp`.

## Response

| `outcome` | Meaning | Entitlement changed | Cognito changed |
|---|---|---|---|
| `revoked` | Billing ended eligibility and access signed the user out | Yes | Sessions ended; user stays enabled |
| `billing_refused` | Billing returned a non-`ok` outcome; access was not called | No | No |
| `cognito_user_not_found` | Billing ended eligibility; zero or several Cognito users matched; nothing was signed out | Yes | No |
| `access_refused` | Access returned an outcome other than `signed_out` or `cognito_user_not_found` | Yes | Unknown; rerun |

Responses carry `correlation_id` and, where present, `billing_detail` (billing's `outcome_detail`). `billing_refused` carries `billing_outcome` and `access_refused` carries `access_outcome`. Responses never carry tokens.

## Repeat behaviour

Rerun the same request after any outcome other than `revoked`, or after an invocation error. On a repeat, billing returns `already_disabled` with top-level `ok`, so the sequence continues to access. Sign-out is idempotent.

A rerun only ends the identity's current paid term. If the subscriber has already bought a new plan, a late rerun of an old revocation ends the new term. Rerun only when the current term should end.

## Logging

Each invocation that reaches a downstream decision writes one transition log: operation `admin.revokeUser`, outcome `user_revoked` or `revocation_refused`, and `reason` set to the response `outcome`. Dependency timings are recorded for `ssm.alias`, `lambda.invoke_billing` and `lambda.invoke_access`. The access service records `native.signOutUser`. The operator's free text is never logged. A request refused before any call writes no transition log; the invocation error reports it.

## Permissions

The admin role may invoke the billing and access `live` aliases, read the two alias parameters and the access issuer parameter, and use its telemetry policy. It holds no Cognito, DynamoDB, KMS or Stripe permission.

The access role holds `cognito-idp:ListUsers` and `cognito-idp:AdminUserGlobalSignOut` on its user pool. It holds no `AdminDisableUser`.

## Test pins

- Order: billing first, then access, with the same correlation ID and reason.
- Access never disables a Cognito user. The access Cognito admin client has no disable path.
- A billing refusal returns `billing_refused` and no access call is made.
- A zero or ambiguous Cognito match is reported, not guessed. Billing's revocation still stands.
- An access refusal after billing succeeded is reported with the rerun guidance.
- Invalid input is refused before any call. Only `revokeUser` is accepted at admin. Only `signOutUser` is dispatched at access; `disableUser` is refused.
- A correlation ID outside the pattern is refused before any call.
- A repeated revocation returns `revoked`, with billing answering `already_disabled`.
- The transition log carries no reason, operator or subject.
- A mismatched billing or access alias, or a failed alias read, stops before any invoke.
- The issuer comes from access's parameter; another issuer, or a malformed published value, stops before any invoke.

## Deploy inputs

`Environment` selects the environment, `ReleaseId` records the release, and `TracingMode` is the nonproduction tracing opt-in. Production always traces, as the [observability contract](../../002-authentication-api-access/contracts/observability.md) requires. The Cognito issuer and the alias ARNs are read from SSM at runtime.

Deploy access before admin. Admin sends `signOutUser`, which the deployed access runtime must accept.
