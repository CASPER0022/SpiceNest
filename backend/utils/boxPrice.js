// The SpiceBox price follows the prices of the spices in it:
//   (spices at their price per 100 g + the box) + margin, rounded up to the next ₹10
//   e.g. (457.50 + 100) + 10% = 613.25 -> 620
// It is stored as the product's price, so the shop, checkout, emails and feeds read it as usual, and
// is worked out again when a product is saved in the dashboard and when the server starts.
// The grams match "contents" in pricing.js and in frontend/src/data/productFacts.js.
export const BOX_SLUG = 'spicebox';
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
