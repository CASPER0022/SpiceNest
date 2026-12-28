// ==========================================
// DELHIVERY: expected transit time between our pickup PIN code and the customer's
// Settings (backend/.env locally, Render's Environment in production):
//   DELHIVERY_API_TOKEN   API token from Delhivery One (Settings > API setup). Without it, nothing is asked.
//   DELHIVERY_ORIGIN_PIN  PIN code parcels are picked up from (default 685606, our address)
//   DELHIVERY_MODE        S = Surface (default), E = Express
//   DELHIVERY_STAGING     "true" to use Delhivery's test server
// The "Expected TAT" service must be turned on for the Delhivery account; until it answers, the
// checkout uses our own region estimate (frontend/src/utils/deliveryEstimate.js).
// ==========================================
import '../config.js'; // loads .env before the settings below are read
import { packsFor } from './pricing.js';

const TOKEN = (process.env.DELHIVERY_API_TOKEN || '').trim();
const ORIGIN_PIN = (process.env.DELHIVERY_ORIGIN_PIN || '685606').trim();
const MODE = String(process.env.DELHIVERY_MODE || 'S').trim().toUpperCase() === 'E' ? 'E' : 'S';
const BASE_URL = process.env.DELHIVERY_STAGING === 'true' ? 'https://staging-express.delhivery.com' : 'https://track.delhivery.com';

export const delhiveryConfigured = () => Boolean(TOKEN);

// Today's date in India, "2026-12-08"
const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// Answers are kept for the day (per PIN code), so each PIN is asked about at most once a day
const CACHE_MAX = 5000;
const cache = new Map(); // `${day}:${pin}` -> number of days, or null (no answer)

// Days in transit from a "2026-12-12" / ISO date (counted from today in India)
function daysUntil(dateText) {
  const date = new Date(dateText);
  if (Number.isNaN(date.getTime())) return null;
  const target = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const days = Math.round((Date.parse(target) - Date.parse(todayInIndia())) / 86400000);
  return days >= 1 ? days : null;
}

// Pulls the transit time out of Delhivery's answer: a number of days ("tat"), or a delivery date
export function transitDaysFrom(body) {
  const data = body && typeof body.data === 'object' && body.data !== null ? body.data : body;
  if (!data || typeof data !== 'object') return null;
  for (const key of ['tat', 'expected_tat', 'transit_days']) {
    const days = Number(data[key]);
    if (Number.isFinite(days) && days > 0) return Math.ceil(days);
  }
  for (const key of ['expected_delivery_date', 'estimated_date', 'edd']) {
    if (data[key]) {
      const days = daysUntil(data[key]);
      if (days) return days;
    }
  }
  return null;
}

