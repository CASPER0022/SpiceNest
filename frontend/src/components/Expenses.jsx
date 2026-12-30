import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Download, Pencil, Trash2, Wallet } from 'lucide-react';
import PeriodFilter from './PeriodFilter';
import { inPeriod, parseDateInput, periodRange } from '../utils/periods';
import { rupeesPaise } from '../utils/money';
import { isBox } from '../utils/packs';

// Keep these lists in step with backend/routes/expenses.js
const CATEGORIES = [
  'Spices Stock', 'Spice boxes & pouches', 'Packaging', 'Courier & shipping', 'Advertising', 'Equipment', 'Website & software',
  'Salaries & wages', 'Rent & electricity', 'Travel & fuel', 'Licences, taxes & fees', 'Other'
];
const SPICES = 'Spices Stock'; // asks for the spice and its weight
const COUNTED = ['Spice boxes & pouches', 'Packaging']; // asks for the number
// Categories with a list of who was paid, in place of the "Paid to" box. title: what the expense is then called
const PAYEES = {
  'Courier & shipping': { label: 'Courier', choose: 'Choose a courier', names: ['Delhivery', 'India Post', 'DTDC'], title: (name) => name, example: 'Wallet recharge' },
  Advertising: { label: 'Platform', choose: 'Choose a platform', names: ['Meta', 'Google'], title: (name) => `${name} Ads`, example: 'New Year offer' }
};
const NEW_ITEM = '__new__'; // "Something new" in the list of items bought before
const PAID_WITH = ['UPI', 'Card', 'Bank transfer', 'Cash'];

const today = () => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};
const emptyForm = (date = today()) => ({ id: null, date, amount: '', category: '', spice: '', weightKg: '', pieces: '', description: '', newItem: false, paidTo: '', paidWith: '', note: '' });

// "1,500" and "₹1500.50" are fine too; NaN when it is empty or not a number
const readNumber = (value) => Number(value.replace(/[₹,\s]/g, '') || NaN);
const showDate = (date) => parseDateInput(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const newestFirst = (a, b) => b.date.localeCompare(a.date) || b.id - a.id;
const total = (list) => list.reduce((sum, expense) => sum + expense.amount, 0);
// Every category with what was spent on it, the most first; equal ones (nothing spent yet) keep the order above
const spentByCategory = (list) => CATEGORIES
  .map((name) => ({ name, amount: total(list.filter((expense) => expense.category === name)) }))
  .sort((a, b) => b.amount - a.amount);
// What was bought in a category before, the most spent first: the choices for "What was it for?".
// Spices, couriers and ads have a list of their own.
const itemsBought = (list, category) => {
  if (category === SPICES || PAYEES[category]) return [];
  const spent = new Map();
  for (const { category: other, description, amount } of list) {
    if (other === category && description) spent.set(description, (spent.get(description) || 0) + amount);
  }
  return [...spent].sort((a, b) => b[1] - a[1]).map(([name]) => name);
};
// "Delhivery" or "Meta Ads", when who was paid was chosen from its category's list
const payeeTitle = ({ category, paidTo }) => (PAYEES[category]?.names.includes(paidTo) ? PAYEES[category].title(paidTo) : '');
// What to call an expense: the spice, the courier or ads, what it was for, or its category when those were left empty
const nameOf = (expense) => expense.spice || payeeTitle(expense) || expense.description || expense.category;
// "10 kg at ₹1,840.00 per kg" or "500 pieces at ₹4.30 each"
const quantityText = ({ amount, weightKg, pieces }) => {
  if (weightKg) return `${weightKg.toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg at ${rupeesPaise(amount / weightKg)} per kg`;
  if (pieces) return `${pieces.toLocaleString('en-IN')} piece${pieces === 1 ? '' : 's'}${pieces > 1 ? ` at ${rupeesPaise(amount / pieces)} each` : ''}`;
  return '';
};
const countText = (n) => `${n} expense${n === 1 ? '' : 's'}`;
const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const inputClass = 'w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-base sm:text-sm text-gray-900 focus:outline-none focus:border-emerald-500';

function Field({ label, optional, className = '', children }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-bold text-gray-600">
        {label} {optional && <span className="font-medium text-gray-500">(optional)</span>}
      </span>
      {children}
    </label>
  );
}

