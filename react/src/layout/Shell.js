import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { ErrorOutlineRounded } from '@mui/icons-material';
import { signOut } from '../api.js';
import '../bento.css';

const MENU = [
  ['/home', '대시보드'],
  ['/sales', '판매 입력'],
  ['/sales/history', '판매 내역'],
  ['/profit', '매출·이익'],
  ['/expense', '지출'],
  ['/product', '상품'],
  ['/inventory', '재고'],
];

export default function Shell({ children }) {
  const side = useRef(null);
  const navigate = useNavigate();
  const [error, setError] = useState('');

  const logout = async () => {
    setError('');
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch (requestError) {
      setError('로그아웃하지 못했어요. 서버가 켜져 있는지 확인하고 다시 눌러 주세요.');
      window.scrollTo({ top: 0 });
    }
  };

  // On phones the menu scrolls sideways: bring the current page's item into view.
  useEffect(() => {
    const menu = side.current;
    const current = menu.querySelector('[aria-current]');
    if (current) menu.scrollLeft += current.getBoundingClientRect().left - menu.getBoundingClientRect().left - (menu.clientWidth - current.offsetWidth) / 2;
  }, []);

  return (
    <div className="bento-app" lang="ko">
      <div className="b-shell">
        <aside className="b-side" ref={side}>
          <strong>NetTill</strong>
          <nav aria-label="주 메뉴">
            {MENU.map(([path, label]) => <NavLink key={path} to={path} end={path === '/sales'}>{label}</NavLink>)}
          </nav>
          <button type="button" className="b-logout" onClick={logout}>로그아웃</button>
        </aside>
        <main className="b-page">
          {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>}
          {children}
        </main>
      </div>
    </div>
  );
}
