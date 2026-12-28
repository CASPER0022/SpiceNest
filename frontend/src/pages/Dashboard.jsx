import { useState, useEffect, Fragment } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { 
  Package, Calendar, CreditCard, ChevronDown, ChevronUp, MapPin, 
  TrendingUp, Layers, Users, ShoppingBag, Percent, ArrowRightLeft, IndianRupee, Activity,
  ArrowLeft, Mail, Clock, Globe, Search, Trash2, Download, Phone, Info, Scale, FileText,
  AlertTriangle, Truck
} from 'lucide-react';
import toast from 'react-hot-toast';
import TaxReport from '../components/TaxReport';
import OrdersReport from '../components/OrdersReport';
import WebsiteAnalytics from '../components/WebsiteAnalytics';
import SearchConsole from '../components/SearchConsole';
import ReviewManager from '../components/ReviewManager';
import OrderBreakdown from '../components/OrderBreakdown';
import OrderHistory from '../components/OrderHistory';
import AdminLiveTracking from '../components/AdminLiveTracking';
import ManualOrder from '../components/ManualOrder';
import { normalizeIndianMobile, PHONE_ERROR } from '../utils/phone';
import usePageMeta from '../utils/usePageMeta';
import { rupees, rupeesPaise } from '../utils/money';
import { packsFor, packName, packKg, gramsText, piecesIn, piecesText, isBox } from '../utils/packs';
import { PRODUCT_FACTS } from '../data/productFacts';

// A product's web address part from its name, as the server makes it (backend/utils/slug.js), so the
// add form knows which product a name will become ("Small Bee Honey" -> "small-bee-honey")
const slugOf = (name) => String(name || '')
  .normalize('NFKD')
  .replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/['’]/g, '')
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

// What the price box means: per 100 g for spices, or the price of the one pack a product is sold in
// (small bee honey: one 350 g jar), see utils/packs.js
const priceLabel = (slug) => {
  const pack = packsFor({ slug })[0];
  return pack.netWeight ? `Price per pack (${packName(pack)} net wt.)` : 'Price (Base per 100g)';
};

// A product's stock as text: "9.75 kg", or "9 boxes" for the SpiceBox. Its `stock` is what can be sold
// (0 when a spice in it runs short); `ownStock` is its own count (backend/utils/spiceBox.js)
const stockText = (product) => piecesText(product.ownStock ?? product.stock, packsFor(product)[0].label)
  || `${Number(product.stock ?? 0).toFixed(2)} kg`;
// Why fewer boxes can be sold than there are, or ''
const boxStockNote = (product) => {
  if (product?.ownStock === undefined) return '';
  if (product.shortOf?.length) return `Coming soon, not enough: ${product.shortOf.join(', ')}`;
  return product.stock < product.ownStock - 1e-6 ? `Spices for only ${piecesText(product.stock, packsFor(product)[0].label)}` : '';
};

// Date periods shared by Sales Analytics and the Order Registry
const DATE_PERIODS = ['Today', 'Yesterday', 'Last 7 days', 'This month', 'Last month', 'Year', 'Custom'];

// Couriers for tracking numbers. Keep the ids in sync with backend/utils/carriers.js
const CARRIERS = [
  // trackingUrl: where customers follow the parcel (keep in sync with backend/utils/carriers.js);
  // `direct`: the link opens this parcel, otherwise the number is typed in on the courier's site
  { id: 'india-post', name: 'India Post', numberLabel: 'Article / tracking number', example: 'EM123456789IN', trackingUrl: () => 'https://www.indiapost.gov.in', direct: false },
  { id: 'delhivery', name: 'Delhivery', numberLabel: 'AWB / tracking number', example: '1234567890123', trackingUrl: (number) => `https://www.delhivery.com/track/package/${encodeURIComponent(number)}`, direct: true },
  { id: 'dtdc', name: 'DTDC', numberLabel: 'Consignment / tracking number', example: 'D12345678', trackingUrl: () => 'https://www.dtdc.com', direct: false }
];
// Orders saved before couriers could be chosen were India Post
const carrierById = (id) => CARRIERS.find(c => c.id === id) || CARRIERS[0];

// 'YYYY-MM-DD' from a date input -> local midnight of that day
const parseDateInput = (value) => {
  const [y, m, d] = String(value).split('-').map(Number);
  return new Date(y, m - 1, d);
};

// { from, to } for a period, in the browser's local time; `to` is exclusive and null means "now".
// Returns null for a Custom period without a start date (nothing selected yet).
const periodRange = (period, customStart, customEnd) => {
  const now = new Date();
  switch (period) {
    case 'Today':
      return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate()), to: null };
    case 'Yesterday':
      // The whole of yesterday, up to the first moment of today
      return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), to: new Date(now.getFullYear(), now.getMonth(), now.getDate()) };
    case 'Last 7 days': {
      const from = new Date(now);
      from.setDate(now.getDate() - 7);
      return { from, to: null };
    }
    case 'This month':
      return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: null };
    case 'Last month':
      // Up to the first moment of this month, so orders on the last day of last month are included
      return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) };
    case 'Year':
      return { from: new Date(now.getFullYear(), 0, 1), to: null };
    case 'Custom': {
      if (!customStart) return null;
      const to = customEnd ? parseDateInput(customEnd) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
      to.setDate(to.getDate() + 1); // include the whole end day
      return { from: parseDateInput(customStart), to };
    }
    default: // 'All time'
      return { from: null, to: null };
  }
};

const inPeriod = (date, range) => {
  if (!range) return false;
  const time = new Date(date);
  return (!range.from || time >= range.from) && (!range.to || time < range.to);
};

// Number of days a period covers (whole days, at least 1), for daily averages
const periodDays = (range) => {
  if (!range?.from) return 1;
  const end = range.to || new Date();
  return Math.max(1, Math.ceil((end - range.from) / (24 * 60 * 60 * 1000)));
};

// Sales figures: GST is included in all prices. Shipping is Delhivery's price, stored with each order;
// older orders paid a flat charge below ₹500 (the rules below read those)
const GST_RATE = 0.05;
const FREE_SHIPPING_THRESHOLD = 500;
// Shipping charges over time, oldest first (until = when the next one was pushed; null = current).
// Orders don't store their shipping, so each is read with the charge in force when it was placed, or a
// neighbouring one if that doesn't fit its numbers. Keep in sync with backend/utils/pricing.js.
const SHIPPING_HISTORY = [
  { charge: 100, until: '2026-12-07T23:26:45+05:30' },
  { charge: 40, until: '2026-12-08T00:18:58+05:30' },
  { charge: 50, until: null }
];
const shippingChargesFor = (date) => {
  const time = date ? new Date(date).getTime() : Date.now();
  const index = Math.max(0, SHIPPING_HISTORY.findIndex((period) => !period.until || time < Date.parse(period.until)));
  return SHIPPING_HISTORY
    .map((period, i) => ({ charge: period.charge, i, distance: Math.abs(i - index) }))
    .sort((a, b) => a.distance - b.distance || b.i - a.i) // equally close: the newer charge first
    .map((period) => period.charge);
};
const COUPON_DISCOUNTS = [50, 70]; // STARTER and SPICE50 ₹50; STARTER was ₹70 until December 2026 (backend/utils/pricing.js)
// Statuses that are not a sale. Refunded / Cancelled are shown separately; Failed and
// Pending Payment were never paid.
const REFUNDED_STATUSES = ['Refunded', 'Cancelled'];
const NON_SALE_STATUSES = [...REFUNDED_STATUSES, 'Failed', 'Pending Payment'];

// Shipping and coupon discount of one order. Orders store the price paid per item and the
// total, so both are worked out the same way checkout charged them (and the invoice shows them).
// Shipping charged since checkout asks Delhivery: stored with the order (address JSON: shipping.charge)
const storedShipping = (address) => {
  try {
    const charge = Number((typeof address === 'string' ? JSON.parse(address) : address)?.shipping?.charge);
    return Number.isFinite(charge) && charge >= 0 ? charge : null;
  } catch {
    return null;
  }
};

// Courier planned at checkout: 'india-post' where Delhivery doesn't deliver to the PIN code (older orders: null)
const plannedCarrier = (address) => {
  try {
    return (typeof address === 'string' ? JSON.parse(address) : address)?.shipping?.carrier || null;
  } catch {
    return null;
  }
};

const orderBreakdown = (order) => {
  const itemsTotal = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  let shipping = storedShipping(order.address) ?? 0;
  if (storedShipping(order.address) === null && itemsTotal > 0 && itemsTotal < FREE_SHIPPING_THRESHOLD) {
    const discounts = [0, ...COUPON_DISCOUNTS.map((d) => Math.min(d, itemsTotal))];
    const fits = (charge) => discounts.some((d) => Math.abs(itemsTotal + charge - order.totalAmount - d) < 1);
    const charges = shippingChargesFor(order.createdAt);
    shipping = charges.find(fits) ?? charges[0];
  }
  const gap = itemsTotal + shipping - order.totalAmount;
  const discount = gap >= 1 ? Math.round(gap) : 0; // coupons are whole rupees; smaller gaps are rounding
  return { itemsTotal, shipping, discount };
};

// Date filter bar (All time + DATE_PERIODS, with From / To dates for Custom), used by the Order
// Registry and Product Sales. countLabel describes what is shown, e.g. "23 orders".
function PeriodFilter({ period, onPeriodChange, startDate, onStartDateChange, endDate, onEndDateChange, countLabel }) {
  const dateInputClass = 'text-xs font-bold text-gray-700 bg-white border border-gray-200 px-2 py-1 rounded-lg focus:outline-none focus:border-emerald-500';
  return (
    <div className="bg-white/80 p-4 rounded-2xl border border-gray-100 flex flex-wrap items-center justify-between gap-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap gap-2">
          {['All time', ...DATE_PERIODS].map(option => (
            <button
              key={option}
              onClick={() => onPeriodChange(option)}
              aria-pressed={period === option}
              className={`text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-xl transition-all border ${
                period === option
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                  : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
              }`}
            >
              {option}
            </button>
          ))}
        </div>

        {period === 'Custom' && (
          <div className="flex items-center gap-3 bg-gray-50 p-1.5 rounded-xl border border-gray-200 animate-fadeIn">
            <div className="flex items-center gap-1.5 px-2">
              <span className="text-[9px] font-black text-gray-400 uppercase tracking-wider">From</span>
              <input type="date" value={startDate} onChange={(e) => onStartDateChange(e.target.value)} className={dateInputClass} />
            </div>
            <div className="flex items-center gap-1.5 px-2">
              <span className="text-[9px] font-black text-gray-400 uppercase tracking-wider">To</span>
              <input type="date" value={endDate} onChange={(e) => onEndDateChange(e.target.value)} className={dateInputClass} />
            </div>
          </div>
        )}
      </div>
      <div className="text-xs font-semibold text-emerald-800 bg-emerald-50/70 border border-emerald-100/50 px-4 py-2 rounded-xl">
        {period === 'Custom' && !startDate ? 'Choose a From date' : `Showing: ${period} (${countLabel})`}
      </div>
    </div>
  );
}

// Order Registry filter for checkouts that were never paid (they are not orders)
const ABANDONED_FILTER = 'Abandoned Checkout';

// WhatsApp message to win back an abandoned checkout: the items they left, the total and a link
// back to the shop. Opens pre-filled in WhatsApp; the admin can edit it before sending.
const abandonedWhatsappMessage = (checkout) => {
  const firstName = String(checkout.address?.fullName || '').trim().split(/\s+/)[0];
  const items = (checkout.items || []).map(item => `• ${item.name} ${item.weight} × ${item.quantity}`).join('\n');
  const total = Math.round(checkout.cartValue).toLocaleString('en-IN');
  return [
    `Hi${firstName ? ` ${firstName}` : ''}! This is Idukki Origins.`,
    '',
    'We noticed you were about to order these spices but the payment didn’t go through:',
    items,
    `Total: ₹${total}${checkout.couponCode ? ` (with your ${checkout.couponCode} coupon)` : ''}`,
    '',
    'Was there a problem with the payment or anything we can help with? Just reply here.',
    '',
    'You can complete your order anytime at https://www.idukkiorigins.com/shop',
    'Whole spices, packed in Idukki, Kerala.'
  ].join('\n');
};

