import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Play, ShoppingCart, Star, Heart, Share2, Truck, ShieldCheck, Leaf, Plus, Minus, Info, Languages, MapPin, CalendarDays, Archive } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useViewed } from '../context/ViewedContext';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import toast from 'react-hot-toast';
import ProductToastIcon from '../components/ProductToastIcon';
import { trackViewItem } from '../utils/analytics';
import usePageMeta, { shortDescription } from '../utils/usePageMeta';
import { thumbSrc, onThumbError } from '../utils/images';
import DeliveryCheck from '../components/DeliveryCheck';
import SiteImg from '../components/SiteImg';
import { productJsonLd, breadcrumbJsonLd, useJsonLd } from '../utils/structuredData';
import { postsForProduct } from '../data/blogPosts';
import { PRODUCT_FACTS, localNames } from '../data/productFacts';
import ProductCard from '../components/ProductCard';
import { relatedProducts } from '../utils/relatedProducts';

// The story renderer brings the markdown library, so it loads on its own after the page
const ProductStory = lazy(() => import('../components/ProductStory'));
// The honey story section, only on the small bee honey page (loaded on its own so other pages don't carry it)
const SmallBeeHoney = lazy(() => import('../components/honey/SmallBeeHoney'));
const HONEY_SLUG = 'small-bee-honey';
import { rupees } from '../utils/money';
import { stockAmountText } from '../utils/stockAmount';
import { packsFor, packPrice, packName, isComingSoon, comingSoonNote } from '../utils/packs';

// Height of the phone buy bar, in px (the WhatsApp button moves up by this much while it shows)
const BUY_BAR_HEIGHT = 64;

// Delivery, quality and FSSAI promises: one compact row of three under the description
const TRUST_BADGES = [
  { icon: Truck, title: 'All India delivery', text: 'Shipped with Delhivery' },
  { icon: ShieldCheck, title: 'Quality guarantee', text: '100% farm fresh' },
  { icon: Leaf, title: 'FSSAI registered', text: 'Licensed food seller' }
];