// The dashboard's Expenses tab: everything the business spends, entered by hand.
// products: the shop's products, for the list of spices
export default function Expenses({ apiUrl, products }) {
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [period, setPeriod] = useState('This month');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [category, setCategory] = useState(null); // null = all categories
  const formRef = useRef(null);
  const amountRef = useRef(null);

  // One request to the server. Returns its answer, or throws an error that can be shown.
  const request = async (path = '', method = 'GET', body) => {
    const res = await fetch(`${apiUrl}/api/expenses${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  };

  useEffect(() => {
    let cancelled = false;
    request()
      .then((list) => !cancelled && setExpenses(list))
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl]);

  const inRange = useMemo(() => {
    const range = periodRange(period, startDate, endDate);
    return expenses.filter((expense) => inPeriod(parseDateInput(expense.date), range));
  }, [expenses, period, startDate, endDate]);

  const byCategory = useMemo(() => spentByCategory(inRange).filter((row) => row.amount > 0), [inRange]);
  // The form's list goes by everything ever spent, so its order doesn't change with the period shown
  const categoryChoices = useMemo(() => spentByCategory(expenses).map((row) => row.name), [expenses]);
  // A category without expenses in the period shown is not in the list, so it can't stay chosen
  const chosen = byCategory.some((row) => row.name === category) ? category : null;
  const shown = chosen ? inRange.filter((expense) => expense.category === chosen) : inRange;

  // Everything the shop sells except the boxes, which are filled with these. A spice that has been renamed
  // or removed since stays in the list while its expense is edited.
  const spices = useMemo(
    () => [...new Set([...products.filter((product) => !isBox(product)).map((product) => product.name), form.spice])]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b)),
    [products, form.spice]
  );

  const items = useMemo(() => itemsBought(expenses, form.category), [expenses, form.category]);

  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));
  // A name that was chosen from or typed for the category before doesn't stay behind if it doesn't fit the new one
  const chooseCategory = (e) => {
    const next = e.target.value;
    setForm((prev) => {
      const fits = PAYEES[next] ? PAYEES[next].names.includes(prev.paidTo) : !PAYEES[prev.category]?.names.includes(prev.paidTo);
      // An item picked from the last category's list goes too; words that were typed stay, and so does the
      // name of a saved expense that is moved to another category
      const picked = !prev.id && !prev.newItem && itemsBought(expenses, prev.category).includes(prev.description);
      const description = picked ? '' : prev.description;
      return { ...prev, category: next, paidTo: fits ? prev.paidTo : '', description, newItem: description !== '' && !itemsBought(expenses, next).includes(description) };
    });
  };

  const chooseItem = (e) => {
    const newItem = e.target.value === NEW_ITEM;
    setForm((prev) => ({ ...prev, newItem, description: newItem ? '' : e.target.value }));
  };

  const save = async (e) => {
    e.preventDefault();
    const { id, ...fields } = form;
    const amount = readNumber(fields.amount);
    if (!(amount > 0)) {
      toast.error('Enter the amount you paid, for example 1500');
      amountRef.current?.focus();
      return;
    }
    // Optional, and only for the categories that ask for them
    const weightKg = fields.category === SPICES && fields.weightKg.trim() ? readNumber(fields.weightKg) : null;
    if (weightKg !== null && !(weightKg > 0)) {
      toast.error('Enter the weight in kg, for example 2.5');
      return;
    }
    const pieces = COUNTED.includes(fields.category) && fields.pieces.trim() ? readNumber(fields.pieces) : null;
    if (pieces !== null && !(Number.isInteger(pieces) && pieces > 0)) {
      toast.error('Enter how many pieces, for example 100');
      return;
    }
    setBusy(true);
    try {
      const saved = await request(id ? `/${id}` : '', id ? 'PUT' : 'POST', { ...fields, amount, weightKg, pieces });
      setExpenses((prev) => [...prev.filter((expense) => expense.id !== saved.id), saved].sort(newestFirst));
      // Show everything when the saved one would be hidden by the period or category chosen
      if (!inPeriod(parseDateInput(saved.date), periodRange(period, startDate, endDate))) setPeriod('All time');
      if (chosen && chosen !== saved.category) setCategory(null);
      setForm(emptyForm(id ? undefined : saved.date)); // the next one is often from the same day
      toast.success(id ? 'Expense updated' : `Expense added: ${rupeesPaise(saved.amount)}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const edit = (expense) => {
    // Expenses from before there were lists have "Delhivery" or "Meta Ads" typed in as what it was for
    const payees = PAYEES[expense.category];
    const typed = payees?.names.find((name) => [name, payees.title(name)].includes(expense.description) && [null, name].includes(expense.paidTo));
    setForm({
      id: expense.id,
      date: expense.date,
      amount: String(expense.amount),
      category: expense.category,
      spice: expense.spice || '',
      weightKg: expense.weightKg ? String(expense.weightKg) : '',
      pieces: expense.pieces ? String(expense.pieces) : '',
      description: typed ? '' : expense.description,
      newItem: false,
      paidTo: typed || expense.paidTo || '',
      paidWith: expense.paidWith || '',
      note: expense.note || ''
    });
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    amountRef.current?.focus({ preventScroll: true });
  };

  const remove = async (expense) => {
    if (!window.confirm(`Delete "${nameOf(expense)}" (${rupeesPaise(expense.amount)})? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await request(`/${expense.id}`, 'DELETE');
      setExpenses((prev) => prev.filter((other) => other.id !== expense.id));
      if (form.id === expense.id) setForm(emptyForm());
      toast.success('Expense deleted');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    const rows = [['Date', 'Category', 'Spice', 'What for', 'Weight (kg)', 'Number', 'Amount', 'Paid to', 'Paid with', 'Bill number or note']];
    for (const x of shown) rows.push([showDate(x.date), x.category, x.spice, x.description, x.weightKg, x.pieces, x.amount, x.paidTo, x.paidWith, x.note]);
    const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `idukki-origins-expenses-${today()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const payees = PAYEES[form.category];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-6 items-start animate-fadeIn">
      <form ref={formRef} onSubmit={save} className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5 sm:p-6 space-y-4 lg:sticky lg:top-28">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-gray-900">
          <Wallet size={20} className="text-emerald-600" /> {form.id ? 'Edit expense' : 'Add expense'}
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (₹)">
            <input ref={amountRef} required inputMode="decimal" autoComplete="off" value={form.amount} onChange={set('amount')} placeholder="1500" className={inputClass} />
          </Field>
          <Field label="Date paid">
            <input type="date" required min="2020-01-01" max={today()} value={form.date} onChange={set('date')} className={inputClass} />
          </Field>
        </div>
        <Field label="Category">
          <select required value={form.category} onChange={chooseCategory} className={inputClass}>
            <option value="">Choose a category</option>
            {categoryChoices.map((name) => <option key={name}>{name}</option>)}
          </select>
        </Field>
        {form.category === SPICES && (
          <>
            <Field label="Spice" optional>
              <select value={form.spice} onChange={set('spice')} className={inputClass}>
                <option value="">Choose a spice</option>
                {spices.map((name) => <option key={name}>{name}</option>)}
              </select>
            </Field>
            <Field label="Weight in kg" optional>
              <input inputMode="decimal" autoComplete="off" value={form.weightKg} onChange={set('weightKg')} placeholder="10" className={inputClass} />
            </Field>
          </>
        )}
        {payees && (
          <Field label={payees.label} optional>
            <select value={form.paidTo} onChange={set('paidTo')} className={inputClass}>
              <option value="">{payees.choose}</option>
              {[...new Set([...payees.names, form.paidTo])].filter(Boolean).map((name) => <option key={name}>{name}</option>)}
            </select>
          </Field>
        )}
        {items.length > 0 && (
          <Field label="What was it for?" optional>
            <select value={form.newItem ? NEW_ITEM : form.description} onChange={chooseItem} className={inputClass}>
              <option value="">Choose an item</option>
              {[...new Set([...items, form.newItem ? '' : form.description])].filter(Boolean).map((name) => <option key={name}>{name}</option>)}
              <option value={NEW_ITEM}>Something new</option>
            </select>
          </Field>
        )}
        {(items.length === 0 || form.newItem) && (
          <Field label={items.length > 0 ? 'Name of the new item' : 'What was it for?'} optional>
            <input
              maxLength={200}
              autoFocus={form.newItem}
              value={form.description}
              onChange={set('description')}
              placeholder={form.category === SPICES ? 'New stock' : COUNTED.includes(form.category) ? 'Carton boxes' : payees?.example || 'Label printer'}
              className={inputClass}
            />
          </Field>
        )}
        {COUNTED.includes(form.category) && (
          <Field label="Number of pieces" optional>
            <input inputMode="numeric" autoComplete="off" value={form.pieces} onChange={set('pieces')} placeholder="100" className={inputClass} />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          {!payees && (
            <Field label="Paid to" optional>
              <input maxLength={100} value={form.paidTo} onChange={set('paidTo')} placeholder="Amazon" className={inputClass} />
            </Field>
          )}
          <Field label="Paid with" optional className={payees ? 'col-span-2' : ''}>
            <select value={form.paidWith} onChange={set('paidWith')} className={inputClass}>
              <option value="">Not set</option>
              {PAID_WITH.map((name) => <option key={name}>{name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Bill number or note" optional>
          <input maxLength={500} value={form.note} onChange={set('note')} className={inputClass} />
        </Field>
        <div className="flex gap-3 pt-1">
          {form.id && (
            <button type="button" onClick={() => setForm(emptyForm())} disabled={busy} className="flex-1 rounded-xl border border-gray-200 py-3 text-sm font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-50">
              Cancel
            </button>
          )}
          <button type="submit" disabled={busy || loading || Boolean(error)} className="flex-1 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? 'Saving...' : form.id ? 'Save changes' : 'Add expense'}
          </button>
        </div>
      </form>

      <div className="space-y-6 min-w-0">
        <PeriodFilter
          period={period}
          onPeriodChange={setPeriod}
          startDate={startDate}
          onStartDateChange={setStartDate}
          endDate={endDate}
          onEndDateChange={setEndDate}
          countLabel={countText(inRange.length)}
        />

        {error ? (
          <div className="rounded-2xl border border-rose-100 bg-rose-50 p-6 text-center" role="alert">
            <AlertTriangle className="mx-auto text-rose-500" />
            <p className="mt-2 font-bold text-rose-700">{error}</p>
          </div>
        ) : loading ? (
          <div className="h-48 rounded-3xl bg-white border border-gray-100 animate-pulse" />
        ) : (
          <>
            <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5 sm:p-6">
              <p className="text-sm font-bold text-gray-500">Total spent</p>
              <p className="mt-0.5 text-3xl font-black tracking-tight text-gray-900">{rupeesPaise(total(inRange))}</p>
              {byCategory.length > 0 && (
                <div className="mt-5 space-y-1 -mx-2">
                  {byCategory.map((row) => (
                    <button
                      key={row.name}
                      type="button"
                      onClick={() => setCategory(chosen === row.name ? null : row.name)}
                      aria-pressed={chosen === row.name}
                      title={chosen === row.name ? 'Show all categories' : `Show only ${row.name}`}
                      className={`block w-full rounded-xl px-2 py-2 text-left transition-colors ${chosen === row.name ? 'bg-emerald-50' : 'hover:bg-gray-50'}`}
                    >
                      <span className="flex justify-between gap-3 text-sm">
                        <span className="font-semibold text-gray-700">{row.name}</span>
                        <span className="font-bold text-gray-900 whitespace-nowrap">{rupeesPaise(row.amount)}</span>
                      </span>
                      <span className="mt-1.5 block h-1.5 rounded-full bg-gray-100">
                        <span className="block h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(1, (row.amount / byCategory[0].amount) * 100)}%` }} />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 sm:px-6 py-4">
                <h2 className="mr-auto text-base font-extrabold text-gray-900">{chosen || 'All expenses'}</h2>
                {chosen && (
                  <button type="button" onClick={() => setCategory(null)} className="text-sm font-bold text-emerald-700 hover:underline">Show all</button>
                )}
                <button type="button" onClick={download} disabled={shown.length === 0} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 px-4 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">
                  <Download size={14} /> Export CSV
                </button>
              </div>
              {shown.length === 0 ? (
                <p className="px-6 py-12 text-center text-sm font-semibold text-gray-500">
                  {expenses.length === 0 ? 'No expenses yet. Add your first one with the form.' : 'No expenses in this period.'}
                </p>
              ) : (
                <ul className="divide-y divide-gray-100">
                  {shown.map((expense) => {
                    const quantity = quantityText(expense);
                    const name = nameOf(expense);
                    const details = [name !== expense.description && expense.description, expense.paidTo && !payeeTitle(expense) && `Paid to ${expense.paidTo}`, expense.paidWith, expense.note].filter(Boolean).join(' · ');
                    return (
                      <li key={expense.id} className={`flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 px-5 sm:px-6 py-4 ${form.id === expense.id ? 'bg-emerald-50' : ''}`}>
                        <div className="min-w-0 flex-1 basis-[60%] sm:basis-0">
                          <p className="font-bold text-gray-900 break-words">{name}</p>
                          <p className="mt-0.5 text-xs font-semibold text-gray-500">{showDate(expense.date)}{name !== expense.category && ` · ${expense.category}`}</p>
                          {quantity && <p className="mt-0.5 text-xs font-semibold text-gray-700">{quantity}</p>}
                          {details && <p className="mt-0.5 text-xs text-gray-500 break-words">{details}</p>}
                        </div>
                        <p className="shrink-0 self-start sm:self-center font-black text-gray-900 whitespace-nowrap">{rupeesPaise(expense.amount)}</p>
                        <div className="flex shrink-0 gap-2 basis-full sm:basis-auto">
                          <button type="button" onClick={() => edit(expense)} disabled={busy} aria-label={`Edit ${name}`} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-3.5 py-2 text-xs font-bold text-gray-600 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50">
                            <Pencil size={13} /> Edit
                          </button>
                          <button type="button" onClick={() => remove(expense)} disabled={busy} aria-label={`Delete ${name}`} className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 px-3.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-50">
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
