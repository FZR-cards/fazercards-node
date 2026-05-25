import { fromHttp, FazerCardsError, FazerCardsRateLimitError } from "./errors.js";
import type {
  CatalogPage,
  CatalogSku,
  OrderResource,
  PlaceOrderInput,
  BalanceResource,
  SubscriptionResource,
  MeResource,
  PaymentMethod,
  PaymentResource,
  RequestOptions,
  PaymentMethodCode,
  Cursor,
} from "./types.js";

const DEFAULT_BASE_URL = "https://api.fazercards.com/api/v2";
const DEFAULT_USER_AGENT = "fazercards-node/0.1.0";

export interface FazerCardsClientOptions {
  /** API key from the reseller panel. Required. Treat as a secret. */
  apiKey: string;
  /** Override the default `https://api.fazercards.com/api/v2`. Trailing slash OK. */
  baseUrl?: string;
  /** Custom fetch implementation. Defaults to global `fetch`. */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds. Default 30 000. */
  timeoutMs?: number;
  /**
   * Retry policy for transient failures (HTTP 429 / 5xx, network errors).
   * Default: 3 retries with exponential backoff + ±15 % jitter.
   * Set `retries: 0` to opt out.
   */
  retries?: number;
  /** Tag prepended to the User-Agent string — useful for analytics on the server side. */
  appName?: string;
}

/**
 * FazerCards reseller API client. One instance per API key.
 *
 * @example
 * const client = new FazerCardsClient({ apiKey: process.env.FAZER_API_KEY! });
 * const catalog = await client.catalog.list({ category: "gift-cards" });
 */
export class FazerCardsClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly userAgent: string;

  public readonly catalog: CatalogResource;
  public readonly orders: OrdersResource;
  public readonly balance: BalanceAPI;
  public readonly subscription: SubscriptionAPI;
  public readonly me: MeAPI;
  public readonly payments: PaymentsResource;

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

    this.catalog = new CatalogResource(this);
    this.orders = new OrdersResource(this);
    this.balance = new BalanceAPI(this);
    this.subscription = new SubscriptionAPI(this);
    this.me = new MeAPI(this);
    this.payments = new PaymentsResource(this);
  }

  /** Low-level fetch used by every resource. Public so apps can extend the SDK. */
  public async request<T>(
    method: string,
    path: string,
    init: {
      query?: Record<string, string | number | boolean | undefined>;
      body?: unknown;
      idempotencyKey?: string;
      signal?: AbortSignal;
      headers?: Record<string, string>;
    } = {}
  ): Promise<T> {
    const url = this.buildUrl(path, init.query);
    const headers: Record<string, string> = {
      "X-Api-Key": this.apiKey,
      Accept: "application/json",
      "User-Agent": this.userAgent,
      ...(init.headers ?? {}),
    };
    let bodyString: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyString = JSON.stringify(init.body);
    }
    if (init.idempotencyKey) {
      headers["Idempotency-Key"] = init.idempotencyKey;
    }

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        return await this.doFetch<T>(method, url, headers, bodyString, init.signal);
      } catch (err) {
        lastErr = err;
        if (!this.shouldRetry(err, attempt)) break;
        const delay = this.retryDelayMs(err, attempt);
        await sleep(delay, init.signal);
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
    body: string | undefined,
    externalSignal: AbortSignal | undefined
  ): Promise<T> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.timeoutMs);
    const compositeSignal = externalSignal
      ? mergeSignals([externalSignal, ctrl.signal])
      : ctrl.signal;

    let res: Response;
    try {
      res = await this.fetchFn(url, { method, headers, body, signal: compositeSignal });
    } finally {
      clearTimeout(t);
    }

    const contentType = res.headers.get("content-type") ?? "";
    const isJson = contentType.includes("application/json");
    const payload = isJson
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

  private shouldRetry(err: unknown, attempt: number): boolean {
    if (attempt >= this.retries) return false;
    if (err instanceof FazerCardsRateLimitError) return true;
    if (err instanceof FazerCardsError) {
      // Server-side 5xx is retryable.
      return (err.status ?? 0) >= 500;
    }
    // Network / abort errors — retry.
    return true;
  }

  private retryDelayMs(err: unknown, attempt: number): number {
    if (err instanceof FazerCardsRateLimitError) {
      const base = err.retryAfterSeconds * 1000;
      return jitter(base);
    }
    // Exponential backoff: 250ms, 500ms, 1s, 2s ...
    return jitter(250 * Math.pow(2, attempt));
  }
}

