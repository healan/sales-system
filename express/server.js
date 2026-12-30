import express from 'express';
import cors from 'cors';
import pkg from 'body-parser';
import { login, logout, requireLogin, session } from './auth.js';
import { dataDirectory, prepareData, srchProduct, addProduct, updateProduct, delProduct, 
        srchQuantity, updateQuantity, srchSales, cancelSale, returnSale, srchProfit, srchProfitDaily, srchInventory, updateInventory, adjustStock, srchAdjustments
        } from './jsonApi.js';
import { openToPhones, phoneOn, screens } from './phone.js';
import { ask, chatStatus } from './chat.js';
import { importProducts, importSales } from './importRows.js';
import { addExpense, delExpense, srchExpenses, updateExpense } from './expenses.js';
import { srchSummary, writeSummary } from './summary.js';

const { json } = pkg;
const port = process.env.port || 9998;
// Only this computer can connect here. Phones use the encrypted address in phone.js.
const host = '127.0.0.1';
// Only the app's own address may read responses with the sign-in cookie.
const appOrigin = process.env.APP_ORIGIN || 'http://localhost:9999';
var app = express();
app.disable('x-powered-by');

app.use(cors({ origin: appOrigin, credentials: true }));
// Spreadsheets are larger than other requests, so they are only read after the sign-in is checked.
app.use('/api/import', requireLogin, json({ limit: '2mb' }));
app.use(json());
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.post('/api/login/', login);
app.post('/api/logout/', logout);
app.get('/api/session/', session);

if (phoneOn()) app.use(screens());

// Every route below needs a sign-in.
app.use(requireLogin);

app.get('/api/srchProduct/', srchProduct);
app.post('/api/addProduct/', addProduct);
app.put('/api/updateProduct/', updateProduct);
app.delete('/api/delProduct/:id', delProduct);

app.get('/api/srchQuantity/', srchQuantity);
app.put('/api/updateQuantity/', updateQuantity);

app.get('/api/srchSales/:dt', srchSales);
app.post('/api/cancelSale/', cancelSale);
app.post('/api/returnSale/', returnSale);

app.get('/api/srchProfit/:dt', srchProfit);
app.get('/api/srchProfitDaily/:dt', srchProfitDaily);

app.get('/api/srchInventory/', srchInventory);
app.put('/api/updateInventory/', updateInventory);
app.post('/api/adjustStock/', adjustStock);
app.get('/api/srchAdjustments/', srchAdjustments);

app.post('/api/import/products/', importProducts);
app.post('/api/import/sales/', importSales);

app.get('/api/srchExpenses/:dt', srchExpenses);
app.post('/api/addExpense/', addExpense);
app.put('/api/updateExpense/', updateExpense);
app.delete('/api/delExpense/:id/:dt', delExpense);

app.get('/api/srchSummary/', srchSummary);
app.post('/api/writeSummary/', writeSummary);
app.get('/api/chat/', chatStatus);
app.post('/api/chat/', ask);

// Unreadable requests, such as broken JSON. Express would answer with file paths from this computer.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(error);
  res.status(status).send({ error: status === 500 ? '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.' : '요청을 읽지 못했어요.' });
});

await prepareData();
if (phoneOn()) await openToPhones(app);
export const server = app.listen(port, host, ()=> 
    console.log(`Listening on port ${port}\nData folder: ${dataDirectory}`)
)
