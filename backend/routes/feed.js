// ==========================================
// PRODUCT FEEDS for Google Merchant Center and Facebook / Instagram (Meta Commerce Manager)
//   GET /api/feed/google.xml    RSS 2.0 with the g: namespace (Google's feed spec)
//   GET /api/feed/facebook.xml  Same feed; Meta Commerce Manager accepts Google's format (videos as
//                               Meta's <video><url> in place of Google's g:video_link)
//   GET /api/feed/facebook.csv  CSV version for Meta, if preferred
// Every weight option is its own item (e.g. "1-250g"), grouped by product with item_group_id,
// and links to the product page with that weight pre-selected so the prices match.
// ==========================================
import express from 'express';
import prisma from '../db.js';
import { FRONTEND_URL } from '../config.js';
import { getProductsVersion } from '../utils/cache.js';
import { packsFor, getUnitPrice, SHOWN_WHERE } from '../utils/pricing.js';
import { withBoxStock } from '../utils/spiceBox.js';
import { orderGrams } from '../utils/delhivery.js';
import { listingShippingFor } from '../utils/shippingRate.js';

const router = express.Router();

const SITE_URL = FRONTEND_URL.replace(/\/+$/, '');
const BRAND = 'Idukki Origins';
const CURRENCY = 'INR';
const FEED_CACHE_MS = 10 * 60 * 1000;

// Google product taxonomy per shop category. Unlisted categories are left for Google to classify.
const GOOGLE_CATEGORIES = {
  'Whole Spices': 'Food, Beverages & Tobacco > Food Items > Seasonings & Spices > Herbs & Spices',
  'Powders': 'Food, Beverages & Tobacco > Food Items > Seasonings & Spices > Herbs & Spices',
  'Beverages': 'Food, Beverages & Tobacco > Beverages > Coffee',
  // small bee honey
  'Sweeteners': 'Food, Beverages & Tobacco > Food Items > Condiments & Sauces > Honey'
};

// Product videos (by slug), the same files the product pages show in their gallery (frontend
// src/data/productFacts.js "video"; keep the two in sync). Sent to Google as g:video_link and to Meta
// as <video><url> (XML) or video[0].url (CSV): a direct link to the MP4 file, as both require.
const PRODUCT_VIDEOS = {
  // none at the moment
};

// Photos sent to Google in place of a product's own (by slug): Google rejects photos with a badge or text
// added on top. Meta still gets the product's own photos.
const GOOGLE_PHOTOS = {
  // the same photos without the "8 mm" badge
  'cardamom-8mm': ['pouch', 'pods', 'tray', 'plant'].map((photo) => `/images/cardamom8mm/google/cardamom-8mm-${photo}.jpg`)
};

const formatPrice = (amount) => `${amount.toFixed(2)} ${CURRENCY}`;

// Image paths are stored relative to the website (e.g. "/images/coriander powder/x.jpg")
function absoluteUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  return encodeURI(`${SITE_URL}/${String(path).replace(/^\/+/, '')}`);
}

