/* ============================================================
   كاشير ذكي — منطق الواجهة
   ============================================================ */

import * as db from './db.js';
import {
  money, fmt, escapeHtml, toast, uid, fullDateTime, timeStr, shortDate, dayName,
  startOfDay, debounce, normalizeArabic
} from './util.js';
import { parseOrder, buildIndex } from './voice.js';
import { ean13Svg, ean13Valid, completeEan13, BarcodeScanner } from './barcode.js';
import * as R from './reports.js';
import { makeDemoProducts, makeDemoSales, makeDemoMovements } from './seed.js';
import { initSync, onSyncChange, flush, queueSale, queueMovement, getSyncState } from './sync.js';

const VERSION = 'الإصدار 1.0 — ديسمبر 2026';

const state = {
  products: [],
  sales: [],
  movements: [],
  settings: {},
  cart: [],
  cat: 'all',
  search: '',
  range: 'today',
  voiceIndex: null,
  listening: false,
  recognition: null,
  scanner: null
};

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

/* ============================================================
   بدء التشغيل
   ============================================================ */
async function init() {
  state.settings = await db.getSettings();
  await reloadData();
  state.voiceIndex = buildIndex(state.products);
  renderAll();
  wireEvents();
  initSync(state.settings);
  onSyncChange(updateSyncChip);
  updateSyncChip(getSyncState());
  updateNetChip();
  $('#appVersion').textContent = VERSION;
  $('#todayLabel').textContent = dayName(Date.now()) + ' ' + shortDate(Date.now());
  registerSW();
  setupInstall();
  setupVoiceSupport();
}

async function reloadData() {
  const [products, sales, movements] = await Promise.all([
    db.getAll('products'), db.getAll('sales'), db.getAll('movements')
  ]);
  state.products = products.sort((a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name));
  state.sales = sales.sort((a, b) => b.ts - a.ts);
  state.movements = movements.sort((a, b) => b.ts - a.ts);
  state.voiceIndex = buildIndex(state.products);
}

function renderAll() {
  $('#shopNameLabel').textContent = state.settings.shopName || 'كاشير ذكي';
  document.title = (state.settings.shopName || 'كاشير ذكي') + ' — نظام نقاط بيع';
  renderCats();
  renderProductGrid();
  renderCart();
  renderProductsList();
  renderStock();
  renderReports();
  renderSettingsForm();
}

/* ============================================================
   التنقّل بين الشاشات
   ============================================================ */
function navigate(view) {
  $('#cartPanel').classList.remove('open');
  renderCart();
  $$('.view').forEach(v => { v.hidden = v.dataset.view !== view; });
  $$('.navbtn').forEach(b => b.classList.toggle('active', b.dataset.nav === view));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (view === 'reports') renderReports();
  if (view === 'stock') renderStock();
  if (view === 'products') renderProductsList();
}

/* ============================================================
   شاشة الكاشير
   ============================================================ */
function categories() {
  const set = new Set(state.products.filter(p => p.active !== false).map(p => p.category || 'أخرى'));
  return ['all', ...Array.from(set)];
}

function renderCats() {
  const el = $('#catTabs');
  el.innerHTML = categories().map(c =>
    '<button class="cat' + (state.cat === c ? ' active' : '') + '" data-cat="' + escapeHtml(c) + '">' +
    (c === 'all' ? 'الكل' : escapeHtml(c)) + '</button>'
  ).join('');
  el.querySelectorAll('.cat').forEach(b => b.onclick = () => { state.cat = b.dataset.cat; renderCats(); renderProductGrid(); });
}

function visibleProducts() {
  const q = normalizeArabic(state.search);
  return state.products.filter(p => {
    if (p.active === false) return false;
    if (state.cat !== 'all' && (p.category || 'أخرى') !== state.cat) return false;
    if (!q) return true;
    const hay = normalizeArabic([p.name, ...(p.aliases || [])].join(' '));
    return hay.includes(q) || (p.barcode || '').includes(state.search.trim());
  });
}

function renderProductGrid() {
  const el = $('#productGrid');
  const list = visibleProducts();
  if (!list.length) {
    el.innerHTML = '<div class="empty">مفيش أصناف مطابقة. ضيف أصناف من تبويب «الأصناف».</div>';
    return;
  }
  el.innerHTML = list.map(p => {
    const stockCls = p.stock <= 0 ? 'zero' : (p.stock <= (p.lowStock || 5) ? 'low' : '');
    const stockTxt = p.stock <= 0 ? 'خلص' : ('متاح ' + fmt(p.stock));
    return '<button class="pcard' + (p.stock <= 0 ? ' out' : '') + '" data-id="' + p.id + '">' +
      '<div class="pname">' + escapeHtml(p.name) + '</div>' +
      '<div class="pmeta"><span class="price">' + money(p.price) + '</span>' +
      '<span class="stocktag ' + stockCls + '">' + stockTxt + '</span></div>' +
      '</button>';
  }).join('');
  el.querySelectorAll('.pcard').forEach(card => {
    card.onclick = () => {
      addToCart(card.dataset.id, 1);
      card.classList.remove('flash');
      void card.offsetWidth;
      card.classList.add('flash');
    };
  });
}

function productById(id) { return state.products.find(p => p.id === id); }

function addToCart(productId, qty = 1, note = '') {
  const p = productById(productId);
  if (!p) return;
  const line = state.cart.find(it => it.productId === productId && (it.note || '') === (note || ''));
  if (line) line.qty += qty;
  else state.cart.push({ productId, name: p.name, price: p.price, cost: p.cost, qty, note: note || '' });
  renderCart();
}

function cartTotal() { return state.cart.reduce((a, it) => a + it.price * it.qty, 0); }
function cartCount() { return state.cart.reduce((a, it) => a + it.qty, 0); }

