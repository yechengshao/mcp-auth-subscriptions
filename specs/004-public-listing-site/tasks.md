# Tasks 004: Public listing site

**Updated**: 2026-12-08 · **Status**: On hold, not published. The listing waits on market data licensing (D005). The site bucket is empty (checked 2026-12-08) and the publish workflow is not on `main`. Do not merge this branch to `main` until D005 is closed, because the publish workflow runs from `main`.

Scope: `site/`, `infra/site/`, `.github/workflows/publish-site.yml`, and this folder. Do not change access or billing code or templates in this feature. Each task ends with a visible check: a file, a test output, a URL, or a recorded decision.

## Phase 0: Decisions (owner)

- [x] D001 Public domain is `chartivex.market`, registered by the operator (recorded 2026-12-06). Covers FR-010. Still to confirm: WHOIS shows the operator as registrant with privacy on, and the DNS host (Route 53 zone or nameserver delegation) for I001.
- [ ] D002 Confirm the product name Chartivex after trademark and directory clearance (USPTO search for CHARTIVEX in classes 9 and 42, WHOIS for chartivex.market, and the Claude and ChatGPT directories).
- [ ] D003 Provide the country, the refund policy and the retention periods for the terms and privacy pages. Covers FR-003 and FR-005. Refund policy decided 2026-12-08: keep the 7-day full refund and the fewer-than-50-requests condition as drafted in `site/terms.html`, applied by support by hand (no automated refund in the system). Still open: the country for governing law, and the retention periods on the privacy page.
- [x] D004 Decide whether the operator stays an individual or forms a company. Update the operator line on all pages if it changes. Decided 2026-12-08: the operator stays an individual (Yecheng Shao), so the operator line is unchanged.
- [ ] D005 License or replace the market data sources before listing. Blocks P004 and S004. Decision 2026-12-08: hold the listing (option C). Current sources are unofficial or unlicensed, found in `tradingview-mcp` (`origin` is `yechengshao/tradingview-mcp`): TradingView scanner endpoints through `tradingview-screener` and `tradingview-ta`; Yahoo Finance's unofficial chart and options API; Yahoo calls routed through a Webshare rotating proxy when credentials are set (`PROXY_ENABLED` defaults to true in `infra/lambda/runtime-rest.yaml`); and a symbol-search call that sends browser-spoofed headers. Marketaux (free plan) and CoinGecko (free tier) need their commercial terms checked. Check: the owner records a licence or vendor for each source, or a source is removed, and `site/terms.html` section 5 is updated to match. Until then the bracketed note in section 5 stays.

## Phase 1: Content

- [ ] C001 Replace every bracketed placeholder in `site/*.html` once D003 and D004 are answered. Covers FR-008. Check: `grep -rn "\[" site/` returns nothing except intended text.
- [ ] C002 Replace the placeholder support and privacy addresses with a dedicated forwarding address, or confirm shaoyecheng@gmail.com is acceptable as public contact. Covers FR-003 and FR-007. Depends on: D001.
- [ ] C003 Verify the privacy policy against live tool responses. Run a sample of tool calls through the access endpoint and confirm no email, session, trace or request identifier is returned. Record the result in this file. Covers FR-004.
- [ ] C004 Confirm the Claude and ChatGPT menu paths on `support.html` against the current client releases, and update the steps. Covers FR-007.
- [ ] C005 Check that home and terms pages name the independence notice correctly and that no page implies a partnership with TradingView, Anthropic or OpenAI. Covers FR-006.
- [ ] C006 Test the four pages in light and dark modes and at phone width (16px gutter, no horizontal scroll), using a headless browser screenshot at deviceScaleFactor 2. Covers FR-009.

## Phase 2: Review

- [ ] R001 Send the privacy policy and terms to counsel for review, and record the outcome and any changes. Covers FR-003 and FR-005.
- [ ] R002 Owner review of all four pages against spec 004, with the review recorded in this file. Depends on: C001–C006, R001.

## Phase 3: Infrastructure

- [ ] I001 Write `infra/site/site.yaml`: private S3 bucket with Block Public Access, CloudFront distribution with origin access control, ACM certificate in `us-east-1`, and Route 53 alias record for the chosen domain. Covers FR-002 and FR-012. Depends on: D001.
- [ ] I002 Add the least-privilege deployment role to the template, allowing `s3:PutObject`, `s3:DeleteObject` and `s3:ListBucket` on the bucket, and `cloudfront:CreateInvalidation` on the distribution only. Trust only the repository's `site-publish` environment through OIDC. Covers FR-012. Depends on: I001.
- [ ] I003 Validate the template with `cfn-lint` (or the AWS validation call) and review the output. Check: zero errors.
- [ ] I004 Create a change set for `site` in `ca-central-1`, review it, and deploy only after owner approval. Check: stack reaches `CREATE_COMPLETE` and the ACM certificate status is `ISSUED`. Depends on: I003, D001.
- [ ] I005 Record the stack outputs (bucket name, distribution ID, role ARN) in this file. The bucket and distribution IDs are not secrets. Do not record any key or token.

## Phase 4: Publication

- [ ] P001 Write `.github/workflows/publish-site.yml`: triggers on `main` when `site/**` changes and on manual dispatch; uses OIDC with the role from I002; runs in the `site-publish` environment; runs `aws s3 sync site/ s3://<bucket> --delete` and a CloudFront invalidation for `/*`. Covers FR-011.
- [ ] P002 Create the `site-publish` GitHub environment with the owner as required reviewer, and set the role ARN, bucket and distribution as environment variables. Covers FR-011. Depends on: I005.
- [ ] P003 Add a workflow test: a dry run (`aws s3 sync --dryrun`) on a pull request, with no upload. Check: the dry-run lists the four files only.
- [ ] P004 Run the publish workflow from `main` after the owner approves the environment. Check: the run succeeds and each uploaded file matches its local SHA-256 hash. Depends on: D005.

## Phase 5: Verification

- [ ] V001 Check each page returns HTTP 200 over HTTPS on the chosen domain, from a private window. Covers FR-002. Depends on: P004.
- [ ] V002 Search the deployed HTML for placeholders, the old product name, and any external origin (the site loads no external resources). Check: no matches.
- [ ] V003 Confirm the privacy and terms URLs load and the support email link works. Covers acceptance check 1 in spec 004.
- [ ] V004 Record the four public URLs in this file for use in the directory forms. Depends on: V001–V003.

## Phase 6: Listing submission

- [ ] S001 Prepare the Claude connector submission: listing copy, icon, support contact, documentation URL and privacy policy URL, using the public URLs from V004. Confirm with the owner before submitting. Covers acceptance check 4.
- [ ] S002 Prepare the ChatGPT plugin submission: plugin ZIP with `mcp.json` and `plugin.json`, five positive and three negative test cases, the video walkthrough, release notes, and a reviewer test account with a paid or sandbox entitlement. Confirm with the owner before submitting. Depends on: D002, the access service on live billing decision.
- [ ] S003 Confirm the reviewer test account works from outside the company network, without MFA. Covers the ChatGPT rejection reason on sign-in.
- [ ] S004 Submit each listing only after the owner approves it. Record the submission date and status in this file. Depends on: D005.

## Open items

- Live billing and the live Stripe switch are outside this spec. S002 depends on that decision.
- Market data licensing is tracked as D005 and blocks P004 and S004.
