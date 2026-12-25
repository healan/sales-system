import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-expense-'));
process.env.DATA_DIR = dir;
const { addExpense, delExpense, srchExpenses, updateExpense } = await import('../expenses.js');
const { runTool } = await import('../chatTools.js');
const { localDate } = await import('../jsonApi.js');

const write = (table, rows) => fs.writeFile(path.join(dir, `${table}.json`), JSON.stringify(rows));
async function call(handler, body = {}, params = {}) {
  const res = {
    code: 200,
    status(code) { this.code = code; return this; },
    send(data) { this.body = data; return this; },
    sendStatus(code) { this.code = code; return this; },
  };
  await handler({ body, params }, res);
  return res;
}
const show = async (dt) => (await call(srchExpenses, {}, { dt })).body;
const rent = { kind: 'monthly', category: 'rent', memo: '월세', amount: 500, month: '2026-01' };
const box = { kind: 'once', category: 'delivery', memo: '', amount: 30, date: '2026-03-31' };

beforeEach(async () => {
  await fs.rm(path.join(dir, 'expenses.json'), { force: true });
  await write('sales_history', [
    { id: 1, prod_cd: 'MUG', sale_date: '2026-03-05', sale_cnt: 10, pur_price: 100, sale_price: 250 },
    { id: 2, prod_cd: 'MUG', sale_date: '2026-03-06', sale_cnt: 4, pur_price: 100, sale_price: 250, canceled_at: '2026-03-06' },
  ]);
});
after(() => fs.rm(dir, { recursive: true }));

test('with no expenses the money left is the gross profit', async () => {
  const { rows, total, sales, margin, net } = await show('2026-03');
  assert.deepEqual({ rows, total, sales, margin, net }, { rows: [], total: 0, sales: 2500, margin: 1500, net: 1500 });
});

test('monthly expenses count every month, one-time ones only in theirs', async () => {
  assert.equal((await call(addExpense, rent)).code, 200);
  assert.equal((await call(addExpense, box)).code, 200);
  assert.deepEqual([(await show('2025-12')).total, (await show('2026-01')).total, (await show('2026-03')).total, (await show('2026-04')).total], [0, 500, 530, 500]);
  const march = await show('2026-03');
  assert.equal(march.net, 970);
  assert.deepEqual(march.rows.map((row) => row.category_nm), ['임대료', '배송·포장']);
  assert.equal((await show('2026-04')).net, -500);
});

test('changing a monthly expense keeps earlier months', async () => {
  await call(addExpense, rent);
  const { rows: [row] } = await show('2026-03');
  assert.equal((await call(updateExpense, { ...rent, id: row.id, amount: 600, month: '2026-03' })).code, 200);
  assert.deepEqual([(await show('2026-02')).total, (await show('2026-03')).total, (await show('2026-05')).total], [500, 600, 600]);
  // A change made for an earlier month replaces the later one instead of counting twice.
  const { rows: [first] } = await show('2026-02');
  await call(updateExpense, { ...rent, id: first.id, amount: 700, month: '2026-02' });
  assert.deepEqual([(await show('2026-01')).total, (await show('2026-02')).total, (await show('2026-03')).total], [500, 700, 700]);
});

test('stopping a monthly expense keeps earlier months, also across a year', async () => {
  await call(addExpense, { ...rent, month: '2025-11' });
  const { rows: [row] } = await show('2026-01');
  await call(updateExpense, { ...rent, id: row.id, amount: 600, month: '2026-03' });
  assert.equal((await call(delExpense, {}, { id: String(row.id), dt: '2026-01' })).code, 200);
  assert.deepEqual([(await show('2025-12')).total, (await show('2026-01')).total, (await show('2026-04')).total], [500, 0, 0]);
  assert.equal((await call(delExpense, {}, { id: String(row.id), dt: '2026-01' })).code, 404);
});

test('a one-time expense can be moved and removed', async () => {
  await call(addExpense, box);
  const { rows: [row] } = await show('2026-03');
  await call(updateExpense, { ...box, id: row.id, amount: 40, date: '2026-04-01', month: '2026-03' });
  assert.deepEqual([(await show('2026-03')).total, (await show('2026-04')).total], [0, 40]);
  await call(delExpense, {}, { id: String(row.id), dt: '2026-04' });
  assert.equal((await show('2026-04')).total, 0);
});

test('wrong input is refused and nothing is saved', async () => {
  const year = Number(localDate().slice(0, 4)) + 1;
  const bad = [
    { ...box, amount: 0 }, { ...box, amount: -5 }, { ...box, amount: 1.5 }, { ...box, amount: '30' }, { ...box, amount: 1e10 },
    { ...box, category: 'x' }, { ...box, category: 'toString' }, { ...box, category: undefined }, { ...box, memo: 'a'.repeat(61) },
    { ...box, date: '2026-02-30' }, { ...box, date: `${year}-01-01` }, { ...box, kind: 'x' }, { ...rent, month: '2026-13' }, { ...rent, month: `${year}-01` }, {},
  ];
  for (const body of bad) assert.equal((await call(addExpense, body)).code, 400, JSON.stringify(body));
  assert.equal((await call(srchExpenses, {}, { dt: '2026-3' })).code, 400);
  assert.equal((await call(updateExpense, { ...box, id: 9, month: '2026-03' })).code, 404);
  await assert.rejects(fs.access(path.join(dir, 'expenses.json')));
});

test('the chat can read expenses', async () => {
  await call(addExpense, rent);
  const { data, source } = await runTool('expense_report', { month: '2026-03' }, '2026-03-31');
  assert.deepEqual([data.margin, data.total, data.net], [1500, 500, 1000]);
  assert.ok(source.rows.some((row) => row.name === '남은 돈' && row.value === '1,000원'));
  assert.ok((await runTool('expense_report', { month: 3 }, '2026-03-31')).error);
});
