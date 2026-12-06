-- =====================================================================
-- Kate's Original Gadgets — Supabase schema (clean install)
-- Run once in: Supabase Dashboard → SQL Editor → New query → Run.
-- Safe to re-run: every object uses IF NOT EXISTS / CREATE OR REPLACE.
-- Payments are SIMULATED. No card or wallet data is ever stored.
--
-- Security model
--   * Every table has Row Level Security (RLS) enabled.
--   * Browsers hold only the public (publishable/anon) key.
--   * Customers can READ only their own rows. All writes to orders,
--     payments and stock go through SECURITY DEFINER functions that
--     re-validate everything on the server (prices, stock, ownership).
--   * Admin = profiles.role = 'admin'. The role can only be granted by
--     an existing admin or from the SQL editor, never by a client.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

-- ---------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null unique,
  full_name   text not null default '',
  phone       text not null default '',
  address     text not null default '',
  role        text not null default 'customer' check (role in ('customer','admin')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Admin check used by every policy and admin function.
create or replace function public.is_store_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.is_active
  );
$$;

create or replace function public._require_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in.' using errcode = '28000';
  end if;
  if not public.is_store_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
end;
$$;

-- Defence in depth: even if a grant is ever widened, a non-admin JWT can
-- never change role / is_active. (auth.uid() is NULL in the SQL editor.)
create or replace function public._protect_profile_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active)
     and auth.uid() is not null and not public.is_store_admin() then
    raise exception 'Not allowed to change role or status.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public._protect_profile_columns();

-- Create the profile automatically on sign-up. The role is ALWAYS
-- 'customer' here; user-supplied metadata is never trusted for role.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(new.email,''), '@', 1)), 120)
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.handle_auth_user_email_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = coalesce(new.email, '') where id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function public.handle_auth_user_email_change();

-- Back-fill profiles for any auth users that already exist.
insert into public.profiles (id, email, full_name)
select u.id, coalesce(u.email,''), left(coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''), split_part(coalesce(u.email,''),'@',1)),120)
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- branches (pickup locations + home-delivery option)
-- ---------------------------------------------------------------------
create table if not exists public.branches (
  id           text primary key,
  name         text not null,
  region       text not null default '',
  address      text not null default '',
  hours        text not null default '',
  phone        text not null default '',
  badge        text not null default '',
  pickup_time  text not null default '',
  is_delivery  boolean not null default false,
  active       boolean not null default true,
  sort_order   integer not null default 0
);

-- ---------------------------------------------------------------------
-- products (managed catalog + purchasable iPhone configurator variants)
-- ---------------------------------------------------------------------
create sequence if not exists public.product_id_seq start 100;

