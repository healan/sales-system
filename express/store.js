// Reads and writes the JSON files. The web demo replaces this file with web-demo/store.js.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The shop's records stay outside the repository, so they are never committed. express/data only holds the demo data.
export const demoDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
export const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(os.homedir(), 'sales-system-data'));

// First run only: starts from the demo data. A folder that already has records is never filled in,
// so a lost file shows up as an error instead of being hidden by demo numbers.
export async function prepareData() {
  await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 });
  const isTable = (name) => name.endsWith('.json');
  if ((await fs.readdir(dataDirectory)).some(isTable)) return;
  for (const name of (await fs.readdir(demoDirectory)).filter(isTable)) {
    await fs.copyFile(path.join(demoDirectory, name), path.join(dataDirectory, name), fs.constants.COPYFILE_EXCL);
  }
}

export async function readTable(table) {
  const contents = await fs.readFile(path.join(dataDirectory, `${table}.json`), 'utf8');
  const rows = JSON.parse(contents);
  if (!Array.isArray(rows)) throw new Error(`Invalid JSON table: ${table}`);
  return rows;
}

export async function writeTable(table, rows) {
  const filePath = path.join(dataDirectory, `${table}.json`);
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(rows, null, 2)}\n`, 'utf8');
  await fs.rename(temporaryPath, filePath);
}
