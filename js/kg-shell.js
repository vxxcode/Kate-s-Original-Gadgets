/*!
 * Kate's Original Gadgets — shared page shell (kg-shell.js)
 * One header, mobile drawer, iPhone mega-menu, search overlay, footer,
 * toasts and dialogs for EVERY storefront page, so navigation can never
 * differ between pages (e.g. landing page → checkout).
 */
(function (w, d) {
  'use strict';
  var KG = w.KG; if (!KG) return;
  var esc = KG.util.esc, peso = KG.util.peso;

  var IPHONES = [
    ['iPhone Duo', 'iphone-duo-learnmore.html'], ['iPhone 18 Pro', 'iphone18pro_buy.html'], ['iPhone Air', 'iphoneair_buy.html'],
    ['iPhone 17 Series', 'shop_all.html?q=iPhone%2017'], ['iPhone 16 Series', 'shop_all.html?q=iPhone%2016'], ['iPhone 15 Series', 'shop_all.html?q=iPhone%2015'],
    ['iPhone 14 Series', 'shop_all.html?q=iPhone%2014'], ['iPhone 13 Series', 'shop_all.html?q=iPhone%2013'], ['iPhone 12 Series', 'shop_all.html?q=iPhone%2012'],
    ['iPhone 11 Series', 'shop_all.html?q=iPhone%2011'], ['iPhone XR', 'product_buy.html?model=xr']
  ];
  var ICON = {
    search: '<svg fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"/></svg>',
    cart: '<svg fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007zM8.625 10.5a.375.375 0 11-.75 0 .375.375 0 01.75 0zm7.5 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z"/></svg>',
    user: '<svg fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z"/></svg>',
    menu: '<svg fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16"/></svg>',
    close: '<svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" style="width:16px;height:16px"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>'
  };
  var NAV = [['Shop All', 'shop_all.html'], ['iPhone', 'shop_all.html', 'iphone'], ['iPhone Pre-Owned', 'preowned.html'], ['Support', 'support.html'], ['About Us', 'about.html']];

  /* ------------------------------------------------------------ CSS (once) */
  function ensureCss() {
    if (d.querySelector('link[href*="kg-shell.css"]')) return;
    var l = d.createElement('link'); l.id = 'kgShellCss'; l.rel = 'stylesheet';
    var me = d.querySelector('script[src$="kg-shell.js"]');
    l.href = me ? me.getAttribute('src').replace(/js\/kg-shell\.js.*$/, 'css/kg-shell.css') : 'css/kg-shell.css';
    d.head.appendChild(l);
  }

  /* ------------------------------------------------------------ toast / confirm / condition labels */
  function toast(msg, type) {
    var box = d.getElementById('kgToasts');
    if (!box) { box = d.createElement('div'); box.id = 'kgToasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); d.body.appendChild(box); }
    var t = d.createElement('div'); t.className = 'kgt ' + (type || 'info'); t.textContent = msg; box.appendChild(t);
    setTimeout(function () { t.classList.add('show'); }, 10);
    setTimeout(function () { t.classList.remove('show'); setTimeout(function () { t.remove(); }, 300); }, type === 'error' ? 4800 : 3000);
  }
  function confirmBox(title, message, okLabel, danger) {
    return new Promise(function (resolve) {
      var wrap = d.createElement('div'); wrap.className = 'kgc'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
      wrap.innerHTML = '<div class="kgc-box"><h3>' + esc(title) + '</h3><p>' + esc(message) + '</p><div class="kgc-row"><button type="button" data-c>Cancel</button><button type="button" class="' + (danger ? 'danger' : 'ok') + '" data-o>' + esc(okLabel || 'Confirm') + '</button></div></div>';
      function done(v) { d.removeEventListener('keydown', key); wrap.remove(); resolve(v); }
      function key(e) { if (e.key === 'Escape') done(false); }
      wrap.querySelector('[data-c]').onclick = function () { done(false); };
      wrap.querySelector('[data-o]').onclick = function () { done(true); };
      wrap.addEventListener('click', function (e) { if (e.target === wrap) done(false); });
      d.addEventListener('keydown', key); d.body.appendChild(wrap); wrap.querySelector('[data-o]').focus();
    });
  }
  function conditionPill(c) { var k = KG.conditionKind(c); return '<span class="kgcond ' + k + '">' + (k === 'new' ? 'Brand New' : 'Pre-Owned') + '</span>'; }
  function conditionLabel(c) { if (!c) return ''; var k = KG.conditionKind(c); return conditionPill(c) + (k === 'new' ? '' : '<span class="kgcond-grade">' + esc(c) + '</span>'); }
  function onReady(fn) { if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', fn); else fn(); }
  KG.ui = { toast: toast, confirm: confirmBox, conditionPill: conditionPill, conditionLabel: conditionLabel, onReady: onReady };

  /* ------------------------------------------------------------ header */
  function currentFile() { return (w.location.pathname.split('/').pop() || 'index.html').toLowerCase(); }
  function headerHtml() {
    var u = KG.auth.currentUser(), file = currentFile(), n = KG.cart.count(), admin = KG.auth.isAdmin(u);
    var nav = NAV.map(function (it) {
      var on = it[1] === file && !it[2] ? ' on' : '';
      if (it[2] === 'iphone') return '<a href="' + it[1] + '" id="kgIphoneLink" aria-haspopup="true">' + it[0] + '</a>';
      return '<a class="' + on.trim() + '" href="' + it[1] + '">' + it[0] + '</a>';
    }).join('');
    var menu = '';
    if (u) {
      menu = '<div class="who"><b>' + esc(u.name) + '</b><i>' + esc(u.email) + '</i></div>' +
        (admin ? '<a class="admin" href="admin/index.html">Admin Dashboard</a>' :
          '<a href="account.html">My Account</a><a href="tracking.html">Order Tracking</a><a href="transactions.html">Transactions</a><a href="cart-dashboard.html">My Cart</a>') +
        '<hr><button type="button" data-kg-logout>Sign out</button>';
    }
    var drawer = '<div class="kgd" id="kgDrawer"><div class="kgd-bg" data-kg-close></div><div class="kgd-panel" role="dialog" aria-label="Menu"><button class="kgh-btn" style="margin-left:auto;display:flex;color:#7B314E" type="button" data-kg-close aria-label="Close menu">' + ICON.close + '</button>' +
      '<a href="shop_all.html">Shop All</a><h6>iPhone</h6>' + IPHONES.map(function (i) { return '<a class="sub" href="' + i[1] + '">' + i[0] + '</a>'; }).join('') +
      '<a href="preowned.html">iPhone Pre-Owned</a><a href="support.html">Support</a><a href="about.html">About Us</a><h6>Account</h6>' +
      (u ? (admin ? '<a href="admin/index.html">Admin Dashboard</a>' : '<a href="account.html">My Account</a><a href="tracking.html">Order Tracking</a><a href="transactions.html">Transactions</a>') + '<a href="#" data-kg-logout>Sign out</a>' : '<a href="#" data-kg-login>Sign in / Register</a>') + '</div></div>';
    return '<header class="kgh"><div class="kgh-in">' +
      '<a class="kgh-brand" href="index.html"><img src="kate.jpg" alt="Kate\'s Original Gadgets logo"><span>Kate\'s Gadget</span></a>' +
      '<nav class="kgh-nav" aria-label="Main">' + nav + '</nav>' +
      '<div class="kgh-actions">' +
      '<button type="button" class="kgh-btn" data-kg-search aria-label="Search">' + ICON.search + '</button>' +
      (admin ? '' : '<a class="kgh-btn" href="cart-dashboard.html" aria-label="Cart">' + ICON.cart + '<span class="kgh-badge" id="cartBadge" data-kg-cart-count' + (n ? '' : ' hidden') + '>' + n + '</span></a>') +
      '<div class="kgh-acc"><button type="button" class="kgh-btn" data-kg-account' + (u ? ' aria-haspopup="true" aria-expanded="false" aria-label="Account menu"' : ' aria-label="Sign in or register"') + '>' + ICON.user + '</button>' + (u ? '<div class="kgh-menu" id="kgAccMenu">' + menu + '</div>' : '') + '</div>' +
      '<button type="button" class="kgh-btn kgh-burger" data-kg-burger aria-label="Open menu">' + ICON.menu + '</button>' +
      '</div></div></header>' + drawer +
      '<div class="kgm-bg" id="kgMegaBg"></div><div class="kgm" id="kgMega" role="menu">' + '<div class="kgm-in">' + IPHONES.map(function (i) { return '<a href="' + i[1] + '">' + i[0] + '</a>'; }).join('') + '</div></div>';
  }

  var megaTimer = null;
  function megaOpen(on) {
    var m = d.getElementById('kgMega'), b = d.getElementById('kgMegaBg'); if (!m) return;
    clearTimeout(megaTimer);
    m.classList.toggle('open', on); b.classList.toggle('open', on);
  }
  function megaClose() { megaTimer = setTimeout(function () { megaOpen(false); }, 160); }

  function mountHeader() {
    var host = d.getElementById('kg-header');
    if (!host) { host = d.createElement('div'); host.id = 'kg-header'; d.body.insertBefore(host, d.body.firstChild); }
    host.innerHTML = headerHtml();
    d.body.classList.toggle('kg-role-admin', KG.auth.isAdmin());
    var iph = d.getElementById('kgIphoneLink'), mega = d.getElementById('kgMega');
    if (iph) { iph.addEventListener('mouseenter', function () { megaOpen(true); }); iph.addEventListener('mouseleave', megaClose); iph.addEventListener('focus', function () { megaOpen(true); }); }
    if (mega) { mega.addEventListener('mouseenter', function () { clearTimeout(megaTimer); }); mega.addEventListener('mouseleave', megaClose); }
    d.getElementById('kgMegaBg').addEventListener('click', function () { megaOpen(false); });
    var acc = host.querySelector('[data-kg-account]'), menu = d.getElementById('kgAccMenu');
    acc.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!menu) { openAuth('login'); return; }          // signed out: straight to the sign-in / register popup
      var open = !menu.classList.contains('open'); menu.classList.toggle('open', open); acc.setAttribute('aria-expanded', String(open));
    });
    var drawer = d.getElementById('kgDrawer');
    host.querySelector('[data-kg-burger]').addEventListener('click', function () { drawer.classList.add('open'); });
    [].forEach.call(host.querySelectorAll('[data-kg-close]'), function (el) { el.addEventListener('click', function () { drawer.classList.remove('open'); }); });
    host.querySelector('[data-kg-search]').addEventListener('click', openSearch);
    var cartLink = host.querySelector('a[aria-label="Cart"]');
    if (cartLink) cartLink.addEventListener('click', function (e) { e.preventDefault(); openCart(); });   // same slide-over on every page
    [].forEach.call(host.querySelectorAll('[data-kg-logout]'), function (el) {
      el.addEventListener('click', function (e) { e.preventDefault(); KG.auth.logout().then(function () { toast('Signed out.', 'info'); w.location.href = 'index.html'; }); });
    });
    [].forEach.call(host.querySelectorAll('[data-kg-login]'), function (el) {
      el.addEventListener('click', function (e) { e.preventDefault(); drawer.classList.remove('open'); if (menu) menu.classList.remove('open'); openAuth('login'); });
    });
  }
  
  /* ------------------------------------------------------------ search (live from Supabase) */
  function mountSearch() {
    if (d.getElementById('kgSearch')) return;
    var s = d.createElement('div'); s.id = 'kgSearch'; s.className = 'kgs'; s.setAttribute('role', 'dialog'); s.setAttribute('aria-label', 'Search');
    s.innerHTML = '<div class="kgs-panel"><div class="kgs-in"><form id="kgSearchForm"><span style="color:#9ca3af;width:20px;display:inline-flex">' + ICON.search + '</span><input id="kgSearchInput" type="search" placeholder="Search products" autocomplete="off" aria-label="Search products"><button type="button" class="kgh-btn" style="color:#9ca3af" data-kg-sclose aria-label="Close search">' + ICON.close + '</button></form><div class="kgs-res" id="kgSearchRes" hidden></div></div></div>';
    d.body.appendChild(s);
    s.addEventListener('click', function (e) { if (e.target === s) closeSearch(); });
    s.querySelector('[data-kg-sclose]').addEventListener('click', closeSearch);
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeSearch(); megaOpen(false); } });
    var input = d.getElementById('kgSearchInput'), res = d.getElementById('kgSearchRes');
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      if (!q) { res.hidden = true; res.innerHTML = ''; return; }
      var models = IPHONES.filter(function (i) { return i[0].toLowerCase().indexOf(q) > -1; }).slice(0, 4).map(function (i) { return '<a href="' + i[1] + '"><span>' + esc(i[0]) + '</span><small>Browse</small></a>'; });
      var prods = KG.catalog.published().filter(function (p) { return (p.name + ' ' + p.category).toLowerCase().indexOf(q) > -1; }).slice(0, 5).map(function (p) { return '<a href="index.html?product=' + encodeURIComponent(p.id) + '#catalog"><span>' + esc(p.name) + '</span><small>' + peso(p.price) + '</small></a>'; });
      var all = models.concat(prods);
      res.innerHTML = all.length ? all.join('') : '<p>No matching products. Press Enter to browse Shop All.</p>';
      res.hidden = false;
    });
    d.getElementById('kgSearchForm').addEventListener('submit', function (e) {
      e.preventDefault(); var q = input.value.trim();
      w.location.href = q ? 'shop_all.html?q=' + encodeURIComponent(q) : 'shop_all.html';
    });
  }
  function openSearch() { mountSearch(); megaOpen(false); var s = d.getElementById('kgSearch'); s.classList.add('open'); setTimeout(function () { d.getElementById('kgSearchInput').focus(); }, 30); }
  function closeSearch() { var s = d.getElementById('kgSearch'); if (s) s.classList.remove('open'); }
  w.openSearchModal = openSearch; w.closeSearchModal = closeSearch;

  /* ------------------------------------------------------------ slide-over layer helpers */
  function layerShow(el) { el.classList.add('show'); d.body.classList.add('kgx-lock'); requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('open'); }); }); }
  function layerHide(el) { el.classList.remove('open'); setTimeout(function () { el.classList.remove('show'); if (!d.querySelector('.kgx.show')) d.body.classList.remove('kgx-lock'); }, 300); }
  function layerOpen(el) { return !!el && el.classList.contains('open'); }

  /* ------------------------------------------------------------ cart slide-over (identical on every page) */
  function mountCart() {
    if (d.getElementById('kgCart')) return;
    var c = d.createElement('div'); c.id = 'kgCart'; c.className = 'kgx'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true'); c.setAttribute('aria-label', 'Shopping cart');
    c.innerHTML = '<div class="kgx-bg" data-kgc-close></div><aside class="kgx-panel">' +
      '<div class="kgx-head"><div style="display:flex;align-items:center"><i class="fa-solid fa-bag-shopping" style="color:#9E4665;margin-right:8px"></i><h3>Shopping Cart</h3><span class="kgx-pill" id="kgCartCount">0 items</span></div><button type="button" class="kgx-x" data-kgc-close aria-label="Close cart"><i class="fa-solid fa-xmark"></i></button></div>' +
      '<div class="kgc-list" id="kgCartList"></div>' +
      '<div class="kgc-foot"><div class="kgc-sum"><div><span>Subtotal</span><b id="kgCartSub">\u20B10.00</b></div><div><span>Shipping &amp; fees</span><span id="kgCartShip">\u2014</span></div><div class="tot"><span>Total</span><span id="kgCartTotal">\u20B10.00</span></div></div>' +
      '<div class="kgc-btns" data-customer-only><a href="cart-dashboard.html"><i class="fa-solid fa-bag-shopping"></i>View Cart</a><button type="button" data-kgc-checkout><i class="fa-solid fa-credit-card"></i>Checkout</button></div></div></aside>';
    d.body.appendChild(c);
    c.addEventListener('click', function (e) {
      var t = e.target.closest('[data-kgc-close],[data-kgc-dec],[data-kgc-inc],[data-kgc-rm],[data-kgc-checkout]'); if (!t) return;
      if (t.hasAttribute('data-kgc-close')) return closeCart();
      if (t.hasAttribute('data-kgc-checkout')) return goCheckout();
      var id = t.getAttribute('data-kgc-dec') || t.getAttribute('data-kgc-inc') || t.getAttribute('data-kgc-rm');
      if (t.hasAttribute('data-kgc-rm')) { KG.cart.remove(id); toast('Item removed from cart.', 'info'); return; }
      var r = KG.cart.change(id, t.hasAttribute('data-kgc-inc') ? 1 : -1); if (!r.ok) toast(r.error, 'error');
    });
  }
  function renderCart() {
    var list = d.getElementById('kgCartList'); if (!list) return;
    var cart = KG.cart.detailed(), n = cart.count;
    d.getElementById('kgCartCount').textContent = n + ' item' + (n === 1 ? '' : 's');
    d.getElementById('kgCartSub').textContent = peso(cart.subtotal);
    d.getElementById('kgCartTotal').textContent = peso(cart.subtotal);
    d.getElementById('kgCartShip').textContent = n ? 'Calculated at checkout' : '\u2014';
    if (!cart.lines.length) { list.innerHTML = '<div class="kgc-empty"><i class="fa-solid fa-basket-shopping"></i>Your cart is empty<br><a href="shop_all.html">Browse products</a></div>'; return; }
    list.innerHTML = cart.lines.map(function (l) {
      var id = esc(l.id);
      return '<div class="kgc-line' + (l.issue ? ' bad' : '') + '"><img src="' + esc(l.image) + '" alt="" onerror="this.style.visibility=\'hidden\'"><div class="kgc-info"><h4 title="' + esc(l.name) + '">' + esc(l.name) + '</h4><div>' + conditionLabel(l.condition) + '</div><p>' + peso(l.price) + ' each</p>' +
        '<b>' + (l.issue ? '<span class="warn">' + (l.issue === 'over' ? 'Only ' + l.stock + ' in stock' : 'Unavailable') + '</span>' : peso(l.subtotal)) + '</b></div>' +
        '<div class="kgc-ctl"><div class="kgc-qty"><button type="button" data-kgc-dec="' + id + '" aria-label="Decrease quantity">\u2212</button><span>' + l.qty + '</span><button type="button" data-kgc-inc="' + id + '" aria-label="Increase quantity">+</button></div>' +
        '<button type="button" class="kgc-rm" data-kgc-rm="' + id + '" aria-label="Remove item"><i class="fa-regular fa-trash-can"></i> Remove</button></div></div>';
    }).join('');
  }
  function openCart() { mountCart(); renderCart(); var c = d.getElementById('kgCart'); if (!layerOpen(c)) layerShow(c); }
  function closeCart() { var c = d.getElementById('kgCart'); if (c) layerHide(c); }
  function goCheckout() {
    var u = KG.auth.currentUser();
    if (KG.auth.isAdmin(u)) return toast('Admin accounts cannot place orders.', 'error');
    var notes = KG.cart.reconcile(); if (notes.length) { renderCart(); return toast(notes[0], 'error'); }
    if (!KG.cart.count()) return toast('Your cart is empty.', 'error');
    if (!u) { try { sessionStorage.setItem('kg_after_login', 'checkout.html'); } catch (e) { /* ignore */ } closeCart(); openAuth('login'); return toast('Please sign in before placing an order.', 'info'); }
    w.location.href = 'checkout.html';
  }

  /* ------------------------------------------------------------ sign-in / register popup (identical on every page) */
  function field(id, type, label, ph, icon, extra) {
    return '<div><label for="' + id + '">' + label + '</label><div class="kga-f"><input id="' + id + '" type="' + type + '" required placeholder="' + ph + '" autocomplete="' + (extra && extra.ac || 'off') + '"' + (extra && extra.min ? ' minlength="' + extra.min + '"' : '') + '><i class="l ' + icon + '"></i>' +
      (type === 'password' ? '<button type="button" class="kga-eye" data-kga-eye="' + id + '" aria-label="Show or hide password"><i class="fa-regular fa-eye"></i></button>' : '') + '</div></div>';
  }
  function mountAuth() {
    if (d.getElementById('kgAuth')) return;
    var a = d.createElement('div'); a.id = 'kgAuth'; a.className = 'kgx kgx-center'; a.setAttribute('role', 'dialog'); a.setAttribute('aria-modal', 'true'); a.setAttribute('aria-labelledby', 'kgAuthTitle');
    a.innerHTML = '<div class="kgx-bg" data-kga-close></div><div class="kga"><div class="kga-top"><button type="button" class="kgx-x" data-kga-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button>' +
      '<div class="kga-brand"><div class="kga-ico"><i class="fa-solid fa-user-lock"></i></div><div><h3 id="kgAuthTitle">Welcome to Kate\'s Original Gadgets</h3><p>Track orders, save your wishlist &amp; check out faster</p></div></div>' +
      '<div class="kga-tabs" role="tablist"><button type="button" role="tab" id="kgaTabLogin" class="on" data-kga-tab="login">Sign In</button><button type="button" role="tab" id="kgaTabSignup" data-kga-tab="signup">Register Account</button></div></div>' +
      '<div class="kga-body"><div class="kga-msg" id="kgaMsg" role="alert" hidden></div>' +
      '<form id="loginForm" novalidate>' + field('loginEmail', 'email', 'Email address', 'you@example.com', 'fa-regular fa-envelope', { ac: 'username' }) +
      '<div><div class="kga-row"><label for="loginPassword" style="margin:0">Password</label><a href="#" data-kga-forgot>Forgot password?</a></div><div class="kga-f" style="margin-top:4px"><input id="loginPassword" type="password" required placeholder="\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" autocomplete="current-password"><i class="l fa-solid fa-lock"></i><button type="button" class="kga-eye" data-kga-eye="loginPassword" aria-label="Show or hide password"><i class="fa-regular fa-eye"></i></button></div></div>' +
      '<button type="submit" class="kga-go"><span>Sign In</span><i class="fa-solid fa-right-to-bracket"></i></button></form>' +
      '<form id="signupForm" novalidate hidden>' + field('signupName', 'text', 'Full name', 'e.g. Maria Santos', 'fa-regular fa-user', { ac: 'name' }) + field('signupEmail', 'email', 'Email address', 'maria@example.ph', 'fa-regular fa-envelope', { ac: 'email' }) +
      field('signupPassword', 'password', 'Create password', 'Minimum 8 characters', 'fa-solid fa-key', { ac: 'new-password', min: 8 }) +
      '<button type="submit" class="kga-go"><span>Create Account</span><i class="fa-solid fa-user-plus"></i></button></form></div></div>';
    d.body.appendChild(a);
    a.addEventListener('click', function (e) {
      var t = e.target.closest('[data-kga-close],[data-kga-tab],[data-kga-eye],[data-kga-forgot]'); if (!t) return;
      if (t.hasAttribute('data-kga-close')) return closeAuth();
      if (t.hasAttribute('data-kga-tab')) return authTab(t.getAttribute('data-kga-tab'));
      if (t.hasAttribute('data-kga-eye')) { var f = d.getElementById(t.getAttribute('data-kga-eye')), show = f.type === 'password'; f.type = show ? 'text' : 'password'; t.firstChild.className = show ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye'; return; }
      if (t.hasAttribute('data-kga-forgot')) { e.preventDefault(); return forgot(); }
    });
    d.getElementById('loginForm').addEventListener('submit', onLogin);
    d.getElementById('signupForm').addEventListener('submit', onSignup);
  }
  function authMsg(text, ok) { var m = d.getElementById('kgaMsg'); if (!m) return; m.hidden = !text; m.textContent = text || ''; m.className = 'kga-msg' + (ok ? ' ok' : ''); }
  function authTab(tab) {
    var login = tab !== 'signup';
    d.getElementById('loginForm').hidden = !login; d.getElementById('signupForm').hidden = login;
    d.getElementById('kgaTabLogin').classList.toggle('on', login); d.getElementById('kgaTabSignup').classList.toggle('on', !login);
    d.getElementById('kgAuthTitle').textContent = login ? 'Welcome back to Kate\'s Original Gadgets' : 'Create your Kate\'s Gadgets account';
    authMsg('');
  }
  function openAuth(tab) {
    if (!KG.configured) return toast('The store is not connected to Supabase yet. See SETUP.md.', 'error');
    mountAuth(); authTab(tab === 'signup' ? 'signup' : 'login'); var a = d.getElementById('kgAuth'); if (!layerOpen(a)) layerShow(a);
    setTimeout(function () { var i = d.getElementById(tab === 'signup' ? 'signupName' : 'loginEmail'); if (i) i.focus(); }, 120);
  }
  function closeAuth() { var a = d.getElementById('kgAuth'); if (a) layerHide(a); }
  function busy(btn, on, label) { if (!btn) return; if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>' + label + '</span>'; } else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; } }
  function afterAuth(user, message) {
    toast(message, 'success');
    var next = null; try { next = sessionStorage.getItem('kg_after_login'); sessionStorage.removeItem('kg_after_login'); } catch (e) { /* ignore */ }
    if (KG.auth.isAdmin(user)) setTimeout(function () { w.location.href = (/\/admin\//.test(w.location.pathname) ? '' : 'admin/') + 'index.html'; }, 500);
    else if (next) setTimeout(function () { w.location.href = next; }, 350);
  }
  async function onLogin(e) {
    e.preventDefault(); var btn = e.target.querySelector('[type=submit]'); authMsg('');
    busy(btn, true, 'Signing in\u2026');
    var r = await KG.auth.login(d.getElementById('loginEmail').value, d.getElementById('loginPassword').value);
    busy(btn, false);
    if (!r.ok) return authMsg(r.error);
    e.target.reset(); closeAuth();
    afterAuth(r.user, KG.auth.isAdmin(r.user) ? 'Signed in as an administrator. Opening the dashboard\u2026' : 'Welcome back, ' + r.user.name + '!');
  }
  async function onSignup(e) {
    e.preventDefault(); var btn = e.target.querySelector('[type=submit]'); authMsg('');
    busy(btn, true, 'Creating account\u2026');
    var r = await KG.auth.register({ name: d.getElementById('signupName').value, email: d.getElementById('signupEmail').value, password: d.getElementById('signupPassword').value });
    busy(btn, false);
    if (!r.ok) { if (r.needsConfirmation) { e.target.reset(); authTab('login'); authMsg(r.error, true); return; } return authMsg(r.error); }
    e.target.reset(); closeAuth(); afterAuth(r.user, 'Account created! Welcome, ' + r.user.name + '!');
  }
  async function forgot() {
    var email = d.getElementById('loginEmail').value.trim();
    if (!email) return authMsg('Enter your account email above first, then choose Forgot password.');
    var r = await KG.auth.requestPasswordReset(email);
    if (!r.ok) return authMsg(r.error);
    authMsg('Password reset instructions were sent. Check your email.', true);
  }
  d.addEventListener('keydown', function (e) { if (e.key !== 'Escape') return; closeCart(); closeAuth(); });

  KG.ui.openCart = openCart; KG.ui.closeCart = closeCart; KG.ui.openAuth = openAuth; KG.ui.closeAuth = closeAuth;
  // Names the landing page already used, so every page shares one implementation.
  w.openCartDrawer = openCart; w.toggleCartDrawer = function () { var c = d.getElementById('kgCart'); if (layerOpen(c)) closeCart(); else openCart(); };
  w.openAuthModal = openAuth; w.closeAuthModal = closeAuth;

  /* ------------------------------------------------------------ footer + status banner */
  function mountFooter() {
    if (d.querySelector('footer') || d.getElementById('kgFooter') || /\/admin\//.test(w.location.pathname)) return;
    var f = d.createElement('footer'); f.id = 'kgFooter'; f.className = 'kgf';
    f.innerHTML = '<div><a href="shop_all.html">Shop All</a><a href="preowned.html">Pre-Owned</a><a href="support.html">Support</a><a href="about.html">About Us</a></div><div style="margin-top:8px;opacity:.75">&copy; ' + new Date().getFullYear() + ' Kate\'s Original Gadgets &middot; Demo store: all payments are simulated.</div>';
    d.body.appendChild(f);
  }
  function banner() {
    var host = d.getElementById('kg-header'), old = d.getElementById('kgBanner'); if (old) old.remove();
    var msg = '', cls = 'kgb';
    if (!KG.configured) msg = 'Setup required: add your Supabase URL and key in js/kg-config.js (see SETUP.md). Nothing can be saved until this is done.';
    else if (KG.error()) { msg = KG.error().message || 'Could not load store data.'; cls += ' err'; }
    if (!msg || !host) return;
    var b = d.createElement('div'); b.id = 'kgBanner'; b.className = cls; b.setAttribute('role', 'alert'); b.textContent = msg;
    host.parentNode.insertBefore(b, host.nextSibling);
  }

  function refresh() {
    var n = KG.cart.count();
    [].forEach.call(d.querySelectorAll('[data-kg-cart-count]'), function (el) { el.textContent = n; if (el.id === 'cartBadge') el.hidden = !n; });
    [].forEach.call(d.querySelectorAll('[data-kg-cart-total]'), function (el) { el.textContent = peso(KG.cart.detailed().subtotal); });
    d.body.classList.toggle('kg-role-admin', KG.auth.isAdmin());
  }
  var lastSig = '';
  function sig() { var u = KG.auth.currentUser(); return (u ? u.id + u.role + u.name : 'guest') + '|' + (KG.error() ? 1 : 0); }

  function boot() {
    ensureCss(); mountHeader(); mountFooter(); lastSig = sig(); refresh();
    w.addEventListener('kg:change', function () {
      if (sig() !== lastSig) { lastSig = sig(); mountHeader(); banner(); }
      refresh(); renderCart();
    });
    KG.ready().then(function () { if (sig() !== lastSig) { lastSig = sig(); mountHeader(); } banner(); refresh(); renderCart(); });
    d.addEventListener('click', function (e) {
      var m = d.getElementById('kgAccMenu'); if (m && !e.target.closest('.kgh-acc')) m.classList.remove('open');
    });
    // Deep links used on every page: ?login=1[&next=page.html] opens the sign-in popup; ?denied=1 explains an admin-area redirect.
    var q = new URLSearchParams(w.location.search), next = q.get('next');
    if (next && /^[a-z0-9_\-]+\.html(#.*)?$/i.test(next)) { try { sessionStorage.setItem('kg_after_login', next); } catch (e) { /* ignore */ } }
    KG.ready().then(function () {
      if (q.get('denied')) toast('That area is for admin accounts only.', 'error');
      if (q.get('login') && !KG.auth.currentUser()) { openAuth('login'); toast('Please sign in to continue.', 'info'); }
      if (q.has('login') || q.has('denied') || q.has('next')) { ['login', 'denied', 'next'].forEach(function (k) { q.delete(k); }); var qs = q.toString(); w.history.replaceState(null, '', w.location.pathname + (qs ? '?' + qs : '') + w.location.hash); }
    });
  }
  onReady(boot);
})(window, document);
