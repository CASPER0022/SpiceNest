// ==========================================
// PACKING SLIP (PDF, A4)
// For packing an order by hand: who it goes to, every pack with a tick box, and the parcel weight.
// No prices (it can go inside the parcel). Emailed to the shop with every new order.
// ==========================================
import PDFDocument from 'pdfkit';
import { FONT_REGULAR, FONT_BOLD, LOGO, SELLER, pdfBuffer } from './invoice.js';
import { parcelParts } from './delhivery.js';

export const packingSlipFileName = (order) => `Packing-Slip-${order.id}.pdf`;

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
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Packing slip #${order.id}`, Author: SELLER.name } });
  const done = pdfBuffer(doc);
  doc.registerFont('regular', FONT_REGULAR);
  doc.registerFont('bold', FONT_BOLD);
  drawSlip(doc, order);
  doc.end();
  return done;
}

function drawSlip(doc, order) {
  const address = parse(order.address);
  const left = 40;
  const right = doc.page.width - 40;
  const width = right - left;

  // ---- Header
  try {
    doc.image(LOGO, left, 40, { width: 46 });
  } catch {
    // Logo is optional
  }
  doc.font('bold').fontSize(15).fillColor(GREEN).text(SELLER.name, left + 56, 44);
  doc.font('regular').fontSize(8.5).fillColor('#374151').text(SELLER.address, left + 56, 64);
  doc.font('bold').fontSize(18).fillColor(INK).text('PACKING SLIP', left, 40, { width, align: 'right' });
  doc.font('bold').fontSize(13).fillColor(INK).text(`Order #${order.id}`, left, 64, { width, align: 'right' });
  doc.font('regular').fontSize(8.5).fillColor(GREY).text(istDateTime(order.createdAt), left, 82, { width, align: 'right' });

  let y = 104;
  if (order.status && order.status !== 'PAID') {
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
