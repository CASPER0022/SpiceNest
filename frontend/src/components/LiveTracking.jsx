import { useState } from 'react';
import { Truck, PackageCheck, Package, MapPin, Undo2 } from 'lucide-react';

// Where a Delhivery parcel is (the backend's liveTracking): the latest update and its history.
// Used on Track Order, My Orders and the dashboard's order page.

const STATE_STYLES = {
  'awaiting-pickup': { icon: Package, tone: 'text-amber-700 bg-amber-50 border-amber-100' },
  'in-transit': { icon: Truck, tone: 'text-white bg-emerald-700 border-emerald-700' },
  'out-for-delivery': { icon: Truck, tone: 'text-white bg-emerald-700 border-emerald-700' },
  delivered: { icon: PackageCheck, tone: 'text-white bg-emerald-700 border-emerald-700' },
  returning: { icon: Undo2, tone: 'text-rose-700 bg-rose-50 border-rose-100' },
  returned: { icon: Undo2, tone: 'text-white bg-rose-700 border-rose-700' }
};

const SHOWN_AT_FIRST = 4;

const when = (iso) => new Date(iso).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
});
const day = (iso) => new Date(iso).toLocaleDateString('en-IN', {
  timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long'
});

export default function LiveTracking({ tracking, className = '' }) {
  const [showAll, setShowAll] = useState(false);
  if (!tracking) return null;

  const { icon: Icon, tone } = STATE_STYLES[tracking.state] || STATE_STYLES['in-transit'];
  const events = tracking.events || [];
  const shown = showAll ? events : events.slice(0, SHOWN_AT_FIRST);

  return (
    <div className={className}>
      <div className="flex items-start gap-3">
        <span className={`shrink-0 w-10 h-10 rounded-full border flex items-center justify-center ${tone}`}>
          <Icon size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Live tracking</p>
          <p className="text-lg font-extrabold text-gray-900 leading-snug">{tracking.label}</p>
          {tracking.state === 'delivered' && tracking.deliveredAt ? (
            <p className="text-sm text-gray-600">Delivered {when(tracking.deliveredAt)}</p>
          ) : (
            (tracking.detail || tracking.time) && (
              <p className="text-sm text-gray-600">
                {[tracking.detail !== tracking.label && tracking.detail, tracking.place, tracking.time && when(tracking.time)].filter(Boolean).join(' · ')}
              </p>
            )
          )}
          {tracking.expectedDelivery && (
            <p className="text-sm font-semibold text-emerald-700 mt-1">Expected by {day(tracking.expectedDelivery)}</p>
          )}
        </div>
      </div>

      {events.length > 1 && (
        <ol className="mt-5 ml-5 border-l-2 border-gray-100 space-y-4">
          {shown.map((event, index) => (
            <li key={`${event.time}-${index}`} className="relative pl-5">
              <span
                className={`absolute -left-[7px] top-1 w-3 h-3 rounded-full ring-2 ring-white ${index === 0 ? 'bg-emerald-500' : 'bg-gray-300'}`}
                aria-hidden="true"
              />
              <p className={`text-sm ${index === 0 ? 'font-bold text-gray-900' : 'font-medium text-gray-700'}`}>{event.text}</p>
              <p className="text-xs text-gray-500 flex flex-wrap items-center gap-x-2">
                <span>{when(event.time)}</span>
                {event.place && (
                  <span className="inline-flex items-center gap-1"><MapPin size={11} aria-hidden="true" />{event.place}</span>
                )}
              </p>
            </li>
          ))}
        </ol>
      )}
      {events.length > SHOWN_AT_FIRST && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-3 ml-10 text-xs font-bold text-emerald-700 hover:text-emerald-800"
        >
          {showAll ? 'Show fewer updates' : `Show all ${events.length} updates`}
        </button>
      )}
    </div>
  );
}
