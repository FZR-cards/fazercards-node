/**
 * fazercards — official Node / TypeScript SDK for the FazerCards reseller API.
 *
 * Sells gift cards, game top-ups, subscriptions and game keys through a single
 * REST contract. Full docs: https://reseller.fazercards.com/en/docs.
 *
 * ```ts
 * import { FazerCardsClient } from "fazercards";
 *
 * const fz = new FazerCardsClient({ apiKey: process.env.FAZER_API_KEY! });
 *
 * const order = await fz.orders.create({
 *   sku_id: "amazon-us-10",
 *   quantity: 1,
 *   idempotencyKey: "auto",
 * });
 *
 * console.log(order.id, order.status, order.code);
 * ```
 */
export { FazerCardsClient } from "./client.js";
export type { FazerCardsClientOptions } from "./client.js";

export {
  FazerCardsError,
  FazerCardsAuthError,
  FazerCardsNotFoundError,
  FazerCardsRateLimitError,
  FazerCardsServerError,
} from "./errors.js";

export { verifyWebhookSignature, parseWebhookEvent } from "./webhooks.js";

export type {
  CatalogSku,
  CatalogPage,
  OrderResource,
  OrderStatus,
  PlaceOrderInput,
  BalanceResource,
  SubscriptionResource,
  MeResource,
  PaymentMethod,
  PaymentMethodCode,
  PaymentResource,
  WebhookEvent,
  WebhookEventType,
  RequestOptions,
  Money,
  IsoDate,
  SkuId,
  OrderId,
  Cursor,
  RateLimitCategory,
} from "./types.js";
