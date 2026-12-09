# Claude connector submission (draft)

Status: draft, not submitted. Blocked by D002, D005 and owner approval (S004).

## Checklist (from the current Claude connector docs, read 2026-12-09)

- [ ] Submitter has a paid Claude plan (on Team or Enterprise, an Owner submits).
- [ ] Documentation URL: `https://chartivex.market/support.html`
- [ ] Privacy policy URL: `https://chartivex.market/privacy.html`
- [x] Icon: artwork approved by the owner on 2026-12-09 (`assets/chartivex-logo-1024.png`).
- [x] Screenshots: not required. Carousel screenshots are for MCP Apps only, and this server serves none: no `ui://` resources, no HTML responses and no UI metadata in `tradingview-mcp` (checked 2026-12-09). The README's charts demo describes the hosted TradingMCP service, not this server.
- [ ] Every tool has a title and a `readOnlyHint` or `destructiveHint`. Done for all 39 tools (table below).
- [ ] Test every tool with the MCP Inspector, and as a custom connector in Claude.
- [ ] Confirm the endpoint is the production server, not the test stack.
- [ ] Confirm the portal entry point on the day of submission (`claude.ai/directory/manage` per the current docs).
- [ ] Expect the listing to start as a Community connector.

## Tool annotations

All 39 tools are annotated in `tradingview-mcp/src/tradingview_mcp/server.py` with
`readOnlyHint=True`, `destructiveHint=False`, `openWorldHint=True`. They query external
market data and do not write anything.

| Tool name | Title (as annotated) |
|---|---|
| top_gainers | Top Gainers Screener |
| top_losers | Top Losers Screener |
| bollinger_scan | Bollinger Squeeze Scanner |
| rating_filter | Bollinger Rating Filter |
| coin_analysis | Full Technical Analysis |
| consecutive_candles_scan | Consecutive Candles Scanner |
| advanced_candle_pattern | Candlestick Pattern Analysis |
| volume_breakout_scanner | Volume Breakout Scanner |
| volume_confirmation_analysis | Volume Confirmation Analysis |
| smart_volume_scanner | Smart Volume Scanner |
| multi_agent_analysis | Multi-Agent Market Debate |
| egx_market_overview | EGX Market Overview |
| egx_sector_scan | EGX Sector Scan |
| egx_sector_scanner | EGX Sector Rotation Scanner |
| egx_index_analysis | EGX Index Analysis |
| egx_stock_screener | EGX Stock Screener |
| egx_trade_plan | EGX Trade Plan |
| egx_fibonacci_retracement | EGX Fibonacci Retracement |
| smart_money_analysis | Smart Money Analysis |
| egx_smart_money_scanner | EGX Smart Money Scanner |
| multi_timeframe_analysis | Multi-Timeframe Analysis |
| market_sentiment | Market News Sentiment |
| financial_news | Financial News Feed |
| combined_analysis | Combined TA + Sentiment + News |
| backtest_strategy | Strategy Backtest |
| compare_strategies | Strategy Comparison Race |
| walk_forward_backtest_strategy | Walk-Forward Backtest |
| yahoo_price | Real-Time Price Quote (consider "Price Quote"; see listing.md) |
| market_snapshot | Global Market Snapshot |
| bitcoin_market_pulse | Bitcoin Market Pulse |
| stock_extended_hours | Extended-Hours Stock Price |
| stock_options_chain | Options Chain |
| stock_options_unusual_activity | Unusual Options Activity |
| futures_market_overview | Futures Market Overview |
| futures_top_movers | Futures Top Movers |
| futures_category_snapshot | Futures Category Snapshot |
| futures_watchlist | Futures Watchlist |
| stock_screener | US Stock Screener |
| stock_prices | Multi-Symbol Stock Prices |

Before submitting, confirm the production server lists the same 39 tools with
`tools/list` on `https://access.chartivex.market/mcp`.