// Local names, origin, harvest season and storage (data/productFacts.js): a full-width section under
// the product details (side by side on computers, stacked on phones), so the details column stays short
function SpiceFacts({ facts }) {
  const rows = [
    {
      icon: Languages,
      label: 'Also called',
      value: facts.names.map((n) => (
        <span key={n.language} className="block">
          <strong className="font-bold text-gray-900">{n.name}</strong>{' '}
          <span lang={n.language === 'Hindi' ? 'hi' : 'ml'}>{n.script}</span>{' '}
          <span className="text-gray-400">({n.language})</span>
        </span>
      ))
    },
    { icon: MapPin, label: 'Origin', value: facts.origin },
    { icon: CalendarDays, label: 'Harvest season', value: facts.harvest },
    { icon: Archive, label: 'Storage', value: facts.storage }
  ];
  return (
    <section className="mt-10 md:mt-12 border-t border-gray-200 pt-8" aria-labelledby="good-to-know-heading">
      <h2 id="good-to-know-heading" className="text-2xl font-black text-gray-900 mb-6 tracking-tight">Good to know</h2>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        {rows.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex gap-3 rounded-2xl border border-gray-100 bg-white p-4 lg:flex-col lg:p-5">
            <Icon size={20} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-[11px] font-extrabold uppercase tracking-wider text-gray-400">{label}</dt>
              <dd className="mt-1 text-sm text-gray-700 leading-relaxed">{value}</dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

// sourced: products without a farmer make no "farm fresh" claim
function TrustBadges({ sourced = false }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {TRUST_BADGES.map(({ icon: Icon, title, text }) => ({ icon: Icon, title, text: sourced && text === '100% farm fresh' ? 'Checked before packing' : text })).map(({ icon: Icon, title, text }) => (
        <div key={title} className="flex flex-col items-center text-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 py-3 rounded-2xl bg-emerald-50/60 border border-emerald-100/70">
          <Icon size={20} className="text-emerald-600" />
          <span className="text-[11px] sm:text-xs font-bold text-gray-800 leading-tight">{title}</span>
          <span className="text-[10px] sm:text-[11px] text-gray-500 leading-tight whitespace-nowrap">{text}</span>
        </div>
      ))}
    </div>
  );
}

export default function ProductDetails() {
  const { slug } = useParams();
  // Shopping feed links (Google / Facebook) open a specific weight, e.g. ?weight=250g
  const [searchParams] = useSearchParams();
  const requestedWeight = searchParams.get('weight');
  const loadedProductRef = useRef(null);
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { addToViewed } = useViewed();
  const { user } = useAuth();
  
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedWeight, setSelectedWeight] = useState(() => packsFor(null)[0]);
  const [quantity, setQuantity] = useState(1);
  const [activeImage, setActiveImage] = useState(null);
  // The gallery: the product's photos, plus its video (data/productFacts.js) at its place among them
  const productVideo = PRODUCT_FACTS[product?.slug]?.video;
  const gallery = useMemo(() => {
    const images = product?.images || [];
    if (!productVideo) return images;
    const at = Math.max(0, Math.min(productVideo.position - 1, images.length));
    return [...images.slice(0, at), productVideo.src, ...images.slice(at)];
  }, [product, productVideo]);
  const isVideo = (src) => Boolean(productVideo) && src === productVideo.src;
  const videoRef = useRef(null);
  // Swipe left / right on the main photo to move through the photos (phones)
  const swipeStart = useRef(null);
  const showPhoto = (step) => {
    const images = gallery;
    if (images.length < 2) return;
    const current = Math.max(0, images.indexOf(activeImage || images[0]));
    setActiveImage(images[(current + step + images.length) % images.length]);
  };
  const onPhotoTouchStart = (e) => {
    const t = e.touches[0];
    swipeStart.current = { x: t.clientX, y: t.clientY };
  };
  const onPhotoTouchEnd = (e) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // A clear sideways swipe only, so scrolling the page up and down still works
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) showPhoto(dx < 0 ? 1 : -1);
  };
  const { toggleWishlist, isInWishlist } = useWishlist();
  const productWishlisted = product ? isInWishlist(product.id) : false;

  const handleToggleWishlist = () => {
    if (product) {
      toggleWishlist(product);
    }
  };

  const [newRating, setNewRating] = useState(5);

  const handleShare = async () => {
    if (!product) return;
    const shareData = {
      title: product.name,
      text: `Check out ${product.name} on Idukki Origins - direct from Western Ghats farms!`,
      url: window.location.href
    };

    if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
      try {
        await navigator.share(shareData);
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.error('Error sharing:', err);
        }
      }
    } else {
      try {
        await navigator.clipboard.writeText(window.location.href);
        toast.success('Product link copied to clipboard! 📋', {
          style: {
            borderRadius: '10px',
            background: '#333',
            color: '#fff',
          }
        });
      } catch (err) {
        console.error('Failed to copy link:', err);
        toast.error('Could not copy link to clipboard.');
      }
    }
  };
  const [newComment, setNewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const existingReview = useMemo(() => {
    if (!product || !product.reviews || !user) return null;
    return product.reviews.find(r => r.userId === user.id);
  }, [product, user]);

  useEffect(() => {
    if (existingReview) {
      setNewRating(existingReview.rating);
      setNewComment(existingReview.comment);
    } else {
      setNewRating(5);
      setNewComment('');
    }
  }, [existingReview]);

  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  useEffect(() => {
    // Already showing this product (we just redirected an old /product/1 link to its slug URL)
    if (loadedProductRef.current?.slug === slug) return;
    // Admins send their login, so they can preview a hidden or sold-out product (e.g. a new one
    // before it goes on sale); everyone else asks without it, as the page's preload does
    // (read from storage: the logged-in user is only loaded into the app a moment after the page opens)
    let token = null;
    try { token = JSON.parse(localStorage.getItem('user'))?.role === 'ADMIN' ? localStorage.getItem('token') : null; } catch { /* no saved login */ }
    fetch(`${API_URL}/api/products/${slug}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
      .then((res) => {
        if (!res.ok) throw new Error(res.status === 404 ? 'Product not found' : 'Could not load this product. Please try again.');
        return res.json();
      })
      .then((data) => {
        loadedProductRef.current = data;
        setProduct(data);
        // Old /product/1 links move to the SEO-friendly URL, e.g. /product/black-pepper
        if (data.slug && data.slug !== slug) {
          navigate(`/product/${data.slug}${window.location.search}`, { replace: true });
        }
        if (data.images && data.images.length > 0) {
          setActiveImage(data.images[0]);
        }
        addToViewed(data);
        trackViewItem(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [slug, API_URL, navigate]);

  // All products, for "You may also like" (the server caches this list, and the shop loads it too)
  const [allProducts, setAllProducts] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/products`)
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => { if (!cancelled && Array.isArray(list)) setAllProducts(list); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [API_URL]);
  const alsoLike = useMemo(() => relatedProducts(product, allProducts), [product, allProducts]);

  // Product name in the browser tab and search results, with its description. Until the product
  // has loaded, the name comes from the URL (/product/black-pepper -> "Black Pepper"): a generic
  // "Shop" title here made Google list a product page as "Shop" when it crawled it mid-load.
  const nameFromUrl = slug && !/^\d+$/.test(slug)
    ? slug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
    : 'Whole Spices';
  const productMissing = error === 'Product not found';
  usePageMeta(
    productMissing ? 'Product not found' : `Buy ${product?.name || nameFromUrl} Online – ${product && !product.farmer ? "Packed in Idukki" : "Farm-Direct from Idukki"}`,
    product?.description ? shortDescription(product.description) : undefined,
    // Shared links show the product photo; an unknown product is kept out of search results
    { image: product?.images?.[0], type: 'product', noindex: productMissing }
  );
  // Price range, stock and ratings for Google (Product structured data)
  useJsonLd('product-jsonld', productJsonLd(product));
  // Home › Shop › Black Pepper in Google results
  useJsonLd('breadcrumb-jsonld', product?.slug && breadcrumbJsonLd([['Shop', '/shop'], [product.name, `/product/${product.slug}`]]));

  useEffect(() => {
    if (product && product.stock !== undefined) {
      // The weight asked for in the link if it is in stock, otherwise the first option that fits
      const WEIGHT_OPTIONS = packsFor(product); // this product's pack sizes (utils/packs.js)
      const requested = WEIGHT_OPTIONS.find(opt => opt.label === requestedWeight && opt.kg <= product.stock);
      const firstAvailable = requested || WEIGHT_OPTIONS.find(opt => opt.kg <= product.stock);
      if (firstAvailable) {
        setSelectedWeight(firstAvailable);
      } else {
        setSelectedWeight(WEIGHT_OPTIONS[0]);
      }
    }
  }, [product, requestedWeight]);

  useEffect(() => {
    if (product && product.stock !== undefined && selectedWeight) {
      const maxQty = Math.floor((product.stock + 1e-9) / selectedWeight.kg);
      if (quantity > maxQty) {
        setQuantity(Math.max(1, maxQty));
      }
    }
  }, [selectedWeight, product]);

  // This product's pack sizes (utils/packs.js); one fixed size (e.g. 350 g net weight) is shown as a label, not a choice
  const WEIGHT_OPTIONS = packsFor(product);
  const singlePack = WEIGHT_OPTIONS.length === 1;
  const boxContents = PRODUCT_FACTS[product?.slug]?.contents; // a box of several spices

  // Packs of the chosen size the stock allows (no limit while the stock isn't known)
  const maxQuantity = product && product.stock !== undefined && selectedWeight
    ? Math.floor((product.stock + 1e-9) / selectedWeight.kg)
    : Infinity;

  const originalPrice = useMemo(() => {
    if (!product) return 0;
    return product.price * selectedWeight.multiplier;
  }, [product, selectedWeight]);

  const currentPrice = useMemo(() => {
    if (!product) return 0;
    return originalPrice * (1 - selectedWeight.discountPercent / 100);
  }, [originalPrice, selectedWeight]);

  // Phones: a bar fixed above the bottom menu with the weight, price and Add to Cart. The page's own
  // buttons sit below a screen of photos, so the bar shows whenever they are off screen.
  const buyBoxRef = useRef(null);
  const [showBuyBar, setShowBuyBar] = useState(false);
  useEffect(() => {
    const box = buyBoxRef.current;
    if (!box) return undefined;
    const observer = new IntersectionObserver(([entry]) => setShowBuyBar(!entry.isIntersecting));
    observer.observe(box);
    return () => observer.disconnect();
  }, [product, loading]);
  // Lifts the floating WhatsApp button (App.jsx) above the bar while it shows
  useEffect(() => {
    document.documentElement.style.setProperty('--buy-bar-height', showBuyBar ? `${BUY_BAR_HEIGHT}px` : '0px');
    return () => document.documentElement.style.removeProperty('--buy-bar-height');
  }, [showBuyBar]);

  const handleAddToCart = () => {
    // Never more than the stock left, counting what is already in the cart (it explains if not all fit)
    const added = addToCart(product, selectedWeight.label, currentPrice, quantity);
    if (added < quantity) return;

    toast.success(`${quantity}x ${product.name} (${selectedWeight.label}) added to cart!`, {
      icon: <ProductToastIcon product={product} />,
      style: {
        borderRadius: '10px',
        background: '#333',
        color: '#fff',
      },
    });
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!newComment.trim()) {
      toast.error('Please enter a comment.');
      return;
    }
    
    setSubmittingReview(true);
    const token = localStorage.getItem('token');
    
    try {
      const res = await fetch(`${API_URL}/api/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          rating: newRating,
          comment: newComment,
          productId: product.id
        })
      });
      
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit review');
      }
      
      toast.success('Thank you! Your review has been saved.');
      setNewComment('');
      
      // Reload product details to update reviews and calculated rating
      const updatedRes = await fetch(`${API_URL}/api/products/${product.id}`);
      if (updatedRes.ok) {
        const updatedProduct = await updatedRes.json();
        setProduct(updatedProduct);
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmittingReview(false);
    }
  };

  const isAdmin = useMemo(() => {
    return user?.role === 'ADMIN';
  }, [user]);

  const handleDeleteReview = async (reviewId) => {
    if (!window.confirm('Are you sure you want to delete this review?')) return;
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(`${API_URL}/api/reviews/${reviewId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete review');
      }
      toast.success('Review deleted successfully.');
      
      // Reload product details
      const updatedRes = await fetch(`${API_URL}/api/products/${product.id}`);
      if (updatedRes.ok) {
        const updatedProduct = await updatedRes.json();
        setProduct(updatedProduct);
      }
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleBuyNow = () => {
    handleAddToCart();
    navigate('/cart');
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-600"></div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-20 text-center">
        <h2 className="text-2xl font-bold text-gray-900 mb-4">Oops!</h2>
        <p className="text-red-500 mb-8">{error || 'Product not found'}</p>
        <Link to="/shop" className="text-emerald-600 font-bold hover:underline">
          ← Back to Shop
        </Link>
      </div>
    );
  }

  const hasReviews = product.reviewsCount > 0 && product.rating > 0;
  // Sold out once not even this product's smallest pack is left
  const isSoldOut = product.stock !== undefined && !WEIGHT_OPTIONS.some((option) => option.kg <= product.stock);
  // Sold out: shown as "Coming soon" with a line from the farm (utils/packs.js)
  const comingSoon = isComingSoon(product);
  const scrollToReviewForm = () => document.getElementById('review-form-section')?.scrollIntoView({ behavior: 'smooth' });

  return (
    // theme-honey (index.css): the honey page in honey colours instead of the site's green
    <div className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10${product.slug === HONEY_SLUG ? ' theme-honey' : ''}`}>
      <Link to="/shop" className="inline-flex items-center text-sm text-gray-600 hover:text-emerald-600 font-medium mb-8 transition-colors">
        <ChevronLeft size={16} className="mr-1" /> Back to Shop
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-12 lg:gap-16">
        
        {/* Left Column: Image (a gap rather than margins, so the thumbnails hidden on phones leave no space).
            The main photo's frame is always square, the shape of the product photos, so each photo
            fills it edge to edge with nothing cut off. */}
        <div className="flex flex-col gap-4">
          <div
            className="aspect-square bg-stone-50 rounded-3xl overflow-hidden shadow-lg border border-gray-100 relative group touch-pan-y"
            onTouchStart={onPhotoTouchStart}
            onTouchEnd={onPhotoTouchEnd}
          >
            {/* Web-sized version (about half the bytes of the original); keyed so switching photos
                starts fresh if one has to fall back to the original */}
            {isVideo(activeImage) ? (
              // The product video: plays on its own, silent and looping; a tap pauses or plays it.
              // Only loaded once chosen, so the page opens as fast as before.
              <video
                ref={videoRef}
                key={productVideo.src}
                src={productVideo.src}
                poster={productVideo.poster}
                autoPlay
                muted
                loop
                playsInline
                preload="auto"
                onClick={() => { const v = videoRef.current; if (v) { if (v.paused) v.play(); else v.pause(); } }}
                aria-label={`${product.name} video`}
                className="w-full h-full object-cover cursor-pointer"
              />
            ) : (
            <SiteImg
              size="web"
              key={activeImage || product.images?.[0]}
              src={activeImage || (product.images && product.images[0]) || '/images/placeholder.jpg'}
              alt={product.name}
              fetchPriority="high"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            )}
            {/* The chosen pack size (and its discount) on the photo, so 100g vs 500g is clear */}
            <div className="absolute top-3 left-3 flex items-center gap-1.5 pointer-events-none" aria-live="polite">
              <span className="px-3 py-1.5 rounded-full bg-white/95 text-gray-900 text-sm font-black shadow-md border border-gray-100">
                {selectedWeight.netWeight ? `Net wt. ${packName(selectedWeight)}` : `${selectedWeight.label} pack`}
              </span>
              {selectedWeight.discountPercent > 0 && (
                <span className="px-2.5 py-1.5 rounded-full bg-amber-400 text-amber-950 text-sm font-black shadow-md">
                  {selectedWeight.discountPercent}% OFF
                </span>
              )}
            </div>
            {/* Previous / next arrows on computers (phones swipe) */}
            {gallery.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => showPhoto(-1)}
                  aria-label="Previous photo"
                  className="hidden md:flex absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow-md border border-gray-100 hover:bg-white hover:text-emerald-700 transition-colors cursor-pointer"
                >
                  <ChevronLeft size={22} />
                </button>
                <button
                  type="button"
                  onClick={() => showPhoto(1)}
                  aria-label="Next photo"
                  className="hidden md:flex absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow-md border border-gray-100 hover:bg-white hover:text-emerald-700 transition-colors cursor-pointer"
                >
                  <ChevronRight size={22} />
                </button>
              </>
            )}
            {/* Dots showing which photo is on screen; tap one to jump to it */}
            {gallery.length > 1 && (
              <div className="absolute bottom-3 inset-x-0 flex justify-center gap-1.5">
                {gallery.map((img, i) => {
                  const active = (activeImage || gallery[0]) === img;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setActiveImage(img)}
                      aria-label={isVideo(img) ? 'Play the video' : `Show photo ${i + 1} of ${gallery.length}`}
                      className={`h-2 rounded-full transition-all cursor-pointer ${active ? 'w-5 bg-emerald-600' : 'w-2 bg-white/80 border border-gray-300'}`}
                    />
                  );
                })}
              </div>
            )}
          </div>
          {/* Thumbnails: a full-width row of square tiles (up to 4 across), so the photos fill the
              column beside the product details. Not on phones, where the photo swipes and its dots
              show which one is on screen. */}
          {gallery.length > 1 && (
          <div className={`hidden md:grid gap-3 ${gallery.length >= 5 ? 'grid-cols-5' : 'grid-cols-4'}`}>{/* at least 4 slots: the same photo size whatever the number of photos */}
            {gallery.map((img, i) => isVideo(img) ? (
              <button
                key={i}
                onClick={() => setActiveImage(img)}
                aria-label="Play the video"
                className={`relative aspect-square rounded-2xl overflow-hidden border-2 ${activeImage === img ? 'border-emerald-500 opacity-100' : 'border-transparent opacity-70'} hover:opacity-100 transition-opacity bg-stone-50 cursor-pointer`}
              >
                <img src={productVideo.poster} alt={`${product.name} video`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="w-9 h-9 rounded-full bg-black/55 flex items-center justify-center"><Play size={16} className="text-white fill-white ml-0.5" /></span>
                </span>
              </button>
            ) : (
              <button 
                key={i} 
                onClick={() => setActiveImage(img)}
                className={`aspect-square rounded-2xl overflow-hidden border-2 ${(activeImage || gallery[0]) === img ? 'border-emerald-500 opacity-100' : 'border-transparent opacity-70'} hover:opacity-100 transition-opacity bg-stone-50 cursor-pointer`}
              >
                 <img 
                   src={thumbSrc(img)} 
                   alt={`${product.name} ${i + 1}`}
                   loading="lazy"
                   decoding="async"
                   className="w-full h-full object-cover"
                   onError={onThumbError(img)}
                 />
              </button>
            ))}
          </div>
          )}

          {/* Computers: the delivery, quality and FSSAI badges sit under the photos, balancing the columns */}
          <div className="hidden lg:block">
            <TrustBadges sourced={!product.farmer} />
          </div>
        </div>

        {/* Right Column: Details */}
        <div className="flex flex-col">
          {/* Tags */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="px-3 py-1 bg-gray-100 text-gray-600 text-[10px] font-bold rounded-full uppercase tracking-wider">
              {product.category}
            </span>
            <span className="px-3 py-1 text-emerald-600 text-[10px] font-bold rounded-full uppercase tracking-wider bg-emerald-50/50">
              {product.farmer ? 'Farm Fresh' : boxContents ? 'Spice Box' : 'Sourced'}
            </span>
            {product.stock !== undefined && (
              comingSoon ? (
                <span className="inline-flex items-center px-3 py-1 bg-amber-100 text-amber-900 text-[10px] font-extrabold rounded-full border border-amber-300 uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-1.5 animate-pulse"></span>
                  Coming Soon
                </span>
              ) : !isSoldOut ? (
                <span className="inline-flex items-center px-3 py-1 bg-emerald-50 text-emerald-700 text-[10px] font-extrabold rounded-full border border-emerald-100 uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5 animate-pulse"></span>
                  In Stock
                </span>
              ) : (
                <span className="inline-flex items-center px-3 py-1 bg-rose-50 text-rose-700 text-[10px] font-extrabold rounded-full border border-rose-100 uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mr-1.5 animate-pulse"></span>
                  Out of Stock
                </span>
              )
            )}
          </div>

          <h1 className="text-3xl md:text-4xl font-extrabold text-gray-900 mb-2 leading-tight">
            {product.name}
            {/* Hindi / Malayalam names, lighter so the English name still leads */}
            {localNames(product.slug) && <span className="font-semibold text-gray-500"> ({localNames(product.slug)})</span>}
          </h1>

          {/* Stars only once someone has reviewed; before that, "0.0" and empty stars would read as a bad rating */}
          <div className="flex items-center space-x-4 mb-6">
            {hasReviews ? (
              <>
                <div className="flex text-amber-400">
                  {[...Array(5)].map((_, i) => {
                    const isFilled = i < Math.round(product.rating);
                    return (
                      <Star key={i} size={18} fill={isFilled ? "currentColor" : "none"} className={isFilled ? "" : "text-gray-300"} />
                    );
                  })}
                </div>
                <span className="text-sm font-bold text-gray-600">
                  {product.rating.toFixed(1)} ({product.reviewsCount} {product.reviewsCount === 1 ? 'review' : 'reviews'})
                </span>
                <span className="text-gray-300">|</span>
                <button
                  onClick={scrollToReviewForm}
                  className="text-xs font-black text-emerald-600 hover:text-emerald-700 hover:underline cursor-pointer transition-all uppercase tracking-wider"
                >
                  {existingReview ? 'Edit Review' : 'Add Review'}
                </button>
              </>
            ) : (
              <button
                onClick={scrollToReviewForm}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:text-emerald-800 hover:underline cursor-pointer"
              >
                <Star size={16} className="text-amber-400" aria-hidden="true" />
                {existingReview ? 'Edit your review' : 'Be the first to review'}
              </button>
            )}
          </div>

          <div className="flex items-end space-x-4 mb-6">
            <span className="text-4xl font-black text-gray-900">{rupees(currentPrice)}</span>
            {selectedWeight.discountPercent > 0 && (
              <>
                <span className="text-lg text-gray-400 line-through font-medium pb-1">{rupees(originalPrice)}</span>
                <span className="px-2 py-1 bg-amber-400 text-amber-950 text-xs font-bold rounded mb-1.5">{selectedWeight.discountPercent}% OFF</span>
              </>
            )}
          </div>

          {/* Weight Selection (a product sold in one size shows that size instead) */}
          {singlePack ? (
            <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-5 py-2.5 text-base font-bold text-amber-900">
              Net weight: {packName(WEIGHT_OPTIONS[0])}
            </p>
          ) : (
          <div className="mb-6">
            <h3 className="text-sm font-bold text-gray-900 mb-2">Select Weight</h3>
            <div className="flex flex-wrap gap-2">
              {WEIGHT_OPTIONS.map((option) => {
                const isOptionDisabled = product.stock !== undefined && option.kg > product.stock;
                return (
                  <button
                    key={option.label}
                    disabled={isOptionDisabled}
                    onClick={() => setSelectedWeight(option)}
                    className={`flex flex-col items-center justify-center w-14 sm:w-16 py-1.5 border rounded-2xl transition-all ${
                      isOptionDisabled
                        ? 'bg-gray-50 border-gray-150 text-gray-300 cursor-not-allowed line-through opacity-50'
                        : selectedWeight.label === option.label 
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800 shadow-sm shadow-emerald-600/5' 
                          : 'border-gray-200 text-gray-600 hover:border-emerald-300'
                    }`}
                  >
                    <span className="font-bold text-sm">{option.label}</span>
                    <span className="text-[10px] opacity-80">{rupees(packPrice(product, option))}</span>
                    {option.discountPercent > 0 && !isOptionDisabled && (
                      <span className="text-[10px] font-bold text-amber-700 leading-tight">{option.discountPercent}% off</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          )}

          {/* Quantity Selection */}
          <div className="mb-6">
            <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider opacity-60">Quantity</h3>
            <div className="flex items-center space-x-4">
              <div className="flex items-center border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm">
                <button 
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="p-3 px-4 text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors border-r border-gray-100"
                >
                  <Minus size={18} strokeWidth={2.5} />
                </button>
                <div className="w-12 text-center font-black text-gray-900 text-lg">
                  {quantity}
                </div>
                <button 
                  onClick={() => setQuantity(Math.min(quantity + 1, maxQuantity))}
                  disabled={quantity >= maxQuantity}
                  aria-label={quantity >= maxQuantity ? 'No more in stock' : 'Add one more'}
                  aria-describedby={quantity >= maxQuantity ? 'stock-limit-note' : undefined}
                  className="p-3 px-4 text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors border-l border-gray-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-gray-500"
                >
                  <Plus size={18} strokeWidth={2.5} />
                </button>
              </div>
            </div>
            {/* Shown once the stock is used up, instead of a pop-up when + is pressed */}
            {quantity >= maxQuantity && maxQuantity >= 1 && (
              <p id="stock-limit-note" className="mt-3 flex items-start gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5" role="status">
                <Info size={16} className="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                <span>
                  Only <strong>{stockAmountText(product.stock, selectedWeight.label)}</strong> of {product.name} {selectedWeight.unit ? 'left.' : 'is left'}
                  {selectedWeight.unit ? '' : maxQuantity === 1 ? `, so 1 pack of ${selectedWeight.label} is the most you can order.` : `, so ${maxQuantity} packs of ${selectedWeight.label} is the most you can order.`}
                </span>
              </p>
            )}
          </div>

          {/* Action Buttons (the phone buy bar shows while these are off screen) */}
          <div ref={buyBoxRef}>
          {comingSoon ? (
            <div className="mb-6 p-4 bg-amber-50 border-2 border-amber-300 text-amber-900 rounded-2xl text-center font-bold text-sm">
              <span className="block text-base font-black">Coming soon</span>
              <span className="mt-1 block font-semibold">{comingSoonNote(product)}</span>
            </div>
          ) : isSoldOut ? (
            <div className="mb-6 p-4 bg-rose-50 border border-rose-150 text-rose-800 rounded-2xl text-center font-bold text-sm flex items-center justify-center space-x-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping"></span>
              <span>{product.farmer ? `Currently Out of Stock. ${product.farmer.name} is preparing the next fresh harvest! 🌿` : 'Currently Out of Stock. We are restocking it soon.'}</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 mb-6">
              <button 
                onClick={handleAddToCart}
                disabled={product.stock !== undefined && (selectedWeight.kg * quantity > product.stock + 1e-9)}
                className="bg-emerald-700 hover:bg-emerald-800 disabled:bg-gray-300 disabled:cursor-not-allowed disabled:shadow-none text-white font-bold py-4 px-4 rounded-xl flex items-center justify-center transition-all shadow-lg shadow-emerald-700/20 active:scale-[0.98]"
              >
                <ShoppingCart size={18} className="mr-2" /> Add to Cart
              </button>
              <button 
                onClick={handleBuyNow}
                disabled={product.stock !== undefined && (selectedWeight.kg * quantity > product.stock + 1e-9)}
                className="bg-white hover:bg-gray-50 disabled:bg-gray-50 disabled:text-gray-300 disabled:cursor-not-allowed text-emerald-700 border border-gray-200 font-bold py-4 px-4 rounded-xl flex items-center justify-center transition-all shadow-sm active:scale-[0.98]"
              >
                <span className="mr-2 text-emerald-500">⚡</span> Buy Now
              </button>
            </div>
          )}
          </div>

          {/* Meta Actions */}
          <div className="grid grid-cols-2 gap-3 mb-8">
              <button 
                onClick={handleToggleWishlist}
                className="flex items-center justify-center py-3 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
              >
                <Heart size={18} className={`mr-2 ${productWishlisted ? 'text-red-500 fill-red-500' : 'text-gray-400'}`} /> 
                {productWishlisted ? 'Wishlisted' : 'Add to Wishlist'}
              </button>
             <button 
               onClick={handleShare}
               className="flex items-center justify-center py-3 border border-gray-200 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
             >
               <Share2 size={18} className="mr-2 text-gray-400" /> Share
             </button>
          </div>

          {/* Estimated delivery date for the customer's PIN code */}
          <DeliveryCheck className="mb-8" />

          {/* What the product is (cocoa beans: raw, not roasted), after the delivery check */}
          {PRODUCT_FACTS[product.slug]?.note && (
            <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
              <Info size={20} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <p className="text-sm leading-relaxed">
                <span className="block text-base font-black">{PRODUCT_FACTS[product.slug].note.title}</span>
                {PRODUCT_FACTS[product.slug].note.text}
              </p>
            </div>
          )}

          <p className="text-gray-600 mb-6 md:mb-8 leading-relaxed">
            {product.description}
          </p>

          {/* Sourced By: under the description, so price and weights come first */}
          {product.farmer && (
            <div className="mb-6 md:mb-8 lg:mb-0 p-5 bg-emerald-50 rounded-2xl border border-emerald-100 flex items-center justify-between transition-all hover:shadow-md">
              <div className="flex items-center space-x-4">
                <SiteImg
                  size="thumb"
                  loading="lazy"
                  src={product.farmer.image || 'https://ui-avatars.com/api/?name=Farmer&background=10b981&color=fff&size=128'}
                  alt={product.farmer.name}
                  className="w-12 h-12 rounded-full object-cover border-2 border-white shadow-sm"
                  onError={(e) => { e.target.src = 'https://ui-avatars.com/api/?name=Farmer&background=10b981&color=fff&size=128' }}
                />
                <div>
                  <p className="text-xs text-emerald-600 font-bold uppercase tracking-wider mb-0.5">from farmer</p>
                  <p className="text-gray-900 font-bold">{product.farmer.name}</p>
                </div>
              </div>
              <Link to={`/farmer/${product.farmer.id}`} className="text-sm bg-white border border-emerald-200 text-emerald-700 font-bold py-2 px-4 rounded-xl hover:bg-emerald-600 hover:text-white transition-colors">
                View Profile
              </Link>
            </div>
          )}
          {boxContents && (
            <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4 mb-6">
              <h2 className="text-xs text-amber-700 font-bold uppercase tracking-wider mb-2">What’s inside</h2>
              <ul className="divide-y divide-amber-100">
                {boxContents.map((spice) => (
                  <li key={spice.slug} className="flex items-center justify-between gap-4 py-2">
                    <span>
                      <Link to={`/product/${spice.slug}`} className="font-bold text-gray-900 hover:underline">{spice.name}</Link>
                      <span className="block text-xs text-gray-600">{spice.from}</span>
                    </span>
                    <span className="font-bold text-gray-900 whitespace-nowrap">{spice.weight}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Products without a farmer are sourced, not grown on our farms */}
          {!product.farmer && !boxContents && (
            <div className="mb-6 md:mb-8 lg:mb-0 p-5 bg-amber-50 rounded-2xl border border-amber-100 flex items-center space-x-4">
              <span className="w-12 h-12 shrink-0 rounded-full bg-white border-2 border-amber-100 flex items-center justify-center text-amber-700">
                <Leaf size={20} aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs text-amber-700 font-bold uppercase tracking-wider mb-0.5">Origin</p>
                <p className="text-gray-900 font-bold">Sourced</p>
              </div>
            </div>
          )}

          <div className="lg:hidden">
            <TrustBadges sourced={!product.farmer} />
          </div>
        </div>
      </div>

      {product.slug === HONEY_SLUG && (
        <Suspense fallback={<div className="min-h-96" />}>
          <SmallBeeHoney />
        </Suspense>
      )}

      {PRODUCT_FACTS[product.slug]?.names && <SpiceFacts facts={PRODUCT_FACTS[product.slug]} />}

      {/* Reviews Section */}
      <div className="mt-10 md:mt-12 border-t border-gray-200 pt-8">
        <h2 className="text-2xl font-black text-gray-900 mb-8 tracking-tight">Customer Reviews</h2>
        
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
          {/* Reviews Stats Summary */}
          <div className="bg-white rounded-3xl p-8 border border-gray-100 shadow-lg flex flex-col justify-center items-center text-center h-fit">
            {hasReviews ? (
              <>
                <span className="text-5xl font-black text-emerald-800 mb-2">
                  {product.rating.toFixed(1)}
                </span>
                <div className="flex text-amber-400 mb-2">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} size={20} fill={i < Math.round(product.rating) ? "currentColor" : "none"} className={i < Math.round(product.rating) ? "" : "text-gray-300"} />
                  ))}
                </div>
                <span className="text-xs font-bold text-gray-500 uppercase tracking-widest">
                  Based on {product.reviewsCount} {product.reviewsCount === 1 ? 'review' : 'reviews'}
                </span>
              </>
            ) : (
              <>
                <Star size={32} className="text-amber-400 mb-3" aria-hidden="true" />
                <span className="text-lg font-black text-gray-900">No reviews yet</span>
                <span className="mt-1 text-sm text-gray-500">Bought this {product.slug === HONEY_SLUG ? 'honey' : 'spice'}? Be the first to tell others how you liked it.</span>
              </>
            )}
          </div>

          {/* Reviews List & Write Form */}
          <div className="lg:col-span-2 space-y-8" id="review-form-section">
            {/* Review Form */}
            {user ? (
              <form onSubmit={handleSubmitReview} className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-md space-y-5">
                <h3 className="text-lg font-black text-gray-900 tracking-tight">
                  {existingReview ? 'Edit Your Review' : 'Write a Review'}
                </h3>
                
                <div className="flex items-center space-x-3">
                  <span className="text-sm font-bold text-gray-700">Your Rating:</span>
                  <div className="flex text-amber-400">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        type="button"
                        key={star}
                        onClick={() => setNewRating(star)}
                        className="hover:scale-110 transition-transform cursor-pointer focus:outline-none"
                      >
                        <Star size={24} fill={star <= newRating ? "currentColor" : "none"} className={star <= newRating ? "" : "text-gray-300"} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="comment" className="text-sm font-bold text-gray-700 block">Comments</label>
                  <textarea
                    id="comment"
                    rows={4}
                    maxLength={2000}
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Share your experience with this premium spice..."
                    className="w-full rounded-2xl border border-gray-250 p-4 text-sm focus:border-emerald-500 focus:outline-none transition-colors"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingReview}
                  className="bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-450 text-white font-bold py-3 px-8 rounded-xl transition-all shadow-md active:scale-[0.98] text-sm cursor-pointer"
                >
                  {submittingReview ? 'Submitting...' : existingReview ? 'Update Review' : 'Submit Review'}
                </button>
              </form>
            ) : (
              <div className="bg-emerald-50/50 rounded-3xl p-6 sm:p-8 border border-emerald-100/50 text-center">
                <p className="text-sm font-bold text-emerald-800 mb-2">Want to review this {product.slug === HONEY_SLUG ? 'honey' : 'spice'}?</p>
                <p className="text-xs text-emerald-600/90 mb-4">Please sign in to share your experience with other customers.</p>
                <Link to="/login" className="inline-block bg-white text-emerald-700 border border-emerald-200 font-bold py-2 px-6 rounded-xl hover:bg-emerald-600 hover:text-white hover:border-transparent transition-colors text-sm">
                  Sign In to Review
                </Link>
              </div>
            )}

            {/* Reviews List */}
            <div className="space-y-6">
              {product.reviews && product.reviews.length > 0 ? (
                product.reviews.map((rev) => (
                  <div key={rev.id} className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-sm space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-black text-sm uppercase shrink-0">
                          {rev.user?.name ? rev.user.name.charAt(0) : 'U'}
                        </div>
                        <div>
                          <p className="text-sm font-black text-gray-900">{rev.user?.name || 'Anonymous User'}</p>
                          <div className="flex text-amber-400 mt-0.5">
                            {[...Array(5)].map((_, i) => (
                              <Star key={i} size={14} fill={i < rev.rating ? "currentColor" : "none"} className={i < rev.rating ? "" : "text-gray-300"} />
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center space-x-3">
                        <span className="text-xs font-semibold text-gray-400">
                          {new Date(rev.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                        </span>
                        {(user && (user.id === rev.userId || isAdmin)) && (
                          <button
                            onClick={() => handleDeleteReview(rev.id)}
                            className="text-xs text-red-500 hover:text-red-750 font-bold hover:underline cursor-pointer transition-colors"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap pl-1">{rev.comment}</p>
                  </div>
                ))
              ) : null /* with no reviews, the summary card on the left already says "No reviews yet" */}
            </div>
          </div>
        </div>
      </div>

      {/* You may also like: up to 4 other products, same farmer or category first (utils/relatedProducts.js).
          Phones: a row that scrolls sideways and snaps to each card; tablets 2 across, computers 4. */}
      {alsoLike.length > 0 && (
        <section className="mt-10 md:mt-12 border-t border-gray-200 pt-8" aria-labelledby="also-like-heading">
          <h2 id="also-like-heading" className="text-2xl font-black text-gray-900 mb-6 tracking-tight">You may also like</h2>
          <div className="-mx-4 px-4 flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-px-4 pb-2 md:mx-0 md:px-0 md:grid md:grid-cols-2 lg:grid-cols-4 md:gap-6 md:overflow-visible md:snap-none md:pb-0">
            {alsoLike.map((p) => (
              <div key={p.id} className="snap-start shrink-0 w-[44%] min-w-[160px] md:w-auto md:min-w-0">
                <ProductCard product={p} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Product Story Section: markdown from the dashboard (components/ProductStory.jsx, loaded separately) */}
      {product.story?.trim() && (
        <div className="mt-10 md:mt-12 border-t border-gray-200 pt-8">
          <h2 className="text-2xl font-black text-gray-900 mb-6 tracking-tight">Story of {product.name}</h2>
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-sm">
            <Suspense fallback={<div className="min-h-48" />}>
              <ProductStory story={product.story} />
            </Suspense>
          </div>
        </div>
      )}

      {/* Blog articles about this spice */}
      {postsForProduct(product.slug).length > 0 && (
        <div className="mt-10 md:mt-12 border-t border-gray-200 pt-8">
          <h2 className="text-2xl font-black text-gray-900 mb-6 tracking-tight">From the blog</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {postsForProduct(product.slug).map((post) => (
              <Link
                key={post.slug}
                to={`/blog/${post.slug}`}
                className="group flex gap-4 rounded-3xl bg-white border border-gray-100 p-3 shadow-sm hover:shadow-md transition-shadow"
              >
                <SiteImg size="thumb" src={post.cover} alt="" loading="lazy" decoding="async" className="w-24 h-24 shrink-0 rounded-2xl object-cover" />
                <span className="min-w-0 py-1">
                  <span className="block font-extrabold text-gray-900 leading-snug group-hover:text-emerald-700">{post.title}</span>
                  <span className="mt-1 block text-xs font-bold text-emerald-700">Read the article →</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Phone buy bar: weight, price and Add to Cart, just above the bottom menu (the footer makes
          room for it at the end of the page, see --buy-bar-height in Footer.jsx) */}
      <div
        className={`md:hidden fixed inset-x-0 bottom-[53px] z-40 border-t border-gray-100 bg-white/95 backdrop-blur-md px-3 py-2 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] transition-all duration-300 ${
          showBuyBar ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
        }`}
        style={{ height: BUY_BAR_HEIGHT }}
        aria-hidden={!showBuyBar}
      >
        <div className="flex h-full items-center gap-3">
          {singlePack ? (
            <span className="shrink-0 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-bold text-amber-900">Net wt. {packName(WEIGHT_OPTIONS[0])}</span>
          ) : (
          <label className="relative shrink-0">
            <span className="sr-only">Weight</span>
            <select
              value={selectedWeight.label}
              onChange={(e) => setSelectedWeight(WEIGHT_OPTIONS.find((o) => o.label === e.target.value))}
              disabled={isSoldOut}
              tabIndex={showBuyBar ? 0 : -1}
              className="appearance-none rounded-xl border border-gray-200 bg-white py-2.5 pl-3 pr-8 text-sm font-bold text-gray-900 disabled:opacity-50"
            >
              {WEIGHT_OPTIONS.map((option) => (
                <option key={option.label} value={option.label} disabled={product.stock !== undefined && option.kg > product.stock}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown size={16} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
          </label>
          )}
          <div className="shrink-0 leading-tight">
            <p className="text-lg font-black text-gray-900">{rupees(currentPrice)}</p>
            {selectedWeight.discountPercent > 0 && (
              <p className="text-[11px] font-semibold text-gray-400">
                <span className="line-through">{rupees(originalPrice)}</span>{' '}
                <span className="text-amber-700 font-semibold">{selectedWeight.discountPercent}% off</span>
              </p>
            )}
          </div>
          <button
            onClick={handleAddToCart}
            disabled={isSoldOut || (product.stock !== undefined && selectedWeight.kg * quantity > product.stock + 1e-9)}
            tabIndex={showBuyBar ? 0 : -1}
            className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-700/20 active:scale-[0.98] disabled:bg-gray-300 disabled:shadow-none"
          >
            <ShoppingCart size={18} />
            {comingSoon ? 'Coming soon' : isSoldOut ? 'Out of stock' : quantity > 1 ? `Add ${quantity} to Cart` : 'Add to Cart'}
          </button>
        </div>
      </div>
    </div>
  );
}
