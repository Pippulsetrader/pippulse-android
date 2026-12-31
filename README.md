# PipPulse v0.7 — Analysis-first balanced scalping

Installable Android PWA prototype. This is not an APK and is not an MT5 indicator. It does not place orders.

## Markets and timeframes
- EURUSD, GBPUSD, USDJPY, XAUUSD
- M1, M5, M15, M30
- Biquote indicative live feed; not the user's FBS execution feed

## v0.7 changes
- Repairs the duplicate chart pointer handlers and malformed notification listener present in the prior deployed `app.js`.
- Uses Biquote SignalR `/hubs/tick` for live tick updates and `ReceiveCandle` events for closed candles, with automatic reconnect and REST fallback.
- Live ticks update the forming chart candle; signal analysis remains based on closed candles.
- Analysis-first dashboard: EMA200 higher-timeframe direction, EMA20/50 local alignment, RSI, MACD, ATR, simple recent market-structure classification, and a six-check confluence score.
- Displays potential/watch states separately from confirmed BUY/SELL. Confirmation requires at least five of six checks plus a pullback rejection or breakout trigger, and still respects spread and stale-feed guards.
- Strong label requires all six checks. This is a rule-based prototype, not a proven accuracy claim.
- Stores one active signal plan locally; tracks TP1/TP2 and closes the plan at TP3 or SL using indicative live bid/ask. Completed outcomes are stored in local device history. This tracker is not connected to an FBS position and does not execute or manage broker orders.
- Chart supports horizontal pointer dragging and a Latest button.
- Service worker cache version bumped to v0.7 to avoid serving the old broken app.js.

## Data source
Biquote public API: `https://biquote.io/api`; SignalR hub: `https://biquote.io/hubs/tick`. Tick stream uses `Subscribe` and `ReceiveTick`; candle events use `SubscribeCandles` and `ReceiveCandle`. The browser loads the SignalR client from cdnjs.

## Deployment
Upload/replace `app.js`, `index.html`, `sw.js`, and `README.md` in the repository root, then commit to `main`. Keep `manifest.webmanifest` and `assets/icon.svg` unchanged. Netlify should deploy from the linked GitHub repository. After deployment, close old app tabs and reopen the site; if installed PWA remains stale, clear site data or remove/reinstall the home-screen app.

## Important limitations and testing
- Browser SignalR availability, API field formats, Android browser behaviour, and data quality must be tested on-device. REST polling is retained as a fallback when streaming cannot connect.
- EMA200 requires 200 closed higher-timeframe candles stored locally; clearing site data/browser storage removes that accumulated history.
- The one-active-plan tracker persists in local storage and only monitors the currently selected symbol's live quote; keep the matching symbol selected while tracking a plan.
- Biquote quotes can differ from FBS prices and spreads. News calendar availability depends on the provider.
- No guaranteed accuracy, profitability, or exact execution price. Validate on demo before any real-money use.
