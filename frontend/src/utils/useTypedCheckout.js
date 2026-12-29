import { useCallback, useEffect, useRef } from 'react';
import { normalizeIndianMobile } from './phone';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAUSE_MS = 3000; // sent this long after the typing stops

// Customers who fill in their address but never press pay: once there is a full mobile number or an
// email address, what they typed and their cart are sent to the server, for the Abandoned Checkout
// list in the dashboard ("Did not press pay"; see /typed-checkout in backend/routes/payment.js and
// Section 1 of the Privacy Policy). Sent after a pause in the typing and when they leave the page.
// Only what the customer types counts: typed(eventId) is called when they do, not when the page
// itself fills the boxes from a saved address.
export default function useTypedCheckout({ address, cartItems, couponCode }) {
  const checkoutId = useRef(''); // the checkout's event ID (see startCheckoutEvent in Cart.jsx)
  const latest = useRef(''); // what there is to send; empty until the customer can be contacted
  const sent = useRef('');

  const send = useCallback(() => {
    if (!checkoutId.current || !latest.current || latest.current === sent.current) return;
    sent.current = latest.current;
    let token = null;
    try { token = localStorage.getItem('token'); } catch { /* storage blocked */ }
    fetch(`${API_URL}/api/payment/typed-checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ eventId: checkoutId.current, ...JSON.parse(latest.current) }),
      keepalive: true // still sent if the customer leaves the page
    }).catch(() => {}); // the checkout goes on without it
  }, []);

  useEffect(() => {
    const canContact = Boolean(normalizeIndianMobile(address.mobileNumber)) || EMAIL_REGEX.test((address.email || '').trim());
    latest.current = canContact && cartItems.length > 0
      ? JSON.stringify({ address, items: cartItems.map(({ id, weight, quantity }) => ({ id, weight, quantity })), couponCode })
      : '';
    const timer = setTimeout(send, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [address, cartItems, couponCode, send]);

  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') send(); };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', send);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', send);
      send(); // gone to another page of the shop
    };
  }, [send]);

  const typed = useCallback((eventId) => { checkoutId.current = eventId; }, []);
  // The payment window opened: the server has the whole checkout now, so this is not sent again
  const payOpened = useCallback(() => { sent.current = latest.current; }, []);
  return { typed, payOpened };
}
