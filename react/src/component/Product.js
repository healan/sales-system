import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CheckRounded, ErrorOutlineRounded, WarningAmberRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { marginRate, matchesProduct, number, won } from '../format.js';
import Modal from '../layout/Modal.js';
import Shell from '../layout/Shell.js';
import ImportDialog from './ImportDialog.js';

const rateText = (rate) => (rate === null ? '–' : `${rate.toFixed(1)}%`);

export default function Product() {
  const [rows, setRows] = useState(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new', 'import' or a product row

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await axios.get(`${URL}/api/srchProduct/`);
      setRows(response.data.rows || []);
    } catch (requestError) {
      setError('상품을 불러오지 못했어요. 서버가 켜져 있는지 확인하고 다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const open = (target) => { setNotice(''); setEditing(target); };
  const finish = async (message) => {
    setEditing(null);
    setNotice(message);
    await loadData();
    window.scrollTo({ top: 0 }); // the result message is at the top
  };

  const priced = (rows || []).filter((row) => marginRate(row) !== null).sort((a, b) => marginRate(a) - marginRate(b));
  const average = priced.length ? priced.reduce((sum, row) => sum + marginRate(row), 0) / priced.length : null;
  const shown = (rows || []).filter((row) => matchesProduct(row, query));
  let emptyText = '불러오는 중이에요';
  if (!loading && !rows) emptyText = '불러오지 못했어요';
  else if (rows) emptyText = rows.length ? `‘${query.trim()}’에 맞는 상품이 없어요.` : '등록된 상품이 없어요. 첫 상품을 추가해 주세요.';

  return (
    <Shell>
      <header className="b-head">
        <div><h1>상품</h1><p className="b-muted">{rows ? `모두 ${number(rows.length)}개` : '상품 이름과 가격을 관리해요'}</p></div>
        <div className="b-actions b-wrap">
          <button type="button" className="b-btn" onClick={() => open('import')} disabled={!rows}>엑셀로 가져오기</button>
          <button type="button" className="b-btn primary" onClick={() => open('new')} disabled={!rows}>상품 추가</button>
        </div>
      </header>

      {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span><button type="button" onClick={loadData}>다시 시도</button></div>}
      {notice && <div className="b-alert ok" role="status"><CheckRounded fontSize="small" /><span>{notice}</span></div>}

      <div className="b-grid">
        <section className="b-card ink w5">
          <h2>평균 마진율</h2>
          <div className="b-bottom b-figure"><p className="b-muted">판매가에서 이익이 차지하는 비율</p><p className="b-num xl">{rateText(average)}</p></div>
        </section>
        <section className="b-card w7">
          <h2>마진율이 낮은 상품</h2>
          {priced.length ? <ul className="b-list">
            {priced.slice(0, 3).map((row) => <li key={row.prod_cd}>
              <span>{row.prod_nm}</span>
              {marginRate(row) <= 0
                ? <span className="b-badge danger"><ErrorOutlineRounded />팔아도 안 남아요</span>
                : <span>{rateText(marginRate(row))}</span>}
            </li>)}
          </ul> : <p className="b-empty">{rows ? '가격을 입력한 상품이 없어요.' : emptyText}</p>}
        </section>

        <section className="b-card white w12">
          <div className="b-row"><h2>상품 목록</h2><input className="b-search" type="search" placeholder="이름이나 코드 검색" aria-label="상품 검색" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
          {shown.length ? <table className="b-table b-catalog">
            <thead><tr><th>상품</th><th className="r">매입가</th><th className="r">판매가</th><th className="r">개당 이익</th><th className="r">마진율</th><th><span className="b-hidden">수정</span></th></tr></thead>
            <tbody>{shown.map((row) => <tr key={row.prod_cd}>
              <td className="name">{row.prod_nm}{row.prod_nm !== row.prod_cd && <small className="b-muted">{row.prod_cd}</small>}</td>
              <td className="r buy"><span className="b-unit">매입 </span>{won(row.pur_price)}</td>
              <td className="r sell">{won(row.sale_price)}</td>
              <td className="r gain"><span className="b-unit">개당 이익 </span>{won(row.sale_price - row.pur_price)}</td>
              <td className="r rate">{rateText(marginRate(row))}</td>
              <td className="r act"><button type="button" className="b-btn small" aria-label={`${row.prod_nm} 수정`} onClick={() => open(row)}>수정</button></td>
            </tr>)}</tbody>
          </table> : <p className="b-empty">{emptyText}</p>}
        </section>
      </div>

      {editing === 'import' && <ImportDialog kind="products" onClose={() => setEditing(null)} onDone={finish} />}
      {editing && editing !== 'import' && <ProductDialog product={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={finish} />}
    </Shell>
  );
}

function ProductDialog({ product, onClose, onDone }) {
  const [form, setForm] = useState({ name: product?.prod_nm || '', purprice: product ? String(product.pur_price) : '', saleprice: product ? String(product.sale_price) : '', code: '' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const field = (key, digitsOnly) => ({
    value: form[key],
    onChange: (event) => {
      const { value } = event.target;
      if (!digitsOnly || /^\d{0,10}$/.test(value)) setForm((current) => ({ ...current, [key]: digitsOnly ? value.replace(/^0+(?=\d)/, '') : value }));
    },
  });
  const run = async (action, message) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await action();
      onDone(message);
    } catch (requestError) {
      setError(requestError.response?.data?.error || '서버에 연결하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
      setSaving(false);
    }
  };
  const submit = (event) => {
    event.preventDefault();
    const values = { name: form.name.trim(), purprice: Number(form.purprice), saleprice: Number(form.saleprice) };
    run(
      () => (product ? axios.put(`${URL}/api/updateProduct/`, { id: product.prod_cd, ...values }) : axios.post(`${URL}/api/addProduct/`, { ...values, code: form.code.trim() })),
      product ? `‘${values.name}’ 상품을 수정했어요.` : `‘${values.name}’ 상품을 추가했어요. 재고 화면에서 수량을 입력해 주세요.`,
    );
  };
  const alert = error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>;

  if (confirmDelete) {
    return (
      <Modal key="delete" title={`‘${product.prod_nm}’ 상품을 삭제할까요?`} busy={saving} onClose={onClose}>
        <p className="b-effect">상품과 재고 수량이 지워지고 되돌릴 수 없어요. 지난 판매 기록과 매출은 그대로 남아요.</p>
        {alert}
        <div className="b-actions b-end">
          <button type="button" className="b-btn" onClick={() => { setError(''); setConfirmDelete(false); }} disabled={saving}>돌아가기</button>
          <button type="button" className="b-btn primary" disabled={saving} onClick={() => run(() => axios.delete(`${URL}/api/delProduct/${encodeURIComponent(product.prod_cd)}`), `‘${product.prod_nm}’ 상품을 삭제했어요.`)}>{saving ? '삭제하는 중' : '상품 삭제'}</button>
        </div>
      </Modal>
    );
  }

  const complete = form.name.trim() && form.purprice !== '' && form.saleprice !== '';
  const preview = { pur_price: Number(form.purprice), sale_price: Number(form.saleprice) };
  const loss = preview.sale_price < preview.pur_price;
  let hint = '가격을 입력하면 개당 이익을 계산해 드려요.';
  if (form.purprice !== '' && form.saleprice !== '') {
    hint = loss
      ? `매입가보다 싸서 1개 팔 때마다 ${won(preview.pur_price - preview.sale_price)} 손해예요.`
      : `1개 팔면 ${won(preview.sale_price - preview.pur_price)} 남아요. 마진율 ${rateText(marginRate(preview))}`;
  }

  return (
    <Modal key="form" title={product ? '상품 수정' : '상품 추가'} busy={saving} onClose={onClose}>
      <form className="b-form" onSubmit={submit}>
        <label className="b-field">상품명<input {...field('name')} maxLength={60} required autoFocus /></label>
        <div className="b-two">
          <label className="b-field">매입가(원)<input {...field('purprice', true)} inputMode="numeric" required /></label>
          <label className="b-field">판매가(원)<input {...field('saleprice', true)} inputMode="numeric" required /></label>
        </div>
        <p className={`b-hint${loss && complete ? ' loss' : ''}`} aria-live="polite">{loss && complete && <WarningAmberRounded fontSize="small" />}{hint}</p>
        {product
          ? <p className="b-muted">상품 코드 {product.prod_cd} · 가격을 바꿔도 지난 매출은 달라지지 않아요.</p>
          : <label className="b-field">상품 코드(선택)<input {...field('code')} maxLength={40} placeholder="비워 두면 자동으로 만들어요" /></label>}
        {alert}
        <div className="b-actions b-end">
          {product && <button type="button" className="b-btn b-left" onClick={() => { setError(''); setConfirmDelete(true); }} disabled={saving}>삭제</button>}
          <button type="button" className="b-btn" onClick={onClose} disabled={saving}>닫기</button>
          <button type="submit" className="b-btn primary" disabled={saving || !complete}>{saving ? '저장하는 중' : product ? '저장' : '상품 추가'}</button>
        </div>
      </form>
    </Modal>
  );
}
