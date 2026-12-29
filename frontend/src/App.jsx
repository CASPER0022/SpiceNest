import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { Analytics } from '@vercel/analytics/react';
import { CartProvider } from './context/CartContext';
import { AuthProvider } from './context/AuthContext';
import { ViewedProvider } from './context/ViewedContext';
import { WishlistProvider } from './context/WishlistContext';
import Navbar from './components/Navbar';
import MobileBottomNav from './components/MobileBottomNav';
import CartDrawer from './components/CartDrawer';
import Footer from './components/Footer';
import ScrollToTop from './components/ScrollToTop';
import Home from './pages/Home';
import Shop from './pages/Shop';
import { rememberVisitSource } from './utils/visitSource';
import { initAnalytics } from './utils/analytics';

// UTM tags / referring site of this visit, for the orders report (read before the app changes the URL)
rememberVisitSource();

// Every page except Home and Shop loads its own code only when it is opened, so a first visit
// downloads much less (the admin dashboard alone is a large part of the app).
// After a new deployment an open tab may ask for page files that no longer exist: then reload
// the site once to get the new version.
const lazyPage = (load) => lazy(() => load().then(
  (module) => {
    try { sessionStorage.removeItem('page-reload'); } catch { /* storage unavailable */ }
    return module;
  },
  (error) => {
    let reloaded = false;
    try { reloaded = sessionStorage.getItem('page-reload') === '1'; sessionStorage.setItem('page-reload', '1'); } catch { /* storage unavailable */ }
    if (!reloaded) {
      window.location.reload();
      return new Promise(() => {}); // keep showing the loader while the page reloads
    }
    throw error;
  }
));

const ProductDetails = lazyPage(() => import('./pages/ProductDetails'));
const Cart = lazyPage(() => import('./pages/Cart'));
const Login = lazyPage(() => import('./pages/Login'));
const Signup = lazyPage(() => import('./pages/Signup'));
const Success = lazyPage(() => import('./pages/Success'));
const Profile = lazyPage(() => import('./pages/Profile'));
const Wishlist = lazyPage(() => import('./pages/Wishlist'));
const ForgotPassword = lazyPage(() => import('./pages/ForgotPassword'));
const ResetPassword = lazyPage(() => import('./pages/ResetPassword'));
const VerifyEmail = lazyPage(() => import('./pages/VerifyEmail'));
const Orders = lazyPage(() => import('./pages/Orders'));
const Dashboard = lazyPage(() => import('./pages/Dashboard'));
const TrackOrder = lazyPage(() => import('./pages/TrackOrder'));
const About = lazyPage(() => import('./pages/About'));
const Gallery = lazyPage(() => import('./pages/Gallery'));
const Blog = lazyPage(() => import('./pages/Blog'));
const BlogPost = lazyPage(() => import('./pages/BlogPost'));
const Contact = lazyPage(() => import('./pages/Contact'));
const Reviews = lazyPage(() => import('./pages/Reviews'));
const WriteReview = lazyPage(() => import('./pages/WriteReview'));
const Certifications = lazyPage(() => import('./pages/Certifications'));
const ShippingPolicy = lazyPage(() => import('./pages/ShippingPolicy'));
const CancellationReturn = lazyPage(() => import('./pages/CancellationReturn'));
const RefundPolicy = lazyPage(() => import('./pages/RefundPolicy'));
const PrivacyPolicy = lazyPage(() => import('./pages/PrivacyPolicy'));
const TermsConditions = lazyPage(() => import('./pages/TermsConditions'));
const NotFound = lazyPage(() => import('./pages/NotFound'));

// Shown while a page's code loads (usually a fraction of a second)
function PageLoader() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center" role="status" aria-label="Loading">
      <div className="w-9 h-9 rounded-full border-4 border-emerald-100 border-t-emerald-600 animate-spin" />
    </div>
  );
}

