import { fail, grossProfit, localDate, mutate, readTable, sendError, writeTable } from './jsonApi.js';

export const CATEGORIES = { rent: '임대료', wage: '인건비', fee: '수수료', delivery: '배송·포장', ad: '광고', utility: '공과금', etc: '기타' };
const MAX_AMOUNT = 9_999_999_999;

// Two kinds of rows:
//   once:    { id, kind, category, memo, amount, date }
//   monthly: { id, kind, category, memo, amount, from, to, series } counted in full in every month from..to.
// Changing a monthly expense closes the old row and starts a new one in the same series, so past months keep their amount.
async function readExpenses() {
  try {
    return await readTable('expenses');
  } catch (error) {
    if (error.code === 'ENOENT') return []; // created with the first expense
    throw error;
  }
}

export const inMonth = (row, month) => (row.kind === 'monthly' ? row.from <= month && (!row.to || row.to >= month) : row.date.startsWith(month));
const nextId = (rows) => rows.reduce((max, row) => Math.max(max, row.id, row.series || 0), 0) + 1;
const validMonth = (value) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

function monthBefore(month) {
  const [year, index] = month.split('-').map(Number);
  return index === 1 ? `${year - 1}-12` : `${year}-${String(index - 1).padStart(2, '0')}`;
}

// What is left of the month's sales after product costs and expenses.
export async function monthResult(month) {
  const [rows, history] = await Promise.all([readExpenses(), readTable('sales_history')]);
  const expenses = rows.filter((row) => inMonth(row, month));
  const total = expenses.reduce((sum, row) => sum + row.amount, 0);
  const { sales, margin } = grossProfit(history, month);
  return { expenses, total, sales, margin, net: margin - total };
}

function readInput(body) {
  const memo = typeof body.memo === 'string' ? body.memo.trim() : '';
  if (!Object.hasOwn(CATEGORIES, String(body.category))) throw fail(400, '지출 종류를 골라 주세요.');
  if (memo.length > 60) throw fail(400, '메모를 60자 이하로 입력해 주세요.');
  if (!Number.isInteger(body.amount) || body.amount < 1 || body.amount > MAX_AMOUNT) throw fail(400, '금액을 1원 이상의 숫자로 입력해 주세요.');
  return { category: body.category, memo, amount: body.amount };
}
function readDate(value) {
  if (!validDate(value)) throw fail(400, '날짜를 확인해 주세요.');
  if (value > localDate()) throw fail(400, '오늘까지의 날짜를 골라 주세요.');
  return value;
}
function readMonth(value) {
  if (!validMonth(value) || value > localDate().slice(0, 7)) throw fail(400, '월을 확인해 주세요.');
  return value;
}

// Ends a monthly expense, so nothing of its series is counted from this month on.
const endSeries = (rows, series, month) => rows
  .filter((row) => row.series !== series || row.from < month)
  .map((row) => (row.series === series && (!row.to || row.to >= month) ? { ...row, to: monthBefore(month) } : row));

function findRow(rows, id, month) {
  const row = rows.find((item) => item.id === Number(id));
  if (!row || (row.kind === 'monthly' && !inMonth(row, month))) throw fail(404, '지출을 찾을 수 없어요. 새로고침해 주세요.');
  return row;
}

export async function srchExpenses(req, res) {
  try {
    if (!validMonth(req.params.dt)) throw fail(400, '월을 확인해 주세요.');
    const { expenses, ...result } = await monthResult(req.params.dt);
    const rows = expenses
      .map((row) => ({ ...row, category_nm: CATEGORIES[row.category] }))
      .sort((a, b) => (a.kind === b.kind ? (b.date || '').localeCompare(a.date || '') || b.amount - a.amount : a.kind === 'monthly' ? -1 : 1));
    res.send({ rows, ...result });
  } catch (error) {
    sendError(res, error, '지출을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function addExpense(req, res) {
  try {
    await mutate(async () => {
      const values = readInput(req.body);
      const rows = await readExpenses();
      const id = nextId(rows);
      if (req.body.kind === 'monthly') rows.push({ id, kind: 'monthly', ...values, from: readMonth(req.body.month), to: null, series: id });
      else if (req.body.kind === 'once') rows.push({ id, kind: 'once', ...values, date: readDate(req.body.date) });
      else throw fail(400, '한 번인지 매달인지 골라 주세요.');
      await writeTable('expenses', rows);
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '지출을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

// A monthly expense changes from the given month on.
export async function updateExpense(req, res) {
  try {
    await mutate(async () => {
      const values = readInput(req.body);
      const month = readMonth(req.body.month);
      const rows = await readExpenses();
      const row = findRow(rows, req.body.id, month);
      if (row.kind === 'once') {
        Object.assign(row, values, { date: readDate(req.body.date) });
        await writeTable('expenses', rows);
      } else {
        await writeTable('expenses', [...endSeries(rows, row.series, month), { id: nextId(rows), kind: 'monthly', ...values, from: month, to: null, series: row.series }]);
      }
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '지출을 고치지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

// A one-time expense is removed. A monthly one stops from the given month on.
export async function delExpense(req, res) {
  try {
    await mutate(async () => {
      const month = readMonth(req.params.dt);
      const rows = await readExpenses();
      const row = findRow(rows, req.params.id, month);
      await writeTable('expenses', row.kind === 'once' ? rows.filter((item) => item !== row) : endSeries(rows, row.series, month));
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '지출을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}
