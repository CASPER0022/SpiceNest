import { useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import ProductToastIcon from './ProductToastIcon';
import { thumbSrc, onThumbError } from '../utils/images';
import { rupees } from '../utils/money';
import { PRODUCT_FACTS, localNames } from '../data/productFacts';
import { shopCategory } from '../data/collections';
import { packsFor, packPrice, isComingSoon } from '../utils/packs';

export default function ProductCard({ product }) {
  const { addToCart } = useCart();
  const sizeLabel = PRODUCT_FACTS[product.slug]?.sizeLabel;
  const [showWeightOverlay, setShowWeightOverlay] = useState(false);
  const WEIGHT_OPTIONS = packsFor(product); // this product's pack sizes (utils/packs.js)
  const [selectedWeightLabel, setSelectedWeightLabel] = useState(WEIGHT_OPTIONS[0].label);
  // Starting price: the smallest pack in stock ("₹80 / 100g"), with "from" when more sizes can be bought
  const packsInStock = WEIGHT_OPTIONS.filter((o) => product.stock === undefined || o.kg <= product.stock);
  const isOutOfStock = packsInStock.length === 0; // not even the smallest pack is left
  const comingSoon = isComingSoon(product); // sold out: shown as coming soon (utils/packs.js)
  const startPack = packsInStock[0] || WEIGHT_OPTIONS[0];
  const startPrice = packPrice(product, startPack);
  const hasMorePacks = packsInStock.length > 1;
  // Biggest saving among the packs that can be bought (bigger packs cost less per gram)
  const bestDiscount = Math.max(0, ...packsInStock.map((o) => o.discountPercent));

  const handleOpenOverlay = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock) return;
    setShowWeightOverlay(true);
  };

  const handleConfirmAddToCart = (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    const option = WEIGHT_OPTIONS.find(o => o.label === selectedWeightLabel);
    const finalPrice = packPrice(product, option);
    
    addToCart(product, selectedWeightLabel, finalPrice);
    toast.success(`${product.name} (${selectedWeightLabel}) added to cart!`, {
      icon: <ProductToastIcon product={product} />,
      style: {
        borderRadius: '10px',
        background: '#333',
        color: '#fff',
      },
    });
    setShowWeightOverlay(false);
  };

  return (
    <Link to={`/product/${product.slug || product.id}`} className={`bg-white rounded-xl shadow-md overflow-hidden hover:shadow-xl transition-all duration-300 group flex flex-col h-full cursor-pointer relative ${isOutOfStock ? 'opacity-85' : ''}`}>
      
      {/* Dynamic Weight Selection Overlay (Fills the entire card!) */}
      {showWeightOverlay && (
        <div 
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); }} 
          className="absolute inset-0 bg-white/95 backdrop-blur-sm z-20 flex flex-col justify-between p-6 transition-all duration-300 animate-fadeIn"
        >
          {/* Top Close Button */}
          <div className="flex justify-end">
            <button 
              onClick={(e) => { 
                e.preventDefault(); 
                e.stopPropagation(); 
                setShowWeightOverlay(false); 
              }} 
              className="text-[11px] font-black text-gray-500 hover:text-gray-900 transition-colors uppercase tracking-wider flex items-center gap-1 select-none cursor-pointer"
            >
              ✕ Close
            </button>
          </div>

          {/* Selection Form */}
          <div className="flex flex-col items-center justify-center flex-grow py-3">
            <span className="text-xs font-bold text-gray-600 mb-2">Select Weight:</span>
            <select
              value={selectedWeightLabel}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onChange={(e) => {
                setSelectedWeightLabel(e.target.value);
              }}
              className="bg-white border border-gray-250 rounded-xl px-4 py-2 text-sm font-bold text-gray-800 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 w-40 shadow-sm cursor-pointer"
            >
              {WEIGHT_OPTIONS.map(opt => {
                const isOptionDisabled = product.stock !== undefined && opt.kg > product.stock;
                return (
                  <option key={opt.label} value={opt.label} disabled={isOptionDisabled}>
                    {opt.label} {isOptionDisabled ? '(Out of stock)' : opt.discountPercent > 0 ? `(${opt.discountPercent}% off)` : ''}
                  </option>
                );
              })}
            </select>
            <span className="text-xs font-black text-emerald-600 mt-3 flex items-center gap-1">
              ✓ In stock
            </span>
          </div>

          {/* Confirm Add Button */}
          <button
            onClick={handleConfirmAddToCart}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider py-3 rounded-xl transition-all shadow-md active:scale-98 select-none cursor-pointer"
          >
            Add to Cart
          </button>
        </div>
      )}

      {/* Product Image Area */}
      <div className="relative h-64 wide:h-auto wide:aspect-square overflow-hidden bg-stone-50 shrink-0">
        <img 
          src={thumbSrc(product.images && product.images[0]) || '/images/placeholder.jpg'} 
          onError={onThumbError(product.images && product.images[0])}
          alt={product.name}
          loading="lazy"
          decoding="async"
          className={`w-full h-full object-cover md:object-contain group-hover:scale-105 transition-transform duration-300 ${isOutOfStock && !comingSoon ? 'filter grayscale brightness-75' : ''}`} 
        />
        <div className="absolute top-2 left-2 flex flex-col items-start gap-1.5">
          {!isOutOfStock && bestDiscount > 0 && (
            <span className="px-2 py-1 rounded-full bg-amber-400 text-amber-950 text-[11px] font-black shadow-md">
              Up to {bestDiscount}% OFF
            </span>
          )}
          {sizeLabel && (
            <span className="md:hidden px-2 py-1 rounded-full bg-[#183a2b] text-[#f7f0de] text-[11px] font-black shadow-md">
              {sizeLabel}
            </span>
          )}
        </div>
        {comingSoon ? (
          <div className="absolute inset-0 bg-black/15 flex items-end justify-center pb-4 z-10">
            <span className="bg-amber-400 text-amber-950 text-[11px] font-black tracking-widest px-4 py-2 rounded-xl shadow-lg uppercase">
              Coming Soon
            </span>
          </div>
        ) : isOutOfStock && (
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[1.5px] flex items-center justify-center z-10">
            <span className="bg-rose-600 text-white text-[10px] font-black tracking-widest px-4 py-2 rounded-xl shadow-lg uppercase border border-rose-500 transform scale-100">
              Out of Stock
            </span>
          </div>
        )}
      </div>

      {/* Product Details Area */}
      <div className="p-5 flex flex-col flex-grow">
        <div className="text-xs text-emerald-600 font-semibold uppercase tracking-wider mb-1">{shopCategory(product)}</div>
        <h3 className="text-lg font-bold text-gray-900 mb-2">
          {product.name}
          {localNames(product) && <span className="font-medium text-gray-500"> ({localNames(product)})</span>}
        </h3>
        <p className="text-gray-600 text-sm mb-4 hidden md:line-clamp-2">{product.description}</p>
        <div className="flex items-center justify-between mt-auto">
          {/* Phones: "from" on its own line so "₹400 / 100g" fits the narrow card; computers: one line */}
          <span className="flex min-w-0 flex-col md:flex-row md:items-baseline md:gap-x-1">
            {hasMorePacks && <span className="text-[11px] md:text-xs font-medium text-gray-500 leading-tight">from</span>}
            <span className="flex items-baseline gap-x-1 whitespace-nowrap">
              <span className="text-lg md:text-xl font-bold text-gray-900">{rupees(startPrice)}</span>
              <span className="text-xs font-medium text-gray-400">/ {startPack.label}</span>
            </span>
          </span>
          <button 
            disabled={isOutOfStock}
            onClick={handleOpenOverlay}
            className={`rounded-full p-2 transition-colors duration-200 flex-shrink-0 relative z-10 ${
              isOutOfStock 
                ? 'bg-gray-100 text-gray-400 cursor-not-allowed' 
                : 'bg-emerald-100 hover:bg-emerald-600 text-emerald-700 hover:text-white'
            }`}
            title={comingSoon ? 'Coming soon' : isOutOfStock ? 'Out of Stock' : 'Add to Cart'}
          >
            <ShoppingCart size={20} />
          </button>
        </div>
      </div>
    </Link>
  );
}
