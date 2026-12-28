// An order's status as the customer reads it. "RTO" (return to origin) is the courier's word, kept for
// the dashboard.
const CUSTOMER_WORDS = {
  'RTO In Transit': 'Returning to us',
  'RTO Delivered': 'Returned to us'
};

export const customerStatus = (status) => CUSTOMER_WORDS[status] || status;
