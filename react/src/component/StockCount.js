import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { CheckRounded, ErrorOutlineRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { matchesProduct, monthKey, number, shortDate, won } from '../format.js';
import Modal from '../layout/Modal.js';
import Shell from '../layout/Shell.js';
import Stepper from './Stepper.js';
import { StockBadge } from './badges.js';

const REASONS = {
  count: { choice: '세어 보니 부족해요', record: '수량 맞춤' },
  damage: { choice: '파손되거나 버렸어요', record: '파손·폐기' },
  own: { choice: '직접 쓰거나 나눠줬어요', record: '직접 사용' },
};
const RECENT = 10;

const signed = (value, format) => `${value > 0 ? '+' : ''}${format(value)}`;
const changeOf = (row) => row.after - row.before;

export default function StockCount() {
  const [data, setData] = useState(null); // { rows, records }
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [rows, records] = (await Promise.all([
        axios.get(`${URL}/api/srchInventory/`), axios.get(`${URL}/api/srchAdjustments/`),
      ])).map((response) => response.data.rows || []);
      setData({ rows, records });
    } catch (requestError) {
      setError('재고를 불러오지 못했어요. 서버가 켜져 있는지 확인하고 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const finish = async (message) => {
    setEditing(null);
    setNotice(message);
    await loadData();
    window.scrollTo({ top: 0 }); // the result message is at the top
  };

  const shown = (data?.rows || []).filter((row) => matchesProduct(row, query));
  const thisMonth = (data?.records || []).filter((row) => row.date.startsWith(monthKey(new Date())));
  const units = thisMonth.reduce((sum, row) => sum + changeOf(row), 0);
  const amount = thisMonth.reduce((sum, row) => sum + changeOf(row) * row.pur_price, 0);
  let emptyText = '불러오는 중이에요';
  if (!loading && !data) emptyText = '불러오지 못했어요';
  else if (data) emptyText = data.rows.length ? `‘${query.trim()}’에 맞는 상품이 없어요.` : '등록된 상품이 없어요.';

  return (
    <Shell>
      <header className="b-head">
        <div><h1>재고 맞추기</h1><p className="b-muted">직접 센 수량으로 재고를 고쳐요. 매출과 이익은 바뀌지 않아요</p></div>
        <Link className="b-btn" to="/inventory">입고 등록</Link>
      </header>

      {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span><button type="button" onClick={loadData}>다시 시도</button></div>}
      {notice && <div className="b-alert ok" role="status"><CheckRounded fontSize="small" /><span>{notice}</span></div>}

      <div className="b-grid">
        <section className="b-card white w7">
          <div className="b-row"><h2>상품</h2><input className="b-search" type="search" placeholder="상품 검색" aria-label="상품 검색" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
          {shown.length ? <ul className="b-products">
            {shown.map((row) => <li key={row.prod_cd}>
              <div className="b-product"><span>{row.prod_nm}</span><span className="b-row"><StockBadge count={row.invt_cnt} /></span></div>
              <button type="button" className="b-btn" aria-label={`${row.prod_nm} 재고 맞추기`} onClick={() => { setNotice(''); setEditing(row); }}>맞추기</button>
            </li>)}
          </ul> : <p className="b-empty">{emptyText}</p>}
        </section>

        <section className="b-card ink w5 b-top">
          <h2>이번 달에 맞춘 재고</h2>
          <div className="b-figure-top">
            <p className="b-num xl">{data ? `${signed(units, number)}개` : '–'}</p>
            <p className="b-muted">{data ? `매입가로 ${signed(amount, won)}` : ''}</p>
          </div>
          <h3 className="b-muted">최근 기록</h3>
          {data?.records.length ? <ul className="b-records">
            {data.records.slice(0, RECENT).map((row) => <li key={row.id} className="b-row">
              <span>{row.prod_nm}<small className="b-muted">{shortDate(row.date)} · {REASONS[row.reason]?.record}</small></span>
              <span className="r"><span className="b-num">{signed(changeOf(row), number)}개</span><small className="b-muted">{number(row.before)} → {number(row.after)}</small></span>
            </li>)}
          </ul> : <p className="b-muted">{data ? '아직 맞춘 기록이 없어요.' : emptyText}</p>}
        </section>
      </div>

      {editing && <CountDialog product={editing} onClose={() => setEditing(null)} onStale={loadData} onDone={finish} />}
    </Shell>
  );
}

function CountDialog({ product, onClose, onStale, onDone }) {
  const [stock] = useState(product.invt_cnt);
  const [count, setCount] = useState(String(product.invt_cnt));
  const [reason, setReason] = useState('count');
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');

  const change = count === '' ? 0 : Number(count) - stock;
  let hint = '지금 재고와 같아요. 센 수량으로 바꿔 주세요.';
  if (count === '') hint = '센 수량을 입력해 주세요. 하나도 없으면 0이에요.';
  else if (change) hint = `재고가 ${number(Math.abs(change))}개 ${change > 0 ? '늘어요' : '줄어요'}. 매입가로 ${won(Math.abs(change) * product.pur_price)}이에요.`;

  const submit = async (event) => {
    event.preventDefault();
    if (saving || stale || !change) return;
    setSaving(true);
    setError('');
    try {
      await axios.post(`${URL}/api/adjustStock/`, { id: product.prod_cd, expected: stock, count: Number(count), reason: change < 0 ? reason : 'count' });
      onDone(`${product.prod_nm} 재고를 ${number(stock)}개에서 ${number(Number(count))}개로 맞췄어요.`);
    } catch (requestError) {
      setError(requestError.response?.data?.error || '서버에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
      if (requestError.response?.status === 409) { setStale(true); onStale(); } // the list behind shows the new number
      setSaving(false);
    }
  };

  return (
    <Modal title="지금 몇 개 있나요?" busy={saving} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="b-muted">{product.prod_nm} · 저장된 재고 {number(stock)}개</p>
        <div className="b-return"><Stepper label="실제 수량" value={count} max={999999} describedBy="count-help" onChange={setCount} /></div>
        <p id="count-help" className="b-hint" aria-live="polite">{hint}</p>
        {change < 0 && <fieldset className="b-choices">
          <legend className="b-hidden">줄어든 이유</legend>
          {Object.entries(REASONS).map(([key, text]) => <label key={key}><input type="radio" name="reason" checked={reason === key} onChange={() => setReason(key)} /><span>{text.choice}</span></label>)}
        </fieldset>}
        {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>}
        <div className="b-actions b-end">
          <button type="button" className="b-btn" onClick={onClose} disabled={saving}>닫기</button>
          <button type="submit" className="b-btn primary" disabled={saving || stale || !change}>{saving ? '저장하는 중' : '재고 맞추기'}</button>
        </div>
      </form>
    </Modal>
  );
}
