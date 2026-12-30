// ==========================================
// PACKING SLIP (PDF, A4)
// For packing an order by hand: who it goes to, every pack with a tick box, and the parcel weight.
// No prices (it can go inside the parcel). Emailed to the shop with every new order, and all slips of
// a day in one PDF, after a summary page, with the daily summary (utils/dailySummary.js).
// ==========================================
import PDFDocument from 'pdfkit';
import { FONT_REGULAR, FONT_BOLD, LOGO, SELLER, pdfBuffer } from './invoice.js';
import { parcelParts } from './delhivery.js';
import { trackingInfo } from './carriers.js';

export const packingSlipFileName = (order) => `Packing-Slip-${order.id}.pdf`;
// day: "2026-12-29"
export const packingSlipsFileName = (day) => `Packing-Slips-${dayText(day).replace(/ /g, '-')}.pdf`;

// Shipped: a Delhivery order gets this status when it is booked, often before it is packed
const READY_TO_PACK = ['PAID', 'Processing', 'Shipped'];

const GREEN = '#065f46';
const GREY = '#6b7280';
const INK = '#111827';

const parse = (address) => {
  try {
    return typeof address === 'string' ? JSON.parse(address) : (address || {});
  } catch {
    return {};
  }
};
const dayText = (day) => new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const istDateTime = (date) => new Date(date).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
});
// '250g' -> 250, '1kg' -> 1000
const labelGrams = (label) => {
  const match = String(label || '').trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(kg|g)$/);
  if (!match) return 0;
  return Math.round(Number(match[1]) * (match[2] === 'kg' ? 1000 : 1));
};
const gramsText = (grams) => (grams >= 1000
  ? `${(grams / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`
  : `${grams} g`);
const packText = (label) => String(label || '').replace(/(\d)\s*(k?g)$/i, '$1 $2');

export function renderPackingSlipPdf(order) {
  return renderPackingSlipsPdf([order]);
}

// Several slips in one PDF, each order on a page of its own
// summary: { day: "2026-12-29", packs: [{ name, weight, quantity }] } puts a page about all of them first
export function renderPackingSlipsPdf(orders, summary = null) {
  const title = orders.length === 1 ? `Packing slip #${orders[0].id}` : `Packing slips (${orders.length} orders)`;
  const doc = new PDFDocument({ size: 'A4', margin: 40, autoFirstPage: false, info: { Title: title, Author: SELLER.name } });
  const done = pdfBuffer(doc);
  doc.registerFont('regular', FONT_REGULAR);
  doc.registerFont('bold', FONT_BOLD);
  if (summary) drawSummary(doc, orders, summary);
  orders.forEach((order) => {
    doc.addPage();
    drawSlip(doc, order);
  });
  doc.end();
  return done;
}

// Shop on the left; what the page is on the right, in three lines
function drawHeader(doc, title, line, note) {
  const left = 40;
  const width = doc.page.width - 80;
  try {
    doc.image(LOGO, left, 40, { width: 46 });
  } catch {
    // Logo is optional
  }
  doc.font('bold').fontSize(15).fillColor(GREEN).text(SELLER.name, left + 56, 44);
  doc.font('regular').fontSize(8.5).fillColor('#374151').text(SELLER.address, left + 56, 64);
  doc.font('bold').fontSize(18).fillColor(INK).text(title, left, 40, { width, align: 'right' });
  doc.font('bold').fontSize(13).fillColor(INK).text(line, left, 64, { width, align: 'right' });
  doc.font('regular').fontSize(8.5).fillColor(GREY).text(note, left, 82, { width, align: 'right' });
}

