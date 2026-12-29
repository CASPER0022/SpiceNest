import express from 'express';
import Stripe from 'stripe';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import pkg from '@prisma/client';
import prisma from '../db.js';
import { sendOrderConfirmation, sendNewOrderAlert, sendCustomAdminMessage, sendShippingUpdate, sendOrderProcessing, sendOrderDelivered, sendDeliveryFailed, sendOrderClosed } from '../utils/emailService.js';
import { plainPersonName } from '../utils/personName.js';
import { CARRIERS, DEFAULT_CARRIER, carrierFor, trackingInfo } from '../utils/carriers.js';
import { invalidateProducts } from '../utils/cache.js';
import { normalizeIndianMobile } from '../utils/phone.js';
import { renderInvoicePdf, renderInvoicesPdf, invoiceFileName, invoiceData, invoiceNumber, hsnFor, SELLER } from '../utils/invoice.js';
import { orderAmounts, matchState } from '../utils/tax.js';
import { buildOrdersExcel } from '../utils/ordersReport.js';
import { renderShippingLabelPdf, renderShippingLabelsPdf, labelFileName } from '../utils/shippingLabel.js';
import { renderPackingSlipPdf, packingSlipFileName } from '../utils/packingSlip.js';
import { verifyToken, optionalAuth, getRequestUser, claimGuestOrders } from './auth.js';
import { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, STRIPE_SECRET_KEY, FRONTEND_URL, RAZORPAY_WEBHOOK_SECRET, STRIPE_WEBHOOK_SECRET } from '../config.js';
import { readMetaBrowser, isLocalSite, metaInitiateCheckout, metaPurchase } from '../utils/metaCapi.js';
import { delhiveryTransitDays, delhiveryCity, delhiveryOrdersEnabled, delhiveryShipment, createDelhiveryShipment, delhiveryPrice, orderGrams, boxForGrams, volumetricGrams, delhiveryTracking } from '../utils/delhivery.js';
import { isBoxWeight, boxesIn, boxesText, boxSpicesText } from '../utils/spiceBox.js';
import { takeStock, reservedKg, stockTakenByItem, moveItemsStock } from '../utils/orderStock.js';
import { priceCart, withShipping, storedShipping, CheckoutError, PACK_KG, COUPONS, FREE_SHIPPING_THRESHOLD, SHIPPING_CHARGE, getUnitPrice } from '../utils/pricing.js';
import { shippingQuote } from '../utils/shippingRate.js';
import { reviewUrl } from '../utils/reviewLink.js';

const { Prisma } = pkg;
const router = express.Router();

// ==========================================
// HELPERS
// ==========================================
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TRACKING_TOKEN_REGEX = /^[a-f0-9]{48}$/;
// How long stock is held for an unpaid checkout. The Razorpay modal closes itself after 25 minutes
// (Cart.jsx); Stripe's minimum session lifetime is 30 minutes.
const RAZORPAY_RESERVATION_MS = 30 * 60 * 1000;
const STRIPE_SESSION_MS = 31 * 60 * 1000;

// Allowed shipping address fields and their maximum lengths. Anything else is dropped.
const ADDRESS_FIELDS = {
  fullName: 100,
  mobileNumber: 20,
  email: 254,
  pincode: 10,
  houseNo: 200,
  area: 200,
  landmark: 200,
  city: 100,
  state: 100
};
const REQUIRED_ADDRESS_FIELDS = ['fullName', 'mobileNumber', 'email', 'pincode', 'houseNo', 'area', 'city', 'state'];

// The real client IP. Express derives req.ip from X-Forwarded-For using the "trust proxy"
// setting, so clients cannot inject arbitrary values.
function getClientIp(req) {
  const ip = req.ip || req.socket.remoteAddress || '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

// Validates the client's address and returns a clean object containing only known fields.
// emailOptional: orders an admin enters by hand (WhatsApp) may have no email
function sanitizeAddress(raw, clientIp, { emailOptional = false } = {}) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new CheckoutError('Invalid shipping address.');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CheckoutError('Invalid shipping address.');
  }

  const clean = {};
  for (const [field, maxLength] of Object.entries(ADDRESS_FIELDS)) {
    const value = parsed[field];
    if (value === undefined || value === null) {
      clean[field] = '';
      continue;
    }
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new CheckoutError('Invalid shipping address.');
    }
    const text = String(value).trim();
    if (text.length > maxLength) {
      throw new CheckoutError(`Shipping address field "${field}" is too long.`);
    }
    clean[field] = text;
  }

  if (REQUIRED_ADDRESS_FIELDS.some((field) => !clean[field] && !(field === 'email' && emailOptional))) {
    throw new CheckoutError('Please complete all required shipping address fields.');
  }
  if ((clean.email || !emailOptional) && !EMAIL_REGEX.test(clean.email)) {
    throw new CheckoutError('Please enter a valid email address.');
  }
  // Couriers need a reachable Indian mobile number: stored as exactly 10 digits
  clean.mobileNumber = normalizeIndianMobile(clean.mobileNumber);
  if (!clean.mobileNumber) {
    throw new CheckoutError('Please enter a valid 10-digit mobile number.');
  }

  clean.email = clean.email.toLowerCase();
  clean.clientIp = clientIp;
  return clean;
}

// Stored with the order (inside its address JSON, like clientIp and browser) for the orders report:
// the coupon used and where the visitor came from ({ source, medium, campaign } from the browser,
// see frontend/src/utils/visitSource.js). Never shown to customers.
const SOURCE_TEXT = /^[\p{L}\p{N} ._\-+/:|()&,'@#%]{0,100}$/u;
function addReportDetails(address, rawSource, priced) {
  address.coupon = priced.couponCode || '';
  const source = {};
  for (const field of ['source', 'medium', 'campaign']) {
    const value = String(rawSource?.[field] ?? '').trim().slice(0, 100);
    source[field] = SOURCE_TEXT.test(value) ? value : '';
  }
  address.source = source;
}

// Hidden details kept when an admin edits the delivery address (the form only has the visible fields)
const HIDDEN_ADDRESS_FIELDS = ['clientIp', 'browser', 'coupon', 'source', 'shipping', 'payment'];

function parseAddress(address) {
  try {
    const parsed = typeof address === 'string' ? JSON.parse(address) : address;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

const SHIPPING_UNAVAILABLE = (pin) => `We couldn't work out the shipping charge to PIN code ${pin} just now. Please try again in a few minutes, or message us on WhatsApp and we'll help you order.`;

// Adds Delhivery's shipping charge for this address (utils/shippingRate.js) to a priced cart, and
// keeps it with the checkout (address JSON: shipping), so the order records what was charged
async function addShipping(cleanAddress, priced) {
  const quote = await shippingQuote({ pin: cleanAddress.pincode, state: cleanAddress.state, lines: priced.lines });
  if (!quote) throw new CheckoutError(SHIPPING_UNAVAILABLE(cleanAddress.pincode));
  // carrier: the courier planned at checkout ('india-post' where Delhivery doesn't deliver)
  cleanAddress.shipping = { charge: quote.charge, grams: quote.grams, carrier: quote.courier, mode: 'S', pricedPin: quote.pin, ...(quote.stored && { stored: true }) };
  return withShipping(priced, quote.charge);
}

const round3 = (n) => Math.round(n * 1000) / 1000;
const TX_OPTIONS = { maxWait: 10000, timeout: 20000 };

// Adds entries to an order's history (OrderEvent). Always called AFTER the change itself has
// succeeded, and never throws: a missing history line must not fail an order or a status change.
// events: [{ orderId, type, message, actor? }]
async function logOrderEvents(events) {
  const data = events.filter(Boolean).map(({ orderId, type, message, actor = null }) => ({ orderId, type, message, actor }));
  if (data.length === 0) return;
  try {
    await prisma.orderEvent.createMany({ data });
  } catch (err) {
    console.error('Could not write order history:', err.message);
  }
}
// Stock amounts in the order history: kg, or boxes for the Spice Boxes
const spicesNote = (kg, weight) => (isBoxWeight(weight) ? `, with its spices (${boxSpicesText(boxesIn(kg, weight), weight)})` : '');
const kgText = (kg, weight) => (isBoxWeight(weight) ? boxesText(boxesIn(kg, weight)) : `${round3(Number(kg) || 0)} kg`);
const lineKey = (productId, weight) => `${productId}:${weight}`;

/**
 * Remembers who is paying, where it ships and what is in the cart, keyed by the payment
 * provider's order/session ID (confirmation reads everything from here, never from the client),
 * and RESERVES the stock until reservedUntil. Throws CheckoutError if an item sold out.
 */
async function reserveCheckout({ id, provider, req, address, priced, reservedUntil }) {
  await prisma.$transaction(async (tx) => {
    const { snapshots, shortfall } = await takeStock(tx, priced.lines, { mustFit: true });
    if (shortfall) {
      throw new CheckoutError('Sorry, an item in your cart just sold out. Please review your cart and try again.');
    }

    await tx.pendingCheckout.create({
      data: {
        id,
        provider,
        userId: req.user ? req.user.id : null,
        address: JSON.stringify(address),
        items: priced.lines.map((line) => ({ id: line.productId, weight: line.weight, quantity: line.quantity })),
        couponCode: priced.couponCode,
        reserved: true,
        reservation: snapshots,
        reservedUntil
      }
    });
  }, TX_OPTIONS);
  // Unpaid checkouts are kept until an admin deletes them (Abandoned Checkout in the dashboard).
  // What was saved while the address was being typed is part of this checkout now.
  const { eventId } = readMetaBrowser(req.body?.meta, req);
  if (eventId) {
    await prisma.pendingCheckout.deleteMany({ where: { id: typedCheckoutId(eventId), provider: TYPED } })
      .catch((err) => console.error('Typed checkout not removed:', err.message));
  }
}

// Customers who typed their details but never pressed pay (POST /typed-checkout). Kept in the same
// table as the unpaid checkouts, with their own provider, and deleted by themselves after 90 days
// (as the Privacy Policy says).
const TYPED = 'typed';
const TYPED_KEPT_MS = 90 * 24 * 60 * 60 * 1000;
const TYPED_SHOWN_AFTER_MS = 30 * 60 * 1000; // they may still be ordering; the same wait as an unpaid checkout
const typedCheckoutId = (eventId) => `typed_${eventId}`;

async function deleteOldTypedCheckouts() {
  const { count } = await prisma.pendingCheckout.deleteMany({
    where: { provider: TYPED, createdAt: { lt: new Date(Date.now() - TYPED_KEPT_MS) } }
  });
  if (count > 0) console.log(`Deleted ${count} typed checkout(s) older than 90 days`);
}

// The address as typed so far: known fields only, cut to length; a phone number, email or PIN code
// that isn't complete is left out
function typedAddress(raw) {
  const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const clean = {};
  for (const [field, maxLength] of Object.entries(ADDRESS_FIELDS)) {
    const value = given[field];
    clean[field] = typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, maxLength) : '';
  }
  clean.mobileNumber = normalizeIndianMobile(clean.mobileNumber) || '';
  clean.email = EMAIL_REGEX.test(clean.email) ? clean.email.toLowerCase() : '';
  if (!PINCODE_REGEX.test(clean.pincode)) clean.pincode = '';
  return clean;
}

// Returns the stock of every unpaid checkout whose reservation has expired. Each release locks the
// PendingCheckout row first (the same order recordPaidOrder uses), so a checkout can never be
// both paid from its reservation and released.
async function releaseExpiredReservations() {
  const expired = await prisma.pendingCheckout.findMany({
    where: { reserved: true, reservedUntil: { lt: new Date() } },
    select: { id: true },
    take: 100
  });

  for (const { id } of expired) {
    try {
      await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw`SELECT "reserved", "reservation" FROM "PendingCheckout" WHERE "id" = ${id} FOR UPDATE`;
        if (rows.length === 0 || !rows[0].reserved) return; // paid or released in the meantime

        const kgByProduct = reservedKg(rows[0].reservation); // a SpiceBox gives its spices back too
        for (const productId of [...kgByProduct.keys()].sort((a, b) => a - b)) {
          await tx.product.updateMany({ where: { id: productId }, data: { stock: { increment: kgByProduct.get(productId) } } });
        }
        await tx.pendingCheckout.update({ where: { id }, data: { reserved: false } });
      }, TX_OPTIONS);
      console.log(`Released expired stock reservation for checkout ${id}`);
    } catch (err) {
      console.error(`Failed to release stock reservation for checkout ${id}:`, err);
    }
  }
}

let reservationSweeper = null;
export function startReservationSweeper(intervalMs = 60 * 1000) {
  if (reservationSweeper) return;
  const run = () => releaseExpiredReservations().catch((err) => console.error('Reservation sweep failed:', err));
  run();
  reservationSweeper = setInterval(run, intervalMs);
  reservationSweeper.unref();
  const tidy = () => deleteOldTypedCheckouts().catch((err) => console.error('Typed checkout clean-up failed:', err.message));
  tidy();
  setInterval(tidy, 60 * 60 * 1000).unref();
}

// Farmer names are used by the confirmation email ("Grown by ...")
const ORDER_INCLUDE = { items: { include: { product: { include: { farmer: { select: { name: true } } } } } } };

/**
 * Records a paid order in ONE transaction. Normally the stock was reserved at checkout and is
 * simply kept. If the reservation had expired and been released (or there is none, e.g. a legacy
 * payment), stock is deducted now under row locks. If it ran out while the customer was paying,
 * the order is still recorded (they have paid) but marked "On Hold" for an admin to refund or
 * restock, and stock is floored at 0 instead of going negative.
 */
