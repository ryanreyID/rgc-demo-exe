/* RGC POS beta 2.1.1 — Web POS toko sembako & grosir
   Versi: beta 2.1.1 (29 Des 2026) — hutang wajib nama pelanggan; label shortcut hanya PC/EXE
   Lisensi: RG Studio, creator @ryanreynaldy
   Struktur: js/core.js = logika murni (konversi stok, keranjang, hutang, struk ESC/POS) + test-core.js
             js/app.js  = UI + state (localStorage) + semua layar
             index.html = CSS + shell. Tanpa build step: buka lewat server statis / Firebase Hosting.
   Ryan akan ikut coding dari PC — jaga kode tetap rapi dan berlabel bagian. */
/* RGC POS beta 2.1.1 — Web POS. RG Studio, creator @ryanreynaldy.
   Web POS toko sembako & grosir. */
(function () {
'use strict';
var C = window.RGCCore;
var LS_KEY = 'rgc-demo-v1';
var $ = function (s, el) { return (el || document).querySelector(s); };
var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function uid(p) { return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function todayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dateText(ts) { var d = new Date(ts); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
/* Nama bersih tanpa role di kurung, biar Riwayat tidak dobel "Ryan (Admin) (Admin)". */
function cleanName(n) { return String(n || '').replace(/\s*\((Admin|Manager|Kasir)\)\s*$/, '').trim(); }
function cleanBy(by) { var m = String(by || '').match(/^(.*?)\s*\((Admin|Manager|Kasir)\)(?:\s*\((Admin|Manager|Kasir)\))?$/); return m ? cleanName(m[1]) + ' (' + m[2] + ')' : String(by || '-'); }
/* Satuan berawalan angka ("5 pack", "1 stang") dikalikan qty: 7 x 5 pack = 35 pack. */
function qtyUnitText(qty, unit) { var m = String(unit || '').match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/); if (m) return C.fmtQty(qty * parseFloat(m[1].replace(',', '.'))) + ' ' + m[2]; return C.fmtQty(qty) + ' ' + unit; }
function lineText(l) { return l.name + ' ' + qtyUnitText(l.qty, l.unit) + ' @' + C.fmtRp(l.price) + ' = ' + C.fmtRp(l.price * l.qty); }
/* Laba jujur: hanya baris bermodal > 0 yang dihitung. Barang modal Rp0
   (data impor) ditandai modal belum diisi, bukan laba 100%. */
function labaInfo(txs) {
  var laba = 0, kosong = {}, nKosong = 0;
  (txs || []).forEach(function (t) {
    var adaModal = false;
    (t.lines || []).forEach(function (l) {
      if ((l.cost || 0) > 0) { laba += (l.price - l.cost) * l.qty; adaModal = true; }
      else if (l.price > 0 && !kosong[l.name]) { kosong[l.name] = 1; nKosong++; }
    });
    if (adaModal) laba -= (t.discount || 0);
  });
  return { laba: laba, modalKosong: nKosong };
}
function labaHint(info) { return info.modalKosong ? 'belum akurat — modal belum diisi: ' + info.modalKosong + ' barang' : 'dari harga modal'; }
/* Retensi 90 hari: nota hutang belum lunas tidak pernah terhapus. */
function keepTx(t, debts) {
  if (t.ts >= Date.now() - 90 * 86400000) return true;
  return (debts || state.debts || []).some(function (d) { return C.debtRemaining(d) > 0 && String(d.note || '').split(' ')[0] === t.id; });
}
/* Shortcut hanya PC/EXE (Ryan 29 Des 2026): HP/tablet tidak perlu
   shortcut. Bedakan dari jenis perangkat, bukan lebar layar — tablet
   landscape lebar tetap bukan PC. EXE = jembatan rgcNative; APK =
   Capacitor; web HP/tablet = UA mobile / iPad / pointer kasar tanpa
   hover; web PC = desktop + pointer halus. */
function isPcShortcutDevice() {
  if (window.rgcNative) return true;
  if (window.Capacitor) return false;
  var ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(ua)) return false;
  if (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1) return false; /* iPad mode desktop */
  if (navigator.userAgentData && navigator.userAgentData.mobile) return false;
  var fine = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  var hover = window.matchMedia && window.matchMedia('(hover: hover)').matches;
  return !!(fine && hover);
}
/* Label shortcut di kanan tombol fungsi, baca setting per perangkat.
   Hanya tampil di PC/EXE, termasuk saat sidebar mini. */
function scLabel(key, cls) { if (!isPcShortcutDevice()) return ''; var v = (typeof scMap === 'function') ? scMap()[key] : ''; return v ? ' <kbd class="sckey' + (cls ? ' ' + cls : '') + '">' + esc(v) + '</kbd>' : ''; }
/* Hutang wajib nama pelanggan (Ryan): Umum/kosong tidak boleh hutang,
   di semua jalur. Nama manual yang diketik & dipilih tetap sah. */
function namaHutangSah(nama) { var n = String(nama == null ? (typeof cartMeta !== 'undefined' ? cartMeta.customer : '') : nama).trim(); return (n && n.toLowerCase() !== 'umum') ? n : ''; }
function tolakHutangTanpaNama() { toast('Hutang wajib atas nama pelanggan. Pilih atau ketik nama pelanggan dulu — Umum tidak bisa hutang.'); return false; }

/* ---------------- seed data awal ---------------- */
function seed() {
  var now = Date.now(), day = 86400000;
  var products = [
    { id: 'p-rokok', name: 'Rokok Kretek 12', category: 'Rokok', barcode: '8991002100011', stockBase: 2650, minBase: 240, units: [
      { name: 'piece', factor: 1, price: 1500, cost: 1100 }, { name: 'bungkus', factor: 12, price: 16000, cost: 13500 },
      { name: 'press', factor: 120, price: 155000, cost: 132000 }, { name: 'tubal', factor: 1200, price: 1500000, cost: 1290000 }] },
    { id: 'p-gula', name: 'Gula Pasir', category: 'Sembako', barcode: '8991002100028', stockBase: 320, minBase: 50, units: [
      { name: 'kilo', factor: 1, price: 17500, cost: 15500 }, { name: 'karung', factor: 50, price: 825000, cost: 760000 }] },
    { id: 'p-kopi', name: 'Kopi Sachet', category: 'Minuman', barcode: '8991002100035', stockBase: 940, minBase: 100, units: [
      { name: 'piece', factor: 1, price: 2000, cost: 1400 }, { name: 'renteng', factor: 10, price: 18000, cost: 13500 },
      { name: 'krt', factor: 120, price: 205000, cost: 158000 }] },
    { id: 'p-mie', name: 'Mie Instan Goreng', category: 'Sembako', barcode: '8991002100042', stockBase: 386, minBase: 80, units: [
      { name: 'piece', factor: 1, price: 3500, cost: 2900 }, { name: 'krt', factor: 40, price: 132000, cost: 112000 }] },
    { id: 'p-minyak', name: 'Minyak Goreng 1L', category: 'Sembako', barcode: '8991002100059', stockBase: 74, minBase: 24, units: [
      { name: 'piece', factor: 1, price: 21000, cost: 18500 }, { name: 'krt', factor: 12, price: 244000, cost: 218000 }] },
    { id: 'p-beras', name: 'Beras Premium', category: 'Sembako', barcode: '8991002100066', stockBase: 175, minBase: 25, units: [
      { name: 'kilo', factor: 1, price: 14500, cost: 12800 }, { name: 'karung', factor: 25, price: 350000, cost: 312500 }] },
    { id: 'p-telur', name: 'Telur Ayam', category: 'Sembako', barcode: '8991002100073', stockBase: 212, minBase: 60, units: [
      { name: 'butir', factor: 1, price: 2500, cost: 2000 }, { name: 'tray', factor: 30, price: 68000, cost: 57000 }] },
    { id: 'p-sabun', name: 'Sabun Mandi', category: 'Perawatan', barcode: '8991002100080', stockBase: 18, minBase: 48, units: [
      { name: 'piece', factor: 1, price: 4500, cost: 3400 }, { name: 'renteng', factor: 12, price: 50000, cost: 39500 },
      { name: 'krt', factor: 144, price: 575000, cost: 465000 }] },
    { id: 'p-teh', name: 'Teh Celup Isi 25', category: 'Minuman', barcode: '8991002100097', stockBase: 56, minBase: 12, units: [
      { name: 'piece', factor: 1, price: 6500, cost: 5000 }, { name: 'krt', factor: 48, price: 295000, cost: 232000 }] },
    { id: 'p-susu', name: 'Susu Kental Manis', category: 'Minuman', barcode: '8991002100103', stockBase: 0, minBase: 24, units: [
      { name: 'piece', factor: 1, price: 12000, cost: 9800 }, { name: 'krt', factor: 48, price: 552000, cost: 462000 }] }
  ];
  var customers = [
    { id: 'c-1', name: 'Bu Sari', phone: '0812-3456-7801', address: 'Ngrojo', points: 124 },
    { id: 'c-2', name: 'Pak Haji Mahmud', phone: '0813-3456-7802', address: 'Bangilan' },
    { id: 'c-3', name: 'Warung Bu Tini', phone: '0857-3456-7803', address: 'Sidokumpul', points: 486 },
    { id: 'c-4', name: 'Mas Dedi', phone: '0822-3456-7804', address: 'Ngrojo' }
  ];
  var users = [
    { id: 'u-admin', name: 'Ryan (Admin)', role: 'Admin', username: 'admin', password: '111111', pin: '111111', color: '#0e9f6e' },
    { id: 'u-manager', name: 'Sinta (Manager)', role: 'Manager', username: 'manager', password: '111111', pin: '111111', color: '#2563eb' },
    { id: 'u-kasir', name: 'Budi (Kasir)', role: 'Kasir', username: 'kasir', password: '111111', pin: '111111', color: '#f59e0b' }
  ];
  /* transaksi contoh 7 hari terakhir supaya dashboard & laporan langsung hidup */
  var txs = [], seq = 1000;
  var plan = [ [6, 9], [5, 12], [4, 8], [3, 14], [2, 11], [1, 15], [0, 7] ];
  var picks = [ [0, 1, 2], [2, 1, 1], [1, 0, 3], [3, 0, 5], [0, 0, 4], [4, 0, 2], [5, 0, 5], [6, 1, 1], [0, 2, 1], [2, 0, 10], [8, 0, 2], [1, 1, 1] ];
  plan.forEach(function (pd) {
    for (var i = 0; i < pd[1]; i++) {
      var pk = picks[(seq + i) % picks.length], p = products[pk[0]], u = p.units[pk[1]];
      var ts = now - pd[0] * day - (pd[1] - i) * 3600000;
      var total = u.price * pk[2];
      txs.push({ id: 'TRX-' + (++seq), ts: ts, cashier: i % 3 === 0 ? 'Sinta (Manager)' : 'Budi (Kasir)', customer: i % 4 === 0 ? customers[i % 4].name : '',
        lines: [{ productId: p.id, name: p.name, unit: u.name, factor: u.factor, qty: pk[2], price: u.price, cost: u.cost }],
        subtotal: total, discount: 0, total: total, paid: total, method: ['Tunai', 'Tunai', 'QRIS', 'Transfer'][i % 4] });
    }
  });
  txs.sort(function (a, b) { return b.ts - a.ts; });
  return {
    v: 1, store: { name: 'RGC POS', address: 'Bangilan, Tuban', footer: 'Terima kasih sudah belanja\nBarang yang sudah dibeli tidak dapat ditukar', headerNote: 'Sembako & kebutuhan harian', paper: '58', taxPct: 0 },
    users: users, products: products, customers: customers, txs: txs,
    debts: [], /* hutang contoh lama dibersihkan 1.0.11 */
    priceHistory: [
      { ts: now - 5 * day, product: 'Gula Pasir', unit: 'kilo', from: 17000, to: 17500, by: 'Ryan (Admin)' },
      { ts: now - 2 * day, product: 'Rokok Kretek 12', unit: 'bungkus', from: 15500, to: 16000, by: 'Sinta (Manager)' }
    ],
    shifts: [], cartDraft: [], seq: seq, updatedAt: now, heldBills: [], cashOuts: [], purchases: [], cashEntries: [], cashStartAt: now, opnameLog: [],
    suppliers: [{ id: 'sup-1', name: 'CV Sumber Rejeki', phone: '0812-1111-2222' }, { id: 'sup-2', name: 'UD Berkah Sembako', phone: '0813-3333-4444' }],
    purchaseOrders: [{ id: 'PO-1001', supplier: 'CV Sumber Rejeki', productId: 'p-gula', product: 'Gula Pasir', unit: 'karung', factor: 50, qty: 4, ts: now - 1 * day, status: 'Menunggu' }]
  };
}
function catalog100(){ return [["Beras IR64", "Sembako", 13500, "kilo"], ["Beras Ramos", "Sembako", 15000, "kilo"], ["Gula Merah", "Sembako", 18000, "kilo"], ["Garam Dapur 500g", "Sembako", 4000, "piece"], ["Tepung Terigu 1kg", "Sembako", 12000, "piece"], ["Tepung Beras 500g", "Sembako", 7000, "piece"], ["Tepung Tapioka 500g", "Sembako", 8000, "piece"], ["Minyak Goreng 2L", "Sembako", 42000, "piece"], ["Minyak Goreng 500ml", "Sembako", 11000, "piece"], ["Margarin 200g", "Sembako", 9000, "piece"], ["Mentega 200g", "Sembako", 18000, "piece"], ["Kecap Manis 600ml", "Bumbu", 22000, "piece"], ["Kecap Asin 150ml", "Bumbu", 9000, "piece"], ["Saus Sambal 340ml", "Bumbu", 15000, "piece"], ["Saus Tomat 340ml", "Bumbu", 13000, "piece"], ["Cuka Makan 150ml", "Bumbu", 6000, "piece"], ["MSG 250g", "Bumbu", 12000, "piece"], ["Kaldu Bubuk Sachet", "Bumbu", 1000, "piece"], ["Merica Bubuk Sachet", "Bumbu", 1000, "piece"], ["Ketumbar Bubuk Sachet", "Bumbu", 1000, "piece"], ["Kunyit Bubuk Sachet", "Bumbu", 1000, "piece"], ["Bawang Putih", "Sembako", 38000, "kilo"], ["Bawang Merah", "Sembako", 35000, "kilo"], ["Cabai Rawit", "Sembako", 45000, "kilo"], ["Cabai Merah", "Sembako", 40000, "kilo"], ["Kentang", "Sembako", 18000, "kilo"], ["Wortel", "Sembako", 15000, "kilo"], ["Tomat", "Sembako", 12000, "kilo"], ["Kacang Tanah", "Sembako", 28000, "kilo"], ["Kacang Hijau", "Sembako", 24000, "kilo"], ["Kedelai", "Sembako", 14000, "kilo"], ["Jagung Pipil", "Sembako", 9000, "kilo"], ["Mie Telur 200g", "Makanan", 6000, "piece"], ["Bihun Jagung", "Makanan", 7000, "piece"], ["Soun 100g", "Makanan", 5000, "piece"], ["Makaroni 200g", "Makanan", 8000, "piece"], ["Kerupuk Udang 250g", "Makanan", 12000, "piece"], ["Kerupuk Bawang", "Makanan", 10000, "piece"], ["Emping Melinjo 250g", "Makanan", 22000, "piece"], ["Abon Sapi 100g", "Makanan", 28000, "piece"], ["Sarden Kaleng 155g", "Makanan", 14000, "piece"], ["Kornet Sapi 198g", "Makanan", 26000, "piece"], ["Telur Asin", "Makanan", 4000, "butir"], ["Susu UHT 1L", "Minuman", 19000, "piece"], ["Susu UHT 250ml", "Minuman", 7000, "piece"], ["Susu Bubuk Sachet", "Minuman", 4000, "piece"], ["Kopi Bubuk 200g", "Minuman", 24000, "piece"], ["Kopi Sachet 3in1", "Minuman", 2000, "piece"], ["Teh Melati 40g", "Minuman", 6000, "piece"], ["Teh Celup Isi 50", "Minuman", 11000, "piece"], ["Sirup Cocopandan 460ml", "Minuman", 18000, "piece"], ["Sirup Melon 460ml", "Minuman", 18000, "piece"], ["Air Mineral 600ml", "Minuman", 4000, "piece"], ["Air Mineral 1,5L", "Minuman", 7000, "piece"], ["Air Galon 19L", "Minuman", 20000, "piece"], ["Minuman Soda 1L", "Minuman", 12000, "piece"], ["Es Teh Botol 350ml", "Minuman", 6000, "piece"], ["Jus Kotak 250ml", "Minuman", 8000, "piece"], ["Biskuit Kaleng", "Snack", 45000, "piece"], ["Biskuit Sachet", "Snack", 2000, "piece"], ["Wafer Cokelat", "Snack", 2000, "piece"], ["Cokelat Batang 65g", "Snack", 15000, "piece"], ["Permen Kopi", "Snack", 500, "piece"], ["Permen Mint", "Snack", 500, "piece"], ["Kacang Kulit 250g", "Snack", 18000, "piece"], ["Kuaci 100g", "Snack", 9000, "piece"], ["Chiki Snack", "Snack", 2000, "piece"], ["Keripik Singkong", "Snack", 5000, "piece"], ["Roti Tawar", "Snack", 16000, "piece"], ["Selai Cokelat 250g", "Snack", 22000, "piece"], ["Sabun Cuci Piring 800ml", "Rumah Tangga", 18000, "piece"], ["Deterjen Bubuk 800g", "Rumah Tangga", 22000, "piece"], ["Deterjen Cair Sachet", "Rumah Tangga", 1500, "piece"], ["Pewangi Pakaian Sachet", "Rumah Tangga", 1500, "piece"], ["Pemutih Pakaian 500ml", "Rumah Tangga", 9000, "piece"], ["Pembersih Lantai 800ml", "Rumah Tangga", 17000, "piece"], ["Sabun Mandi Cair 400ml", "Perawatan", 28000, "piece"], ["Sampo Sachet", "Perawatan", 1000, "piece"], ["Sampo Botol 170ml", "Perawatan", 24000, "piece"], ["Pasta Gigi 190g", "Perawatan", 16000, "piece"], ["Sikat Gigi", "Perawatan", 8000, "piece"], ["Deodoran 50ml", "Perawatan", 18000, "piece"], ["Bedak Tabur 100g", "Perawatan", 12000, "piece"], ["Minyak Rambut 100ml", "Perawatan", 15000, "piece"], ["Tisu Wajah 250 sheet", "Rumah Tangga", 12000, "piece"], ["Tisu Toilet Roll", "Rumah Tangga", 6000, "piece"], ["Pembalut Isi 10", "Perawatan", 14000, "piece"], ["Popok Bayi Isi 10", "Perawatan", 22000, "piece"], ["Kapas 50g", "Perawatan", 7000, "piece"], ["Plester Luka Isi 10", "Perawatan", 6000, "piece"], ["Obat Nyamuk Bakar", "Rumah Tangga", 6000, "piece"], ["Obat Nyamuk Semprot 600ml", "Rumah Tangga", 32000, "piece"], ["Lilin Penerangan", "Rumah Tangga", 8000, "piece"], ["Korek Api Gas", "Rumah Tangga", 3000, "piece"], ["Baterai AA Isi 2", "Rumah Tangga", 12000, "piece"], ["Lampu LED 9W", "Rumah Tangga", 28000, "piece"], ["Sapu Ijuk", "Rumah Tangga", 25000, "piece"], ["Pel Lantai", "Rumah Tangga", 30000, "piece"], ["Ember Plastik 20L", "Rumah Tangga", 35000, "piece"], ["Gas LPG 3kg", "Sembako", 22000, "piece"]].map(function(x,i){ var unit=x[3]; var units=[{name:unit,factor:1,price:x[2],priceGrosir:Math.round(x[2]*0.94/100)*100,cost:Math.round(x[2]*0.86/100)*100}]; if(unit==='piece')units.push({name:'krt',factor:24,price:Math.round(x[2]*24*0.92/100)*100,priceGrosir:Math.round(x[2]*24*0.88/100)*100,cost:Math.round(x[2]*24*0.82/100)*100}); if(unit==='kilo')units.push({name:'karung',factor:25,price:Math.round(x[2]*25*0.93/100)*100,priceGrosir:Math.round(x[2]*25*0.89/100)*100,cost:Math.round(x[2]*25*0.84/100)*100}); return {id:'p-cat-'+(i+1),name:x[0],category:x[1],barcode:'8992000'+String(100000+i),stockBase:120+(i%40)*10,minBase:10,trackStock:true,units:units}; }); }
var state;
try { state = JSON.parse(localStorage.getItem(LS_KEY)) || seed(); } catch (e) { state = seed(); }
if (!state.realData) catalog100().forEach(function(cp){ if (!state.products.some(function(p){return p.name===cp.name;})) state.products.push(cp); });
['heldBills','cashOuts','purchases','cashEntries','opnameLog','suppliers','purchaseOrders','auditLog'].forEach(function(k){ if(!state[k]) state[k]=[]; });
/* Kas mulai dicatat saat fitur Pembukuan/Kas 1.0.13 pertama hidup di
   perangkat ini; transaksi lama tidak dihitung ulang (anti dobel). */
if (!state.cashStartAt) state.cashStartAt = Date.now();
['deletedPurchaseIds','deletedCashIds'].forEach(function(k){ if(!state[k]) state[k]=[]; });
if (state.store.taxPct == null) state.store.taxPct = 0;
if (state.store.headerNote == null) state.store.headerNote = '';
state.users.forEach(function(u){ if(!u.username){ u.username = u.role.toLowerCase(); u.password = u.role.toLowerCase(); } });
if (state.store.lowStockWarn == null) state.store.lowStockWarn = false;
if (state.store.showPromo == null) state.store.showPromo = false;
if (state.store.showPoints == null) state.store.showPoints = false;
if (state.store.showDiskon == null) state.store.showDiskon = false;
if (!state.store.payMethods) state.store.payMethods = ['Tunai'];
/* Fitur on/off (Ryan 29 Des 2026): satu tempat di Pengaturan → Fitur
   On/Off khusus Admin. Default ON, kecuali yang memang default mati
   sebelumnya (poin/promo/diskon/peringatan stok/kotak LUNAS, dan
   Split/Hutang mengikuti metode bayar yang sudah dipilih toko). */
function featureDefaults(store) {
  var pm = (store && store.payMethods) || ['Tunai'];
  return { kas: true, nota: true, poin: !!(store && store.showPoints),
    promo: !!(store && store.showPromo), diskon: !!(store && store.showDiskon),
    split: pm.indexOf('Split') >= 0, hutang: pm.indexOf('Hutang') >= 0,
    scanKamera: true, fotoBarang: true,
    peringatanStok: !!(store && store.lowStockWarn),
    kotakLunas: !!(store && store.showLunas), backupBulanan: true };
}
function ensureFeatures(store) {
  store = store || state.store;
  var d = featureDefaults(store);
  if (!store.features || typeof store.features !== 'object') store.features = {};
  Object.keys(d).forEach(function (k) { if (store.features[k] == null) store.features[k] = d[k]; });
  return store.features;
}
function feat(k) { return !!ensureFeatures(state.store)[k]; }
ensureFeatures(state.store);
if (!state.cashOffPeriods) state.cashOffPeriods = [];
try { var __sb = JSON.parse(localStorage.getItem('rgc-settings-backup') || 'null'); if (__sb && (__sb.settingsUpdatedAt || 0) > ((state.store && state.store.settingsUpdatedAt) || 0)) state.store = __sb; } catch (e) {}
ensureFeatures(state.store);
if (!state.store.boldLines) state.store.boldLines = ['Subtotal','TOTAL','Bayar','Kembali','Hutang'];
state.products.forEach(function(p){
  if (p.trackStock == null) p.trackStock = true;
  });
state.users.forEach(function(u){
  if (u.password === '222222' || u.password === '333333' || !/^\d{6}$/.test(u.password || '')) u.password = '111111';
  u.pin = u.password;
});
var session = null; /* {user, shift} */
var view = 'dashboard';
var cart = state.cartDraft || [];
var cartMeta = { customer: '', asked: false, discount: 0, discountPct: 0, method: 'Tunai', paid: '' };
function cartCalc() { var base = C.cartTotals(cart, 0); var disc = Math.min(base.subtotal, (feat('diskon') ? (cartMeta.discount || 0) : 0) + (feat('promo') ? Math.round(base.subtotal * (cartMeta.discountPct || 0) / 100) : 0)); var tax = Math.round((base.subtotal - disc) * (state.store.taxPct || 0) / 100); return { subtotal: base.subtotal, discount: disc, tax: tax, total: base.subtotal - disc + tax, cost: base.cost }; }
var kasirQuery = '', barangQuery = '', laporanRange = '7', laporanDate = '', kasirCat = '';
var pengaturanCat = 'set-toko', pembukuanRange = '30', kasRange = '30', pembukuanTab = 'nota';
var btChar = null, btName = '';
var usbDev = null, usbName = '', usbIface = 0, usbEndpoint = 1;
/* ---- tanda kotor per objek (1.0.11) ----
   Setiap objek yang berubah lokal dicap _upd. Merge pull/push memilih
   _upd terbesar, jadi edit lokal yang belum ter-push tidak ditimpa pull
   dan perangkat diam tidak menimpa edit terbaru. lastSeen dikecualikan
   dari cap supaya heartbeat tidak mengalahkan edit password/role. */
var __objHash = {}, __lastStamp = 0;
function stampNow(o) { var t = Math.max(Date.now(), (o && o._upd || 0) + 1, __lastStamp + 1); __lastStamp = t; return t; }
var SYNC_COLS = ['products','customers','txs','debts','users','heldBills','cashOuts','purchases','cashEntries','purchaseOrders','suppliers','shifts'];
function objHash(o) { var c = {}; Object.keys(o || {}).forEach(function (k) { if (k !== '_upd' && k !== 'lastSeen') c[k] = o[k]; }); return JSON.stringify(c); }
function stampDirty(baseline) {
  SYNC_COLS.forEach(function (col) {
    (state[col] || []).forEach(function (o) {
      if (!o || !o.id) return;
      var key = col + ':' + o.id, h = objHash(o);
      if (__objHash[key] == null) {
        /* Objek BARU lokal (tambah barang/pelanggan) wajib dicap juga.
           Dulu di sini hanya baseline tanpa cap, jadi barang baru tidak
           punya _upd dan kalah dari salinan lama perangkat lain. */
        if (!baseline && !o._upd) o._upd = stampNow(o);
        __objHash[key] = objHash(o); return;
      }
      if (__objHash[key] !== h) { if (!baseline) o._upd = stampNow(o); __objHash[key] = objHash(o); }
    });
  });
}
function refreshObjHash() { __objHash = {}; stampDirty(true); }
function save() {
  state.cartDraft = cart; state.updatedAt = Date.now();
  stampDirty(false);
  var okLokal = true;
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { okLokal = false; toast('Penyimpanan penuh — data BELUM tersimpan. Export CSV lalu bersihkan data lama.'); }
  if (typeof syncGen !== 'undefined') syncGen++;
  queueSync();
  return okLokal;
}
function toast(msg) { var t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, 3400); }
function can(perm) {
  if (!session) return false;
  var role = session.user.role;
  /* Pembukuan + Kas di dalamnya: Admin saja (Ryan 29 Des 2026).
     Harga modal & foto nota ikut terkunci; hak role tidak bisa membukanya. */
  if (perm === 'pembukuan') return role === 'Admin' && (feat('nota') || feat('kas'));
  if (perm === 'kas') return role === 'Admin' && feat('kas');
  var def = { dashboard:1, kasir:1, barang:1, barangEdit:1, hargaEdit:1, pelanggan:1, hutang:1, pembukuan:1, kas:1, laporan:1, karyawan:1, pengaturan:1, shortcut:1, riwayat:1, diskonBesar:1 };
  var rp = (state.rolePerms || {})[role];
  if (rp && rp[perm] != null) return !!rp[perm];
  var map = { dashboard:['Admin','Manager','Kasir'], kasir:['Admin','Manager','Kasir'], barang:['Admin','Manager'], barangEdit:['Admin','Manager'], hargaEdit:['Admin','Manager'], pelanggan:['Admin','Manager','Kasir'], hutang:['Admin','Manager','Kasir'], pembukuan:['Admin'], kas:['Admin'], laporan:['Admin','Manager'], karyawan:['Admin'], pengaturan:['Admin','Manager'], shortcut:['Admin','Manager','Kasir'], riwayat:['Admin','Manager','Kasir'], diskonBesar:['Admin','Manager'] };
  return (map[perm] || []).indexOf(role) >= 0;
}
var NAV = [
  /* Ikon menu identik & mudah dibedakan (Ryan 29 Des): Pembukuan
     kalkulator, Laporan grafik naik, Buku Hutang buku+koin, Pengaturan
     roda gigi (BUKAN printer; printer hanya untuk printer). */
  ['dashboard', 'Dashboard', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'],
  ['kasir', 'Kasir', 'M3 4h2l2.4 12.2a1.8 1.8 0 0 0 1.8 1.4h8.9a1.8 1.8 0 0 0 1.8-1.4L21.5 8H6M10 21h.01M18 21h.01'],
  ['barang', 'Barang & Stok', 'M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9M7.8 5.2l8.5 4.5'],
  ['pelanggan', 'Pelanggan', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0'],
  ['hutang', 'Buku Hutang', 'M5 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5zM5 3v18M8.5 7.5h5M8.5 11h3.5M17.2 20.7a4.3 4.3 0 1 0 0-8.6 4.3 4.3 0 0 0 0 8.6zM17.2 14.2v4.6M15.7 15.4h2.2a1.1 1.1 0 0 1 0 2.2h-1.4'],
  ['pembukuan', 'Pembukuan', 'M6 2.5h12V21H6zM8.8 6h6.4v3.2H8.8zM9 13h.01M12 13h.01M15 13h.01M9 16.5h.01M12 16.5h.01M15 16.5h.01'],
  ['laporan', 'Laporan', 'M3 3v18h18M7 17v-5M11.5 17V8M16 17v-8M20 17V6M6.5 10.5 11 7l3.5 2.5L19 5M16.8 5H19v2.2'],
  ['karyawan', 'Karyawan & Role', 'M9 11a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM2.8 20a6.2 6.2 0 0 1 12.4 0M16.5 4.6a3.6 3.6 0 0 1 0 6.6M18.8 14.2a6.2 6.2 0 0 1 2.4 5.8'],
  ['pengaturan', 'Pengaturan', 'M19 10.3 19.1 11 21.2 10.7v2.6L19.1 13 19 13.7 18.2 15.7l-.4.6 1.6 1.3-1.8 1.8-1.3-1.6-.6.4-2 .8-.1.7h-2.6L11 19.1l-.7-.1-2-.8-.6-.4-1.3 1.6-1.8-1.8 1.6-1.3-.4-.6L5 13.7 4.9 13 2.8 13.3v-2.6L4.9 11 5 10.3l.8-2 .4-.6-1.6-1.3 1.8-1.8 1.3 1.6.6-.4 2-.8.1-.7h2.6l.1.7 2 .8.6.4 1.3-1.6 1.8 1.8-1.6 1.3.4.6zM12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z'],
  ['riwayat', 'Riwayat Update', 'M3.5 12a8.5 8.5 0 1 1 2.5 6M3.5 12H8M3.5 12V7.5M12 7.5V12l3.2 2']
];
function icon(path) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>'; }
function initials(name) { return name.replace(/\(.*\)/, '').trim().split(/\s+/).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase(); }

/* ---------------- login ---------------- */
var loginPick = null, pinBuf = '';
function renderLogin() {
  $('#app').style.display = 'none'; $('#login').style.display = 'grid';
  if (!loginPick) loginPick = state.users[0].id;
  $('#login').innerHTML =
  '<div class="login-brand"><div>' +
    '<div class="logo"><div class="logo-mark"><img src="logo-wa.png" alt="RGC POS"></div><div><b>RGC POS</b><small>Web POS Toko Sembako &amp; Grosir beta 2.1.1</small></div></div>' +
     '<div style="height:36px"></div><h1>Kasir &amp; stok<br><em>multi-satuan</em></h1>' +
    '<p>Untuk toko sembako dan grosir: jual per piece sampai karung, stok dan harga tiap satuan tercatat rapi.</p>' +
    '<div style="height:22px"></div><div class="feat">' +
      '<div><b>Multi-satuan</b><span>Harga dan stok tiap satuan</span></div>' +
      '<div><b>Struk thermal</b><span>58mm dan 80mm</span></div>' +
      '<div><b>Role karyawan</b><span>Admin, Manager, Kasir</span></div>' +
    '</div></div>' +
    '<div class="login-foot">RGC POS beta 2.1.1 · RG Studio · creator @ryanreynaldy</div></div>' +
  '<div class="login-panel"><div class="login-card">' +
    '<h2>Masuk kasir</h2><p class="sub">Masukkan username dan password karyawan. Setiap penjualan tercatat atas nama karyawan yang bertugas.</p>' +
    '<label class="f">Username</label><input class="inp" id="login-user" placeholder="Username" value="" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-form-type="other">' +
    '<div style="height:12px"></div><label class="f">Password</label><input class="inp" id="login-pass" type="password" placeholder="Password" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-form-type="other">' +
    '<div style="height:16px"></div><button class="btn block" id="login-go" style="padding:15px;font-size:16px">Masuk</button>' +
  '</div></div>';
  function doLogin() {
    var un = $('#login-user').value.trim().toLowerCase(), pw = $('#login-pass').value;
    var u = state.users.filter(function (x) { return (x.username || '').toLowerCase() === un && x.password === pw; })[0];
    if (u) { startSession(u); return; }
    toast('Username atau password salah. Coba lagi.');
  }
  $('#login-go').onclick = doLogin;
  $('#login-user').onkeydown = function (e) { if (e.key === 'Enter') $('#login-pass').focus(); };
  setTimeout(function(){ var u=$('#login-user'); if(u) u.focus(); }, 60);
  $('#login-pass').onkeydown = function (e) { if (e.key === 'Enter') doLogin(); };
}
function startSession(user) {
  var open = state.shifts.filter(function (s) { return s.userId === user.id && !s.closedAt; })[0];
  /* Shift tercatat otomatis saat login (tanpa kas awal/tutup kas wajib,
     itu sudah dibatalkan Ryan) supaya Shift terakhir tidak selalu "-". */
  if (!open) { open = { id: uid('shift'), userId: user.id, user: user.name, openedAt: Date.now(), closedAt: null, cashStart: 0, auto: true }; state.shifts.unshift(open); }
  session = { user: user, shift: open }; try { localStorage.setItem('rgc-session', user.id); } catch (e) {}
  user.lastSeen = Date.now();
  audit('Login', cleanName(user.name) + ' masuk sebagai ' + user.role);
  save();
  view = 'dashboard';
  renderApp();
  toast('Selamat bertugas, ' + user.name.replace(/\(.*\)/, '').trim() + '.');
}
function openShiftModal() {
  openModal('<h3>Buka shift</h3><p class="msub">Masukkan kas awal di laci. Penjualan shift ini tercatat atas nama <b>' + esc(session.user.name) + '</b>.</p>' +
    '<label class="f">Kas awal (Rp)</label><input class="inp" id="shiftcash" type="number" inputmode="numeric" value="200000">' +
    '<div class="modal-actions"><button class="btn ghost" id="shiftlater">Nanti saja</button><button class="btn" id="shiftopen">Buka shift</button></div>');
  $('#shiftlater').onclick = closeModal;
  $('#shiftopen').onclick = function () {
    var sh = { id: uid('shift'), userId: session.user.id, user: session.user.name, openedAt: Date.now(), closedAt: null, cashStart: Number($('#shiftcash').value) || 0 };
    state.shifts.unshift(sh); session.shift = sh; save(); closeModal(); renderApp();
    toast('Shift dibuka. Kas awal ' + C.fmtRp(sh.cashStart) + '.');
  };
}
function closeShift() {
  if (!session.shift) { toast('Belum ada shift yang terbuka.'); return; }
  var sh = session.shift;
  var txs = state.txs.filter(function (t) { return t.ts >= sh.openedAt && t.cashier === sh.user; });
  var cash = txs.filter(function (t) { return t.method === 'Tunai'; }).reduce(function (s, t) { return s + t.total; }, 0);
  var total = txs.reduce(function (s, t) { return s + t.total; }, 0);
  var cashOut = state.cashOuts.filter(function (c) { return c.ts >= sh.openedAt && c.by === sh.user; }).reduce(function (s, c) { return s + c.amount; }, 0);
  openModal('<h3>Tutup shift</h3><p class="msub">' + esc(sh.user) + ' · dibuka ' + dateText(sh.openedAt) + '</p>' +
    '<div class="totrow"><span>Transaksi</span><b>' + txs.length + '</b></div>' +
    '<div class="totrow"><span>Total penjualan</span><b>' + C.fmtRp(total) + '</b></div>' +
    '<div class="totrow"><span>Penjualan tunai</span><b>' + C.fmtRp(cash) + '</b></div>' +
    '<div class="totrow"><span>Kas awal</span><b>' + C.fmtRp(sh.cashStart) + '</b></div>' +
    '<div class="totrow"><span>Kas keluar</span><b>−' + C.fmtRp(cashOut) + '</b></div>' +
    '<div class="totrow grand"><span>Kas seharusnya di laci</span><span>' + C.fmtRp(sh.cashStart + cash - cashOut) + '</span></div>' +
    '<div class="modal-actions"><button class="btn ghost" onclick="document.getElementById(\'modalwrap\').classList.remove(\'open\')">Batal</button><button class="btn warn" id="shiftclose">Tutup shift &amp; keluar</button></div>');
  $('#shiftclose').onclick = function () {
    sh.closedAt = Date.now(); sh.cashExpected = sh.cashStart + cash - cashOut; save(); closeModal();
    session = null; renderLogin(); toast('Shift ditutup. Sampai jumpa.');
  };
}
/* ---------------- shell ---------------- */
function deviceTheme(){ try { return localStorage.getItem('rgc-theme') || state.store.theme || 'terang'; } catch (e) { return state.store.theme || 'terang'; } }
function applyTheme(){ document.body.classList.toggle('dark', deviceTheme() === 'gelap'); }
document.addEventListener('click', function(e){ if (e.target && e.target.id === 'btntheme') { var __th = deviceTheme() === 'gelap' ? 'terang' : 'gelap'; try { localStorage.setItem('rgc-theme', __th); } catch (err) {} audit('Ubah tema perangkat', 'tema → ' + __th + ' (perangkat ini saja)'); save(); renderApp(); } });
function renderApp() { var m0 = document.getElementById('main'); if (m0) m0.style.pointerEvents = ''; applyTheme();
  var __formSnap = null;
  if (view === 'pengaturan') {
    __formSnap = {};
    document.querySelectorAll('#main input[id], #main select[id], #main textarea[id]').forEach(function (el) {
      if (el.type !== 'file') __formSnap[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    });
    document.querySelectorAll('#main [data-payset]').forEach(function (el) { __formSnap['payset-' + el.dataset.payset] = el.checked; });
    if (!Object.keys(__formSnap).length) __formSnap = null;
  }
  $('#login').style.display = 'none'; $('#app').style.display = 'block';
  var navItems = NAV.filter(function (n) { return n[0] === 'pengaturan' ? (can('pengaturan') || can('shortcut')) : can(n[0]); });
  if (view === 'shortcut') { view = 'pengaturan'; pengaturanCat = 'set-shortcut'; }
  if (view === 'pembukuan' && !can('pembukuan')) { view = 'kasir'; setTimeout(function(){ toast(session.user.role !== 'Admin' ? 'Pembukuan hanya untuk Admin.' : 'Pembukuan sedang OFF di Pengaturan → Fitur On/Off.'); }, 50); }
  else if (view === 'pengaturan' && !(can('pengaturan') || can('shortcut'))) view = 'kasir';
  else if (view !== 'pengaturan' && !can(view)) view = 'kasir';
  var sh = session.shift;
  $('#app').innerHTML =
  '<aside class="sidebar">' +
    '<div class="logo"><div class="logo-mark"><img src="logo-wa.png" alt="RGC POS"></div><div><b>RGC POS</b><small>Web POS beta 2.1.1</small></div></div>' +
    '<nav class="nav">' + navItems.map(function (n) {
      return '<button data-nav="' + n[0] + '" title="' + n[1] + '" class="' + (view === n[0] ? 'on' : '') + '">' + icon(n[2]) + '<span>' + n[1] + '</span></button>';
    }).join('') + '</nav>' +
    '<div class="side-foot">' +
      '<div class="who"><span class="avatar" style="background:' + session.user.color + '">' + initials(session.user.name) + '</span><span style="flex:1"><b>' + esc(session.user.name) + '</b><span>' + session.user.role + '</span></span></div>' +
      '<div style="display:flex;gap:8px;margin-top:14px"><button class="btn ghost sm" id="btnswitch" style="flex:1">Ganti kasir</button><button class="btn ghost sm" id="btnlogout" style="flex:1">Keluar</button></div>' +
      (session.user.role === 'Admin' ? '<div style="margin-top:10px;font-size:12px;color:var(--mut)">Kasir online: ' : '<div style="display:none">') + state.users.filter(function(u){return Date.now()-(u.lastSeen||0)<180000;}).map(function(u){return esc(u.name);}).join(', ') + '</div>' +
    '</div></aside>' +
  '<main class="main" id="main"></main>' +
  '<nav class="bottomnav">' + navItems.map(function (n) {
    return '<button data-nav="' + n[0] + '" class="' + (view === n[0] ? 'on' : '') + '">' + icon(n[2]) + n[1].split(' ')[0] + '</button>';
  }).join('') + '</nav>';
  document.body.classList.toggle('side-min', localStorage.getItem('rgc-side-min') !== '0');
  var lg = document.querySelector('.sidebar .logo');
  if (lg) lg.onclick = function () { var m = document.body.classList.toggle('side-min'); try { localStorage.setItem('rgc-side-min', m ? '1' : '0'); } catch (e) {} };
  $$('[data-nav]').forEach(function (b) { b.onclick = function () { closeModal(); view = b.dataset.nav; renderApp(); window.scrollTo(0, 0); }; });
  $('#btnlogout').onclick = function () { if (!confirm('Keluar dari akun ini?')) return; audit('Logout', cleanName(session.user.name) + ' keluar'); if (session.shift && !session.shift.closedAt) session.shift.closedAt = Date.now(); save(); session = null; try { localStorage.removeItem('rgc-session'); } catch (e) {} renderLogin(); };
  $('#btnswitch').onclick = function () {
    openModal('<h3>Ganti kasir</h3><p class="msub">Pilih karyawan, masukkan PIN 6 angka (sama dengan password login). Keranjang tablet ini tetap aman.</p>' +
      '<label class="f">Karyawan</label><select class="inp" id="sw-user" style="width:100%">' + state.users.map(function(u){ return '<option value="' + u.id + '">' + esc(u.name) + ' — ' + u.role + '</option>'; }).join('') + '</select>' +
      '<label class="f" style="margin-top:12px">PIN</label><input class="inp" id="sw-pin" type="password" inputmode="numeric" maxlength="6" placeholder="6 angka">' +
      '<div class="modal-actions"><button class="btn ghost" id="sw-cancel">Batal</button><button class="btn" id="sw-go">Ganti</button></div>');
    $('#sw-cancel').onclick = closeModal;
    $('#sw-go').onclick = function () {
      var u = state.users.filter(function(x){ return x.id === $('#sw-user').value; })[0];
      if (!u || !/^\d{6}$/.test($('#sw-pin').value) || $('#sw-pin').value !== u.pin) { toast('PIN salah.'); return; }
      audit('Ganti kasir', cleanName(session.user.name) + ' → ' + cleanName(u.name) + ' (' + u.role + ')'); if (session.shift && !session.shift.closedAt) session.shift.closedAt = Date.now(); var __sh = { id: uid('shift'), userId: u.id, user: u.name, openedAt: Date.now(), closedAt: null, cashStart: 0, auto: true }; state.shifts.unshift(__sh); session = { user: u, shift: __sh }; try { localStorage.setItem('rgc-session', u.id); } catch (e) {} u.lastSeen = Date.now(); save(); closeModal(); view = 'kasir'; renderApp();
      toast('Sekarang kasir: ' + u.name + ' (' + u.role + ')');
    };
  };
  if (view !== 'kasir') document.body.classList.remove('kasirlock');
  ({ dashboard: vDashboard, kasir: vKasir, barang: vBarang, pelanggan: vPelanggan, hutang: vHutang, pembukuan: vPembukuan, laporan: vLaporan, karyawan: vKaryawan, pengaturan: vPengaturan, riwayat: vRiwayat })[view]();
  if (view === 'kasir' || view === 'pengaturan') refreshWinPrinter();
  if (__formSnap) {
    Object.keys(__formSnap).forEach(function (id) {
      if (id.indexOf('payset-') === 0) {
        var c = document.querySelector('[data-payset="' + id.slice(7) + '"]');
        if (c) c.checked = __formSnap[id];
        return;
      }
      var el = document.getElementById(id);
      if (el && el.type !== 'file') { if (el.type === 'checkbox') el.checked = __formSnap[id]; else el.value = __formSnap[id]; }
    });
  }
}
function topbar(title, sub, extra) {
  return '<div class="topbar"><div><h2>' + title + '</h2><div class="sub">' + sub + '</div></div><div class="sp"></div>' +
    (extra || '') +
    '<span class="pill ' + (navigator.onLine ? '' : 'off') + '"><i></i>' + (navigator.onLine ? 'Online' : 'Offline — tetap bisa jualan') + '</span>' +
    '<span class="pill" title="Status penyimpanan & sinkron">' + syncStatusText() + '</span><button class="btn ghost sm" id="btntheme" title="Tema terang/gelap">' + (deviceTheme() === 'gelap' ? 'Terang' : 'Gelap') + '</button></div>';
}
function openModal(html, wide) { var m = $('#modalbox'); m.className = 'modal' + (wide ? ' wide' : ''); m.innerHTML = html; $('#modalwrap').classList.add('open'); }
function closeModal() { if (typeof stopScan === 'function') stopScan(); if (window.__stopNotaCam) window.__stopNotaCam();
  if (window.__receiptOpen && window.__receiptTx && !window.__receiptDone) {
    var rtx = window.__receiptTx;
    if (!state.heldBills.some(function(h){ return h.receiptTxId === rtx.id; })) {
      state.heldBills.unshift({ id: uid('hb'), label: 'Struk ' + rtx.id + ' belum dicetak', cart: [], meta: { customer: rtx.customer || '', asked: true, discount: 0, discountPct: 0, method: 'Tunai', paid: '' }, total: rtx.total, ts: Date.now(), receiptTxId: rtx.id });
      save(); toast('Struk belum dipilih — transaksi masuk Bill tertahan, klik Lanjut untuk print.');
    }
  }
  var main0 = document.getElementById('main'); if (main0) main0.style.pointerEvents = ''; if (window.__receiptOpen) { window.__receiptOpen = false; if (view === 'kasir' && !cart.length && !cartMeta.asked) setTimeout(function(){ customerPopup(false); }, 200); } var mw0 = document.getElementById('modalwrap'); if (mw0) { mw0.style.pointerEvents = ''; mw0.style.background = ''; mw0.style.backdropFilter = ''; } var mb0 = document.getElementById('modalbox'); if (mb0) { mb0.style.pointerEvents = ''; mb0.style.boxShadow = ''; mb0.style.maxWidth = ''; mb0.style.marginLeft = ''; mb0.style.marginRight = ''; mb0.style.padding = ''; } $('#modalwrap').classList.remove('open'); stopScan(); }
$('#modalwrap').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
/* ---------------- dashboard ---------------- */
function txInRange(days) {
  if (laporanRange === 'date' && laporanDate) {
    var d0 = new Date(laporanDate + 'T00:00:00').getTime();
    return state.txs.filter(function (t) { return t.ts >= d0 && t.ts < d0 + 86400000; });
  }
  var from = Date.now() - days * 86400000;
  return state.txs.filter(function (t) { return t.ts >= from; });
}
function vDashboard() {
  var today = state.txs.filter(function (t) { return todayKey(new Date(t.ts)) === todayKey(); });
  var omzet = today.reduce(function (s, t) { return s + t.total; }, 0);
  var __li = labaInfo(today); var laba = __li.laba;
  var hutang = state.debts.reduce(function (s, d) { return s + C.debtRemaining(d); }, 0);
  var low = state.store.lowStockWarn ? state.products.filter(function (p) { return p.trackStock && p.stockBase <= p.minBase; }) : [];
  var days = [];
  for (var i = 6; i >= 0; i--) {
    var d = new Date(Date.now() - i * 86400000), key = todayKey(d);
    days.push({ label: ['Min','Sen','Sel','Rab','Kam','Jum','Sab'][d.getDay()], total: state.txs.filter(function (t) { return todayKey(new Date(t.ts)) === key; }).reduce(function (s, t) { return s + t.total; }, 0) });
  }
  var max = Math.max.apply(null, days.map(function (d) { return d.total; }).concat([1]));
  var sold = {};
  state.txs.filter(function (t) { return t.ts >= Date.now() - 7 * 86400000; }).forEach(function (t) { t.lines.forEach(function (l) { sold[l.name] = (sold[l.name] || 0) + l.price * l.qty; }); });
  var top = Object.keys(sold).sort(function (a, b) { return sold[b] - sold[a]; }).slice(0, 5);
  $('#main').innerHTML = topbar('Dashboard', esc(state.store.name) + ' · ' + new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      (session.user.role === 'Admin' && feat('kas') ? '<button class="btn ghost" id="godashcashout">Kas keluar</button>' : '') + '<button class="btn" id="godashkasir">+ Transaksi baru</button>') +
  '<div class="grid kpis">' +
    (session.user.role === 'Admin' ? '<div class="card kpi"><div class="lab">Omzet hari ini</div>' : '<div style="display:none">') + '<div class="val">' + C.fmtRp(omzet) + '</div><div class="hint">' + today.length + ' transaksi</div></div>' +
    (session.user.role === 'Admin' ? '<div class="card kpi"><div class="lab">Laba kotor hari ini</div>' : '<div style="display:none">') + '<div class="val">' + C.fmtRp(laba) + '</div><div class="hint">' + labaHint(__li) + '</div></div>' +
    (function(){ var by={Tunai:0,QRIS:0,Transfer:0,Hutang:0}; today.forEach(function(t){ if(t.split)t.split.forEach(function(x){by[x.method]=(by[x.method]||0)+x.amount;}); else by[t.method]=(by[t.method]||0)+t.total; });
  return (session.user.role !== 'Admin' ? '' : '<div class="card kpi"><div class="lab">Uang masuk hari ini</div>') + '<div class="val">' + C.fmtRp(by.Tunai+by.QRIS+by.Transfer) + '</div><div class="hint">Tunai ' + C.fmtRp(by.Tunai) + ' · QRIS ' + C.fmtRp(by.QRIS) + ' · Transfer ' + C.fmtRp(by.Transfer) + (by.Hutang?' · hutang baru ' + C.fmtRp(by.Hutang):'') + '</div></div>'; })() +
    '<div class="card kpi"><div class="lab">Hutang pelanggan</div><div class="val">' + C.fmtRp(hutang) + '</div><div class="hint">' + state.debts.filter(function (d) { return C.debtRemaining(d) > 0; }).length + ' buku hutang aktif</div></div>' +
    '<div class="card kpi"><div class="lab">Stok menipis</div><div class="val">' + low.length + ' barang</div><div class="hint">' + (low.length ? esc(low.map(function (p) { return p.name; }).slice(0, 2).join(', ')) : 'Semua aman') + '</div></div>' +
  '</div><div style="height:16px"></div><div class="grid cols2">' +
    '<div class="card"><h3>Penjualan 7 hari</h3><div class="csub">Omzet per hari, hari ini berwarna kuning</div><div class="bars">' +
      days.map(function (d) { return '<div class="bar" title="' + C.fmtRp(d.total) + '"><div class="col" style="height:' + Math.max(3, d.total / max * 100) + '%"></div><span>' + d.label + '</span></div>'; }).join('') +
    '</div></div>' +
    '<div class="card"><h3>Produk terlaris</h3><div class="csub">7 hari terakhir, berdasarkan omzet</div>' +
      (top.length ? '<table>' + top.map(function (n, i) { return '<tr><td><b>' + (i + 1) + '.</b> ' + esc(n) + '</td><td class="num"><b>' + C.fmtRp(sold[n]) + '</b></td></tr>'; }).join('') + '</table>' : '<div class="empty"><b>Belum ada penjualan</b>Transaksi pertama akan tampil di sini.</div>') +
    '</div></div><div style="height:16px"></div>' +
   '<div class="card"><h3>Transaksi terakhir</h3><div class="csub">Klik untuk lihat &amp; cetak ulang struk</div><div class="tblwrap"><table class="compact-table noact"><tr><th>Nota</th><th>Waktu</th><th>Kasir</th><th>Pelanggan</th><th>Bayar</th><th class="num">Total</th></tr>' +
    state.txs.slice(0, 8).map(function (t) {
      return '<tr data-tx="' + t.id + '" style="cursor:pointer"><td><b>' + t.id + '</b></td><td>' + dateText(t.ts) + '</td><td>' + esc(t.cashier) + '</td><td>' + esc(t.customer || 'Umum') + '</td><td><span class="tag ' + (t.method === 'Hutang' ? 'amber' : 'grey') + '">' + t.method + '</span></td><td class="num"><b>' + C.fmtRp(t.total) + '</b></td></tr>';
    }).join('') + '</table></div></div>';
  $('#godashkasir').onclick = function () { view = 'kasir'; renderApp(); };
  var __gco = $('#godashcashout'); if (__gco) __gco.onclick = cashOutForm;
  $$('[data-tx]').forEach(function (r) { r.onclick = function () { showReceipt(state.txs.filter(function (t) { return t.id === r.dataset.tx; })[0]); }; });
}

/* ---------------- kasir ---------------- */
function findProduct(id) { return state.products.filter(function (p) { return p.id === id; })[0]; }
function timbanganModal(p, u) {
  var unitName = u.name;
  var price = unitPrice(u);
  if (!p.packPrices) p.packPrices = { q: Math.ceil(price * 0.25 / 500) * 500, h: Math.ceil(price * 0.5 / 500) * 500, f: price };
  var packs = [['q', 0.25, 'Bungkusan ¼ ' + unitName], ['h', 0.5, 'Bungkusan ½ ' + unitName], ['f', 1, 'Bungkusan 1 ' + unitName]];
  openModal('<h3>Timbangan — ' + esc(p.name) + '</h3><p class="msub">' + C.fmtRp(price) + ' / ' + esc(unitName) + '.</p>' +
    '<label class="f">Bungkusan siap jual (harga sendiri, baris terpisah di keranjang)</label>' +
    '<div style="display:grid;gap:9px;margin-bottom:6px">' + packs.map(function (pk) {
      return '<div style="display:flex;gap:9px;align-items:center"><button class="btn ghost" data-pack="' + pk[0] + '" style="flex:1;text-align:left;padding:13px 15px"><b>' + pk[2] + '</b></button>' +
        '<input class="inp" data-packprice="' + pk[0] + '" type="number" inputmode="numeric" value="' + p.packPrices[pk[0]] + '" style="width:130px" title="Harga ' + pk[2] + '"></div>';
    }).join('') + '</div><div style="color:var(--mut);font-size:12.5px;margin-bottom:14px">Harga bungkusan bisa diubah di kolom kanan, tersimpan untuk barang ini. Bungkusan ¼, ½, dan 1 tidak digabung jadi satu baris.</div>' +
    '<label class="f">Atau timbang bebas</label>' +
    '<div class="methods">' + [0.25,0.5,1,2,5,10].map(function(w){ return '<button data-w="' + w + '">' + String(w).replace('.',',') + ' ' + esc(unitName) + '<br><small>' + C.fmtRp(price*w) + '</small></button>'; }).join('') + '</div>' +
    '<label class="f" style="margin-top:14px">Berat lain (' + esc(unitName) + ')</label><input class="inp" id="tb-w" type="number" step="0.01" inputmode="decimal" placeholder="mis. 1.75">' +
    '<div class="modal-actions"><button class="btn ghost" id="tb-cancel">Batal</button><button class="btn" id="tb-go">Masukkan keranjang</button></div>');
  $$('[data-pack]').forEach(function(b){ b.onclick=function(){
    var pk = packs.filter(function(x){ return x[0] === b.dataset.pack; })[0];
    var inp = document.querySelector('[data-packprice="' + pk[0] + '"]');
    var packPrice = Math.max(0, Number(inp.value) || 0);
    p.packPrices[pk[0]] = packPrice; save();
    closeModal();
    addToCart(p, { name: pk[2].replace('Bungkusan ','bungkus '), factor: pk[1] * u.factor, price: packPrice, priceGrosir: packPrice, cost: (u.cost || 0) * pk[1] }, 1);
  }; });
  $$('[data-w]').forEach(function(b){ b.onclick=function(){ closeModal(); addToCart(p, u, parseFloat(b.dataset.w)); }; });
  $('#tb-cancel').onclick = closeModal;
  $('#tb-go').onclick = function(){ var w=parseFloat($('#tb-w').value); if(!w||w<=0){toast('Isi berat dulu.');return;} closeModal(); addToCart(p, u, w); };
}
function addToCart(product, unit, qty) {
  var price = unitPrice(unit);
  var line = cart.filter(function (l) { return l.productId === product.id && l.unit === unit.name && l.price === price; })[0];
  if (line) line.qty += (qty || 1);
  else cart.push({ productId: product.id, name: product.name, unit: unit.name, factor: unit.factor, qty: qty || 1, price: price, cost: unit.cost || 0 });
  save(); renderCart();
  toast(product.name + ' · ' + (qty || 1) + ' ' + unit.name + ' masuk keranjang');
  kasirQuery = '';
  var si = document.getElementById('kasirsearch');
  if (si) { si.value = ''; si.focus(); }
}
function notaId() {
  var initial = cleanName(session.user.name || 'K').charAt(0).toUpperCase();
  var n = state.txs.filter(function(t){ return cleanName(t.cashier) === cleanName(session.user.name); }).length + 1;
  var id;
  do { id = initial + '-' + String(n).padStart(3,'0') + '-' + (++state.seq); }
  while (state.txs.some(function (t) { return t.id === id; }));
  return id;
}
/* Antrean nota offline + sinkron per transaksi */
function queueTx(tx) {
  var q = JSON.parse(localStorage.getItem('rgc-demo-txqueue') || '[]');
  q.push(tx); localStorage.setItem('rgc-demo-txqueue', JSON.stringify(q));
  flushTxQueue();
}
function flushTxQueue() {
  var cfg = window.RGC_FIREBASE_CONFIG; if (!cfg || !navigator.onLine) return;
  var q = JSON.parse(localStorage.getItem('rgc-demo-txqueue') || '[]');
  if (!q.length) return;
  var tx = q[0];
  fetch('https://firestore.googleapis.com/v1/projects/' + cfg.projectId + '/databases/(default)/documents/rgcDemoTx/' + encodeURIComponent(tx.id) + '?key=' + cfg.apiKey,
    { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ fields:{ txJson:{stringValue: JSON.stringify(tx)}, ts:{integerValue:String(tx.ts)} } }) })
    .then(function(r){ if(!r.ok) throw new Error(r.status);
      q.shift(); localStorage.setItem('rgc-demo-txqueue', JSON.stringify(q)); flushTxQueue(); })
    .catch(function(){});
}
window.addEventListener('online', flushTxQueue);
/* Klasifikasi Riwayat Update: 5 tab gabungan saja (permintaan Ryan).
   Kategori dicatat saat kejadian; entri lama tanpa kategori dikenali dari
   nama aksinya yang nyata, yang tidak dikenal masuk Lainnya. */
function auditCat(action) {
  var a = String(action || '').toLowerCase();
  if (/pembukuan|nota pembelian|kas masuk|kas keluar|kas manual|portal nota|fitur on\/off/.test(a)) return 'pembukuan';
  if (/transaksi|struk|nota|bill|retur|diskon|promo|harga keranjang/.test(a)) return 'transaksi';
  if (/barang|stok|purchase order/.test(a)) return 'barang';
  if (/pelanggan|hutang|poin/.test(a)) return 'pelanggan';
  return 'lainnya';
}
function audit(action, detail) {
  state.auditLog = state.auditLog || [];
  state.auditLog.unshift({ id: uid('a'), ts: Date.now(), by: session ? cleanName(session.user.name) + ' (' + session.user.role + ')' : '-', action: action, detail: detail, cat: auditCat(action) });
  if (state.auditLog.length > 500) state.auditLog = state.auditLog.slice(0, 500);
}
function downloadFile(name, content, type) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: type || 'text/plain' }));
  a.download = name; a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); }, 500);
}
function lowStockList() { return state.store.lowStockWarn ? state.products.filter(function(p){ return p.trackStock && p.stockBase <= p.minBase; }) : []; }
function shoppingListText() {
  var low = lowStockList();
  return 'Daftar belanja ' + state.store.name + ' (' + dateText(Date.now()) + ')\n' +
    (low.length ? low.map(function(p, i){
      var big = C.sortedUnits(p)[C.sortedUnits(p).length - 1];
      return (i+1) + '. ' + p.name + ' — sisa ' + C.stockText(p) + ', pesan 1 ' + big.name;
    }).join('\n') : 'Tidak ada barang di bawah stok minimum.');
}
var priceMode = 'ecer';
var editingTxId = null;
function unitPrice(u){ return u.price; }
function vKasir() { document.body.classList.add('kasirlock');
  $('#main').innerHTML = topbar('Kasir', 'Ketik nama barang atau scan barcode, lalu pilih dari popup. Stok 0 tetap bisa dijual.', '<button class="btn ghost sm" id="btnrefresh">Refresh' + scLabel('refresh') + '</button>') +
  '<div class="kasir"><div>' +
    '<div class="searchbar"><div class="grow" style="position:relative"><input class="inp" id="kasirsearch" placeholder="Cari nama barang / scan barcode…" value="' + esc(kasirQuery) + '" autocomplete="off" style="padding-right:58px">' + scLabel('cari', 'searchkey') + '<div id="searchpop" style="display:none;position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:60;background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:0 18px 44px rgba(11,18,32,.22);max-height:55vh;overflow-y:auto;-webkit-overflow-scrolling:touch"></div></div>' +
    (feat('scanKamera') ? '<button class="btn dark" id="btnscan">' + icon('M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z') + 'Scan kamera' + scLabel('scan') + '</button>' : '') + '</div>' +
    '</div>' +
    '<div class="card cart" id="cartbox"></div></div>';
  renderCart();
  setTimeout(function () { customerPopup(false); }, 60);
  var br = $('#btnrefresh'); if (br) br.onclick = function () {
    openModal('<h3>Yakin mau refresh?</h3><p class="msub">Halaman akan dimuat ulang. Sesi login dan draft keranjang tetap aman.</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="refresh-no">Batal</button><button class="btn" id="refresh-yes">Ya, refresh</button></div>');
    $('#refresh-no').onclick = closeModal;
    $('#refresh-yes').onclick = function () { location.reload(); };
  };
  var inp = $('#kasirsearch');
  function searchMatches(q) {
    q = q.trim().toLowerCase(); if (!q) return [];
    return state.products.filter(function (x) { return x.name.toLowerCase().indexOf(q) >= 0 || (x.barcode || '').indexOf(q) >= 0; });
  }
  function showSearchPop() {
    var pop = $('#searchpop'); if (!pop) return;
    if (document.querySelector('#modalwrap.open')) { pop.style.display = 'none'; return; }
    var list = searchMatches(inp.value);
    if (!inp.value.trim()) { pop.style.display = 'none'; return; }
    pop.innerHTML = list.length ? list.slice(0, 40).map(function (x) {
      var u0 = C.sortedUnits(x)[0];
      return '<button data-searchprod="' + x.id + '" style="display:flex;width:100%;gap:10px;align-items:center;text-align:left;background:#fff;border:0;border-bottom:1px solid #eef1f7;padding:13px 15px;cursor:pointer;font:inherit">' +
        '<span style="flex:1"><b>' + esc(x.name) + '</b><br><small style="color:var(--mut)">' + (x.trackStock ? 'Stok: ' + esc(C.stockText(x)) : ' · Tanpa stok') + '</small></span>' +
        '<span style="text-align:right"><b>' + C.fmtRp(u0.price) + '</b><br><small style="color:var(--mut)">' + x.units.length + ' satuan ›</small></span><span class="selmark" aria-hidden="true"><span class="arrow">▶</span><span class="enterkey">Enter</span></span></button>';
    }).join('') : '<div style="padding:16px;color:var(--mut)">Tidak ada barang cocok dengan “' + esc(inp.value.trim()) + '”.</div>';
    pop.style.display = '';
    $$('[data-searchprod]').forEach(function (b, bi) { b.onclick = function () {
      pop.style.display = 'none';
      unitModal(findProduct(b.dataset.searchprod));
    }; b.onmousemove = function () { if (window.__searchSel !== bi) { window.__searchSel = bi; paintSearchSel(); } }; });
    paintSearchSel();
  }
  inp.oninput = function () { kasirQuery = inp.value; window.__searchSel = 0; clearTimeout(window.__sqT); window.__sqT = setTimeout(function () { showSearchPop(); paintSearchSel(); }, 350); };
  function paintSearchSel() {
    var rows = $$('[data-searchprod]');
    rows.forEach(function (r, i) { var on = i === (window.__searchSel || 0); r.classList.toggle('sel', on); r.setAttribute('aria-selected', on ? 'true' : 'false'); r.style.background = ''; r.style.outline = ''; });
    if (rows[window.__searchSel || 0]) rows[window.__searchSel || 0].scrollIntoView({ block: 'nearest' });
  }
  window.__paintSearchSel = paintSearchSel;
  inp.onfocus = showSearchPop;
  inp.onkeydown = function (e) {
    if (e.key === 'Escape') { $('#searchpop').style.display = 'none'; return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      var rows = $$('[data-searchprod]');
      if (!rows.length) return;
      window.__searchSel = e.key === 'ArrowDown' ? Math.min((window.__searchSel || 0) + 1, rows.length - 1) : Math.max((window.__searchSel || 0) - 1, 0);
      paintSearchSel();
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!inp.value.trim()) return;
    var selRows = $$('[data-searchprod]');
    if ($('#searchpop').style.display !== 'none' && selRows.length && !/^[0-9]{6,}$/.test(inp.value.trim())) {
      $('#searchpop').style.display = 'none';
      unitModal(findProduct(selRows[window.__searchSel || 0].dataset.searchprod));
      return;
    }
    var code = inp.value.trim();
    var p = findByBarcode(code);
    if (p) { inp.value = ''; kasirQuery = ''; $('#searchpop').style.display = 'none'; unitModal(p); }
    else if (/^[0-9]{6,}$/.test(code)) toast('Barcode ' + code + ' belum terdaftar di master barang.');
    else { var m = searchMatches(code); if (m.length) { $('#searchpop').style.display = 'none'; unitModal(m[Math.min(window.__searchSel || 0, m.length - 1)]); } else showSearchPop(); }
  };
  document.addEventListener('click', function (e) {
    var pop = $('#searchpop');
    if (pop && e.target !== inp && !pop.contains(e.target)) pop.style.display = 'none';
  });
  var __bs = $('#btnscan'); if (__bs) __bs.onclick = function () { openScanner(function (code) {
    var p = findByBarcode(code);
    if (p) { closeModal(); unitModal(p); }
    else { var m2 = $('#scanmsg'); if (m2) m2.textContent = 'Barcode ' + code + ' belum terdaftar — scan lagi atau tutup.'; toast('Barcode ' + code + ' belum terdaftar.'); }
  }); };
}
function unitModal(p) {
  if (!p) return;
  openModal('<h3>' + esc(p.name) + '</h3><p class="msub">' + (p.trackStock ? 'Stok: ' + esc(C.stockText(p)) : ' · Tanpa stok') + '. Tap satuan, atau pakai tombol panah ↑↓ lalu Enter, atau tekan angka 1–9.</p>' +
    '<div style="display:grid;gap:10px">' + C.sortedUnits(p).map(function (u) {
      return '<button class="btn ghost" data-unit="' + esc(u.name) + '" style="display:flex;justify-content:space-between;align-items:center;padding:15px 16px;text-align:left"><span><b style="font-size:16px">' + esc(u.name) + '</b><br><small style="color:var(--mut)">isi ' + C.fmtQty(u.factor) + ' ' + esc(C.sortedUnits(p)[0].name) + '</small></span><span style="text-align:right"><b>' + C.fmtRp(u.price) + '</b></span></button>';
    }).join('') + '</div>' +
    '<div class="modal-actions"><button class="btn ghost" onclick="document.getElementById(\'modalwrap\').classList.remove(\'open\')">Tutup</button></div>');
  var firstUnit = $$('[data-unit]')[0]; if (firstUnit) setTimeout(function(){ firstUnit.focus(); }, 120);
  $$('[data-unit]').forEach(function (b) { b.onclick = function () {
    var u = p.units.filter(function (x) { return x.name === b.dataset.unit; })[0];
    if (/kilo|gram|ons/i.test(u.name)) { timbanganModal(p, u); return; }
    qtyModal(p, u);
  }; });
}
function qtyModal(p, u) {
  var price = unitPrice(u);
  openModal('<h3>' + esc(p.name) + ' — ' + esc(u.name) + '</h3><p class="msub">' + C.fmtRp(price) + ' / ' + esc(u.name) + '' + '. Berapa jumlahnya? Ketik angka, atau panah atas/bawah, lalu Enter.</p>' +
    '<div style="display:flex;gap:10px;align-items:center;justify-content:center">' +
    '<button class="btn ghost" id="qty-minus" style="width:56px;height:56px;font-size:24px">−</button>' +
    '<input class="inp" id="qty-input" type="number" inputmode="numeric" min="1" value="1" style="width:130px;text-align:center;font-size:28px;font-weight:800;padding:12px">' +
    '<button class="btn ghost" id="qty-plus" style="width:56px;height:56px;font-size:24px">+</button></div>' +
    '<div id="qty-total" style="text-align:center;font-weight:800;font-size:19px;margin-top:14px"></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="qty-cancel">Batal</button><button class="btn" id="qty-ok">Masuk keranjang</button></div>');
  var inp = $('#qty-input');
  function upd() { var v = Math.max(1, parseInt(inp.value) || 1); $('#qty-total').textContent = v + ' ' + u.name + ' = ' + C.fmtRp(price * v); }
  upd(); inp.focus(); inp.select();
  inp.oninput = upd;
  inp.onkeydown = function (e) {
    if (e.key === 'ArrowUp') { e.preventDefault(); inp.value = (parseInt(inp.value) || 0) + 1; upd(); inp.select(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); inp.value = Math.max(1, (parseInt(inp.value) || 1) - 1); upd(); inp.select(); }
    else if (e.key === 'Enter') { e.preventDefault(); $('#qty-ok').click(); }
  };
  $('#qty-plus').onclick = function () { inp.value = (parseInt(inp.value) || 0) + 1; upd(); inp.focus(); inp.select(); };
  $('#qty-minus').onclick = function () { inp.value = Math.max(1, (parseInt(inp.value) || 1) - 1); upd(); inp.focus(); inp.select(); };
  $('#qty-cancel').onclick = closeModal;
  $('#qty-ok').onclick = function () {
    var v = Math.max(1, parseInt(inp.value) || 1);
    closeModal(); addToCart(p, u, v);
  };
}
function customerPopup(force) { if (!session || view !== 'kasir') return; var sp = document.getElementById('searchpop'); if (sp) sp.style.display = 'none';
  var mwC = document.getElementById('modalwrap');
  mwC.style.pointerEvents = 'none'; mwC.style.background = 'transparent'; mwC.style.backdropFilter = 'none';
  document.getElementById('modalbox').style.pointerEvents = 'auto';
  var mbC = document.getElementById('modalbox'); mbC.style.boxShadow = '0 24px 60px rgba(8,13,24,.35)'; mbC.style.maxWidth = Math.min(400, window.innerWidth - 170) + 'px'; mbC.style.marginLeft = window.innerWidth <= 1080 ? '84px' : ''; mbC.style.padding = '16px 18px'; mbC.style.fontSize = '14px';
  if (window.__receiptOpen) return;
  if (!force && (cartMeta.asked || cart.length || editingTxId || window.__custMin || (window.__custSuppress && Date.now() - window.__custSuppress < 8000))) return;
  openModal('<h3>Transaksi baru</h3><p class="msub">Pelanggan siapa? Pilih nama, ketik nama baru, atau lanjut sebagai Umum.</p>' +
    '<label class="f">Nama pelanggan</label><input class="inp" id="cust-name" list="cust-list" placeholder="Umum (tanpa nama)" value="' + esc(cartMeta.customer || '') + '" autocomplete="off">' +
    '<div id="cust-results" style="max-height:190px;overflow-y:auto;margin-top:8px"></div>' +
    '');
  var inp = $('#cust-name'); inp.focus();
  function done(name) {
    cartMeta.customer = name.trim(); cartMeta.asked = true; if (cartMeta.customer && !state.customers.some(function(c){return c.name.toLowerCase()===cartMeta.customer.toLowerCase();})) { state.customers.unshift({ id: uid('c'), name: cartMeta.customer, phone: '', address: '', points: 0, isNew: true }); audit('Tambah pelanggan', cartMeta.customer + ' · dari popup kasir (nama manual)'); save(); toast('Pelanggan baru tersimpan: ' + cartMeta.customer); } closeModal(); renderCart();
    var si = $('#kasirsearch'); if (si) si.focus();
  }
  var sel = 0, matches = [];
  function paintCust() {
    var q = inp.value.trim().toLowerCase();
    matches = (q ? [{ name: inp.value.trim(), manual: true }] : [{ name: '' }]).concat(state.customers.filter(function (c) { return !q || c.name.toLowerCase().indexOf(q) >= 0; }).slice(0, 30));
    if (sel >= matches.length) sel = Math.max(0, matches.length - 1);
    $('#cust-results').innerHTML = matches.map(function (c, i) {
      return '<button data-custpick="' + i + '" style="display:block;width:100%;text-align:left;padding:11px 13px;border:0;border-bottom:1px solid var(--line);background:' + (i === sel ? 'rgba(14,159,110,.16)' : 'transparent') + ';color:inherit;font:inherit;cursor:pointer">' + esc(c.manual ? 'Pakai nama manual: ' + c.name : (c.name || 'Umum saja')) + '</button>';
    }).join('');
    $$('[data-custpick]').forEach(function (b) { b.onclick = function () { done(matches[+b.dataset.custpick].name); }; });
    var rows = $$('[data-custpick]'); if (rows[sel]) rows[sel].scrollIntoView({ block: 'nearest' });
  }
  inp.oninput = function () { sel = 0; paintCust(); };
  paintCust();
  inp.onkeydown = function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(matches.length - 1, sel + 1); paintCust(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paintCust(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); var exact = state.customers.filter(function(c){return c.name.toLowerCase()===inp.value.trim().toLowerCase();})[0]; done(exact ? exact.name : (matches[sel] ? matches[sel].name : inp.value)); }
  };
}
function renderCart() {
  var box = $('#cartbox'); if (!box) return;
  if (!cart.length && !cartMeta.asked && view === 'kasir' && !document.querySelector('#modalwrap.open')) setTimeout(function(){ customerPopup(false); }, 80);
  var t = cartCalc();
  box.innerHTML = (state.heldBills.length ? '<div style="margin-bottom:14px"><label class="f">Bill tertahan (' + state.heldBills.length + ')</label>' + state.heldBills.map(function(h,i){ return '<div style="display:flex;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid #eef1f7"><span style="flex:1"><b>' + esc(h.label) + '</b><div style="color:var(--mut);font-size:12.5px">' + h.cart.length + ' item · ' + C.fmtRp(h.total) + ' · ' + dateText(h.ts) + '</div></span><button class="btn sm" data-resume="' + i + '">Lanjut</button><button class="iconbtn" data-delheld="' + i + '" style="width:32px;height:32px">✕</button></div>'; }).join('') + '</div>' : '') + '<h3 style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap">Keranjang <span class="tag">' + cart.length + ' item</span>' + (cartMeta.asked ? '<span style="margin-left:auto;color:var(--mut);font-size:13.5px;font-weight:600">Pelanggan: <b style="color:var(--txt)">' + esc(cartMeta.customer || 'Umum') + '</b></span>' : '') + '</h3>' +
  (editingTxId ? '<div class="demo-note" style="margin:0 0 12px;background:#fef3c7;color:#92580a">Mengedit nota <b>' + editingTxId + '</b> — ini transaksi sebelumnya, tambah pesanan seperti biasa. Klik Bayar untuk menyimpan perubahan & print ulang. <button class="btn ghost sm" id="btncanceledit">Batal edit</button></div>' : '') +
  '<div id="cartitems" style="overflow-y:auto;min-height:60px;flex:1;-webkit-overflow-scrolling:touch">' +
  (cart.length ? cart.map(function (l, i) {
    return '<div class="cline"><div style="flex:1"><b>' + esc(l.name) + '</b><div class="meta">Rp <input data-price="' + i + '" type="number" inputmode="numeric" value="' + l.price + '" title="Harga bisa diedit untuk pelanggan ini" style="width:105px;padding:3px 7px;border:1px solid var(--line);border-radius:8px;font:inherit;font-weight:700"> / ' + esc(l.unit) + '</div>' +
      '<div class="qtyctl"><button data-dec="' + i + '">−</button><input data-qty="' + i + '" type="number" step="any" min="0" value="' + l.qty + '"><button data-inc="' + i + '">+</button>' +
      '<span style="color:var(--mut);font-size:12.5px">' + esc(l.unit) + '</span><button data-del="' + i + '" title="Hapus dari keranjang" aria-label="Hapus" style="margin-left:auto;width:38px;height:38px;flex:none;border:1px solid #fecaca;background:#fff5f5;color:#dc2626;border-radius:10px;font-size:16px;cursor:pointer">✕</button></div></div>' +
      '<b>' + C.fmtRp(l.price * l.qty) + '</b></div>';
  }).join('') : '<div class="empty"><b>Keranjang kosong</b>Cari nama barang di kolom atas atau scan barcode, lalu pilih satuannya dari popup.<br>Draft keranjang tersimpan otomatis — mati listrik pun aman.</div>') + '</div>' +
  (state.store.showPromo ? '<div style="height:10px"></div><label class="f">Promo</label>' : '<span style="display:none">') + '<select class="inp" id="cartpromo" style="width:100%">' +
    [['0','Tanpa promo'],['5','Promo diskon 5%'],['10','Promo diskon 10%'],['15','Promo diskon 15%']].map(function(o){ return '<option value="'+o[0]+'"'+(String(cartMeta.discountPct)===o[0]?' selected':'')+'>'+o[1]+'</option>'; }).join('') + '</select>' + (state.store.showPromo ? '' : '</span>') +
  (state.store.showDiskon ? '<div style="height:10px"></div><label class="f">Diskon (Rp)' : '<span style="display:none"><label class="f">Diskon (Rp)') + (can('diskonBesar') ? '' : ' — maks Rp10.000 untuk Kasir') + '</label>' +
  '<input class="inp" id="cartdiscount" type="number" inputmode="numeric" min="0" value="' + (cartMeta.discount || '') + '" placeholder="0">' + (state.store.showDiskon ? '' : '</span>') +
  '<div class="totrow" style="margin-top:12px"><span>Subtotal</span><b>' + C.fmtRp(t.subtotal) + '</b></div>' +
  (t.discount ? '<div class="totrow"><span>Diskon' + (cartMeta.discountPct ? ' (promo ' + cartMeta.discountPct + '%)' : '') + '</span><b>−' + C.fmtRp(t.discount) + '</b></div>' : '') +
  (t.tax ? '<div class="totrow"><span>Pajak ' + state.store.taxPct + '%</span><b>' + C.fmtRp(t.tax) + '</b></div>' : '') +
  '<div class="totrow grand"><span>Total</span><span>' + C.fmtRp(t.total) + '</span></div>' +
  '<div class="methods" style="display:none">' + ['Tunai', 'QRIS', 'Transfer', 'Hutang', 'Split'].map(function (m) {
    return '<button data-method="' + m + '" class="' + (cartMeta.method === m ? 'on' : '') + '">' + m + '</button>';
  }).join('') + '</div>' +
  (false ? '<label class="f">Uang diterima (Rp)</label><input class="inp" id="cartpaid" type="number" inputmode="numeric" value="' + esc(cartMeta.paid) + '" placeholder="' + t.total + '">' +
    '<div class="methods" style="margin:8px 0">' + (function(){ var steps=[500,1000,2000,5000,10000,20000,50000,100000]; var out=[t.total]; steps.forEach(function(st){ var v=Math.ceil(t.total/st)*st; if(v>t.total && out.indexOf(v)<0) out.push(v); }); return out.slice(0,7); })().map(function(v){ return '<button data-quickcash="' + v + '">' + (v===t.total?'Pas':C.fmtRp(v)) + '</button>'; }).join('') + '</div>' +
    '<div class="totrow"><span>Kembalian</span><b>' + C.fmtRp(Math.max(0, (Number(cartMeta.paid) || 0) - t.total)) + '</b></div>' +
    (function(){ var ch=(Number(cartMeta.paid)||0)-t.total; if(ch<=0) return ''; var den=[100000,50000,20000,10000,5000,2000,1000,500]; var parts=[]; den.forEach(function(d){ var n=Math.floor(ch/d); if(n){parts.push(n+'×'+C.fmtRp(d)); ch-=n*d;} }); return parts.length?'<div class="demo-note" style="margin:0 0 10px">Pecahan kembalian: ' + parts.join(' + ') + '</div>':''; })() : '') +
  (cartMeta.method === 'Split' ? '<div class="demo-note" style="margin:0 0 12px">Split payment: bayar gabungan dua metode, diatur saat klik Bayar.</div>' : '') +
  (cartMeta.method === 'Hutang' ? '<div class="demo-note" style="margin:0 0 12px">Masuk <b>Buku Hutang</b> atas nama pelanggan terpilih. Pilih pelanggan dulu ya.</div>' : '') +
  '<button class="btn block" id="btnpay" style="padding:15px;font-size:16.5px" ' + (cart.length ? '' : 'disabled') + '>Bayar ' + C.fmtRp(t.total) + scLabel('bayar') + '</button>' +
  '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px;margin-top:9px"><button class="btn ghost sm" id="btnclearcart" style="min-width:0">Kosongkan' + scLabel('kosongkan') + '</button><button class="btn ghost sm" id="btnholdbill" style="min-width:0">Tahan bill' + scLabel('tahan') + '</button><button class="btn ghost sm" id="btndelcustomer" style="min-width:0">Ganti pelanggan' + scLabel('gantipelanggan') + '</button>' +
  '<div class="btn ghost sm" id="printerstatus" style="min-width:0;text-align:center;cursor:default;pointer-events:none">' + esc(printerStatusText()) + '</div></div>';
  var ci = $('#cartitems'); if (ci) ci.scrollTop = ci.scrollHeight;
  $$('[data-inc]').forEach(function (b) { b.onclick = function () { cart[+b.dataset.inc].qty += 1; save(); renderCart(); var si = $('#kasirsearch'); if (si) si.focus(); }; });
  $$('[data-dec]').forEach(function (b) { b.onclick = function () { var l = cart[+b.dataset.dec]; l.qty -= 1; if (l.qty <= 0) cart.splice(+b.dataset.dec, 1); save(); renderCart(); var si = $('#kasirsearch'); if (si) si.focus(); }; });
  box.onclick = function (e) { var b = e.target.closest('[data-del]'); if (b) { cart.splice(+b.dataset.del, 1); save(); renderCart(); toast('Item dihapus dari keranjang.'); } };
  $$('[data-qty]').forEach(function (inp) { inp.onchange = function () { var v = parseFloat(inp.value); if (!(v > 0)) cart.splice(+inp.dataset.qty, 1); else cart[+inp.dataset.qty].qty = v; save(); renderCart(); }; });
  $$('[data-price]').forEach(function (inp) { inp.onchange = function () { var v = Number(inp.value); var l = cart[+inp.dataset.price]; if (v >= 0 && l && v !== l.price) { audit('Edit harga keranjang', l.name + ' ' + l.unit + ' · harga ' + C.fmtRp(l.price) + ' → ' + C.fmtRp(v) + ' (transaksi ini saja)'); l.price = v; save(); renderCart(); toast('Harga item diubah jadi ' + C.fmtRp(v) + ' untuk transaksi ini.'); } }; });
  $('#cartdiscount').onchange = function () {
    var v = Math.max(0, Number(this.value) || 0);
    if (!can('diskonBesar') && v > 10000) { toast('Diskon di atas Rp10.000 perlu Manager/Admin.'); v = 10000; }
    if (v !== (cartMeta.discount || 0)) audit('Diskon keranjang', 'diskon Rp ' + C.fmtRp(cartMeta.discount || 0) + ' → ' + C.fmtRp(v)); cartMeta.discount = v; save(); renderCart();
  };
  $$('[data-quickcash]').forEach(function(b){ b.onclick=function(){ cartMeta.paid=b.dataset.quickcash; renderCart(); }; });
  var paid = $('#cartpaid'); if (paid) paid.oninput = function () { cartMeta.paid = paid.value; var t2 = cartCalc(); paid.nextElementSibling.innerHTML = '<span>Kembalian</span><b>' + C.fmtRp(Math.max(0, (Number(paid.value) || 0) - t2.total)) + '</b>'; };
  $$('[data-method]').forEach(function (b) { b.onclick = function () { cartMeta.method = b.dataset.method; renderCart(); }; });
  $('#btndelcustomer').onclick = function () {
    function go() { cartMeta.customer = ''; cartMeta.asked = false; renderCart(); customerPopup(true); }
    if (!cart.length) { go(); return; }
    openModal('<h3>Ganti pelanggan?</h3><p class="msub">Keranjang sudah ada ' + cart.length + ' item atas nama <b>' + esc(cartMeta.customer || 'Umum') + '</b>. Ganti nama pelanggan dan pilih ulang? Barang di keranjang tetap aman.</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="delcust-no">Batal</button><button class="btn" id="delcust-yes">Ya, ganti pelanggan</button></div>');
    $('#delcust-no').onclick = closeModal;
    $('#delcust-yes').onclick = go;
  };
  $('#btnclearcart').onclick = function () { cart = []; cartMeta = { customer: '', asked: false, discount: 0, discountPct: 0, method: 'Tunai', paid: '' }; save(); renderCart(); };
  $('#cartpromo').onchange = function () { var v = Number(this.value) || 0; if (v !== (cartMeta.discountPct || 0)) audit('Promo keranjang', 'promo ' + (cartMeta.discountPct || 0) + '% → ' + v + '%'); cartMeta.discountPct = v; save(); renderCart(); };
  $('#btnholdbill').onclick = function () { if (!cart.length) { toast('Keranjang kosong, tidak ada yang ditahan.'); return; } var __hb = { id: uid('hb'), label: cartMeta.customer || 'Bill ' + dateText(Date.now()), cart: JSON.parse(JSON.stringify(cart)), meta: JSON.parse(JSON.stringify(cartMeta)), total: cartCalc().total, ts: Date.now() }; state.heldBills.unshift(__hb); audit('Tahan bill', __hb.label + ' · ' + __hb.cart.length + ' item · total ' + C.fmtRp(__hb.total) + ' · isi: ' + __hb.cart.map(lineText).join(', ')); cart = []; cartMeta = { customer: '', asked: false, discount: 0, discountPct: 0, method: 'Tunai', paid: '' }; save(); renderCart(); toast('Bill ditahan. Bisa dilanjutkan kapan saja.'); };
  $$('[data-resume]').forEach(function(b){ b.onclick = function(){ var h = state.heldBills.splice(+b.dataset.resume,1)[0]; audit('Lanjut bill tertahan', h.label + ' · total ' + C.fmtRp(h.total)); save(); if (h.receiptTxId) { var tx = state.txs.filter(function(t){return t.id===h.receiptTxId;})[0]; renderCart(); if (tx) showReceipt(tx, true); return; } cart = h.cart; cartMeta = h.meta; save(); renderCart(); toast('Bill ' + h.label + ' dilanjutkan.'); }; });
  $$('[data-delheld]').forEach(function(b){ b.onclick = function(){ var h = state.heldBills[+b.dataset.delheld]; if (!h || !confirm('Hapus bill tertahan "' + h.label + '" senilai ' + C.fmtRp(h.total) + '? Tidak bisa dibatalkan.')) return; state.heldBills.splice(+b.dataset.delheld,1); state.deletedHeldIds = (state.deletedHeldIds || []).concat(h.id ? [h.id] : []); audit('Hapus bill tertahan', h.label + ' · ' + (h.cart ? h.cart.length : 0) + ' item · total ' + C.fmtRp(h.total)); save(); renderCart(); toast('Bill tertahan dihapus.'); }; });
  var ce = $('#btncanceledit'); if (ce) ce.onclick = function () { editingTxId = null; cart = []; cartMeta = { customer: '', asked: false, discount: 0, discountPct: 0, method: 'Tunai', paid: '' }; save(); renderCart(); toast('Edit nota dibatalkan.'); };
  $('#btnpay').onclick = payModal;
}
function payModal() {
  if (!cart.length) return;
  var t = cartCalc();
  var methods = ((state.store.payMethods && state.store.payMethods.length) ? state.store.payMethods : ['Tunai']).filter(function (m) { return m !== 'Split' && (m !== 'Hutang' || feat('hutang')); });
  if (!methods.length) methods = ['Tunai'];
  var splitBoleh = feat('split') && (state.store.payMethods || []).indexOf('Split') >= 0;
  var method = methods.indexOf(cartMeta.method) >= 0 ? cartMeta.method : methods[0];
  openModal('<h3>Bayar ' + C.fmtRp(t.total) + '</h3><p class="msub">Pilih metode, isi bayar berapa. Sisanya otomatis jadi hutang.</p>' +
    '<div class="methods" id="pay-methods">' + methods.map(function (m) { return '<button data-paymethod="' + m + '" class="' + (m === method ? 'on' : '') + '">' + m + '</button>'; }).join('') + '</div>' +
    '<label class="f">Bayar berapa (Rp)</label><input class="inp" id="pay-amount" type="number" inputmode="numeric" value="' + t.total + '" style="font-size:22px;font-weight:800;text-align:center;padding:14px">' +
    '<div class="methods" style="margin:10px 0">' + (function(){ var steps=[500,1000,2000,5000,10000,20000,50000,100000]; var out=[t.total]; steps.forEach(function(st){ var v=Math.ceil(t.total/st)*st; if(v>t.total && out.indexOf(v)<0) out.push(v); }); return out.slice(0,7); })().map(function(v){ return '<button data-payquick="' + v + '">' + (v===t.total?'Pas':C.fmtRp(v)) + '</button>'; }).join('') + '</div>' +
    '<div class="totrow"><span>Kembalian</span><b id="pay-change">Rp0</b></div>' +
    '<div class="totrow"><span>Hutang (sisa)</span><b id="pay-debt">Rp0</b></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="pay-cancel">Batal</button>' + (splitBoleh ? '<button class="btn ghost" id="pay-split">Split</button>' : '') + '<button class="btn ghost" id="pay-save">Simpan saja</button><button class="btn" id="pay-ok">Selesai bayar</button></div>');
  var inp = $('#pay-amount');
  function upd() {
    var v = Number(inp.value) || 0;
    $('#pay-change').textContent = C.fmtRp(method === 'Hutang' ? 0 : Math.max(0, v - t.total));
    $('#pay-debt').textContent = C.fmtRp(method === 'Hutang' ? t.total : Math.max(0, t.total - v));
  }
  upd(); inp.focus(); inp.select(); inp.oninput = upd;
  inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#pay-ok').click(); } };
  $$('[data-paymethod]').forEach(function (b) { b.onclick = function () { method = b.dataset.paymethod; $$('[data-paymethod]').forEach(function (x) { x.classList.toggle('on', x === b); }); if (method === 'Hutang') inp.value = 0; upd(); inp.focus(); inp.select(); }; });
  $$('[data-payquick]').forEach(function (b) { b.onclick = function () { inp.value = b.dataset.payquick; upd(); inp.focus(); inp.select(); }; });
  $('#pay-cancel').onclick = closeModal;
  var __psp = $('#pay-split'); if (__psp) __psp.onclick = function () { closeModal(); splitModal(t); };
  $('#pay-save').onclick = function () { window.__saveOnly = true; $('#pay-ok').click(); };
  $('#pay-ok').onclick = function () {
    var v = method === 'Hutang' ? 0 : (Number(inp.value) || 0);
    var hutang = method === 'Hutang' ? t.total : Math.max(0, t.total - v);
    if (hutang > 0 && !feat('hutang')) { toast('Fitur Hutang sedang OFF di Pengaturan → Fitur On/Off. Bayar harus lunas.'); return; }
    if (hutang > 0 && v > 0 && !feat('split')) { toast('Fitur Split pembayaran sedang OFF. Bayar lunas, atau hutang penuh.'); return; }
    if (hutang > 0 && !namaHutangSah()) { tolakHutangTanpaNama(); return; }
    closeModal();
    if (editingTxId) {
      var tx = state.txs.filter(function (x) { return x.id === editingTxId; })[0];
      if (tx) {
        var __oldTx = { total: tx.total, customer: tx.customer, method: tx.method, paid: tx.paid,
          lines: tx.lines.map(function (l) { return l.name + ' ' + C.fmtQty(l.qty) + ' ' + l.unit + ' ' + C.fmtRp(l.price * l.qty); }).join(', ') };
        tx.lines.forEach(function (l) { var pr = findProduct(l.productId); if (pr && pr.trackStock) pr.stockBase += l.factor * l.qty; });
        cart.forEach(function (l) { var pr = findProduct(l.productId); if (pr && pr.trackStock) C.deduct(pr, { factor: l.factor }, l.qty); });
        tx.lines = JSON.parse(JSON.stringify(cart));
        tx.subtotal = t.subtotal; tx.discount = t.discount; tx.tax = t.tax; tx.total = t.total;
        tx.customer = cartMeta.customer || 'Umum';
        tx.paid = v; tx.method = hutang > 0 && v > 0 ? 'Split' : (hutang > 0 ? 'Hutang' : method);
        tx.split = hutang > 0 && v > 0 ? [{ method: method, amount: v }, { method: 'Hutang', amount: hutang }] : null;
        var d = state.debts.filter(function (x) { return x.note && x.note.indexOf(tx.id) === 0; })[0];
        if (hutang > 0) {
          if (d) { d.amount = hutang + d.payments.reduce(function (a, x) { return a + x.amount; }, 0); d.customer = tx.customer; }
          else state.debts.unshift({ id: uid('h'), customerId: '', customer: tx.customer, amount: hutang, note: tx.id, ts: tx.ts, payments: [] });
        } else if (d) state.debts = state.debts.filter(function (x) { return x !== d; });
        audit('Edit nota di kasir', tx.id + ' · pelanggan ' + __oldTx.customer + ' → ' + tx.customer +
          ' · total ' + C.fmtRp(__oldTx.total) + ' → ' + C.fmtRp(tx.total) +
          ' · bayar ' + __oldTx.method + ' ' + C.fmtRp(__oldTx.paid || 0) + ' → ' + tx.method + ' ' + C.fmtRp(tx.paid || 0) +
          ' · isi lama: ' + __oldTx.lines +
          ' · isi baru: ' + tx.lines.map(function (l) { return l.name + ' ' + C.fmtQty(l.qty) + ' ' + l.unit + ' ' + C.fmtRp(l.price * l.qty); }).join(', '));
        editingTxId = null; cart = []; cartMeta = { customer: '', asked: false, discount: 0, discountPct: 0, method: 'Tunai', paid: '' };
        save(); renderCart();
        autoPrintReceipt(tx);
        return;
      }
      editingTxId = null;
    }
    if (hutang > 0 && v > 0 && !splitBoleh && methods.indexOf('Hutang') < 0) { toast('Bayar kurang ' + C.fmtRp(hutang) + '. Aktifkan Split/Hutang di Pengaturan → Kasir & Pembayaran bila sisa mau jadi hutang.'); payModal(); return; }
    if (hutang > 0 && v > 0) {
      cartMeta.method = 'Split';
      cartMeta.split = [{ method: method, amount: v }, { method: 'Hutang', amount: hutang }];
      checkoutSplit(t);
    } else if (hutang > 0) {
      if (methods.indexOf('Hutang') < 0 && !splitBoleh) { toast('Metode Hutang belum diaktifkan di Pengaturan → Kasir & Pembayaran.'); payModal(); return; }
      cartMeta.method = 'Hutang'; cartMeta.paid = 0; checkout();
    } else {
      cartMeta.method = method; cartMeta.paid = v; checkout();
    }
  };
}
function checkout() {
  if (!cart.length) return;
  var t = cartCalc();
  if (cartMeta.method === 'Split') { splitModal(t); return; }
  if (cartMeta.method === 'Hutang' && !feat('hutang')) { toast('Fitur Hutang sedang OFF di Pengaturan → Fitur On/Off.'); return; }
  var paid = cartMeta.method === 'Tunai' ? (Number(cartMeta.paid) || t.total) : (cartMeta.method === 'Hutang' ? 0 : t.total);
  if (cartMeta.method === 'Hutang' && !namaHutangSah()) return tolakHutangTanpaNama();
  if (cartMeta.method === 'Tunai' && paid < t.total) { toast('Uang diterima kurang dari total.'); return; }
  cart.forEach(function (l) { var p = findProduct(l.productId); if (p && p.trackStock) C.deduct(p, { factor: l.factor }, l.qty); });
  var tx = { id: notaId(), ts: Date.now(), cashier: session.user.name, customer: cartMeta.customer,
    lines: JSON.parse(JSON.stringify(cart)), subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total, paid: paid, method: cartMeta.method, split: cartMeta.split || null };
  state.txs.unshift(tx); queueTx(tx);
  audit('Transaksi baru', tx.id + ' · pelanggan ' + (tx.customer || 'Umum') + ' · subtotal ' + C.fmtRp(tx.subtotal) + ' · diskon ' + C.fmtRp(tx.discount || 0) + (cartMeta.discountPct ? ' (promo ' + cartMeta.discountPct + '%)' : '') + ' · total ' + C.fmtRp(tx.total) + ' · bayar ' + tx.method + ' ' + C.fmtRp(tx.paid || 0) + ' · isi: ' + tx.lines.map(lineText).join(', '));
  if (cartMeta.method === 'Hutang') {
    var cust = state.customers.filter(function (c) { return c.name === cartMeta.customer; })[0];
    state.debts.unshift({ id: uid('h'), customerId: cust ? cust.id : '', customer: cartMeta.customer || 'Umum', amount: t.total, note: tx.id, ts: Date.now(), payments: [] });
  }
  if (state.store.showPoints && cartMeta.customer) { var pc = state.customers.filter(function(c){ return c.name === cartMeta.customer; })[0]; if (pc) { var __pts = Math.floor(t.total / 10000); pc.points = (pc.points || 0) + __pts; if (__pts) audit('Poin pelanggan', pc.name + ' · +' + __pts + ' poin · total ' + pc.points + ' poin · nota ' + tx.id); } }
  cart = []; cartMeta = { customer: '', asked: false, discount: 0, discountPct: 0, method: 'Tunai', paid: '' };
  save(); renderCart();
  autoPrintReceipt(tx);
}
/* ---------------- struk & printer ---------------- */
function receiptText(tx) {
  return C.escposReceipt({ id: tx.id, dateText: dateText(tx.ts), cashier: tx.cashier, customer: tx.customer, lines: tx.lines,
    subtotal: tx.subtotal, discount: tx.discount, total: tx.total, paid: tx.paid, method: tx.method + (tx.split ? ' ' + tx.split.map(function(x){ return x.method + ' ' + C.fmtRp(x.amount); }).join(' + ') : '') },
    state.store, state.store.paper === '80' ? 48 : state.store.paper === '60' ? 36 : 32);
}
function downloadReceiptPdf(txt, id) {
  var lines = txt.split('\n');
  var esc2 = function (x) { return x.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); };
  var content = 'BT /F1 10 Tf 36 800 Td 13 TL ' + lines.map(function (l) { return '(' + esc2(l) + ') Tj T*'; }).join(' ') + ' ET';
  var objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'
  ];
  var pdf = '%PDF-1.4\n'; var offsets = [];
  objs.forEach(function (o, i) { offsets.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  var xref = pdf.length;
  pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offsets.map(function (o) { return String(o).padStart(10, '0') + ' 00000 n \n'; }).join('');
  pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
  a.download = 'struk-' + id + '.pdf';
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  toast('PDF struk diunduh.');
}
/* Cari barang dari barcode hasil scan: samakan angka saja, abaikan nol di depan
   (scanner sering menambah/mengurangi nol), cocok persis didahulukan. */
function findByBarcode(code) {
  var c = String(code || '').trim();
  var exact = state.products.filter(function (x) { return x.barcode === c; })[0];
  if (exact) return exact;
  var digits = c.replace(/[^0-9]/g, '').replace(/^0+/, '');
  if (!digits) return null;
  return state.products.filter(function (x) {
    return String(x.barcode || '').replace(/[^0-9]/g, '').replace(/^0+/, '') === digits;
  })[0] || null;
}
function autoPrintReceipt(tx) { window.__custSuppress = Date.now();
  if (window.__saveOnly) { window.__saveOnly = false; tx.printed = false; save(); toast('Transaksi tersimpan — struk belum dicetak, ada di Laporan.'); setTimeout(function(){ if (view === 'kasir' && !cart.length && !cartMeta.asked) customerPopup(false); }, 400); return; }
  tx.printed = false; save(); /* baru true sesudah hasil cetak diketahui */
  var txt = receiptText(tx);
  if (window.rgcNative && window.rgcNative.printSilent) { toast('Pembayaran berhasil — mencetak struk…'); printReceipt(txt, tx); }
  else if (androidPrinter && androidBtAddr) { toast('Pembayaran berhasil — mencetak struk…'); printReceipt(txt, tx); }
  else if (state.store.printerMethod === 'browser' && !androidPrinter) { applyPrintStyle(); $('#printarea').innerHTML = '<pre style="font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap">' + esc(txt) + '</pre>'; window.print(); audit('Cetak struk via browser', tx.id + ' · dialog browser, hasil kertas tidak diketahui aplikasi'); save(); toast('Pembayaran berhasil — struk dicetak via browser.'); }
  else if (btChar || usbDev) { toast('Pembayaran berhasil — mencetak struk…'); printReceipt(txt, tx); }
  else { tx.printed = false; save(); toast('Pembayaran berhasil. Printer belum tersambung, struk belum dicetak — ada di Laporan, sambungkan printer di Pengaturan.'); }
  setTimeout(function(){ if (view === 'kasir' && !cart.length && !cartMeta.asked) customerPopup(false); }, 400);
}
function showReceipt(tx, justPaid) {
  if (!tx) return;
  window.__receiptOpen = true; window.__receiptTx = tx; window.__receiptDone = false;
  if (justPaid && !state.heldBills.some(function(h){ return h.receiptTxId === tx.id; })) {
    state.heldBills.unshift({ id: uid('hb'), label: 'Struk ' + tx.id + ' belum dicetak', cart: [], meta: { customer: tx.customer || '', asked: true, discount: 0, discountPct: 0, method: 'Tunai', paid: '' }, total: tx.total, ts: Date.now(), receiptTxId: tx.id });
    save();
  }
  var txt = receiptText(tx);
  openModal('<h3>' + (justPaid ? 'Pembayaran berhasil' : 'Struk ' + tx.id) + '</h3><p class="msub">' + tx.id + ' · ' + dateText(tx.ts) + ' · ' + C.fmtRp(tx.total) + ' (' + tx.method + ')' +
    (tx.method === 'Tunai' ? ' · kembali ' + C.fmtRp(Math.max(0, tx.paid - tx.total)) : '') + '</p>' +
    '<pre class="receipt w' + state.store.paper + '">' + txt.split('\n').map(function (l) { return isBoldLine(l) ? '<b>' + esc(l) + '</b>' : esc(l); }).join('\n') + '</pre>' +
    '<label class="f" style="margin-top:14px">Kirim / cetak struk (bisa pilih lebih dari satu)</label>' +
    '<div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:6px">' +
    (window.rgcNative && window.rgcNative.printSilent
      ? '<label style="display:flex;gap:7px;align-items:center;font-weight:700"><input type="checkbox" id="rc-opt-print" checked> Print (printer Windows, tanpa dialog)</label>'
      : (androidPrinter
        ? '<label style="display:flex;gap:7px;align-items:center;font-weight:700"><input type="checkbox" id="rc-opt-print" checked> Print (Bluetooth' + (androidBtName ? ' · ' + esc(androidBtName) : '') + ')</label>'
        : printerConnected()
          ? '<label style="display:flex;gap:7px;align-items:center;font-weight:700"><input type="checkbox" id="rc-opt-print" checked> Print (Bluetooth)</label>'
          : '<label style="display:flex;gap:7px;align-items:center;font-weight:700"><input type="checkbox" id="rc-opt-print" checked> Print (via browser)</label>')) +
    '<label style="display:flex;gap:7px;align-items:center;font-weight:700"><input type="checkbox" id="rc-opt-wa"> Kirim WhatsApp</label>' +
    '<label style="display:flex;gap:7px;align-items:center;font-weight:700"><input type="checkbox" id="rc-opt-pdf"> Unduh PDF</label></div>' +
    '<div class="modal-actions">' +
    '<button class="btn ghost" id="rcclose">Tutup</button>' +
    '<button class="btn" id="rcgo">Kirim / Cetak terpilih</button></div>' +
    (window.rgcNative && window.rgcNative.printSilent
      ? '<p class="msub" style="margin:14px 0 0">Aplikasi Windows mencetak diam ke printer Windows (POS-58 / Epson), <b>tanpa dialog</b>.</p>'
      : androidPrinter
        ? '<p class="msub" style="margin:14px 0 0">Aplikasi Android mencetak langsung ke printer Bluetooth (termasuk printer classic/SPP), <b>tanpa dialog</b>.</p>'
        : '<p class="msub" style="margin:14px 0 0">Cetak Bluetooth mengirim ESC/POS langsung ke printer thermal BLE, jadi <b>tidak ada dialog persetujuan print Chrome</b>. Printer Bluetooth classic/SPP lama tidak bisa diakses dari Chrome — pakai aplikasi Android atau jalur browser/PC untuk itu.</p>'));
  $('#rcclose').onclick = function () { window.__receiptOpen = false; closeModal(); if (view === 'kasir' && !cart.length && !cartMeta.asked) setTimeout(function(){ customerPopup(false); }, 150); };
  var rcp = $('#rcprint'); if (rcp) rcp.onclick = function () {
    $('#printarea').innerHTML = '<pre style="font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap">' + esc(txt) + '</pre>';
    window.print();
  };
  $('#rcgo').onclick = function () { window.__receiptDone = true; state.heldBills = state.heldBills.filter(function(h){ return h.receiptTxId !== tx.id; }); save();
    if ($('#rc-opt-wa').checked) { audit('Kirim struk WhatsApp', tx.id + ' · pelanggan ' + (tx.customer || 'Umum')); save(); var cust = state.customers.filter(function(c){ return c.name === tx.customer; })[0]; var phone = cust && cust.phone ? cust.phone.replace(/[^0-9]/g,'').replace(/^0/,'62') : ''; window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(txt), '_blank'); }
    var ob = $('#rc-opt-browser');
    if (ob && ob.checked) { applyPrintStyle(); $('#printarea').innerHTML = '<pre style="font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap">' + esc(txt) + '</pre>'; window.print(); }
    if ($('#rc-opt-pdf').checked) { audit('Unduh PDF struk', tx.id); save(); downloadReceiptPdf(txt, tx.id); }
    if ($('#rc-opt-print').checked) printReceipt(txt, tx);
    if (!$('#rc-opt-wa').checked && !(ob && ob.checked) && !$('#rc-opt-print').checked && !$('#rc-opt-pdf').checked) toast('Pilih dulu mau kirim/cetak lewat mana.');
  };
  var rcpdf = $('#rcpdf'); if (rcpdf) rcpdf.onclick = function () {
    $('#printarea').innerHTML = '<div style="font-family:Arial,sans-serif;max-width:420px;margin:24px auto"><h2 style="margin:0">' + esc(state.store.name) + '</h2><p>' + esc(state.store.address||'') + '</p><pre style="font-family:Consolas,monospace;white-space:pre-wrap;border:1px solid #ddd;padding:16px">' + esc(txt) + '</pre><p style="color:#666;font-size:12px">Simpan sebagai PDF dari dialog cetak, lalu kirim ke WhatsApp pelanggan.</p></div>';
    window.print();
  };
  var rcwa = $('#rcwa'); if (rcwa) rcwa.onclick = function () { var cust = state.customers.filter(function(c){ return c.name === tx.customer; })[0]; var phone = cust && cust.phone ? cust.phone.replace(/[^0-9]/g,'').replace(/^0/,'62') : ''; window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(txt), '_blank'); };
  var rb = $('#rcretur'); if (rb) rb.onclick = function () { returTx(tx); };
}
var PRINTER_SERVICES = [0x18f0, 0xffe0, 0xff00, '49535343-fe7d-4ae5-8fa9-9fafd205e455'];
function connectPrinter() {
  if (!navigator.bluetooth) { toast('Browser ini tidak mendukung Web Bluetooth. Pakai Chrome di Android/PC.'); return Promise.resolve(false); }
  return navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICES })
    .then(function (dev) { btName = dev.name || 'Printer thermal'; dev.addEventListener('gattserverdisconnected', function () { btChar = null; toast('Printer terputus: ' + btName); renderApp(); }); return dev.gatt.connect(); })
    .then(function (server) { return server.getPrimaryServices(); })
    .then(function (services) {
      var chain = Promise.resolve(null);
      services.forEach(function (svc) {
        chain = chain.then(function (found) {
          if (found) return found;
          return svc.getCharacteristics().then(function (chars) {
            return chars.filter(function (c) { return c.properties.write || c.properties.writeWithoutResponse; })[0] || null;
          }).catch(function () { return null; });
        });
      });
      return chain;
    })
    .then(function (ch) {
      if (!ch) throw new Error('Karakteristik tulis printer tidak ditemukan (mungkin printer SPP/classic).');
      btChar = ch; if (/58|rpp02/i.test(btName)) state.store.paper = '58'; else if (/80|82/.test(btName)) state.store.paper = '80'; save(); toast('Printer terhubung: ' + btName + ' · kertas ' + state.store.paper + 'mm'); renderApp(); return true;
    })
    .catch(function (e) { toast('Gagal hubungkan printer: ' + e.message); return false; });
}
function escposBytes(txt) {
  /* ESC/POS dari teks struk: gaya font/bold/underline + potong kertas.
     Karakter di luar Latin-1 diganti padanan aman supaya printer tidak error. */
  var styled = escposStyled(txt)
    .replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"').replace(/\u2022/g, '*')
    .replace(/[^\x00-\xFF]/g, '?');
  var out = new Uint8Array(styled.length);
  for (var i = 0; i < styled.length; i++) out[i] = styled.charCodeAt(i) & 0xFF;
  return out;
}
function bytesToBase64(bytes) {
  var bin = '';
  for (var i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}
/* ---- Printer Android asli (APK Capacitor): Bluetooth classic SPP ----
   Plugin native RgcPrinter (Java) yang ditanam di APK: daftar printer
   terpasang (paired), sambung SPP, kirim ESC/POS. Di web/EXE tidak ada,
   jalur lama (BLE/USB/browser/Windows) tetap jalan seperti sebelumnya. */
var androidPrinter = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.RgcPrinter) || null;
var androidBtAddr = '', androidBtName = '';
try { androidBtAddr = localStorage.getItem('rgc-android-printer-addr') || ''; androidBtName = localStorage.getItem('rgc-android-printer-name') || ''; } catch (e) {}
/* Status printer jujur per jalur:
   - EXE Windows: daftar printer Windows (POS-58/Epson/USB) dibaca lewat
     rgcNative.printerInfo() — printer yang sama yang dipakai cetak RAW.
     Dulu status hanya kenal Bluetooth/WebUSB, jadi printer USB Windows
     yang tersambung dan bisa tes cetak tetap tertulis "Terputus".
   - APK Android: Bluetooth SPP tersimpan. Web: BLE/WebUSB tersambung. */
var winPrinter = null; /* {name, paper} dari Windows, null = tidak ada */
var winPrinterBusy = false;
function refreshWinPrinter() {
  if (!(window.rgcNative && window.rgcNative.printerInfo) || winPrinterBusy) return Promise.resolve(winPrinter);
  winPrinterBusy = true;
  return window.rgcNative.printerInfo().then(function (info) {
    winPrinterBusy = false;
    var lama = winPrinter ? winPrinter.name : '';
    winPrinter = (info && info.name) ? info : null;
    if (winPrinter && winPrinter.paper && state.store.paper !== winPrinter.paper) {
      state.store.paper = winPrinter.paper; save();
      toast('Printer terdeteksi: ' + winPrinter.name + ' · kertas ' + winPrinter.paper + 'mm');
    }
    if ((winPrinter ? winPrinter.name : '') !== lama) updatePrinterStatusUi();
    return winPrinter;
  }).catch(function () { winPrinterBusy = false; return winPrinter; });
}
function updatePrinterStatusUi() {
  var el = document.getElementById('printerstatus');
  if (el) el.textContent = printerStatusText();
  var el2 = document.getElementById('st-printerstatus');
  if (el2) el2.textContent = printerStatusText().replace('Printer: ', '');
}
function printerConnected() { return !!(btChar || usbDev || (androidPrinter && androidBtAddr) || winPrinter); }
function printerStatusText() {
  if (androidPrinter && androidBtAddr) return 'Printer: Tersambung · ' + androidBtName;
  if (winPrinter) return 'Printer: Tersambung · ' + winPrinter.name;
  if (btChar) return 'Printer: Tersambung' + (btName ? ' · ' + btName : '');
  if (usbDev) return 'Printer: Tersambung · ' + usbName;
  return 'Printer: Terputus';
}
function connectAndroidPrinter() {
  if (!androidPrinter) { toast('Jalur printer Android hanya ada di aplikasi Android.'); return Promise.resolve(false); }
  return androidPrinter.listPaired().then(function (r) {
    var devs = (r && r.devices) || [];
    if (!devs.length) {
      toast('Belum ada printer terpasang. Pasangkan dulu di Pengaturan Bluetooth HP/tablet, lalu kembali ke sini.');
      return false;
    }
    return new Promise(function (resolve) {
      openModal('<h3>Pilih printer Bluetooth</h3><p class="msub">Printer yang sudah terpasang di HP/tablet ini. Tap untuk menyambungkan.</p>' +
        devs.map(function (d, i) {
          return '<button class="btn ghost" data-andprinter="' + i + '" style="display:block;width:100%;text-align:left;margin-bottom:8px">' +
            esc(d.name || 'Printer') + '<br><span style="color:var(--mut);font-size:12.5px">' + esc(d.address) + '</span></button>';
        }).join('') +
        '<div class="modal-actions"><button class="btn ghost" id="andprinter-cancel">Batal</button></div>');
      $('#andprinter-cancel').onclick = function () { closeModal(); resolve(false); };
      $$('[data-andprinter]').forEach(function (b) {
        b.onclick = function () {
          var d = devs[Number(b.dataset.andprinter)];
          b.textContent = 'Menyambungkan ke ' + (d.name || 'printer') + '…';
          androidPrinter.connect({ address: d.address }).then(function () {
            androidBtAddr = d.address; androidBtName = d.name || 'Printer Bluetooth';
            try { localStorage.setItem('rgc-android-printer-addr', androidBtAddr); localStorage.setItem('rgc-android-printer-name', androidBtName); } catch (e) {}
            if (/58|rpp02/i.test(androidBtName)) state.store.paper = '58'; else if (/80|82/.test(androidBtName)) state.store.paper = '80';
            save(); closeModal(); toast('Printer terhubung: ' + androidBtName + ' · kertas ' + state.store.paper + 'mm'); renderApp(); resolve(true);
          }).catch(function (e) {
            toast('Gagal sambung printer: ' + (e && e.message ? e.message : e) + ' — nyalakan printer dan dekatkan.');
            resolve(false);
          });
        };
      });
    });
  }).catch(function (e) {
    toast('Gagal membaca daftar printer: ' + (e && e.message ? e.message : e));
    return false;
  });
}
function markPrinted(tx, ok, jalur) {
  if (tx) { tx.printed = !!ok; audit(ok ? 'Cetak struk' : 'Cetak struk gagal', tx.id + ' · ' + jalur + ' · total ' + C.fmtRp(tx.total)); save(); }
  return ok;
}
function printAndroid(txt, tx) {
  var go = function () {
    return androidPrinter.print({ address: androidBtAddr, data: bytesToBase64(escposBytes(txt)) })
      .then(function () { toast('Struk terkirim ke printer — tanpa dialog.'); return markPrinted(tx, true, 'Bluetooth Android ' + (androidBtName || '')); })
      .catch(function (e) {
        toast('Cetak gagal: ' + (e && e.message ? e.message : e) + ' — cek printer menyala, lalu Tes cetak di Pengaturan.');
        return markPrinted(tx, false, 'Bluetooth Android');
      });
  };
  if (androidBtAddr) return go();
  return connectAndroidPrinter().then(function (ok) { return ok ? go() : markPrinted(tx, false, 'Bluetooth Android belum tersambung'); });
}
function isBoldLine(l) {
  var list = (state.store && state.store.boldLines) || ['Subtotal','TOTAL','Bayar','Kembali','Hutang'];
  return list.some(function (k) { return l.indexOf(k) === 0; });
}
function escposStyled(txt) {
  var s = state.store || {};
  var prefix = '\x1b@' + '\x1bM' + (s.receiptFont === 'B' ? '\x01' : '\x00')
    + '\x1d!' + (s.receiptSize === 'double' ? '\x11' : (s.receiptSize === 'big' ? '\x01' : '\x00'))
    + '\x1b-' + (s.receiptUnderline ? '\x01' : '\x00');
  var body = txt.split('\n').map(function (l) {
    var bold = s.receiptBold !== false && isBoldLine(l);
    return (bold ? '\x1bE\x01' : '\x1bE\x00') + l;
  }).join('\r\n');
  return prefix + body + '\x1bE\x00\x1b-\x00\n\n\n\x1dV\x00';
}
function printBluetooth(txt, tx) {
  var go = function () {
    var bytes = escposBytes(txt), i = 0;
    return new Promise(function (resolve) {
      (function next() {
        if (i >= bytes.length) { toast('Struk terkirim ke printer — tanpa dialog.'); resolve(markPrinted(tx, true, 'Bluetooth ' + (btName || ''))); return; }
        var chunk = bytes.slice(i, i + 180); i += 180;
        var pr = btChar.properties.writeWithoutResponse ? btChar.writeValueWithoutResponse(chunk) : btChar.writeValue(chunk);
        pr.then(next).catch(function (e) { toast('Cetak gagal di tengah jalan: ' + e.message); resolve(markPrinted(tx, false, 'Bluetooth')); });
      })();
    });
  };
  if (btChar) return go();
  return connectPrinter().then(function (ok) { return ok ? go() : markPrinted(tx, false, 'Bluetooth belum tersambung'); });
}
function connectUSBPrinter() {
  if (!navigator.usb) { toast('Browser ini tidak mendukung WebUSB. Pakai Chrome di PC/Android.'); return Promise.resolve(false); }
  return navigator.usb.requestDevice({ filters: [{ classCode: 7 }, {}] }).then(function (dev) {
    usbDev = dev; usbName = dev.productName || 'Printer USB';
    return dev.open().then(function () {
      if (!dev.configuration) return dev.selectConfiguration(1);
    }).then(function () {
      var ifaces = dev.configuration.interfaces;
      for (var i = 0; i < ifaces.length; i++) {
        var alt = ifaces[i].alternates[0];
        var ep = alt.endpoints.filter(function (e) { return e.direction === 'out' && e.type === 'bulk'; })[0];
        if (ep) { usbIface = ifaces[i].interfaceNumber; usbEndpoint = ep.endpointNumber; break; }
      }
      return dev.claimInterface(usbIface);
    }).then(function () { if (/58|rpp02/i.test(usbName)) state.store.paper = '58'; else if (/80|82/.test(usbName)) state.store.paper = '80'; save(); toast('Printer USB terhubung: ' + usbName + ' · kertas ' + state.store.paper + 'mm'); renderApp(); return true; });
  }).catch(function (e) { toast('Gagal hubungkan printer USB: ' + e.message); return false; });
}
function printUSB(txt, tx) {
  var go = function () {
    return usbDev.transferOut(usbEndpoint, escposBytes(txt))
      .then(function () { toast('Struk terkirim ke printer USB — tanpa dialog.'); return markPrinted(tx, true, 'USB ' + usbName); })
      .catch(function (e) { toast('Cetak USB gagal: ' + e.message); return markPrinted(tx, false, 'USB'); });
  };
  if (usbDev) return go();
  return connectUSBPrinter().then(function (ok) { return ok ? go() : markPrinted(tx, false, 'USB belum tersambung'); });
}
function applyPrintStyle() {
  var pw = state.store.paper === '80' ? 72 : 44;
  var ps = document.getElementById('printstyle');
  if (!ps) { ps = document.createElement('style'); ps.id = 'printstyle'; document.head.appendChild(ps); }
  ps.textContent = '@page{size:' + (state.store.paper || '58') + 'mm auto;margin:0}@media print{#printarea{width:' + pw + 'mm!important;margin:0 auto!important}#printarea pre{font-family:Consolas,monospace;font-size:' + (state.store.paper === '80' ? '11px' : '9.5px') + '!important;font-weight:700!important;color:#000!important;line-height:1.45!important;white-space:pre!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
}
/* EXE Windows: ESC/POS asli (RAW) seperti Android, bukan gambar HTML.
   Printer dipilih eksplisit di main.js: Epson TM-T82 / POS-58 / RPP02N
   walau bukan default. HTML hanya cadangan bila RAW ditolak Windows,
   dan toast menyebutnya jujur. */
function printNative(txt, tx) {
  if (window.rgcNative.printRaw) {
    return window.rgcNative.printRaw(bytesToBase64(escposBytes(txt)), state.store.paper || '58').then(function (r) {
      refreshWinPrinter();
      if (r && r.success) { toast('Struk tercetak ESC/POS: ' + r.printer); return markPrinted(tx, true, 'Windows ESC/POS ' + (r.printer || '')); }
      throw new Error((r && r.reason) || 'RAW ditolak');
    }).catch(function (e) {
      toast('ESC/POS langsung gagal (' + e.message + ') — cadangan cetak Windows biasa.');
      return printNativeHtml(txt, tx, true);
    });
  }
  return printNativeHtml(txt, tx, false);
}
function printNativeHtml(txt, tx, cadangan) {
  var pw2 = state.store.paper === '80' ? 72 : 44;
  var html = '<html><head><meta charset=utf-8><style>@page{size:' + (state.store.paper || '58') + 'mm auto;margin:0}body{margin:0}pre{font-family:Consolas,monospace;font-size:' + (state.store.paper === '80' ? '11px' : '9.5px') + ';font-weight:700;color:#000;line-height:1.45;white-space:pre;width:' + pw2 + 'mm;margin:0 auto;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body><pre>' + esc(txt) + '</pre></body></html>';
  return window.rgcNative.printSilent(html).then(function (r) {
    refreshWinPrinter();
    if (r && r.success) { toast('Struk tercetak' + (cadangan ? ' (cadangan)' : '') + ': ' + r.printer); return markPrinted(tx, true, 'Windows ' + (cadangan ? 'cadangan HTML ' : '') + (r.printer || '')); }
    toast('Cetak gagal: ' + (r && r.reason)); return markPrinted(tx, false, 'Windows');
  }).catch(function (e) { toast('Cetak gagal: ' + e.message); return markPrinted(tx, false, 'Windows'); });
}
function printReceipt(txt, tx) {
  var m = state.store.printerMethod || 'bluetooth';
  if (androidPrinter) return printAndroid(txt, tx);
  if (window.rgcNative && window.rgcNative.printSilent) return printNative(txt, tx);
  if (m === 'usb') return printUSB(txt, tx);
  if (m === 'browser') { applyPrintStyle(); $('#printarea').innerHTML = '<pre class="receipt ' + (state.store.paper === '80' ? 'w80' : 'w58') + '">' + esc(txt) + '</pre>'; window.print(); if (tx) audit('Cetak struk via browser', tx.id + ' · dialog browser, hasil kertas tidak diketahui aplikasi'); return Promise.resolve(false); }
  if (m === 'lan') { toast('Printer LAN: browser tidak bisa kirim raw socket ESC/POS. Pakai aplikasi Android/Windows atau Bluetooth.'); return Promise.resolve(markPrinted(tx, false, 'LAN browser')); }
  return printBluetooth(txt, tx);
}
/* ---------------- scanner: kamera HP, webcam, alat scanner asli ---------------- */
var scanStream = null, scanTimer = null;
function stopScan() {
  if (window.__zxingReader) { try { window.__zxingReader.reset(); } catch (e) {} window.__zxingReader = null; }
  if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
  if (scanStream) { scanStream.getTracks().forEach(function (t) { t.stop(); }); scanStream = null; }
}
function openScanner(onCode) {
  if (!feat('scanKamera')) { toast('Fitur Scan kamera sedang OFF di Pengaturan → Fitur On/Off.'); return; }
  openModal('<h3>Scan barcode</h3><p class="msub">Arahkan kamera ke barcode barang. Scanner USB/Bluetooth juga bisa: fokus ke kotak cari lalu scan.</p>' +
    '<label class="f">Kamera (HP belakang / webcam komputer)</label><select class="inp" id="scancam" style="width:100%;margin-bottom:10px"><option value="">Kamera belakang / utama</option></select>' +
    '<video id="scanvid" autoplay playsinline muted></video><div id="scanmsg" class="msub" style="margin-top:12px">Menyalakan kamera…</div>' +
    '<label class="f">Atau ketik barcode manual</label><div style="display:flex;gap:9px"><input class="inp" id="scanmanual" placeholder="8991…" style="flex:1"><button class="btn" id="scanmanualgo">Pakai</button></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="scanclose">Tutup</button></div>');
  $('#scanclose').onclick = function () { stopScan(); closeModal(); };
  $('#scanmanualgo').onclick = function () { var v = $('#scanmanual').value.trim(); if (v) { stopScan(); onCode(v); } };
  $('#scanmanual').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#scanmanualgo').click(); } });
  var msg = $('#scanmsg');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = 'Kamera tidak tersedia di browser ini. Ketik barcode manual atau pakai scanner USB.'; return; }
  function startCam(deviceId) {
    stopScan();
    var cons = deviceId ? { video: { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } } } : { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } };
    return navigator.mediaDevices.getUserMedia(cons);
  }
  if (navigator.mediaDevices.enumerateDevices) {
    navigator.mediaDevices.enumerateDevices().then(function (devs) {
      var sel = $('#scancam'); if (!sel) return;
      devs.filter(function (d) { return d.kind === 'videoinput'; }).forEach(function (d, i) {
        var o = document.createElement('option'); o.value = d.deviceId;
        o.textContent = d.label || ('Kamera ' + (i + 1)); sel.appendChild(o);
      });
      sel.onchange = function () { startCam(sel.value).then(onStream).catch(onCamErr); };
    }).catch(function () {});
  }
  function onCamErr(e) { msg.textContent = 'Izin kamera ditolak/tidak ada kamera (' + e.name + '). Ketik barcode manual atau pakai scanner USB.'; }
  function onStream(stream) {
    scanStream = stream; var vid = $('#scanvid'); if (!vid) { stopScan(); return; }
    vid.srcObject = stream;
    try { var tr = stream.getVideoTracks()[0]; var caps = tr.getCapabilities ? tr.getCapabilities() : {};
      if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
    } catch (e) {}
    if (!('BarcodeDetector' in window)) { startZxing(vid); return; }
    msg.textContent = 'Kamera aktif — mencari barcode…';
    var det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'code_93', 'upc_a', 'upc_e', 'itf', 'qr_code'] });
    var done = false, lastCode = '', sameCount = 0;
    scanTimer = setInterval(function () {
      if (!$('#scanvid')) { stopScan(); return; }
      if (done || vid.readyState < 2 || !vid.videoWidth) return;
      det.detect(vid).then(function (codes) {
        if (done || !codes.length || !codes[0].rawValue) return;
        var code = codes[0].rawValue;
        if (code === lastCode) sameCount++; else { lastCode = code; sameCount = 1; }
        if (sameCount >= 2) { done = true; stopScan(); onCode(code); }
      }).catch(function () {});
    }, 250);
  }
  /* Fallback ZXing (bundel lokal, dimuat hanya saat dibutuhkan) untuk
     EXE/PC yang tidak punya BarcodeDetector. Apache-2.0, lihat js/zxing.min.js. */
  function startZxing(vid) {
    msg.textContent = 'Kamera aktif — memuat pendeteksi barcode…';
    function go() {
      try {
        var reader = new window.ZXing.BrowserMultiFormatReader();
        window.__zxingReader = reader;
        var lastCode = '', sameCount = 0, done = false;
        reader.decodeFromVideoElement(vid, function (result) {
          if (done || !result) return;
          var code = result.getText();
          if (code === lastCode) sameCount++; else { lastCode = code; sameCount = 1; }
          if (sameCount >= 2) { done = true; stopScan(); onCode(code); }
        });
        msg.textContent = 'Kamera aktif — mencari barcode…';
      } catch (e) { msg.textContent = 'Pendeteksi barcode gagal dimuat. Ketik manual atau pakai scanner USB.'; }
    }
    if (window.ZXing) { go(); return; }
    var sc = document.createElement('script'); sc.src = 'js/zxing.min.js';
    sc.onload = go; sc.onerror = function () { msg.textContent = 'Pendeteksi barcode gagal dimuat. Ketik manual atau pakai scanner USB.'; };
    document.head.appendChild(sc);
  }
  startCam('').then(onStream).catch(function () { navigator.mediaDevices.getUserMedia({ video: true }).then(onStream).catch(onCamErr); });
}
document.addEventListener('keydown', function (e) {
  if (!session || view !== 'kasir') return;
  if (e.key === 'F2') { e.preventDefault(); var i = $('#kasirsearch'); if (i) i.focus(); }
  if (e.key === 'F9') { e.preventDefault(); var b = $('#btnpay'); if (b && !b.disabled) b.click(); }
});
/* Alat scanner asli (keyboard-wedge USB/Bluetooth): ketikan sangat cepat + Enter
   di layar kasir, di luar kotak input, langsung masuk keranjang. */
var wedgeBuf = '', wedgeLast = 0;
document.addEventListener('keydown', function (e) {
  if (!session || view !== 'kasir') return;
  var tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  var now = Date.now();
  if (now - wedgeLast > 120) wedgeBuf = '';
  wedgeLast = now;
  if (e.key === 'Enter') {
    if (wedgeBuf.length >= 6) {
      var code = wedgeBuf; wedgeBuf = '';
      var p = findByBarcode(code);
      if (p) { unitModal(p); }
      else toast('Barcode scanner tidak dikenal: ' + code);
    }
    return;
  }
  if (e.key && e.key.length === 1) wedgeBuf += e.key;
});

/* ---------------- barang & stok multi-satuan ---------------- */
function vBarang() {
  var dupMap = {};
  state.products.forEach(function (x) { var k = x.name.trim().toLowerCase().replace(/\s*\/\s*$/, ''); dupMap[k] = (dupMap[k] || 0) + 1; });
  var dups = Object.keys(dupMap).filter(function (k) { return dupMap[k] > 1; });
  $('#main').innerHTML = topbar('Barang & Stok', 'Satu barang, banyak satuan. Stok disimpan di satuan terkecil dan tampil dalam semua satuan.',
    '<button class="btn ghost" id="btnexport" title="Export CSV">Export CSV</button><button class="btn ghost" id="btnimport" title="Import CSV">Import CSV</button><button class="btn" id="btnaddprod">+ Barang baru' + scLabel('barangbaru') + '</button>') +
  (dups.length ? '<div class="card dupwarn" style="border:1.5px solid #f59e0b;margin-bottom:10px"><details><summary><b>Perhatian: ' + dups.length + ' nama barang duplikat</b> <span style="color:var(--mut);font-weight:650">— ketuk untuk lihat, tidak dihapus otomatis</span></summary><div class="csub" style="margin:6px 0 0">' + dups.slice(0, 8).map(function (k) { return esc(state.products.filter(function (x) { return x.name.trim().toLowerCase().replace(/\s*\/\s*$/, '') === k; })[0].name) + ' (' + dupMap[k] + ' baris)'; }).join(' · ') + (dups.length > 8 ? ' · …' : '') + '. Cek dan hapus manual yang salah, data klien tidak disentuh sembarangan.</div></details></div>' : '') +
  '<div class="searchbar"><div class="grow"><input class="inp" id="barangsearch" placeholder="Cari nama barang / barcode…" value="' + esc(barangQuery) + '"></div></div>' +
  '<div class="card"><div class="tblwrap"><table class="barang-table"><tr class="barang-head"><th>Barang</th><th>Satuan &amp; harga</th><th>Stok (semua satuan)</th><th></th></tr><tbody id="barangrows"></tbody></table></div></div>';
  renderBarangRows();
  $('#barangsearch').oninput = function () { barangQuery = this.value; clearTimeout(window.__bqT); window.__bqT = setTimeout(renderBarangRows, 400); };
  (function () { var tb = document.querySelector('.topbar'); var add = $('#btnaddprod');
    if (tb && add) { tb.appendChild(add); add.style.marginLeft = 'auto'; } })();
  $('#btnaddprod').onclick = function () { productForm(null); };
  $('#btnexport').onclick = exportProductsCSV;
  $('#btnimport').onclick = importProductsCSV;
}
/* Hapus barang dari mana pun (daftar luar / form Edit): catat tombstone
   supaya tidak hidup lagi saat sinkron antar perangkat. */
function deleteProduct(p) {
  if (!p) return false;
  if (!confirm('Hapus ' + p.name + ' dari master barang?')) return false;
  state.products = state.products.filter(function (x) { return x.id !== p.id; });
  state.deletedProdIds = state.deletedProdIds || [];
  if (state.deletedProdIds.indexOf(p.id) < 0) state.deletedProdIds.push(p.id);
  audit('Hapus barang', p.name + (p.barcode ? ' · barcode ' + p.barcode : '') + ' · ' + p.units.map(function (u) { return u.name + ' ' + C.fmtRp(u.price); }).join(', '));
  save(); toast(p.name + ' dihapus.');
  return true;
}
function renderBarangRows() {
  var q = barangQuery.toLowerCase();
  var list = state.products.filter(function (p) { return !q || p.name.toLowerCase().indexOf(q) >= 0 || (p.barcode || '').indexOf(q) >= 0; });
  $('#barangrows').innerHTML = list.length ? list.slice(0, 80).map(function (p) {
    return '<tr class="barang-row"><td class="b-name"><div class="b-head"><b>' + esc(p.name) + '</b></div><div class="b-meta" style="color:var(--mut);font-size:12.5px">' + (p.barcode ? esc(p.barcode) : 'barcode belum diisi') + (p.units.some(function (u) { return !(u.cost > 0); }) ? ' · <span style="color:#92580a;font-weight:700">modal belum diisi</span>' : '') + (p.units.some(function (u) { return !(u.price > 0); }) ? ' · <span class="tag amber">belum ada harga jual</span>' : '') + '</div></td>' +
      '<td class="b-units">' + C.sortedUnits(p).map(function (u) { return '<span class="tag grey" style="margin:2px 3px 2px 0">' + esc(u.name) + (u.factor > 1 ? ' (isi ' + C.fmtQty(u.factor) + ')' : '') + ' · ' + C.fmtRp(u.price) + '</span>'; }).join('') + '</td>' +
      '<td class="b-stock">' + (p.trackStock ? '<b>' + esc(C.stockText(p)) + '</b> <span style="color:var(--mut);font-size:12.5px">= ' + C.stockTotals(p).map(function (s) { return C.fmtQty(s.qty) + ' ' + esc(s.name); }).join(' · ') + '</span>' : '<span class="tag grey">Tanpa stok</span>') + '</td>' +
      '<td class="b-act"><button class="btn ghost sm rowbtn" data-editprod="' + p.id + '">Edit</button><button class="btn danger sm rowbtn" data-delprod="' + p.id + '">Hapus</button></td></tr>';
  }).join('') + (list.length > 80 ? '<tr><td colspan="4" style="color:var(--mut);padding:12px">Menampilkan 80 dari ' + list.length + ' barang — ketik kata kunci untuk mempersempit.</td></tr>' : '') : '<tr><td colspan="4" class="empty"><b>Tidak ada barang cocok</b></td></tr>';
  $$('[data-editprod]').forEach(function (b) { b.onclick = function () { productForm(findProduct(b.dataset.editprod)); }; });
  $$('[data-stockprod]').forEach(function (b) { b.onclick = function () { stockForm(findProduct(b.dataset.stockprod)); }; });
  $$('[data-opname]').forEach(function (b) { b.onclick = function () { opnameForm(findProduct(b.dataset.opname)); }; });
  $$('[data-label]').forEach(function (b) { b.onclick = function () { labelForm(findProduct(b.dataset.label)); }; });
  $$('[data-delprod]').forEach(function (b) { b.onclick = function () { if (deleteProduct(findProduct(b.dataset.delprod))) renderBarangRows(); }; });
}
var UNIT_PRESETS = ['piece','batang','bungkus','press','slop','tubal','bal','renteng','krt','dus','pack','sachet','kilo','gram','ons','karung','butir','tray','liter','ml','botol','kaleng','kotak','lembar','roll','ikat','plastik','galon','tabung','papan','meter'];
function unitRowHTML(u) {
  u = u || { name: '', factor: 1, price: '', cost: '' }; /* isi terkecil satuan baru default 1 (Ryan 29 Des 2026) */
  var known = UNIT_PRESETS.indexOf(u.name) >= 0;
  return '<div class="unitrow"><div><label class="f">Nama satuan</label>' +
    '<select class="inp u-namesel" style="width:100%">' +
    '<option value="">— pilih satuan —</option>' +
    UNIT_PRESETS.map(function (x) { return '<option value="' + x + '"' + (u.name === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') +
     '<option value="__custom"' + (!known ? ' selected' : '') + '>ketik sendiri…</option></select>' +
    '<input class="inp u-name" value="' + esc(u.name) + '" placeholder="ketik nama satuan" style="margin-top:6px;' + (!known ? '' : 'display:none') + '"></div>' +
    '<div><label class="f">Isi (× terkecil)</label><input class="inp u-factor" type="number" step="any" min="0" value="' + u.factor + '" placeholder="1"></div>' +
    '<div><label class="f">Harga jual</label><input class="inp u-price" type="number" inputmode="numeric" value="' + u.price + '" placeholder="16000"></div>' +
    '<div><label class="f">Harga modal</label><input class="inp u-cost" type="number" inputmode="numeric" value="' + (u.cost || '') + '" placeholder="13500"></div>' +
    '<button class="iconbtn u-del" title="Hapus satuan">✕</button></div>';
}
function productForm(p) {
  var isNew = !p;
  p = p || { name: '', category: 'Sembako', barcode: '', stockBase: 0, minBase: 0, units: [{ name: '', factor: 1, price: '', cost: '' }] };
  openModal('<h3>' + (isNew ? 'Barang baru' : 'Edit ' + esc(p.name)) + '</h3><p class="msub">Satuan terkecil isi = 1. Contoh rokok: piece 1 · bungkus 12 · press 120 · tubal 1200. Gula: kilo 1 · karung 50.</p>' +
    '<div class="formgrid"><div><label class="f">Nama barang</label><input class="inp" id="pf-name" value="' + esc(p.name) + '"></div>' +
    '<div style="display:none"><label class="f">Kategori barang</label><select class="inp" id="pf-catsel" style="width:100%">' +
    ['Rokok','Sembako','Bumbu','Makanan','Minuman','Snack','Rumah Tangga','Perawatan','Lainnya'].map(function (c) { return '<option value="' + c + '"' + (p.category === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
    '<option value="__custom"' + (['Rokok','Sembako','Bumbu','Makanan','Minuman','Snack','Rumah Tangga','Perawatan','Lainnya'].indexOf(p.category) < 0 ? ' selected' : '') + '>kategori lain (ketik)…</option></select>' +
    '<input class="inp" id="pf-cat" value="' + esc(p.category) + '" placeholder="ketik kategori" style="margin-top:6px;' + (['Rokok','Sembako','Bumbu','Makanan','Minuman','Snack','Rumah Tangga','Perawatan','Lainnya'].indexOf(p.category) < 0 ? '' : 'display:none') + '"></div>' +
    '<div><label class="f">Barcode</label><div style="display:flex;gap:8px"><input class="inp" id="pf-barcode" value="' + esc(p.barcode || '') + '" style="flex:1"><button class="btn ghost" id="pf-scan" title="Scan barcode">' + icon('M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z') + '</button></div></div>' +
    (feat('fotoBarang') ? '<div><label class="f">Foto barang (kamera / galeri / Google)</label><input class="inp" id="pf-photo" type="file" accept="image/*" style="padding:8px"><button class="btn ghost sm" id="pf-google" type="button" style="margin-top:8px">Cari foto di Google</button>' + (p.photo ? '<img src="' + p.photo + '" style="width:84px;height:60px;object-fit:cover;border-radius:8px;margin-top:8px">' : '') + '</div>' : '') +
    '<div><label class="f">Pakai stok?</label><select class="inp" id="pf-track" style="width:100%">' +
      '<option value="1"' + (p.id && p.trackStock !== false ? ' selected' : '') + '>Pakai stok (dihitung)</option>' +
      '<option value="0"' + (!p.id || p.trackStock === false ? ' selected' : '') + '>Tanpa stok (tidak dihitung sama sekali)</option></select></div>' +
    '<div><label class="f">Stok awal (satuan terkecil)</label><input class="inp" id="pf-stock" type="number" step="any" value="' + p.stockBase + '"></div>' +
    '<div><label class="f">Batas stok menipis (satuan terkecil)</label><input class="inp" id="pf-min" type="number" step="any" value="' + (p.minBase || 0) + '"></div></div>' +
    '<div style="height:16px"></div><label class="f">Satuan jual &amp; konversi — tap kolom nama satuan untuk memilih dari semua satuan yang ada (piece, bungkus, press, tubal, renteng, kardus, kilo, gram, ons, karung, butir, tray, liter, botol, sachet, pack, dus, bal, dll), atau ketik sendiri</label>' +
    '<datalist id="unitlist">' + ['piece','batang','bungkus','press','slop','tubal','bal','renteng','krt','dus','pack','sachet','kilo','gram','ons','karung','butir','tray','liter','ml','botol','kaleng','kotak','lembar','roll','ikat','plastik','galon','tabung','papan','meter'].map(function (x) { return '<option value="' + x + '">'; }).join('') + '</datalist>' +
    '<div id="pf-units">' +
    C.sortedUnits(p).map(unitRowHTML).join('') + '</div>' +
    '<button class="btn ghost sm" id="pf-addunit">+ Tambah satuan</button>' +
    '<div class="modal-actions">' + (isNew ? '' : '<button class="btn danger" id="pf-delete" style="margin-right:auto">Hapus barang</button>') +
    '<button class="btn ghost" id="pf-cancel">Batal</button><button class="btn" id="pf-save">Simpan barang</button></div>', true);
  function bindDel() {
    $$('.u-del').forEach(function (b) { b.onclick = function () { if ($$('.unitrow').length > 1) b.closest('.unitrow').remove(); }; });
    $$('.unitrow').forEach(function (r) {
      var sel = $('.u-namesel', r), inp = $('.u-name', r);
      sel.onchange = function () {
        if (sel.value === '__custom') { inp.style.display = ''; inp.value = ''; inp.focus(); }
        else { inp.style.display = 'none'; inp.value = sel.value; }
      };
    });
  }
  bindDel();
  $('#pf-addunit').onclick = function () { $('#pf-units').insertAdjacentHTML('beforeend', unitRowHTML()); bindDel(); };
  $('#pf-catsel').onchange = function () {
    var inp2 = $('#pf-cat');
    if (this.value === '__custom') { inp2.style.display = ''; inp2.value = ''; inp2.focus(); }
    else { inp2.style.display = 'none'; inp2.value = this.value; }
  };
  $('#pf-cancel').onclick = closeModal;
  $('#pf-scan').onclick = function () {
    var snapshot = { name: $('#pf-name').value, category: $('#pf-cat').value, stockBase: parseFloat($('#pf-stock').value) || 0,
      minBase: parseFloat($('#pf-min').value) || 0, trackStock: $('#pf-track').value === '1',
      units: $$('.unitrow').map(function (r) { return { name: $('.u-name', r).value, factor: parseFloat($('.u-factor', r).value) || 1,
        price: Number($('.u-price', r).value) || 0, cost: Number($('.u-cost', r).value) || 0 }; }) };
    openScanner(function (code) {
      closeModal();
      var target = isNew ? Object.assign({ barcode: code }, snapshot) : Object.assign({}, p, snapshot, { barcode: code, id: p.id });
      productForm(target);
      toast('Barcode ' + code + ' terisi. Tekan Simpan barang untuk menyimpannya.');
    });
  };
  var del = $('#pf-delete');
  if (del) del.onclick = function () { if (deleteProduct(p)) { closeModal(); renderApp(); } };
  var photoData = p.photo || '';
  var __pfg = $('#pf-google'); if (__pfg) __pfg.onclick = function () {
    var q = ($('#pf-name').value || p.name || '').trim();
    if (!q) { toast('Isi nama barang dulu, baru cari fotonya di Google.'); return; }
    window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q), '_blank');
    toast('Google Images dibuka untuk "' + q + '". Simpan foto yang cocok, lalu pilih dari galeri di sini.');
  };
  var __pfp = $('#pf-photo'); if (__pfp) __pfp.onchange = function () {
    var f = this.files[0]; if (!f) return;
    var img = new Image(); img.onload = function () {
      var c = document.createElement('canvas'); var sc = Math.min(1, 320 / img.width);
      c.width = img.width * sc; c.height = img.height * sc;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      photoData = c.toDataURL('image/jpeg', 0.72); toast('Foto barang siap — tekan Simpan barang.');
    }; img.src = URL.createObjectURL(f);
  };
  $('#pf-save').onclick = function () {
    var name = $('#pf-name').value.trim();
    if (!name) { toast('Nama barang wajib diisi.'); return; }
    var units = $$('.unitrow').map(function (r) {
      return { name: $('.u-name', r).value.trim(), factor: parseFloat($('.u-factor', r).value), price: Number($('.u-price', r).value) || 0, cost: Number($('.u-cost', r).value) || 0 };
    }).filter(function (u) { return u.name && u.factor > 0; });
    if (!units.length) { toast('Minimal satu satuan dengan isi lebih dari 0.'); return; }
    if (!units.some(function (u) { return u.factor === 1; })) { toast('Harus ada satuan terkecil dengan isi = 1.'); return; }
    var __bc = $('#pf-barcode').value.trim();
    if (__bc && state.products.some(function (x) { return x.id !== p.id && x.barcode && x.barcode === __bc; })) { toast('Barcode ' + __bc + ' sudah dipakai barang lain — scan akan menunjuk yang salah. Ganti barcode dulu.'); return; }
    if (state.products.some(function (x) { return x.id !== p.id && x.name.trim().toLowerCase() === name.toLowerCase(); }) && !confirm('Sudah ada barang bernama "' + name + '". Tetap simpan sebagai baris terpisah?')) return;
    var data = { name: name, category: $('#pf-cat').value.trim() || 'Umum', barcode: __bc, photo: photoData,
      stockBase: parseFloat($('#pf-stock').value) || 0, minBase: parseFloat($('#pf-min').value) || 0, trackStock: $('#pf-track').value === '1', units: units };
    if (isNew || !p.id) { data.id = uid('p'); state.products.push(data); audit('Tambah barang baru', name + (data.barcode ? ' · barcode ' + data.barcode : '') + ' · ' + units.map(function (u) { return u.name + ' ' + C.fmtRp(u.price); }).join(', ') + (data.trackStock ? ' · stok awal ' + C.fmtQty(data.stockBase) : ' · tanpa stok')); }
    else {
      units.forEach(function (u) {
        var old = p.units.filter(function (x) { return x.name === u.name; })[0];
        if (old && old.price !== u.price) state.priceHistory.unshift({ ts: Date.now(), product: name, unit: u.name, from: old.price, to: u.price, by: session.user.name });
      });
      var __chg = [];
      if (p.name !== name) __chg.push('nama ' + p.name + ' → ' + name);
      if ((p.barcode || '') !== data.barcode) __chg.push('barcode ' + (p.barcode || '-') + ' → ' + (data.barcode || '-'));
      units.forEach(function (u) { var o = p.units.filter(function (x) { return x.name === u.name; })[0];
        if (!o) __chg.push('satuan baru ' + u.name + ' ' + C.fmtRp(u.price));
        else { if (o.price !== u.price) __chg.push('harga ' + u.name + ' ' + C.fmtRp(o.price) + ' → ' + C.fmtRp(u.price));
               if (o.factor !== u.factor) __chg.push('isi ' + u.name + ' ' + C.fmtQty(o.factor) + ' → ' + C.fmtQty(u.factor)); } });
      p.units.forEach(function (o) { if (!units.some(function (u) { return u.name === o.name; })) __chg.push('satuan dihapus ' + o.name); });
      if ((p.stockBase || 0) !== data.stockBase) __chg.push('stok ' + C.fmtQty(p.stockBase || 0) + ' → ' + C.fmtQty(data.stockBase));
      var real = findProduct(p.id) || p; Object.assign(real, data); real.noSellPrice = units.some(function (u) { return !(u.price > 0); });
      audit('Edit barang', name + (__chg.length ? ' · ' + __chg.join(' · ') : ' · tanpa perubahan isi'));
    }
    window.__syncToast = name + ' sudah tersinkron ke cloud.'; var __okSave = save(); closeModal(); renderApp(); if (__okSave) toast(name + ' tersimpan di perangkat dengan ' + units.length + ' satuan — menyinkronkan…');
  };
}
function stockForm(p) {
  openModal('<h3>Tambah stok — ' + esc(p.name) + '</h3><p class="msub">Stok sekarang: <b>' + esc(C.stockText(p)) + '</b>. Barang masuk boleh satuan apa saja, otomatis dikonversi.</p>' +
    '<div class="formgrid"><div><label class="f">Jumlah masuk</label><input class="inp" id="sf-qty" type="number" step="any" value="1"></div>' +
    '<div><label class="f">Satuan</label><select class="inp" id="sf-unit" style="width:100%">' +
    C.sortedUnits(p).map(function (u) { return '<option value="' + u.factor + '">' + esc(u.name) + ' (isi ' + C.fmtQty(u.factor) + ')</option>'; }).join('') + '</select></div></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="sf-cancel">Batal</button><button class="btn" id="sf-save">Tambah stok</button></div>');
  $('#sf-cancel').onclick = closeModal;
  $('#sf-save').onclick = function () {
    var add = (parseFloat($('#sf-qty').value) || 0) * (parseFloat($('#sf-unit').value) || 1);
    var __oldStock = p.stockBase;
    p.stockBase += add;
    audit('Tambah stok', p.name + ' · +' + C.fmtQty(add) + ' · stok ' + C.fmtQty(__oldStock) + ' → ' + C.fmtQty(p.stockBase));
    save(); closeModal(); renderApp();
    toast('Stok ' + p.name + ' sekarang ' + C.stockText(p) + '.');
  };
}
function download(name, text) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
}
function exportProductsCSV() {
  var rows = ['nama,kategori,barcode,satuan,isi,harga_jual,harga_modal,stok_terkecil'];
  state.products.forEach(function (p) { C.sortedUnits(p).forEach(function (u) {
    rows.push([p.name, p.category, p.barcode || '', u.name, u.factor, u.price, u.cost || 0, p.stockBase].map(function (x) { return '"' + String(x).replace(/"/g, '""') + '"'; }).join(','));
  }); });
  audit('Export CSV barang', state.products.length + ' barang'); save(); download('rgc-pos-barang.csv', rows.join('\n')); toast('CSV barang terunduh.');
}
function importProductsCSV() {
  openModal('<h3>Import barang dari CSV</h3><p class="msub">Format sama dengan hasil export: satu baris per satuan, nama barang sama akan digabung. Barang yang namanya sudah ada akan diperbarui.</p>' +
    '<input type="file" id="impfile" accept=".csv,text/csv" class="inp">' +
    '<div class="modal-actions"><button class="btn ghost" id="impcancel">Batal</button></div>');
  $('#impcancel').onclick = closeModal;
  $('#impfile').onchange = function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (text) {
      var lines = text.trim().split(/\r?\n/).slice(1), byName = {}, count = 0;
      lines.forEach(function (line) {
        var cols = line.match(/("([^"]|"")*"|[^,]*)/g).filter(function (_, i) { return i % 2 === 0; })
          .map(function (c) { return c.replace(/^"|"$/g, '').replace(/""/g, '"').trim(); });
        if (cols.length < 6 || !cols[0]) return;
        var p = byName[cols[0]] || (byName[cols[0]] = { name: cols[0], category: cols[1] || 'Umum', barcode: cols[2], stockBase: parseFloat(cols[7]) || 0, minBase: 0, units: [] });
        p.units.push({ name: cols[3], factor: parseFloat(cols[4]) || 1, price: Number(cols[5]) || 0, cost: Number(cols[6]) || 0 });
        count++;
      });
      var __baru = 0, __ubah = 0;
      Object.keys(byName).forEach(function (name) {
        var ex = state.products.filter(function (x) { return x.name === name; })[0];
        if (ex) { Object.assign(ex, byName[name]); __ubah++; } else { byName[name].id = uid('p'); state.products.push(byName[name]); __baru++; }
      });
      audit('Import CSV barang', Object.keys(byName).length + ' barang (' + count + ' baris satuan) · baru ' + __baru + ' · diperbarui ' + __ubah + ' · file ' + f.name);
      save(); closeModal(); renderApp(); toast('Import selesai: ' + Object.keys(byName).length + ' barang (' + count + ' baris satuan).');
    });
  };
}
/* ---------------- pelanggan & hutang ---------------- */
function vPelanggan() {
  $('#main').innerHTML = topbar('Pelanggan', 'Data pelanggan untuk nota & buku hutang.', '<button class="btn" id="btnaddcust">+ Pelanggan baru' + scLabel('pelangganbaru') + '</button>') +
  '<div class="card"><input class="inp" id="custsearch" placeholder="Cari pelanggan — ketik nama, nomor telepon, atau alamat…" autocomplete="off" style="margin-bottom:14px">' +
  '<div id="cust-results"></div></div>';
  function renderCust() {
    var q = ($('#custsearch').value || '').trim().toLowerCase();
    var rows = state.customers.filter(function (c) {
      if (!q) return true;
      return (c.name + ' ' + (c.phone || '') + ' ' + (c.address || '')).toLowerCase().indexOf(q) >= 0;
    });
    $('#cust-results').innerHTML = rows.length ? '<div class="tblwrap"><table class="compact-table"><tr><th>Nama</th><th>Telepon</th><th>Alamat</th>' + (state.store.showPoints ? '<th class="num">Poin loyalitas</th>' : '') + '<th class="num">Sisa hutang</th><th></th></tr>' +
      rows.map(function (c) {
        var sisa = state.debts.filter(function (d) { return d.customer === c.name; }).reduce(function (s, d) { return s + C.debtRemaining(d); }, 0);
        return '<tr><td><b>' + esc(c.name) + '</b>' + (c.isNew ? ' <span class="tag amber">Baru — belum diedit</span>' : '') + '</td><td>' + esc(c.phone || '-') + '</td><td>' + esc(c.address || '-') + '</td>' + (state.store.showPoints ? '<td class="num"><b>' + (c.points || 0) + '</b> poin</td>' : '') + '<td class="num">' + (sisa ? '<b style="color:#92580a">' + C.fmtRp(sisa) + '</b>' : '-') + '</td>' +
        '<td class="row-act"><button class="btn ghost sm rowbtn" data-editcust="' + c.id + '">Edit</button></td></tr>';
      }).join('') + '</table></div><p class="msub">' + rows.length + ' pelanggan' + (q ? ' cocok dengan “' + esc(q) + '”' : '') + '.</p>'
      : '<div class="empty"><b>Pelanggan tidak ditemukan</b>Coba kata kunci atau nomor telepon lain.</div>';
    $$('[data-editcust]').forEach(function (b) { b.onclick = function () { customerForm(state.customers.filter(function (c) { return c.id === b.dataset.editcust; })[0]); }; });
  }
  $('#btnaddcust').onclick = function () { customerForm(null); };
  $('#custsearch').oninput = renderCust;
  renderCust();
  setTimeout(function(){ var i = $('#custsearch'); if (i) i.focus(); }, 60);
}
function customerForm(c) {
  c = c || { name: '', phone: '', address: '' };
  openModal('<h3>' + (c.id ? 'Edit pelanggan' : 'Pelanggan baru') + '</h3><div style="height:8px"></div>' +
    '<div class="formgrid"><div class="full"><label class="f">Nama</label><input class="inp" id="cf-name" value="' + esc(c.name) + '"></div>' +
    '<div><label class="f">Telepon / WhatsApp</label><input class="inp" id="cf-phone" value="' + esc(c.phone || '') + '"></div>' +
    '<div><label class="f">Alamat</label><input class="inp" id="cf-addr" value="' + esc(c.address || '') + '"></div></div>' +
    '<div class="modal-actions">' + (c.id ? '<button class="btn ghost" id="cf-del" style="color:#dc2626;margin-right:auto">Hapus pelanggan</button>' : '') + '<button class="btn ghost" id="cf-cancel">Batal</button><button class="btn" id="cf-save">Simpan</button></div>');
  $('#cf-cancel').onclick = closeModal;
  var cfdel = $('#cf-del'); if (cfdel) cfdel.onclick = function () {
    openModal('<h3>Hapus pelanggan?</h3><p class="msub">' + esc(c.name) + ' akan dihapus dari daftar pelanggan. Transaksi dan hutang lama tetap ada.</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="cf-del-no">Batal</button><button class="btn" id="cf-del-yes" style="background:#dc2626">Ya, hapus</button></div>');
    $('#cf-del-no').onclick = closeModal;
    $('#cf-del-yes').onclick = function () { state.customers = state.customers.filter(function (x) { return x.id !== c.id; }); state.deletedCustIds = (state.deletedCustIds || []).concat([c.id]); audit('Hapus pelanggan', c.name + (c.phone ? ' · ' + c.phone : '') + (c.address ? ' · ' + c.address : '')); save(); closeModal(); renderApp(); toast('Pelanggan ' + c.name + ' dihapus.'); };
  };
  $('#cf-save').onclick = function () {
    var name = $('#cf-name').value.trim(); if (!name) { toast('Nama wajib diisi.'); return; }
    if (c.id) {
      var __chgC = [];
      if (c.name !== name) __chgC.push('nama ' + c.name + ' → ' + name);
      if ((c.phone || '') !== $('#cf-phone').value.trim()) __chgC.push('telepon ' + (c.phone || '-') + ' → ' + ($('#cf-phone').value.trim() || '-'));
      if ((c.address || '') !== $('#cf-addr').value.trim()) __chgC.push('alamat ' + (c.address || '-') + ' → ' + ($('#cf-addr').value.trim() || '-'));
      Object.assign(c, { name: name, phone: $('#cf-phone').value.trim(), address: $('#cf-addr').value.trim(), isNew: false });
      audit('Edit pelanggan', name + (__chgC.length ? ' · ' + __chgC.join(' · ') : ' · tanpa perubahan isi'));
    } else {
      state.customers.push({ id: uid('c'), name: name, phone: $('#cf-phone').value.trim(), address: $('#cf-addr').value.trim() });
      audit('Tambah pelanggan', name + ($('#cf-phone').value.trim() ? ' · ' + $('#cf-phone').value.trim() : '') + ($('#cf-addr').value.trim() ? ' · ' + $('#cf-addr').value.trim() : ''));
    }
    var __okCust = save(); closeModal(); renderApp(); if (__okCust) toast('Pelanggan ' + name + ' tersimpan — menyinkronkan…');
  };
}
function txDebtAmount(tx) {
  if (tx.method === 'Hutang') return tx.total;
  if (tx.split) return tx.split.filter(function (x) { return x.method === 'Hutang'; }).reduce(function (a, x) { return a + x.amount; }, 0);
  return 0;
}
function editTxName(tx, after) {
  openModal('<h3>Edit nama pelanggan</h3><p class="msub">Nota ' + tx.id + ' · ' + C.fmtRp(tx.total) + (txDebtAmount(tx) ? ' · <b>hutang ' + C.fmtRp(txDebtAmount(tx)) + '</b>' : '') + '. Kasih nama siapa?</p>' +
    '<label class="f">Nama pelanggan</label><input class="inp" id="etn-name" list="etn-customers" value="' + esc(tx.customer || 'Umum') + '">' +
    '<datalist id="etn-customers">' + state.customers.map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join('') + '</datalist>' +
    '<div class="modal-actions"><button class="btn ghost" id="etn-cancel">Batal</button><button class="btn" id="etn-save">Simpan nama</button></div>');
  $('#etn-cancel').onclick = closeModal;
  var inp = $('#etn-name'); inp.focus(); inp.select();
  inp.onkeydown = function (e) { if (e.key === 'Enter') $('#etn-save').click(); };
  $('#etn-save').onclick = function () {
    var name = inp.value.trim() || 'Umum';
    if (txDebtAmount(tx) > 0 && !namaHutangSah(name)) { tolakHutangTanpaNama(); return; }
    var __oldName = tx.customer || 'Umum';
    tx.customer = name;
    if (__oldName !== name) audit('Edit nama nota', tx.id + ' · ' + __oldName + ' → ' + name + ' · total ' + C.fmtRp(tx.total));
    state.debts.forEach(function (d) { if (d.note && d.note.indexOf(tx.id) === 0) { d.customer = name; var cust = state.customers.filter(function (c) { return c.name === name; })[0]; d.customerId = cust ? cust.id : ''; } });
    save(); closeModal(); if (after) after(); else renderApp();
    toast('Nama nota ' + tx.id + ' diubah jadi ' + name + '.');
  };
}
function editTx(tx, after) {
  openModal('<h3>Edit transaksi ' + tx.id + '</h3><p class="msub">' + dateText(tx.ts) + ' · kasir ' + esc(tx.cashier) + '. Semua bisa diedit: nama, metode, bayar, jumlah & harga tiap item.</p>' +
    '<div class="formgrid"><div><label class="f">Nama pelanggan</label><input class="inp" id="et-name" list="etn-customers" value="' + esc(tx.customer || 'Umum') + '"><datalist id="etn-customers">' + state.customers.map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join('') + '</datalist></div>' +
    '<div><label class="f">Metode</label><select class="inp" id="et-method" style="width:100%">' + ['Tunai','QRIS','Transfer','Hutang','Split'].map(function (m) { return '<option' + (tx.method === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></div>' +
    '<div><label class="f">Bayar berapa (Rp)</label><input class="inp" id="et-paid" type="number" inputmode="numeric" value="' + (tx.paid || 0) + '"></div></div>' +
    '<label class="f" style="margin-top:12px">Item (jumlah × harga)</label><div id="et-lines">' +
    tx.lines.map(function (l, i) {
      return '<div style="display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid #eef1f7"><span style="flex:1"><b>' + esc(l.name) + '</b><br><small style="color:var(--mut)">' + esc(l.unit) + '</small></span>' +
      '<input class="inp" data-etqty="' + i + '" type="number" step="any" value="' + l.qty + '" style="width:80px;text-align:center">' +
      '<span>×</span><input class="inp" data-etprice="' + i + '" type="number" inputmode="numeric" value="' + l.price + '" style="width:120px;text-align:right">' +
      '<button class="iconbtn" data-etdel="' + i + '" style="width:34px;height:34px">✕</button></div>';
    }).join('') + '</div>' +
    '<label class="f" style="margin-top:14px">Tambah pesanan ke nota ini</label>' +
    '<input class="inp" id="et-search" placeholder="Ketik nama / kategori barang…" autocomplete="off">' +
    '<div id="et-results" style="max-height:180px;overflow-y:auto"></div>' +
    '<div class="totrow grand"><span>Total baru</span><span id="et-total"></span></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="et-cancel">Batal</button><button class="btn" id="et-save">Simpan perubahan</button></div>', true);
  function calc() {
    var tot = 0;
    $$('[data-etqty]').forEach(function (inp) { var i = inp.dataset.etqty; tot += (parseFloat(inp.value) || 0) * (Number(document.querySelector('[data-etprice="' + i + '"]').value) || 0); });
    $('#et-total').textContent = C.fmtRp(tot); return tot;
  }
  calc();
  $$('[data-etqty],[data-etprice]').forEach(function (inp) { inp.oninput = calc; });
  $$('[data-etdel]').forEach(function (b) { b.onclick = function () { b.closest('div').remove(); calc(); }; });
  $('#et-search').oninput = function () {
    var q = this.value.trim().toLowerCase(), box = $('#et-results');
    if (!q) { box.innerHTML = ''; return; }
    var list = state.products.filter(function (x) { return x.name.toLowerCase().indexOf(q) >= 0 || x.category.toLowerCase().indexOf(q) >= 0; }).slice(0, 12);
    box.innerHTML = list.map(function (x) {
      return '<div style="padding:8px 0;border-bottom:1px solid #eef1f7"><b>' + esc(x.name) + '</b> <small style="color:var(--mut)">' + esc(x.category) + '</small><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:5px">' +
      C.sortedUnits(x).map(function (u) { return '<button class="btn ghost sm" data-etadd="' + x.id + '|' + esc(u.name) + '">+ ' + esc(u.name) + ' · ' + C.fmtRp(u.price) + '</button>'; }).join('') + '</div></div>';
    }).join('') || '<div style="padding:10px;color:var(--mut)">Tidak ada barang cocok.</div>';
    $$('[data-etadd]').forEach(function (b) { b.onclick = function () {
      var parts = b.dataset.etadd.split('|');
      var prod = findProduct(parts[0]);
      var u = prod.units.filter(function (x) { return x.name === parts[1]; })[0];
      tx.lines.push({ productId: prod.id, name: prod.name, unit: u.name, factor: u.factor, qty: 1, price: u.price, cost: u.cost || 0 });
      if (prod.trackStock) C.deduct(prod, { factor: u.factor }, 1);
      toast(prod.name + ' · 1 ' + u.name + ' ditambahkan ke nota ' + tx.id + '. Atur jumlah/harga lalu Simpan.');
      editTx(tx, after);
    }; });
  };
  $('#et-cancel').onclick = closeModal;
  var __oldEt = { customer: tx.customer, method: tx.method, paid: tx.paid, total: tx.total,
    lines: tx.lines.map(function (l) { return l.name + ' ' + C.fmtQty(l.qty) + ' ' + l.unit + ' x ' + C.fmtRp(l.price) + ' = ' + C.fmtRp(l.price * l.qty); }).join(', ') };
  $('#et-save').onclick = function () {
    var __totBaru = 0;
    $$('[data-etqty]').forEach(function (inp) { var i = Number(inp.dataset.etqty); var q = parseFloat(inp.value) || 0; if (q > 0) __totBaru += q * (Number(document.querySelector('[data-etprice="' + i + '"]').value) || 0); });
    var __paidBaru = Number($('#et-paid').value) || 0;
    var __hutangBaru = $('#et-method').value === 'Hutang' ? __totBaru : Math.max(0, __totBaru - __paidBaru);
    if (__hutangBaru > 0 && !namaHutangSah($('#et-name').value)) { tolakHutangTanpaNama(); return; }
    var lines = [];
    $$('[data-etqty]').forEach(function (inp) {
      var i = Number(inp.dataset.etqty), old = tx.lines[i];
      var q = parseFloat(inp.value) || 0; if (q <= 0) return;
      lines.push(Object.assign({}, old, { qty: q, price: Number(document.querySelector('[data-etprice="' + i + '"]').value) || 0 }));
    });
    tx.lines = lines;
    tx.subtotal = lines.reduce(function (a, l) { return a + l.qty * l.price; }, 0);
    tx.discount = 0; tx.tax = 0; tx.total = tx.subtotal;
    tx.customer = $('#et-name').value.trim() || 'Umum';
    tx.method = $('#et-method').value;
    tx.paid = Number($('#et-paid').value) || 0;
    var hutang = tx.method === 'Hutang' ? tx.total : Math.max(0, tx.total - tx.paid);
    if (hutang > 0 && tx.paid > 0 && tx.method !== 'Hutang') { tx.method = 'Split'; tx.split = [{ method: 'Tunai', amount: tx.paid }, { method: 'Hutang', amount: hutang }]; }
    else if (hutang === 0) tx.split = null;
    var d = state.debts.filter(function (x) { return x.note && x.note.indexOf(tx.id) === 0; })[0];
    if (hutang > 0) {
      if (d) { d.amount = hutang + d.payments.reduce(function (a, x) { return a + x.amount; }, 0); d.customer = tx.customer; }
      else state.debts.unshift({ id: uid('h'), customerId: '', customer: tx.customer, amount: hutang, note: tx.id, ts: tx.ts, payments: [] });
    } else if (d) { state.debts = state.debts.filter(function (x) { return x !== d; }); }
    audit('Edit transaksi', tx.id + ' · pelanggan ' + __oldEt.customer + ' → ' + tx.customer +
      ' · total ' + C.fmtRp(__oldEt.total) + ' → ' + C.fmtRp(tx.total) +
      ' · bayar ' + __oldEt.method + ' ' + C.fmtRp(__oldEt.paid || 0) + ' → ' + tx.method + ' ' + C.fmtRp(tx.paid || 0) +
      ' · isi lama: ' + __oldEt.lines +
      ' · isi baru: ' + tx.lines.map(function (l) { return l.name + ' ' + C.fmtQty(l.qty) + ' ' + l.unit + ' x ' + C.fmtRp(l.price) + ' = ' + C.fmtRp(l.price * l.qty); }).join(', '));
    save(); closeModal(); if (after) after(); else renderApp();
    toast('Transaksi ' + tx.id + ' diperbarui.');
    showReceipt(tx);
  };
}
function vHutang() {
  var aktif = state.debts.filter(function (d) { return C.debtRemaining(d) > 0; });
  var total = aktif.reduce(function (s, d) { return s + C.debtRemaining(d); }, 0);
  $('#main').innerHTML = topbar('Buku Hutang', 'Total sisa hutang pelanggan: ' + C.fmtRp(total)) +
  '<div class="card"><div class="tblwrap"><table class="compact-table"><tr><th>Pelanggan</th><th>Catatan</th><th>Sejak</th><th class="num">Hutang awal</th><th class="num">Sudah bayar</th><th class="num">Sisa</th><th></th></tr>' +
    (state.debts.length ? state.debts.map(function (d) {
      var sisa = C.debtRemaining(d), paid = d.amount - sisa;
      return '<tr><td><b>' + esc(d.customer) + '</b></td><td>' + esc(d.note || '-') + '</td><td>' + dateText(d.ts) + '</td><td class="num">' + C.fmtRp(d.amount) + '</td><td class="num">' + C.fmtRp(paid) + '</td>' +
      '<td class="num">' + (sisa ? '<b style="color:#92580a">' + C.fmtRp(sisa) + '</b>' : '<span class="tag">Lunas</span>') + '</td>' +
      '<td class="row-act">' + (sisa ? '<button class="btn sm rowbtn" data-paydebt="' + d.id + '">Bayar</button>' : '') + '<button class="btn ghost sm rowbtn" data-editdebt="' + d.id + '">Edit</button>' + '</td></tr>';
    }).join('') : '<tr><td colspan="7" class="empty"><b>Belum ada hutang</b>Penjualan metode Hutang di kasir otomatis masuk sini.</td></tr>') +
  '</table></div></div>';
  $$('[data-editdebt]').forEach(function (b) { b.onclick = function () {
    var d = state.debts.filter(function (x) { return x.id === b.dataset.editdebt; })[0];
    openModal('<h3>Edit nama yang hutang</h3><p class="msub">Nota ' + esc(d.note || '-') + ' · hutang ' + C.fmtRp(d.amount) + '. Pilih pelanggan atau ketik nama baru.</p>' +
      '<label class="f">Nama pelanggan</label><input class="inp" id="ed-name" list="ed-customers" value="' + esc(d.customer) + '">' +
      '<datalist id="ed-customers">' + state.customers.map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join('') + '</datalist>' +
      '<div class="modal-actions"><button class="btn ghost" id="ed-cancel">Batal</button><button class="btn" id="ed-save">Simpan nama</button></div>');
    $('#ed-cancel').onclick = closeModal;
    var inp = $('#ed-name'); inp.focus(); inp.select();
    inp.onkeydown = function (e) { if (e.key === 'Enter') $('#ed-save').click(); };
    $('#ed-save').onclick = function () {
      var name = inp.value.trim() || 'Umum';
      if (C.debtRemaining(d) > 0 && !namaHutangSah(name)) { tolakHutangTanpaNama(); return; }
      var __oldDebtName = d.customer;
      d.customer = name;
      if (__oldDebtName !== name) audit('Edit nama hutang', __oldDebtName + ' → ' + name + ' · sisa ' + C.fmtRp(C.debtRemaining(d)) + (d.note ? ' · nota ' + d.note : ''));
      var cust = state.customers.filter(function (c) { return c.name === name; })[0];
      d.customerId = cust ? cust.id : '';
      state.txs.forEach(function (tx) { if (d.note && d.note.indexOf(tx.id) === 0) tx.customer = name; });
      save(); closeModal(); renderApp();
      toast('Nama yang hutang diubah jadi ' + name + '.');
    };
  }; });
  $$('[data-paydebt]').forEach(function (b) { b.onclick = function () {
    var d = state.debts.filter(function (x) { return x.id === b.dataset.paydebt; })[0], sisa = C.debtRemaining(d);
    openModal('<h3>Bayar hutang — ' + esc(d.customer) + '</h3><p class="msub">Sisa hutang <b>' + C.fmtRp(sisa) + '</b>. Boleh bayar sebagian.</p>' +
      '<label class="f">Jumlah bayar (Rp)</label><input class="inp" id="dp-amount" type="number" inputmode="numeric" value="' + sisa + '">' +
      '<div class="modal-actions"><button class="btn ghost" id="dp-cancel">Batal</button><button class="btn" id="dp-save">Catat pembayaran</button></div>');
    $('#dp-cancel').onclick = closeModal;
    $('#dp-save').onclick = function () {
      var v = Math.min(sisa, Math.max(0, Number($('#dp-amount').value) || 0));
      if (!v) { toast('Jumlah bayar belum diisi.'); return; }
      d.payments.push({ amount: v, ts: Date.now(), by: session.user.name });
      audit('Bayar hutang', d.customer + ' · bayar ' + C.fmtRp(v) + ' · sisa ' + C.fmtRp(sisa) + ' → ' + C.fmtRp(C.debtRemaining(d)) + (d.note ? ' · nota ' + d.note : ''));
      save(); closeModal(); renderApp();
      toast(C.debtRemaining(d) === 0 ? 'Hutang ' + d.customer + ' lunas.' : 'Pembayaran tercatat. Sisa ' + C.fmtRp(C.debtRemaining(d)) + '.');
    };
  }; });
}

/* ---------------- laporan ---------------- */
function vLaporan() {
  if (window.__lapOpenedFor !== (session && session.user.id)) {
    window.__lapOpenedFor = session && session.user.id;
    audit('Buka Laporan', 'melihat laporan penjualan & laba');
    save();
  }
  var days = Number(laporanRange);
  var txs = txInRange(days);
  var omzet = txs.reduce(function (s, t) { return s + t.total; }, 0);
  var __li2 = labaInfo(txs); var laba = __li2.laba;
  var byMethod = {}, byCashier = {}, byProduct = {};
  txs.forEach(function (t) {
    byMethod[t.method] = (byMethod[t.method] || 0) + t.total;
    byCashier[t.cashier] = byCashier[t.cashier] || { n: 0, total: 0 }; byCashier[t.cashier].n++; byCashier[t.cashier].total += t.total;
    t.lines.forEach(function (l) { var k = l.name + '|' + l.unit; byProduct[k] = byProduct[k] || { name: l.name, qty: 0, unit: l.unit, total: 0, laba: 0 };
      byProduct[k].qty += l.qty; byProduct[k].total += l.price * l.qty; if ((l.cost || 0) > 0) byProduct[k].laba += (l.price - l.cost) * l.qty; else byProduct[k].modalKosong = true; });
  });
  function rows(obj, fn) { return Object.keys(obj).sort(function (a, b) { return fn(obj[b]) - fn(obj[a]); }); }
  $('#main').innerHTML = topbar('Laporan', 'Penjualan, laba, per karyawan, dan per produk.',
    '<select class="inp" id="laprange">' + [['1','Hari ini'],['7','7 hari'],['30','1 bulan'],['90','3 bulan'],['date','Pilih tanggal…']].map(function (o) {
      return '<option value="' + o[0] + '"' + (laporanRange === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
    '<input class="inp" type="date" id="lapdate" value="' + laporanDate + '" title="Lihat laporan tanggal tertentu" style="display:' + (laporanRange === 'date' ? 'inline-block' : 'none') + '">' +
    '<button class="btn ghost" id="lapexport">Export transaksi CSV</button><button class="btn" id="lapprint">Cetak / PDF laporan</button>') +
  '<div class="grid kpis">' +
    '<div class="card kpi"><div class="lab">Omzet</div><div class="val">' + C.fmtRp(omzet) + '</div><div class="hint">' + txs.length + ' transaksi</div></div>' +
    '<div class="card kpi"><div class="lab">Laba kotor</div><div class="val">' + C.fmtRp(laba) + '</div><div class="hint">' + (__li2.modalKosong ? labaHint(__li2) : (omzet ? Math.round(laba / omzet * 100) + '% dari omzet' : 'dari harga modal')) + '</div></div>' +
    '<div class="card kpi"><div class="lab">Rata-rata nota</div><div class="val">' + C.fmtRp(txs.length ? omzet / txs.length : 0) + '</div><div class="hint">per transaksi</div></div>' +
    (function () { var pakai = state.products.filter(function (p) { return p.trackStock; }); var nilai = pakai.reduce(function (s, p) { var c0 = C.sortedUnits(p)[0].cost || 0; return s + (p.stockBase > 0 && c0 > 0 ? p.stockBase * c0 : 0); }, 0); var kosong = pakai.filter(function (p) { return !(C.sortedUnits(p)[0].cost > 0); }).length; return '<div class="card kpi"><div class="lab">Nilai stok (modal)</div><div class="val">' + C.fmtRp(nilai) + '</div><div class="hint">hanya barang pakai stok bermodal · ' + pakai.length + ' jenis' + (kosong ? ' · modal belum diisi: ' + kosong + ' barang' : '') + '</div></div>'; })() +
  '</div><div style="height:16px"></div><div class="grid cols2">' +
    '<div class="card"><h3 style="margin:0 0 12px">Cari nota lama — cetak ulang / retur</h3><input class="inp" id="nota-search" placeholder="Nomor nota, nama pelanggan, atau kasir..." style="margin-bottom:12px;width:100%;box-sizing:border-box"><div id="nota-results"></div></div>' +
     '<div class="card"><h3>Penjualan per produk</h3><div class="csub">Qty dalam satuan yang terjual</div><div class="tblwrap"><table class="compact-table noact"><tr><th>Produk</th><th class="num">Qty</th><th class="num">Omzet</th><th class="num">Laba</th></tr>' +
      rows(byProduct, function (x) { return x.total; }).map(function (n) { var x = byProduct[n];
        return '<tr><td><b>' + esc(x.name) + '</b>' + (x.modalKosong ? ' <span class="tag amber">modal belum diisi</span>' : '') + '</td><td class="num">' + qtyUnitText(x.qty, x.unit) + '</td><td class="num">' + C.fmtRp(x.total) + '</td><td class="num">' + (x.modalKosong && !x.laba ? '-' : C.fmtRp(x.laba)) + '</td></tr>'; }).join('') +
    '</table></div></div>' +
    '<div><div class="card"><h3>Per karyawan</h3><div class="csub">Siapa menjual berapa</div><table><tr><th>Karyawan</th><th class="num">Nota</th><th class="num">Omzet</th></tr>' +
      rows(byCashier, function (x) { return x.total; }).map(function (n) { var x = byCashier[n];
        return '<tr><td><b>' + esc(n) + '</b></td><td class="num">' + x.n + '</td><td class="num">' + C.fmtRp(x.total) + '</td></tr>'; }).join('') +
    '</table></div><div style="height:16px"></div>' +
    '<div class="card"><h3>Per metode bayar</h3><div class="csub">Tunai, QRIS, transfer, hutang</div><table>' +
      rows(byMethod, function (x) { return x; }).map(function (n) {
        return '<tr><td><span class="tag grey">' + n + '</span></td><td class="num"><b>' + C.fmtRp(byMethod[n]) + '</b></td></tr>'; }).join('') +
    '</table></div></div></div>';
  var __laprange = $('#laprange'); if (__laprange) __laprange.onchange = function () { laporanRange = this.value;
    if (laporanRange === 'date' && !laporanDate) laporanDate = todayKey(); /* tanggal lokal, bukan UTC */
    vLaporan(); };
  var __ld = $('#lapdate'); if (__ld) __ld.onchange = function () { laporanDate = this.value; laporanRange = 'date'; vLaporan(); };
  if (session.user.role !== 'Admin') {
    var kpis = document.querySelector('.kpis'); if (kpis) kpis.remove();
    document.querySelectorAll('.cols2 > div').forEach(function (d) { if (!d.querySelector('#nota-search')) d.remove(); });
    var ex = $('#lapexport'); if (ex) ex.remove();
    var pr = $('#lapprint'); if (pr) pr.remove();
    var sub = document.querySelector('.topbar .sub, .page-sub'); if (sub) sub.textContent = 'Histori transaksi saja. Laporan omzet/laba khusus Admin.';
  }
  var notaInp = $('#nota-search');
  function renderNota(){
    var q = notaInp.value.trim().toLowerCase();
    var rows = txs.filter(function(t){ return !q || t.id.toLowerCase().includes(q) || (t.customer||'').toLowerCase().includes(q) || (t.cashier||'').toLowerCase().includes(q); }).slice(0,15);
    $('#nota-results').innerHTML = rows.length ? '<div class="tblwrap"><table class="compact-table"><tr><th>Nota</th><th>Waktu</th><th>Kasir</th><th>Pelanggan</th><th>Metode</th><th class="num">Total</th></tr>' +
      rows.map(function(t){ var hd = txDebtAmount(t); return '<tr><td data-tx="' + t.id + '" style="cursor:pointer"><b>' + t.id + '</b></td><td>' + dateText(t.ts) + '</td><td>' + esc(t.cashier) + '</td><td>' + esc(t.customer||'Umum') + (hd ? ' <span class="tag" style="background:#fef3c7;color:#92580a">HUTANG ' + C.fmtRp(hd) + '</span>' : '') + (t.printed === false ? ' <span class="tag" style="background:#fee2e2;color:#991b1b">BELUM DICETAK</span>' : '') + '</td><td>' + t.method + '</td><td class="num"><b>' + C.fmtRp(t.total) + '</b></td><td class="row-act-wrap"><button class="btn ghost sm rowbtn" data-edittx="' + t.id + '">Edit</button> <button class="btn ghost sm rowbtn" data-watx="' + t.id + '">WA</button> <button class="btn ghost sm rowbtn" data-pdftx="' + t.id + '">PDF</button> <button class="btn ghost sm rowbtn" data-copytx="' + t.id + '">Copy</button>' + (t.printed === false ? ' <button class="btn sm rowbtn" data-printtx="' + t.id + '">Cetak</button>' : '') + '</td></tr>'; }).join('') + '</table></div><p class="msub">Nota sesuai rentang tanggal laporan di atas. Klik nota untuk lihat struk, cetak ulang, kirim WhatsApp/PDF, atau retur.</p>' : '<div class="empty"><b>Nota tidak ditemukan</b>Coba nomor nota atau nama lain.</div>';
    $$('#nota-results [data-tx]').forEach(function(r){ r.onclick=function(){ showReceipt(state.txs.filter(function(t){return t.id===r.dataset.tx;})[0]); }; });
    $$('#nota-results [data-watx]').forEach(function(b){ b.onclick=function(){ audit('Kirim struk WhatsApp', b.dataset.watx); save(); var tx = state.txs.filter(function(t){return t.id===b.dataset.watx;})[0]; var cust = state.customers.filter(function(c){ return c.name === tx.customer; })[0]; var phone = cust && cust.phone ? cust.phone.replace(/[^0-9]/g,'').replace(/^0/,'62') : ''; window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(receiptText(tx)), '_blank'); }; });
    $$('#nota-results [data-pdftx]').forEach(function(b){ b.onclick=function(){ audit('Unduh PDF struk', b.dataset.pdftx); save(); var tx = state.txs.filter(function(t){return t.id===b.dataset.pdftx;})[0]; downloadReceiptPdf(receiptText(tx), tx.id); }; });
    $$('#nota-results [data-copytx]').forEach(function(b){ b.onclick=function(){ audit('Salin teks struk', b.dataset.copytx); save(); var tx = state.txs.filter(function(t){return t.id===b.dataset.copytx;})[0]; var txt = receiptText(tx); if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function(){ toast('Teks struk ' + tx.id + ' tersalin.'); }); else { var ta=document.createElement('textarea'); ta.value=txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Teks struk ' + tx.id + ' tersalin.'); } }; });
    $$('#nota-results [data-printtx]').forEach(function(b){ b.onclick=function(){ var tx = state.txs.filter(function(t){return t.id===b.dataset.printtx;})[0]; autoPrintReceipt(tx); renderNota(); }; });
    $$('#nota-results [data-edittx]').forEach(function(b){ b.onclick=function(){
      var tx = state.txs.filter(function(t){return t.id===b.dataset.edittx;})[0];
      editingTxId = tx.id;
      cart = JSON.parse(JSON.stringify(tx.lines));
      cartMeta = { customer: tx.customer === 'Umum' ? '' : (tx.customer || ''), discount: 0, discountPct: 0, method: 'Tunai', paid: '' };
      view = 'kasir'; renderApp();
      toast('Mengedit nota ' + tx.id + ' — item sebelumnya sudah di keranjang, tambah seperti transaksi biasa lalu Bayar untuk simpan.');
    }; });
  }
  if (notaInp) { notaInp.oninput = renderNota; renderNota(); }
  var __lapprint = $('#lapprint'); if (__lapprint) __lapprint.onclick = function () {
    var rangeLabel = laporanRange === 'date' ? ('Tanggal ' + laporanDate) : { '1': 'Hari ini', '7': '7 hari terakhir', '30': '1 bulan terakhir', '90': '3 bulan terakhir' }[laporanRange];
    function tbl(head, body) { return '<table style="width:100%;border-collapse:collapse;margin:8px 0 18px"><tr>' + head.map(function(h){ return '<th style="text-align:left;border-bottom:2px solid #16203a;padding:6px 8px">' + h + '</th>'; }).join('') + '</tr>' + body + '</table>'; }
    function tr(cells) { return '<tr>' + cells.map(function(c,i){ return '<td style="border-bottom:1px solid #e5e9f2;padding:6px 8px' + (i ? ';text-align:right' : '') + '">' + c + '</td>'; }).join('') + '</tr>'; }
    $('#printarea').innerHTML = '<div style="font-family:Inter,system-ui,sans-serif;color:#16203a;padding:8px">' +
      '<h2 style="margin:0">' + esc(state.store.name) + ' — Laporan Penjualan</h2>' +
      '<p style="color:#64748f;margin:4px 0 14px">' + esc(state.store.address || '') + ' · ' + rangeLabel + ' · dicetak ' + dateText(Date.now()) + ' oleh ' + esc(session.user.name) + '</p>' +
      '<p style="font-size:16px"><b>Omzet ' + C.fmtRp(omzet) + '</b> · Laba kotor <b>' + C.fmtRp(laba) + '</b> · ' + txs.length + ' transaksi · rata-rata nota ' + C.fmtRp(txs.length ? omzet / txs.length : 0) + '</p>' +
      '<h3>Penjualan per produk</h3>' + tbl(['Produk','Qty','Omzet','Laba'], rows(byProduct, function(x){ return x.total; }).map(function(n){ var x = byProduct[n];
        return tr([esc(x.name), C.fmtQty(x.qty) + ' ' + esc(x.unit), C.fmtRp(x.total), C.fmtRp(x.laba)]); }).join('')) +
      '<h3>Per karyawan</h3>' + tbl(['Karyawan','Nota','Omzet'], rows(byCashier, function(x){ return x.total; }).map(function(n){ var x = byCashier[n];
        return tr([esc(n), x.n, C.fmtRp(x.total)]); }).join('')) +
      '<h3>Per metode bayar</h3>' + tbl(['Metode','Total'], rows(byMethod, function(x){ return x; }).map(function(n){
        return tr([n, C.fmtRp(byMethod[n])]); }).join('')) +
      '<p style="color:#64748f;font-size:12px">RGC POS beta 2.1.1 · RG Studio · creator @ryanreynaldy</p></div>';
    audit('Cetak laporan', rangeLabel + ' · omzet ' + C.fmtRp(omzet) + ' · ' + txs.length + ' transaksi'); save();
    window.print();
  };
  var __lapexport = $('#lapexport'); if (__lapexport) __lapexport.onclick = function () {
    var rowsCsv = ['nota,waktu,kasir,pelanggan,metode,subtotal,diskon,total,bayar'];
    txs.forEach(function (t) { rowsCsv.push([t.id, new Date(t.ts).toISOString(), t.cashier, t.customer || 'Umum', t.method, t.subtotal, t.discount, t.total, t.paid]
      .map(function (x) { return '"' + String(x).replace(/"/g, '""') + '"'; }).join(',')); });
    audit('Export CSV transaksi', txs.length + ' transaksi · rentang ' + laporanRange); save(); download('rgc-pos-transaksi.csv', rowsCsv.join('\n')); toast('CSV transaksi terunduh.');
  };
}
/* ---------------- karyawan & role ---------------- */
function vKaryawan() {
  var perms = [['Dashboard & kasir','dashboard'],['Master barang & harga','barang'],['Diskon besar (>Rp10.000)','diskonBesar'],['Laporan & laba','laporan'],['Buku hutang & pelanggan','hutang'],['Kelola karyawan & password','karyawan'],['Pengaturan toko & printer','pengaturan']];
  function permVal(role, key) { var rp = (state.rolePerms || {})[role]; if (rp && rp[key] != null) return !!rp[key]; var d = { dashboard:1, hutang:1 }; if (role === 'Admin') return true; if (role === 'Manager') return key !== 'karyawan'; return !!d[key]; }
  $('#main').innerHTML = topbar('Karyawan & Role', 'Username/password per karyawan, hak akses per role, shift tercatat.', '<button class="btn" id="btnadduser">+ Karyawan baru' + scLabel('karyawanbaru') + '</button>') +
  '<div class="card"><div class="tblwrap"><table class="compact-table"><tr><th>Karyawan</th><th>Role</th><th>Shift terakhir</th><th class="num">Penjualan 7 hari</th><th></th></tr>' +
    state.users.map(function (u) {
      var sh = state.shifts.filter(function (s) { return s.userId === u.id; })[0];
      var sales = state.txs.filter(function (t) { return t.ts >= Date.now() - 7 * 86400000 && cleanName(t.cashier) === cleanName(u.name); }).reduce(function (s, t) { return s + t.total; }, 0);
      return '<tr><td><span class="avatar" style="background:' + u.color + ';width:36px;height:36px;display:inline-grid;vertical-align:middle;margin-right:10px">' + initials(u.name) + '</span><b>' + esc(cleanName(u.name)) + '</b></td>' +
      '<td><span class="tag ' + (u.role === 'Admin' ? 'blue' : u.role === 'Manager' ? '' : 'amber') + '">' + u.role + '</span></td>' +
      '<td>' + (sh ? (sh.closedAt ? 'Tutup ' + dateText(sh.closedAt) : '<b style="color:var(--acc2)">Aktif sejak ' + dateText(sh.openedAt) + '</b>') : '-') + '</td>' +
      '<td class="num"><b>' + C.fmtRp(sales) + '</b></td>' +
      '<td class="row-act"><button class="btn ghost sm rowbtn" data-edituser="' + u.id + '">Edit / password</button></td></tr>';
    }).join('') + '</table></div></div><div style="height:16px"></div>' +
  '<div class="card"><h3>Hak akses per role</h3><div class="csub">Kasir fokus jualan — harga, master, dan laporan laba terkunci untuk Manager/Admin</div>' +
  '<div class="tblwrap"><table class="perm-table"><tr><th>Kemampuan</th><th>Admin</th><th>Manager</th><th>Kasir</th></tr>' +
    perms.map(function (r) { return '<tr><td>' + r[0] + '</td>' + ['Admin','Manager','Kasir'].map(function (role) { var v = permVal(role, r[1]); return '<td><select class="inp" data-roleperm="' + role + ':' + r[1] + '" style="width:100%;max-width:130px;padding:7px 10px;box-sizing:border-box"><option value="1"' + (v ? ' selected' : '') + '>Boleh</option><option value="0"' + (!v ? ' selected' : '') + '>Terkunci</option></select></td>'; }).join('') + '</tr>'; }).join('') +
  '</table></div></div>';
  $('#btnadduser').onclick = function () { userForm(null); };
  $$('[data-edituser]').forEach(function (b) { b.onclick = function () { userForm(state.users.filter(function (u) { return u.id === b.dataset.edituser; })[0]); }; }); $$('[data-roleperm]').forEach(function (sel) { sel.onchange = function () { var parts = sel.dataset.roleperm.split(':'); if (!confirm('Ubah hak akses ' + parts[0] + ' menjadi ' + (sel.value === '1' ? 'Boleh' : 'Terkunci') + '?')) { sel.value = sel.value === '1' ? '0' : '1'; return; } state.rolePerms = state.rolePerms || {}; state.rolePerms[parts[0]] = state.rolePerms[parts[0]] || {}; state.rolePerms[parts[0]][parts[1]] = sel.value === '1'; state.rolePermsUpdatedAt = Date.now(); audit('Ubah hak akses', parts[0] + ' · ' + parts[1] + ' → ' + (sel.value === '1' ? 'Boleh' : 'Terkunci')); save(); toast('Hak akses ' + parts[0] + ' diperbarui.'); }; });
}
function userForm(u) {
  var isNew = !u; u = u || { name: '', role: 'Kasir', username: '', password: '', color: '#64748f' };
  openModal('<h3>' + (isNew ? 'Karyawan baru' : 'Edit ' + esc(u.name)) + '</h3><div style="height:8px"></div>' +
    '<div class="formgrid"><div class="full"><label class="f">Nama</label><input class="inp" id="uf-name" value="' + esc(u.name) + '"></div>' +
    '<div><label class="f">Role</label><select class="inp" id="uf-role" style="width:100%">' + ['Admin','Manager','Kasir'].map(function (r) {
      return '<option' + (u.role === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></div>' +
    '<div><label class="f">Username</label><input class="inp" id="uf-username" value="' + esc(u.username || '') + '"></div>' +
    '<div class="full"><label class="f">Password</label><input class="inp" id="uf-password" value="' + esc(u.password || '') + '"></div></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="uf-cancel">Batal</button><button class="btn" id="uf-save">Simpan</button></div>');
  $('#uf-cancel').onclick = closeModal;
  $('#uf-save').onclick = function () {
    var name = $('#uf-name').value.trim(), username = $('#uf-username').value.trim().toLowerCase(), password = $('#uf-password').value;
    if (!name || !username || !password) { toast('Nama, username, dan password wajib diisi.'); return; }
    if (state.users.some(function(x){ return x !== u && (x.username || '').toLowerCase() === username; })) { toast('Username sudah dipakai karyawan lain.'); return; }
    if (isNew) {
      state.users.push({ id: uid('u'), name: name, role: $('#uf-role').value, username: username, password: password, color: ['#2563eb','#0e9f6e','#f59e0b','#9333ea'][state.users.length % 4] });
      audit('Tambah karyawan', name + ' · role ' + $('#uf-role').value + ' · username ' + username);
    } else {
      var __chgU = [];
      if (u.name !== name) __chgU.push('nama ' + u.name + ' → ' + name);
      if (u.role !== $('#uf-role').value) __chgU.push('role ' + u.role + ' → ' + $('#uf-role').value);
      if ((u.username || '') !== username) __chgU.push('username ' + (u.username || '-') + ' → ' + username);
      if (u.password !== password) __chgU.push('password diganti');
      Object.assign(u, { name: name, role: $('#uf-role').value, username: username, password: password });
      audit('Edit karyawan', name + (__chgU.length ? ' · ' + __chgU.join(' · ') : ' · tanpa perubahan isi'));
    }
    save(); closeModal(); renderApp(); toast('Karyawan ' + name + ' tersimpan.');
  };
}
var riwayatTab = 'semua';
function vRiwayat(){
  function detailHtml(d) {
    return String(d || '').split(' \u00b7 ').map(function (part) {
      var i = part.indexOf(' \u2192 ');
      if (i > 0) return esc(part.slice(0, i)) + ' \u2192 <b>' + esc(part.slice(i + 3)) + '</b>';
      return esc(part);
    }).join('<br>');
  }
  var all = (state.auditLog || []).slice(0, 500);
  var tabs = [['semua','Semua'],['transaksi','Transaksi & Struk'],['barang','Barang'],['pelanggan','Pelanggan & Hutang'],['pembukuan','Pembukuan & Kas'],['lainnya','Lainnya']];
  function catOf(x){ var c = auditCat(x.action); return c === 'pembukuan' ? c : (x.cat || c); }
  var counts = { semua: all.length, transaksi: 0, barang: 0, pelanggan: 0, pembukuan: 0, lainnya: 0 };
  all.forEach(function(x){ counts[catOf(x)] = (counts[catOf(x)] || 0) + 1; });
  if (riwayatTab !== 'semua' && !counts[riwayatTab]) riwayatTab = 'semua';
  var shown = riwayatTab === 'semua' ? all : all.filter(function(x){ return catOf(x) === riwayatTab; });
  var tabHtml = '<div class="rwtabs" role="tablist">' + tabs.filter(function(t){ return t[0] === 'semua' || counts[t[0]] > 0; }).map(function(t){
    return '<button class="rwtab' + (riwayatTab === t[0] ? ' on' : '') + '" data-rwtab="' + t[0] + '" role="tab" aria-selected="' + (riwayatTab === t[0]) + '">' + t[1] + ' <span class="rwcount">' + counts[t[0]] + '</span></button>';
  }).join('') + '</div>';
  $('#main').innerHTML = topbar('Riwayat Update','Siapa mengubah apa, yang diubah apa saja \u2014 lama \u2192 baru, semua terlihat.','') + tabHtml +
    '<div class="card">' + (shown.length
      ? shown.map(function (x) {
          return '<div style="padding:11px 0;border-bottom:1px solid var(--line);display:flex;gap:12px;align-items:flex-start">' +
            '<div style="flex:1;min-width:0"><b>' + esc(x.action) + '</b>' +
            '<div style="line-height:1.65;margin-top:3px">' + detailHtml(x.detail) + '</div>' +
            '<span style="color:var(--mut);font-size:13px">' + dateText(x.ts) + ' \u00b7 oleh ' + esc(cleanBy(x.by)) + '</span></div>' +
            '<button class="btn ghost sm" data-riwayat-detail="' + esc(x.id || '') + '" style="flex:none">Lihat detail</button></div>';
        }).join('')
      : 'Belum ada riwayat di tab ini.') + '</div>';
  $$('[data-rwtab]').forEach(function(b){ b.onclick = function(){ riwayatTab = b.dataset.rwtab; vRiwayat(); }; });
  $$('[data-riwayat-detail]').forEach(function (b) {
    b.onclick = function () {
      var x = all.filter(function(y){ return String(y.id || '') === b.dataset.riwayatDetail; })[0];
      if (!x) return;
      openModal('<h3>' + esc(x.action) + '</h3>' +
        '<p class="msub">' + dateText(x.ts) + ' \u00b7 oleh ' + esc(cleanBy(x.by)) + '</p>' +
        '<div style="line-height:1.8;font-size:15px">' + detailHtml(x.detail) + '</div>' +
        '<div class="modal-actions"><button class="btn" id="rw-close">Tutup</button></div>');
      $('#rw-close').onclick = closeModal;
    };
  });
}
/* ---------------- pembukuan nota + kas (Admin saja) ----------------
   Ryan 29 Des 2026: Pembukuan hanya Admin yang bisa masuk/lihat.
   Manager/Kasir menu tidak tampil dan akses langsung ditolak.
   Harga modal + foto nota di dalamnya ikut terkunci Admin.
   AI baca nota tersambung bawaan; tidak ada API key penyedia
   yang ditanam di aplikasi.
   Foto nota: dikompresi lalu disimpan di IndexedDB perangkat ini saja,
   tidak ditanam ke state Firestore (batas 900.000) dan tidak tampil
   di perangkat lain. */
/* AI baca nota tersambung bawaan semua sistem (web/EXE/APK) beta 2.1.1.
   Kunci di bawah kunci APLIKASI khusus RGC POS (bisa dicabut + dibatasi),
   BUKAN API key penyedia. Admin bisa memutus/menyambungkan per perangkat
   di Pengaturan. Hasil baca hanya mengisi form, tidak auto-save. */
var PORTAL_DEFAULT_URL = 'https://portal-ai-rg.ryanrg.workers.dev/v1/nota';
var PORTAL_APP_KEY = 'rgapp_4403ec69e728e33db6681d7bb8fc605e1f0999f651efc7e2';
function portalCfg() {
  try {
    if (localStorage.getItem('rgc-portal-off') === '1') return { url: '', key: '', off: true };
    return { url: (localStorage.getItem('rgc-portal-url') || PORTAL_DEFAULT_URL).trim(),
             key: (localStorage.getItem('rgc-portal-key') || PORTAL_APP_KEY).trim(), off: false };
  } catch (e) { return { url: PORTAL_DEFAULT_URL, key: PORTAL_APP_KEY, off: false }; }
}
function portalReady() { var c = portalCfg(); return !!(c.url && c.key); }
function portalStatusText() {
  return portalReady() ? 'AI TERSAMBUNG — foto nota dibaca otomatis, hasil tetap dicek Admin dulu sebelum disimpan.'
    : 'AI belum tersambung — input manual + foto nota tetap bisa. Sambungkan lagi di Pengaturan → Pembukuan & AI (Admin).';
}
function cleanAiText(x) {
  return String(x || '').replace(/portal ai rg|portal|ocr\.space|cloudflare|gemma|groq|openrouter|nemotron|qwen/gi, 'AI');
}
function notaPhotoDb() {
  return new Promise(function (resolve, reject) {
    if (!window.indexedDB) { reject(new Error('IndexedDB tidak tersedia')); return; }
    var req = indexedDB.open('rgc-nota-photos', 1);
    req.onupgradeneeded = function () { req.result.createObjectStore('photos'); };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
}
function notaPhotoPut(id, dataUrl) {
  return notaPhotoDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').put(dataUrl, id);
      tx.oncomplete = function () { db.close(); resolve(true); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  });
}
function notaPhotoGet(id) {
  if (!id) return Promise.resolve('');
  return notaPhotoDb().then(function (db) {
    return new Promise(function (resolve) {
      var tx = db.transaction('photos', 'readonly');
      var rq = tx.objectStore('photos').get(id);
      rq.onsuccess = function () { db.close(); resolve(rq.result || ''); };
      rq.onerror = function () { db.close(); resolve(''); };
    });
  }).catch(function () { return ''; });
}
function notaPhotoDelete(id) {
  if (!id) return Promise.resolve(false);
  return notaPhotoDb().then(function (db) {
    return new Promise(function (resolve) {
      var tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').delete(id);
      tx.oncomplete = function () { db.close(); resolve(true); };
      tx.onerror = function () { db.close(); resolve(false); };
    });
  }).catch(function () { return false; });
}
/* Kompresi foto nota: sisi terpanjang maks 1280px, JPEG 0.72.
   Target di bawah ~350KB supaya IndexedDB perangkat tidak cepat penuh. */
function compressNotaPhoto(file) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      try {
        var scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        var dataUrl = cv.toDataURL('image/jpeg', 0.72);
        URL.revokeObjectURL(url);
        resolve({ dataUrl: dataUrl, size: Math.round(dataUrl.length * 0.75), width: w, height: h, name: file.name || 'foto-nota.jpg' });
      } catch (e) { URL.revokeObjectURL(url); reject(e); }
    };
    img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Foto tidak bisa dibaca')); };
    img.src = url;
  });
}
function normName(x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function exactProductByName(name) {
  var q = normName(name); if (!q) return null;
  return state.products.filter(function (p) { return normName(p.name) === q; })[0] || null;
}
function matchProductByName(name) {
  var q = normName(name); if (!q) return null;
  var exact = state.products.filter(function (p) { return normName(p.name) === q; })[0];
  if (exact) return exact;
  var qt = q.split(' ');
  var best = null, bestScore = 0;
  state.products.forEach(function (p) {
    var pn = normName(p.name), pt = pn.split(' ');
    var hit = qt.filter(function (t) { return pt.indexOf(t) >= 0; }).length;
    var score = hit / Math.max(qt.length, pt.length);
    if (pn.indexOf(q) >= 0 || q.indexOf(pn) >= 0) score = Math.max(score, 0.85);
    if (score > bestScore) { bestScore = score; best = p; }
  });
  return bestScore >= 0.6 ? best : null;
}
function parseRpText(x) {
  var v = String(x || '').replace(/rp/gi, '').replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, '');
  return Math.round(parseFloat(v) || 0);
}
/* Parser lokal untuk teks mentah hasil baca AI: baris yang memuat
   qty + harga + total dikenali; sisanya dibiarkan untuk dicek manusia. */
function parseNotaText(text) {
  var lines = [], total = 0, supplier = '', date = '';
  String(text || '').split(/\n+/).forEach(function (raw, idx) {
    var line = raw.trim(); if (!line) return;
    var dm = line.match(/(\d{4})-(\d{2})-(\d{2})/) || line.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dm && !date) date = dm[1].length === 4 ? dm[0] : dm[3] + '-' + String(dm[2]).padStart(2, '0') + '-' + String(dm[1]).padStart(2, '0');
    if (/total/i.test(line)) { var nums = line.match(/[\d.]{4,}/g); if (nums) total = parseRpText(nums[nums.length - 1]); return; }
    var m = line.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)?\s*[x@]\s*([\d.]+)\s+([\d.]+)$/) ||
            line.match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)?\s+(.+?)\s+([\d.]+)\s+([\d.]+)$/);
    if (m) {
      if (/^\d/.test(line)) lines.push({ name: m[3].trim(), qty: parseFloat(String(m[1]).replace(',', '.')) || 1, unit: m[2] || 'piece', cost: parseRpText(m[4]), total: parseRpText(m[5]) });
      else lines.push({ name: m[1].trim(), qty: parseFloat(String(m[2]).replace(',', '.')) || 1, unit: m[3] || 'piece', cost: parseRpText(m[4]), total: parseRpText(m[5]) });
      return;
    }
    if (idx < 2 && !supplier && !/\d{4,}/.test(line)) supplier = line;
  });
  if (!total) total = lines.reduce(function (s, l) { return s + (l.total || l.qty * l.cost); }, 0);
  return { supplier: supplier, date: date, total: total, lines: lines };
}
function rangeStart(range) {
  if (range === 'all') return 0;
  var d = new Date(); d.setHours(0, 0, 0, 0);
  return d.getTime() - (Number(range) - 1) * 86400000;
}
function rangeSelect(id, val) {
  return '<select class="inp" id="' + id + '" style="width:auto">' +
    [['7', '7 hari'], ['30', '30 hari'], ['90', '90 hari'], ['all', 'Semua']].map(function (o) {
      return '<option value="' + o[0] + '"' + (String(val) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('') + '</select>';
}
function denyPembukuan() {
  toast(session && session.user.role === 'Admin' ? 'Fitur ini sedang OFF di Pengaturan → Fitur On/Off. Data lama tetap tersimpan.' : 'Pembukuan hanya untuk Admin. Harga modal dan foto nota terkunci di dalamnya.');
  view = 'kasir'; renderApp();
}
function vPembukuan() {
  if (!can('pembukuan')) { denyPembukuan(); return; }
  if (pembukuanTab === 'kas' && !feat('kas')) pembukuanTab = 'nota';
  if (pembukuanTab === 'nota' && !feat('nota')) pembukuanTab = 'kas';
  var tabs = '<div class="rwtabs" role="tablist">' +
    [['nota', 'Nota Pembelian'], ['kas', 'Kas Masuk/Keluar']].filter(function (t) { return feat(t[0]); }).map(function (t) {
      return '<button class="rwtab' + (pembukuanTab === t[0] ? ' on' : '') + '" data-booktab="' + t[0] + '" role="tab" aria-selected="' + (pembukuanTab === t[0]) + '">' + t[1] + '</button>';
    }).join('') + '</div>';
  if (pembukuanTab === 'kas') { vKasContent(tabs); return; }
  var from = rangeStart(pembukuanRange);
  var list = (state.purchases || []).filter(function (x) { return x.ts >= from; }).slice().sort(function (a, b) { return b.ts - a.ts; });
  var totalBelanja = list.reduce(function (s, x) { return s + (x.total || 0); }, 0);
  var perluCek = list.filter(function (x) { return x.status === 'perlu-cek'; }).length;
  $('#main').innerHTML = topbar('Pembukuan', 'Nota pembelian dari sales/luar — dicek dulu sebelum disimpan. Khusus Admin.',
      '<button class="btn" id="btnaddpurchase">+ Nota pembelian</button>') + tabs +
    '<div class="grid kpis">' +
      '<div class="card kpi"><div class="lab">Belanja periode ini</div><div class="val">' + C.fmtRp(totalBelanja) + '</div><div class="hint">' + list.length + ' nota tersimpan</div></div>' +
      '<div class="card kpi"><div class="lab">Perlu cek</div><div class="val">' + perluCek + ' nota</div><div class="hint">total baris tidak sama total nota</div></div>' +
      '<div class="card kpi"><div class="lab">Baca nota otomatis</div><div class="val" style="font-size:19px">' + (portalReady() ? 'AI TERSAMBUNG' : 'AI belum tersambung') + '</div><div class="hint">' + esc(portalStatusText()) + '</div></div>' +
    '</div><div style="height:14px"></div>' +
    '<div class="card"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px">' + rangeSelect('book-range', pembukuanRange) +
      '<input class="inp" id="book-search" placeholder="Cari supplier / barang / nomor nota…" style="flex:1;min-width:200px"></div>' +
      '<div id="book-list"></div></div>';
  $$('[data-booktab]').forEach(function (b) { b.onclick = function () { pembukuanTab = b.dataset.booktab; vPembukuan(); }; });
  $('#btnaddpurchase').onclick = function () { purchaseForm(null, null); };
  $('#book-range').onchange = function () { pembukuanRange = this.value; vPembukuan(); };
  function renderList() {
    var q = ($('#book-search').value || '').trim().toLowerCase();
    var shown = list.filter(function (x) {
      return !q || (x.supplier + ' ' + (x.noteNo || '') + ' ' + x.lines.map(function (l) { return l.name; }).join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    $('#book-list').innerHTML = shown.length ? shown.map(function (x) {
      return '<div class="bookrow"><div style="flex:1;min-width:220px"><b>' + esc(x.supplier || '-') + '</b>' +
        (x.status === 'perlu-cek' ? ' <span class="tag amber">Perlu cek total</span>' : ' <span class="tag">Tersimpan</span>') +
        (x.photoId ? ' <span class="tag blue">Ada foto nota</span>' : '') +
        '<div style="color:var(--mut);font-size:13px;line-height:1.55;margin-top:3px">' + dateText(x.ts) + (x.noteNo ? ' · Nota ' + esc(x.noteNo) : '') + ' · ' + esc(x.payment || 'Tunai') + ' · ' + x.lines.length + ' baris<br>' +
        esc(x.lines.slice(0, 3).map(function (l) { return l.name + ' ' + C.fmtQty(l.qty) + ' ' + l.unit; }).join(', ')) + (x.lines.length > 3 ? ', …' : '') + '</div></div>' +
        '<b style="white-space:nowrap">' + C.fmtRp(x.total) + '</b>' +
        '<div class="row-actions"><button class="btn ghost sm rowbtn" data-bookview="' + x.id + '">Lihat</button>' +
        '<button class="btn ghost sm rowbtn" data-bookedit="' + x.id + '">Edit</button>' +
        '<button class="btn ghost sm rowbtn" data-bookdel="' + x.id + '">Hapus</button></div></div>';
    }).join('') : '<div class="empty"><b>Belum ada nota pembelian</b>Foto nota dari sales, cek hasil bacanya, lalu simpan. Tanpa AI pun bisa input manual.</div>';
    $$('[data-bookview]').forEach(function (b) { b.onclick = function () { viewPurchase(findPurchase(b.dataset.bookview)); }; });
    $$('[data-bookedit]').forEach(function (b) { b.onclick = function () { purchaseForm(findPurchase(b.dataset.bookedit), null); }; });
    $$('[data-bookdel]').forEach(function (b) { b.onclick = function () { deletePurchase(findPurchase(b.dataset.bookdel)); }; });
  }
  $('#book-search').oninput = renderList;
  renderList();
}
function findPurchase(id) { return (state.purchases || []).filter(function (x) { return x.id === id; })[0]; }
function purchaseLineHtml(l, i) {
  l = l || { name: '', qty: 1, unit: 'piece', cost: 0 };
  return '<div class="bookline" data-bookline="' + i + '">' +
    '<div style="flex:2;min-width:170px;position:relative"><label class="f">Barang — ketik seperti Kasir</label><input class="inp bl-name" value="' + esc(l.name || '') + '" placeholder="Ketik nama barang / scan barcode…" autocomplete="off">' +
    '<div class="bl-pop" style="display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:70;background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:0 18px 44px rgba(11,18,32,.22);max-height:46vh;overflow-y:auto;-webkit-overflow-scrolling:touch"></div>' +
    '<div class="bl-match" style="color:var(--mut);font-size:12.5px;margin-top:4px"></div></div>' +
    '<div style="width:92px"><label class="f">Jumlah</label><input class="inp bl-qty" type="number" step="any" min="0" value="' + (l.qty || 1) + '"></div>' +
    '<div style="width:110px"><label class="f">Satuan</label><input class="inp bl-unit" value="' + esc(l.unit || 'piece') + '"></div>' +
    '<div style="width:140px"><label class="f">Harga modal</label><input class="inp bl-cost" type="number" inputmode="numeric" min="0" value="' + (l.cost || 0) + '"></div>' +
    '<div style="width:140px"><label class="f">Total baris</label><input class="inp bl-total" type="number" inputmode="numeric" min="0" value="' + (l.total || Math.round((l.qty || 0) * (l.cost || 0))) + '"></div>' +
    '<button class="btn ghost sm bl-del" type="button" title="Hapus baris">✕</button></div>';
}
function purchaseForm(existing, draft) {
  if (!can('pembukuan') || !feat('nota')) { denyPembukuan(); return; }
  var d = draft || existing || {};
  var lines = (d.lines && d.lines.length) ? JSON.parse(JSON.stringify(d.lines)) : [{ name: '', qty: 1, unit: 'piece', cost: 0, total: 0 }];
  var photo = null; /* {dataUrl,size,name} foto baru; foto lama lewat photoId */
  var source = d.source || 'manual';
  openModal('<h3>' + (existing ? 'Edit nota pembelian' : 'Nota pembelian baru') + '</h3>' +
    '<p class="msub">Foto/scan nota dari sales, lalu <b>cek dan betulkan dulu</b>. Tidak ada yang masuk pembukuan sebelum tombol simpan ditekan. Khusus Admin.</p>' +
    '<div class="demo-note" style="margin:0 0 14px">' + esc(portalStatusText()) + '</div>' +
    '<div class="formgrid">' +
      '<div><label class="f">Foto nota</label>' +
      '<div style="display:flex;gap:9px;flex-wrap:wrap"><button class="btn" id="pb-camera" type="button" style="flex:1;min-width:150px">Kamera langsung</button>' +
      '<button class="btn ghost" id="pb-gallery" type="button" style="flex:1;min-width:130px">Galeri / file</button></div>' +
      '<input id="pb-photo" type="file" accept="image/*" style="display:none">' +
      '<input id="pb-photo-camera" type="file" accept="image/*" capture="environment" style="display:none">' +
      '<div id="pb-campanel" style="display:none;margin-top:10px"><video id="pb-camvid" autoplay playsinline muted style="width:100%;max-height:340px;background:#0b1220;border-radius:12px;object-fit:contain"></video>' +
      '<div style="display:flex;gap:9px;flex-wrap:wrap;margin-top:9px"><button class="btn" id="pb-shoot" type="button" style="flex:1;min-width:140px">Jepret foto</button>' +
      '<button class="btn ghost" id="pb-camclose" type="button">Tutup kamera</button>' +
      '<button class="btn ghost" id="pb-camfallback" type="button" style="display:none">Buka kamera bawaan</button></div></div>' +
      '<div id="pb-photostatus" style="color:var(--mut);font-size:12.5px;margin-top:5px">' + (existing && existing.photoId ? 'Foto nota tersimpan di perangkat ini. Ambil/pilih foto baru untuk mengganti.' : 'Ambil foto dengan kamera langsung atau pilih dari galeri. Sesudah foto siap, AI langsung membaca.') + '</div>' +
      '<img id="pb-preview" alt="Foto nota" style="display:none;max-width:100%;max-height:300px;border-radius:12px;margin-top:10px;border:1px solid var(--line)"></div>' +
      '<div><label class="f">Baca otomatis</label><button class="btn ghost" id="pb-portal" type="button" style="width:100%">' + (portalReady() ? 'Baca nota dengan AI' : 'AI belum tersambung') + '</button>' +
      '<div id="pb-portalstatus" style="color:var(--mut);font-size:12.5px;line-height:1.55;margin-top:6px">Sesudah foto diambil/dipilih, AI membaca otomatis. Hasil hanya mengisi form ini untuk dicek, tidak pernah langsung tersimpan.</div></div>' +
      '<div><label class="f">Tanggal nota</label><input class="inp" id="pb-date" type="date" value="' + esc(d.date || todayKey(new Date(d.ts || Date.now()))) + '"></div>' +
      '<div><label class="f">Supplier / sales</label><input class="inp" id="pb-supplier" list="pb-suppliers" value="' + esc(d.supplier || '') + '" placeholder="Nama supplier / sales">' +
      '<datalist id="pb-suppliers">' + (state.suppliers || []).map(function (x) { return '<option value="' + esc(x.name) + '">'; }).join('') + '</datalist></div>' +
      '<div><label class="f">Nomor nota</label><input class="inp" id="pb-noteno" value="' + esc(d.noteNo || '') + '" placeholder="Boleh kosong"></div>' +
      '<div><label class="f">Pembayaran</label><select class="inp" id="pb-payment" style="width:100%">' +
        ['Tunai', 'Transfer', 'QRIS', 'Hutang supplier'].map(function (m) { return '<option' + ((d.payment || 'Tunai') === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select>' +
      '<div style="color:var(--mut);font-size:12.5px;margin-top:5px">Tunai/Transfer/QRIS tercatat kas keluar. Hutang supplier belum keluar kas.</div></div>' +
    '</div>' +
    '<h3 style="margin:18px 0 4px">Baris barang — sama seperti Kasir</h3><p class="msub" style="margin-bottom:10px">Ketik nama barang, pilih dari daftar (panah ↑↓ lalu Enter), lalu pilih satuan dari popup — harga modal satuan itu terisi bila ada, jumlah bisa diedit, total baris otomatis. Barang belum cocok katalog tetap bisa disimpan manual.</p>' +
    '<div id="pb-lines">' + lines.map(purchaseLineHtml).join('') + '</div>' +
    '<button class="btn ghost sm" id="pb-addline" type="button">+ Tambah baris</button>' +
    '<div class="formgrid" style="margin-top:14px">' +
      '<div><label class="f">Total baris (hitung otomatis)</label><input class="inp" id="pb-linestotal" readonly value="0"></div>' +
      '<div><label class="f">Total nota (sesuai kertas)</label><input class="inp" id="pb-total" type="number" inputmode="numeric" min="0" value="' + (d.total || 0) + '"></div>' +
    '</div>' +
    '<div id="pb-diff" style="font-weight:700;margin-top:10px"></div>' +
    '<label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px;line-height:1.5"><input type="checkbox" id="pb-addstock"' + (d.addStock === false ? '' : ' checked') + ' style="margin-top:3px"> Tambah stok barang yang cocok katalog (sesuai jumlah × isi satuan)</label>' +
    '<label id="pb-forcewrap" style="display:none;gap:8px;align-items:flex-start;margin-top:10px;line-height:1.5"><input type="checkbox" id="pb-force" style="margin-top:3px"> Total nota beda dari total baris — tetap simpan dan tandai Perlu cek</label>' +
    '<div class="modal-actions"><button class="btn ghost" id="pb-cancel">Batal</button><button class="btn" id="pb-save">Cek selesai — simpan pembukuan</button></div>', true);
  function readLines() {
    return $$('#pb-lines .bookline').map(function (row) {
      var name = row.querySelector('.bl-name').value.trim();
      var qty = parseFloat(row.querySelector('.bl-qty').value) || 0;
      var unit = row.querySelector('.bl-unit').value.trim() || 'piece';
      var cost = Math.round(parseFloat(row.querySelector('.bl-cost').value) || 0);
      var total = Math.round(parseFloat(row.querySelector('.bl-total').value) || 0);
      var p = exactProductByName(name);
      var u = p ? p.units.filter(function (x) { return normName(x.name) === normName(unit); })[0] : null;
      return { name: name, qty: qty, unit: unit, cost: cost, total: total, productId: p ? p.id : '', factor: u ? u.factor : 1, matchedName: p ? p.name : '' };
    }).filter(function (l) { return l.name || l.qty || l.cost || l.total; });
  }
  function refreshLines(recalcTotals) {
    $$('#pb-lines .bookline').forEach(function (row) {
      var name = row.querySelector('.bl-name').value.trim();
      var p = exactProductByName(name);
      var mirip = !p && name ? (matchProductByName(name) || state.products.filter(function (x) { return normName(x.name).split(' ')[0] === normName(name).split(' ')[0]; })[0] || null) : null;
      var unit = row.querySelector('.bl-unit').value.trim();
      var u = p ? p.units.filter(function (x) { return normName(x.name) === normName(unit); })[0] : null;
      row.querySelector('.bl-match').textContent = !name ? '' : p
        ? 'Cocok katalog: ' + p.name + (u ? ' · satuan ' + u.name + ' isi ' + C.fmtQty(u.factor) : ' · satuan "' + unit + '" belum ada di barang ini, stok tidak ditambah untuk baris ini')
        : mirip
          ? 'Mirip dengan "' + mirip.name + '" yang sudah ada — pilih dari daftar bila itu barangnya. Bila disimpan dengan nama ini, jadi barang baru di database.'
          : 'Belum tercatat — saat nota disimpan, otomatis jadi barang baru di Barang & Stok (harga jual kosong, ditandai belum ada harga jual).';
      if (recalcTotals) {
        var qty = parseFloat(row.querySelector('.bl-qty').value) || 0;
        var cost = parseFloat(row.querySelector('.bl-cost').value) || 0;
        row.querySelector('.bl-total').value = Math.round(qty * cost);
      }
    });
    var ls = readLines();
    var sum = ls.reduce(function (s, l) { return s + l.total; }, 0);
    $('#pb-linestotal').value = C.fmtRp(sum);
    var __pt = $('#pb-total');
    if (__pt.dataset.auto !== '0') __pt.value = sum || '';
    var total = Math.round(parseFloat($('#pb-total').value) || 0);
    var diff = total - sum;
    var badLines = ls.filter(function (l) { return Math.abs(l.qty * l.cost - l.total) > 1; }).length;
    $('#pb-diff').innerHTML = !ls.length ? '' : (diff === 0 && !badLines
      ? '<span style="color:var(--acc2)">Total klop: jumlah × harga modal = total baris = total nota.</span>'
      : '<span style="color:var(--red)">Belum klop: total nota ' + C.fmtRp(total) + ', total baris ' + C.fmtRp(sum) + ', selisih ' + C.fmtRp(diff) + (badLines ? ', ' + badLines + ' baris jumlah × harga tidak sama total barisnya' : '') + '. Betulkan dulu, atau tandai tetap simpan sebagai Perlu cek.</span>');
    $('#pb-forcewrap').style.display = (diff !== 0 || badLines) && ls.length ? 'flex' : 'none';
    return { lines: ls, sum: sum, total: total, diff: diff, badLines: badLines };
  }
  function blMatches(q) {
    q = q.trim().toLowerCase(); if (!q) return [];
    return state.products.filter(function (x) { return x.name.toLowerCase().indexOf(q) >= 0 || (x.barcode || '').indexOf(q) >= 0; }).slice(0, 40);
  }
  function paintBlSel(row) {
    var rows = Array.prototype.slice.call(row.querySelectorAll('[data-blprod]'));
    var sel = Number(row.dataset.blsel || 0);
    rows.forEach(function (r, i) { var on = i === sel; r.classList.toggle('sel', on); r.setAttribute('aria-selected', on ? 'true' : 'false'); });
    if (rows[sel]) rows[sel].scrollIntoView({ block: 'nearest' });
  }
  function chooseBlProduct(row, prod) {
    if (!prod) return;
    row.querySelector('.bl-name').value = prod.name;
    row.querySelector('.bl-pop').style.display = 'none';
    refreshLines(false);
    /* Popup pilihan satuan seperti Kasir, di atas form nota (form tidak hilang). */
    var old = document.getElementById('bl-unitpop'); if (old) old.remove();
    var pop = document.createElement('div');
    pop.id = 'bl-unitpop';
    pop.style.cssText = 'position:sticky;bottom:12px;z-index:80;background:var(--card,#fff);border:2px solid var(--acc,#0b7a55);border-radius:16px;box-shadow:0 18px 44px rgba(11,18,32,.28);padding:16px;margin-top:14px';
    pop.innerHTML = '<h3 style="margin:0 0 4px">' + esc(prod.name) + ' — pilih satuan</h3>' +
      '<p class="msub" style="margin-bottom:12px">Satuan dari master barang. Tap satuan, atau panah ↑↓ lalu Enter, atau angka 1–9. Esc kembali ke form nota.</p>' +
      '<div style="display:grid;gap:10px">' + C.sortedUnits(prod).map(function (u) {
        return '<button type="button" class="btn ghost" data-unit="' + esc(u.name) + '" data-blunit="' + esc(u.name) + '" style="display:flex;justify-content:space-between;align-items:center;padding:15px 16px;text-align:left"><span><b style="font-size:16px">' + esc(u.name) + '</b><br><small style="color:var(--mut)">isi ' + C.fmtQty(u.factor) + ' ' + esc(C.sortedUnits(prod)[0].name) + '</small></span><span style="text-align:right"><small style="color:var(--mut)">harga modal</small><br><b>' + (u.cost ? C.fmtRp(u.cost) : 'belum diisi') + '</b></span></button>';
      }).join('') + '</div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="bl-unitcancel">Batal</button></div>';
    document.getElementById('modalbox').appendChild(pop);
    pop.scrollIntoView({ block: 'nearest' });
    function closeUnitPop(focusQty) {
      pop.remove();
      var f = focusQty ? row.querySelector('.bl-qty') : row.querySelector('.bl-name');
      if (f) { f.focus(); f.select && f.select(); }
    }
    pop.querySelector('#bl-unitcancel').onclick = function () { closeUnitPop(false); };
    pop.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeUnitPop(false); }
    });
    Array.prototype.slice.call(pop.querySelectorAll('[data-blunit]')).forEach(function (b) {
      b.onclick = function () {
        var u = prod.units.filter(function (x) { return x.name === b.dataset.blunit; })[0];
        row.querySelector('.bl-unit').value = u.name;
        if (u.cost) row.querySelector('.bl-cost').value = u.cost;
        if (!(parseFloat(row.querySelector('.bl-qty').value) > 0)) row.querySelector('.bl-qty').value = 1;
        refreshLines(true);
        closeUnitPop(true);
      };
    });
    var first = pop.querySelector('[data-blunit]');
    if (first) setTimeout(function () { first.focus(); }, 60);
  }
  function showBlPop(row) {
    var inp = row.querySelector('.bl-name'), pop = row.querySelector('.bl-pop');
    var list = blMatches(inp.value);
    if (!inp.value.trim()) { pop.style.display = 'none'; return; }
    row.dataset.blsel = '0';
    pop.innerHTML = list.length ? list.map(function (x) {
      var u0 = C.sortedUnits(x)[0];
      return '<button type="button" data-blprod="' + x.id + '" style="display:flex;width:100%;gap:10px;align-items:center;text-align:left;background:#fff;border:0;border-bottom:1px solid #eef1f7;padding:13px 15px;cursor:pointer;font:inherit">' +
        '<span style="flex:1"><b>' + esc(x.name) + '</b><br><small style="color:var(--mut)">' + (x.trackStock ? 'Stok: ' + esc(C.stockText(x)) : 'Tanpa stok') + '</small></span>' +
        '<span style="text-align:right"><b>' + C.fmtRp(u0.price) + '</b><br><small style="color:var(--mut)">' + x.units.length + ' satuan ›</small></span><span class="selmark" aria-hidden="true"><span class="arrow">▶</span><span class="enterkey">Enter</span></span></button>';
    }).join('') : '<div style="padding:16px;color:var(--mut)">Tidak ada barang cocok dengan “' + esc(inp.value.trim()) + '” — tetap bisa disimpan sebagai catatan manual.</div>';
    pop.style.display = '';
    pop.scrollIntoView({ block: 'nearest' });
    Array.prototype.slice.call(pop.querySelectorAll('[data-blprod]')).forEach(function (b, bi) {
      b.onclick = function () { chooseBlProduct(row, findProduct(b.dataset.blprod)); };
      b.onmousemove = function () { if (Number(row.dataset.blsel || 0) !== bi) { row.dataset.blsel = String(bi); paintBlSel(row); } };
    });
    paintBlSel(row);
  }
  function bindLines() {
    $$('#pb-lines .bookline').forEach(function (row) {
      if (row.dataset.blbound) return; row.dataset.blbound = '1';
      var nameInp = row.querySelector('.bl-name');
      nameInp.oninput = function () { refreshLines(false); clearTimeout(row.__blT); row.__blT = setTimeout(function () { showBlPop(row); }, 250); };
      nameInp.onfocus = function () { if (nameInp.value.trim()) showBlPop(row); };
      nameInp.onkeydown = function (e) {
        var pop = row.querySelector('.bl-pop');
        var rows = Array.prototype.slice.call(row.querySelectorAll('[data-blprod]'));
        if (e.key === 'Escape' && pop.style.display !== 'none') { e.preventDefault(); e.stopPropagation(); pop.style.display = 'none'; return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (pop.style.display === 'none' || !rows.length) return;
          e.preventDefault();
          var sel = Number(row.dataset.blsel || 0);
          row.dataset.blsel = String(e.key === 'ArrowDown' ? Math.min(sel + 1, rows.length - 1) : Math.max(sel - 1, 0));
          paintBlSel(row); return;
        }
        if (e.key === 'Tab') { pop.style.display = 'none'; return; }
        if (e.key === 'Enter') {
          e.preventDefault(); e.stopPropagation();
          if (pop.style.display !== 'none' && rows.length) chooseBlProduct(row, findProduct(rows[Number(row.dataset.blsel || 0)].dataset.blprod));
          else { var m = blMatches(nameInp.value); if (m.length) chooseBlProduct(row, m[0]); }
        }
      };
      row.querySelector('.bl-unit').oninput = function () { refreshLines(false); };
      row.querySelector('.bl-unit').onchange = function () {
        var p = exactProductByName(nameInp.value.trim());
        var __uv = this.value.trim();
        var u = p ? p.units.filter(function (x) { return normName(x.name) === normName(__uv); })[0] : null;
        if (u && u.cost) row.querySelector('.bl-cost').value = u.cost;
        refreshLines(true);
      };
      row.querySelector('.bl-qty').oninput = function () { refreshLines(true); };
      row.querySelector('.bl-cost').oninput = function () { refreshLines(true); };
      row.querySelector('.bl-total').oninput = function () { refreshLines(false); };
      row.querySelector('.bl-del').onclick = function () { row.remove(); refreshLines(false); };
    });
  }
  $('#pb-total').dataset.auto = d.total ? '0' : '1';
  bindLines(); refreshLines(false);
  $('#pb-total').oninput = function () { this.dataset.auto = '0'; refreshLines(false); };
  $('#pb-addline').onclick = function () {
    var div = document.createElement('div');
    div.innerHTML = purchaseLineHtml(null, $$('#pb-lines .bookline').length);
    var __rowEl = div.firstChild;
    $('#pb-lines').appendChild(__rowEl);
    bindLines(); refreshLines(false);
    var __nn = __rowEl.querySelector('.bl-name'); if (__nn) __nn.focus();
  };
  if (existing && existing.photoId) {
    notaPhotoGet(existing.photoId).then(function (dataUrl) {
      if (dataUrl && $('#pb-preview')) { $('#pb-preview').src = dataUrl; $('#pb-preview').style.display = ''; }
      else if ($('#pb-photostatus')) $('#pb-photostatus').textContent = 'Foto nota ada di perangkat tempat nota ini disimpan, tidak tampil di perangkat ini.';
    });
  }
  var camStream = null, aiBusy = false;
  function stopNotaCam() {
    if (camStream) { camStream.getTracks().forEach(function (t) { t.stop(); }); camStream = null; }
    var v = $('#pb-camvid'); if (v) v.srcObject = null;
    var panel = $('#pb-campanel'); if (panel) panel.style.display = 'none';
  }
  window.__stopNotaCam = stopNotaCam;
  function setNotaPhoto(r, autoRead) {
    photo = r;
    var pv = $('#pb-preview'); if (pv) { pv.src = r.dataUrl; pv.style.display = ''; }
    var ps = $('#pb-photostatus'); if (ps) ps.textContent = 'Foto siap: ' + r.width + '×' + r.height + ', ±' + Math.round(r.size / 1024) + 'KB. AI membaca otomatis…';
    if (autoRead) readNotaAi();
  }
  function handleNotaFile(f) {
    if (!f) return;
    $('#pb-photostatus').textContent = 'Mengompresi foto…';
    compressNotaPhoto(f).then(function (r) { setNotaPhoto(r, true); })
      .catch(function (e) { toast('Foto gagal dibaca: ' + e.message); });
  }
  $('#pb-gallery').onclick = function () { stopNotaCam(); $('#pb-photo').click(); };
  $('#pb-photo').onchange = function () { handleNotaFile(this.files && this.files[0]); this.value = ''; };
  $('#pb-photo-camera').onchange = function () { handleNotaFile(this.files && this.files[0]); this.value = ''; };
  $('#pb-camfallback').onclick = function () { stopNotaCam(); $('#pb-photo-camera').click(); };
  $('#pb-camclose').onclick = function () { stopNotaCam(); $('#pb-photostatus').textContent = 'Kamera ditutup. Ambil foto dengan kamera langsung atau pilih dari galeri.'; };
  $('#pb-camera').onclick = function () {
    var panel = $('#pb-campanel'), vid = $('#pb-camvid'), fb = $('#pb-camfallback');
    panel.style.display = ''; fb.style.display = 'none'; vid.style.display = ''; $('#pb-shoot').style.display = '';
    $('#pb-photostatus').textContent = 'Menyalakan kamera… izinkan akses kamera bila diminta.';
    function camErr(e) {
      stopNotaCam(); panel.style.display = ''; fb.style.display = ''; vid.style.display = 'none'; $('#pb-shoot').style.display = 'none';
      var denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      $('#pb-photostatus').textContent = denied
        ? 'Izin kamera ditolak. Izinkan kamera untuk aplikasi/situs ini di pengaturan perangkat, lalu tekan Kamera langsung lagi — atau pakai tombol Buka kamera bawaan / Galeri.'
        : 'Kamera langsung tidak tersedia di perangkat ini. Pakai tombol Buka kamera bawaan atau Galeri.';
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camErr(null); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(function (stream) {
        camStream = stream; vid.srcObject = stream;
        $('#pb-photostatus').textContent = 'Kamera aktif — arahkan ke nota, lalu tekan Jepret foto.';
        var pr = vid.play && vid.play(); if (pr && pr.catch) pr.catch(function () {});
      })
      .catch(function () {
        navigator.mediaDevices.getUserMedia({ video: true, audio: false })
          .then(function (stream) { camStream = stream; vid.srcObject = stream; $('#pb-photostatus').textContent = 'Kamera aktif — arahkan ke nota, lalu tekan Jepret foto.'; })
          .catch(camErr);
      });
  };
  $('#pb-shoot').onclick = function () {
    var vid = $('#pb-camvid');
    if (!vid || !vid.videoWidth) { toast('Kamera belum siap. Tunggu sebentar, lalu jepret lagi.'); return; }
    var scale = Math.min(1, 1280 / Math.max(vid.videoWidth, vid.videoHeight));
    var w = Math.max(1, Math.round(vid.videoWidth * scale)), h = Math.max(1, Math.round(vid.videoHeight * scale));
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(vid, 0, 0, w, h);
    var dataUrl = cv.toDataURL('image/jpeg', 0.72);
    stopNotaCam();
    setNotaPhoto({ dataUrl: dataUrl, size: Math.round(dataUrl.length * 0.75), width: w, height: h, name: 'foto-nota-kamera.jpg' }, true);
  };
  function readNotaAi() {
    if (aiBusy) return;
    if (!portalReady()) { $('#pb-portalstatus').textContent = 'AI belum tersambung di perangkat ini. Sambungkan di Pengaturan → Pembukuan & AI, atau input manual.'; return; }
    if (!photo && !(existing && existing.photoId)) { toast('Ambil/pilih foto nota dulu, AI akan membaca otomatis.'); return; }
    aiBusy = true;
    var cfg = portalCfg();
    $('#pb-portalstatus').textContent = 'AI sedang membaca foto nota…';
    var getPhoto = photo ? Promise.resolve(photo.dataUrl) : notaPhotoGet(existing.photoId);
    getPhoto.then(function (dataUrl) {
      if (!dataUrl) throw new Error('Foto tidak ada di perangkat ini');
      var ctrl = window.AbortController ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 45000) : null;
      return fetch(cfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-app-key': cfg.key },
        body: JSON.stringify({ image_base64: dataUrl.split(',')[1] || '', mime: 'image/jpeg' }),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) { if (timer) clearTimeout(timer); if (!r.ok) throw new Error('AI menjawab HTTP ' + r.status); return r.json(); });
    }).then(function (res) {
      var data = res.nota || res.data || res.result || res;
      var parsed = data.items ? { supplier: data.supplier || '', date: data.tanggal || '', noteNo: data.nomor_nota || data.noteNo || '', total: data.total || 0,
        lines: data.items.map(function (it) { return { name: it.barang || it.name || '', qty: it.jumlah || it.qty || 1, unit: it.satuan || it.unit || 'piece', cost: it.harga_modal || it.cost || 0, total: it.subtotal || it.total || 0 }; }) }
        : data.lines ? data : parseNotaText(data.text || data.rawText || '');
      if (parsed.supplier) $('#pb-supplier').value = parsed.supplier;
      if (parsed.date) $('#pb-date').value = parsed.date;
      if (parsed.noteNo) $('#pb-noteno').value = parsed.noteNo;
      if (parsed.total) { $('#pb-total').value = parsed.total; $('#pb-total').dataset.auto = '0'; }
      if (parsed.lines && parsed.lines.length) {
        $('#pb-lines').innerHTML = parsed.lines.map(purchaseLineHtml).join('');
        bindLines();
      }
      source = 'ai';
      refreshLines(false);
      $('#pb-portalstatus').textContent = 'AI sudah mengisi form. Cek dan betulkan dulu — belum tersimpan ke pembukuan.' + (res.validasi && res.validasi.masalah && res.validasi.masalah.length ? ' Catatan: ' + cleanAiText(res.validasi.masalah.join('; ')) : '');
      audit('AI nota dibaca', 'hasil ditampilkan untuk dicek, belum disimpan'); save();
    }).catch(function (e) {
      $('#pb-portalstatus').textContent = 'AI gagal membaca: ' + cleanAiText(e.message) + '. Tekan Baca nota dengan AI untuk coba lagi, atau input manual.';
    }).then(function () { aiBusy = false; });
  }
  $('#pb-portal').onclick = readNotaAi;
  $('#pb-cancel').onclick = function () { stopNotaCam(); closeModal(); };
  $('#pb-save').onclick = function () {
    var supplier = $('#pb-supplier').value.trim();
    var dateVal = $('#pb-date').value;
    var r = refreshLines(false);
    if (!supplier) { toast('Supplier / sales belum diisi.'); return; }
    if (!dateVal) { toast('Tanggal nota belum diisi.'); return; }
    if (!r.lines.length || r.lines.some(function (l) { return !l.name || !(l.qty > 0); })) { toast('Baris barang belum lengkap: nama dan jumlah wajib ada.'); return; }
    if (!(r.total > 0)) { toast('Total nota belum diisi.'); return; }
    if ((r.diff !== 0 || r.badLines) && !$('#pb-force').checked) { toast('Total belum klop. Betulkan, atau centang tetap simpan sebagai Perlu cek.'); return; }
    var btn = $('#pb-save'); btn.disabled = true; btn.textContent = 'Menyimpan…';
    var id = existing ? existing.id : uid('pb');
    var photoId = existing ? (existing.photoId || '') : '';
    var putPhoto = photo ? notaPhotoPut(photoId || ('nota-' + id), photo.dataUrl).then(function () { photoId = photoId || ('nota-' + id); }) : Promise.resolve();
    putPhoto.catch(function (e) {
      if (!confirm('Foto gagal disimpan di perangkat ini (' + e.message + '). Simpan nota tanpa foto?')) throw e;
      photoId = existing ? (existing.photoId || '') : '';
    }).then(function () {
      savePurchase(existing, {
        id: id, ts: new Date(dateVal + 'T12:00:00').getTime(), date: dateVal, supplier: supplier,
        noteNo: $('#pb-noteno').value.trim(), payment: $('#pb-payment').value,
        lines: r.lines, total: r.total, linesTotal: r.sum,
        status: (r.diff !== 0 || r.badLines) ? 'perlu-cek' : 'tersimpan',
        addStock: $('#pb-addstock').checked, source: source,
        photoId: photoId, photoName: photo ? photo.name : (existing ? existing.photoName || '' : ''),
        photoSize: photo ? photo.size : (existing ? existing.photoSize || 0 : 0)
      });
    }).catch(function () { btn.disabled = false; btn.textContent = 'Cek selesai — simpan pembukuan'; });
  };
}
function revertPurchaseStock(old) {
  if (!old || !old.addStock) return;
  (old.lines || []).forEach(function (l) {
    if (!l.productId || !l.stockApplied) return;
    var p = findProduct(l.productId);
    if (p && p.trackStock) p.stockBase = (Number(p.stockBase) || 0) - l.stockApplied;
  });
}
function savePurchase(existing, data) {
  if (!can('pembukuan') || !feat('nota')) { denyPembukuan(); return; }
  if (existing) revertPurchaseStock(existing);
  var costChanges = [], newProducts = [];
  data.lines.forEach(function (l) {
    l.stockApplied = 0;
    /* Barang belum tercatat: jadi data barang baru di database saat nota
       disimpan (Ryan 29 Des). Cocok nama persis dulu anti-dobel; yang
       mirip sudah ditawarkan lewat daftar cari + teks peringatan. */
    if (!l.productId) {
      var ex = exactProductByName(l.name);
      if (ex) l.productId = ex.id;
      else {
        var np = { id: uid('p'), name: l.name, category: 'Umum', barcode: '', photo: '',
          stockBase: 0, minBase: 0, trackStock: !!data.addStock,
          units: [{ name: l.unit || 'piece', factor: 1, price: 0, cost: l.cost }],
          noSellPrice: true, createdFromPurchase: data.id };
        np._upd = stampNow(np);
        state.products.push(np);
        l.productId = np.id; l.createdProduct = true;
        newProducts.push(np.name + ' ' + (l.unit || 'piece') + ' modal ' + C.fmtRp(l.cost) + ' · harga jual belum diisi');
      }
    }
    var p = findProduct(l.productId); if (!p) { l.productId = ''; return; }
    var u = p.units.filter(function (x) { return normName(x.name) === normName(l.unit); })[0];
    if (u) {
      if ((u.cost || 0) !== l.cost) costChanges.push(p.name + ' ' + u.name + ' modal ' + C.fmtRp(u.cost || 0) + ' → ' + C.fmtRp(l.cost));
      u.cost = l.cost;
      l.factor = u.factor;
      if (data.addStock && p.trackStock) {
        l.stockApplied = l.qty * u.factor;
        p.stockBase = (Number(p.stockBase) || 0) + l.stockApplied;
      }
    }
  });
  if (supplierNameNew(data.supplier)) state.suppliers.push({ id: uid('sup'), name: data.supplier, phone: '' });
  data.by = session.user.name;
  data.updatedAt = Date.now();
  if (existing) {
    var i = state.purchases.indexOf(existing);
    data.createdAt = existing.createdAt || existing.ts;
    state.purchases[i] = data;
  } else {
    data.createdAt = Date.now();
    state.purchases.unshift(data);
  }
  syncPurchaseCash(data);
  audit(existing ? 'Edit pembukuan nota pembelian' : 'Simpan pembukuan nota pembelian',
    data.supplier + (data.noteNo ? ' · nota ' + data.noteNo : '') + ' · ' + data.lines.length + ' baris · total ' + C.fmtRp(data.total) +
    ' · ' + data.payment + (data.status === 'perlu-cek' ? ' · PERLU CEK total' : '') +
    (data.addStock ? ' · stok ditambah' : ' · stok tidak ditambah') +
    (costChanges.length ? ' · ' + costChanges.join(' · ') : '') +
    ' · isi: ' + data.lines.map(function (l) { return l.name + ' ' + C.fmtQty(l.qty) + ' ' + l.unit + ' @' + C.fmtRp(l.cost); }).join(', '));
  newProducts.forEach(function (t) { audit('Tambah barang baru dari nota pembelian', t + ' · supplier ' + data.supplier); });
  save(); closeModal(); view = 'pembukuan'; pembukuanTab = 'nota'; renderApp();
  toast('Nota pembelian ' + data.supplier + ' tersimpan di pembukuan.' + (newProducts.length ? ' ' + newProducts.length + ' barang baru masuk database — harga jualnya belum diisi.' : ''));
}
function supplierNameNew(name) {
  return name && !(state.suppliers || []).some(function (x) { return normName(x.name) === normName(name); });
}
function syncPurchaseCash(purchase) {
  if (!feat('kas')) { purchase.cashOff = true; return; } /* nota tetap jalan, kas tidak dicatat; ON lagi tidak dicatat susulan */
  if (purchase.cashOff && !(state.cashEntries || []).some(function (x) { return x.refId === purchase.id && x.source === 'pembukuan'; })) return;
  var linked = (state.cashEntries || []).filter(function (x) { return x.refId === purchase.id && x.source === 'pembukuan'; })[0];
  if (purchase.payment === 'Hutang supplier') {
    if (linked) {
      state.cashEntries = state.cashEntries.filter(function (x) { return x !== linked; });
      state.deletedCashIds = (state.deletedCashIds || []).concat([linked.id]);
    }
    return;
  }
  var entry = linked || { id: uid('kas'), source: 'pembukuan', refId: purchase.id };
  entry.ts = purchase.ts; entry.type = 'keluar'; entry.category = 'Belanja barang';
  entry.amount = purchase.total;
  entry.note = 'Nota ' + purchase.supplier + (purchase.noteNo ? ' ' + purchase.noteNo : '');
  entry.by = session ? session.user.name : purchase.by;
  if (!linked) state.cashEntries.unshift(entry);
}
function viewPurchase(x) {
  if (!x) return;
  if (!can('pembukuan') || !feat('nota')) { denyPembukuan(); return; }
  openModal('<h3>Nota ' + esc(x.supplier) + '</h3><p class="msub">' + dateText(x.ts) + (x.noteNo ? ' · Nota ' + esc(x.noteNo) : '') + ' · ' + esc(x.payment || 'Tunai') + ' · ' + (x.status === 'perlu-cek' ? 'Perlu cek total' : 'Tersimpan') + '</p>' +
    '<div id="pb-viewphoto" style="color:var(--mut);font-size:13px;margin-bottom:12px">' + (x.photoId ? 'Memuat foto nota dari perangkat ini…' : 'Tidak ada foto nota.') + '</div>' +
    x.lines.map(function (l) {
      return '<div class="totrow"><span>' + esc(l.name) + '<br><small style="color:var(--mut)">' + C.fmtQty(l.qty) + ' ' + esc(l.unit) + ' × modal ' + C.fmtRp(l.cost) + (l.productId ? ' · cocok katalog' : ' · belum cocok katalog') + '</small></span><b>' + C.fmtRp(l.total) + '</b></div>';
    }).join('') +
    '<div class="totrow grand"><span>Total nota</span><span>' + C.fmtRp(x.total) + '</span></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="pb-viewclose">Tutup</button><button class="btn" id="pb-viewedit">Edit</button></div>', true);
  $('#pb-viewclose').onclick = closeModal;
  $('#pb-viewedit').onclick = function () { purchaseForm(x, null); };
  if (x.photoId) notaPhotoGet(x.photoId).then(function (dataUrl) {
    var box = $('#pb-viewphoto'); if (!box) return;
    box.innerHTML = dataUrl ? '<img alt="Foto nota" src="' + dataUrl + '" style="max-width:100%;max-height:420px;border-radius:12px;border:1px solid var(--line)">'
      : 'Foto nota tersimpan di perangkat tempat nota ini dibuat, tidak tampil di perangkat ini.';
  });
}
function deletePurchase(x) {
  if (!x) return;
  if (!can('pembukuan') || !feat('nota')) { denyPembukuan(); return; }
  if (!confirm('Hapus nota pembelian ' + x.supplier + ' senilai ' + C.fmtRp(x.total) + '? Stok yang dulu ditambah dikembalikan, kas keluar terkait dihapus.')) return;
  revertPurchaseStock(x);
  state.purchases = state.purchases.filter(function (y) { return y !== x; });
  state.deletedPurchaseIds = (state.deletedPurchaseIds || []).concat([x.id]);
  if (feat('kas')) {
    var linked = (state.cashEntries || []).filter(function (e) { return e.refId === x.id && e.source === 'pembukuan'; });
    state.cashEntries = (state.cashEntries || []).filter(function (e) { return !(e.refId === x.id && e.source === 'pembukuan'); });
    state.deletedCashIds = (state.deletedCashIds || []).concat(linked.map(function (e) { return e.id; }));
  } /* kas OFF: data kas lama tidak dihapus */
  audit('Hapus pembukuan nota pembelian', x.supplier + (x.noteNo ? ' · nota ' + x.noteNo : '') + ' · total ' + C.fmtRp(x.total));
  save(); renderApp(); toast('Nota pembelian dihapus.');
  notaPhotoDelete(x.photoId);
}
/* ---- kas masuk/keluar: satu buku, sumbernya jelas, anti dobel ----
   Penjualan kasir + bayar hutang dihitung turunan dari transaksi sejak
   cashStartAt (fitur hidup), tidak disimpan ulang. Nota pembukuan dan
   kas manual tersimpan sebagai cashEntries. Kas keluar lama dari
   dashboard sesudah cashStartAt ikut tampil kecuali sudah ada entri
   terhubungnya. */
function txCashReceived(t) {
  if (t.method === 'Retur') return t.total; /* negatif */
  if (t.split && t.split.length) return t.split.filter(function (x) { return x.method !== 'Hutang'; }).reduce(function (s, x) { return s + x.amount; }, 0);
  if (t.method === 'Hutang') return 0;
  return Math.min(t.paid || t.total, t.total);
}
function cashOffAt(ts) {
  return (state.cashOffPeriods || []).some(function (p) { return ts >= p.from && (!p.to || ts < p.to); });
}
function cashLedger() {
  var start = state.cashStartAt || 0;
  var out = [];
  (state.cashEntries || []).forEach(function (e) {
    out.push({ id: e.id, ts: e.ts, type: e.type, category: e.category, amount: e.amount, note: e.note || '', source: e.source || 'manual', refId: e.refId || '', by: e.by || '', editable: e.source === 'manual' });
  });
  var linkedCashOut = {};
  (state.cashEntries || []).forEach(function (e) { if (e.refCashOutId) linkedCashOut[e.refCashOutId] = 1; });
  (state.cashOuts || []).forEach(function (c) {
    if (c.ts < start || linkedCashOut[c.id] || cashOffAt(c.ts)) return;
    out.push({ id: 'legacy-' + c.id, ts: c.ts, type: 'keluar', category: c.category || 'Operasional', amount: c.amount, note: c.note || '', source: 'kas-keluar', refId: c.id, by: c.by || '', editable: false });
  });
  (state.txs || []).forEach(function (t) {
    if (t.ts < start || cashOffAt(t.ts)) return; /* penjualan saat kas OFF tidak dicatat, ON lagi tidak dobel/susulan */
    var v = txCashReceived(t);
    if (!v) return;
    out.push({ id: 'sale-' + t.id, ts: t.ts, type: v >= 0 ? 'masuk' : 'keluar', category: v >= 0 ? 'Penjualan kasir' : 'Retur penjualan', amount: Math.abs(v), note: 'Nota ' + t.id + ' · ' + (t.customer || 'Umum') + ' · ' + t.method, source: 'kasir', refId: t.id, by: t.cashier || '', editable: false });
  });
  (state.debts || []).forEach(function (d) {
    (d.payments || []).forEach(function (pay, i) {
      if (!pay.ts || pay.ts < start || !pay.amount || cashOffAt(pay.ts)) return;
      out.push({ id: 'debtpay-' + d.id + '-' + i, ts: pay.ts, type: 'masuk', category: 'Bayar hutang pelanggan', amount: pay.amount, note: d.customer + (d.note ? ' · ' + d.note : ''), source: 'hutang', refId: d.id, by: '', editable: false });
    });
  });
  out.sort(function (a, b) { return a.ts - b.ts; });
  var saldo = 0;
  out.forEach(function (e) { saldo += e.type === 'masuk' ? e.amount : -e.amount; e.saldo = saldo; });
  return out;
}
function vKasContent(tabs) {
  if (!can('kas')) { denyPembukuan(); return; }
  var ledger = cashLedger();
  var from = rangeStart(kasRange);
  var shown = ledger.filter(function (e) { return e.ts >= from; }).slice().reverse();
  var masuk = shown.filter(function (e) { return e.type === 'masuk'; }).reduce(function (s, e) { return s + e.amount; }, 0);
  var keluar = shown.filter(function (e) { return e.type === 'keluar'; }).reduce(function (s, e) { return s + e.amount; }, 0);
  var saldo = ledger.length ? ledger[ledger.length - 1].saldo : 0;
  var byCat = {};
  shown.forEach(function (e) { var k = e.type + '|' + e.category; byCat[k] = (byCat[k] || 0) + e.amount; });
  $('#main').innerHTML = topbar('Pembukuan — Kas', 'Kas masuk/keluar berkategori dengan saldo berjalan. Khusus Admin. Pencatatan mulai ' + dateText(state.cashStartAt) + ', transaksi lama tidak dihitung ulang.',
      '<button class="btn ghost" id="btncashin">+ Kas masuk</button><button class="btn" id="btncashout2">+ Kas keluar</button>') + tabs +
    '<div class="grid kpis">' +
      '<div class="card kpi"><div class="lab">Saldo berjalan</div><div class="val">' + C.fmtRp(saldo) + '</div><div class="hint">sejak pencatatan kas hidup</div></div>' +
      '<div class="card kpi"><div class="lab">Kas masuk periode</div><div class="val">' + C.fmtRp(masuk) + '</div><div class="hint">penjualan kasir + bayar hutang + manual</div></div>' +
      '<div class="card kpi"><div class="lab">Kas keluar periode</div><div class="val">' + C.fmtRp(keluar) + '</div><div class="hint">belanja nota + operasional + manual</div></div>' +
    '</div><div style="height:14px"></div>' +
    '<div class="card"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px">' + rangeSelect('kas-range', kasRange) +
      '<span style="color:var(--mut);font-size:13.5px">Laporan per periode — ringkasan kategori di bawah daftar.</span></div>' +
      (shown.length ? shown.map(function (e) {
        return '<div class="bookrow"><div style="flex:1;min-width:220px"><b>' + esc(e.category) + '</b> <span class="tag ' + (e.type === 'masuk' ? '' : 'amber') + '">' + (e.type === 'masuk' ? 'Masuk' : 'Keluar') + '</span>' +
          '<div style="color:var(--mut);font-size:13px;line-height:1.55;margin-top:3px">' + dateText(e.ts) + (e.note ? ' · ' + esc(e.note) : '') + ' · sumber: ' + esc(e.source) + (e.by ? ' · ' + esc(cleanName(e.by)) : '') + '<br>Saldo sesudahnya: <b style="color:var(--txt)">' + C.fmtRp(e.saldo) + '</b></div></div>' +
          '<b style="white-space:nowrap;color:' + (e.type === 'masuk' ? 'var(--acc2)' : 'var(--red)') + '">' + (e.type === 'masuk' ? '+' : '−') + C.fmtRp(e.amount) + '</b>' +
          (e.editable ? '<div class="row-actions"><button class="btn ghost sm rowbtn" data-cashedit="' + e.id + '">Edit</button><button class="btn ghost sm rowbtn" data-cashdel="' + e.id + '">Hapus</button></div>' : '') +
          '</div>';
      }).join('') : '<div class="empty"><b>Belum ada catatan kas di periode ini</b>Penjualan kasir dan nota pembukuan otomatis masuk sini sejak pencatatan hidup.</div>') +
      (Object.keys(byCat).length ? '<h3 style="margin:18px 0 6px">Ringkasan kategori periode ini</h3>' + Object.keys(byCat).sort().map(function (k) {
        var parts = k.split('|');
        return '<div class="totrow"><span>' + (parts[0] === 'masuk' ? 'Masuk' : 'Keluar') + ' · ' + esc(parts[1]) + '</span><b>' + C.fmtRp(byCat[k]) + '</b></div>';
      }).join('') : '') +
    '</div>';
  $$('[data-booktab]').forEach(function (b) { b.onclick = function () { pembukuanTab = b.dataset.booktab; vPembukuan(); }; });
  $('#kas-range').onchange = function () { kasRange = this.value; vPembukuan(); };
  $('#btncashin').onclick = function () { cashForm(null, 'masuk'); };
  $('#btncashout2').onclick = function () { cashForm(null, 'keluar'); };
  $$('[data-cashedit]').forEach(function (b) { b.onclick = function () { cashForm((state.cashEntries || []).filter(function (x) { return x.id === b.dataset.cashedit; })[0], null); }; });
  $$('[data-cashdel]').forEach(function (b) { b.onclick = function () { deleteCash((state.cashEntries || []).filter(function (x) { return x.id === b.dataset.cashdel; })[0]); }; });
}
function cashForm(existing, type) {
  if (!can('kas')) { denyPembukuan(); return; }
  var t = existing ? existing.type : (type || 'keluar');
  var cats = t === 'masuk' ? ['Penjualan manual', 'Modal pemilik', 'Lainnya'] : ['Belanja barang', 'Operasional', 'Listrik', 'Gaji', 'Ambil pemilik', 'Ongkir', 'Lainnya'];
  openModal('<h3>' + (existing ? 'Edit kas ' : 'Kas ') + t + '</h3><p class="msub">Catatan kas manual berkategori. Khusus Admin.</p>' +
    '<div class="formgrid">' +
      '<div><label class="f">Tanggal</label><input class="inp" id="kas-date" type="date" value="' + todayKey(new Date(existing ? existing.ts : Date.now())) + '"></div>' +
      '<div><label class="f">Kategori</label><select class="inp" id="kas-cat" style="width:100%">' + cats.map(function (c) { return '<option' + (existing && existing.category === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="f">Jumlah (Rp)</label><input class="inp" id="kas-amount" type="number" inputmode="numeric" min="0" value="' + (existing ? existing.amount : '') + '"></div>' +
      '<div><label class="f">Keterangan</label><input class="inp" id="kas-note" value="' + esc(existing ? existing.note || '' : '') + '" placeholder="Untuk apa / dari siapa"></div>' +
    '</div><div class="modal-actions"><button class="btn ghost" id="kas-cancel">Batal</button><button class="btn" id="kas-save">Simpan kas ' + t + '</button></div>');
  $('#kas-cancel').onclick = closeModal;
  $('#kas-save').onclick = function () {
    var amount = Math.round(parseFloat($('#kas-amount').value) || 0);
    if (!(amount > 0)) { toast('Jumlah belum diisi.'); return; }
    if (!$('#kas-date').value) { toast('Tanggal belum diisi.'); return; }
    var data = existing || { id: uid('kas'), source: 'manual' };
    var oldText = existing ? existing.category + ' ' + C.fmtRp(existing.amount) : '';
    data.ts = new Date($('#kas-date').value + 'T12:00:00').getTime();
    data.type = t; data.category = $('#kas-cat').value; data.amount = amount;
    data.note = $('#kas-note').value.trim(); data.by = session.user.name;
    if (!existing) state.cashEntries.unshift(data);
    audit((existing ? 'Edit kas ' : 'Kas ') + t + ' manual', (oldText ? oldText + ' → ' : '') + data.category + ' ' + C.fmtRp(amount) + (data.note ? ' · ' + data.note : ''));
    save(); closeModal(); view = 'pembukuan'; pembukuanTab = 'kas'; renderApp();
    toast('Kas ' + t + ' ' + C.fmtRp(amount) + ' tercatat.');
  };
}
function deleteCash(x) {
  if (!x) return;
  if (!can('kas')) { denyPembukuan(); return; }
  if (!confirm('Hapus catatan kas ' + x.type + ' ' + x.category + ' ' + C.fmtRp(x.amount) + '?')) return;
  state.cashEntries = state.cashEntries.filter(function (y) { return y !== x; });
  state.deletedCashIds = (state.deletedCashIds || []).concat([x.id]);
  audit('Hapus kas ' + x.type + ' manual', x.category + ' ' + C.fmtRp(x.amount) + (x.note ? ' · ' + x.note : ''));
  save(); renderApp(); toast('Catatan kas dihapus.');
}

/* Shortcut sekarang di Pengaturan, bukan menu sidebar sendiri (Ryan
   29 Des 2026). Setting per perangkat lama tetap dipakai, label di
   tombol aksi ikut setting. Kasir tetap bisa membuka kategori ini
   walau kategori Pengaturan lain terkunci untuknya. */
function shortcutRows() {
  return [['dashboard','Dashboard'],['kasir','Kasir'],['barang','Barang & Stok'],['pelanggan','Pelanggan'],['hutang','Buku Hutang'],['pembukuan','Pembukuan (Admin)'],['laporan','Laporan'],['karyawan','Karyawan & Role'],['pengaturan','Pengaturan'],['shortcut','Pengaturan → Shortcut'],['riwayat','Riwayat Update'],['cari','Cari barang'],['bayar','Bayar di kasir'],['kosongkan','Kosongkan keranjang'],['tahan','Tahan bill'],['gantipelanggan','Ganti pelanggan'],['scan','Scan kamera'],['refresh','Refresh kasir'],['tema','Tema terang/gelap'],['barangbaru','Barang baru'],['pelangganbaru','Pelanggan baru'],['karyawanbaru','Karyawan baru'],['gantikasir','Ganti kasir'],['keluar','Keluar']];
}
function shortcutSettingsHtml() {
  var sc = scMap(), rows = shortcutRows();
  return '<div class="card" id="set-shortcut"><h3>Shortcut Keyboard</h3><div class="csub">Klik Ubah lalu pencet kombinasi tombol baru. Tersimpan di perangkat ini, label di tombol aksi ikut berubah.</div>' +
  rows.filter(function(r){ return sc[r[0]]; }).map(function (r) { return '<div style="display:flex;gap:14px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line);flex-wrap:wrap"><b style="min-width:120px">' + esc(sc[r[0]]) + '</b><span style="flex:1;min-width:150px">' + r[1] + '</span><button class="btn ghost sm" data-scedit="' + r[0] + '">Ubah</button><button class="btn ghost sm" data-scdel="' + r[0] + '" title="Hapus shortcut ini">Hapus</button></div>'; }).join('') +
  '<div style="display:flex;gap:10px;align-items:center;margin-top:16px;flex-wrap:wrap"><select class="inp" id="sc-addsel" style="width:260px;max-width:100%">' + rows.map(function(r){ return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join('') + '</select><button class="btn sm" id="sc-add">+ Tambah shortcut</button>' +
  '<button class="btn ghost sm" id="sc-reset">Kembalikan default</button></div>' +
  '<h3 style="margin-top:22px">Tetap</h3>' +
  [['Arrow atas/bawah','Pilih pelanggan, barang, satuan, tombol popup'],['Enter','Pilih yang tersorot / lanjut'],['Angka 1 – 9','Pilih satuan di popup satuan'],['Ctrl + Enter','Tombol utama popup'],['Tab / Shift + Tab','Pindah kolom'],['Esc','Tutup popup'],['Alt + 1 – 9','Pindah menu urutan 1 sampai 9']]
  .map(function (r) { return '<div style="display:flex;gap:14px;padding:9px 0;border-bottom:1px solid var(--line);flex-wrap:wrap"><b style="min-width:150px">' + r[0] + '</b><span>' + r[1] + '</span></div>'; }).join('') +
  '<p style="color:var(--mut);line-height:1.7">Hindari shortcut Chrome seperti Ctrl+T, Ctrl+W, Ctrl+R, F5, F11, F12.</p></div>';
}
function bindShortcutSettings() {
  $$('[data-scedit]').forEach(function (b) { b.onclick = function () { window.__scCapture = b.dataset.scedit; b.textContent = 'Pencet tombol baru…'; toast('Pencet kombinasi tombol baru untuk ' + b.dataset.scedit + '.'); }; });
  $$('[data-scdel]').forEach(function (b) { b.onclick = function () { if (!confirm('Hapus shortcut ini?')) return; var m = scMap(); m[b.dataset.scdel] = ''; localStorage.setItem('rgc-shortcuts', JSON.stringify(m)); pengaturanCat = 'set-shortcut'; renderApp(); toast('Shortcut dihapus.'); }; });
  var add = $('#sc-add'); if (add) add.onclick = function () { var sel = $('#sc-addsel'); if (!sel) return; window.__scCapture = sel.value; toast('Pencet kombinasi tombol untuk shortcut baru.'); };
  var reset = $('#sc-reset'); if (reset) reset.onclick = function () { localStorage.removeItem('rgc-shortcuts'); pengaturanCat = 'set-shortcut'; renderApp(); toast('Shortcut kembali default.'); };
}
/* Fitur On/Off khusus Admin (Ryan 29 Des 2026). Yang disaklar hanya
   fitur tambahan; inti (login, kasir, keranjang, bayar tunai, barang,
   pelanggan, laporan dasar, riwayat, update) sengaja TIDAK disaklar
   supaya toko tidak bisa terkunci dari alur jualan. OFF tidak menghapus
   data lama; ON lagi data utuh. */
var FEATURE_ROWS = [
  ['kas', 'Kas Masuk/Keluar', 'Tab kas di Pembukuan + pencatatan kas dari penjualan, bayar hutang, dan nota. OFF: tab hilang, transaksi tidak mencatat kas, data kas lama tetap tersimpan.'],
  ['nota', 'Pembukuan Nota', 'Tab Nota Pembelian di Pembukuan. OFF: tab hilang, nota lama tetap tersimpan.'],
  ['poin', 'Poin loyalitas', 'Kolom poin pelanggan + poin bertambah tiap transaksi. Poin lama tidak dihapus.'],
  ['promo', 'Promo di keranjang', 'Pilihan promo % di keranjang kasir.'],
  ['diskon', 'Diskon di keranjang', 'Kolom diskon Rp di keranjang kasir.'],
  ['split', 'Split pembayaran', 'Bayar gabungan dua metode.'],
  ['hutang', 'Hutang baru', 'Metode Hutang + sisa bayar jadi hutang. Buku Hutang lama tetap bisa dibuka untuk menagih/menerima bayaran.'],
  ['scanKamera', 'Scan kamera', 'Tombol Scan kamera di Kasir. Scanner barcode fisik tetap jalan.'],
  ['fotoBarang', 'Foto barang', 'Kolom foto di form barang. Foto lama tidak dihapus.'],
  ['peringatanStok', 'Peringatan stok', 'Peringatan barang di bawah stok minimum. Jualan tidak pernah diblokir.'],
  ['kotakLunas', 'Kotak LUNAS struk', 'Kotak [ LUNAS ] di struk bila lunas.'],
  ['backupBulanan', 'Pengingat backup bulanan', 'Popup pengingat Admin unduh backup tiap bulan. Backup manual tetap bisa kapan saja.']
];
function featureSettingsHtml() {
  var f = ensureFeatures(state.store);
  return '<div class="card" id="set-fitur"><h3>Fitur On/Off</h3><div class="csub">Khusus Admin. Matikan fitur tambahan yang tidak dipakai toko ini. Data lama tidak dihapus, dinyalakan lagi data utuh.</div>' +
    FEATURE_ROWS.map(function (r) {
      return '<label style="display:flex;gap:12px;align-items:flex-start;padding:11px 0;border-bottom:1px solid var(--line);cursor:pointer">' +
        '<input type="checkbox" data-feature="' + r[0] + '"' + (f[r[0]] ? ' checked' : '') + ' style="width:20px;height:20px;margin-top:2px;flex:none">' +
        '<span style="flex:1;min-width:0"><b>' + r[1] + '</b> <span class="tag ' + (f[r[0]] ? '' : 'amber') + '">' + (f[r[0]] ? 'ON' : 'OFF') + '</span><br>' +
        '<span style="color:var(--mut);font-size:13px;line-height:1.55">' + r[2] + '</span></span></label>';
    }).join('') +
    '<p style="color:var(--mut);line-height:1.7">Tidak disaklar (inti toko): login, Kasir, keranjang, bayar tunai, Barang &amp; Stok, Pelanggan, Laporan dasar, Riwayat Update, dan pembaruan aplikasi — mematikan itu bisa mengunci toko dari jualan.</p></div>';
}
function setFeature(key, on) {
  if (!session || session.user.role !== 'Admin') { toast('Fitur On/Off hanya untuk Admin.'); return; }
  var f = ensureFeatures(state.store);
  if (!!f[key] === !!on) return;
  f[key] = !!on;
  var legacy = { poin: 'showPoints', promo: 'showPromo', diskon: 'showDiskon', peringatanStok: 'lowStockWarn', kotakLunas: 'showLunas' };
  if (legacy[key]) state.store[legacy[key]] = !!on;
  if (key === 'split' || key === 'hutang') {
    var m = key === 'split' ? 'Split' : 'Hutang';
    var pm = (state.store.payMethods || ['Tunai']).slice();
    if (on && pm.indexOf(m) < 0) pm.push(m);
    if (!on) pm = pm.filter(function (x) { return x !== m; });
    if (!pm.length) pm = ['Tunai'];
    state.store.payMethods = pm;
  }
  if (key === 'kas') {
    state.cashOffPeriods = state.cashOffPeriods || [];
    if (!on && !state.cashOffPeriods.some(function (x) { return !x.to; })) state.cashOffPeriods.push({ from: Date.now(), to: null });
    if (on) state.cashOffPeriods.forEach(function (x) { if (!x.to) x.to = Date.now(); });
  }
  state.store.settingsUpdatedAt = Math.max(Date.now(), (state.store.settingsUpdatedAt || 0) + 1);
  try { localStorage.setItem('rgc-settings-backup', JSON.stringify(state.store)); } catch (e) {}
  var row = FEATURE_ROWS.filter(function (r) { return r[0] === key; })[0];
  audit('Ubah fitur on/off', (row ? row[1] : key) + ' → ' + (on ? 'ON' : 'OFF'));
  save();
  pengaturanCat = 'set-fitur'; renderApp();
  toast((row ? row[1] : key) + ' sekarang ' + (on ? 'ON' : 'OFF') + '.');
}

function changelogHtml() {
  var versi = [
    ['beta 2.1.1', '29 Desember 2026', ['Foto nota bisa diambil dengan Kamera langsung atau galeri, sesudah itu AI membaca otomatis dan hasil tetap dicek Admin sebelum disimpan.', 'Tampilan Pembukuan lebih sederhana: AI TERSAMBUNG.']],
    ['beta 2.1.0', '29 Desember 2026', ['Pembukuan tersambung AI: foto nota dibaca otomatis, hasil tetap dicek Admin sebelum disimpan.', 'Tampilan login diperbaiki dan daftar akun demo dihilangkan.', 'Tampilan semua role (Admin/Manager/Kasir) di HP, tablet, dan PC dirapikan — tombol tidak kepotong lagi.', 'Isi terkecil satuan baru default 1.', 'Changelog ini ditambahkan di Pengaturan.']],
    ['beta 2.0.0', '29 Desember 2026', ['Nama aplikasi menjadi RGC POS dengan ikon baru hijau gelap.', 'Hutang wajib nama pelanggan, shortcut hanya di PC, fitur bisa di-on/off Admin.', 'Nota pembelian sama seperti Kasir, barang baru dari nota masuk database barang.', 'Daftar barang/pelanggan lebih rapat, ikon menu lebih mudah dibedakan.']],
    ['1.0.14', '29 Desember 2026', ['Status printer USB di PC terbaca benar: tersambung dan namanya tampil.']],
    ['1.0.13', '29 Desember 2026', ['Menu Pembukuan khusus Admin: nota pembelian dan kas masuk/keluar.', 'Kasir kembali popup cari barang + keranjang penuh satu layar.']],
    ['1.0.12', '29 Desember 2026', ['Label shortcut di kanan tombol, tab Riwayat Update digabung lebih ringkas.']],
    ['1.0.11', '29 Desember 2026', ['Simpan data lebih awet dan sinkron antar perangkat lebih aman.', 'Popup update: Update sekarang / Nanti, tidak restart tiba-tiba.', 'Riwayat, laporan, dan cetak struk PC diperbaiki.']],
    ['1.0.10', '28 Desember 2026', ['Printer Bluetooth Android terbukti jalan, auto-update PC terbukti.']],
    ['1.0.0 – 1.0.9', '27–28 Desember 2026', ['Kasir multi-satuan, stok, pelanggan, buku hutang, laporan, karyawan & role, struk thermal 58/80mm, scanner, dan aplikasi PC/Android.']]
  ];
  return '<div class="card" id="set-changelog"><h3>Changelog — Riwayat Versi</h3><div class="csub">Versi sekarang: <b>RGC POS beta 2.1.1</b> · semua role boleh melihat</div>' +
    versi.map(function (v) {
      return '<div style="border-top:1px solid var(--line);padding:12px 0"><b style="font-size:16px">' + v[0] + '</b> <span style="color:var(--mut);font-size:13px">· ' + v[1] + '</span><ul style="margin:8px 0 0;padding-left:20px;line-height:1.65">' +
        v[2].map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>';
    }).join('') + '</div>';
}
/* ---------------- pengaturan ---------------- */
function vPengaturan() {
  var s = state.store;
  if (!can('pengaturan')) {
    /* Kasir: Changelog selalu boleh dilihat; Shortcut hanya di PC. */
    $('#main').innerHTML = topbar('Pengaturan', isPcShortcutDevice() ? 'Shortcut keyboard perangkat ini dan changelog. Kategori lain khusus Manager/Admin.' : 'Changelog versi aplikasi. Pengaturan lain khusus Manager/Admin.') +
      '<div class="grid cols2">' + (isPcShortcutDevice() ? shortcutSettingsHtml() : '') + changelogHtml() + '</div>';
    if (isPcShortcutDevice()) bindShortcutSettings();
    return;
  }
  $('#main').innerHTML = topbar('Pengaturan', 'Pilih kategori pengaturan di bawah. Setiap perubahan langsung tersimpan otomatis.') +
   '<div style="display:flex;gap:8px;flex-wrap:wrap;padding-bottom:14px">' +
  [['set-toko','Toko & Struk'],['set-kasir','Kasir & Pembayaran'],['set-printer','Printer']].concat(isPcShortcutDevice() ? [['set-shortcut','Shortcut']] : []).concat(session.user.role === 'Admin' ? [['set-fitur','Fitur On/Off'],['set-portal','Pembukuan & AI']] : []).concat([['set-data','Data & Backup'],['set-panduan','Panduan'],['set-changelog','Changelog']]).map(function (c) {
    return '<button class="btn ghost sm" data-setcat="' + c[0] + '" style="flex:none">' + c[1] + '</button>';
  }).join('') + '</div>' +
  '<div class="grid cols2"><div class="card" id="set-toko"><h3>Toko & Struk</h3><div class="csub">Tampil di kepala dan kaki struk</div>' +
    '<div class="formgrid"><div class="full"><label class="f">Nama toko</label><input class="inp" id="st-name" value="' + esc(s.name) + '"></div>' +
    '<div class="full"><label class="f">Alamat</label><input class="inp" id="st-addr" value="' + esc(s.address) + '"></div>' +
    '<div class="full"><label class="f">Tulisan tambahan kepala struk (bebas)</label><input class="inp" id="st-header" value="' + esc(s.headerNote || '') + '" placeholder="Promo, slogan, jam buka, WA toko…"></div>' +
    '<div><label class="f">Ukuran printer thermal (layout fix)</label><select class="inp" id="st-paper" style="width:100%"><option value="58"' + (s.paper === '58' ? ' selected' : '') + '>58mm — 32 karakter/baris</option><option value="80"' + (s.paper === '80' ? ' selected' : '') + '>80mm — 48 karakter/baris</option></select></div>' +
    '<div class="full"><label class="f">Kaki struk (bebas, boleh banyak baris)</label><textarea class="inp" id="st-footer" rows="3">' + esc(s.footer) + '</textarea></div>' +
    '<div class="full"><label class="f">Peringatan stok mau habis (opsional)</label><select class="inp" id="st-lowwarn" style="width:100%">' +
      '<option value="0"' + (!s.lowStockWarn ? ' selected' : '') + '>Mati — stok kurang/nol tidak diperingatkan, jualan tidak diblokir</option>' +
      '<option value="1"' + (s.lowStockWarn ? ' selected' : '') + '>Nyala — tampilkan peringatan barang di bawah minimum</option></select></div>' +
    '<div><label class="f">Font struk (thermal)</label><select class="inp" id="st-font" style="width:100%"><option value="A"' + ((s.receiptFont||'A')==='A'?' selected':'') + '>Font A — standar, lebih besar</option><option value="B"' + (s.receiptFont==='B'?' selected':'') + '>Font B — kecil, muat lebih banyak</option></select></div>' +
    '<div><label class="f">Ukuran huruf struk</label><select class="inp" id="st-fontsize" style="width:100%">' + [['normal','Normal'],['big','Besar (tinggi 2x)'],['double','Sangat besar (2x2)']].map(function(o){return '<option value="'+o[0]+'"'+((s.receiptSize||'normal')===o[0]?' selected':'')+'>'+o[1]+'</option>';}).join('') + '</select></div>' +
    '<div><label class="f">Tebal (bold) nama toko & total</label><select class="inp" id="st-bold" style="width:100%"><option value="1"' + (s.receiptBold!==false?' selected':'') + '>Bold — ya</option><option value="0"' + (s.receiptBold===false?' selected':'') + '>Biasa</option></select></div>' +
    '<div><label class="f">Kotak LUNAS di struk</label><select class="inp" id="st-lunas" style="width:100%"><option value="0"' + (!s.showLunas ? ' selected' : '') + '>Tidak tampil</option><option value="1"' + (s.showLunas ? ' selected' : '') + '>Tampil bila lunas</option></select></div>' +
    '<div><label class="f">Subtotal di struk</label><select class="inp" id="st-subtotal" style="width:100%"><option value="1"' + (s.showSubtotal !== false ? ' selected' : '') + '>Tampil</option><option value="0"' + (s.showSubtotal === false ? ' selected' : '') + '>Sembunyi</option></select></div>' +
    '<div class="full"><label class="f">Tulisan struk yang dibuat bold</label><div style="display:flex;gap:14px;flex-wrap:wrap">' +
    [['Subtotal','Subtotal'],['TOTAL','TOTAL'],['Bayar','Bayar'],['Kembali','Kembali'],['Hutang','Hutang']].map(function (o) { return '<label style="display:flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" data-boldset="' + o[0] + '"' + ((s.boldLines||['Subtotal','TOTAL','Bayar','Kembali','Hutang']).indexOf(o[0]) >= 0 ? ' checked' : '') + '> ' + o[1] + '</label>'; }).join('') + '</div></div>' +
    '<div><label class="f">Garis bawah (underline) kaki struk</label><select class="inp" id="st-underline" style="width:100%"><option value="0"' + (!s.receiptUnderline?' selected':'') + '>Tidak</option><option value="1"' + (s.receiptUnderline?' selected':'') + '>Underline — ya</option></select></div>' +
    '</div></div>' +
  '<div class="card" id="set-kasir"><h3>Kasir & Pembayaran</h3><div class="csub">Yang tampil di keranjang dan saat bayar</div><div class="formgrid">' +
    '<div><label class="f">Poin loyalitas pelanggan</label><select class="inp" id="st-showpoints" style="width:100%"><option value="0"' + (!s.showPoints?' selected':'') + '>Mati — tidak ditampilkan (default)</option><option value="1"' + (s.showPoints?' selected':'') + '>Nyala — poin tampil & bertambah tiap transaksi</option></select></div>' +
    '<div><label class="f">Promo di keranjang kasir</label><select class="inp" id="st-showpromo" style="width:100%"><option value="0"' + (!s.showPromo?' selected':'') + '>Mati — tidak ditampilkan (bersih)</option><option value="1"' + (s.showPromo?' selected':'') + '>Nyala — tampilkan pilihan promo %</option></select></div>' +
    '<div><label class="f">Diskon (Rp) di keranjang kasir</label><select class="inp" id="st-showdiskon" style="width:100%"><option value="0"' + (!s.showDiskon?' selected':'') + '>Mati — tidak ditampilkan (bersih)</option><option value="1"' + (s.showDiskon?' selected':'') + '>Nyala — tampilkan kolom diskon Rp</option></select></div>' +
    '<div class="full"><label class="f">Metode pembayaran yang ditampilkan</label><div style="display:flex;gap:14px;flex-wrap:wrap">' +
    ['Tunai','QRIS','Transfer','Hutang','Split'].map(function (m) { return '<label style="display:flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" data-payset="' + m + '"' + ((s.payMethods||['Tunai']).indexOf(m) >= 0 ? ' checked' : '') + '> ' + m + '</label>'; }).join('') + '</div></div>' +
    '<div><label class="f">Pajak penjualan (%)</label><input class="inp" id="st-tax" type="number" step="any" min="0" value="' + (s.taxPct || 0) + '"></div></div>' +
    '</div></div>' +
  '<div class="card" id="set-savebar"><div class="demo-note" style="margin:0">Isi tulisan struk bebas ditambah apa pun. Tapi <b>layout fix per ukuran</b>: 58mm = 32 karakter, 80mm = 48 karakter, garis tepi terkunci dan tidak bisa dicustom. Tulisan yang melebihi lebar otomatis turun ke baris bawah di dalam batas itu.</div>' +
    '<div style="height:16px"></div>' +
    '<button class="btn ghost" id="st-test">Tes struk</button></div>' +
  '<div class="card" id="set-versi"><h3>Versi & Pembaruan</h3><div class="csub">RGC POS <span id="st-version">beta 2.1.1</span></div><button class="btn" id="st-checkupdate">Cek pembaruan</button> <span id="st-updatemsg" style="color:var(--mut)"></span></div>' +
  '<div class="card" id="set-printer"><h3>Printer</h3><div class="csub">' + (window.rgcNative ? 'Aplikasi Windows: cetak diam ke printer Windows (POS-58 / Epson), tanpa pairing, tanpa dialog.' : androidPrinter ? 'Aplikasi Android: printer Bluetooth langsung (classic/SPP + BLE), tanpa dialog. Pasangkan printer dulu di Pengaturan Bluetooth HP/tablet.' : 'HP/tablet: printer Bluetooth langsung tanpa dialog.') + ' Kertas ' + (s.paper || '58') + 'mm.</div>' +
    (window.rgcNative ? '<p style="line-height:1.7;margin-top:0"><b>Status: <span id="st-printerstatus">' + esc(printerStatusText().replace('Printer: ', '')) + '</span></b><br>Printer Windows (POS-58/Epson/USB) dibaca otomatis dari daftar printer Windows, sama dengan yang dipakai mencetak. Colok printer USB lalu status berubah sendiri.</p><button class="btn" id="st-test2">Tes cetak</button><input type="hidden" id="st-method" value="browser"><input type="hidden" id="st-ip" value="' + esc(s.printerIp || '') + '">' :
    '<p style="line-height:1.7;margin-top:0"><b>Status: ' + esc(printerStatusText().replace('Printer: ', '')) + '</b></p>' +
    '<button class="btn" id="st-bt">Sambungkan Bluetooth</button> <button class="btn ghost" id="st-test2">Tes cetak</button>' +
    '<input type="hidden" id="st-method" value="bluetooth"><input type="hidden" id="st-ip" value="' + esc(s.printerIp || '') + '">') +
    '</div>' +
  (isPcShortcutDevice() ? shortcutSettingsHtml() : '') +
  (session.user.role === 'Admin' ? featureSettingsHtml() : '') +
  (session.user.role === 'Admin' ? '<div class="card" id="set-portal"><h3>Pembukuan &amp; AI</h3><div class="csub">Khusus Admin.</div>' +
    '<p style="line-height:1.7;margin-top:0"><b>' + esc(portalStatusText()) + '</b></p>' +
    '<p style="color:var(--mut);line-height:1.7">Foto nota dibaca otomatis, jumlah × harga divalidasi, total tidak cocok ditandai Perlu cek. Hasil selalu dicek Admin dulu sebelum masuk pembukuan, tidak pernah tersimpan otomatis.</p>' +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px">' + (portalReady() ? '<button class="btn ghost" id="portal-clear">Putuskan AI di perangkat ini</button>' : '<button class="btn" id="portal-save">Sambungkan AI</button>') + '</div></div>' : '') +
  '<div class="card" id="set-data"><h3>Data & Backup</h3><div class="csub">Data toko milik klien, bukan disandera aplikasi</div>' +
    '<p style="line-height:1.7;margin-top:0">Backup otomatis tersinkron ke cloud (Firestore) setiap ada perubahan saat online. Unduh salinan lengkap kapan saja:</p>' +
    '<button class="btn" id="st-backup">Unduh backup semua data (JSON)</button> ' +
    '<button class="btn ghost" id="st-restore">Pulihkan dari file backup</button>' +
    '<input type="file" id="st-restorefile" accept=".json" style="display:none">' +
    '</div>' +
  '<div class="card" id="set-panduan"><h3>Panduan</h3><div class="csub">Cara pakai singkat</div>' +
    '<p style="line-height:1.7;margin-top:0">Cara pakai singkat: <b>Kasir</b> cari barang lewat popup/scan lalu Bayar · <b>Pembukuan</b> (Admin) foto nota pembelian, cek, simpan, kas masuk/keluar di dalamnya ' + (isPcShortcutDevice() ? '· <b>Pengaturan → Shortcut</b> atur tombol keyboard (PC saja) ' : '') + '· <b>Barang &amp; Stok</b> atur satuan, harga, dan modal · <b>Buku Hutang</b> catat kasbon dan pembayaran · <b>Laporan</b> omzet/laba, kalender tanggal, cetak PDF · <b>Pengaturan</b> tulisan struk, metode bayar, dan printer · <b>Riwayat Update</b> siapa mengubah apa.</p>' +
    (state.auditLog && state.auditLog.length ? '<div style="height:18px"></div><h3>Catatan keamanan</h3><div class="csub">Pembatalan, retur, penyesuaian stok — siapa & kapan</div><div style="line-height:1.8">' +
      state.auditLog.slice(0,8).map(function(a){ return dateText(a.ts) + ' · <b>' + esc(a.action) + '</b> ' + esc(a.detail) + ' oleh ' + esc(a.by); }).join('<br>') + '</div>' : '') +
    '</div>' + changelogHtml() + '</div>';
  var pv = document.createElement('div');
  pv.id = 'set-preview'; pv.innerHTML = '<div style="height:16px"></div><div class="card"><h3>Preview struk — persis hasil cetak</h3><div class="csub">Kiri 58mm (32 karakter), kanan 80mm (48 karakter). Berubah langsung saat tulisan diedit.</div>' +
    '<div style="margin-bottom:12px"><label class="f">Contoh preview</label><select class="inp" id="pv-mode" style="width:220px"><option value="lunas">Lunas (bayar lebih, ada kembalian)</option><option value="hutang">Hutang (bayar sebagian)</option><option value="hutangpenuh">Hutang penuh (belum bayar)</option></select></div>' +
    '<div style="display:flex;gap:22px;flex-wrap:wrap;align-items:flex-start"><div><label class="f">58mm · fix 32 karakter</label><pre class="receipt w58" id="pv58"></pre></div>' +
    '<div><label class="f">80mm · fix 48 karakter</label><pre class="receipt w80" id="pv80"></pre></div></div></div>';
  $('#main').appendChild(pv);
  function renderPreview() {
    var store = { name: $('#st-name').value, address: $('#st-addr').value, headerNote: $('#st-header').value, footer: $('#st-footer').value, showSubtotal: $('#st-subtotal').value === '1', showLunas: $('#st-lunas').value === '1' };
    var sample = { id: 'TRX-0001', dateText: '27/12 09:00', cashier: session.user.name, customer: 'Warung Bu Tini',
      lines: [{ name: 'Rokok Kretek 12', unit: 'press', qty: 1, price: 155000 }, { name: 'Gula Pasir', unit: 'kilo', qty: 2, price: 17500 }],
      subtotal: 190000, discount: 0, tax: 0, total: 190000,
      paid: $('#pv-mode').value === 'hutang' ? 100000 : ($('#pv-mode').value === 'hutangpenuh' ? 0 : 200000),
      method: $('#pv-mode').value === 'lunas' ? 'Tunai' : ($('#pv-mode').value === 'hutangpenuh' ? 'Hutang' : 'Split') };
    var fs = $('#st-fontsize').value, bold = $('#st-bold').value === '1', under = $('#st-underline').value === '1';
    [$('#pv58'), $('#pv80')].forEach(function(el){ el.style.fontSize = fs==='double'?'17px':(fs==='big'?'14.5px':'12.5px'); el.style.fontWeight = '400'; el.style.textDecoration = under?'underline':'none'; el.style.fontFamily = $('#st-font').value==='B'?'Consolas,monospace':'Courier New,monospace'; });
    [$('#pv58'), $('#pv80')].forEach(function(el){ var old = el.parentNode.querySelector('.pvlogo'); if (old) old.remove();
      if (false) { var im = document.createElement('img'); im.className='pvlogo'; im.src = logoData; im.style.cssText='display:block;margin:0 auto 6px;max-width:150px;max-height:70px;object-fit:contain;filter:grayscale(1)'; el.parentNode.insertBefore(im, el); } });
    var boldSet = $$('[data-boldset]').filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.boldset; });
    function pvHtml(txt) { return txt.split('\n').map(function (l) { return (bold && boldSet.some(function (k) { return l.indexOf(k) === 0; })) ? '<b>' + esc(l) + '</b>' : esc(l); }).join('\n'); }
    $('#pv58').innerHTML = pvHtml(C.escposReceipt(sample, store, 32));
    $('#pv80').innerHTML = pvHtml(C.escposReceipt(sample, store, 48));
  }
  ['st-name','st-addr','st-header','st-footer'].forEach(function(id){ $('#'+id).oninput = renderPreview; });
  ['st-font','st-fontsize','st-bold','st-underline','st-subtotal','st-lunas','pv-mode'].forEach(function(id){ $('#'+id).onchange = renderPreview; });
  $$('[data-boldset]').forEach(function (c) { c.onchange = renderPreview; });
  renderPreview();
  var logoData = s.logo || '', logoRaster = s.logoRaster || '';
  function showSetCat(cat) {
    ['set-toko','set-kasir','set-printer','set-shortcut','set-fitur','set-portal','set-data','set-panduan','set-changelog'].forEach(function (id) {
      var el = document.getElementById(id); if (el) el.style.display = id === cat ? '' : 'none';
    });
    var pvEl = document.getElementById('set-preview'); if (pvEl) pvEl.style.display = cat === 'set-toko' ? '' : 'none';
    ['set-savebar','set-versi'].forEach(function(id){ var e=document.getElementById(id); if(e) e.style.display = cat === 'set-toko' ? '' : 'none'; });
    pengaturanCat = cat;
    $$('[data-setcat]').forEach(function (x) { x.classList.toggle('ghost', x.dataset.setcat !== cat); });
  }
  $$('[data-setcat]').forEach(function (b) { b.onclick = function () { showSetCat(b.dataset.setcat); }; });
  bindShortcutSettings();
  $$('[data-feature]').forEach(function (c) { c.onchange = function () { setFeature(c.dataset.feature, c.checked); }; });
  if (session.user.role !== 'Admin') $$('#st-lowwarn,#st-lunas,#st-showpoints,#st-showpromo,#st-showdiskon,[data-payset]').forEach(function (el) { el.disabled = true; el.title = 'Khusus Admin — Pengaturan → Fitur On/Off'; });
  var __ps = $('#portal-save'); if (__ps) __ps.onclick = function () { try { localStorage.removeItem('rgc-portal-off'); localStorage.removeItem('rgc-portal-url'); localStorage.removeItem('rgc-portal-key'); } catch (e) {} audit('AI nota disambungkan', 'AI tersambung di perangkat ini'); save(); pengaturanCat = 'set-portal'; renderApp(); toast('AI TERSAMBUNG di perangkat ini.'); };
  var __pc = $('#portal-clear'); if (__pc) __pc.onclick = function () { try { localStorage.setItem('rgc-portal-off','1'); localStorage.removeItem('rgc-portal-url'); localStorage.removeItem('rgc-portal-key'); } catch (e) {} audit('AI nota diputus', 'AI diputus dari perangkat ini'); save(); pengaturanCat = 'set-portal'; renderApp(); toast('AI diputus dari perangkat ini.'); };
  showSetCat(document.getElementById(pengaturanCat) ? pengaturanCat : 'set-toko');
  var __storeBefore = JSON.parse(JSON.stringify(state.store || {}));
  /* Simpan per-field: hanya field yang disentuh yang diubah, kategori
     tersembunyi tidak menimpa nilai baru dari perangkat lain. */
  var SET_FIELDS = {
    'st-name': ['name', function (v) { return v.trim() || 'RGC POS'; }, 'nama toko'],
    'st-addr': ['address', function (v) { return v.trim(); }, 'alamat'],
    'st-header': ['headerNote', function (v) { return v.trim(); }, 'kepala struk'],
    'st-footer': ['footer', function (v) { return v.trim(); }, 'kaki struk'],
    'st-paper': ['paper', function (v) { return v; }, 'ukuran kertas'],
    'st-ip': ['printerIp', function (v) { return v.trim(); }, 'IP printer'],
    'st-lowwarn': ['lowStockWarn', function (v) { return v === '1'; }, 'peringatan stok'],
    'st-font': ['receiptFont', function (v) { return v; }, 'font struk'],
    'st-fontsize': ['receiptSize', function (v) { return v; }, 'ukuran huruf struk'],
    'st-bold': ['receiptBold', function (v) { return v === '1'; }, 'bold struk'],
    'st-underline': ['receiptUnderline', function (v) { return v === '1'; }, 'garis bawah struk'],
    'st-lunas': ['showLunas', function (v) { return v === '1'; }, 'kotak LUNAS'],
    'st-subtotal': ['showSubtotal', function (v) { return v === '1'; }, 'subtotal struk'],
    'st-showpoints': ['showPoints', function (v) { return v === '1'; }, 'poin pelanggan'],
    'st-showpromo': ['showPromo', function (v) { return v === '1'; }, 'promo kasir'],
    'st-showdiskon': ['showDiskon', function (v) { return v === '1'; }, 'diskon kasir'],
    'st-tax': ['taxPct', function (v) { return Math.max(0, parseFloat(v) || 0); }, 'pajak %']
  };
  function saveSettings(ev) {
    var el = ev && ev.target;
    if (!el) return;
    var chg = [];
    function setKey(key, val, label) {
      var old = state.store[key];
      var so = Array.isArray(old) ? old.join(', ') : String(old == null ? '-' : old);
      var sn = Array.isArray(val) ? val.join(', ') : String(val == null ? '-' : val);
      if (so !== sn) chg.push(label + ' ' + so + ' → ' + sn);
      state.store[key] = val;
    }
    if (el.dataset && el.dataset.feature) return; /* ditangani setFeature */
    var __featKeys = ['lowStockWarn','showLunas','showPoints','showPromo','showDiskon'];
    if (session.user.role !== 'Admin' && ((el.dataset && el.dataset.payset) || (SET_FIELDS[el.id] && __featKeys.indexOf(SET_FIELDS[el.id][0]) >= 0))) { toast('Pengaturan fitur hanya untuk Admin.'); renderApp(); return; }
    if (el.dataset && el.dataset.payset) setKey('payMethods', $$('[data-payset]').filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.payset; }), 'metode bayar');
    else if (el.dataset && el.dataset.boldset) setKey('boldLines', $$('[data-boldset]').filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.boldset; }), 'baris tebal struk');
    else if (SET_FIELDS[el.id]) { var f = SET_FIELDS[el.id]; setKey(f[0], f[1](el.value), f[2]); }
    else return;
    /* Saklar lama di kategori lain tetap satu sumber dengan Fitur On/Off. */
    var __f = ensureFeatures(state.store);
    __f.poin = !!state.store.showPoints; __f.promo = !!state.store.showPromo; __f.diskon = !!state.store.showDiskon;
    __f.peringatanStok = !!state.store.lowStockWarn; __f.kotakLunas = !!state.store.showLunas;
    __f.split = (state.store.payMethods || []).indexOf('Split') >= 0;
    __f.hutang = (state.store.payMethods || []).indexOf('Hutang') >= 0;
    state.store.logoOn = false; state.store.logo = ''; state.store.logoRaster = '';
    state.store.settingsUpdatedAt = Math.max(Date.now(), (state.store.settingsUpdatedAt || 0) + 1);
    try { localStorage.setItem('rgc-settings-backup', JSON.stringify(state.store)); } catch (e) {}
    if (ev.type === 'change' && chg.length) audit('Ubah pengaturan', chg.join(' · '));
    save();
  }
  $$('#main input, #main select, #main textarea').forEach(function(el){ el.addEventListener('change', saveSettings); el.addEventListener('input', saveSettings); });
  if (window.rgcNative && window.rgcNative.appVersion) window.rgcNative.appVersion().then(function(v){ var e=$('#st-version'); if(e) e.textContent='v'+v; }); var __cu=$('#st-checkupdate'); if(__cu) __cu.onclick=function(){ var m=$('#st-updatemsg'); if(window.rgcNative && window.rgcNative.checkUpdate){ m.textContent='Mengecek…'; window.rgcNative.checkUpdate().then(function(r){ var ver=(r&&r.version)||($('#st-version')?$('#st-version').textContent.replace(/^v/,''):''); m.textContent = (r&&r.error) ? 'Gagal cek: '+r.error : (r&&r.update&&r.update!==ver ? 'Ada versi baru v'+r.update+' — mengunduh otomatis, tutup-buka aplikasi untuk memasang.' : 'Sudah versi terbaru v'+ver+'.'); }).catch(function(){ m.textContent='Gagal cek pembaruan.'; }); } else m.textContent='Web selalu versi terbaru — refresh halaman.'; };
  var __t2 = $('#st-test2'); if (__t2) __t2.onclick = function () { var __t = $('#st-test'); if (__t) __t.click(); };
  var __sttest = $('#st-test'); if (__sttest) __sttest.onclick = function () {
    showReceipt(state.txs[0] || { id: 'TES', ts: Date.now(), cashier: session.user.name, customer: '', lines: [{ name: 'Tes cetak', unit: 'piece', qty: 1, price: 1000, cost: 0 }], subtotal: 1000, discount: 0, total: 1000, paid: 1000, method: 'Tunai' });
  };
  var __stbackup = $('#st-backup'); if (__stbackup) __stbackup.onclick = function () {
    downloadFile('backup-rgc-pos-' + new Date().toISOString().slice(0,10) + '.json', JSON.stringify(state, null, 2), 'application/json'); try { localStorage.setItem('rgc-last-backup', String(Date.now())); } catch (e) {}
    audit('Unduh backup', 'backup JSON semua data'); save();
    toast('Backup semua data terunduh.');
  };
  var __strestore = $('#st-restore'); if (__strestore) __strestore.onclick = function () { var __rf = $('#st-restorefile'); if (__rf) __rf.click(); };
  var __strestorefile = $('#st-restorefile'); if (__strestorefile) __strestorefile.onchange = function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (txt) {
      try { var data = JSON.parse(txt); if (!data.products || !data.txs) throw new Error('format');
        state = data; ['heldBills','cashOuts','purchases','cashEntries','suppliers','purchaseOrders','auditLog','debts'].forEach(function(k){ if(!state[k]) state[k]=[]; }); if (!state.cashStartAt) state.cashStartAt = Date.now(); if (!state.cashOffPeriods) state.cashOffPeriods = []; ensureFeatures(state.store); cart = state.cartDraft || []; audit('Pulihkan backup', 'data diganti dari file backup'); save(); renderApp(); toast('Data dipulihkan dari backup.');
      } catch (e) { toast('File backup tidak valid.'); }
    });
  };
  var __stad = $('#st-autodetect'); if (__stad) __stad.onclick = function () {
    var box = $('#st-detected'); if (!box) return; box.innerHTML = 'Mencari perangkat yang pernah terdeteksi…';
    var jobs = [];
    if (navigator.bluetooth && navigator.bluetooth.getDevices) jobs.push(navigator.bluetooth.getDevices().then(function (ds) { return ds.map(function (d) { return 'Bluetooth: <b>' + esc(d.name || d.id) + '</b>'; }); }).catch(function(){ return []; }));
    if (navigator.usb && navigator.usb.getDevices) jobs.push(navigator.usb.getDevices().then(function (ds) { return ds.filter(function (d) { return !/keyboard|mouse|receiver|nemesis|umc|audio/i.test(d.productName || ''); }).map(function (d) { var n = d.productName || ('Vendor ' + d.vendorId); if (/micro-printer/i.test(n)) n = 'POS-58 (micro-printer)'; return 'USB: <b>' + esc(n) + '</b>'; }); }).catch(function(){ return []; }));
    Promise.all(jobs).then(function (res) {
      var found = [].concat.apply([], res);
      box.innerHTML = found.length ? 'Terdeteksi:<br>' + found.join('<br>') + '<br><span style="color:var(--mut)">Tap tombol sambungkan di bawah untuk pairing.</span>'
        : 'Belum ada printer terdeteksi di browser ini. Nyalakan printer, dekatkan, lalu tap <b>Printer: Terputus — tap untuk sambungkan</b> (Bluetooth) atau <b>Hubungkan printer USB</b>. Printer Bluetooth classic/SPP tidak bisa dipairing dari Chrome — itu batas browser, jalurnya cetak via browser/PC atau aplikasi Android nanti.';
    });
  };
  var methodSel = $('#st-method'); if (methodSel) { var localMethod = localStorage.getItem('rgc-printer-method'); if (localMethod) methodSel.value = localMethod; methodSel.onchange = function () { localStorage.setItem('rgc-printer-method', methodSel.value); state.store.printerMethod = methodSel.value; }; if (localMethod) state.store.printerMethod = localMethod; }
  var __stbt = $('#st-bt'); if (__stbt) __stbt.onclick = function () {
    if (androidPrinter) { connectAndroidPrinter(); return; }
    if (navigator.usb && navigator.usb.getDevices) {
      navigator.usb.getDevices().then(function (ds) {
        if (ds.length) { toast('Printer USB terdeteksi: ' + (ds[0].productName || 'USB') + ' — menyambungkan…'); connectUSBPrinter(); }
        else connectPrinter();
      }).catch(function () { connectPrinter(); });
    } else connectPrinter();
  };
  var __stusb = $('#st-usb'); if (__stusb) __stusb.onclick = connectUSBPrinter;
  var __streset = $('#st-reset'); if (__streset) __streset.onclick = function () {
    if (!confirm('Reset semua data ke contoh awal?')) return;
    state = seed(); cart = []; save(); renderApp(); toast('Data direset.');
  };
}

/* ---------------- split, retur, PO, opname, label, kas keluar ---------------- */
function splitModal(t) {
  if (!feat('split')) { toast('Fitur Split pembayaran sedang OFF di Pengaturan → Fitur On/Off.'); return; }
  var methods = ['Tunai','QRIS','Transfer'].concat(feat('hutang') ? ['Hutang'] : []);
  function opts(sel){ return methods.map(function(m){ return '<option' + (m===sel?' selected':'') + '>' + m + '</option>'; }).join(''); }
  openModal('<h3>Split payment</h3><p class="msub">Total <b>' + C.fmtRp(t.total) + '</b>. Contoh: belanja Rp800.000, bawa tunai Rp500.000, sisanya hutang/transfer. Isi jumlah pertama, sisanya otomatis.</p>' +
    '<div class="formgrid"><div><label class="f">Metode 1</label><select class="inp" id="sp-m1" style="width:100%">' + opts('Tunai') + '</select></div>' +
    '<div><label class="f">Jumlah 1 (Rp)</label><input class="inp" id="sp-a1" type="number" inputmode="numeric" value="' + Math.round(t.total/2) + '"></div>' +
    '<div><label class="f">Metode 2 (sisanya)</label><select class="inp" id="sp-m2" style="width:100%">' + opts(feat('hutang') ? 'Hutang' : 'Transfer') + '</select></div>' +
    '<div><label class="f">Jumlah 2 (Rp, otomatis)</label><input class="inp" id="sp-a2" type="number" inputmode="numeric" value="' + (t.total - Math.round(t.total/2)) + '"></div>' +
    '<div class="full"><label class="f">Nama pelanggan (wajib bila ada bagian hutang)</label><select class="inp" id="sp-customer" style="width:100%">' +
      '<option value="">Umum (tanpa nama)</option>' + (namaHutangSah() && !state.customers.some(function(c){ return c.name === cartMeta.customer; }) ? '<option selected>' + esc(cartMeta.customer) + '</option>' : '') + state.customers.filter(function(c){ return namaHutangSah(c.name); }).map(function(c){ return '<option' + (cartMeta.customer===c.name?' selected':'') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="sp-cancel">Batal</button><button class="btn" id="sp-go">Bayar split</button></div>');
  $('#sp-cancel').onclick = closeModal;
  $('#sp-a1').oninput = function(){ $('#sp-a2').value = Math.max(0, t.total - (Number(this.value) || 0)); };
  $('#sp-go').onclick = function () {
    var a1 = Number($('#sp-a1').value) || 0, a2 = Number($('#sp-a2').value) || 0;
    if (a1 + a2 !== t.total) { toast('Jumlah split harus sama dengan total ' + C.fmtRp(t.total) + '.'); return; }
    var hutangPart = ($('#sp-m1').value === 'Hutang' ? a1 : 0) + ($('#sp-m2').value === 'Hutang' ? a2 : 0);
    if (hutangPart > 0 && !namaHutangSah($('#sp-customer').value)) { tolakHutangTanpaNama(); return; }
    cartMeta.customer = $('#sp-customer').value;
    cartMeta.split = [{ method: $('#sp-m1').value, amount: a1 }, { method: $('#sp-m2').value, amount: a2 }];
    cartMeta.method = 'Split'; closeModal();
    var keep = cartMeta.method; cartMeta.method = 'Split';
    checkoutSplit(t);
  };
}
function checkoutSplit(t) {
  if (!feat('split')) { toast('Fitur Split pembayaran sedang OFF di Pengaturan → Fitur On/Off.'); return; }
  if (!feat('hutang') && (cartMeta.split || []).some(function (x) { return x.method === 'Hutang' && x.amount > 0; })) { toast('Fitur Hutang sedang OFF di Pengaturan → Fitur On/Off.'); return; }
  var __hutangAwal = (cartMeta.split || []).filter(function(x){ return x.method === 'Hutang'; }).reduce(function(a,x){ return a + x.amount; }, 0);
  if (__hutangAwal > 0 && !namaHutangSah()) return tolakHutangTanpaNama();
  cart.forEach(function (l) { var pr = findProduct(l.productId); if (pr && pr.trackStock) C.deduct(pr, { factor: l.factor }, l.qty); });
  var tx = { id: notaId(), ts: Date.now(), cashier: session.user.name, customer: cartMeta.customer,
    lines: JSON.parse(JSON.stringify(cart)), subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total, paid: t.total, method: 'Split', split: cartMeta.split };
  state.txs.unshift(tx); queueTx(tx);
  audit('Transaksi baru (split)', tx.id + ' · pelanggan ' + (tx.customer || 'Umum') + ' · subtotal ' + C.fmtRp(tx.subtotal) + ' · diskon ' + C.fmtRp(tx.discount || 0) + ' · total ' + C.fmtRp(tx.total) + ' · ' + (cartMeta.split || []).map(function (x) { return x.method + ' ' + C.fmtRp(x.amount); }).join(' + ') + ' · isi: ' + tx.lines.map(lineText).join(', '));
  var hutangPart = (cartMeta.split || []).filter(function(x){ return x.method === 'Hutang'; }).reduce(function(a,x){ return a + x.amount; }, 0);
  if (hutangPart > 0) {
    var cust = state.customers.filter(function (c) { return c.name === cartMeta.customer; })[0];
    state.debts.unshift({ id: uid('h'), customerId: cust ? cust.id : '', customer: cartMeta.customer || 'Umum', amount: hutangPart, note: tx.id + ' (split)', ts: Date.now(), payments: [] });
  }
  if (state.store.showPoints && cartMeta.customer) { var pc = state.customers.filter(function(c){ return c.name === cartMeta.customer; })[0]; if (pc) { var __pts2 = Math.floor(t.total / 10000); pc.points = (pc.points || 0) + __pts2; if (__pts2) audit('Poin pelanggan', pc.name + ' · +' + __pts2 + ' poin · total ' + pc.points + ' poin · nota ' + tx.id); } }
  cart = []; cartMeta = { customer: '', asked: false, discount: 0, discountPct: 0, method: 'Tunai', paid: '' };
  save(); renderCart(); autoPrintReceipt(tx);
}
function askManagerPin(judul, cb) {
  openModal('<h3>' + judul + '</h3><p class="msub">Perlu persetujuan Manager/Admin. Masukkan password manager.</p>' +
    '<label class="f">Password manager</label><input class="inp" id="pin-mgr" type="password" autocomplete="off">' +
    '<div class="modal-actions"><button class="btn ghost" id="pin-cancel">Batal</button><button class="btn" id="pin-ok">Setujui</button></div>');
  $('#pin-cancel').onclick = closeModal;
  $('#pin-ok').onclick = function () {
    var v = $('#pin-mgr').value;
    var ok = state.users.some(function(u){ return (u.role === 'Manager' || u.role === 'Admin') && u.password === v; });
    if (!ok) { toast('Password manager salah.'); return; }
    closeModal(); cb();
  };
}
function returTx(tx) {
  if (!can('diskonBesar')) { askManagerPin('Retur nota ' + tx.id, function(){ doReturTx(tx); }); return; }
  doReturTx(tx);
}
function doReturTx(tx) {
  if (!confirm('Retur nota ' + tx.id + ' senilai ' + C.fmtRp(tx.total) + '? Stok kembali, uang dikembalikan ke pelanggan.')) return;
  tx.lines.forEach(function (l) { var pr = findProduct(l.productId); if (pr) pr.stockBase += l.factor * l.qty; });
  tx.returned = true;
  var rtx = { id: 'RET-' + (++state.seq), ts: Date.now(), cashier: session.user.name, customer: tx.customer,
    lines: tx.lines.map(function(l){ var c = JSON.parse(JSON.stringify(l)); c.qty = -c.qty; return c; }),
    subtotal: -tx.subtotal, discount: -tx.discount, tax: -(tx.tax || 0), total: -tx.total, paid: -tx.total, method: 'Retur', note: 'Retur ' + tx.id };
  state.txs.unshift(rtx); audit('Retur nota', tx.id + ' · pelanggan ' + (tx.customer || 'Umum') + ' · senilai ' + C.fmtRp(tx.total) + ' · isi: ' + tx.lines.map(function (l) { return l.name + ' ' + C.fmtQty(l.qty) + ' ' + l.unit; }).join(', ')); save(); closeModal(); renderApp();
  toast('Retur ' + tx.id + ' tercatat. Stok kembali, refund ' + C.fmtRp(tx.total) + '.');
}
function poForm() {
  openModal('<h3>Purchase order ke supplier</h3><p class="msub">Pesan barang, lalu terima saat datang — stok masuk otomatis sesuai satuan PO.</p>' +
    '<div class="formgrid"><div><label class="f">Supplier</label><select class="inp" id="po-sup" style="width:100%">' +
    state.suppliers.map(function(x){ return '<option>' + esc(x.name) + '</option>'; }).join('') + '</select></div>' +
    '<div><label class="f">Barang</label><select class="inp" id="po-prod" style="width:100%">' +
    state.products.map(function(x){ return '<option value="' + x.id + '">' + esc(x.name) + '</option>'; }).join('') + '</select></div>' +
    '<div><label class="f">Satuan</label><select class="inp" id="po-unit" style="width:100%"></select></div>' +
    '<div><label class="f">Jumlah</label><input class="inp" id="po-qty" type="number" step="any" value="1"></div></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="po-cancel">Batal</button><button class="btn" id="po-save">Buat PO</button></div>');
  function fillUnits() { var pr = findProduct($('#po-prod').value);
    $('#po-unit').innerHTML = C.sortedUnits(pr).map(function(u){ return '<option value="' + esc(u.name) + '|' + u.factor + '">' + esc(u.name) + ' (isi ' + C.fmtQty(u.factor) + ')</option>'; }).join(''); }
  fillUnits(); $('#po-prod').onchange = fillUnits;
  $('#po-cancel').onclick = closeModal;
  $('#po-save').onclick = function () {
    var pr = findProduct($('#po-prod').value), uv = $('#po-unit').value.split('|');
    state.purchaseOrders.unshift({ id: 'PO-' + (1000 + state.purchaseOrders.length + 2), supplier: $('#po-sup').value, productId: pr.id, product: pr.name,
      unit: uv[0], factor: parseFloat(uv[1]), qty: parseFloat($('#po-qty').value) || 1, ts: Date.now(), status: 'Menunggu' });
    audit('Buat purchase order', pr.name + ' · ' + $('#po-qty').value + ' ' + uv[0] + ' · supplier ' + $('#po-sup').value); save(); closeModal(); renderApp(); toast('PO dibuat untuk ' + pr.name + '.');
  };
}
function opnameForm(p) {
  openModal('<h3>Stok opname — ' + esc(p.name) + '</h3><p class="msub">Stok sistem: <b>' + esc(C.stockText(p)) + '</b> (' + C.fmtQty(p.stockBase) + ' ' + esc(C.sortedUnits(p)[0].name) + '). Masukkan hasil hitung fisik dalam satuan terkecil.</p>' +
    '<label class="f">Hasil hitung fisik (' + esc(C.sortedUnits(p)[0].name) + ')</label><input class="inp" id="op-qty" type="number" step="any" value="' + p.stockBase + '">' +
    '<div style="height:10px"></div><label class="f">Alasan penyesuaian</label><select class="inp" id="op-reason" style="width:100%">' +
    ['Hitung fisik / opname','Barang rusak','Kedaluwarsa','Hilang / selisih tidak diketahui','Salah catat sebelumnya'].map(function(r){ return '<option>' + r + '</option>'; }).join('') + '</select>' +
    '<div class="modal-actions"><button class="btn ghost" id="op-cancel">Batal</button><button class="btn" id="op-save">Sesuaikan stok</button></div>');
  $('#op-cancel').onclick = closeModal;
  $('#op-save').onclick = function () {
    var counted = parseFloat($('#op-qty').value) || 0, diff = counted - p.stockBase;
    state.opnameLog.unshift({ ts: Date.now(), product: p.name, system: p.stockBase, counted: counted, diff: diff, reason: $('#op-reason').value, by: session.user.name });
    audit('Penyesuaian stok', p.name + ' · selisih ' + (diff > 0 ? '+' : '') + C.fmtQty(diff) + ' · stok sekarang ' + C.stockText(p) + ' — ' + $('#op-reason').value);
    p.stockBase = counted; save(); closeModal(); renderApp();
    toast('Opname ' + p.name + ': selisih ' + (diff > 0 ? '+' : '') + C.fmtQty(diff) + '. Stok sekarang ' + C.stockText(p) + '.');
  };
}
function labelForm(p) {
  var code = p.barcode || '0000000000000';
  var bars = '', seedN = 0;
  for (var i = 0; i < code.length; i++) seedN += code.charCodeAt(i) * (i + 3);
  for (var j = 0; j < 42; j++) { seedN = (seedN * 1103515245 + 12345) % 2147483648; var w = 2 + (seedN % 4) * 2;
    bars += '<span style="display:inline-block;width:' + w + 'px;height:52px;background:' + (j % 2 ? '#fff' : '#111') + '"></span>'; }
  var unit = C.sortedUnits(p)[0];
  openModal('<h3>Label barcode — ' + esc(p.name) + '</h3><p class="msub">Cetak label rak/harga. Harga satuan terkecil (' + esc(unit.name) + ').</p>' +
    '<div id="labelbox" style="border:1.5px dashed #c4cede;border-radius:12px;padding:18px;text-align:center;max-width:320px;margin:0 auto">' +
    '<b style="font-size:17px">' + esc(p.name) + '</b><div style="font-size:22px;font-weight:850;margin:5px 0">' + C.fmtRp(unit.price) + ' <span style="font-size:13px;color:var(--mut)">/ ' + esc(unit.name) + '</span></div>' +
    '<div style="line-height:0">' + bars + '</div><div style="letter-spacing:3px;font-family:Consolas,monospace;margin-top:7px">' + esc(code) + '</div></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="lb-close">Tutup</button><button class="btn" id="lb-print">Cetak label</button></div>');
  $('#lb-close').onclick = closeModal;
  $('#lb-print').onclick = function () { $('#printarea').innerHTML = $('#labelbox').outerHTML; window.print(); };
}
function cashOutForm() {
  if (!can('kas')) { toast(feat('kas') ? 'Kas keluar hanya untuk Admin, di dalam Pembukuan.' : 'Fitur Kas Masuk/Keluar sedang OFF di Pengaturan → Fitur On/Off.'); return; }
  openModal('<h3>Kas keluar</h3><p class="msub">Pengeluaran dari laci shift ini (mis. beli es, ongkir). Tercatat juga di Pembukuan → Kas, satu catatan saja.</p>' +
    '<div class="formgrid"><div><label class="f">Jumlah (Rp)</label><input class="inp" id="co-amount" type="number" inputmode="numeric"></div>' +
    '<div><label class="f">Kategori</label><select class="inp" id="co-cat" style="width:100%">' + ['Operasional','Belanja barang','Listrik','Gaji','Ambil pemilik','Ongkir','Lainnya'].map(function(c){ return '<option>' + c + '</option>'; }).join('') + '</select></div>' +
    '<div class="full"><label class="f">Keterangan</label><input class="inp" id="co-note" placeholder="Beli kantong plastik"></div></div>' +
    '<div class="modal-actions"><button class="btn ghost" id="co-cancel">Batal</button><button class="btn" id="co-save">Catat kas keluar</button></div>');
  $('#co-cancel').onclick = closeModal;
  $('#co-save').onclick = function () {
    var v = Number($('#co-amount').value) || 0; if (!v) { toast('Jumlah belum diisi.'); return; }
    var co = { id: uid('co'), ts: Date.now(), amount: v, category: $('#co-cat').value, note: $('#co-note').value.trim(), by: session.user.name };
    state.cashOuts.unshift(co);
    state.cashEntries.unshift({ id: uid('kas'), ts: co.ts, type: 'keluar', category: co.category, amount: v, note: co.note, source: 'manual', refCashOutId: co.id, by: session.user.name });
    audit('Kas keluar', co.category + ' ' + C.fmtRp(v) + (co.note ? ' · ' + co.note : ''));
    save(); closeModal(); toast('Kas keluar ' + C.fmtRp(v) + ' tercatat.');
  };
}


/* ---- status sinkron: lokal dulu, Firestore saat config aktif ---- */
var syncPending = false, syncTimer = null, syncGen = 0, syncFailed = false;
function syncStatusText() {
  if (!window.RGC_FIREBASE_CONFIG) return 'Tersimpan di perangkat';
  if (!navigator.onLine) return syncPending ? 'Offline · menunggu sinkron' : 'Offline · data aman lokal';
  if (syncFailed) return 'Belum tersinkron · mencoba lagi';
  return syncPending ? 'Menyinkronkan…' : 'Tersinkron';
}
var pushInFlight = false;
function queueSync() {
  syncPending = true;
  if (!window.RGC_FIREBASE_CONFIG || !navigator.onLine) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(function () {
    /* Push sedang jalan: JANGAN dibuang. Edit yang masuk selagi push
       dulu hilang dari antrean dan syncPending ditimpa false. */
    if (pushInFlight) { queueSync(); return; }
    if (window.RGCFirestoreSync) window.RGCFirestoreSync(state);
  }, 800);
}
setInterval(function () {
  var pill = document.querySelector('.pill[title="Status penyimpanan & sinkron"]');
  if (pill && pill.textContent !== syncStatusText()) pill.textContent = syncStatusText();
}, 1000);

/* Gabung per id memilih _upd terbesar. Seri: lokal menang bila ada
   perubahan lokal belum ter-push, selain itu remote menang. */
function mergeByUpd(local, rem) {
  var map = {};
  (rem || []).forEach(function (x) { if (x && x.id) map[x.id] = x; });
  (local || []).forEach(function (x) {
    if (!x || !x.id) return;
    var r = map[x.id];
    if (!r) { map[x.id] = x; return; }
    var lu = x._upd || 0, ru = r._upd || 0;
    if (lu > ru || (lu === ru && syncPending)) map[x.id] = x;
    if (x.lastSeen || r.lastSeen) map[x.id].lastSeen = Math.max(x.lastSeen || 0, r.lastSeen || 0);
  });
  var out = Object.keys(map).map(function (k) { return map[k]; });
  /* Item lama tanpa id (bill tertahan/kas keluar) jangan dibuang. */
  var seenNoId = {};
  (local || []).concat(rem || []).forEach(function (x) {
    if (x && !x.id) { var k = JSON.stringify(x); if (!seenNoId[k]) { seenNoId[k] = 1; out.push(x); } }
  });
  return out;
}
function mergeAudit(local, rem) {
  var map = {};
  (local || []).concat(rem || []).forEach(function (x) { map[x.id || (x.ts + '|' + x.by + '|' + x.action + '|' + x.detail)] = x; });
  return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.ts - a.ts; }).slice(0, 500);
}
function mergeAll(st, remote) {
  ['deletedProdIds','deletedCustIds','deletedDebtIds','deletedHeldIds','deletedPurchaseIds','deletedCashIds'].forEach(function (k) {
    st[k] = Array.from(new Set([].concat(st[k] || [], remote[k] || [])));
  });
  st.products = mergeByUpd(st.products, remote.products).filter(function (x) { return st.deletedProdIds.indexOf(x.id) < 0; });
  st.customers = mergeByUpd(st.customers, remote.customers).filter(function (x) { return st.deletedCustIds.indexOf(x.id) < 0; });
  st.debts = mergeByUpd(st.debts, remote.debts).filter(function (x) { return st.deletedDebtIds.indexOf(x.id) < 0; });
  st.txs = mergeByUpd(st.txs, remote.txs).filter(function (t) { return keepTx(t, st.debts); }).sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
  st.users = mergeByUpd(st.users, remote.users);
  st.heldBills = mergeByUpd(st.heldBills, remote.heldBills).filter(function (x) { return !x.id || st.deletedHeldIds.indexOf(x.id) < 0; });
  st.cashOuts = mergeByUpd(st.cashOuts, remote.cashOuts);
  st.purchases = mergeByUpd(st.purchases, remote.purchases).filter(function (x) { return st.deletedPurchaseIds.indexOf(x.id) < 0; }).sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
  st.cashEntries = mergeByUpd(st.cashEntries, remote.cashEntries).filter(function (x) { return st.deletedCashIds.indexOf(x.id) < 0; });
  if (remote.cashStartAt) st.cashStartAt = st.cashStartAt ? Math.min(st.cashStartAt, remote.cashStartAt) : remote.cashStartAt;
  var __cop = {}; (st.cashOffPeriods || []).concat(remote.cashOffPeriods || []).forEach(function (p) { if (p && p.from) { var k = p.from; if (!__cop[k] || (p.to && !__cop[k].to)) __cop[k] = p; } });
  st.cashOffPeriods = Object.keys(__cop).map(function (k) { return __cop[k]; });
  st.purchaseOrders = mergeByUpd(st.purchaseOrders, remote.purchaseOrders);
  st.suppliers = mergeByUpd(st.suppliers, remote.suppliers);
  st.shifts = mergeByUpd(st.shifts, remote.shifts);
  st.auditLog = mergeAudit(st.auditLog, remote.auditLog);
  if (remote.priceHistory) {
    var ph = {};
    (st.priceHistory || []).concat(remote.priceHistory).forEach(function (x) { ph[x.ts + '|' + x.product + '|' + x.unit + '|' + x.to] = x; });
    st.priceHistory = Object.keys(ph).map(function (k) { return ph[k]; }).sort(function (a, b) { return b.ts - a.ts; }).slice(0, 500);
  }
  if (remote.rolePerms && (remote.rolePermsUpdatedAt || 0) > (st.rolePermsUpdatedAt || 0)) { st.rolePerms = remote.rolePerms; st.rolePermsUpdatedAt = remote.rolePermsUpdatedAt; }
  st.seq = Math.max(st.seq || 0, remote.seq || 0);
  st.dataVersion = Math.max(st.dataVersion || 0, remote.dataVersion || 0);
  if (remote.realData) st.realData = true;
  if (remote.store && (remote.store.settingsUpdatedAt || 0) > (st.store.settingsUpdatedAt || 0)) {
    var pm = st.store.printerMethod, th = st.store.theme;
    st.store = remote.store; st.store.printerMethod = pm; st.store.theme = th;
  }
  ensureFeatures(st.store);
}
function firestoreUrl() {
  var cfg = window.RGC_FIREBASE_CONFIG;
  return 'https://firestore.googleapis.com/v1/projects/' + cfg.projectId +
    '/databases/(default)/documents/rgcDemoState/demo2?key=' + cfg.apiKey;
}
window.RGCFirestoreSync = function (st) {
  var cfg = window.RGC_FIREBASE_CONFIG; if (!cfg || pushInFlight) return;
  pushInFlight = true;
  var genAwal = syncGen;
  var url = firestoreUrl();
  fetch(url).then(function (r) { return r.ok ? r.json() : null; }).then(function (doc) {
    if (doc && doc.fields && doc.fields.stateJson) {
      try { mergeAll(st, JSON.parse(doc.fields.stateJson.stringValue)); } catch (e) {}
    }
    st.updatedAt = Date.now();
    genAwal = syncGen; /* payload di bawah memuat state sampai detik ini */
    return fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: {
        stateJson: { stringValue: JSON.stringify(st) },
        updatedAt: { integerValue: String(st.updatedAt) }
      } }) });
  }).then(function (r) {
    if (!r || !r.ok) throw new Error('HTTP ' + (r && r.status));
    pushInFlight = false; syncFailed = false;
    try { localStorage.setItem(LS_KEY, JSON.stringify(st)); } catch (e) {}
    if (syncGen !== genAwal) { queueSync(); return; } /* ada edit selagi push: kirim lagi */
    syncPending = false; refreshObjHash();
    if (window.__syncToast) { toast(window.__syncToast); window.__syncToast = null; }
  }).catch(function () {
    pushInFlight = false; syncPending = true; syncFailed = true;
    /* Gagal push (offline sesaat/HTTP) wajib coba lagi sendiri.
       Dulu berhenti diam-diam: toast sudah bilang tersimpan, cloud
       tidak pernah menerima, update berikutnya terlihat rollback. */
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { if (navigator.onLine && !pushInFlight) window.RGCFirestoreSync(state); }, 5000);
  });
};
function pullFirestore() {
  /* Jangan pull selagi edit lokal belum ter-push: itu sebab edit hilang. */
  if (syncPending || pushInFlight) return;
  if (document.querySelector('#modalwrap.open') && !document.getElementById('cust-name')) return;
  var cfg = window.RGC_FIREBASE_CONFIG; if (!cfg || !navigator.onLine) return;
  fetch(firestoreUrl()).then(function (r) { return r.ok ? r.json() : null; }).then(function (doc) {
    if (!doc || !doc.fields || !doc.fields.stateJson) return;
    if (syncPending || pushInFlight) return; /* edit masuk selagi fetch */
    var remote = JSON.parse(doc.fields.stateJson.stringValue);
    var snap = function (x) { return JSON.stringify([x.products, x.customers, x.txs, x.debts, x.auditLog, x.users, x.store, x.rolePerms, x.heldBills, x.purchases, x.cashEntries, x.deletedProdIds, x.deletedCustIds]); };
    var before = snap(state), remoteSnap = snap(remote);
    mergeAll(state, remote);
    var mergedSnap = snap(state);
    /* Lokal lebih baru dari cloud (edit belum ter-push / habis update):
       hasil merge WAJIB di-push balik, kalau tidak cloud tetap lama dan
       perangkat lain menimpanya lagi = rollback. */
    if (mergedSnap !== remoteSnap) queueSync();
    if (mergedSnap === before) return;
    refreshObjHash();
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
    window.__custOpts = null;
    if (session && view === 'barang') renderBarangRows();
    if (session && ['pelanggan','riwayat','laporan','hutang','dashboard','karyawan','kasir','pembukuan'].indexOf(view) >= 0 && !document.querySelector('#modalwrap.open')) renderApp();
    if (document.getElementById('cust-name')) document.getElementById('cust-name').dispatchEvent(new Event('input'));
  }).catch(function () {});
}
window.addEventListener('online', function () { queueSync(); pullFirestore(); });

/* ---------------- init ---------------- */
window.addEventListener('online', function () { if (session) renderApp(); });
window.addEventListener('offline', function () { if (session) renderApp(); toast('Offline — tetap bisa jualan, data tersimpan di perangkat.'); });
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  navigator.serviceWorker.register('sw.js').then(function (reg) {
    setInterval(function () { reg.update().catch(function () {}); }, 60000);
  }).catch(function () {});
  var swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (swReloaded) return; swReloaded = true;
    toast('Ada versi baru — memperbarui otomatis…');
    setTimeout(function () { location.reload(); }, 600);
  });
}

/* Back tidak langsung keluar: tahan di aplikasi, tutup modal dulu */
history.pushState({ rgc: 1 }, '');
window.addEventListener('popstate', function () {
  var mw = document.getElementById('modalwrap');
  if (mw && mw.classList.contains('open')) { mw.classList.remove('open'); history.pushState({ rgc: 1 }, ''); return; }
  if (session && view !== 'kasir') { view = 'kasir'; renderApp(); history.pushState({ rgc: 1 }, ''); return; }
  openModal('<h3>Keluar dari RGC POS?</h3><p class="msub">Keranjang dan data tersimpan aman di perangkat. Yakin mau keluar?</p>' +
    '<div class="modal-actions"><button class="btn ghost" id="exit-no">Tetap di sini</button><button class="btn warn" id="exit-yes">Ya, keluar</button></div>');
  document.getElementById('exit-no').onclick = function () { closeModal(); history.pushState({ rgc: 1 }, ''); };
  document.getElementById('exit-yes').onclick = function () { closeModal(); history.back(); };
});
/* Prompt install PWA di Android (HP/tab), hilang kalau sudah terinstall */
var deferredInstall = null;
function isStandalone() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault(); deferredInstall = e;
  if (isStandalone() || localStorage.getItem('rgc-install-dismissed')) return;
  if (!/android/i.test(navigator.userAgent)) return;
  var bar = document.createElement('div');
  bar.id = 'installbar';
  bar.style.cssText = 'position:fixed;left:14px;right:14px;bottom:86px;z-index:80;background:#0b1220;color:#fff;border-radius:16px;padding:16px;display:flex;gap:12px;align-items:center;box-shadow:0 14px 40px rgba(0,0,0,.35)';
  bar.innerHTML = '<div style="flex:1"><b>Install RGC POS beta 2.1.1 di perangkat ini?</b><div style="color:#b9c7dd;font-size:13px;margin-top:3px">Jadi aplikasi layar penuh, tetap jalan offline, tidak hilang kena tombol Back.</div></div>' +
    '<button class="btn" id="install-yes">Install</button><button class="btn ghost" id="install-no" style="color:#fff;border-color:#445">Nanti</button>';
  document.body.appendChild(bar);
  document.getElementById('install-yes').onclick = function () { bar.remove(); deferredInstall.prompt(); deferredInstall.userChoice.then(function () { deferredInstall = null; }); };
  document.getElementById('install-no').onclick = function () { bar.remove(); localStorage.setItem('rgc-install-dismissed', '1'); };
});
window.addEventListener('appinstalled', function () { var b = document.getElementById('installbar'); if (b) b.remove(); toast('RGC POS terinstall. Buka dari ikon di layar utama.'); });

/* Shortcut bisa diedit: tersimpan per perangkat */
var SC_DEFAULT = { dashboard:'Alt+D', kasir:'Alt+K', barang:'Alt+B', pelanggan:'Alt+P', hutang:'Alt+H', pembukuan:'Alt+A', laporan:'Alt+L', karyawan:'Alt+Y', pengaturan:'Alt+G', shortcut:'Alt+S', cari:'F2', bayar:'F9', riwayat:'Alt+R', kosongkan:'Alt+X', tahan:'Alt+T', gantipelanggan:'Alt+U', scan:'Alt+C', refresh:'Alt+F', tema:'Alt+M', barangbaru:'Alt+N', pelangganbaru:'Alt+J', karyawanbaru:'Alt+W', gantikasir:'Alt+Q', keluar:'Alt+O' };
function scMap() { try { return Object.assign({}, SC_DEFAULT, JSON.parse(localStorage.getItem('rgc-shortcuts') || '{}')); } catch (e) { return Object.assign({}, SC_DEFAULT); } }
function comboOf(e) { var parts = []; if (e.ctrlKey) parts.push('Ctrl'); if (e.altKey) parts.push('Alt'); if (e.shiftKey) parts.push('Shift'); var k = e.key.length === 1 ? e.key.toUpperCase() : e.key; if (['Control','Alt','Shift','Meta'].indexOf(k) < 0) parts.push(k); return parts.join('+'); }
/* Full keyboard: panah + Enter di modal & popup cari, angka 1-9 pilih satuan */
document.addEventListener('keydown', function (e) {
  var mw = document.getElementById('modalwrap');
  if (e.key === 'Escape') {
    var spEsc = document.getElementById('searchpop');
    if (spEsc && spEsc.style.display !== 'none') { spEsc.style.display = 'none'; e.preventDefault(); return; }
    if (mw && mw.classList.contains('open')) { e.preventDefault(); closeModal(); return; }
  }
  /* Semua bisa keyboard: Alt+1..8 pindah menu, F2 cari, F9 bayar, Ctrl+Enter tombol utama popup */
  if (window.__scCapture && isPcShortcutDevice()) { e.preventDefault(); var combo = comboOf(e); if (combo && combo.indexOf('+') >= 0 || /^F\d+$/.test(combo)) { var m = scMap(); var winBlock = ['Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+Z','Ctrl+Y','Ctrl+A','Ctrl+S','Ctrl+P','Ctrl+F','Ctrl+T','Ctrl+W','Ctrl+R','Ctrl+N','Alt+Tab','Alt+F4','F5','F11','F12','Ctrl+Alt+Delete']; if (winBlock.indexOf(combo) >= 0) { toast('Shortcut ' + combo + ' bentrok dengan Windows/Chrome — pilih kombinasi lain.'); return; } var bentrok = Object.keys(m).filter(function(k){ return k !== window.__scCapture && m[k] === combo; })[0]; if (bentrok) { toast('Shortcut ' + combo + ' sudah dipakai untuk ' + bentrok + ' — pilih kombinasi lain.'); return; } m[window.__scCapture] = combo; localStorage.setItem('rgc-shortcuts', JSON.stringify(m)); window.__scCapture = null; toast('Shortcut diganti jadi ' + combo + '.'); renderApp(); } return; }
  if (session && isPcShortcutDevice()) {
    var sc = scMap(), comboNow = comboOf(e);
    var dests = ['dashboard','kasir','barang','pelanggan','hutang','pembukuan','laporan','karyawan','pengaturan','shortcut','riwayat'];
    for (var di = 0; di < dests.length; di++) { if (sc[dests[di]] === comboNow) { e.preventDefault(); if (dests[di] === 'pembukuan' && !can('pembukuan')) { toast('Pembukuan hanya untuk Admin.'); return; } if (dests[di] === 'shortcut') { if (!(can('pengaturan') || can('shortcut'))) return; closeModal(); view = 'pengaturan'; pengaturanCat = 'set-shortcut'; renderApp(); window.scrollTo(0, 0); return; } if (dests[di] === 'pengaturan' && !(can('pengaturan') || can('shortcut'))) return; if (!can(dests[di]) && dests[di] !== 'pengaturan') return; closeModal(); view = dests[di]; renderApp(); window.scrollTo(0, 0); return; } }
  }
  if (e.altKey && /^[1-9]$/.test(e.key) && session && isPcShortcutDevice()) {
    var items = NAV.filter(function (n) { return n[0] === 'pengaturan' ? (can('pengaturan') || can('shortcut')) : can(n[0]); });
    var it = items[Number(e.key) - 1];
    if (it) { e.preventDefault(); view = it[0]; renderApp(); window.scrollTo(0, 0); }
    return;
  }
  if (isPcShortcutDevice() && comboOf(e) === scMap().cari) { e.preventDefault(); var f2 = $('#kasirsearch') || $('#barangsearch') || document.querySelector('#main input'); if (f2) { f2.focus(); f2.select && f2.select(); } return; }
  var __scActs = { kosongkan:'#btnclearcart', tahan:'#btnholdbill', gantipelanggan:'#btndelcustomer', scan:'#btnscan', refresh:'#btnrefresh', tema:'#btntheme', barangbaru:'#btnaddprod', pelangganbaru:'#btnaddcust', karyawanbaru:'#btnadduser', gantikasir:'#btnswitch', keluar:'#btnlogout' };
  for (var __k in __scActs) { if (isPcShortcutDevice() && comboOf(e) === scMap()[__k]) { var __b = $(__scActs[__k]); if (__b) { e.preventDefault(); __b.click(); return; } } }
  if (isPcShortcutDevice() && comboOf(e) === scMap().bayar && view === 'kasir' && !(mw && mw.classList.contains('open'))) { e.preventDefault(); var bp = $('#btnpay'); if (bp && !bp.disabled) bp.click(); return; }
  if (e.ctrlKey && e.key === 'Enter' && mw && mw.classList.contains('open')) {
    e.preventDefault();
    var prim = mw.querySelector('#modalbox .modal-actions .btn:not(.ghost)') || mw.querySelector('#modalbox .btn:not(.ghost)');
    if (prim) prim.click();
    return;
  }
  if (e.key === 'Enter' && mw && mw.classList.contains('open') && document.activeElement && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') {
    var ae = document.activeElement;
    if (!ae.onkeydown) { e.preventDefault(); var prim2 = mw.querySelector('#modalbox .modal-actions .btn:not(.ghost)'); if (prim2) prim2.click(); return; }
  }
  var pop = document.getElementById('searchpop');
  var popOpen = pop && pop.style.display !== 'none' && pop.innerHTML;
  if (mw && mw.classList.contains('open')) {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    var btns = Array.prototype.slice.call(mw.querySelectorAll('#modalbox button')).filter(function (b) { return b.offsetParent !== null; });
    if (!btns.length) return;
    var idx = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); btns[(idx + 1) % btns.length].focus(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); btns[(idx - 1 + btns.length) % btns.length].focus(); }
    else if (/^[1-9]$/.test(e.key) && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      var units = Array.prototype.slice.call(mw.querySelectorAll('[data-unit],[data-pack]'));
      var t = units[Number(e.key) - 1];
      if (t) { e.preventDefault(); t.click(); }
    }
    return;
  }
  var qtyEl = document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-qty]') ? document.activeElement : null;
  if (qtyEl && !(mw && mw.classList.contains('open'))) {
    var qi2 = Number(qtyEl.dataset.qty);
    var inputs = Array.prototype.slice.call(document.querySelectorAll('[data-qty]'));
    if (e.key === 'ArrowDown') { e.preventDefault(); var n1 = inputs[qi2 + 1]; if (n1) { n1.focus(); n1.select(); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); var n2 = inputs[qi2 - 1]; if (n2) { n2.focus(); n2.select(); } }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); cart[qi2].qty += 1; save(); renderCart(); var f1 = document.querySelector('[data-qty="' + qi2 + '"]'); if (f1) { f1.focus(); f1.select(); } }
    else if (e.key === '-') { e.preventDefault(); cart[qi2].qty -= 1; if (cart[qi2].qty <= 0) cart.splice(qi2, 1); save(); renderCart(); var f2 = document.querySelector('[data-qty="' + Math.min(qi2, cart.length - 1) + '"]'); if (f2) { f2.focus(); f2.select(); } }
    else if (e.key === 'Delete') { e.preventDefault(); cart.splice(qi2, 1); save(); renderCart(); toast('Item dihapus dari keranjang.'); var f3 = document.querySelector('[data-qty="' + Math.min(qi2, cart.length - 1) + '"]'); if (f3) { f3.focus(); f3.select(); } }
    return;
  }
});
/* Tiap buka aplikasi selalu minta login (keputusan Ryan 28 Des 2026).
   Sesi tidak dipulihkan otomatis; keranjang draft tetap tersimpan. */
(function () {
  try { localStorage.removeItem('rgc-session'); } catch (e) {}
  refreshObjHash();
  renderLogin();
})();
/* Data transaksi disimpan maksimal 3 bulan; yang lebih lama dihapus otomatis.
   Nota yang hutangnya belum lunas tetap dipertahankan. */
(function () {
  var sebelum = state.txs.length;
  state.txs = state.txs.filter(function (t) { return keepTx(t, state.debts); });
  if (state.txs.length !== sebelum) save();
})();
pullFirestore();
/* Peringatan bulanan untuk Admin: unduh backup data (Pengaturan → Data & Backup). */
function maybeMonthlyBackup() {
  if (document.getElementById('modalwrap') && document.getElementById('modalwrap').classList.contains('open')) { setTimeout(maybeMonthlyBackup, 15000); return; }
  if (!session || session.user.role !== 'Admin' || !feat('backupBulanan')) return;
  var last = Number(localStorage.getItem('rgc-last-backup') || 0);
  if (Date.now() - last > 30 * 86400000) {
    openModal('<h3>Backup data bulanan</h3><p class="msub">' +
      (last ? 'Sudah lebih dari 1 bulan sejak backup terakhir.' : 'Pengingat bulanan untuk Admin.') +
      ' Klik tombol di bawah, file backup langsung terunduh otomatis.</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="bk-later">Nanti</button>' +
      '<button class="btn" id="bk-now">Unduh backup sekarang</button></div>');
    $('#bk-later').onclick = closeModal;
    $('#bk-now').onclick = function () {
      downloadFile('backup-rgc-pos-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(state, null, 2), 'application/json');
      try { localStorage.setItem('rgc-last-backup', String(Date.now())); } catch (e) {}
      closeModal(); toast('Backup data terunduh.');
    };
  }
}
setTimeout(maybeMonthlyBackup, 2500);
/* Aplikasi Windows: status + ukuran kertas printer dibaca dari daftar
   printer Windows (POS-58/micro = 58mm, Epson 80/82 = 80mm). Dibaca saat
   aplikasi dibuka (termasuk sesudah update/restart), tiap masuk
   Kasir/Pengaturan, sesudah cetak, dan berkala 10 detik — colok/cabut
   printer USB langsung kelihatan di status Kasir. */
if (window.rgcNative && window.rgcNative.printerInfo) {
  refreshWinPrinter();
  setInterval(function () { if (!document.hidden) refreshWinPrinter(); }, 10000);
}
/* Update otomatis: cek data master terbaru tiap 5 detik saat online.
   Perubahan harga/barang dari perangkat lain langsung tampil tanpa refresh. */
setInterval(function(){ if (!document.hidden) pullFirestore(); }, 2000);
setInterval(function(){ if (session && !syncPending && !pushInFlight) { var u = state.users.filter(function(x){return x.id===session.user.id;})[0]; if (u) { u.lastSeen = Date.now(); save(); } } }, 60000);
document.addEventListener('visibilitychange', function(){ if (!document.hidden) pullFirestore(); });
})();
