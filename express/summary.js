import { localDate, nameFinder, nameOf, readTable, saleAmounts, sendError } from './jsonApi.js';
import { aiEnabled, cachedText, writeText } from './summaryAi.js';

const LOW_STOCK = 5; // same as the badge on the dashboard
const PACE_DAYS = 28;
const SOON_DAYS = 7;
const TODOS_SHOWN = 3;

const DAY = 24 * 60 * 60 * 1000;
// Dates are 'YYYY-MM-DD'. Calculated in UTC so a clock change never shifts a day.
const time = (date) => Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`);
const addDays = (date, days) => new Date(time(date) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((time(to) - time(from)) / DAY);
const number = (value) => new Intl.NumberFormat('ko-KR').format(value);

function subject(name) {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${name}이(가)`;
  return name + (code % 28 ? '이' : '가');
}

// Stock of every product, and how long it lasts at the recent selling pace.
export function sellingPace({ products, inventory, history }, today) {
  const active = history.filter((row) => !row.canceled_at && String(row.sale_date).slice(0, 10) <= today);
  const stockOf = new Map(inventory.map((row) => [row.prod_cd, Number(row.invt_cnt) || 0]));
  const dates = active.filter((row) => !row.return_of).map((row) => row.sale_date.slice(0, 10)).sort();
  // A shop with little history is averaged over the days it has, but never fewer than a week.
  const days = dates.length ? Math.min(PACE_DAYS, Math.max(7, daysBetween(dates[0], today) + 1)) : PACE_DAYS;
  const from = addDays(today, 1 - days);
  const items = products.map((product) => {
    const rows = active.filter((row) => row.prod_cd === product.prod_cd);
    const stock = stockOf.get(product.prod_cd) || 0;
    const recent = Math.max(0, rows.filter((row) => row.sale_date.slice(0, 10) >= from).reduce((sum, row) => sum + row.sale_cnt, 0));
    const lastSold = rows.filter((row) => !row.return_of).map((row) => row.sale_date.slice(0, 10)).sort().pop() || null;
    return { code: product.prod_cd, name: nameOf(product), stock, recent, daysLeft: recent ? Math.floor(stock / (recent / days)) : null, lastSold };
  });
  return { items, days, firstSale: dates[0] || null, lastSale: dates[dates.length - 1] || null };
}

// All numbers come from here. The AI only rewords them.
export function buildFacts({ products, inventory, history }, today) {
  const active = history.filter((row) => !row.canceled_at && String(row.sale_date).slice(0, 10) <= today);
  const between = (from, to) => active.filter((row) => row.sale_date.slice(0, 10) >= from && row.sale_date.slice(0, 10) <= to);
  const revenue = (rows) => rows.reduce((sum, row) => sum + saleAmounts(row).sales, 0);
  const findName = nameFinder(products);
  const stockOf = new Map(inventory.map((row) => [row.prod_cd, Number(row.invt_cnt) || 0]));
  const listed = new Set(products.map((row) => row.prod_cd));

  const weekday = (new Date(time(today)).getUTCDay() + 6) % 7; // Monday is 0
  const monday = addDays(today, -weekday);
  const week = between(monday, today);

  const sold = new Map();
  week.forEach((row) => {
    const item = sold.get(row.prod_cd) || { code: row.prod_cd, name: findName(row), count: 0, sales: 0 };
    item.count += row.sale_cnt;
    item.sales += saleAmounts(row).sales;
    sold.set(row.prod_cd, item);
  });
  const best = [...sold.values()].filter((item) => item.count > 0).sort((a, b) => b.count - a.count || b.sales - a.sales)[0];

  const pace = sellingPace({ products, inventory, history }, today);
  const refill = pace.items
    .filter((item) => item.stock <= LOW_STOCK || (item.daysLeft !== null && item.daysLeft <= SOON_DAYS))
    // Soonest to run out first; products nobody bought lately come last.
    .sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || b.recent - a.recent || a.stock - b.stock);

  return {
    today,
    weekStart: monday,
    productCount: products.length,
    weekSales: revenue(week),
    lastWeekSales: revenue(between(addDays(monday, -7), addDays(today, -7))), // up to the same weekday
    best: best ? { ...best, stock: listed.has(best.code) ? stockOf.get(best.code) || 0 : null } : null,
    refill,
    paceDays: pace.days,
    daysSinceSale: pace.lastSale ? daysBetween(pace.lastSale, today) : null,
  };
}

export function buildTodos(facts) {
  const todos = facts.refill.map((item) => {
    const recent = item.recent ? `최근 ${facts.paceDays}일 동안 ${number(item.recent)}개 팔렸어요` : `최근 ${facts.paceDays}일 동안 판매가 없어요`;
    if (item.stock <= 0) return { type: 'refill', title: `${item.name} 채우기`, detail: `품절이에요. ${recent}.` };
    const soon = item.daysLeft !== null && item.daysLeft <= SOON_DAYS;
    const pace = soon ? (item.daysLeft < 1 ? '지금 속도면 오늘 안에 떨어져요' : `지금 속도면 약 ${item.daysLeft}일 뒤 떨어져요`) : recent;
    return { type: 'refill', title: `${item.name} 채우기`, detail: `${number(item.stock)}개 남았어요. ${pace}.` };
  });
  if (facts.productCount && facts.daysSinceSale !== null && facts.daysSinceSale >= 7) {
    todos.splice(TODOS_SHOWN - 1, 0, { type: 'record', title: '빠진 판매 입력하기', detail: `판매 기록이 ${number(facts.daysSinceSale)}일째 없어요.` });
  }
  return todos.slice(0, TODOS_SHOWN);
}

export function plainText(facts) {
  if (!facts.productCount) return '아직 등록된 상품이 없어요. 상품부터 추가해 주세요.';
  const { best } = facts;
  const urgent = facts.refill[0];
  const other = urgent && (urgent.stock <= 0 ? `품절된 ${urgent.name}부터 채우세요.` : `${urgent.stock}개 남은 ${urgent.name}도 확인하세요.`);
  if (!best) return ['이번 주에는 아직 판매 기록이 없어요.', other].filter(Boolean).join(' ');
  const lead = `이번 주는 ${subject(best.name)} 가장 많이 팔렸`;
  if (best.stock !== null && best.stock <= 0) return `${lead}는데 품절이에요. 먼저 채우세요.`;
  if (facts.refill.some((item) => item.code === best.code)) return `${lead}고 ${number(best.stock)}개 남았어요. 떨어지기 전에 채우세요.`;
  return [`${lead}어요.`, other].filter(Boolean).join(' ');
}

async function readFacts() {
  const [products, inventory, history] = await Promise.all([readTable('product'), readTable('inventory'), readTable('sales_history')]);
  return buildFacts({ products, inventory, history }, localDate());
}

export async function srchSummary(req, res) {
  try {
    const facts = await readFacts();
    const text = cachedText(facts);
    res.send({
      text: text || plainText(facts),
      by_ai: Boolean(text),
      ai_ready: aiEnabled() && facts.productCount > 0 && !text,
      week_sales: facts.weekSales,
      last_week_sales: facts.lastWeekSales,
      todos: buildTodos(facts),
    });
  } catch (error) {
    sendError(res, error, '요약을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

// Separate from srchSummary so the dashboard never waits for the AI. text is null when there is nothing usable.
export async function writeSummary(req, res) {
  try {
    const facts = await readFacts();
    res.send({ text: aiEnabled() && facts.productCount ? await writeText(facts, buildTodos(facts)) : null });
  } catch (error) {
    sendError(res, error, '요약을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}