async function recordPaidOrder({ lines, userId, address, totalAmount, paymentFields, pendingCheckoutId }) {
  return prisma.$transaction(async (tx) => {
    let reservation = null;
    if (pendingCheckoutId) {
      const rows = await tx.$queryRaw`SELECT "reserved", "reservation" FROM "PendingCheckout" WHERE "id" = ${pendingCheckoutId} FOR UPDATE`;
      if (rows.length > 0 && rows[0].reserved) reservation = rows[0].reservation;
    }

    let snapshots;
    let oversold = false;
    if (reservation) {
      snapshots = reservation; // stock was already deducted when the checkout started
    } else {
      const result = await takeStock(tx, lines);
      snapshots = result.snapshots;
      oversold = result.shortfall;
    }
    const snapshotByLine = new Map(snapshots.map((snap) => [lineKey(snap.productId, snap.weight), snap]));

    const orderItemsData = lines.map((line) => {
      const snap = snapshotByLine.get(lineKey(line.productId, line.weight));
      return {
        productId: line.productId,
        productName: line.product.name,
        productImage: line.product.images && line.product.images.length > 0 ? line.product.images[0] : '',
        quantity: line.quantity,
        price: line.unitPrice,
        weight: line.weight,
        initialStock: snap ? snap.initialStock : null,
        finalStock: snap ? snap.finalStock : null
      };
    });

    if (oversold) {
      console.warn(`Order oversold stock (payment ${JSON.stringify(paymentFields)}); recording it as On Hold.`);
    }

    const order = await tx.order.create({
      data: {
        userId,
        totalAmount,
        address,
        status: oversold ? 'On Hold' : 'PAID',
        trackingToken: crypto.randomBytes(24).toString('hex'),
        ...paymentFields,
        items: { create: orderItemsData }
      },
      include: ORDER_INCLUDE
    });

    if (pendingCheckoutId) {
      await tx.pendingCheckout.deleteMany({ where: { id: pendingCheckoutId } });
    }
    return order;
  }, TX_OPTIONS);
}

const isUniqueViolation = (err) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

// Sends the confirmation email in the background. Logged-in buyers get it at their account email
// (verified). Guests get it at the unverified checkout email they typed, so their version contains
// NO buyer-supplied text (no name, no address): only our product names, amounts and the tracking
// link. That way nobody can use checkout to send their own words from our address.
// Where order emails go: the account email for logged-in buyers, the checkout email for guests
async function orderRecipient(order) {
  if (order.userId) {
    const user = await prisma.user.findUnique({ where: { id: order.userId }, select: { email: true } });
    return user?.email || null;
  }
  return parseAddress(order.address).email || null;
}

const SITE_URL = FRONTEND_URL.replace(/\/+$/, '');

// Tracking number and courier as customers see them: only once the order has shipped
const NOT_SHIPPED_STATUSES = ['PAID', 'Processing', 'Pending Payment'];
const customerTracking = (order) => NOT_SHIPPED_STATUSES.includes(order.status)
  ? { trackingNumber: null, carrier: null }
  : { trackingNumber: order.trackingNumber || null, carrier: trackingInfo(order) };

// ==========================================
// LIVE DELHIVERY TRACKING
// Shipped, delivered and returned Delhivery orders show where the parcel is (Delhivery's tracking,
// see delhiveryTracking), and their status follows it:
//   delivered to the customer -> Delivered, with the "your order has been delivered" email
//   on its way back to us     -> RTO In Transit  } no email, and the stock and the payment stay as
//   handed back to us         -> RTO Delivered   } they are until an admin sets Refunded / Cancelled
// ==========================================
const RETURN_STATUSES = ['RTO In Transit', 'RTO Delivered'];
const LIVE_TRACKING_STATUSES = ['Shipped', 'Delivered', ...RETURN_STATUSES];
// The parcel is still with Delhivery, so the status can still change by itself
const ON_THE_WAY_STATUSES = ['Shipped', 'RTO In Transit'];
// Tracking state -> the status it gives, which statuses it may replace, and the history's words
const DELHIVERY_STATUS_CHANGES = {
  delivered: { to: 'Delivered', from: ON_THE_WAY_STATUSES, says: 'the parcel delivered' },
  returning: { to: 'RTO In Transit', from: ['Shipped'], says: 'a return (RTO): the parcel is on its way back to the shop' },
  returned: { to: 'RTO Delivered', from: ON_THE_WAY_STATUSES, says: 'the returned parcel handed back to the shop' }
};
const DELHIVERY_ACTOR = 'Delhivery tracking';
const FAILED_DELIVERY_SENT = '"We could not deliver your order" email sent to'; // order history text

// { ...order fields } with liveTracking (or null) and the status after any automatic change
async function withLiveTracking(order) {
  if (order.shippingCarrier !== 'delhivery' || !order.trackingNumber || !LIVE_TRACKING_STATUSES.includes(order.status)) {
    return { liveTracking: null, status: order.status };
  }
  const tracking = await delhiveryTracking(order.trackingNumber);
  const change = DELHIVERY_STATUS_CHANGES[tracking?.state];
  const changed = change?.from.includes(order.status) && (await followDelhivery(order.id, tracking, change));
  return { liveTracking: tracking, status: changed ? change.to : order.status };
}

// Changes an order's status because Delhivery says so (see DELHIVERY_STATUS_CHANGES). Returns true
// when it changed it.
async function followDelhivery(orderId, tracking, { to, from, says }) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw`SELECT "status" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      if (!from.includes(rows[0]?.status)) return null; // changed meanwhile (e.g. already marked Delivered)
      return setOrderStatus(tx, orderId, to);
    }, TX_OPTIONS);
    if (!result) return false;
    const at = tracking.deliveredAt || (tracking.state === 'returned' && tracking.time);
    const when = at
      ? ` on ${new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
      : '';
    await logOrderEvents([
      { orderId, type: 'shipping', actor: DELHIVERY_ACTOR, message: `Delhivery reports ${says}${when}${tracking.place ? ` (${tracking.place})` : ''}.` },
      ...statusChangeEvents(orderId, result, DELHIVERY_ACTOR)
    ]);
    if (becameDelivered(result)) sendDeliveredInBackground(orderId, DELHIVERY_ACTOR);
    console.log(`📦 Order ${orderId} is now ${to} (Delhivery tracking)`);
    return true;
  } catch (error) {
    console.error(`Could not mark order ${orderId} ${to} from Delhivery tracking:`, error);
    return false;
  }
}

// Every 2 hours, checks the Delhivery orders still on the way, so their status changes even when
// nobody opens the tracking page
const DELIVERY_CHECK_MS = 2 * 60 * 60 * 1000;
async function checkDelhiveryDeliveries() {
  try {
    const orders = await prisma.order.findMany({
      where: { shippingCarrier: 'delhivery', status: { in: ON_THE_WAY_STATUSES }, trackingNumber: { not: null } },
      select: { id: true, status: true, shippingCarrier: true, trackingNumber: true },
      orderBy: { id: 'asc' },
      take: 200
    });
    for (const order of orders) await withLiveTracking(order); // one at a time, gently
  } catch (error) {
    console.error('Delhivery delivery check failed:', error);
  }
}
if (process.env.DELHIVERY_API_TOKEN && process.env.DELHIVERY_DELIVERY_CHECK !== 'false') {
  setTimeout(checkDelhiveryDeliveries, 2 * 60 * 1000).unref();
  setInterval(checkDelhiveryDeliveries, DELIVERY_CHECK_MS).unref();
}

// Everything that follows a newly recorded order: the confirmation email and the server-side
// Purchase event for Meta (deduplicated against the browser Pixel by its order_<id> event ID)
function onNewOrder(order) {
  sendConfirmationInBackground(order);
  sendShopAlert(order).catch((e) => console.error('New order alert failed:', e));
  metaPurchase(order, SITE_URL);
}

// Ships an order with Delhivery ("Ship via Delhivery" in the dashboard): creates the shipment in
// Delhivery One (Delhivery generates the AWB and charges the wallet), saves the AWB as the order's
// tracking number, marks the order Shipped and emails the customer the tracking number, as saving a
// tracking number does. parcel: { grams, box: [l, b, h], mode: 'S' | 'E' }.
// Returns { ok, waybill, order, emailed } or { ok: false, error } (Delhivery's reason).
async function shipWithDelhivery(orderId, actor, parcel) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
  if (!order) return { ok: false, error: 'Order not found.' };
  if (order.trackingNumber) {
    return { ok: false, error: `This order already has a tracking number (${carrierFor(order.shippingCarrier).name} ${order.trackingNumber}).` };
  }
  if (!['PAID', 'Processing'].includes(order.status)) {
    return { ok: false, error: `Only paid orders not yet shipped can be shipped (this one is ${order.status}).` };
  }
  const shipment = delhiveryShipment(order, parseAddress(order.address), { seller: SELLER, invoiceNumber: invoiceNumber(order), hsnFor, parcel });
  const result = await createDelhiveryShipment(shipment);
  if (!result.ok) {
    await logOrderEvents([{ orderId, type: 'shipping', actor, message: `Could not ship with Delhivery: ${result.error}` }]);
    return result;
  }

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { trackingNumber: result.waybill, shippingCarrier: 'delhivery', status: 'Shipped' },
    include: ORDER_INCLUDE
  });
  const events = [
    { orderId, type: 'shipping', actor, message: `Shipped with Delhivery ${parcel.mode === 'E' ? 'Express' : 'Surface'}: AWB ${result.waybill} (${shipment.weight} g, box ${shipment.shipment_length} x ${shipment.shipment_width} x ${shipment.shipment_height} cm).` },
    { orderId, type: 'status', actor, message: `Status changed from ${order.status} to Shipped.` }
  ];

  let emailed = false;
  const recipient = await orderRecipient(updated);
  if (recipient) {
    const address = parseAddress(updated.address);
    // Guests' typed names are only used when they are a plain personal name
    const name = updated.userId ? (address.fullName || '') : plainPersonName(address.fullName);
    const trackingUrl = updated.trackingToken ? `${FRONTEND_URL}/track-order?id=${updated.id}&token=${updated.trackingToken}` : '';
    const carrier = carrierFor('delhivery');
    emailed = await sendShippingUpdate(recipient, name, updated, result.waybill, trackingUrl, {
      name: carrier.name, numberLabel: carrier.numberLabel, url: carrier.trackingUrl(result.waybill), help: carrier.help
    });
    events.push({ orderId, type: 'email', actor, message: emailed ? 'Shipping update email with the tracking number sent to the customer.' : 'Shipping update email could not be sent.' });
  }
  await logOrderEvents(events);
  console.log(`🚚 Order ${orderId} shipped with Delhivery, AWB ${result.waybill}`);
  return { ok: true, waybill: result.waybill, order: updated, emailed };
}

// Emails the shop about a new order with the packing slip attached, and records it in the order
// history. If the slip cannot be built, the email still goes out without it.
async function sendShopAlert(order) {
  let slip = null;
  try {
    slip = { name: packingSlipFileName(order), content: await renderPackingSlipPdf(order) };
  } catch (err) {
    console.error(`Packing slip for order ${order.id} could not be created:`, err);
  }
  const email = await orderRecipient(order).catch(() => null);
  const sentTo = await sendNewOrderAlert(order, { email: email || '', slip, dashboardUrl: `${SITE_URL}/dashboard` });
  await logOrderEvents([{
    orderId: order.id,
    type: 'email',
    message: sentTo
      ? `New order alert sent to ${sentTo}${slip ? ' with the packing slip' : ''}.`
      : 'New order alert to the shop could not be sent.'
  }]);
}

function sendConfirmationInBackground(order) {
  sendConfirmationEmail(order).catch((e) => console.error('Background email task failed:', e));
}

// Sends the order confirmation email with the GST invoice attached, and records it in the order
// history. Used automatically for every new order, and by admins to send it again.
// order: with ORDER_INCLUDE. actor: the admin's email when sent by hand.
// Returns { sent, recipient } (recipient is null when the order has no email address).
async function sendConfirmationEmail(order, actor = null) {
  const recipient = await orderRecipient(order);
  if (!recipient) return { sent: false, recipient: null };

  const trackingUrl = `${FRONTEND_URL}/track-order?id=${order.id}&token=${order.trackingToken}`;
  const includeBuyerDetails = Boolean(order.userId);

  // GST invoice as a PDF attachment (same rule for buyer details as the email itself).
  // If it cannot be built, the confirmation still goes out without it.
  let invoice = null;
  try {
    invoice = { name: invoiceFileName(order), content: await renderInvoicePdf(order, { includeBuyerDetails }) };
  } catch (err) {
    console.error(`Invoice for order ${order.id} could not be created:`, err);
  }

  console.log(`📧 Sending confirmation for order ${order.id}${invoice ? ' with invoice' : ''}${actor ? ` (by ${actor})` : ''}`);
  const sent = await sendOrderConfirmation(recipient, order, trackingUrl, { includeBuyerDetails, invoice });
  await logOrderEvents([{
    orderId: order.id,
    type: 'email',
    actor,
    message: sent
      ? `Order confirmation email ${actor ? 'sent again' : 'sent'} to ${recipient}${invoice ? ' with the GST invoice' : ''}.`
      : `Order confirmation email to ${recipient} could not be sent.`
  }]);
  return { sent, recipient, withInvoice: Boolean(invoice) };
}

