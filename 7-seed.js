/* ============================================================
   بيانات تجريبية لمحل مصري واقعي (كافيه/كشك شعبي)
   الأسعار بالجنيه المصري، وتكلفة كل صنف محفوظة لحساب الربح.
   ============================================================ */

import { ean13CheckDigit } from './barcode.js';
import { uid, startOfDay } from './util.js';

function bc(seed) {
  const s = String(seed).padStart(12, '0').slice(0, 12);
  return s + ean13CheckDigit(s);
}

export const DEMO_PRODUCTS = [
  { name: 'شاي', category: 'مشروبات ساخنة', price: 10, cost: 3, stock: 180, aliases: ['شاى', 'اتاي'] },
  { name: 'شاي بلبن', category: 'مشروبات ساخنة', price: 15, cost: 5, stock: 120, aliases: ['شاي باللبن', 'لبن شاي'] },
  { name: 'قهوة تركي', category: 'مشروبات ساخنة', price: 25, cost: 8, stock: 90, aliases: ['تركي', 'قهوة', 'قهوه تركي'] },
  { name: 'قهوة أمريكاني', category: 'مشروبات ساخنة', price: 30, cost: 9, stock: 70, aliases: ['امريكاني', 'امريكان'] },
  { name: 'نسكافيه', category: 'مشروبات ساخنة', price: 35, cost: 12, stock: 60, aliases: ['نسكافية', 'كافيه'] },
  { name: 'قهوة فرنساوي', category: 'مشروبات ساخنة', price: 40, cost: 14, stock: 45, aliases: ['فرنساوي'] },
  { name: 'حلبة', category: 'مشروبات ساخنة', price: 12, cost: 4, stock: 50, aliases: ['حلبه'] },
  { name: 'سحلب', category: 'مشروبات ساخنة', price: 30, cost: 10, stock: 40, aliases: ['سحلب بالمكسرات'] },

  { name: 'مياه معدنية', category: 'مشروبات باردة', price: 5, cost: 2.5, stock: 240, aliases: ['مياه', 'ميه', 'ماء'] },
  { name: 'بيبسي', category: 'مشروبات باردة', price: 20, cost: 12, stock: 96, aliases: ['ببسي', 'كولا', 'كوكاكولا'] },
  { name: 'عصير مانجو', category: 'مشروبات باردة', price: 45, cost: 20, stock: 40, aliases: ['مانجو', 'مانجا'] },
  { name: 'عصير برتقال', category: 'مشروبات باردة', price: 40, cost: 18, stock: 40, aliases: ['برتقال', 'برتقان'] },
  { name: 'ليمون بالنعناع', category: 'مشروبات باردة', price: 30, cost: 10, stock: 50, aliases: ['ليمون', 'نعناع'] },
  { name: 'مشروب طاقة', category: 'مشروبات باردة', price: 40, cost: 30, stock: 24, aliases: ['ريد بُل', 'ريد بول'] },

  { name: 'ساندوتش فول', category: 'ساندوتشات', price: 15, cost: 6, stock: 60, aliases: ['فول'] },
  { name: 'ساندوتش طعمية', category: 'ساندوتشات', price: 12, cost: 5, stock: 60, aliases: ['طعمية', 'فلافل', 'طعميه'] },
  { name: 'ساندوتش جبنة', category: 'ساندوتشات', price: 20, cost: 9, stock: 45, aliases: ['جبنة', 'جبنه'] },
  { name: 'ساندوتش بسطرمة', category: 'ساندوتشات', price: 35, cost: 18, stock: 30, aliases: ['بسطرمة', 'بسطرمه'] },
  { name: 'ساندوتش شاورما', category: 'ساندوتشات', price: 55, cost: 32, stock: 25, aliases: ['شاورما'] },
  { name: 'بيتزا مارجريتا', category: 'ساندوتشات', price: 90, cost: 45, stock: 15, aliases: ['بيتزا', 'مارجريتا'] },

  { name: 'بسبوسة', category: 'حلويات', price: 20, cost: 8, stock: 35, aliases: ['بسبوسه'] },
  { name: 'كنافة', category: 'حلويات', price: 35, cost: 15, stock: 25, aliases: ['كنافه'] },
  { name: 'كيك شوكولاتة', category: 'حلويات', price: 30, cost: 12, stock: 28, aliases: ['كيك'] },
  { name: 'رز بلبن', category: 'حلويات', price: 20, cost: 7, stock: 30, aliases: ['رز باللبن'] },
  { name: 'دوناتس', category: 'حلويات', price: 25, cost: 10, stock: 20, aliases: ['دونات', 'دونتس'] },

  { name: 'شيبسي', category: 'سناكس', price: 10, cost: 7, stock: 120, aliases: ['شيبس'] },
  { name: 'بسكويت', category: 'سناكس', price: 5, cost: 3, stock: 150, aliases: ['بسكوت'] },
  { name: 'شوكولاتة', category: 'سناكس', price: 15, cost: 10, stock: 80, aliases: ['شيكولاتة', 'شوكلت'] },
  { name: 'لب سوبر', category: 'سناكس', price: 10, cost: 6, stock: 60, aliases: ['لب'] }
];

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function makeDemoProducts() {
  return DEMO_PRODUCTS.map((p, i) => ({
    id: 'p-' + String(i + 1).padStart(3, '0'),
    name: p.name,
    aliases: p.aliases || [],
    category: p.category,
    price: p.price,
    cost: p.cost,
    stock: p.stock,
    lowStock: 10,
    barcode: bc(200000000000 + (i + 1) * 7),
    unit: 'قطعة',
    active: true,
    demo: true,
    createdAt: Date.now()
  }));
}

