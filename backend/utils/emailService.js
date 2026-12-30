import { BrevoClient } from '@getbrevo/brevo';
import dotenv from 'dotenv';
import { plainPersonName } from './personName.js';
import { orderAmounts } from './tax.js';
import { packsFor } from './pricing.js';
import { trackingInfo } from './carriers.js';

dotenv.config();

// Emails are sent from SENDER_EMAIL, which must be a verified sender in Brevo (Senders & IP),
// otherwise Brevo rejects every email. Customer replies go to SUPPORT_EMAIL.
const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || 'heyitsmealbinjohn@gmail.com';
const SUPPORT_EMAIL = 'info.idukkiorigins@gmail.com';

// Every user- or admin-supplied value interpolated into email HTML MUST go through this.
const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Product photos are stored as site paths ("/images/pepper/pepper-1.jpg"); emails need full URLs.
// Images always come from the public site: mail apps cannot load them from a local dev server.
const SITE_URL = (process.env.FRONTEND_URL || 'https://www.idukkiorigins.com').replace(/\/+$/, '');
const PUBLIC_SITE_URL = /localhost|127\.0\.0\.1/.test(SITE_URL) ? 'https://www.idukkiorigins.com' : SITE_URL;
// "?v=<today>": Gmail caches images by URL, so without it a replaced product photo would keep
// showing the old picture in emails. A daily version fetches the current photo at least once a day.
const absoluteImageUrl = (path) => {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const version = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${encodeURI(`${PUBLIC_SITE_URL}/${String(path).replace(/^\/+/, '')}`)}?v=${version}`;
};

// Escaped address field, or '' when missing (so it never renders as "undefined")
const addr = (address, field) => escapeHtml(address && address[field] ? address[field] : '');

// ---------- Order confirmation email ----------
// Farm-direct look: cream paper, forest green, the logo, who grew
// each spice and the short trip from the farm to the customer. Table layout and inline styles
// only, so it renders the same in Gmail, Outlook and phone mail apps. No emoji.
const BRAND = {
  green: '#14532d',      // forest green (logo)
  greenSoft: '#e8f0e6',
  cream: '#f7f3ea',      // page background
  paper: '#fffdf8',      // card background
  earth: '#8a5a2b',      // cardamom / soil brown accents
  ink: '#1f2a1f',
  muted: '#6b6f64',
  line: '#e6dfcf'
};
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "Arial, Helvetica, sans-serif";
const rupeesText = (n) => `&#8377;${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Order number, date and total on the green header. Each column is top-aligned and its value
// never wraps, so the three stay apart and level on narrow phone screens.
const summaryCell = (label, value, align = 'left') => `
            <td style="vertical-align:top;text-align:${align};padding:0 ${align === 'right' ? '0' : '14px'} 0 0;font-family:${SANS};font-size:11px;letter-spacing:1px;color:#d9e8d4;">${label}<div style="margin-top:3px;font-size:16px;font-weight:bold;letter-spacing:0;color:#ffffff;white-space:nowrap;">${value}</div></td>`;
const orderSummaryRow = (order, dateLabel) => {
  const date = new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>${summaryCell('ORDER', `#${escapeHtml(order.id)}`)}${summaryCell(dateLabel, escapeHtml(date))}${summaryCell('TOTAL PAID', rupeesText(order.totalAmount), 'right')}
          </tr></table>`;
};

// One item row: photo, name, weight, what a Spice Box holds, quantity and line total
const confirmationItemRow = (item) => {
  const url = absoluteImageUrl(item.productImage || item.product?.images?.[0]);
  const photo = url
    ? `<img src="${escapeHtml(url)}" width="64" height="64" alt="" style="display:block;width:64px;height:64px;object-fit:cover;border-radius:10px;border:1px solid ${BRAND.line};">`
    : `<div style="width:64px;height:64px;border-radius:10px;background:${BRAND.greenSoft};"></div>`;
  return `
              <tr>
                <td style="padding:14px 0;border-bottom:1px solid ${BRAND.line};width:76px;vertical-align:top;">${photo}</td>
                <td style="padding:14px 10px;border-bottom:1px solid ${BRAND.line};vertical-align:top;font-family:${SANS};">
                  <div style="font-family:${SERIF};font-size:17px;color:${BRAND.ink};font-weight:bold;">${escapeHtml(item.productName || item.product?.name || 'Product')}</div>
                  <div style="margin-top:4px;font-size:12px;color:${BRAND.muted};">${escapeHtml(item.weight)} &middot; Qty ${escapeHtml(item.quantity)}</div>
                  ${boxContents(item) ? `<div style="margin-top:6px;font-size:12px;color:${BRAND.earth};">${escapeHtml(boxContents(item))}</div>` : ''}
                </td>
                <td style="padding:14px 0;border-bottom:1px solid ${BRAND.line};vertical-align:top;text-align:right;font-family:${SANS};font-size:15px;color:${BRAND.ink};white-space:nowrap;">${rupeesText(item.price * item.quantity)}</td>
              </tr>`;
};

// One step of "From our farm to your kitchen"
const journeyStep = (number, title, text) => `
                <td style="width:33%;padding:0 6px;vertical-align:top;text-align:center;font-family:${SANS};">
                  <div style="width:34px;height:34px;line-height:34px;margin:0 auto 8px;border-radius:17px;background:${BRAND.green};color:#ffffff;font-weight:bold;font-size:14px;">${number}</div>
                  <div style="font-family:${SERIF};font-size:14px;font-weight:bold;color:${BRAND.ink};">${title}</div>
                  <div style="margin-top:4px;font-size:12px;line-height:1.5;color:${BRAND.muted};">${text}</div>
                </td>`;

/**
 * HTML of the order confirmation email (also used for previews).
 * @param {object} order - Prisma order with items (and items.product.farmer for "Grown by")
 * @param {object} opts - { buyerName, address, includeBuyerDetails, trackingUrl, invoiceName }
 */
// The wording of the order emails follows what the order holds: spices (as always), small bee
// honey, or both. Honey is found by the product name, as in invoice.js's HSN codes.
const GOODS = {
  spices: {
    what: 'spices', are: 'are', have: 'have', them: 'them', they: 'they are', their: 'their', cameFrom: 'were grown by',
    onTheirWay: 'Your spices are on their way',
    step1: ['Picked at the farm', 'Your spices come from the latest harvest of our farmers in Idukki.'],
    step2: 'Packed in small batches so the aroma stays locked in.',
    packing: 'being weighed and packed by hand',
    tipOrdered: 'keep your spices whole until you cook, in an airtight jar away from light and heat. They stay fragrant for months.',
    tipArrives: 'check the pouches, then keep your spices in an airtight jar away from light and heat.',
    freshHeading: 'Keep them fresh:',
    tipDelivered: 'store your spices in an airtight jar, away from sunlight and the heat of the stove, and use a dry spoon. They will keep their aroma for months.',
    likeIt: 'How did you like them?'
  },
  honey: {
    what: 'honey', are: 'is', have: 'has', them: 'it', they: 'it is', their: 'its', cameFrom: 'came from',
    onTheirWay: 'Your honey is on its way',
    step1: ['From the farm', 'Your honey comes from the hives of our farmers in Idukki.'],
    step2: 'Sealed in its jar and packed with care for the journey.',
    packing: 'being packed by hand',
    tipOrdered: 'keep the jar tightly closed in a cool, dry place away from sunlight, and always use a dry spoon. It does not need the fridge.',
    tipArrives: 'check the jar, then keep it tightly closed in a cool, dry place away from sunlight.',
    freshHeading: 'Keep it at its best:',
    tipDelivered: 'keep the honey jar tightly closed in a cool, dry place away from sunlight, and always use a dry spoon.',
    likeIt: 'How did you like it?'
  },
  mixed: {
    what: 'spices and honey', are: 'are', have: 'have', them: 'them', they: 'they are', their: 'their', cameFrom: 'came from',
    onTheirWay: 'Your spices and honey are on their way',
    step1: ['From the farm', 'Your spices and honey come from our farmers in Idukki.'],
    step2: 'Packed in small batches, with the honey jar wrapped for the journey.',
    packing: 'being weighed and packed by hand',
    tipOrdered: 'keep your spices whole until you cook, in an airtight jar away from light and heat, and keep the honey jar tightly closed in a cool, dry place.',
    tipArrives: 'check the pouches and the jar, then keep your spices in an airtight jar away from light and heat.',
    freshHeading: 'Keep them fresh:',
    tipDelivered: 'store your spices in an airtight jar away from sunlight and the heat of the stove, keep the honey jar tightly closed, and always use a dry spoon.',
    likeIt: 'How did you like them?'
  }
};
const isHoney = (item) => /honey/i.test(item?.productName || item?.product?.name || '');
// What a box of several spices holds, or ''
const boxContents = (item) => (item?.product && packsFor(item.product)[item.weight]?.contents) || '';
export function orderGoods(order) {
  const items = order?.items || [];
  const honey = items.filter(isHoney).length;
  const base = honey === 0 ? GOODS.spices : honey === items.length ? GOODS.honey : GOODS.mixed;
  return {
    ...base,
    // The products are sourced, so the emails make no farm claim
    sourced: true,
    step1: ['Chosen with care', 'Sourced for quality and checked before packing.'],
    // Honey (alone or with spices) keeps its own line
    tagline: base === GOODS.spices
      ? 'Farm-direct spices from the hills of Idukki, Kerala'
      : `${base.what.charAt(0).toUpperCase()}${base.what.slice(1)} packed by hand in Idukki, Kerala`,
    confirmedLine: `The ${base.what} you chose ${base.are} now being hand-packed for you in Idukki.`,
    fresh: base.what,
    thanksLine: 'Thank you for buying from Idukki Origins. We hope you enjoy them.',
    reviewLine: `A short review helps other families choose their ${base.what}, and tells us what you liked.`,
    replyLine: 'Just reply to this email and tell us. We love hearing how you enjoyed your order.'
  };
}

export function orderConfirmationHtml(order, { buyerName = '', address = {}, includeBuyerDetails = false, trackingUrl = '', invoiceName = '' } = {}) {
  const g = orderGoods(order);
  const firstName = escapeHtml(String(buyerName || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Your Idukki Origins order #${escapeHtml(order.id)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">Thank you! Your ${g.what} ${g.are} being packed in Idukki and will be on ${g.their} way soon.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">${g.tagline}</div>
        </td></tr>

        <!-- Thank you -->
        <tr><td style="padding:28px 32px 8px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:28px;line-height:1.25;color:#ffffff;">Thank you${firstName ? `, ${firstName}` : ''}!</div>
          <div style="margin-top:10px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Your order is confirmed. ${g.confirmedLine}
          </div>
        </td></tr>
        <tr><td style="padding:16px 32px 24px;background:${BRAND.green};">
          ${orderSummaryRow(order, 'DATE')}
        </td></tr>
${trackingUrl ? `
        <!-- Track -->
        <tr><td align="center" style="padding:28px 32px 4px;">
          <a href="${escapeHtml(trackingUrl)}" style="display:inline-block;background:${BRAND.earth};color:#ffffff;text-decoration:none;font-family:${SANS};font-weight:bold;font-size:15px;padding:14px 30px;border-radius:30px;">Track your order</a>
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;color:${BRAND.muted};">Keep this link private: it shows your delivery details.</div>
        </td></tr>` : ''}

        <!-- Items -->
        <tr><td style="padding:24px 32px 8px;">
          <div style="font-family:${SERIF};font-size:20px;color:${BRAND.ink};">From Idukki to your kitchen</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
            ${order.items.map(confirmationItemRow).join('')}
            <tr>
              <td colspan="2" style="padding:14px 0 0;font-family:${SANS};font-size:14px;color:${BRAND.muted};">Total paid (incl. all taxes and shipping)</td>
              <td style="padding:14px 0 0;text-align:right;font-family:${SERIF};font-size:20px;font-weight:bold;color:${BRAND.green};white-space:nowrap;">${rupeesText(order.totalAmount)}</td>
            </tr>
          </table>
        </td></tr>

        <!-- Journey -->
        <tr><td style="padding:28px 26px 8px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.greenSoft};border-radius:14px;">
            <tr><td colspan="3" style="padding:20px 20px 14px;text-align:center;font-family:${SERIF};font-size:17px;color:${BRAND.green};">What happens next</td></tr>
            <tr>
              ${journeyStep(1, g.step1[0], g.step1[1])}
              ${journeyStep(2, 'Hand-packed', g.step2)}
              ${journeyStep(3, 'Shipped to you', 'We email you the courier and tracking number once it ships.')}
            </tr>
            <tr><td colspan="3" style="height:20px;"></td></tr>
          </table>
        </td></tr>

        <!-- Freshness tip -->
        <tr><td style="padding:20px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="border-left:3px solid ${BRAND.earth};padding:4px 0 4px 14px;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.ink};">
              <strong style="font-family:${SERIF};font-size:14px;">A tip from us:</strong>
              ${g.tipOrdered}
            </td>
          </tr></table>
        </td></tr>
${includeBuyerDetails ? `
        <!-- Address -->
        <tr><td style="padding:24px 32px 4px;font-family:${SANS};">
          <div style="font-family:${SERIF};font-size:16px;color:${BRAND.ink};">Delivering to</div>
          <div style="margin-top:6px;font-size:13px;line-height:1.6;color:${BRAND.muted};">
            ${addr(address, 'fullName')}<br>
            ${addr(address, 'houseNo')}, ${addr(address, 'area')}<br>
            ${addr(address, 'city')}, ${addr(address, 'state')} - ${addr(address, 'pincode')}<br>
            Phone: ${addr(address, 'mobileNumber')}
          </div>
        </td></tr>` : ''}
${invoiceName ? `
        <tr><td style="padding:18px 32px 0;font-family:${SANS};font-size:13px;color:${BRAND.muted};">
          Your GST invoice is attached to this email (${escapeHtml(invoiceName)}).
        </td></tr>` : ''}

        <!-- Help + footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Questions about your order? Just reply to this email,<br>
          or WhatsApp us at <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Sends an order confirmation email to the customer using Brevo API.
 * @param {string} to - Customer's email address
 * @param {object} order - The order object from Prisma
 * @param {string} [trackingUrl] - Secret tracking link for this order
 * @param {object} [opts]
 * @param {boolean} [opts.includeBuyerDetails=false] - include the buyer's name and shipping address.
 *        Only for verified recipients: for guests every buyer-typed value is left out.
 * @param {{ name: string, content: Buffer }} [opts.invoice] - PDF invoice to attach
 */
export async function sendOrderConfirmation(to, order, trackingUrl, { includeBuyerDetails = false, invoice = null } = {}) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }

    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });

    let address = {};
    try {
      address = typeof order.address === 'string' ? JSON.parse(order.address) : (order.address || {});
    } catch (e) {
      console.error('Failed to parse order address:', e);
    }
    // Guests: their name only if it is a plain personal name (see personName.js)
    const buyerName = includeBuyerDetails ? (address.fullName || '') : plainPersonName(address.fullName);

    const htmlContent = orderConfirmationHtml(order, {
      buyerName, address, includeBuyerDetails, trackingUrl, invoiceName: invoice?.name || ''
    });

    const response = await client.transactionalEmails.sendTransacEmail({
      subject: `Order #${order.id} confirmed: your ${orderGoods(order).fresh} ${orderGoods(order).are} being packed`,
      htmlContent,
      sender: { name: "Idukki Origins", email: SENDER_EMAIL },
      to: [{ email: to, name: buyerName || "Valued Customer" }],
      replyTo: { email: SUPPORT_EMAIL, name: "Idukki Origins Support" },
      ...(invoice && { attachment: [{ name: invoice.name, content: invoice.content.toString('base64') }] })
    });

    console.log('✅ Email sent via Brevo:', response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error('❌ Failed to send email via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- Account emails (verify email, reset password) ----------
// Same farm-direct look as the order emails: logo, green heading, one clear button, the link as
// text for mail apps that block buttons, and a short safety note. No emoji.
function accountEmailHtml({ title, preheader, name, heading, intro, buttonText, url, validity, safety }) {
  const firstName = escapeHtml(String(name || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');
  const safeUrl = escapeHtml(url);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">Farm-direct spices from the hills of Idukki, Kerala</div>
        </td></tr>

        <!-- Heading -->
        <tr><td style="padding:28px 32px 26px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:28px;line-height:1.25;color:#ffffff;">${escapeHtml(heading)}</div>
          <div style="margin-top:10px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Hi${firstName ? ` ${firstName}` : ' there'}, ${escapeHtml(intro)}
          </div>
        </td></tr>

        <!-- Button -->
        <tr><td align="center" style="padding:32px 32px 8px;">
          <a href="${safeUrl}" style="display:inline-block;background:${BRAND.green};color:#ffffff;text-decoration:none;font-family:${SANS};font-weight:bold;font-size:16px;padding:14px 36px;border-radius:30px;">${escapeHtml(buttonText)}</a>
          <div style="margin-top:12px;font-family:${SANS};font-size:13px;color:${BRAND.ink};">${validity}</div>
        </td></tr>

        <!-- Safety note -->
        <tr><td style="padding:22px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="border-left:3px solid ${BRAND.earth};padding:4px 0 4px 14px;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.ink};">
              ${safety}
            </td>
          </tr></table>
        </td></tr>

        <!-- Link as text -->
        <tr><td style="padding:22px 32px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${BRAND.muted};">
          Button not working? Copy this link into your browser:<br>
          <a href="${safeUrl}" style="color:${BRAND.green};word-break:break-all;">${safeUrl}</a>
        </td></tr>

        <!-- Help + footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Need help? Reply to this email, or WhatsApp us at
          <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** HTML of the "verify your email" email (also used for previews). */
export const verificationEmailHtml = (name, verifyUrl) => accountEmailHtml({
  title: 'Verify your Idukki Origins account',
  preheader: 'One click to confirm your email and finish setting up your account.',
  name,
  heading: 'Welcome to Idukki Origins',
  intro: 'thank you for joining us. Please confirm your email address to finish setting up your account.',
  buttonText: 'Verify my email',
  url: verifyUrl,
  validity: 'This link works for <strong>24 hours</strong>.',
  safety: `<strong style="font-family:${SERIF};font-size:14px;">Didn't sign up?</strong> Someone may have typed your email by mistake. You can ignore this email and no account will be activated.`
});

/** HTML of the "reset your password" email (also used for previews). */
export const passwordResetEmailHtml = (name, resetUrl) => accountEmailHtml({
  title: 'Reset your Idukki Origins password',
  preheader: 'Use this link within 1 hour to choose a new password.',
  name,
  heading: 'Reset your password',
  intro: 'we received a request to reset the password of your Idukki Origins account. Choose a new one with the button below.',
  buttonText: 'Choose a new password',
  url: resetUrl,
  validity: 'This link works for <strong>1 hour</strong> and can be used once.',
  safety: `<strong style="font-family:${SERIF};font-size:14px;">Didn't ask for this?</strong> You can ignore this email: your password stays the same. Please don't forward this email or share the link with anyone.`
});

async function sendAccountEmail(to, name, subject, htmlContent, label) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }
    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });
    const response = await client.transactionalEmails.sendTransacEmail({
      subject,
      htmlContent,
      sender: { name: "Idukki Origins", email: SENDER_EMAIL },
      to: [{ email: to, name: name || "Valued Customer" }],
      replyTo: { email: SUPPORT_EMAIL, name: "Idukki Origins Support" }
    });
    console.log(`✅ ${label} email sent via Brevo:`, response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error(`❌ Failed to send ${label.toLowerCase()} email via Brevo:`, error.response?.body || error);
    return false;
  }
}

