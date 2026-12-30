// Answers the app's requests inside the browser with the same code the real server uses.
import axios, { AxiosError } from 'axios';
import * as api from './jsonApi.js';
import { importProducts, importSales } from './importRows.js';
import { addExpense, delExpense, srchExpenses, updateExpense } from './expenses.js';
import { srchSummary, writeSummary } from './summary.js';
import { LANGUAGE, OTHER } from './language.js';
import './demo.css';

const ROUTES = [
  ['get', '/api/session/', (req, res) => res.send({ username: 'demo' })],
  ['get', '/api/chat/', (req, res) => res.send({ enabled: false })],
  ['get', '/api/srchProduct/', api.srchProduct],
  ['post', '/api/addProduct/', api.addProduct],
  ['put', '/api/updateProduct/', api.updateProduct],
  ['delete', '/api/delProduct/:id', api.delProduct],
  ['get', '/api/srchQuantity/', api.srchQuantity],
  ['put', '/api/updateQuantity/', api.updateQuantity],
  ['get', '/api/srchSales/:dt', api.srchSales],
  ['post', '/api/cancelSale/', api.cancelSale],
  ['post', '/api/returnSale/', api.returnSale],
  ['get', '/api/srchProfit/:dt', api.srchProfit],
  ['get', '/api/srchProfitDaily/:dt', api.srchProfitDaily],
  ['get', '/api/srchInventory/', api.srchInventory],
  ['put', '/api/updateInventory/', api.updateInventory],
  ['post', '/api/adjustStock/', api.adjustStock],
  ['get', '/api/srchAdjustments/', api.srchAdjustments],
  ['post', '/api/import/products/', importProducts],
  ['post', '/api/import/sales/', importSales],
  ['get', '/api/srchExpenses/:dt', srchExpenses],
  ['post', '/api/addExpense/', addExpense],
  ['put', '/api/updateExpense/', updateExpense],
  ['delete', '/api/delExpense/:id/:dt', delExpense],
  ['get', '/api/srchSummary/', srchSummary],
  ['post', '/api/writeSummary/', writeSummary],
];

function findRoute(method, path) {
  const parts = path.split('/');
  for (const [routeMethod, pattern, handler] of ROUTES) {
    const names = pattern.split('/');
    if (routeMethod === method && names.length === parts.length && names.every((name, index) => name.startsWith(':') || name === parts[index])) {
      const params = Object.fromEntries(names.flatMap((name, index) => (name.startsWith(':') ? [[name.slice(1), decodeURIComponent(parts[index])]] : [])));
      return { handler, params };
    }
  }
  return null;
}

// Every request ends here, so the demo never contacts a server.
axios.defaults.adapter = async (config) => {
  const route = findRoute(config.method, config.url);
  const response = { status: 404, statusText: '', data: { error: '체험용에서는 쓸 수 없는 기능이에요.' }, headers: {}, config, request: null };
  if (route) {
    response.status = 200;
    const res = {
      status(code) { response.status = code; return this; },
      send(data) { response.data = JSON.parse(JSON.stringify(data)); return this; },
      sendStatus(code) { response.status = code; response.data = 'OK'; return this; },
    };
    await route.handler({ params: route.params, body: config.data ? JSON.parse(config.data) : {} }, res);
  }
  if (response.status < 400) return response;
  throw new AxiosError(`Request failed with status code ${response.status}`, response.status < 500 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE, config, null, response);
};

const notice = document.createElement('p');
notice.className = 'demo-notice';
notice.lang = LANGUAGE;
notice.textContent = '체험용이에요. 예시 데이터로 마음껏 눌러 보세요. 바꾼 내용은 이 탭에만 남고, 탭을 닫으면 사라져요.';
const link = document.createElement('a');
link.textContent = OTHER.name;
link.lang = OTHER.language;
link.href = OTHER.path;
link.addEventListener('click', () => { link.href = OTHER.path + window.location.hash; }); // stay on the same screen
notice.append(' ', link);
document.body.prepend(notice);
