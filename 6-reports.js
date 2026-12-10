/* ============================================================
   حسابات التقارير — دوال نقية (بدون DOM) عشان تتاختبر لوحدها
   ============================================================ */

import { dayKey, startOfDay, shortDate, dayName } from './util.js';

export function filterByRange(sales, range, now = Date.now()) {
  const list = sales.filter(s => s.status !== 'void');
  if (range === 'all') return list;
  let from;
  if (range === 'today') from = startOfDay(now);
  else if (range === 'week') from = startOfDay(now) - 6 * 86400000;
  else if (range === 'month') from = startOfDay(now) - 29 * 86400000;
  else from = 0;
  return list.filter(s => s.ts >= from);
}

export function summarize(sales) {
  const count = sales.length;
  const revenue = sales.reduce((a, s) => a + (Number(s.total) || 0), 0);
  const cost = sales.reduce((a, s) => a + (Number(s.costTotal) || 0), 0);
  const items = sales.reduce((a, s) => a + s.items.reduce((b, it) => b + it.qty, 0), 0);
  return {
    count,
    revenue,
    cost,
    profit: revenue - cost,
    items,
    avg: count ? revenue / count : 0
  };
}

/** مبيعات كل يوم لآخر عدد أيام */
export function salesByDay(sales, days = 7, now = Date.now()) {
  const buckets = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const ts = startOfDay(now) - i * 86400000;
    buckets.set(dayKey(ts), { key: dayKey(ts), label: dayName(ts).replace('ال', ''), date: shortDate(ts), value: 0, count: 0 });
  }
  sales.forEach(s => {
    const k = dayKey(s.ts);
    const b = buckets.get(k);
    if (b) { b.value += Number(s.total) || 0; b.count += 1; }
  });
  return Array.from(buckets.values());
}

/** المبيعات موزّعة على 24 ساعة */
export function salesByHour(sales) {
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, value: 0, count: 0 }));
  sales.forEach(s => {
    const h = new Date(s.ts).getHours();
    hours[h].value += Number(s.total) || 0;
    hours[h].count += 1;
  });
  return hours;
}

export function bestHour(sales) {
  const hours = salesByHour(sales);
  const best = hours.reduce((a, b) => (b.value > a.value ? b : a), hours[0]);
  return best.value > 0 ? best : null;
}

export function topItems(sales, limit = 5) {
  const map = new Map();
  sales.forEach(s => s.items.forEach(it => {
    const row = map.get(it.productId) || { productId: it.productId, name: it.name, qty: 0, revenue: 0 };
    row.qty += it.qty;
    row.revenue += it.qty * it.price;
    map.set(it.productId, row);
  }));
  return Array.from(map.values()).sort((a, b) => b.qty - a.qty).slice(0, limit);
}

export function byPayment(sales) {
  const map = new Map();
  sales.forEach(s => {
    const k = s.method || 'cash';
    const row = map.get(k) || { method: k, value: 0, count: 0 };
    row.value += Number(s.total) || 0;
    row.count += 1;
    map.set(k, row);
  });
  return Array.from(map.values()).sort((a, b) => b.value - a.value);
}

export const METHOD_LABELS = {
  cash: 'كاش',
  vodafone: 'فودافون كاش',
  instapay: 'إنستاباي',
  card: 'بطاقة'
};
