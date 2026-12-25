import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-chat-test-'));
process.env.DATA_DIR = dir;

// A stand-in for the AI service, so tests cost nothing and send nothing out.
let replies = [];
let requests = [];
const keys = [];
const ai = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  requests.push(JSON.parse(body));
  keys.push(req.headers.authorization || req.headers['x-api-key']);
  const { status = 200, ...message } = replies.length > 1 ? replies.shift() : replies[0];
  res.writeHead(status, { 'Content-Type': 'application/json', 'x-should-retry': 'false' });
  res.end(JSON.stringify({ type: 'message', role: 'assistant', ...message }));
}).listen(0);
await once(ai, 'listening');
process.env.ANTHROPIC_BASE_URL = `http://localhost:${ai.address().port}`;
process.env.ANTHROPIC_API_KEY = 'test-key';
after(async () => { ai.closeAllConnections(); ai.close(); await fs.rm(dir, { recursive: true }); });

const { ask, chatStatus } = await import('../chat.js');
const { runTool } = await import('../chatTools.js');

const write = (table, rows) => fs.writeFile(path.join(dir, `${table}.json`), JSON.stringify(rows));
async function call(handler, body = {}) {
  const res = { code: 200, status(code) { this.code = code; return this; }, send(data) { this.body = data; return this; } };
  await handler({ body }, res);
  return res;
}
const says = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const uses = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'call_1', name, input }] });
const left = async () => (await call(chatStatus)).body.left;
const today = '2026-12-25';

beforeEach(async () => {
  process.env.AI_CHAT = 'on';
  requests = [];
  replies = [says('안녕하세요.')];
  await fs.rm(path.join(dir, 'chat_usage.json'), { force: true });
  await write('product', [{ prod_cd: 'BAG', prod_nm: '토트백', pur_price: 4000, sale_price: 10000 }, { prod_cd: 'MUG', prod_nm: '도자기 머그컵', pur_price: 1000, sale_price: 5000 }]);
  await write('inventory', [{ prod_cd: 'BAG', invt_cnt: 0 }, { prod_cd: 'MUG', invt_cnt: 20 }]);
  await write('sales_history', [
    { id: 1, prod_cd: 'BAG', sale_date: '2026-11-30', sale_cnt: 9, pur_price: 4000, sale_price: 10000 },
    { id: 2, prod_cd: 'BAG', sale_date: '2026-12-01', sale_cnt: 3, pur_price: 4000, sale_price: 10000 },
    { id: 3, prod_cd: 'MUG', sale_date: '2026-12-25', sale_cnt: 5, pur_price: 1000, sale_price: 5000 },
    { id: 4, prod_cd: 'MUG', sale_date: '2026-12-25', sale_cnt: 50, pur_price: 1000, sale_price: 5000, canceled_at: today },
    { id: 5, prod_cd: 'BAG', sale_date: '2026-12-25', sale_cnt: -1, pur_price: 4000, sale_price: 10000, return_of: 2, restocked: true },
  ]);
});

test('sales are totaled for the exact days, without canceled sales and returns', async () => {
  const { data } = await runTool('sales_report', { from: '2026-12-01', to: '2026-12-25', group_by: 'product', sort_by: 'profit' }, today);
  assert.deepEqual(data.total, { sold: 7, revenue: 45000, profit: 32000 });
  assert.deepEqual(data.rows, [{ name: '도자기 머그컵', sold: 5, revenue: 25000, profit: 20000 }, { name: '토트백', sold: 2, revenue: 20000, profit: 12000 }]);
  assert.equal(data.first_record, '2026-11-30');
  const months = await runTool('sales_report', { from: '2026-11-01', to: '2026-12-31', group_by: 'month', product: '토트백' }, today);
  assert.deepEqual(months.data.rows.map((row) => [row.name, row.sold]), [['2026-11', 9], ['2026-12', 2]]);
});

test('stock lists the product that runs out first and finds names without spaces', async () => {
  const { data } = await runTool('stock_report', {}, today);
  assert.deepEqual(data.rows.map((row) => [row.name, row.stock, row.days_left]), [['토트백', 0, 0], ['도자기 머그컵', 20, 104]]);
  assert.equal((await runTool('stock_report', { product: '도자기머그컵' }, today)).data.rows[0].last_sold, today);
});