function renderCart() {
  const items = $('#cartItems');
  const total = cartTotal();
  const count = cartCount();

  if (!state.cart.length) {
    items.innerHTML = '<div class="cart-empty">الفاتورة فاضية.<br>اطلب بالصوت أو اضغط على أي صنف.</div>';
  } else {
    items.innerHTML = state.cart.map((it, i) =>
      '<div class="citem">' +
        '<div class="citem-info"><div class="citem-name">' + escapeHtml(it.name) + '</div>' +
        '<div class="citem-sub">' + money(it.price) + (it.note ? ' · ' + escapeHtml(it.note) : '') + '</div></div>' +
        '<div class="qty">' +
          '<button data-act="dec" data-i="' + i + '">−</button>' +
          '<span class="n">' + fmt(it.qty) + '</span>' +
          '<button data-act="inc" data-i="' + i + '">+</button>' +
        '</div>' +
        '<div class="citem-total">' + money(it.price * it.qty) + '</div>' +
      '</div>'
    ).join('');
    items.querySelectorAll('button[data-act]').forEach(b => {
      b.onclick = () => {
        const i = Number(b.dataset.i);
        if (b.dataset.act === 'inc') state.cart[i].qty += 1;
        else { state.cart[i].qty -= 1; if (state.cart[i].qty <= 0) state.cart.splice(i, 1); }
        renderCart();
      };
    });
  }

  $('#cartCount').textContent = fmt(count);
  $('#cartTotal').textContent = money(total);
  $('#cartBarCount').textContent = fmt(count) + ' صنف';
  $('#cartBarTotal').textContent = money(total);
  const bar = $('#cartBar');
  const panelOpen = $('#cartPanel').classList.contains('open');
  bar.hidden = !count || panelOpen;
  $('#btnPay').disabled = !count;
  $('#btnPay').style.opacity = count ? '1' : '.5';
}

/* ============================================================
   الدفع وحفظ الفاتورة
   ============================================================ */
let payState = { method: 'cash', paid: 0 };

function openPayModal() {
  if (!state.cart.length) { toast('الفاتورة فاضية', 'bad'); return; }
  const total = cartTotal();
  payState = { method: 'cash', paid: total };
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>تحصيل الدفع</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<div class="pay-total"><div class="muted small">الإجمالي المطلوب</div><div class="n">' + money(total) + '</div></div>' +
    '<div class="methods" id="payMethods">' +
      '<button class="method active" data-m="cash">كاش</button>' +
      '<button class="method" data-m="vodafone">فودافون كاش</button>' +
      '<button class="method" data-m="instapay">إنستاباي</button>' +
    '</div>' +
    '<div id="cashBox">' +
      '<label class="field"><span>المبلغ المستلم</span>' +
      '<input class="input paid-input" id="paidInput" type="number" inputmode="decimal" value="' + total + '"></label>' +
      '<div class="row gap" id="quickAmounts">' +
        '<button class="btn btn-soft btn-sm" data-amt="' + total + '">بالمبلغ بالظبط</button>' +
        '<button class="btn btn-soft btn-sm" data-amt="50">٥٠</button>' +
        '<button class="btn btn-soft btn-sm" data-amt="100">١٠٠</button>' +
        '<button class="btn btn-soft btn-sm" data-amt="200">٢٠٠</button>' +
      '</div>' +
      '<div class="change-row"><span>الباقي للعميل</span><span class="change" id="changeOut">' + money(0) + '</span></div>' +
    '</div>' +
    '<div class="modal-actions">' +
      '<button class="btn btn-ghost" data-close="1">إلغاء</button>' +
      '<button class="btn btn-primary" id="btnConfirmPay">تأكيد البيع</button>' +
    '</div>';

  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);

  const recalc = () => {
    const paid = Number($('#paidInput').value) || 0;
    payState.paid = paid;
    const change = paid - total;
    const out = $('#changeOut');
    out.textContent = money(Math.max(0, change));
    out.style.color = change < 0 ? 'var(--danger)' : 'var(--ok)';
    $('#btnConfirmPay').disabled = change < 0;
    $('#btnConfirmPay').style.opacity = change < 0 ? '.5' : '1';
  };
  $('#paidInput').oninput = recalc;
  card.querySelectorAll('[data-amt]').forEach(b => b.onclick = () => { $('#paidInput').value = b.dataset.amt; recalc(); });
  card.querySelectorAll('#payMethods .method').forEach(b => {
    b.onclick = () => {
      payState.method = b.dataset.m;
      card.querySelectorAll('#payMethods .method').forEach(x => x.classList.toggle('active', x === b));
      $('#cashBox').style.display = b.dataset.m === 'cash' ? 'block' : 'none';
      if (b.dataset.m !== 'cash') { payState.paid = total; $('#btnConfirmPay').disabled = false; $('#btnConfirmPay').style.opacity = '1'; }
      else recalc();
    };
  });
  recalc();
  $('#btnConfirmPay').onclick = () => completeSale();
}

async function completeSale() {
  const total = cartTotal();
  const method = payState.method;
  const paid = method === 'cash' ? payState.paid : total;
  const sale = {
    id: uid('sale'),
    ts: Date.now(),
    items: state.cart.map(it => ({ ...it })),
    subtotal: total,
    discount: 0,
    total,
    costTotal: state.cart.reduce((a, it) => a + (it.cost || 0) * it.qty, 0),
    method,
    paid,
    change: Math.max(0, paid - total),
    status: 'completed',
    synced: false
  };

  /* خصم المخزون + تسجيل حركة لكل صنف */
  const movements = [];
  for (const it of sale.items) {
    const p = productById(it.productId);
    if (!p) continue;
    p.stock = Math.max(0, (p.stock || 0) - it.qty);
    movements.push({
      id: uid('mov'), ts: sale.ts, productId: p.id, productName: p.name,
      type: 'out', qty: it.qty, note: 'بيع', ref: sale.id
    });
  }

  await db.put('sales', sale);
  await db.putMany('products', sale.items.map(it => productById(it.productId)).filter(Boolean));
  await db.putMany('movements', movements);
  await queueSale(sale);
  for (const m of movements) await queueMovement(m);

  state.sales.unshift(sale);
  state.movements.unshift(...movements);
  state.cart = [];
  $('#cartPanel').classList.remove('open');
  renderCart();
  renderProductGrid();
  closeModal();
  showSaleDone(sale);
}

