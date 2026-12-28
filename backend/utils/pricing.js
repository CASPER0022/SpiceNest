import crypto from 'crypto';
import { withBoxStock, BOX_SLUGS, isBox, isBoxWeight, boxWeight, boxSpices, gramsInBox, boxesIn, boxesText } from './spiceBox.js';

// ==========================================
// SERVER-SIDE PRICING (single source of truth)
// Never trust price, discount, or totals sent by the client.
// ==========================================

// The usual pack sizes: the product's price is for 100 g. Keep in sync with frontend/src/utils/packs.js
export const WEIGHT_OPTIONS = {
  '100g': { multiplier: 1.0, kg: 0.1, discountPercent: 0 },
  '250g': { multiplier: 2.5, kg: 0.25, discountPercent: 5 },
  '500g': { multiplier: 5.0, kg: 0.5, discountPercent: 10 },
  '1kg': { multiplier: 10.0, kg: 1.0, discountPercent: 15 },
};

// Products sold in their own sizes instead (by slug). For these the product's price is the price of
// the pack with multiplier 1. Keep in sync with PRODUCT_PACKS in frontend/src/utils/packs.js
export const PRODUCT_PACKS = {
  // Small bee (stingless bee) honey: one 350 g jar
  'small-bee-honey': {
    '350g': { multiplier: 1.0, kg: 0.35, discountPercent: 0, packagingGrams: 150 },
  },
  // Spice Box Square: one box of four spices, 180 g net. Its stock: utils/spiceBox.js
  'spice-box-square': {
    '180g': { multiplier: 1.0, kg: 0.18, discountPercent: 0, packagingGrams: 250, contents: 'Cardamom 8 mm 50 g, black pepper 50 g, cloves 50 g, star anise 30 g' },
  },
  'spice-box-round': {
    '260g': { multiplier: 1.0, kg: 0.26, discountPercent: 0, packagingGrams: 240, contents: 'Cardamom 8 mm 75 g, black pepper 75 g, cloves 75 g, star anise 35 g' },
  },
  'spice-box-round-medium': {
    '210g': { multiplier: 1.0, kg: 0.21, discountPercent: 0, packagingGrams: 240, contents: 'Cardamom 8 mm 50 g, black pepper 75 g, cloves 50 g, star anise 35 g' },
  },
};
PRODUCT_PACKS.spicebox = PRODUCT_PACKS['spice-box-square']; // its slug until December 2026

// The pack sizes a product is sold in
// packagingGrams: total packing weight of a parcel holding this pack (the glass jar, wrapping and box),
// used in place of the usual DELHIVERY_PACKAGING_GRAMS
export const packsFor = (product) => PRODUCT_PACKS[product?.slug] || WEIGHT_OPTIONS;

// Every pack size sold on the site, in kg: for stock moves and reports on orders already placed
export const PACK_KG = Object.fromEntries(
  [WEIGHT_OPTIONS, ...Object.values(PRODUCT_PACKS)].flatMap((packs) => Object.entries(packs).map(([label, option]) => [label, option.kg]))
);

// Keep in sync with AVAILABLE_COUPONS in frontend/src/pages/Cart.jsx (display only there)
// firstOrderOnly: no earlier order with the same email, phone number or account (checked in
// payment.js); guests can use them too. minSubtotal: items total (before the coupon) it needs.
export const COUPONS = {
  STARTER: { discount: 50, firstOrderOnly: true, minSubtotal: 500 },
  SPICE50: { discount: 50 },
};

// A product is sold out once not even the smallest pack is left. Sold-out products are hidden from
// customers (shop, product page, farmer pages, wishlist, shopping feeds) but stay in the admin
// dashboard, and reappear by themselves when restocked. The shop's regular products (COMING_SOON)
// stay on show instead, as "Coming soon", and still can't be ordered (checkout checks the stock).
// MIN_PACK_KG: the smallest pack of all (a first filter in database queries); isInStock: the product's own smallest pack
export const MIN_PACK_KG = Math.min(...Object.values(PACK_KG));
export const isInStock = (product) => product.stock >= Math.min(...Object.values(packsFor(product)).map((option) => option.kg));

