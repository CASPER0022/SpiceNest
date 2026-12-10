// Shop groups that cover several product categories: the home page's "Others" card links to
// /shop?category=Others, and the shop then lists every product in these categories
export const CATEGORY_GROUPS = {
  Others: ['Beverages', 'Sweeteners'],
};

// Categories a shop filter value stands for ('Others' -> its group, 'Whole Spices' -> itself)
export const categoriesFor = (value) => CATEGORY_GROUPS[value] || [value];
