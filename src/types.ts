/**
 * Public types for the FazerCards SDK. Mirrors the response shape of
 * `/api/v2/*` as documented at https://reseller.fazercards.com/en/docs.
 *
 * Fields are intentionally permissive (`unknown` on rarely-used metadata
 * envelopes) — the API is the source of truth and may grow new fields
 * without breaking SDK consumers.
 */

export type Money = string;
export type IsoDate = string;
export type SkuId = string;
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

export interface CatalogSku {
  id: SkuId;
  name: string;
  category: string;
  brand?: string;
  region?: string;
  currency?: string;
  /** Wholesale price as a decimal string in USD. */
  priceUsd?: Money;
  available?: boolean;
  [key: string]: unknown;
}

export interface CatalogPage {
  items: CatalogSku[];
  next_cursor?: Cursor;
  [key: string]: unknown;
}

export type OrderStatus = "pending" | "completed" | "failed" | "refunded";

export interface OrderResource {
  id: OrderId;
  sku_id: SkuId;
  quantity: number;
  status: OrderStatus;
  /** Wholesale amount actually debited from the reseller balance (USD). */
  charged_usd?: Money;
  /** Code(s) returned for code-based SKUs; absent for direct-ID top-ups. */
  code?: string;
  codes?: string[];
  /** Free-form metadata you sent with the order request. */
  metadata?: Record<string, string>;
  /** Reason on failed / refunded orders. */
  reason?: string;
  created_at?: IsoDate;
  completed_at?: IsoDate;
  [key: string]: unknown;
}

export interface PlaceOrderInput {
  sku_id: SkuId;
  quantity?: number;
  metadata?: Record<string, string>;
  /** Recommended — generate a UUID per logical order, keep it across retries. */
  idempotencyKey?: string;
}

export interface BalanceResource {
  balance_usd: Money;
  [key: string]: unknown;
}

export interface SubscriptionResource {
  plan?: "bronze" | "silver" | "gold";
  expires_at?: IsoDate;
  auto_renew?: boolean;
  active?: boolean;
  [key: string]: unknown;
}

export interface MeResource {
  id?: string;
  email?: string;
  plan?: SubscriptionResource["plan"];
  plan_expires_at?: IsoDate;
  subscription_active?: boolean;
  [key: string]: unknown;
}

export type PaymentMethodCode =
  | "trc20"
  | "bep20"
  | "ton"
  | "aptos"
  | "binancepay"
  | "card";

export interface PaymentMethod {
  code: PaymentMethodCode | string;
  label: string;
  min_amount_usd?: Money;
  max_amount_usd?: Money;
  [key: string]: unknown;
}

export interface PaymentResource {
  id: string;
  method: PaymentMethodCode | string;
  amount_usd: Money;
  status?: string;
  /** Crypto deposit address, payment URL, or whatever the method returns. */
  pay_to?: string;
  pay_url?: string;
  [key: string]: unknown;
}

export type WebhookEventType =
  | "order.completed"
  | "order.failed"
  | "order.refunded";

export interface WebhookEvent {
  type: WebhookEventType;
  order: OrderResource;
  /** Failure reason for order.failed / order.refunded. */
  reason?: string;
  [key: string]: unknown;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Override the per-request Idempotency-Key (also exposed on POST helpers). */
  idempotencyKey?: string;
  /** Extra headers merged on top of the defaults. */
  headers?: Record<string, string>;
}
