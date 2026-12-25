import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { AutoAwesomeRounded, ErrorOutlineRounded, RefreshRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { dayKey, longDate, monthKey, number, shortDate, won } from '../format.js';
import Shell from '../layout/Shell.js';
import { LOW_STOCK, SaleBadge, StockBadge } from './badges.js';

const MONTHS_SHOWN = 4;
const DAYS_SHOWN = 7;

const sumRows = (rows) => rows.reduce((total, row) => ({
  sales: total.sales + (Number(row.sales_amt) || 0),
  margin: total.margin + (Number(row.margin_amt) || 0),
}), { sales: 0, margin: 0 });

async function fetchDashboard() {
  const today = new Date();
  // Oldest first, so the last one is the current month.
  const months = Array.from({ length: MONTHS_SHOWN }, (_, index) => new Date(today.getFullYear(), today.getMonth() - (MONTHS_SHOWN - 1 - index), 1));
  const recentMonths = months.slice(-2).map(monthKey);
  const rowsOf = (path) => axios.get(`${URL}/api/${path}`).then((response) => response.data.rows || []);
  const results = await Promise.allSettled([
    rowsOf('srchInventory/'),
    Promise.all(months.map((month) => rowsOf(`srchProfit/${monthKey(month)}`))),
    Promise.all(recentMonths.map((month) => rowsOf(`srchProfitDaily/${month}`))),
    Promise.all(recentMonths.map((month) => rowsOf(`srchSales/${month}`))),
    axios.get(`${URL}/api/srchExpenses/${monthKey(today)}`).then((response) => response.data),
  ]);
  const [inventory, profits, daily, sales, result] = results.map((result) => (result.status === 'fulfilled' ? result.value : null));

  const dailyByDate = new Map((daily || []).flat().map((row) => [row.sale_date, row]));
  return {
    failed: results.some((result) => result.status === 'rejected'),
    today,
    inventory,
    result,
    products: profits && profits[MONTHS_SHOWN - 1],
    monthly: profits && months.map((month, index) => ({ key: monthKey(month), label: `${month.getMonth() + 1}월`, ...sumRows(profits[index]) })),
    daily: daily && Array.from({ length: DAYS_SHOWN }, (_, index) => {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (DAYS_SHOWN - 1 - index));
      const row = dailyByDate.get(dayKey(day));
      return { key: dayKey(day), label: `${day.getDate()}일`, ...sumRows(row ? [row] : []) };
    }),
    recent: sales && [...sales[1], ...sales[0]].slice(0, 5),
  };
}

export default function Home() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setData(await fetchDashboard());
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const today = data?.today || new Date();
  const lowStock = data?.inventory
    ? data.inventory.filter((row) => Number(row.invt_cnt) <= LOW_STOCK).sort((a, b) => a.invt_cnt - b.invt_cnt)
    : null;
  const soldOut = lowStock ? lowStock.filter((row) => Number(row.invt_cnt) <= 0).length : 0;

  let headline = '오늘의 가게 현황';
  if (soldOut) headline = `품절된 상품이 ${soldOut}개 있어요`;
  else if (lowStock?.length) headline = `곧 떨어질 상품이 ${lowStock.length}개 있어요`;
  else if (data?.inventory?.length) headline = '재고가 모두 넉넉해요';

  return (
    <Shell>
      <header className="b-head">
        <div>
          <h1>{headline}</h1>
          <p className="b-muted">{longDate(today)}</p>
        </div>
        <div className="b-actions">
          <button type="button" className="b-btn round" onClick={load} disabled={loading} aria-label="새로고침" title="새로고침"><RefreshRounded fontSize="small" /></button>
          <Link className="b-btn primary" to="/sales">판매 입력</Link>
        </div>
      </header>

      {data?.failed && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>일부 정보를 불러오지 못했어요. 서버가 켜져 있는지 확인하고 새로고침해 주세요.</span></div>}

      <div className="b-grid">
        <WeekCard refresh={data} />
        <SalesCard monthly={data?.monthly} daily={data?.daily} loading={loading} />
        <StockCard total={data?.inventory?.length} lowStock={lowStock} loading={loading} />
        <SummaryCard monthly={data?.monthly} result={data?.result} />
        <TopProductsCard products={data?.products} loading={loading} />
        <RecentCard rows={data?.recent} loading={loading} />
      </div>
    </Shell>
  );
}

const emptyText = (loading, known, text) => {
  if (loading) return '불러오는 중이에요';
  return known ? text : '불러오지 못했어요';
};

