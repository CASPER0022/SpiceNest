import { Link, useNavigate } from 'react-router-dom';
import { Trash2, Plus, Minus, ArrowRight, MapPin, Check, Edit2, Info, AlertCircle } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import toast from 'react-hot-toast';
import { trackBeginCheckout, sendCheckoutStarted, metaBrowserIds } from '../utils/analytics';
import { matchIndianState } from '../utils/indianStates';
import AddressForm from '../components/AddressForm';
import DeliveryNote from '../components/DeliveryNote';
import { rememberDeliveryPin, startingDeliveryPin } from '../utils/deliveryPin';
import { addressProblems, addressCheckMessage, focusFirstAddressProblem } from '../utils/address';
import { normalizeIndianMobile } from '../utils/phone';
import { thumbSrc, onThumbError } from '../utils/images';
import usePageMeta from '../utils/usePageMeta';
import { rupees } from '../utils/money';
import { gramsText, packSaving, cartSavings } from '../utils/packs';
import { visitSource } from '../utils/visitSource';
import useTypedCheckout from '../utils/useTypedCheckout';

const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

// Folds its content open or shut over 0.3 s instead of adding or removing it in one frame, so what
// sits below (the pay button) slides rather than jumps. Closed content is hidden from keyboard and
// screen readers (inert).
function Collapse({ open, children }) {
  return (
    <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`} inert={!open}>
      <div className="overflow-hidden min-h-0">{children}</div>
    </div>
  );
}

const AVAILABLE_COUPONS = [
  // minSubtotal / firstOrderOnly: same rules as the server (backend/utils/pricing.js COUPONS)
  { code: 'STARTER', discount: 50, firstOrderOnly: true, minSubtotal: 500, description: '₹50 off your first order of ₹500 or more!' },
  // hidden: not in the Available Coupons list; still works when typed in (e.g. shared with a customer)
  { code: 'SPICE50', discount: 50, hidden: true, description: '₹50 off on our farm-fresh Western Ghats spices!' }
];

// Derives the checkout form from the user's saved address, and whether it still needs editing
function savedAddressState(user) {
  if (!user?.address) return { fields: {}, editing: true };
  try {
    const parsed = JSON.parse(user.address);
    if (parsed && typeof parsed === 'object') {
      // Saved before the State dropdown existed: match the typed name, or ask for it again
      parsed.state = matchIndianState(parsed.state);
      // Saved before the 10-digit rule: keep a valid number (as 10 digits), otherwise ask again
      parsed.mobileNumber = normalizeIndianMobile(parsed.mobileNumber);
      const required = ['fullName', 'mobileNumber', 'email', 'pincode', 'houseNo', 'area', 'city', 'state'];
      const isComplete = required.every(field => parsed[field]?.trim());
      return { fields: parsed, editing: !isComplete };
    }
  } catch {
    // Not JSON: an old plain-text address, handled below
  }
  return { fields: { houseNo: user.address }, editing: true };
}

// The address being typed at checkout is kept in this browser, so going back (to the shop, or out of
// the payment window) and returning doesn't lose it. Guests: kept until changed, so it is there for
// the next order too. Logged-in customers: only while editing; their saved address covers the rest.
// What happened in the payment window, above the pay button:
//   cancelled: closed without paying; failed: the bank or UPI app declined;
//   paid: the money was taken but this page couldn't confirm the order (the webhook still records it)
const WHATSAPP_NUMBER = '918129074658';
function PaymentNotice({ notice }) {
  const paid = notice.kind === 'paid';
  const title = paid
    ? 'We have received your payment'
    : notice.kind === 'failed' ? 'The payment did not go through' : 'Payment not completed';
  const lines = paid
    ? [
        `Your payment went through (payment ID ${notice.paymentId}). We are confirming your order and will email you shortly.`,
        'Please don’t pay again.'
      ]
    : notice.kind === 'failed'
      ? [
          [notice.reason, 'Please try again, or use another UPI app or card.'].filter(Boolean).join(' '),
          'If any money left your account, your bank returns it automatically, usually within 5 to 7 working days.'
        ]
      : ['No money was taken. Your cart and address are saved, so you can try again when you are ready.'];
  const whatsappText = paid
    ? `Hi, I paid for an order on idukkiorigins.com but did not see the confirmation. Payment ID: ${notice.paymentId}`
    : 'Hi, I am having trouble paying for my order on idukkiorigins.com.';
  return (
    <div
      role="status"
      className={`mb-4 rounded-xl border p-4 text-sm ${paid ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}
    >
      <p className="font-bold">{title}</p>
      {lines.map((line) => <p key={line} className="mt-1 leading-relaxed">{line}</p>)}
      <a
        href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(whatsappText)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-block font-bold underline underline-offset-2"
      >
        {paid ? 'Questions? WhatsApp us' : 'Trouble paying? WhatsApp us'}
      </a>
    </div>
  );
}

