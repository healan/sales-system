// Adds products and past sales from a spreadsheet. The browser reads the file and sends its rows.
// With preview: true nothing is saved, so the shop sees what would change first.
import { fail, localDate, mutate, nameOf, nextId, readAdjustments, readTable, sendError, validWholeNumber, writeTable } from './jsonApi.js';

export const MAX_ROWS = 5000;
const text = (value) => String(value ?? '').trim();
const key = (value) => text(value).toLowerCase();

function readRows(body) {
  const { rows } = body;
  if (!Array.isArray(rows) || !rows.length || rows.some((row) => !row || typeof row !== 'object')) throw fail(400, '파일에 가져올 내용이 없어요.');
  if (rows.length > MAX_ROWS) throw fail(400, `한 번에 ${MAX_ROWS}줄까지 가져올 수 있어요. 파일을 나눠서 올려 주세요.`);
  return rows;
}

// Runs check on every row. A row it rejects is reported with its line number and left out.
function eachRow(rows, check) {
  const problems = [];
  rows.forEach((row) => {
    try {
      check(row);
    } catch (error) {
      if (!error.status) throw error;
      problems.push({ line: Number(row.line) || 0, text: error.message });
    }
  });
  return problems;
}

const run = (preview, action) => (preview ? action() : mutate(action));

