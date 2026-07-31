/**
 * Webhook receiver (Node 18+ built-in http, no framework).
 *
 *   FZ_WEBHOOK_SECRET=... npx tsx examples/webhook-server.ts
 *
 * Register the endpoint once (or from the reseller panel):
 *
 *   await fz.webhooks.set({ url: "https://shop.example.com/webhooks/fazercards" });
 *   const { secret } = (await fz.webhooks.get())!;
 */
import { createServer } from "node:http";
import { parseWebhookEvent, WebhookSignatureError } from "../src/index.js";

const SECRET = process.env.FZ_WEBHOOK_SECRET!;

// A retried delivery repeats its event_id, so remember the ones already handled.
// In production use Redis or a unique column, not a Set.
const seen = new Set<string>();

const server = createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/webhooks/fazercards") {
    res.writeHead(404).end();
    return;
  }

  // Collect the RAW bytes — the signature covers them, not the re-encoded JSON.
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c as Buffer));
  req.on("end", () => {
    const raw = Buffer.concat(chunks);
    const signature = (req.headers["x-webhook-signature"] as string) ?? "";

    let event;
    try {
      event = parseWebhookEvent(raw, signature, SECRET);
    } catch (err) {
      if (err instanceof WebhookSignatureError) {
        res.writeHead(401).end("bad signature");
        return;
      }
      res.writeHead(400).end("bad body");
      return;
    }

    // Idempotent handling: retries land after ~1 min, ~5 min and ~30 min.
    if (seen.has(event.event_id)) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, duplicate: true }));
      return;
    }
    seen.add(event.event_id);

    const data = event.data as Record<string, unknown>;
    switch (event.event) {
      case "order.created":
        console.log(`order ${data.order_id} created`);
        break;
      case "order.status_changed":
        console.log(`order ${data.order_id} -> ${data.status}`);
        // fulfil / refund your customer here
        break;
      case "manual_service.chat.message":
      case "manual_service.chat.waiting_reply":
        console.log(`chat activity on ${data.order_id}`);
        break;
      case "webhook.test":
        console.log("test delivery received");
        break;
    }

    // Answer 2xx quickly — anything else counts as a failed delivery, and 50
    // consecutive failures auto-disable the endpoint.
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
});

server.listen(8000, () => console.log("listening on http://localhost:8000"));
