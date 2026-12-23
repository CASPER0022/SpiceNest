import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, AlertCircle } from 'lucide-react';
import { INDIAN_STATES, INDIAN_UNION_TERRITORIES } from '../utils/indianStates';
import { normalizeIndianMobile } from '../utils/phone';
import { addressProblems } from '../utils/address';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const PINCODE_REGEX = /^[1-9]\d{5}$/;

// Big, high-contrast boxes (16px text also stops phones zooming in when a box is tapped)
// tone: a problem (red), a warning (amber) or neither
const inputClass = (problem, warning = false) =>
  `w-full px-3.5 py-3 bg-white border-2 rounded-xl text-base text-gray-900 placeholder:text-gray-400 outline-none transition-colors focus:border-emerald-600 focus:ring-4 focus:ring-emerald-100 ${problem ? 'border-red-500' : warning ? 'border-amber-500' : 'border-gray-300'}`;

// A box with its name always shown above it (a placeholder disappears as soon as typing starts),
// an optional line of help under the name, and what is wrong with it underneath
function Field({ id, label, optional, help, problem, children }) {
  return (
    <div>
      <label htmlFor={id} className="block text-base font-semibold text-gray-800 mb-1.5">
        {label} {optional && <span className="font-normal text-gray-500">(optional)</span>}
      </label>
      {help && <p id={`${id}-help`} className="text-sm text-gray-600 -mt-1 mb-1.5">{help}</p>}
      {children}
      {problem && (
        <p id={`${id}-problem`} className="flex items-start gap-1.5 text-sm font-medium text-red-700 mt-1.5" role="alert">
          <AlertCircle size={16} className="shrink-0 mt-0.5" aria-hidden="true" /> {problem}
        </p>
      )}
    </div>
  );
}

