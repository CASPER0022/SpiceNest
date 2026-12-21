// Writes a ready-made HTML file for every public page of the built site (run after `vite build`).
//
// The site is a single-page app: without this, every address gets the same nearly empty
// index.html with the home page's title, and the real page appears only after JavaScript runs
// and fetches the data. Link previews (WhatsApp, Facebook, Instagram, LinkedIn) and most search
// engines do not run JavaScript, so they saw the home page for every link.
//
// Each file written here already holds that page's title, description, link-preview tags,
// structured data and main text. Visitors see no difference: the text sits in a hidden block
// that React replaces as soon as the app starts (see the <style> added below).
//
// dist/index.html becomes the ready-made home page; the empty app shell is kept as
// dist/spa.html, which vercel.json serves for every address without a ready-made file
// (cart, login, dashboard, unknown addresses...).
//
// Product and farmer data comes from the live backend (PRERENDER_API_URL or VITE_API_URL,
// default https://spicenest.onrender.com). If it cannot be reached the build fails, so a broken
// build never replaces the live site. The backend triggers a new build when a product is saved,
// and a GitHub Action rebuilds every night (.github/workflows/nightly-rebuild.yml).

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import { loadEnv } from 'vite';

import { PAGE_META } from '../src/data/pageMeta.js';
import { BLOG_POSTS, sortedPosts, formatPostDate, postsForProduct } from '../src/data/blogPosts.js';
import { POST_BLOCKS } from '../src/data/blogPostBlocks.js';
import { PRODUCT_FACTS, localNames } from '../src/data/productFacts.js';
import { relatedProducts } from '../src/utils/relatedProducts.js';
import { BAKING_PLANS, PLUM_CAKE_RECIPE, PLUM_CAKE_SPICES, SPICE_KIT, gramsText, recipeTextBoth, spoonText } from '../src/data/plumCakeSpices.js';
import { productJsonLd, breadcrumbJsonLd, blogPostingJsonLd, faqJsonLd, recipeJsonLd } from '../src/utils/structuredData.js';
import { shortDescription, DEFAULT_DESCRIPTION, DEFAULT_SHARE_IMAGE } from '../src/utils/usePageMeta.js';
import { thumbSrc, webSrc, phoneSrc, hasPhoneVersion } from '../src/utils/images.js';
import { packsFor, packPrice, packName, isComingSoon } from '../src/utils/packs.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SITE = 'Idukki Origins';
const SITE_URL = 'https://www.idukkiorigins.com';
const HOME_TITLE = `${SITE} | Farm-Direct Spices from Idukki, Kerala`;

const env = loadEnv('production', ROOT, '');
const configuredApi = process.env.PRERENDER_API_URL || env.VITE_API_URL || '';
// A local build with a localhost API still uses the live backend (there is no local data to read)
const API_URL = (configuredApi && !/localhost|127\.0\.0\.1/.test(configuredApi)
  ? configuredApi
  : 'https://spicenest.onrender.com').replace(/\/+$/, '');


// ---------- helpers ----------

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const absoluteUrl = (path) => (/^https?:\/\//i.test(path) ? path : encodeURI(`${SITE_URL}/${String(path).replace(/^\/+/, '')}`));

// **bold** and *italic* from the blog text, after escaping
const inlineText = (text) =>
  escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');

const paragraphs = (text) =>
  String(text || '').split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => `<p>${escapeHtml(line)}</p>`).join('\n');

// The 600 px version of a site photo when the build has one, otherwise the original
const smallImage = (src) => {
  const thumb = thumbSrc(src);
  return thumb && thumb !== src && existsSync(join(DIST, decodeURI(thumb))) ? thumb : src;
};
// loading="lazy": a lazy image in a hidden block is never downloaded, so visitors don't pay for it
const img = (src, alt) => (src ? `<img src="${escapeHtml(encodeURI(smallImage(src)))}" alt="${escapeHtml(alt)}" loading="lazy" width="600">` : '');

const link = (path, text) => `<a href="${escapeHtml(path)}">${escapeHtml(text)}</a>`;
// "Black Pepper (Kali Mirch)", as on the shop cards and product page
const nameWithLocal = (product) => (localNames(product.slug) ? `${product.name} (${localNames(product.slug)})` : product.name);

