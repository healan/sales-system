import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ErrorOutlineRounded } from '@mui/icons-material';
import { getUsername, signIn } from '../api.js';
import '../bento.css';

export default function Login() {
  const navigate = useNavigate();
  const { state } = useLocation(); // set when a screen sent the user here to sign in
  const target = state?.from || '/home';
  const [error, setError] = useState(state?.expired ? '로그인이 풀렸어요. 다시 로그인해 주세요.' : '');
  const [loading, setLoading] = useState(false);

  // Already signed in: skip this screen.
  useEffect(() => {
    getUsername().then((username) => { if (username) navigate(target, { replace: true }); }).catch(() => {});
  }, [navigate, target]);

  const submit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setLoading(true);
    try {
      await signIn(form.get('id'), form.get('password'));
      navigate(target, { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.error || '서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.');
      setLoading(false);
    }
  };

  return (
    <main className="bento-app b-login">
      <div className="b-login-card">
        <section className="b-login-side">
          <div><h1>NetTill</h1><p>오늘 판 것, 남은 재고, 번 돈을 한눈에 봐요.</p></div>
          <svg viewBox="0 0 240 120" aria-hidden="true">
            <rect x="0" y="66" width="72" height="54" rx="12" /><rect x="84" y="36" width="72" height="84" rx="12" /><rect x="168" y="0" width="72" height="120" rx="12" />
          </svg>
        </section>
        <section className="b-login-main">
          <h2>로그인</h2>
          <form className="b-form" onSubmit={submit}>
            <label className="b-field">아이디<input name="id" autoComplete="username" autoCapitalize="none" required autoFocus /></label>
            <label className="b-field">비밀번호<input name="password" type="password" autoComplete="current-password" required /></label>
            {error && <div className="b-alert" role="alert"><ErrorOutlineRounded fontSize="small" /><span>{error}</span></div>}
            <button type="submit" className="b-btn primary" disabled={loading}>{loading ? '확인하는 중' : '로그인'}</button>
          </form>
        </section>
      </div>
    </main>
  );
}