// Days Delhivery expects a parcel picked up today to take to `pin`; null when it can't say (not set
// up, PIN not served, service down). Never throws.
export async function delhiveryTransitDays(pin) {
  if (!TOKEN) return null;
  const day = todayInIndia();
  const key = `${day}:${pin}`;
  if (cache.has(key)) return cache.get(key);

  let days = null;
  try {
    const url = new URL('/api/dc/expected_tat', BASE_URL);
    url.search = new URLSearchParams({
      origin_pin: ORIGIN_PIN,
      destination_pin: pin,
      mot: MODE,
      pdt: 'B2C',
      expected_pickup_date: `${day} 12:00`
    }).toString();
    const response = await fetch(url, {
      headers: { Authorization: `Token ${TOKEN}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`status ${response.status} ${JSON.stringify(body)?.slice(0, 200)}`);
    days = transitDaysFrom(body);
    if (!days) console.warn(`Delhivery expected TAT for ${pin}: no transit time in`, JSON.stringify(body)?.slice(0, 300));
  } catch (error) {
    console.warn(`Delhivery expected TAT failed for ${pin}:`, error.message);
    return null; // not kept: a passing failure shouldn't stick for the day
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, days);
  return days;
}

// Town or city Delhivery delivers a PIN code to (e.g. 685508 -> "Kattappana"), for the address form;
// null when it doesn't know the PIN or can't be reached. Never throws.
const cityCache = new Map(); // pin -> city or null
export async function delhiveryCity(pin) {
  if (!TOKEN) return null;
  if (cityCache.has(pin)) return cityCache.get(pin);
  try {
    const url = new URL('/c/api/pin-codes/json/', BASE_URL);
    url.search = new URLSearchParams({ filter_codes: pin }).toString();
    const response = await fetch(url, {
      headers: { Authorization: `Token ${TOKEN}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(4000)
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const place = (await response.json())?.delivery_codes?.[0]?.postal_code;
    let city = String(place?.city || '').trim();
    // "KATTAPPANA" -> "Kattappana" (names already in mixed case are kept as they are)
    if (city && city === city.toUpperCase()) city = city.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    city = city || null;
    if (cityCache.size >= CACHE_MAX) cityCache.delete(cityCache.keys().next().value);
    cityCache.set(pin, city);
    return city;
  } catch (error) {
    console.warn(`Delhivery PIN code lookup failed for ${pin}:`, error.message);
    return null;
  }
}

// ==========================================
// SHIP AN ORDER WITH DELHIVERY (from the dashboard's "Ship via Delhivery"): the shipment is created
// in Delhivery One, which generates the AWB and charges the wallet straight away.
//   DELHIVERY_PICKUP_NAME      pickup location's name exactly as in Delhivery One (default "IDUKKI ORIGINS B2C")
//   DELHIVERY_PACKAGING_GRAMS  box and wrapping added to the spice weight (default 100)
// ==========================================
const PICKUP_NAME = (process.env.DELHIVERY_PICKUP_NAME || 'IDUKKI ORIGINS B2C').trim();
const PACKAGING_GRAMS = Math.max(0, Number(process.env.DELHIVERY_PACKAGING_GRAMS ?? 100) || 0);

export const delhiveryOrdersEnabled = () => Boolean(TOKEN && PICKUP_NAME);

// Delhivery charges the higher of the actual weight and the volumetric weight (L x B x H cm / 5000 kg,
// i.e. 1 g for every 5 cm³)
export const volumetricGrams = ([length, breadth, height]) => Math.round((length * breadth * height) / 5);

// "250g" -> 250, "1kg" -> 1000
const packGrams = (weight) => {
  const match = String(weight || '').trim().toLowerCase().match(/^([\d.]+)\s*(kg|g)$/);
  if (!match) return 100;
  return Math.round(Number(match[1]) * (match[2] === 'kg' ? 1000 : 1));
};

const oneLine = (text) => String(text || '').replace(/\s+/g, ' ').trim();
// Delhivery rejects some characters in addresses (&, #, %, ;, \ and quotes)
const clean = (text) => oneLine(text).replace(/[&#%;\\"']/g, ' ').replace(/\s+/g, ' ').trim();

// Parcel weight of an order in grams: the products plus the packing. Packing is the usual
// PACKAGING_GRAMS, or more when a pack needs heavier packing (honey jar: 150 g in all, see
// PRODUCT_PACKS in pricing.js); the heaviest one counts once for the whole parcel.
const packingGrams = (item) => (item.product ? packsFor(item.product)[item.weight]?.packagingGrams : 0) || 0;
// The parcel split into its contents and its packing: { contents, packing } in grams
export const parcelParts = (order) => {
  const items = order.items || [];
  const contents = items.reduce((sum, item) => sum + packGrams(item.weight) * (item.quantity || 1), 0);
  return { contents, packing: Math.max(PACKAGING_GRAMS, ...items.map(packingGrams)) };
};
export const orderGrams = (order) => {
  const { contents, packing } = parcelParts(order);
  return contents + packing;
};

// A box (length, breadth, height in whole cm, about 1.5 : 1.2 : 1) as large as possible while its
// volumetric weight stays at or below `grams`, so Delhivery charges the actual weight
export function boxForGrams(grams) {
  const volume = Math.max(1, grams) * 5; // cm³ allowed
  const height = Math.max(1, Math.floor(Math.cbrt(volume / 1.8)));
  const breadth = Math.max(1, Math.floor(height * 1.2));
  const length = Math.max(1, Math.floor(volume / (breadth * height)));
  return [length, breadth, height];
}

// Whether Delhivery delivers prepaid parcels to `pin`: true, false (not on its list of PIN codes, or
// prepaid not offered there; such parcels go by India Post), or null when Delhivery can't be asked.
// Answers are kept for the day. Never throws.
const servesCache = new Map(); // `${day}:${pin}` -> true / false
export async function delhiveryServes(pin) {
  if (!TOKEN) return null;
  const key = `${todayInIndia()}:${pin}`;
  if (servesCache.has(key)) return servesCache.get(key);
  try {
    const url = new URL('/c/api/pin-codes/json/', BASE_URL);
    url.search = new URLSearchParams({ filter_codes: pin }).toString();
    const response = await fetch(url, { headers: { Authorization: `Token ${TOKEN}`, Accept: 'application/json' }, signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const place = (await response.json())?.delivery_codes?.[0]?.postal_code;
    const serves = Boolean(place) && String(place.pre_paid || '').toUpperCase() === 'Y';
    if (servesCache.size >= CACHE_MAX) servesCache.delete(servesCache.keys().next().value);
    servesCache.set(key, serves);
    return serves;
  } catch (error) {
    console.warn(`Delhivery service check failed for ${pin}:`, error.message);
    return null;
  }
}

// Delhivery's price for a prepaid parcel to `pin`: { total (incl. GST), gross, zone, chargedGrams }
// or null. mode: 'S' (Surface) or 'E' (Express). Never throws.
export async function delhiveryPrice({ pin, grams, mode = 'S' }) {
  if (!TOKEN) return null;
  try {
    const url = new URL('/api/kinko/v1/invoice/charges/.json', BASE_URL);
    url.search = new URLSearchParams({ md: mode === 'E' ? 'E' : 'S', ss: 'Delivered', d_pin: pin, o_pin: ORIGIN_PIN, cgm: String(Math.max(1, Math.round(grams))), pt: 'Pre-paid' }).toString();
    const response = await fetch(url, { headers: { Authorization: `Token ${TOKEN}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const body = await response.json();
    const row = Array.isArray(body) ? body[0] : body;
    const total = Number(row?.total_amount);
    if (!Number.isFinite(total)) return null;
    return { total, gross: Number(row.gross_amount) || null, zone: row.zone || null, chargedGrams: Number(row.charged_weight) || null };
  } catch (error) {
    console.warn(`Delhivery price for ${pin} failed:`, error.message);
    return null;
  }
}

// The shipment Delhivery is sent for an order (order: with items; address: parsed address object).
// parcel: { grams, box: [l, b, h], mode: 'S' | 'E' } as chosen in the dashboard
export function delhiveryShipment(order, address, { seller, invoiceNumber, hsnFor, parcel = {} } = {}) {
  const items = order.items || [];
  const grams = Math.round(parcel.grams || orderGrams(order));
  const box = parcel.box || boxForGrams(grams);
  const mode = parcel.mode === 'E' ? 'E' : parcel.mode === 'S' ? 'S' : MODE;
  const landmark = oneLine(address.landmark);
  const landmarkText = landmark && !/^(near|behind|opp(osite)?|beside|next to|in front of|close to|after|before)\b/i.test(landmark) ? `Near ${landmark}` : landmark;
  const shipment = {
    name: clean(address.fullName) || 'Customer',
    add: clean([address.houseNo, address.area, landmarkText].filter(Boolean).join(', ')),
    pin: String(address.pincode || '').trim(),
    city: clean(address.city),
    state: clean(address.state),
    country: 'India',
    phone: String(address.mobileNumber || '').replace(/\D/g, '').slice(-10),
    order: String(order.id),
    payment_mode: 'Prepaid',
    total_amount: String(Math.round(order.totalAmount)),
    cod_amount: '0',
    products_desc: clean(items.map((item) => `${item.productName || item.product?.name || 'Spice'} ${item.weight} x ${item.quantity}`).join(', ')).slice(0, 250),
    hsn_code: [...new Set(items.map((item) => hsnFor?.(item.productName || item.product?.name)).filter(Boolean))].join(','),
    quantity: String(items.reduce((sum, item) => sum + (item.quantity || 1), 0)),
    weight: String(grams),
    order_date: new Date(order.createdAt).toISOString(),
    shipping_mode: mode === 'E' ? 'Express' : 'Surface',
    address_type: 'home'
  };
  if (invoiceNumber) shipment.seller_inv = invoiceNumber;
  if (seller) {
    shipment.seller_name = clean(seller.name);
    shipment.seller_add = clean(seller.address);
    if (seller.gstin) shipment.seller_gst_tin = seller.gstin;
  }
  [shipment.shipment_length, shipment.shipment_width, shipment.shipment_height] = box.map((cm) => String(Math.round(cm)));
  return shipment;
}

// Sends one shipment. Returns { ok: true, waybill } or { ok: false, error } (Delhivery's reason). Never throws.
export async function createDelhiveryShipment(shipment) {
  if (!delhiveryOrdersEnabled()) return { ok: false, error: 'Delhivery is not set up (DELHIVERY_API_TOKEN).' };
  try {
    const response = await fetch(new URL('/api/cmu/create.json', BASE_URL), {
      method: 'POST',
      headers: { Authorization: `Token ${TOKEN}`, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ format: 'json', data: JSON.stringify({ shipments: [shipment], pickup_location: { name: PICKUP_NAME } }) }).toString(),
      signal: AbortSignal.timeout(15000)
    });
    const text = await response.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    const pkg = body?.packages?.[0];
    if (response.ok && pkg?.waybill && String(pkg.status).toLowerCase() === 'success') {
      return { ok: true, waybill: String(pkg.waybill) };
    }
    const reason = [pkg?.remarks, body?.rmk].flat().filter(Boolean).map(String).join(' ') || `status ${response.status}: ${text.slice(0, 200)}`;
    return { ok: false, error: oneLine(reason).slice(0, 300) };
  } catch (error) {
    return { ok: false, error: `Could not reach Delhivery (${error.message}).` };
  }
}

// ==========================================
// LIVE TRACKING: where a Delhivery parcel is, for the customer's Track Order and My Orders pages.
// Delhivery is asked at most once every 30 minutes per AWB (5 minutes after a failed lookup).
// ==========================================
const TRACKING_FRESH_MS = 30 * 60 * 1000;
const TRACKING_RETRY_MS = 5 * 60 * 1000;
const trackingCache = new Map(); // awb -> { at, ttl, value }

// Delhivery's times are India time without a time zone: "2026-12-08T20:37:06.191"
function indiaTime(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return null;
  const date = new Date(`${text.slice(0, 19)}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Delhivery's facility names as a place: "Iddukki_Karimpan_D (Kerala)" -> "Iddukki Karimpan, Kerala"
export function placeName(raw) {
  const match = String(raw || '').trim().match(/^(.*?)\s*(?:\(([^)]*)\))?$/);
  const parts = (match?.[1] || '').split('_').map((part) => part.trim()).filter(Boolean);
  // Trailing facility codes such as D, DC, HB, GW
  while (parts.length > 1 && /^[A-Z]{1,4}$/.test(parts[parts.length - 1])) parts.pop();
  return [parts.join(' '), (match?.[2] || '').trim()].filter(Boolean).join(', ');
}

// Delhivery's own wording for some steps, said for customers
const STEP_TEXT = {
  'manifest uploaded': 'Shipment details received by Delhivery'
};
const stepText = (instructions, scan) => {
  const text = String(instructions || scan || '').trim();
  return STEP_TEXT[text.toLowerCase()] || text;
};

// Where the parcel is, in a few states the website shows:
//   awaiting-pickup, in-transit, out-for-delivery, delivered, returning, returned
// comingBack: the parcel's last journey was back to the shop (see cameBack). Returns are checked
// before "delivered", because a parcel handed back to the shop can carry the DL (delivered) type too:
// it must never mark the order Delivered or email the customer that it arrived.
export function trackingState(status, statusType, comingBack = false) {
  const text = String(status || '').trim().toLowerCase();
  const type = String(statusType || '').trim().toUpperCase();
  const handedOver = type === 'DL' || text === 'delivered';
  if (comingBack || type === 'RT' || /^(rto|return)/.test(text)) {
    return handedOver || text === 'returned' || /^rto[\s-]*delivered/.test(text)
      ? { state: 'returned', label: 'Returned to Idukki Origins' }
      : { state: 'returning', label: 'Returning to Idukki Origins' };
  }
  if (handedOver) return { state: 'delivered', label: 'Delivered' };
  if (text === 'dispatched') return { state: 'out-for-delivery', label: 'Out for delivery' };
  if (['manifested', 'not picked', 'pending pickup', 'open'].includes(text)) return { state: 'awaiting-pickup', label: 'Packed, waiting for Delhivery to collect' };
  return { state: 'in-transit', label: 'In transit' };
}

// Whether the parcel is on its way back, or came back, to the shop: Delhivery says so, or its last
// moving scan was a return one (RT)
function cameBack(shipment, scans) {
  if (shipment.ReverseInTransit === true) return true;
  const moves = scans
    .map((scan) => ({ type: String(scan.ScanType || '').toUpperCase(), time: indiaTime(scan.StatusDateTime || scan.ScanDateTime) }))
    .filter(({ type, time }) => time && (type === 'UD' || type === 'RT'))
    .sort((a, b) => a.time.localeCompare(b.time));
  return moves[moves.length - 1]?.type === 'RT';
}

// Why a delivery failed, said to the customer: "The courier tried to deliver it, but <this>."
const FAILED_REASONS = [
  { kind: 'refused', pattern: /refus|reject|cancel/i, text: 'was told the parcel was not wanted' },
  { kind: 'address', pattern: /address|pin ?code|landmark|shifted|location/i, text: 'could not find the address' },
  { kind: 'unavailable', pattern: /unavailable|not available|closed|not reachable|unreachable|no response|not respond/i, text: 'could not reach you' }
];

// A failed delivery that still needs the customer (NDR, "non-delivery report"), or null once the
// parcel is out for delivery again, delivered or on its way back. Delhivery marks a failed attempt
// with an EOD- code on an undelivered (UD) scan, and ST-108 when it will not try again by itself.
//   { attempts, reason (Delhivery's words), kind, customerText, at, final }
export function failedDelivery(scans, state) {
  if (state !== 'in-transit') return null;
  let attempts = 0;
  let last = null;
  let final = false;
  const inOrder = scans
    .map((scan) => ({ scan, time: indiaTime(scan.StatusDateTime || scan.ScanDateTime) }))
    .filter(({ time }) => time)
    .sort((a, b) => a.time.localeCompare(b.time));
  for (const { scan, time } of inOrder) {
    const code = String(scan.StatusCode || '').toUpperCase();
    if (code.startsWith('EOD-') && String(scan.ScanType || '').toUpperCase() === 'UD') {
      attempts += 1;
      last = { reason: String(scan.Instructions || '').trim(), at: time };
      final = false;
    } else if (code === 'ST-108' && last) {
      final = true;
    }
  }
  if (!last) return null;
  const { kind, text } = FAILED_REASONS.find(({ pattern }) => pattern.test(last.reason)) || { kind: 'other', text: 'could not hand it over' };
  return { attempts, ...last, kind, customerText: text, final };
}

// Delhivery's tracking answer for one shipment, as the website shows it, or null
export function readTracking(body) {
  const shipment = body?.ShipmentData?.[0]?.Shipment;
  if (!shipment?.Status) return null;
  const scans = (Array.isArray(shipment.Scans) ? shipment.Scans : []).map((entry) => entry?.ScanDetail).filter(Boolean);
  const { state, label } = trackingState(shipment.Status.Status, shipment.Status.StatusType, cameBack(shipment, scans));
  const events = scans
    .map((scan) => ({
      text: stepText(scan.Instructions, scan.Scan),
      place: placeName(scan.ScannedLocation),
      time: indiaTime(scan.StatusDateTime || scan.ScanDateTime)
    }))
    .filter((event) => event.text && event.time)
    .sort((a, b) => b.time.localeCompare(a.time)); // newest first
  const time = indiaTime(shipment.Status.StatusDateTime);
  return {
    state,
    label,
    detail: stepText(shipment.Status.Instructions, shipment.Status.Status),
    place: placeName(shipment.Status.StatusLocation),
    time,
    // Not for returns: it is the date the customer was to get the parcel
    expectedDelivery: ['delivered', 'returning', 'returned'].includes(state) ? null : indiaTime(shipment.ExpectedDeliveryDate || shipment.PromisedDeliveryDate),
    deliveredAt: state === 'delivered' ? (indiaTime(shipment.DeliveryDate) || time) : null,
    failedDelivery: failedDelivery(scans, state),
    events
  };
}

// Live tracking of a Delhivery AWB (see readTracking), or null when Delhivery can't say. Never throws.
export async function delhiveryTracking(awb) {
  const waybill = String(awb || '').trim();
  if (!TOKEN || !/^\d{6,20}$/.test(waybill)) return null;
  const cached = trackingCache.get(waybill);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.value;

  let value = null;
  try {
    const url = new URL('/api/v1/packages/json/', BASE_URL);
    url.search = new URLSearchParams({ waybill }).toString();
    const response = await fetch(url, { headers: { Authorization: `Token ${TOKEN}`, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    value = readTracking(await response.json());
  } catch (error) {
    console.warn(`Delhivery tracking for ${waybill} failed:`, error.message);
  }
  trackingCache.set(waybill, { at: Date.now(), ttl: value ? TRACKING_FRESH_MS : TRACKING_RETRY_MS, value });
  if (trackingCache.size > 2000) trackingCache.delete(trackingCache.keys().next().value);
  return value;
}
