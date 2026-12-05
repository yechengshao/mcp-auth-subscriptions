# Spec 004: Public listing site

**Created**: 2026-12-05 · **Branch**: `claude/mcp-subscription-review-q2q1qp` · **Status**: Draft, pending owner approval · **Owner**: Yecheng Shao

## Purpose

Provide the public, HTTPS pages that the Claude connector directory and the ChatGPT plugin directory require before a listing can be reviewed: a home page, support and setup, a privacy policy, and terms of service. The pages are static files in `site/` and are hosted separately from the access and billing runtimes.

## Scope and decisions

- **Product name:** Pivotra. The `.com` domain is listed for sale, so the domain choice is open (see FR-010). The trademark and domain clearance is not complete.
- **Operator:** Yecheng Shao, as an individual, until the owner decides to form a company. The pages must name the operator, and the name must match the Stripe account.
- **Contact:** shaoyecheng@gmail.com for support and privacy. A dedicated forwarding address is preferred before publication.
- **Hosting:** a private S3 bucket behind CloudFront, with an ACM certificate in `us-east-1` and a Route 53 record. The template lives at `infra/site/site.yaml` (not yet written).
- **Publication:** a GitHub Actions workflow uploads `site/` to the bucket, using OIDC and an approval gate in a `site-publish` environment, as the access image workflow does. Not yet written.
- **Out of scope:** a marketing site, blog, analytics, cookies, or any application logic. The access and billing runtimes are unchanged.

## Requirements

- **FR-001:** Four pages exist: `index.html`, `support.html`, `privacy.html`, `terms.html`. Each links to the others in one navigation bar.
- **FR-002:** Every page is served over HTTPS on the chosen domain, with no mixed content.
- **FR-003:** The privacy policy names the operator, the contact, every category of personal data collected, its purpose, the service providers (AWS, Amazon Cognito, Stripe, and Google for optional sign-in), retention periods, and how a user can request access or deletion.
- **FR-004:** The privacy policy states what tool responses contain. It must match the live tool responses, verified before publication.
- **FR-005:** The terms state the operator, the subscription and refund rules, the no-advice notice, the third-party data terms, acceptable use, limits of liability, and the governing law.
- **FR-006:** The home and terms pages state that the service is independent and not affiliated with TradingView, Anthropic or OpenAI.
- **FR-007:** The support page gives setup steps for Claude and ChatGPT, with the server address `https://access.tradingview.chat/mcp`, plus common problems and a support contact. Menu paths are checked against the current client releases before publication.
- **FR-008:** No placeholder text remains. Every bracketed `[ ]` value is replaced or removed before publication.
- **FR-009:** Pages render in light and dark modes and at phone width without horizontal scrolling.
- **FR-010:** The domain is chosen and owned by the operator before deployment. Using `tradingview.chat` as the brand domain is not allowed.
- **FR-011:** Publication runs only from `main`, after the owner approves the `site-publish` environment. Each publication invalidates the CloudFront cache.
- **FR-012:** The bucket is private. Only CloudFront can read it, and the deployment role can write only to that bucket and invalidate that distribution.

## Acceptance checks

1. Each page returns HTTP 200 over HTTPS from the chosen domain, and the privacy and terms URLs work from a private window.
2. A search of `site/` finds no bracketed placeholder and no leftover name.
3. The privacy policy matches a sample of live tool responses (no email, session or trace identifiers).
4. Both directory forms accept the URLs: the Claude connector submission and the ChatGPT plugin submission, each showing the public privacy policy and support contact.
5. Counsel has reviewed the privacy policy and terms, and the review is recorded in `tasks.md`.

## Open decisions

- Domain for the site and the public brand (FR-010).
- Trademark and directory clearance for Pivotra.
- Country for the governing-law clause, and the refund and retention terms.
- Whether the operator remains an individual or a company is formed.