/* ────────────────────────────  resources  ──────────────────────────── */

class CatalogResource {
  constructor(private readonly c: FazerCardsClient) {}

  /** Single catalog page. Use `listAll()` to walk every page automatically. */
  list(
    query: { category?: string; brand?: string; region?: string; limit?: number; cursor?: Cursor } = {},
    options: RequestOptions = {}
  ): Promise<CatalogPage> {
    return this.c.request<CatalogPage>("GET", "/catalog", { query, ...options });
  }

  /**
   * Walk the catalog page-by-page and stream SKUs through an async iterator.
   *
   * @example
   * for await (const sku of client.catalog.listAll({ category: "gift-cards" })) {
   *   console.log(sku.id, sku.priceUsd);
   * }
   */
  async *listAll(
    query: { category?: string; brand?: string; region?: string; limit?: number } = {},
    options: RequestOptions = {}
  ): AsyncGenerator<CatalogSku, void, void> {
    let cursor: Cursor | undefined;
    do {
      const page = await this.list({ ...query, cursor }, options);
      for (const sku of page.items) yield sku;
      cursor = page.next_cursor;
    } while (cursor);
  }
}

class OrdersResource {
  constructor(private readonly c: FazerCardsClient) {}

  /**
   * Create a new order. An idempotency key is strongly recommended — passing
   * `idempotencyKey: 'auto'` generates a fresh UUID for you (Node 19+).
   */
  create(input: PlaceOrderInput, options: RequestOptions = {}): Promise<OrderResource> {
    const idem = resolveIdempotencyKey(input.idempotencyKey ?? options.idempotencyKey);
    const { sku_id, quantity = 1, metadata } = input;
    return this.c.request<OrderResource>("POST", "/order", {
      body: { sku_id, quantity, metadata },
      idempotencyKey: idem,
      signal: options.signal,
      headers: options.headers,
    });
  }

  /** Read a single order's status + code/receipt. */
  get(id: string, options: RequestOptions = {}): Promise<OrderResource> {
    return this.c.request<OrderResource>("GET", `/order/${encodeURIComponent(id)}`, options);
  }
}

class BalanceAPI {
  constructor(private readonly c: FazerCardsClient) {}
  get(options: RequestOptions = {}): Promise<BalanceResource> {
    return this.c.request<BalanceResource>("GET", "/balance", options);
  }
}

class SubscriptionAPI {
  constructor(private readonly c: FazerCardsClient) {}
  get(options: RequestOptions = {}): Promise<SubscriptionResource> {
    return this.c.request<SubscriptionResource>("GET", "/subscription", options);
  }
}

class MeAPI {
  constructor(private readonly c: FazerCardsClient) {}
  get(options: RequestOptions = {}): Promise<MeResource> {
    return this.c.request<MeResource>("GET", "/me", options);
  }
}

class PaymentsResource {
  constructor(private readonly c: FazerCardsClient) {}

  /** Methods currently enabled for this reseller (USDT chains, Binance Pay, cards). */
  listMethods(options: RequestOptions = {}): Promise<PaymentMethod[]> {
    return this.c.request<PaymentMethod[]>("GET", "/payments/methods", options);
  }

  /** Create a top-up invoice. */
  create(
    input: { method: PaymentMethodCode | string; amount_usd: string | number },
    options: RequestOptions = {}
  ): Promise<PaymentResource> {
    const idem = resolveIdempotencyKey(options.idempotencyKey);
    return this.c.request<PaymentResource>("POST", "/payments", {
      body: { method: input.method, amount_usd: String(input.amount_usd) },
      idempotencyKey: idem,
      signal: options.signal,
      headers: options.headers,
    });
  }

  /** Status of a previously-created payment. */
  get(id: string, options: RequestOptions = {}): Promise<PaymentResource> {
    return this.c.request<PaymentResource>("GET", `/payments/${encodeURIComponent(id)}`, options);
  }
}

/* ─────────────────────────────  helpers  ───────────────────────────── */

function jitter(baseMs: number, plusMinus = 0.15): number {
  const factor = 1 + (Math.random() * 2 - 1) * plusMinus;
  return Math.max(0, Math.round(baseMs * factor));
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

function resolveIdempotencyKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value === "auto") {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `auto-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return value;
}