const compareText = ({ week_sales: now, last_week_sales: before }) => {
  if (!(before > 0)) return `이번 주 매출 ${won(now)}`;
  const change = Math.round(((now - before) / before) * 100);
  if (change === 0) return `이번 주 매출 ${won(now)}, 지난주 같은 요일까지와 비슷해요`;
  return `이번 주 매출 ${won(now)}, 지난주 같은 요일까지보다 ${number(Math.abs(change))}% ${change > 0 ? '늘었어요' : '줄었어요'}`;
};

// Loads again whenever the dashboard data does. The plain text shows first; the AI text replaces it when it arrives.
function WeekCard({ refresh }) {
  const [summary, setSummary] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!refresh) return undefined;
    let current = true;
    axios.get(`${URL}/api/srchSummary/`).then(async ({ data }) => {
      if (!current) return;
      setSummary(data);
      setFailed(false);
      if (!data.ai_ready) return;
      const response = await axios.post(`${URL}/api/writeSummary/`).catch(() => null);
      if (current && response?.data.text) setSummary({ ...data, text: response.data.text, by_ai: true });
    }).catch(() => { if (current) { setSummary(null); setFailed(true); } });
    return () => { current = false; };
  }, [refresh]);

  return (
    <section className="b-card white w12 b-week">
      <div>
        <div className="b-row"><h2>이번 주 요약</h2>{summary?.by_ai && <span className="b-badge off"><AutoAwesomeRounded />AI가 쓴 문장</span>}</div>
        <p className="b-say" aria-live="polite">{summary ? summary.text : emptyText(!failed, false)}</p>
        {summary && <p className="b-muted">{compareText(summary)}</p>}
      </div>
      {summary && <div>
        <h3 className="b-muted">먼저 할 일</h3>
        {summary.todos.length ? <ol className="b-todos">
          {summary.todos.map((todo) => <li key={todo.title}>
            <span><strong>{todo.title}</strong><small>{todo.detail}</small></span>
            <Link className="b-btn small" to={todo.type === 'refill' ? '/inventory' : '/sales'} aria-label={`${todo.title}: ${todo.type === 'refill' ? '입고 등록' : '판매 입력'}`}>{todo.type === 'refill' ? '입고' : '입력'}</Link>
          </li>)}
        </ol> : <p>지금 급한 일은 없어요.</p>}
      </div>}
    </section>
  );
}

function SalesCard({ monthly, daily, loading }) {
  const [period, setPeriod] = useState('month');
  const [activeKey, setActiveKey] = useState(null);
  const points = period === 'month' ? monthly : daily;
  const best = Math.max(...(points || []).map((point) => point.sales), 0);
  const active = points && (points.find((point) => point.key === activeKey) || points[points.length - 1]);
  const total = points && (period === 'month' ? points[points.length - 1].sales : sumRows(points.map((point) => ({ sales_amt: point.sales }))).sales);
  const height = (value) => `${best > 0 ? Math.max(0, Math.min(100, (value / best) * 100)) : 0}%`;
  const describe = (point) => `${point.label} 매출 ${won(point.sales)}, 이익 ${won(point.margin)}`;
  const choose = (next) => { setPeriod(next); setActiveKey(null); };

  return (
    <section className="b-card ink w7">
      <div className="b-row">
        <h2>매출 흐름</h2>
        <div className="b-seg" role="group" aria-label="기간">
          <button type="button" aria-pressed={period === 'month'} onClick={() => choose('month')}>월별</button>
          <button type="button" aria-pressed={period === 'day'} onClick={() => choose('day')}>일별</button>
        </div>
      </div>
      <div className="b-stats">
        <div>
          <p className="b-muted">{period === 'month' ? '이번 달 매출' : `최근 ${DAYS_SHOWN}일 매출`}</p>
          <p className="b-num xl">{points ? won(total) : '–'}</p>
          <div className="b-legend b-muted">
            <span><i className="b-sales" />매출</span>
            <span><i className="b-profit" />그중 이익</span>
            {best > 0 && <span><i className="b-hatch" />최고 {period === 'month' ? '월' : '일'} 매출까지</span>}
          </div>
        </div>
        {best > 0 ? <div>
          <div className="b-cols">
            {points.map((point) => <button type="button" key={point.key} className={`b-col${point === active ? ' on' : ''}`} aria-label={describe(point)} onMouseEnter={() => setActiveKey(point.key)} onFocus={() => setActiveKey(point.key)} onClick={() => setActiveKey(point.key)}>
              <span><i className="b-sales" style={{ height: height(point.sales) }} /><i className="b-profit" style={{ height: height(Math.min(point.margin, point.sales)) }} /></span>
              <small>{point.label}</small>
            </button>)}
          </div>
          <p className="b-readout b-muted">{describe(active)}</p>
        </div> : <p className="b-muted">{emptyText(loading, points, '이 기간에는 판매 기록이 없어요. 판매를 입력하면 그래프가 나타나요.')}</p>}
      </div>
    </section>
  );
}

