# Kate's Original Gadgets — storefront + admin dashboard (Supabase)

A static website (HTML + Tailwind + vanilla JS) with **Supabase** as the only database and login system.
Payments are **simulated** — no real money or card data is processed.

## Quick start

```bash
# 1. Do the Supabase steps in SETUP.md (≈15 min): create project, run supabase/01–03 SQL, set auth URLs.
# 2. Connect the site: either edit js/kg-config.js, or:
cp .env.example .env        # fill SUPABASE_URL and SUPABASE_ANON_KEY
npm run config              # writes js/kg-config.js

# 3. Run locally (Node 18+, no dependencies to install)
npm run dev                 # http://localhost:5173
npm run check               # static QA: broken links/images/leftover references
```

No build step: you can also host the folder on GitHub Pages, Netlify, etc. as-is.

## Features

**Storefront** — landing page, Shop All, Pre-Owned, iPhone configurators, search, wishlist, cart, checkout (pickup or delivery, simulated payment), order tracking with live stages, customer self-cancel while an order is still unpaid & unprocessed, transactions history, account/profile, password reset, support form.

**Admin dashboard** (`/admin/`) — overview KPIs, orders (advance / step back / ETA / cancel), payments (confirm / fail / refund), products & stock (add, edit, hide, delete, image upload), users (promote / demote admin, disable accounts), support inbox with replies, branches, and an activity log.

## How security works

| Layer | What it does |
|---|---|
| Supabase Auth | Sign-up, sign-in, sign-out, password recovery, sessions. |
| `profiles.role` | `customer` or `admin`. Set to customer on sign-up; only an admin (or the SQL editor) can change it. |
| Row Level Security | Every table has RLS. Customers read only their own rows; admins read everything. |
| `SECURITY DEFINER` functions | Checkout (`place_order`), cancel, and all admin actions run on the server and re-check ownership, role, stock and **prices** — the browser only sends item ids and quantities. |
| Admin page guard | `/admin/` renders only after `am_i_admin()` returns true from the server, re-checks every 5 minutes, and redirects everyone else. |

The browser only ever holds the **public** (anon/publishable) key. Never put the service_role key in this project.

## Folder structure

```
index.html, shop_all.html, … *.html   storefront pages (one shared header on every page)
admin/                                 admin dashboard (index.html, admin.js, admin.css)
js/kg-config.js                        Supabase URL + public key (generated from .env or edited by hand)
js/kg-core.js                          data layer: auth, catalog, cart, orders → Supabase
js/kg-shell.js  css/kg-shell.css       shared header, cart slide-over, sign-in/register popup, mobile menu, mega-menu, search, toasts, footer
js/kg-legacy.js                        add-to-cart bridge for the iPhone configurator pages
supabase/                              SQL: 00 reset (optional), 01 schema, 02–03 seed data, 04 verify
scripts/                               build-config.mjs, serve.mjs, check-site.mjs
.env.example  SETUP.md  CHANGES.md
```

## Where data lives

* **Supabase:** accounts, profiles, products, stock, branches, carts, wishlists, orders, items, payments, support tickets, audit log.
* **Browser (unavoidable):** the Supabase login session, and a guest cart/wishlist before sign-in (there is no account yet to save it to). It is merged into the account at sign-in.

## Notes & limitations

* The iPhone configurator pages (`product_buy.html`, `iphone*_buy.html`) still *display* their built-in prices. The cart and checkout always show and charge the **Supabase** price. If you change a variant price in the dashboard, update the number shown on its page too (or the customer will see the new price at the cart).
* No transactional e-mail is sent by the store; support replies are saved on the ticket (copy them to e-mail yourself). Auth e-mails use Supabase (configure SMTP before launch).
* The admin dashboard loads the latest 1,000 orders and 500 tickets.
* Deleting a customer in Supabase is blocked while they have orders (records are kept); use **Disable**.
