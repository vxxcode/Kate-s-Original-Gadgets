# What was reviewed and changed

## Problems found in the uploaded project
| Area | Finding | Fix |
|---|---|---|
| Menu | Six pages (checkout, cart, tracking, transactions, account, reset-password) had **no header**; a different dark-maroon bar was injected by script instead of the landing page’s pink header. This is the “menu changes when I go to checkout” bug. | One shared header (`js/kg-shell.js`) mounted on **every** page; the old injected bar is gone. Verified identical on 10 pages in a browser test. |
| Menu | The other pages each carried their own copy of the header (different logo sizes/links); the iPhone hover menu and search icon called functions that only existed on the landing page → console errors on other pages; no mobile navigation at all. | Single header, mega-menu, search overlay (live from Supabase) and a mobile slide-out menu on all pages. |
| Pricing / security | Configurator products (“legacy” items) were sent to the server with the **browser’s own price** – a customer could edit it. | All 479 configurator variants are now rows in `products`; checkout accepts only ids + quantities and prices everything on the server. |
| Data | Orders/accounts/cart lived in browser storage first and were “synced” to Supabase afterwards; checkout rolled storage back on failure. | Supabase is the single source of truth; checkout is one atomic server call (stock, order, payment record, cart clear) with idempotency. Browser storage only holds the login session and the guest cart. |
| Admin | Old dashboard decided access from data cached in the browser. | New `/admin/` dashboard: role verified by the server, RLS on every table, admin-only functions, activity log. |
| Images | `iphone16_buy2–5.webp`, `iphone13_white.jpg`, hero `watchultra4_banner.webp` did not exist. | Pointed to existing files; removed the broken hero slide. |
| Dead page | `iphone_series.html` was unreachable and linked to non-existent pages. | Removed; links now go to Shop All / buy pages. |
| Code | `kg.js`, `kg-cloud.js`, `kg-legacy.js`, `kgp.js`, `supabase-config.js`, hard-coded store/branch list and iPhone search list. | Replaced by `js/kg-core.js`, `js/kg-shell.js`, `js/kg-legacy.js`; branches and search results come from Supabase. |

## Added
Customer self-cancel (with restock) · admin dashboard · admin user management · support inbox replies · branches editor · audit log · product image upload (Supabase Storage) · `.env.example` + config generator · local dev server · static QA script.

## Testing performed
* **Browser end-to-end (Playwright) against a simulated Supabase** that mirrors the SQL rules: guest cart → login redirect → checkout → order/stock/transaction → tracking → cancel & restock → configurator add-to-cart at DB price → tampered price/id rejected → customer cannot edit products, self-promote or see other orders → customer blocked from `/admin` → admin gate rejects customer login → admin confirms payment, advances order, adds product, replies to ticket → activity log → mobile menu. **40+ checks passed, 0 console errors.**
* `npm run check`: no broken local links/images/duplicate ids across 27 pages.
* **Not possible from my environment:** running the SQL on a real Supabase project. The SQL was reviewed statically; please run `04_verify.sql` (SETUP.md step 2) and report any error text if something fails.

## Assumptions
Payments stay simulated · currency PHP · home-delivery fee fixed at ₱150 (set inside `place_order` in `01_schema.sql`) · iPhone variants start with 10 units of stock each · customers cancel only before payment is confirmed and processing starts.

## Update — second round
| Request | What was done |
|---|---|
| Missing images | The iPhone 16 page referenced four colour photos that never existed (Teal, Pink, White, Black), so I had replaced them with the Ultramarine photo for every colour. I now generated proper colour versions from the Ultramarine photo (`iphone16_buy2–5.webp`) and wired them into the iPhone 16 page, the configurator and the database seed (`03_seed_variants.sql`). These are colour-matched renders, **not** official Apple photos: drop real photos in with the same file names to replace them. The removed hero banner `watchultra4_banner.webp` cannot be recreated; add that file and a slide entry in `index.html` if you want it back. A browser scan of 35 page/option combinations now finds no broken image or 404. |
| Profile icon | Signed out: the icon opens the **Sign In / Register Account** popup directly (no dropdown, no My Cart / Support links). Signed in: the small menu (My Account, Order Tracking, Transactions, Sign out — or Admin Dashboard for admins) remains, because it is the only way to reach those pages. |
| Cart consistency | One shared slide-over cart (`js/kg-shell.js`). The cart icon opens it on **every** page, including the cart dashboard, checkout, support, about and the iPhone pages. Only **View Cart** inside the popup goes to the cart dashboard, and **Checkout** goes to checkout (guests are asked to sign in first and then continue to checkout). Adding an item from an iPhone configurator also opens it, same as the landing page. The duplicate cart drawer and sign-in modal code was removed from `index.html`. |
| Sign-up password rule | The register form said “minimum 6” while the server rule is 8; it now says and enforces 8. |