test('bad tool input gives an explanation instead of numbers', async () => {
  for (const input of [{ from: '2026-02-31', to: today, group_by: 'day' }, { from: today, to: '2026-12-01', group_by: 'day' }, { from: today, to: today, group_by: 'week' }, {}]) assert.ok((await runTool('sales_report', input, today)).error);
  assert.deepEqual((await runTool('stock_report', { product: '우산' }, today)).product_names, ['토트백', '도자기 머그컵']);
  assert.ok((await runTool('stock_report', { product: 3 }, today)).error);
  assert.ok((await runTool('delete_product', {}, today)).error);
});

test('an answer uses the records and shows where the numbers came from', async () => {
  replies = [uses('sales_report', { from: '2026-12-01', to: today, group_by: 'product' }), says('머그컵이에요.')];
  const { code, body } = await call(ask, { question: '제일 많이 남은 상품은?' });
  assert.equal(code, 200);
  assert.equal(body.answer, '머그컵이에요.');
  assert.equal(body.left, 4);
  assert.equal(body.sources[0].title, '2026.12.1~2026.12.25 판매');
  assert.equal(body.sources[0].rows[0].value, '7개, 매출 45,000원, 이익 32,000원');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].model, 'claude-haiku-5-5');
  assert.deepEqual(requests[1].messages[1].content[0], { type: 'thinking', thinking: '', signature: 'sig' });
  assert.equal(JSON.parse(requests[1].messages[2].content[0].content).total.revenue, 45000);
});

test('only five questions a day are sent, also when they arrive together', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, () => call(ask, { question: '안녕' })));
  assert.equal(results.filter((res) => res.code === 200).length, 5);
  assert.equal(results.filter((res) => res.code === 429).length, 3);
  assert.equal(requests.length, 5);
  assert.equal(await left(), 0);
  await write('chat_usage', [{ date: '2026-01-01', count: 5 }]);
  assert.equal(await left(), 5);
});

test('a question the AI never received is given back', async () => {
  replies = [{ status: 401, type: 'error', error: { type: 'authentication_error', message: 'no' } }];
  const res = await call(ask, { question: '안녕' });
  assert.equal(res.code, 503); // 401 would sign the shop out
  assert.match(res.body.error, /연결되지 않았어요/);
  assert.equal(await left(), 5);
  replies = [{ status: 402, type: 'error', error: { type: 'billing_error', message: 'no' } }];
  assert.match((await call(ask, { question: '안녕' })).body.error, /크레딧이 없어서/);
  replies = [{ status: 400, type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }];
  assert.match((await call(ask, { question: '안녕' })).body.error, /크레딧이 없어서/);
  assert.equal(await left(), 5);
});

test('signing in or adding credits later works without a restart', async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'old-key';
  replies = [{ status: 401, type: 'error', error: { type: 'authentication_error', message: 'no' } }];
  assert.equal((await call(ask, { question: '안녕' })).code, 503);
  process.env.ANTHROPIC_API_KEY = 'new-key';
  replies = [says('안녕하세요.')];
  assert.equal((await call(ask, { question: '안녕' })).code, 200);
  assert.match(keys.at(-1), /new-key/);
  process.env.ANTHROPIC_API_KEY = key;
});

test('a refusal or a cut-off answer is explained and counted', async () => {
  replies = [{ stop_reason: 'refusal', content: [] }];
  assert.equal((await call(ask, { question: '안녕' })).code, 422);
  replies = [{ stop_reason: 'max_tokens', content: [{ type: 'text', text: '토트' }] }];
  assert.equal((await call(ask, { question: '안녕' })).code, 502);
  assert.equal(await left(), 3);
});

test('one question makes at most four AI requests', async () => {
  replies = [uses('stock_report', {})];
  assert.equal((await call(ask, { question: '안녕' })).code, 502);
  assert.equal(requests.length, 4);
  assert.deepEqual(requests.map((request) => request.tool_choice.type), ['auto', 'auto', 'auto', 'none']);
});

test('only the last two questions are sent along', async () => {
  const history = [1, 2, 3].map((value) => ({ question: `질문${value}`, answer: `답${value}` }));
  await call(ask, { question: '그건 왜?', history: [...history, { question: 4 }, null] });
  assert.deepEqual(requests[0].messages.map((message) => message.content), ['질문2', '답2', '질문3', '답3', '그건 왜?']);
});

test('empty or long questions and a turned-off chat send nothing', async () => {
  assert.equal((await call(ask, { question: ' ' })).code, 400);
  assert.equal((await call(ask, { question: '가'.repeat(301) })).code, 400);
  delete process.env.AI_CHAT;
  assert.equal((await call(ask, { question: '안녕' })).code, 503);
  assert.equal((await call(chatStatus)).body.enabled, false);
  assert.equal(requests.length, 0);
});
