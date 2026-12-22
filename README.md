# HADC paper trading dashboard

**Live page:** https://gauravrswankhede.github.io/hadc-trading-dashboard/

A one-page overview of the OfficialHADC v1.4 paper forward test (Heikin Ashi, TradingView alerts → Google Apps Script logger → Google Sheet). It reads the published copy of the tracking sheet straight from the browser and refreshes every minute. There is no server, no build step and no secret in this repo.

## What the page shows

- **Key numbers:** live P&L after fees, win rate, profit factor, open trades with unrealised P&L, and the all-time total including paused charts.
- **Coin × timeframe grid:** every chart, coloured by state (in profit, in loss, new, paused). Tap a cell to filter the trade list to that chart.
- **Equity curve:** cumulative P&L after fees, for live charts or for all charts.
- **Best and worst charts:** ranked by P&L after fees.
- **Open trades:** marked to the latest Binance price.
- **All trades:** filter by coin, timeframe, result and live/paused.
- **Decision log:** every change made to the test and the numbers behind it.

## How it works

| Piece | Where |
|---|---|
| Signals | TradingView alerts (OfficialHADC_v1.4, once per bar close) |
| Logging | Google Apps Script web app writes each trade to the sheet |
| Data for this page | Sheet tabs published to the web as CSV: Scoreboard, Decisions, Trades 5m/15m/30m/45m/1h |
| Live prices | Binance public market data (`data-api.binance.vision`) |

The raw alert log and the Control tab are **not** published.

## Adding another market or asset

1. In the Google Sheet, create the new trades tab with the same columns:
   `Trade #, Side, Symbol, Chart TF, Entry Time, Entry Price, Exit Time, Exit Price, Move %, P&L $, Result, Status`.
2. **File → Share → Publish to web → Published content & settings**, tick the new tab.
3. Add a line to `TRADE_TABS` in [`config.js`](config.js) with the tab's `gid` (the number after `gid=` in the sheet URL) and its timeframe in minutes.
4. Add the new rows to the Scoreboard tab so the page knows whether each chart is ON or paused.

Live prices are fetched only for `BINANCE:` symbols. Other markets show entry prices and closed P&L.

## Files

- `index.html` – page layout
- `app.js` – loads the CSVs, works out the numbers and draws the charts (Chart.js)
- `style.css` – styling
- `config.js` – sheet id, tab ids, trade size and fees

Paper trading only. No real money is involved.
