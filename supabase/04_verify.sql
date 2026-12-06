-- =====================================================================
-- Verification: run in the SQL editor after 01–03 (read-only checks).
-- Each query should return the result described in its comment.
-- =====================================================================

-- 1) Every table must have RLS enabled (expect 10 rows, all rls_enabled = true)
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and c.relname in ('profiles','branches','products','shopping_carts','wishlists','orders','order_items','transactions','support_tickets','audit_log')
order by 1;

-- 2) Seed data present (expect: branches 8, catalog 6, variants 479)
select (select count(*) from public.branches) as branches,
       (select count(*) from public.products where kind = 'catalog') as catalog,
       (select count(*) from public.products where kind = 'variant') as variants;

-- 3) Admin accounts (expect: at least 1 after you complete SETUP.md step 6)
select email, role, is_active from public.profiles where role = 'admin';

-- 4) Anonymous visitors must NOT be able to run admin / checkout functions (expect: all false)
select p.proname as function_name,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_run
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('place_order','admin_advance_order','admin_set_user_role','admin_cancel_order','admin_set_payment_status','cancel_my_order','save_my_cart')
order by 1;

-- 5) Anonymous visitors must have NO table privileges except reading products/branches (expect: only those 2 rows)
select table_name, string_agg(privilege_type, ', ') as anon_privileges
from information_schema.role_table_grants
where grantee = 'anon' and table_schema = 'public'
group by 1 order by 1;

-- 6) Simulate a NORMAL CUSTOMER. Expect: orders_visible = only their own, admin_check = false.
--    Replace the UUID with the id of any non-admin user from the Authentication → Users page.
begin;
  set local role authenticated;
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000000', 'role', 'authenticated')::text, true);
  select public.am_i_admin() as admin_check;                       -- expect false
  select count(*) as profiles_visible from public.profiles;         -- expect 0 (or 1 for a real user id)
  select count(*) as audit_rows_visible from public.audit_log;      -- expect 0
rollback;
