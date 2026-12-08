# Tasks 004: Public listing site

**Updated**: 2026-12-08 · **Status**: On hold, not published. The listing waits on market data licensing (D005). The site bucket is empty (checked 2026-12-08) and the publish workflow is not on `main`. Do not merge this branch to `main` until D005 is closed, because the publish workflow runs from `main`.

Scope: `site/`, `infra/site/`, `.github/workflows/publish-site.yml`, and this folder. Do not change access or billing code or templates in this feature. Each task ends with a visible check: a file, a test output, a URL, or a recorded decision.

## Phase 0: Decisions (owner)

- [x] D001 Public domain is `chartivex.market`, registered by the operator (recorded 2026-12-06). Covers FR-010. Still to confirm: WHOIS shows the operator as registrant with privacy on, and the DNS host (Route 53 zone or nameserver delegation) for I001.
- [ ] D002 Confirm the product name Chartivex after trademark and directory clearance (USPTO search for CHARTIVEX in classes 9 and 42, WHOIS for chartivex.market, and the Claude and ChatGPT directories).
- [x] D003 Provide the country, the refund policy and the retention periods for the terms and privacy pages. Covers FR-003 and FR-005. Refund policy decided 2026-12-08: keep the 7-day full refund and the fewer-than-50-requests condition as drafted in `site/terms.html`, applied by support by hand (no automated refund in the system). Country set to British Columbia, Canada (terms section 10), and retention periods set on the privacy page, 2026-12-08.
- [x] D004 Decide whether the operator stays an individual or forms a company. Update the operator line on all pages if it changes. Decided 2026-12-08: the operator stays an individual (Yecheng Shao), so the operator line is unchanged.
- [ ] D005 License or replace the market data sources before listing. Blocks P004 and S004. Decision 2026-12-08: hold the listing (option C). Current sources are unofficial or unlicensed, found in `tradingview-mcp` (`origin` is `yechengshao/tradingview-mcp`): TradingView scanner endpoints through `tradingview-screener` and `tradingview-ta`; Yahoo Finance's unofficial chart and options API; Yahoo calls routed through a Webshare rotating proxy when credentials are set (`PROXY_ENABLED` defaults to true in `infra/lambda/runtime-rest.yaml`); and a symbol-search call that sends browser-spoofed headers. Check: the owner records a licence or vendor for each source, or a source is removed, and `site/terms.html` section 5 is updated to match. Until then the bracketed note in section 5 stays.
  - Terms readings, 2026-12-08 (agent reads of live pages; not legal advice):
    - TradingView (Terms of Use, Sections 3, 10, 12(a), 27.3): market data is display-only. Commercial use is not permitted "unless a separate agreement" allows it. Automated access is barred, and a breach ends the licence. Current use is not permitted. Business and data-licence pages are not yet read.
    - Yahoo (Terms of Service, last updated 1 Nov 2026; Sections 2(d) item 9, 2(e), 2(h), 7(c)): automated collection is barred "for any purpose" without prior permission. Commercial use needs written permission. No published commercial price was found. The official finance API appears discontinued (secondary sources only).
    - CoinGecko (API terms, 5 Sept 2025; cl. 4.1.6, 6.2; pricing page): paid plans may charge for products that use the API. The Demo plan is not listed for commercial use. Redistribution is barred. The attribution wording conflicts ("Powered by" in the terms, "Data provided by" in the paid-plan FAQ). The keyless API is not addressed and needs written confirmation.
    - Marketaux (Terms, last updated 10 Jan 2021; pricing page): personal, non-commercial use only. Commercial use needs Marketaux's approval. The pricing page lists the free plan at 25 requests a day, but `marketaux_service.py:9` assumes 100, and `MARKETAUX_DAILY_BUDGET` is set to 90.
    - TradingMCP (hosted version of this server; terms 1 Dec 2026): names Marketaux as licensed for news and sentiment only, and Yahoo Finance only as an example. Claims no licence for price data. Its scanners, technical-analysis and futures tools are "moving to a new data source" (not named).
  - Still open: read TradingView's business and data-licence pages, get Yahoo's and TradingView's commercial terms in writing, confirm CoinGecko's keyless API status, and confirm Marketaux's commercial approval and live quota.

## Phase 1: Content

- [ ] C001 Replace every bracketed placeholder in `site/*.html` once D003 and D004 are answered. Covers FR-008. Check: `grep -rn "\[" site/` returns nothing except intended text.
- [ ] C002 Replace the placeholder support and privacy addresses with a dedicated forwarding address, or confirm shaoyecheng@gmail.com is acceptable as public contact. Covers FR-003 and FR-007. Depends on: D001.
- [ ] C003 Verify the privacy policy against live tool responses. Run a sample of tool calls through the access endpoint and confirm no email, session, trace or request identifier is returned. Record the result in this file. Covers FR-004.
- [ ] C004 Confirm the Claude and ChatGPT menu paths on `support.html` against the current client releases, and update the steps. Covers FR-007.
- [x] C005 Check that home and terms pages name the independence notice correctly and that no page implies a partnership with TradingView, Anthropic or OpenAI. Covers FR-006. Checked 2026-12-08: the terms page named only TradingView, so it now names Anthropic and OpenAI too. Home page already named all three. No page implies a partnership.
- [x] C006 Test the four pages in light and dark modes and at phone width (16px gutter, no horizontal scroll), using a headless browser screenshot at deviceScaleFactor 2. Covers FR-009. Checked 2026-12-08 with Playwright (local files, no network): 16 layout, colour and console checks passed (phone 375px and desktop 1280px, light and dark), with no horizontal scroll, 16px gutters, no console errors and no external requests. Phone-width screenshots at deviceScaleFactor 2 are in `/tmp/claude-0/-home-user/469dc13a-ca5f-5fd9-8677-cff32676aeca/scratchpad/c006/dsf2/` (not committed).

