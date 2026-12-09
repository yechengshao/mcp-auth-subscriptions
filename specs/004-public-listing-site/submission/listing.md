# Listing copy (shared, draft)

Status: draft. Owner decisions are marked **OWNER**.

## Identity

- **Name:** Chartivex **OWNER** (pending D002 clearance)
- **Publisher:** Yecheng Shao, individual, legal name (decided 2026-12-09). Must match the verified identity on the Claude and ChatGPT accounts. The Claude profile full name still shows "Ethan" and needs updating to "Yecheng Shao" before submitting.
- **Category:** Finance **OWNER** (confirm the category name in each directory)

## URLs (from V004, live 2026-12-08)

- Home: https://chartivex.market/
- Support and setup (documentation URL): https://chartivex.market/support.html
- Privacy policy: https://chartivex.market/privacy.html
- Terms of service: https://chartivex.market/terms.html
- Support contact: support@chartivex.market
- Server address: https://access.chartivex.market/mcp **OWNER** confirm this is the production endpoint, not the test stack

## Short description (draft, about 100 characters)

Market data and technical analysis for Claude and ChatGPT: screeners, indicators, prices and news.

## Long description (draft)

Chartivex gives Claude and ChatGPT access to market data tools. Ask for a price quote, a
screener result, a technical analysis of a symbol, a news summary, or a strategy backtest,
and the assistant calls the matching tool and answers from its output.

The tools are read-only. They don't place orders, move money or change anything in your
accounts. Results are for information only. They are not financial, investment, tax or
legal advice, and market data may be delayed, incomplete or inaccurate.

Sign in with your email, choose a plan, and return to your AI client. Plans are paid
through Stripe. Support is at support@chartivex.market.

## Data sources **OWNER**

Market data comes from third-party providers. Name them accurately if the directory asks,
and keep this consistent with the terms page (section 5). The licensing status is open
under D005.

## Screenshots and icon **OWNER**

- Icon: created. `assets/chartivex-logo-1024.png` (1024×1024 PNG, square, full bleed, accent
  blue `#1a5fb4`). The same artwork is copied to `assets/chartivex-composer-icon-1024.png`
  for `composerIcon`. Approved by the owner on 2026-12-09.
- Screenshots: not required (checked 2026-12-09). Claude needs them only for MCP Apps, which this
  server does not serve. ChatGPT's plugin submission requires the icons and a video walkthrough,
  not screenshots. Optional for the listing page. If made, use the live pages or real tool
  output, not mock-ups.

## Accuracy checks before submitting

- Tool titles must not claim more than the data supports. For example, "Real-Time Price
  Quote" (`yahoo_price`) implies live data, while the terms say data may be delayed.
  Consider "Price Quote".
- The Terms and privacy pages must match what the server returns (see the privacy page
  on tool responses, checked 2026-12-09 in the code).
