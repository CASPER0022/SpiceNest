import { useEffect, useMemo, useState } from 'react';
import { X, Plus, Trash2, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import AddressForm from './AddressForm';
import { packsFor, packName } from '../utils/packs';
import { addressProblems, focusFirstAddressProblem } from '../utils/address';
import { rupeesPaise } from '../utils/money';

// Dashboard pop-up for a manual order (taken on WhatsApp or by phone) that is already paid. The server prices it exactly
// like the website (POST .../admin/orders/manual/quote) and saves it (POST .../admin/orders/manual).

const PAYMENT_METHODS = [
  { id: 'upi', label: 'UPI' },
  { id: 'bank', label: 'Bank transfer' },
  { id: 'cash', label: 'Cash' }
];
const EMPTY_ADDRESS = { fullName: '', mobileNumber: '', email: '', pincode: '', city: '', state: '', houseNo: '', area: '', landmark: '' };
const newLine = () => ({ key: Math.random().toString(36).slice(2), productId: '', weight: '', quantity: 1 });
const authHeaders = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` });

export default function ManualOrder({ apiUrl, products, onClose, onCreated }) {
  const [lines, setLines] = useState(() => [newLine()]);
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [showProblems, setShowProblems] = useState(false);
  const [payment, setPayment] = useState({ method: 'upi', reference: '' });
  const [quote, setQuote] = useState({ key: '', data: null, error: '' });
  const [saving, setSaving] = useState(false);

  const choices = useMemo(() => products.filter((p) => !p.isArchived).sort((a, b) => a.name.localeCompare(b.name)), [products]);
  const productById = (id) => choices.find((p) => String(p.id) === String(id));

  const items = lines.filter((l) => l.productId && l.weight && l.quantity > 0)
    .map((l) => ({ id: Number(l.productId), weight: l.weight, quantity: Number(l.quantity) }));
  const pincode = String(address.pincode || '').trim();
  const quoteKey = items.length && /^[1-9]\d{5}$/.test(pincode) ? JSON.stringify([items, pincode, address.state]) : '';

  // The price, from the server, whenever the items or the PIN code change
  useEffect(() => {
    if (!quoteKey) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`${apiUrl}/api/payment/admin/orders/manual/quote`, {
        method: 'POST', headers: authHeaders(), body: JSON.stringify({ items, pincode, state: address.state })
      })
        .then(async (res) => {
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || 'Could not work out the price');
          return body;
        })
        .then((data) => !cancelled && setQuote({ key: quoteKey, data, error: '' }))
        .catch((err) => !cancelled && setQuote({ key: quoteKey, data: null, error: err.message }));
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
    // quoteKey holds items, pincode and state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl, quoteKey]);

  const current = quote.key === quoteKey ? quote : null;
  const setLine = (key, change) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const save = async () => {
    const problems = addressProblems(address, { emailOptional: true });
    if (Object.keys(problems).length) {
      setShowProblems(true);
      focusFirstAddressProblem(problems);
      return toast.error('Please complete the customer details marked in red.');
    }
    if (!items.length) return toast.error('Add at least one product.');
    if (!current?.data) return toast.error(current?.error || 'Wait for the price to appear.');
    const method = PAYMENT_METHODS.find((m) => m.id === payment.method).label;
    const emailNote = address.email.trim()
      ? `${address.email.trim()} will get the order confirmation and invoice.`
      : 'No email, so the customer gets no confirmation email.';
    if (!window.confirm(`Save this order for ${address.fullName.trim()}?\n\nTotal ${rupeesPaise(current.data.total)}, paid by ${method}.\nStock will be taken from the shop.\n${emailNote}`)) return;

    setSaving(true);
    try {
      const res = await fetch(`${apiUrl}/api/payment/admin/orders/manual`, {
        method: 'POST', headers: authHeaders(), body: JSON.stringify({ items, address, payment })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save the order');
      toast.success(`Order #${body.id} saved`);
      onCreated(body);
    } catch (err) {
      toast.error(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-start justify-center overflow-y-auto p-4" role="dialog" aria-modal="true" aria-labelledby="manual-order-title">
      <div className="bg-white rounded-3xl shadow-xl w-full max-w-2xl my-8">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
          <div>
            <h2 id="manual-order-title" className="text-lg font-black text-gray-900">New manual order</h2>
            <p className="text-sm text-gray-500">For an order the customer has already paid. Shop prices and delivery charge.</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-full hover:bg-gray-100" aria-label="Close"><X size={20} /></button>
        </div>

        <div className="p-6 space-y-8">
          <section>
            <h3 className="text-xs font-black uppercase tracking-wider text-gray-500 mb-3">Products</h3>
            <div className="space-y-3">
              {lines.map((line) => {
                const product = productById(line.productId);
                const packs = product ? packsFor(product) : [];
                return (
                  <div key={line.key} className="flex flex-wrap items-center gap-2">
                    <select
                      value={line.productId}
                      onChange={(e) => {
                        const next = productById(e.target.value);
                        setLine(line.key, { productId: e.target.value, weight: next ? packsFor(next)[0].label : '' });
                      }}
                      aria-label="Product"
                      className="flex-1 min-w-[12rem] border-2 border-gray-300 rounded-xl px-3 py-2.5 text-sm"
                    >
                      <option value="">Choose a product</option>
                      {choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <select
                      value={line.weight}
                      onChange={(e) => setLine(line.key, { weight: e.target.value })}
                      disabled={!product}
                      aria-label="Pack"
                      className="w-32 border-2 border-gray-300 rounded-xl px-3 py-2.5 text-sm disabled:bg-gray-50"
                    >
                      {packs.map((pack) => <option key={pack.label} value={pack.label}>{pack.unit ? `1 ${pack.unit}` : packName(pack)}</option>)}
                    </select>
                    <input
                      type="number" min="1" max="50" value={line.quantity}
                      onChange={(e) => setLine(line.key, { quantity: Math.max(1, Math.min(50, Math.floor(Number(e.target.value) || 1))) })}
                      aria-label="Quantity"
                      className="w-20 border-2 border-gray-300 rounded-xl px-3 py-2.5 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setLines((all) => (all.length > 1 ? all.filter((l) => l.key !== line.key) : [newLine()]))}
                      className="p-2.5 rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50"
                      aria-label="Remove this product"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
            <button type="button" onClick={() => setLines((all) => [...all, newLine()])} className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:text-emerald-800">
              <Plus size={16} /> Add another product
            </button>
          </section>

          <section>
            <h3 className="text-xs font-black uppercase tracking-wider text-gray-500 mb-3">Customer</h3>
            <AddressForm value={address} onChange={setAddress} showProblems={showProblems} emailOptional />
          </section>

          <section>
            <h3 className="text-xs font-black uppercase tracking-wider text-gray-500 mb-3">Price</h3>
            {!quoteKey ? (
              <p className="text-sm text-gray-500">Choose the products and type the PIN code to see the price.</p>
            ) : !current ? (
              <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Working out the price…</p>
            ) : current.error ? (
              <p className="text-sm font-medium text-red-700" role="alert">{current.error}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {current.data.lines.map((l) => (
                    <tr key={`${l.productId}-${l.weight}`}>
                      <td className="py-1 text-gray-700">{l.name} {l.weight} × {l.quantity}</td>
                      <td className="py-1 text-right tabular-nums">{rupeesPaise(l.amount)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="py-1 text-gray-700">Delivery{current.data.courier === 'india-post' ? ' (India Post: Delhivery does not deliver here)' : ''}</td>
                    <td className="py-1 text-right tabular-nums">{current.data.shipping ? rupeesPaise(current.data.shipping) : 'Free'}</td>
                  </tr>
                  <tr className="border-t border-gray-200">
                    <td className="pt-2 font-black text-gray-900">Total to collect</td>
                    <td className="pt-2 text-right font-black text-emerald-700 tabular-nums">{rupeesPaise(current.data.total)}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </section>

          <section>
            <h3 className="text-xs font-black uppercase tracking-wider text-gray-500 mb-3">Payment received</h3>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How the customer paid">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={payment.method === m.id}
                  onClick={() => setPayment((p) => ({ ...p, method: m.id }))}
                  className={`px-4 py-2 rounded-full text-sm font-bold border-2 ${payment.method === m.id ? 'bg-emerald-700 border-emerald-700 text-white' : 'border-gray-300 text-gray-700 hover:border-emerald-600'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {payment.method !== 'cash' && (
              <label className="block mt-3 text-sm font-semibold text-gray-800">
                {payment.method === 'upi' ? 'UPI reference number' : 'Bank reference'} <span className="font-normal text-gray-500">(optional)</span>
                <input
                  value={payment.reference}
                  maxLength={60}
                  onChange={(e) => setPayment((p) => ({ ...p, reference: e.target.value }))}
                  className="mt-1.5 w-full border-2 border-gray-300 rounded-xl px-3 py-2.5 text-sm font-normal"
                  placeholder={payment.method === 'upi' ? 'e.g. 412345678901' : ''}
                />
              </label>
            )}
          </section>
        </div>

        <div className="flex justify-end gap-3 px-6 py-5 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-full text-sm font-bold text-gray-600 hover:bg-gray-100">Cancel</button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="px-6 py-2.5 rounded-full text-sm font-black text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save order'}
          </button>
        </div>
      </div>
    </div>
  );
}
