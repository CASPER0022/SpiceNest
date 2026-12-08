import { createContext, useContext, useState, useMemo, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from './AuthContext';
import { trackAddToCart } from '../utils/analytics';
import { stockAmountText as kgText } from '../utils/stockAmount';

// Pack sizes in kg; keep in sync with WEIGHT_OPTIONS in components/ProductCard.jsx
const PACK_KG = { '100g': 0.1, '250g': 0.25, '500g': 0.5, '1kg': 1.0 };
const packKg = (weight) => PACK_KG[String(weight || '100g').toLowerCase()] || 0.1;
const productIdOf = (item) => Number(item.id ?? String(item.cartItemId || '').split('-')[0]);

const CartContext = createContext();

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export function CartProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const [cartItems, setCartItems] = useState([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  // Stock (kg) of each product, fresh from the server: cart items keep the stock of when they were
  // added (or none, for a logged-in cart), so the limit below is checked against this
  const [stockById, setStockById] = useState({});

  // Refreshed when the cart loads and each time the cart opens
  useEffect(() => {
    if (cartItems.length === 0 && !isCartOpen) return;
    let cancelled = false;
    fetch(`${API_URL}/api/products`)
      .then((res) => (res.ok ? res.json() : []))
      .then((products) => {
        if (cancelled || !Array.isArray(products)) return;
        setStockById(Object.fromEntries(products.map((p) => [p.id, Number(p.stock)])));
      })
      .catch(() => { /* offline: the server still checks stock at checkout */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening, and on the first items
  }, [isCartOpen, cartItems.length > 0]);

  // kg of a product in stock (null when not known), and kg of it already in the cart (all pack sizes)
  const stockOf = (productId, fallback) => {
    const stock = stockById[productId] ?? fallback;
    return Number.isFinite(Number(stock)) && stock !== null && stock !== undefined ? Number(stock) : null;
  };
  const kgInCart = (productId, items = cartItems) =>
    items.filter((item) => productIdOf(item) === productId).reduce((sum, item) => sum + packKg(item.weight) * item.quantity, 0);

  // How many more packs of this size fit in the stock left (Infinity when the stock isn't known)
  const packsLeft = (productId, weight, fallbackStock) => {
    const stock = stockOf(productId, fallbackStock);
    if (stock === null) return Infinity;
    return Math.max(0, Math.floor((stock - kgInCart(productId) + 1e-9) / packKg(weight)));
  };
  const canAddMore = (item) => packsLeft(productIdOf(item), item.weight, item.stock) > 0;

  // A cart line asking for more than is in stock (e.g. added before the stock went down): what to do,
  // or '' when it is fine. Checkout would be refused by the server for it.
  const stockProblem = (item) => {
    const productId = productIdOf(item);
    const stock = stockOf(productId, item.stock);
    if (stock === null || kgInCart(productId) <= stock + 1e-9) return '';
    if (stock < packKg(item.weight) - 1e-9 && kgInCart(productId) === packKg(item.weight) * item.quantity) {
      return stock > 0 ? `Only ${kgText(stock)} left, less than this pack. Please remove it or choose a smaller pack.` : 'Out of stock. Please remove it.';
    }
    const otherKg = kgInCart(productId) - packKg(item.weight) * item.quantity;
    const fits = Math.max(0, Math.floor((stock - otherKg + 1e-9) / packKg(item.weight)));
    return fits > 0 ? `Only ${kgText(stock)} in stock. Please reduce to ${fits}.` : `Only ${kgText(stock)} in stock. Please remove this.`;
  };

  const tellStockLimit = (name, productId, fallbackStock) => {
    const stock = stockOf(productId, fallbackStock) ?? 0;
    toast.error(stock > 0 ? `Only ${kgText(stock)} of ${name} is left, and it is all in your cart already.` : `${name} is out of stock.`, {
      id: `stock-${productId}`,
      style: { borderRadius: '10px', background: '#333', color: '#fff' }
    });
  };

  // Load/sync cart on authentication state change (login, logout, or initial load)
  useEffect(() => {
    if (authLoading) return;

    const syncOrFetchCart = async () => {
      const token = localStorage.getItem('token');
      if (user && user.id && token) {
        try {
          // Fetch guest items from localStorage if any exist
          const guestCartStr = localStorage.getItem('cart_guest');
          const guestItems = guestCartStr ? JSON.parse(guestCartStr) : [];

          if (guestItems.length > 0) {
            // Sync guest items with the user's DB cart
            const res = await fetch(`${API_URL}/api/cart/sync`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({ items: guestItems })
            });

            if (res.ok) {
              const mergedCart = await res.json();
              setCartItems(mergedCart);
              // Successfully merged, clear guest cart
              localStorage.removeItem('cart_guest');
            } else {
              // If sync endpoint fails, fallback to normal GET /api/cart
              const getRes = await fetch(`${API_URL}/api/cart`, {
                headers: {
                  'Authorization': `Bearer ${token}`
                }
              });
              if (getRes.ok) {
                const dbCart = await getRes.json();
                setCartItems(dbCart);
              }
            }
          } else {
            // No guest items, just fetch the user's database cart
            const res = await fetch(`${API_URL}/api/cart`, {
              headers: {
                'Authorization': `Bearer ${token}`
              }
            });
            if (res.ok) {
              const dbCart = await res.json();
              setCartItems(dbCart);
            }
          }
        } catch (error) {
          console.error('Failed to sync or fetch cart:', error);
        }
      } else {
        // Guest user: load from localStorage
        const savedCart = localStorage.getItem('cart_guest');
        const parsed = savedCart ? JSON.parse(savedCart) : [];
        setCartItems(parsed);
      }
    };

    syncOrFetchCart();
  }, [user, authLoading]);

  // Persist guest cart to localStorage only when user is guest (logged out)
  useEffect(() => {
    if (authLoading) return;
    if (!user || !user.id) {
      localStorage.setItem('cart_guest', JSON.stringify(cartItems));
    }
  }, [cartItems, user, authLoading]);

  // Adds `count` packs; never more than the stock left (what's already in the cart counts too).
  // Returns how many were added.
  const addToCart = (product, weight = '100g', customPrice = null, count = 1) => {
    const priceToUse = customPrice !== null ? customPrice : product.price;
    const cartItemId = `${product.id}-${weight}`;
    const adding = Math.min(count, packsLeft(product.id, weight, product.stock));
    if (adding < 1) {
      tellStockLimit(product.name, product.id, product.stock);
      setIsCartOpen(true);
      return 0;
    }
    if (adding < count) {
      toast(`Only ${adding} more ${weight} pack${adding === 1 ? '' : 's'} of ${product.name} ${adding === 1 ? 'is' : 'are'} in stock, so ${adding} ${adding === 1 ? 'was' : 'were'} added.`, {
        id: `stock-${product.id}`,
        style: { borderRadius: '10px', background: '#333', color: '#fff' }
      });
    }

    // Find what the target quantity will be
    const existingItem = cartItems.find((item) => item.cartItemId === cartItemId || (!item.cartItemId && item.id === product.id));
    const newQuantity = existingItem ? existingItem.quantity + adding : adding;

    setCartItems((prev) => {
      const existing = prev.find((item) => item.cartItemId === cartItemId || (!item.cartItemId && item.id === product.id));
      if (existing) {
        return prev.map((item) =>
          (item.cartItemId === cartItemId || item.id === product.id) ? { ...item, quantity: item.quantity + adding } : item
        );
      }
      return [...prev, { ...product, cartItemId, weight, price: priceToUse, quantity: adding }];
    });

    setIsCartOpen(true); // Open drawer when item added
    trackAddToCart(product, weight, priceToUse);

    // Background DB sync if logged in
    const token = localStorage.getItem('token');
    if (user && user.id && token) {
      fetch(`${API_URL}/api/cart`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          productId: product.id,
          weight,
          quantity: newQuantity
        })
      }).catch(err => console.error('Error adding to database cart:', err));
    }
    return adding;
  };

  const removeFromCart = (cartItemId) => {
    setCartItems((prev) => prev.filter((item) => item.cartItemId !== cartItemId && item.id !== cartItemId));

    // Background DB sync if logged in
    const token = localStorage.getItem('token');
    if (user && user.id && token) {
      const idToSend = cartItemId.includes('-') ? cartItemId : `${cartItemId}-100g`;
      fetch(`${API_URL}/api/cart/${idToSend}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      }).catch(err => console.error('Error removing from database cart:', err));
    }
  };

  const updateQuantity = (cartItemId, quantity) => {
    if (quantity < 1) {
      removeFromCart(cartItemId);
      return;
    }
    const current = cartItems.find((item) => item.cartItemId === cartItemId || item.id === cartItemId);
    if (current && quantity > current.quantity && packsLeft(productIdOf(current), current.weight, current.stock) < quantity - current.quantity) {
      tellStockLimit(current.name, productIdOf(current), current.stock);
      return;
    }

    setCartItems((prev) =>
      prev.map((item) =>
        (item.cartItemId === cartItemId || item.id === cartItemId) ? { ...item, quantity } : item
      )
    );

    // Background DB sync if logged in
    const token = localStorage.getItem('token');
    if (user && user.id && token) {
      const dashIndex = cartItemId.indexOf('-');
      let productId = cartItemId;
      let weight = '100g';
      if (dashIndex !== -1) {
        productId = cartItemId.substring(0, dashIndex);
        weight = cartItemId.substring(dashIndex + 1);
      }

      fetch(`${API_URL}/api/cart`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          productId: parseInt(productId, 10),
          weight,
          quantity
        })
      }).catch(err => console.error('Error updating database cart quantity:', err));
    }
  };

  const clearCart = () => {
    setCartItems([]);

    // Background DB sync if logged in
    const token = localStorage.getItem('token');
    if (user && user.id && token) {
      fetch(`${API_URL}/api/cart`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      }).catch(err => console.error('Error clearing database cart:', err));
    }
  };

  const cartTotal = useMemo(() => {
    return cartItems.reduce((total, item) => total + item.price * item.quantity, 0);
  }, [cartItems]);

  const cartCount = useMemo(() => {
    return cartItems.reduce((count, item) => count + item.quantity, 0);
  }, [cartItems]);

  return (
    <CartContext.Provider
      value={{
        cartItems,
        addToCart,
        removeFromCart,
        updateQuantity,
        canAddMore,
        stockProblem,
        clearCart,
        cartTotal,
        cartCount,
        isCartOpen,
        setIsCartOpen,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
