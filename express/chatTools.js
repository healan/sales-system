import { nameFinder, nameOf, readTable, saleAmounts } from './jsonApi.js';
import { CATEGORIES, monthResult } from './expenses.js';
import { sellingPace } from './summary.js';

const MAX_ROWS = 40;
const SOURCE_ROWS = 5;

const number = (value) => new Intl.NumberFormat('ko-KR').format(value);
const won = (value) => `${number(value)}원`;
const shortDate = (date) => `${Number(date.slice(0, 4))}.${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}`;

// Read-only on purpose: the chat has no way to change shop data.
export const TOOLS = [
  {
    name: 'sales_report',
    description: '기간의 판매 수량, 매출, 이익을 계산합니다. 반품은 빼고 취소한 판매는 세지 않은 값입니다. total은 기간 전체 합계입니다. 판매, 매출, 이익에 관한 질문에는 항상 이 도구를 쓰세요. 두 기간을 비교할 때는 기간마다 한 번씩 부르세요.',
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: '시작일, YYYY-MM-DD' },
        to: { type: 'string', description: '종료일(포함), YYYY-MM-DD' },
        group_by: { type: 'string', enum: ['product', 'day', 'month'], description: '묶는 기준' },
        sort_by: { type: 'string', enum: ['sold', 'revenue', 'profit'], description: '상품별로 묶을 때 큰 순서의 기준. 기본은 revenue' },
        product: { type: 'string', description: '한 상품만 볼 때 상품명이나 그 일부. 전체를 볼 때는 넣지 않습니다.' },
      },
      required: ['from', 'to', 'group_by'],
      additionalProperties: false,
    },
  },
  {
    name: 'stock_report',
    description: '상품별 현재 재고, 판매가, 매입가, 마지막 판매일, 최근 판매 수량, 지금 속도로 재고가 며칠 남았는지(days_left, 최근 판매가 없으면 null)를 돌려줍니다. 먼저 떨어질 상품부터 나옵니다. 재고, 주문, 가격, 마지막 판매일에 관한 질문에 쓰세요.',
    input_schema: {
      type: 'object',
      properties: { product: { type: 'string', description: '한 상품만 볼 때 상품명이나 그 일부. 전체를 볼 때는 넣지 않습니다.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'expense_report',
    description: '한 달의 지출(임대료, 인건비, 수수료 등)과 실제로 남은 돈을 계산합니다. net = 총이익(margin) - 지출 합계(total)이고, margin은 이미 상품 매입가를 뺀 값입니다. 매달 나가는 지출은 달이 끝나지 않아도 한 달 치가 모두 들어갑니다. 지출이나 실제로 남은 돈에 관한 질문에 쓰세요. 두 달을 비교할 때는 달마다 한 번씩 부르세요.',
    input_schema: {
      type: 'object',
      properties: { month: { type: 'string', description: 'YYYY-MM' } },
      required: ['month'],
      additionalProperties: false,
    },
  },
];

const plain = (text) => String(text).toLowerCase().replace(/\s+/g, '');
const matches = (query, row) => !query || plain(row.name).includes(plain(query)) || plain(row.code).includes(plain(query));
const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

function noMatch(names) {
  return { error: '그 이름의 상품이 없습니다. 아래 이름에서 골라 다시 부르세요.', product_names: names.slice(0, 100) };
}

function salesReport({ products, history }, { from, to, group_by: groupBy, sort_by: sortBy = 'revenue', product }) {
  if (!validDate(from) || !validDate(to) || from > to) return { error: '날짜는 YYYY-MM-DD이고 from이 to보다 늦을 수 없습니다.' };
  if (!['product', 'day', 'month'].includes(groupBy) || !['sold', 'revenue', 'profit'].includes(sortBy)) return { error: 'group_by나 sort_by 값이 잘못됐습니다.' };
  const findName = nameFinder(products);
  const active = history.filter((row) => !row.canceled_at).map((row) => ({ ...row, code: String(row.prod_cd), name: findName(row), date: String(row.sale_date).slice(0, 10) }));
  const chosen = active.filter((row) => matches(product, row));
  if (product && !chosen.length && !products.some((row) => matches(product, { code: row.prod_cd, name: nameOf(row) }))) return noMatch(products.map(nameOf));

  const add = (sum, row) => {
    const amounts = saleAmounts(row);
    return { ...sum, sold: sum.sold + row.sale_cnt, revenue: sum.revenue + amounts.sales, profit: sum.profit + amounts.margin };
  };
  const zero = { sold: 0, revenue: 0, profit: 0 };
  const groups = new Map();
  let total = zero;
  chosen.filter((row) => row.date >= from && row.date <= to).forEach((row) => {
    const key = groupBy === 'product' ? row.code : row.date.slice(0, groupBy === 'day' ? 10 : 7);
    groups.set(key, add(groups.get(key) || { name: groupBy === 'product' ? row.name : key, ...zero }, row));
    total = add(total, row);
  });
  const rows = [...groups.values()].sort((a, b) => (groupBy === 'product' ? b[sortBy] - a[sortBy] : a.name.localeCompare(b.name)));
  const first = active.map((row) => row.date).sort()[0] || null;
  return {
    data: { from, to, total, rows: rows.slice(0, MAX_ROWS), rows_left_out: Math.max(0, rows.length - MAX_ROWS), first_record: first },
    source: {
      title: `${shortDate(from)}~${shortDate(to)} 판매${product ? ` (${product})` : ''}`,
      rows: [{ name: '합계', ...total }, ...rows.slice(0, SOURCE_ROWS)].map((row) => ({ name: row.name, value: `${number(row.sold)}개, 매출 ${won(row.revenue)}, 이익 ${won(row.profit)}` })),
      more: Math.max(0, rows.length - SOURCE_ROWS),
    },
  };
}

function stockReport(tables, { product }, today) {
  const { items, days } = sellingPace(tables, today);
  const byCode = new Map(tables.products.map((row) => [row.prod_cd, row]));
  const rows = items.filter((item) => matches(product, item)).sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.stock - b.stock);
  if (product && !rows.length) return noMatch(items.map((item) => item.name));
  return {
    data: {
      recent_days: days,
      rows: rows.slice(0, MAX_ROWS).map((item) => ({
        name: item.name,
        stock: item.stock,
        sale_price: Number(byCode.get(item.code).sale_price) || 0,
        purchase_price: Number(byCode.get(item.code).pur_price) || 0,
        last_sold: item.lastSold,
        sold_recently: item.recent,
        days_left: item.daysLeft,
      })),
      rows_left_out: Math.max(0, rows.length - MAX_ROWS),
    },
    source: {
      title: `지금 재고${product ? ` (${product})` : ''}`,
      rows: rows.slice(0, SOURCE_ROWS).map((item) => ({ name: item.name, value: `${number(item.stock)}개, 최근 ${days}일 판매 ${number(item.recent)}개${item.lastSold ? `, 마지막 판매 ${shortDate(item.lastSold)}` : ''}` })),
      more: Math.max(0, rows.length - SOURCE_ROWS),
    },
  };
}

async function expenseReport({ month }) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { error: 'month는 YYYY-MM이어야 합니다.' };
  const { expenses, total, sales, margin, net } = await monthResult(month);
  const rows = expenses.map((row) => ({ category: CATEGORIES[row.category], memo: row.memo, amount: row.amount, monthly: row.kind === 'monthly' })).sort((a, b) => b.amount - a.amount);
  return {
    data: { month, sales, margin, total, net, rows: rows.slice(0, MAX_ROWS), rows_left_out: Math.max(0, rows.length - MAX_ROWS) },
    source: {
      title: `${Number(month.slice(0, 4))}.${Number(month.slice(5))} 지출과 남은 돈`,
      rows: [{ name: '총이익', value: won(margin) }, { name: '지출 합계', value: won(total) }, { name: '남은 돈', value: won(net) },
        ...rows.slice(0, SOURCE_ROWS).map((row) => ({ name: row.memo || row.category, value: won(row.amount) }))],
      more: Math.max(0, rows.length - SOURCE_ROWS),
    },
  };
}

// Returns { data, source } or { error }. Input comes from the AI, so every value is checked.
export async function runTool(name, input, today) {
  const args = input && typeof input === 'object' ? input : {};
  if (args.product !== undefined && typeof args.product !== 'string') return { error: 'product는 글자여야 합니다.' };
  if (name === 'expense_report') return expenseReport(args);
  const [products, inventory, history] = await Promise.all([readTable('product'), readTable('inventory'), readTable('sales_history')]);
  if (name === 'sales_report') return salesReport({ products, history }, args);
  if (name === 'stock_report') return stockReport({ products, inventory, history }, args, today);
  return { error: '없는 도구입니다.' };
}
