import { useEffect, useState } from 'react';

// Google Analytics tab: the orders that came from organic search, the page each buyer landed on and
// the searches that probably brought them (GET /api/site-analytics/organic-orders).

const SOURCE_NAMES = { google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', yahoo: 'Yahoo', ecosia: 'Ecosia' };
const DEVICE_NAMES = { mobile: 'phone', desktop: 'computer', tablet: 'tablet' };
// Pages nobody reaches from a search: the buyer found us earlier and came back to finish
const RETURN_PAGES = { '/cart': 'Returned to their cart', '/checkout': 'Returned to checkout' };
const rupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const sourceName = (source) => SOURCE_NAMES[String(source).toLowerCase()] || source;

function Searches({ order }) {
  if (RETURN_PAGES[order.page]) return <span className="text-gray-500">Search was on an earlier visit</span>;
  if (!order.searches.length) {
    return <span className="text-gray-500">{/google/i.test(order.source) ? 'Not shared by Google' : 'Only known for Google'}</span>;
  }
  return (
    <>
      <span className="block text-xs text-gray-500 mb-1">
        {order.match === 'day' ? 'Clicked for this page that day' : 'Most clicked for this page in these dates'}
      </span>
      <ul className="space-y-0.5">
        {order.searches.map((s) => (
          <li key={s.query} className="text-gray-800">
            {s.query} <span className="text-xs text-gray-500">({s.clicks} {s.clicks === 1 ? 'click' : 'clicks'})</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function OrganicOrders({ apiUrl, start, end }) {
  const key = `${start}_${end}`;
  const [state, setState] = useState({ key: '', data: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    fetch(`${apiUrl}/api/site-analytics/organic-orders?start=${start}&end=${end}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Could not load the orders from organic search');
        return body;
      })
      .then((data) => !cancelled && setState({ key, data, error: '' }))
      .catch((err) => !cancelled && setState({ key, data: null, error: err.message }));
    return () => { cancelled = true; };
  }, [apiUrl, start, end, key]);

  if (state.key !== key) return <p className="text-sm text-gray-500">Loading…</p>;
  if (state.error) return <p className="text-sm text-red-700">{state.error}</p>;
  const orders = state.data?.orders || [];
  if (!orders.length) return <p className="text-sm text-gray-500">No orders from organic search in these dates.</p>;

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-100">
              <th className="py-2 pr-4 font-black">Order</th>
              <th className="py-2 px-3 font-black">Bought</th>
              <th className="py-2 px-3 font-black">Came from</th>
              <th className="py-2 px-3 font-black">First page opened</th>
              <th className="py-2 pl-3 font-black">Likely searches</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id} className="border-b border-gray-50 last:border-0 align-top">
                <td className="py-3 pr-4 whitespace-nowrap">
                  <span className="block font-bold text-gray-900">#{order.id}</span>
                  <span className="block text-xs text-gray-500">
                    {order.deleted ? 'Deleted since' : [day(order.createdAt), order.status].join(' · ')}
                  </span>
                </td>
                <td className="py-3 px-3 text-gray-800">
                  {order.items.map((item, i) => <span key={i} className="block">{item}</span>)}
                  {order.total !== null && <span className="block font-bold tabular-nums">{rupees(order.total)}</span>}
                  {order.deleted && <span className="text-gray-500">–</span>}
                </td>
                <td className="py-3 px-3 text-gray-800 whitespace-nowrap">
                  {sourceName(order.source)}
                  {DEVICE_NAMES[order.device] && <span className="block text-xs text-gray-500">on a {DEVICE_NAMES[order.device]}</span>}
                </td>
                <td className="py-3 px-3">
                  {RETURN_PAGES[order.page] ? (
                    <span className="text-gray-800">{RETURN_PAGES[order.page]}</span>
                  ) : order.page ? (
                    <a href={order.page} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:underline break-words">
                      {order.page === '/' ? 'Home' : order.page}
                    </a>
                  ) : <span className="text-gray-500">Unknown</span>}
                </td>
                <td className="py-3 pl-3"><Searches order={order} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs text-gray-500 leading-relaxed">
        Google never says what one buyer searched for. These are searches people clicked to reach the same page, so treat them as likely, not certain. The last 2 to 3 days can be missing.
        {state.data.searchError ? ' Search Console could not be read just now.' : ''}
      </p>
    </>
  );
}