// Shipping address fields (India only), used at checkout (Cart) and in Profile. `value` holds the
// address fields; onChange is a React state setter (it also gets update functions). showProblems:
// set after a failed attempt to continue, to mark each box that still needs something.
// Made for every age: a name above each box, large text, one box per line on phones, help in plain
// words, and typing the PIN code fills in city and state (looked up on the server, from India Post).
// emailOptional: the email may be left empty (orders an admin enters by hand)
export default function AddressForm({ value, onChange, showProblems = false, emailOptional = false }) {
  const set = (field) => (e) => onChange({ ...value, [field]: e.target.value });
  const mobile = value.mobileNumber || '';
  const pincode = value.pincode || '';
  const problems = showProblems ? addressProblems(value, { emailOptional }) : {};
  // Help and problem lines a screen reader reads out with a box (ids of those that are shown)
  const describedBy = (...ids) => ids.filter(Boolean).join(' ') || undefined;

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

  // A PIN code the form starts with but no city or state (carried over from a product page's
  // delivery check): look it up once, as if it had been typed
  const startPin = useRef(pincode);
  useEffect(() => {
    const pin = startPin.current;
    if (PINCODE_REGEX.test(pin) && !value.city && !value.state) lookUpPincode(pin);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const changePincode = (e) => {
    const pin = e.target.value.replace(/\D/g, '').slice(0, 6);
    onChange({ ...value, pincode: pin });
    if (PINCODE_REGEX.test(pin) && pin !== pincode) lookUpPincode(pin);
  };

  const lookupNow = lookup.pin === pincode ? lookup.status : 'idle';
  // State: hidden until there is a full PIN code (it usually fills in from it), then one line;
  // the dropdown shows when the lookup couldn't give the state, when the customer taps Change, or
  // when it is still missing after trying to continue
  const showStateSelect = editingState || (!value.state && ((pincode.length === 6 && lookupNow !== 'loading') || Boolean(problems.state)));
  const mobileProblem = problems.mobileNumber || (mobile.length === 10 && !normalizeIndianMobile(mobile) ? 'Indian mobile numbers start with 6, 7, 8 or 9.' : '');

  let pincodeHelp = 'Your city and state will fill in by themselves.';
  if (lookupNow === 'loading') pincodeHelp = 'Finding your city and state...';
  else if (lookupNow === 'found') pincodeHelp = 'Found. Please check the city and state.';
  else if (lookupNow === 'notFound') pincodeHelp = 'We couldn’t find this PIN code. Please check it, or type your city and choose your state.';
  else if (lookupNow === 'failed') pincodeHelp = 'Please type your city and choose your state.';

  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-5">
        <Field id="address-fullName" label="Full name" problem={problems.fullName}>
          <input id="address-fullName" type="text" placeholder="e.g. Mary Joseph" value={value.fullName || ''} onChange={set('fullName')} autoComplete="name"
            aria-invalid={Boolean(problems.fullName)} aria-describedby={describedBy(problems.fullName && 'address-fullName-problem')} className={inputClass(problems.fullName)} />
        </Field>

        {/* Two to a row when the form is wide (the checkout on a computer); one per line otherwise */}
        <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-5">
          <Field id="address-mobileNumber" label="Mobile number" help="The delivery person will call this number." problem={mobileProblem}>
            <div className="flex items-stretch">
              <span className="flex items-center px-3 bg-gray-100 border-2 border-r-0 border-gray-300 rounded-l-xl text-base font-semibold text-gray-700" aria-hidden="true">+91</span>
              <input
                id="address-mobileNumber"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder="10 digits"
                value={mobile}
                onChange={(e) => {
                  // Digits only; a pasted "+91 94467 20133" or "09446720133" becomes the 10 digits
                  const digits = e.target.value.replace(/\D/g, '');
                  onChange({ ...value, mobileNumber: digits.length > 10 ? (normalizeIndianMobile(digits) || digits.slice(0, 10)) : digits });
                }}
                aria-invalid={Boolean(mobileProblem)}
                aria-describedby={describedBy('address-mobileNumber-help', mobileProblem && 'address-mobileNumber-problem')}
                className={`${inputClass(mobileProblem)} rounded-l-none tracking-wide`}
              />
            </div>
            {!mobileProblem && mobile.length > 0 && mobile.length < 10 && (
              <p className="text-sm text-gray-600 mt-1.5">{10 - mobile.length} more digit{mobile.length === 9 ? '' : 's'}</p>
            )}
          </Field>

          <Field id="address-email" label="Email" optional={emailOptional} help={emailOptional ? 'With an email, the customer gets the order confirmation, invoice and tracking link.' : 'We send your order details and tracking here.'} problem={problems.email}>
            <input id="address-email" type="email" inputMode="email" autoCapitalize="none" placeholder="e.g. name@gmail.com" value={value.email || ''} onChange={set('email')} autoComplete="email"
              aria-invalid={Boolean(problems.email)} aria-describedby={describedBy('address-email-help', problems.email && 'address-email-problem')} className={inputClass(problems.email)} />
          </Field>
        </div>

        {/* PIN code first: it fills in the city and the state */}
        <div className="grid grid-cols-1 @md:grid-cols-2 gap-5">
          <Field id="address-pincode" label="PIN code" help={pincodeHelp} problem={problems.pincode}>
            <div className="relative">
              <input
                id="address-pincode"
                type="text"
                inputMode="numeric"
                placeholder="6 digits, e.g. 685501"
                value={pincode}
                onChange={changePincode}
                autoComplete="postal-code"
                aria-invalid={Boolean(problems.pincode)}
                aria-describedby={describedBy('address-pincode-help', problems.pincode && 'address-pincode-problem')}
                className={`${inputClass(problems.pincode, lookupNow === 'notFound')} pr-10 tracking-wide`}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600" aria-hidden="true">
                {lookupNow === 'loading' && <Loader2 size={20} className="animate-spin text-gray-500" />}
                {lookupNow === 'found' && <Check size={20} strokeWidth={3} />}
              </span>
            </div>
          </Field>
          <Field id="address-city" label="Town or city" problem={problems.city}>
            <input id="address-city" type="text" placeholder="e.g. Kattappana" value={value.city || ''} onChange={set('city')} autoComplete="address-level2"
              aria-invalid={Boolean(problems.city)} aria-describedby={describedBy(problems.city && 'address-city-problem')} className={inputClass(problems.city)} />
          </Field>
        </div>

        {showStateSelect ? (
          <Field id="address-state" label="State" problem={problems.state}>
            <select
              id="address-state"
              value={value.state || ''}
              onChange={(e) => { onChange({ ...value, state: e.target.value }); setEditingState(false); }}
              autoComplete="address-level1"
              aria-invalid={Boolean(problems.state)}
              aria-describedby={describedBy(problems.state && 'address-state-problem')}
              className={`${inputClass(problems.state)} ${value.state ? 'text-gray-900' : 'text-gray-500'}`}
            >
              <option value="" disabled>Choose your state</option>
              <optgroup label="States">
                {INDIAN_STATES.map((state) => <option key={state} value={state} className="text-gray-900">{state}</option>)}
              </optgroup>
              <optgroup label="Union Territories">
                {INDIAN_UNION_TERRITORIES.map((state) => <option key={state} value={state} className="text-gray-900">{state}</option>)}
              </optgroup>
            </select>
          </Field>
        ) : value.state && (
          <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-gray-800">
            <span><span className="text-gray-600">State:</span> <span className="font-semibold">{value.state}</span>, India</span>
            <button type="button" onClick={() => setEditingState(true)} className="py-1 text-base font-bold text-emerald-700 underline underline-offset-2">Change</button>
          </div>
        )}

        <div className="grid grid-cols-1 @2xl:grid-cols-2 gap-5">
          <Field id="address-houseNo" label="House number or house name" help="Add the flat or building name if there is one." problem={problems.houseNo}>
            <input id="address-houseNo" type="text" placeholder="e.g. Thekkel House, or Flat 4B" value={value.houseNo || ''} onChange={set('houseNo')} autoComplete="address-line1"
              aria-invalid={Boolean(problems.houseNo)} aria-describedby={describedBy('address-houseNo-help', problems.houseNo && 'address-houseNo-problem')} className={inputClass(problems.houseNo)} />
          </Field>

          {/* Suggests the post offices of the PIN code as areas; any text is fine */}
          <Field id="address-area" label="Road, area or village" help="The street or place your house is in." problem={problems.area}>
            <input
              id="address-area"
              type="text"
              placeholder="e.g. Church Road, Vazhavara"
              value={value.area || ''}
              onChange={set('area')}
              autoComplete="address-line2"
              list={lookup.places.length > 0 && lookupNow === 'found' ? 'pincode-areas' : undefined}
              aria-invalid={Boolean(problems.area)}
              aria-describedby={describedBy('address-area-help', problems.area && 'address-area-problem')}
              className={inputClass(problems.area)}
            />
            {lookupNow === 'found' && lookup.places.length > 0 && (
              <datalist id="pincode-areas">
                {lookup.places.map((place) => <option key={place} value={place} />)}
              </datalist>
            )}
          </Field>
        </div>

        {showLandmark || value.landmark ? (
          <Field id="address-landmark" label="Landmark" optional help="Something near your house that helps the delivery person find it.">
            <input id="address-landmark" type="text" placeholder="e.g. Near St. George Church" value={value.landmark || ''} onChange={set('landmark')} autoFocus={showLandmark && !value.landmark}
              aria-describedby="address-landmark-help" className={inputClass(false)} />
          </Field>
        ) : (
          <button type="button" onClick={() => setShowLandmark(true)} className="justify-self-start -mt-1 py-1 text-base font-bold text-emerald-700 underline underline-offset-2">
            + Add a landmark (optional)
          </button>
        )}
      </div>
    </div>
  );
}
