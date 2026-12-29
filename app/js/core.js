/* RGC POS beta 2.1.0 — core logic (multi-unit stock, cart, debt). RG Studio, creator @ryanreynaldy. */
(function (root) {
  'use strict';
  function fmtRp(n) {
    n = Math.round(Number(n) || 0);
    var neg = n < 0; n = Math.abs(n);
    return (neg ? '-Rp' : 'Rp') + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  function fmtQty(n) {
    n = Number(n) || 0;
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
  }
  /* units sorted ascending by factor; factor = how many smallest units in this unit */
  function sortedUnits(product) {
    return (product.units || []).slice().sort(function (a, b) { return a.factor - b.factor; });
  }
  /* stock breakdown in every unit, greedy from largest. e.g. 2650 piece ->
     2 tubal, 2 press, 0 bungkus, 10 piece ; plus exact totals per unit */
  function stockBreakdown(product) {
    var units = sortedUnits(product);
    var rest = Number(product.stockBase) || 0;
    var parts = [];
    for (var i = units.length - 1; i >= 0; i--) {
      var u = units[i];
      var q = u.factor > 0 ? Math.floor(rest / u.factor + 1e-9) : 0;
      if (i === 0) q = rest / u.factor;
      parts.unshift({ name: u.name, factor: u.factor, qty: q });
      rest = rest - q * u.factor;
      if (Math.abs(rest) < 1e-9) rest = 0;
    }
    return parts;
  }
  function stockText(product) {
    return stockBreakdown(product).slice().reverse()
      .filter(function (p) { return p.qty > 0; })
      .map(function (p) { return fmtQty(p.qty) + ' ' + p.name; })
      .join(' · ') || ('0 ' + (sortedUnits(product)[0] || {}).name);
  }
  function stockTotals(product) {
    return sortedUnits(product).map(function (u) {
      return { name: u.name, qty: (Number(product.stockBase) || 0) / u.factor };
    });
  }
  /* deduct stock for selling qty of a unit; never blocks (stock may go negative) */
  function deduct(product, unit, qty) {
    product.stockBase = (Number(product.stockBase) || 0) - unit.factor * qty;
    return product.stockBase;
  }
  function cartTotals(lines, discountRp) {
    var subtotal = 0, cost = 0, baseQty = 0;
    lines.forEach(function (l) {
      subtotal += l.price * l.qty;
      cost += (l.cost || 0) * l.qty;
      baseQty += l.factor * l.qty;
    });
    var discount = Math.min(Math.max(0, discountRp || 0), subtotal);
    return { subtotal: subtotal, discount: discount, total: subtotal - discount, cost: cost, profit: subtotal - discount - cost, baseQty: baseQty };
  }
  function debtRemaining(debt) {
    var paid = (debt.payments || []).reduce(function (s, p) { return s + p.amount; }, 0);
    return Math.max(0, debt.amount - paid);
  }
  /* Layout struk FIX per ukuran printer: 58mm = 32 karakter, 80mm = 48 karakter.
     Tepi/margin tidak bisa dicustom. Tulisan klien bebas (header, alamat, catatan,
     kaki multi-baris) — kalau melebihi lebar, otomatis wrap turun ke baris bawah
     di dalam batas fix. Setiap baris hasil dijamin <= W karakter. */
  function wrapText(s, W) {
    var lines = [];
    String(s == null ? '' : s).split('\n').forEach(function (para) {
      var words = para.trim().split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); return; }
      var cur = '';
      words.forEach(function (w) {
        while (w.length > W) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, W)); w = w.slice(W); }
        if (!cur) cur = w;
        else if ((cur + ' ' + w).length <= W) cur += ' ' + w;
        else { lines.push(cur); cur = w; }
      });
      if (cur) lines.push(cur);
    });
    return lines;
  }
  function escposReceipt(tx, store, widthChars) {
    var W = [32,36,48].indexOf(widthChars) >= 0 ? widthChars : 32;
    function center(s) { return wrapText(s, W).map(function (l) { var pad = Math.floor((W - l.length) / 2); return ' '.repeat(Math.max(0, pad)) + l; }); }
    function row(a, b) { a = String(a); b = String(b); if (a.length + b.length >= W) a = a.slice(0, W - b.length - 1); return a + ' '.repeat(Math.max(1, W - a.length - b.length)) + b; }
    var out = [];
    center(store.name === 'RGC Demo' ? 'RGC POS' : (store.name || 'RGC POS')).forEach(function (l) { out.push(l); });
    if (store.address) center(store.address).forEach(function (l) { out.push(l); });
    if (store.headerNote) center(store.headerNote).forEach(function (l) { out.push(l); });
    out.push('-'.repeat(W));
    out.push(row(tx.id, tx.dateText || ''));
    out.push(row('Kasir', String(tx.cashier || '-').replace(/\s*\([^)]*\)\s*$/, '')));
    if (tx.customer) wrapText('Pelanggan: ' + tx.customer, W).forEach(function (l) { out.push(l); });
    out.push('-'.repeat(W));
    tx.lines.forEach(function (l) {
      wrapText(l.name, W).forEach(function (x) { out.push(x); });
      var um = String(l.unit).match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
      var qtyText = um ? fmtQty(l.qty * parseFloat(um[1].replace(',', '.'))) + ' ' + um[2] : fmtQty(l.qty) + ' ' + l.unit;
      /* Baris jumlah x harga: bila tidak muat satu baris, jumlah di baris
         pertama dan harga satuan + total di baris kedua — tidak ada angka
         yang kepotong (kasus 23 stang x Rp157.000). */
      var left = '  ' + qtyText + ' x ' + fmtRp(l.price), right = fmtRp(l.price * l.qty);
      if (left.length + 1 + right.length <= W) out.push(row(left, right));
      else { out.push('  ' + qtyText); out.push(row('  x ' + fmtRp(l.price), right)); }
    });
    out.push('-'.repeat(W));
    if (store.showSubtotal !== false) out.push(row('Subtotal', fmtRp(tx.subtotal)));
    if (tx.discount) out.push(row('Diskon', '-' + fmtRp(tx.discount)));
    if (tx.tax) out.push(row('Pajak', fmtRp(tx.tax)));
    out.push(row('TOTAL', fmtRp(tx.total)));
    out.push(row('Bayar (' + tx.method + ')', fmtRp(tx.paid)));
    if (tx.paid > tx.total) out.push(row('Kembali', fmtRp(tx.paid - tx.total)));
    if (tx.paid < tx.total) out.push(row('Hutang (sisa)', fmtRp(tx.total - tx.paid)));
    if (store.showLunas && tx.paid >= tx.total) { out.push(''); center('[ LUNAS ]').forEach(function(l){out.push(l);}); }
    out.push('-'.repeat(W));
    center(store.footer || 'Terima kasih').forEach(function (l) { out.push(l); });
    return out.map(function (l) { return l.slice(0, W); }).join('\n');
  }
  var api = { fmtRp: fmtRp, fmtQty: fmtQty, sortedUnits: sortedUnits, stockBreakdown: stockBreakdown, stockText: stockText, stockTotals: stockTotals, deduct: deduct, cartTotals: cartTotals, debtRemaining: debtRemaining, escposReceipt: escposReceipt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RGCCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
