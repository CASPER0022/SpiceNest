// ==========================================
// EXPENSES (ADMIN ONLY): what the business spends, entered by hand in the dashboard's Expenses tab
//   GET    /api/expenses       all of them, newest first
//   POST   /api/expenses       { date, amount, category, spice, weightKg, pieces, description, paidTo, paidWith, note }
//   PUT    /api/expenses/:id   the same fields
//   DELETE /api/expenses/:id
// ==========================================
import express from 'express';
import prisma from '../db.js';
import { verifyToken } from './auth.js';
import { todayIst } from '../utils/googleAnalytics.js';

const router = express.Router();

// Keep these lists in step with frontend/src/components/Expenses.jsx
const CATEGORIES = [
  'Spices Stock', 'Spice boxes & pouches', 'Packaging', 'Address Label Roll', 'Courier & shipping', 'Advertising', 'Equipment', 'Website & software',
  'Salaries & wages', 'Rent & electricity', 'Travel & fuel', 'Licences, taxes & fees', 'Other'
];
const SPICES = 'Spices Stock'; // saved with the spice and its weight
const COUNTED = ['Spice boxes & pouches', 'Packaging', 'Address Label Roll']; // saved with their number
const PAID_WITH = ['UPI', 'Card', 'Bank transfer', 'Cash'];
const FIRST_DATE = '2020-01-01';
const MAX_AMOUNT = 10_000_000;
const MAX_WEIGHT_KG = 100_000;
const MAX_PIECES = 1_000_000;
const MAX_ID = 2_147_483_647; // the largest number the id column can hold

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const isRealDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

// The expense in a request: { data } to save, or { error } to show
function readExpense(body = {}) {
  const date = text(body.date);
  if (!isRealDate(date)) return { error: 'Choose the date you paid.' };
  if (date > todayIst()) return { error: 'The date cannot be in the future.' };
  if (date < FIRST_DATE) return { error: 'Please check the year of the date.' };

  const amount = typeof body.amount === 'number' ? Math.round(body.amount * 100) / 100 : NaN;
  if (!(amount > 0)) return { error: 'Enter the amount you paid.' };
  if (amount > MAX_AMOUNT) return { error: 'The amount is too large. Please check it.' };

  if (!CATEGORIES.includes(body.category)) return { error: 'Choose a category.' };

  // All three are optional, and only kept for the categories they belong to
  const spice = body.category === SPICES ? text(body.spice) : '';
  if (spice.length > 100) return { error: 'Please choose the spice again.' };
  const weightKg = body.category === SPICES ? body.weightKg ?? null : null;
  if (weightKg !== null && !(typeof weightKg === 'number' && weightKg >= 0.001 && weightKg <= MAX_WEIGHT_KG)) {
    return { error: 'Please check the weight in kg.' };
  }
  const pieces = COUNTED.includes(body.category) ? body.pieces ?? null : null;
  if (pieces !== null && !(Number.isInteger(pieces) && pieces >= 1 && pieces <= MAX_PIECES)) {
    return { error: 'Please check the number. It must be a whole number.' };
  }

  const description = text(body.description);
  if (description.length > 200) return { error: 'Please keep "What was it for" under 200 characters.' };

  const paidTo = text(body.paidTo);
  if (paidTo.length > 100) return { error: 'Please keep "Paid to" under 100 characters.' };
  const paidWith = text(body.paidWith);
  if (paidWith && !PAID_WITH.includes(paidWith)) return { error: 'Choose how it was paid.' };
  const note = text(body.note);
  if (note.length > 500) return { error: 'Please keep the note under 500 characters.' };

  return {
    data: {
      date: new Date(date),
      amount,
      category: body.category,
      spice: spice || null,
      weightKg: weightKg === null ? null : Math.round(weightKg * 1000) / 1000,
      pieces,
      description,
      paidTo: paidTo || null,
      paidWith: paidWith || null,
      note: note || null
    }
  };
}

const readId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= MAX_ID ? id : null;
};

// The date is a plain day without a time: "2026-12-28"
const view = (expense) => ({ ...expense, date: expense.date.toISOString().slice(0, 10) });

router.use(verifyToken, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { role: true } });
    if (user?.role !== 'ADMIN') return res.status(403).json({ error: 'Access denied: Admins only' });
    next();
  } catch (error) {
    console.error('Expenses admin check error:', error);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

router.get('/', async (req, res) => {
  try {
    const expenses = await prisma.expense.findMany({ orderBy: [{ date: 'desc' }, { id: 'desc' }] });
    res.json(expenses.map(view));
  } catch (error) {
    console.error('Expenses list error:', error);
    res.status(500).json({ error: 'Could not load the expenses.' });
  }
});

router.post('/', async (req, res) => {
  const { data, error: problem } = readExpense(req.body);
  if (problem) return res.status(400).json({ error: problem });
  try {
    res.status(201).json(view(await prisma.expense.create({ data })));
  } catch (error) {
    console.error('Expense save error:', error);
    res.status(500).json({ error: 'Could not save the expense. Please try again.' });
  }
});

router.put('/:id', async (req, res) => {
  const id = readId(req.params.id);
  if (!id) return res.status(404).json({ error: 'This expense no longer exists.' });
  const { data, error: problem } = readExpense(req.body);
  if (problem) return res.status(400).json({ error: problem });
  try {
    res.json(view(await prisma.expense.update({ where: { id }, data })));
  } catch (error) {
    if (error.code === 'P2025') return res.status(404).json({ error: 'This expense no longer exists.' });
    console.error('Expense update error:', error);
    res.status(500).json({ error: 'Could not save the expense. Please try again.' });
  }
});

router.delete('/:id', async (req, res) => {
  const id = readId(req.params.id);
  try {
    if (id) await prisma.expense.deleteMany({ where: { id } }); // already gone: nothing left to do
    res.json({ success: true });
  } catch (error) {
    console.error('Expense delete error:', error);
    res.status(500).json({ error: 'Could not delete the expense. Please try again.' });
  }
});

export default router;