// "We are packing your order" email, sent automatically when an admin moves an order from PAID
// to Processing (single or bulk). Runs in the background, so the status change never waits on it,
// and records the result in the order history.
async function sendProcessingEmail(orderId, actor = null) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
  if (!order) return;
  const recipient = await orderRecipient(order);
  if (!recipient) return;
  const address = parseAddress(order.address);
  // Guests' typed names are only used when they are a plain personal name
  const name = order.userId ? (address.fullName || '') : plainPersonName(address.fullName);
  const trackingUrl = order.trackingToken ? `${FRONTEND_URL}/track-order?id=${order.id}&token=${order.trackingToken}` : '';
  const sent = await sendOrderProcessing(recipient, name, order, trackingUrl);
  await logOrderEvents([{
    orderId,
    type: 'email',
    actor,
    message: sent ? `"We are packing your order" email sent to ${recipient}.` : `"We are packing your order" email to ${recipient} could not be sent.`
  }]);
}
const startedProcessing = (result) => result && result.oldStatus === 'PAID' && result.order.status === 'Processing';
function sendProcessingInBackground(orderId, actor) {
  sendProcessingEmail(orderId, actor).catch((e) => console.error('Packing email task failed:', e));
}

// "Your order has been delivered" email, sent automatically when an admin marks an order Delivered
// (single or bulk). Runs in the background and records the result in the order history.
async function sendDeliveredEmail(orderId, actor = null) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
  if (!order) return;
  const recipient = await orderRecipient(order);
  if (!recipient) return;
  const address = parseAddress(order.address);
  // Guests' typed names are only used when they are a plain personal name
  const name = order.userId ? (address.fullName || '') : plainPersonName(address.fullName);
  const trackingUrl = order.trackingToken ? `${FRONTEND_URL}/track-order?id=${order.id}&token=${order.trackingToken}` : '';
  const sent = await sendOrderDelivered(recipient, name, order, { trackingUrl, reviewUrl: reviewUrl(order) });
  await logOrderEvents([{
    orderId,
    type: 'email',
    actor,
    message: sent ? `"Your order has been delivered" email sent to ${recipient}.` : `"Your order has been delivered" email to ${recipient} could not be sent.`
  }]);
}
const becameDelivered = (result) => result && result.oldStatus !== 'Delivered' && result.order.status === 'Delivered';
function sendDeliveredInBackground(orderId, actor) {
  sendDeliveredEmail(orderId, actor).catch((e) => console.error('Delivered email task failed:', e));
}

// "Your order has been cancelled" / "Your refund is on its way" email. Not automatic: sent only when
// the admin asks for it while setting Cancelled or Refunded, with the amount they typed. It moves no
// money: refunds are made in Razorpay. Records the result in the order history.
// opts: { amount: rupees or null, note }
async function sendClosedEmail(orderId, status, { amount, note }, actor = null) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
  if (!order) return;
  const recipient = await orderRecipient(order);
  if (!recipient) return;
  const address = parseAddress(order.address);
  // Guests' typed names are only used when they are a plain personal name
  const name = order.userId ? (address.fullName || '') : plainPersonName(address.fullName);
  const refunded = status === 'Refunded';
  const sent = await sendOrderClosed(recipient, name, order, { refunded, amount, note, paidBy: address.payment?.method || '' });
  const what = `"${refunded ? 'Your refund is on its way' : 'Your order has been cancelled'}" email${amount ? ` (refund of ₹${amount.toFixed(2)})` : ''}`;
  await logOrderEvents([{ orderId, type: 'email', actor, message: sent ? `${what} sent to ${recipient}.` : `${what} to ${recipient} could not be sent.` }]);
}
// Cancelling an order that was never paid, or is already refunded, is nothing to write about
const becameClosed = (result) => result && result.oldStatus !== result.order.status
  && (result.order.status === 'Refunded' || (result.order.status === 'Cancelled' && !['Refunded', 'Failed', 'Pending Payment'].includes(result.oldStatus)));
function sendClosedInBackground(orderId, status, opts, actor) {
  sendClosedEmail(orderId, status, opts, actor).catch((e) => console.error('Cancelled / refunded email task failed:', e));
}
// The dashboard's { emailCustomer, refundAmount, note } for that email: null when not asked for,
// { error } when the amount or the note is not usable.
function readClosedEmail({ emailCustomer, refundAmount, note }, status, total) {
  if (emailCustomer !== true || !['Cancelled', 'Refunded'].includes(status)) return null;
  const text = typeof note === 'string' ? note.replace(/\s+/g, ' ').trim() : '';
  if (text.length > 300) return { error: 'The note to the customer can have up to 300 letters.' };
  if (refundAmount === null || refundAmount === undefined || refundAmount === '') {
    return status === 'Refunded' ? { error: 'Enter the amount you refunded.' } : { amount: null, note: text };
  }
  const amount = Math.round(Number(refundAmount) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 1 || amount > total + 0.005) {
    return { error: `The refund must be between ₹1 and the ₹${total.toFixed(2)} the customer paid.` };
  }
  return { amount, note: text };
}

// First-order coupons (e.g. STARTER) are for customers who have never ordered before, guests
// included. An earlier order counts when it has the same account, email or mobile number (from the
// delivery details), unless it was never paid or was cancelled.
const NOT_AN_EARLIER_ORDER = ['Failed', 'Pending Payment', 'Cancelled'];

async function hasEarlierOrder(user, address) {
  const where = { status: { notIn: NOT_AN_EARLIER_ORDER } };
  if (user && (await prisma.order.count({ where: { ...where, userId: user.id } })) > 0) return true;

  const emails = new Set([address.email, user?.email].filter(Boolean).map((e) => String(e).trim().toLowerCase()));
  const phone = normalizeIndianMobile(address.mobileNumber);
  // Addresses are stored as JSON text: find candidates by text, then compare the parsed fields
  const textMatches = [...emails].map((email) => ({ address: { contains: email, mode: 'insensitive' } }));
  if (phone) textMatches.push({ address: { contains: phone } });
  if (textMatches.length === 0) return false;

  const candidates = await prisma.order.findMany({ where: { ...where, OR: textMatches }, select: { address: true } });
  return candidates.some((order) => {
    const earlier = parseAddress(order.address);
    return emails.has(String(earlier.email || '').trim().toLowerCase())
      || (phone && normalizeIndianMobile(earlier.mobileNumber) === phone);
  });
}

async function assertCouponAllowed(priced, user, address) {
  if (!priced.couponFirstOrderOnly) return;
  if (await hasEarlierOrder(user, address)) {
    throw new CheckoutError(`${priced.couponCode} is only for your first order, and we have an earlier order with this email or mobile number. Please remove the coupon to continue.`);
  }
}

// ==========================================
// PINCODE LOOKUP (public): fills in city and state on the address form
//   GET /pincode/685601 -> { city: 'Idukki', state: 'Kerala', places: ['Karippalangad', 'Kulamavu'] }
// Asks India Post's free pincode service (api.postalpincode.in) from the server, so the browser
// never contacts another site. The town or city is Delhivery's when it knows the PIN code (it gives
// the delivery town, e.g. Kattappana, where India Post gives the district, Idukki). Answers are kept in memory; unknown pincodes give 404.
// ==========================================
const PINCODE_REGEX = /^[1-9]\d{5}$/;
const PINCODE_CACHE_MAX = 2000;
const pincodeCache = new Map();

// "Bangalore Urban" -> "Bangalore"; Delhi's districts ("Central Delhi", "South West Delhi") -> "Delhi"
function cityFromDistrict(district, state) {
  if (state === 'Delhi') return 'Delhi';
  return String(district || '').replace(/\s+(Urban|Rural)$/i, '').trim();
}

router.get('/pincode/:pin', async (req, res) => {
  const pin = String(req.params.pin);
  if (!PINCODE_REGEX.test(pin)) {
    return res.status(400).json({ error: 'A PIN code has 6 digits.' });
  }
  if (pincodeCache.has(pin)) {
    const cached = pincodeCache.get(pin);
    return cached ? res.json(cached) : res.status(404).json({ error: 'PIN code not found.' });
  }

  try {
    const delhiveryCityLookup = delhiveryCity(pin); // asked at the same time
    const response = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const offices = (await response.json())?.[0]?.PostOffice;

    let result = null;
    if (Array.isArray(offices) && offices.length > 0) {
      // Leh and Kargil became Ladakh in 2019; India Post still lists them under Jammu and Kashmir
      const state = /^(leh|kargil)/i.test(offices[0].District || '') ? 'Ladakh' : (matchState(offices[0].State) || '');
      result = {
        city: (await delhiveryCityLookup) || cityFromDistrict(offices[0].District, state),
        state,
        places: [...new Set(offices.map((office) => String(office.Name || '').trim()).filter(Boolean))].slice(0, 20)
      };
    }
    if (pincodeCache.size >= PINCODE_CACHE_MAX) pincodeCache.delete(pincodeCache.keys().next().value);
    pincodeCache.set(pin, result);
    return result ? res.json(result) : res.status(404).json({ error: 'PIN code not found.' });
  } catch (error) {
    // Service down or slow: the customer just types city and state themselves
    console.warn(`Pincode lookup failed for ${pin}:`, error.message);
    return res.status(503).json({ error: 'Could not look up the PIN code.' });
  }
});

// ==========================================
// DELIVERY TIME (public): Delhivery's expected days in transit to a PIN code, for the estimated
// delivery date at checkout (the website adds our 2 working days of packing and dispatch)
//   GET /delivery-time/685501 -> { source: 'delhivery', transitDays: 3 }
//                             -> { source: null } when Delhivery can't say (the website then uses its own estimate)
// ==========================================
router.get('/delivery-time/:pin', async (req, res) => {
  const pin = String(req.params.pin);
  if (!PINCODE_REGEX.test(pin)) {
    return res.status(400).json({ error: 'A PIN code has 6 digits.' });
  }
  const transitDays = await delhiveryTransitDays(pin);
  res.set('Cache-Control', 'public, max-age=3600');
  return res.json(transitDays ? { source: 'delhivery', transitDays } : { source: null });
});

// ==========================================
// SHIPPING CHARGE (public): Delhivery's price for the cart's parcel to a PIN code, shown in the order
// summary before paying. The checkout routes work it out again themselves (addShipping).
//   POST /shipping-quote { items: [{ id, weight, quantity }], pincode, state }
//     -> { shipping: 132, grams: 600, nearby: false, courier: 'delhivery' | 'india-post',
//          contents: 500, packing: 100, stepTop: 1000 (same price up to this weight) }
//     -> 503 { error } when Delhivery can't give a price
// ==========================================
router.post('/shipping-quote', async (req, res) => {
  try {
    const pin = String(req.body?.pincode ?? '').trim();
    if (!PINCODE_REGEX.test(pin)) return res.status(400).json({ error: 'A PIN code has 6 digits.' });
    const priced = await priceCart(prisma, req.body.items, '', { enforceAvailability: false });
    const quote = await shippingQuote({ pin, state: String(req.body.state ?? '').slice(0, 100), lines: priced.lines });
    if (!quote) return res.status(503).json({ error: SHIPPING_UNAVAILABLE(pin) });
    return res.json({
      shipping: quote.charge, grams: quote.grams, nearby: quote.nearby, courier: quote.courier,
      contents: quote.contents, packing: quote.packing, stepTop: quote.stepTop
    });
  } catch (error) {
    if (error instanceof CheckoutError) return res.status(error.status).json({ error: error.message });
    console.error('Shipping quote error:', error);
    return res.status(500).json({ error: 'Could not work out the shipping charge.' });
  }
});

// ==========================================
// CHECKOUT STARTED (public): the customer has begun to fill in the address. Sends Meta the server's
// copy of the browser's InitiateCheckout (same event ID). Nothing is saved, and none of the address is
// sent here. Always 204: the page doesn't wait for it.
//   POST /checkout-started { items: [{ id, weight, quantity }], couponCode, meta: { eventId, fbp, fbc, url } }
// ==========================================
router.post('/checkout-started', optionalAuth, async (req, res) => {
  res.status(204).end();
  try {
    const { browser, eventId } = readMetaBrowser(req.body?.meta, req);
    if (!eventId || isLocalSite(req)) return;
    const priced = await priceCart(prisma, req.body.items, req.body.couponCode, { enforceAvailability: false });
    metaInitiateCheckout({ eventId, address: { clientIp: getClientIp(req), browser }, userId: req.user?.id, priced, siteUrl: SITE_URL });
  } catch (error) {
    if (!(error instanceof CheckoutError)) console.error('Checkout started event failed:', error.message);
  }
});

// ==========================================
// DETAILS TYPED, PAY NOT PRESSED (public): the cart page sends what the customer has typed once there
// is a full mobile number or an email address, and again as they go on; each checkout keeps one row,
// the latest. Shown under Abandoned Checkout as "Did not press pay". Always 204: the page doesn't
// wait for it. Nothing is reserved, and our own tests on a local site are not kept.
//   POST /typed-checkout { eventId, address: { ...fields }, items: [{ id, weight, quantity }], couponCode }
// ==========================================
router.post('/typed-checkout', optionalAuth, async (req, res) => {
  res.status(204).end();
  try {
    const { eventId } = readMetaBrowser(req.body, req);
    const address = typedAddress(req.body?.address);
    if (!eventId || isLocalSite(req) || !(address.mobileNumber || address.email)) return;
    const priced = await priceCart(prisma, req.body.items, req.body.couponCode, { enforceAvailability: false });
    const row = {
      userId: req.user ? req.user.id : null,
      address: JSON.stringify(address),
      items: priced.lines.map((line) => ({ id: line.productId, weight: line.weight, quantity: line.quantity })),
      couponCode: priced.couponCode,
      createdAt: new Date() // when they last typed
    };
    await prisma.pendingCheckout.upsert({
      where: { id: typedCheckoutId(eventId) },
      create: { id: typedCheckoutId(eventId), provider: TYPED, reserved: false, ...row },
      update: row
    });
  } catch (error) {
    if (!(error instanceof CheckoutError) && !isUniqueViolation(error)) console.error('Typed checkout not saved:', error.message);
  }
});

