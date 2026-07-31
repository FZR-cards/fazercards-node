/**
 * fazercards — official Node / TypeScript SDK for the FazerCards reseller API.
 *
 * Gift cards, direct game top-ups, game keys, Steam gifts and wallet funding,
 * Telegram Stars/Premium and operator-fulfilled services through one REST API.
 * Full docs: https://reseller.fazercards.com/en/docs
 *
 * ```ts
 * import { FazerCardsClient } from "fazercards";
 *
 * const fz = new FazerCardsClient({ apiKey: process.env.FAZER_API_KEY! });
 *
 * const cards = await fz.giftcards.cards("roblox_ru");
 * const order = await fz.giftcards.order({
 *   categoryId: "roblox_ru",
 *   cardId: cards.offers[0]!.card_id!,
 *   quantity: 1,
 * });
 *
 * console.log(order.id, order.status, order.cards);
 * ```
 */
export { FazerCardsClient, TERMINAL_ORDER_STATUSES } from "./client.js";
export type { FazerCardsClientOptions } from "./client.js";
export type {
  GiftCardsResource,
  TopupsResource,
  GameKeysResource,
  SteamGiftsResource,
  SteamTopupResource,
  TelegramResource,
  ManualServicesResource,
  OrdersResource,
  TransactionsResource,
  BalanceAPI,
  MeAPI,
  SubscriptionAPI,
  PaymentsResource,
  WebhooksResource,
} from "./client.js";

export {
  FazerCardsError,
  FazerCardsAuthError,
  FazerCardsBadRequestError,
  FazerCardsConflictError,
  FazerCardsNotFoundError,
  FazerCardsRateLimitError,
  FazerCardsServerError,
  FazerCardsTimeoutError,
} from "./errors.js";

export {
  verifyWebhookSignature,
  parseWebhookEvent,
  computeSignature,
  WebhookSignatureError,
  SIGNATURE_HEADER,
  EVENT_HEADER,
  EVENT_ID_HEADER,
  ATTEMPT_HEADER,
} from "./webhooks.js";

export type {
  Money,
  IsoDate,
  OrderId,
  Cursor,
  RateLimitCategory,
  OrderStatus,
  OrderKind,
  PlanName,
  PaymentMethodCode,
  PaymentStatus,
  TransactionType,
  SteamTopupCurrency,
  TopupFieldType,
  WebhookEventType,
  RequestOptions,
  CatalogMeta,
  PagedCatalog,
  PagedList,
  GiftCardCategory,
  GiftCardOffer,
  GiftCardOffers,
  TopupField,
  TopupCategory,
  TopupOffer,
  TopupOffers,
  ValidateIdGame,
  ValidateIdGames,
  GameKeyGame,
  GameKeyOffer,
  GameKeyOffers,
  SteamGiftGame,
  SteamGiftGames,
  SteamTopupRates,
  TelegramStarsCatalog,
  TelegramPremiumPlan,
  TelegramPremiumCatalog,
  ManualServiceCategory,
  ManualServiceOffer,
  ManualServiceOffers,
  ManualServiceOrder,
  ChatMessage,
  ChatThread,
  OrderStatusEvent,
  OrderResource,
  TransactionResource,
  BalanceResource,
  MeResource,
  SubscriptionResource,
  PaymentMethod,
  PaymentResource,
  WebhookSettings,
  WebhookDelivery,
  WebhookEvent,
} from "./types.js";
