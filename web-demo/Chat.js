// Replaces react/src/layout/Chat.js in the web demo: a few ready-made questions, answered from the example data without AI.
import React, { useEffect, useRef, useState } from 'react';
import { ChatBubbleOutlineRounded, CloseRounded } from '@mui/icons-material';
import { addMonths, number, won } from '../format.js';
import { monthResult } from '../demo/expenses.js';
import { localDate, nameFinder, readTable, saleAmounts } from '../demo/jsonApi.js';
import { buildFacts } from '../demo/summary.js';
import '../bento.css';

const SOURCE_ROWS = 5;
const readShop = async () => {
  const [products, inventory, history] = await Promise.all([readTable('product'), readTable('inventory'), readTable('sales_history')]);
  return { products, inventory, history };
};

async function bestProfit() {
  const { products, history } = await readShop();
  const month = localDate().slice(0, 7);
  const findName = nameFinder(products);
  const byProduct = new Map();
  history.filter((row) => !row.canceled_at && row.sale_date.startsWith(month)).forEach((row) => {
    const item = byProduct.get(row.prod_cd) || { name: findName(row), count: 0, profit: 0 };
    byProduct.set(row.prod_cd, { ...item, count: item.count + row.sale_cnt, profit: item.profit + saleAmounts(row).margin });
  });
  const ranked = [...byProduct.values()].sort((a, b) => b.profit - a.profit);
  if (!ranked.length || ranked[0].profit <= 0) return { answer: '이번 달에는 아직 이익이 난 상품이 없어요.', rows: [] };
  const [best, second] = ranked;
  const lead = `이번 달 이익 1위는 ${best.name}, ${won(best.profit)}이에요. 모두 ${number(best.count)}개 팔렸어요.`;
  return {
    answer: second?.profit > 0 ? `${lead} 2위는 ${second.name}, ${won(second.profit)}이에요.` : lead,
    title: '이번 달 상품별 이익',
    rows: ranked.slice(0, SOURCE_ROWS).map((item) => ({ name: item.name, value: won(item.profit) })),
  };
}

async function orderFirst() {
  const { refill, paceDays } = buildFacts(await readShop(), localDate());
  if (!refill.length) return { answer: '지금은 급하게 주문할 상품이 없어요.', rows: [] };
  const [first, second] = refill;
  const lead = first.stock <= 0
    ? `${first.name}부터 주문하세요. 품절이고, 최근 ${paceDays}일 동안 ${number(first.recent)}개 팔렸어요.`
    : `${first.name}부터 주문하세요. ${number(first.stock)}개 남았고, 최근 ${paceDays}일 동안 ${number(first.recent)}개 팔렸어요.`;
  return {
    answer: second ? `${lead} 그다음은 ${second.name}, 재고 ${number(second.stock)}개예요.` : lead,
    title: '채워야 할 재고',
    rows: refill.slice(0, SOURCE_ROWS).map((item) => ({ name: item.name, value: `재고 ${number(item.stock)}개, 최근 판매 ${number(item.recent)}개` })),
  };
}

async function compareMonths() {
  const month = localDate().slice(0, 7);
  const [now, before] = await Promise.all([monthResult(month), monthResult(addMonths(month, -1))]);
  const gap = now.sales - before.sales;
  let answer = `이번 달 매출은 지금까지 ${won(now.sales)}, 지난달은 ${won(before.sales)}이에요.`;
  if (gap > 0) answer += ` 지난달보다 ${won(gap)} 많아요.`;
  else if (gap < 0) answer += ` 지난달보다 ${won(-gap)} 적어요.`;
  return {
    answer,
    title: '지난달과 이번 달',
    rows: [
      { name: '이번 달 매출', value: won(now.sales) }, { name: '지난달 매출', value: won(before.sales) },
      { name: '이번 달 총이익', value: won(now.margin) }, { name: '지난달 총이익', value: won(before.margin) },
    ],
  };
}

async function moneyLeft() {
  const { sales, margin, total, net } = await monthResult(localDate().slice(0, 7));
  return {
    answer: net < 0
      ? `이번 달은 ${won(-net)} 모자라요. 총이익 ${won(margin)}보다 지출 ${won(total)}이 더 많아요.`
      : `이번 달에 실제로 남은 돈은 ${won(net)}이에요. 총이익 ${won(margin)}에서 지출 ${won(total)}을 뺀 금액이에요.`,
    title: '이번 달 계산',
    rows: [{ name: '매출', value: won(sales) }, { name: '총이익', value: won(margin) }, { name: '지출', value: won(total) }],
  };
}

const QUESTIONS = [
  { text: '이번 달에 이익이 가장 많이 난 상품은?', answer: bestProfit },
  { text: '지금 뭘 먼저 주문해야 해?', answer: orderFirst },
  { text: '지난달이랑 이번 달 매출 비교해 줘', answer: compareMonths },
  { text: '지출 빼고 실제로 얼마 남았어?', answer: moneyLeft },
];

export default function Chat() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState([]);
  const opener = useRef(null);
  const closer = useRef(null);
  const latest = useRef(null);

  useEffect(() => { if (open) closer.current?.focus(); }, [open]);
  useEffect(() => { latest.current?.scrollIntoView({ block: 'nearest' }); }, [turns, open]);

  const close = () => { setOpen(false); setTimeout(() => opener.current?.focus()); };
  // Calculated on every click, so an answer follows what the visitor changed.
  const ask = async (question) => {
    const result = await question.answer();
    setTurns((current) => [...current, { question: question.text, ...result }]);
  };

  return (
    <div className="bento-app b-chat-root" lang="ko">
      {!open && <button type="button" ref={opener} className="b-btn primary b-chat-open" onClick={() => setOpen(true)}><ChatBubbleOutlineRounded fontSize="small" />물어보기</button>}
      {open && <section className="b-chat" role="dialog" aria-labelledby="chat-title" onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
        <div className="b-row">
          <div><h2 id="chat-title">가게 기록에 물어보기</h2><p className="b-muted">AI 없이 미리 준비한 예시 답변이에요</p></div>
          <button type="button" ref={closer} className="b-btn round" onClick={close} aria-label="닫기"><CloseRounded fontSize="small" /></button>
        </div>
        <div className="b-chat-log" aria-live="polite">
          {!turns.length && <p>아래 질문을 눌러 보세요. 답의 숫자는 이 체험 사이트의 기록으로 바로 계산해요.</p>}
          {turns.map((turn, index) => <div className="b-chat-turn" key={index} ref={index === turns.length - 1 ? latest : undefined}>
            <p className="b-say-me">{turn.question}</p>
            <div className="b-say-ai">
              <p>{turn.answer}</p>
              {turn.rows.length > 0 && <details>
                <summary>근거 숫자 보기</summary>
                <div>
                  <strong>{turn.title}</strong>
                  <ul>{turn.rows.map((row) => <li key={row.name}><span>{row.name}</span> {row.value}</li>)}</ul>
                </div>
              </details>}
            </div>
          </div>)}
        </div>
        <div className="b-chat-start" role="group" aria-label="준비한 질문">
          {QUESTIONS.map((question) => <button type="button" key={question.text} className="b-chat-example" onClick={() => ask(question)}>{question.text}</button>)}
        </div>
        <p className="b-muted">실제 앱의 챗봇은 AI를 연결해서 질문을 직접 적을 수 있어요.</p>
      </section>}
    </div>
  );
}
