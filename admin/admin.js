/*!
 * Kate's Original Gadgets — Admin Dashboard
 * Access control (defence in depth):
 *   1. The dashboard HTML is rendered only after the SERVER confirms the role
 *      via rpc('am_i_admin') — nothing local is trusted.
 *   2. Non-admin sessions are redirected to the storefront.
 *   3. Every read and write is enforced again by Postgres Row Level Security
 *      and SECURITY DEFINER functions, so calling the API directly as a
 *      customer returns nothing / "Admin access required".
 */
(function (w, d) {
  'use strict';
  var CFG = w.KG_SUPABASE_CONFIG || {};
  var configured = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(String(CFG.url || '').replace(/\/+$/, '')) && !!CFG.anonKey && !/YOUR[-_]/i.test(String(CFG.url) + String(CFG.anonKey));
  var STAGES = ['Order Placed', 'Payment Confirmed', 'Preparing Order', 'Shipped', 'Out for Delivery', 'Delivered'];
  var CATS = ['smartphones', 'smartwatches', 'audio', 'tablets', 'accessories'];
  var CONDS = ['Brand New', 'Grade A \u2013 Like New', 'Grade B \u2013 Good', 'Grade C \u2013 Fair'];
  var PAY_ACTIONS = { Pending: ['Processing', 'Paid', 'Failed'], Processing: ['Pending', 'Paid', 'Failed'], Paid: ['Refunded'], Failed: [], Refunded: [] };
  var TABS = [['overview', 'fa-gauge', 'Overview'], ['orders', 'fa-receipt', 'Orders'], ['payments', 'fa-money-check-dollar', 'Payments'], ['products', 'fa-box', 'Products & Stock'],
    ['customers', 'fa-users', 'Users'], ['support', 'fa-inbox', 'Support Inbox'], ['branches', 'fa-store', 'Branches'], ['activity', 'fa-clock-rotate-left', 'Activity Log']];

  var sb = null, me = null, D = { orders: [], users: [], products: [], tickets: [], audit: [], branches: [] };
  var V = { tab: 'overview', oq: '', ostatus: 'all', pq: '', pkind: 'catalog', pfilter: 'all', uq: '', tsel: null, tfilter: 'all', pay: 'all' };
  var $ = function (s, r) { return (r || d).querySelector(s); };

  /* ------------------------------------------------------------ helpers */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function peso(n) { return '\u20B1' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function dt(iso) { if (!iso) return '\u2014'; var x = new Date(iso); return isNaN(x) ? '\u2014' : x.toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function dOnly(iso) { if (!iso) return '\u2014'; var x = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T00:00:00') : new Date(iso); return isNaN(x) ? '\u2014' : x.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }); }
  function chip(label, cls) { return '<span class="chip c-' + esc(cls || label) + '">' + esc(label) + '</span>'; }
  function toast(msg, type) {
    var t = d.createElement('div'); t.className = 'toast ' + (type || 'info'); t.textContent = msg; $('#toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, type === 'error' ? 5200 : 3000);
  }
  function errText(e) {
    var m = (e && (e.message || e.details)) || String(e || 'Something went wrong.');
    if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Could not reach Supabase. Check your connection.';
    return m;
  }
  function isAuthErr(e) { return e && (e.code === '42501' || e.code === '28000' || /admin access required|JWT/i.test(e.message || '')); }
  async function fail(e) {
    if (isAuthErr(e)) { toast('Your admin access was revoked or your session expired.', 'error'); setTimeout(function () { w.location.replace('../index.html?denied=1'); }, 900); return; }
    toast(errText(e), 'error');
  }
  async function rpc(name, args) { var r = await sb.rpc(name, args || {}); if (r.error) throw r.error; return r.data; }
  async function run(btn, fn, okMsg) {
    if (btn) btn.disabled = true;
    try { await fn(); if (okMsg) toast(okMsg, 'success'); return true; }
    catch (e) { await fail(e); return false; }
    finally { if (btn && btn.isConnected) btn.disabled = false; }
  }

  /* ------------------------------------------------------------ gate screens */
  function gate(html) { $('#app').innerHTML = '<div class="gate"><div class="gate-card">' + html + '</div></div>'; }
  function brandHead(sub) { return '<div style="display:flex;align-items:center;gap:10px;margin-bottom:16px"><img src="../kate.jpg" alt="" style="width:44px;height:44px;border-radius:50%;object-fit:cover;background:#000"><div><b style="font-size:15px;color:#3D1223">Kate\'s Gadget</b><div class="sub">' + esc(sub) + '</div></div></div>'; }
  function gateSignin(msg) {
    gate(brandHead('Admin sign-in') + (msg ? '<div class="err" role="alert">' + esc(msg) + '</div>' : '') +
      '<form id="adminLogin" novalidate><label class="lb" for="aEmail">Admin email</label><input id="aEmail" class="in" type="email" autocomplete="username" required>' +
      '<label class="lb" for="aPw" style="margin-top:12px">Password</label><input id="aPw" class="in" type="password" autocomplete="current-password" required>' +
      '<button class="btn p" style="width:100%;margin-top:16px;padding:11px" type="submit">Sign in</button></form>' +
      '<p class="sub" style="margin-top:14px;text-align:center">Only accounts with the admin role can open this area.<br><a href="../index.html" style="text-decoration:underline">Back to the store</a></p>');
    $('#adminLogin').addEventListener('submit', async function (e) {
      e.preventDefault();
      var email = $('#aEmail').value.trim().toLowerCase(), pw = $('#aPw').value, b = e.target.querySelector('button');
      if (!email || !pw) return gateSignin('Enter your email and password.');
      b.disabled = true; b.textContent = 'Signing in…';
      var r = await sb.auth.signInWithPassword({ email: email, password: pw });
      if (r.error) return gateSignin(/invalid login/i.test(r.error.message) ? 'Incorrect email or password.' : r.error.message);
      var ok = await enter(true);
      if (!ok) { await sb.auth.signOut(); gateSignin('That account does not have admin access.'); }
    });
  }

  /* ------------------------------------------------------------ data */
  async function q(promise) { var r = await promise; if (r.error) throw r.error; return r.data; }
  async function loadAll() {
    var res = await Promise.all([
      q(sb.from('orders').select('*, order_items(*), transactions(*)').order('created_at', { ascending: false }).limit(1000)),
      q(sb.from('profiles').select('*').order('created_at', { ascending: false })),
      q(sb.from('products').select('*').order('kind').order('id')),
      q(sb.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(500)),
      q(sb.from('audit_log').select('*').order('at', { ascending: false }).limit(200)),
      q(sb.from('branches').select('*').order('sort_order'))
    ]);
    D.orders = res[0].map(function (o) { var t = Array.isArray(o.transactions) ? o.transactions[0] : o.transactions; o.txn = t || null; o.items = (o.order_items || []).slice().sort(function (a, b) { return a.id - b.id; }); return o; });
    D.users = res[1]; D.products = res[2]; D.tickets = res[3]; D.audit = res[4]; D.branches = res[5];
  }
  async function reload(which) {
    var map = {
      orders: async function () { D.orders = (await q(sb.from('orders').select('*, order_items(*), transactions(*)').order('created_at', { ascending: false }).limit(1000))).map(function (o) { var t = Array.isArray(o.transactions) ? o.transactions[0] : o.transactions; o.txn = t || null; o.items = (o.order_items || []).slice().sort(function (a, b) { return a.id - b.id; }); return o; }); },
      products: async function () { D.products = await q(sb.from('products').select('*').order('kind').order('id')); },
      users: async function () { D.users = await q(sb.from('profiles').select('*').order('created_at', { ascending: false })); },
      tickets: async function () { D.tickets = await q(sb.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(500)); },
      branches: async function () { D.branches = await q(sb.from('branches').select('*').order('sort_order')); },
      audit: async function () { D.audit = await q(sb.from('audit_log').select('*').order('at', { ascending: false }).limit(200)); }
    };
    await Promise.all(which.concat(['audit']).filter(function (x, i, a) { return a.indexOf(x) === i; }).map(function (k) { return map[k](); }));
    draw();
  }

  /* ------------------------------------------------------------ session / entry */
  async function enter(fromForm) {
    var ok;
    try { ok = await rpc('am_i_admin'); } catch (e) { ok = false; }
    if (!ok) { if (!fromForm) w.location.replace('../index.html?denied=1'); return false; }
    var s = await sb.auth.getSession(); me = s.data.session.user;
    try { await loadAll(); } catch (e) { gate('<div class="err">' + esc(errText(e)) + '</div><button class="btn p" onclick="location.reload()">Retry</button>'); return true; }
    var prof = D.users.filter(function (u) { return u.id === me.id; })[0]; me.profile = prof || {};
    shell(); draw(); return true;
  }
  function shell() {
    $('#app').innerHTML =
      '<header class="topbar"><div class="topbar-in"><img src="../kate.jpg" alt=""><div><b>Kate\'s Gadget</b><small>Admin Dashboard</small></div><span class="sp"></span>' +
      '<span class="hidden sm:inline" style="font-size:12px;opacity:.95">' + esc(me.profile.full_name || me.email) + '</span>' +
      '<a class="btn sm" href="../index.html" style="background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.4);color:#fff"><i class="fa-solid fa-store"></i> Storefront</a>' +
      '<button class="btn sm" id="btnOut" style="background:#fff"><i class="fa-solid fa-right-from-bracket"></i> Sign out</button></div></header>' +
      '<div class="shell"><nav class="nav" id="nav" aria-label="Admin sections"></nav><main id="view" tabindex="-1"></main></div>';
    $('#btnOut').addEventListener('click', async function () { await sb.auth.signOut(); w.location.replace('../index.html'); });
  }
  function counts() {
    return { orders: D.orders.filter(function (o) { return !o.cancelled_at && o.stage_index < 5; }).length, payments: D.orders.filter(function (o) { return !o.cancelled_at && o.txn && (o.txn.status === 'Pending' || o.txn.status === 'Processing'); }).length,
      support: D.tickets.filter(function (t) { return t.status === 'new'; }).length, products: D.products.filter(function (p) { return p.status === 'published' && p.stock <= p.low_at && p.kind === 'catalog'; }).length };
  }
  function draw() {
    if (!$('#nav')) return;
    var c = counts();
    $('#nav').innerHTML = TABS.map(function (t) {
      var n = t[0] === 'orders' ? c.orders : t[0] === 'payments' ? c.payments : t[0] === 'support' ? c.support : t[0] === 'products' ? c.products : 0;
      return '<button type="button" data-act="tab" data-t="' + t[0] + '" class="' + (V.tab === t[0] ? 'on' : '') + '"><i class="fa-solid ' + t[1] + '"></i>' + esc(t[2]) + (n ? '<span class="cnt">' + n + '</span>' : '') + '</button>';
    }).join('');
    $('#view').innerHTML = VIEWS[V.tab]();
    var open = $('#ov-order'); if (open) renderOrderModal(open.dataset.id);
  }

  /* ------------------------------------------------------------ views */
  var VIEWS = {};
  function head(title, sub, right) { return '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;align-items:flex-end"><div><h1 class="t">' + esc(title) + '</h1><p class="sub">' + esc(sub) + '</p></div><div>' + (right || '') + '</div></div>'; }
  function empty(icon, msg) { return '<div class="empty"><i class="fa-solid ' + icon + '"></i>' + esc(msg) + '</div>'; }
  function orderStatus(o) { return o.cancelled_at ? 'Cancelled' : STAGES[o.stage_index]; }
  function payStatus(o) { return o.txn ? o.txn.status : 'Pending'; }
  function stageChip(o) { var s = orderStatus(o); return chip(s, o.cancelled_at ? 'Cancelled' : s === 'Delivered' ? 'Delivered' : 'stage'); }

  VIEWS.overview = function () {
    var paid = D.orders.filter(function (o) { return !o.cancelled_at && payStatus(o) === 'Paid'; });
    var revenue = paid.reduce(function (t, o) { return t + Number(o.total); }, 0);
    var open = D.orders.filter(function (o) { return !o.cancelled_at && o.stage_index < 5; }).length;
    var low = D.products.filter(function (p) { return p.kind === 'catalog' && p.status === 'published' && p.stock <= p.low_at; });
    var customers = D.users.filter(function (u) { return u.role === 'customer'; }).length;
    var days = [], today = new Date(); today.setHours(0, 0, 0, 0);
    for (var i = 6; i >= 0; i--) { var day = new Date(today); day.setDate(today.getDate() - i); days.push({ d: day, n: 0 }); }
    D.orders.forEach(function (o) { var od = new Date(o.created_at); od.setHours(0, 0, 0, 0); days.forEach(function (x) { if (x.d.getTime() === od.getTime()) x.n++; }); });
    var max = Math.max.apply(null, days.map(function (x) { return x.n; }).concat([1]));
    return head('Overview', 'Live data from Supabase. All payments are simulated.') +
      '<div class="kpis" style="margin-top:16px">' +
      kpi('Paid revenue (simulated)', peso(revenue), paid.length + ' paid orders') + kpi('Open orders', open, 'not yet delivered / cancelled') +
      kpi('Customers', customers, D.users.length - customers + ' admin account(s)') + kpi('Low / out of stock', low.length, 'catalog products') + '</div>' +
      '<div style="display:grid;gap:16px;margin-top:16px" class="lg:grid-cols-5">' +
      '<div class="card pad lg:col-span-3"><b style="font-size:13px;color:#3D1223">Orders — last 7 days</b><div class="bars" style="margin-top:16px">' + days.map(function (x) { return '<div title="' + x.n + ' orders"><i style="height:' + Math.round(x.n / max * 100) + '%"></i>' + x.n + '<br>' + x.d.toLocaleDateString('en-PH', { weekday: 'short' }) + '</div>'; }).join('') + '</div></div>' +
      '<div class="card pad lg:col-span-2"><b style="font-size:13px;color:#3D1223">Needs attention</b><ul style="list-style:none;padding:0;margin:12px 0 0;font-size:12px;display:grid;gap:8px">' +
      att('fa-money-check-dollar', counts().payments + ' payment(s) waiting for confirmation', 'payments') + att('fa-inbox', counts().support + ' new support inquiries', 'support') + att('fa-triangle-exclamation', low.length + ' product(s) low or out of stock', 'products') + '</ul></div></div>' +
      '<div class="card" style="margin-top:16px"><div class="pad" style="padding-bottom:0"><b style="font-size:13px;color:#3D1223">Latest orders</b></div>' + ordersTable(D.orders.slice(0, 6), false) + '</div>';
  };
  function kpi(l, v, s) { return '<div class="card kpi"><small>' + esc(l) + '</small><b>' + esc(v) + '</b><span>' + esc(s) + '</span></div>'; }
  function att(icon, text, tab) { return '<li><button type="button" class="btn" style="width:100%;justify-content:flex-start" data-act="tab" data-t="' + tab + '"><i class="fa-solid ' + icon + '"></i>' + esc(text) + '</button></li>'; }

  function ordersTable(list, actions) {
    if (!list.length) return empty('fa-receipt', 'No orders yet.');
    return '<div class="tw"><table><thead><tr><th>Order</th><th>Placed</th><th>Customer</th><th>Total</th><th>Payment</th><th>Delivery</th><th></th></tr></thead><tbody>' + list.map(function (o) {
      return '<tr><td class="mono"><b>' + esc(o.id) + '</b></td><td>' + esc(dt(o.created_at)) + '</td><td>' + esc(o.customer_name) + '<div class="sub">' + esc(o.customer_email || o.customer_phone) + '</div></td><td><b>' + peso(o.total) + '</b></td><td>' + chip(payStatus(o)) + '</td><td>' + stageChip(o) + '</td><td><button class="btn sm" data-act="order" data-id="' + esc(o.id) + '">Manage</button></td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  VIEWS.orders = function () {
    var f = D.orders.filter(function (o) {
      var s = orderStatus(o);
      var okS = V.ostatus === 'all' || (V.ostatus === 'open' ? (!o.cancelled_at && o.stage_index < 5) : s === V.ostatus);
      var hay = (o.id + ' ' + o.customer_name + ' ' + o.customer_email + ' ' + o.customer_phone).toLowerCase();
      return okS && (!V.oq || hay.indexOf(V.oq.toLowerCase()) > -1);
    });
    return head('Orders', f.length + ' of ' + D.orders.length + ' orders') +
      '<div class="toolbar"><input class="in" id="oq" placeholder="Search order, name, email…" value="' + esc(V.oq) + '" aria-label="Search orders"><div class="pills">' +
      ['all', 'open'].concat(STAGES, ['Cancelled']).map(function (s) { return '<button data-act="ofilter" data-s="' + esc(s) + '" class="' + (V.ostatus === s ? 'on' : '') + '">' + esc(s === 'all' ? 'All' : s === 'open' ? 'Open' : s) + '</button>'; }).join('') + '</div></div>' +
      '<div class="card">' + ordersTable(f, true) + '</div>';
  };
  VIEWS.payments = function () {
    var f = D.orders.filter(function (o) { return o.txn && (V.pay === 'all' || o.txn.status === V.pay); });
    return head('Payments', 'Simulated transactions. Confirming a payment moves an order to “Payment Confirmed”.') +
      '<div class="toolbar"><div class="pills">' + ['all', 'Pending', 'Processing', 'Paid', 'Failed', 'Refunded'].map(function (s) { return '<button data-act="pfilter" data-s="' + s + '" class="' + (V.pay === s ? 'on' : '') + '">' + (s === 'all' ? 'All' : s) + '</button>'; }).join('') + '</div></div>' +
      '<div class="card">' + (f.length ? '<div class="tw"><table><thead><tr><th>Transaction</th><th>Order</th><th>Method</th><th>Amount</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>' + f.map(function (o) {
        var t = o.txn; return '<tr><td class="mono">' + esc(t.id) + '</td><td class="mono">' + esc(o.id) + '</td><td>' + esc(t.method_label) + '</td><td><b>' + peso(t.amount) + '</b></td><td>' + chip(t.status) + '</td><td>' + esc(dt(t.updated_at)) + '</td><td><button class="btn sm" data-act="order" data-id="' + esc(o.id) + '">Manage</button></td></tr>';
      }).join('') + '</tbody></table></div>' : empty('fa-money-check-dollar', 'No transactions match.')) + '</div>';
  };

  function stockChip(p) { return p.stock <= 0 ? chip('Out of stock', 'out') : p.stock <= p.low_at ? chip('Low: ' + p.stock, 'low') : '<b>' + p.stock + '</b>'; }
  VIEWS.products = function () {
    var f = D.products.filter(function (p) {
      if (p.kind !== V.pkind) return false;
      if (V.pfilter === 'low' && !(p.stock > 0 && p.stock <= p.low_at)) return false;
      if (V.pfilter === 'out' && p.stock > 0) return false;
      if (V.pfilter === 'draft' && p.status !== 'draft') return false;
      return !V.pq || (p.name + ' ' + p.sku + ' ' + p.id).toLowerCase().indexOf(V.pq.toLowerCase()) > -1;
    });
    var shown = f.slice(0, 120);
    return head('Products & Stock', 'Prices and stock set here are the only values checkout will accept.', '<button class="btn p" data-act="newproduct"><i class="fa-solid fa-plus"></i> Add product</button>') +
      '<div class="toolbar"><div class="pills">' + [['catalog', 'Catalog'], ['variant', 'iPhone variants']].map(function (k) { return '<button data-act="pkind" data-k="' + k[0] + '" class="' + (V.pkind === k[0] ? 'on' : '') + '">' + k[1] + '</button>'; }).join('') + '</div>' +
      '<input class="in" id="pq" placeholder="Search name, SKU…" value="' + esc(V.pq) + '" aria-label="Search products"><div class="pills">' + [['all', 'All'], ['low', 'Low stock'], ['out', 'Out of stock'], ['draft', 'Hidden']].map(function (k) { return '<button data-act="pfil" data-k="' + k[0] + '" class="' + (V.pfilter === k[0] ? 'on' : '') + '">' + k[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="card">' + (shown.length ? '<div class="tw"><table><thead><tr><th></th><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead><tbody>' + shown.map(function (p) {
        return '<tr><td><img class="thumb" src="../' + esc(p.image) + '" alt="" onerror="this.style.visibility=\'hidden\'"></td><td><b>' + esc(p.name) + '</b><div class="sub mono">' + esc(p.sku || p.id) + ' · ' + esc(p.condition) + '</div></td><td>' + esc(p.category) + '</td><td><b>' + peso(p.price) + '</b></td><td>' + stockChip(p) + '</td><td>' + chip(p.status === 'published' ? 'Published' : 'Hidden', p.status) + '</td><td style="white-space:nowrap"><button class="btn sm" data-act="editproduct" data-id="' + esc(p.id) + '">Edit</button> <button class="btn sm d" data-act="delproduct" data-id="' + esc(p.id) + '" aria-label="Delete ' + esc(p.name) + '"><i class="fa-solid fa-trash"></i></button></td></tr>';
      }).join('') + '</tbody></table></div>' + (f.length > shown.length ? '<p class="sub" style="padding:12px">Showing the first ' + shown.length + ' of ' + f.length + '. Use the search box to narrow the list.</p>' : '') : empty('fa-box-open', 'No products match.')) + '</div>';
  };

  VIEWS.customers = function () {
    var f = D.users.filter(function (u) { return !V.uq || (u.full_name + ' ' + u.email + ' ' + u.phone).toLowerCase().indexOf(V.uq.toLowerCase()) > -1; });
    return head('Users', f.length + ' account(s). Roles can only be changed here or in the Supabase SQL editor.') +
      '<div class="toolbar"><input class="in" id="uq" placeholder="Search name or email…" value="' + esc(V.uq) + '" aria-label="Search users"></div>' +
      '<div class="card">' + (f.length ? '<div class="tw"><table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Orders</th><th>Paid total</th><th>Joined</th><th></th></tr></thead><tbody>' + f.map(function (u) {
        var os = D.orders.filter(function (o) { return o.user_id === u.id; }), spent = os.filter(function (o) { return !o.cancelled_at && o.txn && o.txn.status === 'Paid'; }).reduce(function (t, o) { return t + Number(o.total); }, 0), self = u.id === me.id;
        return '<tr><td><b>' + esc(u.full_name || '—') + '</b>' + (self ? ' <span class="sub">(you)</span>' : '') + '<div class="sub">' + esc(u.email) + (u.phone ? ' · ' + esc(u.phone) : '') + '</div></td><td>' + chip(u.role) + '</td><td>' + chip(u.is_active ? 'Active' : 'Disabled', u.is_active ? 'active' : 'inactive') + '</td><td>' + os.length + '</td><td>' + peso(spent) + '</td><td>' + esc(dOnly(u.created_at)) + '</td><td style="white-space:nowrap">' +
          (self ? '' : '<button class="btn sm" data-act="role" data-id="' + u.id + '" data-r="' + (u.role === 'admin' ? 'customer' : 'admin') + '">' + (u.role === 'admin' ? 'Remove admin' : 'Make admin') + '</button> <button class="btn sm ' + (u.is_active ? 'd' : '') + '" data-act="active" data-id="' + u.id + '" data-v="' + (u.is_active ? '0' : '1') + '">' + (u.is_active ? 'Disable' : 'Enable') + '</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : empty('fa-users', 'No users match.')) + '</div>';
  };

  VIEWS.support = function () {
    var f = D.tickets.filter(function (t) { return V.tfilter === 'all' || t.status === V.tfilter; }), cur = D.tickets.filter(function (t) { return t.id === V.tsel; })[0] || f[0];
    return head('Support Inbox', D.tickets.length + ' ticket(s) from the Support page') +
      '<div class="toolbar"><div class="pills">' + ['all', 'new', 'replied', 'resolved'].map(function (s) { return '<button data-act="tfilter" data-s="' + s + '" class="' + (V.tfilter === s ? 'on' : '') + '">' + s[0].toUpperCase() + s.slice(1) + '</button>'; }).join('') + '</div></div>' +
      (f.length ? '<div style="display:grid;gap:16px" class="lg:grid-cols-5"><div class="card lg:col-span-2" style="max-height:640px;overflow-y:auto">' + f.map(function (t) {
        return '<div data-act="tsel" data-id="' + esc(t.id) + '" style="padding:12px;border-bottom:1px solid #FCEEF2;cursor:pointer;' + (cur && cur.id === t.id ? 'background:#FFF5F8' : '') + '"><div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:12px">' + esc(t.name) + '</b>' + chip(t.status) + '</div><div class="sub">' + esc(t.concern || 'General') + ' · ' + esc(dt(t.created_at)) + '</div><div style="font-size:12px;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(t.message) + '</div></div>';
      }).join('') + '</div>' + (cur ? ticketPanel(cur) : '') + '</div>' : '<div class="card">' + empty('fa-inbox', 'No tickets here.') + '</div>');
  };
  function ticketPanel(t) {
    return '<div class="card pad lg:col-span-3"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><div><b>' + esc(t.name) + '</b><div class="sub">' + esc(t.email) + (t.phone ? ' · ' + esc(t.phone) : '') + '</div></div><div>' + chip(t.status) + '</div></div>' +
      '<p class="sub" style="margin-top:8px">' + esc(t.concern || 'General') + ' · ' + esc(dt(t.created_at)) + (t.user_id ? ' · registered customer' : ' · guest') + '</p>' +
      '<div style="background:#FFF5F8;border:1px solid #F8DDE5;border-radius:14px;padding:12px;font-size:12px;white-space:pre-wrap;margin:10px 0">' + esc(t.message) + '</div>' +
      (t.replies || []).map(function (r) { return '<div style="background:#FCEEF2;border-radius:14px;padding:10px 12px;font-size:12px;margin:8px 0 8px 24px"><div class="sub">Staff reply · ' + esc(dt(r.at)) + '</div><div style="white-space:pre-wrap">' + esc(r.text) + '</div></div>'; }).join('') +
      '<label class="lb" for="replyText" style="margin-top:12px">Reply (saved to this ticket)</label><textarea id="replyText" class="in" rows="3" placeholder="Write a reply…"></textarea><p class="sub" style="margin:6px 0 10px">Replies are recorded here; send the customer a copy by email using the address above.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn p" data-act="reply" data-id="' + esc(t.id) + '"><i class="fa-solid fa-paper-plane"></i> Save reply</button>' +
      ['new', 'resolved'].filter(function (s) { return s !== t.status; }).map(function (s) { return '<button class="btn" data-act="tstatus" data-id="' + esc(t.id) + '" data-s="' + s + '">Mark ' + s + '</button>'; }).join('') + '</div></div>';
  }

  VIEWS.branches = function () {
    return head('Branches', 'Pickup locations shown at checkout and on the storefront.') +
      '<div class="card" style="margin-top:14px">' + (D.branches.length ? '<div class="tw"><table><thead><tr><th>Branch</th><th>Region</th><th>Address</th><th>Hours</th><th>Status</th><th></th></tr></thead><tbody>' + D.branches.map(function (b) {
        return '<tr><td><b>' + esc(b.name) + '</b><div class="sub mono">' + esc(b.id) + (b.is_delivery ? ' · delivery' : '') + '</div></td><td>' + esc(b.region) + '</td><td>' + esc(b.address) + '</td><td>' + esc(b.hours) + '</td><td>' + chip(b.active ? 'Active' : 'Hidden', b.active ? 'active' : 'inactive') + '</td><td style="white-space:nowrap"><button class="btn sm" data-act="editbranch" data-id="' + esc(b.id) + '">Edit</button> <button class="btn sm" data-act="togglebranch" data-id="' + esc(b.id) + '">' + (b.active ? 'Hide' : 'Show') + '</button></td></tr>';
      }).join('') + '</tbody></table></div>' : empty('fa-store', 'No branches. Run 02_seed_catalog.sql.')) + '</div>';
  };
  VIEWS.activity = function () {
    return head('Activity Log', 'The latest 200 admin actions (who changed what, and when).') +
      '<div class="card" style="margin-top:14px">' + (D.audit.length ? '<div class="tw"><table><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>' + D.audit.map(function (a) {
        return '<tr><td>' + esc(dt(a.at)) + '</td><td>' + esc(a.actor_email || '—') + '</td><td><b>' + esc(a.action) + '</b></td><td class="mono">' + esc(a.entity + ' ' + a.entity_id) + '</td><td class="sub" style="max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(JSON.stringify(a.detail || {})) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : empty('fa-clock-rotate-left', 'Nothing logged yet.')) + '</div>';
  };

  /* ------------------------------------------------------------ dialogs */
  function overlay(id, inner, side) {
    var old = $('#' + id); if (old) old.remove();
    var o = d.createElement('div'); o.className = 'ov' + (side ? ' side' : ''); o.id = id; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
    o.innerHTML = '<div class="dlg">' + inner + '</div>';
    o.addEventListener('mousedown', function (e) { if (e.target === o) o.remove(); });
    d.body.appendChild(o); return o;
  }
  function confirmBox(title, msg, ok, danger) {
    return new Promise(function (resolve) {
      var o = overlay('ov-confirm', '<h2>' + esc(title) + '</h2><p style="font-size:12px;margin:8px 0 18px;line-height:1.5">' + esc(msg) + '</p><div style="display:flex;justify-content:flex-end;gap:8px"><button class="btn" data-no>Cancel</button><button class="btn ' + (danger ? 'd' : 'p') + '" data-yes>' + esc(ok || 'Confirm') + '</button></div>');
      o.style.zIndex = 70;
      o.querySelector('[data-no]').onclick = function () { o.remove(); resolve(false); };
      o.querySelector('[data-yes]').onclick = function () { o.remove(); resolve(true); };
    });
  }

  /* ------------------------------------------------------------ order manager */
  function renderOrderModal(id) {
    var o = D.orders.filter(function (x) { return x.id === id; })[0]; if (!o) { var e = $('#ov-order'); if (e) e.remove(); return; }
    var t = o.txn, cancelled = !!o.cancelled_at, next = o.stage_index + 1, canAdvance = !cancelled && o.stage_index < 5;
    var hist = Array.isArray(o.stage_history) ? o.stage_history : [];
    var inner =
      '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><div><h2 class="mono">' + esc(o.id) + '</h2><p class="sub">Placed ' + esc(dt(o.created_at)) + '</p></div><button class="btn sm" data-act="closeov" data-id="ov-order" aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div>' +
      '<div style="display:flex;gap:6px;margin:10px 0">' + chip('Payment: ' + payStatus(o), payStatus(o)) + stageChip(o) + '</div>' +
      (cancelled ? '<div class="err">Cancelled ' + esc(dt(o.cancelled_at)) + (o.cancel_reason ? ' — ' + esc(o.cancel_reason) : '') + '. Items were returned to stock.</div>' : '') +
      '<div class="grid2" style="font-size:12px"><div><b>Customer</b><br>' + esc(o.customer_name) + '<br>' + esc(o.customer_phone) + '<br>' + esc(o.customer_email || '') + '</div><div><b>' + (o.fulfillment === 'delivery' ? 'Home delivery' : 'Store pickup') + '</b><br>' + esc(o.fulfillment === 'delivery' ? o.shipping_address : o.branch) + '</div></div>' +
      '<div class="tw" style="margin-top:12px"><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Subtotal</th></tr></thead><tbody>' + o.items.map(function (i) { return '<tr><td>' + esc(i.product_name) + '<div class="sub">' + esc(i.condition) + '</div></td><td>' + i.quantity + '</td><td>' + peso(i.unit_price) + '</td><td>' + peso(i.unit_price * i.quantity) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p style="text-align:right;font-size:12px;margin:8px 0">Subtotal ' + peso(o.subtotal) + ' · Shipping ' + (Number(o.shipping_fee) ? peso(o.shipping_fee) : 'FREE') + '<br><b style="font-size:15px;color:#3D1223">Total ' + peso(o.total) + '</b></p>' +
      '<div class="sim">SIMULATED PAYMENT · ' + esc(o.payment_label) + (t ? ' · ' + esc(t.id) : '') + '</div>' +
      (t ? '<div style="margin:12px 0"><b style="font-size:12px">Payment actions</b><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">' + ((PAY_ACTIONS[t.status] || []).map(function (s) { return '<button class="btn sm ' + (s === 'Paid' ? 'p' : s === 'Failed' || s === 'Refunded' ? 'd' : '') + '" data-act="paystatus" data-txn="' + esc(t.id) + '" data-s="' + s + '">' + (s === 'Paid' ? 'Confirm payment' : 'Mark ' + s.toLowerCase()) + '</button>'; }).join('') || '<span class="sub">No further payment changes are possible.</span>') + '</div></div>' : '') +
      '<div style="margin:14px 0"><b style="font-size:12px">Delivery progress</b><div class="tl" style="margin-top:8px">' + STAGES.map(function (s, i) {
        var h = hist.filter(function (x) { return Number(x.stage) === i; }).slice(-1)[0], done = i <= o.stage_index && !cancelled;
        return '<p style="opacity:' + (done ? 1 : .45) + '"><b>' + (done ? '<i class="fa-solid fa-circle-check" style="color:#7B314E"></i> ' : '<i class="fa-regular fa-circle"></i> ') + esc(s) + '</b>' + (h && done ? esc(dt(h.at)) : '') + '</p>';
      }).join('') + '</div></div>' +
      (!cancelled ? '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end">' +
        (canAdvance ? '<button class="btn p" data-act="advance" data-id="' + esc(o.id) + '">' + (next <= 5 ? 'Advance to “' + esc(STAGES[next]) + '”' : '') + '</button>' : '') +
        (o.stage_index > 0 ? '<button class="btn" data-act="revert" data-id="' + esc(o.id) + '">Step back</button>' : '') + '</div>' +
        '<div class="grid2" style="margin-top:14px"><div><label class="lb" for="etaIn">Estimated ' + (o.fulfillment === 'delivery' ? 'arrival' : 'pickup') + ' date</label><div style="display:flex;gap:6px"><input id="etaIn" class="in" type="date" value="' + esc(o.estimated_delivery || '') + '"><button class="btn" data-act="eta" data-id="' + esc(o.id) + '">Save</button></div></div>' +
        (o.stage_index < 5 ? '<div><label class="lb" for="cxReason">Cancel order (returns stock)</label><div style="display:flex;gap:6px"><input id="cxReason" class="in" placeholder="Reason (optional)"><button class="btn d" data-act="cancelorder" data-id="' + esc(o.id) + '">Cancel</button></div></div>' : '') + '</div>' : '');
    var existing = $('#ov-order'), scroll = existing ? existing.scrollTop : 0;
    var ov = overlay('ov-order', inner, true); ov.dataset.id = id; ov.scrollTop = scroll;
  }

  /* ------------------------------------------------------------ generic form modal */
  function field(f, v) {
    var val = v == null ? '' : v, id = 'f_' + f.k, req = f.required ? ' required' : '', h = f.help ? '<div class="sub" style="margin-top:3px">' + esc(f.help) + '</div>' : '';
    if (f.type === 'select') return '<div><label class="lb" for="' + id + '">' + esc(f.label) + '</label><select class="in" id="' + id + '">' + f.options.map(function (o) { var ov = Array.isArray(o) ? o[0] : o, ol = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(ov) + '"' + (String(ov) === String(val) ? ' selected' : '') + '>' + esc(ol) + '</option>'; }).join('') + '</select>' + h + '</div>';
    if (f.type === 'textarea') return '<div style="grid-column:1/-1"><label class="lb" for="' + id + '">' + esc(f.label) + '</label><textarea class="in" id="' + id + '" rows="3">' + esc(val) + '</textarea>' + h + '</div>';
    if (f.type === 'file') return '<div style="grid-column:1/-1"><label class="lb" for="' + id + '">' + esc(f.label) + '</label><input class="in" id="' + id + '" type="file" accept="image/jpeg,image/png,image/webp,image/avif">' + h + '</div>';
    return '<div><label class="lb" for="' + id + '">' + esc(f.label) + (f.required ? ' *' : '') + '</label><input class="in" id="' + id + '" type="' + (f.type || 'text') + '"' + (f.step ? ' step="' + f.step + '"' : '') + (f.min != null ? ' min="' + f.min + '"' : '') + ' value="' + esc(val) + '"' + req + '>' + h + '</div>';
  }
  function formModal(title, fields, values, onSave) {
    var o = overlay('ov-form', '<h2>' + esc(title) + '</h2><form id="genForm" novalidate><div class="grid2" style="margin-top:14px">' + fields.map(function (f) { return field(f, values[f.k]); }).join('') + '</div><div id="formErr" class="err" style="display:none;margin-top:12px" role="alert"></div><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px"><button type="button" class="btn" data-act="closeov" data-id="ov-form">Cancel</button><button type="submit" class="btn p">Save</button></div></form>');
    o.querySelector('#genForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      var out = {}, box = o.querySelector('#formErr'), btn = e.target.querySelector('[type=submit]');
      fields.forEach(function (f) { var el = o.querySelector('#f_' + f.k); out[f.k] = f.type === 'file' ? (el.files && el.files[0]) : el.value; });
      box.style.display = 'none'; btn.disabled = true;
      try { await onSave(out); o.remove(); }
      catch (err) { if (isAuthErr(err)) { await fail(err); return; } box.textContent = errText(err); box.style.display = 'block'; }
      finally { btn.disabled = false; }
    });
  }

  function productFields(kind) {
    return [
      { k: 'name', label: 'Product name', required: true }, { k: 'category', label: 'Category', type: 'select', options: CATS },
      { k: 'price', label: 'Price (PHP)', type: 'number', step: '0.01', min: 0, required: true }, { k: 'original_price', label: 'Original price (optional, for “was” price)', type: 'number', step: '0.01', min: 0 },
      { k: 'stock', label: 'Stock on hand', type: 'number', step: '1', min: 0, required: true }, { k: 'low_at', label: 'Low-stock warning at', type: 'number', step: '1', min: 0 },
      { k: 'condition', label: 'Condition', type: 'select', options: CONDS }, { k: 'status', label: 'Visibility', type: 'select', options: [['published', 'Published (visible & purchasable)'], ['draft', 'Hidden (draft)']] },
      { k: 'badge', label: 'Badge (e.g. SALE, NEW)' }, { k: 'image', label: 'Image file name or URL', help: 'Files in the site folder (e.g. iphone16.webp) or a Supabase Storage URL.' },
      { k: 'file', label: 'Or upload a new image (JPG, PNG, WebP, AVIF — max 5 MB)', type: 'file' },
      { k: 'description', label: 'Description', type: 'textarea' }, { k: 'specs', label: 'Specs (one “Label: value” per line)', type: 'textarea' }
    ];
  }
  function validateProduct(v) {
    if (!String(v.name || '').trim()) throw new Error('Product name is required.');
    var price = Number(v.price), stock = Number(v.stock), low = Number(v.low_at === '' ? 3 : v.low_at), orig = Number(v.original_price || 0);
    if (!(price > 0)) throw new Error('Price must be greater than zero.');
    if (!Number.isInteger(stock) || stock < 0) throw new Error('Stock must be a whole number, zero or more.');
    if (!Number.isInteger(low) || low < 0) throw new Error('Low-stock level must be a whole number.');
    if (!(orig >= 0)) throw new Error('Original price cannot be negative.');
    if (v.file && v.file.size > 5 * 1024 * 1024) throw new Error('Image is larger than 5 MB.');
    return { name: v.name.trim(), category: v.category, price: price, original_price: orig, stock: stock, low_at: low, condition: v.condition, status: v.status, badge: (v.badge || '').trim(), image: (v.image || '').trim() || 'kate1.jpg', description: v.description || '', specs: v.specs || '' };
  }
  async function uploadImage(file) {
    var ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, ''), path = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    var up = await sb.storage.from('product-images').upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw up.error;
    return sb.storage.from('product-images').getPublicUrl(path).data.publicUrl;
  }
  function openProduct(p) {
    var vals = p ? Object.assign({}, p) : { category: 'accessories', condition: 'Brand New', status: 'published', low_at: 3, stock: 0, image: 'kate1.jpg', original_price: 0 };
    formModal(p ? 'Edit product' : 'Add product', productFields(), vals, async function (v) {
      var row = validateProduct(v);
      if (v.file) row.image = await uploadImage(v.file);
      if (p) {
        var r = await q(sb.from('products').update(row).eq('id', p.id).select());
        if (!r.length) throw new Error('Not saved: permission denied.');
      } else {
        row.kind = 'catalog';
        await q(sb.from('products').insert(row).select());
      }
      await reload(['products']); toast(p ? 'Product updated.' : 'Product added.', 'success');
    });
  }
  function openBranch(b) {
    formModal('Edit branch', [{ k: 'name', label: 'Name', required: true }, { k: 'region', label: 'Region' }, { k: 'address', label: 'Address', type: 'textarea' }, { k: 'hours', label: 'Opening hours' }, { k: 'phone', label: 'Phone' }, { k: 'pickup_time', label: 'Pickup time note' }], b, async function (v) {
      if (!v.name.trim()) throw new Error('Name is required.');
      var r = await q(sb.from('branches').update({ name: v.name.trim(), region: v.region, address: v.address, hours: v.hours, phone: v.phone, pickup_time: v.pickup_time }).eq('id', b.id).select());
      if (!r.length) throw new Error('Not saved: permission denied.');
      await reload(['branches']); toast('Branch updated.', 'success');
    });
  }

  /* ------------------------------------------------------------ actions */
  var A = {
    tab: function (el) { V.tab = el.dataset.t; draw(); $('#view').focus(); },
    ofilter: function (el) { V.ostatus = el.dataset.s; draw(); },
    pfilter: function (el) { V.pay = el.dataset.s; draw(); },
    pkind: function (el) { V.pkind = el.dataset.k; draw(); },
    pfil: function (el) { V.pfilter = el.dataset.k; draw(); },
    tfilter: function (el) { V.tfilter = el.dataset.s; V.tsel = null; draw(); },
    tsel: function (el) { V.tsel = el.dataset.id; draw(); },
    closeov: function (el) { var o = $('#' + el.dataset.id); if (o) o.remove(); },
    order: function (el) { renderOrderModal(el.dataset.id); },
    advance: function (el) { return run(el, async function () { await rpc('admin_advance_order', { p_order_id: el.dataset.id }); await reload(['orders']); }, 'Order advanced.'); },
    revert: async function (el) { if (!await confirmBox('Step this order back?', 'The last delivery stage will be removed from the customer\'s tracking.', 'Step back')) return; return run(el, async function () { await rpc('admin_revert_order', { p_order_id: el.dataset.id }); await reload(['orders']); }, 'Order stepped back.'); },
    eta: function (el) { var v = $('#etaIn').value; return run(el, async function () { await rpc('admin_set_eta', { p_order_id: el.dataset.id, p_date: v || null }); await reload(['orders']); }, 'Estimate saved.'); },
    cancelorder: async function (el) { if (!await confirmBox('Cancel this order?', 'Stock is returned and the simulated payment is marked failed/refunded. This cannot be undone.', 'Cancel order', true)) return; var reason = ($('#cxReason').value || '').trim(); return run(el, async function () { await rpc('admin_cancel_order', { p_order_id: el.dataset.id, p_reason: reason || 'Cancelled by staff' }); await reload(['orders', 'products']); }, 'Order cancelled.'); },
    paystatus: async function (el) {
      var s = el.dataset.s;
      if ((s === 'Failed' || s === 'Refunded') && !await confirmBox('Mark payment as ' + s.toLowerCase() + '?', 'This also cancels the order and returns its items to stock.', 'Yes, continue', true)) return;
      return run(el, async function () { await rpc('admin_set_payment_status', { p_txn_id: el.dataset.txn, p_status: s, p_note: '' }); await reload(['orders', 'products']); }, 'Payment updated.');
    },
    newproduct: function () { openProduct(null); },
    editproduct: function (el) { openProduct(D.products.filter(function (p) { return p.id === el.dataset.id; })[0]); },
    delproduct: async function (el) {
      var p = D.products.filter(function (x) { return x.id === el.dataset.id; })[0]; if (!p) return;
      if (!await confirmBox('Delete “' + p.name + '”?', 'Past orders keep their own copy of the item. To just hide it from the shop, edit it and set it to Hidden instead.', 'Delete', true)) return;
      return run(el, async function () { var r = await q(sb.from('products').delete().eq('id', p.id).select()); if (!r.length) throw new Error('Not deleted: permission denied.'); await reload(['products']); }, 'Product deleted.');
    },
    role: async function (el) {
      var make = el.dataset.r === 'admin', u = D.users.filter(function (x) { return x.id === el.dataset.id; })[0];
      if (!await confirmBox(make ? 'Give admin access?' : 'Remove admin access?', (make ? u.email + ' will be able to see all orders, customers and settings.' : u.email + ' will become a regular customer.'), make ? 'Make admin' : 'Remove admin', !make)) return;
      return run(el, async function () { await rpc('admin_set_user_role', { p_user_id: el.dataset.id, p_role: el.dataset.r }); await reload(['users']); }, 'Role updated.');
    },
    active: async function (el) {
      var on = el.dataset.v === '1', u = D.users.filter(function (x) { return x.id === el.dataset.id; })[0];
      if (!on && !await confirmBox('Disable this account?', u.email + ' will no longer be able to place orders.', 'Disable', true)) return;
      return run(el, async function () { await rpc('admin_set_user_active', { p_user_id: el.dataset.id, p_active: on }); await reload(['users']); }, on ? 'Account enabled.' : 'Account disabled.');
    },
    reply: function (el) { var t = ($('#replyText').value || '').trim(); if (!t) return toast('Write a reply first.', 'error'); return run(el, async function () { await rpc('admin_reply_ticket', { p_ticket_id: el.dataset.id, p_text: t }); await reload(['tickets']); }, 'Reply saved.'); },
    tstatus: function (el) { return run(el, async function () { await rpc('admin_set_ticket_status', { p_ticket_id: el.dataset.id, p_status: el.dataset.s }); await reload(['tickets']); }, 'Ticket updated.'); },
    editbranch: function (el) { openBranch(D.branches.filter(function (b) { return b.id === el.dataset.id; })[0]); },
    togglebranch: function (el) { var b = D.branches.filter(function (x) { return x.id === el.dataset.id; })[0]; return run(el, async function () { var r = await q(sb.from('branches').update({ active: !b.active }).eq('id', b.id).select()); if (!r.length) throw new Error('Not saved: permission denied.'); await reload(['branches']); }, 'Branch updated.'); }
  };
  d.addEventListener('click', function (e) { var el = e.target.closest('[data-act]'); if (el && A[el.dataset.act]) A[el.dataset.act](el); });
  d.addEventListener('input', function (e) {
    var map = { oq: 'oq', pq: 'pq', uq: 'uq' }, k = map[e.target.id]; if (!k) return;
    V[k] = e.target.value; var pos = e.target.selectionStart, id = e.target.id; draw(); var el = $('#' + id); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (x) { /* ignore */ } }
  });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var o = d.querySelector('.ov:last-of-type'); if (o) o.remove(); } });

  /* ------------------------------------------------------------ boot */
  async function boot() {
    if (!configured) { gate(brandHead('Setup required') + '<div class="err">Supabase is not configured. Add your project URL and anon key to <b>js/kg-config.js</b> (see SETUP.md), then reload.</div>'); return; }
    if (!w.supabase || !w.supabase.createClient) { gate('<div class="err">The Supabase library could not be loaded. Check your internet connection and reload.</div>'); return; }
    sb = w.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    var s = await sb.auth.getSession();
    if (!s.data.session) { gateSignin(); return; }
    await enter(false);
    sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT') setTimeout(function () { w.location.replace('../index.html'); }, 0); });
    // Re-verify the role when the tab regains focus and every 5 minutes, so a revoked admin is removed quickly.
    var recheck = async function () { try { if (!await rpc('am_i_admin')) w.location.replace('../index.html?denied=1'); } catch (e) { /* offline: keep the current view */ } };
    d.addEventListener('visibilitychange', function () { if (!d.hidden) recheck(); });
    setInterval(recheck, 300000);
  }
  boot();
})(window, document);
