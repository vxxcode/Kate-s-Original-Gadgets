/*!
 * Kate's Original Gadgets — storefront data layer (kg-core.js)
 * -----------------------------------------------------------------
 * Single source of truth is Supabase. This file keeps a small in-memory
 * view of server data so existing pages can read synchronously, and every
 * mutation goes to Supabase (RLS + SECURITY DEFINER functions).
 *
 * Browser storage is used ONLY for:
 *   - the Supabase auth session (managed by supabase-js), and
 *   - a guest cart / wishlist before sign-in (there is no account to save to).
 * Orders, payments, accounts, stock and tickets are never stored locally.
 * All payments are SIMULATED.
 */
(function (w) {
  'use strict';

  var CFG = w.KG_SUPABASE_CONFIG || {};
  var configured = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(String(CFG.url || '').replace(/\/+$/, '')) &&
    !!CFG.anonKey && !/YOUR[-_]/i.test(String(CFG.url) + String(CFG.anonKey));

  var STAGES = ['Order Placed', 'Payment Confirmed', 'Preparing Order', 'Shipped', 'Out for Delivery', 'Delivered'];
  var PAY_STATUSES = ['Pending', 'Processing', 'Paid', 'Failed', 'Refunded'];
  var PAY_METHODS = {
    'e-wallet': 'GCash / Maya (simulated)',
    'card': 'Credit / Debit Card (simulated)',
    'bank': 'Bank Transfer (simulated)',
    'cod': 'COD / Store Pay (pay on receipt)'
  };
  var CATEGORY_IDS = ['smartphones', 'smartwatches', 'audio', 'tablets', 'accessories'];
  var CONDITIONS = ['Brand New', 'Grade A \u2013 Like New', 'Grade B \u2013 Good', 'Grade C \u2013 Fair'];
  var CONDITION_INFO = {
    'Brand New': { kind: 'new', desc: 'Brand new and unused.' },
    'Grade A \u2013 Like New': { kind: 'preowned', desc: 'Pre-owned with little to no signs of use.' },
    'Grade B \u2013 Good': { kind: 'preowned', desc: 'Pre-owned with light, visible signs of use such as minor scratches.' },
    'Grade C \u2013 Fair': { kind: 'preowned', desc: 'Pre-owned with noticeable cosmetic wear.' }
  };
  var SHIPPING_FEE = 150;   // display only; the server enforces the real fee
  var GUEST_CART = 'kg_guest_cart', GUEST_WISH = 'kg_guest_wishlist';

  /* ------------------------------------------------------------ helpers */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function peso(n) { return '\u20B1' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fmtDateTime(iso) { if (!iso) return '\u2014'; var d = new Date(iso); return isNaN(d) ? '\u2014' : d.toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function fmtDate(iso) { if (!iso) return '\u2014'; var d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T00:00:00') : new Date(iso); return isNaN(d) ? '\u2014' : d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }); }
  function same(a, b) { return String(a) === String(b); }
  function toId(v) { return /^\d+$/.test(String(v)) ? Number(v) : String(v); }
  function conditionKind(c) { return CONDITION_INFO[c] ? CONDITION_INFO[c].kind : (c === 'Brand New' ? 'new' : 'preowned'); }
  function conditionDesc(c) { return CONDITION_INFO[c] ? CONDITION_INFO[c].desc : (conditionKind(c) === 'new' ? 'Brand new and unused.' : 'Pre-owned.'); }
  function emit() { try { w.dispatchEvent(new CustomEvent('kg:change')); } catch (e) { /* old browsers */ } }
  function lsGet(key, fb) { try { var v = JSON.parse(w.localStorage.getItem(key)); return v == null ? fb : v; } catch (e) { return fb; } }
  function lsSet(key, v) { try { w.localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function errMsg(e) {
    var m = (e && (e.message || e.error_description || e.details)) || String(e || 'Something went wrong.');
    if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Could not reach the server. Check your internet connection and try again.';
    if (/JWT expired|invalid jwt/i.test(m)) return 'Your session expired. Please sign in again.';
    return m;
  }
  function log(label, e) { if (w.console && console.error) console.error('[Kate\'s Gadgets] ' + label + ':', e); }

  /* ------------------------------------------------------------ state */
  var client = null;
  var S = { user: null, catalog: [], cache: {}, branches: [], cart: [], wish: [], orders: [], txns: [], ready: false, error: null };
  var readyResolve, readyPromise = new Promise(function (r) { readyResolve = r; });
  var hydrateKey = null, hydratePromise = null, cartTimer = null, cartSaving = Promise.resolve();

  function mapProduct(p) {
    return { id: toId(p.id), sku: p.sku || '', kind: p.kind || 'catalog', name: p.name, category: p.category, price: Number(p.price), originalPrice: Number(p.original_price || 0),
      rating: Number(p.rating || 5), reviewsCount: Number(p.reviews_count || 0), image: p.image || 'kate1.jpg', condition: p.condition || 'Brand New',
      stock: Number(p.stock || 0), lowAt: Number(p.low_at == null ? 3 : p.low_at), status: p.status || 'published', badge: p.badge || '', description: p.description || '', specs: p.specs || '' };
  }
  var PRODUCT_COLS = 'id,sku,kind,name,category,price,original_price,rating,reviews_count,image,condition,stock,low_at,status,badge,description,specs';

  function mapBranch(b) { return { id: b.id, name: b.name, region: b.region, address: b.address, hours: b.hours, phone: b.phone, badge: b.badge, pickupTime: b.pickup_time, isDelivery: !!b.is_delivery }; }
  function mapOrder(r) {
    var t = Array.isArray(r.transactions) ? r.transactions[0] : r.transactions;
    return {
      id: r.id, userId: r.user_id, createdAt: r.created_at,
      customer: { name: r.customer_name, phone: r.customer_phone, email: r.customer_email, address: r.shipping_address },
      items: (r.order_items || []).slice().sort(function (a, b) { return a.id - b.id; }).map(function (i) { return { id: i.product_id, name: i.product_name, price: Number(i.unit_price), qty: i.quantity, image: i.image, condition: i.condition }; }),
      subtotal: Number(r.subtotal), shippingFee: Number(r.shipping_fee), total: Number(r.total), fulfillment: r.fulfillment, branch: r.branch,
      payment: { method: r.payment_method, label: r.payment_label }, txnId: t ? t.id : null,
      stageIndex: r.stage_index, stageHistory: Array.isArray(r.stage_history) ? r.stage_history : [], estimatedDelivery: r.estimated_delivery || null,
      cancelled: r.cancelled_at ? { at: r.cancelled_at, by: r.cancelled_by, reason: r.cancel_reason || '' } : null, restocked: !!r.restocked
    };
  }
  function mapTxn(t) {
    return { id: t.id, orderId: t.order_id, userId: t.user_id, amount: Number(t.amount), method: t.method, methodLabel: t.method_label || PAY_METHODS[t.method] || t.method,
      status: t.status, simulated: true, createdAt: t.created_at, history: Array.isArray(t.history) ? t.history : [] };
  }

  /* ------------------------------------------------------------ server calls */
  async function rpc(name, args) { var r = await client.rpc(name, args || {}); if (r.error) throw r.error; return r.data; }

  async function loadPublic() {
    var res = await Promise.all([
      client.from('products').select(PRODUCT_COLS).eq('kind', 'catalog').eq('status', 'published').order('id'),
      client.from('branches').select('*').eq('active', true).order('sort_order')
    ]);
    if (res[0].error) throw res[0].error;
    if (res[1].error) throw res[1].error;
    S.catalog = res[0].data.map(mapProduct).sort(function (a, b) { return Number(a.id) - Number(b.id) || String(a.name).localeCompare(b.name); });
    S.catalog.forEach(function (p) { S.cache[String(p.id)] = p; });
    S.branches = res[1].data.map(mapBranch);
  }

  async function ensureProducts(ids) {
    var need = (ids || []).map(String).filter(function (id, i, a) { return a.indexOf(id) === i && !S.cache[id]; });
    if (!need.length) return;
    var r = await client.from('products').select(PRODUCT_COLS).in('id', need);
    if (r.error) throw r.error;
    r.data.forEach(function (row) { var p = mapProduct(row); S.cache[String(p.id)] = p; });
  }
  // Refresh price/stock of every product that is currently in the cart.
  async function refreshCartProducts() {
    var ids = S.cart.map(function (l) { return String(l.id); });
    if (!ids.length) return;
    var r = await client.from('products').select(PRODUCT_COLS).in('id', ids);
    if (r.error) throw r.error;
    ids.forEach(function (id) { delete S.cache[id]; });
    r.data.forEach(function (row) { var p = mapProduct(row); S.cache[String(p.id)] = p; });
  }

  function cleanCart(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (l) {
      var id = l && (l.id != null ? l.id : l.productId), q = Math.floor(Number(l && (l.qty != null ? l.qty : l.quantity)));
      if (id == null || !(q > 0)) return;
      var ex = out.filter(function (o) { return same(o.id, id); })[0];
      if (ex) ex.qty = Math.min(99, ex.qty + q); else out.push({ id: toId(id), qty: Math.min(99, q) });
    });
    return out;
  }

  async function loadAccount(user) {
    var profile = await rpc('ensure_my_profile');
    if (!profile || profile.is_active === false) {
      await client.auth.signOut();
      clearAccount();
      var err = new Error('This account has been deactivated. Please contact support.'); err.code = 'inactive'; throw err;
    }
    S.user = { id: profile.id, name: profile.full_name || user.email, email: profile.email || user.email, role: profile.role === 'admin' ? 'admin' : 'customer',
      phone: profile.phone || '', address: profile.address || '', createdAt: profile.created_at };
    if (S.user.role === 'admin') { S.cart = []; S.wish = []; S.orders = []; S.txns = []; return; }

    var res = await Promise.all([
      client.from('shopping_carts').select('items').eq('user_id', user.id).maybeSingle(),
      client.from('wishlists').select('product_ids').eq('user_id', user.id).maybeSingle(),
      client.from('orders').select('*, order_items(*), transactions(*)').eq('user_id', user.id).order('created_at', { ascending: false })
    ]);
    res.forEach(function (x) { if (x.error) throw x.error; });
    var serverCart = cleanCart(res[0].data && res[0].data.items), guest = cleanCart(lsGet(GUEST_CART, []));
    guest.forEach(function (g) { var ex = serverCart.filter(function (m) { return same(m.id, g.id); })[0]; if (ex) ex.qty = Math.min(99, ex.qty + g.qty); else serverCart.push(g); });
    S.cart = serverCart;
    var sw = (res[1].data && Array.isArray(res[1].data.product_ids)) ? res[1].data.product_ids.map(Number) : [];
    lsGet(GUEST_WISH, []).forEach(function (id) { id = Number(id); if (id && sw.indexOf(id) < 0) sw.push(id); });
    S.wish = sw;
    S.orders = res[2].data.map(mapOrder);
    S.txns = res[2].data.map(function (r) { return Array.isArray(r.transactions) ? r.transactions[0] : r.transactions; }).filter(Boolean).map(mapTxn);
    await refreshCartProducts().catch(function (e) { log('Refresh cart products', e); });
    if (guest.length) { await saveCartNow(); try { w.localStorage.removeItem(GUEST_CART); } catch (e) { /* ignore */ } }
    if (lsGet(GUEST_WISH, []).length) { await rpc('save_my_wishlist', { p_product_ids: S.wish }); try { w.localStorage.removeItem(GUEST_WISH); } catch (e) { /* ignore */ } }
  }
  function clearAccount() {
    S.user = null; S.orders = []; S.txns = []; S.wish = lsGet(GUEST_WISH, []).map(Number); S.cart = cleanCart(lsGet(GUEST_CART, []));
  }
  async function hydrate(session) {
    var key = session && session.user ? session.user.id : 'guest';
    if (hydratePromise && hydrateKey === key) return hydratePromise;
    hydrateKey = key;
    hydratePromise = (async function () {
      try {
        await loadPublic();
        if (session && session.user) await loadAccount(session.user); else clearAccount();
        if (!session) await ensureProducts(S.cart.map(function (l) { return l.id; })).catch(function (e) { log('Load guest cart products', e); });
        S.error = null;
      } catch (e) {
        if (e && e.code === 'inactive') { S.error = e; }
        else { S.error = e; log('Hydrate', e); }
      } finally { hydratePromise = null; hydrateKey = null; emit(); }
    })();
    return hydratePromise;
  }

  /* ------------------------------------------------------------ auth */
  function currentUser() { return S.user ? Object.assign({}, S.user) : null; }
  function isAdmin(u) { u = (u === undefined) ? S.user : u; return !!(u && u.role === 'admin'); }
  function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }
  function needClient() { return client ? null : { ok: false, error: 'The store is not connected to Supabase yet. See SETUP.md.' }; }

  var auth = {
    currentUser: currentUser, isAdmin: isAdmin,
    login: async function (email, password) {
      var nc = needClient(); if (nc) return nc;
      email = String(email || '').trim().toLowerCase();
      if (!validEmail(email) || !password) return { ok: false, error: 'Enter your email and password.' };
      try {
        var r = await client.auth.signInWithPassword({ email: email, password: String(password) });
        if (r.error) return { ok: false, error: /invalid login/i.test(r.error.message) ? 'Incorrect email or password.' : r.error.message };
        await hydrate(r.data.session);
        if (!S.user) return { ok: false, error: (S.error && S.error.message) || 'Could not load your account.' };
        return { ok: true, user: currentUser() };
      } catch (e) { return { ok: false, error: errMsg(e) }; }
    },
    register: async function (input) {
      var nc = needClient(); if (nc) return nc;
      var name = String(input.name || '').trim(), email = String(input.email || '').trim().toLowerCase(), pw = String(input.password || '');
      if (name.length < 2) return { ok: false, error: 'Please enter your full name.' };
      if (!validEmail(email)) return { ok: false, error: 'Please enter a valid email address.' };
      if (pw.length < 8) return { ok: false, error: 'Password must be at least 8 characters.' };
      try {
        var r = await client.auth.signUp({ email: email, password: pw, options: { data: { full_name: name }, emailRedirectTo: new URL('index.html', w.location.href).toString() } });
        if (r.error) return { ok: false, error: r.error.message };
        if (r.data.user && Array.isArray(r.data.user.identities) && r.data.user.identities.length === 0) return { ok: false, error: 'An account with that email already exists. Please sign in.' };
        if (!r.data.session) return { ok: false, needsConfirmation: true, error: 'Account created. Check your email to confirm your address, then sign in.' };
        await hydrate(r.data.session);
        return { ok: true, user: currentUser() };
      } catch (e) { return { ok: false, error: errMsg(e) }; }
    },
    logout: async function () {
      try { if (client) await client.auth.signOut(); } catch (e) { log('Sign out', e); }
      clearAccount(); emit();
    },
    updateProfile: async function (patch) {
      if (!S.user) return { ok: false, error: 'Please sign in.' };
      var name = String(patch.name || '').trim();
      if (name.length < 2) return { ok: false, error: 'Please enter your full name.' };
      try {
        var p = await rpc('update_my_profile', { p_full_name: name, p_phone: String(patch.phone || ''), p_address: String(patch.address || '') });
        S.user.name = p.full_name; S.user.phone = p.phone; S.user.address = p.address; emit();
        return { ok: true };
      } catch (e) { return { ok: false, error: errMsg(e) }; }
    },
    changePassword: async function (oldPw, newPw) {
      if (!S.user) return { ok: false, error: 'Please sign in.' };
      if (String(newPw || '').length < 8) return { ok: false, error: 'New password must be at least 8 characters.' };
      try {
        var chk = await client.auth.signInWithPassword({ email: S.user.email, password: String(oldPw || '') });
        if (chk.error) return { ok: false, error: 'Current password is incorrect.' };
        var u = await client.auth.updateUser({ password: String(newPw) });
        if (u.error) return { ok: false, error: u.error.message };
        return { ok: true };
      } catch (e) { return { ok: false, error: errMsg(e) }; }
    },
    requestPasswordReset: async function (email) {
      var nc = needClient(); if (nc) return nc;
      email = String(email || '').trim().toLowerCase();
      if (!validEmail(email)) return { ok: false, error: 'Enter the email address for your account first.' };
      try {
        var target = new URL('reset-password.html', w.location.href); target.search = ''; target.hash = '';
        var r = await client.auth.resetPasswordForEmail(email, { redirectTo: target.toString() });
        return r.error ? { ok: false, error: r.error.message } : { ok: true };
      } catch (e) { return { ok: false, error: errMsg(e) }; }
    },
    updateRecoveredPassword: async function (newPassword) {
      var nc = needClient(); if (nc) return nc;
      if (String(newPassword || '').length < 8) return { ok: false, error: 'Password must be at least 8 characters.' };
      try {
        var s = await client.auth.getSession();
        if (!s.data || !s.data.session) return { ok: false, error: 'This password-reset link is expired or has already been used. Request a new link.' };
        var r = await client.auth.updateUser({ password: String(newPassword) });
        return r.error ? { ok: false, error: r.error.message } : { ok: true };
      } catch (e) { return { ok: false, error: errMsg(e) }; }
    }
  };

  /* ------------------------------------------------------------ catalog */
  var catalog = {
    all: function () { return S.catalog.slice(); },
    published: function () { return S.catalog.filter(function (p) { return p.status !== 'draft'; }); },
    get: function (id) { return S.cache[String(id)] || null; },
    ensure: async function (ids) { if (!client) return; await ensureProducts(ids); }
  };

  /* ------------------------------------------------------------ cart */
  function canShop() { return !isAdmin(); }
  function saveCartNow() {
    if (cartTimer) { clearTimeout(cartTimer); cartTimer = null; }
    if (!S.user) return Promise.resolve();
    var items = S.cart.map(function (l) { return { id: String(l.id), qty: l.qty }; });
    cartSaving = cartSaving.then(function () { return rpc('save_my_cart', { p_items: items }); }).catch(function (e) { log('Save cart', e); if (w.KG && KG.ui) KG.ui.toast('Could not save your cart: ' + errMsg(e), 'error'); });
    return cartSaving;
  }
  function persistCart() {
    if (S.user) { if (cartTimer) clearTimeout(cartTimer); cartTimer = setTimeout(saveCartNow, 400); }
    else lsSet(GUEST_CART, S.cart);
    emit();
  }
  function line(id) { return S.cart.filter(function (l) { return same(l.id, id); })[0]; }
  var cart = {
    count: function () { return S.cart.reduce(function (t, l) { return t + l.qty; }, 0); },
    detailed: function () {
      var lines = [], subtotal = 0, count = 0, issues = false;
      S.cart.forEach(function (l) {
        var p = S.cache[String(l.id)], issue = '';
        if (!p || p.status === 'draft') issue = 'unavailable'; else if (p.stock <= 0) issue = 'soldout'; else if (l.qty > p.stock) issue = 'over';
        var price = p ? p.price : 0, sub = issue ? 0 : price * l.qty;
        if (issue) issues = true; else subtotal += sub;
        count += l.qty;
        lines.push({ id: l.id, name: p ? p.name : 'Unavailable product', image: p ? p.image : 'kate1.jpg', condition: p ? p.condition : '', price: price, qty: l.qty, stock: p ? p.stock : 0, subtotal: sub, issue: issue });
      });
      return { lines: lines, subtotal: subtotal, count: count, hasIssues: issues };
    },
    add: function (id, qty) {
      if (!canShop()) return { ok: false, error: 'Admin accounts cannot place orders.' };
      qty = Math.max(1, Math.floor(Number(qty) || 1));
      var p = catalog.get(id);
      if (!p || p.status === 'draft') return { ok: false, error: 'This product is no longer available.' };
      if (p.stock <= 0) return { ok: false, error: p.name + ' is sold out.' };
      var ex = line(p.id), cur = ex ? ex.qty : 0;
      if (cur + qty > p.stock) return { ok: false, error: cur >= p.stock ? 'You already have all ' + p.stock + ' available in your cart.' : 'Only ' + p.stock + ' in stock (you have ' + cur + ' in your cart).' };
      if (ex) ex.qty += qty; else S.cart.push({ id: p.id, qty: qty });
      persistCart();
      return { ok: true, product: p, qty: cur + qty };
    },
    setQty: function (id, qty) {
      qty = Math.floor(Number(qty));
      var l = line(id); if (!l) return { ok: false, error: 'Item not in cart.' };
      if (!(qty > 0)) return cart.remove(id);
      var p = catalog.get(id);
      if (p && qty > p.stock) return { ok: false, error: 'Only ' + p.stock + ' in stock.' };
      l.qty = Math.min(99, qty); persistCart(); return { ok: true };
    },
    change: function (id, delta) { var l = line(id); return l ? cart.setQty(id, l.qty + delta) : { ok: false, error: 'Item not in cart.' }; },
    remove: function (id) { S.cart = S.cart.filter(function (l) { return !same(l.id, id); }); persistCart(); return { ok: true }; },
    clear: function () { S.cart = []; persistCart(); },
    reconcile: function () {
      var notes = [], out = [];
      S.cart.forEach(function (l) {
        var p = S.cache[String(l.id)];
        if (!p || p.status === 'draft') { notes.push('A product in your cart is no longer available and was removed.'); return; }
        if (p.stock <= 0) { notes.push(p.name + ' is sold out and was removed.'); return; }
        if (l.qty > p.stock) { notes.push(p.name + ' quantity reduced to ' + p.stock + ' (stock limit).'); l.qty = p.stock; }
        out.push(l);
      });
      if (notes.length) { S.cart = out; persistCart(); }
      return notes;
    },
    flush: function () { return S.user ? saveCartNow() : Promise.resolve(); }
  };

  var wishlist = {
    ids: function () { return S.wish.slice(); },
    has: function (id) { return S.wish.indexOf(Number(id)) > -1; },
    toggle: function (id) {
      id = Number(id); var i = S.wish.indexOf(id);
      if (i > -1) S.wish.splice(i, 1); else S.wish.push(id);
      if (S.user) rpc('save_my_wishlist', { p_product_ids: S.wish }).catch(function (e) { log('Save wishlist', e); if (w.KG && KG.ui) KG.ui.toast('Could not save your wishlist.', 'error'); });
      else lsSet(GUEST_WISH, S.wish);
      emit(); return { ok: true, added: i < 0 };
    }
  };

  /* ------------------------------------------------------------ orders */
  function byNewest(a, b) { return new Date(b.createdAt || 0) - new Date(a.createdAt || 0); }
  var orders = {
    place: async function (input) {
      if (!S.user) return { ok: false, error: 'Please sign in to place an order.' };
      var items = S.cart.map(function (l) { return { id: String(l.id), qty: l.qty }; });
      if (!items.length) return { ok: false, error: 'Your cart is empty.' };
      try {
        await saveCartNow();
        var res = await rpc('place_order', { p_input: Object.assign({}, input, { items: items }) });
        var fresh = await client.from('orders').select('*, order_items(*), transactions(*)').eq('id', res.orderId).single();
        if (fresh.error) throw fresh.error;
        var o = mapOrder(fresh.data), t = mapTxn(Array.isArray(fresh.data.transactions) ? fresh.data.transactions[0] : fresh.data.transactions);
        S.orders = [o].concat(S.orders.filter(function (x) { return x.id !== o.id; })); S.txns = [t].concat(S.txns.filter(function (x) { return x.id !== t.id; }));
        S.cart = []; emit();
        loadPublic().then(emit).catch(function (e) { log('Refresh stock', e); });
        return { ok: true, order: o, txn: t, duplicate: !!res.duplicate };
      } catch (e) {
        refreshCartProducts().then(emit).catch(function () { /* ignore */ });
        return { ok: false, error: errMsg(e) };
      }
    },
    cancel: async function (orderId, reason) {
      try { await rpc('cancel_my_order', { p_order_id: orderId, p_reason: reason || '' }); await api.refresh(); return { ok: true }; }
      catch (e) { return { ok: false, error: errMsg(e) }; }
    },
    mine: function () { return isAdmin() ? [] : S.orders.slice().sort(byNewest); },
    get: function (id) { return S.orders.filter(function (o) { return o.id === id; })[0] || null; }
  };
  var txns = {
    mine: function () { return isAdmin() ? [] : S.txns.slice().sort(byNewest); },
    get: function (id) { return S.txns.filter(function (t) { return t.id === id; })[0] || null; },
    forOrder: function (orderId) { return S.txns.filter(function (t) { return t.orderId === orderId; })[0] || null; }
  };

  /* ------------------------------------------------------------ support */
  var support = {
    submit: async function (ticket) {
      var nc = needClient(); if (nc) return nc;
      try { var id = await rpc('save_support_ticket', { p_ticket: ticket }); return { ok: true, id: id }; }
      catch (e) { return { ok: false, error: errMsg(e) }; }
    }
  };

  /* ------------------------------------------------------------ guards */
  var guardMode = null;
  function guard(mode) {
    guardMode = mode;
    var root = w.document.documentElement;
    root.style.visibility = 'hidden';
    return readyPromise.then(function () {
      var u = S.user, ok = false, to = 'index.html';
      if (!configured) { root.style.visibility = ''; return true; }   // show the setup banner instead of redirect loops
      if (mode === 'shopper') ok = true;
      else if (!u) { to = 'index.html?login=1&next=' + encodeURIComponent((w.location.pathname.split('/').pop() || '') + w.location.hash); }
      else if (u.role === 'admin') { to = 'admin/index.html'; }
      else ok = true;
      if (ok) root.style.visibility = ''; else w.location.replace(to);
      return ok;
    });
  }
  w.addEventListener('pageshow', function (e) { if (e.persisted && guardMode) guard(guardMode); });

  /* ------------------------------------------------------------ boot */
  var api = {
    configured: configured, STAGES: STAGES, PAY_STATUSES: PAY_STATUSES, PAY_METHODS: PAY_METHODS, SHIPPING_FEE: SHIPPING_FEE,
    CATEGORY_IDS: CATEGORY_IDS, CONDITIONS: CONDITIONS, CONDITION_INFO: CONDITION_INFO, conditionKind: conditionKind, conditionDesc: conditionDesc,
    util: { esc: esc, peso: peso, fmtDate: fmtDate, fmtDateTime: fmtDateTime, same: same, errMsg: errMsg },
    auth: auth, catalog: catalog, cart: cart, wishlist: wishlist, orders: orders, txns: txns, support: support,
    orderStatus: function (o) { return o.cancelled ? 'Cancelled' : STAGES[o.stageIndex]; },
    emit: emit, guard: guard, ui: {},
    ready: function () { return readyPromise; },
    client: function () { return client; },
    error: function () { return S.error; },
    refresh: async function () { if (!client) return; var s = await client.auth.getSession(); await hydrate(s.data.session); }
  };
  Object.defineProperty(api, 'STORES', { get: function () { return S.branches.slice(); } });
  w.KG = api;

  (async function boot() {
    if (!configured) { S.ready = true; readyResolve(false); emit(); return; }
    try {
      if (!w.supabase || !w.supabase.createClient) throw new Error('The Supabase library could not be loaded. Check your internet connection.');
      client = w.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      var s = await client.auth.getSession();
      await hydrate(s.data && s.data.session);
      client.auth.onAuthStateChange(function (event, session) {
        if (event === 'INITIAL_SESSION' || event === 'PASSWORD_RECOVERY') return;
        // Never await Supabase calls inside this callback (supabase-js deadlock): defer.
        setTimeout(function () {
          if (event === 'SIGNED_OUT') { clearAccount(); emit(); }
          else if (session && (event === 'SIGNED_IN' || event === 'USER_UPDATED') && !(S.user && S.user.id === session.user.id && event === 'SIGNED_IN')) hydrate(session);
        }, 0);
      });
    } catch (e) { S.error = e; log('Startup', e); }
    S.ready = true; readyResolve(true); emit();
  })();
})(window);
