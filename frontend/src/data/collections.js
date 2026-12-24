import { isBox } from '../utils/packs.js';

// Shop groups that cover several product categories: links to
// /shop?category=Others make the shop list every product in these categories
export const CATEGORY_GROUPS = {
  Others: ['Beverages', 'Sweeteners'],
};

// Categories a shop filter value stands for ('Others' -> its group, 'Whole Spices' -> itself)
export const categoriesFor = (value) => CATEGORY_GROUPS[value] || [value];

// The category a product is listed under in the shop: its own, but the Spice Boxes (saved as whole spices) get theirs
export const shopCategory = (product) => (isBox(product) ? 'Spice Boxes' : product.category);
