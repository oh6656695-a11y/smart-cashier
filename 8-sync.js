/* ============================================================
   المزامنة: كل فاتورة بتتسجل في «طابور» محلي.
   لو النت موجود ورابط المزامنة متظبط، الطابور بيتبعت ويتمسح.
   لو النت قطع، العمليات بتستنى وبتتبعت أول ما يرجع.
   ============================================================ */

import { getAll, del, put, enqueue } from './db.js';

let settingsRef = { syncUrl: '' };
let state = { pending: 0, lastError: '', lastOkAt: 0, busy: false };
let listeners = [];

export function initSync(settings) {
  settingsRef = settings;
  refreshCount();
  window.addEventListener('online', () => flush());
  setInterval(() => flush(), 60000);
}

export function onSyncChange(fn) { listeners.push(fn); }
function emit() { listeners.forEach(fn => fn({ ...state })); }

export async function refreshCount() {
  const rows = await getAll('outbox');
  state.pending = rows.length;
  emit();
  return state.pending;
}

export function getSyncState() { return { ...state }; }

/** بيبعت الطابور للسحابة. بيرجّع {sent, failed, skipped} */
export async function flush() {
  if (state.busy) return { skipped: true };
  const rows = await getAll('outbox');
  state.pending = rows.length;
  if (!rows.length) { emit(); return { sent: 0, failed: 0 }; }
  if (!navigator.onLine) { state.lastError = 'مفيش إنترنت'; emit(); return { skipped: true, offline: true }; }
  if (!settingsRef.syncUrl) { state.lastError = 'مفيش رابط مزامنة'; emit(); return { skipped: true, noUrl: true }; }

  state.busy = true;
  let sent = 0;
  try {
    const payload = {
      shop: settingsRef.shopName || 'كاشير ذكي',
      sentAt: new Date().toISOString(),
      ops: rows.slice(0, 100).map(r => ({ id: r.id, type: r.type, ts: r.ts, data: r.data }))
    };
    const res = await fetch(settingsRef.syncUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    for (const r of rows.slice(0, 100)) { await del('outbox', r.id); sent++; }
    state.lastOkAt = Date.now();
    state.lastError = '';
  } catch (e) {
    state.lastError = (e && e.message) || 'فشل الاتصال';
    for (const r of rows.slice(0, 100)) { await put('outbox', { ...r, tries: (r.tries || 0) + 1 }); }
  } finally {
    state.busy = false;
    await refreshCount();
  }
  return { sent, failed: rows.length - sent };
}

export async function queueSale(sale) {
  await enqueue({ type: 'sale', data: sale });
  await refreshCount();
  setTimeout(() => flush(), 400);
}

export async function queueMovement(mov) {
  await enqueue({ type: 'movement', data: mov });
  await refreshCount();
}

export const APPS_SCRIPT_SNIPPET = `function doPost(e) {
  var body = JSON.parse(e.postData.contents);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('المبيعات') || ss.insertSheet('المبيعات');
  if (sh.getLastRow() === 0) sh.appendRow(['التاريخ','الفاتورة','الإجمالي','طريقة الدفع','الأصناف']);
  body.ops.forEach(function (op) {
    if (op.type === 'sale') {
      var d = op.data;
      sh.appendRow([new Date(d.ts), d.id, d.total, d.method, d.items.map(function(i){ return i.name + '×' + i.qty; }).join(', ')]);
    }
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;
