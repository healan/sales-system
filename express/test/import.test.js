import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-import-'));
process.env.DATA_DIR = dir;
const { importProducts, importSales, MAX_ROWS } = await import('../importRows.js');
const { cancelSale, localDate, srchProfit } = await import('../jsonApi.js');

const write = (table, rows) => fs.writeFile(path.join(dir, `${table}.json`), JSON.stringify(rows));
const read = async (table) => JSON.parse(await fs.readFile(path.join(dir, `${table}.json`), 'utf8'));
async function call(handler, body, params = {}) {
  const res = { code: 200, status(code) { this.code = code; return this; }, send(data) { this.body = data; return this; } };
  await handler({ body, params }, res);
  return res;
}
const products = async (rows, options = {}) => call(importProducts, { rows: rows.map((row, index) => ({ line: index + 2, ...row })), preview: false, ...options });
const sales = async (rows, options = {}) => call(importSales, { rows: rows.map((row, index) => ({ line: index + 2, ...row })), preview: false, ...options });

beforeEach(async () => {
  await write('product', [{ prod_cd: 'MUG', prod_nm: 'Mug', pur_price: 100, sale_price: 250 }]);
  await write('quantity', [{ prod_cd: 'MUG', sale_cnt: 0, sale_date: null }]);
  await write('inventory', [{ prod_cd: 'MUG', invt_cnt: 10 }]);
  await write('sales_history', []);
});
after(() => fs.rm(dir, { recursive: true }));

test('a preview reports changes and saves nothing', async () => {
  const before = await Promise.all(['product', 'inventory', 'sales_history'].map(read));
  const res = await products([{ name: 'Lamp', cost: '10', price: '20', stock: '3' }, { name: 'Mug', cost: '100', price: '300' }], { preview: true });
  assert.deepEqual(res.body, { added: 1, updated: 1, unchanged: 0, stock_kept: 0, problems: [] });
  assert.equal((await sales([{ date: '2026-01-02', name: 'Mug', count: '2' }], { preview: undefined })).body.added, 1);
  assert.deepEqual(await Promise.all(['product', 'inventory', 'sales_history'].map(read)), before);
});

test('new products get a code and stock, known ones only new prices', async () => {
  await write('sales_history', [{ id: 1, prod_cd: 'P0001', sale_date: '2026-01-01', sale_cnt: 1 }]);
  const res = await products([{ name: 'Lamp', cost: 10, price: 20, stock: 3 }, { name: 'mug', cost: 110, price: 300, stock: 99 }, { name: 'Pen', cost: 1, price: 2, code: 'P0002' }]);
  assert.deepEqual(res.body, { added: 2, updated: 1, unchanged: 0, stock_kept: 1, problems: [] });
  assert.deepEqual((await read('product')).map((row) => [row.prod_cd, row.prod_nm, row.sale_price]), [['MUG', 'mug', 300], ['P0003', 'Lamp', 20], ['P0002', 'Pen', 2]]);
  assert.deepEqual((await read('inventory')).map((row) => row.invt_cnt), [10, 3, 0]);
  assert.equal((await read('quantity')).length, 3);
});

test('product rows with problems are named by line and the rest is saved', async () => {
  const res = await products([
    { name: '', cost: 1, price: 2 }, { name: 'A', cost: 'x', price: 2 }, { name: 'B', cost: 1, price: 2, stock: '-1' },
    { name: 'C', cost: 1, price: 2 }, { name: 'c', cost: 1, price: 3 }, { name: 'D', cost: 1.5, price: 2 },
  ]);
  assert.deepEqual(res.body.problems.map((row) => row.line), [2, 3, 4, 6, 7]);
  assert.deepEqual((await read('product')).map((row) => row.prod_nm), ['Mug', 'C']);
});

test('a code cannot take over the name of another product', async () => {
  await products([{ name: 'Lamp', cost: 1, price: 2 }]);
  const res = await products([{ name: 'Lamp', cost: 1, price: 2, code: 'MUG' }]);
  assert.equal(res.body.problems.length, 1);
  assert.equal((await read('product'))[0].prod_nm, 'Mug');
});

test('past sales count as revenue and leave stock alone', async () => {
  const res = await sales([{ date: '2026-01-02', name: 'Mug', count: 2 }, { date: '2026-01-05', code: 'mug', count: 1, price: 200 }]);
  assert.deepEqual(res.body, { added: 2, duplicates: 0, amount: 700, from: '2026-01-02', to: '2026-01-05', problems: [] });
  assert.equal((await read('inventory'))[0].invt_cnt, 10);
  assert.deepEqual(await read('quantity'), [{ prod_cd: 'MUG', sale_cnt: 3, sale_date: '2026-01-05' }]);
  const profit = await call(srchProfit, {}, { dt: '2026-01' });
  assert.deepEqual([profit.body.rows[0].sales_amt, profit.body.rows[0].margin_amt], [700, 400]);
  await call(cancelSale, { id: 1 });
  assert.equal((await read('inventory'))[0].invt_cnt, 10);
});

test('the same file twice adds nothing, equal sales in one file both count', async () => {
  const rows = [{ date: '2026-01-02', name: 'Mug', count: 2 }, { date: '2026-01-02', name: 'Mug', count: 2 }];
  assert.equal((await sales(rows)).body.added, 2);
  const again = await sales([...rows, { date: '2026-01-03', name: 'Mug', count: 1 }]);
  assert.deepEqual([again.body.added, again.body.duplicates], [1, 2]);
  assert.equal((await read('sales_history')).length, 3);
  await Promise.all([sales([{ date: '2026-01-04', name: 'Mug', count: 1 }]), sales([{ date: '2026-01-04', name: 'Mug', count: 1 }])]);
  assert.equal((await read('sales_history')).length, 4);
});

test('sales can be taken out of stock, but never below zero', async () => {
  const res = await sales([{ date: '2026-01-02', name: 'Mug', count: 7 }, { date: '2026-01-03', name: 'Mug', count: 4 }, { date: '2026-01-04', name: 'Mug', count: 3 }], { deduct: true });
  assert.deepEqual([res.body.added, res.body.problems.map((row) => row.line)], [2, [3]]);
  assert.equal((await read('inventory'))[0].invt_cnt, 0);
  await call(cancelSale, { id: 1 });
  assert.equal((await read('inventory'))[0].invt_cnt, 7);
});

test('unreadable sales rows are left out', async () => {
  const [year, ...rest] = localDate().split('-');
  const res = await sales([
    { date: '2026-02-30', name: 'Mug', count: 1 }, { date: `${Number(year) + 1}-${rest.join('-')}`, name: 'Mug', count: 1 }, { date: '2026-01-02', name: 'Hat', count: 1 },
    { date: '2026-01-02', name: 'Mug', count: 0 }, { date: '2026-01-02', name: 'Mug', count: 1, price: 'free' }, { date: '2026-01-02', name: '', count: 1 },
  ]);
  assert.equal(res.body.added, 0);
  assert.equal(res.body.problems.length, 6);
  assert.deepEqual(await read('sales_history'), []);
});

test('empty and oversized lists are refused', async () => {
  for (const rows of [undefined, [], [null], Array(MAX_ROWS + 1).fill({})]) {
    assert.equal((await call(importProducts, { rows, preview: false })).code, 400);
    assert.equal((await call(importSales, { rows, preview: false })).code, 400);
  }
});
