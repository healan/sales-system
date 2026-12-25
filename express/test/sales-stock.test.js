import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Use a temporary data folder so tests never touch express/data.
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-test-'));
process.env.DATA_DIR = dir;
const {
  updateQuantity, srchQuantity, srchSales, cancelSale, returnSale, srchProfit, srchProfitDaily, delProduct,
  srchProduct, srchInventory, addProduct, updateProduct, updateInventory, adjustStock, srchAdjustments,
} = await import('../jsonApi.js');

const write = (table, rows) => fs.writeFile(path.join(dir, `${table}.json`), JSON.stringify(rows));
const read = async (table) => JSON.parse(await fs.readFile(path.join(dir, `${table}.json`), 'utf8'));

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
const sell = (value, id = 'MUG') => call(updateQuantity, { id, field: 'cur_sale_cnt', value });

beforeEach(async () => {
  await write('product', [{ prod_cd: 'MUG', pur_price: 100, sale_price: 250 }]);
  await write('quantity', [{ prod_cd: 'MUG', sale_cnt: 2, sale_date: null }]);
  await write('inventory', [{ prod_cd: 'MUG', invt_cnt: 10 }]);
  await write('sales_history', []);
  await fs.rm(path.join(dir, 'stock_adjustments.json'), { force: true });
});
after(() => fs.rm(dir, { recursive: true }));

test('a sale deducts stock and is recorded', async () => {
  assert.equal((await sell(3)).code, 200);
  assert.equal((await read('inventory'))[0].invt_cnt, 7);
  assert.equal((await read('quantity'))[0].sale_cnt, 5);
  assert.equal((await read('sales_history'))[0].sale_cnt, 3);
  assert.equal((await call(srchQuantity)).body.rows[0].invt_cnt, 7);
});

test('the last units can be sold', async () => {
  assert.equal((await sell(10)).code, 200);
  assert.equal((await read('inventory'))[0].invt_cnt, 0);
});

test('a sale above stock is rejected and changes nothing', async () => {
  const res = await sell(11);
  assert.equal(res.code, 409);
  assert.match(res.body.error, /남은 재고는 10개/);
  assert.equal((await read('inventory'))[0].invt_cnt, 10);
  assert.equal((await read('quantity'))[0].sale_cnt, 2);
  assert.deepEqual(await read('sales_history'), []);
});

test('simultaneous sales cannot oversell', async () => {
  const codes = (await Promise.all([sell(6), sell(6)])).map((res) => res.code).sort();
  assert.deepEqual(codes, [200, 409]);
  assert.equal((await read('inventory'))[0].invt_cnt, 4);
});

const month = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
const cancel = (id) => call(cancelSale, { id });
const giveBack = (id, count, restock = true) => call(returnSale, { id, count, restock });
const stock = async () => (await read('inventory'))[0].invt_cnt;
const sold = async () => (await read('quantity'))[0].sale_cnt;
const profit = async () => {
  const [row] = (await call(srchProfit, {}, { dt: month() })).body.rows;
  return row ? [row.sales_amt, row.margin_amt] : null;
};

test('canceling a sale restores stock, total sold and revenue, once', async () => {
  await sell(4);
  assert.deepEqual(await profit(), [1000, 600]);
  assert.equal((await cancel(1)).body.stock_change, 4);
  assert.deepEqual([await stock(), await sold(), await profit()], [10, 2, null]);
  assert.deepEqual((await call(srchProfitDaily, {}, { dt: month() })).body.rows, []);
  assert.equal((await cancel(1)).code, 409);
  assert.equal(await stock(), 10);
  assert.ok((await call(srchSales, {}, { dt: month() })).body.rows[0].canceled_at);
});

test('canceling a sale made before stock linking leaves stock alone', async () => {
  await write('sales_history', [{ id: 1, prod_cd: 'MUG', sale_date: '2026-10-03', sale_cnt: 2, pur_price: 100, sale_price: 250 }]);
  assert.equal((await cancel(1)).body.stock_change, 0);
  assert.deepEqual([await stock(), await sold()], [10, 0]);
});

