-- =====================================================================
-- OPTIONAL — DESTRUCTIVE. Only run this if you ALREADY ran the OLD schema
-- (the previous 001_*.sql migration) in this Supabase project and want a
-- clean start. It deletes every store table and all rows in them
-- (orders, carts, tickets, products, profiles). It does NOT delete your
-- Authentication users.
-- A brand-new project does not need this file.
-- =====================================================================
drop table if exists public.audit_log cascade;
drop table if exists public.support_tickets cascade;
drop table if exists public.inquiries cascade;
drop table if exists public.transactions cascade;
drop table if exists public.order_items cascade;
drop table if exists public.orders cascade;
drop table if exists public.wishlists cascade;
drop table if exists public.shopping_carts cascade;
drop table if exists public.carts cascade;
drop table if exists public.products cascade;
drop table if exists public.branches cascade;
drop table if exists public.profiles cascade;
drop sequence if exists public.product_id_seq;

-- Functions from the old schema and the new one (only these names are dropped).
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       'admin_sync_products','admin_update_store_order','admin_update_support_ticket','create_store_order',
       'handle_new_auth_user','handle_auth_user_email_change','is_store_admin','_require_admin','_protect_profile_columns',
       'save_my_cart','save_my_wishlist','save_support_ticket','touch_updated_at','update_my_profile','ensure_my_profile',
       'am_i_admin','place_order','cancel_my_order','_cancel_order','_audit','_log_product_change','_product_defaults',
       'admin_advance_order','admin_revert_order','admin_set_eta','admin_cancel_order','admin_set_payment_status',
       'admin_set_user_role','admin_set_user_active','admin_reply_ticket','admin_set_ticket_status')
  loop
    execute 'drop function if exists ' || r.sig || ' cascade';
  end loop;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_email_changed on auth.users;
