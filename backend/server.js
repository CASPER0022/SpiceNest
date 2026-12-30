// Must be first: loads .env and validates required secrets (crashes on startup if any are missing)
import { TRUST_PROXY_HOPS } from './config.js';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import compression from 'compression';
import prisma from './db.js';
import { uniqueProductSlug, backfillProductSlugs, SLUG_REGEX } from './utils/slug.js';

import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

import { productCache, farmerCache } from './utils/cache.js';

// Route IDs must be plain positive integers; the parsed number is also the cache key,
// so "/1", "/01" and "/1x" can never create separate cache entries.
function parseRouteId(raw) {
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 ? id : null;
}


// Load environment variables
dotenv.config();

// Initialize the Express application
const app = express();
const PORT = process.env.PORT || 5000;

// Behind Render/Vercel the TCP peer is the proxy. Trusting exactly TRUST_PROXY_HOPS proxies makes
// req.ip the real client IP (for rate limiting) while ignoring X-Forwarded-For entries a client forges.
app.set('trust proxy', TRUST_PROXY_HOPS);

// Security headers. This is a JSON-only API, so its responses may not run scripts or be framed.
// crossOriginResourcePolicy is relaxed so the frontend (another origin) can read responses.
app.use(helmet({
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

// Gzip JSON responses (the product and farmer lists shrink several times over)
app.use(compression());

// Import Routers
import authRoutes from './routes/auth.js';
import paymentRoutes, { startReservationSweeper } from './routes/payment.js';
import cartRoutes from './routes/cart.js';
import reviewsRoutes from './routes/reviews.js';
import wishlistRoutes from './routes/wishlist.js';
import feedRoutes from './routes/feed.js';
import taxRoutes from './routes/tax.js';
import siteAnalyticsRoutes from './routes/siteAnalytics.js';
import expensesRoutes from './routes/expenses.js';
import { verifyToken, getRequestUser } from './routes/auth.js';
import { isShown, SHOWN_WHERE } from './utils/pricing.js';
import { syncBoxPrices, withBoxStock } from './utils/spiceBox.js';
import { scheduleSiteRebuild } from './utils/rebuildSite.js';
import { startDailySummary } from './utils/dailySummary.js';
import { startDailyBackup } from './utils/dailyBackup.js';

// ==========================================
// Middleware (Software that runs before your routes)
// ==========================================
const allowedOrigins = [
  'http://localhost:5173',
  'https://idukkiorigins.com',
  'https://www.idukkiorigins.com'
];
if (process.env.FRONTEND_URL) {
  allowedOrigins.push(process.env.FRONTEND_URL);
}

// Exact origins from allowedOrigins, plus HTTPS subdomains of idukkiorigins.com (hostname parsed,
// so look-alikes such as "evilidukkiorigins.com" or "idukkiorigins.com.evil.net" are rejected).
function isAllowedOrigin(origin) {
  if (allowedOrigins.includes(origin)) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === 'https:' && hostname.endsWith('.idukkiorigins.com');
  } catch (err) {
    return false;
  }
}

app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    // Disallowed origins get no CORS headers, so the browser blocks the response
    return callback(null, isAllowedOrigin(origin));
  },
  credentials: true,
  // Lets the dashboard read the file name of downloaded invoices
  exposedHeaders: ['Content-Disposition']
}));

// Parses JSON bodies (capped at 50kb; the largest legitimate body is an admin product edit).
// The raw bytes are kept for payment webhooks, whose signatures are computed over them.
app.use(express.json({
  limit: '50kb',
  verify: (req, res, buf) => { req.rawBody = buf; }
}));

// ==========================================
// Rate limiting (per client IP; req.ip is proxy-aware thanks to "trust proxy" above)
// ==========================================
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const makeLimiter = (max, message, extra = {}) => rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: message },
  ...extra
});

