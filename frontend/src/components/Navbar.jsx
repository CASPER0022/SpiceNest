import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart, User, Menu, X } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import { useState } from 'react';

export default function Navbar() {
  const { cartCount, setIsCartOpen } = useCart();
  const { user, logout } = useAuth();
  const { wishlistCount } = useWishlist();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // The menu item for the section being viewed: product pages count as Shop, and each blog
  // article as Blog
  const isCurrent = (path) => {
    if (path === '/') return pathname === '/';
    if (path === '/shop' && pathname.startsWith('/product/')) return true;
    return pathname === path || pathname.startsWith(`${path}/`);
  };
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const isAdmin = user?.role === 'ADMIN';

  const handleLogout = () => {
    logout();
    navigate('/');
    setIsMenuOpen(false);
  };

  // Ather-style floating pill navbar with frosted glass/blur effect
  const navClasses = "fixed top-3 left-3 right-3 md:top-5 md:left-5 md:right-5 max-w-7xl mx-auto z-50 bg-white/75 backdrop-blur-md shadow-2xl rounded-2xl md:rounded-full px-2 transition-all duration-300 border border-gray-100/50";
  const textClass = "text-gray-900 hover:text-emerald-600";
  const logoClass = "text-gray-900";
  const mutedTextClass = "text-gray-600 hover:text-gray-900";
  const navTextClass = (path) => (isCurrent(path) ? 'text-emerald-700 hover:text-emerald-800' : mutedTextClass);
  const menuTextClass = (path) => (isCurrent(path) ? 'text-emerald-700' : 'text-gray-600');
  const borderClass = "border-gray-200";

  return (
    <>
      {/* Blurred mask for the gap above the floating navbar */}
      <div className="fixed top-0 left-0 right-0 h-3 md:h-5 backdrop-blur-sm z-40 pointer-events-none" />
      
      <nav className={navClasses}>
      <div className="px-2 sm:px-4 lg:px-6">
        <div className="flex justify-between items-center h-12 md:h-13">
          <div className="flex-shrink-0 flex items-center">
            {/* Logo styling matching Ather's tracking */}
            <Link to="/" className={`flex items-center gap-2 -ml-1 md:-ml-3 text-xl md:text-2xl font-black tracking-widest uppercase transition-colors ${logoClass}`}>
              <img src="/images/logo-mark.webp" alt="Idukki Origins logo" width="48" height="48" className="h-11 w-11 md:h-12 md:w-12 object-contain rounded-full" />
              <span>Idukki Origins</span>
            </Link>
          </div>
          
          {/* Desktop Menu */}
          <div className="hidden md:ml-4 md:flex md:space-x-3 lg:space-x-4 items-center">
            <Link to="/" aria-current={isCurrent('/') ? 'page' : undefined} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${navTextClass('/')}`}>Home</Link>
            <Link to="/shop" aria-current={isCurrent('/shop') ? 'page' : undefined} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${navTextClass('/shop')}`}>Shop</Link>
            {/* Only from 1280 px: on tablets this row is already full */}
            <Link to="/reviews" aria-current={isCurrent('/reviews') ? 'page' : undefined} className={`hidden xl:inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${navTextClass('/reviews')}`}>Reviews</Link>
            <Link to="/blog" aria-current={isCurrent('/blog') ? 'page' : undefined} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${navTextClass('/blog')}`}>Blog</Link>
            <Link to="/wishlist" aria-current={isCurrent('/wishlist') ? 'page' : undefined} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold relative mr-2 lg:mr-4 transition-colors whitespace-nowrap ${navTextClass('/wishlist')}`}>
              Wishlist
              {wishlistCount > 0 && (
                <span className="absolute -top-2 -right-3 bg-rose-500 text-white rounded-full text-[10px] font-bold w-4 h-4 flex items-center justify-center animate-fadeIn">
                  {wishlistCount}
                </span>
              )}
            </Link>
            <Link to="/track-order" aria-current={isCurrent('/track-order') ? 'page' : undefined} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${navTextClass('/track-order')}`}>Track Order</Link>
            {user && (
              <Link to="/orders" aria-current={isCurrent('/orders') ? 'page' : undefined} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${navTextClass('/orders')}`}>My Orders</Link>
            )}
            {isAdmin && (
              <Link to="/dashboard" reloadDocument={!isCurrent('/dashboard')} aria-current={isCurrent('/dashboard') ? 'page' : undefined} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${navTextClass('/dashboard')}`}>Dashboard</Link>
            )}
            <button onClick={() => setIsCartOpen(true)} className={`inline-flex items-center px-1 pt-1 text-xs lg:text-sm font-bold relative mr-2 lg:mr-4 transition-colors whitespace-nowrap ${mutedTextClass}`}>
              <ShoppingCart size={18} className="mr-1 shrink-0" />
              Cart
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-3 bg-gold text-amber-950 rounded-full text-[10px] font-bold w-4 h-4 flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </button>

            {user ? (
              <div className={`flex items-center space-x-2 lg:space-x-4 border-l pl-2 lg:pl-4 ${borderClass} shrink-0`}>
                <Link to="/profile" className={`text-xs lg:text-sm font-bold flex items-center whitespace-nowrap ${textClass}`}><User size={16} className="mr-1 shrink-0" /> <span className="max-w-[7rem] truncate" title={user.name}>{user.name?.split(' ')[0]}</span></Link>
                <button onClick={handleLogout} className="text-xs lg:text-sm font-bold text-red-500 hover:text-red-600 transition-colors whitespace-nowrap">Logout</button>
              </div>
            ) : (
              <div className={`flex items-center space-x-2 lg:space-x-4 border-l pl-2 lg:pl-4 ${borderClass} shrink-0`}>
                <Link to="/login" className={`text-xs lg:text-sm font-bold transition-colors whitespace-nowrap ${textClass}`}>Login</Link>
                <Link to="/signup" className="text-xs lg:text-sm font-bold bg-emerald-600 text-white px-4 py-2 rounded-full hover:bg-emerald-800 shadow-md transition-all transform hover:scale-105 whitespace-nowrap">Sign Up</Link>
              </div>
            )}
          </div>

          <div className="flex items-center md:hidden">
            <button onClick={() => setIsCartOpen(true)} className={`mr-4 relative ${textClass}`}>
              <ShoppingCart size={20} />
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2 bg-gold text-amber-950 rounded-full text-[10px] font-bold w-4 h-4 flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </button>
            <button 
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className={`focus:outline-none bg-gray-100 p-2 rounded-full transition-colors ${textClass}`}
            >
              {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu Panel (Floating below the pill) */}
      {isMenuOpen && (
        <div className="md:hidden bg-white shadow-2xl absolute w-full left-0 top-[calc(100%+0.5rem)] rounded-2xl overflow-hidden border border-gray-100">
          <div className="pt-2 pb-3 space-y-1">
            <Link to="/" onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/')} border-b border-gray-50`}>Home</Link>
            <Link to="/shop" onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/shop') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/shop')} border-b border-gray-50`}>Shop</Link>
            <Link to="/reviews" onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/reviews') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/reviews')} border-b border-gray-50`}>Reviews</Link>
            <Link to="/blog" onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/blog') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/blog')} border-b border-gray-50`}>Blog</Link>
            <Link to="/wishlist" onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/wishlist') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/wishlist')} border-b border-gray-50`}>
              Wishlist
              {wishlistCount > 0 && (
                <span className="inline-block bg-rose-500 text-white rounded-full text-[10px] font-bold px-2 py-0.5 ml-2 animate-fadeIn">
                  {wishlistCount}
                </span>
              )}
            </Link>
            <Link to="/track-order" onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/track-order') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/track-order')} border-b border-gray-50`}>Track Order</Link>
            {user && (
              <Link to="/orders" onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/orders') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/orders')} border-b border-gray-50`}>My Orders</Link>
            )}
            {isAdmin && (
              <Link to="/dashboard" reloadDocument={!isCurrent('/dashboard')} onClick={() => setIsMenuOpen(false)} aria-current={isCurrent('/dashboard') ? 'page' : undefined} className={`block pl-6 pr-4 py-4 text-base font-bold ${menuTextClass('/dashboard')} border-b border-gray-50`}>Dashboard</Link>
            )}
          </div>
          <div className="pt-4 pb-6 bg-gray-50/50">
            {user ? (
              <div className="px-6">
                <div className="flex items-center mb-4 text-gray-900">
                  <User size={20} className="mr-2 text-emerald-600" />
                  <span className="text-base font-black uppercase tracking-wider">{user.name}</span>
                </div>
                <button onClick={handleLogout} className="block w-full text-left py-2 text-base font-bold text-red-600">
                  Logout
                </button>
              </div>
            ) : (
              <div className="space-y-4 px-6">
                <Link to="/login" onClick={() => setIsMenuOpen(false)} className="block w-full text-center py-3 border-2 border-gray-200 rounded-xl text-base font-bold text-gray-700 bg-white shadow-sm">Login</Link>
                <Link to="/signup" onClick={() => setIsMenuOpen(false)} className="block w-full text-center py-3 rounded-xl text-base font-bold text-white bg-emerald-600 shadow-md">Sign Up</Link>
              </div>
            )}
          </div>
        </div>
      )}
    </nav>
    </>
  );
}
