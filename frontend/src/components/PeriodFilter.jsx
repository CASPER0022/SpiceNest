import { DATE_PERIODS } from '../utils/periods';

// Date filter bar (All time + DATE_PERIODS, with From / To dates for Custom), used by the Order
// Registry, Product Sales, Expenses and Profit. countLabel describes what is shown, e.g. "23 orders".
// options: the periods to choose from, when they are not the usual ones.
export default function PeriodFilter({ options = ['All time', ...DATE_PERIODS], period, onPeriodChange, startDate, onStartDateChange, endDate, onEndDateChange, countLabel }) {
  const dateInputClass = 'text-xs font-bold text-gray-700 bg-white border border-gray-200 px-2 py-1 rounded-lg focus:outline-none focus:border-emerald-500';
  return (
    <div className="bg-white/80 p-4 rounded-2xl border border-gray-100 flex flex-wrap items-center justify-between gap-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap gap-2">
          {options.map(option => (
            <button
              key={option}
              onClick={() => onPeriodChange(option)}
              aria-pressed={period === option}
              className={`text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-xl transition-all border ${
                period === option
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                  : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
              }`}
            >
              {option}
            </button>
          ))}
        </div>

        {period === 'Custom' && (
          <div className="flex items-center gap-3 bg-gray-50 p-1.5 rounded-xl border border-gray-200 animate-fadeIn">
            <div className="flex items-center gap-1.5 px-2">
              <span className="text-[9px] font-black text-gray-400 uppercase tracking-wider">From</span>
              <input type="date" value={startDate} onChange={(e) => onStartDateChange(e.target.value)} className={dateInputClass} />
            </div>
            <div className="flex items-center gap-1.5 px-2">
              <span className="text-[9px] font-black text-gray-400 uppercase tracking-wider">To</span>
              <input type="date" value={endDate} onChange={(e) => onEndDateChange(e.target.value)} className={dateInputClass} />
            </div>
          </div>
        )}
      </div>
      <div className="text-xs font-semibold text-emerald-800 bg-emerald-50/70 border border-emerald-100/50 px-4 py-2 rounded-xl">
        {period === 'Custom' && !startDate ? 'Choose a From date' : `Showing: ${period} (${countLabel})`}
      </div>
    </div>
  );
}
