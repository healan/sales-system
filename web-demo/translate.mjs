// Puts the English text of en.mjs into a copy of the app. Fails when a text has no translation, or a translation no text.
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { common, files } from './en.mjs';

const { parse } = createRequire(new URL('../react/package.json', import.meta.url))('@babel/parser');
const korean = /[ㄱ-ㅎ가-힣]/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function createTranslator() {
  const used = new Set();
  const missing = new Set();

  function lookup(file, text, ...prefixes) {
    const key = text.trim();
    const places = [...[...prefixes, ''].map((prefix) => [files[file], prefix + key, file]), [common, key, 'common']];
    const [table, name, place] = places.find(([entries, entry]) => entries && Object.hasOwn(entries, entry)) || [];
    if (!table) {
      if (korean.test(key)) missing.add(`${file}: ${key}`);
      return null;
    }
    used.add(`${place}: ${name}`);
    return text.match(/^\s*/)[0] + table[name] + (key ? text.match(/\s*$/)[0] : '');
  }

  // Turns 'Saved {0|item}' into the inside of a template literal.
  const fill = (text, values) => text.split(/(\{\d+(?:[:|]\w+)?\})/).map((part) => {
    const [, index, kind, word] = part.match(/^\{(\d+)([:|])?(\w+)?\}$/) || [];
    if (index === undefined) return part.replace(/[\\`]|\$\{/g, '\\$&');
    const value = values[index];
    if (kind === '|') return `\${((count) => count + (/^[+-]?1$/.test(count) ? ' ${word}' : ' ${word}s'))(String(${value}))}`;
    if (kind === ':') return `\${${JSON.stringify(word === 'mon' ? MONTHS.map((name) => name.slice(0, 3)) : MONTHS)}[(${value}) - 1]}`;
    return `\${${value}}`;
  }).join('');

  function code(file, source) {
    // Children are translated first and handed to their parent as finished text.
    function render(node, parent) {
      const own = source.slice(node.start, node.end);
      if (!korean.test(own)) return own;
      if (node.type === 'StringLiteral') {
        const text = lookup(file, node.value, ...(parent.type === 'ArrayExpression' ? ['A:'] : []));
        if (text === null) return own;
        return parent.type === 'JSXAttribute' ? `{${JSON.stringify(text)}}` : JSON.stringify(text);
      }
      if (node.type === 'TemplateLiteral') {
        const text = lookup(file, node.quasis.map((quasi, index) => quasi.value.cooked + (quasi.tail ? '' : `{${index}}`)).join(''));
        if (text !== null) return `\`${fill(text, node.expressions.map((child) => render(child, node)))}\``;
      }
      if (node.type === 'JSXElement' || node.type === 'JSXFragment') return element(node);
      return join(node, childrenOf(node));
    }
    const childrenOf = (node) => Object.entries(node)
      .filter(([key]) => key !== 'loc' && !/comments$/i.test(key))
      .flatMap(([, value]) => value).filter((value) => value && typeof value.type === 'string' && typeof value.start === 'number');
    function join(node, children, renderChild = (child) => render(child, node)) {
      let result = '';
      let end = node.start;
      [...new Map(children.map((child) => [child.start, child])).values()].sort((a, b) => a.start - b.start).forEach((child) => {
        if (child.start < end) return;
        result += source.slice(end, child.start) + renderChild(child);
        end = child.end;
      });
      return result + source.slice(end, node.end);
    }
    // Text and values next to each other are one sentence; an element between them starts a new one.
    function element(node) {
      const runs = [];
      node.children.forEach((child) => {
        const inline = child.type === 'JSXText' || child.type === 'JSXExpressionContainer';
        if (inline && runs.at(-1)?.inline) runs.at(-1).nodes.push(child);
        else runs.push({ inline, nodes: [child], start: child.start });
      });
      const opening = node.openingElement ? [node.openingElement] : [];
      return join(node, [...opening, ...runs.map((run) => ({ ...run, end: run.nodes.at(-1).end }))], (part) => {
        if (!part.nodes) return render(part, node);
        const plain = () => part.nodes.map((child) => render(child, node)).join('');
        if (!part.nodes.some((child) => child.type === 'JSXText' && korean.test(child.value))) return plain();
        const values = part.nodes.filter((child) => child.type === 'JSXExpressionContainer');
        const key = part.nodes.map((child) => (child.type === 'JSXText' ? child.value.replace(/^\s*\n\s*|\s*\n\s*$/g, '') : `{${values.indexOf(child)}}`)).join('');
        const text = lookup(file, key, `${node.openingElement?.name.name}:`, 'J:');
        if (text === null) return part.nodes.map((child) => source.slice(child.start, child.end)).join('');
        return `{\`${fill(text, values.map((child) => render(child.expression, child)))}\`}`;
      });
    }
    return render(parse(source, { sourceType: 'module', plugins: ['jsx'] }).program, {});
  }

  const plain = (file, source) => source.replace(/(?<=")[^"\n]*[가-힣][^"\n]*(?=")|(?<=<title>)[^<]*/g, (text) => lookup(file, text) ?? text);

  return {
    async translate(folder, names) {
      for (const name of names) {
        const target = path.join(folder, name);
        const source = await fs.readFile(target, 'utf8');
        const file = path.basename(name);
        if (!korean.test(source)) continue;
        await fs.writeFile(target, file.endsWith('.js') ? code(file, source) : plain(file, source));
      }
    },
    check() {
      const all = [...Object.keys(common).map((key) => `common: ${key}`), ...Object.entries(files).flatMap(([file, entries]) => Object.keys(entries).map((key) => `${file}: ${key}`))];
      const unused = all.filter((key) => !used.has(key));
      if (missing.size || unused.length) throw new Error(`web-demo/en.mjs\nNot translated:\n${[...missing].join('\n')}\nNot used any more:\n${unused.join('\n')}`);
    },
  };
}