// ==========================================
// RAZORPAY CHECKOUT ROUTE
// ==========================================
router.post('/create-razorpay-order', optionalAuth, async (req, res) => {
  try {
    const { items, address, couponCode } = req.body;

    // The buyer comes from the session token (or is a guest), never from the request body
    const cleanAddress = sanitizeAddress(address, getClientIp(req));
    // Meta browser IDs (_fbp/_fbc cookies, user agent) are kept with the checkout for the Purchase event
    const { browser, eventId: metaEventId } = readMetaBrowser(req.body.meta, req);
    cleanAddress.browser = browser;

    // Price the cart entirely on the server (prices, stock and coupon from our DB/config, shipping
    // from Delhivery for this PIN code)
    const priced = await addShipping(cleanAddress, await priceCart(prisma, items, couponCode));
    await assertCouponAllowed(priced, req.user, cleanAddress);
    addReportDetails(cleanAddress, req.body.source, priced);

    const razorpay = new Razorpay({
      key_id: RAZORPAY_KEY_ID,
      key_secret: RAZORPAY_KEY_SECRET
    });

    const options = {
      amount: Math.round(priced.total * 100), // amount in paisa
      currency: 'INR',
      receipt: `receipt_order_${Date.now()}`,
      // Bind this payment order to the exact cart so it can't be confirmed with a different one
      notes: { cartHash: priced.cartHash, couponCode: priced.couponCode }
    };

    const order = await razorpay.orders.create(options);
    await reserveCheckout({
      id: order.id,
      provider: 'razorpay',
      req,
      address: cleanAddress,
      priced,
      reservedUntil: new Date(Date.now() + RAZORPAY_RESERVATION_MS)
    });
    if (!isLocalSite(req)) metaInitiateCheckout({ eventId: metaEventId, address: cleanAddress, userId: req.user?.id, priced, siteUrl: SITE_URL });

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: RAZORPAY_KEY_ID
    });
  } catch (error) {
    if (error instanceof CheckoutError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Razorpay order creation error:', error);
    res.status(500).json({ error: 'Failed to create Razorpay order.' });
  }
});

// ==========================================
// STRIPE CHECKOUT ROUTE
// ==========================================
router.post('/create-checkout-session', optionalAuth, async (req, res) => {
  try {
    const stripe = new Stripe(STRIPE_SECRET_KEY);
    const { items, address, couponCode } = req.body;

    const cleanAddress = sanitizeAddress(address, getClientIp(req));
    const { browser, eventId: metaEventId } = readMetaBrowser(req.body.meta, req);
    cleanAddress.browser = browser;
    const frontendUrl = FRONTEND_URL;

    // Price the cart entirely on the server (prices, stock and coupon from our DB/config, shipping
    // from Delhivery for this PIN code)
    const priced = await addShipping(cleanAddress, await priceCart(prisma, items, couponCode));
    await assertCouponAllowed(priced, req.user, cleanAddress);
    addReportDetails(cleanAddress, req.body.source, priced);

    // 1. Transform our server-priced cart lines into the format Stripe expects
    const lineItems = priced.lines.map((line) => {
      let imageUrl = line.product.images && line.product.images.length > 0 ? line.product.images[0] : null;
      if (imageUrl && imageUrl.startsWith('/')) {
        imageUrl = `${frontendUrl}${imageUrl}`;
      }

      return {
        price_data: {
          currency: 'inr',
          product_data: {
            name: `${line.product.name} (${line.weight})`,
            images: imageUrl ? [imageUrl] : [],
          },
          unit_amount: Math.round(line.unitPrice * 100),
        },
        quantity: line.quantity,
      };
    });

    // 2. Add the shipping charge (Delhivery's price for this PIN code)
    if (priced.shipping > 0) {
      lineItems.push({
        price_data: {
          currency: 'inr',
          product_data: {
            name: 'Shipping Charges',
            description: 'Delhivery shipping to your PIN code',
          },
          unit_amount: Math.round(priced.shipping * 100),
        },
        quantity: 1,
      });
    }

    // Apply the (server-validated) coupon as a one-time Stripe coupon
    const discounts = [];
    if (priced.discount > 0) {
      const stripeCoupon = await stripe.coupons.create({
        amount_off: Math.round(priced.discount * 100),
        currency: 'inr',
        duration: 'once',
        max_redemptions: 1,
      });
      discounts.push({ coupon: stripeCoupon.id });
    }

    // 3. Create a secure Checkout Session. The buyer, address and cart are stored server-side
    //    (PendingCheckout), not in client-influenced metadata.
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: lineItems,
      ...(discounts.length > 0 && { discounts }),
      mode: 'payment',
      // Include session_id in the success URL so we can verify it
      success_url: `${frontendUrl}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl}/cart`,
      metadata: { cartHash: priced.cartHash },
      // The session cannot be paid after this, so the reservation below safely outlives it
      expires_at: Math.floor((Date.now() + STRIPE_SESSION_MS) / 1000)
    });

    await reserveCheckout({
      id: session.id,
      provider: 'stripe',
      req,
      address: cleanAddress,
      priced,
      reservedUntil: new Date(Date.now() + STRIPE_SESSION_MS + 5 * 60 * 1000)
    });
    if (!isLocalSite(req)) metaInitiateCheckout({ eventId: metaEventId, address: cleanAddress, userId: req.user?.id, priced, siteUrl: SITE_URL });

    res.json({ url: session.url });
  } catch (error) {
    if (error instanceof CheckoutError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Stripe error:', error.message);
    res.status(500).json({ error: 'Failed to create Stripe checkout session.' });
  }
});

// ==========================================
// PAYMENT FINALIZATION (shared by the browser callbacks and the payment webhooks)
// ==========================================
const noCheckoutFound = (paymentId) =>
  new CheckoutError(`We could not find the checkout for this payment. Please contact support with your payment ID: ${paymentId}`);

/**
 * Records the order for a verified Razorpay payment, exactly once, whichever arrives first: the
 * browser callback or the webhook. Returns { order, alreadyRecorded }. Throws CheckoutError for
 * problems that retrying cannot fix.
 *
 * legacyCart ({ items, couponCode, address }) is only used for payments that started before
 * server-side checkout records existed (sent by the old page); such orders are always guest orders.
 */
async function finalizeRazorpayPayment({ razorpayOrderId, razorpayPaymentId, legacyCart = null, clientIp = '' }) {
  const existingOrder = await prisma.order.findUnique({ where: { razorpayOrderId }, include: ORDER_INCLUDE });
  if (existingOrder) return { order: existingOrder, alreadyRecorded: true };

  // Load what was recorded server-side when this payment order was created
  let pending = await prisma.pendingCheckout.findUnique({ where: { id: razorpayOrderId } });
  if (pending && pending.provider !== 'razorpay') throw noCheckoutFound(razorpayPaymentId);
  if (!pending) {
    if (!legacyCart) throw noCheckoutFound(razorpayPaymentId);
    pending = {
      id: null,
      userId: null,
      items: legacyCart.items,
      couponCode: legacyCart.couponCode,
      address: JSON.stringify(sanitizeAddress(legacyCart.address, clientIp))
    };
  }

  // The Razorpay order holds the amount actually charged and the hash of the cart priced at checkout
  const razorpay = new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET });
  const rzpOrder = await razorpay.orders.fetch(razorpayOrderId);

  // Re-price the stored cart. Availability is not enforced here: the customer has already paid.
  const priced = withShipping(
    await priceCart(prisma, pending.items, pending.couponCode, { enforceAvailability: false }),
    storedShipping(pending.address) ?? 0 // the shipping charged at checkout (none stored on older checkouts)
  );
  if (!rzpOrder.notes || rzpOrder.notes.cartHash !== priced.cartHash) {
    throw new CheckoutError(`Cart does not match the paid order. Please contact support with your payment ID: ${razorpayPaymentId}`);
  }
  if (Math.round(priced.total * 100) !== rzpOrder.amount) {
    // Prices changed between checkout and confirmation; the customer was charged rzpOrder.amount
    console.warn(`Amount mismatch for Razorpay order ${razorpayOrderId}: charged ${rzpOrder.amount}, repriced ${Math.round(priced.total * 100)}`);
  }

  try {
    const order = await recordPaidOrder({
      lines: priced.lines,
      userId: pending.userId,
      address: pending.address,
      totalAmount: rzpOrder.amount / 100, // what the customer actually paid
      paymentFields: { razorpayOrderId, razorpayPaymentId },
      pendingCheckoutId: pending.id
    });
    return { order, alreadyRecorded: false };
  } catch (err) {
    // A concurrent confirmation of the same payment won the race; its transaction recorded the order
    if (isUniqueViolation(err)) {
      const raced = await prisma.order.findUnique({ where: { razorpayOrderId }, include: ORDER_INCLUDE });
      if (raced) return { order: raced, alreadyRecorded: true };
    }
    throw err;
  }
}

/**
 * Records the order for a paid Stripe Checkout Session, exactly once. Pass the session object when
 * the caller already has it (the webhook); otherwise it is retrieved from Stripe.
 */
async function finalizeStripeSession(sessionId, session = null) {
  const existingOrder = await prisma.order.findUnique({ where: { stripeSessionId: sessionId }, include: ORDER_INCLUDE });
  if (existingOrder) return { order: existingOrder, alreadyRecorded: true };

  const checkoutSession = session || await new Stripe(STRIPE_SECRET_KEY).checkout.sessions.retrieve(sessionId);
  if (checkoutSession.payment_status !== 'paid') {
    throw new CheckoutError('Payment not completed');
  }

  const pending = await prisma.pendingCheckout.findUnique({ where: { id: sessionId } });
  if (!pending || pending.provider !== 'stripe') {
    throw new CheckoutError('We could not find the checkout for this payment. Please contact support.');
  }

  const priced = await priceCart(prisma, pending.items, pending.couponCode, { enforceAvailability: false });
  if (checkoutSession.metadata?.cartHash !== priced.cartHash) {
    throw new CheckoutError('Cart does not match the paid order. Please contact support.');
  }

  try {
    const order = await recordPaidOrder({
      lines: priced.lines,
      userId: pending.userId,
      address: pending.address,
      totalAmount: checkoutSession.amount_total / 100, // what the customer actually paid
      paymentFields: { stripeSessionId: sessionId },
      pendingCheckoutId: pending.id
    });
    return { order, alreadyRecorded: false };
  } catch (err) {
    if (isUniqueViolation(err)) {
      const raced = await prisma.order.findUnique({ where: { stripeSessionId: sessionId }, include: ORDER_INCLUDE });
      if (raced) return { order: raced, alreadyRecorded: true };
    }
    throw err;
  }
}