## Phase 2: Review

- [ ] R001 Send the privacy policy and terms to counsel for review, and record the outcome and any changes. Covers FR-003 and FR-005.
- [ ] R002 Owner review of all four pages against spec 004, with the review recorded in this file. Depends on: C001–C006, R001.

## Phase 3: Infrastructure

- [ ] I001 Write `infra/site/site.yaml`: private S3 bucket with Block Public Access, CloudFront distribution with origin access control, ACM certificate in `us-east-1`, and Route 53 alias record for the chosen domain. Covers FR-002 and FR-012. Depends on: D001.
- [ ] I002 Add the least-privilege deployment role to the template, allowing `s3:PutObject`, `s3:DeleteObject` and `s3:ListBucket` on the bucket, and `cloudfront:CreateInvalidation` on the distribution only. Trust only the repository's `site-publish` environment through OIDC. Covers FR-012. Depends on: I001.
- [ ] I003 Validate the template with `cfn-lint` (or the AWS validation call) and review the output. Check: zero errors.
- [ ] I004 Create a change set for `site` in `ca-central-1`, review it, and deploy only after owner approval. Check: stack reaches `CREATE_COMPLETE` and the ACM certificate status is `ISSUED`. Depends on: I003, D001.
- [x] I005 Record the stack outputs (bucket name, distribution ID, role ARN) in this file. Recorded 2026-12-08 from stack `mcp-site`: bucket `mcp-site-sitebucket-bk2x0ibl9ci8`, distribution `EALOD22U1K6MM`, role `arn:aws:iam::503098479806:role/mcp-site-SitePublisherRole-8btbgfiYPyqD`. Also in `docs/runbook.md` section 8. The bucket and distribution IDs are not secrets. Do not record any key or token.

## Phase 4: Publication

- [ ] P001 Write `.github/workflows/publish-site.yml`: triggers on `main` when `site/**` changes and on manual dispatch; uses OIDC with the role from I002; runs in the `site-publish` environment; runs `aws s3 sync site/ s3://<bucket> --delete` and a CloudFront invalidation for `/*`. Covers FR-011.
- [x] P002 Create the `site-publish` GitHub environment with the owner as required reviewer, and set the role ARN, bucket and distribution as environment variables. Covers FR-011. Depends on: I005. Environment created by the owner, with the variables set, 2026-12-08. Values and procedure in `docs/runbook.md` section 8.
- [ ] P003 Add a workflow test: a dry run (`aws s3 sync --dryrun`) on a pull request, with no upload. Check: the dry-run lists the four files only.
- [x] P004 Run the publish workflow from `main` after the owner approves the environment. Check: the run succeeds and each uploaded file matches its local SHA-256 hash. Depends on: D005. Run 48191155720 (commit `35d40a8`) completed successfully on 2026-12-08, including the SHA-256 verification and the CloudFront invalidation. Published while D005 (data licensing) is still open, by owner decision.

## Phase 5: Verification

- [x] V001 Check each page returns HTTP 200 over HTTPS on the chosen domain, from a private window. Covers FR-002. Depends on: P004. Checked 2026-12-08 with curl (not a private browser window): `https://chartivex.market/`, `/privacy.html`, `/support.html` and `/terms.html` all return 200.
- [x] V002 Search the deployed HTML for placeholders, the old product name, and any external origin (the site loads no external resources). Check: no matches. Checked 2026-12-08 on the live HTML: no `[` placeholders, no `tradingview.chat`, CryptoSieve or TradingMCP names, and no external scripts, stylesheets or links.
- [x] V003 Confirm the privacy and terms URLs load and the support email link works. Covers acceptance check 1 in spec 004. Checked 2026-12-08: both URLs return 200, and the `mailto:` links point to `support@chartivex.market` and `privacy@chartivex.market`. Mail delivery to the forwarding addresses was tested earlier with the mail forwarder. No new test email was sent.
- [x] V004 Record the four public URLs in this file for use in the directory forms. Depends on: V001–V003. Public URLs: `https://chartivex.market/`, `https://chartivex.market/privacy.html`, `https://chartivex.market/support.html`, `https://chartivex.market/terms.html`. Directory forms are still on hold (Phase 6 skipped).

## Phase 6: Listing submission (skipped at owner request, 2026-12-08)

- [ ] S001 Prepare the Claude connector submission: listing copy, icon, support contact, documentation URL and privacy policy URL, using the public URLs from V004. Confirm with the owner before submitting. Covers acceptance check 4.
- [ ] S002 Prepare the ChatGPT plugin submission: plugin ZIP with `mcp.json` and `plugin.json`, five positive and three negative test cases, the video walkthrough, release notes, and a reviewer test account with a paid or sandbox entitlement. Confirm with the owner before submitting. Depends on: D002, the access service on live billing decision.
- [ ] S003 Confirm the reviewer test account works from outside the company network, without MFA. Covers the ChatGPT rejection reason on sign-in.
- [ ] S004 Submit each listing only after the owner approves it. Record the submission date and status in this file. Depends on: D005.

## Open items

- Live billing and the live Stripe switch are outside this spec. S002 depends on that decision.
- Market data licensing is tracked as D005 and blocks P004 and S004.
- Owner decision, 2026-12-08: publish the 30-day account-deletion statement on the privacy page before deletion code exists. As of this date, no code in `access/` or `billing/` deletes account data. Build deletion, or change the sentence, before the first real user signs up. This is a known gap, not a verified practice.
- Owner decision, 2026-12-08: publish without counsel review. The counsel notes and the draft notice were removed from the terms page.