/**
 * Sends the email verification link to a new customer using Brevo API.
 * @param {string} to - Customer's email address
 * @param {string} name - Customer's name
 * @param {string} verifyUrl - The verification URL
 */
export function sendVerificationEmail(to, name, verifyUrl) {
  return sendAccountEmail(to, name, 'Verify your Idukki Origins account', verificationEmailHtml(name, verifyUrl), 'Verification');
}

/**
 * Sends a password reset link to the customer using Brevo API.
 * @param {string} to - Customer's email address
 * @param {string} name - Customer's name
 * @param {string} resetUrl - The password reset URL
 */
export function sendPasswordResetEmail(to, name, resetUrl) {
  return sendAccountEmail(to, name, 'Reset your Idukki Origins password', passwordResetEmailHtml(name, resetUrl), 'Reset');
}

/**
 * HTML of the email an admin writes to a customer about an order (also used for previews).
 * Same farm-direct look as the order confirmation.
 * @param {object} order - Prisma order with items (and items.product.farmer for "Grown by")
 * @param {object} opts - { name, message, address }
 */
export function customMessageHtml(order, { name = '', message = '', address = {} } = {}) {
  const g = orderGoods(order);
  const firstName = escapeHtml(String(name || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');
  // Escape first, then keep the admin's line breaks
  const formattedMessage = escapeHtml(message).replace(/\r?\n/g, '<br>');
  const preview = String(message).replace(/\s+/g, ' ').trim().slice(0, 120);
  const hasAddress = address && (address.houseNo || address.city || address.pincode);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>A message about your Idukki Origins order #${escapeHtml(order.id)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preview)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">${g.tagline}</div>
        </td></tr>

        <!-- Heading -->
        <tr><td style="padding:28px 32px 8px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:26px;line-height:1.25;color:#ffffff;">A message about your order</div>
          <div style="margin-top:8px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Hi${firstName ? ` ${firstName}` : ''}, we have an update for you from Idukki.
          </div>
        </td></tr>
        <tr><td style="padding:16px 32px 24px;background:${BRAND.green};">
          ${orderSummaryRow(order, 'PLACED ON')}
        </td></tr>

        <!-- The message -->
        <tr><td style="padding:28px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.greenSoft};border-radius:14px;"><tr>
            <td style="border-left:4px solid ${BRAND.earth};border-radius:14px;padding:20px 22px;">
              <div style="font-family:${SANS};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:${BRAND.earth};font-weight:bold;">From the Idukki Origins team</div>
              <div style="margin-top:10px;font-family:${SANS};font-size:16px;line-height:1.7;color:${BRAND.ink};">${formattedMessage}</div>
            </td>
          </tr></table>
        </td></tr>

        <!-- Items -->
        <tr><td style="padding:28px 32px 8px;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">Your order</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
            ${order.items.map(confirmationItemRow).join('')}
            <tr>
              <td colspan="2" style="padding:14px 0 0;font-family:${SANS};font-size:14px;color:${BRAND.muted};">Total paid (incl. all taxes and shipping)</td>
              <td style="padding:14px 0 0;text-align:right;font-family:${SERIF};font-size:18px;font-weight:bold;color:${BRAND.green};white-space:nowrap;">${rupeesText(order.totalAmount)}</td>
            </tr>
          </table>
        </td></tr>
${hasAddress ? `
        <!-- Address -->
        <tr><td style="padding:24px 32px 4px;font-family:${SANS};">
          <div style="font-family:${SERIF};font-size:16px;color:${BRAND.ink};">Delivering to</div>
          <div style="margin-top:6px;font-size:13px;line-height:1.6;color:${BRAND.muted};">
            ${addr(address, 'fullName') || escapeHtml(name)}<br>
            ${addr(address, 'houseNo')}, ${addr(address, 'area')}<br>
            ${addr(address, 'city')}, ${addr(address, 'state')} - ${addr(address, 'pincode')}<br>
            Phone: ${addr(address, 'mobileNumber')}
          </div>
        </td></tr>` : ''}

        <!-- Help + footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Want to reply? Just answer this email,<br>
          or WhatsApp us at <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Sends a message written by an admin to the customer of an order.
 * @param {string} to - Customer's email address
 * @param {string} name - Customer's name
 * @param {object} order - The order object from Prisma (with items)
 * @param {string} messageContent - The message content written by the admin
 */
export async function sendCustomAdminMessage(to, name, order, messageContent) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }

    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });

    let address = {};
    try {
      address = typeof order.address === 'string' ? JSON.parse(order.address) : (order.address || {});
    } catch (e) {
      console.error('Failed to parse order address:', e);
    }

    const response = await client.transactionalEmails.sendTransacEmail({
      subject: `A message about your Idukki Origins order #${order.id}`,
      htmlContent: customMessageHtml(order, { name, message: messageContent, address }),
      sender: { name: 'Idukki Origins', email: SENDER_EMAIL },
      to: [{ email: to, name: name || 'Valued Customer' }],
      replyTo: { email: SUPPORT_EMAIL, name: 'Idukki Origins Support' }
    });

    console.log('✅ Custom message email sent via Brevo:', response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error('❌ Failed to send custom message email via Brevo:', error.response?.body || error);
    return false;
  }
}

