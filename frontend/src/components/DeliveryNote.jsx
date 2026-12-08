import { useEffect, useState } from 'react';
import { Truck } from 'lucide-react';
import { estimateDelivery, estimateFromTransitDays, deliveryRangeText, isValidPincode } from '../utils/deliveryEstimate';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// Estimated delivery date for the customer's PIN code, in the cart under the pay button: Delhivery's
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
    <p className={`flex items-start gap-2 text-sm text-gray-600 leading-snug ${className}`}>
      <Truck size={18} className="shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
      <span>
        <strong className="text-gray-900">Estimated delivery: {deliveryRangeText(estimate)}</strong>
        {' '}to {String(city || '').trim() || 'PIN'} {pin}
      </span>
    </p>
  );
}