// Checkout starts when the customer begins to fill in the address, or presses the pay button if the
// address was already there (saved, or kept from before): that is when Meta's InitiateCheckout (and
// GA's begin_checkout) are sent. Opening the cart is not enough. Sent once per checkout, not again
// on reloads, changes or the pay button: that one reuses the same event ID, so the server's
// Conversions API copy is matched to it instead of counted twice. Forgotten once an order is placed.
// onStart(eventId): called only when this is what started the checkout.
const CHECKOUT_EVENT_KEY = 'checkout_event_id';
let checkoutEventId = ''; // kept here too, for browsers that block storage
function startCheckoutEvent(cartItems, value, onStart) {
  try {
    checkoutEventId ||= sessionStorage.getItem(CHECKOUT_EVENT_KEY) || '';
  } catch { /* storage blocked */ }
  if (!checkoutEventId) {
    checkoutEventId = trackBeginCheckout(cartItems, value);
    try { sessionStorage.setItem(CHECKOUT_EVENT_KEY, checkoutEventId); } catch { /* storage blocked */ }
    onStart?.(checkoutEventId);
  }
  return checkoutEventId;
}
const forgetCheckoutEvent = () => {
  checkoutEventId = '';
  try { sessionStorage.removeItem(CHECKOUT_EVENT_KEY); } catch { /* storage blocked */ }
};

const EMPTY_ADDRESS = { fullName: '', mobileNumber: '', pincode: '', houseNo: '', area: '', landmark: '', city: '', state: '', email: '' };
const addressDraftKey = (user) => `checkout_address_${user?.id ?? 'guest'}`;
function loadAddressDraft(user) {
  try {
    const draft = JSON.parse(localStorage.getItem(addressDraftKey(user)));
    return draft && typeof draft.fields === 'object' ? draft : null;
  } catch {
    return null;
  }
}
function forgetAddressDraft(user) {
  try { localStorage.removeItem(addressDraftKey(user)); } catch { /* storage blocked */ }
}

