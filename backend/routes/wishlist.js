import express from 'express';
import prisma from '../db.js';
import { verifyToken } from './auth.js';
import { isShown } from '../utils/pricing.js';
import { withBoxStock } from '../utils/spiceBox.js';

// Wishlist rows with each product as it can be bought (the SpiceBox stock depends on its spices)
const withStockForSale = async (items) => {
  const products = await withBoxStock(prisma, items.map((item) => item.product));
  return items.map((item, i) => ({ ...item, product: products[i] }));
};

const router = express.Router();

// ==========================================
// FETCH USER'S WISHLIST (GET /api/wishlist)
// ==========================================
router.get('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;

    const items = await withStockForSale(await prisma.wishlistItem.findMany({
      where: { userId },
      include: { product: true }
    }));

    // Map database structures to matching frontend product structures. Archived and sold-out
    // products stay saved but are not shown (they come back when restocked).
    const formattedItems = items.filter(item => !item.product.isArchived && isShown(item.product)).map(item => ({
      id: item.product.id,
      slug: item.product.slug, // its pack sizes depend on it (honey jar, SpiceBox)
      name: item.product.name,
      price: item.product.price,
      images: item.product.images,
      category: item.product.category,
      description: item.product.description,
      stock: item.product.stock
    }));

    res.json(formattedItems);
  } catch (error) {
    console.error('Fetch wishlist error:', error);
    res.status(500).json({ error: 'Failed to retrieve your wishlist.' });
  }
});

// ==========================================
// ADD ITEM TO WISHLIST (POST /api/wishlist)
// ==========================================
router.post('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { productId } = req.body;

    if (!productId) {
      return res.status(400).json({ error: 'Product ID is required.' });
    }

    const parsedProductId = Number(productId);
    if (!Number.isInteger(parsedProductId) || parsedProductId <= 0) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }

    // Verify product exists and is still for sale
    const product = await prisma.product.findUnique({
      where: { id: parsedProductId }
    });
    if (!product || product.isArchived) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    // Upsert or create unique wishlist item
    await prisma.wishlistItem.upsert({
      where: {
        userId_productId: {
          userId,
          productId: parsedProductId
        }
      },
      update: {}, // No updates needed if already exists
      create: {
        userId,
        productId: parsedProductId
      }
    });

    res.json({ success: true, message: 'Item added to wishlist.' });
  } catch (error) {
    console.error('Save wishlist item error:', error);
    res.status(500).json({ error: 'Failed to add item to wishlist.' });
  }
});

// ==========================================
// MERGE GUEST WISHLIST ON LOGIN (POST /api/wishlist/sync)
// ==========================================
router.post('/sync', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { items } = req.body;

    if (Array.isArray(items) && items.length > 0) {
      const requestedIds = [...new Set(items.slice(0, 100).map((item) => Number(item?.id)))]
        .filter((id) => Number.isInteger(id) && id > 0);

      // One query to find which products exist (orphan / archived guest items are skipped),
      // one insert for all of them (items already in the wishlist are left as they are)
      const products = await prisma.product.findMany({
        where: { id: { in: requestedIds }, isArchived: false },
        select: { id: true }
      });
      if (products.length > 0) {
        await prisma.wishlistItem.createMany({
          data: products.map((p) => ({ userId, productId: p.id })),
          skipDuplicates: true
        });
      }
    }

    // Retrieve full, freshly merged user wishlist list
    const dbItems = await withStockForSale(await prisma.wishlistItem.findMany({
      where: { userId },
      include: { product: true }
    }));

    const formattedItems = dbItems.filter(item => !item.product.isArchived && isShown(item.product)).map(item => ({
      id: item.product.id,
      slug: item.product.slug, // its pack sizes depend on it (honey jar, SpiceBox)
      name: item.product.name,
      price: item.product.price,
      images: item.product.images,
      category: item.product.category,
      description: item.product.description,
      stock: item.product.stock
    }));

    res.json(formattedItems);
  } catch (error) {
    console.error('Merge guest wishlist error:', error);
    res.status(500).json({ error: 'Failed to synchronize guest wishlist.' });
  }
});

// ==========================================
// REMOVE WISHLIST ITEM (DELETE /api/wishlist/:productId)
// ==========================================
router.delete('/:productId', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const productId = parseInt(req.params.productId, 10);

    if (isNaN(productId)) {
      return res.status(400).json({ error: 'Invalid product ID.' });
    }

    await prisma.wishlistItem.deleteMany({
      where: {
        userId,
        productId
      }
    });

    res.json({ success: true, message: 'Item removed from database wishlist.' });
  } catch (error) {
    console.error('Delete wishlist item error:', error);
    res.status(500).json({ error: 'Failed to delete wishlist item.' });
  }
});

// ==========================================
// CLEAR USER WISHLIST (DELETE /api/wishlist)
// ==========================================
router.delete('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;

    await prisma.wishlistItem.deleteMany({
      where: { userId }
    });

    res.json({ success: true, message: 'Database wishlist cleared.' });
  } catch (error) {
    console.error('Clear wishlist error:', error);
    res.status(500).json({ error: 'Failed to clear database wishlist.' });
  }
});

export default router;
