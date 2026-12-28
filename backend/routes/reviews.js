import express from 'express';
import prisma from '../db.js';
import { verifyToken } from './auth.js';
import { validReviewKey } from '../utils/reviewLink.js';
import { plainPersonName } from '../utils/personName.js';
import { invalidateProducts } from '../utils/cache.js';

const router = express.Router();

const MAX_COMMENT_LENGTH = 2000;
// Orders in these states don't count as a purchase for reviewing
const NON_PURCHASE_STATUSES = ['Cancelled', 'Refunded', 'Failed', 'Pending Payment'];

// Only customers who bought the product (or any product from the farmer) may review it
function hasPurchased(userId, itemFilter) {
  return prisma.order.findFirst({
    where: { userId, status: { notIn: NON_PURCHASE_STATUSES }, items: { some: itemFilter } },
    select: { id: true }
  });
}

// What is wrong with a review's stars or text, or null
function reviewProblem(rating, comment) {
  const ratingValue = Number(rating);
  if (!Number.isInteger(ratingValue) || ratingValue < 1 || ratingValue > 5) return 'Rating must be an integer between 1 and 5';
  if (typeof comment !== 'string' || comment.trim() === '') return 'Comment text is required';
  if (comment.trim().length > MAX_COMMENT_LENGTH) return `Comment must be at most ${MAX_COMMENT_LENGTH} characters`;
  return null;
}

// ==========================================
// CREATE OR UPDATE A REVIEW (POST /api/reviews)
// ==========================================
router.post('/', verifyToken, async (req, res) => {
  try {
    const { rating, comment, productId, farmerId } = req.body;
    const userId = req.user.id;

    // 1. Validation
    const problem = reviewProblem(rating, comment);
    if (problem) return res.status(400).json({ error: problem });
    const ratingValue = Number(rating);
    if (!productId && !farmerId) {
      return res.status(400).json({ error: 'Either productId or farmerId must be provided' });
    }

    let review;

    if (productId) {
      const prodId = Number(productId);
      // Check if product exists
      const product = Number.isInteger(prodId) ? await prisma.product.findUnique({ where: { id: prodId } }) : null;
      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }
      if (!await hasPurchased(userId, { productId: prodId })) {
        return res.status(403).json({ error: 'You can review this product after you have purchased it.' });
      }

      // Upsert product review (since we have a @@unique([userId, productId]) constraint)
      review = await prisma.review.upsert({
        where: {
          userId_productId: {
            userId,
            productId: prodId,
          },
        },
        update: {
          rating: ratingValue,
          comment: comment.trim(),
        },
        create: {
          userId,
          productId: prodId,
          rating: ratingValue,
          comment: comment.trim(),
        },
        include: {
          user: {
            select: { name: true }
          }
        }
      });
    } else if (farmerId) {
      const farmId = Number(farmerId);
      // Check if farmer exists
      const farmer = Number.isInteger(farmId) ? await prisma.farmer.findUnique({ where: { id: farmId } }) : null;
      if (!farmer) {
        return res.status(404).json({ error: 'Farmer not found' });
      }
      if (!await hasPurchased(userId, { product: { farmerId: farmId } })) {
        return res.status(403).json({ error: "You can review this farmer after you have purchased one of their products." });
      }

      // Upsert farmer review (since we have a @@unique([userId, farmerId]) constraint)
      review = await prisma.review.upsert({
        where: {
          userId_farmerId: {
            userId,
            farmerId: farmId,
          },
        },
        update: {
          rating: ratingValue,
          comment: comment.trim(),
        },
        create: {
          userId,
          farmerId: farmId,
          rating: ratingValue,
          comment: comment.trim(),
        },
        include: {
          user: {
            select: { name: true }
          }
        }
      });
    }

    res.status(200).json({
      message: 'Review saved successfully!',
      review
    });
  } catch (error) {
    console.error('Error saving review:', error);
    res.status(500).json({ error: 'Failed to save review' });
  }
});

// "Anitha Kumar" -> "Anitha K." so the public reviews page doesn't show full names
function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Customer';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

// ==========================================
// REVIEWS FROM THE PRIVATE LINK OF A DELIVERED ORDER, without logging in (utils/reviewLink.js)
//   GET  /api/reviews/order/:orderId?key=...
//        -> { orderId, name, products: [{ id, name, image, weights, review: { rating, comment } | null }] }
//   POST /api/reviews/order/:orderId { key, productId, rating, comment } -> { review: { rating, comment } }
// One review per person per product: writing again changes the first one.
// ==========================================
const parseAddress = (address) => {
  try {
    return JSON.parse(address) || {};
  } catch {
    return {};
  }
};
const emailOf = (address) => String(parseAddress(address).email || '').trim().toLowerCase();

