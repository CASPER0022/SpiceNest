import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import DeliveryNote from './DeliveryNote';
import { isValidPincode } from '../utils/deliveryEstimate';
import { startingDeliveryPin, rememberDeliveryPin } from '../utils/deliveryPin';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// "Check delivery date" on the product page: the customer types a PIN code and sees the estimated
// delivery date, worked out the same way as at checkout (DeliveryNote: Delhivery's transit time
// plus our packing days, or our region estimate). The city comes from the PIN code lookup.
export default function DeliveryCheck({ className = '' }) {
  const [input, setInput] = useState(startingDeliveryPin);
  // idle | loading | found | notFound; a returning customer's PIN code (last order, last check or saved
  // address: utils/deliveryPin.js) is looked up as the page opens
  const [checked, setChecked] = useState(() => {
    const pin = startingDeliveryPin();
    return isValidPincode(pin) ? { pin, city: '', status: 'loading' } : { pin: '', city: '', status: 'idle' };
  });
  const [problem, setProblem] = useState('');

  const check = (pin) => {
    if (!isValidPincode(pin)) {
      setProblem('Please enter a valid 6-digit PIN code.');
      setChecked({ pin: '', city: '', status: 'idle' });
      return;
    }
    setProblem('');
    setChecked({ pin, city: '', status: 'loading' });
    lookUp(pin);
  };

  // Finds the PIN code's city; a PIN code India Post doesn't know gets a message instead of a date
  const lookUp = async (pin) => {
    let city = '';
    try {
      const res = await fetch(`${API_URL}/api/payment/pincode/${pin}`);
      if (res.status === 404) {
        setChecked({ pin, city: '', status: 'notFound' });
        return;
      }
      if (res.ok) city = (await res.json())?.city || '';
    } catch { /* no city then; the date still shows */ }
    rememberDeliveryPin(pin);
    setChecked({ pin, city, status: 'found' });
  };

  useEffect(() => {
    if (checked.status === 'loading') lookUp(checked.pin);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- only the saved PIN code, once

  const onSubmit = (e) => {
    e.preventDefault();
    check(input.trim());
  };

  return (
    <div className={`rounded-2xl border border-gray-200 p-4 ${className}`}>
      <form onSubmit={onSubmit}>
        <label htmlFor="delivery-pin" className="flex items-center gap-1.5 text-sm font-bold text-gray-900 mb-2">
          <MapPin size={16} className="text-emerald-600" aria-hidden="true" /> Check delivery date
        </label>
        <div className="flex gap-2">
          <input
            id="delivery-pin"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            placeholder="Enter PIN code"
            value={input}
            onChange={(e) => { setInput(e.target.value.replace(/\D/g, '').slice(0, 6)); setProblem(''); }}
            aria-invalid={Boolean(problem)}
            aria-describedby={problem ? 'delivery-pin-problem' : undefined}
            className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-base tracking-wide text-gray-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
          />
          <button
            type="submit"
            disabled={checked.status === 'loading'}
            className="shrink-0 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 px-5 py-2.5 text-sm font-bold text-white transition-colors cursor-pointer"
          >
            {checked.status === 'loading' ? 'Checking…' : 'Check'}
          </button>
        </div>
      </form>
      {problem && <p id="delivery-pin-problem" className="mt-2 text-sm text-rose-700" role="alert">{problem}</p>}
      {checked.status === 'notFound' && (
        <p className="mt-2 text-sm text-rose-700" role="status">We couldn’t find PIN code {checked.pin}. Please check it and try again.</p>
      )}
      {checked.status === 'found' && <DeliveryNote className="mt-3" pincode={checked.pin} city={checked.city} />}
    </div>
  );
}
