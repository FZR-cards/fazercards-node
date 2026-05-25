/**
 * Minimal example: list catalog, place an order, read its status.
 *
 *   FAZER_API_KEY=live_xxx... npx tsx examples/basic.ts
 */
import { FazerCardsClient } from "../src/index.js";

const fz = new FazerCardsClient({
  apiKey: process.env.FAZER_API_KEY ?? "",
  appName: "fazercards-node-example",
});

async function main() {
  const balance = await fz.balance.get();
  console.log("Balance:", balance.balance_usd, "USD");

  // List the first catalog page.
  const page = await fz.catalog.list({ category: "gift-cards", limit: 5 });
  console.log("First 5 gift-card SKUs:");
  for (const sku of page.items) {
    console.log(" -", sku.id, "·", sku.name, "·", sku.priceUsd, "USD");
  }

  // Place a sample order (replace with a real SKU id from your catalog).
  const order = await fz.orders.create({
    sku_id: "amazon-us-10",
    quantity: 1,
    idempotencyKey: "auto",
  });
  console.log("Order placed:", order.id, "status:", order.status);

  if (order.status !== "completed") {
    const refreshed = await fz.orders.get(order.id);
    console.log("Refreshed status:", refreshed.status, "code:", refreshed.code ?? "(pending)");
  } else {
    console.log("Code:", order.code);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
