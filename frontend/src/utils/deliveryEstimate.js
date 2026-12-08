// Estimated delivery date from the customer's PIN code, shown at checkout. Delhivery's own transit
// time is used when the server has it (estimateFromTransitDays); otherwise the regions below.
// Orders are packed and dispatched within DISPATCH_DAYS working days; the parcel is then on the
// road for the region's usual number of delivery days. Couriers deliver Monday to Saturday, so
// Sundays are skipped in both. Public holidays are not known here, which is why it is "estimated".
// Keep the regions in step with the Shipping Policy page (pages/ShippingPolicy.jsx).

export const DISPATCH_DAYS = 2;

// Usual days on the road after dispatch from Idukki (PIN 685xxx), by where the PIN code is.
// The first match wins, so special cases come before the wider ranges they sit in.
export const DELIVERY_REGIONS = [
  { name: 'Lakshadweep', days: [7, 12], test: (pin) => /^6825[5-9]/.test(pin) },
  { name: 'Idukki and nearby', days: [1, 3], test: (pin) => /^68[56]/.test(pin) },
  { name: 'Kerala', days: [2, 4], test: (pin) => /^6[7-9]/.test(pin) },
  { name: 'Tamil Nadu, Puducherry and Karnataka', days: [3, 5], test: (pin) => /^(5[6-9]|6[0-4])/.test(pin) },
  { name: 'Andaman and Nicobar', days: [7, 12], test: (pin) => /^744/.test(pin) },
  { name: 'Sikkim', days: [7, 12], test: (pin) => /^737/.test(pin) },
  { name: 'North-East', days: [7, 12], test: (pin) => /^7[89]/.test(pin) },
  { name: 'Jammu, Kashmir and Ladakh', days: [7, 12], test: (pin) => /^1[89]/.test(pin) },
  { name: 'Andhra Pradesh, Telangana, Maharashtra and Goa', days: [4, 7], test: (pin) => /^(5[0-3]|4[0-4])/.test(pin) },
  { name: 'Rest of India', days: [5, 8], test: () => true }
];

export const isValidPincode = (pincode) => /^[1-8]\d{5}$/.test(String(pincode || '').trim());

export const deliveryRegion = (pincode) => {
  if (!isValidPincode(pincode)) return null;
  const pin = String(pincode).trim();
  return DELIVERY_REGIONS.find((region) => region.test(pin));
};

// Today's date in India (the shop's time zone), as a plain date
const todayInIndia = () => {
  const [y, m, d] = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-').map(Number);
  return new Date(y, m - 1, d);
};

// The date `days` working days (Monday to Saturday) after `date`
const addWorkingDays = (date, days) => {
  const result = new Date(date);
  let left = days;
  while (left > 0) {
    result.setDate(result.getDate() + 1);
    if (result.getDay() !== 0) left -= 1;
  }
  return result;
};

// { region, earliest, latest } (Date objects), or null for a PIN code that is not complete/valid
export function estimateDelivery(pincode, today = todayInIndia()) {
  const region = deliveryRegion(pincode);
  if (!region) return null;
  const dispatched = addWorkingDays(today, DISPATCH_DAYS);
  return {
    region: region.name,
    earliest: addWorkingDays(dispatched, region.days[0]),
    latest: addWorkingDays(dispatched, region.days[1])
  };
}

// Delhivery's own transit time (days after pickup, from the server's /delivery-time): our dispatch
// days, then the transit days. One date, as Delhivery gives one.
export function estimateFromTransitDays(transitDays, today = todayInIndia()) {
  const dispatched = addWorkingDays(today, DISPATCH_DAYS);
  const date = addWorkingDays(dispatched, transitDays);
  return { earliest: date, latest: date };
}

// "Thu, 17 Dec – Mon, 21 Dec" (or one date)
export const deliveryRangeText = ({ earliest, latest }) => {
  const format = (date) => date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return earliest.getTime() === latest.getTime() ? format(earliest) : `${format(earliest)} – ${format(latest)}`;
};
