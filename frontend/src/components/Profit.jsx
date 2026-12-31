import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, TrendingDown, TrendingUp } from 'lucide-react';
import PeriodFilter from './PeriodFilter';
import { inPeriod, parseDateInput, periodRange } from '../utils/periods';
import { rupeesPaise } from '../utils/money';

const PERIODS = ['This month', 'Last month', 'This year', 'This financial year', 'Custom'];
// What Razorpay keeps of every payment made through it (the shop's own figure). Orders entered by hand
// were paid to the shop directly.
const RAZORPAY_PERCENT = 2.3;

const round2 = (n) => Math.round(n * 100) / 100;
// Rupees x percent is paise. toFixed: 1325 x 2.3 is 3047.5, not the 3047.4999 a computer makes of it
const razorpayCharge = (amount) => Math.round((amount * RAZORPAY_PERCENT).toFixed(4)) / 100;
const pad = (n) => String(n).padStart(2, '0');
const monthKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`; // "2026-12", as the expenses' dates begin
const monthName = (key) => new Date(`${key}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const countText = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// What these orders brought in and these expenses cost:
// { orders, sales, expenses, profit, costs: [{ name, amount }], nothingEntered }
function resultOf(orders, expenses) {
  const sales = orders.reduce((sum, order) => sum + order.totalAmount, 0);
  // Taken from each payment by itself, as Razorpay does, so the months always add up to the total
  const charges = orders.reduce((sum, order) => sum + (order.razorpayPaymentId ? razorpayCharge(order.totalAmount) : 0), 0);
  const spent = new Map();
  for (const { category, amount } of expenses) spent.set(category, (spent.get(category) || 0) + amount);
  if (charges > 0) spent.set(`Razorpay charges (${RAZORPAY_PERCENT}%)`, charges);
  const costs = [...spent].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  const cost = costs.reduce((sum, { amount }) => sum + amount, 0);
  return {
    orders: orders.length,
    sales: round2(sales),
    expenses: round2(cost),
    profit: round2(sales - cost),
    costs,
    nothingEntered: expenses.length === 0
  };
}

// The result of every month from the first order or expense up to now, the newest first
function monthlyResults(orders, expenses) {
  const months = new Map();
  const month = (key) => {
    if (!months.has(key)) months.set(key, { orders: [], expenses: [] });
    return months.get(key);
  };
  const now = monthKey(new Date());
  month(now);
  for (const order of orders) month(monthKey(new Date(order.createdAt))).orders.push(order);
  for (const expense of expenses) month(expense.date.slice(0, 7)).expenses.push(expense);
  // Months without any order or expense are listed too, so none seems forgotten
  const [year, first] = [...months.keys()].sort()[0].split('-').map(Number);
  for (let i = 0; ; i += 1) {
    const key = monthKey(new Date(year, first - 1 + i, 1));
    month(key);
    if (key >= now) break;
  }
  return [...months]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, own]) => ({ key, ...resultOf(own.orders, own.expenses) }));
}

const resultColor = (profit) => (profit < 0 ? 'text-rose-600' : profit > 0 ? 'text-emerald-700' : 'text-gray-500');
const resultText = (profit) => `${profit < 0 ? 'Loss ' : profit > 0 ? 'Profit ' : ''}${rupeesPaise(Math.abs(profit))}`;

// What the money was spent on. The two columns line up with Sales and Expenses in the list of months.
function Costs({ costs, nothingEntered, period }) {
  return (
    <div className="space-y-2 text-sm">
      <dl className="space-y-2">
        {costs.map(({ name, amount }) => (
          <div key={name} className="flex justify-between gap-4 md:grid md:grid-cols-2 md:gap-8">
            <dt className="text-gray-600">{name}</dt>
            <dd className="font-bold text-gray-900 whitespace-nowrap">{rupeesPaise(amount)}</dd>
          </div>
        ))}
      </dl>
      {nothingEntered && <p className="text-gray-600">Nothing was entered in the Expenses tab for this {period}.</p>}
    </div>
  );
}

// An amount with a bar under it. All bars share one scale, so sales and expenses can be compared.
function Amount({ label, value, max, bar }) {
  return (
    <span className="block min-w-0">
      <span className="block text-xs font-semibold text-gray-500 md:sr-only">{label}</span>
      <span className="block text-sm font-bold text-gray-900">{rupeesPaise(value)}</span>
      <span className="mt-1.5 block h-1.5 rounded-full bg-gray-100">
        {value > 0 && <span className={`block h-full rounded-full ${bar}`} style={{ width: `${Math.max(1, (value / max) * 100)}%` }} />}
      </span>
    </span>
  );
}

const COLUMNS = 'md:grid-cols-[1.3fr_1fr_1fr_1.1fr_20px]';