export async function importProducts(req, res) {
  try {
    const rows = readRows(req.body);
    const preview = req.body.preview !== false;
    const result = await run(preview, async () => {
      const [products, quantities, inventory, history, adjustments] = await Promise.all([
        readTable('product'), readTable('quantity'), readTable('inventory'), readTable('sales_history'), readAdjustments(),
      ]);
      const byCode = new Map(products.map((row) => [key(row.prod_cd), row]));
      const byName = new Map(products.map((row) => [key(nameOf(row)), row]));
      // Codes in old records stay taken, so a new product never inherits a deleted product's history.
      const taken = new Set([...products, ...history, ...adjustments, ...rows.map((row) => ({ prod_cd: text(row.code) }))].map((row) => key(row.prod_cd)));
      let next = 1;
      const newCode = () => {
        while (taken.has(`p${String(next).padStart(4, '0')}`)) next += 1;
        const code = `P${String(next).padStart(4, '0')}`;
        taken.add(key(code));
        return code;
      };
      const seen = new Set();
      const counts = { added: 0, updated: 0, unchanged: 0, stock_kept: 0 };

      const problems = eachRow(rows, (row) => {
        const name = text(row.name);
        const code = text(row.code);
        const cost = validWholeNumber(row.cost);
        const price = validWholeNumber(row.price);
        const stock = text(row.stock) === '' ? null : validWholeNumber(row.stock);
        if (!name || name.length > 60) throw fail(400, '상품명을 60자 이하로 적어 주세요.');
        if (code.length > 40) throw fail(400, '상품 코드를 40자 이하로 적어 주세요.');
        if (cost === null || price === null) throw fail(400, '매입가와 판매가를 0 이상의 숫자로 적어 주세요.');
        if (stock === null && text(row.stock) !== '') throw fail(400, '재고를 0 이상의 숫자로 적어 주세요.');

        const sameName = byName.get(key(name));
        const product = (code && byCode.get(key(code))) || sameName;
        if (product && seen.has(product)) throw fail(409, '파일에 같은 상품이 두 번 있어요.');
        if (product && sameName && sameName !== product) throw fail(409, '같은 이름의 상품이 이미 있어요.');

        const values = { prod_nm: name, pur_price: cost, sale_price: price };
        if (product) {
          seen.add(product);
          if (stock !== null && stock !== (Number(inventory.find((item) => item.prod_cd === product.prod_cd)?.invt_cnt) || 0)) counts.stock_kept += 1;
          const changed = nameOf(product) !== name || Number(product.pur_price) !== cost || Number(product.sale_price) !== price;
          counts[changed ? 'updated' : 'unchanged'] += 1;
          byName.delete(key(nameOf(product)));
          Object.assign(product, values);
          byName.set(key(name), product);
          return;
        }
        const added = { prod_cd: code || newCode(), ...values };
        products.push(added);
        quantities.push({ prod_cd: added.prod_cd, sale_cnt: 0, sale_date: null });
        inventory.push({ prod_cd: added.prod_cd, invt_cnt: stock || 0 });
        byCode.set(key(added.prod_cd), added);
        byName.set(key(name), added);
        seen.add(added);
        counts.added += 1;
      });

      if (!preview && counts.added + counts.updated) {
        await writeTable('product', products);
        await writeTable('quantity', quantities);
        await writeTable('inventory', inventory);
      }
      return { ...counts, problems };
    });
    res.send(result);
  } catch (error) {
    sendError(res, error, '상품을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

function realDate(value) {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) && date >= '2000-01-01' ? date : null;
}

const saleKey = (code, date, count, price) => JSON.stringify([code, date, Number(count), Number(price)]);

export async function importSales(req, res) {
  try {
    const rows = readRows(req.body);
    const preview = req.body.preview !== false;
    const deduct = req.body.deduct === true;
    const result = await run(preview, async () => {
      const [products, quantities, inventory, history] = await Promise.all([
        readTable('product'), readTable('quantity'), readTable('inventory'), readTable('sales_history'),
      ]);
      const byCode = new Map(products.map((row) => [key(row.prod_cd), row]));
      const byName = new Map(products.map((row) => [key(nameOf(row)), row]));
      const stockOf = new Map(inventory.map((row) => [row.prod_cd, row]));
      const quantityOf = new Map(quantities.map((row) => [row.prod_cd, row]));
      // Sales that are already recorded are used up one by one, so uploading a file twice adds nothing,
      // while two equal sales inside one file both count.
      const recorded = new Map();
      history.filter((row) => !row.canceled_at && !row.return_of).forEach((row) => {
        const id = saleKey(row.prod_cd, String(row.sale_date).slice(0, 10), row.sale_cnt, row.sale_price);
        recorded.set(id, (recorded.get(id) || 0) + 1);
      });
      const today = localDate();
      const counts = { added: 0, duplicates: 0, amount: 0, from: null, to: null };
      let id = nextId(history);

      const problems = eachRow(rows, (row) => {
        const date = realDate(row.date);
        if (!date) throw fail(400, '날짜를 2026-12-03처럼 적어 주세요.');
        if (date > today) throw fail(400, '오늘보다 뒤의 날짜예요.');
        const name = text(row.name);
        const code = text(row.code);
        if (!name && !code) throw fail(400, '상품명이 비어 있어요.');
        const product = (code && byCode.get(key(code))) || byName.get(key(name));
        if (!product) throw fail(404, `‘${(name || code).slice(0, 60)}’ 상품이 목록에 없어요. 상품부터 추가해 주세요.`);
        const count = validWholeNumber(row.count);
        if (!count) throw fail(400, '수량을 1 이상의 숫자로 적어 주세요.');
        const price = text(row.price) === '' ? Number(product.sale_price) || 0 : validWholeNumber(row.price);
        if (price === null) throw fail(400, '판매가를 0 이상의 숫자로 적어 주세요.');

        const same = saleKey(product.prod_cd, date, count, price);
        if (recorded.get(same)) {
          recorded.set(same, recorded.get(same) - 1);
          counts.duplicates += 1;
          return;
        }
        const stock = stockOf.get(product.prod_cd);
        if (deduct) {
          const available = Number(stock?.invt_cnt) || 0;
          if (count > available) throw fail(409, `${nameOf(product)} 재고가 부족해요. 남은 재고는 ${available}개예요.`);
          stock.invt_cnt = available - count;
        }
        history.push({
          id,
          prod_cd: product.prod_cd,
          prod_nm: nameOf(product),
          sale_date: date,
          sale_cnt: count,
          pur_price: Number(product.pur_price) || 0,
          sale_price: price,
          stock_deducted: deduct,
        });
        id += 1;
        const quantity = quantityOf.get(product.prod_cd);
        if (quantity) {
          quantity.sale_cnt = (Number(quantity.sale_cnt) || 0) + count;
          if (!quantity.sale_date || quantity.sale_date < date) quantity.sale_date = date;
        }
        counts.added += 1;
        counts.amount += count * price;
        if (!counts.from || date < counts.from) counts.from = date;
        if (!counts.to || date > counts.to) counts.to = date;
      });

      if (!preview && counts.added) {
        await writeTable('quantity', quantities);
        if (deduct) await writeTable('inventory', inventory);
        await writeTable('sales_history', history);
      }
      return { ...counts, problems };
    });
    res.send(result);
  } catch (error) {
    sendError(res, error, '판매 기록을 가져오지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}
