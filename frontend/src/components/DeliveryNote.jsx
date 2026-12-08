import { useEffect, useState } from 'react';
import { Truck } from 'lucide-react';
import { estimateDelivery, estimateFromTransitDays, deliveryRangeText, isValidPincode } from '../utils/deliveryEstimate';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// Estimated delivery date for the customer's PIN code, in the cart just above the pay button: Delhivery's
// transit time plus our 2 working days of packing, or our own region estimate when Delhivery can't
// say. Shows nothing until a complete PIN code has been entered (and while Delhivery is asked).
export default function DeliveryNote({ className = '', pincode, city }) {
  const pin = String(pincode || '').trim();
  const [answer, setAnswer] = useState({ pin: '', transitDays: null }); // Delhivery's answer for `pin`

  useEffect(() => {
    if (!isValidPincode(pin)) return undefined;
    let current = true;
    fetch(`${API_URL}/api/payment/delivery-time/${pin}`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => {
        if (current) setAnswer({ pin, transitDays: Number(data?.transitDays) > 0 ? Number(data.transitDays) : null });
      });
    return () => { current = false; };
  }, [pin]);

  if (!isValidPincode(pin) || answer.pin !== pin) return null;
  const estimate = answer.transitDays ? estimateFromTransitDays(answer.transitDays) : estimateDelivery(pin);
  if (!estimate) return null;
  return (
    <div className={`flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 ${className}`} aria-live="polite">
      <span className="shrink-0 w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-sm">
        <Truck size={20} aria-hidden="true" />
      </span>
      <div className="min-w-0 leading-tight">
        <p className="text-[11px] font-black uppercase tracking-wider text-emerald-700">Estimated delivery</p>
        <p className="text-lg font-extrabold text-gray-900 mt-0.5">{deliveryRangeText(estimate)}</p>
        <p className="text-xs text-gray-600 mt-0.5">to {String(city || '').trim() || 'PIN'} {pin}</p>
      </div>
    </div>
  );
}
