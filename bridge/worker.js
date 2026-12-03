const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store",
};

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (url.pathname !== "/tick" && url.pathname !== "/quote") return json({ error: "Not found" }, 404);
    const stub = env.QUOTES.get(env.QUOTES.idFromName("pepperstone-xauusd"));
    if (url.pathname === "/quote" && request.method === "GET") return stub.fetch("https://quote.internal/quote");
    if (url.pathname === "/tick" && request.method === "POST") {
      if (!env.FEED_TOKEN || request.headers.get("Authorization") !== `Bearer ${env.FEED_TOKEN}`) return json({ error: "Unauthorized" }, 401);
      const raw = await request.text();
      if (raw.length > 2048) return json({ error: "Payload too large" }, 413);
      let tick;
      try { tick = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
      if (tick.symbol !== "XAUUSD" || !Number.isFinite(+tick.bid) || !Number.isFinite(+tick.ask) || +tick.bid <= 0 || +tick.ask < +tick.bid || !Number.isFinite(+tick.time_msc)) return json({ error: "Invalid XAUUSD tick" }, 400);
      return stub.fetch("https://quote.internal/tick", { method: "POST", body: JSON.stringify(tick) });
    }
    return json({ error: "Method not allowed" }, 405);
  },
};

export class QuoteStore {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/quote" && request.method === "GET") {
      return json(await this.ctx.storage.get("quote") || { status: "waiting", symbol: "XAUUSD" });
    }
    if (url.pathname === "/tick" && request.method === "POST") {
      await this.ctx.storage.put("quote", await request.json());
      return json({ accepted: true });
    }
    return json({ error: "Not found" }, 404);
  }
}
