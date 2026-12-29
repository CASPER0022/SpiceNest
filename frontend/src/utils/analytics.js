// Google Analytics 4 + Meta Pixel. Each one only loads when it has an ID (Vercel env vars):
//   VITE_GA_MEASUREMENT_ID = "G-XXXXXXXXXX"
//   VITE_META_PIXEL_ID     = "123456789012345" (defaults to the Idukki Origins pixel below)
// The official snippets are inline <script>s, which our Content-Security-Policy blocks, so the
// same bootstrap code lives here instead. Both tools track SPA route changes on their own
// (GA4 enhanced measurement / Meta's history listener), so only shop events are sent manually.

// The site opened on our own computer, or on a phone over the same Wi-Fi: those are our tests, not
// visits, so neither tool gets an ID there and nothing is loaded or sent. (The server has the same
// check for its Meta events: backend/utils/metaCapi.js.)
const LOCAL_SITE = /^(localhost|.+\.local(host)?|127\..+|10\..+|192\.168\..+|172\.(1[6-9]|2\d|3[01])\..+|0\.0\.0\.0|\[.*\])$/;
const isLocalSite = LOCAL_SITE.test(window.location.hostname);

const GA_ID = isLocalSite ? '' : import.meta.env.VITE_GA_MEASUREMENT_ID?.trim();
// The pixel ID is public (it is in every page that loads the pixel), so it can live in the code
const PIXEL_ID = isLocalSite ? '' : import.meta.env.VITE_META_PIXEL_ID?.trim() || '1433957032260246';
const CURRENCY = 'INR';
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

function loadScript(src) {
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

// The two tracking scripts are about 380 KB, more than the shop itself, so they are downloaded
// only after the page is up: on the visitor's first scroll, tap or key press, or after 3 seconds.
// Events sent before then wait in the queues set up below, so nothing is lost.
// Add to cart, checkout and purchase load them at once (loadTrackingNow), so those never wait on the delay.
const SCRIPT_DELAY_MS = 3000;
let loadTrackingNow = () => {};
function afterPageIsUp(fn) {
  let done = false;
  const events = ['pointerdown', 'scroll', 'keydown', 'touchstart'];
  const run = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    events.forEach((e) => window.removeEventListener(e, run));
    fn();
  };
  const timer = setTimeout(run, SCRIPT_DELAY_MS);
  events.forEach((e) => window.addEventListener(e, run, { once: true, passive: true }));
  loadTrackingNow = run;
}

// Neither tool runs in the admin dashboard: customers' details are typed and shown there, and our own
// visits are not a customer's. The scripts can't be unloaded, so the dashboard is always opened as a
// new page (reloadDocument on its links in Navbar.jsx), where they are never started.
const inDashboard = () => /^\/dashboard\/?$/i.test(window.location.pathname);

let initialized = false;

