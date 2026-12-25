import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-phone-'));
process.env.DATA_DIR = dir;
const { certificate, openToPhones, requireOwnPassword, wifiAddress } = await import('../phone.js');
const { prepareData } = await import('../jsonApi.js');
await prepareData();
after(() => fs.rm(dir, { recursive: true }));

test('phones stay locked out while the public demo password is in use', async () => {
  await assert.rejects(requireOwnPassword(), /npm run password/);
  await assert.rejects(openToPhones(() => {}, '127.0.0.1'), /npm run password/);
  await fs.writeFile(path.join(dir, 'users.json'), JSON.stringify([{ username: 'owner', salt: 's', password_hash: 'other' }]));
  await requireOwnPassword();
});

test('only a private network address is used', () => {
  const at = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  assert.equal(wifiAddress({ lo0: at('127.0.0.1', true), utun3: at('10.8.0.2'), en0: at('192.168.0.5') }), '192.168.0.5');
  assert.equal(wifiAddress({ en0: at('172.20.10.5'), en8: at('169.254.1.1') }), '172.20.10.5');
  assert.throws(() => wifiAddress({ en0: at('8.8.8.8') }));
  assert.throws(() => wifiAddress({ en0: at('172.32.0.1') }));
});

test('the certificate is kept, and made again when the address changes', async () => {
  const first = await certificate('192.168.0.5');
  assert.ok(new X509Certificate(first.cert).checkIP('192.168.0.5'));
  assert.deepEqual((await certificate('192.168.0.5')).cert, first.cert);
  assert.ok(new X509Certificate((await certificate('192.168.0.6')).cert).checkIP('192.168.0.6'));
  assert.equal((await fs.stat(path.join(dir, 'phone', 'key.pem'))).mode & 0o777, 0o600);
});
