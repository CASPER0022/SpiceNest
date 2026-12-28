// The private review link from the "delivered" email or WhatsApp message:
//   /write-review?order=10075&key=...
// Anyone with the key can review that order, so main.jsx takes it out of the address before Google
// Analytics and the Meta Pixel start (they record the page address). It is kept for this tab only,
// so reloading the page still works.
const STORAGE_KEY = 'review-link';
let link = null;

export function takeReviewLink() {
  if (window.location.pathname !== '/write-review') return;
  const params = new URLSearchParams(window.location.search);
  const order = params.get('order');
  const key = params.get('key');
  if (!order || !key) return;
  link = { order, key };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(link));
  } catch {
    // Storage blocked: the page works, but reloading it needs the link again
  }
  window.history.replaceState(window.history.state, '', '/write-review');
}

// { order, key } of the link this tab was opened with, or null
export function reviewLink() {
  if (link) return link;
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}
