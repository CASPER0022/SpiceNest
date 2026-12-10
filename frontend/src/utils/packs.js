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
    { label: '350g', multiplier: 1.0, kg: 0.35, discountPercent: 0, netWeight: true },
  ],
};

export const packsFor = (product) => PRODUCT_PACKS[product?.slug] || DEFAULT_PACKS;

// Products announced before they can be sold: with no stock they show "Coming soon" instead of
// "Out of stock" (the server keeps them on show). Keep in sync with COMING_SOON in
// backend/utils/pricing.js
export const COMING_SOON = ['small-bee-honey'];

// The line under "Coming soon" on the product page, from the farm (farmer: the farmer's name)
const COMING_SOON_NOTES = {
  'small-bee-honey': (farmer) => `${farmer} will harvest the new honey soon.`,
};
export const comingSoonNote = (product) => {
  const farmer = product?.farmer?.name || 'Our farmer';
  return COMING_SOON_NOTES[product?.slug]?.(farmer) || `${farmer} is bringing in the new harvest.`;
};
export const isComingSoon = (product) =>
  COMING_SOON.includes(product?.slug) && !packsFor(product).some((pack) => pack.kg <= Number(product?.stock || 0));

// Price of one pack of `product`
export const packPrice = (product, pack) => Number(product?.price || 0) * pack.multiplier * (1 - pack.discountPercent / 100);

// kg of any pack size sold on the site ('100g' -> 0.1, '350g' -> 0.35), for cart stock checks
const PACK_KG = Object.fromEntries([DEFAULT_PACKS, ...Object.values(PRODUCT_PACKS)].flat().map((pack) => [pack.label, pack.kg]));
export const packKg = (label) => PACK_KG[String(label || '100g').toLowerCase()] || 0.1;

// "350 g" from "350g". A product sold in one fixed size (netWeight) shows it as its net weight,
// so the page doesn't offer a choice of one
export const packName = (pack) => pack.label.replace(/(\d)(k?g)$/i, '$1 $2');
