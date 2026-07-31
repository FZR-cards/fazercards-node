/**
 * Public types for the FazerCards SDK. Every shape here was verified against
 * live `/api/v2` responses. Reference: https://reseller.fazercards.com/en/docs
 *
 * Naming note: the API is deliberately not uniform — catalog and order payloads
 * use `snake_case` (`category_id`, `price_usd`), while account and transaction
 * payloads use `camelCase` (`planExpiresAt`, `balanceAfter`). These types mirror
 * the wire format exactly rather than hiding it.
 */

export type Money = string;
export type IsoDate = string;
export type OrderId = string;
export type Cursor = string;

/** Sliding-window category enforced by the server-side rate limiter. */
export type RateLimitCategory =
  | "catalog"
  | "order_write"
  | "order_read"
  | "account"
  | "payment"
  | "default";

/** Order lifecycle. `completed` / `failed` / `refund` are terminal. */
export type OrderStatus = "created" | "processing" | "completed" | "failed" | "refund";

/**
 * Product family of an order. Manual services report the concrete flavour —
 * there is no generic `manual_service` value.
 */
export type OrderKind =
  | "gift_card"
  | "topup"
  | "game_key"
  | "steam_topup"
  | "steam_gift"
  | "manual_transfer"
  | "manual_replenishment"
  | "telegram_stars"
  | "telegram_premium";

export type PlanName = "trial" | "bronze" | "silver" | "gold";

/** Top-up methods. `GET /payments/methods` returns those enabled for you. */
export type PaymentMethodCode = "trc20" | "bep20" | "ton" | "aptos" | "binancepay";

export type PaymentStatus = "processing" | "completed" | "cancelled";

export type TransactionType = "credit" | "debit";

export type SteamTopupCurrency = "USD" | "RUB" | "UAH" | "KZT";

export type TopupFieldType = "text" | "select";

/** Every event FazerCards delivers to your endpoint. */
export type WebhookEventType =
  | "order.created"
  | "order.status_changed"
  | "manual_service.chat.message"
  | "manual_service.chat.waiting_reply"
  | "webhook.test";

/** Per-call options accepted by every resource method. */
export interface RequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** `"auto"` mints a UUID; `null` omits the header. Order methods default to `"auto"`. */
  idempotencyKey?: string | null;
}

/* ────────────────────────────  pagination  ──────────────────────────── */

export interface CatalogMeta {
  total: number;
  limit: number;
  next_cursor?: Cursor;
  has_more: boolean;
}

/** Cursor-paginated catalog listing (gift cards, top-ups, game keys). */
export interface PagedCatalog<T> {
  kind?: string;
  items: T[];
  meta: CatalogMeta;
}

/** Page-paginated listing (orders, transactions). */
export interface PagedList<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/* ────────────────────────────  gift cards  ──────────────────────────── */

export interface GiftCardCategory {
  category_id: string;
  name: string;
  note?: string;
  imageurl?: string | null;
}

export interface GiftCardOffer {
  /** `null` on a misconfigured offer — such offers cannot be ordered. */
  card_id: string | null;
  name: string;
  price_usd: Money;
  stock: number;
  min_order_quantity: number;
  max_order_quantity: number;
}

export interface GiftCardOffers {
  kind?: string;
  category_id: string;
  name: string;
  offers: GiftCardOffer[];
  note?: string;
  imageurl?: string | null;
}

/* ────────────────────────────  top-ups  ──────────────────────────── */

/** A buyer input a category requires. `key` is what `topups.order` expects. */
export interface TopupField {
  key: string;
  label: string;
  type: TopupFieldType;
  options?: Array<Record<string, unknown>>;
}

export interface TopupCategory {
  category_id: string;
  name: string;
  note?: string;
  imageurl?: string | null;
}

export interface TopupOffer {
  offer_id: string;
  name: string;
  price_usd: Money;
}

