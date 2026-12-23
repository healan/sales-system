const pad = (value) => String(value).padStart(2, '0');

export const number = (value) => new Intl.NumberFormat('ko-KR').format(Math.round(Number(value) || 0));
export const won = (value) => `${number(value)}원`;
export const monthKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
export const dayKey = (date) => `${monthKey(date)}-${pad(date.getDate())}`;
export const longDate = (date) => new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(date);
// '2026-12-03' -> '12월 3일'
export const shortDate = (key) => `${Number(key.slice(5, 7))}월 ${Number(key.slice(8, 10))}일`;

// Months are 'YYYY-MM' strings.
export const addMonths = (month, amount) => {
  const [year, index] = month.split('-').map(Number);
  return monthKey(new Date(year, index - 1 + amount, 1));
};
export const monthText = (month) => `${Number(month.slice(0, 4))}년 ${Number(month.slice(5))}월`;

export const matchesProduct = (row, query) => `${row.prod_nm} ${row.prod_cd}`.toLowerCase().includes(query.trim().toLowerCase());
// Percentage of the sale price that is profit, or null when there is no price to compare with.
export const marginRate = (row) => (Number(row.sale_price) > 0 ? ((row.sale_price - row.pur_price) / row.sale_price) * 100 : null);