// Constant-time comparison of two hex/ASCII signatures
function signaturesMatch(given, expected) {
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ==========================================
// CONFIRM RAZORPAY ORDER ROUTE (browser callback after payment)
// ==========================================
router.post('/confirm-razorpay-order', async (req, res) => {
  // Only the payment proof is read from the client. The buyer, address and cart come from the
  // PendingCheckout saved when the Razorpay order was created.
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  if (typeof razorpay_order_id !== 'string' || typeof razorpay_payment_id !== 'string' || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing payment details.' });
  }

  try {
    // 1. Verify Razorpay Payment Signature
    const generated_signature = crypto
      .createHmac('sha256', RAZORPAY_KEY_SECRET)
      .update(razorpay_order_id + "|" + razorpay_payment_id)
      .digest('hex');
    if (!signaturesMatch(razorpay_signature, generated_signature)) {
      return res.status(400).json({ error: 'Signature verification failed. The transaction may have been tampered.' });
    }

    // 2. Record the order (or return it if the webhook already did)
    const hasLegacyCart = req.body.items !== undefined && req.body.address !== undefined;
    const { order, alreadyRecorded } = await finalizeRazorpayPayment({
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      legacyCart: hasLegacyCart ? { items: req.body.items, couponCode: req.body.couponCode, address: req.body.address } : null,
      clientIp: getClientIp(req)
    });

    // 3. Send response immediately, then the confirmation email in the background
    res.json({ success: true, order, ...(alreadyRecorded && { message: 'Order already recorded' }) });
    if (!alreadyRecorded) onNewOrder(order);
  } catch (error) {
    if (error instanceof CheckoutError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Razorpay confirmation error:', error);
    res.status(500).json({ error: 'Failed to confirm order. Please contact support with your payment ID: ' + razorpay_payment_id });
  }
});

// ==========================================
// CONFIRM ORDER ROUTE (Stripe success page)
// ==========================================
router.get('/confirm-order', async (req, res) => {
  const { session_id } = req.query;

  if (typeof session_id !== 'string' || !session_id || session_id.length > 255) {
    return res.status(400).json({ error: 'Session ID is required' });
  }

  try {
    const { order, alreadyRecorded } = await finalizeStripeSession(session_id);
    res.json({ success: true, order, ...(alreadyRecorded && { message: 'Order already recorded' }) });
    if (!alreadyRecorded) onNewOrder(order);
  } catch (error) {
    if (error instanceof CheckoutError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Order confirmation error:', error);
    res.status(500).json({ error: 'Failed to confirm order. Please contact support.' });
  }
});

// ==========================================
// PAYMENT WEBHOOKS
// Called by Razorpay / Stripe themselves, so orders are recorded even if the customer closes the
// tab before the success page loads. Signatures are verified over the raw request body.
// Permanent problems answer 200 (so the provider stops retrying) and are logged; unexpected
// errors answer 500 so the provider retries later.
// ==========================================
router.post('/razorpay-webhook', async (req, res) => {
  if (!RAZORPAY_WEBHOOK_SECRET) {
    return res.status(503).json({ error: 'Webhook not configured' });
  }
  const signature = req.header('X-Razorpay-Signature');
  if (!req.rawBody || typeof signature !== 'string') {
    return res.status(400).json({ error: 'Invalid webhook' });
  }
  const expected = crypto.createHmac('sha256', RAZORPAY_WEBHOOK_SECRET).update(req.rawBody).digest('hex');
  if (!signaturesMatch(signature, expected)) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  const { event, payload } = req.body || {};
  if (event !== 'payment.captured' && event !== 'order.paid') {
    return res.json({ received: true, ignored: event });
  }
  const payment = payload?.payment?.entity;
  const razorpayOrderId = payment?.order_id || payload?.order?.entity?.id;
  const razorpayPaymentId = payment?.id;
  if (typeof razorpayOrderId !== 'string' || typeof razorpayPaymentId !== 'string') {
    return res.json({ received: true, ignored: 'no order/payment id' });
  }

  try {
    const { order, alreadyRecorded } = await finalizeRazorpayPayment({ razorpayOrderId, razorpayPaymentId });
    if (!alreadyRecorded) {
      console.log(`Razorpay webhook recorded order ${order.id} (${razorpayOrderId})`);
      onNewOrder(order);
    }
    res.json({ received: true });
  } catch (error) {
    if (error instanceof CheckoutError) {
      console.warn(`Razorpay webhook for ${razorpayOrderId} not recorded: ${error.message}`);
      return res.json({ received: true, ignored: error.message });
    }
    console.error('Razorpay webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

router.post('/stripe-webhook', async (req, res) => {
  if (!STRIPE_WEBHOOK_SECRET) {
    return res.status(503).json({ error: 'Webhook not configured' });
  }

  let event;
  try {
    event = new Stripe(STRIPE_SECRET_KEY).webhooks.constructEvent(req.rawBody, req.header('Stripe-Signature'), STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') {
    return res.json({ received: true, ignored: event.type });
  }
  const session = event.data.object;
  if (session.payment_status !== 'paid') {
    return res.json({ received: true, ignored: 'not paid yet' });
  }

  try {
    const { order, alreadyRecorded } = await finalizeStripeSession(session.id, session);
    if (!alreadyRecorded) {
      console.log(`Stripe webhook recorded order ${order.id} (${session.id})`);
      onNewOrder(order);
    }
    res.json({ received: true });
  } catch (error) {
    if (error instanceof CheckoutError) {
      console.warn(`Stripe webhook for ${session.id} not recorded: ${error.message}`);
      return res.json({ received: true, ignored: error.message });
    }
    console.error('Stripe webhook error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// ==========================================
// GET USER'S ORDERS ROUTE
// ==========================================
router.get('/my-orders', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;

    // Orders this customer placed as a guest (logged out) with their verified email show here too
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailVerified: true } });
    if (user?.emailVerified) await claimGuestOrders(user);

    // ?summary=1 (Track Order's recent purchases): only what that list shows, and the order's email
    if (req.query.summary === '1') {
      const rows = await prisma.order.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, status: true, totalAmount: true, address: true }
      });
      return res.json(rows.map(({ address, ...row }) => ({ ...row, email: parseAddress(address).email || null })));
    }

    // Fetch all orders for this user, ordered by creation date (newest first)
    const orders = await prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          include: {
            product: true
          }
        }
      }
    });

    // Courier name and tracking link, same as the Track Order page, and where a Delhivery parcel
    // on its way or coming back is (delivered ones are only looked up on the Track Order page)
    res.json(await Promise.all(orders.map(async (order) => {
      const live = ['Shipped', ...RETURN_STATUSES].includes(order.status) ? await withLiveTracking(order) : { liveTracking: null, status: order.status };
      return { ...order, status: live.status, ...customerTracking({ ...order, status: live.status }), liveTracking: live.liveTracking };
    })));
  } catch (error) {
    console.error('Fetch orders error:', error);
    res.status(500).json({ error: 'Failed to fetch your orders' });
  }
});

// ==========================================
// GET ADMIN DASHBOARD DATA ROUTE
// ==========================================
router.get('/admin/dashboard', verifyToken, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!user || user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    // Fetch all orders in the entire system, ordered by creation date (newest first)
    const orders = await prisma.order.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            name: true,
            email: true
          }
        },
        items: {
          include: {
            product: true
          }
        },
        messages: {
          orderBy: {
            createdAt: 'desc'
          }
        }
      }
    });

    // reviewUrl: for the "delivered" WhatsApp message
    res.json(orders.map((order) => ({ ...order, reviewUrl: reviewUrl(order) })));
  } catch (error) {
    console.error('Fetch admin dashboard error:', error);
    res.status(500).json({ error: 'Failed to fetch admin dashboard data' });
  }
});

// ==========================================
// ABANDONED CHECKOUTS (ADMIN ONLY)
// Customers who entered their details and opened the payment window but never paid. A checkout
// counts as abandoned once its stock reservation has been released (the payment window is over).
// Customers who paid later are left out, and repeat attempts are merged into the latest one.
// Also those who typed their details but never pressed pay (pressedPay: false), unless they are in
// the list already for a checkout they did try to pay.
// ==========================================
export async function listAbandonedCheckouts() {
  const checkouts = await prisma.pendingCheckout.findMany({
    where: {
      reserved: false,
      OR: [{ provider: { not: TYPED } }, { createdAt: { lt: new Date(Date.now() - TYPED_SHOWN_AFTER_MS) } }]
    },
    orderBy: { createdAt: 'desc' },
    take: 1000
  });
  if (checkouts.length === 0) return [];

  // Latest paid order per customer (by email and by phone), to drop those who bought afterwards
  const oldest = checkouts[checkouts.length - 1].createdAt;
  const laterOrders = await prisma.order.findMany({
    where: { createdAt: { gte: oldest } },
    select: { createdAt: true, address: true, user: { select: { email: true } } }
  });
  const lastOrderAt = new Map();
  const remember = (key, date) => {
    if (key && (!lastOrderAt.has(key) || lastOrderAt.get(key) < date)) lastOrderAt.set(key, date);
  };
  for (const order of laterOrders) {
    const address = parseAddress(order.address);
    remember(`email:${String(order.user?.email || address.email || '').toLowerCase()}`, order.createdAt);
    remember(`phone:${String(address.mobileNumber || '').replace(/\D/g, '').slice(-10)}`, order.createdAt);
  }

  const productIds = new Set();
  for (const checkout of checkouts) {
    for (const item of Array.isArray(checkout.items) ? checkout.items : []) productIds.add(Number(item.id));
  }
  const products = await prisma.product.findMany({
    where: { id: { in: [...productIds].filter(Number.isInteger) } },
    select: { id: true, name: true, price: true, slug: true }
  });
  const productById = new Map(products.map((p) => [p.id, p]));

  const byCustomer = new Map();
  const byContact = new Map(); // the same rows by email and by phone: a typed checkout may have only one of them
  const paidFor = checkouts.filter((checkout) => checkout.provider !== TYPED);
  const typedOnly = checkouts.filter((checkout) => checkout.provider === TYPED);
  for (const checkout of [...paidFor, ...typedOnly]) {
    const pressedPay = checkout.provider !== TYPED;
    const address = parseAddress(checkout.address);
    const email = String(address.email || '').toLowerCase();
    const phone = String(address.mobileNumber || '').replace(/\D/g, '').slice(-10);
    const boughtLater = [`email:${email}`, `phone:${phone}`]
      .some((key) => lastOrderAt.has(key) && lastOrderAt.get(key) > checkout.createdAt);
    if (boughtLater) continue;

    const customerKey = email || phone || checkout.id;
    const contacts = [email && `email:${email}`, phone && `phone:${phone}`].filter(Boolean);
    const existing = pressedPay ? byCustomer.get(customerKey) : contacts.map((key) => byContact.get(key)).find(Boolean);
    if (existing) {
      if (pressedPay) existing.attempts += 1; // checkouts are newest first, so the first one seen is kept
      existing.checkoutIds.push(checkout.id);
      continue;
    }

    // Cart value at today's prices (the checkout record keeps the cart, not the amount)
    const items = (Array.isArray(checkout.items) ? checkout.items : []).map((item) => {
      const product = productById.get(Number(item.id));
      const unitPrice = product ? Math.round(getUnitPrice(product.price, item.weight, product)) : null;
      return {
        productId: Number(item.id),
        name: product?.name || 'Deleted product',
        slug: product?.slug || null,
        weight: item.weight,
        quantity: item.quantity,
        unitPrice
      };
    });
    const subtotal = items.reduce((sum, item) => sum + (item.unitPrice || 0) * item.quantity, 0);
    const coupon = COUPONS[checkout.couponCode];
    const discount = coupon ? Math.min(coupon.discount, subtotal) : 0;
    // The shipping quoted at checkout; older checkouts had the flat charge below the free-shipping amount
    // (none was worked out for a checkout that was only typed: its value is before delivery)
    const shipping = !pressedPay ? 0 : storedShipping(address) ?? (subtotal > 0 && subtotal < FREE_SHIPPING_THRESHOLD ? SHIPPING_CHARGE : 0);

    // eslint-disable-next-line no-unused-vars
    const { clientIp, browser, coupon: _coupon, source, shipping: _shipping, ...shippingAddress } = address;
    const row = {
      id: checkout.id,
      provider: checkout.provider,
      pressedPay,
      createdAt: checkout.createdAt,
      registered: Boolean(checkout.userId),
      address: shippingAddress,
      items,
      couponCode: checkout.couponCode,
      cartValue: Math.round(Math.max(0, subtotal - discount) + shipping),
      attempts: 1,
      checkoutIds: [checkout.id] // every merged attempt, so deleting the row removes them all
    };
    byCustomer.set(customerKey, row);
    for (const key of contacts) if (!byContact.has(key)) byContact.set(key, row);
  }

  return [...byCustomer.values()].sort((a, b) => b.createdAt - a.createdAt);
}

router.get('/admin/abandoned-checkouts', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    res.json(await listAbandonedCheckouts());
  } catch (error) {
    console.error('Fetch abandoned checkouts error:', error);
    res.status(500).json({ error: 'Failed to fetch abandoned checkouts' });
  }
});

// Deletes abandoned checkouts (all merged attempts of one customer). Only checkouts whose
// payment window is over are deleted, so a checkout that can still be paid is never touched.
router.post('/admin/abandoned-checkouts/delete', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (ids.length === 0 || ids.length > 1000 || !ids.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 255)) {
      return res.status(400).json({ error: 'Invalid checkout ids' });
    }

    const { count } = await prisma.pendingCheckout.deleteMany({
      where: { id: { in: ids }, reserved: false }
    });
    res.json({ deleted: count });
  } catch (error) {
    console.error('Delete abandoned checkouts error:', error);
    res.status(500).json({ error: 'Failed to delete abandoned checkouts' });
  }
});

// ==========================================
// ORDERS ENTERED BY HAND (ADMIN ONLY): orders taken on WhatsApp and already paid (UPI, bank
// transfer or cash). Priced exactly like the website (shop prices, Delhivery's charge for the PIN
// code, no coupons); stock is taken as for a website order. The customer's email is optional: with
// one they get the usual confirmation and invoice. The shop gets the new order alert either way.
//   POST /admin/orders/manual/quote  { items, pincode, state }  -> the price, before saving
//   POST /admin/orders/manual        { items, address, payment: { method, reference } }
// ==========================================
const MANUAL_PAYMENT_METHODS = { upi: 'UPI', bank: 'Bank transfer', cash: 'Cash' };
const manualPaymentText = (payment) => [MANUAL_PAYMENT_METHODS[payment?.method] || 'hand', payment?.reference && `(ref ${payment.reference})`].filter(Boolean).join(' ');
const MANUAL_REFERENCE = /^[\p{L}\p{N} ._\-/#:]{0,60}$/u;

// The order as the website would charge it: { priced (with shipping), lines for the form }
async function priceManualOrder(items, address) {
  const priced = await addShipping(address, await priceCart(prisma, items, ''));
  return {
    priced,
    view: {
      lines: priced.lines.map((line) => ({
        productId: line.productId, name: line.product.name, weight: line.weight, quantity: line.quantity,
        unitPrice: line.unitPrice, amount: Math.round(line.unitPrice * line.quantity * 100) / 100
      })),
      itemsTotal: Math.round(priced.subtotal * 100) / 100,
      shipping: priced.shipping,
      total: priced.total,
      courier: address.shipping?.carrier || null
    }
  };
}

router.post('/admin/orders/manual/quote', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdminUser(req, res))) return;
    const pincode = String(req.body?.pincode ?? '').trim();
    if (!PINCODE_REGEX.test(pincode)) return res.status(400).json({ error: 'A PIN code has 6 digits.' });
    const { view } = await priceManualOrder(req.body.items, { pincode, state: String(req.body.state ?? '').slice(0, 100) });
    res.json(view);
  } catch (error) {
    if (error instanceof CheckoutError) return res.status(error.status).json({ error: error.message });
    console.error('Manual order quote error:', error);
    res.status(500).json({ error: 'Could not work out the price' });
  }
});

