/* ============================================================
   محرّك فهم الطلب العربي
   بياخد جملة عامية زي «اتنين شاي وواحد قهوة تركي» ويحوّلها لأصناف وكميات.
   نفس المحرّك بيستخدم للصوت وللكتابة، فلو النت قطع أو الميكروفون مش متاح
   البائع يكتب الطلب بنفس الصيغة والنتيجة واحدة.
   ============================================================ */

import { normalizeArabic } from './util.js';

/* كلمات الأرقام بالعامية المصرية والفصحى */
export const NUMBER_WORDS = {
  'واحد': 1, 'واحده': 1, 'واحدة': 1, '١': 1,
  'اتنين': 2, 'اثنين': 2, 'اتنان': 2, 'تنين': 2, 'اتنتين': 2, '٢': 2,
  'تلاته': 3, 'تلاتة': 3, 'ثلاثه': 3, 'ثلاثة': 3, 'تلات': 3, 'ثلاث': 3, '٣': 3,
  'اربعه': 4, 'أربعة': 4, 'اربع': 4, 'أربع': 4, '٤': 4,
  'خمسه': 5, 'خمسة': 5, 'خمس': 5, '٥': 5,
  'سته': 6, 'ستة': 6, 'ست': 6, '٦': 6,
  'سبعه': 7, 'سبعة': 7, 'سبع': 7, '٧': 7,
  'تمانيه': 8, 'ثمانية': 8, 'تمانه': 8, 'تمن': 8, '٨': 8,
  'تسعه': 9, 'تسعة': 9, 'تسع': 9, '٩': 9,
  'عشره': 10, 'عشرة': 10, 'عشر': 10, '١٠': 10,
  'حداشر': 11, 'احدعشر': 11, 'احد عشر': 11,
  'اتناشر': 12, 'اثناعشر': 12, 'اثنا عشر': 12,
  'عشرين': 20, 'عشرون': 20, 'تلاتين': 30, 'ثلاثين': 30,
  'اربعين': 40, 'خمسين': 50, 'ميه': 100, 'مية': 100, 'مئه': 100, 'مائة': 100,
  'نص': 0.5, 'نصف': 0.5, 'ربع': 0.25, 'دبل': 2, 'ضعف': 2
};

/* كلمات ملهاش لازمة في الطلب — بتتجاهل ومش بتتحسب «مش فاهم» */
const FILLER = new Set([
  'عايز', 'عاوز', 'محتاج', 'هات', 'هاتلي', 'اطلب', 'اطلبلي', 'اعمل', 'اضف', 'ضيف',
  'لو', 'سمحت', 'من', 'فضلك', 'كمان', 'مع', 'و', 'في', 'علي', 'على', 'بعد', 'بس',
  'كده', 'يا', 'حاجه', 'حاجة', 'صنف', 'بتاع', 'ال', 'يعني', 'تمام', 'شكرا', 'شكرًا'
]);

/* إضافات على الصنف: بتتشال من النص وبتتسجل كملاحظة على آخر صنف */
const MODIFIERS = [
  'من غير سكر', 'بدون سكر', 'مش سكر', 'سكر زياده', 'زياده سكر', 'سكر زيادة', 'سكر',
  'من غير تلج', 'بدون تلج', 'تلج', 'سخن', 'ساقع', 'بارد', 'مش حار', 'حار', 'كبير', 'صغير'
];

const CLEAR_WORDS = ['الغاء', 'امسح', 'مسح', 'شيل الطلب', 'الغاء الطلب', 'فرغ'];
const CHECKOUT_WORDS = ['خلص', 'كفايه', 'الفاتوره', 'الحساب', 'الدفع', 'ادفع', 'تمام كده'];

/** بيبني فهرس العبارات: كل اسم صنف وكل جزء منه، عشان نلاقي أطول تطابق ممكن */
export function buildIndex(products) {
  const index = new Map();
  const add = (phrase, entry) => {
    const key = normalizeArabic(phrase);
    if (!key) return;
    const list = index.get(key) || [];
    if (!list.some(x => x.productId === entry.productId && x.full === entry.full)) list.push(entry);
    index.set(key, list);
  };
  products.forEach(p => {
    if (p.active === false) return;
    const names = [p.name, ...(p.aliases || [])].filter(Boolean);
    names.forEach(name => {
      const toks = normalizeArabic(name).split(' ').filter(Boolean);
      for (let n = Math.min(4, toks.length); n >= 1; n--) {
        for (let i = 0; i + n <= toks.length; i++) {
          const phrase = toks.slice(i, i + n).join(' ');
          add(phrase, { productId: p.id, full: n === toks.length && i === 0, nameTokens: toks.length, n });
        }
      }
    });
  });
  return index;
}