test('a partial return restocks and reduces revenue and profit', async () => {
  await sell(4);
  assert.equal((await giveBack(1, 1)).code, 200);
  assert.deepEqual([await stock(), await sold(), await profit()], [7, 5, [750, 450]]);
  const rows = (await call(srchSales, {}, { dt: month() })).body.rows;
  assert.deepEqual(rows.map((row) => [row.id, row.sale_cnt, row.returned_cnt]), [[2, -1, 0], [1, 4, 1]]);
});

test('a damaged return keeps stock and loses the purchase cost', async () => {
  await sell(4);
  assert.equal((await giveBack(1, 1, false)).body.stock_change, 0);
  assert.deepEqual([await stock(), await profit()], [6, [750, 350]]);
});

test('returns cannot exceed the sale, even when simultaneous', async () => {
  await sell(4);
  const codes = (await Promise.all([giveBack(1, 3), giveBack(1, 3)])).map((res) => res.code).sort();
  assert.deepEqual(codes, [200, 409]);
  assert.equal((await giveBack(1, 0)).code, 400);
  assert.equal((await giveBack(1, -1)).code, 400);
  assert.equal((await giveBack(2, 1)).code, 404);
  assert.equal(await stock(), 9);
});

test('a return must be canceled before its sale, and cannot take sold stock', async () => {
  await sell(10);
  await giveBack(1, 2);
  assert.equal((await cancel(1)).code, 409);
  await sell(2);
  assert.equal((await cancel(2)).code, 409);
  await cancel(3);
  assert.equal((await cancel(2)).body.stock_change, -2);
  assert.equal((await cancel(1)).code, 200);
  assert.deepEqual([await stock(), await sold()], [10, 2]);
});

test('sales of a deleted product can still be canceled or returned without restocking', async () => {
  await sell(2);
  await sell(1);
  await call(delProduct, {}, { id: 'MUG' });
  assert.equal((await giveBack(1, 1)).code, 409);
  assert.equal((await giveBack(1, 1, false)).code, 200);
  assert.equal((await cancel(2)).code, 200);
});

const add = (name, code) => call(addProduct, { name, code, purprice: 100, saleprice: 300 });
const productNames = async () => (await call(srchProduct)).body.rows.map((row) => [row.prod_cd, row.prod_nm]);

test('a product without a name shows its code, and can be renamed', async () => {
  assert.deepEqual(await productNames(), [['MUG', 'MUG']]);
  assert.equal((await call(updateProduct, { id: 'MUG', name: ' 머그컵 ', purprice: 120, saleprice: 260 })).code, 200);
  assert.deepEqual(await read('product'), [{ prod_cd: 'MUG', pur_price: 120, sale_price: 260, prod_nm: '머그컵' }]);
  assert.equal((await call(srchQuantity)).body.rows[0].prod_nm, '머그컵');
  assert.equal((await call(srchInventory)).body.rows[0].prod_nm, '머그컵');
});

test('a new product gets a free code when none is given', async () => {
  assert.equal((await add('토트백')).body.prod_cd, 'P0001');
  assert.equal((await add('노트')).body.prod_cd, 'P0002');
  assert.equal((await add('물병', 'BOTTLE')).body.prod_cd, 'BOTTLE');
  assert.equal((await read('inventory')).length, 4);
});

test('a code used in past sales is not given to a new product', async () => {
  await write('sales_history', [{ id: 1, prod_cd: 'P0001', sale_date: '2026-10-03', sale_cnt: 2, pur_price: 1, sale_price: 2 }]);
  assert.equal((await add('새 상품')).body.prod_cd, 'P0002');
});

test('invalid or duplicate products are rejected', async () => {
  await add('토트백');
  assert.equal((await add('토트백')).code, 409);
  assert.equal((await add('다른 이름', 'mug')).code, 409);
  assert.equal((await add('  ')).code, 400);
  assert.equal((await call(addProduct, { name: '펜', purprice: '', saleprice: 100 })).code, 400);
  assert.equal((await call(updateProduct, { id: 'MUG', name: '토트백', purprice: 1, saleprice: 1 })).code, 409);
  assert.equal((await call(updateProduct, { id: 'MUG', name: 'MUG', purprice: 1, saleprice: 1 })).code, 200);
});

