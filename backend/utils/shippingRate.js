// ==========================================
// SHIPPING CHARGE: what the customer pays for shipping is Delhivery's own price for the parcel
// (Surface, prepaid, GST included), rounded up to the next rupee. The parcel weight is the packs
// plus their packing (orderGrams in delhivery.js: 100 g, or 150 g for honey), and the box is chosen
// so Delhivery charges that actual weight (boxForGrams).
//
// When Delhivery can't price the customer's own PIN code, the price for a nearby PIN code in the
// same state is used: first the main PIN code of the same district (first 3 digits + "001"), then
// the state's main city. When none of those can be priced, the Mumbai price is used: asked from
// Delhivery, or, when Delhivery is not answering at all, taken from MUMBAI_PRICES below. So the
// checkout always has a charge for a valid PIN code.
//
// Delhivery's prices are by zone and cover PIN codes it doesn't deliver to (Lakshadweep, much of
// Ladakh and the islands). For those the charge is the same, and the order is marked to go by
// India Post (courier: 'india-post'), which the checkout and the dashboard show.
// ==========================================
import { delhiveryPrice, delhiveryServes, parcelParts } from './delhivery.js';
import { matchState } from './tax.js';

// A main city PIN code for each state and union territory (names as in tax.js STATE_CODES)
const STATE_PINS = {
  'Andhra Pradesh': ['520001', '530001'], 'Arunachal Pradesh': ['791111'], 'Assam': ['781001'],
  'Bihar': ['800001'], 'Chhattisgarh': ['492001'], 'Goa': ['403001'], 'Gujarat': ['380001'],
  'Haryana': ['122001'], 'Himachal Pradesh': ['171001'], 'Jharkhand': ['834001'], 'Karnataka': ['560001'],
  'Kerala': ['682001'], 'Madhya Pradesh': ['462001'], 'Maharashtra': ['400001'], 'Manipur': ['795001'],
  'Meghalaya': ['793001'], 'Mizoram': ['796001'], 'Nagaland': ['797001'], 'Odisha': ['751001'],
  'Punjab': ['141001'], 'Rajasthan': ['302001'], 'Sikkim': ['737101'], 'Tamil Nadu': ['600001'],
  'Telangana': ['500001'], 'Tripura': ['799001'], 'Uttar Pradesh': ['226001'], 'Uttarakhand': ['248001'],
  'West Bengal': ['700001'], 'Andaman and Nicobar Islands': ['744101'], 'Chandigarh': ['160017'],
  'Dadra and Nagar Haveli and Daman and Diu': ['396230'], 'Delhi': ['110001'],
  'Jammu and Kashmir': ['180001', '190001'], 'Ladakh': ['194101'], 'Lakshadweep': ['682555'],
  'Puducherry': ['605001']
};

const PIN_REGEX = /^[1-9][0-9]{5}$/;
const MUMBAI_PIN = '400001';

// Delhivery's Mumbai prices on 11 December 2026 (Surface, prepaid, GST included, rounded up), as
// [parcel weight up to (g), price (₹)]: only used when Delhivery is not answering. Copied as quoted
// (4-5 kg really is cheaper than 3-4 kg). Update them if Delhivery's prices change much.
const MUMBAI_PRICES = [
  [500, 69], [1000, 132], [1500, 192], [2000, 212], [3000, 264], [4000, 311],
  [5000, 274], [6000, 335], [7000, 377], [8000, 420], [9000, 463], [10000, 472]
];
// Above 10 kg: ₹45 more for each further kilogram
const storedMumbaiPrice = (grams) => {
  const row = MUMBAI_PRICES.find(([upTo]) => grams <= upTo);
  return row ? row[1] : 472 + Math.ceil((grams - 10000) / 1000) * 45;
};

// Prices are kept for the day, so a PIN code and weight is asked about at most once a day
const CACHE_MAX = 5000;
const cache = new Map(); // `${day}:${pin}:${grams}` -> price object, or null (no price)
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

