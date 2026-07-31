import {
  fromHttp,
  FazerCardsError,
  FazerCardsRateLimitError,
  FazerCardsTimeoutError,
} from "./errors.js";
import type {
  BalanceResource,
  ChatMessage,
  ChatThread,
  GameKeyGame,
  GameKeyOffers,
  GiftCardCategory,
  GiftCardOffers,
  ManualServiceCategory,
  ManualServiceOffers,
  ManualServiceOrder,
  MeResource,
  OrderResource,
  PagedCatalog,
  PagedList,
  PaymentMethod,
  PaymentMethodCode,
  PaymentResource,
  RequestOptions,
  SteamGiftGames,
  SteamTopupCurrency,
  SteamTopupRates,
  SubscriptionResource,
  TelegramPremiumCatalog,
  TelegramStarsCatalog,
  TopupCategory,
  TopupOffers,
  TransactionResource,
  ValidateIdGames,
  WebhookDelivery,
  WebhookSettings,
} from "./types.js";

const DEFAULT_BASE_URL = "https://api.fzr.cards/api/v2";
const DEFAULT_USER_AGENT = "fazercards-node/0.2.0";

/** Order statuses that never change again. */
export const TERMINAL_ORDER_STATUSES = ["completed", "failed", "refund"] as const;

export interface FazerCardsClientOptions {
  /** API key from the reseller panel. Required. Treat as a secret. */
  apiKey: string;
  /** Override the default `https://api.fzr.cards/api/v2`. Trailing slash OK. */
  baseUrl?: string;
  /** Custom fetch implementation. Defaults to global `fetch`. */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds. Default 30 000. */
  timeoutMs?: number;
  /**
   * Retries for transient failures. Default 3, exponential backoff + ±15 % jitter.
   *
   * A state-changing request that carries no `Idempotency-Key` is never retried
   * on a timeout or 5xx — the server may already have charged the account.
   * HTTP 429 is always retried: the request was rejected before any work happened.
   */
  retries?: number;
  /** Tag prepended to the User-Agent — useful for server-side analytics. */
  appName?: string;
}

interface RequestInitLike {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  form?: Record<string, string>;
  /** `null`/`undefined` both mean "do not send the header". */
  idempotencyKey?: string | null;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

const MIGRATION_HINT =
  "The FazerCards API has no generic catalog/order endpoint — every product family has its own. " +
  "Use fz.giftcards.*, fz.topups.*, fz.gamekeys.*, fz.steamGifts.*, fz.steamTopup.*, fz.telegram.* " +
  "or fz.manualServices.*. See https://github.com/FZR-cards/fazercards-node#migrating-from-01x";

/**
 * FazerCards reseller API client. One instance per API key.
 *
 * @example
 * const fz = new FazerCardsClient({ apiKey: process.env.FAZER_API_KEY! });
 *
 * const cards = await fz.giftcards.cards("roblox_ru");
 * const order = await fz.giftcards.order({
 *   categoryId: "roblox_ru",
 *   cardId: cards.offers[0].card_id,
 *   quantity: 1,
 * });
 * console.log(order.id, order.status, order.cards);
 */
export class FazerCardsClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly userAgent: string;

  public readonly giftcards: GiftCardsResource;
  public readonly topups: TopupsResource;
  public readonly gamekeys: GameKeysResource;
  public readonly steamGifts: SteamGiftsResource;
  public readonly steamTopup: SteamTopupResource;
  public readonly telegram: TelegramResource;
  public readonly manualServices: ManualServicesResource;
  public readonly orders: OrdersResource;
  public readonly transactions: TransactionsResource;
  public readonly balance: BalanceAPI;
  public readonly me: MeAPI;
  public readonly subscription: SubscriptionAPI;
  public readonly payments: PaymentsResource;
  public readonly webhooks: WebhooksResource;

  constructor(opts: FazerCardsClientOptions) {
    if (!opts.apiKey) {
      throw new FazerCardsError("FazerCardsClient: 'apiKey' is required.");
    }
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.retries = Math.max(0, opts.retries ?? 3);
    this.userAgent = opts.appName ? `${opts.appName} ${DEFAULT_USER_AGENT}` : DEFAULT_USER_AGENT;

    this.giftcards = new GiftCardsResource(this);
    this.topups = new TopupsResource(this);
    this.gamekeys = new GameKeysResource(this);
    this.steamGifts = new SteamGiftsResource(this);
    this.steamTopup = new SteamTopupResource(this);
    this.telegram = new TelegramResource(this);
    this.manualServices = new ManualServicesResource(this);
    this.orders = new OrdersResource(this);
    this.transactions = new TransactionsResource(this);
    this.balance = new BalanceAPI(this);
    this.me = new MeAPI(this);
    this.subscription = new SubscriptionAPI(this);
    this.payments = new PaymentsResource(this);
    this.webhooks = new WebhooksResource(this);
  }