// Computers (Tailwind's lg and up): the address form sits in the wide left column under the cart
// items, and the right column keeps only the totals and the pay button. Phones and tablets: the
// address is inside the order summary, just above the pay button.
const DESKTOP_QUERY = '(min-width: 1024px)';
const watchDesktop = (onChange) => {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const useIsDesktop = () => useSyncExternalStore(watchDesktop, () => window.matchMedia(DESKTOP_QUERY).matches, () => false);

export default function Cart() {
  usePageMeta('Cart', undefined, { noindex: true });
  const { cartItems, updateQuantity, canAddMore, stockProblem, removeFromCart, cartTotal, clearCart } = useCart();
  const { user, updateAddress } = useAuth();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  
  const [isProcessing, setIsProcessing] = useState(false);
  // What happened in the payment window, shown above the pay button (see PaymentNotice)
  const [paymentNotice, setPaymentNotice] = useState(null);

  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [isEditingAddress, setIsEditingAddress] = useState(false);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [showAddressProblems, setShowAddressProblems] = useState(false); // after a try with boxes still empty

  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null); // { code: 'STARTER', discount: 50 }
  const [couponError, setCouponError] = useState('');
  // The coupon that counts: an applied coupon whose minimum order the cart no longer reaches is set aside
  const activeCoupon = appliedCoupon && cartTotal >= (appliedCoupon.minSubtotal || 0) ? appliedCoupon : null;
  // A coupon the server refused at checkout (e.g. STARTER for a returning customer): shown in the
  // coupon box and above the pay button, with a button to remove it, instead of a passing toast
  // Kept (marked removed) after the coupon is taken off, so the note can fold away with its text
  const [couponProblem, setCouponProblem] = useState(null); // { code, title, message, removed }
  const shownCouponProblem = couponProblem && !couponProblem.removed && appliedCoupon?.code === couponProblem.code ? couponProblem : null;
  // The coupon last taken off: its discount line folds away instead of vanishing
  const [lastCoupon, setLastCoupon] = useState(null);
  const discountCoupon = activeCoupon || lastCoupon;
  // The customer has begun to check out (see startCheckoutEvent); returns the event ID
  const checkoutStarted = (onStart) => startCheckoutEvent(cartItems, Math.max(0, cartTotal - (activeCoupon ? activeCoupon.discount : 0)), onStart);
  // From the address: the server sends its copy now too. (From the pay button, it does with the payment order.)
  const addressStarted = () => checkoutStarted((eventId) => sendCheckoutStarted(cartItems, activeCoupon ? activeCoupon.code : '', eventId));
  // Kept for the Abandoned Checkout list if they never press pay
  const typedCheckout = useTypedCheckout({ address, cartItems, couponCode: activeCoupon ? activeCoupon.code : '' });
  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

  // Shipping: Delhivery's price for this cart's parcel to the delivery PIN code, asked from the server
  // whenever the cart or the PIN code changes (the server charges the same price at payment)
  const deliveryPin = /^[1-9]\d{5}$/.test(address.pincode || '') ? address.pincode : '';
  const quoteKey = deliveryPin ? `${deliveryPin}#${address.state || ''}#${cartItems.map((item) => `${item.id}:${item.weight}:${item.quantity}`).join('|')}` : '';
  const [shippingAnswer, setShippingAnswer] = useState({ key: '', status: 'idle' }); // status: ready | failed
  useEffect(() => {
    if (!quoteKey) return undefined;
    let cancelled = false;
    // Everything the request needs is in the key, so the price is asked again exactly when it changes
    const [pincode, state, lines] = quoteKey.split('#');
    const items = lines.split('|').filter(Boolean).map((line) => {
      const [id, weight, quantity] = line.split(':');
      return { id: Number(id), weight, quantity: Number(quantity) };
    });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${API_URL}/api/payment/shipping-quote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items, pincode, state })
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        setShippingAnswer(res.ok
          ? { key: quoteKey, status: 'ready', shipping: data.shipping, grams: data.grams, courier: data.courier, contents: data.contents, packing: data.packing, stepTop: data.stepTop }
          : { key: quoteKey, status: 'failed', error: data.error || 'We couldn’t work out the shipping charge just now. Please try again.' });
      } catch {
        if (!cancelled) setShippingAnswer({ key: quoteKey, status: 'failed', error: 'We couldn’t work out the shipping charge. Please check your internet connection.' });
      }
    }, 300); // waits for the typing to stop
    return () => { cancelled = true; clearTimeout(timer); };
  }, [quoteKey, API_URL]);
  // none: no PIN code yet; loading: asking for this cart and PIN code
  const shippingStatus = !quoteKey ? 'none' : shippingAnswer.key === quoteKey ? shippingAnswer.status : 'loading';
  const shippingCharge = shippingStatus === 'ready' ? shippingAnswer.shipping : 0;
  const totalWithoutCoupon = Math.round(cartTotal + shippingCharge);
  // Scrolls just enough to show the pay button clear of the fixed bar at the top and, at the bottom,
  // of the phone menu and the WhatsApp button; if the whole order summary fits, it is all shown
  const showPayButton = (smooth = true) => {
    const button = document.getElementById('pay-button');
    const summary = document.getElementById('order-summary');
    if (!button || !summary) return;
    const top = 96; // fixed navbar
    const bottom = window.matchMedia('(max-width: 767px)').matches ? 140 : 110; // bottom menu + WhatsApp
    const room = window.innerHeight - top - bottom;
    const buttonBox = button.getBoundingClientRect();
    const summaryBox = summary.getBoundingClientRect();
    let delta = 0;
    if (summaryBox.bottom - summaryBox.top <= room) {
      // Everything fits: keep the summary's top in view and its bottom above the floating buttons
      if (summaryBox.top < top) delta = summaryBox.top - top;
      else if (summaryBox.bottom > window.innerHeight - bottom) delta = summaryBox.bottom - (window.innerHeight - bottom);
    } else {
      delta = buttonBox.bottom - (window.innerHeight - bottom); // the button just above the floating buttons, summary above it
    }
    // To a fixed position (not "by" an amount), so a second call can't add to a scroll still running
    if (Math.abs(delta) > 1) window.scrollTo({ top: window.scrollY + delta, behavior: smooth ? 'smooth' : 'auto' });
    // Safety net: if the page moved on meanwhile (content still settling) and the pay button isn't on
    // screen after the smooth scroll, go straight there
    if (smooth) {
      setTimeout(() => {
        const box = document.getElementById('pay-button')?.getBoundingClientRect();
        if (box && (box.top < top || box.bottom > window.innerHeight)) showPayButton(false);
      }, 700);
    }
  };

  // Closes the address form and, before the browser draws anything, moves the page to the summary.
  // (The page gets much shorter when the form closes; left to itself the browser would show the
  // footer for a moment.)
  const closeAddressForm = () => {
    flushSync(() => setIsEditingAddress(false));
    if (isDesktop) {
      // The summary (with the pay button) stays on screen beside it; bring the saved address into view
      const card = document.getElementById('address-card')?.getBoundingClientRect();
      if (card && card.top < 96) window.scrollTo({ top: window.scrollY + card.top - 110, behavior: 'auto' });
      return;
    }
    showPayButton(false);
  };

  // While notes above the pay button fold away, scrolls up as much as they shrink, frame by frame, so
  // the button (and everything below it) stays still. Without this the page, getting shorter near
  // its end, would slide the footer into view. Then shows the button, as showPayButton does.
  const holdPayButtonWhileFolding = (ms) => {
    const button = document.getElementById('pay-button');
    if (!button) return;
    const startTop = button.getBoundingClientRect().top;
    const end = performance.now() + ms;
    const hold = () => {
      const moved = button.getBoundingClientRect().top - startTop;
      if (Math.abs(moved) > 0.5) window.scrollTo({ top: window.scrollY + moved, behavior: 'auto' });
      if (performance.now() < end) requestAnimationFrame(hold);
      else showPayButton();
    };
    requestAnimationFrame(hold);
  };

  const removeCoupon = () => {
    const hadProblem = Boolean(shownCouponProblem);
    setLastCoupon(appliedCoupon);
    setAppliedCoupon(null);
    setCouponProblem((problem) => problem && { ...problem, removed: true });
    if (hadProblem) {
      toast.success(`Coupon removed. Your total is now ${rupees(totalWithoutCoupon)}.`, { duration: 4000 });
      holdPayButtonWhileFolding(350); // the notes fold away in 300 ms
    }
  };

  // The server makes the final decision (STARTER only on a first order, checked by email and mobile
  // number at payment); the minimum order is checked here too, so the hint comes straight away.
  const applyCoupon = (coupon) => {
    if (coupon.minSubtotal && cartTotal < coupon.minSubtotal) {
      setCouponError(`${coupon.code} is for orders of ${rupees(coupon.minSubtotal)} or more. Add ${rupees(Math.ceil(coupon.minSubtotal - cartTotal))} more to use it.`);
      return;
    }
    setAppliedCoupon(coupon);
    setCouponCode('');
    setCouponError('');
  };

  // Initialize address state whenever the user loads or changes (adjusting state during render,
  // instead of in an effect, avoids an extra render pass)
  const [addressSourceUser, setAddressSourceUser] = useState(undefined);
  if (addressSourceUser !== user) {
    setAddressSourceUser(user);
    const saved = savedAddressState(user);
    const draft = loadAddressDraft(user);
    // Logging in part-way: what was typed as a guest fills the gaps of an incomplete saved address
    const guestDraft = user && saved.editing ? loadAddressDraft(null) : null;
    const startAddress = { ...EMPTY_ADDRESS, ...guestDraft?.fields, ...saved.fields, ...draft?.fields };
    // No PIN code yet: start with the one checked on a product page (the form then finds the city and state)
    if (!startAddress.pincode) startAddress.pincode = startingDeliveryPin();
    setAddress(startAddress);
    setIsEditingAddress(draft ? Boolean(draft.editing) : saved.editing);
  }

  // Keeps the typed address (see loadAddressDraft)
  useEffect(() => {
    if (addressSourceUser !== user) return;
    if (user && !isEditingAddress) {
      forgetAddressDraft(user);
      return;
    }
    try {
      localStorage.setItem(addressDraftKey(user), JSON.stringify({ fields: address, editing: isEditingAddress }));
    } catch { /* storage full or blocked: nothing kept */ }
  }, [address, isEditingAddress, user, addressSourceUser]);

  // Marks the boxes that still need something and moves to the first; false when there are any
  const checkAddress = () => {
    const problems = addressProblems(address);
    if (Object.keys(problems).length === 0) return true;
    setShowAddressProblems(true);
    setIsEditingAddress(true);
    const message = addressCheckMessage(address);
    toast(
      <div className="text-left">
        <p className="font-bold text-gray-900">{message.title}</p>
        {message.lines.map((line) => <p key={line} className="mt-0.5 text-sm text-gray-600">{line}</p>)}
        <p className="mt-1 text-xs text-gray-400">The boxes are marked in red.</p>
      </div>,
      {
        id: 'address-check', // pressing the button again replaces it instead of stacking a second one
        icon: <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />,
        position: 'top-center',
        duration: 5000,
        style: { marginTop: '72px', maxWidth: '420px', padding: '12px 14px', borderRadius: '14px', background: '#fff', borderLeft: '4px solid #ef4444', boxShadow: '0 10px 30px rgba(0,0,0,0.12)' }
      }
    );
    focusFirstAddressProblem(problems);
    return false;
  };

  const handleSaveAddress = async () => {
    if (!checkAddress()) return false;
    
    const addressString = JSON.stringify(address);
    
    const token = localStorage.getItem('token');
    if (!token) {
      toast.error('Your session has expired. Please log in again.', {
        style: { borderRadius: '10px', background: '#333', color: '#fff' }
      });
      navigate('/login');
      return false;
    }

    setIsSavingAddress(true);
    try {
      const res = await fetch(`${API_URL}/api/auth/update-address`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ address: addressString }),
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      forgetAddressDraft(user); // saved to the account now (and the form mustn't reopen from it)
      updateAddress(addressString); // Update the React context and localStorage
      closeAddressForm();
      return true;
    } catch (error) {
      toast.error('Failed to save address: ' + error.message, {
        style: { borderRadius: '10px', background: '#333', color: '#fff' }
      });
      return false;
    } finally {
      setIsSavingAddress(false);
    }
  };

  const handleCheckout = async () => {
    // 1. Validate Address Completion
    if (!checkAddress()) return;

    // 2. Must save address if currently editing and user is logged in
    if (isEditingAddress && user) {
      const saved = await handleSaveAddress();
      if (!saved) return; 
    }

    // 3. Final validation check
    if (!address.houseNo) {
       toast.error('A shipping address is required to proceed.', {
         style: { borderRadius: '10px', background: '#333', color: '#fff' }
       });
       setIsEditingAddress(true);
       return;
    }

    // 4. Initiate Razorpay Checkout
    // The server recalculates prices, discounts and shipping; we never send them.
    const checkoutItems = cartItems.map(item => ({
      id: item.id,
      weight: item.weight,
      quantity: item.quantity
    }));
    const metaEventId = checkoutStarted();
    setIsProcessing(true);
    try {
      const isLoaded = await loadRazorpayScript();
      if (!isLoaded) {
        throw new Error('Could not load Razorpay payment helper script.');
      }

      // The server identifies the buyer from the session token (guests send none)
      const checkoutHeaders = { 'Content-Type': 'application/json' };
      const token = localStorage.getItem('token');
      if (user && token) {
        checkoutHeaders['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch(`${API_URL}/api/payment/create-razorpay-order`, {
        method: 'POST',
        headers: checkoutHeaders,
        body: JSON.stringify({
          items: checkoutItems, // Only id/weight/quantity: the server prices everything
          address: JSON.stringify(address), // Use the fresh local state!
          couponCode: activeCoupon ? activeCoupon.code : '',
          meta: metaBrowserIds(metaEventId), // for the server-side Meta events (Conversions API)
          source: visitSource() // UTM source / medium / campaign, for the orders report
        }),
      });
      
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      typedCheckout.payOpened();
      
      // Open Razorpay Checkout modal
      let paid = false;
      let failure = null;
      const options = {
        key: data.keyId,
        amount: data.amount,
        currency: data.currency,
        name: 'Idukki Origins',
        // Shown in the Razorpay window and as the note in the customer's UPI app. UPI apps strip
        // punctuation and cut long notes, so keep it to short plain words.
        description: 'Thanks for choosing Idukki Origins',
        image: '/images/logo.jpg',
        order_id: data.orderId,
        // Stock is reserved for 30 minutes; close the payment window before the reservation ends
        timeout: 25 * 60,
        handler: async function (response) {
          paid = true;
          setIsProcessing(true);
          // Only the payment proof: the server already stored the cart, address and buyer.
          // A dropped connection is tried again; the payment webhook records the order in any case.
          const proof = JSON.stringify({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature
          });
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              const confirmRes = await fetch(`${API_URL}/api/payment/confirm-razorpay-order`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: proof
              });
              const confirmData = await confirmRes.json().catch(() => ({}));
              if (confirmRes.ok && !confirmData.error) {
                rememberDeliveryPin(address.pincode); // product pages then show delivery dates for this PIN code
                forgetCheckoutEvent(); // the next order is a new checkout
                clearCart();
                navigate('/success', { state: { order: confirmData.order } });
                return;
              }
              if (confirmRes.status < 500) break; // the server answered: trying again won't change it
            } catch { /* no connection: try again */ }
            if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 2000));
          }
          // The money has been taken but the order couldn't be confirmed here: reassure, don't alarm
          setIsProcessing(false);
          setPaymentNotice({ kind: 'paid', paymentId: response.razorpay_payment_id });
        },
        modal: {
          // Closed without paying (or after a failed try): say what happened and that the cart is kept
          ondismiss: () => {
            if (paid) return;
            setPaymentNotice(failure !== null ? { kind: 'failed', reason: failure } : { kind: 'cancelled' });
          }
        },
        prefill: {
          name: address.fullName,
          email: address.email,
          contact: address.mobileNumber
        },
        theme: {
          color: '#0b5137' // the site's green (index.css)
        }
      };

      const rzp = new window.Razorpay(options);
      // Razorpay shows the failure itself and lets the customer try again in the same window;
      // the reason is kept for the note shown if they then close it
      rzp.on('payment.failed', (event) => { failure = event?.error?.description || ''; });
      setPaymentNotice(null);
      rzp.open();
      
    } catch (error) {
      console.error(error);
      if (activeCoupon && error.message.includes(activeCoupon.code)) {
        const firstOrder = /first order/i.test(error.message);
        setCouponProblem({
          code: activeCoupon.code,
          title: `${activeCoupon.code} can't be used on this order`,
          message: firstOrder
            ? `${activeCoupon.code} is for first orders only, and we found an earlier order with your email or mobile number. Remove the coupon to continue.`
            : error.message
        });
        // Bring the explanation into view (on phones the pay button is far from the coupon box)
        setTimeout(() => document.getElementById('coupon-problem')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 320); // once it has folded open
        return;
      }
      toast.error('Checkout Failed: ' + error.message, {
        duration: 5000,
        style: { borderRadius: '10px', background: '#333', color: '#fff' }
      });
    } finally {
      setIsProcessing(false);
    }
  };

  // Shipping address: the saved address with an Edit button, or the form (see useIsDesktop for where)
  const addressSection = (
    <div
      id="address-card"
      className={isDesktop
        ? 'bg-white shadow-md rounded-2xl border border-gray-100 p-6 scroll-mt-28'
        : 'mb-8 border border-gray-100 rounded-xl p-3 sm:p-4 bg-gray-50'}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-bold text-gray-900 flex items-center">
          <MapPin size={18} className="mr-2 text-emerald-600" />
          Shipping Address
        </h3>
        {!isEditingAddress && (
          <button onClick={() => setIsEditingAddress(true)} className="text-emerald-600 hover:text-emerald-700 text-sm font-bold flex items-center">
            <Edit2 size={14} className="mr-1" /> Edit
          </button>
        )}
      </div>

      {isEditingAddress ? (
        <div className="space-y-4">
          {!user && (
            <div className="mb-4 text-sm text-gray-700 bg-emerald-50/50 border border-emerald-100 p-3.5 rounded-xl">
              <p className="font-bold text-emerald-800 mb-1">Checking out as a Guest</p>
              <p className="mb-2 leading-relaxed">Save addresses and track orders in real time by logging in.</p>
              <Link to="/login?redirect=cart" className="text-emerald-700 font-black hover:underline">
                Login or Create Account →
              </Link>
            </div>
          )}
          {/* onChange here hears every box the customer fills in: typed, pasted or filled in by the
              phone or browser. Not what the page puts in itself (a saved address, city from the PIN). */}
          <div onChange={() => typedCheckout.typed(addressStarted())}>
            <AddressForm value={address} onChange={setAddress} showProblems={showAddressProblems} />
          </div>
          
          {/* Guests go straight to the pay button: their address is checked there, nothing to save */}
          {user && (
            <button
              onClick={handleSaveAddress} // closes the form itself once saved, and moves the page to the summary
              disabled={isSavingAddress}
              className="w-full !mt-6 bg-emerald-600 text-white font-bold py-4 px-4 rounded-xl text-lg hover:bg-emerald-800 transition-colors flex items-center justify-center disabled:opacity-50 shadow-md"
            >
              {isSavingAddress ? 'Saving...' : <><Check size={20} className="mr-2" /> Save & Deliver Here</>}
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white p-4 rounded-xl border border-emerald-100 text-sm text-gray-700 shadow-sm">
          <p className="font-bold text-gray-900 mb-1">{address.fullName}</p>
          <p className="mb-1">{address.houseNo}, {address.area}</p>
          {address.landmark && <p className="mb-1 text-gray-500 text-xs">Landmark: {address.landmark}</p>}
          <p className="mb-2">{address.city}, {address.state} - {address.pincode}</p>
          <p className="font-medium text-gray-900 flex items-center mb-1">
            <span className="text-gray-500 font-normal mr-2">Phone:</span> {address.mobileNumber}
          </p>
          <p className="font-medium text-gray-900 flex items-center">
            <span className="text-gray-500 font-normal mr-2">Email:</span> {address.email}
          </p>
        </div>
      )}
    </div>
  );

  if (cartItems.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 text-center">
        <h2 className="text-3xl font-bold text-gray-900 mb-6">Your Cart is Empty</h2>
        <p className="text-gray-500 mb-8">Looks like you haven't added any spices yet.</p>
        <Link to="/shop" className="inline-block bg-emerald-600 hover:bg-emerald-800 text-white font-bold py-3 px-8 rounded-full transition-colors duration-200">
          Start Shopping
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <h1 className="text-3xl font-bold text-gray-900 mb-8">Your Cart</h1>
      <div className="flex flex-col lg:flex-row gap-8">
        
        {/* Cart Items */}
        <div className="flex-grow space-y-6">
          <div className="bg-white shadow rounded-lg overflow-hidden border border-gray-100">
            <ul className="divide-y divide-gray-100">
              {cartItems.map((item) => {
                const itemId = item.cartItemId || item.id;
                const saving = packSaving(item);
                return (
                <li key={itemId} className="p-4 sm:p-6 flex items-center gap-4 sm:gap-6">
                  <img src={thumbSrc(item.images ? item.images[0] : item.image)} onError={onThumbError(item.images ? item.images[0] : item.image)} alt={item.name} className="w-20 h-20 object-cover rounded-xl shadow-sm shrink-0" />
                  {/* Beside the photo: name and price, then quantity (one row from the sm breakpoint) */}
                  <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base sm:text-lg font-bold text-gray-900 leading-snug">{item.name} <span className="text-sm text-gray-500 font-normal">({item.weight || '100g'})</span></h3>
                      <p className="text-emerald-600 font-bold">
                        {saving && <span className="mr-2 text-sm font-normal text-gray-400 line-through">{rupees(saving.fullPrice)}</span>}
                        {rupees(item.price)}
                        {saving && <span className="ml-2 px-1.5 py-0.5 text-xs bg-amber-100 text-amber-800 font-bold rounded align-middle">{saving.percent}% off</span>}
                      </p>
                      {stockProblem(item) && <p className="text-sm font-semibold text-red-600 mt-1" role="alert">{stockProblem(item)}</p>}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden">
                        <button onClick={() => updateQuantity(itemId, item.quantity - 1)} aria-label={`Decrease ${item.name} quantity`} className="p-1.5 sm:p-2 bg-gray-50 hover:bg-gray-100 text-gray-600 transition-colors"><Minus size={16} /></button>
                        <span className="px-3 sm:px-4 font-bold text-gray-900">{item.quantity}</span>
                        <button onClick={() => updateQuantity(itemId, item.quantity + 1)} disabled={!canAddMore(item)} aria-label={canAddMore(item) ? `Increase ${item.name} quantity` : `No more ${item.name} in stock`} title={canAddMore(item) ? undefined : 'No more in stock'} className="p-1.5 sm:p-2 bg-gray-50 hover:bg-gray-100 text-gray-600 transition-colors disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-gray-50"><Plus size={16} /></button>
                      </div>
                      <button onClick={() => removeFromCart(itemId)} aria-label={`Remove ${item.name}`} className="text-red-500 hover:text-red-600 p-1.5 sm:p-2 transition-colors bg-red-50 rounded-lg">
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </div>
                </li>
              )})}
            </ul>
            {cartSavings(cartItems) > 0 && (
              <p className="px-4 sm:px-6 py-3 border-t border-gray-100 bg-amber-50 text-sm font-semibold text-amber-800">You saved {rupees(cartSavings(cartItems))} with bigger packs</p>
            )}
          </div>

          {isDesktop && addressSection}

          {/* Coupon Code Section */}
          <div className="p-5 bg-white border border-gray-100 rounded-2xl shadow-md">
            <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider opacity-70">Have a Coupon?</h3>
            {appliedCoupon && !activeCoupon ? (
              // Applied, then the cart went below the coupon's minimum: not used until it is back up
              <div className="flex items-center justify-between gap-3 bg-amber-50 text-amber-800 p-3 rounded-xl text-sm font-bold border border-amber-200">
                <span>Add {rupees(Math.ceil(appliedCoupon.minSubtotal - cartTotal))} more to use {appliedCoupon.code} (orders of {rupees(appliedCoupon.minSubtotal)} or more).</span>
                <button
                  onClick={() => setAppliedCoupon(null)}
                  className="text-xs bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors shrink-0"
                >
                  Remove
                </button>
              </div>
            ) : shownCouponProblem ? (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-xl" role="alert">
                <p className="font-black text-sm flex items-center gap-2"><Info size={18} className="shrink-0 text-amber-600" /> {shownCouponProblem.title}</p>
                <p className="text-sm mt-1.5 leading-relaxed">{shownCouponProblem.message}</p>
                <button
                  onClick={removeCoupon}
                  className="mt-3 text-sm bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold px-4 py-2 rounded-lg cursor-pointer transition-colors"
                >
                  Remove coupon
                </button>
              </div>
            ) : appliedCoupon ? (
              <div className="flex items-center justify-between bg-emerald-700 text-white p-3 rounded-xl text-sm font-black">
                <span>Coupon Applied: {appliedCoupon.code} (-{rupees(appliedCoupon.discount)})</span>
                <button 
                  onClick={removeCoupon} 
                  className="text-xs bg-white hover:bg-emerald-50 text-emerald-950 font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors"
                >
                  Remove Coupon
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex space-x-3">
                  <input
                    type="text"
                    placeholder="Enter code (e.g. STARTER)"
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value);
                      setCouponError('');
                    }}
                    className="flex-grow p-3 border border-gray-300 rounded-xl text-sm uppercase outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    onClick={() => {
                      const matched = AVAILABLE_COUPONS.find(c => c.code === couponCode.trim().toUpperCase());
                      if (matched) {
                        applyCoupon(matched);
                      } else if (!couponCode.trim()) {
                        setCouponError('Please enter a coupon code.');
                      } else {
                        setCouponError('Invalid coupon code.');
                      }
                    }}
                    className="bg-emerald-600 hover:bg-emerald-800 text-white font-bold px-6 py-3 rounded-xl text-sm cursor-pointer transition-colors shadow-md shadow-emerald-600/10"
                  >
                    Apply
                  </button>
                </div>
                {couponError && <p className="text-xs text-red-500 font-bold">{couponError}</p>}
                
                {/* Available Coupons list (Zomato/Swiggy style) */}
                <div className="pt-4 border-t border-gray-200">
                  <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-3">Available Coupons</h4>
                  <div className="space-y-3">
                    {AVAILABLE_COUPONS.filter((coupon) => !coupon.hidden).map((coupon) => (
                      <div 
                        key={coupon.code} 
                        className="flex items-center justify-between p-3.5 bg-emerald-50/20 border border-dashed border-emerald-200 rounded-2xl hover:bg-emerald-50/40 transition-all duration-200 group"
                      >
                        <div className="space-y-1">
                          <span className="inline-block bg-emerald-700 text-white text-[10px] font-black tracking-widest px-2.5 py-1 rounded-md uppercase">
                            {coupon.code}
                          </span>
                          <p className="text-xs text-gray-500 font-bold leading-relaxed pr-4">{coupon.description}</p>
                        </div>
                        <button
                          onClick={() => applyCoupon(coupon)}
                          className="text-xs font-black text-white bg-emerald-700 hover:bg-emerald-800 py-2 px-5 rounded-xl cursor-pointer transition-all duration-200 shrink-0 shadow-sm hover:shadow-md"
                        >
                          Apply
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Checkout & Address Column */}
        <div className="lg:w-[400px] shrink-0">
          <div id="order-summary" className="bg-white shadow-xl rounded-2xl p-4 sm:p-6 border border-gray-100 sticky top-24 scroll-mt-24">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Order Summary</h2>
            
            {!isDesktop && addressSection}

            {/* Total Section */}
            {(() => {
              const discountedSubtotal = Math.max(0, cartTotal - (activeCoupon && !shownCouponProblem ? activeCoupon.discount : 0)); // a refused coupon takes nothing off
              const finalTotal = Math.round(discountedSubtotal + shippingCharge); // same sum as the server (backend/utils/pricing.js withShipping)
              const weightText = gramsText;
              const parcel = weightText(shippingAnswer.grams);
              // Delhivery charges by weight step (500 g, then 1 kg): what still fits in this parcel's step
              // for the same shipping. Shown only when at least the smallest pack (100 g) fits.
              const roomGrams = shippingAnswer.stepTop ? shippingAnswer.stepTop - shippingAnswer.grams : 0;

              return (
                <div className="space-y-3 mb-6">
                  <div className="flex justify-between gap-4 text-gray-600 font-medium">
                    <span>
                      Subtotal
                    </span>
                    <span>{rupees(cartTotal)}</span>
                  </div>
                  <div className="flex justify-between gap-4 text-gray-600 font-medium">
                    <span>
                      Shipping
                      {/* India Post where Delhivery doesn't deliver (same price) */}
                      {shippingStatus === 'ready' && <span className="block text-xs font-normal text-gray-400">{shippingAnswer.courier === 'india-post' ? 'India Post' : 'Delhivery'}, {parcel} parcel</span>}
                      {shippingStatus === 'ready' && shippingAnswer.packing > 0 && <span className="block text-xs font-normal text-gray-400">{weightText(shippingAnswer.contents)} of packs + {weightText(shippingAnswer.packing)} packaging</span>}
                    </span>
                    <span className="text-right">
                      {shippingStatus === 'ready' && rupees(shippingCharge)}
                      {shippingStatus === 'loading' && <span className="text-sm text-gray-400">Working it out...</span>}
                      {shippingStatus === 'none' && <span className="text-sm text-gray-400">Added once you enter your PIN code</span>}
                      {shippingStatus === 'failed' && <span className="text-sm text-gray-400">Not available</span>}
                    </span>
                  </div>
                  {shippingStatus === 'ready' && roomGrams >= 100 && (
                    <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
                      You can add up to {weightText(roomGrams)} more and pay the same shipping charge.
                    </p>
                  )}
                  {shippingStatus === 'failed' && (
                    <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" role="alert">{shippingAnswer.error}</p>
                  )}
                  {/* !mt-0 / pt-3: the row's spacing folds away with it */}
                  <div className="!mt-0">
                    <Collapse open={Boolean(activeCoupon)}>
                      {discountCoupon && (
                        <div className={`pt-3 flex justify-between font-black ${shownCouponProblem ? 'text-gray-400 line-through' : 'text-emerald-600'}`}>
                          <span>Discount ({discountCoupon.code})</span>
                          <span>-{rupees(discountCoupon.discount)}</span>
                        </div>
                      )}
                    </Collapse>
                  </div>
                  {/* Prices include GST; the GST amounts are on the invoice */}
                  <p className="text-gray-400 text-xs">Inclusive of all taxes.</p>
                  <div className="border-t border-gray-200 pt-4 flex justify-between items-end">
                    <span className="text-lg font-bold text-gray-900">
                      Total
                      {shippingStatus !== 'ready' && <span className="block text-xs font-normal text-gray-400">plus shipping</span>}
                    </span>
                    <span className="text-3xl font-black text-emerald-600">
                      {rupees(finalTotal)}
                    </span>
                  </div>
                </div>
              );
            })()}

            <Collapse open={Boolean(shownCouponProblem)}>
              {couponProblem && (
                <div className="pb-4">
                  <div id="coupon-problem" className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-xl" role={shownCouponProblem ? 'alert' : undefined}>
                    <p className="font-black text-sm flex items-center gap-2"><Info size={18} className="shrink-0 text-amber-600" /> {couponProblem.title}</p>
                    <p className="text-sm mt-1.5 leading-relaxed">{couponProblem.message}</p>
                    <button
                      onClick={removeCoupon}
                      className="mt-3 w-full text-sm bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold px-4 py-2.5 rounded-lg cursor-pointer transition-colors"
                    >
                      Remove coupon
                    </button>
                  </div>
                </div>
              )}
            </Collapse>

            <DeliveryNote className="mb-4" pincode={address.pincode} city={address.city} />

            {paymentNotice && <PaymentNotice notice={paymentNotice} />}

            <button 
              id="pay-button"
              onClick={handleCheckout} 
              disabled={isProcessing || isSavingAddress || Boolean(shownCouponProblem) || shippingStatus === 'loading' || paymentNotice?.kind === 'paid'}
              className={`w-full bg-emerald-600 hover:bg-emerald-800 text-white font-bold py-4 px-4 rounded-xl flex items-center justify-center transition-transform duration-200 transform hover:scale-[1.02] shadow-lg disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 ${isProcessing ? 'opacity-70 cursor-not-allowed' : ''}`}
            >
              {isProcessing ? 'Connecting...' : (
                <>
                  {!user ? 'Checkout as Guest' : 'Proceed to Payment'} 
                  <ArrowRight size={20} className="ml-2" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
