// Reads .xlsx and .csv files in the browser. The file itself is never uploaded, only the rows found in it.
import { strFromU8, unzipSync } from 'fflate';

const MAX_FILE = 5 * 1024 * 1024;
const MAX_SHEET = 40 * 1024 * 1024; // unpacked, so a small file cannot fill the memory

// Column headings people use. Patterns instead of text, so both languages work everywhere.
const HEADINGS = {
  name: /^(상품명|상품|상품이름|품명|품목|품목명|제품명|제품|이름|메뉴명|name|product|productname|item|itemname)$/,
  code: /^(상품코드|품목코드|제품코드|코드|바코드|code|productcode|itemcode|sku|barcode)$/,
  cost: /^(매입가|매입가격|매입단가|원가|구매가|구입가|공급가|cost|costprice|unitcost|purchaseprice)$/,
  price: /^(판매가|판매가격|판매단가|소비자가|단가|가격|price|saleprice|sellingprice|retailprice|unitprice)$/,
  stock: /^(재고|재고수량|현재재고|현재고|수량|stock|instock|quantity|qty)$/,
  date: /^(날짜|일자|판매일|판매일자|판매날짜|판매일시|거래일|거래일자|거래일시|주문일|주문일자|결제일|결제일시|date|saledate|orderdate|datetime)$/,
  count: /^(수량|판매수량|판매량|개수|quantity|qty|count|units|unitssold)$/,
};
const FIELDS = {
  products: { all: ['name', 'cost', 'price', 'stock', 'code'], ready: (found) => 'name' in found && 'cost' in found && 'price' in found },
  sales: { all: ['date', 'name', 'code', 'count', 'price'], ready: (found) => 'date' in found && 'count' in found && ('name' in found || 'code' in found) },
};

const heading = (value) => String(value ?? '').toLowerCase().replace(/\(.*?\)|\[.*?\]|[\s_*·.-]/g, '');
const amount = (value) => String(value ?? '').replace(/[,\s원₩]/g, '');

// Excel stores dates as the number of days since 1900, or since 1904 in some files from old Macs.
export function toDate(value, from1904 = false) {
  const text = String(value ?? '').trim();
  const [, year, month, day] = text.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/) || text.match(/^(20\d{2})(\d{2})(\d{2})$/) || [];
  if (year) return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const days = Number(text);
  if (/^\d{5}(\.\d+)?$/.test(text) && days > 30000) return new Date(Date.UTC(1899, 11, 30 + Math.floor(days) + (from1904 ? 1462 : 0))).toISOString().slice(0, 10);
  return text;
}

export function parseCsv(text) {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const separator = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows = [];
  let cells = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => { rows.push({ line: start, cells: [...cells, cell] }); cells = []; cell = ''; };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '\n') line += 1;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') { cell += '"'; index += 1; } else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === separator) { cells.push(cell); cell = ''; } else if (char === '\n') { endRow(); start = line; } else if (char !== '\r') cell += char;
  }
  if (cell || cells.length) endRow();
  return rows;
}

// Korean Excel saves .csv files in an older encoding.
function decode(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    return new TextDecoder('euc-kr').decode(bytes);
  }
}

const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const children = (node, name) => [...node.children].filter((child) => child.localName === name);
// Text of a cell, without the pronunciation hints some files carry.
const textOf = (node) => tags(node, 't').filter((part) => part.parentNode.localName !== 'rPh').map((part) => part.textContent).join('');

function parseXlsx(bytes) {
  const wanted = /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i;
  const files = unzipSync(bytes, {
    filter: (file) => {
      if (!wanted.test(file.name)) return false;
      if (file.originalSize > MAX_SHEET) throw new Error('파일이 너무 커요. 내용을 나눠서 올려 주세요.');
      return true;
    },
  });
  const xml = (name) => {
    const found = Object.keys(files).find((file) => file.toLowerCase() === name.toLowerCase());
    return found ? new DOMParser().parseFromString(strFromU8(files[found]), 'application/xml') : null;
  };
  const workbook = xml('xl/workbook.xml');
  const sheet = tags(workbook, 'sheet').find((item) => !/hidden/i.test(item.getAttribute('state') || ''));
  const relation = [...sheet.attributes].find((item) => item.localName === 'id' && item.name !== 'id').value;
  const target = tags(xml('xl/_rels/workbook.xml.rels'), 'Relationship').find((item) => item.getAttribute('Id') === relation).getAttribute('Target');
  const shared = xml('xl/sharedStrings.xml');
  const strings = shared ? tags(shared, 'si').map(textOf) : [];
  const rows = tags(xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`), 'row').map((row, index) => {
    const cells = [];
    children(row, 'c').forEach((cell) => {
      const letters = (cell.getAttribute('r') || '').match(/^[A-Z]+/)?.[0];
      const column = letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length;
      const type = cell.getAttribute('t');
      const value = children(cell, 'v')[0]?.textContent ?? '';
      if (type === 's') cells[column] = strings[Number(value)] ?? '';
      else if (type === 'inlineStr') cells[column] = textOf(cell);
      else cells[column] = value;
    });
    return { line: Number(row.getAttribute('r')) || index + 1, cells };
  });
  return { rows, from1904: tags(workbook, 'workbookPr').some((item) => /^(1|true)$/.test(item.getAttribute('date1904') || '')) };
}

// Finds the heading row and returns one object per row below it, ready for the server.
export function toRows(kind, { rows, from1904 = false }) {
  const { all, ready } = FIELDS[kind];
  let found = {};
  const top = rows.slice(0, 20).findIndex((row) => {
    found = {};
    all.forEach((field) => {
      const column = Array.from(row.cells, heading).findIndex((text) => HEADINGS[field].test(text));
      if (column >= 0) found[field] = column;
    });
    return ready(found);
  });
  if (top < 0) return null;
  return rows.slice(top + 1).filter((row) => Object.values(found).some((column) => String(row.cells[column] ?? '').trim())).map((row) => {
    const result = { line: row.line };
    Object.entries(found).forEach(([field, column]) => {
      const value = row.cells[column];
      if (field === 'date') result.date = toDate(value, from1904);
      else result[field] = field === 'name' || field === 'code' ? String(value ?? '').trim() : amount(value);
    });
    return result;
  });
}

export async function readFile(kind, file) {
  if (file.size > MAX_FILE) throw new Error('파일이 너무 커요. 내용을 나눠서 올려 주세요.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let table;
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('예전 엑셀 파일(.xls)이거나 암호가 걸려 있어요. 엑셀에서 암호 없이 .xlsx로 다시 저장해 주세요.');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try {
      table = parseXlsx(bytes);
    } catch (error) {
      throw new Error('파일을 읽지 못했어요. 엑셀에서 .xlsx로 다시 저장해 주세요.');
    }
  } else if (/\.(csv|txt)$/i.test(file.name)) table = { rows: parseCsv(decode(bytes)) };
  else throw new Error('엑셀(.xlsx)이나 CSV 파일만 가져올 수 있어요.');
  const rows = toRows(kind, table);
  if (!rows) throw new Error('첫 줄에서 필요한 칸의 이름을 찾지 못했어요. 양식을 받아서 옮겨 적어 주세요.');
  if (!rows.length) throw new Error('파일에 가져올 내용이 없어요.');
  return rows;
}