// Google and Meta keep their own copy of each image and only download it again when the link changes.
// A photo replaced under the same file name would stay old in their catalogs, so every image link gets
// "?v=<content hash>": the site's ETag, which Vercel sets from the file contents. The link then changes
// exactly when the photo does. If the site can't be reached, the plain link is used.
async function versionedImageUrl(url) {
  try {
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    const etag = (response.ok && response.headers.get('etag') || '').replace(/^W\//, '').replace(/"/g, '');
    if (!etag) return url;
    return `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(etag.slice(0, 12))}`;
  } catch {
    return url;
  }
}

async function versionImages(urls) {
  const unique = [...new Set(urls)];
  const versioned = await Promise.all(unique.map(versionedImageUrl));
  return new Map(unique.map((url, i) => [url, versioned[i]]));
}

function plainText(text, maxLength) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

// One feed item per product weight option
async function loadFeedItems() {
  const products = await withBoxStock(prisma, await prisma.product.findMany({
    // Sold-out products are hidden on the site, so their pages would not load for Google / Meta.
    // The shop's regular products stay as "Coming soon" and are listed out of stock (utils/pricing.js COMING_SOON)
    where: { isArchived: false, slug: { not: null }, ...SHOWN_WHERE },
    orderBy: { id: 'asc' }
  }));

  // Photos and videos get the same "?v=" link versioning (versionedImageUrl)
  const videoUrl = (product) => (PRODUCT_VIDEOS[product.slug] ? absoluteUrl(PRODUCT_VIDEOS[product.slug]) : null);
  const imageUrls = await versionImages([
    ...products.flatMap((p) => (p.images || []).filter(Boolean).map(absoluteUrl)),
    ...products.flatMap((p) => (GOOGLE_PHOTOS[p.slug] || []).map(absoluteUrl)),
    ...products.map(videoUrl).filter(Boolean)
  ]);

  const items = [];
  for (const product of products) {
    const images = (product.images || []).filter(Boolean).map(absoluteUrl).map((url) => imageUrls.get(url));
    if (images.length === 0) continue; // image_link is required
    const googleImages = GOOGLE_PHOTOS[product.slug]?.map(absoluteUrl).map((url) => imageUrls.get(url)) || images;

    for (const [weight, option] of Object.entries(packsFor(product))) {
      // A parcel holding just this pack: the pack plus its packing (100 g, honey 150 g)
      const parcelGrams = orderGrams({ items: [{ weight, quantity: 1, product }] });
      // Same rounding as the product page shows
      const price = Math.round(product.price * option.multiplier);
      const salePrice = Math.round(getUnitPrice(product.price, weight, product));
      items.push({
        id: `${product.id}-${weight}`,
        groupId: String(product.id),
        title: plainText(`${product.name} ${weight}`, 150),
        description: plainText(product.description, 5000) || product.name,
        link: `${SITE_URL}/product/${product.slug}?weight=${encodeURIComponent(weight)}`,
        image: images[0],
        additionalImages: images.slice(1, 11),
        googleImages,
        video: videoUrl(product) ? imageUrls.get(videoUrl(product)) : null,
        inStock: product.stock >= option.kg,
        price,
        salePrice: salePrice < price ? salePrice : null,
        // Shipping is Delhivery's price for the customer's PIN code, so listings show the price for
        // most of India, Mumbai (utils/shippingRate.js)
        shipping: await listingShippingFor(parcelGrams),
        weight,
        shippingWeight: `${parcelGrams} g`,
        // Lets Google show a comparable price per 100 g across pack sizes
        unitPricingMeasure: `${option.kg * 1000}g`,
        category: product.category,
        googleCategory: GOOGLE_CATEGORIES[product.category] || null
      });
    }
  }
  return items;
}

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const xml = (value) => String(value)
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch]);

// forMeta: Meta's video field (<video><url>); Google's is g:video_link
function buildXml(items, { forMeta = false } = {}) {
  const tag = (name, value) => (value === null || value === undefined || value === '' ? '' : `      <${name}>${xml(value)}</${name}>\n`);
  const entries = items.map((item) => {
    let out = '    <item>\n';
    out += tag('g:id', item.id);
    out += tag('g:item_group_id', item.groupId);
    out += tag('g:title', item.title);
    out += tag('g:description', item.description);
    out += tag('g:link', item.link);
    const [mainImage, ...moreImages] = forMeta ? [item.image, ...item.additionalImages] : item.googleImages.slice(0, 11);
    out += tag('g:image_link', mainImage);
    for (const image of moreImages) out += tag('g:additional_image_link', image);
    if (item.video) {
      out += forMeta ? `      <video>\n        <url>${xml(item.video)}</url>\n      </video>\n` : tag('g:video_link', item.video);
    }
    out += tag('g:availability', item.inStock ? 'in_stock' : 'out_of_stock');
    out += tag('g:price', formatPrice(item.price));
    if (item.salePrice !== null) out += tag('g:sale_price', formatPrice(item.salePrice));
    out += tag('g:brand', BRAND);
    out += tag('g:condition', 'new');
    out += tag('g:identifier_exists', 'no');
    out += tag('g:size', item.weight);
    out += tag('g:unit_pricing_measure', item.unitPricingMeasure);
    out += tag('g:unit_pricing_base_measure', '100g');
    out += tag('g:product_type', item.category);
    out += tag('g:google_product_category', item.googleCategory);
    out += tag('g:shipping_weight', item.shippingWeight);
    if (item.shipping !== null) {
      out += '      <g:shipping>\n';
      out += '        <g:country>IN</g:country>\n';
      out += `        <g:price>${formatPrice(item.shipping)}</g:price>\n`;
      out += '      </g:shipping>\n';
    }
    out += '    </item>\n';
    return out;
  });

  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n'
    + '  <channel>\n'
    + `    <title>${xml(BRAND)}</title>\n`
    + `    <link>${xml(SITE_URL)}</link>\n`
    + `    <description>${xml(`${BRAND} product feed`)}</description>\n`
    // When this file was built (it is rebuilt from the live catalog whenever it is fetched)
    + `    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n`
    + entries.join('')
    + '  </channel>\n'
    + '</rss>\n';
}