function showSaleDone(sale) {
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>تم البيع ✓</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<div class="pay-total"><div class="muted small">الفاتورة</div><div class="n">' + money(sale.total) + '</div>' +
    (sale.method === 'cash' && sale.change ? '<div class="muted small">الباقي للعميل: ' + money(sale.change) + '</div>' : '') + '</div>' +
    '<div class="modal-actions">' +
      '<button class="btn btn-ghost" id="btnPrintReceipt">طباعة الفاتورة</button>' +
      '<button class="btn btn-primary" data-close="1">فاتورة جديدة</button>' +
    '</div>';
  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);
  $('#btnPrintReceipt').onclick = () => printReceipt(sale);
}

function printReceipt(sale) {
  const shop = state.settings.shopName || 'كاشير ذكي';
  const rows = sale.items.map(it =>
    '<tr><td>' + escapeHtml(it.name) + '</td><td>' + fmt(it.qty) + '</td><td>' + fmt(it.price * it.qty) + '</td></tr>'
  ).join('');
  $('#receiptArea').innerHTML =
    '<div class="receipt">' +
      '<h4>' + escapeHtml(shop) + '</h4>' +
      '<div class="r-sub">' + fullDateTime(sale.ts) + '</div>' +
      '<div class="r-sub">فاتورة: ' + sale.id.slice(-8) + '</div>' +
      '<table><thead><tr><th>الصنف</th><th>كمية</th><th>إجمالي</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="r-total">الإجمالي: ' + money(sale.total) + '</div>' +
      '<div class="r-sub">طريقة الدفع: ' + (R.METHOD_LABELS[sale.method] || sale.method) + '</div>' +
      (sale.method === 'cash' ? '<div class="r-sub">المدفوع: ' + money(sale.paid) + ' — الباقي: ' + money(sale.change) + '</div>' : '') +
      '<div class="r-foot">' + (state.settings.phone ? 'ت: ' + escapeHtml(state.settings.phone) + '<br>' : '') + 'شكرًا لزيارتكم 🌟</div>' +
    '</div>';
  window.print();
}

/* ============================================================
   شاشة الأصناف
   ============================================================ */
function renderProductsList() {
  const el = $('#productsList');
  const q = normalizeArabic($('#prodSearch') ? $('#prodSearch').value : '');
  const list = state.products.filter(p => !q || normalizeArabic([p.name, ...(p.aliases || [])].join(' ')).includes(q));
  if (!list.length) {
    el.innerHTML = '<div class="empty">مفيش أصناف. اضغط «+ صنف جديد» أو حمّل البيانات التجريبية من الإعدادات.</div>';
    return;
  }
  const groups = new Map();
  list.forEach(p => {
    const c = p.category || 'أخرى';
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(p);
  });
  let html = '';
  groups.forEach((items, cat) => {
    html += '<h3 class="section-title">' + escapeHtml(cat) + ' (' + fmt(items.length) + ')</h3><div class="list">';
    html += items.map(p => {
      const low = p.stock <= (p.lowStock || 5);
      return '<div class="li">' +
        '<div class="li-main"><div class="li-title">' + escapeHtml(p.name) + '</div>' +
        '<div class="li-sub">' + money(p.price) + ' · تكلفة ' + money(p.cost || 0) +
        ' · باركود ' + escapeHtml(p.barcode || '—') +
        (p.aliases && p.aliases.length ? ' · ' + escapeHtml(p.aliases.join('، ')) : '') + '</div></div>' +
        '<div class="li-side" style="color:' + (low ? 'var(--danger)' : 'var(--ink)') + '">' + fmt(p.stock) + '</div>' +
        '<div class="li-actions">' +
          '<button class="btn btn-soft btn-sm" data-edit="' + p.id + '">تعديل</button>' +
        '</div></div>';
    }).join('');
    html += '</div>';
  });
  el.innerHTML = html;
  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openProductForm(b.dataset.edit));
}

