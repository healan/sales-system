import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The shop's records stay outside the repository, so they are never committed. express/data only holds the demo data.
export const demoDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
export const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(os.homedir(), 'sales-system-data'));
let mutationQueue = Promise.resolve();

// First run only: starts from the demo data. A folder that already has records is never filled in,
// so a lost file shows up as an error instead of being hidden by demo numbers.
export async function prepareData() {
  await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  const isTable = (name) => name.endsWith('.json');
  if ((await fs.readdir(dataDirectory)).some(isTable)) return;
  for (const name of (await fs.readdir(demoDirectory)).filter(isTable)) {
    await fs.copyFile(path.join(demoDirectory, name), path.join(dataDirectory, name), fs.constants.COPYFILE_EXCL);
  }
}

export async function readTable(table) {
  const contents = await fs.readFile(path.join(dataDirectory, `${table}.json`), 'utf8');
  const rows = JSON.parse(contents);
  if (!Array.isArray(rows)) throw new Error(`Invalid JSON table: ${table}`);
  return rows;
}

// Created with the first stock count, so older data folders do not have it.
async function readAdjustments() {
  try {
    return await readTable('stock_adjustments');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function writeTable(table, rows) {
  const filePath = path.join(dataDirectory, `${table}.json`);
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(rows, null, 2)}\n`, 'utf8');
  await fs.rename(temporaryPath, filePath);
}

export function mutate(action) {
  const result = mutationQueue.then(action);
  mutationQueue = result.catch(() => {});
  return result;
}

export function sendError(res, error, fallbackMessage) {
  const status = error.status || 500;
  res.status(status).send({ error: status === 500 ? fallbackMessage : error.message });
}

const MAX_NUMBER = 9_999_999_999; // ten digits, the same as the input fields
function validWholeNumber(value) {
  if (!['number', 'string'].includes(typeof value) || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number <= MAX_NUMBER ? number : null;
}

export function localDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

// Products saved before names existed fall back to their code.
export function nameOf(row) {
  return row.prod_nm || String(row.prod_cd);
}

// Current product name, or the name kept with the sale when the product was deleted.
export function nameFinder(products) {
  const byCode = new Map(products.map((row) => [row.prod_cd, nameOf(row)]));
  return (row) => byCode.get(row.prod_cd) || nameOf(row);
}

function nextId(rows) {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1;
}

// Returns are history rows with a negative sale_cnt and a return_of id.
function returnedCount(history, saleId) {
  return history
    .filter((row) => row.return_of === saleId && !row.canceled_at)
    .reduce((sum, row) => sum - row.sale_cnt, 0);
}

function activeSalesInMonth(history, month) {
  return history.filter((row) => !row.canceled_at && String(row.sale_date).startsWith(month));
}

export function saleAmounts(row) {
  const count = Number(row.sale_cnt) || 0;
  const salePrice = Number(row.sale_price) || 0;
  // A returned item that cannot be resold gives back the revenue but not its cost.
  const cost = row.restocked === false ? 0 : Number(row.pur_price) || 0;
  return { sales: salePrice * count, margin: (salePrice - cost) * count };
}

export function grossProfit(history, month) {
  return activeSalesInMonth(history, month).map(saleAmounts)
    .reduce((sum, row) => ({ sales: sum.sales + row.sales, margin: sum.margin + row.margin }), { sales: 0, margin: 0 });
}

export async function srchProduct(req, res) {
  try {
    const products = await readTable('product');
    res.send({ rows: products.map((row, index) => ({ rowno: index + 1, ...row, prod_nm: nameOf(row) })) });
  } catch (error) {
    sendError(res, error, '상품을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

function readProductInput(body, products, currentCode) {
  const name = String(body.name || '').trim();
  const purchasePrice = validWholeNumber(body.purprice);
  const salePrice = validWholeNumber(body.saleprice);
  if (!name || name.length > 60) throw fail(400, '상품명을 60자 이하로 입력해 주세요.');
  if (purchasePrice === null || salePrice === null) throw fail(400, '매입가와 판매가를 0 이상의 숫자로 입력해 주세요.');
  if (products.some((row) => row.prod_cd !== currentCode && nameOf(row).toLowerCase() === name.toLowerCase())) {
    throw fail(409, '같은 이름의 상품이 이미 있어요.');
  }
  return { prod_nm: name, pur_price: purchasePrice, sale_price: salePrice };
}

function newProductCode(products) {
  const used = new Set(products.map((row) => String(row.prod_cd).toUpperCase()));
  let next = 1;
  while (used.has(`P${String(next).padStart(4, '0')}`)) next += 1;
  return `P${String(next).padStart(4, '0')}`;
}

export async function addProduct(req, res) {
  try {
    let code = String(req.body.code || '').trim();
    if (code.length > 40) throw fail(400, '상품 코드를 40자 이하로 입력해 주세요.');
    await mutate(async () => {
      const [products, quantities, inventory, history, adjustments] = await Promise.all([
        readTable('product'), readTable('quantity'), readTable('inventory'), readTable('sales_history'), readAdjustments(),
      ]);
      const values = readProductInput(req.body, products);
      // Codes in old records stay taken, so a new product never inherits a deleted product's history.
      if (!code) code = newProductCode([...products, ...history, ...adjustments]);
      if (products.some((row) => String(row.prod_cd).toLowerCase() === code.toLowerCase())) throw fail(409, '이미 쓰고 있는 상품 코드예요.');

      products.push({ prod_cd: code, ...values });
      quantities.push({ prod_cd: code, sale_cnt: 0, sale_date: null });
      inventory.push({ prod_cd: code, invt_cnt: 0 });
      await writeTable('product', products);
      await writeTable('quantity', quantities);
      await writeTable('inventory', inventory);
    });
    res.send({ prod_cd: code });
  } catch (error) {
    sendError(res, error, '상품을 추가하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function updateProduct(req, res) {
  try {
    await mutate(async () => {
      const code = String(req.body.id || '').trim();
      const products = await readTable('product');
      const product = products.find((row) => row.prod_cd === code);
      if (!product) throw fail(404, '상품을 찾을 수 없어요. 새로고침해 주세요.');
      Object.assign(product, readProductInput(req.body, products, code));
      await writeTable('product', products);
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '상품을 수정하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function delProduct(req, res) {
  try {
    await mutate(async () => {
      const code = req.params.id;
      const [products, quantities, inventory] = await Promise.all([
        readTable('product'), readTable('quantity'), readTable('inventory'),
      ]);
      if (!products.some((row) => row.prod_cd === code)) throw fail(404, '상품을 찾을 수 없어요. 새로고침해 주세요.');
      await writeTable('product', products.filter((row) => row.prod_cd !== code));
      await writeTable('quantity', quantities.filter((row) => row.prod_cd !== code));
      await writeTable('inventory', inventory.filter((row) => row.prod_cd !== code));
      // Keep sales_history so reports retain sales for deleted products.
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '상품을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function srchQuantity(req, res) {
  try {
    const [products, quantities, inventory] = await Promise.all([
      readTable('product'), readTable('quantity'), readTable('inventory'),
    ]);
    const inventoryByCode = new Map(inventory.map((row) => [row.prod_cd, row]));
    const quantityByCode = new Map(quantities.map((row) => [row.prod_cd, row]));
    const rows = products.map((product, index) => {
      const quantity = quantityByCode.get(product.prod_cd) || {};
      return {
        rowno: index + 1,
        prod_cd: product.prod_cd,
        prod_nm: nameOf(product),
        pur_price: product.pur_price,
        sale_price: product.sale_price,
        sale_cnt: quantity.sale_cnt || 0,
        sale_date: quantity.sale_date || null,
        invt_cnt: Number(inventoryByCode.get(product.prod_cd)?.invt_cnt) || 0,
      };
    });
    res.send({ rows });
  } catch (error) {
    sendError(res, error, 'Could not read sales quantity data.');
  }
}

export async function updateQuantity(req, res) {
  try {
    await mutate(async () => {
      const code = String(req.body.id || '').trim();
      const value = req.body.field === 'cur_sale_cnt' ? validWholeNumber(req.body.value) : null;
      if (!code || value === null) throw fail(400, '상품과 판매 수량을 확인해 주세요.');

      const [products, quantities, history, inventory] = await Promise.all([
        readTable('product'), readTable('quantity'), readTable('sales_history'), readTable('inventory'),
      ]);
      const product = products.find((row) => row.prod_cd === code);
      const quantity = quantities.find((row) => row.prod_cd === code);
      if (!product || !quantity) throw fail(404, '상품을 찾을 수 없어요. 새로고침해 주세요.');
      const stock = inventory.find((row) => row.prod_cd === code);
      const available = Number(stock?.invt_cnt) || 0;
      if (value > available) throw fail(409, `${nameOf(product)} 재고가 부족해요. 남은 재고는 ${available}개인데 ${value}개를 입력했어요.`);

      const date = localDate();
      quantity.sale_cnt = (Number(quantity.sale_cnt) || 0) + value;
      quantity.sale_date = date;
      if (value > 0) {
        history.push({
          id: nextId(history),
          prod_cd: code,
          prod_nm: nameOf(product),
          sale_date: date,
          sale_cnt: value,
          pur_price: Number(product.pur_price) || 0,
          sale_price: Number(product.sale_price) || 0,
          stock_deducted: true,
        });
      }
      await writeTable('quantity', quantities);
      if (value > 0) {
        stock.invt_cnt = available - value;
        await writeTable('inventory', inventory);
        await writeTable('sales_history', history);
      }
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '판매를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function srchSales(req, res) {
  try {
    const month = req.params.dt;
    if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Month must use YYYY-MM format.');
    const [history, products] = await Promise.all([readTable('sales_history'), readTable('product')]);
    const findName = nameFinder(products);
    const rows = history
      .filter((row) => String(row.sale_date).startsWith(month))
      .sort((a, b) => b.sale_date.localeCompare(a.sale_date) || b.id - a.id)
      .map((row) => ({
        ...row,
        prod_nm: findName(row),
        sales_amt: saleAmounts(row).sales,
        returned_cnt: row.return_of ? 0 : returnedCount(history, row.id),
      }));
    res.send({ rows });
  } catch (error) {
    sendError(res, error, 'Could not read sales history.');
  }
}

// Undo an entry made by mistake, either a sale or a return. The row is kept but no longer counted.
export async function cancelSale(req, res) {
  try {
    let stockChange = 0;
    await mutate(async () => {
      const [quantities, inventory, history] = await Promise.all([
        readTable('quantity'), readTable('inventory'), readTable('sales_history'),
      ]);
      const entry = history.find((row) => row.id === Number(req.body.id));
      if (!entry) throw fail(404, '판매 기록을 찾을 수 없어요. 새로고침해 주세요.');
      if (entry.canceled_at) throw fail(409, '이미 취소한 기록이에요.');
      if (!entry.return_of && returnedCount(history, entry.id) > 0) {
        throw fail(409, '반품이 있는 판매예요. 반품을 먼저 취소해 주세요.');
      }

      // Sales recorded before stock was linked never reduced it, so there is nothing to put back.
      const affectsStock = entry.return_of ? entry.restocked : entry.stock_deducted;
      const stock = inventory.find((row) => row.prod_cd === entry.prod_cd);
      if (affectsStock && stock) {
        const available = Number(stock.invt_cnt) || 0;
        if (available + entry.sale_cnt < 0) {
          throw fail(409, `반품을 취소하려면 재고에서 ${-entry.sale_cnt}개를 빼야 하는데, ${nameFinder(await readTable('product'))(entry)} 재고가 ${available}개뿐이에요.`);
        }
        stock.invt_cnt = available + entry.sale_cnt;
        stockChange = entry.sale_cnt;
      }
      entry.canceled_at = localDate();
      const quantity = quantities.find((row) => row.prod_cd === entry.prod_cd);
      if (quantity) quantity.sale_cnt = Math.max(0, (Number(quantity.sale_cnt) || 0) - entry.sale_cnt);

      await writeTable('sales_history', history);
      await writeTable('quantity', quantities);
      await writeTable('inventory', inventory);
    });
    res.send({ stock_change: stockChange });
  } catch (error) {
    sendError(res, error, '취소하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

// Record goods a customer brought back, dated today.
export async function returnSale(req, res) {
  try {
    let stockChange = 0;
    await mutate(async () => {
      const count = validWholeNumber(req.body.count);
      const restock = req.body.restock;
      if (!count || typeof restock !== 'boolean') throw fail(400, '반품 수량을 확인해 주세요.');

      const [quantities, inventory, history] = await Promise.all([
        readTable('quantity'), readTable('inventory'), readTable('sales_history'),
      ]);
      const sale = history.find((row) => row.id === Number(req.body.id));
      if (!sale || sale.return_of) throw fail(404, '판매 기록을 찾을 수 없어요. 새로고침해 주세요.');
      if (sale.canceled_at) throw fail(409, '이미 취소한 판매예요.');
      const returnable = sale.sale_cnt - returnedCount(history, sale.id);
      if (count > returnable) throw fail(409, `이 판매에서 반품할 수 있는 수량은 ${returnable}개예요.`);

      const stock = inventory.find((row) => row.prod_cd === sale.prod_cd);
      if (restock && !stock) throw fail(409, '삭제한 상품이라 재고에 다시 넣을 수 없어요. 파손·폐기로 처리해 주세요.');
      if (restock) {
        stock.invt_cnt = (Number(stock.invt_cnt) || 0) + count;
        stockChange = count;
      }
      history.push({
        id: nextId(history),
        prod_cd: sale.prod_cd,
        prod_nm: sale.prod_nm,
        sale_date: localDate(),
        sale_cnt: -count,
        pur_price: sale.pur_price,
        sale_price: sale.sale_price,
        return_of: sale.id,
        restocked: restock,
      });
      const quantity = quantities.find((row) => row.prod_cd === sale.prod_cd);
      if (quantity) quantity.sale_cnt = Math.max(0, (Number(quantity.sale_cnt) || 0) - count);

      await writeTable('sales_history', history);
      await writeTable('quantity', quantities);
      await writeTable('inventory', inventory);
    });
    res.send({ stock_change: stockChange });
  } catch (error) {
    sendError(res, error, '반품을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function srchProfit(req, res) {
  try {
    const month = req.params.dt;
    if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Month must use YYYY-MM format.');
    const [history, products] = await Promise.all([readTable('sales_history'), readTable('product')]);
    const findName = nameFinder(products);
    const totals = new Map();
    activeSalesInMonth(history, month).forEach((row) => {
      const total = totals.get(row.prod_cd) || { prod_cd: row.prod_cd, prod_nm: findName(row), sales_amt: 0, margin_amt: 0 };
      const amounts = saleAmounts(row);
      total.sales_amt += amounts.sales;
      total.margin_amt += amounts.margin;
      totals.set(row.prod_cd, total);
    });
    const rows = [...totals.values()].filter((row) => row.sales_amt || row.margin_amt).sort((a, b) => a.prod_cd.localeCompare(b.prod_cd)).map((row, index) => ({ rowno: index + 1, ...row }));
    res.send({ rows });
  } catch (error) {
    sendError(res, error, 'Could not read profit data.');
  }
}

export async function srchProfitDaily(req, res) {
  try {
    const month = req.params.dt;
    if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Month must use YYYY-MM format.');
    const history = await readTable('sales_history');
    const totals = new Map();
    activeSalesInMonth(history, month).forEach((row) => {
      const date = String(row.sale_date).slice(0, 10);
      const total = totals.get(date) || { sale_date: date, sales_amt: 0, margin_amt: 0 };
      const amounts = saleAmounts(row);
      total.sales_amt += amounts.sales;
      total.margin_amt += amounts.margin;
      totals.set(date, total);
    });
    res.send({ rows: [...totals.values()].sort((a, b) => a.sale_date.localeCompare(b.sale_date)) });
  } catch (error) {
    sendError(res, error, 'Could not read daily profit data.');
  }
}

export async function srchInventory(req, res) {
  try {
    const [products, inventory] = await Promise.all([readTable('product'), readTable('inventory')]);
    const inventoryByCode = new Map(inventory.map((row) => [row.prod_cd, row]));
    const rows = products.map((product, index) => ({
      rowno: index + 1,
      prod_cd: product.prod_cd,
      prod_nm: nameOf(product),
      pur_price: product.pur_price,
      sale_price: product.sale_price,
      invt_cnt: inventoryByCode.get(product.prod_cd)?.invt_cnt || 0,
    }));
    res.send({ rows });
  } catch (error) {
    sendError(res, error, 'Could not read inventory data.');
  }
}

export async function updateInventory(req, res) {
  try {
    await mutate(async () => {
      const code = String(req.body.id || '').trim();
      const value = req.body.field === 'cur_invt_cnt' ? validWholeNumber(req.body.value) : null;
      if (!code || value === null) throw fail(400, '상품과 입고 수량을 확인해 주세요.');
      const inventory = await readTable('inventory');
      const item = inventory.find((row) => row.prod_cd === code);
      if (!item) throw fail(404, '상품을 찾을 수 없어요. 새로고침해 주세요.');
      item.invt_cnt = (Number(item.invt_cnt) || 0) + value;
      await writeTable('inventory', inventory);
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '입고를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

const ADJUST_REASONS = ['count', 'damage', 'own'];

// Sets stock to the counted number and records the difference. Sales and profit are not affected.
export async function adjustStock(req, res) {
  try {
    await mutate(async () => {
      const { id, count, expected, reason } = req.body;
      const code = String(id || '').trim();
      if (!code || !Number.isInteger(count) || count < 0 || count > MAX_NUMBER || !ADJUST_REASONS.includes(reason)) throw fail(400, '상품과 실제 수량을 확인해 주세요.');
      const [products, inventory, adjustments] = await Promise.all([readTable('product'), readTable('inventory'), readAdjustments()]);
      const product = products.find((row) => row.prod_cd === code);
      const item = inventory.find((row) => row.prod_cd === code);
      if (!product || !item) throw fail(404, '상품을 찾을 수 없어요. 새로고침해 주세요.');
      const before = Number(item.invt_cnt) || 0;
      // A sale or receipt saved while counting would otherwise be overwritten.
      if (before !== expected) throw fail(409, `그 사이 재고가 ${before}개로 바뀌었어요. 창을 닫고 다시 맞춰 주세요.`);
      if (count === before) throw fail(400, '지금 재고와 같은 수량이에요.');
      if (count > before && reason !== 'count') throw fail(400, '재고가 늘 때는 이 이유를 쓸 수 없어요.');
      item.invt_cnt = count;
      adjustments.push({ id: nextId(adjustments), prod_cd: code, prod_nm: nameOf(product), date: localDate(), before, after: count, reason, pur_price: product.pur_price });
      await writeTable('inventory', inventory);
      await writeTable('stock_adjustments', adjustments);
    });
    res.sendStatus(200);
  } catch (error) {
    sendError(res, error, '재고를 맞추지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function srchAdjustments(req, res) {
  try {
    const [adjustments, products] = await Promise.all([readAdjustments(), readTable('product')]);
    const findName = nameFinder(products);
    res.send({ rows: adjustments.map((row) => ({ ...row, prod_nm: findName(row) })).reverse() });
  } catch (error) {
    sendError(res, error, '재고 기록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}
