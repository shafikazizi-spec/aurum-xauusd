# Pepperstone MT5 live tick bridge

This bridge sends read-only XAUUSD Bid/Ask ticks from an MT5 Expert Advisor to a Cloudflare Worker. The GitHub Pages chart polls the Worker once per second and plots the Pepperstone midpoint. It does not send orders or account information. MT5 must remain online, connected to Pepperstone, and running the EA for the site to receive new ticks.

## 1. Publish the relay

Install Node.js, then open PowerShell in this `bridge` folder:

```powershell
npm install --global wrangler
wrangler login
wrangler deploy
wrangler secret put FEED_TOKEN
```

The first deploy prints a URL similar to `https://aurum-pepperstone-feed.<your-account>.workers.dev`. When asked for `FEED_TOKEN`, enter a long random value and save it privately. `secret put` deploys the secret immediately. Do not put it in the website or commit it.

## 2. Start the MT5 sender

1. In MT5, open **File → Open Data Folder**.
2. Copy `PepperstoneTickBridge.mq5` into `MQL5\Experts`.
3. Open it in MetaEditor and compile it.
4. In MT5 **Tools → Options → Expert Advisors**, allow WebRequest for the Worker base URL (the `https://...workers.dev` address without `/tick`).
5. Open Pepperstone's XAUUSD chart, attach **PepperstoneTickBridge**, then set `WorkerBaseUrl` to the Worker base URL and `FeedToken` to the same secret used in step 1. Enable Algo Trading.

The EA only sends market ticks; it contains no order functions. The MT5 terminal must stay open and connected. If your broker uses a symbol suffix, set `SymbolToSend` to the exact chart symbol in EA inputs; the outgoing symbol remains XAUUSD.

## 3. Connect the hosted chart

Open the Aurum site, click the gear, enter the Worker URL, then choose **Sambung Pepperstone MT5**. The URL is saved in this browser. The feed token is never entered into the site. The page checks once per second; market movement only arrives when Pepperstone publishes a tick.

## Notes

- A Cloudflare account and first deployment are required; GitHub Pages cannot run this backend.
- `/quote` is public and read-only so the hosted chart can fetch the latest price. `/tick` requires the private bearer token.
- The chart's historical candles initially come from the existing public history source; subsequent live candle updates use Pepperstone's MT5 midpoint. Historical Pepperstone bars are not downloaded by this bridge.
- MT5 `WebRequest` is synchronous and requires the Worker host in the terminal's allowed URL list. A failed request is printed in the MT5 Experts log.