function openProductForm(id) {
  const p = id ? productById(id) : null;
  const cats = Array.from(new Set(state.products.map(x => x.category).filter(Boolean)));
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>' + (p ? 'تعديل صنف' : 'صنف جديد') + '</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<label class="field"><span>اسم الصنف</span><input class="input" id="fName" value="' + escapeHtml(p ? p.name : '') + '"></label>' +
    '<label class="field"><span>أسماء بديلة (بينهم فاصلة) — تساعد الإدخال الصوتي</span>' +
      '<input class="input" id="fAliases" value="' + escapeHtml(p && p.aliases ? p.aliases.join('، ') : '') + '" placeholder="قهوه، تركي"></label>' +
    '<label class="field"><span>القسم</span><input class="input" id="fCat" list="catList" value="' + escapeHtml(p ? (p.category || '') : '') + '">' +
      '<datalist id="catList">' + cats.map(c => '<option value="' + escapeHtml(c) + '">').join('') + '</datalist></label>' +
    '<div class="row gap" style="align-items:flex-start">' +
      '<label class="field" style="flex:1"><span>سعر البيع</span><input class="input" id="fPrice" type="number" inputmode="decimal" value="' + (p ? p.price : '') + '"></label>' +
      '<label class="field" style="flex:1"><span>سعر التكلفة</span><input class="input" id="fCost" type="number" inputmode="decimal" value="' + (p ? (p.cost || 0) : 0) + '"></label>' +
    '</div>' +
    '<div class="row gap" style="align-items:flex-start">' +
      '<label class="field" style="flex:1"><span>المخزون</span><input class="input" id="fStock" type="number" inputmode="numeric" value="' + (p ? p.stock : 0) + '"></label>' +
      '<label class="field" style="flex:1"><span>حد التنبيه</span><input class="input" id="fLow" type="number" inputmode="numeric" value="' + (p ? (p.lowStock || 5) : (state.settings.lowStockDefault || 5)) + '"></label>' +
    '</div>' +
    '<label class="field"><span>الباركود (EAN-13)</span>' +
      '<div class="row gap"><input class="input" id="fBarcode" dir="ltr" value="' + escapeHtml(p ? (p.barcode || '') : '') + '" style="flex:1">' +
      '<button class="btn btn-soft btn-sm" id="btnGenBarcode">توليد</button></div></label>' +
    '<div class="modal-actions">' +
      (p ? '<button class="btn btn-danger" id="btnDeleteProduct">حذف</button>' : '') +
      '<button class="btn btn-ghost" data-close="1">إلغاء</button>' +
      '<button class="btn btn-primary" id="btnSaveProduct">حفظ</button>' +
    '</div>';
  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);

  $('#btnGenBarcode').onclick = () => {
    let code = '';
    do { code = '2' + String(Math.floor(Math.random() * 1e11)).padStart(11, '0'); }
    while (state.products.some(x => x.barcode === completeEan13(code)));
    $('#fBarcode').value = completeEan13(code);
  };

  $('#btnSaveProduct').onclick = async () => {
    const name = $('#fName').value.trim();
    const price = Number($('#fPrice').value);
    if (!name) { toast('اكتب اسم الصنف', 'bad'); return; }
    if (!(price > 0)) { toast('اكتب سعر صحيح', 'bad'); return; }
    const barcodeRaw = $('#fBarcode').value.trim();
    const barcode = barcodeRaw ? (completeEan13(barcodeRaw) || barcodeRaw) : '';
    if (barcode && state.products.some(x => x.barcode === barcode && x.id !== (p && p.id))) {
      toast('الباركود مستخدم في صنف تاني', 'bad'); return;
    }
    const obj = {
      id: p ? p.id : uid('p'),
      name,
      aliases: $('#fAliases').value.split(/[،,]/).map(s => s.trim()).filter(Boolean),
      category: $('#fCat').value.trim() || 'أخرى',
      price,
      cost: Number($('#fCost').value) || 0,
      stock: Number($('#fStock').value) || 0,
      lowStock: Number($('#fLow').value) || 0,
      barcode,
      unit: p ? p.unit : 'قطعة',
      active: true,
      createdAt: p ? p.createdAt : Date.now()
    };
    await db.put('products', obj);
    await reloadData();
    renderAll();
    closeModal();
    toast(p ? 'تم تعديل الصنف' : 'تمت إضافة الصنف', 'ok');
  };

  const delBtn = $('#btnDeleteProduct');
  if (delBtn) delBtn.onclick = async () => {
    if (!confirm('تحذف «' + p.name + '»؟ الفواتير القديمة مش هتتأثر.')) return;
    await db.del('products', p.id);
    await reloadData();
    renderAll();
    closeModal();
    toast('تم حذف الصنف', 'ok');
  };
}

/* ============================================================
   المخزون
   ============================================================ */
function renderStock() {
  const low = state.products.filter(p => p.active !== false && p.stock <= (p.lowStock || 5));
  $('#lowStockBox').innerHTML = low.length
    ? '<div class="card" style="border:1px solid #f7cccc;background:#fff7f7">' +
        '<h3 style="color:var(--danger)">⚠ أصناف محتاجة توريد (' + fmt(low.length) + ')</h3>' +
        '<div class="list">' + low.map(p =>
          '<div class="li"><div class="li-main"><div class="li-title">' + escapeHtml(p.name) + '</div>' +
          '<div class="li-sub">باقي ' + fmt(p.stock) + ' — حد التنبيه ' + fmt(p.lowStock || 5) + '</div></div>' +
          '<button class="btn btn-soft btn-sm" data-restock="' + p.id + '">توريد</button></div>').join('') +
        '</div></div>'
    : '<div class="card" style="background:#f0fbf4;border:1px solid #cdebd8"><strong>المخزون كويس ✓</strong> — مفيش أصناف تحت حد التنبيه.</div>';

  $('#stockList').innerHTML = state.products.map(p => {
    const cls = p.stock <= 0 ? 'zero' : (p.stock <= (p.lowStock || 5) ? 'low' : '');
    return '<div class="li"><div class="li-main"><div class="li-title">' + escapeHtml(p.name) + '</div>' +
      '<div class="li-sub">' + escapeHtml(p.category || '') + ' · ' + money(p.price) + '</div></div>' +
      '<div class="li-side"><span class="stocktag ' + cls + '">' + fmt(p.stock) + '</span></div>' +
      '<div class="li-actions"><button class="btn btn-soft btn-sm" data-restock="' + p.id + '">+ توريد</button></div></div>';
  }).join('');

  $$('[data-restock]').forEach(b => b.onclick = () => openRestock(b.dataset.restock));

  const movs = state.movements.slice(0, 30);
  $('#movementsList').innerHTML = movs.length ? movs.map(m => {
    const label = m.type === 'in' ? 'توريد' : (m.type === 'out' ? 'بيع' : 'تسوية');
    const color = m.type === 'in' ? 'var(--ok)' : 'var(--muted)';
    return '<div class="li"><div class="li-main"><div class="li-title">' + escapeHtml(m.productName || '') + '</div>' +
      '<div class="li-sub">' + label + ' · ' + fullDateTime(m.ts) + (m.note ? ' · ' + escapeHtml(m.note) : '') + '</div></div>' +
      '<div class="li-side" style="color:' + color + '">' + (m.type === 'in' ? '+' : '−') + fmt(m.qty) + '</div></div>';
  }).join('') : '<div class="empty">مفيش حركات مخزون لسه.</div>';
}

function openRestock(id) {
  const p = productById(id);
  if (!p) return;
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>توريد: ' + escapeHtml(p.name) + '</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<p class="muted">المخزون الحالي: <strong>' + fmt(p.stock) + '</strong></p>' +
    '<label class="field"><span>الكمية الواردة</span><input class="input" id="restockQty" type="number" inputmode="numeric" value="20"></label>' +
    '<div class="row gap" id="restockQuick">' +
      '<button class="btn btn-soft btn-sm" data-q="10">١٠</button>' +
      '<button class="btn btn-soft btn-sm" data-q="20">٢٠</button>' +
      '<button class="btn btn-soft btn-sm" data-q="50">٥٠</button>' +
      '<button class="btn btn-soft btn-sm" data-q="100">١٠٠</button>' +
    '</div>' +
    '<div class="modal-actions"><button class="btn btn-ghost" data-close="1">إلغاء</button>' +
    '<button class="btn btn-primary" id="btnDoRestock">إضافة للمخزون</button></div>';
  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);
  card.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { $('#restockQty').value = b.dataset.q; });
  $('#btnDoRestock').onclick = async () => {
    const qty = Number($('#restockQty').value);
    if (!(qty > 0)) { toast('اكتب كمية صحيحة', 'bad'); return; }
    p.stock = (p.stock || 0) + qty;
    const mov = { id: uid('mov'), ts: Date.now(), productId: p.id, productName: p.name, type: 'in', qty, note: 'توريد' };
    await db.put('products', p);
    await db.put('movements', mov);
    await queueMovement(mov);
    state.movements.unshift(mov);
    renderStock();
    renderProductGrid();
    closeModal();
    toast('تم توريد ' + fmt(qty) + ' ' + p.name, 'ok');
  };
}

