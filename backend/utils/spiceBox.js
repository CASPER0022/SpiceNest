// The Spice Boxes: boxes of several spices sold as one product, each in one size. A box is recognised by
// its product slug, or by its pack label (order items), so every box needs its own net weight.
// To add one: a line here, its pack in pricing.js and frontend/src/utils/packs.js, and its "contents" in
// frontend/src/data/productFacts.js.
const BOXES = {
  'spice-box-square': { weight: '180g', kg: 0.18, grams: { 'cardamom-8mm': 50, 'black-pepper': 50, cloves: 50, 'star-anise': 30 } },
  'spice-box-round': { weight: '260g', kg: 0.26, grams: { 'cardamom-8mm': 75, 'black-pepper': 75, cloves: 75, 'star-anise': 35 } },
  'spice-box-round-medium': { weight: '210g', kg: 0.21, grams: { 'cardamom-8mm': 50, 'black-pepper': 75, cloves: 50, 'star-anise': 35 } }
};
BOXES.spicebox = BOXES['spice-box-square']; // its slug until December 2026
export const BOX_SLUGS = Object.keys(BOXES);
export const isBox = (product) => Object.hasOwn(BOXES, product?.slug ?? '');
const BY_WEIGHT = new Map(Object.values(BOXES).map((box) => [box.weight, box]));
export const isBoxWeight = (weight) => BY_WEIGHT.has(weight);
const SPICE_SLUGS = [...new Set(Object.values(BOXES).flatMap((box) => Object.keys(box.grams)))];

// ---------- PRICE ----------
// The price of a box follows the prices of the spices in it:
//   (spices at their price per 100 g + the box) + margin, rounded up to the next ₹10
//   e.g. (457.50 + 100) + 10% = 613.25 -> 620
// It is stored as the product's price, so the shop, checkout, emails and feeds read it as usual, and
// is worked out again when a product is saved in the dashboard and when the server starts.
const BOX_CHARGE = 100;
const BOX_MARGIN_PERCENT = 10;
const ROUND_UP_TO = 10;

// prices: { slug: price per 100 g }. null when a spice's price is missing.
export function boxPrice(slug, prices) {
  let spices = 0;
  for (const [spice, grams] of Object.entries(BOXES[slug].grams)) {
    const price = Number(prices[spice]);
    if (!(price > 0)) return null;
    spices += (price * grams) / 100;
  }
  // To whole paise first, so a floating point leftover can't push an exact ₹620 up to ₹630
  const paise = Math.round((spices + BOX_CHARGE) * (100 + BOX_MARGIN_PERCENT));
  return Math.ceil(paise / (ROUND_UP_TO * 100)) * ROUND_UP_TO;
}

// Saves the price of each box whose price changed. Returns those boxes: [{ id, name, price }]
export async function syncBoxPrices(prisma) {
  const products = await prisma.product.findMany({
    where: { slug: { in: [...BOX_SLUGS, ...SPICE_SLUGS] } },
    select: { id: true, slug: true, name: true, price: true }
  });
  const prices = Object.fromEntries(products.map((p) => [p.slug, p.price]));
  const changed = [];
  for (const box of products.filter(isBox)) {
    const price = boxPrice(box.slug, prices);
    if (price === null || price === box.price) continue;
    await prisma.product.update({ where: { id: box.id }, data: { price } });
    console.log(`📦 ${box.name} price ${box.price} -> ${price} (follows its spices)`);
    changed.push({ id: box.id, name: box.name, price });
  }
  return changed;
}

// ---------- STOCK ----------
// A box's own stock is counted in boxes (saved as kg, like every product's stock). Boxes are filled
// after an order comes in, so a sale takes a box and its spices (utils/orderStock.js). A box can only be
// sold while every spice in it has enough stock to fill one: the boxes for sale are the smaller of its
// own count and the boxes the spices could fill, so it is sold out when any spice is below what one
// box needs.
const round3 = (n) => Math.round(n * 1000) / 1000;
export const boxesIn = (kg, weight) => Math.floor((Number(kg) || 0) / BY_WEIGHT.get(weight).kg + 1e-6);
export const boxesKg = (count, weight) => round3(count * BY_WEIGHT.get(weight).kg);
export const boxesText = (count) => `${count} ${count === 1 ? 'box' : 'boxes'}`;
export const boxWeight = (product) => BOXES[product.slug].weight;

// A box with `stock` = what can be sold, `ownStock` = its own saved stock (what the dashboard edits)
// and `shortOf` = the spices below one box's worth. spices: [{ slug, name, stock }]
export function boxForSale(product, spices) {
  const { weight, grams } = BOXES[product.slug];
  const bySlug = new Map(spices.map((s) => [s.slug, s]));
  const shortOf = [];
  let boxes = boxesIn(product.stock, weight);
  for (const [slug, needed] of Object.entries(grams)) {
    const spice = bySlug.get(slug);
    const fills = Math.floor(Math.round((spice?.stock || 0) * 1000) / needed);
    if (fills < 1) shortOf.push(`${spice?.name || slug} (needs ${needed} g)`);
    boxes = Math.min(boxes, fills);
  }
  return { ...product, stock: boxesKg(Math.max(0, boxes), weight), ownStock: product.stock, shortOf };
}

// Every spice that goes into a box: [{ id, slug, name, stock }]
export const boxSpices = (db) => db.product.findMany({
  where: { slug: { in: SPICE_SLUGS } },
  select: { id: true, slug: true, name: true, stock: true }
});
// Grams of a spice in one box of this pack label
export const gramsInBox = (weight, slug) => BY_WEIGHT.get(weight)?.grams[slug] || 0;
export const slugOfBox = (weight) => BOX_SLUGS.find((slug) => BOXES[slug].weight === weight);
// "cardamom 100 g, black pepper 100 g, ..." for the order history
export const boxSpicesText = (boxes, weight) => Object.entries(BY_WEIGHT.get(weight).grams)
  .map(([slug, grams]) => `${slug.replace('-', ' ')} ${boxes * grams} g`).join(', ');

// Products as customers can buy them: the boxes get their stock for sale, the others are unchanged.
// Asks the database for the spices only when a box is among the products.
export async function withBoxStock(prisma, products) {
  if (!products.some(isBox)) return products;
  const spices = await boxSpices(prisma);
  return products.map((p) => (isBox(p) ? boxForSale(p, spices) : p));
}
