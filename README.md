# Product Sales Information System

**A clear daily view of what you sell, what you earn, and what you need to restock.**

The Product Sales Information System is a lightweight management tool for small, product-based businesses. It brings product prices, sales quantities, revenue, gross profit, and on-hand stock into one straightforward workflow.

## Main dashboard

The dashboard gives owners and staff a quick operational snapshot: monthly revenue and gross profit, products sold, low-stock items, best-selling products, and shortcuts to common tasks.

![Dashboard preview showing monthly revenue, gross profit, product sales, stock levels, and quick actions](docs/dashboard-preview.svg)

The preview uses the included demo data for November 2026. The dashboard itself updates from the saved data when the application runs.

## Useful across different product businesses

The system is organized around products, prices, sales quantities, and stock rather than a specific industry. That makes it a practical starting point for businesses with a simple product catalog and a single stock total per item.

| Business type | Example use |
| --- | --- |
| Independent retail | Track products and prices, record daily sales, and spot items running low. |
| Online and social sellers | Keep a simple stock count and review monthly product revenue and gross profit. |
| Market stalls and pop-up shops | Enter sold quantities after a shift and add newly received stock. |
| Small wholesalers | Review product-level sales and maintain a basic stock list. |
| Makers and small brands | Track finished goods, selling prices, and incoming inventory. |
| Specialty and gift shops | Compare product revenue and identify items that may need replenishing. |
| Office or maintenance suppliers | Keep consumables and frequently sold supplies visible in one list. |

## A simple everyday workflow

1. **Review the dashboard** to see the month's sales and profit, current stock, and low-stock products.
2. **Record sales** by product. The entered quantity is added to the cumulative quantity, written to dated sales history, and deducted from stock. A sale larger than the available stock is not saved. Use **판매 내역** (Sales history) to cancel a mistaken entry or record a customer return.
3. **Record incoming stock** when products arrive. Incoming units are added to the current stock count. When the shelf and the system disagree, use **재고 맞추기** (Stock count) to enter the counted number.
4. **Maintain the catalog** by adding products or editing their names and prices.
5. **Review performance** by month, compare it with the previous month, inspect daily revenue and product margins, or export the product summary as CSV.

The pages use the same product codes, so a product added to the catalog is available in both sales and inventory workflows.

## What is included

- **Dashboard:** monthly revenue and gross profit, units sold, low-stock count, top products by revenue, and quick actions.
- **Weekly summary:** this week's best seller, revenue compared with the same days of last week, and up to three things to do first, such as refilling a product that is sold out or about to run out. The server calculates every number. Optionally, Claude writes the summary sentence.
- **Chat (optional):** ask about the shop's records in plain Korean from any screen.
- **Sales entry:** product-level quantity entry with a pending total and a bulk save action.
- **Sales history:** monthly list of recorded sales, cancellation of mistaken entries, and full or partial returns with or without restocking.
- **Revenue and profit:** monthly product breakdown, previous-month comparison, daily revenue trend, configurable low-margin alert, and CSV export.
- **Expenses:** one-time and monthly costs such as rent, wages, and fees. A monthly expense is entered once; changing or stopping it leaves earlier months as they were. The dashboard and the profit page show what is left after product costs and expenses.
- **Product management:** product names and codes, search by either, adding, editing and deleting products, and a profit preview while entering prices.
- **Inventory:** current stock summary, low-stock and out-of-stock indicators, product search, incoming-stock entry, and stock counts with a reason and a record of each change. Stock counts do not change revenue or profit.
- **Sign-in:** every screen and API route requires signing in. Sessions end on sign-out, after 12 hours without use, when the password changes, or when the server restarts.

### Where the data is saved

The app saves its records in `sales-system-data` in your home folder, outside this repository, so they are not committed. On the first run it copies the demo data from `express/data` there. The app never writes to `express/data`.

- **Another folder:** set `DATA_DIR` to a full path in `express/.env`.
- **Showing the app to others:** stop the app and run `npm run demo`. It starts with fresh demo data in a temporary folder and does not touch the shop's records.
- **Backups:** git does not back up this folder. Copy it somewhere safe regularly.

Change the demo password before entering real data: run `npm run password` from the project root. The app only accepts connections from this computer. To open the server to other devices, set `HOST` for the server, but change the demo password first and use a network you trust. If the app is served from an address other than `http://localhost:9999`, set `APP_ORIGIN` for the server.

### Optional: AI features

The app works without AI. To turn on the chat, sign in to the Claude API, copy the settings file, and restart the app:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
cp express/.env.example express/.env
```

API use is billed to your Claude Console organization. `express/.env` is ignored by git.

- **Chat (`AI_CHAT=on`):** answers questions about sales, revenue, profit, expenses, and stock with Claude Haiku 5.5. It can only read records, not change them. The server calculates the numbers and shows them under each answer. The shop can ask five questions a day (`DAILY_LIMIT` in `express/chat.js`). It sends the question, the last two questions and answers, and the records needed for the answer, which can include purchase prices, profit, and expenses with their notes.
- **Weekly summary wording (`AI_SUMMARY=on`, off by default):** Claude Opus 5.6 writes the summary sentence whenever the numbers change. This is billed separately from the chat and has no daily limit. It sends the best seller's name, quantity and stock, this week's and last week's revenue, and the to-do list. If the reply fails or contains a number that is not in the data, the built-in sentence stays.

## A flexible starting point

The workflow is split into product, sales, profit, expense, inventory, and sign-in areas, with the frontend communicating through Express routes. This provides room to add business-specific features without tying the screens to one type of shop. Future additions could include product categories, barcode scanning, purchase receipts, returns, multiple stock locations, staff roles, and data import/export.

As the business grows, JSON persistence can be replaced with a database behind the existing route boundary. The current interface and workflows can then evolve independently from the storage layer.
