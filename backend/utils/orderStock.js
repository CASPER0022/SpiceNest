// Stock taken and returned by orders. A Spice Box takes one box from its own stock AND its spices
// (utils/spiceBox.js), and gives both back.
import { PACK_KG } from './pricing.js';
import { isBoxWeight, slugOfBox, boxForSale, boxesIn, boxesKg, boxSpices, gramsInBox } from './spiceBox.js';

const round3 = (n) => Math.round(n * 1000) / 1000;

// Locks the given product rows (SELECT ... FOR UPDATE, in ID order to avoid deadlocks) and
// returns their current stock. The locks are held until the transaction ends.
async function lockProductStock(tx, productIds) {
  const stockByProduct = new Map();
  for (const productId of [...new Set(productIds)].sort((a, b) => a - b)) {
    const rows = await tx.$queryRaw`SELECT "stock" FROM "Product" WHERE "id" = ${productId} FOR UPDATE`;
    if (rows.length > 0) stockByProduct.set(productId, Number(rows[0].stock));
  }
  return stockByProduct;
}

async function writeStock(tx, stockByProduct) {
  for (const [productId, stock] of stockByProduct) {
    await tx.product.update({ where: { id: productId }, data: { stock } });
  }
}

// The spices of the Spice Boxes when one is among the lines / order items, otherwise []
const spicesFor = (tx, items) => (items.some((item) => isBoxWeight(item.weight)) ? boxSpices(tx) : []);

// Takes a Spice Box line: only as many boxes as its own stock and its spices allow, so what the order
// item records (initialStock - finalStock) also says how much of each spice was taken.
function takeBoxes(line, stockByProduct, spices) {
  const own = stockByProduct.get(line.productId) ?? 0;
  const forSale = boxForSale({ slug: slugOfBox(line.weight), stock: own }, spices.map((s) => ({ ...s, stock: stockByProduct.get(s.id) ?? 0 }))).stock;
  const boxes = Math.min(line.quantity, boxesIn(forSale, line.weight));
  stockByProduct.set(line.productId, round3(own - boxesKg(boxes, line.weight)));
  const parts = spices.map((s) => ({ productId: s.id, kg: round3((boxes * gramsInBox(line.weight, s.slug)) / 1000) }));
  for (const part of parts) stockByProduct.set(part.productId, round3((stockByProduct.get(part.productId) ?? 0) - part.kg));
  return { productId: line.productId, weight: line.weight, kg: line.kg, initialStock: forSale, finalStock: round3(forSale - boxesKg(boxes, line.weight)), parts };
}

// Takes the cart lines from stock (sequentially, so several weights of one product add up). Returns a
// per-line snapshot and whether any line needed more stock than was left (`shortfall`). Stock is
// floored at 0, never negative. With mustFit nothing is written on a shortfall.
export async function takeStock(tx, lines, { mustFit = false } = {}) {
  const spices = await spicesFor(tx, lines);
  const stockByProduct = await lockProductStock(tx, [...lines.map((line) => line.productId), ...spices.map((s) => s.id)]);
  let shortfall = false;
  const snapshots = lines.map((line) => {
    let snapshot;
    if (isBoxWeight(line.weight)) {
      snapshot = takeBoxes(line, stockByProduct, spices);
    } else {
      const initialStock = stockByProduct.get(line.productId) ?? 0;
      const finalStock = round3(Math.max(0, initialStock - line.kg));
      stockByProduct.set(line.productId, finalStock);
      snapshot = { productId: line.productId, weight: line.weight, kg: line.kg, initialStock, finalStock };
    }
    if (snapshot.initialStock < line.kg - 1e-9) shortfall = true; // 1e-9: floating point (9 x 0.18 kg = 1.62 kg)
    return snapshot;
  });
  if (!(shortfall && mustFit)) await writeStock(tx, stockByProduct);
  return { snapshots, shortfall };
}

// kg to give back per product for the snapshots of a reservation that was never paid
export function reservedKg(snapshots) {
  const kgByProduct = new Map();
  for (const snap of snapshots || []) {
    for (const { productId, kg } of [snap, ...(snap.parts || [])]) {
      kgByProduct.set(productId, round3((kgByProduct.get(productId) || 0) + kg));
    }
  }
  return kgByProduct;
}

// Kilos an order line took from its own product: an oversold order only took the stock that was left
export function stockTakenByItem(item) {
  return item.initialStock !== null && item.finalStock !== null
    ? item.initialStock - item.finalStock
    : (PACK_KG[item.weight] ?? 0) * item.quantity;
}

// Gives the stock of these order items back (restore) or takes it out again. Returns
// { moves: [{ productId, name, weight, quantity, kg, after }], productIds: every product changed }
export async function moveItemsStock(tx, items, restore) {
  const spices = await spicesFor(tx, items);
  const live = items.filter((item) => item.productId && stockTakenByItem(item) > 0); // no productId: product deleted since
  const stock = await lockProductStock(tx, [
    ...live.map((item) => item.productId),
    ...(live.some((item) => isBoxWeight(item.weight)) ? spices.map((s) => s.id) : [])
  ]);
  const move = (productId, kg) => {
    if (!stock.has(productId)) return false;
    stock.set(productId, round3(Math.max(0, stock.get(productId) + (restore ? kg : -kg))));
    return true;
  };
  const moves = [];
  for (const item of live) {
    const kg = stockTakenByItem(item);
    if (!move(item.productId, kg)) continue;
    if (isBoxWeight(item.weight)) for (const s of spices) move(s.id, (boxesIn(kg, item.weight) * gramsInBox(item.weight, s.slug)) / 1000);
    moves.push({ productId: item.productId, name: item.productName || 'Product', weight: item.weight, quantity: item.quantity, kg, after: stock.get(item.productId) });
  }
  await writeStock(tx, stock);
  return { moves, productIds: [...stock.keys()] };
}
