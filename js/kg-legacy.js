/* Add-to-cart bridge for the iPhone configurator pages.
 * The page sends only a variant id and quantity. The price, name, image,
 * condition and stock always come from the Supabase `products` table, so a
 * tampered page cannot change what a customer pays. */
(function (w) {
  'use strict';
  w.addToCart = async function (input) {
    var KG = w.KG;
    if (!KG || !input) return false;
    if (!KG.configured) { KG.ui.toast('The store is not connected to Supabase yet.', 'error'); return false; }
    await KG.ready();
    var id = String(input.id || '');
    try { await KG.catalog.ensure([id]); }
    catch (e) { KG.ui.toast('Could not check this item right now. Please try again.', 'error'); return false; }
    var r = KG.cart.add(id, Math.max(1, Number(input.quantity || input.qty || 1)));
    if (!r.ok) {
      KG.ui.toast(/no longer available/.test(r.error) ? 'This configuration is not available right now.' : r.error, 'error');
      return false;
    }
    KG.ui.toast('Added ' + r.product.name + ' to your cart.', 'success');
    KG.ui.openCart();   // same slide-over as the landing page
    return true;
  };
})(window);
