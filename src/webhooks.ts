import { createHmac, timingSafeEqual } from "node:crypto";
import type { WebhookEvent } from "./types.js";

/**
 * HMAC-SHA256 signature verification for FazerCards outbound webhooks.
 *
 * The server sends an `X-FazerCards-Signature` header on every webhook —
 * the hex digest of the raw request body keyed by your webhook secret.
 * Always verify before processing the event.
 *
 * @example
 * import express from "express";
 * import { verifyWebhookSignature } from "fazercards";
 *
 * app.post(
 *   "/webhooks/fazercards",
 *   express.raw({ type: "application/json" }),
 *   (req, res) => {
 *     const sig = req.header("x-fazercards-signature") ?? "";
 *     if (!verifyWebhookSignature(req.body, sig, process.env.WEBHOOK_SECRET!)) {
 *       return res.status(401).send("bad signature");
 *     }
 *     const event = JSON.parse(req.body.toString("utf8"));
 *     handle(event);
 *     res.sendStatus(200);
 *   }
 * );
 */
export function verifyWebhookSignature(
  rawBody: string | Uint8Array | Buffer,
  signatureHeader: string,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;

  const body =
    typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : Buffer.from(rawBody);

  const expected = createHmac("sha256", secret).update(body).digest("hex");
  const provided = signatureHeader.trim().toLowerCase();
  if (provided.length !== expected.length) return false;

  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

/**
 * Convenience: parse a verified raw body into a typed WebhookEvent.
 * Throws on bad signature or invalid JSON.
 */
export function parseWebhookEvent(
  rawBody: string | Uint8Array | Buffer,
  signatureHeader: string,
  secret: string
): WebhookEvent {
  if (!verifyWebhookSignature(rawBody, signatureHeader, secret)) {
    throw new Error("FazerCards webhook signature verification failed");
  }
  const text =
    typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8");
  return JSON.parse(text) as WebhookEvent;
}
