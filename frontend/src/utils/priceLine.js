import { packsFor, packPrice, packName, isBox, isComingSoon } from './packs';

// "From ₹80 / 100g", "From ₹680": the cheapest smallest pack among the products that match, from the
// live product list (so it follows price changes), or "Coming soon" while all of them are sold out.
// Empty until the list has loaded, so no made-up price is shown.
export function priceLine(products, matches) {
  const found = products.filter((product) => matches(product) && Number(product.price) > 0);
  if (found.length === 0) return '';
  if (found.every(isComingSoon)) return 'Coming soon';
  const { product, pack, price } = found
    .map((product) => ({ product, pack: packsFor(product)[0], price: Math.round(packPrice(product, packsFor(product)[0])) }))
    .sort((a, b) => a.price - b.price)[0];
  const size = pack.netWeight ? packName(pack) : pack.label;
  return `From ₹${price.toLocaleString('en-IN')}${isBox(product) ? '' : ` / ${size}`}`;
}