/* ============================================================
   مسح الباركود بالكاميرا
   ============================================================ */
function openScanModal() {
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>مسح باركود</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<div class="scan-target"><video id="scanVideo" playsinline muted></video></div>' +
    '<p class="muted small" id="scanHint">وجّه الكاميرا ناحية الباركود…</p>' +
    '<label class="field"><span>أو اكتب رقم الباركود</span>' +
      '<div class="row gap"><input class="input" id="manualBarcode" dir="ltr" inputmode="numeric" style="flex:1">' +
      '<button class="btn btn-soft" id="btnManualBarcode">بحث</button></div></label>' +
    '<div class="modal-actions"><button class="btn btn-ghost" data-close="1">إغلاق</button></div>';
  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { stopScan(); closeModal(); });
  $('#btnManualBarcode').onclick = () => handleBarcode($('#manualBarcode').value.trim());

  const video = $('#scanVideo');
  if (!BarcodeScanner.supported()) {
    $('#scanHint').innerHTML = 'المتصفح ده مش بيدعم فتح الكاميرا من الصفحة. اكتب رقم الباركود تحت — أو افتح النظام على موبايل كروم.';
    return;
  }
  state.scanner = new BarcodeScanner();
  state.scanner.start(video, code => {
    handleBarcode(code);
  }, msg => { $('#scanHint').textContent = msg; });
}

function stopScan() {
  if (state.scanner) { state.scanner.stop(); state.scanner = null; }
}

async function handleBarcode(code) {
  const clean = String(code || '').trim();
  if (!clean) return;
  const p = state.products.find(x => x.barcode === clean) || state.products.find(x => x.barcode === completeEan13(clean));
  if (p) {
    addToCart(p.id, 1);
    stopScan();
    closeModal();
    toast('اتضاف: ' + p.name, 'ok');
    return;
  }
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>باركود جديد</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<p>الباركود <strong dir="ltr">' + escapeHtml(clean) + '</strong> مش مسجّل عند أي صنف. تحب تضيفه كصنف جديد؟</p>' +
    '<div class="modal-actions"><button class="btn btn-ghost" data-close="1">إلغاء</button>' +
    '<button class="btn btn-primary" id="btnNewFromBarcode">إضافة صنف</button></div>';
  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);
  $('#btnNewFromBarcode').onclick = () => {
    openProductForm(null);
    const f = $('#fBarcode');
    if (f) f.value = clean;
  };
}

/* ============================================================
   بطاقات الباركود للطباعة
   ============================================================ */
function openBarcodeSheet() {
  const withCodes = state.products.filter(p => p.barcode);
  if (!withCodes.length) { toast('مفيش أصناف بباركود', 'bad'); return; }
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>بطاقات الباركود</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<p class="muted small">اطبعها والصقها على المنتجات. جرّب مسحها من الشاشة أو من ورقة مطبوعة.</p>' +
    '<div class="modal-actions"><button class="btn btn-ghost" data-close="1">إغلاق</button>' +
    '<button class="btn btn-primary" id="btnPrintLabels">طباعة</button></div>';
  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);
  $('#btnPrintLabels').onclick = () => {
    $('#receiptArea').innerHTML = '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:8px;font-family:Cairo,Tahoma,sans-serif">' +
      withCodes.map(p =>
        '<div style="border:1px solid #ccc;border-radius:6px;padding:6px;text-align:center;page-break-inside:avoid">' +
          '<div style="font-size:11px;font-weight:700;margin-bottom:2px">' + escapeHtml(p.name) + '</div>' +
          '<div style="font-size:10px;margin-bottom:3px">' + money(p.price) + '</div>' +
          ean13Svg(p.barcode, { height: 40, moduleW: 1.4 }) +
        '</div>'
      ).join('') + '</div>';
    window.print();
  };
}

/* ============================================================
   التقارير
   ============================================================ */
function chartBars(data, opts = {}) {
  const w = opts.w || 620, h = opts.h || 190;
  const padTop = 20, padBottom = 26, padX = 10;
  const max = Math.max(...data.map(d => d.value), 1);
  const slot = (w - padX * 2) / Math.max(data.length, 1);
  const bw = Math.min(48, slot * 0.64);
  const innerH = h - padTop - padBottom;
  let bars = '';
  data.forEach((d, i) => {
    const bh = Math.max(d.value > 0 ? 3 : 0, (d.value / max) * innerH);
    const x = padX + slot * i + (slot - bw) / 2;
    const y = padTop + innerH - bh;
    bars += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="4" fill="' + (opts.color || '#0f766e') + '"/>';
    if (d.value > 0 && slot > 34) {
      bars += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" font-size="10" fill="#6b7c8c">' + fmt(Math.round(d.value)) + '</text>';
    }
    if (slot > 18) {
      bars += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" font-size="10" fill="#6b7c8c">' + escapeHtml(String(d.label)) + '</text>';
    }
  });
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '" role="img">' +
    '<line x1="' + padX + '" y1="' + (padTop + innerH) + '" x2="' + (w - padX) + '" y2="' + (padTop + innerH) + '" stroke="#e3e8ee"/>' +
    bars + '</svg>';
}

