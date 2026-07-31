# Changelog

## 0.2.0

Corrective release. 0.1.x was written against an API surface that does not
exist, so no catalog read and no order could ever succeed. Every call now maps
onto a real `/api/v2` endpoint, verified against the live API.

### Fixed — these made 0.1.x unusable

- **Base URL.** Default was `https://api.fazercards.com/api/v2`, which 404s on
  every path. It is now `https://api.fzr.cards/api/v2`.
- **Ordering.** `orders.create({ sku_id })` posted to `/order`, which does not
  exist. Orders are placed per product family: `giftcards.order`, `topups.order`,
  `gamekeys.order`, `steamGifts.order`, `steamTopup.order`,
  `manualServices.order`, `telegram.buyStars`, `telegram.buyPremium`.
- **Catalog.** `catalog.list()` read `/catalog`, which does not exist. Use
  `giftcards.categories()`, `topups.categories()`, `gamekeys.games()` and the
  per-family offer lists.
- **Order lookup.** `orders.get()` read `/order/{id}`; the route is
  `/orders/{id}`.
- **Payments.** `payments.create()` posted `{ method, amount_usd }` to
  `/payments`; the route is `/payments/create` and the field is `amount`.
- **Webhook signature verification never returned true.** The server sends
  `X-Webhook-Signature: sha256=<hex>`; the SDK compared the header against a
  bare hex digest, so the lengths never matched and every delivery was rejected.
  The docs also named a header (`X-FazerCards-Signature`) the server never sends.
  Both forms are now accepted, compared timing-safely.
- **Webhook event types were wrong.** Real events are `order.created`,
  `order.status_changed`, `manual_service.chat.message`,
  `manual_service.chat.waiting_reply` and `webhook.test`; the envelope is
  `{event, event_id, timestamp, data}`.
- **Response envelopes were not unwrapped.** Every 2xx body is
  `{"ok": true, …}`; methods now return the payload itself.
- **Types described fields the API never sends** — `balance_usd`, `sku_id`,
  `code`/`codes`, `metadata`, statuses `pending`/`refunded`. Real shapes are now
  modelled, including that account payloads are camelCase while catalog and
  order payloads are snake_case.

### Fixed — money safety

- A state-changing request without an `Idempotency-Key` is **no longer retried**
  on a timeout or a 5xx. 0.1.x retried blindly, which could charge the balance
  twice when a create request timed out after the server had processed it.
  HTTP 429 is still retried, since the request was rejected before any work.
- Every order method now sends an `Idempotency-Key` by default
  (`idempotencyKey: "auto"`), so the SDK's own retries cannot double-charge.

### Added

- Full coverage of the public API: gift cards, top-ups (with the dynamic
  `fields` contract and player-id validation), game keys, Steam gifts, Steam
  wallet, Telegram Stars/Premium, manual services with chat, unified orders,
  transactions, subscription management, payments and webhook settings.
- `orders.wait()` — polls until an order is terminal at a cadence that stays
  inside the rate limit; raises `FazerCardsTimeoutError` on deadline.
- Cursor iterators: `giftcards.iterCategories()`, `topups.iterCategories()`,
  `gamekeys.iterGames()`, `orders.iterAll()`.
- `FazerCardsBadRequestError` (400), `FazerCardsConflictError` (409),
  `FazerCardsTimeoutError`, `WebhookSignatureError`, `computeSignature()` and
  the webhook header-name constants.
- `catalog` now throws a `FazerCardsError` naming the correct resource instead
  of failing with an opaque 404.

## 0.1.0

Initial release.