async function priceFor(pin, grams) {
  const key = `${today()}:${pin}:${grams}`;
  if (cache.has(key)) return cache.get(key);
  const price = await delhiveryPrice({ pin, grams, mode: 'S' });
  // A failed answer is not kept, so the next customer asks again (Delhivery may be back)
  if (price) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, price);
  }
  return price;
}

// Delhivery prices a parcel by weight step: every 500 g up to 2 kg, then every 1 kg (checked on
// 12 December 2026 for Mumbai, Kerala and Assam). The price is the same for any weight up to the top
// of the parcel's step: 600 g costs the same as 1 kg, 2.2 kg the same as 3 kg.
export const stepTopGrams = (grams) => (grams <= 2000 ? Math.ceil(grams / 500) * 500 : Math.ceil(grams / 1000) * 1000);

// ₹43.47 -> ₹44 (the paise are rounded first, so ₹43.00000001 stays ₹43)
const roundUpToRupee = (amount) => Math.ceil(Math.round(amount * 100) / 100);

/**
 * The shipping charge for cart lines ({ weight, quantity, product }) sent to `pin` in `state`:
 *   { charge, grams, pin: the PIN code priced, nearby: true when that is not the customer's own,
 *     stored: true when Delhivery didn't answer and the stored Mumbai price was used,
 *     courier: 'delhivery', or 'india-post' when Delhivery doesn't deliver to the PIN code,
 *     contents, packing: the parcel weight split into packs and packing (g),
 *     stepTop: the weight (g) up to which the parcel costs the same }
 * or null for an invalid PIN code or an empty cart. Never throws.
 */
export async function shippingQuote({ pin, state, lines }) {
  const target = String(pin || '').trim();
  if (!PIN_REGEX.test(target) || !lines?.length) return null;
  const { contents, packing } = parcelParts({ items: lines.map((line) => ({ weight: line.weight, quantity: line.quantity, product: line.product })) });
  const grams = contents + packing;

  // Asked together: the price, and whether Delhivery delivers there at all (unknown counts as yes)
  const [own, serves] = await Promise.all([priceFor(target, grams), delhiveryServes(target)]);
  const courier = serves === false ? 'india-post' : 'delhivery';
  const quote = await priceQuote(target, state, grams, own);
  return { ...quote, courier, contents, packing, stepTop: stepTopGrams(grams) };
}

async function priceQuote(target, state, grams, own) {
  if (own) return { charge: roundUpToRupee(own.total), grams, pin: target, nearby: false };

  // Nearby PIN codes in the same state, asked together; the first in this order that has a price wins
  const nearby = [...new Set([`${target.slice(0, 3)}001`, ...(STATE_PINS[matchState(state)] || [])])].filter((p) => p !== target);
  const prices = await Promise.all(nearby.map((p) => priceFor(p, grams)));
  const index = prices.findIndex(Boolean);
  if (index !== -1) return { charge: roundUpToRupee(prices[index].total), grams, pin: nearby[index], nearby: true };

  // Nothing nearby: the Mumbai price, from Delhivery or (Delhivery not answering) the stored one
  const mumbai = target === MUMBAI_PIN ? null : await priceFor(MUMBAI_PIN, grams);
  if (mumbai) {
    console.warn(`No Delhivery shipping price for ${target} (${state || 'no state'}), ${grams} g: charged the Mumbai price`);
    return { charge: roundUpToRupee(mumbai.total), grams, pin: MUMBAI_PIN, nearby: true };
  }
  console.warn(`Delhivery not answering for ${target}, ${grams} g: charged the stored Mumbai price`);
  return { charge: storedMumbaiPrice(grams), grams, pin: MUMBAI_PIN, nearby: true, stored: true };
}

// For listings (Google / Facebook feeds): the price of one pack sent to most of India (Mumbai; the
// same price as Bengaluru, Delhi and other big cities). Kerala costs less, and the
// North-East, Jammu and Kashmir, Ladakh and the islands cost more.
export async function listingShippingFor(grams) {
  const price = await priceFor(MUMBAI_PIN, grams);
  return price ? roundUpToRupee(price.total) : storedMumbaiPrice(grams);
}
