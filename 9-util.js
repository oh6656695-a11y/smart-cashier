/* أدوات مساعدة عامة: تنسيق الأرقام، تطبيع العربي، تنبيهات */

export const CURRENCY = 'ج.م';

const nf0 = new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('ar-EG-u-nu-latn', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function fmt(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? nf0.format(v) : nf2.format(v);
}

export function money(n) {
  return fmt(n) + ' ' + CURRENCY;
}

/** يحوّل الأرقام العربية-الهندية (٠١٢) والفارسية إلى أرقام لاتينية */
export function toLatinDigits(s) {
  return String(s == null ? '' : s).replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x0660)
    .replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x06F0);
}

/** تطبيع النص العربي: شيل التشكيل، توحيد الألف والياء والتاء المربوطة، شيل التطويل */
export function normalizeArabic(text) {
  return toLatinDigits(text)
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

let counter = 0;
export function uid(prefix = 'id') {
  counter = (counter + 1) % 100000;
  return prefix + '-' + Date.now().toString(36) + '-' + counter.toString(36) + Math.random().toString(36).slice(2, 6);
}

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

export function dayKey(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export function dayName(ts) { return AR_DAYS[new Date(ts).getDay()]; }
export function shortDate(ts) {
  const d = new Date(ts);
  return d.getDate() + ' ' + AR_MONTHS[d.getMonth()];
}
export function timeStr(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  let h = d.getHours();
  const ampm = h < 12 ? 'ص' : 'م';
  h = h % 12 || 12;
  return h + ':' + p(d.getMinutes()) + ' ' + ampm;
}
export function fullDateTime(ts) {
  return dayName(ts) + ' ' + shortDate(ts) + ' — ' + timeStr(ts);
}

export function toast(msg, type = '') {
  const wrap = document.getElementById('toastWrap');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, 2100);
  setTimeout(() => el.remove(), 2500);
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
