import { normalizeIndianMobile } from './phone';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const blank = (value) => !String(value || '').trim();

// Fields of the shipping address in the order the form shows them
export const ADDRESS_FIELD_ORDER = ['fullName', 'mobileNumber', 'email', 'pincode', 'city', 'state', 'houseNo', 'area'];

// What is still wrong with each field, in plain words: { field: message }. Empty when it can be saved.
// Same rules as checkout on the server. emailOptional: orders an admin enters by hand.
export function addressProblems(address, { emailOptional = false } = {}) {
  const problems = {};
  if (blank(address.fullName)) problems.fullName = 'Please type your full name.';
  if (blank(address.mobileNumber)) problems.mobileNumber = 'Please type your 10-digit mobile number.';
  else if (!normalizeIndianMobile(address.mobileNumber)) problems.mobileNumber = 'This mobile number is not complete. It needs 10 digits, starting with 6, 7, 8 or 9.';
  if (blank(address.email)) { if (!emailOptional) problems.email = 'Please type your email address.'; }
  else if (!EMAIL_REGEX.test(String(address.email).trim())) problems.email = 'This email doesn’t look right. It should look like name@gmail.com';
  if (blank(address.pincode)) problems.pincode = 'Please type your 6-digit PIN code.';
  else if (!/^\d{6}$/.test(String(address.pincode).trim())) problems.pincode = 'The PIN code needs 6 digits.';
  if (blank(address.city)) problems.city = 'Please type your town or city.';
  if (blank(address.state)) problems.state = 'Please choose your state.';
  if (blank(address.houseNo)) problems.houseNo = 'Please type your house number or house name.';
  if (blank(address.area)) problems.area = 'Please type your road, area or village.';
  return problems;
}

// One line for a toast: the first problem, or '' when the address can be saved
export function addressError(address) {
  const problems = addressProblems(address);
  const count = Object.keys(problems).length;
  if (count === 0) return '';
  return count === 1 ? Object.values(problems)[0] : `Please fill in the ${count} boxes marked in red.`;
}

// Short names of the boxes, for the checkout message ("Please add your name and email.")
const FIELD_NAMES = {
  fullName: 'your name', mobileNumber: 'mobile number', email: 'email', pincode: 'PIN code',
  city: 'town or city', state: 'state', houseNo: 'house name or number', area: 'road or area'
};
const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// The checkout message for an address that isn't ready: { title, lines }, or null when it is.
// Empty boxes are listed together; boxes filled in wrongly are named separately.
export function addressCheckMessage(address) {
  const problems = addressProblems(address);
  const fields = ADDRESS_FIELD_ORDER.filter((name) => problems[name]);
  if (fields.length === 0) return null;
  if (fields.length === 1) return { title: 'One more thing', lines: [problems[fields[0]]] };
  const empty = fields.filter((name) => /^Please (type|choose)/.test(problems[name]));
  const wrong = fields.filter((name) => !empty.includes(name));
  const lines = [];
  if (empty.length) lines.push(`Please add ${joinNames(empty.map((name) => FIELD_NAMES[name]))}.`);
  if (wrong.length) lines.push(`Please check ${joinNames(wrong.map((name) => FIELD_NAMES[name]))}.`);
  return { title: 'Almost there! A few details are missing', lines };
}

// Scrolls to the first box with a problem and puts the cursor in it
export function focusFirstAddressProblem(problems) {
  const field = ADDRESS_FIELD_ORDER.find((name) => problems[name]);
  if (!field) return;
  setTimeout(() => {
    const element = document.getElementById(`address-${field}`);
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element.focus({ preventScroll: true });
  }, 50);
}
