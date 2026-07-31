import { createHmac, timingSafeEqual } from "node:crypto";
import type { WebhookEvent } from "./types.js";

/** Header carrying the signature. */
export const SIGNATURE_HEADER = "X-Webhook-Signature";
/** Header carrying the event type. */
export const EVENT_HEADER = "X-Webhook-Event";
/** Header carrying the unique event id (stable across retries). */
export const EVENT_ID_HEADER = "X-Webhook-Event-Id";
/** Header carrying the 1-based delivery attempt number. */
export const ATTEMPT_HEADER = "X-Webhook-Delivery-Attempt";

const PREFIX = "sha256=";

/** Thrown when a delivery's signature does not match the expected digest. */
export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

function toBuffer(value: string | Uint8Array | Buffer): Buffer {
  return typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value);
}

/** Return the full header value FazerCards would send: `sha256=<hex>`. */
export function computeSignature(
  rawBody: string | Uint8Array | Buffer,
  secret: string
): string {
  return PREFIX + createHmac("sha256", secret).update(toBuffer(rawBody)).digest("hex");
}

/**
 * Verify an inbound FazerCards webhook.
 *
 * FazerCards delivers events as `POST` with these headers:
 *
 * ```
 * X-Webhook-Signature:        sha256=<hex>
 * X-Webhook-Event:            order.status_changed
 * X-Webhook-Event-Id:         <uuid v4>
 * X-Webhook-Delivery-Attempt: 1
 * ```
 *
 * `<hex>` is the HMAC-SHA256 of the **raw request body** keyed by your webhook
 * secret. Verify against the bytes exactly as received — re-serialising the JSON
 * first changes them and the check will fail. A bare hex digest without the
 * `sha256=` prefix is also accepted. Comparison is timing-safe.
 *
 * Delivery is retried up to 3 times (after ~1 min, ~5 min, ~30 min) on any
 * non-2xx response or a 10-second timeout, so the same `event_id` can arrive
 * more than once — deduplicate on it.
 *
 * @example
 * import express from "express";
 * import { verifyWebhookSignature } from "fazercards";
 *
 * app.post(
 *   "/webhooks/fazercards",
 *   express.raw({ type: "application/json" }),
 *   (req, res) => {
 *     const sig = req.header("x-webhook-signature") ?? "";
 *     if (!verifyWebhookSignature(req.body, sig, process.env.FZ_WEBHOOK_SECRET!)) {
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

  let provided = signatureHeader.trim();
  if (provided.toLowerCase().startsWith(PREFIX)) provided = provided.slice(PREFIX.length);
  provided = provided.trim().toLowerCase();

  const expected = createHmac("sha256", secret).update(toBuffer(rawBody)).digest("hex");
  if (provided.length !== expected.length) return false;

  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

/**
 * Verify the signature, then decode the event.
 *
 * Returns the envelope `{ event, event_id, timestamp, data }`.
 * Throws {@link WebhookSignatureError} on a bad signature, or a `SyntaxError`
 * on a malformed body.
 */
export function parseWebhookEvent(
  rawBody: string | Uint8Array | Buffer,
  signatureHeader: string,
  secret: string
): WebhookEvent {
  if (!verifyWebhookSignature(rawBody, signatureHeader, secret)) {
    throw new WebhookSignatureError(
      "FazerCards webhook signature verification failed. Check that you are hashing " +
        "the RAW request body and using the secret from GET /api/v2/account/webhook."
    );
  }
  const text = typeof rawBody === "string" ? rawBody : toBuffer(rawBody).toString("utf8");
  return JSON.parse(text) as WebhookEvent;
}
