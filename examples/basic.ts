/**
 * Minimal example: browse the catalog and buy one gift card.
 *
 *   FAZER_API_KEY=fc_xxx npx tsx examples/basic.ts
 *
 * Nothing here charges the account until the order block is uncommented.
 */
import { FazerCardsClient, FazerCardsError } from "../src/index.js";

const fz = new FazerCardsClient({
  apiKey: process.env.FAZER_API_KEY!,
  appName: "fazercards-example",
});

const account = await fz.me.get();
const balance = await fz.balance.get();
console.log(`${account.login} · plan ${account.plan} · ${balance.balance} ${balance.currency}`);

// --- browse -----------------------------------------------------------------
const page = await fz.giftcards.categories({ limit: 5 });
console.log(`\n${page.meta.total} gift-card categories. First five:`);
for (const category of page.items) {
  console.log(`  ${category.category_id.padEnd(28)} ${category.name}`);
}

const categoryId = page.items[0]!.category_id;
const detail = await fz.giftcards.cards(categoryId);
console.log(`\nDenominations of ${detail.name}:`);
for (const offer of detail.offers) {
  console.log(
    `  ${String(offer.card_id).padEnd(20)} ${offer.name.padEnd(18)} ` +
      `$${offer.price_usd}  stock ${offer.stock}`
  );
}

// --- buy --------------------------------------------------------------------
// Uncomment to place a REAL order — this debits the balance immediately.
//
// const offer = detail.offers[0]!;
// try {
//   let order = await fz.giftcards.order({
//     categoryId,
//     cardId: offer.card_id!,
//     quantity: 1,
//     idempotencyKey: "example-run-1", // re-running returns the same order
//   });
//   console.log(`\n${order.id} · ${order.status} · $${order.total_usd}`);
//   if (order.status !== "completed") order = await fz.orders.wait(order.id);
//   for (const code of order.cards ?? []) console.log(`  code: ${code}`);
// } catch (err) {
//   if (err instanceof FazerCardsError) {
//     console.error(`order failed: ${err.message} (HTTP ${err.status})`);
//   } else throw err;
// }

// --- recent orders ----------------------------------------------------------
const recent = await fz.orders.list({ limit: 5 });
console.log(`\n${recent.total} orders total. Latest:`);
for (const o of recent.items) {
  console.log(
    `  ${o.id.padEnd(12)} ${o.kind.padEnd(16)} ${o.status.padEnd(11)} $${o.total_usd ?? "—"}`
  );
}