export interface TopupOffers {
  kind?: string;
  category_id: string;
  name: string;
  offers: TopupOffer[];
  fields: TopupField[];
  note?: string;
}

export interface ValidateIdGame {
  category_id: string;
  name: string;
  fields: TopupField[];
}

export interface ValidateIdGames {
  kind?: string;
  items: ValidateIdGame[];
}

/* ────────────────────────────  game keys  ──────────────────────────── */

export interface GameKeyGame {
  game_id: string;
  name: string;
  region: string;
  platform: string;
  region_restriction: boolean;
}

export interface GameKeyOffer {
  key_id: string;
  name: string;
  price_usd: Money;
  stock: number;
  min_order_quantity: number;
  max_order_quantity: number;
}

/** Note the list is `keys` (not `offers`) and the title is `GameName`. */
export interface GameKeyOffers {
  kind?: string;
  game_id: string;
  GameName: string;
  region: string;
  platform: string;
  region_restriction: boolean;
  keys: GameKeyOffer[];
}

/* ────────────────────────────  steam / telegram  ──────────────────────────── */

export interface SteamGiftGame {
  appid: number;
  name: string;
}

export interface SteamGiftGames {
  games: SteamGiftGame[];
  meta: { total: number; returned: number; truncated: boolean };
}

export interface SteamTopupRates {
  base: string;
  rates: Record<string, number>;
  updated_at: IsoDate;
}

export interface TelegramStarsCatalog {
  kind?: string;
  price_per_star: Money;
  min_amount: number;
  max_amount: number;
  rates_updated_at: IsoDate;
}

export interface TelegramPremiumPlan {
  months: number;
  price_usd: Money;
}

export interface TelegramPremiumCatalog {
  kind?: string;
  plans: TelegramPremiumPlan[];
  rates_updated_at: IsoDate;
}

/* ────────────────────────────  manual services  ──────────────────────────── */

export interface ManualServiceCategory {
  id: string;
  name: string;
  kind: string;
  chat: boolean;
  info?: string;
}

export interface ManualServiceOffer {
  id: string;
  name: string;
  price_usd: Money;
  delivery_minutes?: number;
  note_product?: string;
}

export interface ManualServiceOffers {
  manual_service_id: string;
  category: ManualServiceCategory;
  items: ManualServiceOffer[];
}

/** Answer of `manualServices.order` — flat, and the id key is `order_id`. */
export interface ManualServiceOrder {
  order_id: OrderId;
  kind: "manual_transfer" | "manual_replenishment";
  status: OrderStatus;
  category_id: string;
  category_name: string;
  product_id: string;
  product_name: string;
  price_usd: Money;
  deadline_at?: IsoDate;
  chat_required: boolean;
  chat_status?: string;
}

/** One chat message. The author field is `sender` (no `id` is emitted). */
export interface ChatMessage {
  sender: string;
  body: string;
  image_url?: string | null;
  image_urls?: string[];
  created_at?: IsoDate | null;
}

export interface ChatThread {
  chat_frozen: boolean;
  chat_opened: boolean;
  chat_read_only: boolean;
  messages: ChatMessage[];
}

/* ────────────────────────────  orders / transactions  ──────────────────────────── */

export interface OrderStatusEvent {
  status: OrderStatus;
  at: IsoDate;
}

/**
 * A single order. Public id looks like `ord-437891`.
 *
 * Which keys appear depends on `kind`:
 * - gift cards deliver `cards`, game keys deliver `keys`;
 * - gift-card / top-up / game-key orders are snake_case (`fail_reason`,
 *   `status_history`, `created_at`);
 * - **Steam and Telegram orders are camelCase** (`failReason`, `statusHistory`,
 *   `createdAt`) — branch on `kind` before reading those;
 * - game keys price per unit as `price_usd_per_key`, gift cards as
 *   `price_usd_per_unit`.
 */