const authLimiter = makeLimiter(50, 'Too many requests from this IP, please try again after 15 minutes.');
const passwordResetLimiter = makeLimiter(10, 'Too many password reset attempts. Please try again after 15 minutes.');
const paymentLimiter = makeLimiter(30, 'Too many payment requests. Please try again after 15 minutes.');
const trackOrderLimiter = makeLimiter(20, 'Too many tracking lookups. Please try again after 15 minutes.');
const reviewLinkLimiter = makeLimiter(60, 'Too many requests. Please try again after 15 minutes.');
const checkoutStartedLimiter = makeLimiter(30, 'Too many requests. Please try again after 15 minutes.');
const typedCheckoutLimiter = makeLimiter(60, 'Too many requests. Please try again after 15 minutes.');

// Per-account login throttle: 10 FAILED attempts per email per 15 minutes, whatever IP they come
// from. Successful logins are not counted, so this only slows down password guessing.
const loginAccountLimiter = makeLimiter(10, 'Too many failed login attempts for this account. Please try again after 15 minutes or reset your password.', {
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `login:${email.slice(0, 254)}`;
  }
});

app.use('/api/auth/login', authLimiter, loginAccountLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/resend-verification', authLimiter);
app.use('/api/auth/verify-email', authLimiter);
app.use('/api/auth/reset-password', passwordResetLimiter);
app.use('/api/payment/create-razorpay-order', paymentLimiter);
app.use('/api/payment/create-checkout-session', paymentLimiter);
app.use('/api/payment/checkout-started', checkoutStartedLimiter);
app.use('/api/payment/typed-checkout', typedCheckoutLimiter);
app.use('/api/payment/confirm-razorpay-order', paymentLimiter);
app.use('/api/payment/confirm-order', paymentLimiter);
app.use('/api/payment/track-order', trackOrderLimiter);
app.use('/api/reviews/order', reviewLinkLimiter);

// ==========================================
// Routes (The URLs your frontend can visit)
// ==========================================

// Authentication Routes
app.use('/api/auth', authRoutes);

// Payment Routes
app.use('/api/payment', paymentRoutes);

// Cart Routes
app.use('/api/cart', cartRoutes);

// Review Routes
app.use('/api/reviews', reviewsRoutes);

// Wishlist Routes
app.use('/api/wishlist', wishlistRoutes);

// Product feeds for Google Merchant Center and Facebook / Instagram shops
app.use('/api/feed', feedRoutes);

// Monthly GST report (admin dashboard)
app.use('/api/tax', taxRoutes);

// Google Analytics figures (admin dashboard Website tab)
app.use('/api/site-analytics', siteAnalyticsRoutes);

// Business expenses (admin dashboard)
app.use('/api/expenses', expensesRoutes);

// Loads the product list with ratings. Only review ratings are fetched (not full review rows).
// Sales value (rupees) of each product, from orders that were paid and not cancelled, refunded or
// failed: { productId: rupees }. The shop lists the best-selling products first.
async function salesByProduct() {
  const rows = await prisma.$queryRaw`
    SELECT i."productId" AS id, SUM(i."price" * i."quantity")::float8 AS sales
    FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId"
    WHERE i."productId" IS NOT NULL
      AND o."status" NOT IN ('Cancelled', 'Refunded', 'Failed', 'Pending Payment')
    GROUP BY i."productId"`;
  return Object.fromEntries(rows.map((row) => [row.id, Number(row.sales) || 0]));
}

// Products in the shop's default order: most sales first, then the ones not sold yet, newest first
async function loadAllProducts() {
  const [products, sales] = await Promise.all([
    prisma.product.findMany({
      where: { isArchived: false },
      orderBy: { id: 'desc' },
      include: {
        farmer: true,
        reviews: { select: { rating: true } }
      }
    }),
    salesByProduct()
  ]);
  products.sort((a, b) => (sales[b.id] || 0) - (sales[a.id] || 0)); // stable: ties stay newest first

  const productsWithRatings = (await withBoxStock(prisma, products)).map(product => {
    const reviewsCount = product.reviews.length;
    const rating = reviewsCount > 0
      ? parseFloat((product.reviews.reduce((acc, curr) => acc + curr.rating, 0) / reviewsCount).toFixed(1))
      : 0; // Default to 0 when there are no reviews

    const { reviews, ...productData } = product;
    return {
      ...productData,
      rating,
      reviewsCount
    };
  });

  productCache.set('all_products', productsWithRatings);
  return productsWithRatings;
}

// One product with its farmer and reviews, as the product page needs it (GET /api/products/:id)
const PRODUCT_DETAIL_INCLUDE = {
  farmer: true,
  reviews: {
    omit: { orderId: true }, // private
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: 'desc' }
  }
};

