/**
 * Error hierarchy thrown by the SDK. All errors derive from FazerCardsError
 * so a single catch covers SDK-level problems; subclasses let you fork on
 * rate-limit / auth / 404 quickly without checking strings.
 */

export class FazerCardsError extends Error {
  public readonly status?: number;
  public readonly code?: string;
  public readonly responseBody?: unknown;

  constructor(
    message: string,
    init: { status?: number; code?: string; responseBody?: unknown } = {}
  ) {
    super(message);
    this.name = "FazerCardsError";
    this.status = init.status;
    this.code = init.code;
    this.responseBody = init.responseBody;
  }
}

export class FazerCardsAuthError extends FazerCardsError {
  constructor(message: string, init: ConstructorParameters<typeof FazerCardsError>[1] = {}) {
    super(message, init);
    this.name = "FazerCardsAuthError";
  }
}

export class FazerCardsNotFoundError extends FazerCardsError {
  constructor(message: string, init: ConstructorParameters<typeof FazerCardsError>[1] = {}) {
    super(message, init);
    this.name = "FazerCardsNotFoundError";
  }
}

export class FazerCardsRateLimitError extends FazerCardsError {
  /** Server-suggested wait in seconds before retrying. */
  public readonly retryAfterSeconds: number;
  constructor(
    message: string,
    retryAfterSeconds: number,
    init: ConstructorParameters<typeof FazerCardsError>[1] = {}
  ) {
    super(message, init);
    this.name = "FazerCardsRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class FazerCardsBadRequestError extends FazerCardsError {
  constructor(message: string, init: ConstructorParameters<typeof FazerCardsError>[1] = {}) {
    super(message, init);
    this.name = "FazerCardsBadRequestError";
  }
}

/** HTTP 409 — most often an `Idempotency-Key` reused for a different product type. */
export class FazerCardsConflictError extends FazerCardsError {
  constructor(message: string, init: ConstructorParameters<typeof FazerCardsError>[1] = {}) {
    super(message, init);
    this.name = "FazerCardsConflictError";
  }
}

export class FazerCardsServerError extends FazerCardsError {
  constructor(message: string, init: ConstructorParameters<typeof FazerCardsError>[1] = {}) {
    super(message, init);
    this.name = "FazerCardsServerError";
  }
}

/**
 * `orders.wait()` gave up before the order reached a terminal status.
 * The order is still live — keep polling or wait for the webhook.
 */
export class FazerCardsTimeoutError extends FazerCardsError {
  public readonly lastStatus?: string;
  public readonly order?: unknown;
  constructor(message: string, init: { lastStatus?: string; order?: unknown } = {}) {
    super(message);
    this.name = "FazerCardsTimeoutError";
    this.lastStatus = init.lastStatus;
    this.order = init.order;
  }
}

export function fromHttp(
  status: number,
  retryAfterHeader: string | null,
  body: unknown,
  fallbackMessage: string
): FazerCardsError {
  const message = extractMessage(body) ?? fallbackMessage;
  const code = extractCode(body);
  const init = { status, code, responseBody: body };

  if (status === 401 || status === 403) return new FazerCardsAuthError(message, init);
  if (status === 404) return new FazerCardsNotFoundError(message, init);
  if (status === 400) return new FazerCardsBadRequestError(message, init);
  if (status === 409) return new FazerCardsConflictError(message, init);
  if (status === 429) {
    const retry = parseRetryAfter(retryAfterHeader);
    return new FazerCardsRateLimitError(message, retry, init);
  }
  if (status >= 500) return new FazerCardsServerError(message, init);
  return new FazerCardsError(message, init);
}

function extractMessage(body: unknown): string | undefined {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    if (typeof b.message === "string") return b.message;
    if (typeof b.error === "string") return b.error;
    const err = b.error;
    if (err && typeof err === "object" && typeof (err as Record<string, unknown>).message === "string") {
      return (err as Record<string, string>).message;
    }
  }
  return undefined;
}

function extractCode(body: unknown): string | undefined {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    if (typeof b.code === "string") return b.code;
  }
  return undefined;
}

function parseRetryAfter(header: string | null): number {
  if (!header) return 1;
  const n = Number(header);
  if (Number.isFinite(n) && n >= 0) return n;
  // HTTP-date form is rare but possible.
  const t = Date.parse(header);
  if (Number.isFinite(t)) {
    const delta = Math.ceil((t - Date.now()) / 1000);
    return delta > 0 ? delta : 1;
  }
  return 1;
}
