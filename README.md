# PipPulse Android prototype 0.2

Installable Progressive Web App (PWA) prototype for Android. It is not an APK and it is not a custom indicator installed inside MT5 Android.

## Included
- Initial watchlist: EURUSD, GBPUSD, USDJPY, XAUUSD
- Independent indicative market data from Biquote public REST endpoints
- M1, M5, M15, M30 candle display
- M15 EMA 50/200 trend + entry-timeframe RSI 14 cross of 50
- MACD 12/26/9 confirmation for STRONG signals
- ATR 14 and spread/stale quote safety checks
- High-impact economic calendar view for CPI/inflation, NFP/payrolls, rates/FOMC
- Manual trading only; no order execution

## EMA200 history limitation: addressed by local accumulation
Biquote documents a rolling OHLC window of up to 192 M15 candles, which is eight short of the original 200-period EMA requirement. Version 0.2 now:
1. Loads the available closed M15 candles from Biquote.
2. Stores closed candles per symbol in browser local storage.
3. Merges new closed M15 candles into the saved history on each refresh.
4. Uses the original EMA200 only after at least 200 closed M15 bars are available.
5. Keeps signals at WAIT until enough bars are collected.

With 192 closed bars available, it may take roughly two more hours of M15 candles to reach 200. The exact wait depends on how many closed bars the feed returns. Keep the app open and connected to the internet while collecting. Saved history remains on that device/browser origin; clearing site data or changing browser/device can erase it. This avoids introducing a second data provider or a mismatched historical feed.

## Data source notes
Biquote is an independent indicative feed, not FBS. Its bid/ask spread and mid-price may differ from FBS quotes. Compare the app's feed with your FBS terminal before using any signals.

## Run locally
Serve this folder over HTTPS (or localhost) using any static web server. Do not open `index.html` directly as a file because service workers and installability require a secure origin.

Example:
```bash
python -m http.server 8000
```
For Android installation, deploy the folder to an HTTPS host, open the URL in Chrome on Android, then use ⋮ → Add to Home screen / Install app.

## Notifications
The prototype can request browser notification permission and issue local notifications while the app is open. It does not provide reliable background push while the app is closed. Background push requires a hosted push service and backend.

## Important validation still required
- Verify that the live API response and candle timestamps are correct on the intended Android browser.
- Compare signal timestamps and values against the original MQL5 indicator over the same historical feed, accounting for feed differences.
- Validate XAUUSD symbol availability and session handling.
- Add automated unit tests and production error telemetry.
- Do not use signals for live trading until independently validated.


## v0.5 Balanced scalping update
- M1/M5 are the intended entry timeframes; M15/M30 remain available for broader context.
- Signal logic requires higher-timeframe EMA50/EMA200 direction, local EMA20/EMA50 alignment, RSI momentum (>=52 for BUY, <=48 for SELL), MACD agreement, and a closed-candle break of the prior candle high/low.
- Strong signals require additional RSI momentum and breakout distance.
- Trade plan: estimated entry at the latest closed candle close; SL 1.2 x ATR(14); TP1 1R, TP2 1.5R, TP3 2R.
- WAIT remains when history, data quality, spread or setup conditions are insufficient. No trade execution is performed.
- This is an experimental signal design and must be tested on demo; it does not promise accuracy or profit. Independent feed prices may differ from FBS.
