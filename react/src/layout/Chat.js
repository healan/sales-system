import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { ChatBubbleOutlineRounded, CloseRounded, ErrorOutlineRounded } from '@mui/icons-material';
import { URL } from '../config.js';
import '../bento.css';

const EXAMPLES = ['이번 달에 이익이 가장 많이 난 상품은?', '지금 뭘 먼저 주문해야 해?', '지난달이랑 이번 달 매출 비교해 줘'];

// Lives outside the pages, so the conversation stays while moving between menus. It ends on sign-out.
export default function Chat() {
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState([]); // { question, answer, sources } or { question, error }
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const opener = useRef(null);
  const input = useRef(null);
  const log = useRef(null);

  const loadStatus = () => axios.get(`${URL}/api/chat/`).then(({ data }) => setStatus(data)).catch(() => {});
  useEffect(() => { loadStatus(); }, []);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [turns, open]);

  if (!status?.enabled) return null;

  const close = () => { setOpen(false); setTimeout(() => opener.current?.focus()); };
  const show = () => { setOpen(true); loadStatus(); };

  const ask = async (text) => {
    const question = text.trim();
    if (!question || busy || status.left <= 0) return;
    const history = turns.filter((turn) => turn.answer).slice(-2).map((turn) => ({ question: turn.question, answer: turn.answer }));
    const finish = (result) => setTurns((current) => [...current.slice(0, -1), { question, ...result }]);
    setBusy(true);
    setDraft('');
    setTurns((current) => [...current, { question }]);
    try {
      const { data } = await axios.post(`${URL}/api/chat/`, { question, history });
      finish({ answer: data.answer, sources: data.sources });
      setStatus((current) => ({ ...current, left: data.left }));
    } catch (error) {
      finish({ error: error.response?.data?.error || '서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.' });
      setDraft(question);
      await loadStatus();
    }
    setBusy(false);
    input.current?.focus();
  };

  const used = status.left <= 0;
  return (
    <div className="bento-app b-chat-root" lang="ko">
      {!open && <button type="button" ref={opener} className="b-btn primary b-chat-open" onClick={show}><ChatBubbleOutlineRounded fontSize="small" />물어보기</button>}
      {open && <section className="b-chat" role="dialog" aria-labelledby="chat-title" onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) close(); }}>
        <div className="b-row">
          <div><h2 id="chat-title">가게 기록에 물어보기</h2><p className="b-muted">오늘 {status.left}번 더 물어볼 수 있어요</p></div>
          <button type="button" className="b-btn round" onClick={close} aria-label="닫기"><CloseRounded fontSize="small" /></button>
        </div>
        <div className="b-chat-log" ref={log} aria-live="polite">
          {!turns.length && <div className="b-chat-start">
            <p>판매, 매출, 이익, 재고를 물어보세요.</p>
            {EXAMPLES.map((text) => <button type="button" key={text} className="b-chat-example" disabled={used} onClick={() => ask(text)}>{text}</button>)}
          </div>}
          {turns.map((turn, index) => <div className="b-chat-turn" key={index}>
            <p className="b-say-me">{turn.question}</p>
            {turn.answer && <div className="b-say-ai">
              <p>{turn.answer}</p>
              {turn.sources.length > 0 && <details>
                <summary>근거 숫자 보기</summary>
                {turn.sources.map((source) => <div key={source.title}>
                  <strong>{source.title}</strong>
                  <ul>{source.rows.map((row) => <li key={row.name}><span>{row.name}</span> {row.value}</li>)}</ul>
                  {source.more > 0 && <small>외 {source.more}개</small>}
                </div>)}
              </details>}
            </div>}
            {turn.error && <div className="b-alert"><ErrorOutlineRounded fontSize="small" /><span>{turn.error}</span></div>}
            {!turn.answer && !turn.error && <p className="b-muted">기록을 찾아보는 중이에요</p>}
          </div>)}
        </div>
        <form className="b-chat-form" onSubmit={(event) => { event.preventDefault(); ask(draft); }}>
          <label className="b-hidden" htmlFor="chat-question">질문</label>
          <input id="chat-question" ref={input} className="b-search" value={draft} maxLength={300} autoComplete="off" disabled={used} placeholder={used ? '내일 다시 물어볼 수 있어요' : '예: 토트백 언제 마지막으로 팔렸어?'} onChange={(event) => setDraft(event.target.value)} />
          <button type="submit" className="b-btn primary" disabled={busy || used || !draft.trim()}>보내기</button>
        </form>
        <p className="b-muted">AI가 틀릴 수 있어요. 중요한 숫자는 근거를 확인하세요.</p>
      </section>}
    </div>
  );
}
