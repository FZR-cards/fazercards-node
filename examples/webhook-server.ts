/**
 * Webhook receiver (Node 20+ built-in http, no framework).
 *
 *   FAZER_WEBHOOK_SECRET=whsec_xxx... npx tsx examples/webhook-server.ts
 *
 * Register the resulting public URL in the reseller panel under
 * Settings → Webhooks.
 */
import { createServer } from "node:http";
import { parseWebhookEvent } from "../src/index.js";

const PORT = 8080;
const SECRET = process.env.FAZER_WEBHOOK_SECRET ?? "";

const server = createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/webhooks/fazercards") {
    res.writeHead(404);
    return res.end();
  }

  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks);
    const sig = (req.headers["x-fazercards-signature"] as string | undefined) ?? "";

    try {
      const event = parseWebhookEvent(raw, sig, SECRET);
      switch (event.type) {
        case "order.completed":
          console.log("✓ delivered:", event.order.id, "code:", event.order.code);
          break;
        case "order.failed":
          console.log("✗ failed:", event.order.id, "reason:", event.reason);
          break;
        case "order.refunded":
          console.log("↩ refunded:", event.order.id);
          break;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      console.error("webhook rejected:", err);
      res.writeHead(401);
      res.end("bad signature");
    }
  });
});

server.listen(PORT, () => {
  console.log(`Listening on http://localhost:${PORT}/webhooks/fazercards`);
});
