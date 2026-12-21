// ---------- PRICE ----------
// The SpiceBox price follows the prices of the spices in it:
//   (spices at their price per 100 g + the box) + margin, rounded up to the next ₹10
//   e.g. (457.50 + 100) + 10% = 613.25 -> 620
// It is stored as the product's price, so the shop, checkout, emails and feeds read it as usual, and
// is worked out again when a product is saved in the dashboard and when the server starts.
// The grams match "contents" in pricing.js and in frontend/src/data/productFacts.js.
export const BOX_SLUG = 'spicebox';
export const BOX_WEIGHT = '180g'; // its pack label in pricing.js
export const BOX_KG = 0.18;
const BOX_GRAMS = { cardamom: 50, 'black-pepper': 50, cloves: 50, 'star-anise': 30 };
const BOX_CHARGE = 100;
const BOX_MARGIN_PERCENT = 10;
const ROUND_UP_TO = 10;

// prices: { slug: price per 100 g }. null when a spice's price is missing.
export function boxPrice(prices) {
  let spices = 0;
  for (const [slug, grams] of Object.entries(BOX_GRAMS)) {
    const price = Number(prices[slug]);
    if (!(price > 0)) return null;
    spices += (price * grams) / 100;
  }
  // To whole paise first, so a floating point leftover can't push an exact ₹620 up to ₹630
  const paise = Math.round((spices + BOX_CHARGE) * (100 + BOX_MARGIN_PERCENT));
  return Math.ceil(paise / (ROUND_UP_TO * 100)) * ROUND_UP_TO;
}

// Saves the box's price if it changed. Returns { id, price } when it did, otherwise null.
export async function syncBoxPrice(prisma) {
  const products = await prisma.product.findMany({
    where: { slug: { in: [BOX_SLUG, ...Object.keys(BOX_GRAMS)] } },
    select: { id: true, slug: true, price: true }
  });
  const box = products.find((p) => p.slug === BOX_SLUG);
  const price = boxPrice(Object.fromEntries(products.map((p) => [p.slug, p.price])));
  if (!box || price === null || price === box.price) return null;
  await prisma.product.update({ where: { id: box.id }, data: { price } });
  console.log(`📦 SpiceBox price ${box.price} -> ${price} (follows its spices)`);
  return { id: box.id, price };
}

// ---------- STOCK ----------
// The box's own stock is counted in boxes (saved as kg, 0.18 a box, like every product's stock). Boxes
// are filled after an order comes in, so a sale takes a box and its spices. A box
// can only be sold while every spice in it has enough stock to fill one: the boxes for sale are the
// smaller of its own count and the boxes the spices could fill, so it is out of stock when any
// spice is below what one box needs.
const round3 = (n) => Math.round(n * 1000) / 1000;
export const boxesIn = (kg) => Math.floor((Number(kg) || 0) / BOX_KG + 1e-6);
export const boxesText = (count) => `${count} ${count === 1 ? 'box' : 'boxes'}`;

// The box with `stock` = what can be sold, `ownStock` = its own saved stock (what the dashboard edits)
// and `shortOf` = the spices below one box's worth. spices: [{ slug, name, stock }]
export function boxForSale(box, spices) {
  const bySlug = new Map(spices.map((s) => [s.slug, s]));
  const shortOf = [];
  let boxes = boxesIn(box.stock);
  for (const [slug, grams] of Object.entries(BOX_GRAMS)) {
    const spice = bySlug.get(slug);
    const fills = Math.floor(Math.round((spice?.stock || 0) * 1000) / grams);
    if (fills < 1) shortOf.push(`${spice?.name || slug} (needs ${grams} g)`);
    boxes = Math.min(boxes, fills);
  }
  return { ...box, stock: round3(Math.max(0, boxes) * BOX_KG), ownStock: box.stock, shortOf };
}

// The box's spices with their product IDs and the grams one box takes. Each box sold takes these from
// their stock (utils/orderStock.js)
export async function boxSpices(db) {
  const spices = await db.product.findMany({ where: { slug: { in: Object.keys(BOX_GRAMS) } }, select: { id: true, slug: true, name: true } });
  return spices.map((s) => ({ ...s, grams: BOX_GRAMS[s.slug] }));
}
export const boxGrams = (slug) => BOX_GRAMS[slug] || 0;
// "cardamom 100 g, black pepper 100 g, ..." for the order history
export const boxSpicesText = (boxes) => Object.entries(BOX_GRAMS).map(([slug, grams]) => `${slug.replace('-', ' ')} ${boxes * grams} g`).join(', ');

// Products as customers can buy them: the SpiceBox gets its stock for sale, the others are unchanged.
// Asks the database for the spices only when the box is among the products.
export async function withBoxStock(prisma, products) {
  if (!products.some((p) => p?.slug === BOX_SLUG)) return products;
  const spices = await prisma.product.findMany({
    where: { slug: { in: Object.keys(BOX_GRAMS) } },
    select: { slug: true, name: true, stock: true }
  });
  return products.map((p) => (p?.slug === BOX_SLUG ? boxForSale(p, spices) : p));
}
