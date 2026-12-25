// Changes a sign-in password. Run from the project root: npm run password
import { randomBytes } from 'node:crypto';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { hashPassword } from './auth.js';
import { dataDirectory, prepareData, readTable, writeTable } from './jsonApi.js';

const MIN_LENGTH = 8;
const silent = new Writable({ write: (chunk, encoding, done) => done() }); // typed characters are not shown
const input = readline.createInterface({ input: process.stdin, output: silent, terminal: Boolean(process.stdin.isTTY) });
const lines = input[Symbol.asyncIterator]();

async function ask(label) {
  process.stdout.write(label);
  const { value, done } = await lines.next();
  process.stdout.write('\n');
  if (done) throw new Error('취소했어요. 비밀번호는 그대로예요.');
  return value;
}

try {
  await prepareData();
  const users = await readTable('users');
  const username = process.argv[2] || users[0]?.username;
  const user = users.find((row) => row.username === username);
  if (!user) throw new Error(`‘${username}’ 아이디가 없어요.`);

  console.log(`‘${username}’의 비밀번호를 바꿔요. 입력하는 글자는 보이지 않아요.`);
  const password = await ask(`새 비밀번호(${MIN_LENGTH}자 이상): `);
  if (password.length < MIN_LENGTH) throw new Error(`비밀번호는 ${MIN_LENGTH}자 이상이어야 해요.`);
  if (password !== await ask('한 번 더 입력: ')) throw new Error('두 비밀번호가 달라요. 비밀번호는 그대로예요.');

  user.salt = randomBytes(16).toString('hex');
  user.password_hash = hashPassword(password, user.salt);
  await writeTable('users', users);
  console.log('비밀번호를 바꿨어요. 이미 로그인한 기기는 모두 로그아웃돼요.');
  console.log(`저장한 곳: ${dataDirectory}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  input.close();
}
