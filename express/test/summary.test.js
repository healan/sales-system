import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';

// A stand-in for the AI service, so tests cost nothing and send nothing out.
let reply;
let requests = [];
const ai = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  requests.push(JSON.parse(body));
  res.writeHead(reply.status || 200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: reply.text }], ...reply.message }));
}).listen(0);
await once(ai, 'listening');
process.env.ANTHROPIC_BASE_URL = `http://localhost:${ai.address().port}`;
process.env.ANTHROPIC_API_KEY = 'test-key';
after(() => { ai.closeAllConnections(); ai.close(); });

const { buildFacts, buildTodos, plainText } = await import('../summary.js');
const { cachedText, usable, writeText } = await import('../summaryAi.js');

const today = '2026-12-25'; // a Friday, so the week starts on the 21st
const products = [
  { prod_cd: 'BAG', prod_nm: '토트백', pur_price: 5500, sale_price: 10000 },
  { prod_cd: 'MUG', prod_nm: '머그컵', pur_price: 4500, sale_price: 8000 },
];
let id = 0;
const sale = (code, date, count, more) => ({ id: ++id, prod_cd: code, sale_date: date, sale_cnt: count, pur_price: 1000, sale_price: 10000, ...more });
const facts = (history, bag = 50, mug = 50, day = today) => buildFacts({ products, history, inventory: [{ prod_cd: 'BAG', invt_cnt: bag }, { prod_cd: 'MUG', invt_cnt: mug }] }, day);

beforeEach(() => { process.env.AI_SUMMARY = 'on'; requests = []; reply = { text: '토트백이 품절이에요. 먼저 채우세요.' }; });

test('the best seller that is sold out is named first', () => {
  const result = facts([sale('BAG', '2026-12-22', 11), sale('MUG', '2026-12-23', 4)], 0);
  assert.equal(plainText(result), '이번 주는 토트백이 가장 많이 팔렸는데 품절이에요. 먼저 채우세요.');
  assert.deepEqual(buildTodos(result), [{ type: 'refill', title: '토트백 채우기', detail: '품절이에요. 최근 7일 동안 11개 팔렸어요.' }]);
});

test('the week starts on Monday and is compared with the same days of last week', () => {
  const result = facts([sale('MUG', '2026-12-21', 1), sale('BAG', '2026-12-20', 9), sale('BAG', '2026-12-18', 2), sale('BAG', '2026-12-14', 3), sale('BAG', '2026-12-13', 7)]);
  assert.equal(result.weekStart, '2026-12-21');
  assert.equal(result.best.name, '머그컵');
  assert.equal(result.weekSales, 10000);
  assert.equal(result.lastWeekSales, 50000); // the 19th and 20th are left out
  assert.equal(facts([], 50, 50, '2026-12-27').weekStart, '2026-12-21');
  assert.equal(facts([], 50, 50, '2026-12-28').weekStart, '2026-12-28');
});

test('canceled sales and returns are not counted as sold', () => {
  const result = facts([sale('BAG', '2026-12-22', 11, { canceled_at: today }), sale('MUG', '2026-12-22', 5), sale('MUG', '2026-12-23', -2, { return_of: 1, restocked: true })]);
  assert.equal(result.best.name, '머그컵');
  assert.equal(result.best.count, 3);
  assert.equal(result.weekSales, 30000);
});

test('stock that runs out within a week is listed by the selling pace', () => {
  const result = facts([sale('MUG', '2026-11-28', 28), sale('BAG', '2026-12-24', 56)], 12, 50);
  assert.equal(result.paceDays, 28);
  assert.deepEqual(buildTodos(result).map((todo) => todo.detail), ['12개 남았어요. 지금 속도면 약 6일 뒤 떨어져요.']);
  assert.match(plainText(result), /토트백이 가장 많이 팔렸고 12개 남았어요/);
});

test('a week without sales still says what to do', () => {
  const result = facts([sale('BAG', '2026-11-11', 3)], 0);
  assert.equal(plainText(result), '이번 주에는 아직 판매 기록이 없어요. 품절된 토트백부터 채우세요.');
  assert.deepEqual(buildTodos(result).map((todo) => todo.type), ['refill', 'record']);
  assert.equal(plainText(buildFacts({ products: [], inventory: [], history: [] }, today)), '아직 등록된 상품이 없어요. 상품부터 추가해 주세요.');
});

test('a deleted best seller is not suggested for refilling', () => {
  const result = facts([sale('OLD', '2026-12-22', 9, { prod_nm: '옛 상품' })]);
  assert.equal(result.best.stock, null);
  assert.equal(plainText(result), '이번 주는 옛 상품이 가장 많이 팔렸어요.');
});

test('the AI text is used once and kept until the numbers change', async () => {
  const first = facts([sale('BAG', '2026-12-22', 11)], 0);
  assert.equal(cachedText(first), null);
  const both = await Promise.all([writeText(first, buildTodos(first)), writeText(first, buildTodos(first))]);
  assert.deepEqual(both, [reply.text, reply.text]);
  assert.equal(cachedText(first), reply.text);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, 'claude-opus-5-6');
  assert.doesNotMatch(requests[0].messages[0].content, /5500|pur_price|margin/);

  const next = facts([sale('BAG', '2026-12-22', 12)], 0);
  assert.equal(cachedText(next), null);
  await writeText(next, buildTodos(next));
  assert.equal(requests.length, 2);
});

test('AI text with a made-up number is dropped and not asked for again right away', async () => {
  reply = { text: '토트백이 99개 팔렸어요.' };
  const result = facts([sale('BAG', '2026-12-22', 13)], 0);
  assert.equal(await writeText(result, buildTodos(result)), null);
  assert.equal(await writeText(result, buildTodos(result)), null);
  assert.equal(cachedText(result), null);
  assert.equal(requests.length, 1);
  assert.equal(usable('매출은 1,200원이에요.', '{"week_sales":1200}'), true);
});

test('a refusal, a cut-off reply or a rejected key falls back to the plain text', async () => {
  let count = 20;
  for (const bad of [{ message: { stop_reason: 'refusal', content: [] } }, { text: '토트백이', message: { stop_reason: 'max_tokens' } }, { status: 401, message: { type: 'error', error: { type: 'authentication_error', message: 'no' } } }]) {
    reply = { text: '', ...bad };
    const result = facts([sale('BAG', '2026-12-22', count++)], 0);
    assert.equal(await writeText(result, buildTodos(result)), null);
  }
});

test('nothing is kept or shown from the AI when it is turned off', async () => {
  const result = facts([sale('BAG', '2026-12-22', 40)], 0);
  await writeText(result, buildTodos(result));
  delete process.env.AI_SUMMARY;
  assert.equal(cachedText(result), null);
});