// Main App Layout component to handle routing logic like dynamic padding
function AppLayout() {
  const location = useLocation();
  const isHome = location.pathname === '/';
  const [showBubble, setShowBubble] = useState(false);

  // A ready-made page (scripts/prerender.js) carries search data for the page first opened.
  // Once the visitor moves to another page, any of it the app has not replaced is removed.
  const firstPath = useRef(location.pathname);
  useEffect(() => {
    if (location.pathname !== firstPath.current) {
      document.querySelectorAll('script[data-prerendered]').forEach((script) => script.remove());
    }
  }, [location.pathname]);

  // Google Analytics and the Meta Pixel: on in the shop, off in the dashboard
  useEffect(() => { initAnalytics(); }, [location.pathname]);

  useEffect(() => {
    // Show initially after 3 seconds
    const initialTimeout = setTimeout(() => {
      setShowBubble(true);
      // Hide after 3.5 seconds
      setTimeout(() => setShowBubble(false), 3500);
    }, 3000);

    // Cycle every 10 seconds
    const interval = setInterval(() => {
      setShowBubble(true);
      // Hide after 3.5 seconds
      setTimeout(() => setShowBubble(false), 3500);
    }, 10000);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 font-sans text-gray-900">
      <Navbar />
      <CartDrawer />
      <Toaster position="top-right" toastOptions={{ duration: 3000 }} />
      {/* If it's not the home page, add top padding to account for the fixed navbar */}
      {/* At least one screen tall, so the footer starts below the fold while a page is still loading
          and is not pushed down (a big layout jump) when the products or content arrive */}
      {/* No bottom padding here: the footer makes room for the phone bottom menu (Footer.jsx) */}
      <main className={`flex-grow min-h-screen ${!isHome ? 'pt-20' : ''}`}>
        <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/product/:slug" element={<ProductDetails />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/success" element={<Success />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/wishlist" element={<Wishlist />} />
          {/* The farmer pages were removed in December 2026: their old links open the shop */}
          <Route path="/farmer/:id" element={<Navigate to="/shop" replace />} />
          <Route path="/farmers" element={<Navigate to="/shop" replace />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/track-order" element={<TrackOrder />} />
          <Route path="/about" element={<About />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="/blog" element={<Blog />} />
          <Route path="/blog/:slug" element={<BlogPost />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/reviews" element={<Reviews />} />
          <Route path="/write-review" element={<WriteReview />} />
          <Route path="/certifications" element={<Certifications />} />
          <Route path="/shipping-policy" element={<ShippingPolicy />} />
          <Route path="/cancellation-return" element={<CancellationReturn />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms-conditions" element={<TermsConditions />} />
          {/* Any other address: "page not found", kept out of search results */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </main>
      <Footer />
      <MobileBottomNav />

      {/* Floating WhatsApp support button: only the round icon, so it covers little of the page; "Need Help?" appears beside it under a mouse */}
      <style>{`
        @keyframes floatUpDown {
          0% { transform: translateY(0px); }
          50% { transform: translateY(-8px); }
          100% { transform: translateY(0px); }
        }
        .animate-float-slow {
          animation: floatUpDown 3s ease-in-out infinite;
        }
      `}</style>
      {/* --buy-bar-height: set by the product page while its phone buy bar shows, to lift this button above it */}
      <div className="fixed bottom-[calc(5rem_+_var(--buy-bar-height,0px))] md:bottom-8 right-4 md:right-8 z-50 animate-float-slow select-none transition-[bottom] duration-300">
        <a
          href="https://wa.me/918129074658"
          target="_blank"
          rel="noopener noreferrer"
          className="group relative block rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600"
          aria-label="Contact support on WhatsApp"
        >
          {/* Green WhatsApp Circle */}
          <div className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-[#25D366] flex items-center justify-center shadow-[0_4px_16px_rgba(0,0,0,0.2)] group-hover:scale-105 group-active:scale-95 transition-transform duration-300">
            <svg 
              className="w-6 h-6 md:w-7 md:h-7 text-white fill-current" 
              viewBox="0 0 24 24"
            >
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L0 24l6.335-1.662c1.746.953 3.71 1.454 5.709 1.455h.008c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
            </svg>
          </div>
          <span className="hidden md:block absolute right-full top-1/2 -translate-y-1/2 mr-3 px-4 py-2 rounded-full bg-white text-[#3b4c5a] font-bold text-sm whitespace-nowrap shadow-md pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-200">
            Need Help?
          </span>
        </a>
      </div>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <WishlistProvider>
          <ViewedProvider>
            <Router>
              <ScrollToTop />
              <AppLayout />
            </Router>
          </ViewedProvider>
        </WishlistProvider>
      </CartProvider>
      <Analytics />
    </AuthProvider>
  );
}

export default App;
