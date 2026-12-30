# NetTill: Sales Manager for Small Shops

[한국어](README.ko.md)

**[Try the live demo](https://healan.github.io/sales-system/en/)** (no sign-in, example data only)

**See what you sold, what is left in stock, and how much money you really kept.**

Enter how many you sold. The app updates your stock and works out your sales and profit for you.

![The dashboard, with this week's summary, a sales chart, and products to restock](docs/dashboard.jpg)

*The app is in Korean. The numbers in these pictures are examples.*

## Is it for me?

It suits a small shop that sells products and keeps one stock count for each: a gift shop, a market stall, an online store, or a maker selling their own goods.

## What it helps you do

**Know what to do first.** The dashboard (대시보드) shows this week's best seller, what has sold out, and what will run out soon.

**Record sales quickly.** On the sales entry screen (판매 입력), tap + for each item sold and save. Your stock goes down by itself.

**Bring in your spreadsheet.** Add products (상품) or past sales (판매 내역) from an Excel (.xlsx) or CSV file. You see what will change before anything is saved, and uploading the same sales twice does not count them twice.

**Fix mistakes and take returns.** In the sales history (판매 내역), cancel a wrong entry or record a return.

**Keep stock correct.** On the stock screen (재고), add new deliveries. If the shelf and the app disagree, enter the number you counted.

**See your real profit.** Add rent, wages, and card fees under expenses (지출). Enter a monthly cost once and it is counted every month. The profit screen (매출·이익) then shows what you kept after product costs and expenses.

![The profit screen: sales, minus product costs, minus expenses, equals the money left](docs/profit.jpg)

**Use your phone at the counter.** Record a sale right where you make it.

<img src="docs/phone-sales.jpg" alt="Entering sales on a phone" width="280">

## Good to know

- **Try it first.** The app starts with example products and sales, so you can look around before adding your own.
- **On your phone.** It works while your phone is on the same Wi-Fi as your computer and the computer is awake. The connection is encrypted. Avoid public Wi-Fi.
- **Ask about your shop (optional).** Use the chat button (물어보기) to ask, in Korean, things like "Which product made the most profit this month?" It answers up to five questions a day and cannot change your records. The chat is off until you turn it on. It uses Claude, a paid AI service from Anthropic, which receives your question, your recent questions and answers, and the records needed to answer. These can include prices, profit, and expense notes.

## Common questions

**Where are my records kept?**
On your computer, in a folder called `sales-system-data` in your home folder. The app does not send them anywhere unless you turn on the AI features.

**Are they backed up?**
Not automatically. Copy the `sales-system-data` folder to a USB drive or cloud storage from time to time.

**Should I enter the money I spend on buying products as an expense?**
No. The app already subtracts the purchase price of what you sold, so it would be counted twice.

## Copyright

© 2023–2026 [healan](https://github.com/healan). All rights reserved.

You are welcome to look around and try the demo. Please ask for permission before you copy, change, share or sell the code or the design. Open-source libraries and fonts used here keep their own licenses.
