import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import toast from 'react-hot-toast';

// YYYY-MM-DD in the visitor's own time (Indian time for the shop's admins)
const isoDate = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

function presetRange(preset) {
  const today = new Date();
  if (preset === 'lastMonth') {
    return { from: isoDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)), to: isoDate(new Date(today.getFullYear(), today.getMonth(), 0)) };
  }
  if (preset === 'last30') {
    return { from: isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29)), to: isoDate(today) };
  }
  return { from: isoDate(new Date(today.getFullYear(), today.getMonth(), 1)), to: isoDate(today) }; // this month
}

const PRESETS = [
  { id: 'thisMonth', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'last30', label: 'Last 30 days' }
];

// Excel file of orders between two dates: date and time, value, products and weights, shipping,
// coupon, delivery city and UTM source / medium / campaign (built on the server, utils/ordersReport.js)
export default function OrdersReport({ apiUrl }) {
  const [range, setRange] = useState(() => presetRange('thisMonth'));
  const [downloading, setDownloading] = useState(false);
  const valid = range.from && range.to && range.from <= range.to;

  const download = async () => {
    if (!valid) {
      toast.error('The end date must be on or after the start date.');
      return;
    }
    setDownloading(true);
    try {
      const res = await fetch(`${apiUrl}/api/payment/admin/reports/orders?from=${range.from}&to=${range.to}`, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to download the orders report');
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `Orders ${range.from} to ${range.to}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  };

  const input = 'text-xs font-bold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-emerald-500';

  return (
    <div className="bg-white rounded-2xl border border-gray-150/70 p-4 shadow-sm flex flex-wrap items-center gap-3">
      <FileSpreadsheet size={18} className="text-emerald-600" />
      <div className="mr-auto">
        <h2 className="text-sm font-black uppercase tracking-wider text-gray-800">Orders Report</h2>
        <p className="text-[11px] font-semibold text-gray-400">Date, customer &amp; contact, value, products &amp; weights, shipping, coupon, city, UTM source &amp; campaign</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => setRange(presetRange(preset.id))}
            className="text-[10px] font-black uppercase tracking-wider bg-gray-100 hover:bg-gray-200 text-gray-600 px-3 py-2.5 rounded-xl transition-all"
          >
            {preset.label}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-gray-400">
        From
        <input type="date" value={range.from} max={range.to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className={input} />
      </label>
      <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-gray-400">
        To
        <input type="date" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className={input} />
      </label>
      <button
        type="button"
        onClick={download}
        disabled={downloading || !valid}
        className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl transition-all disabled:opacity-40"
      >
        <Download size={14} /> {downloading ? 'Preparing...' : 'Download Excel'}
      </button>
    </div>
  );
}
