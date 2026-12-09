// The PIN code the product page's "Check delivery date" box starts with, so a returning customer
// sees their delivery date without typing. All read from this browser's storage:
//   1. the PIN code of their last order here, or the last one they checked (whichever came later)
//   2. a logged-in customer's saved delivery address (kept by AuthContext as 'user')
//   3. a guest's checkout address, which the cart keeps for their next order (Cart.jsx)
import { isValidPincode } from './deliveryEstimate';

const PIN_KEY = 'deliveryPin';

const read = (key) => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const pincodeOf = (json, pick) => {
  try { return String(pick(JSON.parse(json)) || '').trim(); } catch { return ''; }
};

export function startingDeliveryPin() {
  const candidates = [
    read(PIN_KEY),
    pincodeOf(read('user'), (user) => JSON.parse(user?.address || 'null')?.pincode),
    pincodeOf(read('checkout_address_guest'), (draft) => draft?.fields?.pincode)
  ];
  return candidates.map((pin) => String(pin || '').trim()).find(isValidPincode) || '';
}

// Called when a PIN code is checked on a product page, and when an order is placed
export function rememberDeliveryPin(pincode) {
  const pin = String(pincode || '').trim();
  if (!isValidPincode(pin)) return;
  try { localStorage.setItem(PIN_KEY, pin); } catch { /* storage blocked */ }
}