router.post('/admin/orders/manual', verifyToken, async (req, res) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;
    const method = String(req.body?.payment?.method || '');
    const reference = String(req.body?.payment?.reference ?? '').trim();
    if (!MANUAL_PAYMENT_METHODS[method]) return res.status(400).json({ error: 'Choose how the customer paid.' });
    if (!MANUAL_REFERENCE.test(reference)) return res.status(400).json({ error: 'The payment reference can have up to 60 letters and numbers.' });

    const address = sanitizeAddress(req.body.address, '', { emailOptional: true });
    const { priced } = await priceManualOrder(req.body.items, address);
    addReportDetails(address, { source: 'manual', medium: 'manual' }, priced);
    address.payment = { method, ...(reference && { reference }), enteredBy: admin.email };

    const order = await recordPaidOrder({
      lines: priced.lines,
      userId: null, // joins the customer's account if they sign up with this email (claimGuestOrders)
      address: JSON.stringify(address),
      totalAmount: priced.total,
      paymentFields: {},
      pendingCheckoutId: null
    });
    await logOrderEvents([{ orderId: order.id, type: 'order', actor: admin.email, message: `Manual order entered by hand, paid by ${manualPaymentText(address.payment)}.` }]);
    // The confirmation email (only when there is an email) and the shop's alert; no Meta Purchase
    // event, as the customer did not buy on the website
    sendConfirmationInBackground(order);
    sendShopAlert(order).catch((e) => console.error('New order alert failed:', e));
    console.log(`📝 Order ${order.id} entered by hand by ${admin.email}`);

    const full = await prisma.order.findUnique({
      where: { id: order.id },
      include: { user: { select: { name: true, email: true } }, items: { include: { product: true } }, messages: { orderBy: { createdAt: 'desc' } } }
    });
    res.status(201).json(full);
  } catch (error) {
    if (error instanceof CheckoutError) return res.status(error.status).json({ error: error.message });
    console.error('Manual order error:', error);
    res.status(500).json({ error: 'Could not save the order' });
  }
});

// ==========================================
// SEND CUSTOM MESSAGE TO ORDER RECIPIENT
// ==========================================
router.post('/admin/orders/:id/send-message', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const { id } = req.params;
    const { message } = req.body;

    if (!message || message.trim() === '') {
      return res.status(400).json({ error: 'Message content is required' });
    }

    // Find the order
    const order = await prisma.order.findUnique({
      where: { id: parseInt(id, 10) },
      include: {
        user: true,
        // farmer name for the "Grown by" line in the email
        items: { include: { product: { include: { farmer: { select: { name: true } } } } } }
      }
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    // Parse the address to retrieve email
    let recipientEmail = null;
    let recipientName = null;
    try {
      const address = JSON.parse(order.address);
      recipientEmail = address.email;
      recipientName = address.fullName;
    } catch (e) {
      console.error('Error parsing order address:', e);
    }

    // Fallbacks
    if (!recipientEmail) {
      recipientEmail = order.user?.email;
    }
    if (!recipientName) {
      recipientName = order.user?.name || 'Valued Customer';
    }

    if (!recipientEmail) {
      return res.status(400).json({ error: 'No email address found for this order' });
    }

    console.log(`📧 Admin sending custom message to: ${recipientEmail}`);
    const success = await sendCustomAdminMessage(recipientEmail, recipientName, order, message);

    if (success) {
      // Save sent message to DB
      const createdMessage = await prisma.orderMessage.create({
        data: {
          orderId: order.id,
          message,
          sentBy: 'admin'
        }
      });
      res.json({ success: true, message: 'Message sent successfully', orderMessage: createdMessage });
    } else {
      res.status(500).json({ error: 'Failed to send message via Brevo' });
    }
  } catch (error) {
    console.error('Send custom admin message error:', error);
    res.status(500).json({ error: 'Failed to process message' });
  }
});

// ==========================================
// ORDER STATUS AND STOCK
// Every order takes its stock when it is paid. Moving it to Cancelled, Refunded or Failed puts
// that stock back; moving it back to any other status takes it out again. Moving between two
// of these (e.g. Cancelled -> Refunded) changes nothing, so stock is never returned twice.
// ==========================================
const ORDER_STATUSES = ['PAID', 'Processing', 'Shipped', 'Delivered', ...RETURN_STATUSES, 'On Hold', 'Cancelled', 'Pending Payment', 'Refunded', 'Failed'];
const STOCK_RELEASED_STATUSES = ['Cancelled', 'Refunded', 'Failed'];
const releasesStock = (status) => STOCK_RELEASED_STATUSES.includes(status);

// Changes one order's status inside a transaction, returning or taking its stock when needed.
// Locks the order row first, so two quick changes cannot both move the stock.
// Returns null if the order does not exist, else { order, stockChange: 'restored' | 'deducted' | null }.
async function setOrderStatus(tx, orderId, status) {
  const rows = await tx.$queryRaw`SELECT "status" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  if (rows.length === 0) return null;

  let stockChange = null;
  let stockMoves = []; // { name, weight, quantity, kg, after } for the order history
  let stockProductIds = []; // every product whose stock changed
  const restore = releasesStock(status);
  if (releasesStock(rows[0].status) !== restore) {
    const items = await tx.orderItem.findMany({ where: { orderId }, orderBy: { productId: 'asc' } });
    ({ moves: stockMoves, productIds: stockProductIds } = await moveItemsStock(tx, items, restore));
    stockChange = restore ? 'restored' : 'deducted';
  }

  const order = await tx.order.update({ where: { id: orderId }, data: { status } });
  return { order, stockChange, oldStatus: rows[0].status, stockMoves, stockProductIds };
}

// History lines for one status change made with setOrderStatus
function statusChangeEvents(orderId, result, actor) {
  if (!result || result.oldStatus === result.order.status) return [];
  const events = [{ orderId, type: 'status', actor, message: `Status changed from ${result.oldStatus} to ${result.order.status}.` }];
  for (const move of result.stockMoves) {
    const line = `${move.name} ${move.weight} × ${move.quantity}`;
    events.push(result.stockChange === 'restored'
      ? { orderId, type: 'stock', actor, message: `Stock returned: ${line}, +${kgText(move.kg, move.weight)}${spicesNote(move.kg, move.weight)} (stock is now ${kgText(move.after, move.weight)}).` }
      : { orderId, type: 'stock', actor, message: `Stock taken again: ${line}, −${kgText(move.kg, move.weight)}${spicesNote(move.kg, move.weight)} (stock is now ${kgText(move.after, move.weight)}).` });
  }
  return events;
}

// ==========================================
// UPDATE ORDER STATUS (ADMIN ONLY)
// ==========================================
router.put('/admin/orders/:id/status', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const { id } = req.params;
    const { status } = req.body;

    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid status value' });
    }

    const orderId = parseInt(id, 10);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }
    // Checked before the status changes, so a wrong amount changes nothing
    const before = await prisma.order.findUnique({ where: { id: orderId }, select: { totalAmount: true } });
    if (!before) return res.status(404).json({ error: 'Order not found' });
    const closedOptions = readClosedEmail(req.body, status, before.totalAmount);
    if (closedOptions?.error) return res.status(400).json({ error: closedOptions.error });
    const result = await prisma.$transaction((tx) => setOrderStatus(tx, orderId, status), TX_OPTIONS);
    if (!result) {
      return res.status(404).json({ error: 'Order not found' });
    }
    if (result.stockChange) {
      console.log(`Admin ${adminUser.email} set order #${orderId} to ${status} and ${result.stockChange} its stock`);
    }
    if (result.stockChange) invalidateProducts(result.stockProductIds);
    await logOrderEvents(statusChangeEvents(orderId, result, adminUser.email));
    const packingEmail = startedProcessing(result);
    if (packingEmail) sendProcessingInBackground(orderId, adminUser.email);
    const deliveredEmail = becameDelivered(result);
    if (deliveredEmail) sendDeliveredInBackground(orderId, adminUser.email);
    const closedEmail = Boolean(closedOptions) && becameClosed(result);
    if (closedEmail) sendClosedInBackground(orderId, status, closedOptions, adminUser.email);

    res.json({ success: true, order: result.order, stockChange: result.stockChange, packingEmail, deliveredEmail, closedEmail });
  } catch (error) {
    console.error('Update order status error:', error);
    res.status(500).json({ error: 'Failed to update order status' });
  }
});

// ==========================================
// DELETE ORDER (ADMIN ONLY), e.g. to clean up test orders.
// ?restoreStock=true puts the order's items back into stock. This never refunds the payment;
// refunds are issued from the Razorpay / Stripe dashboard.
// ==========================================
router.delete('/admin/orders/:id', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }
    const restoreStock = req.query.restoreStock === 'true';

    let restoredIds = [];
    const deleted = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id }, include: { items: true } });
      if (!order) return null;

      // A cancelled, refunded or failed order has already given its stock back
      if (restoreStock && !releasesStock(order.status)) {
        ({ productIds: restoredIds } = await moveItemsStock(tx, order.items, true));
      }

      await tx.orderItem.deleteMany({ where: { orderId: id } });
      await tx.order.delete({ where: { id } }); // order messages are deleted with it (cascade)
      return order;
    }, TX_OPTIONS);

    if (!deleted) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const restoredStock = restoreStock && !releasesStock(deleted.status);
    if (restoredStock) invalidateProducts(restoredIds);
    console.log(`Admin ${adminUser.email} deleted order #${id}${restoredStock ? ' and restored its stock' : ''}`);
    res.json({ success: true, restoredStock });
  } catch (error) {
    console.error('Delete order error:', error);
    res.status(500).json({ error: 'Failed to delete order' });
  }
});

// ==========================================
// DOWNLOAD INVOICE (ADMIN ONLY): the GST invoice PDF for an order, with full buyer details
// ==========================================
router.get('/admin/orders/:id/invoice', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const order = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const pdf = await renderInvoicePdf(order, { includeBuyerDetails: true });
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${invoiceFileName(order)}"`);
    res.send(pdf);
  } catch (error) {
    console.error('Invoice download error:', error);
    res.status(500).json({ error: 'Failed to create invoice' });
  }
});

// ==========================================
// BULK ACTIONS ON SELECTED ORDERS (ADMIN ONLY)
// Body: { ids: [10021, 10022, ...] } (up to 100). Kept under /admin/bulk/ so "bulk" is never read
// as an order ID by the /admin/orders/:id routes.
//   POST /admin/bulk/orders/invoices -> one PDF, an invoice per page
//   POST /admin/bulk/orders/labels   -> one PDF, a shipping label per page
//   PUT  /admin/bulk/orders/status   -> { ids, status }; "Shipped" only moves PAID / Processing orders
// ==========================================
const MAX_BULK_ORDERS = 100;

async function requireAdminUser(req, res) {
  const adminUser = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!adminUser || adminUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Access denied: Admins only' });
    return null;
  }
  return adminUser;
}

// ==========================================
// ORDERS REPORT (ADMIN ONLY): Excel file of all orders placed between two dates (Indian time)
//   GET /admin/reports/orders?from=2026-11-01&to=2026-11-30
// ==========================================
const REPORT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MAX_REPORT_DAYS = 400;

