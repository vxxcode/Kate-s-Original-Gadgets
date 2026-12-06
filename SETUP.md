# Supabase setup guide — Kate's Original Gadgets

Follow these steps in order. Total time: about 15 minutes. You only need a browser.
Menu names inside Supabase move around from time to time; if you cannot find an item, use the dashboard's search box (top left) and the words in **bold** below.

> Payments in this store are **simulated**. No real money or card data is ever handled.

---

## 1. Create (or open) your Supabase project

1. Go to <https://supabase.com/dashboard> and sign in.
2. Click **New project** (or open your existing `kates-original-gadgets` project).
3. Name: `kates-original-gadgets` · choose a strong **Database password** (save it in a password manager) · Region: closest to the Philippines (e.g. *Southeast Asia – Singapore*) · Plan: Free.
4. Wait until the project says it is ready (1–2 minutes).

## 2. Run the SQL (tables, relationships, security, data)

Open **SQL Editor → New query**. For each file below: open it from the `supabase/` folder of this project, copy **all** of its text, paste it into the editor and click **Run**. Wait for “Success” before the next file.

| Order | File | What it does |
|---|---|---|
| (only if you ran the *old* schema before) | `00_reset_old_schema.sql` | Wipes the old store tables so you can start clean. **Deletes store data.** Skip on a new project. |
| 1 | `01_schema.sql` | Creates all tables, foreign keys, constraints, indexes, Row Level Security policies, the secure checkout/admin functions and the `product-images` storage bucket. |
| 2 | `02_seed_catalog.sql` | Adds the 8 branches and the 6 catalog products. |
| 3 | `03_seed_variants.sql` | Adds the 479 iPhone configurator variants (model × colour × storage) with their prices, so the **server** decides what customers pay. |
| 4 (optional) | `04_verify.sql` | Read-only checks. Run it query-by-query (select the query text, then Run) and compare with the comments. |

You can re-run `01`–`03` safely; existing rows are not duplicated.

## 3. Configure Authentication

Open **Authentication** in the left menu.

1. **URL Configuration**
   * **Site URL**: your live address. For GitHub Pages: `https://vxxcode.github.io/Kate-s-Original-Gadgets/`
     (for local-only testing use `http://localhost:5173`).
   * **Redirect URLs** → *Add URL* for each of these:
     * `https://vxxcode.github.io/Kate-s-Original-Gadgets/**`
     * `http://localhost:5173/**`
   These are needed so the password-reset and confirmation e-mails come back to your site.
2. **Sign In / Providers → Email**
   * Keep **Email** enabled.
   * **Confirm email**: leave ON for a real shop (customers must click the e-mail link). While you are only testing you may switch it OFF so new accounts can sign in immediately.
   * **Minimum password length**: set to **8** (the site also enforces 8).
3. **E-mail limits (free plan)**: Supabase’s built-in mailer is meant for testing and sends only a few e-mails per hour. Before launch, add your own provider under **Authentication → Emails → SMTP Settings** (Resend, Brevo, Gmail SMTP, etc.).

## 4. Connect the website to the project

1. Open **Project Settings → API** (or **API Keys**).
2. Copy:
   * **Project URL** — looks like `https://abcdxyz.supabase.co`
   * **Publishable key** (or the legacy **anon** key). This key is *meant* to be public; Row Level Security protects the data.
