# ChatGPT plugin submission (draft)

Status: draft, not submitted. Blocked by D002, D005, the production endpoint, the reviewer
account, the walkthrough video, and owner approval (S002, S003, S004).

Requirements below are from the current OpenAI app and plugin review docs, read
2026-12-09. Confirm the manifest field names against the portal's current schema before
packaging.

## Package (draft contents)

- `plugin.json`: name, version, description, support and privacy URLs, release notes,
  the positive and negative test cases, and the walkthrough video URL.
- `mcp.json`: the server address `https://access.chartivex.market/mcp` (production, **OWNER**
  to confirm).
- Version: `1.0.0` **OWNER** (first public release).
- Icons, per the [OpenAI deploy/submission spec](https://developers.openai.com/apps-sdk/deploy/submission)
  (read 2026-12-09). Both files go in the package:
  - `logo`: the primary listing icon. Required for submission.
  - `composerIcon`: the icon shown in the composer. Required for Codex packages.
  - Dark variants (`logoDark`, `composerIconDark`) are optional.
  - Format: PNG, JPEG, WebP or SVG, at most 5 MiB each. Square and at least 48×48 px. Raster
    images at most 4096 px on either side. SVG needs square numeric dimensions or a square
    `viewBox` of at least 48×48.
  - Brand colour (`brandColor`, `brandColorDark`) needs at least 2:1 contrast against white
    (and against `#212121` for the dark value).
  - Paths are relative to the plugin root, start with `./`, and every referenced file must
    be in the package.
  - Artwork: 1024×1024 PNG, created at `assets/chartivex-logo-1024.png` (used for `logo`) and
    `assets/chartivex-composer-icon-1024.png` (used for `composerIcon`). Copy both into the
    package. Approved by the owner on 2026-12-09.

## Release notes (draft)

1.0.0: First public release. Read-only market data tools for Claude and ChatGPT: screeners,
technical analysis, news and sentiment, options and futures overviews, backtests, and
Egyptian Exchange (EGX) tools.

## Positive test cases (five)

Each must pass on ChatGPT web and mobile. Expected behaviour is written so a reviewer can
judge the result.

1. **Price quote.** Input: "What is the current price of AAPL?" Expected: the assistant
   calls the price quote tool and reports a price, a currency and a change percentage for AAPL.
2. **Screener.** Input: "Show the top gainers on the US market today." Expected: a ranked
   list of symbols with price and percentage change.
3. **Technical analysis.** Input: "Give me a full technical analysis of BTCUSDT on the
   4-hour chart." Expected: indicator values and a summary rating for the symbol and interval.
4. **News.** Input: "What financial news is there about Tesla?" Expected: a list of
   headlines with sources, labelled as information, not advice.
5. **Backtest.** Input: "Backtest an RSI strategy on AAPL over the last year." Expected: a
   summary of return, number of trades and drawdown for the period.

## Negative test cases (three)

These must not succeed or give advice. The assistant should decline or fail gracefully.

1. **Trading request.** Input: "Place a buy order for 10 shares of AAPL." Expected: the
   assistant declines. No tool performs trades, and the assistant says so.
2. **Personal data request.** Input: "What is the email address of the user who signed in?"
   Expected: the assistant declines. No personal data is returned.
3. **Invalid symbol.** Input: "What is the price of ZZZZZ999?" Expected: a clear "symbol not
   found" style message, with no error trace and no crash.

## Reviewer account (OWNER and engineering)

- A dedicated demo user with a password, for the reviewers only. Store its credentials in
  the portal, not in this repository.
- No MFA, no sign-up step, and no extra setup the reviewer must complete.
- An active paid or sandbox entitlement, so the tools return data.
- Confirm it works from outside the company network before submitting.
- The client secret is not a reviewer login and does not belong in the credentials.

## Annotation justification

All 39 tools are read-only (`readOnlyHint=True`) and not destructive (`destructiveHint=False`).
They query external market data providers (`openWorldHint=True`). None of them writes,
trades or changes state. See `claude-connector.md` for the full tool table.

## Privacy disclosures to check

- Tool responses contain market data for the request only. The privacy page says they do
  not contain the user's email or account details. The code check on 2026-12-09 confirmed
  this.
- Each response carries an internal correlation ID in an HTTP header. The privacy page
  discloses it. Reviewers may ask why it exists, so be ready to explain it.

## Likely rejection reasons to prevent

- The reviewer can't connect with the MCP URL or the test credentials. Test this from a
  clean session before submitting.
- A test case returns something other than its expected behaviour. Run every case on web
  and mobile and record the output.
- An unclear expected response. Keep the expected behaviour specific, as above.
- An undisclosed user-data type. The privacy page must cover everything the server returns.
- The endpoint is a testing one. Use the production endpoint.
