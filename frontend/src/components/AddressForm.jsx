import { useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { INDIAN_STATES, INDIAN_UNION_TERRITORIES } from '../utils/indianStates';
import { normalizeIndianMobile } from '../utils/phone';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const inputClass = 'w-full p-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none';
const PINCODE_REGEX = /^[1-9]\d{5}$/;

// Shipping address fields (India only), used at checkout (Cart) and in Profile. `value` holds the
// address fields; onChange is a React state setter (it also gets update functions).
// Kept short: typing the PIN code fills in city and state (looked up on the server, from India
// Post), the state shows as one line until changed, there is no country (India only), and the
// landmark field opens on request. On wide forms mobile and email share a row.
export default function AddressForm({ value, onChange }) {
  const set = (field) => (e) => onChange({ ...value, [field]: e.target.value });
  const mobile = value.mobileNumber || '';
  const pincode = value.pincode || '';

  const [lookup, setLookup] = useState({ pin: '', status: 'idle', places: [] }); // idle | loading | found | notFound | failed
  const [editingState, setEditingState] = useState(false);
  const [showLandmark, setShowLandmark] = useState(false);
  const lastPin = useRef(''); // answers for an older PIN (typed over since) are ignored

  // Runs when the customer types or pastes a full PIN code (a saved address isn't looked up again)
  const lookUpPincode = async (pin) => {
    lastPin.current = pin;
    setLookup({ pin, status: 'loading', places: [] });
    try {
      const res = await fetch(`${API_URL}/api/payment/pincode/${pin}`);
      if (lastPin.current !== pin) return;
      if (!res.ok) {
        setLookup({ pin, status: res.status === 404 ? 'notFound' : 'failed', places: [] });
        return;
      }
      const found = await res.json();
      if (lastPin.current !== pin) return;
      setLookup({ pin, status: 'found', places: found.places || [] });
      // A new PIN code means a new city and state; the customer can still edit them afterwards
      onChange((current) => ({ ...current, ...(found.city && { city: found.city }), ...(found.state && { state: found.state }) }));
      if (found.state) setEditingState(false);
    } catch {
      if (lastPin.current === pin) setLookup({ pin, status: 'failed', places: [] });
    }
  };

  const changePincode = (e) => {
    const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
    onChange({ ...value, pincode: pin });
    if (PINCODE_REGEX.test(pin) && pin !== pincode) lookUpPincode(pin);
  };

  const lookupNow = lookup.pin === pincode ? lookup.status : 'idle';
  // State: hidden until there is a full PIN code (it usually fills in from it), then one line;
  // the dropdown shows when the lookup couldn't give the state, or when the customer taps Change
  const showStateSelect = editingState || (!value.state && pincode.length === 6 && lookupNow !== 'loading');

  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-3">
        <input type="text" placeholder="Full Name (Required)" value={value.fullName || ''} onChange={set('fullName')} autoComplete="name" className={inputClass} />

        <div className="grid grid-cols-1 @md:grid-cols-2 gap-3">
          <div>
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="10-digit Mobile Number (Required)"
              aria-label="10-digit mobile number"
              value={mobile}
              onChange={(e) => {
                // Digits only; a pasted "+91 94467 20133" or "09446720133" becomes the 10 digits
                const digits = e.target.value.replace(/\D/g, '');
                onChange({ ...value, mobileNumber: digits.length > 10 ? (normalizeIndianMobile(digits) || digits.slice(0, 10)) : digits });
              }}
              aria-invalid={mobile.length > 0 && !normalizeIndianMobile(mobile)}
              aria-describedby="mobile-number-hint"
              className={`${inputClass} ${mobile.length === 10 && !normalizeIndianMobile(mobile) ? 'border-red-400' : ''}`}
            />
            {mobile.length === 10 && !normalizeIndianMobile(mobile) && (
              <p id="mobile-number-hint" className="text-xs text-red-600 mt-1">Indian mobile numbers start with 6, 7, 8 or 9.</p>
            )}
            {mobile.length > 0 && mobile.length < 10 && (
              <p id="mobile-number-hint" className="text-xs text-gray-400 mt-1">{10 - mobile.length} more digit{mobile.length === 9 ? '' : 's'}</p>
            )}
          </div>
          <input type="email" placeholder="Email (Required, for order updates)" value={value.email || ''} onChange={set('email')} autoComplete="email" className={inputClass} />
        </div>

        {/* PIN code first: it fills in the city and the state */}
        <div>
          <div className="grid grid-cols-2 gap-3">
            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
                placeholder="PIN code"
                aria-label="PIN code"
                value={pincode}
                onChange={changePincode}
                autoComplete="postal-code"
                aria-describedby="pincode-hint"
                className={`${inputClass} pr-8 ${lookupNow === 'notFound' ? 'border-amber-400' : ''}`}
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-emerald-600" aria-hidden="true">
                {lookupNow === 'loading' && <Loader2 size={16} className="animate-spin text-gray-400" />}
                {lookupNow === 'found' && <Check size={16} />}
              </span>
            </div>
            <input type="text" placeholder="City (Required)" aria-label="City" value={value.city || ''} onChange={set('city')} autoComplete="address-level2" className={inputClass} />
          </div>
          {lookupNow === 'notFound' && (
            <p id="pincode-hint" className="text-xs mt-1 text-amber-700" role="status">We couldn&apos;t find this PIN code. Please check it, or type the city and choose the state.</p>
          )}
          {lookupNow === 'idle' && pincode.length < 6 && !value.city && (
            <p id="pincode-hint" className="text-xs mt-1 text-gray-400">City and state fill in from your PIN code.</p>
          )}
        </div>

        {showStateSelect ? (
          <select
            aria-label="State (Required)"
            value={value.state || ''}
            onChange={(e) => { onChange({ ...value, state: e.target.value }); setEditingState(false); }}
            autoComplete="address-level1"
            className={`${inputClass} bg-white ${value.state ? 'text-gray-900' : 'text-gray-400'}`}
          >
            <option value="" disabled>State (Required)</option>
            <optgroup label="States">
              {INDIAN_STATES.map((state) => <option key={state} value={state} className="text-gray-900">{state}</option>)}
            </optgroup>
            <optgroup label="Union Territories">
              {INDIAN_UNION_TERRITORIES.map((state) => <option key={state} value={state} className="text-gray-900">{state}</option>)}
            </optgroup>
          </select>
        ) : value.state && (
          <div className="-mt-2 flex items-center gap-2 text-sm text-gray-700">
            <span><span className="text-gray-400">State:</span> <span className="font-semibold">{value.state}</span>, India</span>
            <button type="button" onClick={() => setEditingState(true)} className="text-xs font-bold text-emerald-700 hover:underline">Change</button>
          </div>
        )}

        <input type="text" placeholder="House No., Building Name (Required)" value={value.houseNo || ''} onChange={set('houseNo')} autoComplete="address-line1" className={inputClass} />
        {/* Suggests the post offices of the PIN code as areas; any text is fine */}
        <input
          type="text"
          placeholder="Road name, Area, Colony (Required)"
          value={value.area || ''}
          onChange={set('area')}
          autoComplete="address-line2"
          list={lookup.places.length > 0 && lookupNow === 'found' ? 'pincode-areas' : undefined}
          className={inputClass}
        />
        {lookupNow === 'found' && lookup.places.length > 0 && (
          <datalist id="pincode-areas">
            {lookup.places.map((place) => <option key={place} value={place} />)}
          </datalist>
        )}

        {showLandmark || value.landmark ? (
          <input type="text" placeholder="Landmark (Optional)" value={value.landmark || ''} onChange={set('landmark')} autoFocus={showLandmark && !value.landmark} className={inputClass} />
        ) : (
          <button type="button" onClick={() => setShowLandmark(true)} className="justify-self-start text-xs font-bold text-emerald-700 hover:underline">
            + Add a landmark (optional)
          </button>
        )}
      </div>
    </div>
  );
}
