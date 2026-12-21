// Pack sizes the site sells. Keep in sync with backend/utils/pricing.js (WEIGHT_OPTIONS, PRODUCT_PACKS):
// the server prices every order itself, so a size missing there cannot be bought.

// The usual sizes: the product's price is for 100 g, bigger packs cost less per gram
export const DEFAULT_PACKS = [
  { label: '100g', multiplier: 1.0, kg: 0.1, discountPercent: 0 },
  { label: '250g', multiplier: 2.5, kg: 0.25, discountPercent: 5 },
  { label: '500g', multiplier: 5.0, kg: 0.5, discountPercent: 10 },
  { label: '1kg', multiplier: 10.0, kg: 1.0, discountPercent: 15 },
];

// Products sold in their own sizes (by slug); their price is the price of the pack with multiplier 1
export const PRODUCT_PACKS = {
  // Small bee (stingless bee) honey: one size, 350 g net weight
  'small-bee-honey': [
    { label: '350g', multiplier: 1.0, kg: 0.35, discountPercent: 0, netWeight: true, packagingGrams: 150 },
  ],
  // Spice Box Square: one box of four spices, 180 g net weight (what is in it: data/productFacts.js "contents")
  'spice-box-square': [
    { label: '180g', multiplier: 1.0, kg: 0.18, discountPercent: 0, netWeight: true, packagingGrams: 250, unit: 'box', units: 'boxes' },
  ],
  'spice-box-round': [
    { label: '260g', multiplier: 1.0, kg: 0.26, discountPercent: 0, netWeight: true, packagingGrams: 240, unit: 'box', units: 'boxes' },
  ],
};

PRODUCT_PACKS.spicebox = PRODUCT_PACKS['spice-box-square']; // its slug until December 2026, still in saved carts

export const packsFor = (product) => PRODUCT_PACKS[product?.slug] || DEFAULT_PACKS;
// A Spice Box (backend/utils/spiceBox.js): stock counted in boxes, price and stock tied to its spices
export const isBox = (product) => packsFor(product)[0].unit === 'box';

// The shop's regular products: when sold out (not even the smallest pack left) they show "Coming
// soon" instead of disappearing; the line under it says which harvest is coming ("Raju will
// harvest the new pepper soon."). Keep the slugs in sync with COMING_SOON in backend/utils/pricing.js
const HARVESTS = {
  'black-pepper': 'the new pepper',
  cardamom: 'the new cardamom',
  cloves: 'the new cloves',
  nutmeg: 'the new nutmeg',
  'nutmeg-flower': 'the new nutmeg flower',
  'cocoa-beans': 'the new cocoa beans',
  'small-bee-honey': 'the new honey',
};
// Every product in this category is one too, including spices added later (same rule in pricing.js)
const COMING_SOON_CATEGORY = 'Whole Spices';
export const isComingSoon = (product) =>
  (Boolean(HARVESTS[product?.slug]) || isBox(product) || product?.category === COMING_SOON_CATEGORY) && product.stock !== undefined
  && !packsFor(product).some((pack) => pack.kg <= Number(product.stock || 0));
export const comingSoonNote = (product) => {
  if (isBox(product)) return 'We will pack new boxes soon.';
  if (product && !product.farmer) return 'New stock is coming soon.'; // sourced (star anise)
  const farmer = product?.farmer?.name || 'Our farmer';
  const harvest = HARVESTS[product?.slug];
  return harvest ? `${farmer} will harvest ${harvest} soon.` : `${farmer} will bring in the new harvest soon.`;
};

// Price of one pack of `product`
export const packPrice = (product, pack) => Number(product?.price || 0) * pack.multiplier * (1 - pack.discountPercent / 100);

// kg of any pack size sold on the site ('100g' -> 0.1, '350g' -> 0.35), for cart stock checks
const PACK_KG = Object.fromEntries([DEFAULT_PACKS, ...Object.values(PRODUCT_PACKS)].flat().map((pack) => [pack.label, pack.kg]));
export const packKg = (label) => PACK_KG[String(label || '100g').toLowerCase()] || 0.1;

// A pack counted in pieces rather than kg (SpiceBox: "9 boxes"): how many are in `kg`, as text, or null
const COUNTED = Object.fromEntries(Object.values(PRODUCT_PACKS).flat().filter((pack) => pack.unit).map((pack) => [pack.label, pack]));
export const piecesIn = (kg, label) => Math.floor((Number(kg) || 0) / COUNTED[label].kg + 1e-6);
export function piecesText(kg, label) {
  if (!COUNTED[label]) return null;
  const count = piecesIn(kg, label);
  return `${count} ${count === 1 ? COUNTED[label].unit : COUNTED[label].units}`;
}

// The parcel for cart items, as the server weighs it (backend/utils/delhivery.js parcelParts): the
// packs plus packing (100 g, or more for a pack with its own packagingGrams, like the honey jar), and
// the top of its Delhivery weight step (every 500 g up to 2 kg, then every 1 kg; the same as
// stepTopGrams in backend/utils/shippingRate.js), up to which shipping costs the same.
const PACKING_GRAMS = 100;
export function parcelOf(items) {
  const contents = Math.round(items.reduce((sum, item) => sum + packKg(item.weight) * 1000 * (item.quantity || 1), 0));
  const packing = Math.max(PACKING_GRAMS, ...items.map((item) => packsFor(item).find((pack) => pack.label === item.weight)?.packagingGrams || 0));
  const grams = contents + packing;
  const stepTop = grams <= 2000 ? Math.ceil(grams / 500) * 500 : Math.ceil(grams / 1000) * 1000;
  return { contents, packing, grams, stepTop, room: stepTop - grams };
}
export const gramsText = (grams) => (grams >= 1000 ? `${(grams / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })}\u00a0kg` : `${grams}\u00a0g`);

// The bigger-pack discount on a cart item (its price is already the discounted pack price):
// { percent, fullPrice } of one pack, or null for a pack with no discount
export function packSaving(item) {
  const percent = packsFor(item).find((pack) => pack.label === item.weight)?.discountPercent || 0;
  if (!percent) return null;
  return { percent, fullPrice: Math.round(Number(item.price || 0) / (1 - percent / 100)) };
}
// What the bigger-pack discounts take off the whole cart (₹)
export const cartSavings = (items) =>
  Math.round(items.reduce((sum, item) => {
    const saving = packSaving(item);
    return sum + (saving ? (saving.fullPrice - Number(item.price || 0)) * (item.quantity || 1) : 0);
  }, 0));

// "350 g" from "350g". A product sold in one fixed size (netWeight) shows it as its net weight,
// so the page doesn't offer a choice of one
export const packName = (pack) => pack.label.replace(/(\d)(k?g)$/i, '$1 $2');
