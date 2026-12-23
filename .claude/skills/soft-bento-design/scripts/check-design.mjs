#!/usr/bin/env node
// Lists colours and radii that are outside the design system.
// Usage: node check-design.mjs <file.css|.js|.jsx|.html> ...
import fs from 'node:fs';

const COLORS = new Set(['d4dcd3', 'eef1ee', 'ffffff', 'd0d3ce', '222222', 'a4f5a6', 'b3a1ff', 'bcc7bc']);
const RADII = new Set(['0', '12px', '16px', '24px', '32px', '999px', '50%', 'inherit']);
const NAMED = /(?:color|background|fill|stroke|border|outline|shadow)[\w-]*\s*[:=][^;\n]*?\b(red|orange|yellow|green|blue|purple|pink|gr[ae]y|black|navy|teal)\b(?!-)/gi;
const hex = (n) => Number(n).toString(16).padStart(2, '0');

function problems(line) {
  const found = [];
  for (const [text, digits] of line.matchAll(/(?<![&\w])#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi)) {
    const full = (digits.length < 6 ? [...digits].map((c) => c + c).join('') : digits).slice(0, 6).toLowerCase();
    if (!COLORS.has(full)) found.push(`color ${text}`);
  }
  for (const [text, r, g, b] of line.matchAll(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)[^)]*\)/gi)) {
    if (!COLORS.has(hex(r) + hex(g) + hex(b))) found.push(`color ${text}`);
  }
  for (const [text] of line.matchAll(/\b(?:hsla?|oklch|oklab|lab|lch)\([^)]*\)/gi)) found.push(`color ${text}`);
  for (const match of line.matchAll(NAMED)) found.push(`color ${match[1]}`);
  for (const [, value] of line.matchAll(/border(?:-\w+)*-radius\s*:\s*([^;}\n]+)/gi)) {
    for (const part of value.replace(/!important/, '').replace(/var\([^)]*\)/g, '').split(/[\s/]+/).filter(Boolean)) {
      if (!RADII.has(part)) found.push(`radius ${part}`);
    }
  }
  for (const [, value] of line.matchAll(/borderRadius\s*:\s*['"]?([\d.]+(?:px|%|r?em)?)/g)) {
    if (!RADII.has(/^[\d.]+$/.test(value) && value !== '0' ? `${value}px` : value)) found.push(`radius ${value}`);
  }
  return found;
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: node check-design.mjs <file> ...');
  process.exit(2);
}
let total = 0;
for (const file of files) {
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, index) => {
    for (const problem of problems(line)) {
      total += 1;
      console.log(`${file}:${index + 1}  ${problem}`);
    }
  });
}
console.log(total ? `${total} value(s) outside the design system.` : 'OK: only design-system colors and radii.');
process.exit(total ? 1 : 0);