function barList(rows, valueFn, labelFn, subFn) {
  if (!rows.length) return '<div class="empty">مفيش بيانات في الفترة دي.</div>';
  const max = Math.max(...rows.map(valueFn), 1);
  return '<div class="bars">' + rows.map(r =>
    '<div class="bar-row"><span class="bar-label">' + labelFn(r) + '</span>' +
    '<span class="bar-value">' + subFn(r) + '</span>' +
    '<span class="bar-track"><span class="bar-fill" style="width:' + Math.max(3, (valueFn(r) / max) * 100).toFixed(1) + '%"></span></span></div>'
  ).join('') + '</div>';
}

function renderReports() {
  const range = state.range;
  const sales = R.filterByRange(state.sales, range);
  const sum = R.summarize(sales);
  const days = range === 'today' ? 7 : (range === 'month' ? 30 : (range === 'all' ? 14 : 7));
  const byDay = R.salesByDay(state.sales, days);
  const hours = R.salesByHour(sales);
  const best = R.bestHour(sales);
  const tops = R.topItems(sales, 6);
  const pays = R.byPayment(sales);

  $('#kpis').innerHTML =
    '<div class="kpi primary"><div class="k-label">إجمالي المبيعات</div><div class="k-value">' + money(sum.revenue) + '</div>' +
      '<div class="k-sub">' + fmt(sum.items) + ' صنف اتباع</div></div>' +
    '<div class="kpi"><div class="k-label">عدد الفواتير</div><div class="k-value">' + fmt(sum.count) + '</div>' +
      '<div class="k-sub">متوسط الفاتورة ' + money(Math.round(sum.avg)) + '</div></div>' +
    '<div class="kpi"><div class="k-label">صافي الربح</div><div class="k-value">' + money(sum.profit) + '</div>' +
      '<div class="k-sub">بعد خصم التكلفة</div></div>' +
    '<div class="kpi"><div class="k-label">أفضل وقت بيع</div><div class="k-value">' +
      (best ? (best.hour % 12 || 12) + ' ' + (best.hour < 12 ? 'ص' : 'م') : '—') + '</div>' +
      '<div class="k-sub">' + (best ? money(best.value) + ' في الساعة دي' : 'مفيش بيانات') + '</div></div>';

  $('#chartDays').innerHTML = chartBars(byDay.map(d => ({ label: d.label, value: d.value })), { color: '#0f766e' });
  $('#chartHours').innerHTML = chartBars(hours.filter(h => h.hour >= 6).map(h => ({ label: String(h.hour), value: h.value })), { color: '#14b8a6', h: 170 });

  $('#topItems').innerHTML = barList(tops, t => t.qty,
    t => escapeHtml(t.name),
    t => fmt(t.qty) + ' × — ' + money(t.revenue));

  $('#paymentsBreak').innerHTML = barList(pays, p => p.value,
    p => (R.METHOD_LABELS[p.method] || p.method),
    p => money(p.value) + ' (' + fmt(p.count) + ')');

  const recent = sales.slice(0, 12);
  $('#salesList').innerHTML = recent.length ? recent.map(s =>
    '<div class="li" data-sale="' + s.id + '" style="cursor:pointer">' +
      '<div class="li-main"><div class="li-title">' + money(s.total) + ' · ' + fmt(s.items.reduce((a, i) => a + i.qty, 0)) + ' صنف</div>' +
      '<div class="li-sub">' + fullDateTime(s.ts) + ' · ' + (R.METHOD_LABELS[s.method] || s.method) +
      (s.status === 'void' ? ' · <span style="color:var(--danger)">ملغاة</span>' : '') + '</div></div>' +
      '<div class="li-side">›</div></div>'
  ).join('') : '<div class="empty">مفيش فواتير في الفترة دي.</div>';

  $$('[data-sale]').forEach(row => row.onclick = () => openSaleDetail(row.dataset.sale));
}

function openSaleDetail(id) {
  const sale = state.sales.find(s => s.id === id);
  if (!sale) return;
  const card = $('#modalCard');
  card.innerHTML =
    '<div class="modal-head"><h3>فاتورة ' + sale.id.slice(-8) + '</h3><button class="btn btn-ghost btn-sm" data-close="1">✕</button></div>' +
    '<p class="muted small">' + fullDateTime(sale.ts) + ' · ' + (R.METHOD_LABELS[sale.method] || sale.method) + '</p>' +
    '<div class="list">' + sale.items.map(it =>
      '<div class="li"><div class="li-main"><div class="li-title">' + escapeHtml(it.name) + '</div>' +
      '<div class="li-sub">' + fmt(it.qty) + ' × ' + money(it.price) + (it.note ? ' · ' + escapeHtml(it.note) : '') + '</div></div>' +
      '<div class="li-side">' + money(it.qty * it.price) + '</div></div>').join('') + '</div>' +
    '<div class="change-row" style="border-top:1px solid var(--line);margin-top:10px"><span>الإجمالي</span><strong>' + money(sale.total) + '</strong></div>' +
    '<div class="modal-actions">' +
      '<button class="btn btn-ghost" id="btnPrintSale">طباعة</button>' +
      (sale.status !== 'void' ? '<button class="btn btn-danger" id="btnVoidSale">إلغاء الفاتورة</button>' : '') +
    '</div>';
  $('#modal').hidden = false;
  card.querySelectorAll('[data-close]').forEach(b => b.onclick = closeModal);
  $('#btnPrintSale').onclick = () => printReceipt(sale);
  const v = $('#btnVoidSale');
  if (v) v.onclick = async () => {
    if (!confirm('إلغاء الفاتورة؟ هيرجع المخزون زي ما كان.')) return;
    sale.status = 'void';
    for (const it of sale.items) {
      const p = productById(it.productId);
      if (!p) continue;
      p.stock = (p.stock || 0) + it.qty;
      const mov = { id: uid('mov'), ts: Date.now(), productId: p.id, productName: p.name, type: 'in', qty: it.qty, note: 'إلغاء فاتورة', ref: sale.id };
      await db.put('movements', mov);
      state.movements.unshift(mov);
    }
    await db.put('sales', sale);
    await db.putMany('products', sale.items.map(it => productById(it.productId)).filter(Boolean));
    await reloadData();
    renderAll();
    closeModal();
    toast('تم إلغاء الفاتورة', 'ok');
  };
}

