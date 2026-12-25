import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { ErrorOutlineRounded, WarningAmberRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { addMonths, dayKey, monthKey, monthText, number, shortDate, won } from '../format.js';
import MonthNav from '../layout/MonthNav.js';
import Shell from '../layout/Shell.js';

const THRESHOLDS = [5, 10, 15, 20];

const total = (rows) => rows.reduce((sum, row) => ({
  sales: sum.sales + (Number(row.sales_amt) || 0),
  margin: sum.margin + (Number(row.margin_amt) || 0),
}), { sales: 0, margin: 0 });
// A rate means nothing when returns cancel out the revenue.
const rateOf = (margin, sales) => (sales > 0 ? (margin / sales) * 100 : null);
const rateText = (rate) => (rate === null ? '–' : `${rate.toFixed(1)}%`);
const compareText = (current, previous) => {
  if (!(previous > 0)) return '지난달과 비교할 기록이 없어요';
  const change = ((current - previous) / previous) * 100;
  if (Math.abs(change) < 0.5) return '지난달과 비슷해요';
  return `지난달보다 ${number(Math.abs(change))}% ${change > 0 ? '많아요' : '적어요'}`;
};

function downloadCsv(month, rows, sums) {
  const line = (name, code, sales, margin) => [name, code, Math.round(sales), Math.round(margin), rateOf(margin, sales)?.toFixed(1) ?? ''];
  const lines = [
    ['상품', '상품 코드', '매출(원)', '총이익(원)', '마진율(%)'],
    ...rows.map((row) => line(row.prod_nm, row.prod_cd, row.sales_amt, row.margin_amt)),
    line('합계', '', sums.sales, sums.margin),
  ];
  // A leading apostrophe stops spreadsheets from running names such as "=1+1" as formulas.
  const safe = (value) => (/^[=+@-]/.test(value) && Number.isNaN(Number(value)) ? `'${value}` : String(value));
  const content = `\uFEFF${lines.map((values) => values.map((value) => `"${safe(value).replace(/"/g, '""')}"`).join(',')).join('\r\n')}`;
  const url = window.URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `매출이익_${month}.csv`;
  link.click();
  window.URL.revokeObjectURL(url);
}

export default function Profit() {
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [data, setData] = useState(null); // { rows, previous, daily, expense }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const latestRequest = useRef(0);

  const loadData = useCallback(async () => {
    const request = ++latestRequest.current; // ignore answers for a month the user already left
    setLoading(true);
    setError('');
    try {
      const [{ rows }, { rows: previous }, { rows: daily }, { total: expense }] = (await Promise.all([
        axios.get(`${URL}/api/srchProfit/${month}`),
        axios.get(`${URL}/api/srchProfit/${addMonths(month, -1)}`),
        axios.get(`${URL}/api/srchProfitDaily/${month}`),
        axios.get(`${URL}/api/srchExpenses/${month}`),
      ])).map((response) => response.data);
      if (request === latestRequest.current) setData({ rows: [...rows].sort((a, b) => b.sales_amt - a.sales_amt), previous, daily, expense });
    } catch (requestError) {
      if (request === latestRequest.current) setError('매출을 불러오지 못했어요. 서버가 켜져 있는지 확인하고 다시 시도해 주세요.');
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => { loadData(); }, [loadData]);

  const sums = data && total(data.rows);
  const previous = data && total(data.previous);
  const previousRate = previous && rateOf(previous.margin, previous.sales);
  let emptyText = `${monthText(month)}에는 판매 기록이 없어요.`;
  if (loading) emptyText = '불러오는 중이에요';
  else if (!data) emptyText = '불러오지 못했어요';

  return (
    <Shell>
      <header className="b-head">
        <div><h1>매출·이익</h1><p className="b-muted">총이익은 매출에서 상품 매입가만 뺀 금액이에요</p></div>
        <MonthNav month={month} onChange={(next) => { setData(null); setMonth(next); }} />
      </header>

      {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span><button type="button" onClick={loadData}>다시 시도</button></div>}

      <div className="b-grid">
        <section className="b-card ink w7">
          <h2>{Number(month.slice(5))}월 매출</h2>
          <div className="b-figure-top">
            <p className="b-num xl">{sums ? won(sums.sales) : '–'}</p>
            <p className="b-muted">{sums ? compareText(sums.sales, previous.sales) : ''}</p>
          </div>
          {data?.daily.length ? <DailyChart key={month} month={month} daily={data.daily} /> : <p className="b-empty b-muted">{emptyText}</p>}
        </section>

        <section className="b-card w5">
          <h2>이익</h2>
          <div className="b-tiles stack">
            <div className="b-tile mint"><p>매출 총이익</p><div><p className="b-num lg">{sums ? won(sums.margin) : '–'}</p><p className="b-muted">{sums ? compareText(sums.margin, previous.margin) : ''}</p></div></div>
            <div className="b-tile lavender"><p>마진율</p><div><p className="b-num lg">{sums ? rateText(rateOf(sums.margin, sums.sales)) : '–'}</p><p className="b-muted">{previousRate === null ? '' : `지난달 ${rateText(previousRate)}`}</p></div></div>
          </div>
        </section>

        {data && <NetCard sums={sums} expense={data.expense} />}
        <ProductTable rows={data?.rows} sums={sums} emptyText={emptyText} onDownload={() => downloadCsv(month, data.rows, sums)} />
      </div>
    </Shell>
  );
}

function DailyChart({ month, daily }) {
  const [year, monthNumber] = month.split('-').map(Number);
  const byDate = new Map(daily.map((row) => [row.sale_date, row]));
  const days = Array.from({ length: new Date(year, monthNumber, 0).getDate() }, (_, index) => {
    const key = dayKey(new Date(year, monthNumber - 1, index + 1));
    return { key, sales: Number(byDate.get(key)?.sales_amt) || 0, margin: Number(byDate.get(key)?.margin_amt) || 0 };
  });
  const [active, setActive] = useState(() => days.reduce((best, day, index) => (day.sales > days[best].sales ? index : best), 0));
  const container = useRef(null);

  // Days with more returns than sales go below the zero line.
  const high = Math.max(...days.map((day) => day.sales), 0);
  const low = Math.min(...days.map((day) => day.sales), 0);
  const percent = (value) => `${(value / (high - low || 1)) * 100}%`;
  const zero = percent(-low);
  const describe = (day) => `${shortDate(day.key)} 매출 ${won(day.sales)}, 이익 ${won(day.margin)}`;
  const move = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(days.length - 1, active + step));
    setActive(next);
    container.current.querySelectorAll('button')[next].focus();
  };

  return (
    <div className="b-bottom">
      <div className="b-days" ref={container} role="group" aria-label="일별 매출, 좌우 화살표로 날짜 이동" onKeyDown={move}>
        {days.map((day, index) => <button type="button" key={day.key} className={`b-day${index === active ? ' on' : ''}`} tabIndex={index === active ? 0 : -1} aria-label={describe(day)} onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onClick={() => setActive(index)}>
          {day.sales > 0 && <i className="b-sales" style={{ bottom: zero, height: percent(day.sales) }} />}
          {day.sales > 0 && day.margin > 0 && <i className="b-profit" style={{ bottom: zero, height: percent(Math.min(day.margin, day.sales)) }} />}
          {day.sales < 0 && <i className="b-loss" style={{ bottom: percent(day.sales - low), height: percent(-day.sales) }} />}
        </button>)}
        <div className="b-zero" style={{ bottom: zero }} />
      </div>
      <p className="b-axis b-muted" aria-hidden="true"><span>1일</span><span>{Math.ceil(days.length / 2)}일</span><span>{days.length}일</span></p>
      <p className="b-readout">{describe(days[active])}</p>
      <div className="b-legend b-muted">
        <span><i className="b-sales" />매출</span>
        <span><i className="b-profit" />그중 이익</span>
        {low < 0 && <span><i className="b-loss" />반품이 더 많은 날</span>}
      </div>
    </div>
  );
}