3. **Never** copy the **service_role / secret** key into the website. It bypasses all security.
4. Put the two values into the project — choose ONE way:

   **A. Edit the file (simplest, works for GitHub Pages)** — open `js/kg-config.js` and replace the two placeholders:
   ```js
   window.KG_SUPABASE_CONFIG = {
     url: 'https://abcdxyz.supabase.co',
     anonKey: 'YOUR-PUBLISHABLE-OR-ANON-KEY'
   };
   ```
   **B. Use an `.env` file** — copy `.env.example` to `.env`, fill `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then run `npm run config`. It writes `js/kg-config.js` for you (and refuses a service_role key).

## 5. Confirm Row Level Security is on

1. Open **Table Editor**. Every table (`profiles`, `branches`, `products`, `shopping_carts`, `wishlists`, `orders`, `order_items`, `transactions`, `support_tickets`, `audit_log`) must **not** show the red “RLS disabled” badge.
2. Or run query 1 and 4–5 of `04_verify.sql`: all ten tables show `rls_enabled = true`; anonymous users can run none of the checkout/admin functions and may only read `products` and `branches`.

You do not need to enable anything by hand — `01_schema.sql` already did.

## 6. Create the admin account and give it the admin role

Admin rights can **only** be granted from the SQL editor (or by an existing admin in the dashboard) — never from the website’s sign-up form.

1. Create the account, either:
   * on the live site / `npm run dev`: **Sign in → Create account** with Kate’s real e-mail and a strong password (confirm the e-mail if required), **or**
   * in Supabase: **Authentication → Users → Add user → Create new user**, enter e-mail + password and tick **Auto Confirm User**.
2. In **SQL Editor** run (use that e-mail):
   ```sql
   update public.profiles set role = 'admin' where email = 'kate@example.com';
   select email, role from public.profiles where role = 'admin';
   ```
   The second query must list the e-mail with role `admin`.
3. Add further admins later from the dashboard itself (**Users → Make admin**) — no SQL needed.

## 7. Test the database connection

1. Run locally: `npm run dev` and open <http://localhost:5173> (needs Node 18+; or just open the deployed site).
2. The page must load **without** the yellow “Setup required” bar or a red error bar. The home page now lists the 6 products from your database.
3. Open the browser console (F12) and run `KG.catalog.published().length` → `6` and `KG.STORES.length` → `8`.
4. Full shopping test: create a customer account → add a product → **Cart → Checkout** → place the order. Then, in Supabase **Table Editor**, open `orders`, `order_items` and `transactions`: your order must be there, and the product’s `stock` must have gone down by the quantity bought.

## 8. Verify that only admins can open the dashboard

Do these three checks:

1. **Signed out / customer:** open `/admin/` (e.g. `http://localhost:5173/admin/`).
   * Signed out → you see only an admin sign-in box and no data.
   * Signed in as a *customer* → you are redirected to the store with “That area is for admin accounts only.”
   * Typing a customer’s credentials into the admin sign-in box is rejected.
2. **Admin:** sign in with the admin account → the dashboard opens (Overview, Orders, Payments, Products & Stock, Users, Support Inbox, Branches, Activity Log).
3. **Database-level proof (cannot be bypassed by editing the page):** while signed in as a *customer*, open the console on the store and run:
   ```js
   await KG.client().rpc('admin_set_user_role', { p_user_id: KG.auth.currentUser().id, p_role: 'admin' })
   // → error: "Admin access required."
   (await KG.client().from('orders').select('*')).data.length   // → only YOUR orders
   (await KG.client().from('audit_log').select('*')).data.length // → 0
   ```

## 9. Publish on GitHub Pages (optional)

1. Push this folder to your repo `vxxcode/Kate-s-Original-Gadgets` (the `.gitignore` keeps `.env` out).
2. Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
3. Wait for the green check, then open `https://vxxcode.github.io/Kate-s-Original-Gadgets/`.
4. Make sure that exact address is in **Authentication → URL Configuration** (step 3).

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Yellow bar “Setup required” | `js/kg-config.js` still has the placeholders. Do step 4, then hard-refresh (Ctrl+F5). |
| Red bar / empty product list | SQL files not run, or run out of order. Run `01`, `02`, `03` again. Check **Logs → Postgres** for errors. |
| “Account created. Check your email…” | **Confirm email** is ON. Click the link, or switch it OFF for testing (step 3). |
| No password-reset e-mail | Free-plan e-mail limit, or the redirect URL is missing in step 3. |
| “Admin access required.” on every action | The account is not an admin yet — redo step 6. |
| Checkout says “no longer available” | The product is hidden or deleted, or the variant id is not in `products`. Run `03_seed_variants.sql`. |
| “Only N left in stock” | Working as designed; raise stock in **Admin → Products & Stock**. |
| Project “paused” | Free projects pause after about a week of inactivity. Click **Restore** in the dashboard. |
| Cannot delete a user in Supabase | The user has orders (kept for records). Use **Users → Disable** in the admin dashboard instead. |