create table if not exists public.products (
  id              text primary key default nextval('public.product_id_seq')::text,
  sku             text unique,
  kind            text not null default 'catalog' check (kind in ('catalog','variant')),
  name            text not null check (length(trim(name)) > 0),
  category        text not null default 'accessories'
                  check (category in ('smartphones','smartwatches','audio','tablets','accessories')),
  price           numeric(12,2) not null check (price > 0),
  original_price  numeric(12,2) not null default 0 check (original_price >= 0),
  rating          numeric(3,2) not null default 5 check (rating between 0 and 5),
  reviews_count   integer not null default 0 check (reviews_count >= 0),
  image           text not null default 'kate1.jpg',
  condition       text not null default 'Brand New',
  stock           integer not null default 0 check (stock >= 0),
  low_at          integer not null default 3 check (low_at >= 0),
  status          text not null default 'published' check (status in ('published','draft')),
  badge           text not null default '',
  description     text not null default '',
  specs           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists products_kind_status_idx on public.products (kind, status);
create index if not exists products_category_idx on public.products (category);

create or replace function public._product_defaults()
returns trigger language plpgsql as $$
begin
  if new.sku is null or new.sku = '' then
    new.sku := 'KOG-' || lpad(new.id, 3, '0');
  end if;
  return new;
end;
$$;
drop trigger if exists products_defaults on public.products;
create trigger products_defaults before insert on public.products
  for each row execute function public._product_defaults();
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- carts & wishlists (signed-in customers; guests keep a browser cart)
-- ---------------------------------------------------------------------
create table if not exists public.shopping_carts (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  updated_at  timestamptz not null default now()
);
create table if not exists public.wishlists (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  product_ids  jsonb not null default '[]'::jsonb check (jsonb_typeof(product_ids) = 'array'),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- orders, order_items, transactions
-- ---------------------------------------------------------------------
create table if not exists public.orders (
  id                  text primary key,
  user_id             uuid not null references public.profiles(id) on delete restrict,
  attempt_id          text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  stage_index         integer not null default 0 check (stage_index between 0 and 5),
  stage_history       jsonb not null default '[]'::jsonb,
  cancelled_at        timestamptz,
  cancelled_by        text,
  cancel_reason       text not null default '',
  restocked           boolean not null default false,
  customer_name       text not null,
  customer_phone      text not null,
  customer_email      text not null default '',
  shipping_address    text not null default '',
  fulfillment         text not null check (fulfillment in ('delivery','pickup')),
  branch              text not null default '',
  subtotal            numeric(12,2) not null check (subtotal >= 0),
  shipping_fee        numeric(12,2) not null default 0 check (shipping_fee >= 0),
  total               numeric(12,2) not null check (total >= 0),
  estimated_delivery  date,
  payment_method      text not null check (payment_method in ('e-wallet','card','bank','cod')),
  payment_label       text not null default '',
  unique (user_id, attempt_id)
);
create index if not exists orders_user_created_idx on public.orders (user_id, created_at desc);
create index if not exists orders_created_idx on public.orders (created_at desc);
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

create table if not exists public.order_items (
  id            bigint generated always as identity primary key,
  order_id      text not null references public.orders(id) on delete cascade,
  product_id    text references public.products(id) on delete set null,
  product_name  text not null,
  unit_price    numeric(12,2) not null check (unit_price >= 0),
  quantity      integer not null check (quantity > 0),
  image         text not null default '',
  condition     text not null default ''
);
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_items_product_idx on public.order_items (product_id);

create table if not exists public.transactions (
  id            text primary key,
  order_id      text not null unique references public.orders(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete restrict,
  amount        numeric(12,2) not null check (amount >= 0),
  method        text not null check (method in ('e-wallet','card','bank','cod')),
  method_label  text not null default '',
  status        text not null default 'Pending'
                check (status in ('Pending','Processing','Paid','Failed','Refunded')),
  simulated     boolean not null default true check (simulated = true),
  history       jsonb not null default '[]'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists transactions_user_created_idx on public.transactions (user_id, created_at desc);
drop trigger if exists transactions_touch on public.transactions;
create trigger transactions_touch before update on public.transactions
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- support tickets & audit log
-- ---------------------------------------------------------------------
create table if not exists public.support_tickets (
  id          text primary key,
  user_id     uuid references public.profiles(id) on delete set null,
  name        text not null,
  email       text not null,
  phone       text not null default '',
  concern     text not null default '',
  message     text not null,
  type        text not null default 'message' check (type in ('message','purchase')),
  status      text not null default 'new' check (status in ('new','replied','resolved')),
  replies     jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists support_tickets_created_idx on public.support_tickets (created_at desc);
create index if not exists support_tickets_user_idx on public.support_tickets (user_id);
drop trigger if exists support_tickets_touch on public.support_tickets;
create trigger support_tickets_touch before update on public.support_tickets
  for each row execute function public.touch_updated_at();

create table if not exists public.audit_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  actor_id     uuid,
  actor_email  text not null default '',
  action       text not null,
  entity       text not null default '',
  entity_id    text not null default '',
  detail       jsonb not null default '{}'::jsonb
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

create or replace function public._audit(p_action text, p_entity text, p_entity_id text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, actor_email, action, entity, entity_id, detail)
  values (auth.uid(), coalesce((select email from public.profiles where id = auth.uid()), ''), p_action, p_entity, p_entity_id, coalesce(p_detail, '{}'::jsonb));
end;
$$;

-- Product edits made through the dashboard are logged automatically.
create or replace function public._log_product_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return coalesce(new, old); end if;   -- SQL editor / seeding
  if tg_op = 'DELETE' then
    perform public._audit('product.delete', 'product', old.id, jsonb_build_object('name', old.name));
    return old;
  elsif tg_op = 'INSERT' then
    perform public._audit('product.create', 'product', new.id, jsonb_build_object('name', new.name, 'price', new.price, 'stock', new.stock));
    return new;
  else
    if (new.price, new.stock, new.status, new.name) is distinct from (old.price, old.stock, old.status, old.name) then
      perform public._audit('product.update', 'product', new.id,
        jsonb_build_object('name', new.name, 'price', new.price, 'stock', new.stock, 'status', new.status,
                           'old_price', old.price, 'old_stock', old.stock));
    end if;
    return new;
  end if;
end;
$$;
drop trigger if exists products_audit on public.products;
create trigger products_audit after insert or update or delete on public.products
  for each row execute function public._log_product_change();

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.profiles       enable row level security;
alter table public.branches       enable row level security;
alter table public.products       enable row level security;
alter table public.shopping_carts enable row level security;
alter table public.wishlists      enable row level security;
alter table public.orders         enable row level security;
alter table public.order_items    enable row level security;
alter table public.transactions   enable row level security;
alter table public.support_tickets enable row level security;
alter table public.audit_log      enable row level security;

-- Start from zero privileges, then grant only what each role needs.
revoke all on public.profiles, public.branches, public.products, public.shopping_carts, public.wishlists,
              public.orders, public.order_items, public.transactions, public.support_tickets, public.audit_log
  from anon, authenticated;

grant select on public.branches, public.products to anon, authenticated;
grant select on public.profiles, public.orders, public.order_items, public.transactions,
                public.support_tickets, public.audit_log to authenticated;
grant select, insert, update, delete on public.shopping_carts, public.wishlists to authenticated;
-- Admin catalog/branch editing (still gated by RLS to admins only).
grant insert, update, delete on public.products, public.branches to authenticated;
grant usage on sequence public.product_id_seq to authenticated;

-- profiles: own row, or everyone for admins. No direct writes.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_store_admin());

-- branches
drop policy if exists branches_select on public.branches;
create policy branches_select on public.branches for select to anon, authenticated
  using (active or public.is_store_admin());
drop policy if exists branches_admin_write on public.branches;
create policy branches_admin_write on public.branches for all to authenticated
  using (public.is_store_admin()) with check (public.is_store_admin());

-- products: published rows are public; drafts and all writes are admin-only.
drop policy if exists products_select on public.products;
create policy products_select on public.products for select to anon, authenticated
  using (status = 'published' or public.is_store_admin());
drop policy if exists products_admin_write on public.products;
create policy products_admin_write on public.products for all to authenticated
  using (public.is_store_admin()) with check (public.is_store_admin());

-- carts & wishlists: private to the owner.
drop policy if exists carts_owner on public.shopping_carts;
create policy carts_owner on public.shopping_carts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists wishlists_owner on public.wishlists;
create policy wishlists_owner on public.wishlists for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- orders / items / transactions: owner or admin can READ. Nobody writes directly.
drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_store_admin());
drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_store_admin())));
drop policy if exists transactions_select on public.transactions;
create policy transactions_select on public.transactions for select to authenticated
  using (user_id = auth.uid() or public.is_store_admin());

