// Replaces express/store.js in the web demo: example data, kept in this browser tab only.
import expenses from './data/expenses.json';
import inventory from './data/inventory.json';
import product from './data/product.json';
import quantity from './data/quantity.json';
import salesHistory from './data/sales_history.json';
import { LANGUAGE } from './language.js';

const PREFIX = `sales-demo:${LANGUAGE}:`; // the example products are named differently in each language
const memory = new Map(); // used when the browser blocks storage

const pad = (value) => String(value).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
// Moves the example dates forward so that the last sale is today and the screens are never empty.
const latest = salesHistory.map((row) => row.sale_date).sort().pop();
const shift = Date.parse(today) - Date.parse(latest);
const move = (date) => {
  const moved = new Date(Date.parse(date) + shift).toISOString().slice(0, 10);
  return moved > today ? today : moved;
};

const example = {
  product,
  inventory,
  quantity: quantity.map((row) => (row.sale_date ? { ...row, sale_date: move(row.sale_date) } : row)),
  sales_history: salesHistory.map((row) => ({ ...row, sale_date: move(row.sale_date) })),
  expenses: expenses.map((row) => (row.kind === 'monthly' ? { ...row, from: move(`${row.from}-01`).slice(0, 7) } : { ...row, date: move(row.date) })),
};

export async function readTable(table) {
  let saved = memory.get(table);
  try { saved ??= sessionStorage.getItem(PREFIX + table); } catch (error) { /* storage is blocked */ }
  if (saved) return JSON.parse(saved);
  if (!example[table]) throw Object.assign(new Error(`No table: ${table}`), { code: 'ENOENT' });
  return structuredClone(example[table]);
}

export async function writeTable(table, rows) {
  const text = JSON.stringify(rows);
  try { sessionStorage.setItem(PREFIX + table, text); } catch (error) { memory.set(table, text); }
}

// Not used in the browser, but express/jsonApi.js passes them on.
export const dataDirectory = '';
export const demoDirectory = '';
export const prepareData = async () => {};
