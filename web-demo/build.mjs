// Builds the public web demo into web-demo/build, with the English version in build/en: npm run web-demo
// Works on temporary copies of react/, so the real app is not changed.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTranslator } from './translate.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = (...parts) => path.join(root, ...parts);
const temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'sales-web-demo-')));
const LANGUAGES = {
  ko: { language: 'ko', name: '한국어', path: '../' },
  en: { language: 'en', name: 'English', path: 'en/' },
};

async function build(language, other) {
  const work = path.join(temporary, language);
  const demo = path.join(work, 'src', 'demo');
  const output = path.join(temporary, `${language}-build`);
  const replace = async (file, before, after) => {
    const text = await fs.readFile(path.join(work, file), 'utf8');
    if (!text.includes(before)) throw new Error(`${file} no longer contains: ${before}`);
    await fs.writeFile(path.join(work, file), text.replaceAll(before, () => after));
  };

  for (const name of ['src', 'public', 'package.json']) await fs.cp(from('react', name), path.join(work, name), { recursive: true });
  await fs.symlink(from('react', 'node_modules'), path.join(work, 'node_modules'));
  await fs.mkdir(path.join(demo, 'data'), { recursive: true });
  // Listed one by one, so accounts, settings and the AI chat can never end up on the public site.
  for (const name of ['jsonApi.js', 'importRows.js', 'expenses.js', 'summary.js']) await fs.copyFile(from('express', name), path.join(demo, name));
  for (const name of ['index.js', 'store.js', 'summaryAi.js', 'demo.css']) await fs.copyFile(from('web-demo', name), path.join(demo, name));
  for (const name of ['product', 'quantity', 'inventory', 'sales_history', 'expenses']) await fs.copyFile(from('express', 'data', `${name}.json`), path.join(demo, 'data', `${name}.json`));
  await fs.copyFile(from('web-demo', 'Chat.js'), path.join(work, 'src', 'layout', 'Chat.js')); // ready-made answers, no AI

  await replace('src/index.js', "import App from './App';", "import './demo/index.js';\nimport App from './App';");
  // A static site has no server to send every address to the app, so the page is kept after a #.
  await replace('src/App.js', 'BrowserRouter as Router', 'HashRouter as Router');
  await replace('public/manifest.json', '"start_url": "/home"', '"start_url": "."');

  if (language === 'en') {
    await replace('src/format.js', 'export const won = (value) => `${number(value)}원`;', "export const won = (value) => number(value).replace(/^-?/, '$&₩');");
    await replace('src/format.js', "'ko-KR'", "'en-US'");
    await replace('src/demo/summary.js', "'ko-KR'", "'en-US'");
    for (const name of ['Shell', 'Chat']) await replace(`src/layout/${name}.js`, 'lang="ko"', 'lang="en"');
    await replace('public/index.html', '<html lang="ko">', '<html lang="en">');
    const translator = createTranslator();
    const sources = (await fs.readdir(path.join(work, 'src'), { recursive: true })).filter((name) => /\.(js|json)$/.test(name) && !/\.test\.js$/.test(name));
    await translator.translate(path.join(work, 'src'), sources);
    await translator.translate(path.join(work, 'public'), ['index.html', 'manifest.json']);
    translator.check();
  }
  // Written last, because it names the other language in that language.
  await fs.writeFile(path.join(demo, 'language.js'), `export const LANGUAGE = '${language}';\nexport const OTHER = ${JSON.stringify(other)};\n`);

  const child = spawn(path.join(work, 'node_modules', '.bin', 'react-scripts'), ['build'], {
    cwd: work, stdio: 'inherit', env: { ...process.env, PUBLIC_URL: '.', BUILD_PATH: output, GENERATE_SOURCEMAP: 'false' },
  });
  const [status] = await once(child, 'exit');
  if (status !== 0) throw new Error(`The web demo (${language}) could not be built.`);
  return output;
}

try {
  const results = await Promise.allSettled([build('ko', LANGUAGES.en), build('en', LANGUAGES.ko)]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  const target = from('web-demo', 'build');
  await fs.rm(target, { recursive: true, force: true });
  await fs.cp(results[0].value, target, { recursive: true });
  await fs.cp(results[1].value, path.join(target, 'en'), { recursive: true });
  await fs.writeFile(path.join(target, '.nojekyll'), '');
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