function buildCsv(items) {
  const columns = ['id', 'item_group_id', 'title', 'description', 'availability', 'condition', 'price', 'sale_price', 'link', 'image_link', 'additional_image_link', 'brand', 'size', 'unit_pricing_measure', 'unit_pricing_base_measure', 'product_type', 'google_product_category', 'shipping_weight', 'shipping', 'video[0].url'];
  const cell = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = items.map((item) => [
    item.id,
    item.groupId,
    item.title,
    item.description,
    item.inStock ? 'in stock' : 'out of stock',
    'new',
    formatPrice(item.price),
    item.salePrice !== null ? formatPrice(item.salePrice) : '',
    item.link,
    item.image,
    item.additionalImages.join(','),
    BRAND,
    item.weight,
    item.unitPricingMeasure,
    '100g',
    item.category,
    item.googleCategory,
    item.shippingWeight,
    item.shipping !== null ? `IN:::${formatPrice(item.shipping)}` : '',
    item.video || ''
  ].map(cell).join(','));
  return [columns.join(','), ...rows].join('\n') + '\n';
}

// Feeds are fetched by Google / Meta a few times a day; a short cache keeps that cheap.
// Any product edit (or stock change) rebuilds them on the next fetch.
const cache = new Map();
function serveFeed(format, contentType, build) {
  return async (req, res) => {
    try {
      let entry = cache.get(format);
      if (!entry || entry.expires < Date.now() || entry.version !== getProductsVersion()) {
        entry = { version: getProductsVersion(), body: build(await loadFeedItems()), builtAt: new Date(), expires: Date.now() + FEED_CACHE_MS };
        cache.set(format, entry);
      }
      res.set('Content-Type', contentType);
      res.set('Last-Modified', entry.builtAt.toUTCString());
      res.set('Cache-Control', 'no-cache'); // always ask us, so a product edit shows up at once
      res.send(entry.body);
    } catch (error) {
      console.error(`Product feed (${format}) error:`, error);
      res.status(500).type('text/plain').send('Failed to build product feed');
    }
  };
}

router.get('/google.xml', serveFeed('google-xml', 'application/xml; charset=utf-8', buildXml));
router.get('/facebook.xml', serveFeed('facebook-xml', 'application/xml; charset=utf-8', (items) => buildXml(items, { forMeta: true })));
router.get('/facebook.csv', serveFeed('facebook-csv', 'text/csv; charset=utf-8', buildCsv));

// ==========================================
// SITEMAP for search engines, served at idukkiorigins.com/sitemap.xml (vercel.json rewrite).
// Only public pages: the home page first, then the shop and products, then info pages.
// Account, cart, checkout and admin pages are left out (and send noindex, see vercel.json).
// ==========================================
const STATIC_PAGES = [
  ['/', '1.0', 'daily'],
  ['/shop', '0.9', 'daily'],
  ['/about', '0.6', 'monthly'],
  ['/certifications', '0.5', 'monthly'],
  ['/reviews', '0.5', 'weekly'],
  ['/gallery', '0.4', 'monthly'],
  ['/blog', '0.5', 'weekly'],
  ['/blog/kerala-christmas-plum-cake-spices', '0.5', 'monthly'],
  ['/blog/cardamom-cultivation-from-plant-to-plate', '0.5', 'monthly'],
  ['/blog/the-spice-route-from-idukki', '0.5', 'monthly'],
  ['/contact', '0.5', 'monthly'],
  ['/shipping-policy', '0.3', 'yearly'],
  ['/cancellation-return', '0.3', 'yearly'],
  ['/refund-policy', '0.3', 'yearly'],
  ['/privacy-policy', '0.2', 'yearly'],
  ['/terms-conditions', '0.2', 'yearly']
];

async function buildSitemap() {
  const products = await prisma.product.findMany({
    where: { isArchived: false, slug: { not: null }, ...SHOWN_WHERE }, // coming soon pages stay listed
    select: { slug: true, updatedAt: true },
    orderBy: { id: 'asc' }
  });

  const url = (path, priority, changefreq, lastmod) =>
    `  <url>\n    <loc>${xml(encodeURI(`${SITE_URL}${path}`))}</loc>\n` +
    (lastmod ? `    <lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>\n` : '') +
    `    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>\n`;

  let out = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  const [home, shop, ...rest] = STATIC_PAGES;
  out += url(...home);
  out += url(...shop);
  for (const p of products) out += url(`/product/${p.slug}`, '0.8', 'weekly', p.updatedAt);
  for (const page of rest) out += url(...page);
  return out + '</urlset>\n';
}

router.get('/sitemap.xml', async (req, res) => {
  try {
    let entry = cache.get('sitemap');
    if (!entry || entry.expires < Date.now() || entry.version !== getProductsVersion()) {
      entry = { version: getProductsVersion(), body: await buildSitemap(), builtAt: new Date(), expires: Date.now() + FEED_CACHE_MS };
      cache.set('sitemap', entry);
    }
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'no-cache'); // always ask us, so a product edit shows up at once
    res.send(entry.body);
  } catch (error) {
    console.error('Sitemap error:', error);
    res.status(500).type('text/plain').send('Failed to build sitemap');
  }
});

export default router;
