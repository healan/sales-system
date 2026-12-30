import { TextDecoder, TextEncoder } from 'util';
import { parseCsv, readFile, toDate, toRows } from './spreadsheet.js';

// jsdom has no TextDecoder, and fflate picks it up when it loads.
global.TextDecoder ??= TextDecoder;
const { zipSync } = require('fflate');

const bytes = (text) => Uint8Array.from(new TextEncoder().encode(text));
const fileOf = (name, content) => ({ name, size: content.length, arrayBuffer: async () => content });
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const xlsx = (sheet, { strings = '', settings = '' } = {}) => zipSync({
  'xl/workbook.xml': bytes(`<workbook ${NS}>${settings}<sheets><sheet name="h" sheetId="1" state="hidden" r:id="rId1"/><sheet name="s" sheetId="2" r:id="rId2"/></sheets></workbook>`),
  'xl/_rels/workbook.xml.rels': bytes('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'),
  'xl/sharedStrings.xml': bytes(`<sst ${NS}>${strings}</sst>`),
  'xl/worksheets/sheet1.xml': bytes(`<worksheet ${NS}><sheetData/></worksheet>`),
  'xl/worksheets/sheet2.xml': bytes(`<worksheet ${NS}><sheetData>${sheet}</sheetData></worksheet>`),
});
const inline = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;

test('reads dates the way shops write them', () => {
  expect(['2026-12-03', '2026.12.3', '2026. 12. 3.', '2026년 12월 3일', '20261203', '2026-12-03 14:20', '46359', '46359.6'].map((value) => toDate(value))).toEqual(Array(8).fill('2026-12-03'));
  expect(toDate('44897', true)).toBe('2026-12-03');
  expect(toDate('03/12/2026')).toBe('03/12/2026'); // day or month first is unknown, so the server asks for a clear date
});

test('reads csv with quotes, line breaks and other separators', () => {
  expect(parseCsv('a,b\r\n"x, ""y""\nz",2\r\n\r\nq,3')).toEqual([
    { line: 1, cells: ['a', 'b'] }, { line: 2, cells: ['x, "y"\nz', '2'] }, { line: 4, cells: [''] }, { line: 5, cells: ['q', '3'] },
  ]);
  expect(parseCsv('a;b\n1;2')[1].cells).toEqual(['1', '2']);
});

test('finds the headings below a title and cleans amounts', () => {
  expect(toRows('products', { rows: parseCsv('우리 가게\n상품명,매입가(원),판매 가격,재고\n머그컵,"4,500원",₩8900,\n,,,\n') })).toEqual([{ line: 3, name: '머그컵', cost: '4500', price: '8900', stock: '' }]);
  expect(toRows('sales', { rows: parseCsv('이름,금액\nx,1') })).toBeNull();
});

test('reads the first visible xlsx sheet, with gaps, shared text and real dates', async () => {
  const strings = '<si><t>날짜</t></si><si><r><t>상품</t></r><r><t>명</t></r><rPh><t>x</t></rPh></si>';
  const sheet = `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c>${inline('D1', '수량')}</row><row r="5"><c r="A5" s="1"><v>46359</v></c>${inline('C5', 'A &amp; B')}<c r="D5"><f>1+1</f><v>2</v></c></row>`;
  expect(await readFile('sales', fileOf('a.xlsx', xlsx(sheet, { strings })))).toEqual([{ line: 5, date: '2026-12-03', name: 'A & B', count: '2' }]);
  const old = await readFile('sales', fileOf('a.xlsx', xlsx(sheet.replace('46359', '44897'), { strings, settings: '<workbookPr date1904="1"/>' })));
  expect(old[0].date).toBe('2026-12-03');
});

test('reads csv saved by Korean Excel', async () => {
  const korean = Uint8Array.from([0xbb, 0xf3, 0xc7, 0xb0, 0xb8, 0xed, ...bytes(',cost,price\nx,1,2')]); // 상품명
  expect(await readFile('products', fileOf('a.csv', korean))).toEqual([{ line: 2, name: 'x', cost: '1', price: '2' }]);
});

test('explains files it cannot read', async () => {
  await expect(readFile('sales', fileOf('a.xls', Uint8Array.from([0xd0, 0xcf])))).rejects.toThrow('.xls');
  await expect(readFile('sales', fileOf('a.xlsx', Uint8Array.from([0x50, 0x4b, 1])))).rejects.toThrow('읽지 못했어요');
  await expect(readFile('sales', fileOf('a.png', bytes('x')))).rejects.toThrow('CSV');
  await expect(readFile('sales', fileOf('a.csv', bytes('a,b\n1,2')))).rejects.toThrow('칸의 이름');
  await expect(readFile('sales', fileOf('a.csv', bytes('date,name,qty\n')))).rejects.toThrow('내용이 없어요');
});
