import { ShoppingCart } from 'lucide-react';
import { thumbSrc, onThumbError } from '../utils/images';

// Small round photo of the product for "added to cart" toasts (falls back to a cart icon)
export default function ProductToastIcon({ product }) {
  const src = product?.images?.[0] || product?.image;
  if (!src) return <ShoppingCart aria-hidden="true" className="w-5 h-5 shrink-0" />;
  return (
    <img
      src={thumbSrc(src)}
      onError={onThumbError(src)}
      alt=""
      aria-hidden="true"
      className="w-7 h-7 rounded-full object-cover border border-white/30 shrink-0"
    />
  );
}
