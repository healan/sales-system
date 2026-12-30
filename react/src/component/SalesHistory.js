import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { CheckRounded, ErrorOutlineRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { matchesProduct, monthKey, monthText, number, shortDate, won } from '../format.js';
import MonthNav from '../layout/MonthNav.js';
import Modal from '../layout/Modal.js';
import Shell from '../layout/Shell.js';
import Stepper from './Stepper.js';
import { SaleBadge } from './badges.js';
import ImportDialog from './ImportDialog.js';

const FILTERS = [
  ['all', '전체', () => true],
  ['sale', '판매', (row) => !row.canceled_at && !row.return_of],
  ['return', '반품', (row) => !row.canceled_at && row.return_of],
  ['canceled', '취소', (row) => row.canceled_at],
];
const sumAmount = (rows) => rows.reduce((sum, row) => sum + row.sales_amt, 0);

export default function SalesHistory() {
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState(null); // 'import' or { type: 'cancel' | 'return', row }
  const latestRequest = useRef(0);

  const loadData = useCallback(async () => {
    const request = ++latestRequest.current; // ignore answers for a month the user already left
    setLoading(true);
    setError('');
    try {
      const response = await axios.get(`${URL}/api/srchSales/${month}`);
      if (request === latestRequest.current) setRows(response.data.rows || []);
    } catch (requestError) {
      if (request !== latestRequest.current) return;
      setRows(null);
      setError('판매 내역을 불러오지 못했어요. 서버가 켜져 있는지 확인하고 다시 시도해 주세요.');
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => { loadData(); }, [loadData]);

  const changeMonth = (next) => { setNotice(''); setRows(null); setMonth(next); };
  const sales = (rows || []).filter(FILTERS[1][2]);
  const returns = (rows || []).filter(FILTERS[2][2]);
  const shown = (rows || []).filter(FILTERS.find(([key]) => key === filter)[2]).filter((row) => matchesProduct(row, query));

  const finish = async (message) => {
    setDialog(null);
    setNotice(message);
    await loadData();
    window.scrollTo({ top: 0 }); // the result message is at the top
  };
  // Shows the newest month in the file, so the shop sees what was added.
  const finishImport = (message, latestDate) => {
    if (!latestDate || latestDate.startsWith(month)) return finish(message);
    setDialog(null);
    changeMonth(latestDate.slice(0, 7));
    setNotice(message);
    window.scrollTo({ top: 0 });
  };
  const open = (type, row) => { setNotice(''); setDialog({ type, row }); };

  return (
    <Shell>
      <header className="b-head">
        <div><h1>판매 내역</h1><p className="b-muted">잘못 입력한 판매는 취소하고, 손님이 돌려준 물건은 반품으로 처리해요</p></div>
        <div className="b-actions b-wrap">
          <button type="button" className="b-btn" onClick={() => { setNotice(''); setDialog('import'); }}>엑셀로 가져오기</button>
          <MonthNav month={month} onChange={changeMonth} />
        </div>
      </header>

      {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span><button type="button" onClick={loadData}>다시 시도</button></div>}
      {notice && <div className="b-alert ok" role="status"><CheckRounded fontSize="small" /><span>{notice}</span></div>}

      <div className="b-grid">
        <section className="b-card ink w5">
          <h2>실제 매출</h2>
          <div className="b-bottom b-figure"><p className="b-muted">판매에서 반품을 뺀 금액</p><p className="b-num xl">{rows ? won(sumAmount(sales) + sumAmount(returns)) : '–'}</p></div>
        </section>
        <section className="b-card w7">
          <h2>{Number(month.slice(5))}월 합계</h2>
          <div className="b-tiles">
            <div className="b-tile short mint"><p className="b-muted">판매 {rows ? `${number(sales.length)}건` : ''}</p><p className="b-num lg">{rows ? won(sumAmount(sales)) : '–'}</p></div>
            <div className="b-tile short lavender"><p className="b-muted">반품 {rows ? `${number(returns.length)}건` : ''}</p><p className="b-num lg">{rows ? won(sumAmount(returns)) : '–'}</p></div>
          </div>
        </section>

        <section className="b-card white w12">
          <div className="b-row b-wrap">
            <div className="b-seg light" role="group" aria-label="종류">
              {FILTERS.map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
            </div>
            <input className="b-search" type="search" placeholder="상품 검색" aria-label="상품 검색" value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
          {shown.length ? <table className="b-table b-history">
            <thead><tr><th>날짜</th><th>상품</th><th className="r">단가</th><th className="r">수량</th><th className="r">금액</th><th>상태</th><th><span className="b-hidden">처리</span></th></tr></thead>
            <tbody>{shown.map((row) => <tr key={row.id} className={row.canceled_at ? 'void' : undefined}>
              <td className="date">{shortDate(row.sale_date)}</td>
              <td className="name">{row.prod_nm}</td>
              <td className="r price">{won(row.sale_price)}</td>
              <td className="r count">{number(row.sale_cnt)}<span className="b-unit">개</span></td>
              <td className="r amount">{won(row.sales_amt)}</td>
              <td className="status"><SaleBadge row={row} /></td>
              <td className="act"><RowActions row={row} onOpen={open} /></td>
            </tr>)}</tbody>
          </table> : <p className="b-empty">{loading ? '불러오는 중이에요' : !rows ? '불러오지 못했어요' : rows.length ? '조건에 맞는 내역이 없어요.' : `${monthText(month)}에는 판매 기록이 없어요.`}</p>}
        </section>
      </div>

      {dialog === 'import' && <ImportDialog kind="sales" onClose={() => setDialog(null)} onDone={finishImport} />}
      {dialog?.row && <ActionDialog key={`${dialog.type}-${dialog.row.id}`} {...dialog} onClose={() => setDialog(null)} onDone={finish} />}
    </Shell>
  );
}

function RowActions({ row, onOpen }) {
  if (row.canceled_at) return null;
  const name = `${shortDate(row.sale_date)} ${row.prod_nm}`;
  return (
    <div className="b-actions">
      {!row.return_of && row.returned_cnt < row.sale_cnt && <button type="button" className="b-btn small" aria-label={`${name} 반품`} onClick={() => onOpen('return', row)}>반품</button>}
      {!row.returned_cnt && <button type="button" className="b-btn small" aria-label={`${name} ${row.return_of ? '반품 취소' : '판매 취소'}`} onClick={() => onOpen('cancel', row)}>취소</button>}
    </div>
  );
}

function ActionDialog({ type, row, onClose, onDone }) {
  const [count, setCount] = useState('1');
  const [restock, setRestock] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isReturn = type === 'return';
  const target = row.return_of ? '반품' : '판매';
  const returnable = row.sale_cnt - row.returned_cnt;
  const valid = !isReturn || (Number(count) >= 1 && Number(count) <= returnable);
  const units = Math.abs(row.sale_cnt);

  const submit = async (event) => {
    event.preventDefault();
    if (saving || !valid) return;
    setSaving(true);
    setError('');
    try {
      const response = isReturn
        ? await axios.post(`${URL}/api/returnSale/`, { id: row.id, count: Number(count), restock })
        : await axios.post(`${URL}/api/cancelSale/`, { id: row.id });
      const change = response.data.stock_change;
      const stockText = change ? `재고가 ${number(Math.abs(change))}개 ${change > 0 ? '늘었어요' : '줄었어요'}.` : '재고는 그대로예요.';
      onDone(`${row.prod_nm} ${isReturn ? `${number(count)}개를 반품 처리했어요` : `${number(units)}개 ${target}를 취소했어요`.replace('반품를', '반품을')}. ${stockText}`);
    } catch (requestError) {
      setError(requestError.response?.data?.error || '서버에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
      setSaving(false);
    }
  };

  let effect = '이 판매가 매출에서 빠져요. ';
  if (row.return_of) effect = `반품이 없던 일이 돼요. ${row.restocked ? `재고는 다시 ${number(units)}개 줄어요. ` : ''}`;
  else effect += row.stock_deducted ? `재고는 다시 ${number(units)}개 늘어요. ` : '재고에서 빼지 않은 판매라 재고는 바뀌지 않아요. ';

  return (
    <Modal title={isReturn ? '몇 개를 돌려받았나요?' : `이 ${target}${row.return_of ? '을' : '를'} 취소할까요?`} busy={saving} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="b-muted">{shortDate(row.sale_date)} · {row.prod_nm} {number(units)}개 · {won(Math.abs(row.sales_amt))}</p>
        {isReturn ? <>
          <div className="b-row b-return">
            <Stepper label="반품 수량" value={count} min={1} max={returnable} invalid={!valid} describedBy="return-help" onChange={setCount} />
            <div className="r"><p className="b-muted">돌려줄 금액</p><p className="b-num lg">{valid ? won(Number(count) * row.sale_price) : '–'}</p></div>
          </div>
          <p id="return-help" className={valid ? 'b-muted' : 'b-field-error'}>{returnable === 1 ? '1개만 반품할 수 있어요.' : `1개부터 ${number(returnable)}개까지 반품할 수 있어요.`}</p>
          <fieldset className="b-choices">
            <legend className="b-hidden">물건 상태</legend>
            <label><input type="radio" name="restock" checked={restock} onChange={() => setRestock(true)} /><span>다시 팔 수 있어요<small>재고에 넣어요</small></span></label>
            <label><input type="radio" name="restock" checked={!restock} onChange={() => setRestock(false)} /><span>파손·폐기했어요<small>재고에 넣지 않고 원가를 손해로 계산해요</small></span></label>
          </fieldset>
        </> : <p className="b-effect">{effect}되돌릴 수 없어요.</p>}
        {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>}
        <div className="b-actions b-end">
          <button type="button" className="b-btn" onClick={onClose} disabled={saving}>닫기</button>
          <button type="submit" className="b-btn primary" disabled={saving || !valid}>{saving ? '저장하는 중' : isReturn ? '반품 처리' : `${target} 취소`}</button>
        </div>
      </form>
    </Modal>
  );
}