const withRating = (product) => {
  const reviewsCount = product.reviews.length;
  const rating = reviewsCount > 0
    ? parseFloat((product.reviews.reduce((acc, curr) => acc + curr.rating, 0) / reviewsCount).toFixed(1))
    : 0; // Default to 0 when there are no reviews
  return { ...product, rating, reviewsCount };
};

// Loads every product's page data in ONE database request and caches each one, so product pages
// never wait on the database (about 1.3 s otherwise, mostly the round trip). Still one request
// with 100 products. Archived products are left out; they load on demand for admins.
async function loadAllProductDetails() {
  const products = await withBoxStock(prisma, await prisma.product.findMany({
    where: { isArchived: false },
    include: PRODUCT_DETAIL_INCLUDE
  }));
  for (const product of products) {
    productCache.set(`product_${product.id}`, withRating(product));
    // The link name (/product/black-pepper) -> product ID lookup, also used by every product page
    if (product.slug) productCache.set(`slug_${product.slug}`, product.id);
  }
  return products.length;
}

// Get all spices from the database. Customers only get products in stock; the admin dashboard
// asks for sold-out ones too with ?includeOutOfStock=1.
app.get('/api/products', async (req, res) => {
  try {
    if (req.query.includeOutOfStock === '1') {
      // Admins (Inventory) always get the stock straight from the database, never the cache
      const viewer = await getRequestUser(req);
      if (viewer?.role === 'ADMIN') return res.json(await loadAllProducts());
    }
    const products = productCache.get('all_products') || await loadAllProducts();
    res.json(products.filter(isShown));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

// Products whose link name was changed: old name -> new name
const OLD_SLUGS = { spicebox: 'spice-box-square', cardamom: 'cardamom-medium-size', 'nutmeg-flower': 'mace-javitri' };

// Product ID for a route param that is either a numeric ID (old /product/1 links) or a slug
async function resolveProductId(raw) {
  const id = parseRouteId(raw);
  if (id !== null) return id;
  if (typeof raw !== 'string' || raw.length > 100 || !SLUG_REGEX.test(raw)) return null;

  const cacheKey = `slug_${raw}`;
  const cachedId = productCache.get(cacheKey);
  if (cachedId) return cachedId;
  const product = await prisma.product.findUnique({ where: { slug: raw }, select: { id: true } });
  if (!product) return Object.hasOwn(OLD_SLUGS, raw) ? resolveProductId(OLD_SLUGS[raw]) : null;
  productCache.set(cacheKey, product.id);
  return product.id;
}

// Get a single product by slug (or by ID, for old links)
app.get('/api/products/:id', async (req, res) => {
  try {
    const id = await resolveProductId(req.params.id);
    if (id === null) return res.status(404).json({ error: 'Product not found' });
    const cacheKey = `product_${id}`;
    // Archived and sold-out products are hidden from customers (admins can still open them), except
    // the shop's regular products, shown as "Coming soon" (utils/pricing.js COMING_SOON)
    const sendProduct = async (product) => {
      if (product.isArchived || !isShown(product)) {
        const viewer = await getRequestUser(req);
        if (viewer?.role !== 'ADMIN') return res.status(404).json({ error: 'Product not found' });
      }
      res.json(product);
    };

    const cachedProduct = productCache.get(cacheKey);
    if (cachedProduct) {
      return sendProduct(cachedProduct);
    }

    const found = await prisma.product.findUnique({ where: { id }, include: PRODUCT_DETAIL_INCLUDE });
    const [product] = await withBoxStock(prisma, [found]);

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const result = withRating(product);
    productCache.set(cacheKey, result);
    await sendProduct(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch product' });
  }
});

// Update a single product (Admin only!)
app.put('/api/products/:id', verifyToken, async (req, res) => {
  try {
    const id = parseRouteId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid product ID' });
    const { price, stock, isArchived, name, description, category, story, farmerId } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!user || user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    const updatedData = {};
    if (price !== undefined) updatedData.price = parseFloat(price);
    if (stock !== undefined) updatedData.stock = parseFloat(stock);
    if (isArchived !== undefined) updatedData.isArchived = Boolean(isArchived);
    if (name !== undefined) updatedData.name = name;
    if (description !== undefined) updatedData.description = description;
    if (category !== undefined) updatedData.category = category;
    if (story !== undefined) updatedData.story = story;
    if (farmerId === null || farmerId === 'sourced') {
      updatedData.farmerId = null; // sourced: no farmer, shown as "Sourced" on the product page
    } else if (farmerId !== undefined) {
      const farmer = Number.isInteger(Number(farmerId))
        ? await prisma.farmer.findUnique({ where: { id: Number(farmerId) }, select: { id: true } })
        : null;
      if (!farmer) return res.status(400).json({ error: 'Choose a valid farmer' });
      updatedData.farmerId = farmer.id;
    }

    const updatedProduct = await prisma.product.update({
      where: { id },
      data: updatedData,
      include: { farmer: true }
    });

    // The Spice Box prices follow their spices. The product itself is saved by now, so a problem here
    // is logged and put right at the next save or server start.
    const boxes = await syncBoxPrices(prisma).catch((err) => {
      console.error('Spice Box price update failed:', err.message);
      return [];
    });
    updatedProduct.price = boxes.find((box) => box.id === id)?.price ?? updatedProduct.price;

    // Invalidate product caches
    productCache.delete('all_products');
    farmerCache.clear(); // farmer cards list their product names
    productCache.delete(`product_${id}`);
    scheduleSiteRebuild(`product ${id} updated`); // ready-made product pages show the change

    res.json({ success: true, product: updatedProduct, boxes });
  } catch (error) {
    console.error('Update product error:', error);
    res.status(500).json({ error: 'Failed to update product' });
  }
});

// Create a new product (Admin only!)
app.post('/api/products', verifyToken, async (req, res) => {
  try {
    const { name, price, stock, description, category, farmerId, images, story } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!user || user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    if (!name || !price || !description || !category) {
      return res.status(400).json({ error: 'Missing required product details' });
    }

    // Default image if none provided
    const productImages = images && images.length > 0 ? images : ['/images/placeholder.jpg'];

    const newProduct = await prisma.product.create({
      data: {
        name,
        price: parseFloat(price),
        stock: parseFloat(stock || 10.0),
        description,
        category,
        // No farmer = a sourced product (shown as "Sourced" on the product page)
        farmerId: farmerId === null || farmerId === undefined || farmerId === '' || farmerId === 'sourced' ? null : parseInt(farmerId, 10),
        images: productImages,
        story: story || null,
        slug: await uniqueProductSlug(prisma, name)
      },
      include: {
        farmer: true
      }
    });

    // Invalidate products cache
    productCache.delete('all_products');
    farmerCache.clear(); // farmer cards list their product names
    scheduleSiteRebuild(`product ${newProduct.id} added`); // the new product gets its ready-made page

    res.status(201).json({ success: true, product: newProduct });
  } catch (error) {
    console.error('Create product error:', error);
    res.status(500).json({ error: 'Failed to create product' });
  }
});

// Delete a product (Admin only!)
app.delete('/api/products/:id', verifyToken, async (req, res) => {
  try {
    const id = parseRouteId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid product ID' });

    const user = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!user || user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied: Admins only' });
    }

    await prisma.product.delete({
      where: { id }
    });

    // Invalidate product caches
    productCache.delete('all_products');
    farmerCache.clear(); // farmer cards list their product names
    productCache.delete(`product_${id}`);
    scheduleSiteRebuild(`product ${id} deleted`); // its ready-made page is removed

    res.json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    console.error('Delete product error:', error);
    res.status(500).json({ error: 'Failed to delete product' });
  }
});

// Loads the farmer list with ratings. Only product id/name are needed (the "supplies" tags and
// the admin dropdown), and only review ratings, so nothing else is fetched from the database.
async function loadAllFarmers() {
  const farmers = await prisma.farmer.findMany({
    include: {
      products: { where: { isArchived: false, ...SHOWN_WHERE }, select: { id: true, name: true } },
      reviews: { select: { rating: true } }
    }
  });

  const farmersWithRatings = farmers.map(farmer => {
    const reviewsCount = farmer.reviews.length;
    const rating = reviewsCount > 0
      ? parseFloat((farmer.reviews.reduce((acc, curr) => acc + curr.rating, 0) / reviewsCount).toFixed(1))
      : farmer.rating; // Fallback to seed rating

    const { reviews, ...farmerData } = farmer;
    return {
      ...farmerData,
      rating,
      reviewsCount
    };
  });

  // Sort by rating desc
  farmersWithRatings.sort((a, b) => b.rating - a.rating);

  farmerCache.set('all_farmers', farmersWithRatings);
  return farmersWithRatings;
}

// Get all farmers
app.get('/api/farmers', async (req, res) => {
  try {
    res.json(farmerCache.get('all_farmers') || await loadAllFarmers());
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch farmers' });
  }
});

// Get a single farmer by ID
app.get('/api/farmers/:id', async (req, res) => {
  try {
    const id = parseRouteId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'Invalid farmer ID' });
    const cacheKey = `farmer_${id}`;
    const cachedFarmer = farmerCache.get(cacheKey);
    if (cachedFarmer) {
      return res.json(cachedFarmer);
    }

    const farmer = await prisma.farmer.findUnique({
      where: { id },
      include: {
        products: { where: { isArchived: false, ...SHOWN_WHERE } },
        reviews: {
          include: {
            user: {
              select: { name: true }
            }
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });
    
    if (!farmer) {
      return res.status(404).json({ error: 'Farmer not found' });
    }
    
    const reviewsCount = farmer.reviews.length;
    const rating = reviewsCount > 0 
      ? parseFloat((farmer.reviews.reduce((acc, curr) => acc + curr.rating, 0) / reviewsCount).toFixed(1))
      : farmer.rating;

    const result = {
      ...farmer,
      rating,
      reviewsCount
    };

    farmerCache.set(cacheKey, result);
    res.json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch farmer' });
  }
});

// A simple test route to verify the server works
app.get('/api/test', (req, res) => {
  res.json({ message: 'Hello from the Idukki Origins Backend! 🌶️' });
});

// ==========================================
// Start the Server
// ==========================================
app.listen(PORT, () => {
  console.log(`✅ Backend Server is running on http://localhost:${PORT}`);
  // Returns stock held by checkouts that were never paid
  startReservationSweeper();
  // Emails the shop yesterday's orders and packing slips at 6:00
  startDailySummary();
  // Emails the shop a locked copy of the database at 5:00
  startDailyBackup();

  // Warm up right after a (cold) start: open the database connection and pre-load the product and
  // farmer lists, so the first visitor after Render wakes the server doesn't wait for them.
  prisma.$connect()
    // Products created before slugs existed get one (no-op once every product has a slug)
    .then(() => backfillProductSlugs(prisma))
    .then(() => syncBoxPrices(prisma))
    .then(() => Promise.all([loadAllProducts(), loadAllFarmers(), loadAllProductDetails()]))
    .then(() => console.log('✅ Database connected and caches warmed'))
    .catch((err) => console.error('Startup warm-up failed (requests will load on demand):', err.message));

  // Refresh the lists and every product page's data shortly before their 5-minute cache expires,
  // so visitors always get the cached copy instead of occasionally waiting on the database.
  // (Admin edits clear the cache immediately, so changes still appear right away.)
  setInterval(() => {
    Promise.all([loadAllProducts(), loadAllFarmers(), loadAllProductDetails()])
      .catch((err) => console.error('Background cache refresh failed:', err.message));
  }, 4 * 60 * 1000).unref();
});
