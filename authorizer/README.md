# Service-token REQUEST authorizer

`handler.ts` is the Lambda entrypoint for a managed Node.js 24.x ARM64 runtime.
`npm run build:authorizer` runs `sam build` on `infra/access/authorizer.yaml`. SAM
bundles `authorizer/handler.ts` and its shared security/observability modules with
esbuild, and includes the locked `jose` dependency. The publish workflow then runs
`sam package`, which uploads the bundle to S3 and writes a packaged template with the
code location.

The handler has no state, signing-key, billing, provisioning, Stripe or MCP
dependency. It verifies RS256 service access JWTs and returns an exact REST method
policy; `usageIdentifierKey` appears only at the response top level on Allow.

[Configuration and deployment](../docs/access-implementation.md) describe the
SAM-built function and the release evidence. No deployment or publication has run.
