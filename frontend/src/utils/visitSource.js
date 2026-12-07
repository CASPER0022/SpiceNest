// Where a visitor came from (UTM tags, or the site that linked to us), sent with the checkout so the
// dashboard's orders report can show which campaigns bring orders.
// Like Google Analytics: the last visit that came from somewhere counts, for 30 days. A later direct
// visit (typing the address, a bookmark) does not wipe out the campaign that brought the visitor.

const KEY = 'visit-source';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const clean = (value) => String(value || '').trim().slice(0, 100);

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Date.now() - saved.at < MAX_AGE_MS) return saved;
  } catch { /* nothing saved or storage unavailable */ }
  return null;
}

// Call once when the site opens (App.jsx)
export function rememberVisitSource() {
  try {
    const params = new URLSearchParams(window.location.search);
    let source = clean(params.get('utm_source'));
    let medium = clean(params.get('utm_medium'));
    const campaign = clean(params.get('utm_campaign'));

    // No UTM tags: ad click IDs, then the linking site
    if (!source && !campaign) {
      if (params.get('gclid')) {
        source = 'google';
        medium = 'cpc';
      } else if (params.get('fbclid')) {
        source = 'facebook';
        medium = medium || 'social';
      } else if (document.referrer) {
        const host = new URL(document.referrer).hostname.replace(/^www\./, '');
        if (host && host !== window.location.hostname.replace(/^www\./, '')) {
          source = host;
          medium = 'referral';
        }
      }
    }
    if (!source && !campaign) return; // direct visit: keep what an earlier visit recorded

    localStorage.setItem(KEY, JSON.stringify({ source, medium, campaign, at: Date.now() }));
  } catch { /* storage unavailable or bad referrer */ }
}

// { source, medium, campaign } for the checkout; empty strings for a direct visitor
export function visitSource() {
  const saved = read();
  return { source: saved?.source || '', medium: saved?.medium || '', campaign: saved?.campaign || '' };
}