// WhatsApp message telling the customer their order is being packed: the items, the total and
// their private order tracking link. Opens pre-filled in WhatsApp; the admin can edit it before sending.
const processingWhatsappMessage = (order, name) => {
  const firstName = String(name || '').trim().split(/\s+/)[0];
  const items = (order.items || []).map(item => `• ${item.productName || item.product?.name || 'Spice'} ${item.weight} × ${item.quantity}`).join('\n');
  const total = Number(order.totalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const trackingUrl = order.trackingToken
    ? `https://www.idukkiorigins.com/track-order?id=${order.id}&token=${order.trackingToken}`
    : '';
  return [
    `Hi${firstName ? ` ${firstName}` : ''}! This is Idukki Origins.`,
    '',
    `Good news: your order #${order.id} is being packed by hand in Idukki.`,
    '',
    items,
    `Total paid: ₹${total}`,
    '',
    'Your parcel usually leaves Idukki within 1 to 2 working days. We will send you the tracking number as soon as it ships.',
    ...(trackingUrl ? ['', `Check your order status anytime: ${trackingUrl}`] : []),
    '',
    'Thank you for choosing farm-direct spices from Idukki, Kerala.'
  ].join('\n');
};

// WhatsApp message telling the customer their order has shipped: the courier, the tracking number
// with a link to follow it, the items and their order page.
// Opens pre-filled in WhatsApp; the admin can edit it before sending.
const shippedWhatsappMessage = (order, name) => {
  const firstName = String(name || '').trim().split(/\s+/)[0];
  const items = (order.items || []).map(item => `• ${item.productName || item.product?.name || 'Spice'} ${item.weight} × ${item.quantity}`).join('\n');
  const carrier = carrierById(order.shippingCarrier);
  const number = String(order.trackingNumber || '').trim();
  const orderUrl = order.trackingToken
    ? `https://www.idukkiorigins.com/track-order?id=${order.id}&token=${order.trackingToken}`
    : '';
  const tracking = number
    ? [
        `Courier: ${carrier.name}`,
        `Tracking number: ${number}`,
        carrier.direct
          ? `Track your parcel: ${carrier.trackingUrl(number)}`
          : `Track your parcel at ${carrier.trackingUrl(number)} with the tracking number above.`
      ]
    : [`Courier: ${carrier.name}`];
  return [
    `Hi${firstName ? ` ${firstName}` : ''}! This is Idukki Origins.`,
    '',
    `Your order #${order.id} has shipped and is on its way to you.`,
    '',
    ...tracking,
    '',
    items,
    '',
    'It usually arrives in 1 to 10 days, depending on your PIN code.',
    ...(orderUrl ? ['', `Your order details: ${orderUrl}`] : []),
    '',
    'Thank you for choosing farm-direct spices from Idukki, Kerala.'
  ].join('\n');
};

// WhatsApp message telling the customer their order has been delivered: thanks, a storage tip,
// and (for account orders) where to review what they bought. Opens pre-filled in WhatsApp; the
// admin can edit it before sending.
const deliveredWhatsappMessage = (order, name) => {
  const firstName = String(name || '').trim().split(/\s+/)[0];
  const items = (order.items || []).map(item => `• ${item.productName || item.product?.name || 'Spice'} ${item.weight} × ${item.quantity}`).join('\n');
  // The order's private review link, which needs no account (backend/utils/reviewLink.js)
  const reviewLines = order.reviewUrl && (order.items || []).some(item => item.product)
    ? [
        "How did you like them? A short review helps other families find farm-direct spices. It takes a minute, and you don't need an account:",
        order.reviewUrl
      ]
    : ['How did you like them? Just reply here and tell us. We love hearing how you enjoyed them.'];
  return [
    `Hi${firstName ? ` ${firstName}` : ''}! This is Idukki Origins.`,
    '',
    `Your order #${order.id} has been delivered. Thank you for buying from Idukki Origins.`,
    '',
    items,
    '',
    'To keep the aroma for months, store them in an airtight jar away from sunlight and use a dry spoon.',
    '',
    ...reviewLines,
    '',
    'If you have not received your parcel, please reply here right away.'
  ].join('\n');
};

// WhatsApp message when the courier could not deliver (failed: the backend's failedDelivery): what
// happened and what we need so it can try again. Opens pre-filled in WhatsApp; the admin can edit it.
const deliveryFailedWhatsappMessage = (order, name, failed) => {
  const firstName = String(name || '').trim().split(/\s+/)[0];
  const orderUrl = order.trackingToken
    ? `https://www.idukkiorigins.com/track-order?id=${order.id}&token=${order.trackingToken}`
    : '';
  return [
    `Hi${firstName ? ` ${firstName}` : ''}! This is Idukki Origins.`,
    '',
    `Your order #${order.id} could not be delivered.`,
    `Delhivery tried ${failed.attempts > 1 ? `${failed.attempts} times` : 'once'}, but ${failed.customerText}.`,
    '',
    failed.final
      ? '*Please reply today.* The courier has stopped trying, and the parcel will come back to us unless we hear from you.'
      : '*Please reply today*, so the next attempt reaches you.',
    '',
    ...(failed.kind === 'refused' ? ['Do you still want the parcel? If this was a mistake, please send us:'] : ['Please send us:']),
    '1. A good day and time for the delivery',
    '2. Your full address with a landmark',
    '3. The best phone number to reach you',
    '',
    `Delhivery tracking number: ${order.trackingNumber}`,
    ...(orderUrl ? [`See where your parcel is: ${orderUrl}`] : [])
  ].join('\n');
};

const formatAbandonedAddress = (a = {}) =>
  [a.houseNo, a.area, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(', ');

// Downloads the abandoned checkouts as a CSV file (for follow-up / marketing)
const exportAbandonedCsv = (checkouts) => {
  const header = ['Abandoned on', 'Name', 'Phone', 'Email', 'Address', 'City', 'State', 'Pincode', 'Cart', 'Cart value (INR)', 'Coupon', 'Attempts', 'Registered customer'];
  const rows = checkouts.map(c => [
    new Date(c.createdAt).toLocaleString('en-IN'),
    c.address.fullName,
    c.address.mobileNumber,
    c.address.email,
    formatAbandonedAddress(c.address),
    c.address.city,
    c.address.state,
    c.address.pincode,
    c.items.map(i => `${i.name} ${i.weight} x${i.quantity}`).join('; '),
    c.cartValue,
    c.couponCode,
    c.attempts,
    c.registered ? 'Yes' : 'No'
  ]);
  const cell = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [header, ...rows].map(row => row.map(cell).join(',')).join('\r\n');
  // The byte order mark makes Excel read the file as UTF-8 (₹, Malayalam names)
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `abandoned-checkouts-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

// Where the customer came from, as saved with the checkout (address.source: UTM source / medium /
// campaign, see utils/visitSource.js): "Google Ads", "Facebook", "Instagram", "Direct", a linking
// site... null for orders placed before sources were saved. Same data as the Excel orders report.
const SOURCE_NAMES = { google: 'Google', facebook: 'Facebook', fb: 'Facebook', instagram: 'Instagram', ig: 'Instagram', whatsapp: 'WhatsApp', youtube: 'YouTube', bing: 'Bing' };
const orderSource = (address) => {
  const source = address?.source;
  if (!source || typeof source !== 'object') return null;
  const raw = String(source.source || '').trim().toLowerCase();
  const medium = String(source.medium || '').trim().toLowerCase();
  const campaign = String(source.campaign || '').trim();
  if (!raw && !campaign) return { label: 'Direct', campaign: '' };
  if (medium === 'manual') return { label: 'Manual', campaign: '' }; // entered by hand in the dashboard
  const key = raw.replace(/^(www\.|m\.|l\.|lm\.)/, '').replace(/\.(com|in|co\.in)$/, '');
  const name = SOURCE_NAMES[key] || source.source || 'Campaign';
  const paid = ['cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'ads', 'ad'].includes(medium);
  return { label: paid ? `${name} Ads` : name, campaign };
};

const parseAddress = (addressStr) => {
  try {
    return typeof addressStr === 'string' ? JSON.parse(addressStr) : addressStr;
  } catch (e) {
    return {};
  }
};

// Weight for packers: "5 kg", "1.5 kg", "500 g"
const formatPackWeight = (kg) => {
  const rounded = Math.round(kg * 1000) / 1000;
  return rounded >= 1 ? `${rounded} kg` : `${Math.round(rounded * 1000)} g`;
};

const parseWeightToKg = (weightStr) => {
  if (!weightStr) return 0.1;
  const lower = weightStr.toLowerCase().trim();
  if (lower.endsWith('kg')) {
    const val = parseFloat(lower.replace('kg', ''));
    return isNaN(val) ? 1.0 : val;
  }
  if (lower.endsWith('g')) {
    const val = parseFloat(lower.replace('g', ''));
    return isNaN(val) ? 0.1 : val / 1000.0;
  }
  const val = parseFloat(lower);
  return isNaN(val) ? 0.1 : val;
};

export default function Dashboard() {
  usePageMeta('Admin dashboard', undefined, { noindex: true });
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [filteredOrders, setFilteredOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('analytics'); // 'analytics' | 'productAnalytics' | 'customerAnalytics' | 'orders' | 'products'
  const [timeFilter, setTimeFilter] = useState('Last 7 days'); // 'Year' | 'Last month' | 'This month' | 'Last 7 days'
  const [expandedOrders, setExpandedOrders] = useState({});
  const [hoveredPoint, setHoveredPoint] = useState(null); // { x, y, date, value } for graph hover
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [showManualOrder, setShowManualOrder] = useState(false); // "New manual order" pop-up
  // Shipped orders the courier could not deliver: { [orderId]: { attempts, reason, final } }
  const [failedDeliveries, setFailedDeliveries] = useState({});
  // Delete-order confirmation (used to clean up test orders)
  const [orderToDelete, setOrderToDelete] = useState(null);
  const [restoreStockOnDelete, setRestoreStockOnDelete] = useState(true);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(null); // e.g. "10020-invoice"
  // Courier tracking number pop-up: { id, customerName, status, carrier, value, markShipped, notifyCustomer }
  const [trackingEdit, setTrackingEdit] = useState(null);
  // Order Registry bulk actions: ticked order IDs, and the action in progress ('invoices' | 'labels' | 'ship')
  const [selectedOrderIds, setSelectedOrderIds] = useState(() => new Set());
  const [bulkAction, setBulkAction] = useState(null);
  const [savingTracking, setSavingTracking] = useState(false);
  const [selectedCustomerEmail, setSelectedCustomerEmail] = useState(null);
  const [selectedProductAnalyticsId, setSelectedProductAnalyticsId] = useState(null);
  const [adminMessage, setAdminMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  // Order confirmation email sent again by hand: the order ID being sent, and a counter that
  // reloads the order history afterwards
  const [sendingConfirmation, setSendingConfirmation] = useState(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All'); // Order Registry: 'All', one order status, or ABANDONED_FILTER
  // Customers who filled in their details and opened the payment window but never paid
  const [abandonedCheckouts, setAbandonedCheckouts] = useState([]);
  // Order Registry date filter ('All time' or one of DATE_PERIODS)
  const [registryPeriod, setRegistryPeriod] = useState('All time');
  const [registryStartDate, setRegistryStartDate] = useState('');
  const [registryEndDate, setRegistryEndDate] = useState('');
  // Product Sales date filter (its own period, independent of Sales Analytics)
  const [productPeriod, setProductPeriod] = useState('All time');
  const [productStartDate, setProductStartDate] = useState('');
  const [productEndDate, setProductEndDate] = useState('');
  const [isEditingAddress, setIsEditingAddress] = useState(false);
  const [editAddressForm, setEditAddressForm] = useState(null);
  // Clicking "Dashboard" in the menu while an order, customer or product page is open
  // goes to the same address, so close that page and show the dashboard list again.
  const location = useLocation();
  const [navKey, setNavKey] = useState(location.key);
  if (navKey !== location.key) {
    setNavKey(location.key);
    setSelectedOrderId(null);
    setSelectedCustomerEmail(null);
    setSelectedProductAnalyticsId(null);
    setAdminMessage('');
    setIsEditingAddress(false);
    setEditAddressForm(null);
  }
  const [updatingAddress, setUpdatingAddress] = useState(false);

  // Product Management States
  const [products, setProducts] = useState([]);
  const [editingProductId, setEditingProductId] = useState(null);
  const [editProductForm, setEditProductForm] = useState({
    price: 0,
    stock: 0,
    name: '',
    description: '',
    category: '',
    story: '',
    farmerId: ''
  });
  const [savingProduct, setSavingProduct] = useState(false);

  // Add Product States
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [addProductForm, setAddProductForm] = useState({
    name: '',
    price: '',
    stock: '10.0',
    category: 'Whole Spices',
    farmerId: 1,
    description: '',
    image: '',
    story: ''
  });

  const handleProductCreate = async (e) => {
    e.preventDefault();
    if (parseFloat(addProductForm.price) <= 0) {
      toast.error('Price must be greater than zero.');
      return;
    }
    if (parseFloat(addProductForm.stock) < 0) {
      toast.error('Stock cannot be negative.');
      return;
    }

    setCreatingProduct(true);
    const token = localStorage.getItem('token');
    
    try {
      const res = await fetch(`${API_URL}/api/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          name: addProductForm.name,
          price: parseFloat(addProductForm.price),
          stock: parseFloat(addProductForm.stock),
          category: addProductForm.category,
          farmerId: null,
          description: addProductForm.description,
          // Several photos can be given, separated by commas; the first is the main photo
          images: addProductForm.image.split(',').map(path => path.trim()).filter(Boolean),
          story: addProductForm.story
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create product');
      }

      toast.success(`${data.product.name} added to Catalog successfully! 🌿`);
      
      // Update local state by prepending the new product
      setProducts(prevProducts => [data.product, ...prevProducts]);
      
      // Reset form
      setAddProductForm({
        name: '',
        price: '',
        stock: '10.0',
        category: 'Whole Spices',
        farmerId: 1,
        description: '',
        image: '',
        story: ''
      });
      setIsAddingProduct(false);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error creating product');
    } finally {
      setCreatingProduct(false);
    }
  };

  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  const statusStyles = {
    PAID: 'bg-emerald-50 text-emerald-700 border-emerald-150',
    Processing: 'bg-blue-50 text-blue-700 border-blue-150',
    Shipped: 'bg-indigo-50 text-indigo-700 border-indigo-150',
    'On Hold': 'bg-gray-50 text-gray-600 border-gray-150',
    Delivered: 'bg-emerald-50 text-emerald-700 border-emerald-150',
    'RTO In Transit': 'bg-orange-50 text-orange-800 border-orange-200',
    'RTO Delivered': 'bg-rose-100 text-rose-800 border-rose-300',
    Cancelled: 'bg-red-50 text-red-700 border-red-150',
    'Pending Payment': 'bg-amber-50 text-amber-700 border-amber-150',
    Refunded: 'bg-purple-50 text-purple-700 border-purple-150',
    Failed: 'bg-rose-50 text-rose-700 border-rose-150'
  };

  // The status dropdowns and the Order Registry's filter. Delhivery parcels move to Delivered, or to
  // the two RTO ones (returned to the shop), by themselves from Delhivery's tracking.
  const orderStatuses = ['PAID', 'Processing', 'Shipped', 'Delivered', 'RTO In Transit', 'RTO Delivered', 'On Hold', 'Cancelled', 'Pending Payment', 'Refunded', 'Failed'];

  // Sends the order confirmation email with the GST invoice again (the automatic one is sent
  // when the order is placed)
  const handleSendConfirmation = async (orderId) => {
    setSendingConfirmation(orderId);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${orderId}/send-confirmation`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to send the order email');
      toast.success(`Order email${data.withInvoice ? ' with invoice' : ''} sent to ${data.recipient}`);
      setHistoryVersion(v => v + 1);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error sending the order email');
    } finally {
      setSendingConfirmation(null);
    }
  };

  // Cancelled / Refunded: a window first, to choose the email to the customer (closingOrder)
  const [closingOrder, setClosingOrder] = useState(null); // { id, customerName, email, total, status, notify, amount, note, byHand, saving }
  const askBeforeClosing = (order, status) => {
    const address = parseAddress(order.address) || {};
    const email = (order.userId ? order.user?.email : address?.email) || '';
    setClosingOrder({
      id: order.id, status, email, total: order.totalAmount, byHand: Boolean(address?.payment),
      customerName: order.user?.name || address?.fullName || 'Guest',
      notify: Boolean(email),
      // The policy promises the full amount only while the parcel has not gone out
      amount: status === 'Refunded' || ['PAID', 'Processing', 'On Hold'].includes(order.status) ? String(order.totalAmount) : '',
      note: '', saving: false
    });
  };
  const handleCloseOrder = async (e) => {
    e.preventDefault();
    const { id, status, notify, amount, note } = closingOrder;
    setClosingOrder(o => ({ ...o, saving: true }));
    const done = await handleStatusChange(id, status, notify ? { emailCustomer: true, refundAmount: amount.trim() === '' ? null : Number(amount), note } : {});
    setClosingOrder(o => done ? null : { ...o, saving: false });
  };

  // closing: what the Cancelled / Refunded window chose. Returns true when the status was changed.
  const handleStatusChange = async (orderId, newStatus, closing = null) => {
    // Paid -> Processing emails the customer "We are packing your order", so check first
    const current = orders.find(o => o.id === orderId);
    if (current?.status === 'PAID' && newStatus === 'Processing'
      && !window.confirm(`Move order #${orderId} to Processing?\n\nThe customer will be emailed that their order is being packed.`)) {
      return false;
    }
    // Not for orders that were never paid, or a refunded one set to Cancelled: no email goes out then
    if (!closing && current && (newStatus === 'Refunded' || (newStatus === 'Cancelled' && !['Refunded', 'Failed', 'Pending Payment'].includes(current.status)))) {
      askBeforeClosing(current, newStatus);
      return false;
    }
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${orderId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status: newStatus, ...closing })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update status');
      }

      setOrders(prevOrders =>
        prevOrders.map(o => o.id === orderId ? { ...o, status: newStatus } : o)
      );
      // Cancelled / Refunded / Failed put the stock back; changing back takes it out again
      const emailNote = data.closedEmail ? '. The email is on its way to the customer.' : '';
      if (data.closedEmail) setTimeout(() => setHistoryVersion(v => v + 1), 4000);
      if (data.stockChange) {
        toast.success(`Order #${orderId} updated to ${newStatus}, stock ${data.stockChange === 'restored' ? 'added back' : 'deducted again'}${emailNote}`);
        const prodRes = await fetch(`${API_URL}/api/products?includeOutOfStock=1`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (prodRes.ok) setProducts(await prodRes.json());
      } else if (data.packingEmail) {
        toast.success(`Order #${orderId} moved to Processing. Packing email is on its way to the customer.`);
        setTimeout(() => setHistoryVersion(v => v + 1), 4000); // the email shows in the order history once sent
      } else if (data.deliveredEmail) {
        toast.success(`Order #${orderId} marked Delivered. "Delivered" email is on its way to the customer.`);
        setTimeout(() => setHistoryVersion(v => v + 1), 4000);
      } else {
        toast.success(`Order #${orderId} updated to ${newStatus}${emailNote}`);
      }
      return true;
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error updating order status');
      return false;
    }
  };

  // PDFs for one order, built by the server: 'invoice' (GST invoice) or 'label' (shipping label)
  const handleDownloadOrderPdf = async (orderId, type) => {
    const label = type === 'invoice' ? 'invoice' : 'shipping label';
    setDownloadingPdf(`${orderId}-${type}`);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${orderId}/${type}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to download ${label}`);
      }
      const disposition = res.headers.get('Content-Disposition') || '';
      const fileName = disposition.match(/filename="([^"]+)"/)?.[1] || `${type}-${orderId}.pdf`;
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      toast.error(err.message || `Error downloading ${label}`);
    } finally {
      setDownloadingPdf(null);
    }
  };

  // "Ship via Delhivery": weight and box (sized from the weight so the volumetric weight stays at or
  // below it), Delhivery's live Surface and Express prices, then Ship now (creates the shipment in
  // Delhivery One: AWB generated and wallet charged, order marked Shipped, customer emailed)
  const [delhiveryShip, setDelhiveryShip] = useState(null); // { id, customerName, grams, l, b, h, mode, quote, loading, shipping, error }
  const loadDelhiveryQuote = async (id, params = null) => {
    setDelhiveryShip(d => d && d.id === id ? { ...d, loading: true, error: '' } : d);
    try {
      const token = localStorage.getItem('token');
      const query = params ? `?${new URLSearchParams(params)}` : '';
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${id}/delhivery${query}`, { headers: { 'Authorization': `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not get the Delhivery price');
      setDelhiveryShip(d => d && d.id === id ? {
        ...d, loading: false, quote: data,
        // The first answer fills in the order's weight and the box sized from it
        ...(!params && { grams: String(data.grams), l: String(data.box[0]), b: String(data.box[1]), h: String(data.box[2]) })
      } : d);
    } catch (err) {
      setDelhiveryShip(d => d && d.id === id ? { ...d, loading: false, error: err.message } : d);
    }
  };
  // "Ship via Delhivery" is offered (Order Registry and order page) while the order is paid and has
  // no tracking number yet, as the server requires
  const canShipWithDelhivery = (order) => !order.trackingNumber && ['PAID', 'Processing'].includes(order.status);
  const openDelhiveryShip = (order, customerName) => {
    setDelhiveryShip({ id: order.id, customerName, grams: '', l: '', b: '', h: '', mode: 'S', quote: null, loading: true, shipping: false, error: '' });
    loadDelhiveryQuote(order.id);
  };
  // Box for a weight, as on the server (utils/delhivery.js boxForGrams): about 1.5 : 1.2 : 1, at most
  // 5 cm³ per gram, so Delhivery's volumetric weight (L x B x H / 5000 kg) is not above the weight
  const boxForGrams = (grams) => {
    const volume = Math.max(1, grams) * 5;
    const height = Math.max(1, Math.floor(Math.cbrt(volume / 1.8)));
    const breadth = Math.max(1, Math.floor(height * 1.2));
    return [Math.max(1, Math.floor(volume / (breadth * height))), breadth, height];
  };
  const handleShipWithDelhivery = async () => {
    const d = delhiveryShip;
    if (!d) return;
    const price = d.quote?.prices?.[d.mode]?.total;
    if (!window.confirm(`Ship order #${d.id} with Delhivery ${d.mode === 'E' ? 'Express' : 'Surface'}${price ? ` for about ${rupees(price)}` : ''}?\n\nThis books it in Delhivery One now (AWB generated, wallet charged), marks the order Shipped and emails the customer the tracking number.`)) return;
    setDelhiveryShip(x => ({ ...x, shipping: true, error: '' }));
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${d.id}/delhivery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ grams: Number(d.grams), box: [Number(d.l), Number(d.b), Number(d.h)], mode: d.mode })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not ship the order with Delhivery');
      setOrders(prevOrders => prevOrders.map(o => o.id === d.id
        ? { ...o, status: data.order.status, trackingNumber: data.order.trackingNumber, shippingCarrier: data.order.shippingCarrier }
        : o));
      setHistoryVersion(v => v + 1);
      setDelhiveryShip(null);
      toast.success(`Order #${d.id} shipped with Delhivery. AWB ${data.waybill}${data.emailed ? ', customer emailed' : ''}.`, { duration: 7000 });
    } catch (err) {
      setDelhiveryShip(x => x && ({ ...x, shipping: false, error: err.message }));
    }
  };

  const handleSaveTracking = async () => {
    if (!trackingEdit) return;
    const { id, carrier, value, markShipped, notifyCustomer } = trackingEdit;
    setSavingTracking(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${id}/tracking`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ trackingNumber: value, carrier, markShipped, notifyCustomer })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save tracking number');

      setOrders(prevOrders => prevOrders.map(o => o.id === id
        ? { ...o, status: data.order.status, trackingNumber: data.order.trackingNumber, shippingCarrier: data.order.shippingCarrier }
        : o));
      setTrackingEdit(null);
      if (!data.order.trackingNumber) {
        toast.success(`Tracking number removed from order #${id}`);
      } else {
        toast.success(`Tracking saved for order #${id}${data.emailed ? ' and customer emailed' : ''}`);
      }
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error saving tracking number');
    } finally {
      setSavingTracking(false);
    }
  };

  // Deletes one abandoned-checkout row (every merged attempt of that customer)
  const handleDeleteAbandonedCheckout = async (checkout) => {
    const name = checkout.address?.fullName || 'this customer';
    if (!window.confirm(`Delete the abandoned checkout of ${name}? This cannot be undone.`)) return;
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/abandoned-checkouts/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ ids: checkout.checkoutIds || [checkout.id] })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete abandoned checkout');
      }
      setAbandonedCheckouts(prev => prev.filter(c => c.id !== checkout.id));
      toast.success(`Abandoned checkout of ${name} deleted`);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error deleting abandoned checkout');
    }
  };

  const handleDeleteOrder = async () => {
    if (!orderToDelete) return;
    const orderId = orderToDelete.id;
    setDeletingOrder(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${orderId}?restoreStock=${restoreStockOnDelete}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete order');
      }

      setOrders(prevOrders => prevOrders.filter(o => o.id !== orderId));
      setOrderToDelete(null);
      toast.success(`Order #${orderId} deleted${data.restoredStock ? ' and items returned to stock' : ''}`);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error deleting order');
    } finally {
      setDeletingOrder(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      navigate('/login?redirect=dashboard');
      return;
    }

    // The role comes from /api/auth/me; the API enforces it on every admin route regardless
    if (user.role !== 'ADMIN') {
      toast.error('Access denied: Administrative privileges required');
      navigate('/');
      return;
    }

    const fetchDashboardData = async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_URL}/api/payment/admin/dashboard`, {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        if (!res.ok) {
          throw new Error('Failed to retrieve administrative analytics');
        }

        const data = await res.json();
        setOrders(data);

        // Failed deliveries come from Delhivery and can take a few seconds, so nothing waits for them
        fetch(`${API_URL}/api/payment/admin/failed-deliveries`, { headers: { 'Authorization': `Bearer ${token}` } })
          .then((r) => (r.ok ? r.json() : {}))
          .then(setFailedDeliveries)
          .catch(() => {}); // only the labels are missing then

        // Fetch products list too, including sold-out ones (hidden from customers)
        const prodRes = await fetch(`${API_URL}/api/products?includeOutOfStock=1`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (prodRes.ok) {
          const prodData = await prodRes.json();
          setProducts(prodData);
        }

        // Checkouts that were never paid (shown under "Abandoned Checkout" in the Order Registry)
        const abandonedRes = await fetch(`${API_URL}/api/payment/admin/abandoned-checkouts`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (abandonedRes.ok) {
          setAbandonedCheckouts(await abandonedRes.json());
        }

      } catch (err) {
        console.error(err);
        toast.error(err.message || 'Error fetching analytics');
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();
  }, [user, navigate, API_URL]);

  // Date filtering logic based on period selector
  useEffect(() => {
    if (orders.length === 0) return;
    const range = periodRange(timeFilter, customStartDate, customEndDate);
    setFilteredOrders(orders.filter(order => inPeriod(order.createdAt, range)));
  }, [orders, timeFilter, customStartDate, customEndDate]);

  // Scroll to top automatically when navigating to any detail page or returning back
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [selectedOrderId, selectedCustomerEmail, selectedProductAnalyticsId, editingProductId]);

  // Date filter first, then search, then the status buttons
  const registryRange = periodRange(registryPeriod, registryStartDate, registryEndDate);
  const searchedRegistryOrders = orders.filter(order => {
    if (!inPeriod(order.createdAt, registryRange)) return false;
    if (!searchQuery.trim()) return true;
    
    const query = searchQuery.toLowerCase().trim();
    const address = parseAddress(order.address);
    
    const orderIdMatch = order.id.toString().includes(query) || `#${order.id}`.includes(query);
    const customerNameMatch = (order.user?.name?.toLowerCase().includes(query) || (address && address.fullName?.toLowerCase().includes(query)));
    const emailMatch = (order.user?.email?.toLowerCase().includes(query) || (address && address.email?.toLowerCase().includes(query)));
    const phoneMatch = address && address.mobileNumber ? address.mobileNumber.includes(query) : false;
    
    return orderIdMatch || customerNameMatch || emailMatch || phoneMatch;
  });

  // Number of (searched) orders per status, for the status filter buttons
  const registryStatusCounts = searchedRegistryOrders.reduce((counts, order) => {
    counts[order.status] = (counts[order.status] || 0) + 1;
    return counts;
  }, {});
  const isAbandonedView = statusFilter === ABANDONED_FILTER;
  const filteredAbandonedCheckouts = abandonedCheckouts.filter(checkout => {
    if (!inPeriod(checkout.createdAt, registryRange)) return false;
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    const a = checkout.address || {};
    return [a.fullName, a.email, a.mobileNumber, a.city].some(value => value?.toLowerCase().includes(query));
  });
  const filteredRegistryOrders = statusFilter === 'All'
    ? searchedRegistryOrders
    : searchedRegistryOrders.filter(order => order.status === statusFilter);

  // Bulk actions only ever apply to ticked orders that are visible with the current filters
  const selectedVisibleIds = filteredRegistryOrders.filter(order => selectedOrderIds.has(order.id)).map(order => order.id);
  const allVisibleSelected = filteredRegistryOrders.length > 0 && selectedVisibleIds.length === filteredRegistryOrders.length;
  const toggleOrderSelected = (orderId) => {
    setSelectedOrderIds(prev => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };
  const toggleAllVisibleSelected = () => {
    setSelectedOrderIds(allVisibleSelected ? new Set() : new Set(filteredRegistryOrders.map(order => order.id)));
  };

  // One PDF for all ticked orders ('invoices' or 'labels'), opened in a new tab for printing
  const handleBulkPdf = async (type) => {
    const ids = selectedVisibleIds;
    if (ids.length === 0) return;
    // Open the tab now, while still handling the click, so pop-up blockers allow it
    const printTab = window.open('', '_blank');
    setBulkAction(type);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/bulk/orders/${type}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ ids })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to create ${type === 'labels' ? 'shipping labels' : 'invoices'}`);
      }
      const url = URL.createObjectURL(await res.blob());
      if (printTab) {
        printTab.location.href = url;
      } else {
        // Pop-ups blocked: download the PDF instead
        const link = document.createElement('a');
        link.href = url;
        link.download = `${type === 'labels' ? 'Shipping-Labels' : 'Invoices'}-${ids.length}-orders.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
      toast.success(`${type === 'labels' ? 'Shipping labels' : 'Invoices'} ready for ${ids.length} order${ids.length === 1 ? '' : 's'}`);
    } catch (err) {
      printTab?.close();
      console.error(err);
      toast.error(err.message);
    } finally {
      setBulkAction(null);
    }
  };

  const handleBulkShip = async () => {
    const ids = selectedVisibleIds;
    if (ids.length === 0) return;
    setBulkAction('ship');
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/api/payment/admin/bulk/orders/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ ids, status: 'Shipped' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update orders');

      const updated = new Set(data.updatedIds);
      setOrders(prev => prev.map(order => updated.has(order.id) ? { ...order, status: 'Shipped' } : order));
      setSelectedOrderIds(new Set());
      const skipped = data.skippedIds.length;
      toast.success(`${updated.size} order${updated.size === 1 ? '' : 's'} marked as Shipped${skipped ? ` (${skipped} skipped: not PAID or Processing)` : ''}`);
    } catch (err) {
      console.error(err);
      toast.error(err.message);
    } finally {
      setBulkAction(null);
    }
  };

  const toggleOrderExpand = (orderId) => {
    setExpandedOrders(prev => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };

  const handleSendMessage = async (orderId) => {
    if (!adminMessage.trim()) {
      toast.error('Please enter a message.');
      return;
    }

    setSendingMessage(true);
    const token = localStorage.getItem('token');
    
    try {
      const response = await fetch(`${API_URL}/api/payment/admin/orders/${orderId}/send-message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ message: adminMessage })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to send message.');
      }

      toast.success('Message sent to customer email successfully! 📧');
      setAdminMessage('');

      // Update local orders list state to add the newly created message
      if (data.orderMessage) {
        setOrders(prevOrders => 
          prevOrders.map(o => {
            if (o.id === orderId) {
              const currentMessages = o.messages || [];
              return {
                ...o,
                messages: [data.orderMessage, ...currentMessages]
              };
            }
            return o;
          })
        );
      }
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'An error occurred while sending the message.');
    } finally {
      setSendingMessage(false);
    }
  };

  const startEditingAddress = (order) => {
    const parsed = parseAddress(order.address);
    setEditAddressForm({
      fullName: parsed.fullName || '',
      houseNo: parsed.houseNo || '',
      area: parsed.area || '',
      city: parsed.city || '',
      state: parsed.state || '',
      pincode: parsed.pincode || '',
      mobileNumber: parsed.mobileNumber || '',
      email: parsed.email || '',
      clientIp: parsed.clientIp || ''
    });
    setIsEditingAddress(true);
  };

  const handleAddressSave = async (orderId) => {
    const requiredFields = ['fullName', 'houseNo', 'area', 'city', 'state', 'pincode', 'mobileNumber', 'email'];
    for (const field of requiredFields) {
      if (!editAddressForm[field] || !editAddressForm[field].trim()) {
        toast.error(`Please fill out the ${field} field.`);
        return;
      }
    }
    const mobileNumber = normalizeIndianMobile(editAddressForm.mobileNumber);
    if (!mobileNumber) {
      toast.error(PHONE_ERROR);
      return;
    }

    setUpdatingAddress(true);
    const token = localStorage.getItem('token');

    try {
      const res = await fetch(`${API_URL}/api/payment/admin/orders/${orderId}/address`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ address: { ...editAddressForm, mobileNumber } })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update address');
      }

      setOrders(prevOrders => 
        prevOrders.map(o => o.id === orderId ? data.order : o)
      );
      
      toast.success('Shipping address updated successfully!');
      setIsEditingAddress(false);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error updating address');
    } finally {
      setUpdatingAddress(false);
    }
  };

  const startEditingProduct = (product) => {
    setEditingProductId(product.id);
    setEditProductForm({
      price: product.price,
      // The SpiceBox stock is typed in as a number of boxes
      stock: isBox(product) ? piecesIn(product.ownStock ?? product.stock, packsFor(product)[0].label) : product.stock !== undefined ? product.stock : 10.0,
      name: product.name,
      description: product.description,
      category: product.category,
      story: product.story || '',
      farmerId: product.farmerId ?? product.farmer?.id ?? 'sourced' // no farmer = sourced
    });
  };

  // A Spice Box price is worked out by the server from its spices, so its price box can't be typed in
  const editingProduct = products.find((p) => p.id === editingProductId);
  const editingBox = isBox(editingProduct);

  const handleProductSave = async (productId) => {
    if (editProductForm.price <= 0) {
      toast.error('Price must be greater than zero.');
      return;
    }
    if (editProductForm.stock < 0) {
      toast.error('Stock cannot be negative.');
      return;
    }

    setSavingProduct(true);
    const token = localStorage.getItem('token');
    
    try {
      const res = await fetch(`${API_URL}/api/products/${productId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          price: parseFloat(editProductForm.price),
          stock: editingBox ? Math.round(Number(editProductForm.stock) * packsFor(editingProduct)[0].kg * 1000) / 1000 : parseFloat(editProductForm.stock),
          name: editProductForm.name,
          description: editProductForm.description,
          category: editProductForm.category,
          story: editProductForm.story
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update product');
      }

      setProducts(prevProducts => 
        prevProducts.map(p => p.id === productId ? { ...p, ...data.product }
          : { ...p, price: data.boxes?.find((box) => box.id === p.id)?.price ?? p.price })
      );
      
      toast.success(`${editProductForm.name} updated successfully! 🌿`);
      // The SpiceBox price follows its spices (backend/utils/spiceBox.js)
      (data.boxes || []).filter((box) => box.id !== productId).forEach((box) => toast.success(`${box.name} price is now ${rupees(box.price)}`));
      setEditingProductId(null);

      // Read the list again: saving a spice can also change what the SpiceBox has in stock
      const prodRes = await fetch(`${API_URL}/api/products?includeOutOfStock=1`, { headers: { 'Authorization': `Bearer ${token}` } }).catch(() => null);
      if (prodRes?.ok) setProducts(await prodRes.json());
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error updating product');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleProductDelete = async (productId, productName) => {
    if (!window.confirm(`Are you absolutely sure you want to delete ${productName}? This will permanently remove it from the database and the catalog.`)) {
      return;
    }

    const token = localStorage.getItem('token');
    
    try {
      const res = await fetch(`${API_URL}/api/products/${productId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete product');
      }

      setProducts(prevProducts => prevProducts.filter(p => p.id !== productId));
      toast.success(`${productName} deleted successfully! 🗑️`);
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Error deleting product');
    }
  };



  const formatDate = (dateStr) => {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      month: 'short',
      day: 'numeric'
    });
  };

  // Orders that count as sales: paid and not refunded / cancelled
  const salesOrders = filteredOrders.filter(order => !NON_SALE_STATUSES.includes(order.status));

  // Sales Analytics figures for the selected period. Each card's tooltip explains its figure.
  const calculateMetrics = () => {
    const range = periodRange(timeFilter, customStartDate, customEndDate);
    const days = periodDays(range);

    let grossSales = 0;
    let chargedForShipping = 0;
    let worthOfCouponsUsed = 0;
    let itemsPurchased = 0;
    let kgPurchased = 0;
    for (const order of salesOrders) {
      const breakdown = orderBreakdown(order);
      grossSales += order.totalAmount;
      chargedForShipping += breakdown.shipping;
      worthOfCouponsUsed += breakdown.discount;
      for (const item of order.items) {
        itemsPurchased += item.quantity;
        kgPurchased += parseWeightToKg(item.weight) * item.quantity;
      }
    }
    // Prices include 5% GST (shipping too), so net = (gross - shipping) without the GST
    const netSales = (grossSales - chargedForShipping) / (1 + GST_RATE);

    const refundedOrders = filteredOrders.filter(order => REFUNDED_STATUSES.includes(order.status));
    const refunded = refundedOrders.reduce((sum, order) => sum + order.totalAmount, 0);

    return {
      days,
      grossSales,
      avgGrossDailySales: grossSales / days,
      netSales,
      avgNetDailySales: netSales / days,
      ordersPlaced: salesOrders.length,
      itemsPurchased,
      kgPurchased,
      refunded,
      refundedCount: refundedOrders.length,
      chargedForShipping,
      worthOfCouponsUsed
    };
  };

  const metrics = calculateMetrics();

  // Generate continuous SVG Graph coordinates based on daily/hourly group data
  const generateGraphData = () => {
    // Group orders by date or hour
    const grouped = {};
    const now = new Date();

    let isHourly = false;
    if (timeFilter === 'Today' || timeFilter === 'Yesterday') {
      isHourly = true;
    } else if (timeFilter === 'Custom' && customStartDate) {
      const start = new Date(customStartDate);
      const end = customEndDate ? new Date(customEndDate) : new Date();
      if (start.toDateString() === end.toDateString()) {
        isHourly = true;
      }
    }

    if (isHourly) {
      // 24 hours (12 AM to 11 PM)
      for (let h = 0; h < 24; h++) {
        const label = `${h.toString().padStart(2, '0')}:00`;
        grouped[label] = 0;
      }

      // Populate actual order volumes hourly
      salesOrders.forEach(order => {
        const orderDate = new Date(order.createdAt);
        const hourLabel = `${orderDate.getHours().toString().padStart(2, '0')}:00`;
        if (grouped[hourLabel] !== undefined) {
          grouped[hourLabel] += order.totalAmount;
        }
      });
    } else {
      // Daily grouping
      if (timeFilter === 'Custom' && customStartDate) {
        const start = new Date(customStartDate);
        start.setHours(0, 0, 0, 0);
        const end = customEndDate ? new Date(customEndDate) : new Date();
        end.setHours(23, 59, 59, 999);

        const diffTime = Math.abs(end - start);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;

        // Generate each day in the custom range
        for (let i = 0; i < diffDays; i++) {
          const d = new Date(start);
          d.setDate(start.getDate() + i);
          grouped[d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })] = 0;
        }
      } else {
        // Preset timeFilters ('Last 7 days', 'This month', 'Last month', 'Year')
        let numDays = 7;
        if (timeFilter === 'Last 7 days') numDays = 7;
        else if (timeFilter === 'This month') numDays = now.getDate();
        else if (timeFilter === 'Last month') {
          const lastDayOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
          numDays = lastDayOfLastMonth;
        } else numDays = 30; // Fallback to 30 days for year/large ranges for clean layout

        for (let i = numDays - 1; i >= 0; i--) {
          const d = new Date();
          if (timeFilter === 'Last month') {
            d.setMonth(now.getMonth() - 1);
            d.setDate(i + 1);
          } else {
            d.setDate(now.getDate() - i);
          }
          grouped[d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })] = 0;
        }
      }

      // Populate actual order volumes daily
      salesOrders.forEach(order => {
        const dayLabel = new Date(order.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
        if (grouped[dayLabel] !== undefined) {
          grouped[dayLabel] += order.totalAmount;
        }
      });
    }

    const dataPoints = Object.keys(grouped).map(date => ({
      date,
      value: grouped[date]
    }));

    // SVG scaling calculations
    const svgWidth = 700;
    const svgHeight = 350;
    const padding = { top: 40, right: 30, bottom: 40, left: 60 };
    
    const maxValue = Math.max(...dataPoints.map(d => d.value), 1000); // minimum scale limit ₹1000
    
    const getX = (index) => {
      const totalPoints = dataPoints.length;
      return padding.left + (index / (totalPoints - 1 || 1)) * (svgWidth - padding.left - padding.right);
    };
    
    const getY = (val) => {
      return svgHeight - padding.bottom - (val / maxValue) * (svgHeight - padding.top - padding.bottom);
    };

    // Construct SVG path strings
    let pathD = '';
    let areaD = '';

    if (dataPoints.length > 0) {
      dataPoints.forEach((pt, idx) => {
        const x = getX(idx);
        const y = getY(pt.value);
        if (idx === 0) {
          pathD = `M ${x} ${y}`;
          areaD = `M ${x} ${svgHeight - padding.bottom} L ${x} ${y}`;
        } else {
          pathD += ` L ${x} ${y}`;
          areaD += ` L ${x} ${y}`;
        }
      });
      areaD += ` L ${getX(dataPoints.length - 1)} ${svgHeight - padding.bottom} Z`;
    }

    return {
      dataPoints,
      pathD,
      areaD,
      getX,
      getY,
      svgWidth,
      svgHeight,
      padding,
      maxValue
    };
  };

  const productRange = periodRange(productPeriod, productStartDate, productEndDate);
  // Sales only, as in Sales Analytics: Cancelled, Refunded, Failed and Pending Payment orders are left out
  const productPeriodOrders = orders.filter(order => inPeriod(order.createdAt, productRange) && !NON_SALE_STATUSES.includes(order.status));

  const calculateProductAnalytics = () => {
    const productStats = {};

    products.forEach(p => {
      productStats[p.id] = {
        id: p.id,
        name: p.name,
        category: p.category,
        price: p.price,
        slug: p.slug,
        stock: p.stock,
        ownStock: p.ownStock,
        image: p.images && p.images.length > 0 ? p.images[0] : '/images/placeholder.jpg',
        quantitySold: 0,
        gramsSold: 0,
        revenue: 0,
        weights: {},
        ordersCount: 0
      };
    });

    productPeriodOrders.forEach(order => {
      order.items.forEach(item => {
        const prodId = item.productId;
        if (!prodId) return;
        
        if (!productStats[prodId]) {
          productStats[prodId] = {
            id: prodId,
            name: item.productName || 'Deleted Product',
            category: 'N/A',
            price: item.price,
            stock: 0,
            image: item.productImage || '/images/placeholder.jpg',
            quantitySold: 0,
            gramsSold: 0,
            revenue: 0,
            weights: {},
            ordersCount: 0
          };
        }

        const stats = productStats[prodId];
        stats.quantitySold += item.quantity;
        stats.gramsSold += Math.round(packKg(item.weight) * 1000) * item.quantity;
        stats.revenue += item.price * item.quantity;
        stats.ordersCount += 1;

        if (item.weight) {
          stats.weights[item.weight] = (stats.weights[item.weight] || 0) + item.quantity;
        }
      });
    });

    return Object.values(productStats).map(stats => {
      let topWeight = 'N/A';
      let maxWeightQty = 0;
      Object.entries(stats.weights).forEach(([w, qty]) => {
        if (qty > maxWeightQty) {
          maxWeightQty = qty;
          topWeight = w;
        }
      });

      return {
        ...stats,
        topWeight
      };
    }).sort((a, b) => b.revenue - a.revenue);
  };

  // Who placed an order, for Customer Analytics: one customer per email (a member's account email),
  // or per mobile number for manual orders entered without an email
  const customerOf = (order) => {
    const address = parseAddress(order.address) || {};
    const member = Boolean(order.userId && order.user?.email);
    const email = String((member ? order.user.email : address.email) || '').toLowerCase().trim();
    const phone = normalizeIndianMobile(address.mobileNumber) || '';
    const name = String((member ? order.user.name : address.fullName) || '').trim();
    return { key: email || (phone ? `phone:${phone}` : ''), email, phone, name };
  };
  // Cancelled, refunded, failed and unpaid orders are not purchases
  const customerOrdersOf = () => orders.filter(order => !NON_SALE_STATUSES.includes(order.status));

  const calculateCustomerAnalytics = () => {
    const customers = {};

    customerOrdersOf().forEach(order => {
      const { key, email, phone, name } = customerOf(order);
      if (!key) return;

      if (!customers[key]) {
        customers[key] = {
          key,
          name: name || 'Anonymous Guest',
          email,
          phone,
          ordersCount: 0,
          totalSpent: 0,
          lastOrderDate: order.createdAt,
          isRegistered: !!order.userId
        };
      }

      const cust = customers[key];
      cust.ordersCount += 1;
      cust.totalSpent += order.totalAmount;
      if (new Date(order.createdAt) >= new Date(cust.lastOrderDate)) {
        cust.lastOrderDate = order.createdAt;
        if (phone) cust.phone = phone; // the number on their latest order
      }
      if (!cust.phone) cust.phone = phone;
      if (order.userId) {
        cust.isRegistered = true;
      }
      if (name && cust.name === 'Anonymous Guest') {
        cust.name = name;
      }
    });

    return Object.values(customers).map(cust => {
      let tag = 'New';
      let tagColor = 'bg-blue-50 text-blue-700 border-blue-200';
      
      if (cust.ordersCount > 5) {
        tag = 'Regular Customer';
        tagColor = 'bg-purple-50 text-purple-700 border-purple-200';
      } else if (cust.ordersCount >= 2) {
        tag = 'Returner';
        tagColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      }

      return {
        ...cust,
        tag,
        tagColor
      };
    }).sort((a, b) => b.totalSpent - a.totalSpent);
  };

  const getCustomerDetailData = (customerKey) => {
    const customerOrders = customerOrdersOf().filter(order => customerOf(order).key === customerKey);
    const latest = [...customerOrders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map(customerOf).find(c => c.phone) || {};

    const totalSpent = customerOrders.reduce((sum, o) => sum + o.totalAmount, 0);
    const ordersCount = customerOrders.length;
    const name = customerOrders[0]?.user?.name || parseAddress(customerOrders[0]?.address).fullName || 'Customer';

    // Group purchases by product
    const productCounts = {};
    customerOrders.forEach(o => {
      o.items.forEach(item => {
        const prodName = item.productName || (item.product && item.product.name) || 'Unknown Product';
        productCounts[prodName] = (productCounts[prodName] || 0) + item.quantity;
      });
    });

    const topProducts = Object.entries(productCounts)
      .map(([name, qty]) => ({ name, qty }))
      .sort((a, b) => b.qty - a.qty);

    return {
      name,
      email: customerOrders.map(customerOf).find(c => c.email)?.email || '',
      phone: latest.phone || '',
      totalSpent,
      ordersCount,
      orders: customerOrders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
      topProducts
    };
  };

  const getProductDetailData = (productId) => {
    const product = products.find(p => p.id === productId) || {};
    
    // Filter orders that contain this product
    const productOrders = [];
    orders.forEach(order => {
      const matchingItems = order.items.filter(item => item.productId === productId);
      if (matchingItems.length > 0) {
        matchingItems.forEach(item => {
          let customerName = order.user?.name;
          let customerEmail = order.user?.email;
          try {
            const addr = parseAddress(order.address);
            customerName = addr.fullName || customerName;
            customerEmail = addr.email || customerEmail;
          } catch (e) {}

          productOrders.push({
            orderId: order.id,
            date: order.createdAt,
            customerName: customerName || 'Guest Customer',
            customerEmail: customerEmail || '',
            quantity: item.quantity,
            weight: item.weight,
            price: item.price,
            total: item.price * item.quantity,
            status: order.status
          });
        });
      }
    });

    const totalRevenue = productOrders.reduce((sum, o) => sum + o.total, 0);
    const totalUnitsSold = productOrders.reduce((sum, o) => sum + o.quantity, 0);
    
    // Group weight selections
    const weightStats = {};
    productOrders.forEach(o => {
      weightStats[o.weight] = (weightStats[o.weight] || 0) + o.quantity;
    });

    return {
      product,
      orders: productOrders.sort((a, b) => new Date(b.date) - new Date(a.date)),
      totalRevenue,
      totalUnitsSold,
      weightStats
    };
  };

  const graph = generateGraphData();

  // Before an order becomes Cancelled or Refunded. Shown on both the Order Registry and the order details page.
  const closingRefund = closingOrder?.status === 'Refunded';
  const updateClosing = (changes) => setClosingOrder(o => ({ ...o, ...changes }));
  const closingModal = closingOrder && (
      <div
        className="fixed inset-0 z-50 m-0 flex items-center justify-center bg-black/40 px-4"
        onClick={() => !closingOrder.saving && setClosingOrder(null)}
      >
        <form
          role="dialog"
          aria-modal="true"
          aria-labelledby="closing-title"
          className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl p-6 sm:p-8"
          onClick={(e) => e.stopPropagation()}
          onSubmit={handleCloseOrder}
        >
          <h3 id="closing-title" className="text-lg font-black text-gray-900 mb-1">
            {closingRefund ? `Mark order #${closingOrder.id} as refunded?` : `Cancel order #${closingOrder.id}?`}
          </h3>
          <p className="text-sm text-gray-500 mb-4">{closingOrder.customerName} · {rupeesPaise(closingOrder.total)} paid</p>
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl p-3 mb-5">
            <strong>This does not send any money.</strong>{' '}
            {closingRefund
              ? `${closingOrder.byHand ? 'Send the money back to the customer' : 'Refund it in Razorpay'} first, then continue here.`
              : closingOrder.byHand ? 'If you owe a refund, send it to the customer yourself.' : 'If you owe a refund, make it in Razorpay.'}
          </p>
          <label className={`flex items-start gap-3 text-sm text-gray-700 mb-4 ${closingOrder.email ? 'cursor-pointer' : ''}`}>
            <input
              type="checkbox"
              checked={closingOrder.notify}
              disabled={!closingOrder.email}
              onChange={(e) => updateClosing({ notify: e.target.checked })}
              className="mt-0.5 w-4 h-4 accent-emerald-600"
            />
            <span className="min-w-0">
              <span className="font-bold">Email the customer</span>
              <span className="block text-xs text-gray-500 break-words">{closingOrder.email || 'No email address on this order'}</span>
            </span>
          </label>
          {closingOrder.notify && (
            <>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2" htmlFor="closing-amount">
                {closingRefund ? 'Amount you refunded' : 'Refund the email promises'}
              </label>
              <div className="flex items-center border border-gray-300 rounded-xl focus-within:ring-2 focus-within:ring-emerald-500 overflow-hidden">
                <span className="pl-3 text-base font-bold text-gray-500">₹</span>
                <input
                  id="closing-amount"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  max={closingOrder.total}
                  step="0.01"
                  required={closingRefund}
                  value={closingOrder.amount}
                  onChange={(e) => updateClosing({ amount: e.target.value })}
                  className="w-full p-3 text-base font-bold text-gray-900 outline-none"
                />
              </div>
              <p className={`text-xs mt-2 mb-4 ${closingRefund && !closingOrder.amount.trim() ? 'text-red-600 font-bold' : 'text-gray-500'}`}>
                {closingRefund
                  ? closingOrder.amount.trim()
                    ? 'The email says it is on its way, usually 5–7 working days.'
                    : 'Enter the amount you refunded. The email cannot go out without it.'
                  : closingOrder.amount.trim()
                    ? 'The email says you will send it within 2 working days, as your Refund Policy does.'
                    : 'Left empty: the email says you will write about the payment separately.'}
              </p>
              <label className="block text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2" htmlFor="closing-note">Note to the customer (optional)</label>
              <textarea
                id="closing-note"
                rows={2}
                maxLength={300}
                value={closingOrder.note}
                onChange={(e) => updateClosing({ note: e.target.value })}
                placeholder={closingRefund ? 'e.g. Sorry about the torn pouch.' : 'e.g. As you asked, we have cancelled your order.'}
                className="w-full text-sm p-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </>
          )}
          <div className="flex flex-wrap justify-end gap-3 mt-5">
            <button
              type="button"
              onClick={() => setClosingOrder(null)}
              disabled={closingOrder.saving}
              className="px-4 py-2 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              Go back
            </button>
            <button
              type="submit"
              disabled={closingOrder.saving}
              className={`px-4 py-2 rounded-xl text-sm font-bold text-white transition-colors disabled:opacity-50 ${closingRefund ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'}`}
            >
              {closingOrder.saving ? 'Saving...' : `${closingRefund ? 'Mark refunded' : 'Cancel order'}${closingOrder.notify ? ' and email' : ''}`}
            </button>
          </div>
        </form>
      </div>
  );

  // Courier tracking number pop-up. Shown on both the Order Registry and the order details page.
  const trackingModal = trackingEdit && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
        onClick={() => !savingTracking && setTrackingEdit(null)}
      >
        <form
          role="dialog"
          aria-modal="true"
          aria-labelledby="tracking-title"
          className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 sm:p-8"
          onClick={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveTracking();
          }}
        >
          <h3 id="tracking-title" className="text-lg font-black text-gray-900 mb-1">Shipment tracking · Order #{trackingEdit.id}</h3>
          <p className="text-sm text-gray-500 mb-5">{trackingEdit.customerName}</p>
          <p className="block text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2" id="courier-label">Courier</p>
          <div className="grid grid-cols-3 gap-2 mb-4" role="radiogroup" aria-labelledby="courier-label">
            {CARRIERS.map(carrier => (
              <button
                key={carrier.id}
                type="button"
                role="radio"
                aria-checked={trackingEdit.carrier === carrier.id}
                onClick={() => setTrackingEdit(t => ({ ...t, carrier: carrier.id }))}
                className={`text-xs font-black px-2 py-2.5 rounded-xl border transition-all ${
                  trackingEdit.carrier === carrier.id
                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                    : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {carrier.name}
              </button>
            ))}
          </div>
          <label className="block text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2" htmlFor="tracking-number">
            {carrierById(trackingEdit.carrier).numberLabel}
          </label>
          <input
            id="tracking-number"
            type="text"
            autoFocus
            value={trackingEdit.value}
            onChange={(e) => setTrackingEdit(t => ({ ...t, value: e.target.value.toUpperCase() }))}
            placeholder={`e.g. ${carrierById(trackingEdit.carrier).example}`}
            className="w-full font-mono text-base tracking-wider p-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none mb-4"
          />
          <label className="flex items-center gap-3 text-sm text-gray-700 mb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={trackingEdit.markShipped}
              onChange={(e) => setTrackingEdit(t => ({ ...t, markShipped: e.target.checked }))}
              disabled={!['PAID', 'Processing'].includes(trackingEdit.status)}
              className="w-4 h-4 accent-emerald-600"
            />
            <span>
              Mark order as <strong>Shipped</strong>
              {!['PAID', 'Processing'].includes(trackingEdit.status) && (
                <span className="text-xs text-gray-400"> (currently {trackingEdit.status})</span>
              )}
            </span>
          </label>
          <label className="flex items-center gap-3 text-sm text-gray-700 mb-6 cursor-pointer">
            <input
              type="checkbox"
              checked={trackingEdit.notifyCustomer}
              onChange={(e) => setTrackingEdit(t => ({ ...t, notifyCustomer: e.target.checked }))}
              className="w-4 h-4 accent-emerald-600"
            />
            <span>Email the tracking number to the customer</span>
          </label>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setTrackingEdit(null)}
              disabled={savingTracking}
              className="px-4 py-2 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingTracking}
              className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors disabled:opacity-50"
            >
              {savingTracking ? 'Saving...' : trackingEdit.value.trim() ? 'Save tracking' : 'Remove tracking'}
            </button>
          </div>
        </form>
      </div>
  );

  const delhiveryQuote = delhiveryShip?.quote;
  const delhiveryModal = delhiveryShip && (() => {
    const d = delhiveryShip;
    const grams = Number(d.grams);
    const box = [Number(d.l), Number(d.b), Number(d.h)];
    const valid = grams >= 10 && box.every(n => n >= 1);
    const volumetric = valid ? Math.round((box[0] * box[1] * box[2]) / 5) : 0;
    // The price shown is for what was last asked; asks again when weight or box changed
    const asked = delhiveryQuote && String(delhiveryQuote.grams) === String(Math.round(grams)) && delhiveryQuote.box.join('x') === box.map(Math.round).join('x');
    const update = (changes) => setDelhiveryShip(x => ({ ...x, ...changes }));
    const numberBox = (field, label, unit) => (
      <label className="block">
        <span className="block text-[10px] font-black uppercase tracking-widest text-gray-500 mb-1">{label}</span>
        <span className="flex items-center border border-gray-300 rounded-xl focus-within:ring-2 focus-within:ring-emerald-500 overflow-hidden">
          <input type="number" min="1" inputMode="numeric" value={d[field]} onChange={(e) => update({ [field]: e.target.value })} className="w-full p-2.5 text-base font-bold text-gray-900 outline-none" />
          <span className="pr-3 text-xs font-bold text-gray-400">{unit}</span>
        </span>
      </label>
    );
    return (
      <div className="fixed inset-0 z-50 m-0 flex items-center justify-center bg-black/40 px-4" onClick={() => !d.shipping && setDelhiveryShip(null)}>
        <div role="dialog" aria-modal="true" aria-labelledby="delhivery-title" className="w-full max-w-lg bg-white rounded-3xl shadow-2xl p-6 sm:p-8 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
          <h3 id="delhivery-title" className="text-lg font-black text-gray-900 mb-1">Ship via Delhivery · Order #{d.id}</h3>
          <p className="text-sm text-gray-500 mb-5">{d.customerName}{delhiveryQuote ? ` · ${delhiveryQuote.city ? `${delhiveryQuote.city} ` : ''}${delhiveryQuote.pin}` : ''}</p>

          {d.grams === '' && d.loading ? (
            <p className="text-sm text-gray-500 py-6 text-center">Getting the weight and Delhivery's prices...</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 mb-3">
                {numberBox('grams', 'Weight (spices + packaging)', 'g')}
              </div>
              <div className="flex items-end justify-between gap-2 mb-1">
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">Box size</p>
                <button type="button" onClick={() => { const [l, b, h] = boxForGrams(grams || 1); update({ l: String(l), b: String(b), h: String(h) }); }} disabled={!(grams >= 10)}
                  className="text-xs font-bold text-emerald-700 hover:underline disabled:opacity-40">Size box from weight</button>
              </div>
              <div className="grid grid-cols-3 gap-2 mb-2">
                {numberBox('l', 'Length', 'cm')}
                {numberBox('b', 'Breadth', 'cm')}
                {numberBox('h', 'Height', 'cm')}
              </div>
              {valid && (
                <p className={`text-xs mb-4 ${volumetric > grams ? 'text-amber-700 font-bold' : 'text-gray-500'}`}>
                  Volumetric weight {volumetric} g (L × B × H ÷ 5000).{' '}
                  {volumetric > grams ? `More than the weight: Delhivery will charge for ${volumetric} g. Use a smaller box or "Size box from weight".` : `Charged for the weight, ${Math.round(grams)} g.`}
                </p>
              )}

              <p className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2" id="delhivery-mode">Delivery and price (Delhivery, incl. GST)</p>
              {asked ? (
                <div className="grid grid-cols-2 gap-2 mb-4" role="radiogroup" aria-labelledby="delhivery-mode">
                  {[['S', 'Surface'], ['E', 'Express']].map(([mode, name]) => {
                    const price = delhiveryQuote.prices?.[mode];
                    return (
                      <button key={mode} type="button" role="radio" aria-checked={d.mode === mode} onClick={() => update({ mode })} disabled={!price}
                        className={`text-left px-3 py-3 rounded-xl border transition-all disabled:opacity-40 ${d.mode === mode ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
                        <span className="block text-xs font-black uppercase tracking-wider">{name}</span>
                        <span className="block text-xl font-black">{price ? rupees(price.total) : 'n/a'}</span>
                        {price?.zone && <span className={`block text-[11px] ${d.mode === mode ? 'text-emerald-100' : 'text-gray-400'}`}>Zone {price.zone} · {delhiveryQuote.chargeableGrams} g</span>}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <button type="button" onClick={() => loadDelhiveryQuote(d.id, { grams: Math.round(grams), l: Math.round(box[0]), b: Math.round(box[1]), h: Math.round(box[2]) })} disabled={!valid || d.loading}
                  className="w-full mb-4 py-3 rounded-xl border-2 border-dashed border-emerald-300 text-sm font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40">
                  {d.loading ? 'Getting prices...' : 'Get price for this weight and box'}
                </button>
              )}
            </>
          )}

          {d.error && <p className="text-sm font-semibold text-red-700 bg-red-50 border border-red-100 rounded-xl p-3 mb-4" role="alert">{d.error}</p>}
          <p className="text-xs text-gray-500 mb-5">Ship now books it in Delhivery One straight away (AWB generated, wallet charged), marks the order Shipped and emails the customer the tracking number. Pickup is booked in Delhivery One.</p>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setDelhiveryShip(null)} disabled={d.shipping} className="px-4 py-2 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50">Cancel</button>
            <button type="button" onClick={handleShipWithDelhivery} disabled={!asked || !valid || d.loading || d.shipping || !delhiveryQuote?.prices?.[d.mode]}
              className="px-5 py-2 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-700 transition-colors disabled:opacity-50">
              {d.shipping ? 'Shipping...' : `Ship now${asked && delhiveryQuote.prices?.[d.mode] ? ` · ${rupees(delhiveryQuote.prices[d.mode].total)}` : ''}`}
            </button>
          </div>
        </div>
      </div>
    );
  })();

  const selectedOrder = orders.find(o => o.id === selectedOrderId);

  if (selectedOrderId && selectedOrder) {
    const address = parseAddress(selectedOrder.address);
    const orderDate = new Date(selectedOrder.createdAt);
    const formattedDate = orderDate.toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
    const formattedTime = orderDate.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    const recipientEmail = address.email || selectedOrder.user?.email || 'No email provided';
    const customerName = String(address.fullName || selectedOrder.user?.name || '').trim();

    return (
      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20 min-h-[85vh] animate-fadeIn">
        {/* Back Button */}
        <button
          onClick={() => {
            setSelectedOrderId(null);
            setAdminMessage('');
            setIsEditingAddress(false);
            setEditAddressForm(null);
          }}
          className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-gray-500 hover:text-emerald-700 transition-colors mb-8"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </button>

        {/* Order Header info */}
        <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-6 mb-8">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">
                Order #{selectedOrder.id}
                {customerName && <span className="text-gray-400 font-bold"> · {customerName}</span>}
              </h2>
              <div className="relative inline-flex items-center">
                <select
                  value={selectedOrder.status}
                  onChange={(e) => handleStatusChange(selectedOrder.id, e.target.value)}
                  className={`appearance-none inline-flex items-center text-[10px] font-black uppercase tracking-wider px-3 py-1.5 pr-8 rounded-full border cursor-pointer focus:outline-none transition-all shadow-sm ${
                    statusStyles[selectedOrder.status] || 'bg-emerald-50 text-emerald-700 border-emerald-150'
                  }`}
                >
                  {orderStatuses.map(status => <option key={status} value={status}>{status}</option>)}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center px-1 text-gray-500">
                  <ChevronDown size={12} />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-400 font-bold mt-2">
              <Calendar size={14} className="text-gray-400" />
              <span>{formattedDate}</span>
              <span className="text-gray-300">•</span>
              <Clock size={14} className="text-gray-400" />
              <span>{formattedTime}</span>
            </div>
            {canShipWithDelhivery(selectedOrder) && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {/* It ships to the saved address, so not while the address is being edited */}
                <button
                  type="button"
                  onClick={() => openDelhiveryShip(selectedOrder, customerName)}
                  disabled={isEditingAddress}
                  title={isEditingAddress ? 'Save or cancel the address changes first' : "See the weight, box and Delhivery's price, then ship it with Delhivery"}
                  className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wider text-white bg-red-600 hover:bg-red-700 px-4 py-2.5 rounded-xl shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Truck size={16} aria-hidden="true" /> Ship via Delhivery
                </button>
                {isEditingAddress && <span className="text-xs font-bold text-gray-500">Save or cancel the address changes first</span>}
                {plannedCarrier(selectedOrder.address) === 'india-post' && (
                  <span
                    title="Delhivery doesn't deliver to this PIN code. Send it by India Post, then add the tracking number."
                    className="text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg"
                  >
                    Send by India Post
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="text-left md:text-right">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Total Transaction Amount</span>
            <span className="text-2xl font-black text-emerald-600 tracking-tight mt-1 block">{rupeesPaise(selectedOrder.totalAmount)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Order Details & Summary (2 cols on lg) */}
          <div className="lg:col-span-2 space-y-8">
            
            {/* Products Card */}
            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
              <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-6">Line Items Details</h3>
              <div className="divide-y divide-gray-100">
                {selectedOrder.items.map((item) => {
                  const itemImage = item.productImage || (item.product && item.product.images && item.product.images[0]);
                  return (
                    <div key={item.id} className="py-4 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <div className="w-16 h-16 rounded-2xl bg-gray-50 border border-gray-100 flex items-center justify-center overflow-hidden shrink-0">
                          {itemImage ? (
                            <img src={itemImage} alt={item.productName} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[10px] font-black text-emerald-800 uppercase bg-emerald-50 px-2 py-1 rounded">{item.weight}</span>
                          )}
                        </div>
                        <div className="flex flex-col">
                          <span className="text-sm font-extrabold text-gray-800 leading-snug">{item.productName || (item.product ? item.product.name : 'Unknown Product')}</span>
                          <span className="text-sm font-black text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md w-fit mt-1">{item.weight}</span>
                          <span className="text-xs text-gray-400 font-bold mt-1">Qty: {item.quantity} × {rupeesPaise(item.price)}</span>
                          {/* What the packer puts in the parcel for this line */}
                          <span className="mt-2 w-fit text-xs font-black text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                            Pack: {item.quantity} × {item.weight} = {formatPackWeight(parseWeightToKg(item.weight) * item.quantity)}
                          </span>
                        </div>
                      </div>
                      <span className="text-sm font-black text-gray-800">{rupeesPaise(item.price * item.quantity)}</span>
                    </div>
                  );
                })}
              </div>
              {/* Whole parcel: number of pouches and total spice weight */}
              {(() => {
                const packs = selectedOrder.items.reduce((sum, item) => sum + item.quantity, 0);
                const kg = selectedOrder.items.reduce((sum, item) => sum + parseWeightToKg(item.weight) * item.quantity, 0);
                return (
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-800">Total to ship</span>
                    <span className="text-sm font-black text-amber-900">
                      {packs} {packs === 1 ? 'pack' : 'packs'} · {formatPackWeight(kg)}
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* Prices, coupon, shipping, GST computation, courier and payment reference.
                Keyed on tracking so it reloads after the tracking number changes. */}
            <OrderBreakdown
              key={`${selectedOrder.id}-${selectedOrder.trackingNumber || ''}-${selectedOrder.shippingCarrier || ''}`}
              apiUrl={API_URL}
              orderId={selectedOrder.id}
              trackingLabel={selectedOrder.trackingNumber ? 'Edit tracking' : '+ Add tracking'}
              onEditTracking={() => setTrackingEdit(selectedOrder.trackingNumber
                ? { id: selectedOrder.id, customerName: selectedOrder.user?.name || address.fullName || 'Guest', status: selectedOrder.status, carrier: carrierById(selectedOrder.shippingCarrier).id, value: selectedOrder.trackingNumber, markShipped: ['PAID', 'Processing'].includes(selectedOrder.status), notifyCustomer: ['PAID', 'Processing'].includes(selectedOrder.status) }
                : { id: selectedOrder.id, customerName: selectedOrder.user?.name || address.fullName || 'Guest', status: selectedOrder.status, carrier: CARRIERS[0].id, value: '', markShipped: true, notifyCustomer: true })}
            />
            {trackingModal}
            {delhiveryModal}
            {closingModal}

            {/* Recipient Shipping Details Card */}
            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest">Delivery Details</h3>
                {!isEditingAddress ? (
                  <button
                    onClick={() => startEditingAddress(selectedOrder)}
                    className="text-[10px] font-black uppercase tracking-wider text-emerald-600 hover:text-emerald-700 hover:underline transition-colors"
                  >
                    Edit Address
                  </button>
                ) : null}
              </div>

              {isEditingAddress && editAddressForm ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Recipient Name</label>
                      <input
                        type="text"
                        value={editAddressForm.fullName}
                        onChange={(e) => setEditAddressForm(prev => ({ ...prev, fullName: e.target.value }))}
                        className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        placeholder="Recipient Name"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Contact Phone</label>
                      <input
                        type="text"
                        value={editAddressForm.mobileNumber}
                        onChange={(e) => setEditAddressForm(prev => ({ ...prev, mobileNumber: e.target.value }))}
                        className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        placeholder="Contact Phone"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Recipient Email (for notifications)</label>
                    <input
                      type="email"
                      value={editAddressForm.email || ''}
                      onChange={(e) => setEditAddressForm(prev => ({ ...prev, email: e.target.value }))}
                      className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                      placeholder="Recipient Email"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">House No / Flat / Building</label>
                      <input
                        type="text"
                        value={editAddressForm.houseNo}
                        onChange={(e) => setEditAddressForm(prev => ({ ...prev, houseNo: e.target.value }))}
                        className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        placeholder="House No"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Area / Street / Sector</label>
                      <input
                        type="text"
                        value={editAddressForm.area}
                        onChange={(e) => setEditAddressForm(prev => ({ ...prev, area: e.target.value }))}
                        className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        placeholder="Area"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">City</label>
                      <input
                        type="text"
                        value={editAddressForm.city}
                        onChange={(e) => setEditAddressForm(prev => ({ ...prev, city: e.target.value }))}
                        className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        placeholder="City"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">State</label>
                      <input
                        type="text"
                        value={editAddressForm.state}
                        onChange={(e) => setEditAddressForm(prev => ({ ...prev, state: e.target.value }))}
                        className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        placeholder="State"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Pincode</label>
                      <input
                        type="text"
                        value={editAddressForm.pincode}
                        onChange={(e) => setEditAddressForm(prev => ({ ...prev, pincode: e.target.value }))}
                        className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl p-3 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        placeholder="Pincode"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      onClick={() => setIsEditingAddress(false)}
                      disabled={updatingAddress}
                      className="text-xs font-black uppercase tracking-wider px-4 py-2.5 rounded-full border border-gray-200 bg-white hover:bg-gray-50 text-gray-500 transition-all"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => handleAddressSave(selectedOrder.id)}
                      disabled={updatingAddress}
                      className="text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white transition-all flex items-center gap-1.5 shadow-sm"
                    >
                      {updatingAddress ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm font-bold text-gray-800">
                  <div className="space-y-4">
                    <div className="flex items-start gap-3">
                      <MapPin className="text-gray-400 shrink-0 mt-0.5" size={18} />
                      <div className="space-y-1">
                        <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Recipient Name</span>
                        <span className="text-sm font-bold text-gray-800">{address.fullName || 'Valued Customer'}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <div className="w-[18px] shrink-0" />
                      <div className="space-y-1">
                        <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Address</span>
                        <p className="text-xs font-semibold text-gray-600 leading-relaxed">
                          {address.houseNo}, {address.area}<br />
                          {address.city}, {address.state} - {address.pincode}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-start gap-3">
                      <Mail className="text-gray-400 shrink-0 mt-0.5" size={18} />
                      <div className="space-y-1">
                        <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Checkout Email</span>
                        <span className="text-xs font-bold text-gray-700">{recipientEmail}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <Globe className="text-gray-400 shrink-0 mt-0.5" size={18} />
                      <div className="space-y-1">
                        <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Customer IP Address</span>
                        <span className="text-xs font-bold text-gray-700 font-mono">{address.clientIp || '117.206.18.22'}</span>
                      </div>
                    </div>
                    {address.mobileNumber && (
                      <div className="flex items-start gap-3">
                        <div className="w-[18px] shrink-0" />
                        <div className="space-y-1">
                          <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Contact Phone</span>
                          {(() => {
                            // Call and WhatsApp the customer (same as the Order Registry)
                            const phoneDigits = normalizeIndianMobile(address.mobileNumber);
                            const customerName = selectedOrder.user?.name || address.fullName || 'Guest';
                            return (
                              <div className="flex items-center gap-2">
                                <a href={`tel:${phoneDigits ? `+91${phoneDigits}` : address.mobileNumber}`} className="text-xs font-bold text-gray-700 hover:text-emerald-600">{address.mobileNumber}</a>
                                {phoneDigits && (
                                  <a
                                    href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(`Hi ${customerName}, this is Idukki Origins about your order #${selectedOrder.id}. `)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Chat with ${customerName} on WhatsApp`}
                                    className="text-[9px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full hover:bg-emerald-100"
                                  >
                                    WhatsApp
                                  </a>
                                )}
                                {phoneDigits && ['PAID', 'Processing', 'On Hold'].includes(selectedOrder.status) && (
                                  <a
                                    href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(processingWhatsappMessage(selectedOrder, customerName))}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Tell ${customerName} on WhatsApp that their order is being packed`}
                                    className="text-[9px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-full hover:bg-amber-100"
                                  >
                                    Packing
                                  </a>
                                )}
                                {phoneDigits && selectedOrder.status === 'Shipped' && (
                                  <a
                                    href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(shippedWhatsappMessage(selectedOrder, customerName))}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Tell ${customerName} on WhatsApp that their order has shipped${selectedOrder.trackingNumber ? ', with the tracking number' : ' (no tracking number added yet)'}`}
                                    className="text-[9px] font-black uppercase tracking-wider text-sky-800 bg-sky-50 border border-sky-100 px-2 py-0.5 rounded-full hover:bg-sky-100"
                                  >
                                    Shipped
                                  </a>
                                )}
                                {phoneDigits && selectedOrder.status === 'Delivered' && (
                                  <a
                                    href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(deliveredWhatsappMessage(selectedOrder, customerName))}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Tell ${customerName} on WhatsApp that their order has been delivered`}
                                    className="text-[9px] font-black uppercase tracking-wider text-violet-800 bg-violet-50 border border-violet-100 px-2 py-0.5 rounded-full hover:bg-violet-100"
                                  >
                                    Delivered
                                  </a>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Order history: status changes, stock taken and returned, emails, tracking.
                Keyed on what can change here so it reloads after each change. */}
            <OrderHistory
              key={`${selectedOrder.id}-${selectedOrder.status}-${selectedOrder.trackingNumber || ''}-${selectedOrder.shippingCarrier || ''}-${selectedOrder.address}-${selectedOrder.messages?.length || 0}-${historyVersion}`}
              apiUrl={API_URL}
              orderId={selectedOrder.id}
            />

          </div>

          {/* Admin Messaging sidebar (1 col on lg) */}
          <div className="space-y-8">
            {/* Send the order confirmation email + invoice again, on top of the automatic one */}
            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
              <div className="flex items-center gap-2 mb-4">
                <FileText className="text-emerald-600" size={20} />
                <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest">Order Email &amp; Invoice</h3>
              </div>
              <p className="text-xs text-gray-500 font-medium leading-relaxed mb-5">
                Send the order confirmation email with the GST invoice (PDF) again. It is also sent automatically when the order is placed.
              </p>
              <button
                type="button"
                onClick={() => handleSendConfirmation(selectedOrder.id)}
                disabled={sendingConfirmation === selectedOrder.id}
                className="w-full inline-flex items-center justify-center gap-2 text-xs font-black uppercase tracking-widest text-white bg-emerald-600 hover:bg-emerald-700 py-4 rounded-full transition-colors shadow-sm disabled:opacity-50"
              >
                <Mail size={16} />
                {sendingConfirmation === selectedOrder.id ? 'Sending...' : 'Send order email + invoice'}
              </button>
              <p className="text-[10px] text-gray-400 font-bold text-center mt-3">
                To: <span className="text-gray-600">{(selectedOrder.userId ? selectedOrder.user?.email : address.email) || 'No email on this order'}</span>
              </p>
            </div>

            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm flex flex-col h-fit justify-between">
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <Mail className="text-emerald-600" size={20} />
                  <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest">Send Message to Customer</h3>
                </div>
                <p className="text-xs text-gray-500 font-medium leading-relaxed mb-6">
                  Compose a custom update regarding order logistics, special farm pricing adjustments, or shipment delays. We will deliver this directly to the verified email address associated with the order context.
                </p>

                <textarea
                  value={adminMessage}
                  onChange={(e) => setAdminMessage(e.target.value)}
                  placeholder="Enter details, delivery estimates, or queries here..."
                  className="w-full h-44 text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-2xl p-4 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all resize-none shadow-inner"
                />
              </div>

              <div className="mt-6 space-y-4">
                <button
                  onClick={() => handleSendMessage(selectedOrder.id)}
                  disabled={sendingMessage || !adminMessage.trim()}
                  className={`w-full text-xs font-black uppercase tracking-wider py-4 rounded-full transition-all shadow-md flex items-center justify-center gap-2 ${
                    sendingMessage || !adminMessage.trim()
                      ? 'bg-gray-100 text-gray-400 cursor-not-allowed shadow-none'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white hover:shadow-lg transform hover:-translate-y-0.5'
                  }`}
                >
                  {sendingMessage ? 'Sending Email Notification...' : 'Send Direct Message'}
                </button>
                <div className="text-[10px] text-center text-gray-400 font-bold">
                  Destination: <span className="text-gray-600">{recipientEmail}</span>
                </div>
              </div>
            </div>

            {/* Sent Messages History Card */}
            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm flex flex-col h-fit">
              <div className="flex items-center justify-between mb-4 border-b border-gray-50 pb-4">
                <div className="flex items-center gap-2">
                  <Clock className="text-emerald-600" size={18} />
                  <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest">Sent Log</h3>
                </div>
                <span className="text-[10px] font-black bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full border border-emerald-100 animate-fadeIn">
                  {selectedOrder.messages?.length || 0} Sent
                </span>
              </div>

              {selectedOrder.messages && selectedOrder.messages.length > 0 ? (
                <div className="space-y-4 max-h-[290px] overflow-y-auto pr-1">
                  {selectedOrder.messages.map((msg, index) => {
                    const msgDate = new Date(msg.createdAt);
                    const formattedMsgDate = msgDate.toLocaleDateString('en-IN', {
                      month: 'short',
                      day: 'numeric'
                    });
                    const formattedMsgTime = msgDate.toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true
                    });

                    return (
                      <div key={msg.id || index} className="p-3.5 bg-gray-50 border border-gray-100 rounded-2xl space-y-2 relative group hover:border-gray-200 transition-all animate-fadeIn">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-black text-emerald-800 bg-emerald-50 border border-emerald-100/50 px-2 py-0.5 rounded uppercase tracking-wider">
                            {msg.sentBy || 'Admin'}
                          </span>
                          <span className="text-[9px] text-gray-400 font-bold flex items-center gap-1">
                            <Clock size={10} />
                            {formattedMsgDate}, {formattedMsgTime}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 font-medium whitespace-pre-wrap leading-relaxed">
                          {msg.message}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 px-4 flex flex-col items-center justify-center space-y-2">
                  <div className="w-10 h-10 rounded-full bg-gray-50 flex items-center justify-center text-gray-400">
                    <Mail size={18} />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-gray-700">No message history</p>
                    <p className="text-[10px] text-gray-400 font-medium leading-relaxed max-w-[200px] mx-auto">
                      Any email updates you send to this customer will be archived in this timeline.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Live Delhivery tracking */}
            <AdminLiveTracking
              apiUrl={API_URL}
              orderId={selectedOrder.id}
              carrier={selectedOrder.shippingCarrier}
              trackingNumber={selectedOrder.trackingNumber}
              whatsappUrl={(failed) => {
                const phoneDigits = normalizeIndianMobile(address.mobileNumber);
                const customerName = selectedOrder.user?.name || address.fullName || '';
                return phoneDigits
                  ? `https://wa.me/91${phoneDigits}?text=${encodeURIComponent(deliveryFailedWhatsappMessage(selectedOrder, customerName, failed))}`
                  : null;
              }}
              onStatus={(status) => {
                if (status !== selectedOrder.status) setOrders((prev) => prev.map((o) => (o.id === selectedOrder.id ? { ...o, status } : o)));
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Selected Customer Detail View
  if (selectedCustomerEmail) {
    const custData = getCustomerDetailData(selectedCustomerEmail);
    const sortedOrders = [...custData.orders].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    
    let cumulative = 0;
    const graphPoints = sortedOrders.map((o, idx) => {
      cumulative += o.totalAmount;
      return {
        label: new Date(o.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }),
        value: cumulative,
        orderId: o.id
      };
    });

    const svgWidth = 600;
    const svgHeight = 250;
    const padding = { top: 30, right: 30, bottom: 40, left: 60 };
    const maxVal = Math.max(...graphPoints.map(p => p.value), 500);

    const getX = (idx) => padding.left + (idx / (graphPoints.length - 1 || 1)) * (svgWidth - padding.left - padding.right);
    const getY = (val) => svgHeight - padding.bottom - (val / maxVal) * (svgHeight - padding.top - padding.bottom);

    let pathD = '';
    let areaD = '';
    if (graphPoints.length > 0) {
      graphPoints.forEach((pt, idx) => {
        const x = getX(idx);
        const y = getY(pt.value);
        if (idx === 0) {
          pathD = `M ${x} ${y}`;
          areaD = `M ${x} ${svgHeight - padding.bottom} L ${x} ${y}`;
        } else {
          pathD += ` L ${x} ${y}`;
          areaD += ` L ${x} ${y}`;
        }
      });
      areaD += ` L ${getX(graphPoints.length - 1)} ${svgHeight - padding.bottom} Z`;
    }

    let tag = 'New';
    let tagColor = 'bg-blue-50 text-blue-700 border-blue-200';
    if (custData.ordersCount > 5) {
      tag = 'Regular Customer';
      tagColor = 'bg-purple-50 text-purple-700 border-purple-200';
    } else if (custData.ordersCount >= 2) {
      tag = 'Returner';
      tagColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }

    const firstOrder = sortedOrders[0];
    const isRegistered = firstOrder ? !!firstOrder.userId : false;

    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20 min-h-[85vh] animate-fadeIn">
        <button
          onClick={() => setSelectedCustomerEmail(null)}
          className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-gray-500 hover:text-emerald-750 transition-colors mb-8 cursor-pointer"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </button>

        <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-6 mb-8">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">{custData.name}</h2>
              <span className={`text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full border ${tagColor}`}>
                {tag}
              </span>
              <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${isRegistered ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-500'}`}>
                {isRegistered ? 'Member Account' : 'Guest Checkout'}
              </span>
            </div>
            <p className="text-xs text-gray-505 font-bold mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              {custData.email && (
                <span className="flex items-center gap-1.5"><Mail size={14} className="text-gray-400" />{custData.email}</span>
              )}
              {custData.phone && (
                <a href={`tel:+91${custData.phone}`} className="flex items-center gap-1.5 hover:text-emerald-600"><Phone size={14} className="text-gray-400" />{custData.phone}</a>
              )}
            </p>
          </div>
          <div className="text-left md:text-right">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Lifetime Value (Spent)</span>
            <span className="text-2xl font-black text-emerald-600 tracking-tight mt-1 block">{rupeesPaise(custData.totalSpent)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
              <div className="mb-6 flex justify-between items-center">
                <span className="text-xs font-black text-gray-400 uppercase tracking-widest">Cumulative Growth Chart</span>
                <span className="text-[10px] text-emerald-600 bg-emerald-50 font-bold px-2 py-0.5 rounded">₹ Spending Progress</span>
              </div>
              
              <div className="relative">
                {graphPoints.length === 0 ? (
                  <p className="text-center text-gray-400 text-xs py-10">No orders logged.</p>
                ) : (
                  <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-auto overflow-visible select-none">
                    <defs>
                      <linearGradient id="custAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.2" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {[0, 0.25, 0.5, 0.75, 1].map((ratio, gridIdx) => {
                      const gridY = padding.top + ratio * (svgHeight - padding.top - padding.bottom);
                      const gridVal = maxVal * (1 - ratio);
                      return (
                        <g key={gridIdx} className="opacity-45">
                          <line x1={padding.left} y1={gridY} x2={svgWidth - padding.right} y2={gridY} stroke="#e5e7eb" strokeWidth="1" strokeDasharray="4 4" />
                          <text x={padding.left - 10} y={gridY + 4} textAnchor="end" className="text-[9px] fill-gray-400 font-bold">{rupees(gridVal)}</text>
                        </g>
                      );
                    })}

                    {areaD && <path d={areaD} fill="url(#custAreaGrad)" />}
                    {pathD && <path d={pathD} fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}

                    {graphPoints.map((pt, idx) => {
                      const x = getX(idx);
                      const y = getY(pt.value);
                      return (
                        <g key={idx} className="cursor-pointer">
                          <circle cx={x} cy={y} r="5" fill="#ffffff" stroke="#10b981" strokeWidth="2.5" />
                          <text x={x} y={svgHeight - padding.bottom + 18} textAnchor="middle" className="text-[9px] fill-gray-450 font-bold">{pt.label}</text>
                        </g>
                      );
                    })}
                  </svg>
                )}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
              <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-6">Customer Order Registry</h3>
              <div className="overflow-auto max-h-[380px] pr-1">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-white z-10 shadow-[0_1px_0_0_rgba(229,231,235,0.2)]">
                    <tr className="border-b border-gray-150 bg-white">
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest bg-white">Order ID</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest bg-white">Date Placed</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest bg-white">Status</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right bg-white">Items Quantity</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right bg-white">Amount Paid</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center bg-white">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {custData.orders.map((o) => {
                      const totalQty = o.items.reduce((sum, item) => sum + item.quantity, 0);
                      return (
                        <tr key={o.id} className="hover:bg-gray-50/50 transition-colors">
                          <td className="py-3 text-sm font-bold text-gray-800">#{o.id}</td>
                          <td className="py-3 text-xs font-medium text-gray-550">
                            {new Date(o.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </td>
                          <td className="py-3">
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${statusStyles[o.status] || 'bg-emerald-50 border-emerald-100 text-emerald-700'}`}>
                              {o.status}
                            </span>
                          </td>
                          <td className="py-3 text-right text-xs font-bold text-gray-800">{totalQty} units</td>
                          <td className="py-3 text-right text-xs font-black text-emerald-600">{rupeesPaise(o.totalAmount)}</td>
                          <td className="py-3 text-center">
                            <button
                              onClick={() => {
                                setSelectedOrderId(o.id);
                                setSelectedCustomerEmail(null);
                              }}
                              className="text-[9px] font-black uppercase tracking-wider px-3 py-1.5 bg-gray-100 hover:bg-emerald-650 hover:text-white rounded-lg transition-colors cursor-pointer"
                            >
                              View Invoice
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

          <div className="space-y-8">
            <div className="bg-white rounded-3xl border border-gray-150 p-6 shadow-sm">
              <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-6">Flavor Preferences</h3>
              {custData.topProducts.length === 0 ? (
                <p className="text-gray-400 text-xs py-4 text-center">No purchases recorded yet.</p>
              ) : (
                <div className="space-y-4">
                  {custData.topProducts.map((p, idx) => {
                    const maxQty = Math.max(...custData.topProducts.map(p => p.qty), 1);
                    const widthPercent = (p.qty / maxQty) * 100;
                    return (
                      <div key={idx} className="space-y-1.5">
                        <div className="flex justify-between text-xs font-bold text-gray-800">
                          <span className="truncate pr-4">{p.name}</span>
                          <span>{p.qty} units</span>
                        </div>
                        <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-emerald-500 h-full rounded-full transition-all duration-500" style={{ width: `${widthPercent}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-emerald-50/50 rounded-3xl border border-emerald-100 p-6 space-y-4">
              <h3 className="text-xs font-black text-emerald-800 uppercase tracking-widest">Cohort Loyalty Metric</h3>
              <div className="space-y-2 text-sm text-emerald-950 font-bold">
                <div className="flex justify-between">
                  <span className="font-normal text-emerald-700">Loyalty Class:</span>
                  <span>{tag}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-normal text-emerald-700">Orders Frequency:</span>
                  <span>{custData.ordersCount} purchased</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-normal text-emerald-700">Average Order Size:</span>
                  <span>{rupeesPaise(custData.totalSpent / (custData.ordersCount || 1))}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Selected Product Detail View
  if (selectedProductAnalyticsId) {
    const prodData = getProductDetailData(selectedProductAnalyticsId);
    const sortedProdOrders = [...prodData.orders].sort((a, b) => new Date(a.date) - new Date(b.date));
    
    const dailyStats = {};
    sortedProdOrders.forEach(o => {
      const dateLabel = new Date(o.date).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
      dailyStats[dateLabel] = (dailyStats[dateLabel] || 0) + o.quantity;
    });

    const graphPoints = Object.entries(dailyStats).map(([date, val]) => ({
      label: date,
      value: val
    }));

    const svgWidth = 600;
    const svgHeight = 250;
    const padding = { top: 30, right: 30, bottom: 40, left: 60 };
    const maxVal = Math.max(...graphPoints.map(p => p.value), 10);

    const getX = (idx) => padding.left + (idx / (graphPoints.length - 1 || 1)) * (svgWidth - padding.left - padding.right);
    const getY = (val) => svgHeight - padding.bottom - (val / maxVal) * (svgHeight - padding.top - padding.bottom);

    let pathD = '';
    let areaD = '';
    if (graphPoints.length > 0) {
      graphPoints.forEach((pt, idx) => {
        const x = getX(idx);
        const y = getY(pt.value);
        if (idx === 0) {
          pathD = `M ${x} ${y}`;
          areaD = `M ${x} ${svgHeight - padding.bottom} L ${x} ${y}`;
        } else {
          pathD += ` L ${x} ${y}`;
          areaD += ` L ${x} ${y}`;
        }
      });
      areaD += ` L ${getX(graphPoints.length - 1)} ${svgHeight - padding.bottom} Z`;
    }

    const prodImage = prodData.product.images && prodData.product.images.length > 0 ? prodData.product.images[0] : '/images/placeholder.jpg';

    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20 min-h-[85vh] animate-fadeIn">
        <button
          onClick={() => setSelectedProductAnalyticsId(null)}
          className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-gray-500 hover:text-emerald-700 transition-colors mb-8 cursor-pointer"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </button>

        <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-6 mb-8">
          <div className="flex items-center gap-4">
            <img src={prodImage} alt={prodData.product.name} className="w-16 h-16 rounded-2xl object-cover border border-gray-100 shadow-inner bg-gray-50" />
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">{prodData.product.name}</h2>
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-100">
                  {prodData.product.category}
                </span>
              </div>
              <p className="text-xs text-gray-405 font-bold mt-1">Base Price: {rupeesPaise(prodData.product.price)}</p>
            </div>
          </div>
          <div className="text-left md:text-right">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Total Product Revenue</span>
            <span className="text-2xl font-black text-emerald-600 tracking-tight mt-1 block">{rupeesPaise(prodData.totalRevenue)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
              <div className="mb-6 flex justify-between items-center">
                <span className="text-xs font-black text-gray-400 uppercase tracking-widest">Units Sold Daily Trend</span>
                <span className="text-[10px] text-emerald-600 bg-emerald-50 font-bold px-2 py-0.5 rounded">Quantity (Units)</span>
              </div>
              
              <div className="relative">
                {graphPoints.length === 0 ? (
                  <p className="text-center text-gray-400 text-xs py-10">No sales recorded yet.</p>
                ) : (
                  <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-auto overflow-visible select-none">
                    <defs>
                      <linearGradient id="prodAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.2" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {[0, 0.25, 0.5, 0.75, 1].map((ratio, gridIdx) => {
                      const gridY = padding.top + ratio * (svgHeight - padding.top - padding.bottom);
                      const gridVal = maxVal * (1 - ratio);
                      return (
                        <g key={gridIdx} className="opacity-45">
                          <line x1={padding.left} y1={gridY} x2={svgWidth - padding.right} y2={gridY} stroke="#e5e7eb" strokeWidth="1" strokeDasharray="4 4" />
                          <text x={padding.left - 10} y={gridY + 4} textAnchor="end" className="text-[9px] fill-gray-400 font-bold">{Math.round(gridVal)} units</text>
                        </g>
                      );
                    })}

                    {areaD && <path d={areaD} fill="url(#prodAreaGrad)" />}
                    {pathD && <path d={pathD} fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}

                    {graphPoints.map((pt, idx) => {
                      const x = getX(idx);
                      const y = getY(pt.value);
                      return (
                        <g key={idx} className="cursor-pointer">
                          <circle cx={x} cy={y} r="5" fill="#ffffff" stroke="#10b981" strokeWidth="2.5" />
                          <text x={x} y={svgHeight - padding.bottom + 18} textAnchor="middle" className="text-[9px] fill-gray-450 font-bold">{pt.label}</text>
                        </g>
                      );
                    })}
                  </svg>
                )}
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
              <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-6">Product Order Registry</h3>
              <div className="overflow-auto max-h-[380px] pr-1">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-white z-10 shadow-[0_1px_0_0_rgba(229,231,235,0.2)]">
                    <tr className="border-b border-gray-150 bg-white">
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest bg-white">Order ID</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest bg-white">Date Mapped</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest bg-white">Customer Details</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center bg-white">Size (Weight)</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right bg-white">Quantity</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right bg-white">Transaction Total</th>
                      <th className="py-3 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center bg-white">Invoice</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {prodData.orders.map((o, idx) => {
                      return (
                        <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                          <td className="py-3 text-sm font-bold text-gray-800">#{o.orderId}</td>
                          <td className="py-3 text-xs font-medium text-gray-550">
                            {new Date(o.date).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="flex flex-col">
                              <span className="text-xs font-bold text-gray-855">{o.customerName}</span>
                              <span className="text-[9px] text-gray-400 font-semibold">{o.customerEmail}</span>
                            </div>
                          </td>
                          <td className="py-3 text-center">
                            <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100">
                              {o.weight}
                            </span>
                          </td>
                          <td className="py-3 text-right text-xs font-bold text-gray-800">{o.quantity} units</td>
                          <td className="py-3 text-right text-xs font-black text-emerald-600">{rupeesPaise(o.total)}</td>
                          <td className="py-3 text-center">
                            <button
                              onClick={() => {
                                setSelectedOrderId(o.orderId);
                                setSelectedProductAnalyticsId(null);
                              }}
                              className="text-[9px] font-black uppercase tracking-wider px-3 py-1.5 bg-gray-100 hover:bg-emerald-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                            >
                              View Invoice
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

          <div className="space-y-8">
            <div className="bg-white rounded-3xl border border-gray-150 p-6 shadow-sm">
              <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-6">Weight Preference Breakdown</h3>
              {Object.keys(prodData.weightStats).length === 0 ? (
                <p className="text-gray-400 text-xs py-4 text-center">No purchases recorded yet.</p>
              ) : (
                <div className="space-y-4">
                  {Object.entries(prodData.weightStats).map(([w, qty], idx) => {
                    const maxQty = Math.max(...Object.values(prodData.weightStats), 1);
                    const widthPercent = (qty / maxQty) * 100;
                    return (
                      <div key={idx} className="space-y-1.5">
                        <div className="flex justify-between text-xs font-bold text-gray-800">
                          <span className="bg-emerald-50 px-2 py-0.5 rounded text-[10px] font-black text-emerald-800 uppercase tracking-wider border border-emerald-100">{w}</span>
                          <span>{qty} units</span>
                        </div>
                        <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-emerald-500 h-full rounded-full transition-all duration-500" style={{ width: `${widthPercent}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-emerald-50/50 rounded-3xl border border-emerald-100 p-6 space-y-4">
              <h3 className="text-xs font-black text-emerald-800 uppercase tracking-widest">Inventory Status Metric</h3>
              <div className="space-y-2 text-sm text-emerald-950 font-bold">
                <div className="flex justify-between">
                  <span className="font-normal text-emerald-700">Units Sold:</span>
                  <span>{prodData.totalUnitsSold} units</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-normal text-emerald-700">Live Inventory:</span>
                  <span>{stockText(prodData.product)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-normal text-emerald-700">Average Order Size:</span>
                  <span>{(prodData.totalUnitsSold / (prodData.orders.length || 1)).toFixed(1)} units</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (authLoading || loading) {
    return (
      <div className="max-w-[1800px] mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20 min-h-[70vh]">
        <div className="space-y-6 animate-pulse">
          <div className="h-10 bg-gray-200 rounded-xl w-64 mb-10"></div>
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-32 bg-white rounded-3xl border border-gray-100 p-6 space-y-4">
                <div className="h-4 bg-gray-200 rounded-md w-24"></div>
                <div className="h-8 bg-gray-200 rounded-lg w-32"></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="theme-admin max-w-[1800px] mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20 min-h-[85vh]">
      
      {/* Header section with tab bar */}
      <div className="mb-10 flex flex-col md:flex-row md:items-end md:justify-between gap-6 border-b border-gray-100 pb-6">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold text-gray-900 tracking-tight uppercase flex items-center gap-2.5">
            <Activity className="text-emerald-600" size={32} /> Idukki Origins Admin Portal
          </h1>

        </div>
        
        {/* Navigation Tabs */}
        <div className="flex flex-wrap bg-gray-100 p-1.5 rounded-2xl md:rounded-full w-fit gap-1.5 md:gap-0">
          <button 
            onClick={() => setActiveTab('analytics')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'analytics' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Sales Analytics
          </button>
          <button 
            onClick={() => setActiveTab('productAnalytics')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'productAnalytics' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Product Sales
          </button>
          <button 
            onClick={() => setActiveTab('customerAnalytics')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'customerAnalytics' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Customer Analytics
          </button>
          <button 
            onClick={() => setActiveTab('website')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'website' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Google Analytics
          </button>
          <button 
            onClick={() => setActiveTab('searchConsole')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'searchConsole' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Search Console
          </button>
          <button 
            onClick={() => setActiveTab('orders')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'orders' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Order Registry
          </button>
          <button 
            onClick={() => setActiveTab('products')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'products' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Inventory
          </button>
          <button 
            onClick={() => setActiveTab('tax')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'tax' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Tax Report
          </button>
          <button 
            onClick={() => setActiveTab('reviews')}
            className={`text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-full transition-all ${
              activeTab === 'reviews' 
                ? 'bg-white text-emerald-700 shadow-md transform scale-105' 
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Reviews
          </button>
        </div>
      </div>

      {activeTab === 'analytics' ? (
        <div className="space-y-8">
          
          {/* Sub menu filters matching user screenshot */}
          <div className="bg-white/80 p-4 rounded-2xl border border-gray-100 flex flex-wrap items-center justify-between gap-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-wrap gap-2">
                {DATE_PERIODS.map(filter => (
                  <button
                    key={filter}
                    onClick={() => setTimeFilter(filter)}
                    className={`text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-xl transition-all border ${
                      timeFilter === filter
                        ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                        : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
                    }`}
                  >
                    {filter}
                  </button>
                ))}
              </div>

              {timeFilter === 'Custom' && (
                <div className="flex items-center gap-3 bg-gray-50 p-1.5 rounded-xl border border-gray-200 animate-fadeIn">
                  <div className="flex items-center gap-1.5 px-2">
                    <span className="text-[9px] font-black text-gray-400 uppercase tracking-wider">From</span>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="text-xs font-bold text-gray-700 bg-white border border-gray-200 px-2 py-1 rounded-lg focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 px-2">
                    <span className="text-[9px] font-black text-gray-400 uppercase tracking-wider">To</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="text-xs font-bold text-gray-700 bg-white border border-gray-200 px-2 py-1 rounded-lg focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="text-xs font-semibold text-emerald-800 bg-emerald-50/70 border border-emerald-100/50 px-4 py-2 rounded-xl">
              Fulfillment Interval: {timeFilter} ({filteredOrders.length} records mapped)
            </div>
          </div>

          {timeFilter === 'Custom' && !customStartDate ? (
            <div className="bg-white rounded-3xl border border-gray-150/70 p-16 text-center flex flex-col items-center justify-center space-y-4 shadow-sm min-h-[450px] animate-fadeIn">
              <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
                <Calendar size={28} />
              </div>
              <div className="space-y-1.5 max-w-sm">
                <h3 className="text-lg font-bold text-gray-800">Select Date Range</h3>
                <p className="text-xs text-gray-500 font-medium leading-relaxed">
                  Choose a starting and ending date using the inputs above to generate precision marketplace transaction analytics.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_2.8fr] gap-8">
              
              {/* Left Column Stacked Metrics - Exact matching values from photo but with Premium UX! */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4 h-fit">
                {(() => {
                  const dayText = `${metrics.days} day${metrics.days === 1 ? '' : 's'}`;
                  return [
                    { label: 'gross sales in this period', value: rupeesPaise(metrics.grossSales), color: 'border-emerald-600', icon: TrendingUp,
                      info: 'Total amount customers paid for orders in this period, after coupon discounts and including shipping and GST. Refunded and cancelled orders are not included.' },
                    { label: 'average gross daily sales', value: rupeesPaise(metrics.avgGrossDailySales), color: 'border-emerald-400', icon: Activity,
                      info: `Gross sales divided by the number of days in this period (${dayText}), including days with no orders.` },
                    { label: 'net sales in this period', value: rupeesPaise(metrics.netSales), color: 'border-blue-600', icon: IndianRupee,
                      info: 'What you earned from the products themselves: gross sales minus shipping charges and minus the 5% GST included in prices. This is the figure to compare against your costs.' },
                    { label: 'average net daily sales', value: rupeesPaise(metrics.avgNetDailySales), color: 'border-blue-400', icon: Layers,
                      info: `Net sales divided by the number of days in this period (${dayText}).` },
                    { label: 'orders placed', value: metrics.ordersPlaced, color: 'border-gray-300', icon: Package,
                      info: 'Number of paid orders in this period. Refunded, cancelled, failed and pending-payment orders are not counted.' },
                    { label: 'items purchased', value: metrics.itemsPurchased, color: 'border-gray-300', icon: ShoppingBag,
                      info: 'Number of packs sold. For example, 2 × Pepper 250g + 1 × Cardamom 100g counts as 3 items.' },
                    { label: 'quantity purchased (kg)', value: `${metrics.kgPurchased.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`, color: 'border-gray-300', icon: Scale,
                      info: 'Total weight of spices sold. For example, 2 × 250g + 1 × 1kg = 1.5 kg. Packaging is not included.' },
                    { label: 'refunded / cancelled orders', value: `${rupeesPaise(metrics.refunded)} (${metrics.refundedCount})`, color: 'border-red-500', icon: ArrowRightLeft,
                      info: 'Value (and number) of orders in this period with status Refunded or Cancelled in the Order Registry. These are left out of all the sales figures above.' },
                    { label: 'charged for shipping', value: rupeesPaise(metrics.chargedForShipping), color: 'border-amber-500', icon: MapPin,
                      info: 'Delivery charges customers paid on orders under ₹500 (before coupon): ₹50 now, ₹100 before December 2026; free above that. Already included in gross sales.' },
                    { label: 'worth of coupons used', value: rupeesPaise(metrics.worthOfCouponsUsed), color: 'border-purple-500', icon: Percent,
                      info: 'Total discount given through coupon codes such as SPICE50 and STARTER. Gross sales are already after these discounts.' }
                  ];
                })().map((item) => (
                  <div
                    key={item.label}
                    tabIndex={0}
                    aria-describedby={`metric-info-${item.label.replace(/\W+/g, '-')}`}
                    className={`group relative bg-white p-5 rounded-2xl border-l-4 ${item.color} border border-gray-150/70 shadow-sm flex items-center gap-4 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-emerald-500/40 transition-all`}
                  >
                    <div className="bg-gray-50 p-2.5 rounded-xl text-gray-400">
                      <item.icon size={20} />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1">
                        {item.label} <Info size={11} className="text-gray-300 group-hover:text-emerald-500 shrink-0" />
                      </span>
                      <span className="text-lg font-black text-gray-800 tracking-tight">{item.value}</span>
                    </div>
                    {/* Explanation, on hover (or tap / keyboard focus on touch screens) */}
                    <div
                      id={`metric-info-${item.label.replace(/\W+/g, '-')}`}
                      role="tooltip"
                      className="pointer-events-none absolute left-4 right-4 top-full mt-2 z-20 rounded-xl bg-gray-900 text-white text-xs font-medium leading-relaxed p-3 shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus:opacity-100 group-focus:visible transition-opacity"
                    >
                      {item.info}
                    </div>
                  </div>
                ))}
              </div>

              {/* Right Column Custom Area Graph */}
              <div className="bg-white rounded-3xl p-6 md:p-8 border border-gray-150/70 shadow-sm flex flex-col relative">
                <div className="mb-6 flex justify-between items-center">
                  <span className="text-xs font-black text-gray-400 uppercase tracking-widest">Gross Sales Chart Over Time</span>
                  <span className="text-[10px] text-emerald-600 bg-emerald-50 font-bold px-2.5 py-1 rounded-md">Live Transaction Scale</span>
                </div>
                
                <div className="relative flex-grow">
                  <svg 
                    viewBox={`0 0 ${graph.svgWidth} ${graph.svgHeight}`}
                    className="w-full h-auto overflow-visible select-none"
                  >
                    <defs>
                      <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.00" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal Gridlines */}
                    {[0, 0.25, 0.5, 0.75, 1].map((ratio, gridIdx) => {
                      const gridY = graph.padding.top + ratio * (graph.svgHeight - graph.padding.top - graph.padding.bottom);
                      const gridVal = graph.maxValue * (1 - ratio);
                      return (
                        <g key={gridIdx} className="opacity-45">
                          <line 
                            x1={graph.padding.left} 
                            y1={gridY} 
                            x2={graph.svgWidth - graph.padding.right} 
                            y2={gridY} 
                            stroke="#e5e7eb" 
                            strokeWidth="1" 
                            strokeDasharray="4 4"
                          />
                          <text 
                            x={graph.padding.left - 10} 
                            y={gridY + 4} 
                            textAnchor="end" 
                            className="text-[9px] fill-gray-400 font-bold"
                          >
                            {rupees(gridVal)}
                          </text>
                        </g>
                      );
                    })}

                    {/* Shaded Area underneath spline */}
                    {graph.areaD && (
                      <path d={graph.areaD} fill="url(#areaGrad)" className="transition-all duration-500" />
                    )}

                    {/* Continuous Spline Stroke */}
                    {graph.pathD && (
                      <path 
                        d={graph.pathD} 
                        fill="none" 
                        stroke="#10b981" 
                        strokeWidth="3.5" 
                        strokeLinecap="round" 
                        strokeLinejoin="round"
                        className="transition-all duration-500"
                      />
                    )}

                    {/* Active hover node markers */}
                    {graph.dataPoints.map((pt, idx) => {
                      const x = graph.getX(idx);
                      const y = graph.getY(pt.value);
                      const isHovered = hoveredPoint && hoveredPoint.index === idx;

                      return (
                        <g key={idx} className="cursor-pointer">
                          <circle 
                            cx={x} 
                            cy={y} 
                            r={isHovered ? 8 : 4.5} 
                            fill={isHovered ? '#10b981' : '#ffffff'} 
                            stroke="#10b981" 
                            strokeWidth={isHovered ? 3.5 : 2}
                            onMouseEnter={() => setHoveredPoint({ index: idx, x, y, date: pt.date, value: pt.value })}
                            onMouseLeave={() => setHoveredPoint(null)}
                            className="transition-all duration-150"
                          />
                          
                          {/* X-axis date labels */}
                          {((graph.dataPoints.length < 15) || (idx % 2 === 0)) && (
                            <text 
                              x={x} 
                              y={graph.svgHeight - graph.padding.bottom + 20} 
                              textAnchor="middle" 
                              className="text-[9px] fill-gray-400 font-bold"
                            >
                              {pt.date}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>

                  {/* Graph Tooltip Box */}
                  {hoveredPoint && (
                    <div 
                      className="absolute bg-white/95 backdrop-blur-md p-3.5 border border-emerald-100 rounded-2xl shadow-xl flex flex-col z-20 pointer-events-none transition-all duration-100"
                      style={{ 
                        left: `${(hoveredPoint.x / graph.svgWidth) * 100}%`, 
                        top: `${(hoveredPoint.y / graph.svgHeight) * 100 - 20}%`,
                        transform: 'translate(-50%, -100%)'
                      }}
                    >
                      <span className="text-[9px] font-black text-gray-400 uppercase tracking-widest">{hoveredPoint.date}</span>
                      <span className="text-sm font-black text-emerald-600 mt-0.5">{rupeesPaise(hoveredPoint.value)}</span>
                    </div>
                  )}
                </div>
              </div>

            </div>
          )}

        </div>
      ) : activeTab === 'productAnalytics' ? (
        /* Product Sales Analytics Tab */
        <div className="space-y-6 animate-fadeIn">
          <PeriodFilter
            period={productPeriod}
            onPeriodChange={setProductPeriod}
            startDate={productStartDate}
            onStartDateChange={setProductStartDate}
            endDate={productEndDate}
            onEndDateChange={setProductEndDate}
            countLabel={`${productPeriodOrders.length} orders`}
          />
          <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
            <div className="flex items-center justify-between mb-8 border-b border-gray-50 pb-4">
              <div>
                <h3 className="text-lg font-black text-gray-900 tracking-tight">Product-Level Sales Analytics</h3>
                <p className="text-xs text-gray-400 font-bold mt-1">Detailed performance, revenues, and purchase metrics by spice in current period.</p>
              </div>
              <span className="text-xs font-black bg-emerald-50 text-emerald-700 px-3 py-1.5 rounded-full border border-emerald-100">
                Sorted by Revenue
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Product Info</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Category</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Base Price</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Quantity Sold</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Weight Sold</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Total Revenue</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center">Top Weight Preferred</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Current Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {(() => {
                    const prodAnalytics = calculateProductAnalytics();
                    if (prodAnalytics.length === 0) {
                      return (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-gray-400 text-sm font-semibold">
                            No product sales recorded in the selected period.
                          </td>
                        </tr>
                      );
                    }
                    return prodAnalytics.map((item) => (
                      <tr key={item.id} onClick={() => setSelectedProductAnalyticsId(item.id)} className="hover:bg-gray-50/50 transition-colors cursor-pointer">
                        <td className="py-4 pr-4 flex items-center gap-3">
                          <img src={item.image} alt={item.name} className="w-10 h-10 rounded-xl object-cover border border-gray-100 bg-gray-50" />
                          <span className="text-sm font-bold text-gray-800">{item.name}</span>
                        </td>
                        <td className="py-4 pr-4">
                          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">{item.category}</span>
                        </td>
                        <td className="py-4 pr-4 text-right text-xs font-bold text-gray-700">
                          {rupeesPaise(item.price)}
                        </td>
                        <td className="py-4 pr-4 text-right text-sm font-black text-gray-800">
                          {item.quantitySold} units
                        </td>
                        <td className="py-4 pr-4 text-right text-sm font-black text-gray-800 whitespace-nowrap">
                          {item.gramsSold ? gramsText(item.gramsSold) : '–'}
                        </td>
                        <td className="py-4 pr-4 text-right text-sm font-black text-emerald-600">
                          {rupeesPaise(item.revenue)}
                        </td>
                        <td className="py-4 pr-4 text-center">
                          <span className="text-xs font-black text-emerald-700 bg-emerald-50/50 border border-emerald-100 px-2 py-0.5 rounded">
                            {item.topWeight}
                          </span>
                        </td>
                        <td className="py-4 text-right">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded border ${item.stock < (isBox(item) ? packsFor(item)[0].kg : 1) ? 'bg-red-50 text-red-600 border-red-100' : 'bg-gray-50 text-gray-600 border-gray-150'}`}>
                            {stockText(item)}
                          </span>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'customerAnalytics' ? (
        /* Customer-Level Analytics Tab */
        <div className="space-y-6 animate-fadeIn">
          <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
            <div className="flex items-center justify-between mb-8 border-b border-gray-50 pb-4">
              <div>
                <h3 className="text-lg font-black text-gray-900 tracking-tight">Customer Engagement & Loyalty Analytics</h3>

              </div>
              <span className="text-xs font-black bg-purple-50 text-purple-700 px-3 py-1.5 rounded-full border border-purple-100">
                Sorted by Total Spent
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Customer Details</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Loyalty Status Segment</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Total Orders</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Total Purchases Amount</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center">Last Active Date</th>
                    <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center">Checkout Mode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {(() => {
                    const custAnalytics = calculateCustomerAnalytics();
                    if (custAnalytics.length === 0) {
                      return (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-gray-400 text-sm font-semibold">
                            No customer purchase records found.
                          </td>
                        </tr>
                      );
                    }
                    return custAnalytics.map((cust) => (
                      <tr key={cust.key} onClick={() => setSelectedCustomerEmail(cust.key)} className="hover:bg-gray-50/50 transition-colors cursor-pointer">
                        <td className="py-4 pr-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-700 font-black text-xs uppercase shadow-inner">
                              {cust.name ? cust.name[0] : 'U'}
                            </div>
                            <div className="flex flex-col">
                              <span className="text-sm font-bold text-gray-800">{cust.name}</span>
                              {cust.email && <span className="text-[10px] text-gray-400 font-semibold">{cust.email}</span>}
                              {cust.phone && <span className="text-[10px] text-gray-500 font-semibold">{cust.phone}</span>}
                            </div>
                          </div>
                        </td>
                        <td className="py-4 pr-4">
                          <span className={`text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full border ${cust.tagColor}`}>
                            {cust.tag}
                          </span>
                        </td>
                        <td className="py-4 pr-4 text-right text-sm font-black text-gray-800">
                          {cust.ordersCount} {cust.ordersCount === 1 ? 'order' : 'orders'}
                        </td>
                        <td className="py-4 pr-4 text-right text-sm font-black text-emerald-600">
                          {rupeesPaise(cust.totalSpent)}
                        </td>
                        <td className="py-4 pr-4 text-center text-xs text-gray-500 font-bold">
                          {new Date(cust.lastOrderDate).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })}
                        </td>
                        <td className="py-4 text-center">
                          <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${cust.isRegistered ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-500'}`}>
                            {cust.isRegistered ? 'Member Account' : 'Guest Checkout'}
                          </span>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'orders' ? (
        
        /* Order Registry Details Tab */
        <div className="space-y-6">
          <OrdersReport apiUrl={API_URL} />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowManualOrder(true)}
              className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wider text-white bg-emerald-700 hover:bg-emerald-800 px-5 py-3 rounded-full shadow-sm"
            >
              + New manual order
            </button>
          </div>
          {showManualOrder && (
            <ManualOrder
              apiUrl={API_URL}
              products={products}
              onClose={() => setShowManualOrder(false)}
              onCreated={(order) => {
                setShowManualOrder(false);
                setOrders((prev) => [order, ...prev]);
                setSelectedOrderId(order.id);
              }}
            />
          )}

          {/* Premium Search Bar */}
          <div className="bg-white rounded-2xl border border-gray-150/70 p-4 shadow-sm flex items-center gap-3">
            <div className="relative flex-grow">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search orders by customer name, order ID (#10068), email address, or contact phone..."
                className="w-full text-xs font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-4 py-3.5 focus:outline-none focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
              />
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
                <Search size={16} />
              </div>
            </div>
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="text-[10px] font-black uppercase tracking-wider bg-gray-100 hover:bg-gray-200 text-gray-600 px-4 py-3 rounded-xl transition-all"
              >
                Clear
              </button>
            )}
          </div>

          <PeriodFilter
            period={registryPeriod}
            onPeriodChange={setRegistryPeriod}
            startDate={registryStartDate}
            onStartDateChange={setRegistryStartDate}
            endDate={registryEndDate}
            onEndDateChange={setRegistryEndDate}
            countLabel={isAbandonedView ? `${filteredAbandonedCheckouts.length} abandoned checkouts` : `${filteredRegistryOrders.length} orders`}
          />

          {/* Status filter: show only the orders with one status */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter orders by status">
            {['All', ...orderStatuses]
              .filter(status => status === 'All' || status === statusFilter || registryStatusCounts[status])
              .map(status => {
                const count = status === 'All' ? searchedRegistryOrders.length : (registryStatusCounts[status] || 0);
                const isActive = statusFilter === status;
                return (
                  <button
                    key={status}
                    onClick={() => setStatusFilter(status)}
                    aria-pressed={isActive}
                    className={`inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-wider px-3.5 py-2 rounded-full border transition-all ${
                      isActive
                        ? 'bg-gray-900 text-white border-gray-900 shadow-sm'
                        : `${statusStyles[status] || 'bg-white text-gray-600 border-gray-200'} hover:shadow-sm`
                    }`}
                  >
                    {status}
                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] ${isActive ? 'bg-white/20' : 'bg-white/70'}`}>{count}</span>
                  </button>
                );
              })}
            <span className="hidden sm:block w-px h-6 bg-gray-200 mx-1" aria-hidden="true" />
            <button
              onClick={() => setStatusFilter(ABANDONED_FILTER)}
              aria-pressed={isAbandonedView}
              title="Customers who entered their details and opened the payment window but did not pay"
              className={`inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-wider px-3.5 py-2 rounded-full border transition-all ${
                isAbandonedView
                  ? 'bg-gray-900 text-white border-gray-900 shadow-sm'
                  : 'bg-orange-50 text-orange-700 border-orange-200 hover:shadow-sm'
              }`}
            >
              {ABANDONED_FILTER}
              <span className={`px-1.5 py-0.5 rounded-full text-[9px] ${isAbandonedView ? 'bg-white/20' : 'bg-white/70'}`}>{filteredAbandonedCheckouts.length}</span>
            </button>
          </div>

          {/* Abandoned checkouts are not orders, so they get their own table */}
          {isAbandonedView && (
            <div className="bg-white rounded-3xl border border-gray-150/70 shadow-sm overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-gray-50">
                <p className="text-xs text-gray-500 font-medium max-w-xl">
                  Customers who entered their details and opened the payment window but did not pay. Customers who bought later are left out, and repeat attempts are merged.
                </p>
                <button
                  onClick={() => exportAbandonedCsv(filteredAbandonedCheckouts)}
                  disabled={filteredAbandonedCheckouts.length === 0}
                  className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl transition-all disabled:opacity-40"
                >
                  <Download size={14} /> Export CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-100">
                  <thead className="bg-gray-50/50">
                    <tr>
                      <th scope="col" className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Customer</th>
                      <th scope="col" className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Contact</th>
                      <th scope="col" className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Address</th>
                      <th scope="col" className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Cart</th>
                      <th scope="col" className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Cart Value</th>
                      <th scope="col" className="px-6 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Stopped At Payment</th>
                      <th scope="col" className="px-6 py-4 text-right text-[10px] font-black text-gray-400 uppercase tracking-widest">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-50">
                    {filteredAbandonedCheckouts.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-16 text-center text-sm font-bold text-gray-500">
                          {searchQuery.trim() ? 'No abandoned checkouts match your search.' : 'No abandoned checkouts right now.'}
                        </td>
                      </tr>
                    ) : filteredAbandonedCheckouts.map(checkout => {
                      const a = checkout.address || {};
                      const phoneDigits = String(a.mobileNumber || '').replace(/\D/g, '').slice(-10);
                      return (
                        <tr key={checkout.id} className="hover:bg-gray-50/50 transition-colors align-top">
                          <td className="px-6 py-5">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-orange-50 flex items-center justify-center text-orange-700 text-xs font-black uppercase shadow-inner">
                                {(a.fullName || '?')[0]}
                              </div>
                              <div className="flex flex-col">
                                <span className="text-sm font-bold text-gray-800">{a.fullName || 'Unknown'}</span>
                                <span className="text-[10px] text-gray-400 font-semibold">
                                  {checkout.registered ? 'Registered customer' : 'Guest'}
                                  {checkout.attempts > 1 && ` · ${checkout.attempts} attempts`}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-5 text-xs">
                            {a.mobileNumber && (
                              <div className="flex items-center gap-2 font-bold text-gray-800">
                                <Phone size={12} className="text-gray-400" />
                                <a href={`tel:${a.mobileNumber}`} className="hover:text-emerald-600">{a.mobileNumber}</a>
                                {phoneDigits.length === 10 && (
                                  <a
                                    href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(abandonedWhatsappMessage(checkout))}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Send ${a.fullName || 'the customer'} a reminder about their cart on WhatsApp`}
                                    className="text-[9px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full hover:bg-emerald-100"
                                  >
                                    WhatsApp
                                  </a>
                                )}
                              </div>
                            )}
                            {a.email && (
                              <div className="flex items-center gap-2 text-gray-500 mt-1">
                                <Mail size={12} className="text-gray-400" />
                                <a href={`mailto:${a.email}`} className="hover:text-emerald-600 break-all">{a.email}</a>
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-5 text-xs text-gray-600 max-w-xs">{formatAbandonedAddress(a) || '-'}</td>
                          <td className="px-6 py-5 text-xs text-gray-700">
                            {checkout.items.map(item => (
                              <div key={`${item.productId}-${item.weight}`}>
                                {item.name} <span className="text-gray-400">{item.weight} × {item.quantity}</span>
                              </div>
                            ))}
                            {checkout.couponCode && (
                              <span className="inline-block mt-1 text-[9px] font-black uppercase tracking-wider text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full">{checkout.couponCode}</span>
                            )}
                          </td>
                          <td className="px-6 py-5 whitespace-nowrap text-sm font-extrabold text-orange-600">{rupeesPaise(checkout.cartValue)}</td>
                          <td className="px-6 py-5 whitespace-nowrap text-sm font-medium text-gray-600">
                            {new Date(checkout.createdAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })}
                            <span className="block text-[10px] text-gray-400">
                              {new Date(checkout.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </td>
                          <td className="px-6 py-5 whitespace-nowrap text-right">
                            <button
                              onClick={() => handleDeleteAbandonedCheckout(checkout)}
                              title={`Delete abandoned checkout of ${a.fullName || 'customer'}`}
                              aria-label={`Delete abandoned checkout of ${a.fullName || 'customer'}`}
                              className="inline-flex items-center text-red-500 hover:text-red-700 bg-red-50/50 hover:bg-red-50 border border-red-100/50 p-1.5 rounded-lg transition-colors"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Bulk actions for the ticked orders */}
          {!isAbandonedView && selectedVisibleIds.length > 0 && (
            <div className="sticky top-24 z-20 bg-gray-900 text-white rounded-2xl px-4 py-3 shadow-xl flex flex-wrap items-center gap-3 animate-fadeIn" role="toolbar" aria-label="Bulk actions">
              <span className="text-sm font-bold mr-auto">
                {selectedVisibleIds.length} order{selectedVisibleIds.length === 1 ? '' : 's'} selected
              </span>
              <button
                onClick={() => handleBulkPdf('invoices')}
                disabled={bulkAction !== null}
                className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider bg-white/10 hover:bg-white/20 px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
              >
                <Download size={12} /> {bulkAction === 'invoices' ? 'Preparing...' : 'Print invoices'}
              </button>
              <button
                onClick={() => handleBulkPdf('labels')}
                disabled={bulkAction !== null}
                className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider bg-white/10 hover:bg-white/20 px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
              >
                <Download size={12} /> {bulkAction === 'labels' ? 'Preparing...' : 'Print labels'}
              </button>
              <button
                onClick={handleBulkShip}
                disabled={bulkAction !== null}
                title="PAID and Processing orders become Shipped; other orders are left as they are"
                className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
              >
                <Package size={12} /> {bulkAction === 'ship' ? 'Updating...' : 'Mark as Shipped'}
              </button>
              <button
                onClick={() => setSelectedOrderIds(new Set())}
                disabled={bulkAction !== null}
                className="text-[10px] font-black uppercase tracking-wider text-gray-300 hover:text-white px-2 py-2 transition-colors disabled:opacity-50"
              >
                Clear
              </button>
            </div>
          )}

          <div className={`bg-white rounded-3xl border border-gray-150/70 shadow-sm overflow-hidden ${isAbandonedView ? 'hidden' : ''}`}>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-100">
                <thead className="bg-gray-50/50">
                  <tr>
                    <th scope="col" className="pl-6 pr-2 py-4 w-10">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        ref={(el) => { if (el) el.indeterminate = selectedVisibleIds.length > 0 && !allVisibleSelected; }}
                        onChange={toggleAllVisibleSelected}
                        disabled={filteredRegistryOrders.length === 0}
                        aria-label="Select all orders shown"
                        className="w-4 h-4 accent-emerald-600 cursor-pointer"
                      />
                    </th>
                    <th scope="col" className="px-4 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Order ID</th>
                    <th scope="col" className="px-4 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Customer</th>
                    <th scope="col" className="px-4 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Contact</th>
                    <th scope="col" className="px-4 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Date Mapped</th>
                    <th scope="col" className="px-4 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Total Paid</th>
                    <th scope="col" className="px-4 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Payment Status</th>
                    <th scope="col" className="px-4 py-4 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">Shipment Tracking</th>
                    {/* Pinned to the right so the actions stay visible when the table scrolls */}
                    <th scope="col" className="sticky right-0 z-10 bg-gray-50 shadow-[-10px_0_12px_-10px_rgba(0,0,0,0.15)] px-4 py-4 text-right text-[10px] font-black text-gray-400 uppercase tracking-widest">Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-50">
                  {filteredRegistryOrders.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-6 py-16 text-center">
                        <div className="flex flex-col items-center justify-center space-y-3">
                          <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
                            <Search size={22} />
                          </div>
                          <div className="space-y-1">
                            <p className="text-sm font-bold text-gray-800">No matching orders found</p>
                            <p className="text-xs text-gray-400 font-medium">
                              {searchQuery.trim()
                                ? 'Your query did not match any customer names, order IDs, email addresses, or phone numbers.'
                                : `There are no orders with status "${statusFilter}" right now.`}
                            </p>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredRegistryOrders.map((order) => {
                      const address = parseAddress(order.address);
                      const displayOrderId = order.id;
                      // Guest checkouts have no account; use the name and email from the shipping address
                      const customerName = order.user?.name || address?.fullName || 'Guest';
                      const customerEmail = order.user?.email || address?.email;
                      // WhatsApp chat with the customer, opening with a greeting about this order
                      const phoneDigits = normalizeIndianMobile(address?.mobileNumber);
                      const whatsappUrl = phoneDigits
                        ? `https://wa.me/91${phoneDigits}?text=${encodeURIComponent(`Hi ${customerName}, this is Idukki Origins about your order #${order.id}. `)}`
                        : '';

                  return (
                    <Fragment key={order.id}>
                      <tr className={`group transition-colors ${selectedOrderIds.has(order.id) ? 'bg-emerald-50/40' : 'hover:bg-gray-50/50'}`}>
                        <td className="pl-6 pr-2 py-5 w-10">
                          <input
                            type="checkbox"
                            checked={selectedOrderIds.has(order.id)}
                            onChange={() => toggleOrderSelected(order.id)}
                            aria-label={`Select order #${order.id}`}
                            className="w-4 h-4 accent-emerald-600 cursor-pointer"
                          />
                        </td>
                        <td
                          onClick={() => setSelectedOrderId(order.id)}
                          className="px-4 py-5 whitespace-nowrap text-sm font-bold text-gray-800 cursor-pointer hover:text-emerald-600 transition-colors"
                        >
                          #{displayOrderId}
                        </td>
                        <td 
                          onClick={() => setSelectedOrderId(order.id)}
                          className="px-4 py-5 whitespace-nowrap cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-700 text-xs font-black uppercase shadow-inner">
                              {customerName[0]}
                            </div>
                            <div className="flex flex-col">
                              <span className="text-sm font-bold text-gray-800 hover:text-emerald-600 transition-colors">{customerName}</span>
                              <span className="text-[10px] text-gray-400 font-semibold">{order.userId ? 'Registered customer' : 'Guest'}</span>
                              {orderSource(address) && (
                                <span
                                  className="mt-1 w-fit text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-100 px-2 py-0.5 rounded-full"
                                  title={orderSource(address).campaign ? `Campaign: ${orderSource(address).campaign}` : 'Where the customer came from'}
                                >
                                  {orderSource(address).label}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        {/* Contact: call, WhatsApp, email (same as Abandoned Checkout) */}
                        <td className="px-4 py-5 text-xs whitespace-nowrap">
                          {address?.mobileNumber && (
                            <div className="flex items-center gap-2 font-bold text-gray-800">
                              <Phone size={12} className="text-gray-400" />
                              <a href={`tel:${phoneDigits ? `+91${phoneDigits}` : address.mobileNumber}`} className="hover:text-emerald-600">{phoneDigits || address.mobileNumber}</a>
                              {whatsappUrl && (
                                <a
                                  href={whatsappUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Chat with ${customerName} on WhatsApp`}
                                  className="text-[9px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full hover:bg-emerald-100"
                                >
                                  WhatsApp
                                </a>
                              )}
                              {phoneDigits && ['PAID', 'Processing', 'On Hold'].includes(order.status) && (
                                <a
                                  href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(processingWhatsappMessage(order, customerName))}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Tell ${customerName} on WhatsApp that their order is being packed`}
                                  className="text-[9px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-full hover:bg-amber-100"
                                >
                                  Packing
                                </a>
                              )}
                              {phoneDigits && order.status === 'Shipped' && (
                                <a
                                  href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(shippedWhatsappMessage(order, customerName))}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Tell ${customerName} on WhatsApp that their order has shipped${order.trackingNumber ? ', with the tracking number' : ' (no tracking number added yet)'}`}
                                  className="text-[9px] font-black uppercase tracking-wider text-sky-800 bg-sky-50 border border-sky-100 px-2 py-0.5 rounded-full hover:bg-sky-100"
                                >
                                  Shipped
                                </a>
                              )}
                              {phoneDigits && order.status === 'Delivered' && (
                                <a
                                  href={`https://wa.me/91${phoneDigits}?text=${encodeURIComponent(deliveredWhatsappMessage(order, customerName))}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Tell ${customerName} on WhatsApp that their order has been delivered`}
                                  className="text-[9px] font-black uppercase tracking-wider text-violet-800 bg-violet-50 border border-violet-100 px-2 py-0.5 rounded-full hover:bg-violet-100"
                                >
                                  Delivered
                                </a>
                              )}
                            </div>
                          )}
                          {customerEmail && (
                            <div className="flex items-center gap-2 text-gray-500 mt-1">
                              <Mail size={12} className="text-gray-400" />
                              <a href={`mailto:${customerEmail}`} className="hover:text-emerald-600">{customerEmail}</a>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap text-sm font-medium text-gray-600">
                          {new Date(order.createdAt).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })}
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap text-sm font-extrabold text-emerald-600">
                          {rupeesPaise(order.totalAmount)}
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap">
                          <div className="relative inline-flex items-center">
                            <select
                               value={order.status}
                               onChange={(e) => handleStatusChange(order.id, e.target.value)}
                               className={`appearance-none inline-flex items-center text-[10px] font-black uppercase tracking-wider px-3 py-1.5 pr-8 rounded-full border cursor-pointer focus:outline-none transition-all shadow-sm ${
                                 statusStyles[order.status] || 'bg-emerald-50 text-emerald-700 border-emerald-150'
                               }`}
                            >
                               {orderStatuses.map(status => <option key={status} value={status}>{status}</option>)}
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center px-1 text-gray-500">
                              <ChevronDown size={12} />
                            </div>
                          </div>
                          {order.status === 'Shipped' && failedDeliveries[order.id] && (
                            <button
                              type="button"
                              onClick={() => setSelectedOrderId(order.id)}
                              title={`${failedDeliveries[order.id].reason || 'The courier could not deliver'}${failedDeliveries[order.id].final ? '. Delhivery has stopped trying.' : ''} Open the order to contact the customer.`}
                              className="mt-1.5 flex w-fit items-center gap-1 text-[10px] font-black uppercase tracking-wider text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1.5 rounded-lg transition-colors"
                            >
                              <AlertTriangle size={12} aria-hidden="true" />
                              Delivery failed{failedDeliveries[order.id].attempts > 1 ? ` × ${failedDeliveries[order.id].attempts}` : ''}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-5 whitespace-nowrap">
                          {/* Courier and tracking number */}
                          {order.trackingNumber ? (
                            <button
                              onClick={() => setTrackingEdit({ id: order.id, customerName, status: order.status, carrier: carrierById(order.shippingCarrier).id, value: order.trackingNumber, markShipped: ['PAID', 'Processing'].includes(order.status), notifyCustomer: ['PAID', 'Processing'].includes(order.status) })}
                              title="Edit tracking number"
                              className="flex flex-col items-start text-left group/tracking"
                            >
                              <span className="text-[9px] font-black uppercase tracking-wider text-gray-400">{carrierById(order.shippingCarrier).name}</span>
                              <span className="font-mono text-xs font-bold text-gray-800 group-hover/tracking:text-emerald-600">{order.trackingNumber}</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => setTrackingEdit({ id: order.id, customerName, status: order.status, carrier: plannedCarrier(order.address) === 'india-post' ? 'india-post' : CARRIERS[0].id, value: '', markShipped: true, notifyCustomer: true })}
                              className="text-[10px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-100 px-2.5 py-1.5 rounded-lg transition-colors"
                            >
                              + Add tracking
                            </button>
                          )}
                          {/* Delhivery doesn't deliver to this PIN code (found at checkout): it goes by India Post */}
                          {canShipWithDelhivery(order) && plannedCarrier(order.address) === 'india-post' && (
                            <span
                              title="Delhivery doesn't deliver to this PIN code. Send it by India Post, then add the tracking number."
                              className="mt-1.5 block w-fit text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg"
                            >
                              Send by India Post
                            </span>
                          )}
                          {canShipWithDelhivery(order) && (
                            <button
                              onClick={() => openDelhiveryShip(order, customerName)}
                              title="See the weight, box and Delhivery's price, then ship it with Delhivery"
                              className="mt-1.5 block text-[10px] font-black uppercase tracking-wider text-red-700 bg-red-50 hover:bg-red-100 border border-red-100 px-2.5 py-1.5 rounded-lg transition-colors"
                            >
                              Ship via Delhivery
                            </button>
                          )}
                        </td>
                        <td className="sticky right-0 z-10 bg-white group-hover:bg-gray-50 transition-colors shadow-[-10px_0_12px_-10px_rgba(0,0,0,0.15)] px-4 py-5 whitespace-nowrap text-right text-xs">
                          <div className="inline-flex items-center gap-1.5">
                            <button 
                              onClick={() => setSelectedOrderId(order.id)}
                              className="inline-flex items-center font-black uppercase tracking-wider text-emerald-600 hover:text-emerald-700 bg-emerald-50/50 border border-emerald-100/50 px-2.5 py-1.5 rounded-lg transition-colors gap-1"
                            >
                              Details
                            </button>
                            {[['invoice', 'Invoice'], ['label', 'Label']].map(([type, text]) => (
                              <button
                                key={type}
                                onClick={() => handleDownloadOrderPdf(order.id, type)}
                                disabled={downloadingPdf === `${order.id}-${type}`}
                                title={`Download ${type === 'invoice' ? 'invoice' : 'shipping label'} for order #${order.id}`}
                                aria-label={`Download ${type === 'invoice' ? 'invoice' : 'shipping label'} for order #${order.id}`}
                                className="inline-flex items-center font-black uppercase tracking-wider text-gray-600 hover:text-gray-900 bg-gray-50 hover:bg-gray-100 border border-gray-200/70 px-2.5 py-1.5 rounded-lg transition-colors gap-1 disabled:opacity-50"
                              >
                                <Download size={12} /> {downloadingPdf === `${order.id}-${type}` ? '...' : text}
                              </button>
                            ))}
                            <button
                              onClick={() => {
                                setRestoreStockOnDelete(true);
                                setOrderToDelete({ id: order.id, customerName, totalAmount: order.totalAmount, status: order.status });
                              }}
                              title={`Delete order #${order.id}`}
                              aria-label={`Delete order #${order.id}`}
                              className="inline-flex items-center text-red-500 hover:text-red-700 bg-red-50/50 hover:bg-red-50 border border-red-100/50 p-1.5 rounded-lg transition-colors"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Courier tracking number */}
          {trackingModal}
            {delhiveryModal}
          {closingModal}

          {/* Delete order confirmation */}
          {orderToDelete && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
              onClick={() => !deletingOrder && setOrderToDelete(null)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="delete-order-title"
                className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 sm:p-8"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center text-red-600">
                    <Trash2 size={18} />
                  </div>
                  <h3 id="delete-order-title" className="text-lg font-black text-gray-900">Delete order #{orderToDelete.id}?</h3>
                </div>
                <p className="text-sm text-gray-600 mb-1">
                  {orderToDelete.customerName} · {rupeesPaise(orderToDelete.totalAmount)}
                </p>
                <p className="text-sm text-gray-600 mb-5">
                  This permanently removes the order from the dashboard and analytics. It cannot be undone.
                </p>
                {['Cancelled', 'Refunded', 'Failed'].includes(orderToDelete.status) ? (
                  <p className="text-sm text-gray-600 bg-gray-50 border border-gray-100 rounded-2xl p-4 mb-4">
                    This order is <span className="font-bold">{orderToDelete.status}</span>, so its items are already back in stock.
                  </p>
                ) : (
                  <label className="flex items-start gap-3 bg-gray-50 border border-gray-100 rounded-2xl p-4 mb-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={restoreStockOnDelete}
                      onChange={(e) => setRestoreStockOnDelete(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-emerald-600"
                    />
                    <span className="text-sm text-gray-700">
                      <span className="font-bold">Also return the items to stock</span>
                      <span className="block text-xs text-gray-500">Recommended for test orders, so the stock they used is available again.</span>
                    </span>
                  </label>
                )}
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-3 mb-6">
                  Deleting does not refund the customer. Issue refunds from the Razorpay dashboard.
                </p>
                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => setOrderToDelete(null)}
                    disabled={deletingOrder}
                    className="px-4 py-2 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleDeleteOrder}
                    disabled={deletingOrder}
                    className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-700 transition-colors disabled:opacity-50"
                  >
                    {deletingOrder ? 'Deleting...' : 'Delete order'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
      ) : activeTab === 'website' ? (
        /* Google Analytics: visitors, sources, shopping funnel */
        <WebsiteAnalytics apiUrl={API_URL} />
      ) : activeTab === 'searchConsole' ? (
        /* Google search: searches, pages, countries, devices, sitemaps */
        <SearchConsole apiUrl={API_URL} />
      ) : activeTab === 'tax' ? (
        /* Monthly GST report per state */
        <TaxReport apiUrl={API_URL} />
      ) : activeTab === 'reviews' ? (
        /* Customer reviews: search, filter, delete */
        <ReviewManager apiUrl={API_URL} />
      ) : (
        /* Product Management Tab */
        <div className="space-y-8 animate-fadeIn">
          <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm">
            <div className="flex items-center justify-between mb-8 border-b border-gray-50 pb-4">
              <div className="flex items-center gap-3">
                {editingProductId && (
                  <button 
                    onClick={() => setEditingProductId(null)}
                    className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-500 hover:text-gray-800 flex items-center justify-center border border-gray-200 shadow-sm bg-white"
                    title="Back to Catalog"
                  >
                    <ArrowLeft size={18} />
                  </button>
                )}
                <div>
                  <h3 className="text-lg font-black text-gray-900 tracking-tight">
                    {editingProductId ? 'Edit Spice Product' : 'Product Catalog Inventory'}
                  </h3>
                  <p className="text-xs text-gray-400 font-bold mt-1">
                    {editingProductId ? 'Modify product details below neatly.' : 'Manage spice prices, live stock levels, and catalog info.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-black bg-emerald-50 text-emerald-700 px-3 py-1.5 rounded-full border border-emerald-100">
                  {products.length} Spices Listed
                </span>
                {!isAddingProduct && !editingProductId && (
                  <button
                    onClick={() => setIsAddingProduct(true)}
                    className="text-xs font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-full transition-all shadow-md active:scale-95 cursor-pointer"
                  >
                    + Add Product
                  </button>
                )}
              </div>
            </div>

            {editingProductId ? (
              <form 
                onSubmit={(e) => { 
                  e.preventDefault(); 
                  handleProductSave(editingProductId); 
                }} 
                className="p-6 bg-emerald-50/50 border border-emerald-150 rounded-3xl space-y-4 animate-fadeIn"
              >
                <h4 className="text-sm font-black text-emerald-800 uppercase tracking-widest mb-2 flex items-center">
                  <span className="bg-emerald-600 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs mr-2 font-bold">✎</span>
                  Edit details for: {editProductForm.name}
                </h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {/* Name */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Spice Name</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Ginger Powder"
                      value={editProductForm.name}
                      onChange={(e) => setEditProductForm(prev => ({ ...prev, name: e.target.value }))}
                      className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>

                  {/* Price */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">{priceLabel(products.find((p) => p.id === editingProductId)?.slug)}</label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="any"
                      placeholder="e.g. 180"
                      value={editProductForm.price}
                      readOnly={editingBox}
                      onChange={(e) => setEditProductForm(prev => ({ ...prev, price: e.target.value }))}
                      className="w-full bg-white read-only:bg-gray-100 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                    />
                    {editingBox && (
                      <p className="text-[10px] font-semibold text-gray-500 leading-snug">
                        Set automatically: its spices at their base prices + ₹100 for the box, + 10%, rounded up to the next ₹10.
                      </p>
                    )}
                  </div>

                  {/* Stock */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">{editingBox ? 'Current Stock (number of boxes)' : 'Current Stock (kg)'}</label>
                    <input
                      type="number"
                      required
                      min="0"
                      step={editingBox ? 1 : 'any'}
                      placeholder="e.g. 10"
                      value={editProductForm.stock}
                      onChange={(e) => setEditProductForm(prev => ({ ...prev, stock: e.target.value }))}
                      className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                    />
                    {editingBox && (
                      <p className="text-[10px] font-semibold text-gray-500 leading-snug">
                        Each box sold also takes its spices from stock: {PRODUCT_FACTS[editingProduct.slug]?.contents?.map((s) => `${s.name} ${s.weight}`).join(', ')}. Shows "Coming soon" to customers by itself when any of them is below that.
                      </p>
                    )}
                  </div>

                  {/* Category */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Category</label>
                    <select
                      value={editProductForm.category}
                      onChange={(e) => setEditProductForm(prev => ({ ...prev, category: e.target.value }))}
                      className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="Whole Spices">Whole Spices</option>
                      <option value="Powders">Powders</option>
                      <option value="Beverages">Beverages</option>
                      <option value="Sweeteners">Sweeteners</option>
                    </select>
                  </div>
                </div>

                {/* Description */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Product Description</label>
                  <textarea
                    required
                    rows={6}
                    placeholder="Enter aromatic details, drying methods, and source notes..."
                    value={editProductForm.description}
                    onChange={(e) => setEditProductForm(prev => ({ ...prev, description: e.target.value }))}
                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 resize-y font-sans"
                  />
                </div>

                {/* Product Story */}
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Product Story (optional)</label>
                  <textarea
                    rows={10}
                    placeholder="Write the background story of this product..."
                    value={editProductForm.story}
                    onChange={(e) => setEditProductForm(prev => ({ ...prev, story: e.target.value }))}
                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 resize-y font-sans"
                  />
                  <p className="text-[10px] font-semibold text-gray-400 leading-snug [&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1 [&_code]:font-mono [&_code]:text-gray-600">
                    Formatting: <code>### Subheading</code> on its own line, <code>- **Label:** text</code> for a bullet with a bold label, and a blank line between paragraphs.
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={savingProduct}
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-450 text-white font-bold px-6 py-2.5 rounded-xl transition-all shadow-md active:scale-95 text-xs uppercase tracking-wider cursor-pointer"
                  >
                    {savingProduct ? 'Saving...' : 'Save Changes'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingProductId(null)}
                    className="border border-gray-200 bg-white hover:bg-gray-50 text-gray-500 font-bold px-6 py-2.5 rounded-xl transition-all active:scale-95 text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                {isAddingProduct && (
                  <form onSubmit={handleProductCreate} className="mb-8 p-6 bg-emerald-50/50 border border-emerald-150 rounded-3xl space-y-4 animate-fadeIn">
                    <h4 className="text-sm font-black text-emerald-800 uppercase tracking-widest mb-2 flex items-center">
                      <span className="bg-emerald-600 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs mr-2 font-bold">+</span>
                      Add New Spice Product
                    </h4>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      {/* Name */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Spice Name</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Ginger Powder"
                          value={addProductForm.name}
                          onChange={(e) => setAddProductForm(prev => ({ ...prev, name: e.target.value }))}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      {/* Price */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">{priceLabel(slugOf(addProductForm.name))}</label>
                        <input
                          type="number"
                          required
                          min="1"
                          step="any"
                          placeholder="e.g. 180"
                          value={addProductForm.price}
                          onChange={(e) => setAddProductForm(prev => ({ ...prev, price: e.target.value }))}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      {/* Stock */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Initial Stock (kg)</label>
                        <input
                          type="number"
                          required
                          min="0"
                          step="any"
                          placeholder="e.g. 10"
                          value={addProductForm.stock}
                          onChange={(e) => setAddProductForm(prev => ({ ...prev, stock: e.target.value }))}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      {/* Category */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Category</label>
                        <select
                          value={addProductForm.category}
                          onChange={(e) => setAddProductForm(prev => ({ ...prev, category: e.target.value }))}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-emerald-500 cursor-pointer"
                        >
                          <option value="Whole Spices">Whole Spices</option>
                          <option value="Powders">Powders</option>
                          <option value="Beverages">Beverages</option>
                          <option value="Sweeteners">Sweeteners</option>
                        </select>
                      </div>

                      {/* Image Path */}
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Image Paths (first is the main photo; separate with commas)</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. /images/cloves/cloves-pouch.jpg, /images/cloves/cloves1.jpg"
                          value={addProductForm.image}
                          onChange={(e) => setAddProductForm(prev => ({ ...prev, image: e.target.value }))}
                          className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    {/* Description */}
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Product Description</label>
                      <textarea
                        required
                        rows={3}
                        placeholder="Enter aromatic details, drying methods, and source notes..."
                        value={addProductForm.description}
                        onChange={(e) => setAddProductForm(prev => ({ ...prev, description: e.target.value }))}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 resize-none"
                      />
                    </div>

                    {/* Product Story */}
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-gray-500 uppercase tracking-wider">Product Story (optional)</label>
                      <textarea
                        rows={10}
                        placeholder="Write the background story of this product..."
                        value={addProductForm.story}
                        onChange={(e) => setAddProductForm(prev => ({ ...prev, story: e.target.value }))}
                        className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 resize-none font-sans"
                      />
                      <p className="text-[10px] font-semibold text-gray-400 leading-snug [&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1 [&_code]:font-mono [&_code]:text-gray-600">
                        Formatting: <code>### Subheading</code> on its own line, <code>- **Label:** text</code> for a bullet with a bold label, and a blank line between paragraphs.
                      </p>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center gap-3 pt-2">
                      <button
                        type="submit"
                        disabled={creatingProduct}
                        className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-450 text-white font-bold px-6 py-2.5 rounded-xl transition-all shadow-md active:scale-95 text-xs uppercase tracking-wider cursor-pointer"
                      >
                        {creatingProduct ? 'Creating...' : 'Create Product'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsAddingProduct(false)}
                        className="border border-gray-200 bg-white hover:bg-gray-50 text-gray-500 font-bold px-6 py-2.5 rounded-xl transition-all active:scale-95 text-xs uppercase tracking-wider cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-gray-100">
                        <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Spice Image & Name</th>
                        <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Category</th>
                        <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Price (Base)</th>
                        <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Current Stock</th>
                        <th className="py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {products.map((prod) => {
                        const prodImage = prod.images && prod.images.length > 0 ? prod.images[0] : '/images/placeholder.jpg';

                        return (
                          <tr key={prod.id} className="hover:bg-gray-50/50 transition-colors">
                            {/* Name and Image */}
                            <td className="py-5 pr-4 flex items-start gap-4">
                              <img src={prodImage} alt={prod.name} className="w-14 h-14 rounded-2xl object-cover border border-gray-100 shadow-sm shrink-0 bg-gray-50" />
                              <div className="space-y-1 flex-grow">
                                <span className="text-sm font-extrabold text-gray-800 block leading-none">{prod.name}</span>
                                <p className="text-[10px] text-gray-400 font-semibold line-clamp-2 max-w-[300px] leading-relaxed">{prod.description}</p>
                              </div>
                            </td>

                            {/* Category */}
                            <td className="py-5 pr-4">
                              <span className="text-xs font-bold text-emerald-700 bg-emerald-50/70 border border-emerald-100/50 px-2.5 py-1 rounded-full">{prod.category}</span>
                            </td>

                            {/* Price */}
                            <td className="py-5 pr-4 text-right">
                              <span className="text-sm font-black text-gray-800">{rupeesPaise(prod.price)}</span>
                            </td>

                            {/* Stock */}
                            <td className="py-5 pr-4 text-right">
                              <span className={`text-xs font-black px-2.5 py-1 rounded-full border ${
                                prod.stock >= packsFor(prod)[0].kg - 1e-9 
                                  ? 'bg-emerald-50/50 text-emerald-800 border-emerald-100' 
                                  : 'bg-rose-50/50 text-rose-800 border-rose-100 animate-pulse'
                              }`}>
                                {prod.stock !== undefined ? stockText(prod) : '10.00 kg'}
                              </span>
                              {boxStockNote(prod) && <p className="mt-1 text-[10px] font-semibold text-rose-700">{boxStockNote(prod)}</p>}
                            </td>

                            {/* Action buttons */}
                            <td className="py-5 text-center">
                              <div className="flex flex-col sm:flex-row items-center justify-center gap-1.5">
                                <button
                                  onClick={() => startEditingProduct(prod)}
                                  className="text-[9px] font-black uppercase tracking-wider px-3.5 py-2.5 rounded-full border border-emerald-250 hover:bg-emerald-600 hover:text-white text-emerald-700 transition-all cursor-pointer shadow-sm hover:shadow w-full sm:w-auto"
                                >
                                  Edit details
                                </button>
                                <button
                                  onClick={() => handleProductDelete(prod.id, prod.name)}
                                  className="text-[9px] font-black uppercase tracking-wider px-3.5 py-2.5 rounded-full border border-rose-250 hover:bg-rose-600 hover:text-white text-rose-700 transition-all cursor-pointer shadow-sm hover:shadow w-full sm:w-auto"
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