// One step of the parcel's progress in the shipping email: done steps are filled green
const progressStep = (title, text, done, number = 3) => `
                <td style="width:33%;padding:0 6px;vertical-align:top;text-align:center;font-family:${SANS};">
                  <div style="width:30px;height:30px;line-height:30px;margin:0 auto 8px;border-radius:15px;font-weight:bold;font-size:14px;${done
                    ? `background:${BRAND.green};color:#ffffff;`
                    : `background:${BRAND.paper};color:${BRAND.muted};border:2px solid ${BRAND.line};line-height:26px;width:26px;height:26px;`}">${done ? '&#10003;' : number}</div>
                  <div style="font-family:${SERIF};font-size:14px;font-weight:bold;color:${done ? BRAND.ink : BRAND.muted};">${title}</div>
                  <div style="margin-top:4px;font-size:12px;line-height:1.5;color:${BRAND.muted};">${text}</div>
                </td>`;

/**
 * HTML of the "your order has shipped" email (also used for previews). Farm-direct look.
 * @param {object} order - Order with items (and items.product.farmer for "Grown by")
 * @param {object} opts - { name, trackingNumber, trackingUrl, carrier: { name, numberLabel, url, help } }
 */
export function shippingUpdateHtml(order, { name = '', trackingNumber = '', trackingUrl = '', carrier } = {}) {
  const g = orderGoods(order);
  const firstName = escapeHtml(String(name || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');
  const carrierName = escapeHtml(carrier.name);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Your Idukki Origins order #${escapeHtml(order.id)} has shipped</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">Your ${g.what} ${g.have} left Idukki with ${carrierName}. Tracking number ${escapeHtml(trackingNumber)}.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">${g.tagline}</div>
        </td></tr>

        <!-- Heading -->
        <tr><td style="padding:28px 32px 26px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:28px;line-height:1.25;color:#ffffff;">${g.onTheirWay}</div>
          <div style="margin-top:10px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Hi${firstName ? ` ${firstName}` : ''}, your order <strong style="color:#ffffff;">#${escapeHtml(order.id)}</strong> has been packed by hand
            in Idukki and handed over to <strong style="color:#ffffff;">${carrierName}</strong>.
          </div>
        </td></tr>

        <!-- Tracking -->
        <tr><td style="padding:28px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.greenSoft};border-radius:14px;">
            <tr><td align="center" style="padding:24px 20px;font-family:${SANS};">
              <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;font-weight:bold;color:${BRAND.earth};">${carrierName} ${escapeHtml(carrier.numberLabel)}</div>
              <div style="margin:10px 0 18px;font-family:'Courier New',Courier,monospace;font-size:26px;font-weight:bold;letter-spacing:3px;color:${BRAND.ink};">${escapeHtml(trackingNumber)}</div>
              <a href="${escapeHtml(carrier.url)}" style="display:inline-block;background:${BRAND.earth};color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 30px;border-radius:30px;">Track on ${carrierName}</a>
              <div style="margin-top:12px;font-size:12px;line-height:1.6;color:${BRAND.muted};">${escapeHtml(carrier.help)} Tracking usually starts within 24 hours of booking.</div>
            </td></tr>
          </table>
        </td></tr>

        <!-- Progress -->
        <tr><td style="padding:28px 26px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            ${progressStep('Packed', 'Hand-packed in small batches in Idukki.', true)}
            ${progressStep('Shipped', `Now with ${carrierName}.`, true)}
            ${progressStep('Delivered', 'Usually 1 to 10 days, depending on your PIN code.', false)}
          </tr></table>
        </td></tr>

        <!-- Items -->
        <tr><td style="padding:28px 32px 8px;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">In your parcel</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
            ${order.items.map(confirmationItemRow).join('')}
          </table>
        </td></tr>
${trackingUrl ? `
        <tr><td align="center" style="padding:20px 32px 0;">
          <a href="${escapeHtml(trackingUrl)}" style="display:inline-block;border:2px solid ${BRAND.green};color:${BRAND.green};text-decoration:none;font-family:${SANS};font-weight:bold;font-size:14px;padding:10px 24px;border-radius:30px;">View your order status</a>
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;color:${BRAND.muted};">Keep this link private: it shows your delivery details.</div>
        </td></tr>` : ''}

        <!-- When it arrives -->
        <tr><td style="padding:26px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="border-left:3px solid ${BRAND.earth};padding:4px 0 4px 14px;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.ink};">
              <strong style="font-family:${SERIF};font-size:14px;">When your parcel arrives:</strong>
              ${g.tipArrives}
              If anything is damaged, send us a photo within 7 days and we will make it right.
            </td>
          </tr></table>
        </td></tr>

        <!-- Help + footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Questions about your delivery? Just reply to this email,<br>
          or WhatsApp us at <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Tells the customer their parcel has been booked with the courier, with the tracking number.
 * @param {string} to - recipient (verified account email, or the guest's checkout email)
 * @param {string} name - greeting name ('' for the generic greeting)
 * @param {object} order - Order with items
 * @param {string} trackingNumber - courier tracking number, e.g. EM123456789IN
 * @param {string} [trackingUrl] - secret order tracking link on our site
 * @param {{ name: string, url: string, help: string, numberLabel: string }} carrier - see utils/carriers.js
 */
export async function sendShippingUpdate(to, name, order, trackingNumber, trackingUrl, carrier) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }

    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });

    const response = await client.transactionalEmails.sendTransacEmail({
      subject: `Shipped! Your Idukki Origins order #${order.id} is on its way`,
      htmlContent: shippingUpdateHtml(order, { name, trackingNumber, trackingUrl, carrier }),
      sender: { name: "Idukki Origins", email: SENDER_EMAIL },
      to: [{ email: to, name: name || "Valued Customer" }],
      replyTo: { email: SUPPORT_EMAIL, name: "Idukki Origins Support" }
    });

    console.log('✅ Shipping update email sent via Brevo:', response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error('❌ Failed to send shipping update email via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- Order processing ("we are packing your order") email ----------
/**
 * HTML of the "we are packing your order" email (also used for previews). Farm-direct look.
 * @param {object} order - Order with items (and items.product.farmer for "Grown by")
 * @param {object} opts - { name, trackingUrl }
 */
export function orderProcessingHtml(order, { name = '', trackingUrl = '' } = {}) {
  const g = orderGoods(order);
  const firstName = escapeHtml(String(name || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');
  // Items, shipping and coupon discount as the order was charged (utils/tax.js orderAmounts)
  const { itemsTotal, shipping, discount } = orderAmounts(order);
  const showBreakdown = shipping > 0 || discount > 0;
  const amountRow = (label, value, color = BRAND.muted) => `
            <tr>
              <td colspan="2" style="padding:10px 0 0;font-family:${SANS};font-size:14px;color:${color};">${label}</td>
              <td style="padding:10px 0 0;text-align:right;font-family:${SANS};font-size:14px;color:${color};white-space:nowrap;">${value}</td>
            </tr>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>We are packing your Idukki Origins order #${escapeHtml(order.id)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">Your ${g.what} ${g.are} ${g.packing} in Idukki. We will send the tracking number once it ships.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">${g.tagline}</div>
        </td></tr>

        <!-- Heading -->
        <tr><td style="padding:28px 32px 26px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:28px;line-height:1.25;color:#ffffff;">We are packing your order</div>
          <div style="margin-top:10px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Hi${firstName ? ` ${firstName}` : ''}, good news: your ${g.what} ${g.are} ${g.packing}
            in Idukki.
          </div>
          <div style="margin-top:18px;">${orderSummaryRow(order, 'ORDERED')}</div>
        </td></tr>

        <!-- Progress -->
        <tr><td style="padding:28px 26px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            ${progressStep('Order received', 'Payment confirmed. Thank you!', true)}
            ${progressStep('Packing', g.sourced ? 'Checked and sealed in small batches.' : 'Fresh from this season, sealed in small batches.', true)}
            ${progressStep('Shipped', 'We will email your tracking number.', false)}
          </tr></table>
        </td></tr>

        <!-- Items -->
        <tr><td style="padding:28px 32px 8px;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">Being packed for you</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
            ${order.items.map(confirmationItemRow).join('')}
            ${showBreakdown ? amountRow('Items', rupeesText(itemsTotal)) : ''}
            ${shipping > 0 ? amountRow('Shipping', rupeesText(shipping)) : ''}
            ${discount > 0 ? amountRow('Discount', `&minus;${rupeesText(discount)}`, BRAND.green) : ''}
            <tr>
              <td colspan="2" style="padding:14px 0 0;font-family:${SANS};font-size:14px;color:${BRAND.muted};">Total paid (incl. all taxes and shipping)</td>
              <td style="padding:14px 0 0;text-align:right;font-family:${SERIF};font-size:20px;font-weight:bold;color:${BRAND.green};white-space:nowrap;">${rupeesText(order.totalAmount)}</td>
            </tr>
          </table>
        </td></tr>
${trackingUrl ? `
        <tr><td align="center" style="padding:20px 32px 0;">
          <a href="${escapeHtml(trackingUrl)}" style="display:inline-block;border:2px solid ${BRAND.green};color:${BRAND.green};text-decoration:none;font-family:${SANS};font-weight:bold;font-size:14px;padding:10px 24px;border-radius:30px;">View your order status</a>
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;color:${BRAND.muted};">Keep this link private: it shows your delivery details.</div>
        </td></tr>` : ''}

        <!-- What happens next -->
        <tr><td style="padding:26px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="border-left:3px solid ${BRAND.earth};padding:4px 0 4px 14px;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.ink};">
              <strong style="font-family:${SERIF};font-size:14px;">What happens next:</strong>
              your parcel usually leaves Idukki within 1 to 2 working days. As soon as it is booked with the courier,
              we will email you the tracking number.
            </td>
          </tr></table>
        </td></tr>

        <!-- Help + footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Need to change something? Just reply to this email,<br>
          or WhatsApp us at <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Tells the customer their order is being packed (sent when an order moves from PAID to Processing).
 * @param {string} to - recipient
 * @param {string} name - greeting name ('' for the generic greeting)
 * @param {object} order - Order with items
 * @param {string} [trackingUrl] - secret order tracking link on our site
 */
export async function sendOrderProcessing(to, name, order, trackingUrl) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }

    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });

    const response = await client.transactionalEmails.sendTransacEmail({
      subject: `We are packing your Idukki Origins order #${order.id}`,
      htmlContent: orderProcessingHtml(order, { name, trackingUrl }),
      sender: { name: "Idukki Origins", email: SENDER_EMAIL },
      to: [{ email: to, name: name || "Valued Customer" }],
      replyTo: { email: SUPPORT_EMAIL, name: "Idukki Origins Support" }
    });

    console.log('✅ Order processing email sent via Brevo:', response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error('❌ Failed to send order processing email via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- Failed delivery (NDR) email ----------
/**
 * HTML of the "the courier could not deliver your order" email (also used for previews): why it
 * failed and what the customer should send us so the courier can try again.
 * @param {object} order - Order with items
 * @param {object} opts - { name, trackingUrl, failed } (failed: utils/delhivery.js failedDelivery)
 */
export function deliveryFailedHtml(order, { name = '', trackingUrl = '', failed } = {}) {
  const g = orderGoods(order);
  const firstName = escapeHtml(String(name || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');
  const refused = failed.kind === 'refused';
  const tries = failed.attempts > 1 ? `${failed.attempts} times` : 'once';
  const whatsappUrl = `https://wa.me/918129074658?text=${encodeURIComponent(`Hi Idukki Origins, about the delivery of my order #${order.id}: `)}`;
  const urgency = failed.final
    ? 'The courier has stopped trying, and the parcel will come back to us unless we hear from you. Please reply today.'
    : 'Please reply today, so the next attempt reaches you.';
  const askRow = (title, text) => `
            <tr><td style="padding:12px 0;border-bottom:1px solid ${BRAND.line};font-family:${SANS};font-size:14px;line-height:1.6;color:${BRAND.muted};">
              <strong style="font-family:${SERIF};font-size:16px;color:${BRAND.ink};">${title}</strong><br>${text}
            </td></tr>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>We could not deliver your Idukki Origins order #${escapeHtml(order.id)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">The courier ${escapeHtml(failed.customerText)}. Please reply today.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">${g.tagline}</div>
        </td></tr>

        <!-- Heading -->
        <tr><td style="padding:28px 32px 26px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:28px;line-height:1.25;color:#ffffff;">We could not deliver your order</div>
          <div style="margin-top:10px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Hi${firstName ? ` ${firstName}` : ''}, Delhivery tried to deliver your parcel ${tries}, but ${escapeHtml(failed.customerText)}.
          </div>
          <div style="margin-top:18px;">${orderSummaryRow(order, 'ORDERED')}</div>
        </td></tr>

        <!-- Urgency -->
        <tr><td style="padding:26px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="border-left:3px solid ${BRAND.earth};padding:4px 0 4px 14px;font-family:${SANS};font-size:15px;line-height:1.6;color:${BRAND.ink};">
              <strong>${urgency}</strong>
            </td>
          </tr></table>
        </td></tr>

        <!-- What we need -->
        <tr><td style="padding:22px 32px 8px;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">${refused ? 'Do you still want your parcel?' : 'Please send us'}</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
            ${refused ? askRow('Yes or no', 'If this was a mistake, tell us and we will ask the courier to try again.') : ''}
            ${askRow('A good day and time', 'When will someone be there to take the parcel?')}
            ${askRow('Your full address with a landmark', 'So the courier can find you easily.')}
            ${askRow('The best phone number to reach you', 'So the courier can call you.')}
          </table>
        </td></tr>

        <tr><td align="center" style="padding:22px 32px 0;">
          <a href="${escapeHtml(whatsappUrl)}" style="display:inline-block;background:${BRAND.green};color:#ffffff;text-decoration:none;font-family:${SANS};font-weight:bold;font-size:15px;padding:13px 28px;border-radius:30px;">Reply on WhatsApp</a>
          <div style="margin-top:10px;font-family:${SANS};font-size:13px;color:${BRAND.muted};">or just reply to this email</div>
        </td></tr>

        <!-- Parcel -->
        <tr><td align="center" style="padding:22px 32px 0;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Delhivery tracking number: <strong style="color:${BRAND.ink};">${escapeHtml(order.trackingNumber || '')}</strong>
          ${trackingUrl ? `<br><a href="${escapeHtml(trackingUrl)}" style="color:${BRAND.green};font-weight:bold;">See where your parcel is</a>
          <br><span style="font-size:11px;">Keep this link private: it shows your delivery details.</span>` : ''}
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Our WhatsApp number is <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Asks the customer for what the courier needs to try again (sent by an admin from the dashboard).
 * @param {string} to - recipient
 * @param {string} name - greeting name ('' for the generic greeting)
 * @param {object} order - Order with items
 * @param {object} opts - { trackingUrl, failed }
 */
export async function sendDeliveryFailed(to, name, order, { trackingUrl = '', failed } = {}) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }

    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });

    const response = await client.transactionalEmails.sendTransacEmail({
      subject: `Please reply: we could not deliver your Idukki Origins order #${order.id}`,
      htmlContent: deliveryFailedHtml(order, { name, trackingUrl, failed }),
      sender: { name: "Idukki Origins", email: SENDER_EMAIL },
      to: [{ email: to, name: name || "Valued Customer" }],
      replyTo: { email: SUPPORT_EMAIL, name: "Idukki Origins Support" }
    });

    console.log('✅ Failed delivery email sent via Brevo:', response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error('❌ Failed to send the failed delivery email via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- Order delivered email ----------
/**
 * HTML of the "your order has been delivered" email (also used for previews). Farm-direct look.
 * Everyone is invited to review what they bought, through the private link of their order
 * (utils/reviewLink.js); without a link they are invited to reply instead.
 * @param {object} order - Order with items (items.product for the product pages)
 * @param {object} opts - { name, trackingUrl, reviewUrl }
 */
export function orderDeliveredHtml(order, { name = '', trackingUrl = '', reviewUrl = '' } = {}) {
  const g = orderGoods(order);
  const firstName = escapeHtml(String(name || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Your Idukki Origins order #${escapeHtml(order.id)} has been delivered</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">Your ${g.what} from Idukki ${g.have} arrived. We hope you enjoy ${g.them}.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">${g.tagline}</div>
        </td></tr>

        <!-- Heading -->
        <tr><td style="padding:28px 32px 26px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:28px;line-height:1.25;color:#ffffff;">Your ${g.what} ${g.have} arrived</div>
          <div style="margin-top:10px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Hi${firstName ? ` ${firstName}` : ''}, your order <strong style="color:#ffffff;">#${escapeHtml(order.id)}</strong> has been delivered.
            ${g.thanksLine}
          </div>
          <div style="margin-top:18px;">${orderSummaryRow(order, 'ORDERED')}</div>
        </td></tr>

        <!-- Progress -->
        <tr><td style="padding:28px 26px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            ${progressStep('Packed', 'Weighed and sealed by hand in Idukki.', true)}
            ${progressStep('Shipped', 'Carried by our courier partner.', true)}
            ${progressStep('Delivered', 'Now in your kitchen.', true)}
          </tr></table>
        </td></tr>

        <!-- Items -->
        <tr><td style="padding:28px 32px 8px;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">In your parcel</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
            ${order.items.map(confirmationItemRow).join('')}
          </table>
        </td></tr>

        <!-- Keeping them fresh -->
        <tr><td style="padding:22px 32px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="border-left:3px solid ${BRAND.earth};padding:4px 0 4px 14px;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.ink};">
              <strong style="font-family:${SERIF};font-size:14px;">${g.freshHeading}</strong>
              ${g.tipDelivered}
            </td>
          </tr></table>
        </td></tr>
${reviewUrl && order.items.some((item) => item.product) ? `
        <!-- Reviews -->
        <tr><td style="padding:26px 32px 0;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">${g.likeIt}</div>
          <div style="margin-top:6px;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.muted};">
            ${g.reviewLine} It takes a minute, and you don't need an account.
          </div>
          <div style="margin-top:14px;">
            <a href="${escapeHtml(reviewUrl)}" style="display:inline-block;background:${BRAND.green};color:#ffffff;text-decoration:none;font-family:${SANS};font-weight:bold;font-size:14px;padding:12px 28px;border-radius:30px;">Write a review</a>
          </div>
        </td></tr>` : `
        <!-- Feedback -->
        <tr><td style="padding:26px 32px 0;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">${g.likeIt}</div>
          <div style="margin-top:6px;font-family:${SANS};font-size:13px;line-height:1.6;color:${BRAND.muted};">
            ${g.replyLine}
          </div>
        </td></tr>`}
${trackingUrl ? `
        <tr><td align="center" style="padding:24px 32px 0;">
          <a href="${escapeHtml(trackingUrl)}" style="display:inline-block;border:2px solid ${BRAND.green};color:${BRAND.green};text-decoration:none;font-family:${SANS};font-weight:bold;font-size:14px;padding:10px 24px;border-radius:30px;">View your order</a>
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;color:${BRAND.muted};">Keep this link private: it shows your delivery details.</div>
        </td></tr>` : ''}

        <!-- Help + footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          Haven't received your parcel, or something isn't right? Reply to this email,<br>
          or WhatsApp us at <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Tells the customer their order has been delivered (sent when an admin marks it Delivered).
 * @param {string} to - recipient
 * @param {string} name - greeting name ('' for the generic greeting)
 * @param {object} order - Order with items
 * @param {object} opts - { trackingUrl, reviewUrl }
 */
export async function sendOrderDelivered(to, name, order, { trackingUrl = '', reviewUrl = '' } = {}) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }

    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });

    const response = await client.transactionalEmails.sendTransacEmail({
      subject: `Delivered: your Idukki Origins order #${order.id} has arrived`,
      htmlContent: orderDeliveredHtml(order, { name, trackingUrl, reviewUrl }),
      sender: { name: "Idukki Origins", email: SENDER_EMAIL },
      to: [{ email: to, name: name || "Valued Customer" }],
      replyTo: { email: SUPPORT_EMAIL, name: "Idukki Origins Support" }
    });

    console.log('✅ Order delivered email sent via Brevo:', response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error('❌ Failed to send order delivered email via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- Order cancelled / refunded emails ----------
// The timings are the ones promised on the Refund Policy page: started within 2 working days, then
// usually 5-7 working days for the bank to show it.
const REFUND_TO = { upi: 'the UPI account you paid with', bank: 'the bank account you paid from', cash: '' }; // manual orders
const REFUND_TO_ONLINE = 'the UPI, card, bank account or wallet you paid with';

/**
 * HTML of the "your order has been cancelled" and "your refund is on its way" emails (also used for
 * previews).
 * @param {object} order - Order with items
 * @param {object} opts - { name, refunded, amount, paidBy, note }
 *   refunded: false = cancelled, the refund (if any) is still to come; true = the money has been sent
 *   amount: rupees going back; null (cancelled only) = we will write about the payment separately
 *   paidBy: 'upi' | 'bank' | 'cash' for an order entered by hand, else paid online
 *   note: a line from the shop to the customer
 */
export function orderClosedHtml(order, { name = '', refunded = false, amount = null, paidBy = '', note = '' } = {}) {
  const g = orderGoods(order);
  const firstName = escapeHtml(String(name || '').trim().split(/\s+/)[0] || '');
  const logo = absoluteImageUrl('/images/logo.jpg');
  const money = amount ? rupeesText(amount) : '';
  const partial = amount && amount < order.totalAmount - 0.005;
  const cash = paidBy === 'cash';
  const goesTo = REFUND_TO[paidBy] ?? REFUND_TO_ONLINE;
  const number = `<strong style="color:#ffffff;">#${escapeHtml(order.id)}</strong>`;
  const refundLine = cash
    ? (refunded ? 'We have returned this money to you.' : 'We will contact you to return this money.')
    : (refunded ? `Sent back to ${goesTo}.` : `Going back to ${goesTo}. You don't need to do anything.`);
  const preheader = refunded
    ? `${money} ${cash ? 'has been returned to you.' : 'is on its way back to you.'}`
    : money ? `${money} will be refunded to you.` : 'We will write to you about your payment.';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${refunded ? 'Refund for' : 'Cancelled:'} your Idukki Origins order #${escapeHtml(order.id)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.cream};">
  <div style="display:none;max-height:0;overflow:hidden;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:${BRAND.paper};border:1px solid ${BRAND.line};border-radius:16px;overflow:hidden;">

        <!-- Logo -->
        <tr><td align="center" style="padding:24px 24px 16px;">
          <img src="${escapeHtml(logo)}" width="120" alt="Idukki Origins" style="display:block;width:120px;height:auto;border:0;">
          <div style="margin-top:8px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${BRAND.earth};">${g.tagline}</div>
        </td></tr>

        <!-- Heading -->
        <tr><td style="padding:28px 32px 26px;background:${BRAND.green};">
          <div style="font-family:${SERIF};font-size:28px;line-height:1.25;color:#ffffff;">${refunded ? (cash ? 'Your order is refunded' : 'Your refund is on its way') : 'Your order has been cancelled'}</div>
          <div style="margin-top:10px;font-family:${SANS};font-size:15px;line-height:1.6;color:#d9e8d4;">
            Hi${firstName ? ` ${firstName}` : ''}, ${refunded
              ? `we have refunded <strong style="color:#ffffff;">${money}</strong> for your order ${number}.`
              : `your order ${number} has been cancelled.${money ? ' Your refund details are below.' : ''}`}
          </div>
          <div style="margin-top:18px;">${orderSummaryRow(order, 'ORDERED')}</div>
        </td></tr>
${note ? `
        <!-- Note from the shop -->
        <tr><td style="padding:26px 32px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="border-left:3px solid ${BRAND.earth};padding:4px 0 4px 14px;font-family:${SANS};font-size:15px;line-height:1.6;color:${BRAND.ink};">${escapeHtml(note)}</td>
          </tr></table>
        </td></tr>` : ''}
${money ? `
        <!-- Refund -->
        <tr><td style="padding:26px 32px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="background:${BRAND.greenSoft};border-radius:12px;padding:18px 20px;font-family:${SANS};">
              <div style="font-size:11px;letter-spacing:1px;color:${BRAND.muted};">YOUR REFUND</div>
              <div style="margin-top:4px;font-family:${SERIF};font-size:28px;color:${BRAND.green};">${money}</div>
              <div style="margin-top:6px;font-size:14px;line-height:1.6;color:${BRAND.ink};">${partial ? `Part of the ${rupeesText(order.totalAmount)} you paid. ` : ''}${refundLine}</div>
            </td>
          </tr></table>
        </td></tr>
${cash ? '' : `
        <tr><td style="padding:26px 26px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            ${refunded
              ? `${progressStep('Approved', 'Your refund is confirmed.', true)}
            ${progressStep('Sent', 'We have sent the money back.', true)}
            ${progressStep('With you', 'Usually within <span style="white-space:nowrap;">5&ndash;7</span> working days.', false)}`
              : `${progressStep('Cancelled', 'Your order is closed.', true)}
            ${progressStep('Refund sent', 'Within 2 working days. We will email you.', false, 2)}
            ${progressStep('With you', 'Usually <span style="white-space:nowrap;">5&ndash;7</span> working days after that.', false)}`}
          </tr></table>
        </td></tr>`}` : `
        <!-- Payment -->
        <tr><td style="padding:26px 32px 0;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">About your payment</div>
          <div style="margin-top:6px;font-family:${SANS};font-size:14px;line-height:1.6;color:${BRAND.muted};">We will write to you separately about your payment.</div>
        </td></tr>`}

        <!-- Items -->
        <tr><td style="padding:28px 32px 0;">
          <div style="font-family:${SERIF};font-size:18px;color:${BRAND.ink};">What was in your order</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;">
            ${order.items.map(confirmationItemRow).join('')}
          </table>
        </td></tr>

        <tr><td align="center" style="padding:24px 32px 0;">
          <a href="${escapeHtml(PUBLIC_SITE_URL)}/shop" style="display:inline-block;border:2px solid ${BRAND.green};color:${BRAND.green};text-decoration:none;font-family:${SANS};font-weight:bold;font-size:14px;padding:10px 24px;border-radius:30px;">Visit our shop</a>
        </td></tr>

        <!-- Help + footer -->
        <tr><td style="padding:28px 32px 0;">
          <div style="border-top:1px solid ${BRAND.line};"></div>
        </td></tr>
        <tr><td align="center" style="padding:20px 32px 28px;font-family:${SANS};font-size:13px;line-height:1.7;color:${BRAND.muted};">
          ${refunded && !cash
            ? 'Not there after 7 working days? Please check your statement first, then reply to this email'
            : 'Have a question? Reply to this email'}<br>
          or WhatsApp us at <a href="https://wa.me/918129074658" style="color:${BRAND.green};font-weight:bold;text-decoration:none;">+91 81290 74658</a>.
          <div style="margin-top:16px;font-family:${SERIF};font-size:15px;color:${BRAND.green};">Idukki Origins</div>
          <div style="font-size:11px;color:${BRAND.muted};">Kanjikuzhy, Idukki, Kerala 685606 &middot; <a href="${escapeHtml(PUBLIC_SITE_URL)}" style="color:${BRAND.muted};">idukkiorigins.com</a></div>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Tells the customer their order was cancelled, or that their refund has been sent (sent when an
 * admin sets that status and asks for the email).
 * @param {string} to - recipient
 * @param {string} name - greeting name ('' for the generic greeting)
 * @param {object} order - Order with items
 * @param {object} opts - { refunded, amount, paidBy, note }, see orderClosedHtml
 */
export async function sendOrderClosed(to, name, order, { refunded = false, amount = null, paidBy = '', note = '' } = {}) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }

    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });

    const response = await client.transactionalEmails.sendTransacEmail({
      subject: refunded
        ? `Refund for your Idukki Origins order #${order.id}`
        : `Your Idukki Origins order #${order.id} has been cancelled`,
      htmlContent: orderClosedHtml(order, { name, refunded, amount, paidBy, note }),
      sender: { name: "Idukki Origins", email: SENDER_EMAIL },
      to: [{ email: to, name: name || "Valued Customer" }],
      replyTo: { email: SUPPORT_EMAIL, name: "Idukki Origins Support" }
    });

    console.log(`✅ Order ${refunded ? 'refunded' : 'cancelled'} email sent via Brevo:`, response.data?.messageId || response.messageId || 'Success');
    return true;
  } catch (error) {
    console.error('❌ Failed to send the cancelled / refunded email via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- New order alert (to the shop) ----------
// Sent to the shop's inbox (SHOP_ORDER_EMAIL, else SUPPORT_EMAIL) for every new order, with the
// packing slip attached. Full buyer details: it only goes to the shop. Plain layout, no emoji.
const SHOP_ORDER_EMAIL = process.env.SHOP_ORDER_EMAIL || SUPPORT_EMAIL;

const SOURCE_LABELS = { google: 'Google', facebook: 'Facebook', fb: 'Facebook', instagram: 'Instagram', ig: 'Instagram', whatsapp: 'WhatsApp', youtube: 'YouTube', bing: 'Bing' };
function sourceText(address) {
  const source = address?.source;
  if (!source || typeof source !== 'object') return '';
  const raw = String(source.source || '').trim().toLowerCase();
  const medium = String(source.medium || '').trim().toLowerCase();
  const campaign = String(source.campaign || '').trim();
  if (!raw && !campaign) return 'Direct';
  if (medium === 'manual') return 'Manual'; // entered by hand in the dashboard
  const key = raw.replace(/^(www\.|m\.|l\.|lm\.)/, '').replace(/\.(com|in|co\.in)$/, '');
  const name = SOURCE_LABELS[key] || source.source || 'Campaign';
  const paid = ['cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'ads', 'ad'].includes(medium);
  return `${paid ? `${name} Ads` : name}${campaign ? ` (${campaign})` : ''}`;
}

export function newOrderAlertHtml(order, { email = '', slipName = '', dashboardUrl = '' } = {}) {
  let address = {};
  try {
    address = typeof order.address === 'string' ? JSON.parse(order.address) : (order.address || {});
  } catch {
    address = {};
  }
  const { itemsTotal, shipping, discount, total } = orderAmounts(order);
  const when = new Date(order.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  const cell = 'padding:8px 6px;border-bottom:1px solid #e5e7eb;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111827;';
  const rows = (order.items || []).map((item) => `
      <tr>
        <td style="${cell}">${escapeHtml(item.productName || item.product?.name || 'Product')}</td>
        <td style="${cell}white-space:nowrap;">${escapeHtml(String(item.weight || '').replace(/(\d)(k?g)$/i, '$1 $2'))}</td>
        <td style="${cell}text-align:right;white-space:nowrap;">&times; ${escapeHtml(item.quantity)}</td>
        <td style="${cell}text-align:right;white-space:nowrap;">${rupeesText(Number(item.price) * item.quantity)}</td>
      </tr>`).join('');
  const sum = (label, value, bold = false) => `
      <tr><td colspan="3" style="padding:4px 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#374151;text-align:right;${bold ? 'font-weight:bold;color:#111827;' : ''}">${label}</td>
      <td style="padding:4px 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;text-align:right;white-space:nowrap;${bold ? 'font-weight:bold;color:#111827;' : 'color:#374151;'}">${value}</td></tr>`;
  const line = (text) => (text ? `<div>${text}</div>` : '');
  const source = sourceText(address);
  const notPaid = order.status && order.status !== 'PAID';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>New order #${escapeHtml(order.id)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f4f6;"><tr><td align="center" style="padding:20px 10px;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:#ffffff;border-radius:8px;">
  <tr><td style="padding:20px 22px;background:${BRAND.green};border-radius:8px 8px 0 0;font-family:Arial,Helvetica,sans-serif;color:#ffffff;">
    <div style="font-size:13px;letter-spacing:1px;color:#d9e8d4;">NEW ORDER</div>
    <div style="font-size:24px;font-weight:bold;margin-top:4px;">#${escapeHtml(order.id)} &middot; ${rupeesText(total)}</div>
    <div style="font-size:13px;margin-top:4px;color:#d9e8d4;">${escapeHtml(when)}</div>
  </td></tr>
  ${notPaid ? `<tr><td style="padding:12px 22px;background:#fef3c7;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#92400e;font-weight:bold;">Status: ${escapeHtml(order.status)}. Check this order in the dashboard before packing.</td></tr>` : ''}
  <tr><td style="padding:18px 22px 6px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111827;">
    <div style="font-size:12px;letter-spacing:1px;color:#6b7280;margin-bottom:4px;">SHIP TO</div>
    <div style="font-size:16px;font-weight:bold;">${addr(address, 'fullName') || 'Customer'}</div>
    ${line([addr(address, 'houseNo'), addr(address, 'area')].filter(Boolean).join(', '))}
    ${line(address.landmark ? `Landmark: ${addr(address, 'landmark')}` : '')}
    ${line([[addr(address, 'city'), addr(address, 'state')].filter(Boolean).join(', '), addr(address, 'pincode')].filter(Boolean).join(' - '))}
    ${line(address.mobileNumber ? `Phone: <a href="tel:${addr(address, 'mobileNumber')}" style="color:${BRAND.green};">${addr(address, 'mobileNumber')}</a>` : '')}
    ${line(email ? `Email: ${escapeHtml(email)}` : '')}
    ${line(source ? `Came from: ${escapeHtml(source)}` : '')}
    ${line(address.coupon ? `Coupon: ${addr(address, 'coupon')}` : '')}
  </td></tr>
  <tr><td style="padding:10px 16px 4px;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
      <tr>
        <td style="padding:6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7280;border-bottom:2px solid #e5e7eb;">PRODUCT</td>
        <td style="padding:6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7280;border-bottom:2px solid #e5e7eb;">PACK</td>
        <td style="padding:6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7280;border-bottom:2px solid #e5e7eb;text-align:right;">QTY</td>
        <td style="padding:6px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7280;border-bottom:2px solid #e5e7eb;text-align:right;">AMOUNT</td>
      </tr>${rows}
      ${sum('Items', rupeesText(itemsTotal))}
      ${sum('Shipping', shipping ? rupeesText(shipping) : 'Free')}
      ${discount ? sum('Coupon discount', `-${rupeesText(discount)}`) : ''}
      ${sum('Total paid', rupeesText(total), true)}
    </table>
  </td></tr>
  <tr><td style="padding:14px 22px 22px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#374151;line-height:1.5;">
    ${slipName ? `The packing slip is attached (${escapeHtml(slipName)}).<br>` : 'The packing slip could not be attached. Print it from the dashboard.<br>'}
    ${dashboardUrl ? `<a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;margin-top:12px;padding:10px 18px;background:${BRAND.green};color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;">Open the dashboard</a>` : ''}
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

/**
 * Tells the shop about a new order, with the packing slip attached.
 * @param {object} order - The order with items
 * @param {object} [opts] - { email: buyer's email, slip: { name, content: Buffer }, dashboardUrl }
 * @returns {Promise<string|false>} the address it was sent to, or false
 */
export async function sendNewOrderAlert(order, { email = '', slip = null, dashboardUrl = '' } = {}) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }
    let address = {};
    try {
      address = typeof order.address === 'string' ? JSON.parse(order.address) : (order.address || {});
    } catch {
      address = {};
    }
    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });
    const name = String(address.fullName || '').trim();
    const place = String(address.city || address.state || '').trim();
    await client.transactionalEmails.sendTransacEmail({
      subject: `New order #${order.id}: Rs ${Math.round(Number(order.totalAmount) || 0)}${name ? ` from ${name}` : ''}${place ? `, ${place}` : ''}`,
      htmlContent: newOrderAlertHtml(order, { email, slipName: slip?.name || '', dashboardUrl }),
      sender: { name: 'Idukki Origins Orders', email: SENDER_EMAIL },
      to: [{ email: SHOP_ORDER_EMAIL, name: 'Idukki Origins' }],
      ...(slip && { attachment: [{ name: slip.name, content: slip.content.toString('base64') }] })
    });
    return SHOP_ORDER_EMAIL;
  } catch (error) {
    console.error('❌ Failed to send new order alert via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- Daily order summary (to the shop) ----------
// Every morning (utils/dailySummary.js): the orders of the day before and one PDF with their packing
// slips. Full buyer details: it only goes to the shop. Plain layout like the new order alert, no emoji.
const packLabel = (weight) => String(weight || '').replace(/(\d)\s*(k?g)$/i, '$1 $2');
const itemName = (item) => item.productName || item.product?.name || 'Product';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const summaryDate = (day, options) => new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', ...options });

export function dailySummaryHtml({ day, orders, packs, slipsName = '', dashboardUrl = '', noBackup = null }) {
  const font = 'font-family:Arial,Helvetica,sans-serif;';
  const total = orders.reduce((sum, order) => sum + (Number(order.totalAmount) || 0), 0);

  const packCount = packs.reduce((sum, pack) => sum + pack.quantity, 0);

  const heading = (text) => `<div style="${font}font-size:12px;letter-spacing:1px;color:#6b7280;">${text}</div>`;
  const orderBlock = (order) => {
    let address = {};
    try {
      address = typeof order.address === 'string' ? JSON.parse(order.address) : (order.address || {});
    } catch {
      address = {};
    }
    const time = new Date(order.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
    const courier = trackingInfo(order);
    const status = order.status === 'PAID' ? 'Paid' : order.status;
    const place = [[addr(address, 'city'), addr(address, 'state')].filter(Boolean).join(', '), addr(address, 'pincode')].filter(Boolean).join(' - ');
    const items = (order.items || []).map((item) => `<div>${escapeHtml(itemName(item))} ${escapeHtml(packLabel(item.weight))} &times; ${escapeHtml(item.quantity)}</div>`).join('');
    return `
      <tr><td style="padding:14px 0;border-top:1px solid #e5e7eb;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
          <td style="${font}font-size:16px;font-weight:bold;color:#111827;">#${escapeHtml(order.id)} <span style="font-size:13px;font-weight:normal;color:#6b7280;">${escapeHtml(time)}</span></td>
          <td style="${font}font-size:16px;font-weight:bold;color:#111827;text-align:right;white-space:nowrap;">${rupeesText(order.totalAmount)}</td>
        </tr></table>
        <div style="${font}font-size:14px;line-height:1.5;color:#111827;margin-top:2px;">${addr(address, 'fullName') || 'Customer'}${place ? `, ${place}` : ''}</div>
        ${address.mobileNumber ? `<div style="${font}font-size:14px;line-height:1.5;"><a href="tel:${addr(address, 'mobileNumber')}" style="color:${BRAND.green};">${addr(address, 'mobileNumber')}</a></div>` : ''}
        <div style="${font}font-size:14px;line-height:1.6;color:#374151;margin-top:6px;">${items}</div>
        <div style="${font}font-size:13px;margin-top:6px;color:#374151;">${escapeHtml(status)}${courier ? ` &middot; ${escapeHtml(courier.name)} ${escapeHtml(order.trackingNumber)}` : ''}</div>
      </td></tr>`;
  };

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orders of ${escapeHtml(summaryDate(day))}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f4f6;"><tr><td align="center" style="padding:20px 10px;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:#ffffff;border-radius:8px;">
  <tr><td style="padding:20px 22px;background:${BRAND.green};border-radius:8px 8px 0 0;${font}color:#ffffff;">
    <div style="font-size:13px;letter-spacing:1px;color:#d9e8d4;">ORDER SUMMARY</div>
    <div style="font-size:24px;font-weight:bold;margin-top:4px;">${orders.length ? `${plural(orders.length, 'order')} &middot; ${rupeesText(total)}` : 'No orders'}</div>
    <div style="font-size:13px;margin-top:4px;color:#d9e8d4;">${escapeHtml(summaryDate(day, { weekday: 'long', month: 'long' }))}</div>
  </td></tr>
  ${orders.length ? `<tr><td style="padding:16px 22px;background:#ecfdf5;${font}font-size:14px;line-height:1.5;color:#14532d;">
    ${slipsName ? `<b>Packing slips attached:</b> ${escapeHtml(slipsName)}<br>One PDF: a summary page, then one page for each order. You can send it to the packing staff on WhatsApp.` : '<b>The packing slips could not be attached.</b> Each order&rsquo;s slip is in its &ldquo;New order&rdquo; email.'}
  </td></tr>` : `<tr><td style="padding:20px 22px;${font}font-size:14px;line-height:1.5;color:#374151;">No orders came in on this day.</td></tr>`}
  ${noBackup ? `<tr><td style="padding:14px 22px;background:#fef3c7;${font}font-size:14px;line-height:1.5;color:#78350f;"><b>No database backup today.</b> ${escapeHtml(noBackup)}</td></tr>` : ''}
  ${orders.length ? `<tr><td style="padding:18px 22px 4px;">
    ${heading(`PACKS TO GET READY: ${packCount}`)}
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top:6px;">${packs.map((pack) => `
      <tr>
        <td style="${font}font-size:14px;color:#111827;padding:6px 0;border-bottom:1px solid #f3f4f6;">${escapeHtml(pack.name)}</td>
        <td style="${font}font-size:14px;color:#374151;padding:6px 8px;border-bottom:1px solid #f3f4f6;white-space:nowrap;">${escapeHtml(packLabel(pack.weight))}</td>
        <td style="${font}font-size:14px;font-weight:bold;color:#111827;padding:6px 0;border-bottom:1px solid #f3f4f6;text-align:right;white-space:nowrap;">&times; ${pack.quantity}</td>
      </tr>`).join('')}
    </table>
  </td></tr>` : ''}
  ${orders.length ? `<tr><td style="padding:18px 22px 0;">
    ${heading('ORDERS')}
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top:8px;">${orders.map(orderBlock).join('')}
    </table>
  </td></tr>` : ''}
  ${dashboardUrl ? `<tr><td style="padding:${orders.length ? 4 : 18}px 22px 24px;"><a href="${escapeHtml(dashboardUrl)}" style="${font}font-size:14px;display:inline-block;padding:10px 18px;background:${BRAND.green};color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;">Open the dashboard</a></td></tr>` : ''}
</table>
</td></tr></table>
</body></html>`;
}

/**
 * Sends the shop the orders of one day, with their packing slips attached.
 * @param {object} summary - { day: "2026-12-29", orders, packs: [{ name, weight, quantity }],
 *   slips: { name, content: Buffer } or null, noBackup: why today's database backup is missing, or null }
 * @returns {Promise<boolean>}
 */
export async function sendDailySummary({ day, orders, packs, slips = null, noBackup = null }) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }
    const total = orders.reduce((sum, order) => sum + (Number(order.totalAmount) || 0), 0);
    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });
    await client.transactionalEmails.sendTransacEmail({
      subject: `Orders of ${summaryDate(day)}: ${orders.length ? `${plural(orders.length, 'order')}, Rs ${Math.round(total).toLocaleString('en-IN')}` : 'no orders'}`,
      htmlContent: dailySummaryHtml({ day, orders, packs, slipsName: slips?.name || '', dashboardUrl: `${PUBLIC_SITE_URL}/dashboard`, noBackup }),
      sender: { name: 'Idukki Origins Orders', email: SENDER_EMAIL },
      to: [{ email: SUPPORT_EMAIL, name: 'Idukki Origins' }],
      ...(slips && { attachment: [{ name: slips.name, content: slips.content.toString('base64') }] })
    });
    return true;
  } catch (error) {
    console.error('❌ Failed to send the daily order summary via Brevo:', error.response?.body || error);
    return false;
  }
}

// ---------- Daily database backup (to the shop) ----------
// Every morning (utils/dailyBackup.js): the whole database as one locked file. The email itself only says
// how many of everything are inside, no customer details.
const BACKUP_NAMES = {
  Order: 'Orders', OrderItem: 'Items in those orders', OrderEvent: 'Order history entries', OrderMessage: 'Messages sent to customers',
  User: 'Customer accounts', Product: 'Products', Review: 'Reviews', Expense: 'Expenses', CartItem: 'Items in carts', WishlistItem: 'Items in wishlists', Farmer: 'Farmers'
};

export function backupHtml({ day, tables, fileName, fileKB }) {
  const font = 'font-family:Arial,Helvetica,sans-serif;';
  const known = Object.keys(BACKUP_NAMES);
  const rank = (table) => (known.indexOf(table.name) + known.length + 1) % (known.length + 1); // tables added later go last
  const rows = tables.filter((table) => table.count > 0).sort((a, b) => rank(a) - rank(b)).map((table) => `
      <tr>
        <td style="${font}font-size:14px;color:#111827;padding:6px 0;border-bottom:1px solid #f3f4f6;">${escapeHtml(BACKUP_NAMES[table.name] || table.name)}</td>
        <td style="${font}font-size:14px;font-weight:bold;color:#111827;padding:6px 0;border-bottom:1px solid #f3f4f6;text-align:right;">${table.count.toLocaleString('en-IN')}</td>
      </tr>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Backup of ${escapeHtml(summaryDate(day))}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f4f6;"><tr><td align="center" style="padding:20px 10px;">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:#ffffff;border-radius:8px;">
  <tr><td style="padding:20px 22px;background:${BRAND.green};border-radius:8px 8px 0 0;${font}color:#ffffff;">
    <div style="font-size:13px;letter-spacing:1px;color:#d9e8d4;">DATABASE BACKUP</div>
    <div style="font-size:24px;font-weight:bold;margin-top:4px;">${escapeHtml(summaryDate(day, { weekday: 'long', month: 'long' }))}</div>
  </td></tr>
  <tr><td style="padding:16px 22px;background:#ecfdf5;${font}font-size:14px;line-height:1.5;color:#14532d;">
    <b>Attached:</b> ${escapeHtml(fileName)} (${fileKB} KB)<br>A copy of everything in the shop&rsquo;s database. Keep this email; there is nothing to do.
  </td></tr>
  <tr><td style="padding:18px 22px 4px;">
    <div style="${font}font-size:12px;letter-spacing:1px;color:#6b7280;">WHAT IS INSIDE</div>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top:6px;">${rows}
    </table>
  </td></tr>
  <tr><td style="padding:14px 22px 24px;${font}font-size:13px;line-height:1.6;color:#6b7280;">
    The file is locked and opens only with your backup password. Checkouts that were never paid are not in it.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

/**
 * Sends the shop the locked backup file of one day.
 * @param {object} backup - { day: "2026-12-30", tables: [{ name, count }], file: { name, content: Buffer } }
 * @returns {Promise<boolean>}
 */
export async function sendBackup({ day, tables, file }) {
  try {
    if (!process.env.BREVO_API_KEY) {
      console.error('❌ BREVO_API_KEY is missing');
      return false;
    }
    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });
    await client.transactionalEmails.sendTransacEmail({
      subject: `Backup of ${summaryDate(day)}`,
      htmlContent: backupHtml({ day, tables, fileName: file.name, fileKB: Math.ceil(file.content.length / 1024) }),
      sender: { name: 'Idukki Origins Backup', email: SENDER_EMAIL },
      to: [{ email: SUPPORT_EMAIL, name: 'Idukki Origins' }],
      attachment: [{ name: file.name, content: file.content.toString('base64') }]
    });
    return true;
  } catch (error) {
    console.error('❌ Failed to send the daily backup via Brevo:', error.response?.body || error);
    return false;
  }
}