// The delivered order of a review link, or null after answering why not
async function linkedOrder(req, res, key) {
  const id = Number(req.params.orderId);
  const order = Number.isInteger(id) && id > 0 && validReviewKey(id, key)
    ? await prisma.order.findUnique({
        where: { id },
        select: {
          id: true, status: true, userId: true, address: true, user: { select: { name: true } },
          items: { select: { weight: true, product: { select: { id: true, name: true, images: true } } } }
        }
      })
    : null;
  if (!order) {
    res.status(404).json({ error: 'This review link is not valid. Please open it again from our email or message.' });
    return null;
  }
  if (order.status !== 'Delivered') {
    res.status(409).json({ error: 'You can review your order once it has been delivered.' });
    return null;
  }
  return order;
}

// Who the review belongs to: { userId, name } for an order of an account (or a guest order with a
// verified account's email), else { orderId, email, name } for a guest. name: as the site shows it.
async function reviewerOf(order) {
  if (order.userId) return { userId: order.userId, name: order.user?.name || 'Customer' };
  const email = emailOf(order.address);
  const account = email ? await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, emailVerified: true } }) : null;
  if (account?.emailVerified) return { userId: account.id, name: account.name };
  return { orderId: order.id, email, name: shortName(plainPersonName(parseAddress(order.address).fullName)) };
}

// The reviews this person already wrote for these products. A guest's earlier orders with the same
// email count too.
async function reviewsBy(reviewer, productIds) {
  if (reviewer.userId) return prisma.review.findMany({ where: { userId: reviewer.userId, productId: { in: productIds } } });
  const found = await prisma.review.findMany({
    where: {
      userId: null,
      productId: { in: productIds },
      OR: [
        { orderId: reviewer.orderId },
        ...(reviewer.email ? [{ order: { address: { contains: reviewer.email, mode: 'insensitive' } } }] : [])
      ]
    },
    include: { order: { select: { address: true } } }
  });
  return found.filter((review) => review.orderId === reviewer.orderId || emailOf(review.order?.address) === reviewer.email);
}

router.get('/order/:orderId', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const order = await linkedOrder(req, res, req.query.key);
    if (!order) return;
    const products = new Map(); // an order can hold two pack sizes of the same spice
    for (const { product, weight } of order.items) {
      if (!product) continue; // no longer in the shop
      if (!products.has(product.id)) products.set(product.id, { id: product.id, name: product.name, image: product.images?.[0] || null, weights: [], review: null });
      products.get(product.id).weights.push(weight);
    }
    const reviewer = await reviewerOf(order);
    for (const { productId, rating, comment } of await reviewsBy(reviewer, [...products.keys()])) {
      products.get(productId).review = { rating, comment };
    }
    res.json({ orderId: order.id, name: reviewer.name, products: [...products.values()] });
  } catch (error) {
    console.error('Review link error:', error);
    res.status(500).json({ error: 'Your order could not be loaded. Please try again in a minute.' });
  }
});

router.post('/order/:orderId', async (req, res) => {
  try {
    const { key, rating, comment } = req.body || {};
    const productId = Number(req.body?.productId);
    const order = await linkedOrder(req, res, key);
    if (!order) return;
    const problem = reviewProblem(rating, comment);
    if (problem) return res.status(400).json({ error: problem });
    if (!order.items.some((item) => item.product?.id === productId)) {
      return res.status(403).json({ error: 'This product is not in your order.' });
    }

    const reviewer = await reviewerOf(order);
    const data = { rating: Number(rating), comment: comment.trim() };
    const [earlier] = await reviewsBy(reviewer, [productId]);
    if (earlier) {
      await prisma.review.update({ where: { id: earlier.id }, data });
    } else if (reviewer.userId) {
      const { userId } = reviewer;
      await prisma.review.upsert({ where: { userId_productId: { userId, productId } }, update: data, create: { ...data, userId, productId } });
    } else {
      const { orderId, name } = reviewer;
      await prisma.review.upsert({ where: { orderId_productId: { orderId, productId } }, update: data, create: { ...data, orderId, productId, guestName: name } });
    }
    invalidateProducts([productId]); // so the product page shows it straight away
    res.json({ review: data });
  } catch (error) {
    console.error('Review link save error:', error);
    res.status(500).json({ error: 'Your review could not be saved. Please try again in a minute.' });
  }
});

