# fazercards

[![npm](https://img.shields.io/npm/v/fazercards.svg)](https://www.npmjs.com/package/fazercards)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Official Node.js / TypeScript SDK for the **FazerCards** reseller API — gift
cards, direct game top-ups, game keys, Steam gifts and wallet funding, Telegram
Stars/Premium and operator-fulfilled services through one REST API.

Fully typed, ESM + CJS, zero runtime dependencies, automatic retries, safe
idempotency defaults and webhook signature verification.

```bash
npm install fazercards
```

> **0.2.0 is a corrective release.** 0.1.x shipped against endpoints that do not
> exist (`/catalog`, `/order`) and pointed at the wrong host, so no order could
> ever succeed. If you are on 0.1.x, see [Migrating from 0.1.x](#migrating-from-01x).

---

## Quick start

```ts
import { FazerCardsClient } from "fazercards";

const fz = new FazerCardsClient({ apiKey: process.env.FAZER_API_KEY! });

console.log(await fz.balance.get()); // { balance: "30.9233", currency: "USD" }

// 1. Pick a product
const cards = await fz.giftcards.cards("roblox_ru");
const offer = cards.offers[0]!;
console.log(offer.name, offer.price_usd, "stock:", offer.stock);

// 2. Buy it
const order = await fz.giftcards.order({
  categoryId: "roblox_ru",
  cardId: offer.card_id!,
  quantity: 1,
});
console.log(order.id, order.status); // ord-437891 completed

// 3. Read the delivered codes
console.log(order.cards); // ["RAUYRB5DQAKPNN5PKW"]
```

Requires Node 18+ (global `fetch`). CommonJS works too:

```js
const { FazerCardsClient } = require("fazercards");
```

---

## Product families

There is **no** unified catalog or order endpoint — each family has its own
listing, its own offer list and its own order body.

| Family | Browse | Offers | Order |
| --- | --- | --- | --- |
| Gift cards | `fz.giftcards.categories()` | `fz.giftcards.cards(categoryId)` | `fz.giftcards.order({ categoryId, cardId, quantity })` |
| Game top-ups | `fz.topups.categories()` | `fz.topups.offers(categoryId)` | `fz.topups.order({ categoryId, offerId, fields })` |
| Game keys | `fz.gamekeys.games()` | `fz.gamekeys.keys(gameId)` | `fz.gamekeys.order({ gameId, keyId, quantity })` |
| Steam gifts | `fz.steamGifts.games()` | `fz.steamGifts.game(appid)` | `fz.steamGifts.order({ inviteUrl, subId, appId, region })` |
| Steam wallet | `fz.steamTopup.rates()` | — | `fz.steamTopup.order({ steamLogin, currency, amount })` |
| Telegram | `fz.telegram.stars()` / `.premium()` | — | `fz.telegram.buyStars(...)` / `.buyPremium(...)` |
| Manual services | `fz.manualServices.list()` | `fz.manualServices.offers(id)` | `fz.manualServices.order({ manualServiceId, productId })` |

Account and money: `fz.balance`, `fz.me`, `fz.subscription`, `fz.orders`,
`fz.transactions`, `fz.payments`, `fz.webhooks`.

Catalogs are cursor-paginated; the iterators walk every page for you:

```ts
for await (const category of fz.giftcards.iterCategories()) {
  console.log(category.category_id, category.name);
}
```

### Top-ups need buyer fields

Each top-up category declares what the buyer must enter. Read it, don't guess:

```ts
const offers = await fz.topups.offers("mobile_legends");
console.log(offers.fields.map((f) => f.key)); // ["player_id", "zone_id"]

await fz.topups.order({
  categoryId: "mobile_legends",
  offerId: offers.offers[0]!.offer_id,
  fields: { player_id: "123456", zone_id: "2214" },
});
```

Some games can validate the player id **before** you charge anything:

```ts
await fz.topups.validateId({
  categoryId: "pubg_mobile",
  fields: { player_id: "5123456789" },
});
```

> The ids from `validateIdGames()` (`pubg_mobile`, `free_fire`, …) belong to the
> validation namespace and are **not** purchasable. To sell, use an id from
> `topups.categories()` — e.g. `pubg_mobile_auto`.

---

## Orders

```ts
const order = await fz.orders.get("ord-437891");
const page = await fz.orders.list({ page: 1, limit: 50 });
for await (const o of fz.orders.iterAll()) { /* … */ }
```

Statuses are `created`, `processing`, `completed`, `failed`, `refund`.
The last three are terminal; `refund` means the order could not be fulfilled and
the balance was returned.

Gift cards and game keys are usually instant. Top-ups and Steam are not — wait
for them instead of polling by hand:

```ts
const final = await fz.orders.wait("ord-437891", { timeoutMs: 600_000, intervalMs: 5_000 });
```

`wait()` polls every 5 s by default, which stays well inside the 120 requests/min
order-status budget, and rejects with `FazerCardsTimeoutError` if the deadline
passes (the order stays live — the webhook will still fire).

---

## Idempotency — on by default

Every order method sends an `Idempotency-Key` unless you opt out. Retrying the
same key returns the original order instead of charging again, for **7 days**,
including after the order reached `failed`.

```ts
// Recommended: your own key, stable across your retries.
await fz.giftcards.order({
  categoryId: "roblox_ru",
  cardId: "800_robux",
  quantity: 1,
  idempotencyKey: `shop-order-${internalId}`,
});

await fz.giftcards.order({ ..., idempotencyKey: "auto" }); // default: fresh UUID
await fz.giftcards.order({ ..., idempotencyKey: null });    // opt out (not recommended)
```

Reusing one key for a different product type returns HTTP 409
(`FazerCardsConflictError`).

The SDK **never** blind-retries a state-changing request that has no idempotency
key: on a timeout or a 5xx it throws instead, because the server may already have
charged the account. HTTP 429 is always retried — the request was rejected before
any work happened.

---

## Webhooks

Point FazerCards at your endpoint and read the signing secret:

```ts
await fz.webhooks.set({ url: "https://shop.example.com/webhooks/fazercards" });
const { secret } = (await fz.webhooks.get())!;
await fz.webhooks.test(); // { ok: true, status: 200 }
```

Deliveries arrive as `POST` with:

| Header | Value |
| --- | --- |
| `X-Webhook-Signature` | `sha256=<hex>` — HMAC-SHA256 of the **raw body** |
| `X-Webhook-Event` | `order.created`, `order.status_changed`, `manual_service.chat.message`, `manual_service.chat.waiting_reply`, `webhook.test` |
| `X-Webhook-Event-Id` | UUID v4, stable across retries — deduplicate on it |
| `X-Webhook-Delivery-Attempt` | 1-based attempt number |

Body: `{ event, event_id, timestamp, data }`.

```ts
import express from "express";
import { parseWebhookEvent, WebhookSignatureError } from "fazercards";

const app = express();

app.post(
  "/webhooks/fazercards",
  express.raw({ type: "application/json" }), // RAW bytes, not express.json()
  (req, res) => {
    try {
      const event = parseWebhookEvent(
        req.body,
        req.header("x-webhook-signature") ?? "",
        process.env.FZ_WEBHOOK_SECRET!
      );
      if (event.event === "order.status_changed") handle(event.data);
      res.sendStatus(200);
    } catch (err) {
      if (err instanceof WebhookSignatureError) return res.status(401).send("bad signature");
      throw err;
    }
  }
);
```

Retries: up to 3 (after ~1 min, ~5 min, ~30 min) on any non-2xx or a 10-second
timeout. After 50 consecutive failures the endpoint is auto-disabled — re-enable
it with `fz.webhooks.set(...)` once the receiver is fixed.

---

## Rate limits

Counters are per category **and** per API key, so polling never eats the
order-creation budget.

| Category | Routes | Limit |
| --- | --- | --- |
| Catalog read | `/giftcards`, `/giftcards/cards`, `/topups`, `/topups/offers`, `/gamekeys`, … | 300/min |
| Create order | every `POST …/order` | 60/min |
| Order status | `GET /orders/{id}` | 120/min |
| Account read | `/me`, `/balance`, `/subscription`, `/transactions` | 60/min |
| Payment write | `POST /payments/create` | 15/min |

On HTTP 429 the SDK honours `Retry-After` and retries with jitter; after the
retry budget it throws `FazerCardsRateLimitError`.

---

## Errors

```ts
import {
  FazerCardsError,           // base — catches everything below
  FazerCardsAuthError,       // 401 / 403
  FazerCardsBadRequestError, // 400
  FazerCardsNotFoundError,   // 404
  FazerCardsConflictError,   // 409 (idempotency key reused across products)
  FazerCardsRateLimitError,  // 429 — .retryAfterSeconds
  FazerCardsServerError,     // 5xx
  FazerCardsTimeoutError,    // orders.wait() deadline — .lastStatus, .order
} from "fazercards";
```

Each carries `.status`, `.code` and `.responseBody`.

---

## Configuration

```ts
new FazerCardsClient({
  apiKey: "fc_…",
  baseUrl: "https://api.fzr.cards/api/v2", // default
  timeoutMs: 30_000,
  retries: 3,
  appName: "my-shop/1.2",                  // prepended to the User-Agent
  fetch: myFetch,                          // bring your own
});
```

Every method takes an optional second argument with `{ signal, headers }` for
per-call cancellation.

---

## Migrating from 0.1.x

0.1.x called endpoints that never existed. Everything below is a rename, not a
behaviour change.

| 0.1.x | 0.2.0 |
| --- | --- |
| `fz.catalog.list()` | `fz.giftcards.categories()` / `fz.topups.categories()` / `fz.gamekeys.games()` |
| `fz.orders.create({ sku_id })` | `fz.giftcards.order(...)`, `fz.topups.order(...)`, `fz.gamekeys.order(...)`, … |
| `fz.orders.get(id)` → `/order/{id}` | `fz.orders.get(id)` → `/orders/{id}` |
| `fz.payments.create({ amount_usd })` | `fz.payments.create({ amount })` |
| `balance.balance_usd` | `balance.balance` |
| `order.code` / `order.codes` | `order.cards` (gift cards) / `order.keys` (game keys) |
| status `pending` / `refunded` | `created` / `processing` / `refund` |
| default host `api.fazercards.com` | `api.fzr.cards` |
| header `X-FazerCards-Signature` | `X-Webhook-Signature` (value `sha256=<hex>`) |

`fz.catalog` now throws a `FazerCardsError` pointing at the right resource
instead of failing with a 404.

---

## Links

- API reference: <https://reseller.fazercards.com/en/docs>
- Interactive docs: <https://api.fzr.cards/public/docs>
- Webhooks: <https://reseller.fazercards.com/en/docs/webhooks>
- Cookbook: <https://reseller.fazercards.com/en/docs/cookbook>
- Python SDK: <https://github.com/FZR-cards/fazercards-python>

MIT © FazerCards