function exportCsv() {
  const sales = R.filterByRange(state.sales, state.range);
  const rows = [['التاريخ', 'الوقت', 'الفاتورة', 'الأصناف', 'الإجمالي', 'التكلفة', 'الربح', 'طريقة الدفع', 'الحالة']];
  sales.forEach(s => rows.push([
    shortDate(s.ts), timeStr(s.ts), s.id,
    s.items.map(i => i.name + '×' + i.qty).join(' | '),
    s.total, s.costTotal || 0, (s.total - (s.costTotal || 0)),
    R.METHOD_LABELS[s.method] || s.method,
    s.status === 'void' ? 'ملغاة' : 'مكتملة'
  ]));
  const csv = '\uFEFF' + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'تقرير-المبيعات-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  toast('تم تنزيل التقرير', 'ok');
}

/* ============================================================
   الإعدادات والنسخ الاحتياطي
   ============================================================ */
function renderSettingsForm() {
  $('#setShopName').value = state.settings.shopName || '';
  $('#setLowStock').value = state.settings.lowStockDefault || 5;
  $('#setPhone').value = state.settings.phone || '';
  $('#setSyncUrl').value = state.settings.syncUrl || '';
  updateSyncChip(getSyncState());
}

async function saveSettingsForm() {
  state.settings = await db.saveSettings({
    shopName: $('#setShopName').value.trim() || 'كاشير ذكي',
    lowStockDefault: Number($('#setLowStock').value) || 5,
    phone: $('#setPhone').value.trim(),
    syncUrl: $('#setSyncUrl').value.trim()
  });
  initSync(state.settings);
  renderAll();
  toast('تم حفظ الإعدادات', 'ok');
}

async function backupJson() {
  const data = {
    version: 1,
    exportedAt: new Date().toISOString(),
    products: await db.getAll('products'),
    sales: await db.getAll('sales'),
    movements: await db.getAll('movements'),
    settings: await db.getAll('settings')
  };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'نسخة-كاشير-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  toast('تم تنزيل النسخة', 'ok');
}

async function restoreJson(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data.products) throw new Error('ملف غير صالح');
    await db.clear('products'); await db.clear('sales');
    await db.clear('movements'); await db.clear('settings');
    await db.putMany('products', data.products || []);
    await db.putMany('sales', data.sales || []);
    await db.putMany('movements', data.movements || []);
    await db.putMany('settings', data.settings || []);
    state.settings = await db.getSettings();
    await reloadData();
    renderAll();
    toast('تم الاسترجاع', 'ok');
  } catch (e) {
    toast('الملف مش صالح', 'bad');
  }
}

async function seedDemo() {
  if (!confirm('هيتم مسح البيانات الحالية وتحميل بيانات تجريبية لمحل مصري + مبيعات آخر ١٤ يوم. نكمل؟')) return;
  await db.clear('products'); await db.clear('sales');
  await db.clear('movements'); await db.clear('outbox');
  const products = makeDemoProducts();
  const sales = makeDemoSales(products);
  const movements = makeDemoMovements(products);
  await db.putMany('products', products);
  await db.putMany('sales', sales);
  await db.putMany('movements', movements);
  await db.saveSettings({ shopName: 'كافيه النخيل', phone: '01000000000', lowStockDefault: 10, syncUrl: state.settings.syncUrl || '' });
  state.settings = await db.getSettings();
  await reloadData();
  renderAll();
  toast('تم تحميل البيانات التجريبية', 'ok');
}

async function wipeAll() {
  if (!confirm('هيتم مسح كل الأصناف والفواتير والمخزون نهائيًا. متأكد؟')) return;
  for (const s of ['products', 'sales', 'movements', 'outbox']) await db.clear(s);
  await reloadData();
  renderAll();
  toast('تم مسح البيانات', 'ok');
}

function updateNetChip() {
  const el = $('#netChip');
  const on = navigator.onLine;
  el.textContent = on ? '● متصل' : '● أوفلاين';
  el.className = 'chip ' + (on ? 'ok' : 'warn');
}

function updateSyncChip(st) {
  const el = $('#syncChip');
  if (!st || !st.pending) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = '↑ ' + fmt(st.pending) + ' للرفع';
  el.className = 'chip warn';
  el.title = st.lastError ? ('آخر خطأ: ' + st.lastError) : 'عمليات مستنية المزامنة';
}

/* ============================================================
   الإدخال بالصوت (Web Speech API — عربي مصري)
   ============================================================ */
function setupVoiceSupport() {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) {
    $('#btnMic').style.opacity = '.45';
    $('#voiceHint').innerHTML = 'المتصفح ده مش بيدعم التعرف على الصوت. استخدم مربع الكتابة تحت — بيفهم نفس الصيغة («٢ شاي وقهوة»).';
    return;
  }
  const rec = new Ctor();
  rec.lang = 'ar-EG';
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  rec.onstart = () => { state.listening = true; $('#btnMic').classList.add('listening'); $('#voiceHint').textContent = 'بسمعك… اطلب براحتك'; };
  rec.onend = () => {
    if (state.listening) { try { rec.start(); } catch (e) { /* تجاهل */ } return; }
    $('#btnMic').classList.remove('listening');
    $('#voiceHint').textContent = 'اضغط الميكروفون واطلب بصوتك: «اتنين شاي وواحد قهوة»';
  };
  rec.onerror = ev => {
    const map = {
      'not-allowed': 'محتاج إذن الميكروفون من إعدادات المتصفح.',
      'no-speech': 'مسعتش حاجة — جرّب تاني.',
      'network': 'التعرف على الصوت محتاج إنترنت. اكتب الطلب في المربع تحت.',
      'audio-capture': 'مفيش ميكروفون متاح على الجهاز ده.'
    };
    $('#voiceLive').innerHTML = '<span class="bad">' + (map[ev.error] || ('خطأ: ' + ev.error)) + '</span>';
    if (ev.error === 'not-allowed' || ev.error === 'audio-capture') { state.listening = false; rec.stop(); }
  };
  rec.onresult = ev => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const res = ev.results[i];
      if (res.isFinal) {
        const text = res[0].transcript.trim();
        if (text) applyOrderText(text);
      } else {
        interim += res[0].transcript;
      }
    }
    if (interim) $('#voiceLive').innerHTML = '… ' + escapeHtml(interim);
  };
  state.recognition = rec;
}

