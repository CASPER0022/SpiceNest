// "You may also like" on the product page: up to `limit` other products. Products in stock come
// first; among those, the same farmer ranks above the same category, then the shop's usual order.
// Used by the product page and by the build's ready-made pages (scripts/prerender.js).

const inStock = (product) => product.stock === undefined || product.stock >= 0.1;

export function relatedProducts(current, products, limit = 4) {
  if (!current || !Array.isArray(products)) return [];
  const farmerId = current.farmer?.id ?? current.farmerId;
  const closeness = (p) =>
    (farmerId != null && (p.farmer?.id ?? p.farmerId) === farmerId ? 2 : 0) + (current.category && p.category === current.category ? 1 : 0);
  return products
    .map((product, order) => ({ product, order }))
    .filter(({ product }) => product.id !== current.id && !product.isArchived)
    .sort((a, b) => Number(inStock(b.product)) - Number(inStock(a.product)) || closeness(b.product) - closeness(a.product) || a.order - b.order)
    .slice(0, limit)
    .map(({ product }) => product);
}
