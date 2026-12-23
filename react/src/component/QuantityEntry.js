import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { CheckRounded, ErrorOutlineRounded, RefreshRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import { matchesProduct, number, won } from '../format.js';
import Shell from '../layout/Shell.js';
import Stepper from './Stepper.js';
import { StockBadge } from './badges.js';

const MAX_QUANTITY = 999999;

// Shared by sales entry and incoming stock: type a quantity per product, review the list, save it all.
export default function QuantityEntry({ title, subtitle, headerLink, loadPath, savePath, saveField, priceField, limitToStock, quantityLabel, cartTitle, cartEmpty, saveLabel, renderTotal, savedMessage, savedLink, sortRows }) {
  const [rows, setRows] = useState(null);
  const [drafts, setDrafts] = useState({}); // product code -> entered quantity
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const response = await axios.get(`${URL}/api/${loadPath}/`);
      const loaded = response.data.rows || [];
      setRows(sortRows ? [...loaded].sort(sortRows) : loaded);
      return true;
    } catch (requestError) {
      return false;
    } finally {
      setLoading(false);
    }
  }, [loadPath, sortRows]);

  const refresh = useCallback(async () => {
    setError('');
    setNotice('');
    if (!(await loadRows())) setError('상품을 불러오지 못했어요. 서버가 켜져 있는지 확인하고 새로고침해 주세요.');
  }, [loadRows]);

  useEffect(() => { refresh(); }, [refresh]);

  const setQuantity = (code, value) => {
    setNotice('');
    setDrafts((current) => ({ ...current, [code]: value }));
  };

  const pending = (rows || [])
    .map((row) => ({ code: row.prod_cd, name: row.prod_nm, count: Number(drafts[row.prod_cd]) || 0, price: Number(row[priceField]) || 0, stock: Number(row.invt_cnt) || 0 }))
    .filter((item) => item.count > 0);
  const units = pending.reduce((sum, item) => sum + item.count, 0);
  const amount = pending.reduce((sum, item) => sum + item.count * item.price, 0);
  const overStock = limitToStock ? pending.filter((item) => item.count > item.stock) : [];
  const shown = (rows || []).filter((row) => matchesProduct(row, query));

  const save = async () => {
    if (saving || !pending.length || overStock.length) return;
    setSaving(true);
    setError('');
    setNotice('');
    let saved = 0;
    try {
      for (const item of pending) {
        await axios.put(`${URL}/api/${savePath}/`, { id: item.code, field: saveField, value: item.count });
        saved += 1;
        setDrafts((current) => {
          const next = { ...current };
          delete next[item.code];
          return next;
        });
      }
      setNotice(savedMessage(units, amount));
    } catch (requestError) {
      const reason = requestError.response?.data?.error || '서버에 연결하지 못했어요. 연결을 확인하고 다시 저장해 주세요.';
      setError(saved ? `상품 ${saved}개는 저장했고, 나머지는 저장하지 못했어요. ${reason}` : reason);
    }
    await loadRows();
    setSaving(false);
    window.scrollTo({ top: 0 }); // the result message is at the top
  };

  let emptyText = '불러오는 중이에요';
  if (!loading && !rows) emptyText = '불러오지 못했어요';
  else if (rows?.length) emptyText = `‘${query.trim()}’에 맞는 상품이 없어요.`;
  else if (rows) emptyText = <span>등록된 상품이 없어요. <Link to="/product">상품을 먼저 추가해 주세요.</Link></span>;

  return (
    <Shell>
      <header className="b-head">
        <div><h1>{title}</h1><p className="b-muted">{subtitle}</p></div>
        <div className="b-actions">
          {headerLink}
          <button type="button" className="b-btn round" onClick={refresh} disabled={loading || saving} aria-label="새로고침" title="새로고침"><RefreshRounded fontSize="small" /></button>
        </div>
      </header>

      {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>}
      {notice && <div className="b-alert ok" role="status"><CheckRounded fontSize="small" /><span>{notice}</span>{savedLink}</div>}

      <div className="b-grid">
        <section className="b-card white w7">
          <div className="b-row"><h2>상품</h2><input className="b-search" type="search" placeholder="상품 검색" aria-label="상품 검색" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
          {shown.length ? <ul className="b-products">
            {shown.map((row, index) => {
              const code = row.prod_cd;
              const stock = Number(row.invt_cnt) || 0;
              const over = limitToStock && (Number(drafts[code]) || 0) > stock;
              return <li key={code}>
                <div className="b-product">
                  <span>{row.prod_nm}</span>
                  <span className="b-row"><span className="b-muted">{won(row[priceField])}</span><StockBadge count={stock} /></span>
                </div>
                {!limitToStock || stock > 0 || drafts[code] > 0
                  ? <Stepper label={`${row.prod_nm} ${quantityLabel}`} value={drafts[code] ?? ''} max={limitToStock ? stock : MAX_QUANTITY} invalid={over} describedBy={over ? `over-${index}` : undefined} onChange={(value) => setQuantity(code, value)} />
                  : <Link className="b-btn" to="/inventory">입고 등록</Link>}
                {over && <p className="b-field-error" id={`over-${index}`}>재고가 {number(stock)}개예요. {number(stock)}개 이하로 입력해 주세요.</p>}
              </li>;
            })}
          </ul> : <p className="b-empty">{emptyText}</p>}
        </section>

        <section className="b-card ink w5 b-cart" aria-label={cartTitle}>
          <h2>{cartTitle}</h2>
          {pending.length ? <ul className="b-cart-list">
            {pending.map((item) => <li key={item.code} className="b-row"><span>{item.name} <span className="b-muted">{number(item.count)}개</span></span><span className="b-num">{won(item.count * item.price)}</span></li>)}
          </ul> : <p className="b-cart-list b-muted">{cartEmpty}</p>}
          <div className="b-cart-total">
            <div aria-live="polite">{renderTotal(units, amount)}</div>
            <button type="button" className="b-btn mint" onClick={save} disabled={saving || loading || !pending.length || overStock.length > 0}>{saving ? '저장하는 중' : saveLabel}</button>
          </div>
          {overStock.length > 0 && <p className="b-cart-note">재고보다 많이 입력한 상품이 있어요: {overStock.map((item) => item.name).join(', ')}</p>}
        </section>
      </div>
    </Shell>
  );
}
