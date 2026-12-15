import { useEffect, useState } from 'react';
import { Truck, RefreshCw, ExternalLink } from 'lucide-react';
import LiveTracking from './LiveTracking';

// Live Delhivery tracking of one order on the dashboard order page (GET .../live-tracking).
// onStatus(status) is called when the server marked the order Delivered from the tracking.
export default function AdminLiveTracking({ apiUrl, orderId, carrier, trackingNumber, onStatus }) {
  const [state, setState] = useState({ key: '', loading: true, data: null, error: '' });
  const [reload, setReload] = useState(0);
  const isDelhivery = carrier === 'delhivery' && Boolean(trackingNumber);
  const key = `${orderId}-${trackingNumber}-${reload}`;

  useEffect(() => {
    if (!isDelhivery) return undefined;
    let cancelled = false;
    fetch(`${apiUrl}/api/payment/admin/orders/${orderId}/live-tracking`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not get the Delhivery tracking');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setState({ key, loading: false, data, error: '' });
        if (data.status && onStatus) onStatus(data.status);
      })
      .catch((err) => !cancelled && setState({ key, loading: false, data: null, error: err.message }));
    return () => { cancelled = true; };
    // onStatus is left out on purpose: a new function each render must not refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl, orderId, isDelhivery, key]);

  const loading = isDelhivery && (state.key !== key || state.loading);
  const tracking = state.key === key ? state.data?.tracking : null;

  return (
    <div className="bg-white rounded-3xl border border-gray-150 p-6 md:p-8 shadow-sm h-fit">
      <div className="flex items-center justify-between mb-4 border-b border-gray-50 pb-4">
        <div className="flex items-center gap-2">
          <Truck className="text-emerald-600" size={18} />
          <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest">Delhivery Tracking</h3>
        </div>
        {isDelhivery && (
          <button
            type="button"
            onClick={() => setReload((n) => n + 1)}
            disabled={loading}
            className="text-[10px] font-black uppercase tracking-wider text-emerald-700 flex items-center gap-1 disabled:text-gray-300"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        )}
      </div>

      {!isDelhivery ? (
        <p className="text-sm text-gray-500">
          {trackingNumber
            ? 'This parcel was not sent with Delhivery, so there is no live tracking here.'
            : 'Live tracking appears here once the parcel is booked with Delhivery.'}
        </p>
      ) : loading ? (
        <p className="text-sm text-gray-400">Getting the latest from Delhivery...</p>
      ) : state.error ? (
        <p className="text-sm text-rose-600">{state.error}</p>
      ) : tracking ? (
        <LiveTracking tracking={tracking} />
      ) : (
        <p className="text-sm text-gray-500">Delhivery has no scans for this parcel yet. It usually shows once the parcel is picked up.</p>
      )}

      {isDelhivery && (
        <div className="mt-5 pt-4 border-t border-gray-50 flex items-center justify-between gap-3 text-xs">
          <span className="text-gray-500">AWB <span className="font-mono font-bold text-gray-800">{trackingNumber}</span></span>
          <a
            href={`https://www.delhivery.com/track/package/${encodeURIComponent(trackingNumber)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-emerald-700 hover:underline flex items-center gap-1"
          >
            Open on Delhivery <ExternalLink size={12} />
          </a>
        </div>
      )}
    </div>
  );
}
