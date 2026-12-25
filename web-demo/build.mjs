// Builds the public web demo into web-demo/build: npm run web-demo
// Works on a temporary copy of react/, so the real app is not changed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = (...parts) => path.join(root, ...parts);
const work = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'sales-web-demo-')));
const demo = path.join(work, 'src', 'demo');

async function replace(file, before, after) {
  const text = await fs.readFile(path.join(work, file), 'utf8');
  if (!text.includes(before)) throw new Error(`${file} no longer contains: ${before}`);
  await fs.writeFile(path.join(work, file), text.replace(before, after));
}

try {
  for (const name of ['src', 'public', 'package.json']) await fs.cp(from('react', name), path.join(work, name), { recursive: true });
  await fs.symlink(from('react', 'node_modules'), path.join(work, 'node_modules'));
  await fs.mkdir(path.join(demo, 'data'), { recursive: true });
  // Listed one by one, so accounts, settings and the chat can never end up on the public site.
  for (const name of ['jsonApi.js', 'expenses.js', 'summary.js']) await fs.copyFile(from('express', name), path.join(demo, name));
  for (const name of ['index.js', 'store.js', 'summaryAi.js', 'demo.css']) await fs.copyFile(from('web-demo', name), path.join(demo, name));
  for (const name of ['product', 'quantity', 'inventory', 'sales_history', 'expenses']) await fs.copyFile(from('express', 'data', `${name}.json`), path.join(demo, 'data', `${name}.json`));

  await replace('src/index.js', "import App from './App';", "import './demo/index.js';\nimport App from './App';");
  // A static site has no server to send every address to the app, so the page is kept after a #.
  await replace('src/App.js', 'BrowserRouter as Router', 'HashRouter as Router');
  await replace('public/manifest.json', '"start_url": "/home"', '"start_url": "."');

  const build = from('web-demo', 'build');
  const result = spawnSync(path.join(work, 'node_modules', '.bin', 'react-scripts'), ['build'], {
    cwd: work, stdio: 'inherit', env: { ...process.env, PUBLIC_URL: '.', BUILD_PATH: build, GENERATE_SOURCEMAP: 'false' },
  });
  if (result.status !== 0) throw new Error('The web demo could not be built.');
  await fs.writeFile(path.join(build, '.nojekyll'), '');
} finally {
  await fs.rm(work, { recursive: true, force: true });
}
