import { Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import ProductCard from '../components/ProductCard';
import MeetOurSpices from '../components/MeetOurSpices';
import ShopCollection from '../components/ShopCollection';
import usePageMeta from '../utils/usePageMeta';
import { webSrc, thumbSrc, phoneSrc, hasPhoneVersion, onThumbError } from '../utils/images';
import { formatPostDate, sortedPosts } from '../data/blogPosts';

// Newest blog article, plus up to two more, for the "From the Blog" section
const [latestPost, ...otherPosts] = sortedPosts().slice(0, 3);

const IMAGES = [
  '/images/homepage/homepage-bg1.jpg',
  '/images/homepage/homepage-bg2.jpg',
  '/images/homepage/homepage-bg3.jpg',
  '/images/homepage/homepage-bg4.jpg',
  '/images/homepage/homepage-bg5.jpg',
  '/images/homepage/homepage-bg6.jpg'
];

const FEATURES = [
  "Direct from Idukki Farms",
  "No Middlemen",
  "Shipped Across India",
  "Packed in Idukki"
];

export default function Home() {
  usePageMeta(null);
  const [currentImageIndex, setCurrentImageIndex] = useState(() => Math.floor(Math.random() * IMAGES.length));
  // Slideshow photos are downloaded only when needed: the one on screen, the next one (so it is
  // ready when the slide changes) and any already shown (still fading out, or cached). Loading all
  // six at once used to cost visitors several megabytes before anything else.
  const [shownSlides, setShownSlides] = useState(() => new Set());
  const goToSlide = (index) => {
    setShownSlides((prev) => (prev.has(currentImageIndex) ? prev : new Set(prev).add(currentImageIndex)));
    setCurrentImageIndex(index);
  };
  const nextSlideIndex = (currentImageIndex + 1) % IMAGES.length;
  const [scrollY, setScrollY] = useState(0);
  const [featuredProducts, setFeaturedProducts] = useState([]);
  const [allProducts, setAllProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  useEffect(() => {
    fetch(`${API_URL}/api/products`)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to fetch products');
        return res.json();
      })
      .then((data) => {
        setFeaturedProducts(data.slice(0, 8));
        setAllProducts(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Error fetching featured products:', err);
        setLoading(false);
      });
  }, []);

  // Handle the automatic image slider with dynamic reset on slide change
  useEffect(() => {
    const interval = setInterval(() => {
      goToSlide((currentImageIndex + 1) % IMAGES.length);
    }, 5000); // Auto-slide every 5 seconds
    return () => clearInterval(interval);
  }, [currentImageIndex]);

  // Handle the scroll event for smooth, proportional shrinking
  useEffect(() => {
    const handleScroll = () => {
      requestAnimationFrame(() => {
        setScrollY(window.scrollY);
      });
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Calculate dynamic clip-path based on scroll position
  const maxScroll = 400; // The effect completes after 400px of scrolling
  const scrollProgress = Math.min(scrollY / maxScroll, 1); // Value between 0 and 1

  // We only shrink from left and right (0% to 4% margin)
  const insetX = scrollProgress * 4;
  // Border radius increases smoothly (0px to 48px)
  const borderRadius = scrollProgress * 48;

  return (
    // Outer wrapper with bg-gray-50 so when the hero shrinks, it reveals the clean background
    <div className="bg-gray-50 min-h-screen">
      <style>{`
        @keyframes progressFill {
          from { width: 0%; }
          to { width: 100%; }
        }
        .animate-progress-fill {
          animation: progressFill 5000ms linear forwards;
        }
      `}</style>

      {/* The Hero Container that uses high-performance clip-path to shrink horizontally on scroll */}
      <div
        className="relative h-[290px] md:min-h-screen short:min-h-[max(100vh,30rem)] bg-gray-900 overflow-hidden font-sans"
        style={{
          clipPath: `inset(0% ${insetX}% 0% ${insetX}% round ${borderRadius}px)`
        }}
      >

        {/* Background Image Slider */}
        {IMAGES.map((img, index) => (
          <div
            key={img}
            className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${index === currentImageIndex ? 'opacity-100' : 'opacity-0'
              }`}
          >
            {(index === currentImageIndex || index === nextSlideIndex || shownSlides.has(index)) && (
              <picture>
                {/* Phones show the slideshow only 290 px tall: a 1000 px photo is sharp and a third of the size */}
                <source media="(max-width: 767px)" srcSet={phoneSrc(img)} type="image/webp" />
                <img
                  src={webSrc(img)}
                  onError={onThumbError(img)}
                  alt="Lush Greenery"
                  fetchPriority={index === currentImageIndex ? 'high' : 'low'}
                  className="w-full h-full object-cover"
                />
              </picture>
            )}
            {/* Dark gradient overlay for text readability - lightened in the middle for a fresh, bright look */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/35 to-black/80" />
          </div>
        ))}

        {/* Top Vignette: Elegant shadow from top down to make floating navbar pop (softer and shallower on web) */}
        <div className="absolute top-0 inset-x-0 h-20 md:h-44 bg-gradient-to-b from-black/65 to-transparent pointer-events-none z-10" />

        {/* Main Content Area. On short laptop screens (short:) it sits between the navbar and the slide
            bars, with a smaller heading, so the bars never run across the buttons */}
        <div className="relative z-10 flex flex-col items-center justify-center h-full px-4 text-center pt-12 md:pt-16 pb-0 short:pt-[4.75rem] short:pb-[4.5rem]">

          {/* Soft, organic dark radial glow behind the text for superior contrast without shifting the text alignment */}
          <div className="absolute top-[35%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-4xl h-80 bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.45)_0%,transparent_75%)] pointer-events-none -z-10 blur-3xl scale-125 hidden md:block" />

          <h1 className="text-2xl md:text-6xl lg:text-7xl short:text-[clamp(2.25rem,10.5vh,4.5rem)] short:leading-tight font-bold text-white tracking-tight mb-4 max-w-7xl mx-auto leading-tight drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)]">
            Experience True <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-green-300 relative inline-block">
              Natural Flavors
              {/* The signature Ather-style rounded highlight around the text */}
              <span className="absolute inset-0 border-2 border-emerald-400 rounded-[2rem] -m-2 opacity-60 md:-m-3 md:rounded-[3rem] pointer-events-none hidden md:block"></span>
            </span> <br className="hidden md:inline" /> from the spice farms of Idukki
          </h1>

          {/* Subtext (Reduced Size - Hidden on Mobile/Tablet for Pristine Layout) */}
          <p className="hidden md:block text-xs md:text-xl text-gray-200 mb-6 short:mb-5 max-w-2xl font-medium tracking-wide drop-shadow-[0_2px_8px_rgba(0,0,0,0.7)] leading-relaxed">
            Sustainably grown and carefully harvested from our lush estates in Idukki. Elevate your cooking with rich, unadulterated ingredients.
          </p>

          {/* Dual Buttons */}
          <div className="flex flex-row gap-3 items-center justify-center">
            <Link
              to="/shop"
              className="bg-white text-gray-900 hover:bg-gray-100 font-bold py-2 px-5 md:py-3 md:px-8 rounded-full transition-all duration-300 transform hover:scale-105 flex items-center shadow-xl text-xs md:text-base"
            >
              Shop Now <ArrowRight size={14} className="ml-1.5 text-emerald-600 md:size-[18px] md:ml-2" />
            </Link>
            <Link
              to="/shop"
              className="bg-black/30 backdrop-blur-md border border-white/30 text-white hover:bg-white/20 font-bold py-2 px-5 md:py-3 md:px-8 rounded-full transition-all duration-300 flex items-center shadow-lg text-xs md:text-base"
            >
              Explore Collection
            </Link>
          </div>
        </div>

        {/* Carousel Indicators (Zomato/Tesla/Ather style progress-bar indicators) */}
        <div className="absolute bottom-4 md:bottom-24 short:bottom-[4.5rem] left-1/2 -translate-x-1/2 z-30 hidden md:flex items-center gap-2 md:gap-3">
          {IMAGES.map((_, index) => (
            <button
              key={index}
              onClick={() => goToSlide(index)}
              className="h-[3px] w-10 md:w-14 rounded-full bg-white/20 overflow-hidden relative focus:outline-none group cursor-pointer transition-all duration-300 hover:bg-white/40"
              aria-label={`Go to slide ${index + 1}`}
            >
              <div
                className={`h-full rounded-full bg-white transition-all ${
                  index === currentImageIndex
                    ? 'animate-progress-fill'
                    : index < currentImageIndex
                      ? 'w-full opacity-60'
                      : 'w-0'
                }`}
              />
            </button>
          ))}
        </div>

        {/* Ather-Style Bottom Feature Ticker */}
        <div className="absolute bottom-0 w-full bg-black/40 backdrop-blur-md border-t border-white/10 hidden md:block z-20">
          {/* The extra space on the right keeps the last words clear of the round WhatsApp button */}
          <div className="max-w-7xl mx-auto px-4 md:max-[1450px]:pr-24">
            <div className="flex justify-between items-center py-4">
              {FEATURES.map((feature, i) => (
                <div key={i} className="flex items-center text-gray-300 text-xs md:text-sm font-bold tracking-wide">
                  <CheckCircle2 size={16} className="text-emerald-400 mr-2" />
                  {feature}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <ShopCollection products={allProducts} />

      {/* Handpicked for You Section */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-12 md:pt-8 md:pb-16">
        <div className="flex justify-between items-end mb-10">
          <div>
            <p className="text-xs font-black text-emerald-600 uppercase tracking-widest mb-1.5">Handpicked for You</p>
            <h2 className="text-3xl font-black text-gray-900 uppercase tracking-tight">Featured Spices</h2>
          </div>
          <Link 
            to="/shop" 
            className="text-xs font-black text-emerald-600 hover:text-emerald-700 uppercase tracking-widest flex items-center px-5 py-2.5 bg-emerald-50 rounded-full transition-all hover:scale-105 active:scale-95 shadow-sm cursor-pointer"
          >
            View All <ArrowRight size={14} className="ml-2" />
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6 animate-pulse">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="bg-white rounded-xl h-80 shadow-sm border border-gray-100 p-5 flex flex-col justify-between">
                <div className="bg-gray-200 h-48 rounded-xl mb-4 w-full"></div>
                <div className="bg-gray-200 h-5 rounded-md mb-2 w-3/4"></div>
                <div className="bg-gray-200 h-4 rounded-md w-1/2"></div>
              </div>
            ))}
          </div>
        ) : featuredProducts.length > 0 ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-6">
              {featuredProducts.map((product, index) => (
                <div 
                  key={product.id} 
                  className={index >= 4 && !mobileExpanded ? "hidden lg:block" : "block"}
                >
                  <ProductCard product={product} />
                </div>
              ))}
            </div>

            {featuredProducts.length > 4 && (
              <div className="flex justify-center mt-8 lg:hidden">
                <button
                  onClick={() => setMobileExpanded(!mobileExpanded)}
                  className="text-xs font-black uppercase tracking-wider bg-emerald-50 hover:bg-emerald-100 text-emerald-700 px-6 py-3 rounded-full transition-all active:scale-95 shadow-sm border border-emerald-100/50 cursor-pointer"
                >
                  {mobileExpanded ? 'View Less' : 'View More Spices 🌿'}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-10 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
            <p className="text-gray-400 text-sm font-semibold">No featured spices available right now.</p>
          </div>
        )}
      </div>

      {/* Posters of four products, swipeable on phones */}
      <MeetOurSpices products={allProducts} />

      {/* From the Blog Section */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 md:pb-20">
        <div className="flex justify-between items-end mb-10">
          <div>
            <p className="text-xs font-black text-emerald-600 uppercase tracking-widest mb-1.5">Stories from Idukki</p>
            <h2 className="text-3xl font-black text-gray-900 uppercase tracking-tight">From the Blog</h2>
          </div>
          <Link
            to="/blog"
            className="shrink-0 whitespace-nowrap text-xs font-black text-emerald-600 hover:text-emerald-700 uppercase tracking-widest flex items-center px-5 py-2.5 bg-emerald-50 rounded-full transition-all hover:scale-105 active:scale-95 shadow-sm cursor-pointer"
          >
            All Stories <ArrowRight size={14} className="ml-2" />
          </Link>
        </div>

        {latestPost && (
          <Link
            to={`/blog/${latestPost.slug}`}
            className="group grid md:grid-cols-2 overflow-hidden rounded-3xl bg-emerald-950 text-white shadow-sm hover:shadow-xl transition-shadow"
          >
            <div className="relative h-56 md:h-auto md:min-h-80 overflow-hidden">
              <picture>
                {hasPhoneVersion(latestPost.cover) && (
                  <source media="(max-width: 767px)" srcSet={phoneSrc(latestPost.cover)} type="image/webp" />
                )}
                <img
                  src={webSrc(latestPost.cover)}
                  onError={onThumbError(latestPost.cover)}
                  alt={latestPost.coverAlt}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
              </picture>
              <span className="absolute top-4 left-4 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-amber-950">
                New story
              </span>
            </div>
            <div className="p-6 sm:p-10 flex flex-col justify-center">
              <div className="flex flex-wrap gap-2">
                {latestPost.tags.slice(0, 3).map((tag) => (
                  <span key={tag} className="rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-bold text-emerald-100">
                    {tag}
                  </span>
                ))}
              </div>
              <h3 className="mt-4 text-2xl sm:text-3xl font-black tracking-tight group-hover:text-emerald-200 transition-colors">
                {latestPost.title}
              </h3>
              <p className="mt-3 text-emerald-50/80 leading-relaxed line-clamp-3">{latestPost.excerpt}</p>
              <p className="mt-4 flex items-center gap-4 text-xs font-semibold text-emerald-100/70">
                <span>{formatPostDate(latestPost.date)}</span>
                <span>{latestPost.readMinutes} min read</span>
              </p>
              <span className="mt-6 inline-flex w-fit items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-emerald-800">
                Read the story <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
              </span>
            </div>
          </Link>
        )}

        {otherPosts.length > 0 && (
          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            {otherPosts.map((post) => (
              <Link
                key={post.slug}
                to={`/blog/${post.slug}`}
                className="group flex gap-4 rounded-2xl bg-white border border-gray-100 p-4 hover:shadow-lg transition-shadow"
              >
                <img src={thumbSrc(post.cover)} onError={onThumbError(post.cover)} alt={post.coverAlt} loading="lazy" decoding="async" className="w-28 h-28 shrink-0 rounded-xl object-cover" />
                <div className="min-w-0">
                  <h3 className="font-extrabold text-gray-900 group-hover:text-emerald-800 line-clamp-2">{post.title}</h3>
                  <p className="mt-1 text-sm text-gray-500 line-clamp-2">{post.excerpt}</p>
                  <p className="mt-2 text-xs font-semibold text-gray-400">{formatPostDate(post.date)}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