// The dashboard's Profit tab: what came in from orders minus Razorpay's charges and what is in the
// Expenses tab, month by month.
// orders: the orders that count as sales (not cancelled, refunded or unpaid), as in Sales Analytics
export default function Profit({ apiUrl, orders }) {
  const [expenses, setExpenses] = useState(null);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState(PERIODS[0]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [open, setOpen] = useState(null); // the month whose expenses are shown

  useEffect(() => {
    let cancelled = false;
    fetch(`${apiUrl}/api/expenses`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error);
        if (!cancelled) setExpenses(data);
      })
      .catch((err) => !cancelled && setError(err.message || 'Could not load the expenses.'));
    return () => {
      cancelled = true;
    };
  }, [apiUrl]);

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-100 bg-rose-50 p-6 text-center" role="alert">
        <AlertTriangle className="mx-auto text-rose-500" />
        <p className="mt-2 font-bold text-rose-700">{error}</p>
      </div>
    );
  }
  if (!expenses) return <div className="h-48 rounded-3xl bg-white border border-gray-100 animate-pulse" />;

  const range = periodRange(period, startDate, endDate); // null while a Custom period has no From date
  const periodTitle = period === 'Custom' ? 'Chosen dates' : period === 'This financial year' ? `This financial year, since ${monthName(monthKey(range.from))}` : period;
  const periodOrders = orders.filter((order) => inPeriod(order.createdAt, range));
  const periodExpenses = expenses.filter((expense) => inPeriod(parseDateInput(expense.date), range));
  const result = resultOf(periodOrders, periodExpenses);
  const ResultIcon = result.profit < 0 ? TrendingDown : TrendingUp;

  const months = monthlyResults(orders, expenses);
  const max = Math.max(...months.flatMap((month) => [month.sales, month.expenses]));

  return (
    <div className="space-y-6 animate-fadeIn">
      <PeriodFilter
        options={PERIODS}
        period={period}
        onPeriodChange={setPeriod}
        startDate={startDate}
        onStartDateChange={setStartDate}
        endDate={endDate}
        onEndDateChange={setEndDate}
        countLabel={`${countText(periodOrders.length, 'order')}, ${countText(periodExpenses.length, 'expense')}`}
      />

      {range && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-10 bg-white rounded-3xl border border-gray-100 shadow-sm p-5 sm:p-6">
          <div>
            <p className="text-sm font-bold text-gray-500">{periodTitle}</p>
            <p className={`mt-1 flex items-center gap-2.5 text-2xl sm:text-3xl font-black tracking-tight ${resultColor(result.profit)}`}>
              <ResultIcon size={28} className="shrink-0" aria-hidden="true" /> {resultText(result.profit)}
            </p>
            <p className="mt-2 text-sm font-semibold text-gray-600">
              {rupeesPaise(result.sales)} sales − {rupeesPaise(result.expenses)} expenses
            </p>
          </div>
          <div>
            <p className="mb-2 text-sm font-bold text-gray-700">What the expenses were</p>
            <Costs costs={result.costs} nothingEntered={result.nothingEntered} period="period" />
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
        <h2 className="px-5 sm:px-6 pt-5 text-base font-extrabold text-gray-900">Every month</h2>
        <div className={`hidden md:grid ${COLUMNS} gap-x-8 px-6 pt-4 text-xs font-bold text-gray-500`} aria-hidden="true">
          <span>Month</span><span>Sales</span><span>Expenses</span><span className="text-right">Profit or loss</span>
        </div>
        <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100">
          {months.map((month) => {
            const shown = open === month.key;
            return (
              <li key={month.key}>
                <button
                  type="button"
                  onClick={() => setOpen(shown ? null : month.key)}
                  aria-expanded={shown}
                  className={`grid w-full grid-cols-2 ${COLUMNS} items-center gap-x-4 md:gap-x-8 gap-y-3 px-5 sm:px-6 py-4 text-left hover:bg-gray-50`}
                >
                  <span className="min-w-0">
                    <span className="block font-bold text-gray-900">{monthName(month.key)}</span>
                    <span className="block text-xs font-semibold text-gray-500">{countText(month.orders, 'order')}</span>
                  </span>
                  <span className={`md:order-3 text-right font-black whitespace-nowrap ${resultColor(month.profit)}`}>{resultText(month.profit)}</span>
                  <span className="md:order-1"><Amount label="Sales" value={month.sales} max={max} bar="bg-emerald-600" /></span>
                  <span className="md:order-2"><Amount label="Expenses" value={month.expenses} max={max} bar="bg-amber-500" /></span>
                  <ChevronDown size={18} className={`hidden md:block order-4 text-gray-400 transition-transform ${shown ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                {shown && (
                  <div className={`grid grid-cols-1 ${COLUMNS} gap-x-8 gap-y-2 bg-gray-50 px-5 sm:px-6 py-4 text-sm`}>
                    <p className="font-bold text-gray-700">What the expenses were</p>
                    <div className="md:col-span-2">
                      <Costs costs={month.costs} nothingEntered={month.nothingEntered} period="month" />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="border-t border-gray-100 px-5 sm:px-6 py-4 text-xs leading-relaxed text-gray-500">
          Sales are what customers paid, with GST and delivery, without cancelled and refunded orders. Expenses are those in the Expenses tab,
          in the month they were paid, plus Razorpay&apos;s charges, which are worked out here. Enter the GST you pay in the Expenses tab to have it counted.
        </p>
      </div>
    </div>
  );
}