function toggleMic() {
  if (!state.recognition) { toast('الصوت مش مدعوم في المتصفح ده — استخدم الكتابة', 'bad'); return; }
  if (state.listening) {
    state.listening = false;
    state.recognition.stop();
    $('#btnMic').classList.remove('listening');
    $('#voiceHint').textContent = 'اضغط الميكروفون واطلب بصوتك: «اتنين شاي وواحد قهوة»';
  } else {
    try { state.recognition.start(); } catch (e) { /* ممكن يكون شغال بالفعل */ }
  }
}

/** بيطبّق طلب مكتوب أو مسموع على الفاتورة */
function applyOrderText(text) {
  const parsed = parseOrder(text, state.products, state.voiceIndex);
  if (parsed.command === 'clear') {
    state.cart = [];
    renderCart();
    $('#voiceLive').innerHTML = 'اتلغى الطلب ✅';
    return;
  }
  if (parsed.command === 'checkout') {
    openPayModal();
    return;
  }
  if (!parsed.items.length && !parsed.unknown.length) return;

  parsed.items.forEach(it => addToCart(it.productId, it.qty, it.note));
  const added = parsed.items.map(it => fmt(it.qty) + ' ' + it.name).join('، ');
  let html = 'سمعت: «' + escapeHtml(text) + '»';
  if (added) html += '<br>اتضاف: ' + escapeHtml(added);
  if (parsed.unknown.length) html += '<br><span class="bad">مش فاهم: ' + escapeHtml(parsed.unknown.join('، ')) + '</span>';
  $('#voiceLive').innerHTML = html;
  if (added) toast('اتضاف للفاتورة', 'ok');
}

/* ============================================================
   ربط الأحداث
   ============================================================ */
function wireEvents() {
  $$('.navbtn').forEach(b => b.onclick = () => navigate(b.dataset.nav));

  $('#posSearch').oninput = debounce(e => { state.search = e.target.value; renderProductGrid(); }, 120);
  $('#btnQuickAdd').onclick = () => {
    const v = $('#quickType').value.trim();
    if (!v) return;
    applyOrderText(v);
    $('#quickType').value = '';
  };
  $('#quickType').onkeydown = e => { if (e.key === 'Enter') $('#btnQuickAdd').click(); };
  $('#btnMic').onclick = toggleMic;
  $('#btnScan').onclick = openScanModal;

  $('#btnClearCart').onclick = () => { if (!state.cart.length) return; state.cart = []; renderCart(); toast('اتمسحت الفاتورة'); };
  $('#btnPay').onclick = openPayModal;
  $('#btnOpenCart').onclick = () => { $('#cartPanel').classList.add('open'); renderCart(); };
  $('#btnCloseCart').onclick = () => { $('#cartPanel').classList.remove('open'); renderCart(); };

  $('#btnAddProduct').onclick = () => openProductForm(null);
  $('#prodSearch').oninput = debounce(renderProductsList, 150);

  $('#rangeTabs').onclick = e => {
    const b = e.target.closest('.tab');
    if (!b) return;
    state.range = b.dataset.range;
    $$('#rangeTabs .tab').forEach(x => x.classList.toggle('active', x === b));
    renderReports();
  };
  $('#btnExportCsv').onclick = exportCsv;

  $('#btnSaveSettings').onclick = saveSettingsForm;
  $('#btnSyncNow').onclick = async () => {
    $('#syncInfo').textContent = 'بيجرّب…';
    const r = await flush();
    $('#syncInfo').textContent = r.sent ? ('اترفع ' + fmt(r.sent) + ' عملية') : (r.skipped ? (r.offline ? 'مفيش إنترنت' : (r.noUrl ? 'مفيش رابط مزامنة' : 'مفيش حاجة مستنية')) : 'فشل الرفع');
  };
  $('#btnBackup').onclick = backupJson;
  $('#btnRestore').onclick = () => $('#fileRestore').click();
  $('#fileRestore').onchange = e => { if (e.target.files[0]) restoreJson(e.target.files[0]); };
  $('#btnSeedDemo').onclick = seedDemo;
  $('#btnWipe').onclick = wipeAll;
  $('#btnBarcodeSheet').onclick = openBarcodeSheet;

  window.addEventListener('online', updateNetChip);
  window.addEventListener('offline', updateNetChip);

  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') { stopScan(); closeModal(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { stopScan(); closeModal(); } });
}

function closeModal() {
  $('#modal').hidden = true;
  $('#modalCard').innerHTML = '';
}

/* ============================================================
   PWA: التثبيت والخدمة اللي بتشتغل أوفلاين
   ============================================================ */
let deferredPrompt = null;

function setupInstall() {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    $('#btnInstall').hidden = false;
  });
  const doInstall = async () => {
    if (!deferredPrompt) {
      toast('التثبيت متاح من قائمة المتصفح: «إضافة إلى الشاشة الرئيسية»');
      return;
    }
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('#btnInstall').hidden = true;
  };
  $('#btnInstall').onclick = doInstall;
  $('#btnInstall2').onclick = doInstall;
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(() => { /* بعض المتصفحات بتمنع الـ SW على http */ });
}

/* ============================================================
   التشغيل
   ============================================================ */
init().then(() => {
  document.body.classList.add('ready');
  /* أدوات مساعدة للاختبار الآلي وللعرض في المناقشة */
  window.KASHIER = {
    state, addToCart, cartTotal, cartCount, parseOrder: (t) => parseOrder(t, state.products, state.voiceIndex),
    applyOrderText, completeSale, openPayModal, renderAll, reloadData, seedDemo, openBarcodeSheet
  };
}).catch(err => {
  console.error(err);
  const t = document.getElementById('toastWrap');
  if (t) t.innerHTML = '<div class="toast bad">حصل خطأ في التشغيل: ' + escapeHtml(err.message) + '</div>';
});