// Keep in sync with COMING_SOON in frontend/src/utils/packs.js
export const COMING_SOON = new Set(['black-pepper', 'cardamom-medium-size', 'cloves', 'nutmeg', 'mace-javitri', 'cocoa-beans', 'small-bee-honey', ...BOX_SLUGS]);
// Every product in this category is one too, including spices added later
const COMING_SOON_CATEGORY = 'Whole Spices';
export const isShown = (product) => isInStock(product) || COMING_SOON.has(product?.slug) || product?.category === COMING_SOON_CATEGORY;
// Database filter for the same products (farmer pages, sitemap)
export const SHOWN_WHERE = { OR: [{ stock: { gte: MIN_PACK_KG } }, { slug: { in: [...COMING_SOON] } }, { category: COMING_SOON_CATEGORY }] };

// Coupon amounts no longer offered, still found on past orders: STARTER was ₹70 until December 2026
export const PAST_COUPON_DISCOUNTS = [70];

// Shipping is Delhivery's price for each parcel (utils/shippingRate.js), worked out at checkout and
// stored with the order (address JSON: shipping.charge, read by storedShipping below).
//
// Orders placed before that (up to December 2026) don't store it: they paid a flat charge below
// FREE_SHIPPING_THRESHOLD and nothing from it. The rules below are kept only to read those orders.
export const FREE_SHIPPING_THRESHOLD = 500;
export const SHIPPING_CHARGE = 50;
// Earlier charges, oldest first, each with the time the next one was pushed. shippingForOrder reads
// each old order with the charge in force when it was placed.
// Keep in sync with SHIPPING_HISTORY in frontend/src/pages/Dashboard.jsx.
export const SHIPPING_HISTORY = [
  { charge: 100, until: '2026-12-07T23:26:45+05:30' },
  { charge: 40, until: '2026-12-08T00:18:58+05:30' }
];

// Charges to try for an order placed at `date`, most likely first: the one in force then, then the
// ones next to it in time (the server can switch a little after the push, when Render redeploys).
function chargesByLikelihood(date) {
  const periods = [...SHIPPING_HISTORY, { charge: SHIPPING_CHARGE, until: null }];
  const time = date ? new Date(date).getTime() : Date.now();
  const index = Math.max(0, periods.findIndex((period) => !period.until || time < Date.parse(period.until)));
  return periods
    .map((period, i) => ({ charge: period.charge, i, distance: Math.abs(i - index) }))
    .sort((a, b) => a.distance - b.distance || b.i - a.i) // equally close: the newer charge first
    .map((period) => period.charge);
}

/**
 * Shipping charged on a recorded order, from its items total, the amount paid and when it was
 * placed: the charge in force then, or a neighbouring one, whichever leaves a gap that is no
 * discount or a coupon's discount (plus rupee rounding). Free from FREE_SHIPPING_THRESHOLD.
 */
export function shippingForOrder(itemsTotal, total, date) {
  if (!(itemsTotal > 0) || itemsTotal >= FREE_SHIPPING_THRESHOLD) return 0;
  const discounts = [0, ...[...Object.values(COUPONS).map((coupon) => coupon.discount), ...PAST_COUPON_DISCOUNTS].map((d) => Math.min(d, itemsTotal))];
  const charges = chargesByLikelihood(date);
  const fits = (charge) => {
    const gap = itemsTotal + charge - total;
    return discounts.some((discount) => Math.abs(gap - discount) < 1);
  };
  return charges.find(fits) ?? charges[0];
}

