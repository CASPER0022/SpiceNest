// ==========================================
// ORDERS REPORT (Excel), downloaded from the dashboard's Orders tab
// One row per order: date and time (IST), customer name, phone and email, value, products and weights, shipping, coupon, delivery
// city and where the customer came from (UTM source / medium / campaign).
// ==========================================
import ExcelJS from 'exceljs';
import { orderAmounts } from './tax.js';
import { PACK_KG } from './pricing.js';

const RUPEES = '"₹"#,##0.00';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function parseAddress(address) {
  try {
    const parsed = typeof address === 'string' ? JSON.parse(address) : address;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

// Orders placed before coupons were saved with the order: the coupon is worked out from the discount,
// using the amounts of that time (STARTER ₹70, SPICE50 ₹50)
const EARLY_COUPON_DISCOUNTS = { 70: 'STARTER', 50: 'SPICE50' };
function couponFor(address, discount) {
  if (typeof address.coupon === 'string') return address.coupon || (discount ? 'Unknown' : '');
  if (!discount) return '';
  return EARLY_COUPON_DISCOUNTS[discount] || 'Unknown';
}

const weightKg = (weight) => PACK_KG[String(weight || '').toLowerCase()] || 0;

export function orderReportRow(order) {
  const address = parseAddress(order.address);
  const { total, itemsTotal, shipping, discount } = orderAmounts(order);
  const items = order.items || [];
  const totalKg = items.reduce((sum, item) => sum + weightKg(item.weight) * item.quantity, 0);
  // Orders placed before the source was saved: unknown; since then, no source means a direct visit
  const source = address.source;
  const recorded = source && typeof source === 'object';

  return {
    id: order.id,
    // Excel shows dates as they are given, so shift to Indian time
    date: new Date(new Date(order.createdAt).getTime() + IST_OFFSET_MS),
    status: order.status,
    customer: address.fullName || order.user?.name || '',
    phone: address.mobileNumber || '',
    email: address.email || order.user?.email || '',
    products: items.map((item) => `${item.productName || item.product?.name || 'Product'} ${item.weight} × ${item.quantity}`).join('\n'),
    totalKg: Math.round(totalKg * 1000) / 1000,
    itemsTotal,
    coupon: couponFor(address, discount),
    discount,
    shipping,
    total,
    city: address.city || '',
    state: address.state || '',
    pincode: address.pincode || '',
    // Manual orders (entered by hand in the dashboard) were first saved with the source "whatsapp"
    utmSource: recorded ? (source.medium === 'manual' ? 'manual' : (source.source || '(direct)')) : 'Not recorded',
    utmMedium: recorded ? source.medium || '' : '',
    utmCampaign: recorded ? source.campaign || '' : ''
  };
}

export async function buildOrdersExcel(orders, title) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Idukki Origins';
  const sheet = workbook.addWorksheet('Orders', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Order ID', key: 'id', width: 10 },
    { header: 'Date & time (IST)', key: 'date', width: 19, style: { numFmt: 'dd mmm yyyy hh:mm' } },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Customer name', key: 'customer', width: 20 },
    { header: 'Phone', key: 'phone', width: 13 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Products & weights', key: 'products', width: 42, style: { alignment: { wrapText: true, vertical: 'top' } } },
    { header: 'Total weight (kg)', key: 'totalKg', width: 12, style: { numFmt: '0.###' } },
    { header: 'Items total', key: 'itemsTotal', width: 13, style: { numFmt: RUPEES } },
    { header: 'Coupon', key: 'coupon', width: 11 },
    { header: 'Discount', key: 'discount', width: 11, style: { numFmt: RUPEES } },
    { header: 'Shipping charged', key: 'shipping', width: 12, style: { numFmt: RUPEES } },
    { header: 'Order value (paid)', key: 'total', width: 14, style: { numFmt: RUPEES } },
    { header: 'Delivery city', key: 'city', width: 18 },
    { header: 'State', key: 'state', width: 16 },
    { header: 'Pincode', key: 'pincode', width: 9 },
    { header: 'UTM source', key: 'utmSource', width: 16 },
    { header: 'UTM medium', key: 'utmMedium', width: 12 },
    { header: 'UTM campaign', key: 'utmCampaign', width: 22 }
  ];

  const rows = orders.map(orderReportRow);
  for (const row of rows) sheet.addRow(row).alignment = { vertical: 'top', wrapText: true };

  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 30;
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columns.length } };

  const sum = (key) => Math.round(rows.reduce((total, row) => total + (row[key] || 0), 0) * 100) / 100;
  const totals = sheet.addRow({
    id: 'Total',
    status: `${rows.length} orders`,
    totalKg: sum('totalKg'),
    itemsTotal: sum('itemsTotal'),
    discount: sum('discount'),
    shipping: sum('shipping'),
    total: sum('total')
  });
  totals.font = { bold: true };

  sheet.addRow({});
  sheet.addRow({ id: title });
  sheet.addRow({ id: 'UTM source "Not recorded": placed before visit sources were saved. "(direct)": no campaign tag or linking site.' });

  return workbook.xlsx.writeBuffer();
}
