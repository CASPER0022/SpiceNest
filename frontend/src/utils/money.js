// Prices in Indian style, with thousands separators: ₹3,400 and ₹1,00,000.
// rupees: whole rupees, for shop prices. rupeesPaise: with paise, for order and payment amounts.

export const rupees = (amount) => `₹${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;

export const rupeesPaise = (amount) =>
  `₹${(Number(amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