// The shipping charge stored with an order or checkout (its address JSON, or the parsed object), or
// null for orders from before shipping was stored
export function storedShipping(address) {
  let parsed = address;
  if (typeof address === 'string') {
    try { parsed = JSON.parse(address); } catch { return null; }
  }
  const charge = Number(parsed?.shipping?.charge);
  return parsed?.shipping && Number.isFinite(charge) && charge >= 0 ? charge : null;
}

// A priced cart (from priceCart) with its shipping charge added to the total
export function withShipping(priced, shipping) {
  return { ...priced, shipping, total: Math.round(Math.max(0, priced.subtotal - priced.discount) + shipping) };
}
export const MAX_LINES = 50;
export const MAX_QUANTITY_PER_LINE = 50;

export class CheckoutError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CheckoutError';
    this.status = 400;
  }
}

// A pack size sold on the site ('100g', '350g'...), or null. Whether this product comes in that size
// is checked when the cart is priced (priceCart).
export function normalizeWeight(weight) {
  const w = String(weight || '100g').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(PACK_KG, w) ? w : null;
}

// Price of one pack. Pass the product so products with their own sizes are priced from them.
export function getUnitPrice(basePrice, weight, product = null) {
  const packs = packsFor(product);
  const option = packs[normalizeWeight(weight)] || Object.values(packs)[0];
  return basePrice * option.multiplier * (1 - option.discountPercent / 100);
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Validates client-supplied cart lines and prices them from the database.
 * Only product id, weight and quantity are read from the client.
 *
 * @param {object} prisma - Prisma client
 * @param {Array} rawItems - [{ id | productId, weight, quantity }]
 * @param {string} [couponCode]
 * @param {object} [opts]
 * @param {boolean} [opts.enforceAvailability=true] - reject archived/out-of-stock products
 *        (disabled when recording an order that has already been paid for)
 */
export async function priceCart(prisma, rawItems, couponCode, { enforceAvailability = true } = {}) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new CheckoutError('Your cart is empty.');
  }
  if (rawItems.length > MAX_LINES) {
    throw new CheckoutError('Too many items in cart.');
  }

  // Validate and merge duplicate product+weight lines
  const merged = new Map();
  for (const raw of rawItems) {
    const productId = Number(raw?.id ?? raw?.productId);
    const quantity = Number(raw?.quantity);
    const weight = normalizeWeight(raw?.weight);

    if (!Number.isInteger(productId) || productId <= 0) {
      throw new CheckoutError('Invalid product in cart.');
    }
    if (!weight) {
      throw new CheckoutError('Invalid weight option in cart.');
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_LINE) {
      throw new CheckoutError(`Quantity must be a whole number between 1 and ${MAX_QUANTITY_PER_LINE}.`);
    }

    const key = `${productId}:${weight}`;
    const existing = merged.get(key);
    const totalQty = (existing ? existing.quantity : 0) + quantity;
    if (totalQty > MAX_QUANTITY_PER_LINE) {
      throw new CheckoutError(`Quantity must be a whole number between 1 and ${MAX_QUANTITY_PER_LINE}.`);
    }
    merged.set(key, { productId, weight, quantity: totalQty });
  }

  const products = await withBoxStock(prisma, await prisma.product.findMany({
    where: { id: { in: [...new Set([...merged.values()].map((l) => l.productId))] } },
  }));
  const productById = new Map(products.map((p) => [p.id, p]));

  const lines = [];
  const requestedKgByProduct = new Map();

  for (const { productId, weight, quantity } of merged.values()) {
    const product = productById.get(productId);
    if (!product) {
      throw new CheckoutError('A product in your cart is no longer available.');
    }
    if (enforceAvailability && product.isArchived) {
      throw new CheckoutError(`'${product.name}' is no longer available.`);
    }

    const pack = packsFor(product)[weight];
    if (!pack) {
      throw new CheckoutError(`'${product.name}' is not sold in ${weight} packs. Please remove it from your cart and add it again.`);
    }
    const kg = pack.kg * quantity;
    requestedKgByProduct.set(productId, (requestedKgByProduct.get(productId) || 0) + kg);

    lines.push({
      product,
      productId,
      weight,
      quantity,
      kg,
      unitPrice: getUnitPrice(product.price, weight, product),
    });
  }

  if (enforceAvailability) {
    for (const [productId, kg] of requestedKgByProduct) {
      const product = productById.get(productId);
      // 1e-9: 9 boxes of 0.18 kg must fit in 1.62 kg despite floating point
      if (product.stock < kg - 1e-9) {
        if (isBox(product)) {
          const left = boxesIn(product.stock, boxWeight(product));
          throw new CheckoutError(left > 0
            ? `Only ${boxesText(left)} of ${product.name} left. Please reduce the quantity.`
            : `${product.name} is out of stock. Please remove it from your cart.`);
        }
        throw new CheckoutError(
          `Insufficient stock for ${product.name}. Only ${Math.max(0, product.stock).toFixed(2)} kg available, but you requested ${kg.toFixed(2)} kg.`
        );
      }
    }
  }

  // The boxes are filled from the same stock as the spices sold on their own, so a cart with several
  // kinds of boxes, or boxes and their spices, must leave enough for everything in it
  const boxLines = lines.filter((line) => isBoxWeight(line.weight));
  if (enforceAvailability && boxLines.length > 0) {
    for (const spice of await boxSpices(prisma)) {
      const forBoxes = boxLines.reduce((sum, line) => sum + (line.quantity * gramsInBox(line.weight, spice.slug)) / 1000, 0);
      if (forBoxes > 0 && spice.stock < (requestedKgByProduct.get(spice.id) || 0) + forBoxes - 1e-9) {
        throw new CheckoutError(`There is not enough ${spice.name} left for everything in this cart, as the Spice Boxes are filled with it too. Please reduce the quantity.`);
      }
    }
  }

  // Coupon: looked up server-side only
  let appliedCoupon = null;
  const code = typeof couponCode === 'string' ? couponCode.trim().toUpperCase() : '';
  if (code) {
    if (!Object.prototype.hasOwnProperty.call(COUPONS, code)) {
      throw new CheckoutError('Invalid coupon code.');
    }
    appliedCoupon = { code, discount: COUPONS[code].discount, firstOrderOnly: Boolean(COUPONS[code].firstOrderOnly) };
  }

  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  // Checked at checkout only: an order that has been paid for is recorded as priced then
  const minSubtotal = appliedCoupon ? COUPONS[appliedCoupon.code].minSubtotal : 0;
  if (enforceAvailability && minSubtotal && subtotal < minSubtotal) {
    throw new CheckoutError(`${appliedCoupon.code} is for orders of ₹${minSubtotal} or more. Add ₹${Math.ceil(minSubtotal - subtotal)} more to use it.`);
  }
  const discount = appliedCoupon ? Math.min(appliedCoupon.discount, subtotal) : 0;
  // Shipping depends on the delivery PIN code: added with withShipping once it is known
  const shipping = 0;
  const total = Math.round(Math.max(0, subtotal - discount) + shipping);

  return {
    lines: lines.map((l) => ({ ...l, unitPrice: round2(l.unitPrice) })),
    subtotal,
    discount,
    shipping,
    total,
    couponCode: appliedCoupon ? appliedCoupon.code : '',
    couponFirstOrderOnly: appliedCoupon ? appliedCoupon.firstOrderOnly : false,
    // Binds the paid Razorpay order to this exact cart (see confirm-razorpay-order)
    cartHash: hashCart(lines, appliedCoupon ? appliedCoupon.code : ''),
  };
}

export function hashCart(lines, couponCode) {
  const canonical = [...lines]
    .sort((a, b) => a.productId - b.productId || a.weight.localeCompare(b.weight))
    .map((l) => `${l.productId}:${l.weight}:${l.quantity}`)
    .join('|');
  return crypto.createHash('sha256').update(`${canonical}#${couponCode || ''}`).digest('hex');
}
