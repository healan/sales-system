import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { CheckRounded, ErrorOutlineRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { dayKey, monthKey, monthText, shortDate, won } from '../format.js';
import Modal from '../layout/Modal.js';
import MonthNav from '../layout/MonthNav.js';
import Shell from '../layout/Shell.js';

// Same keys as CATEGORIES in express/expenses.js.
const CATEGORIES = [['rent', '임대료'], ['wage', '인건비'], ['fee', '수수료'], ['delivery', '배송·포장'], ['ad', '광고'], ['utility', '공과금'], ['etc', '기타']];
const monthOnly = (month) => `${Number(month.slice(5))}월`;
const nameOf = (row) => row.memo || row.category_nm;

export default function Expense() {
  const [month, setMonth] = useState(() => monthKey(new Date()));
  const [data, setData] = useState(null); // { rows, total, sales, margin, net }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new' or an expense row
  const latestRequest = useRef(0);

  const loadData = useCallback(async () => {
    const request = ++latestRequest.current; // ignore answers for a month the user already left
    setLoading(true);
    setError('');
    try {
      const response = await axios.get(`${URL}/api/srchExpenses/${month}`);
      if (request === latestRequest.current) setData(response.data);
    } catch (requestError) {
      if (request === latestRequest.current) setError('지출을 불러오지 못했어요. 서버가 켜져 있는지 확인하고 다시 시도해 주세요.');
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => { loadData(); }, [loadData]);

  const open = (target) => { setNotice(''); setEditing(target); };
  const changeMonth = (next) => { setNotice(''); setData(null); setMonth(next); };
  const finish = (message, savedMonth) => {
    setEditing(null);
    if (savedMonth !== month) changeMonth(savedMonth); // show the month where the expense went
    else loadData();
    setNotice(message);
    window.scrollTo({ top: 0 });
  };

  const byCategory = new Map();
  (data?.rows || []).forEach((row) => byCategory.set(row.category_nm, (byCategory.get(row.category_nm) || 0) + row.amount));
  const ranked = [...byCategory].sort((a, b) => b[1] - a[1]);
  let emptyText = `${monthText(month)}에는 적은 지출이 없어요.`;
  if (loading) emptyText = '불러오는 중이에요';
  else if (!data) emptyText = '불러오지 못했어요';

  return (
    <Shell>
      <header className="b-head">
        <div><h1>지출</h1><p className="b-muted">월세, 인건비, 수수료처럼 가게를 운영하며 쓴 돈이에요</p></div>
        <MonthNav month={month} onChange={changeMonth} />
      </header>

      {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span><button type="button" onClick={loadData}>다시 시도</button></div>}
      {notice && <div className="b-alert ok" role="status"><CheckRounded fontSize="small" /><span>{notice}</span></div>}

      <div className="b-grid">
        <section className="b-card ink w5">
          <h2>{monthOnly(month)} 지출</h2>
          <div className="b-bottom b-figure">
            <p className="b-num xl">{data ? won(data.total) : '–'}</p>
            <p className="b-muted">{data ? `총이익 ${won(data.margin)}에서 빼면 ${won(data.net)}` : ''}</p>
          </div>
        </section>
        <section className="b-card w7">
          <h2>어디에 썼나요</h2>
          {ranked.length ? <ul className="b-rank">
            {ranked.map(([name, amount]) => <li key={name}>
              <div className="b-row"><span>{name}</span><span className="b-num">{won(amount)}</span></div>
              <div className="b-bar" aria-hidden="true"><i style={{ width: `${(amount / ranked[0][1]) * 100}%` }} /></div>
            </li>)}
          </ul> : <p className="b-empty">{emptyText}</p>}
        </section>

        <section className="b-card white w12">
          <div className="b-row"><h2>지출 목록</h2><button type="button" className="b-btn primary" onClick={() => open('new')} disabled={!data}>지출 추가</button></div>
          {data?.rows.length ? <table className="b-table">
            <thead><tr><th className="b-date">날짜</th><th>내용</th><th className="r">금액</th><th><span className="b-hidden">수정</span></th></tr></thead>
            <tbody>{data.rows.map((row) => <tr key={row.id}>
              <td className="b-date">{row.kind === 'monthly' ? '매달' : shortDate(row.date)}</td>
              <td>{nameOf(row)}<small className="b-muted b-line"><span className="b-unit">{row.kind === 'monthly' ? '매달' : shortDate(row.date)}{row.memo && ' · '}</span>{row.memo && row.category_nm}</small></td>
              <td className="r">{won(row.amount)}</td>
              <td className="r"><button type="button" className="b-btn small" aria-label={`${nameOf(row)} 수정`} onClick={() => open(row)}>수정</button></td>
            </tr>)}</tbody>
          </table> : <p className="b-empty">{emptyText}</p>}
        </section>
      </div>

      {editing && <ExpenseDialog expense={editing === 'new' ? null : editing} month={month} onClose={() => setEditing(null)} onDone={finish} />}
    </Shell>
  );
}

function ExpenseDialog({ expense, month, onClose, onDone }) {
  const today = dayKey(new Date());
  const [form, setForm] = useState({
    kind: expense?.kind || 'once',
    category: expense?.category || '',
    memo: expense?.memo || '',
    amount: expense ? String(expense.amount) : '',
    date: expense?.date || (today.startsWith(month) ? today : `${month}-01`),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const monthly = form.kind === 'monthly';
  const set = (key) => (event) => { const { value } = event.target; setForm((current) => ({ ...current, [key]: value })); };

  const run = async (action, message, savedMonth) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await action();
      onDone(message, savedMonth);
    } catch (requestError) {
      setError(requestError.response?.data?.error || '서버에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
      setSaving(false);
    }
  };
  const submit = (event) => {
    event.preventDefault();
    const values = { ...form, memo: form.memo.trim(), amount: Number(form.amount), month };
    const text = `${values.memo || CATEGORIES.find(([key]) => key === form.category)[1]} ${won(values.amount)}`;
    run(
      () => (expense ? axios.put(`${URL}/api/updateExpense/`, { id: expense.id, ...values }) : axios.post(`${URL}/api/addExpense/`, values)),
      `${text}, ${expense ? '지출을 수정했어요.' : '지출을 추가했어요.'}`,
      monthly ? month : form.date.slice(0, 7),
    );
  };
  const alert = error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>;

  if (confirmDelete) {
    return (
      <Modal key="delete" title={monthly ? `${monthOnly(month)}부터 ‘${nameOf(expense)}’ 지출을 멈출까요?` : `‘${nameOf(expense)}’ 지출을 삭제할까요?`} busy={saving} onClose={onClose}>
        <p className="b-effect">{monthly
          ? `${monthText(month)}부터는 빠지고, 그 전 달의 지출은 그대로 남아요.`
          : `${shortDate(expense.date)}에 쓴 ${won(expense.amount)}이 지워지고 되돌릴 수 없어요.`}</p>
        {alert}
        <div className="b-actions b-end">
          <button type="button" className="b-btn" onClick={() => { setError(''); setConfirmDelete(false); }} disabled={saving}>돌아가기</button>
          <button type="button" className="b-btn primary" disabled={saving} onClick={() => run(() => axios.delete(`${URL}/api/delExpense/${expense.id}/${month}`), monthly ? `‘${nameOf(expense)}’ 지출을 ${monthOnly(month)}부터 멈췄어요.` : `‘${nameOf(expense)}’ 지출을 삭제했어요.`, month)}>{saving ? '처리하는 중' : monthly ? '지출 멈추기' : '지출 삭제'}</button>
        </div>
      </Modal>
    );
  }

  let hint = '상품을 사 온 돈은 적지 마세요. 매입가로 이미 계산하고 있어요.';
  if (monthly) hint = expense ? `${monthOnly(month)}부터 바뀌고, 그 전 달은 그대로예요.` : `${monthOnly(month)}부터 매달 자동으로 들어가요. 상품을 사 온 돈은 적지 마세요.`;

  return (
    <Modal key="form" title={expense ? '지출 수정' : '지출 추가'} busy={saving} onClose={onClose}>
      <form className="b-form" onSubmit={submit}>
        {!expense && <div className="b-seg light b-split" role="group" aria-label="얼마나 자주 나가나요">
          {[['once', '한 번'], ['monthly', '매달']].map(([kind, label]) => <button type="button" key={kind} aria-pressed={form.kind === kind} onClick={() => setForm((current) => ({ ...current, kind }))}>{label}</button>)}
        </div>}
        <div className="b-two">
          <label className="b-field">종류<select value={form.category} onChange={set('category')} required>
            <option value="" disabled>고르기</option>
            {CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label className="b-field">금액(원)<input value={form.amount} inputMode="numeric" required onChange={(event) => { if (/^\d{0,10}$/.test(event.target.value)) setForm({ ...form, amount: event.target.value.replace(/^0+/, '') }); }} /></label>
        </div>
        {!monthly && <label className="b-field">날짜<input type="date" value={form.date} max={today} onChange={set('date')} required /></label>}
        <label className="b-field">메모(선택)<input value={form.memo} onChange={set('memo')} maxLength={60} placeholder="예: 매장 월세, 카드 수수료" /></label>
        <p className="b-hint">{hint}</p>
        {alert}
        <div className="b-actions b-end">
          {expense && <button type="button" className="b-btn b-left" onClick={() => { setError(''); setConfirmDelete(true); }} disabled={saving}>{monthly ? '멈추기' : '삭제'}</button>}
          <button type="button" className="b-btn" onClick={onClose} disabled={saving}>닫기</button>
          <button type="submit" className="b-btn primary" disabled={saving || !form.category || !form.amount || (!monthly && !form.date)}>{saving ? '저장하는 중' : expense ? '저장' : '지출 추가'}</button>
        </div>
      </form>
    </Modal>
  );
}
