// Date periods shared by the dashboard's tabs (Sales Analytics, Product Sales, Order Registry, Expenses, Profit)
export const DATE_PERIODS = ['Today', 'Yesterday', 'Last 7 days', 'This month', 'Last month', 'Year', 'Custom'];

// 'YYYY-MM-DD' from a date input -> local midnight of that day
export const parseDateInput = (value) => {
  const [y, m, d] = String(value).split('-').map(Number);
  return new Date(y, m - 1, d);
};

// { from, to } for a period, in the browser's local time; `to` is exclusive and null means "now".
// Returns null for a Custom period without a start date (nothing selected yet).
export const periodRange = (period, customStart, customEnd) => {
  const now = new Date();
  switch (period) {
    case 'Today':
      return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate()), to: null };
    case 'Yesterday':
      // The whole of yesterday, up to the first moment of today
      return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), to: new Date(now.getFullYear(), now.getMonth(), now.getDate()) };
    case 'Last 7 days': {
      const from = new Date(now);
      from.setDate(now.getDate() - 7);
      return { from, to: null };
    }
    case 'This month':
      return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: null };
    case 'Last month':
      // Up to the first moment of this month, so orders on the last day of last month are included
      return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) };
    case 'Year':
    case 'This year':
      return { from: new Date(now.getFullYear(), 0, 1), to: null };
    case 'This financial year': // 1 April to 31 March
      return { from: new Date(now.getFullYear() - (now.getMonth() < 3 ? 1 : 0), 3, 1), to: null };
    case 'Custom': {
      if (!customStart) return null;
      const to = customEnd ? parseDateInput(customEnd) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
      to.setDate(to.getDate() + 1); // include the whole end day
      return { from: parseDateInput(customStart), to };
    }
    default: // 'All time'
      return { from: null, to: null };
  }
};

export const inPeriod = (date, range) => {
  if (!range) return false;
  const time = new Date(date);
  return (!range.from || time >= range.from) && (!range.to || time < range.to);
};

// Number of days a period covers (whole days, at least 1), for daily averages
export const periodDays = (range) => {
  if (!range?.from) return 1;
  const end = range.to || new Date();
  return Math.max(1, Math.ceil((end - range.from) / (24 * 60 * 60 * 1000)));
};