// First page of a day's PDF: every pack to get ready, then the orders with their courier numbers.
// Goes on over more pages when there are many. No prices: it is for the packing staff.
function drawSummary(doc, orders, { day, packs }) {
  const left = 40;
  const right = 555;
  const bottom = 800;
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const tick = (x, y) => doc.rect(x, y, 14, 14).lineWidth(1).strokeColor('#9ca3af').stroke();
  let y = 104;

  const bar = (cells) => {
    doc.rect(left, y, right - left, 22).fillColor('#ecfdf5').fill();
    cells.forEach(([label, x, w, align = 'left']) => doc.font('bold').fontSize(9).fillColor(GREEN).text(label, x, y + 6, { width: w, align }));
    y += 30;
  };
  // A table: its title, its column names and its rows, with the column names again on a new page
  const table = (title, cells, rows, heightOf, draw) => {
    const start = () => {
      doc.font('bold').fontSize(9).fillColor(GREY).text(title, left, y);
      y += 16;
      bar(cells);
    };
    const nextPage = () => {
      doc.addPage();
      y = 40;
    };
    if (y + 46 + (rows.length ? heightOf(rows[0]) : 0) > bottom) nextPage();
    start();
    rows.forEach((row) => {
      const height = Math.max(heightOf(row), 16);
      if (y + height > bottom) {
        nextPage();
        start();
      }
      draw(row);
      y += height + 10;
      doc.moveTo(left, y - 5).lineTo(right, y - 5).lineWidth(0.5).strokeColor('#e5e7eb').stroke();
    });
    y += 14;
  };

  doc.addPage();
  drawHeader(doc, 'ORDER SUMMARY', dayText(day), `${count(orders.length, 'order')}, ${count(packs.reduce((sum, pack) => sum + pack.quantity, 0), 'pack')}`);
  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.8).strokeColor('#d1d5db').stroke();
  y += 14;

  table('PACKS TO GET READY', [['Product', 44, 270], ['Pack', 324, 80], ['Qty', 414, 60, 'right'], ['Ready', 494, 57, 'center']], packs,
    (pack) => doc.font('bold').fontSize(10.5).heightOfString(pack.name, { width: 270 }),
    (pack) => {
      doc.font('bold').fontSize(10.5).fillColor(INK).text(pack.name, 44, y, { width: 270 });
      doc.font('regular').text(packText(pack.weight), 324, y, { width: 80 });
      doc.font('bold').text(`× ${pack.quantity}`, 414, y, { width: 60, align: 'right' });
      tick(515.5, y);
    });

  const shown = orders.map((order) => {
    const address = parse(order.address);
    const courier = trackingInfo(order);
    return {
      id: `#${order.id}`,
      name: address.fullName || 'Customer',
      place: [address.city, address.pincode].filter(Boolean).join(' - '),
      packs: (order.items || []).map((item) => `${item.productName || item.product?.name || 'Product'} ${packText(item.weight)} × ${item.quantity}`).join('\n'),
      courier: courier ? `${courier.name}\n${order.trackingNumber}` : 'Not booked yet',
      hold: order.status && !READY_TO_PACK.includes(order.status) ? `Status: ${order.status}. Check before packing.` : ''
    };
  });
  const nameHeight = (row) => doc.font('bold').fontSize(10.5).heightOfString(row.name, { width: 128 });
  const packsHeight = (row) => doc.font('regular').fontSize(10).heightOfString(row.packs, { width: 178 });
  table('ORDERS', [['Order', 44, 52], ['Customer', 100, 128], ['Packs', 236, 178], ['Courier', 420, 84], ['Packed', 508, 43, 'center']], shown,
    (row) => Math.max(
      nameHeight(row) + (row.place ? doc.font('regular').fontSize(9).heightOfString(row.place, { width: 128 }) : 0),
      packsHeight(row) + (row.hold ? doc.font('bold').fontSize(9).heightOfString(row.hold, { width: 178 }) : 0),
      doc.font('regular').fontSize(9).heightOfString(row.courier, { width: 84 })
    ),
    (row) => {
      const below = y + nameHeight(row);
      const afterPacks = y + packsHeight(row);
      doc.font('bold').fontSize(10.5).fillColor(INK).text(row.id, 44, y, { width: 52 }).text(row.name, 100, y, { width: 128 });
      doc.font('regular').fontSize(9).fillColor('#374151').text(row.place, 100, below, { width: 128 });
      doc.font('regular').fontSize(10).fillColor(INK).text(row.packs, 236, y, { width: 178 });
      if (row.hold) doc.font('bold').fontSize(9).fillColor('#92400e').text(row.hold, 236, afterPacks, { width: 178 });
      doc.font('regular').fontSize(9).fillColor('#374151').text(row.courier, 420, y, { width: 84 });
      tick(522.5, y);
    });
}