// Called when the site opens (main.jsx) and on every change of page (App.jsx), so leaving the
// dashboard for the shop starts them
export function initAnalytics() {
  if (inDashboard()) {
    if (initialized) window.location.reload(); // came from a shop page some other way: open it afresh
    return;
  }
  if (initialized) return;
  initialized = true;

  // Back or Forward into the dashboard: the same, before either tool hears of the change of page
  window.addEventListener('popstate', (e) => {
    if (!inDashboard()) return;
    e.stopImmediatePropagation();
    window.location.reload();
  });

  if (GA_ID) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
      window.dataLayer.push(arguments);
    };
    window.gtag('js', new Date());
    // The first page view carries its own address, in case the visitor has moved on before the script arrives
    window.gtag('config', GA_ID, { page_location: window.location.href });
  }

  if (PIXEL_ID && !window.fbq) {
    const fbq = function () {
      fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments);
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    window.fbq = fbq;
    window._fbq = fbq;
    window.fbq('init', PIXEL_ID);
    window.fbq('track', 'PageView');
  }

  // Visitors from a Meta ad arrive with ?fbclid=...; the Pixel normally saves it as the _fbc cookie
  // when it loads. Save it now, in the Pixel's own format, in case they move on before it loads.
  const fbclid = new URLSearchParams(window.location.search).get('fbclid');
  if (PIXEL_ID && fbclid && !readCookie('_fbc')) {
    document.cookie = `_fbc=fb.1.${Date.now()}.${encodeURIComponent(fbclid)}; max-age=${90 * 24 * 3600}; path=/; SameSite=Lax`;
  }

  afterPageIsUp(() => {
    if (GA_ID) loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`);
    if (PIXEL_ID) loadScript('https://connect.facebook.net/en_US/fbevents.js');
  });
}

function ga(event, params) {
  if (GA_ID && window.gtag) window.gtag('event', event, params);
}

function pixel(event, params, options) {
  if (PIXEL_ID && window.fbq) window.fbq('track', event, params, options);
}

const toItem = ({ id, name, price, quantity = 1, weight }) => ({
  item_id: String(id),
  item_name: name,
  item_variant: weight,
  price: Number(price) || 0,
  quantity
});

// Meta catalog IDs, as in the product feed (backend/routes/feed.js): every weight is its own item
// "1-250g", grouped under the product ID "1". Matching IDs let Meta tie events to catalog items.
const catalogId = (item) => `${item.item_id}-${item.item_variant || '100g'}`;
const catalogContents = (items) => items.map((i) => ({ id: catalogId(i), quantity: i.quantity, item_price: i.price }));

export function trackViewItem(product) {
  const item = toItem(product);
  ga('view_item', { currency: CURRENCY, value: item.price, items: [item] });
  // The product page shows every weight, so this is the product group (item_group_id in the feed)
  pixel('ViewContent', { content_ids: [item.item_id], content_name: item.item_name, content_type: 'product_group', value: item.price, currency: CURRENCY });
}

// quantity: how many packs were added in one go; the value is for all of them
export function trackAddToCart(product, weight, price, quantity = 1) {
  const item = toItem({ ...product, weight, price, quantity });
  const value = Math.round(item.price * quantity * 100) / 100;
  loadTrackingNow();
  ga('add_to_cart', { currency: CURRENCY, value, items: [item] });
  pixel('AddToCart', { content_ids: [catalogId(item)], contents: catalogContents([item]), content_name: item.item_name, content_type: 'product', value, currency: CURRENCY });
}

const randomId = () =>
  (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, '');

// Returns the event ID it used, so the server's Conversions API event can share it (deduplication)
export function trackBeginCheckout(cartItems, value) {
  const items = cartItems.map(toItem);
  const eventId = `checkout_${randomId()}`;
  loadTrackingNow();
  ga('begin_checkout', { currency: CURRENCY, value, items });
  pixel('InitiateCheckout', { content_ids: items.map(catalogId), contents: catalogContents(items), content_type: 'product', num_items: items.reduce((n, i) => n + i.quantity, 0), value, currency: CURRENCY }, { eventID: eventId });
  return eventId;
}

function readCookie(name) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : '';
}

// The Pixel's browser IDs, sent with the checkout so the server's Conversions API events can be
// matched to this visitor (and to the ad click, via fbclid). The backend is on another domain, so
// it cannot read these cookies itself.
export function metaBrowserIds(eventId) {
  let fbc = readCookie('_fbc');
  if (!fbc) {
    const fbclid = new URLSearchParams(window.location.search).get('fbclid');
    if (fbclid) fbc = `fb.1.${Date.now()}.${fbclid}`;
  }
  return { fbp: readCookie('_fbp'), fbc, eventId, url: window.location.href.split('#')[0] };
}

// Asks the server to send Meta its copy of an InitiateCheckout the browser has just sent, with the same
// event ID (Meta counts the two once). Only the cart and the Pixel's own browser IDs are sent, never what
// the customer is typing. The Pixel sets its _fbp cookie as it loads, so give it a moment if it is new.
export function sendCheckoutStarted(cartItems, couponCode, eventId) {
  if (!PIXEL_ID) return;
  const send = () => {
    let token = null;
    try { token = localStorage.getItem('token'); } catch { /* storage blocked */ }
    fetch(`${API_URL}/api/payment/checkout-started`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ items: cartItems.map(({ id, weight, quantity }) => ({ id, weight, quantity })), couponCode, meta: metaBrowserIds(eventId) }),
      keepalive: true // still sent if the customer leaves the page
    }).catch(() => {}); // only a statistic: the checkout goes on without it
  };
  if (readCookie('_fbp')) send();
  else setTimeout(send, 2000);
}

// Sent once per order, even if the success page is reloaded.
export function trackPurchase(order) {
  if (!order?.id) return;
  const key = `tracked_purchase_${order.id}`;
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch {
    // Storage unavailable: still report the purchase once for this page view
  }

  const items = (order.items || []).map((i) =>
    toItem({ id: i.productId, name: i.productName || i.product?.name, price: i.price, quantity: i.quantity, weight: i.weight })
  );
  const value = Number(order.totalAmount) || 0;
  loadTrackingNow(); // the customer may close the success page within seconds
  ga('purchase', { transaction_id: String(order.id), currency: CURRENCY, value, items });
  // The server sends the same Purchase through the Conversions API with this event ID; Meta keeps one
  pixel('Purchase', { content_ids: items.map(catalogId), contents: catalogContents(items), content_type: 'product', num_items: items.reduce((n, i) => n + i.quantity, 0), value, currency: CURRENCY }, { eventID: `order_${order.id}` });
}
