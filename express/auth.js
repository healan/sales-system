import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readTable, sendError } from './jsonApi.js';

const COOKIE = 'sales_session';
const IDLE_LIMIT = 12 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const FAILURE_WINDOW = 60 * 1000;

// Kept in memory: restarting the server signs everyone out.
const sessions = new Map(); // token hash -> { username, passwordHash, expires }
const failures = new Map(); // client address -> { count, until }

export const hashPassword = (password, salt) => scryptSync(password, salt, 64).toString('hex');
const tokenKey = (token) => createHash('sha256').update(token).digest('hex');
const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' });

function readToken(req) {
  const pair = String(req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  return pair ? pair.slice(COOKIE.length + 1) : '';
}

function dropExpired(map, field) {
  const now = Date.now();
  for (const [key, entry] of map) if (entry[field] <= now) map.delete(key);
}

async function currentUser(req) {
  const token = readToken(req);
  if (!token) return null;
  const key = tokenKey(token);
  const session = sessions.get(key);
  if (!session) return null;
  // Changing the password or removing the user ends the session.
  const user = (await readTable('users')).find((row) => row.username === session.username);
  if (session.expires <= Date.now() || user?.password_hash !== session.passwordHash) {
    sessions.delete(key);
    return null;
  }
  session.expires = Date.now() + IDLE_LIMIT;
  return user.username;
}

export async function login(req, res) {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!username || !password) return res.status(400).send({ error: '아이디와 비밀번호를 입력해 주세요.' });

    dropExpired(failures, 'until');
    const failed = failures.get(req.ip);
    if (failed?.count >= MAX_FAILURES) return res.status(429).send({ error: '로그인을 여러 번 실패했어요. 1분 뒤에 다시 시도해 주세요.' });

    // Counted before checking, so many tries sent at once cannot pass the limit. A correct password clears it.
    failures.set(req.ip, { count: (failed?.count || 0) + 1, until: Date.now() + FAILURE_WINDOW });

    const user = (await readTable('users')).find((row) => row.username === username);
    // Hash even for unknown names, so the response time does not reveal which names exist.
    const supplied = Buffer.from(hashPassword(password, user?.salt || 'unknown'), 'hex');
    const stored = Buffer.from(user?.password_hash || '', 'hex');
    if (stored.length !== supplied.length || !timingSafeEqual(supplied, stored)) {
      return res.status(401).send({ error: '아이디나 비밀번호가 맞지 않아요.' });
    }

    failures.delete(req.ip);
    dropExpired(sessions, 'expires');
    sessions.delete(tokenKey(readToken(req)));
    const token = randomBytes(32).toString('hex');
    sessions.set(tokenKey(token), { username, passwordHash: user.password_hash, expires: Date.now() + IDLE_LIMIT });
    res.cookie(COOKIE, token, cookieOptions(req));
    res.send({ username });
  } catch (error) {
    sendError(res, error, '로그인을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export function logout(req, res) {
  sessions.delete(tokenKey(readToken(req)));
  res.clearCookie(COOKIE, cookieOptions(req));
  res.send({ username: null });
}

export async function session(req, res) {
  try {
    res.send({ username: await currentUser(req) });
  } catch (error) {
    sendError(res, error, '로그인을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

export async function requireLogin(req, res, next) {
  try {
    if (!(await currentUser(req))) return res.status(401).send({ error: '로그인이 필요해요.' });
  } catch (error) {
    return sendError(res, error, '로그인을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  next();
}