function drawSlip(doc, order) {
  const address = parse(order.address);
  const left = 40;
  const right = doc.page.width - 40;
  const width = right - left;
  drawHeader(doc, 'PACKING SLIP', `Order #${order.id}`, istDateTime(order.createdAt));

  let y = 104;
  // Booked with a courier: the number that is on the shipping label
  const courier = trackingInfo(order);
  if (courier) {
    doc.font('bold').fontSize(10).fillColor(INK).text(`${courier.name}: ${order.trackingNumber}`, left, 95, { width, align: 'right' });
    y = 118;
  }
  if (order.status && !READY_TO_PACK.includes(order.status)) {
    doc.roundedRect(left, y, width, 22, 4).fillColor('#fef3c7').fill();
    doc.font('bold').fontSize(9.5).fillColor('#92400e')
      .text(`Status: ${order.status}. Check the order in the dashboard before packing.`, left + 10, y + 6, { width: width - 20 });
    y += 32;
  }
  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.8).strokeColor('#d1d5db').stroke();
  y += 12;

  // ---- Ship to
  doc.font('bold').fontSize(9).fillColor(GREY).text('SHIP TO', left, y);
  y += 14;
  doc.font('bold').fontSize(13).fillColor(INK).text(address.fullName || 'Customer', left, y, { width });
  doc.font('regular').fontSize(10.5).fillColor('#1f2937');
  const street = [address.houseNo, address.area].filter(Boolean).join(', ');
  if (street) doc.text(street, { width });
  if (address.landmark) doc.text(`Landmark: ${address.landmark}`, { width });
  const place = [address.city, address.state].filter(Boolean).join(', ');
  doc.text([place, address.pincode].filter(Boolean).join(' - '), { width });
  if (address.mobileNumber) doc.font('bold').text(`Phone: ${address.mobileNumber}`, { width });
  y = doc.y + 16;

  // ---- Packs
  const cols = [
    { label: '#', width: 26, align: 'left' },
    { label: 'Product', width: 230, align: 'left' },
    { label: 'Pack', width: 70, align: 'left' },
    { label: 'Qty', width: 50, align: 'right' },
    { label: 'Weight', width: 75, align: 'right' },
    { label: 'Packed', width: width - 451, align: 'center' }
  ];
  const drawRow = (values, rowY, { bold = false, size = 10.5, color = INK } = {}) => {
    let x = left;
    let height = 0;
    cols.forEach((col, i) => {
      if (values[i] !== null) {
        doc.font(bold ? 'bold' : 'regular').fontSize(size).fillColor(color)
          .text(String(values[i]), x + 4, rowY, { width: col.width - 8, align: col.align });
        height = Math.max(height, doc.heightOfString(String(values[i]), { width: col.width - 8 }));
      }
      x += col.width;
    });
    return height;
  };

  doc.rect(left, y, width, 22).fillColor('#ecfdf5').fill();
  drawRow(cols.map((c) => c.label), y + 6, { bold: true, size: 9, color: GREEN });
  y += 28;

  const items = order.items || [];
  let packs = 0;
  items.forEach((item, i) => {
    const grams = labelGrams(item.weight) * item.quantity;
    packs += item.quantity;
    const name = item.productName || item.product?.name || 'Product';
    const height = drawRow([i + 1, name, packText(item.weight), `× ${item.quantity}`, grams ? gramsText(grams) : '-', null], y);
    // Tick box
    const boxX = left + cols.slice(0, 5).reduce((s, c) => s + c.width, 0) + (cols[5].width - 14) / 2;
    doc.rect(boxX, y, 14, 14).lineWidth(1).strokeColor('#9ca3af').stroke();
    y += Math.max(height, 16) + 10;
    doc.moveTo(left, y - 5).lineTo(right, y - 5).lineWidth(0.5).strokeColor('#e5e7eb').stroke();
  });

  // ---- Parcel totals
  const { contents, packing } = parcelParts(order);
  y += 6;
  const totals = [
    ['Packs in this parcel', `${packs}`],
    ['Contents', gramsText(contents)],
    ['Packaging (allowed)', gramsText(packing)],
    ['Parcel weight', gramsText(contents + packing)]
  ];
  totals.forEach(([label, value], i) => {
    const last = i === totals.length - 1;
    doc.font(last ? 'bold' : 'regular').fontSize(last ? 11.5 : 10).fillColor(last ? INK : '#374151')
      .text(label, right - 260, y, { width: 160 })
      .text(value, right - 100, y, { width: 96, align: 'right' });
    y += last ? 18 : 15;
  });

  // ---- Checks before sealing
  y += 18;
  doc.font('bold').fontSize(9).fillColor(GREY).text('BEFORE SEALING', left, y);
  y += 14;
  ['Every pack ticked above and sealed', 'Invoice copy inside (if needed)', 'Parcel weighed, label stuck on'].forEach((line) => {
    doc.rect(left, y, 11, 11).lineWidth(1).strokeColor('#9ca3af').stroke();
    doc.font('regular').fontSize(10).fillColor('#374151').text(line, left + 18, y);
    y += 17;
  });

  y += 14;
  doc.font('regular').fontSize(9).fillColor(GREY).text('Packed by: ____________________      Date: ______________', left, y);
}