function StockCard({ total, lowStock, loading }) {
  return (
    <section className="b-card w5">
      <div className="b-row"><h2>채워야 할 재고</h2>{lowStock?.length > 4 && <span className="b-muted">모두 {lowStock.length}개</span>}</div>
      {lowStock?.length ? <ul className="b-list">
        {lowStock.slice(0, 4).map((row) => <li key={row.prod_cd}>
          <span>{row.prod_nm}</span>
          <StockBadge count={row.invt_cnt} />
        </li>)}
      </ul> : <p className="b-empty">{emptyText(loading, lowStock, total ? `모든 상품이 ${LOW_STOCK}개보다 많이 남아 있어요.` : '등록된 상품이 없어요. 상품부터 추가해 주세요.')}</p>}
      <Link className="b-btn b-bottom" to={total === 0 ? '/product' : '/inventory'}>{total === 0 ? '상품 추가' : '입고 등록'}</Link>
    </section>
  );
}

function SummaryCard({ monthly, result }) {
  const current = monthly?.[monthly.length - 1];
  const previous = monthly?.[monthly.length - 2];
  const ratio = previous?.sales > 0 ? Math.round((current.sales / previous.sales) * 100) : null;
  return (
    <section className="b-card w5">
      <h2>이번 달 요약</h2>
      <div className="b-tiles">
        <div className="b-tile mint">
          <div><p className="b-muted">지난달 매출 대비</p><p className="b-num lg">{ratio === null ? '–' : `${number(ratio)}%`}</p></div>
          {ratio === null
            ? <p>{monthly ? '지난달 판매 기록이 없어요' : ''}</p>
            : <div><div className="b-bar" role="img" aria-label={`지난달 매출의 ${ratio}%`}><i style={{ width: `${Math.max(0, Math.min(100, ratio))}%` }} /></div><p className="b-muted">지난달 {won(previous.sales)}</p></div>}
        </div>
        <div className="b-tile lavender">
          <div><p className="b-muted">실제로 남은 돈</p><p className="b-num lg">{result ? won(result.net) : '–'}</p></div>
          {result && <p>총이익 {won(result.margin)}<br />{result.total ? `지출 −${won(result.total)}` : <Link className="b-tile-link" to="/expense">지출 적기</Link>}</p>}
        </div>
      </div>
    </section>
  );
}

function TopProductsCard({ products, loading }) {
  const top = (products || []).filter((row) => Number(row.sales_amt) > 0).sort((a, b) => b.sales_amt - a.sales_amt).slice(0, 5);
  return (
    <section className="b-card w7">
      <div className="b-row"><h2>이번 달 잘 팔린 상품</h2><Link className="b-btn" to="/profit">자세히</Link></div>
      {top.length ? <ul className="b-rank">
        {top.map((row) => <li key={row.prod_cd}>
          <div className="b-row"><span>{row.prod_nm}</span><span className="b-num">{won(row.sales_amt)}</span></div>
          <div className="b-bar" aria-hidden="true"><i style={{ width: `${(row.sales_amt / top[0].sales_amt) * 100}%` }} /></div>
        </li>)}
      </ul> : <p className="b-empty">{emptyText(loading, products, '이번 달에는 아직 판매 기록이 없어요.')}</p>}
    </section>
  );
}

function RecentCard({ rows, loading }) {
  return (
    <section className="b-card white w12">
      <div className="b-row"><h2>최근 판매</h2><Link className="b-btn" to="/sales/history">취소·반품</Link></div>
      {rows?.length ? <table className="b-table">
        <thead><tr><th className="b-date">날짜</th><th>상품</th><th className="r">수량</th><th className="r">금액</th><th>상태</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} className={row.canceled_at ? 'void' : undefined}>
          <td className="b-date">{shortDate(row.sale_date)}</td>
          <td>{row.prod_nm}</td>
          <td className="r">{number(row.sale_cnt)}</td>
          <td className="r">{won(row.sales_amt)}</td>
          <td><SaleBadge row={row} /></td>
        </tr>)}</tbody>
      </table> : <p className="b-empty">{emptyText(loading, rows, '최근 두 달 동안 판매 기록이 없어요.')}</p>}
    </section>
  );
}