router.get('/admin/reports/orders', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdminUser(req, res))) return;

    const { from, to } = req.query;
    if (!REPORT_DATE.test(String(from)) || !REPORT_DATE.test(String(to))) {
      return res.status(400).json({ error: 'Choose a start and end date.' });
    }
    // Midnight IST at the start of "from" to midnight IST after "to"
    const start = new Date(Date.parse(`${from}T00:00:00Z`) - REPORT_IST_OFFSET_MS);
    const end = new Date(Date.parse(`${to}T00:00:00Z`) + 24 * 60 * 60 * 1000 - REPORT_IST_OFFSET_MS);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return res.status(400).json({ error: 'The end date must be on or after the start date.' });
    }
    if (end - start > MAX_REPORT_DAYS * 24 * 60 * 60 * 1000) {
      return res.status(400).json({ error: `Choose at most ${MAX_REPORT_DAYS} days.` });
    }

    const orders = await prisma.order.findMany({
      where: { createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, createdAt: true, status: true, totalAmount: true, address: true,
        user: { select: { name: true, email: true } },
        items: { select: { productName: true, weight: true, quantity: true, price: true, product: { select: { name: true } } } }
      }
    });

    const buffer = await buildOrdersExcel(orders, `Orders placed ${from} to ${to} (Indian time). Order value is what the customer paid, including GST and shipping.`);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="Orders ${from} to ${to}.xlsx"`);
    res.send(Buffer.from(buffer));
  } catch (error) {
    console.error('Orders report error:', error);
    res.status(500).json({ error: 'Failed to build the orders report' });
  }
});

// Validated, de-duplicated order IDs from the request body (in the order given), or null
function bulkOrderIds(body) {
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.map(Number))] : [];
  if (ids.length === 0 || ids.length > MAX_BULK_ORDERS || !ids.every((id) => Number.isInteger(id) && id > 0)) return null;
  return ids;
}

// The orders for the IDs, in the same order (missing ones left out)
async function ordersByIds(ids) {
  const orders = await prisma.order.findMany({ where: { id: { in: ids } }, include: ORDER_INCLUDE });
  const byId = new Map(orders.map((order) => [order.id, order]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

for (const [path, render, fileName] of [
  ['invoices', (orders) => renderInvoicesPdf(orders, { includeBuyerDetails: true }), 'Invoices'],
  ['labels', renderShippingLabelsPdf, 'Shipping-Labels']
]) {
  router.post(`/admin/bulk/orders/${path}`, verifyToken, async (req, res) => {
    try {
      if (!(await requireAdminUser(req, res))) return;
      const ids = bulkOrderIds(req.body);
      if (!ids) {
        return res.status(400).json({ error: `Select between 1 and ${MAX_BULK_ORDERS} orders.` });
      }
      const orders = await ordersByIds(ids);
      if (orders.length === 0) {
        return res.status(404).json({ error: 'None of the selected orders were found.' });
      }
      const pdf = await render(orders);
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `attachment; filename="${fileName}-${orders.length}-orders.pdf"`);
      res.send(pdf);
    } catch (error) {
      console.error(`Bulk ${path} error:`, error);
      res.status(500).json({ error: `Failed to create ${path === 'labels' ? 'shipping labels' : 'invoices'}` });
    }
  });
}

router.put('/admin/bulk/orders/status', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdminUser(req, res))) return;
    const ids = bulkOrderIds(req.body);
    if (!ids) {
      return res.status(400).json({ error: `Select between 1 and ${MAX_BULK_ORDERS} orders.` });
    }
    const { status } = req.body;
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid status value' });
    }

    // Shipping only makes sense for paid orders that haven't gone out yet
    const where = { id: { in: ids }, ...(status === 'Shipped' && { status: { in: ['PAID', 'Processing'] } }) };
    const toUpdate = await prisma.order.findMany({ where, select: { id: true } });
    const updatedIds = toUpdate.map((order) => order.id);
    // One transaction per order, so stock is returned or taken the same way as a single change
    const admin = await prisma.user.findUnique({ where: { id: req.user.id }, select: { email: true } });
    for (const orderId of updatedIds) {
      const result = await prisma.$transaction((tx) => setOrderStatus(tx, orderId, status), TX_OPTIONS);
      if (result?.stockChange) invalidateProducts(result.stockProductIds);
      await logOrderEvents(statusChangeEvents(orderId, result, admin?.email || null));
      if (startedProcessing(result)) sendProcessingInBackground(orderId, admin?.email || null);
      if (becameDelivered(result)) sendDeliveredInBackground(orderId, admin?.email || null);
    }

    res.json({ success: true, status, updatedIds, skippedIds: ids.filter((id) => !updatedIds.includes(id)) });
  } catch (error) {
    console.error('Bulk status error:', error);
    res.status(500).json({ error: 'Failed to update orders' });
  }
});

// ==========================================
// SHIP VIA DELHIVERY (ADMIN ONLY)
//   GET  /admin/orders/:id/delhivery?grams=700&l=20&b=14&h=12
//        -> { pin, city, grams, box, volumetricGrams, chargeableGrams, prices: { S, E } }
//        Without the query: the order's own weight (spices + packaging) and a box sized from it.
//        Prices are Delhivery's (incl. GST) for the higher of the weight and the volumetric weight.
//   POST /admin/orders/:id/delhivery  { grams, box: [l, b, h], mode: 'S' | 'E' }
//        Ships it (see shipWithDelhivery) -> { success, waybill, order, emailed } or 400 { error }
// ==========================================
async function requireAdmin(req, res) {
  const adminUser = await prisma.user.findUnique({ where: { id: req.user.id }, select: { role: true, email: true } });
  if (!adminUser || adminUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'Access denied: Admins only' });
    return null;
  }
  return adminUser;
}

// Weight in grams and box in cm from the dashboard; null when they are not sensible
function readParcel({ grams, l, b, h, box }) {
  const weight = Math.round(Number(grams));
  const sides = (Array.isArray(box) ? box : [l, b, h]).map((n) => Math.round(Number(n)));
  if (!Number.isFinite(weight) || weight < 10 || weight > 30000) return null;
  if (sides.length !== 3 || sides.some((n) => !Number.isFinite(n) || n < 1 || n > 150)) return null;
  return { grams: weight, box: sides };
}

router.get('/admin/orders/:id/delhivery', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const id = Number(req.params.id);
    const order = Number.isInteger(id) && id > 0 ? await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE }) : null;
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (!delhiveryOrdersEnabled()) return res.status(400).json({ error: 'Delhivery is not set up on the server (DELHIVERY_API_TOKEN).' });

    const address = parseAddress(order.address);
    const pin = String(address.pincode || '').trim();
    if (!PINCODE_REGEX.test(pin)) return res.status(400).json({ error: 'The order has no valid PIN code.' });

    let parcel;
    if (req.query.grams !== undefined) {
      parcel = readParcel(req.query);
      if (!parcel) return res.status(400).json({ error: 'Enter a weight in grams (10 or more) and the box length, breadth and height in cm.' });
    } else {
      const grams = orderGrams(order);
      parcel = { grams, box: boxForGrams(grams) };
    }
    const volumetric = volumetricGrams(parcel.box);
    const chargeableGrams = Math.max(parcel.grams, volumetric);
    const [surface, express] = await Promise.all([
      delhiveryPrice({ pin, grams: chargeableGrams, mode: 'S' }),
      delhiveryPrice({ pin, grams: chargeableGrams, mode: 'E' })
    ]);
    res.json({ pin, city: address.city || '', grams: parcel.grams, box: parcel.box, volumetricGrams: volumetric, chargeableGrams, prices: { S: surface, E: express } });
  } catch (error) {
    console.error('Delhivery quote error:', error);
    res.status(500).json({ error: 'Could not get the Delhivery price' });
  }
});

router.post('/admin/orders/:id/delhivery', verifyToken, async (req, res) => {
  try {
    const adminUser = await requireAdmin(req, res);
    if (!adminUser) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid order ID' });
    if (!delhiveryOrdersEnabled()) return res.status(400).json({ error: 'Delhivery is not set up on the server (DELHIVERY_API_TOKEN).' });
    const parcel = readParcel(req.body || {});
    if (!parcel) return res.status(400).json({ error: 'Enter a weight in grams (10 or more) and the box length, breadth and height in cm.' });
    parcel.mode = req.body.mode === 'E' ? 'E' : 'S';

    const result = await shipWithDelhivery(id, adminUser.email, parcel);
    if (!result.ok) return res.status(400).json({ error: result.error });
    const { order } = result;
    res.json({ success: true, waybill: result.waybill, emailed: result.emailed, order: { id: order.id, status: order.status, trackingNumber: order.trackingNumber, shippingCarrier: order.shippingCarrier } });
  } catch (error) {
    console.error('Ship via Delhivery error:', error);
    res.status(500).json({ error: 'Could not ship the order with Delhivery' });
  }
});

// ==========================================
// SAVE COURIER TRACKING NUMBER (ADMIN ONLY)
// Body: { trackingNumber, carrier = 'india-post' | 'delhivery' | 'dtdc', markShipped = true,
// notifyCustomer = true }. An empty number clears it.
// With markShipped, a PAID / Processing order becomes "Shipped". With notifyCustomer, the customer
// is emailed the tracking number (same recipient and name rules as the order confirmation).
// ==========================================
const TRACKING_NUMBER_REGEX = /^[A-Z0-9-]{6,30}$/;

router.put('/admin/orders/:id/tracking', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    // Typed with spaces or in lower case: "em 1234 5678 9in" -> "EM123456789IN"
    const trackingNumber = String(req.body.trackingNumber || '').toUpperCase().replace(/\s+/g, '');
    if (trackingNumber && !TRACKING_NUMBER_REGEX.test(trackingNumber)) {
      return res.status(400).json({ error: 'Tracking number should be 6-30 letters or digits, e.g. EM123456789IN.' });
    }
    const carrierId = req.body.carrier || DEFAULT_CARRIER;
    if (!CARRIERS[carrierId]) {
      return res.status(400).json({ error: 'Choose India Post, Delhivery or DTDC.' });
    }
    const markShipped = req.body.markShipped !== false;
    const notifyCustomer = req.body.notifyCustomer !== false;

    const existing = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!existing) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const data = { trackingNumber: trackingNumber || null, shippingCarrier: trackingNumber ? carrierId : null };
    if (trackingNumber && markShipped && ['PAID', 'Processing'].includes(existing.status)) {
      data.status = 'Shipped';
    }
    const order = await prisma.order.update({ where: { id }, data, include: ORDER_INCLUDE });

    const historyEvents = [];
    if (trackingNumber !== (existing.trackingNumber || '') || (trackingNumber && carrierId !== existing.shippingCarrier)) {
      historyEvents.push({
        orderId: id, type: 'shipping', actor: adminUser.email,
        message: trackingNumber
          ? `Tracking ${existing.trackingNumber ? 'changed' : 'added'}: ${carrierFor(carrierId).name} ${trackingNumber}.`
          : `Tracking number ${existing.trackingNumber} removed.`
      });
    }
    if (data.status) {
      historyEvents.push({ orderId: id, type: 'status', actor: adminUser.email, message: `Status changed from ${existing.status} to ${data.status}.` });
    }

    let emailed = false;
    if (trackingNumber && notifyCustomer) {
      const recipient = await orderRecipient(order);
      if (recipient) {
        const address = parseAddress(order.address);
        // Guests' typed names are only used when they are a plain personal name
        const name = order.userId ? (address.fullName || '') : plainPersonName(address.fullName);
        const trackingUrl = order.trackingToken ? `${FRONTEND_URL}/track-order?id=${order.id}&token=${order.trackingToken}` : '';
        const carrier = carrierFor(carrierId);
        emailed = await sendShippingUpdate(recipient, name, order, trackingNumber, trackingUrl, {
          name: carrier.name,
          numberLabel: carrier.numberLabel,
          url: carrier.trackingUrl(trackingNumber),
          help: carrier.help
        });
      }
    }

    if (trackingNumber && notifyCustomer) {
      historyEvents.push({
        orderId: id, type: 'email', actor: adminUser.email,
        message: emailed ? 'Shipping update email with the tracking number sent to the customer.' : 'Shipping update email could not be sent.'
      });
    }
    await logOrderEvents(historyEvents);

    res.json({ success: true, order: { id: order.id, status: order.status, trackingNumber: order.trackingNumber, shippingCarrier: order.shippingCarrier }, emailed });
  } catch (error) {
    console.error('Save tracking number error:', error);
    res.status(500).json({ error: 'Failed to save tracking number' });
  }
});

// ==========================================
// SEND THE ORDER CONFIRMATION EMAIL AGAIN (ADMIN ONLY), with the GST invoice attached.
// Same email and recipient as the automatic one sent when the order is placed.
// ==========================================
router.post('/admin/orders/:id/send-confirmation', verifyToken, async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req, res);
    if (!adminUser) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }
    const order = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const result = await sendConfirmationEmail(order, adminUser.email || 'admin');
    if (!result.recipient) {
      return res.status(400).json({ error: 'This order has no email address to send to.' });
    }
    if (!result.sent) {
      return res.status(502).json({ error: `The email to ${result.recipient} could not be sent. Please try again.` });
    }
    res.json({ success: true, recipient: result.recipient, withInvoice: result.withInvoice });
  } catch (error) {
    console.error('Send order confirmation error:', error);
    res.status(500).json({ error: 'Failed to send the order email' });
  }
});

// ==========================================
// ORDER HISTORY (ADMIN ONLY): everything that happened to an order, newest first.
// Placing the order, the payment, the stock it took and admin messages are read from the order
// itself (so older orders have them too); later changes come from OrderEvent.
// Each entry: { id, type: 'order' | 'payment' | 'stock' | 'status' | 'email' | 'shipping' | 'address' | 'message', message, actor, createdAt }
// ==========================================
// Live Delhivery tracking of one order for the dashboard: { awb, status, tracking } (tracking is
// null when the order has no Delhivery AWB yet or Delhivery can't say). The order's status follows
// the tracking, as on Track Order.
router.get('/admin/orders/:id/live-tracking', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const id = Number(req.params.id);
    const order = Number.isInteger(id) && id > 0
      ? await prisma.order.findUnique({ where: { id }, select: { id: true, status: true, shippingCarrier: true, trackingNumber: true } })
      : null;
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const awb = order.trackingNumber || null;
    if (order.shippingCarrier !== 'delhivery' || !awb) {
      return res.json({ awb, carrier: order.shippingCarrier || null, status: order.status, tracking: null });
    }
    const live = LIVE_TRACKING_STATUSES.includes(order.status)
      ? await withLiveTracking(order)
      : { liveTracking: await delhiveryTracking(awb), status: order.status };
    // When the customer was last emailed about a failed delivery, so it isn't sent twice by accident
    const emailed = live.liveTracking?.failedDelivery
      ? await prisma.orderEvent.findFirst({
          where: { orderId: id, type: 'email', message: { startsWith: FAILED_DELIVERY_SENT } },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true }
        })
      : null;
    res.json({ awb, carrier: 'delhivery', status: live.status, tracking: live.liveTracking, failedDeliveryEmailedAt: emailed?.createdAt || null });
  } catch (error) {
    console.error('Admin live tracking error:', error);
    res.status(500).json({ error: 'Could not get the Delhivery tracking' });
  }
});

// Shipped Delhivery orders whose delivery failed, for the label in the Order Registry:
// { [orderId]: { attempts, reason, final } }. Reads the tracking only (cached for 30 minutes).
router.get('/admin/failed-deliveries', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdminUser(req, res))) return;
    const orders = await prisma.order.findMany({
      where: { shippingCarrier: 'delhivery', status: 'Shipped', trackingNumber: { not: null } },
      select: { id: true, trackingNumber: true },
      orderBy: { id: 'desc' },
      take: 200
    });
    const failed = {};
    for (let i = 0; i < orders.length; i += 5) { // five at a time, gently
      await Promise.all(orders.slice(i, i + 5).map(async (order) => {
        const problem = (await delhiveryTracking(order.trackingNumber))?.failedDelivery;
        if (problem) failed[order.id] = { attempts: problem.attempts, reason: problem.reason, final: problem.final };
      }));
    }
    res.json(failed);
  } catch (error) {
    console.error('Failed deliveries error:', error);
    res.status(500).json({ error: 'Could not check the deliveries' });
  }
});

// Emails the customer that the courier could not deliver, asking for what it needs to try again.
// Only while Delhivery's tracking shows a failed delivery. Returns { recipient, sentAt }.
router.post('/admin/orders/:id/delivery-failed-email', verifyToken, async (req, res) => {
  try {
    const admin = await requireAdminUser(req, res);
    if (!admin) return;
    const id = Number(req.params.id);
    const order = Number.isInteger(id) && id > 0
      ? await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE })
      : null;
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const tracking = order.status === 'Shipped' && order.shippingCarrier === 'delhivery'
      ? await delhiveryTracking(order.trackingNumber)
      : null;
    const failed = tracking?.failedDelivery;
    if (!failed) return res.status(409).json({ error: 'Delhivery does not show a failed delivery for this order now, so no email was sent.' });
    const recipient = await orderRecipient(order);
    if (!recipient) return res.status(400).json({ error: 'No email address found for this order' });

    const address = parseAddress(order.address);
    // Guests' typed names are only used when they are a plain personal name
    const name = order.userId ? (address.fullName || '') : plainPersonName(address.fullName);
    const trackingUrl = order.trackingToken ? `${FRONTEND_URL}/track-order?id=${order.id}&token=${order.trackingToken}` : '';
    const sent = await sendDeliveryFailed(recipient, name, order, { trackingUrl, failed });
    await logOrderEvents([{
      orderId: id,
      type: 'email',
      actor: admin.email,
      message: sent ? `${FAILED_DELIVERY_SENT} ${recipient}.` : `"We could not deliver your order" email to ${recipient} could not be sent.`
    }]);
    if (!sent) return res.status(502).json({ error: 'The email could not be sent. Please try again.' });
    res.json({ recipient, sentAt: new Date().toISOString() });
  } catch (error) {
    console.error('Failed delivery email error:', error);
    res.status(500).json({ error: 'Could not send the email' });
  }
});

router.get('/admin/orders/:id/history', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdminUser(req, res))) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }
    const order = await prisma.order.findUnique({
      where: { id },
      include: { items: true, messages: { orderBy: { createdAt: 'asc' } } }
    });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const placedAt = order.createdAt;
    const entries = [];
    // Oversold: a line needed more than the stock that was left when it was paid
    const oversold = order.items.some((item) => item.initialStock !== null && item.initialStock < (PACK_KG[item.weight] ?? 0) * item.quantity - 1e-9);
    entries.push({ id: 'placed', type: 'order', actor: null, createdAt: placedAt,
      message: `Order placed (₹${order.totalAmount.toFixed(2)})${oversold ? ', put On Hold: not enough stock left' : ''}.` });

    if (order.razorpayPaymentId || order.razorpayOrderId) {
      entries.push({ id: 'payment', type: 'payment', actor: null, createdAt: placedAt,
        message: `Payment received via Razorpay${order.razorpayPaymentId ? ` (payment ${order.razorpayPaymentId})` : ''}${order.razorpayOrderId ? `, Razorpay order ${order.razorpayOrderId}` : ''}.` });
    } else if (order.stripeSessionId) {
      entries.push({ id: 'payment', type: 'payment', actor: null, createdAt: placedAt,
        message: `Payment received via Stripe (session ${order.stripeSessionId}).` });
    } else if (parseAddress(order.address).payment) {
      entries.push({ id: 'payment', type: 'payment', actor: null, createdAt: placedAt,
        message: `Payment received by ${manualPaymentText(parseAddress(order.address).payment)} (entered by hand).` });
    }

    order.items.forEach((item, index) => {
      const line = `${item.productName || 'Product'} ${item.weight} × ${item.quantity}`;
      const taken = stockTakenByItem(item);
      // Only the amount: the stock figures at that moment can include other customers' unpaid
      // checkouts, which made the history look inconsistent
      entries.push({ id: `stock-${index}`, type: 'stock', actor: null, createdAt: placedAt,
        message: `Stock reduced: ${line}, −${kgText(taken, item.weight)}${spicesNote(taken, item.weight)}.` });
    });

    for (const msg of order.messages) {
      const preview = msg.message.length > 140 ? `${msg.message.slice(0, 140)}…` : msg.message;
      entries.push({ id: `message-${msg.id}`, type: 'message', actor: null, createdAt: msg.createdAt, message: `Message emailed to the customer: “${preview}”` });
    }

    let events = [];
    try {
      events = await prisma.orderEvent.findMany({ where: { orderId: id }, orderBy: { createdAt: 'asc' } });
    } catch (err) {
      console.error('Could not read order history:', err.message); // e.g. table not created yet
    }
    for (const event of events) {
      entries.push({ id: `event-${event.id}`, type: event.type, actor: event.actor, createdAt: event.createdAt, message: event.message });
    }

    // Newest first; entries with the same time keep the order they happened in
    const indexed = entries.map((entry, index) => ({ entry, index }));
    indexed.sort((a, b) => (new Date(b.entry.createdAt) - new Date(a.entry.createdAt)) || (b.index - a.index));
    res.json(indexed.map(({ entry }) => entry));
  } catch (error) {
    console.error('Order history error:', error);
    res.status(500).json({ error: 'Failed to load the order history' });
  }
});

// ==========================================
// PRICE & TAX BREAKDOWN (ADMIN ONLY): the same figures as the invoice, for the order details page
// ==========================================
router.get('/admin/orders/:id/breakdown', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdminUser(req, res))) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }
    const order = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const data = invoiceData(order);
    const amounts = orderAmounts(order);
    res.json({
      invoiceNumber: data.number,
      state: data.state,
      stateCode: data.stateCode,
      isHomeState: data.isHomeState,
      lines: data.lines.map((line) => ({ ...line, gst: Math.round((line.amount - line.taxable) * 100) / 100 })),
      amounts,
      tax: data.tax,
      shipping: {
        charge: amounts.shipping,
        carrier: trackingInfo(order),
        trackingNumber: order.trackingNumber || null,
        // Courier planned at checkout: 'india-post' where Delhivery doesn't deliver (older orders: null)
        planned: parseAddress(order.address).shipping?.carrier || null
      },
      payment: {
        provider: order.razorpayPaymentId ? 'Razorpay' : order.stripeSessionId ? 'Stripe' : null,
        paymentId: order.razorpayPaymentId || null,
        orderReference: order.razorpayOrderId || order.stripeSessionId || null
      }
    });
  } catch (error) {
    console.error('Order breakdown error:', error);
    res.status(500).json({ error: 'Failed to load the price breakdown' });
  }
});

// ==========================================
// DOWNLOAD SHIPPING LABEL (ADMIN ONLY): 4 x 6 inch PDF with the TO / FROM addresses and order ID
// ==========================================
router.get('/admin/orders/:id/label', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }

    const order = await prisma.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const pdf = await renderShippingLabelPdf(order);
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${labelFileName(order)}"`);
    res.send(pdf);
  } catch (error) {
    console.error('Shipping label error:', error);
    res.status(500).json({ error: 'Failed to create shipping label' });
  }
});