const rupees = (amount) => `₹${Math.round(amount).toLocaleString('en-IN')}`;

// Fetches JSON from the backend. The free Render server can take up to a minute to wake up,
// so each request is retried for about four minutes before the build gives up.
async function fetchJson(path) {
  const url = `${API_URL}${path}`;
  let lastError;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      lastError = error;
      console.warn(`prerender: ${url} failed (attempt ${attempt}/6): ${error.message}`);
      if (attempt < 6) await new Promise((r) => setTimeout(r, 10_000));
    }
  }
  throw new Error(`prerender: could not load ${url}: ${lastError?.message}`);
}

// ---------- the page template ----------

const TEMPLATE = readFileSync(join(DIST, 'index.html'), 'utf8');
if (!TEMPLATE.includes('<div id="root"></div>')) {
  throw new Error('prerender: dist/index.html has no empty <div id="root"></div> (already prerendered?)');
}

// Replaces <meta name|property="key" content="..."> or adds it before </head>
function setMeta(html, attribute, key, content) {
  const tag = `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
  const pattern = new RegExp(`<meta\\s+${attribute}="${key.replace(/[.:]/g, '\\$&')}"\\s+content="[^"]*"\\s*/?>`);
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace('</head>', `  ${tag}\n  </head>`);
}

const removeMeta = (html, attribute, key) =>
  html.replace(new RegExp(`\\s*<meta\\s+${attribute}="${key.replace(/[.:]/g, '\\$&')}"\\s+content="[^"]*"\\s*/?>`), '');

// Visitors with JavaScript never see the ready-made text: React replaces it when the app starts,
// and until then it is hidden (no flash). Crawlers without JavaScript read it as normal HTML.
const HIDE_STYLE = '<style>@media (scripting: enabled) { #prerendered { display: none } }</style>';

/**
 * One ready-made page.
 * @param {object} page
 * @param {string} page.path        address, e.g. /product/black-pepper
 * @param {string|null} page.title  page name ("Shop"), or null for the home page
 * @param {string} [page.description]
 * @param {string} [page.image]     link-preview picture (site path or URL)
 * @param {string} [page.type]      og:type: website, product, article or profile
 * @param {object[]} [page.jsonLd]  [id, data] pairs; the ids match the app's useJsonLd ids
 * @param {string} [page.preloadImage]  the page's first large photo, fetched before the app's scripts run
 * @param {string} [page.preloadData]   an API address the page asks for first (e.g. /api/products/cardamom)
 * @param {string} [page.preloadCode]   the page's own script (a built file name starting with this), e.g. 'ProductDetails'
 * @param {string} page.body        main text (HTML)
 */
