import React from 'react';
import { BrowserRouter as Router, Route, Routes } from "react-router-dom";
import Login from './component/login';
import Home from './component/home';
import Product from "./component/Product.js";
import Sales from "./component/Sales.js";
import SalesHistory from './component/SalesHistory';
import Profit from './component/Profit';
import Expense from './component/Expense';
import Inventory from './component/Inventory';
import StockCount from './component/StockCount';
import RequireLogin from './layout/RequireLogin';

function App() {
  return (
    <div>
      <Router>
        <Routes>
          <Route path="/" element={<Login />}></Route>
          <Route element={<RequireLogin />}>
            <Route path="/home" element={<Home />}></Route>
            <Route path="/product" element={<Product />}></Route>
            <Route path="/sales" element={<Sales />}></Route>
            <Route path="/sales/history" element={<SalesHistory />}></Route>
            <Route path="/profit" element={<Profit />}></Route>
            <Route path="/expense" element={<Expense />}></Route>
            <Route path="/inventory" element={<Inventory />}></Route>
            <Route path="/inventory/count" element={<StockCount />}></Route>
          </Route>
        </Routes>
      </Router>
    </div>
  );
}

export default App;
