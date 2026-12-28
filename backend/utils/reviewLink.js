// Private link that lets the buyer of one order review what they bought, without an account:
//   https://www.idukkiorigins.com/write-review?order=10075&key=...
// It is in the "your order has been delivered" email and WhatsApp message. The key is a signature
// of the order number, so nothing is stored, and it opens only the review page: unlike the tracking
// link, it never shows the delivery details.
import crypto from 'crypto';
import { JWT_SECRET, FRONTEND_URL } from '../config.js';

const reviewKey = (orderId) =>
  crypto.createHmac('sha256', JWT_SECRET).update(`review-order:${orderId}`).digest('base64url').slice(0, 24);

export const reviewUrl = (order) => `${FRONTEND_URL}/write-review?order=${order.id}&key=${reviewKey(order.id)}`;

export function validReviewKey(orderId, key) {
  if (typeof key !== 'string') return false;
  const given = Buffer.from(key);
  const expected = Buffer.from(reviewKey(orderId));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
