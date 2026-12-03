# Aurum — XAUUSD Technical Analysis

Aurum is a single-page XAU/USD technical-analysis dashboard with H1, H4, M15, M5, M3, M1, and D1 charts, automatic support/resistance zones, and manual chart drawings.

## Live data

The dashboard connects automatically to the public XAUS XAU/USD spot and chart endpoints. The live quote refreshes about once per minute. These are indicative reference prices and can differ from a broker's tradable quote. An optional Twelve Data API key can be entered in settings for its separate history and WebSocket feed; the key stays in this browser and is sent directly to Twelve Data.

M3 candles are aggregated in the browser from one-minute candles, and H4 candles from one-hour candles.

## Run locally

Serve the `repositories` folder over HTTP or HTTPS. For example, run `py -m http.server 8000 --directory repositories`, then open <http://localhost:8000>.

## GitHub Pages

The project site redirects to the application in `repositories/`. GitHub Pages publishes the repository root whenever code is pushed to `main`. The site URL is <https://shafikazizi-spec.github.io/aurum-xauusd/>.
