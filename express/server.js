import express from 'express';
import cors from 'cors';
import pkg from 'body-parser';
import { login, logout, requireLogin, session } from './auth.js';
import { dataDirectory, prepareData, srchProduct, addProduct, updateProduct, delProduct, 
        srchQuantity, updateQuantity, srchSales, cancelSale, returnSale, srchProfit, srchProfitDaily, srchInventory, updateInventory, adjustStock, srchAdjustments
        } from './jsonApi.js';
import { ask, chatStatus } from './chat.js';
import { srchSummary, writeSummary } from './summary.js';

const { json } = pkg;
const port = process.env.port || 9998;
// Only the app's own address may read responses with the sign-in cookie.
const appOrigin = process.env.APP_ORIGIN || 'http://localhost:9999';
var app = express();

app.use(json());
app.use(cors({ origin: appOrigin, credentials: true }));
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.post('/api/login/', login);
app.post('/api/logout/', logout);
app.get('/api/session/', session);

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

app.get('/api/srchSummary/', srchSummary);
app.post('/api/writeSummary/', writeSummary);
app.get('/api/chat/', chatStatus);
app.post('/api/chat/', ask);

await prepareData();
export const server = app.listen(port, ()=> 
    console.log(`Listening on port ${port}\nData folder: ${dataDirectory}`)
)
