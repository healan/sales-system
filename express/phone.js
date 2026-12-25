// Opens the app to phones on the same Wi-Fi: npm run phone
import { execFile } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs/promises';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import { dataDirectory, demoDirectory, fail, prepareData, readTable } from './jsonApi.js';

const buildDirectory = fileURLToPath(new URL('../react/build/', import.meta.url));
const PHONE_PORT = Number(process.env.PHONE_PORT) || 9997;
const DAY = 24 * 60 * 60 * 1000;

export const phoneOn = () => process.env.PHONE === 'on';

// The demo account is public, so it must never be reachable from other devices.
export async function requireOwnPassword() {
  const [users, demo] = await Promise.all([readTable('users'), fs.readFile(path.join(demoDirectory, 'users.json'), 'utf8').then(JSON.parse)]);
  const known = new Set(demo.map((user) => user.password_hash));
  if (users.some((user) => known.has(user.password_hash))) {
    throw fail(403, '아직 공개된 테스트 비밀번호를 쓰고 있어서 휴대폰에 열 수 없어요.\n먼저 npm run password 로 비밀번호를 바꿔 주세요.');
  }
}

// Only home and shop networks, never a public address.
const isPrivate = (address) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
export function wifiAddress(interfaces = os.networkInterfaces()) {
  const names = Object.keys(interfaces).filter((name) => /^(en|eth|wl)/.test(name)).sort();
  for (const name of names) {
    const found = interfaces[name].find((item) => item.family === 'IPv4' && !item.internal && isPrivate(item.address));
    if (found) return found.address;
  }
  throw fail(503, '와이파이 주소를 찾지 못했어요. 이 컴퓨터가 와이파이에 연결돼 있는지 확인해 주세요.');
}

// Self-signed, so phones warn once, but the password and records are encrypted on the way.
export async function certificate(address) {
  const folder = path.join(dataDirectory, 'phone');
  const files = { key: path.join(folder, 'key.pem'), cert: path.join(folder, 'cert.pem') };
  const read = async () => ({ key: await fs.readFile(files.key), cert: await fs.readFile(files.cert) });
  try {
    const saved = await read();
    const details = new X509Certificate(saved.cert);
    if (details.checkIP(address) && Date.parse(details.validTo) - Date.now() > 7 * DAY) return saved;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('인증서를 새로 만들어요.');
  }
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  await promisify(execFile)('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '365', '-subj', '/CN=sales-system',
    '-addext', `subjectAltName=IP:${address}`, '-addext', 'extendedKeyUsage=serverAuth', '-keyout', files.key, '-out', files.cert]);
  await fs.chmod(files.key, 0o600);
  return read();
}

// The built screens. They hold no shop data, so they load before the sign-in.
export function screens() {
  const router = express.Router();
  router.use((req, res, next) => { res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }); next(); });
  router.use(express.static(buildDirectory));
  router.get(/^\/(?!api\/)/, (req, res) => res.sendFile(path.join(buildDirectory, 'index.html')));
  return router;
}

export async function openToPhones(app, address = wifiAddress()) {
  await requireOwnPassword();
  await fs.access(path.join(buildDirectory, 'index.html'));
  const server = https.createServer(await certificate(address), app);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(PHONE_PORT, address, resolve); });
  console.log(`\n휴대폰 주소: https://${address}:${PHONE_PORT}\n같은 와이파이에 연결한 휴대폰의 브라우저에 입력하세요.\n`);
  return server;
}

// Run before the build, so a problem shows up right away.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await prepareData();
    await requireOwnPassword();
    wifiAddress();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