test('reports follow a rename and keep the name of a deleted product', async () => {
  const names = async () => [
    (await call(srchSales, {}, { dt: month() })).body.rows[0].prod_nm,
    (await call(srchProfit, {}, { dt: month() })).body.rows[0].prod_nm,
  ];
  await call(updateProduct, { id: 'MUG', name: '머그컵', purprice: 100, saleprice: 250 });
  await sell(2);
  await call(updateProduct, { id: 'MUG', name: '큰 머그컵', purprice: 100, saleprice: 250 });
  assert.deepEqual(await names(), ['큰 머그컵', '큰 머그컵']);
  await call(delProduct, {}, { id: 'MUG' });
  assert.deepEqual(await names(), ['머그컵', '머그컵']);
});

const adjust = (count, reason = 'count', expected = 10) => call(adjustStock, { id: 'MUG', count, expected, reason });
const records = async () => (await call(srchAdjustments)).body.rows;

test('a stock count sets the stock and is recorded, newest first', async () => {
  assert.deepEqual(await records(), []);
  assert.equal((await adjust(7, 'damage')).code, 200);
  assert.equal((await adjust(9, 'count', 7)).code, 200);
  assert.equal(await stock(), 9);
  const rows = await records();
  assert.deepEqual(rows.map((row) => [row.before, row.after, row.reason, row.pur_price]), [[7, 9, 'count', 100], [10, 7, 'damage', 100]]);
  assert.deepEqual((await call(srchProfit, {}, { dt: month() })).body.rows, []);
  assert.equal((await adjust(0, 'own', 9)).code, 200);
  assert.equal(await stock(), 0);
});

test('a stock count does not overwrite a change made while counting', async () => {
  await sell(2);
  const res = await adjust(9);
  assert.equal(res.code, 409);
  assert.match(res.body.error, /8개로 바뀌었어요/);
  assert.equal(await stock(), 8);
  const codes = (await Promise.all([adjust(5, 'count', 8), adjust(6, 'count', 8)])).map((result) => result.code);
  assert.deepEqual(codes, [200, 409]);
  assert.equal((await records()).length, 1);
});

test('invalid stock counts change nothing', async () => {
  for (const args of [[-1], [1.5], ['7'], [10], [null], [7, 'other'], [12, 'damage']]) assert.equal((await adjust(...args)).code, 400);
  assert.equal((await call(adjustStock, { id: 'NOPE', count: 1, expected: 0, reason: 'count' })).code, 404);
  assert.equal(await stock(), 10);
  assert.deepEqual(await records(), []);
});

test('the code of a deleted product with stock records is not reused', async () => {
  const code = (await add('새 상품')).body.prod_cd;
  await call(updateInventory, { id: code, field: 'cur_invt_cnt', value: 3 });
  await call(adjustStock, { id: code, count: 1, expected: 3, reason: 'own' });
  await call(delProduct, {}, { id: code });
  assert.notEqual((await add('다른 상품')).body.prod_cd, code);
  assert.equal((await records())[0].prod_nm, '새 상품');
});

test('impossible numbers and overlong codes are refused', async () => {
  for (const value of [1e300, 1e10, true, null, [5], '', -1, 1.5]) {
    assert.equal((await call(updateInventory, { id: 'MUG', field: 'cur_invt_cnt', value })).code, 400, String(value));
    assert.equal((await call(addProduct, { name: 'New', purprice: value, saleprice: 1 })).code, 400, String(value));
  }
  assert.equal((await call(adjustStock, { id: 'MUG', count: 1e300, expected: 10, reason: 'count' })).code, 400);
  assert.equal((await call(addProduct, { name: 'New', purprice: 1, saleprice: 1, code: 'x'.repeat(41) })).code, 400);
  assert.equal((await read('inventory'))[0].invt_cnt, 10);
});