// ==========================================
// UPDATE ORDER ADDRESS (ADMIN ONLY)
// ==========================================
router.put('/admin/orders/:id/address', verifyToken, async (req, res) => {
  try {
    const adminUser = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!adminUser || adminUser.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const { id } = req.params;
    const { address } = req.body;

    if (!address) {
      return res.status(400).json({ error: 'Address data is required' });
    }

    // Keep the hidden details (IP, Meta browser IDs, coupon, visit source) the edit form doesn't carry
    const existing = await prisma.order.findUnique({ where: { id: parseInt(id, 10) }, select: { address: true } });
    if (!existing) {
      return res.status(404).json({ error: 'Order not found' });
    }
    const stored = parseAddress(existing.address);
    const edited = parseAddress(address);
    for (const field of HIDDEN_ADDRESS_FIELDS) {
      if (stored[field] !== undefined && !edited[field]) edited[field] = stored[field];
    }
    const addressString = JSON.stringify(edited);

    const updatedOrder = await prisma.order.update({
      where: { id: parseInt(id, 10) },
      data: { address: addressString },
      include: {
        user: {
          select: {
            name: true,
            email: true
          }
        },
        items: {
          include: {
            product: true
          }
        },
        messages: {
          orderBy: {
            createdAt: 'desc'
          }
        }
      }
    });

    await logOrderEvents([{ orderId: updatedOrder.id, type: 'address', actor: adminUser.email, message: 'Delivery details edited.' }]);

    res.json({ success: true, order: updatedOrder });
  } catch (error) {
    console.error('Update order address error:', error);
    res.status(500).json({ error: 'Failed to update order address' });
  }
});

// ==========================================
// PUBLIC TRACK ORDER ROUTE
// ==========================================
const maskName = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
};
const maskPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 4 ? `******${digits.slice(-4)}` : '';
};

// Only the fields the tracking page needs. Never userId, clientIp or payment identifiers.
// With "limited" access (order ID + email only) the street address, phone and messages are hidden.
function toTrackingView(order, address, fullAccess) {
  const view = {
    id: order.id,
    status: order.status,
    totalAmount: order.totalAmount,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    limited: !fullAccess,
    // Courier tracking number and courier: shown with order ID + email too (they reveal parcel
    // movement only, not the street address)
    ...customerTracking(order),
    items: order.items.map((item) => ({
      id: item.id,
      productName: item.productName || item.product?.name || 'Product',
      productImage: item.productImage || item.product?.images?.[0] || '',
      quantity: item.quantity,
      price: item.price,
      weight: item.weight
    }))
  };

  if (fullAccess) {
    view.address = JSON.stringify({
      fullName: address.fullName || '',
      mobileNumber: address.mobileNumber || '',
      email: address.email || order.user?.email || '',
      houseNo: address.houseNo || '',
      area: address.area || '',
      landmark: address.landmark || '',
      city: address.city || '',
      state: address.state || '',
      pincode: address.pincode || ''
    });
    view.messages = order.messages.map((msg) => ({ id: msg.id, message: msg.message, createdAt: msg.createdAt }));
  } else {
    view.address = JSON.stringify({
      fullName: maskName(address.fullName),
      mobileNumber: maskPhone(address.mobileNumber),
      email: address.email || order.user?.email || '',
      city: address.city || '',
      state: address.state || '',
      pincode: address.pincode || ''
    });
    view.messages = [];
  }
  return view;
}

// Access (checked in this order):
//   1. the logged-in owner of the order            -> full details
//   2. order ID + the secret token from the email  -> full details
//   3. order ID + checkout/account email           -> limited details (rate limited in server.js)
// Every failure returns the same 404 so the endpoint does not reveal which order IDs exist.
router.get('/track-order', async (req, res) => {
  const notFound = () => res.status(404).json({ error: 'No order matches these details. Please check the Order ID and email.' });

  try {
    const { id, email, token } = req.query;

    if (typeof id !== 'string' || !/^\d{1,9}$/.test(id.trim())) {
      return res.status(400).json({ error: 'Invalid Order ID format' });
    }
    const hasToken = typeof token === 'string' && TRACKING_TOKEN_REGEX.test(token);
    const queryEmail = typeof email === 'string' && email.length <= 254 ? email.toLowerCase().trim() : '';

    const loggedInUser = await getRequestUser(req);
    if (!hasToken && !queryEmail && !loggedInUser) {
      return res.status(400).json({ error: 'Order ID and Email Address are required' });
    }

    const order = await prisma.order.findUnique({
      where: { id: Number(id.trim()) },
      include: {
        user: { select: { email: true } },
        items: { include: { product: { select: { name: true, images: true } } } },
        messages: { orderBy: { createdAt: 'desc' } }
      }
    });
    if (!order) return notFound();

    const address = parseAddress(order.address);
    let fullAccess = false;

    if (loggedInUser && order.userId === loggedInUser.id) {
      fullAccess = true;
    } else if (hasToken && order.trackingToken) {
      const given = Buffer.from(token);
      const expected = Buffer.from(order.trackingToken);
      fullAccess = given.length === expected.length && crypto.timingSafeEqual(given, expected);
      if (!fullAccess) return notFound();
    } else {
      const checkoutEmail = typeof address.email === 'string' ? address.email.toLowerCase().trim() : '';
      const userEmail = order.user?.email ? order.user.email.toLowerCase().trim() : '';
      const matches = queryEmail && (queryEmail === checkoutEmail || queryEmail === userEmail);
      if (!matches) return notFound();
    }

    const live = await withLiveTracking(order);
    const view = toTrackingView({ ...order, status: live.status }, address, fullAccess);
    view.liveTracking = live.liveTracking;
    res.json({ success: true, order: view });
  } catch (error) {
    console.error('Track order lookup error:', error);
    res.status(500).json({ error: 'Failed to retrieve order tracking info' });
  }
});

export default router;