function renderPage({ path, title, description, image, type = 'website', jsonLd = [], preloadImage, preloadData, preloadCode, body }) {
  const fullTitle = title ? `${title} | ${SITE}` : HOME_TITLE;
  const text = description || DEFAULT_DESCRIPTION;
  const url = `${SITE_URL}${path === '/' ? '/' : encodeURI(path)}`;
  const shareImage = absoluteUrl(image || DEFAULT_SHARE_IMAGE);

  let html = TEMPLATE.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(fullTitle)}</title>`);
  html = setMeta(html, 'name', 'description', text);
  html = setMeta(html, 'property', 'og:title', title || HOME_TITLE);
  html = setMeta(html, 'property', 'og:description', text);
  html = setMeta(html, 'property', 'og:url', url);
  html = setMeta(html, 'property', 'og:type', type);
  html = setMeta(html, 'property', 'og:image', shareImage);
  if (image) {
    // The size in the template is that of the default share picture
    html = removeMeta(html, 'property', 'og:image:width');
    html = removeMeta(html, 'property', 'og:image:height');
  }
  html = setMeta(html, 'name', 'twitter:title', title || HOME_TITLE);
  html = setMeta(html, 'name', 'twitter:description', text);
  html = setMeta(html, 'name', 'twitter:image', shareImage);

  const extraHead = [
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    ...preloadLinks(preloadImage),
    ...preloadAppLinks(preloadData, preloadCode),
    HIDE_STYLE,
    ...jsonLd
      .filter(([, data]) => data)
      // "<" escaped so text in the data can never close the <script> tag
      .map(([id, data]) => `<script type="application/ld+json" id="${id}" data-prerendered>${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`)
  ];
  html = html.replace('</head>', `  ${extraHead.join('\n    ')}\n  </head>`);
  html = html.replace('<div id="root"></div>', `<div id="root"><div id="prerendered">\n${siteNav}\n<main>\n${body}\n</main>\n${siteFooter}\n</div></div>`);

  const file = path === '/' ? join(DIST, 'index.html') : join(DIST, ...path.split('/').filter(Boolean), 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

// Asks the browser to download a page's first large photo straight away, instead of after the app's
// scripts have run (it is usually the largest thing on screen). Same versions and the same phone /
// computer split as SiteImg size="web", so the photo is downloaded only once.
function preloadLinks(src) {
  const built = (path) => path && path !== src && existsSync(join(DIST, decodeURI(path)));
  const tag = (path, media) => `<link rel="preload" as="image" href="${escapeHtml(encodeURI(path))}"${media ? ` media="${media}"` : ''} fetchpriority="high" />`;
  if (!src || !built(webSrc(src))) return [];
  if (hasPhoneVersion(src) && built(phoneSrc(src))) {
    return [tag(phoneSrc(src), '(max-width: 767px)'), tag(webSrc(src), '(min-width: 768px)')];
  }
  return [tag(webSrc(src))];
}

// The page's data and its own script, asked for at once instead of one after the other: normally the
// main script runs, then loads the page's script, which then asks the backend for the product, and
// only then can the photo start. The data request matches the page's fetch() (no cookies, no extra
// headers), so the browser hands the same answer to the app instead of asking twice.
const API_ORIGIN = new URL(API_URL).origin;
const builtScripts = existsSync(join(DIST, 'assets')) ? readdirSync(join(DIST, 'assets')) : [];
function preloadAppLinks(dataPath, codeName) {
  const links = [];
  if (dataPath) {
    links.push(`<link rel="preconnect" href="${escapeHtml(API_ORIGIN)}" crossorigin="anonymous" />`);
    links.push(`<link rel="preload" as="fetch" href="${escapeHtml(API_URL + encodeURI(dataPath))}" crossorigin="anonymous" />`);
  }
  const script = codeName && builtScripts.find((file) => file.startsWith(`${codeName}-`) && file.endsWith('.js'));
  // The script and the small files it imports (icons, helpers), which the browser would otherwise
  // only find once the script itself had arrived; files the page head already loads are skipped
  if (script) {
    for (const file of [script, ...scriptImports(script)]) {
      if (!TEMPLATE.includes(`/assets/${file}`)) links.push(`<link rel="modulepreload" crossorigin href="/assets/${escapeHtml(file)}" />`);
    }
  }
  return links;
}

// Built files a built script imports straight away (not the ones it loads later on demand), and theirs
function scriptImports(file, seen = new Set()) {
  const code = readFileSync(join(DIST, 'assets', file), 'utf8');
  for (const [, name] of code.matchAll(/(?:from|import)\s*"\.\/([\w.-]+\.js)"/g)) {
    if (!seen.has(name) && existsSync(join(DIST, 'assets', name))) {
      seen.add(name);
      scriptImports(name, seen);
    }
  }
  return [...seen];
}

// Links on every page, so crawlers can find the whole site from any page
const siteNav = `<nav><ul>${[['/', 'Home'], ['/shop', 'Shop'], ['/farmers', 'Our Farmers'], ['/blog', 'Blog'], ['/about', 'About Us'], ['/reviews', 'Reviews'], ['/contact', 'Contact Us']]
  .map(([path, text]) => `<li>${link(path, text)}</li>`).join('')}</ul></nav>`;
const siteFooter = `<footer><ul>${['/certifications', '/shipping-policy', '/cancellation-return', '/refund-policy', '/privacy-policy', '/terms-conditions', '/gallery']
  .map((path) => `<li>${link(path, PAGE_META[path].title)}</li>`).join('')}</ul>
<p>${SITE}, Kanjikuzhy, Idukki, Kerala 685606, India. Phone and WhatsApp: +91 81290 74658. Email: info.idukkiorigins@gmail.com</p></footer>`;

// ---------- page bodies ----------

const productCard = (product) => `<li>
${img(product.images?.[0], product.name)}
<h3>${link(`/product/${product.slug}`, nameWithLocal(product))}</h3>
<p>${escapeHtml(shortDescription(product.description, 200))}</p>
<p>${packsFor(product).length > 1 ? 'From ' : ''}${rupees(product.price)} for ${packName(packsFor(product)[0])}</p>
</li>`;

// A product story (markdown, as on the product page) as plain HTML; raw HTML in the text is ignored
const storyHtml = (markdown) => renderToStaticMarkup(createElement(Markdown, { skipHtml: true }, markdown));

// Local names, origin, harvest season and storage, as on the product page
const spiceFactsHtml = (facts) => (facts?.names
  ? `<dl>
<dt>Also called</dt><dd>${facts.names.map((n) => `${escapeHtml(n.name)} (${escapeHtml(n.script)}) in ${escapeHtml(n.language)}`).join('; ')}</dd>
<dt>Origin</dt><dd>${escapeHtml(facts.origin)}</dd>
<dt>Harvest season</dt><dd>${escapeHtml(facts.harvest)}</dd>
<dt>Storage</dt><dd>${escapeHtml(facts.storage)}</dd>
</dl>`
  : '');

function productBody(product) {
  // Same pack sizes and discounts as the product page (utils/packs.js); "100g" written as "100 g"
  const packs = packsFor(product).filter((pack) => pack.kg <= (product.stock ?? 0));
  return `<nav aria-label="Breadcrumb">${link('/', 'Home')} › ${link('/shop', 'Shop')} › ${escapeHtml(product.name)}</nav>
<article>
<h1>${escapeHtml(nameWithLocal(product))}</h1>
${(product.images || []).slice(0, 3).map((src, i) => img(src, i === 0 ? product.name : `${product.name}, photo ${i + 1}`)).join('\n')}
${product.category ? `<p>${escapeHtml(product.category)}</p>` : ''}
${paragraphs(product.description)}
${spiceFactsHtml(PRODUCT_FACTS[product.slug])}
<h2>Pack sizes and prices</h2>
${packs.length
    ? `<ul>${packs.map((pack) => {
      const price = packPrice(product, pack);
      return `<li>${escapeHtml(packName(pack))}: ${rupees(price)}${pack.discountPercent ? ` (${pack.discountPercent}% off)` : ''}</li>`;
    }).join('')}</ul>
<p>In stock. Shipped across India; shipping is shown at checkout for your PIN code.</p>`
    : `<p>${isComingSoon(product) ? 'Coming soon.' : 'Out of stock.'}</p>`}
${product.farmer ? `<p>Grown by ${link(`/farmer/${product.farmer.id}`, product.farmer.name)} in Idukki, Kerala.</p>` : PRODUCT_FACTS[product.slug]?.contents
    ? `<h2>What’s inside</h2>\n<ul>${PRODUCT_FACTS[product.slug].contents.map((s) => `<li>${link(`/product/${s.slug}`, s.name)}: ${escapeHtml(s.weight)}. ${escapeHtml(s.from)}.</li>`).join('')}</ul>`
    : '<p>Sourced.</p>'}
${product.story?.trim() ? `<section>\n<h2>The story</h2>\n${storyHtml(product.story)}\n</section>` : ''}
${relatedProducts(product, products).length ? `<section>\n<h2>You may also like</h2>\n<ul>${relatedProducts(product, products).map(productCard).join('\n')}</ul>\n</section>` : ''}
${postsForProduct(product.slug).length ? `<section>\n<h2>From the blog</h2>\n<ul>${postsForProduct(product.slug).map((post) => `<li>${link(`/blog/${post.slug}`, post.title)}</li>`).join('')}</ul>\n</section>` : ''}
</article>`;
}

function farmerBody(farmer, productsById) {
  const grows = (farmer.products || []).map((p) => productsById.get(p.id)).filter(Boolean);
  return `<nav aria-label="Breadcrumb">${link('/', 'Home')} › ${link('/farmers', 'Our Farmers')} › ${escapeHtml(farmer.name)}</nav>
<article>
<h1>${escapeHtml(farmer.name)}, spice farmer in Idukki</h1>
${img(farmer.image, farmer.name)}
${paragraphs(farmer.about)}
${grows.length ? `<h2>Spices from ${escapeHtml(farmer.name)}</h2>\n<ul>${grows.map(productCard).join('\n')}</ul>` : ''}
</article>`;
}

// "6 weeks", "10 days", "1 day": how long before Christmas a baking plan step is done
const beforeChristmas = (days) => (days >= 14 && days % 7 === 0 ? `${days / 7} weeks` : `${days} day${days === 1 ? '' : 's'}`);
const bakingStepWhen = (step) =>
  step.to === 0 ? 'Christmas Eve and Christmas Day' : `${beforeChristmas(step.from)} to ${beforeChristmas(step.to)} before Christmas`;
const productBySlug = (slug) => products.find((p) => p.slug === slug);

// Blog content blocks as plain HTML. The interactive blocks of the plum cake article are written out
// as text; the Spice Route map and the cardamom article's journey, calendar and pod sizer are left out.
function blogBlock(block) {
  switch (block.type) {
    case 'jump': return `<p>${link(block.href, block.text)}</p>`;
    // The spice mixer: the classic mix for one cake
    case 'spiceMix': {
      const total = PLUM_CAKE_SPICES.reduce((sum, s) => sum + s.tspPerCake, 0);
      return `<h3>Classic plum cake spice mix for one cake (250 g flour)</h3>
<ul>${PLUM_CAKE_SPICES.map((s) => `<li>${escapeHtml(s.name)}: ${escapeHtml(spoonText(s.tspPerCake))} (${escapeHtml(gramsText(s.tspPerCake * s.gramsPerTsp))})</li>`).join('')}</ul>
<p>Total: ${escapeHtml(spoonText(total))}. For 500 g of flour, use twice as much.</p>`;
    }
    // The Christmas Spice Kit with today's prices; spices that are out of stock are left out, as on the page
    case 'spiceKit': {
      const kit = SPICE_KIT.slugs.map(productBySlug).filter((p) => p && p.stock >= 0.1);
      if (!kit.length) return '';
      const total = kit.reduce((sum, p) => sum + p.price, 0);
      return `<h3>Christmas Spice Kit</h3>
<p>${kit.length} spices for your plum cake, ${SPICE_KIT.weight.replace('g', ' g')} each, for ${rupees(total)}:</p>
<ul>${kit.map((p) => `<li>${link(`/product/${p.slug}`, p.name)}: ${rupees(p.price)}</li>`).join('')}</ul>`;
    }
    // The baking plan: both versions, step by step
    case 'bakingTimeline': return BAKING_PLANS.map((plan) => `<h3>Baking plan: ${escapeHtml(plan.label.toLowerCase())}</h3>
<ol>${plan.steps.map((step) => `<li><strong>${escapeHtml(step.title)}</strong> (${escapeHtml(bakingStepWhen(step))}). ${escapeHtml(step.text)}</li>`).join('')}</ol>`).join('\n');
    case 'quiz': return `<h3>${escapeHtml(block.title)}</h3>
<ol>${(block.questions || []).map((item) => `<li>${escapeHtml(item.q)} Answer: ${escapeHtml(item.options[item.answer])}. ${escapeHtml(item.why)}</li>`).join('')}</ol>`;
    case 'spices': {
      // Without `only`, the cards show all five spices of the Spice Route (as in BlogPost.jsx)
      const list = (block.only || ['black-pepper', 'cardamom', 'cloves', 'nutmeg', 'nutmeg-flower']).map(productBySlug).filter(Boolean);
      return list.length
        ? `<h3>${escapeHtml(block.title || 'Spices from Idukki')}</h3>
<ul>${list.map((p) => `<li>${link(`/product/${p.slug}`, p.name)}${block.notes?.[p.slug] ? `: ${escapeHtml(block.notes[p.slug])}` : ''}</li>`).join('')}</ul>`
        : '';
    }
    case 'cta': return `<p>${escapeHtml(block.title || 'Spices from Idukki')}: ${link('/shop', 'shop spices')}.</p>`;
    case 'p': return `<p>${inlineText(block.text)}</p>`;
    case 'h2': return `<h2 id="${escapeHtml(block.id)}">${inlineText(block.text)}</h2>`;
    case 'quote': return `<blockquote><p>${inlineText(block.text)}</p>${block.cite ? `<cite>${escapeHtml(block.cite)}</cite>` : ''}</blockquote>`;
    case 'image': return `<figure>${img(block.src, block.alt)}${block.caption ? `<figcaption>${escapeHtml(block.caption)}</figcaption>` : ''}</figure>`;
    case 'facts': return `<dl>${(block.items || []).map((item) => `<dt>${escapeHtml(item.front)}</dt><dd>${escapeHtml(item.back)}</dd>`).join('')}</dl>`;
    // The plum cake article's spice picker, as one short section per spice
    case 'fiveSpices': return PLUM_CAKE_SPICES.map((spice) => `<h3>${escapeHtml(spice.name)} (${escapeHtml(spice.local)})</h3>
<p>${escapeHtml(spice.text)}</p>
<p>In one cake (250 g flour): ${escapeHtml(spoonText(spice.tspPerCake))} ground. ${escapeHtml(spice.tip)}</p>`).join('\n');
    case 'faq': return (block.items || []).map((item) => `<h3>${escapeHtml(item.q)}</h3>\n<p>${escapeHtml(item.a)}</p>`).join('\n');
    // The recipe card: ingredients and method (the rum version, with the alcohol-free choice in brackets)
    case 'recipe': return `<h3>${escapeHtml(PLUM_CAKE_RECIPE.name)}</h3>
<p>${escapeHtml(PLUM_CAKE_RECIPE.description)} Makes ${escapeHtml(PLUM_CAKE_RECIPE.makes)}, about ${PLUM_CAKE_RECIPE.slices} slices.</p>
<h4>Ingredients</h4>
${PLUM_CAKE_RECIPE.groups.map((group) => `<p>${escapeHtml(group.title)}</p><ul>${group.items.map((item) => `<li>${escapeHtml(recipeTextBoth(item))}</li>`).join('')}</ul>`).join('\n')}
<h4>Method</h4>
<ol>${PLUM_CAKE_RECIPE.steps.map((step, i) => `<li id="recipe-step-${i + 1}"><strong>${escapeHtml(step.title)}.</strong> ${escapeHtml(recipeTextBoth(step.text))}</li>`).join('')}</ol>`;
    default: return '';
  }
}

function blogPostBody(post) {
  return `<nav aria-label="Breadcrumb">${link('/', 'Home')} › ${link('/blog', 'Blog')} › ${escapeHtml(post.title)}</nav>
<article>
<h1>${escapeHtml(post.title)}</h1>
<p>${escapeHtml(formatPostDate(post.date))} · ${post.readMinutes} min read · ${escapeHtml(post.author)}</p>
${img(post.cover, post.coverAlt || post.title)}
<p>${inlineText(post.excerpt)}</p>
${post.blocks.map(blogBlock).filter(Boolean).join('\n')}
</article>`;
}

const postList = (posts) => `<ul>${posts.map((post) => `<li>
<h3>${link(`/blog/${post.slug}`, post.title)}</h3>
<p>${escapeHtml(formatPostDate(post.date))}</p>
<p>${inlineText(post.excerpt)}</p>
</li>`).join('\n')}</ul>`;

// ---------- build every page ----------

const startedAt = Date.now();
console.log(`prerender: loading products and farmers from ${API_URL}`);
const [products, farmers] = await Promise.all([fetchJson('/api/products'), fetchJson('/api/farmers')]);
if (!Array.isArray(products) || !Array.isArray(farmers)) throw new Error('prerender: unexpected API response');
// An empty shop almost certainly means a backend problem: better no new build than empty pages
if (products.length === 0) throw new Error('prerender: the backend returned no products');

const listed = products.filter((p) => p.slug).sort((a, b) => a.id - b.id);
const productsById = new Map(listed.map((p) => [p.id, p]));

// The empty app shell, served for every address without a ready-made page (see vercel.json)
writeFileSync(join(DIST, 'spa.html'), TEMPLATE);

const pages = [];
const add = (page) => pages.push(page);

add({
  path: '/',
  title: null,
  body: `<h1>${escapeHtml(HOME_TITLE)}</h1>
<p>${escapeHtml(DEFAULT_DESCRIPTION)}</p>
<h2>Our spices</h2>
<ul>${listed.map(productCard).join('\n')}</ul>
<h2>From the blog</h2>
${postList(sortedPosts().slice(0, 3))}`
});

add({
  path: '/shop',
  ...PAGE_META['/shop'],
  body: `<h1>${escapeHtml(PAGE_META['/shop'].title)}</h1>
<p>${escapeHtml(PAGE_META['/shop'].description)}</p>
<ul>${listed.map(productCard).join('\n')}</ul>`
});

for (const product of listed) {
  add({
    path: `/product/${product.slug}`,
    // A sourced product (no farmer) is not called farm-direct
    title: `Buy ${product.name} Online – ${product.farmer || product.farmerId ? "Farm-Direct from Idukki" : "Packed in Idukki"}`,
    description: product.description ? shortDescription(product.description) : undefined,
    image: product.images?.[0],
    // The main photo, the product data and the product page's script start downloading straight away
    preloadImage: product.images?.[0],
    preloadData: `/api/products/${product.slug}`,
    preloadCode: 'ProductDetails',
    type: 'product',
    jsonLd: [
      ['product-jsonld', productJsonLd(product)],
      ['breadcrumb-jsonld', breadcrumbJsonLd([['Shop', '/shop'], [product.name, `/product/${product.slug}`]])]
    ],
    body: productBody(product)
  });
}

add({
  path: '/farmers',
  ...PAGE_META['/farmers'],
  body: `<h1>${escapeHtml(PAGE_META['/farmers'].title)}</h1>
<p>${escapeHtml(PAGE_META['/farmers'].description)}</p>
<ul>${farmers.map((farmer) => `<li>
${img(farmer.image, farmer.name)}
<h2>${link(`/farmer/${farmer.id}`, farmer.name)}</h2>
<p>${escapeHtml(shortDescription(farmer.about, 200))}</p>
</li>`).join('\n')}</ul>`
});

for (const farmer of farmers) {
  add({
    path: `/farmer/${farmer.id}`,
    title: `${farmer.name}, Spice Farmer in Idukki`,
    description: farmer.about ? shortDescription(farmer.about) : undefined,
    image: farmer.image,
    type: 'profile',
    jsonLd: [['breadcrumb-jsonld', breadcrumbJsonLd([['Our Farmers', '/farmers'], [farmer.name, `/farmer/${farmer.id}`]])]],
    body: farmerBody(farmer, productsById)
  });
}

add({
  path: '/blog',
  ...PAGE_META['/blog'],
  body: `<h1>${escapeHtml(PAGE_META['/blog'].title)}</h1>
<p>${escapeHtml(PAGE_META['/blog'].description)}</p>
${postList(sortedPosts())}`
});

for (const post of BLOG_POSTS.map((details) => ({ ...details, blocks: POST_BLOCKS[details.slug] || [] }))) {
  add({
    path: `/blog/${post.slug}`,
    title: post.seoTitle || post.title,
    description: post.seoDescription || shortDescription(post.excerpt),
    image: post.cover,
    preloadImage: post.cover,
    type: 'article',
    jsonLd: [
      ['blogpost-jsonld', blogPostingJsonLd(post)],
      ['breadcrumb-jsonld', breadcrumbJsonLd([['Blog', '/blog'], [post.title, `/blog/${post.slug}`]])],
      ...(post.blocks.some((b) => b.type === 'recipe') ? [['recipe-jsonld', recipeJsonLd(PLUM_CAKE_RECIPE, post, recipeTextBoth)]] : []),
      ['faq-jsonld', faqJsonLd(post.blocks.find((b) => b.type === 'faq')?.items)]
    ],
    body: blogPostBody(post)
  });
}

// Fixed pages: their title and description (the full text of these lives in the app)
for (const path of ['/about', '/gallery', '/contact', '/reviews', '/certifications', '/shipping-policy', '/cancellation-return', '/refund-policy', '/privacy-policy', '/terms-conditions']) {
  const { title, description } = PAGE_META[path];
  add({ path, title, description, body: `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(description)}</p>` });
}

for (const page of pages) renderPage(page);

console.log(`prerender: wrote ${pages.length} pages (${listed.length} products, ${farmers.length} farmers, ${BLOG_POSTS.length} blog posts) in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