export interface OrderResource {
  id: OrderId;
  kind: OrderKind;
  status: OrderStatus;
  title?: string;
  quantity?: number;
  category_id?: string;
  card_id?: string;
  key_id?: string;
  offer_id?: string;
  offer_name?: string;
  category_name?: string;
  price_usd_per_unit?: Money;
  price_usd_per_key?: Money;
  price_usd?: Money;
  total_usd?: Money;
  cards?: string[];
  keys?: string[];
  fail_reason?: string | null;
  status_history?: OrderStatusEvent[];
  created_at?: IsoDate;
  completed_at?: IsoDate | null;
  /** Steam / Telegram serializers use these camelCase variants instead. */
  chargedUsd?: Money;
  failReason?: string | null;
  statusHistory?: Array<Record<string, unknown>>;
  createdAt?: IsoDate;
  completedAt?: IsoDate | null;
  steamLogin?: string;
  amountUsd?: Money;
  amountLocal?: Money;
  balanceTxId?: string;
  refundTxId?: string;
  /** Manual services. */
  product_id?: string;
  product_name?: string;
  chat_required?: boolean;
  chat_status?: string;
  deadline_at?: IsoDate;
  [key: string]: unknown;
}

export interface TransactionResource {
  id: string;
  type: TransactionType;
  status: string;
  amount: Money;
  balanceBefore: Money;
  balanceAfter: Money;
  note?: string | null;
  createdAt: IsoDate;
}

/* ────────────────────────────  account  ──────────────────────────── */

export interface BalanceResource {
  balance: Money;
  currency: string;
}

export interface MeResource {
  login: string;
  email: string;
  plan: PlanName;
  planExpiresAt?: IsoDate | null;
  planAutoRenew: boolean;
  subscriptionActive: boolean;
  summary: { totalSpent: Money; totalOrders: number };
  createdAt: IsoDate;
  lastActiveAt?: IsoDate | null;
}

export interface SubscriptionResource {
  plan: PlanName;
  planExpiresAt?: IsoDate | null;
  planAutoRenew: boolean;
  subscriptionActive: boolean;
  currency: string;
}

export interface PaymentMethod {
  code: PaymentMethodCode;
  label: string;
  minAmountUsd: number;
  maxAmountUsd: number;
}

/**
 * A balance top-up invoice. Id looks like `tx123`.
 *
 * The chain is reported as `network` (not `method`), and `uniqueAmount` is the
 * exact sum the payer must send — transferring `amount` instead can leave the
 * invoice unmatched.
 */
export interface PaymentResource {
  id: string;
  network: PaymentMethodCode;
  amount: Money;
  uniqueAmount: Money;
  address?: string | null;
  memo?: string | null;
  binanceId?: string | null;
  displayName?: string;
  status: PaymentStatus;
  verifyAttempts?: number;
  expiresAt?: IsoDate | null;
  completedAt?: IsoDate | null;
  cancelledAt?: IsoDate | null;
  createdAt: IsoDate;
}

/* ────────────────────────────  webhooks  ──────────────────────────── */

export interface WebhookSettings {
  url: string;
  secret: string;
  enabled: boolean;
  consecutive_failures: number;
  last_success_at?: IsoDate | null;
  last_failure_at?: IsoDate | null;
  last_failure_reason?: string | null;
  created_at: IsoDate;
  updated_at: IsoDate;
}

export interface WebhookDelivery {
  id: string;
  event: WebhookEventType;
  event_id: string;
  attempt: number;
  status: string;
  response_status?: number | null;
  duration_ms: number;
  created_at: IsoDate;
  next_retry_at?: IsoDate | null;
}

/**
 * The JSON body FazerCards POSTs to your endpoint.
 *
 * `event_id` is a UUID v4 — deduplicate on it, because a retried delivery
 * repeats the same `event_id`.
 */
export interface WebhookEvent {
  event: WebhookEventType;
  event_id: string;
  timestamp: IsoDate;
  data: Record<string, unknown>;
}