  /**
   * Removed in 0.2.0 — the API never had a unified catalog endpoint.
   * @deprecated Use the per-family resources instead.
   */
  public get catalog(): never {
    throw new FazerCardsError(`\`catalog\` does not exist. ${MIGRATION_HINT}`);
  }

  /** Low-level call. Returns the parsed JSON body, envelope included. */
  public async request<T>(method: string, path: string, init: RequestInitLike = {}): Promise<T> {
    const url = this.buildUrl(path, init.query);
    const headers: Record<string, string> = {
      "X-API-Key": this.apiKey,
      Accept: "application/json",
      "User-Agent": this.userAgent,
      ...(init.headers ?? {}),
    };

    let payload: string | FormData | undefined;
    if (init.form !== undefined) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(init.form)) fd.set(k, v);
      payload = fd; // let fetch set the multipart boundary itself
    } else if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(init.body);
    }
    if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;

    const replaySafe = isReplaySafe(method, init.idempotencyKey);

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        return await this.doFetch<T>(method, url, headers, payload, init.signal);
      } catch (err) {
        lastErr = err;
        if (!this.shouldRetry(err, attempt, replaySafe)) break;
        await sleep(this.retryDelayMs(err, attempt), init.signal);
      }
    }
    throw lastErr instanceof Error ? lastErr : new FazerCardsError(String(lastErr));
  }

  private buildUrl(
    path: string,
    query?: Record<string, string | number | boolean | undefined>
  ): string {
    const p = path.startsWith("/") ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${p}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  private async doFetch<T>(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: string | FormData | undefined,
    externalSignal: AbortSignal | undefined
  ): Promise<T> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    const signal = externalSignal ? mergeSignals([externalSignal, ctrl.signal]) : ctrl.signal;

    let res: Response;
    try {
      res = await this.fetchFn(url, { method, headers, body, signal });
    } finally {
      clearTimeout(t);
    }

    const contentType = res.headers.get("content-type") ?? "";
    const payload = contentType.includes("application/json")
      ? await res.json().catch(() => undefined)
      : await res.text().catch(() => undefined);

    if (!res.ok) {
      throw fromHttp(
        res.status,
        res.headers.get("Retry-After"),
        payload,
        `FazerCards ${method} ${url} → HTTP ${res.status}`
      );
    }
    return payload as T;
  }

  private shouldRetry(err: unknown, attempt: number, replaySafe: boolean): boolean {
    if (attempt >= this.retries) return false;
    if (err instanceof FazerCardsRateLimitError) return true;
    if (!replaySafe) return false;
    if (err instanceof FazerCardsError) return (err.status ?? 0) >= 500;
    return true; // network / abort
  }

  private retryDelayMs(err: unknown, attempt: number): number {
    if (err instanceof FazerCardsRateLimitError) return jitter(err.retryAfterSeconds * 1000);
    return jitter(250 * Math.pow(2, attempt));
  }
}

/* ────────────────────────────  helpers  ──────────────────────────── */

function isReplaySafe(method: string, idempotencyKey?: string | null): boolean {
  const m = method.toUpperCase();
  return m === "GET" || m === "HEAD" || m === "OPTIONS" || Boolean(idempotencyKey);
}

function unwrap<T>(payload: unknown, key?: string): T {
  if (payload === null || typeof payload !== "object") return payload as T;
  const obj = payload as Record<string, unknown>;
  if (key !== undefined) return obj[key] as T;
  const { ok: _ok, ...rest } = obj;
  return rest as T;
}

function jitter(baseMs: number, plusMinus = 0.15): number {
  return Math.max(0, Math.round(baseMs * (1 + (Math.random() * 2 - 1) * plusMinus)));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true }
    );
  });
}

function mergeSignals(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === "function") return AbortSignal.any(signals);
  const ctrl = new AbortController();
  for (const s of signals) {
    if (s.aborted) {
      ctrl.abort(s.reason);
      break;
    }
    s.addEventListener("abort", () => ctrl.abort(s.reason), { once: true });
  }
  return ctrl.signal;
}