/** مبيعات آخر 14 يوم بتوقيتات واقعية (ذروة الصبح وذروة بالليل) */
export function makeDemoSales(products, days = 14, now = Date.now()) {
  const rnd = mulberry32(20261210);
  const sales = [];
  const hotHours = [8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 20, 21, 22];
  const weights = [3, 6, 9, 11, 10, 7, 4, 6, 9, 12, 11, 7, 4];
  const totalW = weights.reduce((a, b) => a + b, 0);

  for (let d = days - 1; d >= 0; d--) {
    const dayStart = startOfDay(now) - d * 86400000;
    const weekend = [4, 5].includes(new Date(dayStart).getDay());
    const invoiceCount = Math.round((weekend ? 46 : 32) + rnd() * 14);
    for (let n = 0; n < invoiceCount; n++) {
      let r = rnd() * totalW, hi = 0;
      while (r > weights[hi] && hi < weights.length - 1) { r -= weights[hi]; hi++; }
      const hour = hotHours[Math.min(hi, hotHours.length - 1)];
      const ts = dayStart + hour * 3600000 + Math.floor(rnd() * 60) * 60000 + Math.floor(rnd() * 60) * 1000;
      if (ts > now) continue;

      const itemCount = 1 + Math.floor(rnd() * 3);
      const items = [];
      for (let k = 0; k < itemCount; k++) {
        const p = products[Math.floor(rnd() * products.length)];
        const ex = items.find(it => it.productId === p.id);
        if (ex) { ex.qty += 1; continue; }
        items.push({ productId: p.id, name: p.name, price: p.price, cost: p.cost, qty: 1 + (rnd() > 0.82 ? 1 : 0), note: '' });
      }
      const total = items.reduce((a, it) => a + it.price * it.qty, 0);
      const costTotal = items.reduce((a, it) => a + (it.cost || 0) * it.qty, 0);
      const methods = ['cash', 'cash', 'cash', 'cash', 'vodafone', 'instapay'];
      sales.push({
        id: uid('sale'),
        ts,
        items,
        subtotal: total,
        discount: 0,
        total,
        costTotal,
        method: methods[Math.floor(rnd() * methods.length)],
        status: 'completed',
        demo: true,
        synced: true
      });
    }
  }
  return sales.sort((a, b) => a.ts - b.ts);
}

export function makeDemoMovements(products, now = Date.now()) {
  return products.slice(0, 12).map((p, i) => ({
    id: uid('mov'),
    ts: startOfDay(now) - 86400000 * (i % 5) + 9 * 3600000,
    productId: p.id,
    productName: p.name,
    type: 'in',
    qty: 20,
    note: 'توريد من المخزن',
    demo: true
  }));
}