-- support tickets: owner or admin can read; creation/replies via functions.
drop policy if exists tickets_select on public.support_tickets;
create policy tickets_select on public.support_tickets for select to authenticated
  using (user_id = auth.uid() or public.is_store_admin());

-- audit log: admin read only.
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated
  using (public.is_store_admin());

-- =====================================================================
-- Customer functions
-- =====================================================================
create or replace function public.am_i_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_store_admin();
$$;

create or replace function public.ensure_my_profile()
returns public.profiles language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  insert into public.profiles (id, email, full_name)
  select u.id, coalesce(u.email,''), left(coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'),''), split_part(coalesce(u.email,''),'@',1)),120)
  from auth.users u where u.id = auth.uid()
  on conflict (id) do nothing;
  select * into v from public.profiles where id = auth.uid();
  return v;
end;
$$;

create or replace function public.update_my_profile(p_full_name text, p_phone text, p_address text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if length(trim(coalesce(p_full_name,''))) < 2 then raise exception 'Please enter your full name.'; end if;
  update public.profiles
     set full_name = left(trim(p_full_name), 120),
         phone     = left(trim(coalesce(p_phone,'')), 40),
         address   = left(trim(coalesce(p_address,'')), 400)
   where id = auth.uid()
  returning * into v;
  return v;
end;
$$;

create or replace function public.save_my_cart(p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if jsonb_typeof(coalesce(p_items,'[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items,'[]'::jsonb)) > 100 then
    raise exception 'Invalid cart.';
  end if;
  insert into public.shopping_carts (user_id, items) values (auth.uid(), coalesce(p_items,'[]'::jsonb))
  on conflict (user_id) do update set items = excluded.items, updated_at = now();
end;
$$;

create or replace function public.save_my_wishlist(p_product_ids jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  if jsonb_typeof(coalesce(p_product_ids,'[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_product_ids,'[]'::jsonb)) > 200 then
    raise exception 'Invalid wishlist.';
  end if;
  insert into public.wishlists (user_id, product_ids) values (auth.uid(), coalesce(p_product_ids,'[]'::jsonb))
  on conflict (user_id) do update set product_ids = excluded.product_ids, updated_at = now();
end;
$$;

-- Internal: cancel an order, restock items once, and settle the payment record.
create or replace function public._cancel_order(p_order_id text, p_by text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_o public.orders; v_t public.transactions; v_new text;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if not v_o.restocked then
    update public.products p set stock = p.stock + s.qty
      from (select product_id, sum(quantity)::int as qty from public.order_items
             where order_id = p_order_id and product_id is not null group by product_id) s
     where p.id = s.product_id;
  end if;
  update public.orders
     set cancelled_at = now(), cancelled_by = p_by, cancel_reason = left(coalesce(p_reason,''), 300), restocked = true
   where id = p_order_id;
  select * into v_t from public.transactions where order_id = p_order_id for update;
  if found and v_t.status not in ('Failed','Refunded') then
    v_new := case when v_t.status = 'Paid' then 'Refunded' else 'Failed' end;
    update public.transactions
       set status = v_new,
           history = history || jsonb_build_array(jsonb_build_object(
             'status', v_new, 'at', now(), 'by', p_by,
             'note', 'Order cancelled' || case when coalesce(p_reason,'') <> '' then ': ' || p_reason else '' end))
     where id = v_t.id;
  end if;
end;
$$;

-- Server-authoritative checkout. The browser sends ONLY item ids and
-- quantities plus contact details. Prices, stock, shipping, totals, ids and
-- the initial payment status are all decided here, inside one transaction.
create or replace function public.place_order(p_input jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid     uuid := auth.uid();
  v_prof    public.profiles;
  v_name    text := trim(coalesce(p_input->>'name',''));
  v_phone   text := trim(coalesce(p_input->>'phone',''));
  v_email   text := trim(coalesce(p_input->>'email',''));
  v_ful     text := coalesce(p_input->>'fulfillment','');
  v_addr    text := trim(coalesce(p_input->>'address',''));
  v_method  text := coalesce(p_input->>'paymentMethod','');
  v_attempt text := nullif(trim(coalesce(p_input->>'attemptId','')), '');
  v_branch  public.branches;
  v_bname   text := 'Home Delivery';
  v_exist   public.orders;
  v_line    record;
  v_prod    public.products;
  v_items   jsonb := '[]'::jsonb;
  v_sub     numeric(12,2) := 0;
  v_ship    numeric(12,2) := 0;
  v_total   numeric(12,2);
  v_oid     text;
  v_tid     text;
  v_status  text;
  v_label   text;
  v_tries   integer := 0;
  v_now     timestamptz := now();
begin
  if v_uid is null then raise exception 'Please sign in to place an order.' using errcode = '28000'; end if;
  select * into v_prof from public.profiles where id = v_uid;
  if not found or not v_prof.is_active then raise exception 'This account cannot place orders.'; end if;
  if v_prof.role = 'admin' then raise exception 'Admin accounts cannot place orders.'; end if;

  if length(v_name) < 2 then raise exception 'Please enter your full name.'; end if;
  if length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 7 then raise exception 'Please enter a valid mobile number.'; end if;
  if v_email <> '' and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'Please enter a valid email address.'; end if;
  if v_ful not in ('delivery','pickup') then raise exception 'Please choose pickup or delivery.'; end if;
  if v_ful = 'delivery' and length(v_addr) < 8 then raise exception 'Please enter your complete shipping address.'; end if;

  v_label := case v_method
    when 'e-wallet' then 'GCash / Maya (simulated)'
    when 'card'     then 'Credit / Debit Card (simulated)'
    when 'bank'     then 'Bank Transfer (simulated)'
    when 'cod'      then 'COD / Store Pay (pay on receipt)'
    else null end;
  if v_label is null then raise exception 'Please choose a payment method.'; end if;

  if v_ful = 'pickup' then
    select * into v_branch from public.branches
     where id = p_input->>'branchId' and active and not is_delivery;
    if not found then raise exception 'Please choose a pickup branch.'; end if;
    v_bname := v_branch.name;
  else
    v_ship := 150;     -- fixed home-delivery fee
    v_addr := left(v_addr, 400);
  end if;

  -- Idempotency: a repeated click / refresh returns the same order.
  if v_attempt is not null then
    select * into v_exist from public.orders where user_id = v_uid and attempt_id = v_attempt;
    if found then
      return jsonb_build_object('orderId', v_exist.id, 'txnId', (select id from public.transactions where order_id = v_exist.id), 'duplicate', true);
    end if;
  end if;

  if coalesce(jsonb_typeof(p_input->'items'), '') <> 'array'
     or jsonb_array_length(p_input->'items') = 0
     or jsonb_array_length(p_input->'items') > 50 then
    raise exception 'Your cart is empty.';
  end if;

  -- Lock products in id order (prevents deadlocks), validate, price, reserve stock.
  for v_line in
    select e->>'id' as id, sum(coalesce((e->>'qty')::int, 0)) as qty
      from jsonb_array_elements(p_input->'items') e
     group by 1 order by 1
  loop
    if v_line.qty < 1 or v_line.qty > 99 then raise exception 'Invalid item quantity.'; end if;
    select * into v_prod from public.products where id = v_line.id for update;
    if not found or v_prod.status <> 'published' then
      raise exception 'A product in your cart is no longer available.';
    end if;
    if v_prod.stock < v_line.qty then
      raise exception 'Only % left in stock for %.', v_prod.stock, v_prod.name;
    end if;
    update public.products set stock = stock - v_line.qty where id = v_prod.id;
    v_sub := v_sub + v_prod.price * v_line.qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'id', v_prod.id, 'name', v_prod.name, 'price', v_prod.price, 'qty', v_line.qty,
      'image', v_prod.image, 'condition', v_prod.condition));
  end loop;
  v_total := v_sub + v_ship;

  loop
    v_oid := 'KOG-' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.orders where id = v_oid);
    v_tries := v_tries + 1;
    if v_tries > 25 then raise exception 'Could not allocate an order number. Please retry.'; end if;
  end loop;
  v_tid := 'TXN-' || to_char(v_now, 'YYYYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
  v_status := case when v_method = 'cod' then 'Pending' else 'Processing' end;

  insert into public.orders (id, user_id, attempt_id, created_at, stage_history, customer_name, customer_phone, customer_email,
                             shipping_address, fulfillment, branch, subtotal, shipping_fee, total, payment_method, payment_label)
  values (v_oid, v_uid, v_attempt, v_now,
          jsonb_build_array(jsonb_build_object('stage', 0, 'label', 'Order Placed', 'at', v_now, 'by', v_uid)),
          left(v_name,120), left(v_phone,40), left(v_email,200),
          case when v_ful = 'delivery' then v_addr else '' end, v_ful, v_bname, v_sub, v_ship, v_total, v_method, v_label);

  insert into public.order_items (order_id, product_id, product_name, unit_price, quantity, image, condition)
  select v_oid, i->>'id', i->>'name', (i->>'price')::numeric, (i->>'qty')::int, i->>'image', i->>'condition'
    from jsonb_array_elements(v_items) i;

  insert into public.transactions (id, order_id, user_id, amount, method, method_label, status, history, created_at)
  values (v_tid, v_oid, v_uid, v_total, v_method, v_label, v_status,
          jsonb_build_array(jsonb_build_object('status', v_status, 'at', v_now, 'by', v_uid,
            'note', case when v_method = 'cod' then 'Order placed – pay on receipt (simulated)'
                         else 'Simulated payment submitted – awaiting staff confirmation' end)),
          v_now);

  insert into public.shopping_carts (user_id, items) values (v_uid, '[]'::jsonb)
  on conflict (user_id) do update set items = '[]'::jsonb, updated_at = now();

  return jsonb_build_object('orderId', v_oid, 'txnId', v_tid, 'duplicate', false);
end;
$$;

-- A customer may cancel while the order is still "Order Placed" and unpaid.
create or replace function public.cancel_my_order(p_order_id text, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_o public.orders; v_t public.transactions;
begin
  if auth.uid() is null then raise exception 'Please sign in.' using errcode = '28000'; end if;
  select * into v_o from public.orders where id = p_order_id and user_id = auth.uid() for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.cancelled_at is not null then raise exception 'This order is already cancelled.'; end if;
  if v_o.stage_index > 0 then raise exception 'This order is already being processed. Please contact support to cancel it.'; end if;
  select * into v_t from public.transactions where order_id = p_order_id;
  if found and v_t.status = 'Paid' then raise exception 'A paid order cannot be cancelled online. Please contact support.'; end if;
  perform public._cancel_order(p_order_id, auth.uid()::text, coalesce(nullif(trim(p_reason),''), 'Cancelled by customer'));
end;
$$;

-- Anyone (including guests) may submit a support ticket; the server validates it.
create or replace function public.save_support_ticket(p_ticket jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare v_id text; v_name text; v_email text; v_msg text; v_type text; v_tries integer := 0;
begin
  v_name  := left(trim(coalesce(p_ticket->>'name','')), 120);
  v_email := left(trim(coalesce(p_ticket->>'email','')), 200);
  v_msg   := left(trim(coalesce(p_ticket->>'message','')), 4000);
  v_type  := case when p_ticket->>'type' = 'purchase' then 'purchase' else 'message' end;
  if length(v_name) < 2 then raise exception 'Please enter your name.'; end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'Please enter a valid email address.'; end if;
  if length(v_msg) < 5 then raise exception 'Please describe your inquiry.'; end if;
  loop
    v_id := 'Q' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text || lpad((floor(random()*100))::int::text, 2, '0');
    exit when not exists (select 1 from public.support_tickets where id = v_id);
    v_tries := v_tries + 1;
    if v_tries > 10 then raise exception 'Please retry.'; end if;
  end loop;
  insert into public.support_tickets (id, user_id, name, email, phone, concern, message, type)
  values (v_id, auth.uid(), v_name, v_email, left(trim(coalesce(p_ticket->>'phone','')), 40),
          left(trim(coalesce(p_ticket->>'concern','')), 120), v_msg, v_type);
  return v_id;
end;
$$;

-- =====================================================================
-- Admin functions (every one starts with _require_admin())
-- =====================================================================
create or replace function public.admin_advance_order(p_order_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_o public.orders; v_t public.transactions; v_next integer;
  v_labels text[] := array['Order Placed','Payment Confirmed','Preparing Order','Shipped','Out for Delivery','Delivered'];
begin
  perform public._require_admin();
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.cancelled_at is not null then raise exception 'This order is cancelled.'; end if;
  if v_o.stage_index >= 5 then raise exception 'This order is already delivered.'; end if;
  select * into v_t from public.transactions where order_id = p_order_id for update;
  v_next := v_o.stage_index + 1;
  if v_next = 1 and v_t.status <> 'Paid' and v_t.method <> 'cod' then
    raise exception 'Confirm the simulated payment first.';
  end if;
  if v_next = 5 and v_t.status <> 'Paid' then
    if v_t.method = 'cod' then
      update public.transactions set status = 'Paid',
        history = history || jsonb_build_array(jsonb_build_object('status','Paid','at',now(),'by',auth.uid(),'note','Cash collected on receipt (simulated)'))
       where id = v_t.id;
    else
      raise exception 'Payment is not confirmed.';
    end if;
  end if;
  update public.orders set stage_index = v_next,
    stage_history = stage_history || jsonb_build_array(jsonb_build_object('stage', v_next, 'label', v_labels[v_next + 1], 'at', now(), 'by', auth.uid()))
   where id = p_order_id;
  perform public._audit('order.advance', 'order', p_order_id, jsonb_build_object('stage', v_next));
end;
$$;

create or replace function public.admin_revert_order(p_order_id text)
returns void language plpgsql security definer set search_path = public as $$
declare v_o public.orders;
begin
  perform public._require_admin();
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.cancelled_at is not null then raise exception 'This order is cancelled.'; end if;
  if v_o.stage_index <= 0 then raise exception 'Already at the first stage.'; end if;
  update public.orders set stage_index = v_o.stage_index - 1,
    stage_history = coalesce((select jsonb_agg(h) from jsonb_array_elements(v_o.stage_history) h
                               where (h->>'stage')::int <> v_o.stage_index), '[]'::jsonb)
   where id = p_order_id;
  perform public._audit('order.revert', 'order', p_order_id, jsonb_build_object('stage', v_o.stage_index - 1));
end;
$$;

create or replace function public.admin_set_eta(p_order_id text, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare v_o public.orders;
begin
  perform public._require_admin();
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.cancelled_at is not null then raise exception 'This order is cancelled.'; end if;
  if p_date is not null and p_date < v_o.created_at::date then raise exception 'The estimate cannot be before the order date.'; end if;
  update public.orders set estimated_delivery = p_date where id = p_order_id;
  perform public._audit('order.eta', 'order', p_order_id, jsonb_build_object('eta', p_date));
end;
$$;

create or replace function public.admin_cancel_order(p_order_id text, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_o public.orders;
begin
  perform public._require_admin();
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_o.cancelled_at is not null then raise exception 'Already cancelled.'; end if;
  if v_o.stage_index >= 5 then raise exception 'Delivered orders cannot be cancelled.'; end if;
  perform public._cancel_order(p_order_id, auth.uid()::text, p_reason);
  perform public._audit('order.cancel', 'order', p_order_id, jsonb_build_object('reason', p_reason));
end;
$$;

create or replace function public.admin_set_payment_status(p_txn_id text, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_t public.transactions; v_o public.orders; v_allowed text[];
begin
  perform public._require_admin();
  select * into v_t from public.transactions where id = p_txn_id for update;
  if not found then raise exception 'Transaction not found.'; end if;
  select * into v_o from public.orders where id = v_t.order_id for update;
  v_allowed := case v_t.status
    when 'Pending'    then array['Processing','Paid','Failed']
    when 'Processing' then array['Pending','Paid','Failed']
    when 'Paid'       then array['Refunded']
    else array[]::text[] end;
  if not (p_status = any (v_allowed)) then
    raise exception 'A % payment cannot be changed to %.', v_t.status, p_status;
  end if;
  if p_status in ('Failed','Refunded') then
    if v_o.cancelled_at is not null or v_o.stage_index >= 5 then
      update public.transactions set status = p_status,
        history = history || jsonb_build_array(jsonb_build_object('status',p_status,'at',now(),'by',auth.uid(),'note',coalesce(nullif(p_note,''),'Updated by staff')))
       where id = p_txn_id;
    else
      perform public._cancel_order(v_o.id, auth.uid()::text, 'Payment ' || lower(p_status));
    end if;
  else
    update public.transactions set status = p_status,
      history = history || jsonb_build_array(jsonb_build_object('status',p_status,'at',now(),'by',auth.uid(),
        'note', coalesce(nullif(p_note,''), case when p_status = 'Paid' then 'Simulated payment confirmed by staff' else '' end)))
     where id = p_txn_id;
    if p_status = 'Paid' and v_o.cancelled_at is null and v_o.stage_index = 0 then
      update public.orders set stage_index = 1,
        stage_history = stage_history || jsonb_build_array(jsonb_build_object('stage',1,'label','Payment Confirmed','at',now(),'by',auth.uid()))
       where id = v_o.id;
    end if;
  end if;
  perform public._audit('payment.' || lower(p_status), 'transaction', p_txn_id, jsonb_build_object('order', v_o.id));
end;
$$;

create or replace function public.admin_set_user_role(p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_role not in ('customer','admin') then raise exception 'Unknown role.'; end if;
  if p_user_id = auth.uid() then raise exception 'You cannot change your own role.'; end if;
  update public.profiles set role = p_role where id = p_user_id;
  if not found then raise exception 'User not found.'; end if;
  perform public._audit('user.role', 'user', p_user_id::text, jsonb_build_object('role', p_role));
end;
$$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_user_id = auth.uid() then raise exception 'You cannot deactivate your own account.'; end if;
  update public.profiles set is_active = p_active where id = p_user_id;
  if not found then raise exception 'User not found.'; end if;
  perform public._audit(case when p_active then 'user.activate' else 'user.deactivate' end, 'user', p_user_id::text);
end;
$$;

create or replace function public.admin_reply_ticket(p_ticket_id text, p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if length(trim(coalesce(p_text,''))) < 1 then raise exception 'Write a reply first.'; end if;
  update public.support_tickets
     set replies = replies || jsonb_build_array(jsonb_build_object('at', now(), 'by', auth.uid(), 'text', left(trim(p_text), 4000))),
         status = 'replied'
   where id = p_ticket_id;
  if not found then raise exception 'Ticket not found.'; end if;
  perform public._audit('ticket.reply', 'ticket', p_ticket_id);
end;
$$;

create or replace function public.admin_set_ticket_status(p_ticket_id text, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_status not in ('new','replied','resolved') then raise exception 'Unknown status.'; end if;
  update public.support_tickets set status = p_status where id = p_ticket_id;
  if not found then raise exception 'Ticket not found.'; end if;
  perform public._audit('ticket.status', 'ticket', p_ticket_id, jsonb_build_object('status', p_status));
end;
$$;

-- =====================================================================
-- Function privileges: nothing is executable by default.
-- =====================================================================
revoke all on function
  public.is_store_admin(), public._require_admin(), public._protect_profile_columns(),
  public.handle_new_auth_user(), public.handle_auth_user_email_change(), public._audit(text,text,text,jsonb),
  public._log_product_change(), public._cancel_order(text,text,text), public.am_i_admin(),
  public.ensure_my_profile(), public.update_my_profile(text,text,text), public.save_my_cart(jsonb),
  public.save_my_wishlist(jsonb), public.place_order(jsonb), public.cancel_my_order(text,text),
  public.save_support_ticket(jsonb), public.admin_advance_order(text), public.admin_revert_order(text),
  public.admin_set_eta(text,date), public.admin_cancel_order(text,text), public.admin_set_payment_status(text,text,text),
  public.admin_set_user_role(uuid,text), public.admin_set_user_active(uuid,boolean),
  public.admin_reply_ticket(text,text), public.admin_set_ticket_status(text,text)
  from public, anon, authenticated;

-- RLS policies call is_store_admin() as the querying role, so it must stay executable.
grant execute on function public.is_store_admin() to anon, authenticated;
grant execute on function public.am_i_admin() to authenticated;
grant execute on function public.ensure_my_profile() to authenticated;
grant execute on function public.update_my_profile(text,text,text) to authenticated;
grant execute on function public.save_my_cart(jsonb) to authenticated;
grant execute on function public.save_my_wishlist(jsonb) to authenticated;
grant execute on function public.place_order(jsonb) to authenticated;
grant execute on function public.cancel_my_order(text,text) to authenticated;
grant execute on function public.save_support_ticket(jsonb) to anon, authenticated;
grant execute on function public.admin_advance_order(text) to authenticated;
grant execute on function public.admin_revert_order(text) to authenticated;
grant execute on function public.admin_set_eta(text,date) to authenticated;
grant execute on function public.admin_cancel_order(text,text) to authenticated;
grant execute on function public.admin_set_payment_status(text,text,text) to authenticated;
grant execute on function public.admin_set_user_role(uuid,text) to authenticated;
grant execute on function public.admin_set_user_active(uuid,boolean) to authenticated;
grant execute on function public.admin_reply_ticket(text,text) to authenticated;
grant execute on function public.admin_set_ticket_status(text,text) to authenticated;

-- =====================================================================
-- Storage: public product images, admin-only uploads
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif'];

drop policy if exists "product images public read" on storage.objects;
create policy "product images public read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'product-images');
drop policy if exists "product images admin insert" on storage.objects;
create policy "product images admin insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_store_admin());
drop policy if exists "product images admin update" on storage.objects;
create policy "product images admin update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_store_admin())
  with check (bucket_id = 'product-images' and public.is_store_admin());
drop policy if exists "product images admin delete" on storage.objects;
create policy "product images admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_store_admin());