/**
 * `"auto"` — the default on every order method — mints a fresh UUID so an
 * interrupted request can never be replayed into a second charge.
 * Pass `null` to omit the header entirely.
 */
function resolveIdempotencyKey(value: string | null | undefined): string | undefined {
  if (value === null) return undefined;
  const v = value ?? "auto";
  if (v !== "auto") return v;
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `auto-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

class Base {
  constructor(protected readonly c: FazerCardsClient) {}
}

/* ────────────────────────────  gift cards  ──────────────────────────── */

/** `/giftcards` — prepaid codes delivered instantly. */
export class GiftCardsResource extends Base {
  /** One page of categories: `{ items, meta }`. */
  async categories(
    query: { limit?: number; cursor?: string } = {},
    options: RequestOptions = {}
  ): Promise<PagedCatalog<GiftCardCategory>> {
    return unwrap(await this.c.request("GET", "/giftcards", { query, ...options }));
  }

  /** Walk every category, following `meta.next_cursor`. */
  async *iterCategories(
    query: { limit?: number } = {},
    options: RequestOptions = {}
  ): AsyncGenerator<GiftCardCategory, void, void> {
    let cursor: string | undefined;
    do {
      const page = await this.categories({ limit: query.limit ?? 100, cursor }, options);
      for (const item of page.items ?? []) yield item;
      cursor = page.meta?.next_cursor;
    } while (cursor);
  }

  /** Denominations of one category: `offers[].card_id` / `price_usd` / `stock`. */
  async cards(
    categoryId: string,
    query: { cardId?: string } = {},
    options: RequestOptions = {}
  ): Promise<GiftCardOffers> {
    return unwrap(
      await this.c.request("GET", "/giftcards/cards", {
        query: { category_id: categoryId, card_id: query.cardId },
        ...options,
      })
    );
  }

  /**
   * Buy `quantity` codes (1–100). Delivered codes arrive in `order.cards`.
   *
   * `categoryId` and `cardId` must come from the same offer row — the same
   * `card_id` string can exist under several categories.
   */
  async order(
    input: {
      categoryId: string;
      cardId: string;
      quantity?: number;
      idempotencyKey?: string | null;
    },
    options: RequestOptions = {}
  ): Promise<OrderResource> {
    return unwrap(
      await this.c.request("POST", "/giftcards/order", {
        body: {
          category_id: input.categoryId,
          card_id: input.cardId,
          quantity: input.quantity ?? 1,
        },
        idempotencyKey: resolveIdempotencyKey(input.idempotencyKey ?? options.idempotencyKey),
        signal: options.signal,
        headers: options.headers,
      }),
      "order"
    );
  }
}

/* ────────────────────────────  top-ups  ──────────────────────────── */

/** `/topups` — direct top-ups delivered into the player's account. */
export class TopupsResource extends Base {
  async categories(
    query: { limit?: number; cursor?: string } = {},
    options: RequestOptions = {}
  ): Promise<PagedCatalog<TopupCategory>> {
    return unwrap(await this.c.request("GET", "/topups", { query, ...options }));
  }

  async *iterCategories(
    query: { limit?: number } = {},
    options: RequestOptions = {}
  ): AsyncGenerator<TopupCategory, void, void> {
    let cursor: string | undefined;
    do {
      const page = await this.categories({ limit: query.limit ?? 100, cursor }, options);
      for (const item of page.items ?? []) yield item;
      cursor = page.meta?.next_cursor;
    } while (cursor);
  }

  /**
   * Offers of one game **plus** the `fields` the buyer must fill in.
   * `fields[].key` are exactly the keys {@link order} expects.
   */
  async offers(categoryId: string, options: RequestOptions = {}): Promise<TopupOffers> {
    return unwrap(
      await this.c.request("GET", "/topups/offers", {
        query: { category_id: categoryId },
        ...options,
      })
    );
  }

  /** Place a top-up. `fields` keys must match `offers().fields[].key`. */
  async order(
    input: {
      categoryId: string;
      offerId: string;
      fields: Record<string, string>;
      idempotencyKey?: string | null;
    },
    options: RequestOptions = {}
  ): Promise<OrderResource> {
    return unwrap(
      await this.c.request("POST", "/topups/order", {
        body: {
          category_id: input.categoryId,
          offer_id: input.offerId,
          fields: input.fields,
        },
        idempotencyKey: resolveIdempotencyKey(input.idempotencyKey ?? options.idempotencyKey),
        signal: options.signal,
        headers: options.headers,
      }),
      "order"
    );
  }

  /**
   * Games that support player-id validation, with the fields each needs.
   *
   * These `category_id` values (`pubg_mobile`, `free_fire`, …) belong to the
   * validation namespace and are **not** purchasable. To sell, use an id from
   * {@link categories} — e.g. `pubg_mobile_auto`.
   */
  async validateIdGames(options: RequestOptions = {}): Promise<ValidateIdGames> {
    return unwrap(await this.c.request("GET", "/topups/validate-id", options));
  }

  /** Check a player id before charging. Counts as a catalog read, not an order. */
  async validateId(
    input: { categoryId: string; fields: Record<string, string> },
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    return unwrap(
      await this.c.request("POST", "/topups/validate-id", {
        body: { category_id: input.categoryId, fields: input.fields },
        ...options,
      })
    );
  }
}

/* ────────────────────────────  game keys  ──────────────────────────── */

/** `/gamekeys` — Steam / Xbox / Rockstar activation keys. */
export class GameKeysResource extends Base {
  async games(
    query: { limit?: number; cursor?: string } = {},
    options: RequestOptions = {}
  ): Promise<PagedCatalog<GameKeyGame>> {
    return unwrap(await this.c.request("GET", "/gamekeys", { query, ...options }));
  }

  async *iterGames(
    query: { limit?: number } = {},
    options: RequestOptions = {}
  ): AsyncGenerator<GameKeyGame, void, void> {
    let cursor: string | undefined;
    do {
      const page = await this.games({ limit: query.limit ?? 100, cursor }, options);
      for (const item of page.items ?? []) yield item;
      cursor = page.meta?.next_cursor;
    } while (cursor);
  }

  /** Positions for one game. The list field is `keys`, not `offers`. */
  async keys(gameId: string, options: RequestOptions = {}): Promise<GameKeyOffers> {
    return unwrap(
      await this.c.request("GET", "/gamekeys/keys", { query: { game_id: gameId }, ...options })
    );
  }

  /** Activation-region details for a region-locked game. */
  async regionRestriction(
    gameId: string,
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    return unwrap(
      await this.c.request("GET", "/gamekeys/region-restriction", {
        query: { game_id: gameId },
        ...options,
      })
    );
  }

  /** Buy `quantity` keys (1–100). Delivered keys arrive in `order.keys`. */
  async order(
    input: {
      gameId: string;
      keyId: string;
      quantity?: number;
      idempotencyKey?: string | null;
    },
    options: RequestOptions = {}
  ): Promise<OrderResource> {
    return unwrap(
      await this.c.request("POST", "/gamekeys/order", {
        body: { game_id: input.gameId, key_id: input.keyId, quantity: input.quantity ?? 1 },
        idempotencyKey: resolveIdempotencyKey(input.idempotencyKey ?? options.idempotencyKey),
        signal: options.signal,
        headers: options.headers,
      }),
      "order"
    );
  }
}

/* ────────────────────────────  steam  ──────────────────────────── */

/** `/steam-gifts` — a Steam game sent as a gift to a friend-invite link. */
export class SteamGiftsResource extends Base {
  async games(
    query: { limit?: number } = {},
    options: RequestOptions = {}
  ): Promise<SteamGiftGames> {
    return unwrap(await this.c.request("GET", "/steam-gifts/games", { query, ...options }));
  }

  /** Packages (`sub_id`) and regions available for one Steam app. */
  async game(
    appid: number | string,
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    return unwrap(await this.c.request("GET", `/steam-gifts/games/${appid}`, options));
  }

  async order(
    input: {
      inviteUrl: string;
      subId: number;
      appId: number;
      region: string;
      idempotencyKey?: string | null;
    },
    options: RequestOptions = {}
  ): Promise<OrderResource> {
    return unwrap(
      await this.c.request("POST", "/steam-gifts/order", {
        body: {
          invite_url: input.inviteUrl,
          sub_id: input.subId,
          app_id: input.appId,
          region: input.region,
        },
        idempotencyKey: resolveIdempotencyKey(input.idempotencyKey ?? options.idempotencyKey),
        signal: options.signal,
        headers: options.headers,
      }),
      "order"
    );
  }
}

/** `/steam-topup` — Steam wallet funding by login. */
export class SteamTopupResource extends Base {
  /** Current USD-based rates for the currencies {@link order} accepts. */
  async rates(options: RequestOptions = {}): Promise<SteamTopupRates> {
    return unwrap(await this.c.request("GET", "/steam-topup/rates", options));
  }

  /** Verify the Steam login exists **before** charging the balance. */
  async checkLogin(
    steamLogin: string,
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    return unwrap(
      await this.c.request("POST", "/steam-topup/check-login", {
        body: { steamLogin },
        ...options,
      })
    );
  }

  /**
   * Fund a wallet. With `USD` the amount takes at most 2 decimals;
   * RUB / UAH / KZT allow 4.
   */
  async order(
    input: {
      steamLogin: string;
      currency: SteamTopupCurrency;
      amount: string | number;
      idempotencyKey?: string | null;
    },
    options: RequestOptions = {}
  ): Promise<OrderResource> {
    return unwrap(
      await this.c.request("POST", "/steam-topup/order", {
        body: {
          steamLogin: input.steamLogin,
          currency: input.currency,
          amount: input.amount,
        },
        idempotencyKey: resolveIdempotencyKey(input.idempotencyKey ?? options.idempotencyKey),
        signal: options.signal,
        headers: options.headers,
      }),
      "order"
    );
  }
}

/* ────────────────────────────  telegram  ──────────────────────────── */

/** `/telegram` — Stars and Premium delivered to a @username. */
export class TelegramResource extends Base {
  async stars(options: RequestOptions = {}): Promise<TelegramStarsCatalog> {
    return unwrap(await this.c.request("GET", "/telegram/stars", options));
  }

  /** Buy 50–10 000 Stars for `telegramUsername` (with or without `@`). */
  async buyStars(
    input: { telegramUsername: string; quantity: number },
    options: RequestOptions = {}
  ): Promise<OrderResource> {
    return unwrap(
      await this.c.request("POST", "/telegram/stars/buy", {
        body: { telegram_username: input.telegramUsername, quantity: input.quantity },
        ...options,
      }),
      "order"
    );
  }

  async premium(options: RequestOptions = {}): Promise<TelegramPremiumCatalog> {
    return unwrap(await this.c.request("GET", "/telegram/premium", options));
  }

  /** Buy Premium for 3, 6 or 12 months. */
  async buyPremium(
    input: { telegramUsername: string; months: 3 | 6 | 12 },
    options: RequestOptions = {}
  ): Promise<OrderResource> {
    return unwrap(
      await this.c.request("POST", "/telegram/premium/buy", {
        body: { telegram_username: input.telegramUsername, months: input.months },
        ...options,
      }),
      "order"
    );
  }
}

/* ────────────────────────────  manual services  ──────────────────────────── */

/** `/manual-services` — operator-fulfilled products, some with a chat thread. */
export class ManualServicesResource extends Base {
  async list(options: RequestOptions = {}): Promise<ManualServiceCategory[]> {
    const res = unwrap<{ items?: ManualServiceCategory[] }>(
      await this.c.request("GET", "/manual-services", options)
    );
    return res.items ?? [];
  }

  async offers(
    manualServiceId: string,
    options: RequestOptions = {}
  ): Promise<ManualServiceOffers> {
    return unwrap(
      await this.c.request("GET", `/manual-services/${manualServiceId}/offers`, options)
    );
  }

  async order(
    input: {
      manualServiceId: string;
      productId: string;
      fields?: Record<string, string>;
      idempotencyKey?: string | null;
    },
    options: RequestOptions = {}
  ): Promise<ManualServiceOrder> {
    const body: Record<string, unknown> = {
      manual_service_id: input.manualServiceId,
      product_id: input.productId,
    };
    if (input.fields) body.fields = input.fields;
    // Unlike the other families this endpoint answers FLAT — no `order` key.
    // The public id is `order_id`; `kind` is manual_transfer / manual_replenishment.
    return unwrap(
      await this.c.request("POST", "/manual-services/order", {
        body,
        idempotencyKey: resolveIdempotencyKey(input.idempotencyKey ?? options.idempotencyKey),
        signal: options.signal,
        headers: options.headers,
      })
    );
  }

  async chat(orderId: string, options: RequestOptions = {}): Promise<ChatThread> {
    return unwrap(await this.c.request("GET", `/manual-services/orders/${orderId}/chat`, options));
  }

  /** Post a chat message. Sent as `multipart/form-data`, as the API requires. */
  async sendChat(
    orderId: string,
    input: { body: string },
    options: RequestOptions = {}
  ): Promise<ChatMessage> {
    return unwrap(
      await this.c.request("POST", `/manual-services/orders/${orderId}/chat`, {
        form: { body: input.body },
        ...options,
      }),
      "message"
    );
  }
}

/* ────────────────────────────  orders & transactions  ──────────────────────────── */

/** `/orders` — every product family in one feed. */
export class OrdersResource extends Base {
  /** Newest first. `{ items, total, page, limit }`. */
  async list(
    query: { page?: number; limit?: number } = {},
    options: RequestOptions = {}
  ): Promise<PagedList<OrderResource>> {
    return unwrap(
      await this.c.request("GET", "/orders", {
        query: { page: query.page ?? 1, limit: query.limit ?? 50 },
        ...options,
      })
    );
  }

  async *iterAll(
    query: { limit?: number } = {},
    options: RequestOptions = {}
  ): AsyncGenerator<OrderResource, void, void> {
    const limit = query.limit ?? 50;
    let page = 1;
    for (;;) {
      const res = await this.list({ page, limit }, options);
      const items = res.items ?? [];
      for (const item of items) yield item;
      if (items.length === 0 || page * limit >= (res.total ?? 0)) return;
      page += 1;
    }
  }

  /** Full order by public id (`ord-123`), including codes and status history. */
  async get(orderId: string, options: RequestOptions = {}): Promise<OrderResource> {
    return unwrap(
      await this.c.request("GET", `/orders/${encodeURIComponent(orderId)}`, options),
      "order"
    );
  }

  /**
   * Poll until the order reaches a terminal state (`completed`, `failed`,
   * `refund`), then resolve with it.
   *
   * The default 5 s cadence stays well inside the 120 requests/min order-status
   * budget. Rejects with {@link FazerCardsTimeoutError} if the deadline passes.
   */
  async wait(
    orderId: string,
    opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {}
  ): Promise<OrderResource> {
    const timeoutMs = opts.timeoutMs ?? 600_000;
    const intervalMs = opts.intervalMs ?? 5_000;
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const order = await this.get(orderId, { signal: opts.signal });
      if ((TERMINAL_ORDER_STATUSES as readonly string[]).includes(order.status)) return order;
      if (Date.now() + intervalMs > deadline) {
        throw new FazerCardsTimeoutError(
          `Order ${orderId} still '${order.status}' after ${Math.round(timeoutMs / 1000)}s.`,
          { lastStatus: order.status, order }
        );
      }
      await sleep(intervalMs, opts.signal);
    }
  }
}

export class TransactionsResource extends Base {
  async list(
    query: { page?: number; limit?: number } = {},
    options: RequestOptions = {}
  ): Promise<PagedList<TransactionResource>> {
    return unwrap(
      await this.c.request("GET", "/transactions", {
        query: { page: query.page ?? 1, limit: query.limit ?? 50 },
        ...options,
      })
    );
  }

  async get(transactionId: string, options: RequestOptions = {}): Promise<TransactionResource> {
    return unwrap(
      await this.c.request("GET", `/transactions/${encodeURIComponent(transactionId)}`, options),
      "transaction"
    );
  }
}

/* ────────────────────────────  account  ──────────────────────────── */

export class BalanceAPI extends Base {
  /** `{ balance: "10.1188", currency: "USD" }`. */
  async get(options: RequestOptions = {}): Promise<BalanceResource> {
    return unwrap(await this.c.request("GET", "/balance", options));
  }
}

export class MeAPI extends Base {
  async get(options: RequestOptions = {}): Promise<MeResource> {
    return unwrap(await this.c.request("GET", "/me", options));
  }
}

export class SubscriptionAPI extends Base {
  async get(options: RequestOptions = {}): Promise<SubscriptionResource> {
    return unwrap(await this.c.request("GET", "/subscription", options));
  }

  /** Paid plans and their monthly price: bronze, silver, gold. */
  async plans(options: RequestOptions = {}): Promise<Record<string, unknown>> {
    return unwrap(await this.c.request("GET", "/subscription/plans", options));
  }

  async activationQuote(
    query: { plan: string; promoCode?: string },
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    return unwrap(
      await this.c.request("GET", "/subscription/activation-quote", {
        query: { plan: query.plan, promo_code: query.promoCode },
        ...options,
      })
    );
  }

  async activateFromBalance(
    input: { plan: string; promoCode?: string },
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    const body: Record<string, unknown> = { plan: input.plan };
    if (input.promoCode) body.promo_code = input.promoCode;
    return unwrap(
      await this.c.request("POST", "/subscription/activate-from-balance", { body, ...options })
    );
  }

  async setAutoRenew(
    enabled: boolean,
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    return unwrap(
      await this.c.request("PATCH", "/subscription/auto-renew", {
        body: { planAutoRenew: enabled },
        ...options,
      })
    );
  }

  async setPlan(plan: string, options: RequestOptions = {}): Promise<Record<string, unknown>> {
    return unwrap(
      await this.c.request("PATCH", "/subscription/plan", { body: { plan }, ...options })
    );
  }
}

/* ────────────────────────────  payments  ──────────────────────────── */

/** `/payments` — top up the reseller balance with crypto. */
export class PaymentsResource extends Base {
  async methods(options: RequestOptions = {}): Promise<PaymentMethod[]> {
    const res = unwrap<{ items?: PaymentMethod[] }>(
      await this.c.request("GET", "/payments/methods", options)
    );
    return res.items ?? [];
  }

  /**
   * Create an invoice. The endpoint is `/payments/create` and the field is `amount`.
   * This endpoint has **no** idempotency support, unlike order creation.
   */
  async create(
    input: { method: PaymentMethodCode | string; amount: string | number },
    options: RequestOptions = {}
  ): Promise<PaymentResource> {
    return unwrap(
      await this.c.request("POST", "/payments/create", {
        body: { method: input.method, amount: Number(input.amount) },
        ...options,
      }),
      "payment"
    );
  }

  async get(paymentId: string, options: RequestOptions = {}): Promise<PaymentResource> {
    return unwrap(
      await this.c.request("GET", `/payments/${encodeURIComponent(paymentId)}`, options),
      "payment"
    );
  }

  /** Confirm a Binance Pay invoice with the buyer's Binance order id. */
  async verify(
    paymentId: string,
    input: { binanceOrderId: string },
    options: RequestOptions = {}
  ): Promise<Record<string, unknown>> {
    return unwrap(
      await this.c.request("POST", `/payments/${encodeURIComponent(paymentId)}/verify`, {
        body: { binanceOrderId: input.binanceOrderId },
        ...options,
      })
    );
  }
}

/* ────────────────────────────  webhook settings  ──────────────────────────── */

/** `/account/webhook` — manage the endpoint FazerCards delivers events to. */
export class WebhooksResource extends Base {
  async get(options: RequestOptions = {}): Promise<WebhookSettings | null> {
    return unwrap(await this.c.request("GET", "/account/webhook", options), "webhook");
  }

  /** Save the delivery URL. The API returns no body — call {@link get} to read back. */
  async set(
    input: { url: string; enabled?: boolean },
    options: RequestOptions = {}
  ): Promise<void> {
    await this.c.request("PUT", "/account/webhook", {
      body: { url: input.url, enabled: input.enabled ?? true },
      ...options,
    });
  }

  async delete(options: RequestOptions = {}): Promise<void> {
    await this.c.request("DELETE", "/account/webhook", options);
  }

  /**
   * Deliver a `webhook.test` event right now and report the outcome.
   *
   * `ok` here is the *delivery* result, not an envelope flag — a reachable
   * endpoint that answered 500 comes back as `ok: false` on an HTTP 200.
   */
  async test(
    options: RequestOptions = {}
  ): Promise<{ ok: boolean; status?: number; error?: string }> {
    return (await this.c.request("POST", "/account/webhook/test", options)) as {
      ok: boolean;
      status?: number;
      error?: string;
    };
  }

  /** Rotate the signing secret and return the new value. */
  async regenerateSecret(options: RequestOptions = {}): Promise<string> {
    return unwrap(
      await this.c.request("POST", "/account/webhook/secret/regenerate", options),
      "secret"
    );
  }

  async deliveries(
    query: { limit?: number } = {},
    options: RequestOptions = {}
  ): Promise<WebhookDelivery[]> {
    const res = unwrap<{ deliveries?: WebhookDelivery[] }>(
      await this.c.request("GET", "/account/webhook/deliveries", { query, ...options })
    );
    return res.deliveries ?? [];
  }
}
