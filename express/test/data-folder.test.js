import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const demo = new URL('../data/', import.meta.url);
const jsonApi = new URL('../jsonApi.js', import.meta.url).href;

function load(env) {
  const { DATA_DIR, ...rest } = process.env;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `const { dataDirectory, prepareData } = await import('${jsonApi}'); await prepareData(); console.log(dataDirectory);`], { env: { ...rest, ...env }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test('the default data folder is in the home folder and starts with the demo data', async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-home-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const folder = load({ HOME: home, USERPROFILE: home });
  assert.equal(folder, path.join(home, 'sales-system-data'));
  for (const name of ['product', 'quantity', 'inventory', 'sales_history', 'users']) {
    assert.equal(await fs.readFile(path.join(folder, `${name}.json`), 'utf8'), await fs.readFile(new URL(`${name}.json`, demo), 'utf8'));
  }
});

test('existing records are kept and a missing file is not replaced with demo data', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-data-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  await fs.writeFile(path.join(folder, 'product.json'), '[]\n');
  load({ DATA_DIR: folder });
  assert.deepEqual(await fs.readdir(folder), ['product.json']);
  assert.equal(await fs.readFile(path.join(folder, 'product.json'), 'utf8'), '[]\n');
});
