import { useEffect, useState } from 'react';
import { Truck, RefreshCw, ExternalLink, AlertTriangle, MessageCircle, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import LiveTracking from './LiveTracking';

// Live Delhivery tracking of one order on the dashboard order page (GET .../live-tracking).
// onStatus(status) is called with the order's status, which the server changes from the tracking
// (Delivered, RTO In Transit, RTO Delivered).
// When a delivery failed, the admin can ask the customer for what the courier needs: on WhatsApp
// (whatsappUrl(failed) gives the pre-filled link, or null without a mobile number) or by email.
const when = (iso) => new Date(iso).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
});

// Returned parcels in the courier's words here (RTO, "return to origin"); customers read "Returning
// to Idukki Origins" and "Returned to Idukki Origins"
const RTO_LABELS = { returning: 'RTO IN TRANSIT', returned: 'RTO DELIVERED' };

function FailedDelivery({ failed, apiUrl, orderId, emailedAt, whatsappUrl }) {
  const [sending, setSending] = useState(false);
  const [sentAt, setSentAt] = useState(emailedAt);
  const waLink = whatsappUrl?.(failed);

  const sendEmail = async () => {
    const again = sentAt ? `\n\nThey were already emailed about this on ${when(sentAt)}.` : '';
    if (!window.confirm(`Email the customer of order #${orderId} that their parcel could not be delivered?${again}`)) return;
    setSending(true);
    try {
      const res = await fetch(`${apiUrl}/api/payment/admin/orders/${orderId}/delivery-failed-email`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not send the email');
      setSentAt(data.sentAt);
      toast.success(`Email sent to ${data.recipient}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4">
      <p className="flex items-start gap-2 text-sm font-extrabold text-rose-800">
        <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
        {failed.attempts === 1 ? 'Delivery failed once' : `Delivery failed ${failed.attempts} times`}{failed.reason ? `: ${failed.reason}` : ''}
      </p>
      <p className="mt-1.5 text-xs text-rose-900 leading-relaxed">
        {failed.final
          ? 'Delhivery has stopped trying, so the parcel may be sent back to you. Contact the customer now.'
          : 'Contact the customer so the next attempt succeeds.'}
        {' '}When they reply, ask Delhivery for another attempt in Delhivery One.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {waLink && (
          <a
            href={waLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
          >
            <MessageCircle size={14} aria-hidden="true" /> WhatsApp customer
          </a>
        )}
        <button
          type="button"
          onClick={sendEmail}
          disabled={sending}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
        >
          <Mail size={14} aria-hidden="true" /> {sending ? 'Sending...' : sentAt ? 'Email again' : 'Email customer'}
        </button>
      </div>
      {sentAt && <p className="mt-2 text-xs text-rose-900">Emailed on {when(sentAt)}</p>}
    </div>
  );
}

export default function AdminLiveTracking({ apiUrl, orderId, carrier, trackingNumber, onStatus, whatsappUrl }) {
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
        <>
          {tracking.failedDelivery && state.data.status === 'Shipped' && (
            <FailedDelivery
              key={key}
              failed={tracking.failedDelivery}
              apiUrl={apiUrl}
              orderId={orderId}
              emailedAt={state.data.failedDeliveryEmailedAt}
              whatsappUrl={whatsappUrl}
            />
          )}
          <LiveTracking tracking={{ ...tracking, label: RTO_LABELS[tracking.state] || tracking.label }} />
        </>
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
