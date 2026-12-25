import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Real server on a free port, with a temporary data folder.
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-auth-test-'));
process.env.DATA_DIR = dir;
process.env.port = '0';
const { hashPassword } = await import('../auth.js');
const write = (table, rows) => fs.writeFile(path.join(dir, `${table}.json`), JSON.stringify(rows));
await write('users', [{ username: 'owner', salt: 's', password_hash: hashPassword('first-pass', 's') }]);
for (const table of ['product', 'quantity', 'inventory', 'sales_history']) await write(table, []);
const { server } = await import('../server.js');
if (!server.listening) await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => { server.closeAllConnections(); server.close(); await fs.rm(dir, { recursive: true }); });

const send = (method, url, { body, cookie, origin } = {}) => fetch(base + url, {
  method,
  headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }), ...(origin && { Origin: origin }) },
  body: body && JSON.stringify(body),
});
const signIn = (password, username = 'owner') => send('POST', '/api/login/', { body: { username, password } });
const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
const products = (cookie) => send('GET', '/api/srchProduct/', { cookie });

test('every data route refuses requests without a sign-in', async () => {
  const source = await fs.readFile(fileURLToPath(new URL('../server.js', import.meta.url)), 'utf8');
  const routes = [...source.matchAll(/app\.(get|post|put|delete)\('([^']+)'/g)]
    .map(([, method, url]) => [method.toUpperCase(), url.replace(/:\w+/, '2026-01')])
    .filter(([, url]) => !['/api/login/', '/api/logout/', '/api/session/'].includes(url));
  assert.ok(routes.length >= 12);
  for (const [method, url] of routes) assert.equal((await send(method, url, { body: method === 'GET' ? undefined : {} })).status, 401, `${method} ${url}`);
  assert.equal((await products('sales_session=made-up')).status, 401);
});

test('signing in opens the data and signing out closes it', async () => {
  const res = await signIn('first-pass');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie'), /HttpOnly.*SameSite=Strict/);
  const cookie = cookieOf(res);
  assert.equal((await products(cookie)).status, 200);
  assert.equal((await (await send('GET', '/api/session/', { cookie })).json()).username, 'owner');

  await send('POST', '/api/logout/', { cookie });
  assert.equal((await products(cookie)).status, 401);
  assert.equal((await (await send('GET', '/api/session/', { cookie })).json()).username, null);
});

test('a session ends after 12 hours without use', async (t) => {
  const cookie = cookieOf(await signIn('first-pass'));
  const start = Date.now();
  const hour = 60 * 60 * 1000;
  let now = start + 11 * hour;
  t.mock.method(Date, 'now', () => now);
  assert.equal((await products(cookie)).status, 200);
  now = start + 22 * hour; // used 11 hours ago
  assert.equal((await products(cookie)).status, 200);
  now = start + 35 * hour;
  assert.equal((await products(cookie)).status, 401);
});

test('other websites are not allowed to read responses', async () => {
  const res = await send('GET', '/api/session/', { origin: 'http://evil.example' });
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:9999');
});

test('changing the password ends open sessions', async () => {
  const cookie = cookieOf(await signIn('first-pass'));
  const change = (input) => spawnSync(process.execPath, [fileURLToPath(new URL('../set-password.js', import.meta.url))], { input, env: { ...process.env, DATA_DIR: dir } });
  assert.equal(change('short\nshort\n').status, 1);
  assert.equal(change('second-pass\nsecond-pasS\n').status, 1);
  assert.equal(change('second-pass\n').status, 1);
  assert.equal((await products(cookie)).status, 200);

  assert.equal(change('second-pass\nsecond-pass\n').status, 0);
  assert.equal((await products(cookie)).status, 401);
  assert.equal((await signIn('first-pass')).status, 401);
  assert.equal((await signIn('second-pass')).status, 200);
});

test('only this computer can connect', () => {
  assert.equal(server.address().address, '127.0.0.1');
});

test('a broken request does not reveal file paths', async () => {
  for (const [method, url, body] of [['POST', '/api/login/', '{bad'], ['GET', '/api/%E0', undefined]]) {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body });
    assert.ok(res.status >= 400 && res.status < 500, `${url} ${res.status}`);
    assert.doesNotMatch(await res.text(), /node_modules|\.js/);
    assert.equal(res.headers.get('x-powered-by'), null);
  }
});

test('repeated wrong passwords are blocked for a minute', async (t) => {
  for (let attempt = 0; attempt < 5; attempt += 1) assert.equal((await signIn('wrong', attempt % 2 ? 'owner' : 'nobody')).status, 401);
  assert.equal((await signIn('second-pass')).status, 429);
  const later = Date.now() + 61 * 1000;
  t.mock.method(Date, 'now', () => later);
  assert.equal((await signIn('second-pass')).status, 200);
});

test('wrong passwords sent all at once are limited too', async (t) => {
  const later = Date.now() + 200 * 1000;
  t.mock.method(Date, 'now', () => later);
  const statuses = (await Promise.all(Array.from({ length: 30 }, () => signIn('wrong')))).map((res) => res.status);
  assert.equal(statuses.filter((status) => status === 401).length, 5);
  assert.equal(statuses.filter((status) => status === 429).length, 25);
});
