import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { ErrorOutlineRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { number, shortDate, won } from '../format.js';
import Modal from '../layout/Modal.js';
import { readFile } from '../spreadsheet.js';

const PROBLEMS_SHOWN = 5;
const TEXT = {
  products: {
    title: '엑셀로 상품 가져오기',
    columns: ['상품명', '매입가', '판매가', '재고', '상품 코드'],
    required: '상품명, 매입가, 판매가',
    optional: '재고, 상품 코드',
    help: '이미 있는 상품은 이름이나 가격만 바뀌고, 재고는 그대로예요.',
    template: '상품_양식.csv',
  },
  sales: {
    title: '엑셀로 판매 가져오기',
    columns: ['날짜', '상품명', '수량', '판매가', '상품 코드'],
    required: '날짜, 상품명, 수량',
    optional: '판매가, 상품 코드',
    help: '판매가가 없으면 지금 판매가로, 이익은 지금 매입가로 계산해요.',
    template: '판매_양식.csv',
  },
};

function downloadTemplate({ columns, template }) {
  const url = window.URL.createObjectURL(new Blob([`\uFEFF${columns.join(',')}\r\n`], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = template;
  link.click();
  window.URL.revokeObjectURL(url);
}

export default function ImportDialog({ kind, onClose, onDone }) {
  const text = TEXT[kind];
  const input = useRef(null);
  const latest = useRef(0);
  const [file, setFile] = useState(null); // { name, rows }
  const [deduct, setDeduct] = useState(false);
  const [result, setResult] = useState(null); // what would change
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const send = (preview) => axios.post(`${URL}/api/import/${kind}/`, { rows: file.rows, deduct, preview });
  const explain = (requestError) => setError(requestError.response?.data?.error || '서버에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');

  useEffect(() => {
    if (!file) return;
    const request = ++latest.current; // ignore answers for a file or choice that was changed
    setResult(null);
    setError('');
    send(true).then((response) => { if (request === latest.current) setResult(response.data); })
      .catch((requestError) => { if (request === latest.current) explain(requestError); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, deduct]);

  const choose = async (event) => {
    const chosen = event.target.files[0];
    event.target.value = ''; // the same file can be chosen again after it was corrected
    if (!chosen) return;
    latest.current += 1;
    setFile(null);
    setResult(null);
    setError('');
    try {
      setFile({ name: chosen.name, rows: await readFile(kind, chosen) });
    } catch (readError) {
      setError(readError.message);
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const { data } = await send(false);
      const left = data.problems.length ? ` ${number(data.problems.length)}줄은 빼고 가져왔어요.` : '';
      if (kind === 'products') onDone(`상품 ${number(data.added)}개를 추가하고 ${number(data.updated)}개를 고쳤어요.${left}`);
      else onDone(`판매 ${number(data.added)}건, ${won(data.amount)}어치를 가져왔어요.${left}`, data.to);
    } catch (requestError) {
      explain(requestError);
      setSaving(false);
    }
  };

  const total = result ? result.added + (result.updated || 0) : 0;
  return (
    <Modal title={text.title} busy={saving} onClose={onClose}>
      <input ref={input} type="file" accept=".xlsx,.csv" className="b-hidden" tabIndex={-1} aria-label="가져올 파일" onChange={choose} />
      {file ? <>
        <p className="b-muted b-file">{file.name}</p>
        {result && <ul className="b-list">
          {kind === 'products' ? <>
            <li><span>새로 추가할 상품</span><strong>{number(result.added)}개</strong></li>
            <li><span>고칠 상품</span><strong>{number(result.updated)}개</strong></li>
            {result.unchanged > 0 && <li><span>바뀐 것이 없는 상품</span><strong>{number(result.unchanged)}개</strong></li>}
          </> : <>
            <li><span>가져올 판매</span><strong>{number(result.added)}건</strong></li>
            {result.added > 0 && <li><span>금액</span><strong>{won(result.amount)}</strong></li>}
            {result.added > 0 && <li><span>기간</span><strong>{`${result.from.slice(0, 4)}년 ${shortDate(result.from)} ~ ${result.to.slice(0, 4)}년 ${shortDate(result.to)}`}</strong></li>}
            {result.duplicates > 0 && <li><span>이미 있어서 건너뛸 판매</span><strong>{number(result.duplicates)}건</strong></li>}
          </>}
        </ul>}
        {result?.stock_kept > 0 && <p className="b-muted">이미 있는 상품 {number(result.stock_kept)}개는 파일의 재고가 달라요. 재고는 바꾸지 않으니 재고 맞추기에서 고쳐 주세요.</p>}
        {kind === 'sales' && <fieldset className="b-choices" disabled={saving}>
          <legend className="b-hidden">재고 처리</legend>
          <label><input type="radio" name="deduct" checked={!deduct} onChange={() => setDeduct(false)} /><span>재고는 그대로 두기<small>지금 재고에 이미 반영된 지난 판매예요</small></span></label>
          <label><input type="radio" name="deduct" checked={deduct} onChange={() => setDeduct(true)} /><span>재고에서 빼기<small>아직 재고에서 빼지 않은 판매예요</small></span></label>
        </fieldset>}
        {result?.problems.length > 0 && <div className="b-problems">
          <p><ErrorOutlineRounded fontSize="small" /><span>{number(result.problems.length)}줄은 빼고 가져와요</span></p>
          <ul>
            {result.problems.slice(0, PROBLEMS_SHOWN).map((row) => <li key={row.line}><span>{row.line}번째 줄</span> {row.text}</li>)}
            {result.problems.length > PROBLEMS_SHOWN && <li>그 밖에 {number(result.problems.length - PROBLEMS_SHOWN)}줄이 더 있어요.</li>}
          </ul>
        </div>}
        {!result && !error && <p className="b-empty">확인하는 중</p>}
      </> : <>
        <p className="b-effect">첫 줄에 칸 이름이 있는 엑셀(.xlsx)이나 CSV 파일을 골라 주세요. 저장하기 전에 바뀌는 내용을 먼저 보여드려요.</p>
        <ul className="b-list">
          <li><span>꼭 필요한 칸</span><strong>{text.required}</strong></li>
          <li><span>없어도 되는 칸</span><strong>{text.optional}</strong></li>
        </ul>
        <p className="b-muted">{text.help}</p>
      </>}
      {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>}
      <div className="b-actions b-end b-wrap">
        {file
          ? <button type="button" className="b-btn b-left" onClick={() => input.current.click()} disabled={saving}>다른 파일</button>
          : <button type="button" className="b-btn b-left" onClick={() => downloadTemplate(text)}>양식 받기</button>}
        <button type="button" className="b-btn" onClick={onClose} disabled={saving}>닫기</button>
        {file
          ? <button type="button" className="b-btn primary" onClick={save} disabled={saving || !total}>{saving ? '저장하는 중' : '가져오기'}</button>
          : <button type="button" className="b-btn primary" onClick={() => input.current.click()}>파일 고르기</button>}
      </div>
    </Modal>
  );
}