// ==========================================
// ALL REVIEWS WITH A SUMMARY (GET /api/reviews)
// ==========================================
router.get('/', async (req, res) => {
  try {
    // Product reviews only: the farmer pages are gone, so farmer reviews are kept but not shown
    const where = { productId: { not: null } };
    const [reviews, stats, groups] = await Promise.all([
      prisma.review.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true,
          rating: true,
          comment: true,
          createdAt: true,
          guestName: true,
          user: { select: { name: true } },
          product: { select: { id: true, name: true, slug: true, images: true, isArchived: true } },
          farmer: { select: { id: true, name: true, image: true } }
        }
      }),
      prisma.review.aggregate({ where, _avg: { rating: true }, _count: { _all: true } }),
      prisma.review.groupBy({ by: ['rating'], where, _count: { _all: true } })
    ]);

    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const g of groups) distribution[g.rating] = g._count._all;

    res.json({
      summary: {
        count: stats._count._all,
        average: stats._avg.rating ? parseFloat(stats._avg.rating.toFixed(1)) : 0,
        distribution
      },
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        name: r.guestName || shortName(r.user?.name),
        product: r.product
          ? { id: r.product.id, name: r.product.name, slug: r.product.isArchived ? null : r.product.slug, image: r.product.images?.[0] || null }
          : null,
        farmer: r.farmer ? { id: r.farmer.id, name: r.farmer.name, image: r.farmer.image } : null
      }))
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

async function requireAdmin(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { role: true } });
  if (!user || user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Access denied: Admins only' });
    return false;
  }
  return true;
}

// ==========================================
// ADMIN: EVERY REVIEW WITH THE CUSTOMER'S DETAILS (GET /api/reviews/admin)
// ==========================================
router.get('/admin', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const reviews = await prisma.review.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        updatedAt: true,
        guestName: true,
        order: { select: { id: true, address: true } }, // guests' reviews only
        user: { select: { id: true, name: true, email: true } },
        product: { select: { id: true, name: true, slug: true, images: true } },
        farmer: { select: { id: true, name: true } }
      }
    });
    res.json(
      reviews.map(({ guestName, order, ...r }) => ({
        ...r,
        // A guest: the name and email they ordered with
        user: r.user || (guestName ? { id: null, name: parseAddress(order?.address).fullName || guestName, email: emailOf(order?.address) || null } : null),
        guestOrderId: r.user ? null : order?.id || null,
        product: r.product ? { id: r.product.id, name: r.product.name, slug: r.product.slug, image: r.product.images?.[0] || null } : null
      }))
    );
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// ==========================================
// ADMIN: DELETE SEVERAL REVIEWS (POST /api/reviews/admin/bulk-delete { ids })
// ==========================================
router.post('/admin/bulk-delete', verifyToken, async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(Number))] : [];
    if (ids.length === 0 || ids.length > 200 || !ids.every((id) => Number.isInteger(id) && id > 0)) {
      return res.status(400).json({ error: 'Send between 1 and 200 review IDs' });
    }
    const { count } = await prisma.review.deleteMany({ where: { id: { in: ids } } });
    res.json({ deleted: count });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete reviews' });
  }
});

// ==========================================
// GET REVIEWS FOR A PRODUCT (GET /api/reviews/product/:productId)
// ==========================================
router.get('/product/:productId', async (req, res) => {
  try {
    const { productId } = req.params;
    const reviews = await prisma.review.findMany({
      where: { productId: parseInt(productId, 10) },
      orderBy: { createdAt: 'desc' },
      omit: { orderId: true }, // private
      include: {
        user: {
          select: { name: true }
        }
      }
    });
    res.json(reviews);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// ==========================================
// GET REVIEWS FOR A FARMER (GET /api/reviews/farmer/:farmerId)
// ==========================================
router.get('/farmer/:farmerId', async (req, res) => {
  try {
    const { farmerId } = req.params;
    const reviews = await prisma.review.findMany({
      where: { farmerId: parseInt(farmerId, 10) },
      orderBy: { createdAt: 'desc' },
      omit: { orderId: true }, // private
      include: {
        user: {
          select: { name: true }
        }
      }
    });
    res.json(reviews);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// ==========================================
// DELETE A REVIEW (DELETE /api/reviews/:id)
// ==========================================
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    // Fetch user details from database to check email for admin check
    const requestingUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!requestingUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const isAdmin = requestingUser.role === 'ADMIN';

    const reviewId = parseInt(id, 10);
    const review = await prisma.review.findUnique({
      where: { id: reviewId }
    });

    if (!review) {
      return res.status(404).json({ error: 'Review not found' });
    }

    // Owner or admin is allowed to delete
    if (review.userId !== userId && !isAdmin) {
      return res.status(403).json({ error: 'Unauthorized to delete this review' });
    }

    await prisma.review.delete({
      where: { id: reviewId }
    });

    res.json({ message: 'Review deleted successfully' });
  } catch (error) {
    console.error('Error deleting review:', error);
    res.status(500).json({ error: 'Failed to delete review' });
  }
});

export default router;