function NetCard({ sums, expense }) {
  const net = sums.margin - expense;
  const steps = [['매출', sums.sales], ['상품 매입가', sums.margin - sums.sales], ['지출', -expense], [net < 0 ? '모자란 돈' : '실제로 남은 돈', net]];
  return (
    <section className="b-card white w12">
      <div className="b-row"><h2>실제로 남은 돈</h2><Link className="b-btn" to="/expense">{expense ? '지출 보기' : '지출 적기'}</Link></div>
      <ul className="b-steps">
        {steps.map(([label, value], index) => <li key={label} className={index === 3 && net < 0 ? 'minus' : undefined}><span>{label}</span><span className="b-num">{won(value)}</span></li>)}
      </ul>
      {!expense && <p className="b-muted b-cart-note">아직 적은 지출이 없어요. 월세나 수수료를 적으면 실제로 남은 돈을 알 수 있어요.</p>}
    </section>
  );
}

function ProductTable({ rows, sums, emptyText, onDownload }) {
  const [threshold, setThreshold] = useState(10);
  const isLow = (row) => {
    const rate = rateOf(row.margin_amt, row.sales_amt);
    return rate !== null && rate <= threshold;
  };
  const lowCount = (rows || []).filter(isLow).length;

  return (
    <section className="b-card white w12">
      <div className="b-row"><h2>상품별 매출</h2><button type="button" className="b-btn" onClick={onDownload} disabled={!rows?.length}>엑셀용 파일 받기</button></div>
      {rows?.length ? <>
        <div className="b-setting">
          <span className="b-muted" id="threshold-label">마진율이 이 값 이하면 표시</span>
          <div className="b-seg light" role="group" aria-labelledby="threshold-label">
            {THRESHOLDS.map((value) => <button type="button" key={value} aria-pressed={threshold === value} onClick={() => setThreshold(value)}>{value}%</button>)}
          </div>
          <span className="b-muted" aria-live="polite">{lowCount ? `상품 ${lowCount}개가 해당돼요` : '해당하는 상품이 없어요'}</span>
        </div>
        <table className="b-table b-margin">
          <thead><tr><th>상품</th><th className="r">매출</th><th className="r">매출 비중</th><th className="r">총이익</th><th className="r">마진율</th></tr></thead>
          <tbody>{rows.map((row) => {
            const rate = rateText(rateOf(row.margin_amt, row.sales_amt));
            return <tr key={row.prod_cd}>
              <td>{row.prod_nm}</td>
              <td className="r">{won(row.sales_amt)}</td>
              <td className="r share">{sums.sales > 0 && row.sales_amt > 0 ? `${((row.sales_amt / sums.sales) * 100).toFixed(1)}%` : '–'}</td>
              <td className="r gain"><span className="b-unit">총이익 </span>{won(row.margin_amt)}</td>
              <td className="r rate">{isLow(row) ? <span className="b-badge check"><WarningAmberRounded />{rate}</span> : rate}</td>
            </tr>;
          })}</tbody>
          <tfoot><tr>
            <td>합계</td>
            <td className="r">{won(sums.sales)}</td>
            <td className="share" />
            <td className="r gain"><span className="b-unit">총이익 </span>{won(sums.margin)}</td>
            <td className="r rate">{rateText(rateOf(sums.margin, sums.sales))}</td>
          </tr></tfoot>
        </table>
      </> : <p className="b-empty">{emptyText}</p>}
    </section>
  );
}