function pickBest(cands, n) {
  if (!cands || !cands.length) return null;
  const sorted = [...cands].sort((a, b) => {
    const af = a.full ? 1 : 0, bf = b.full ? 1 : 0;
    if (af !== bf) return bf - af;                 // الاسم الكامل أهم
    if (a.n !== b.n) return b.n - a.n;             // العبارة الأطول أهم
    return a.nameTokens - b.nameTokens;            // الاسم الأخصر أقرب للصنف المفرد
  });
  return sorted[0];
}

/**
 * تحليل طلب مكتوب أو مسموع.
 * @returns {{command: string|null, items: Array, unknown: string[], normalized: string}}
 */
export function parseOrder(text, products, index) {
  const idx = index || buildIndex(products);
  const byId = new Map(products.map(p => [p.id, p]));
  const normalized = normalizeArabic(text || '');
  const rawTokens = normalized.split(' ').filter(Boolean);

  const result = { command: null, items: [], unknown: [], normalized };

  if (!rawTokens.length) return result;

  const joined = ' ' + rawTokens.join(' ') + ' ';
  if (CHECKOUT_WORDS.some(w => joined.includes(' ' + normalizeArabic(w) + ' '))) result.command = 'checkout';
  if (CLEAR_WORDS.some(w => joined.includes(' ' + normalizeArabic(w) + ' '))) result.command = 'clear';
  if (result.command) return result;

  /* 1) شيل الإضافات وحوّلها لعلامة مكانها */
  const MARK = '\u0000';
  const tokens = [];
  let i = 0;
  const mods = MODIFIERS.map(m => normalizeArabic(m).split(' ')).sort((a, b) => b.length - a.length);
  while (i < rawTokens.length) {
    let hit = null;
    for (const m of mods) {
      if (m.length <= rawTokens.length - i && m.every((t, k) => rawTokens[i + k] === t)) { hit = m; break; }
    }
    if (hit) { tokens.push(MARK + hit.join(' ')); i += hit.length; }
    else { tokens.push(rawTokens[i]); i += 1; }
  }

  /* 2) المطابقة */
  let pendingQty = 0;
  let lastItem = null;
  let lastItemAge = 0;

  for (let k = 0; k < tokens.length;) {
    const tok = tokens[k];
    lastItemAge++;

    if (tok.startsWith(MARK)) {
      const note = tok.slice(1);
      if (lastItem) lastItem.note = lastItem.note ? lastItem.note + ' + ' + note : note;
      k++;
      continue;
    }

    /* رقم بالحروف أو بالأرقام — والواو الملزوقة زي «وواحد» */
    const numWord = NUMBER_WORDS[tok] != null ? NUMBER_WORDS[tok]
      : (tok.length > 1 && tok[0] === 'و' && NUMBER_WORDS[tok.slice(1)] != null ? NUMBER_WORDS[tok.slice(1)] : null);
    if (numWord != null) { pendingQty = numWord; k++; continue; }

    const numDigits = /^\d+(\.\d+)?$/.test(tok) ? parseFloat(tok)
      : (tok.length > 1 && tok[0] === 'و' && /^\d+(\.\d+)?$/.test(tok.slice(1)) ? parseFloat(tok.slice(1)) : null);
    if (numDigits != null) { pendingQty = numDigits; k++; continue; }

    let matched = false;
    let reach = 0;
    while (k + reach < tokens.length && !tokens[k + reach].startsWith(MARK)) reach++;
    const maxN = Math.min(4, reach);
    for (let n = maxN; n >= 1; n--) {
      const phrase = tokens.slice(k, k + n).filter(t => !t.startsWith(MARK)).join(' ');
      const best = pickBest(idx.get(phrase), n);
      if (best) {
        pushItem(best.productId, pendingQty || 1);
        pendingQty = 0;
        k += n;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    /* «وشاي» — الواو ملزوقة بأول الصنف */
    if (tok.length > 2 && tok[0] === 'و' && !FILLER.has(tok)) {
      const best = pickBest(idx.get(tok.slice(1)), 1);
      if (best) { pushItem(best.productId, pendingQty || 1); pendingQty = 0; k++; continue; }
    }

    if (!FILLER.has(tok)) result.unknown.push(tok);
    k++;
  }

  function pushItem(productId, qty) {
    const p = byId.get(productId);
    if (!p) return;
    const existing = result.items.find(it => it.productId === productId);
    if (existing) {
      existing.qty += qty;
      lastItem = existing;
    } else {
      const item = { productId, name: p.name, price: p.price, qty, note: '' };
      result.items.push(item);
      lastItem = item;
    }
    lastItemAge = 0;
  }

  if (pendingQty > 0 && lastItem) lastItem.qty = pendingQty;

  return result;
}

/** كمية من كلمة واحدة (بتستخدم في الاختبارات وفي واجهة الإدخال السريع) */
export function quantityFromWord(word) {
  const w = normalizeArabic(word);
  if (NUMBER_WORDS[w] != null) return NUMBER_WORDS[w];
  if (/^\d+(\.\d+)?$/.test(w)) return parseFloat(w);
  return null;
}
