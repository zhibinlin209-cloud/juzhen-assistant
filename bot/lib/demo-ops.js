/* 演示版运营驾驶舱接口 /api/ops（林总 12-10：录屏用，数全是编的）
   格式照真接口（web.js 的 /api/ops + opsreport.js 的 rangeData / totals / trend / daily / period），
   数一律由 world.js 按「门店 + 日期」算出来：同一天每次打开都一样，各店加起来等于合计，环比、同比、每小时、分市都对得上。
   不读任何真实数据，只 require('./demo-world')。 */
'use strict';
const W = require('./demo-world');
const { STORES, seed, noise, int, r0, r2, addDays, dates, wd, WEEK } = W;

const DAY = 864e5;
/* 运营页上的店名：城市 + 分店（页面 short() 会去掉城市和「店」字，剩「天河」这样的短名） */
const SN = s => s.city + s.short;
const short = n => String(n).replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, '').replace(/店$/, '');
const fmt = n => n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('en-US');
const wan = n => n == null || !isFinite(n) ? '—' : (Math.abs(n) >= 1e4 ? (n / 1e4).toFixed(n >= 1e5 ? 1 : 2).replace(/\.?0+$/, '') + '万' : fmt(n));
const pc = (a, b) => a == null || b == null || !b ? null : (a - b) / b;
const ps = x => x == null || !isFinite(x) ? '—' : (x > 0 ? '+' : '') + Math.round(x * 100) + '%';
const dec = (n, k) => n == null || !isFinite(n) ? '—' : (+n).toFixed(k == null ? 1 : k);
const wk = d => '周' + WEEK[wd(d)];
const span = (f, t) => Math.round((Date.parse(t) - Date.parse(f)) / DAY) + 1;
const hk = hh => { const h = +String(hh).slice(0, 2); return h < 6 ? h + 24 : h; };

/* ---------- 每小时开台的样子（按结账时间）：午市 11–15 点，晚市 16–21 点，宵夜 22 点以后 ---------- */
const HOURS = ['11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00', '00:00', '01:00'];
const HW = [0.03, 0.09, 0.08, 0.035, 0.012, 0.012, 0.06, 0.13, 0.16, 0.12, 0.08, 0.08, 0.06, 0.04, 0.012];
const segOf = hh => { const h = hk(hh); return h < 16 ? 'lunch' : h < 22 ? 'dinner' : 'night'; };
const TABLE_K = { lunch: 0.75, dinner: 1.15, night: 0.85 }; /* 每桌花的钱：晚市最高 */
/* 按权重分整数（最大余数法），总数不变 */
function alloc(total, w) {
  const sw = w.reduce((a, b) => a + b, 0) || 1; const raw = w.map(x => total * x / sw); const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
  return out;
}

/* ---------- 菜品、饮料、赠菜方式（编的通用名字） ---------- */
const DRINKS = ['冻柠茶', '鲜榨玉米汁', '扎啤', '椰子汁'];
const GIFT_T = ['手动折扣·手动赠菜', '收藏打卡·送小食', '会员生日·赠甜品'];
/* 菜价按菜的类别定：海鲜贵、粥粉面便宜 */
const price = n => /蟹|虾|扇贝|九肚鱼|花甲/.test(n) ? int(88, 168, 'dprice', n) : /鹅|鸡/.test(n) ? int(68, 128, 'dprice', n) : /面|河|炸两/.test(n) ? int(28, 46, 'dprice', n) : /粥/.test(n) ? int(48, 88, 'dprice', n) : int(42, 78, 'dprice', n);
const dishPop = n => 0.4 + seed('dpop', n) * 1.2;

/* ---------- 某店某天（相当于真接口里管家 + 门店日报的一天） ---------- */
const CACHE = new Map();
function storeDay(s, d) {
  const key = s.id + d; if (CACHE.has(key)) return CACHE.get(key);
  if (CACHE.size > 30000) CACHE.clear();
  const r = W.rev(s, d); if (!r) { CACHE.set(key, null); return null; }
  const weekend = [0, 6].includes(wd(d));
  const lb = (0.6 + seed('lb', s.id) * 0.8) * (weekend ? 1.4 : 1), nb = 0.7 + seed('nb', s.id) * 0.8;
  const w = HW.map((x, i) => x * (segOf(HOURS[i]) === 'lunch' ? lb : segOf(HOURS[i]) === 'night' ? nb : 1) * noise(0.25, 'hw', s.id, d, i));
  const ht = alloc(r.tables, w), hp = alloc(r.guests, ht.map((t, i) => t * noise(0.1, 'hp', s.id, d, i)));
  const af = ht.map((t, i) => t * TABLE_K[segOf(HOURS[i])] * noise(0.08, 'ha', s.id, d, i)); const sa = af.reduce((a, b) => a + b, 0) || 1;
  const hours = HOURS.map((hh, i) => ({ hh, tables: ht[i], people: hp[i], amt: r2(r.dine * af[i] / sa) })).filter(h => h.tables > 0);
  const seg = {}; for (const k of ['lunch', 'dinner', 'night']) seg[k] = { tables: 0, people: 0, amt: 0 };
  for (const h of hours) { const z = seg[segOf(h.hh)]; z.tables += h.tables; z.people += h.people; z.amt += h.amt; }
  seg.meal = { tables: seg.lunch.tables + seg.dinner.tables, people: seg.lunch.people + seg.dinner.people, amt: seg.lunch.amt + seg.dinner.amt };
  /* 菜品销量 */
  const dishes = W.DISHES.map(n => { const qty = Math.max(0, r0(r.guests * 0.09 * dishPop(n) * noise(0.3, 'dq', s.id, n, d))); return { name: n, qty, amt: qty * price(n) }; });
  const drinks = DRINKS.map((n, i) => { const qty = r0(r.guests * (0.25 - i * 0.05) * noise(0.3, 'drq', s.id, n, d)); return { name: n, qty, amt: qty * (12 + i * 4) }; });
  /* 退菜：挑 1–3 道菜，多数退 1 份 */
  const rn = int(1, 3, 'rn', s.id, d), rtop = [];
  for (let i = 0; i < rn; i++) { const n = W.pick(W.DISHES, 'rd', s.id, d, i); if (rtop.some(z => z.name === n)) continue; const cnt = seed('rc', s.id, d, i) < 0.75 ? 1 : 2; rtop.push({ name: n, cnt, amt: cnt * price(n) }); }
  const refund = { amt: rtop.reduce((t, z) => t + z.amt, 0), cnt: rtop.reduce((t, z) => t + z.cnt, 0), top: rtop };
  /* 赠菜：手动赠菜为主，券 / 活动少一点 */
  const gm = r0(r.dine * (0.004 + seed('gm', s.id) * 0.01) * noise(0.4, 'gmd', s.id, d));
  const gp1 = seed('gp', s.id, d) < 0.7 ? int(20, 120, 'gpa', s.id, d) : 0, gp2 = seed('gq', s.id, d) < 0.25 ? int(30, 90, 'gqa', s.id, d) : 0;
  const gift = { total: gm + gp1 + gp2, manual: gm, promo: gp1 + gp2, types: [{ name: GIFT_T[0], amt: gm }, { name: GIFT_T[1], amt: gp1 }, { name: GIFT_T[2], amt: gp2 }].filter(z => z.amt) };
  const loss = r2(r.dine * (0.002 + seed('ls', s.id) * 0.006) * noise(0.5, 'lsd', s.id, d));
  /* 口碑：评分（门店日报）+ 差评原文（经营宝：点评 / 美团） */
  const rp = W.repDay(s, d); const bad = [];
  let dpBad = 0, mtBad = 0, dyBad = 0, wmBad = 0;
  for (let i = 0; i < rp.bad; i++) { const p = seed('bp', s.id, d, i) < 0.55 ? '点评' : '美团'; if (p === '点评') dpBad++; else mtBad++;
    bad.push({ p, replied: seed('brp', s.id, d, i) < 0.6, star: W.pick([1, 1.5, 2], 'bst', s.id, d, i), t: `${d.slice(5).replace('-', '/')} ${String(int(12, 23, 'bh', s.id, d, i)).padStart(2, '0')}:${String(int(0, 59, 'bm', s.id, d, i)).padStart(2, '0')}`, text: W.pick(W.BAD_TXT, 'btx', s.id, d, i) }); }
  if (seed('wmb', s.id, d) < 0.08) wmBad = 1; if (s.ads.dy && seed('dyb', s.id, d) < 0.05) dyBad = 1;
  /* 美团经营宝：本店和商圈同行 */
  const tr = W.traffic(s, d), f = W.dayF(d) * s.size;
  const core = { view: tr.mtExpo, viewPeer: r2(tr.peerExpo), visit: tr.mtVisit, visitPeer: r2(tr.peerVisit), buy: tr.mtBuy, buyPeer: r2(tr.peerBuy), cvr: tr.mtVisit ? tr.mtBuy / tr.mtVisit : null, cvrPeer: tr.peerVisit ? tr.peerBuy / tr.peerVisit : null,
    collect: r0(14 * f * noise(0.3, 'col', s.id, d)), collectPeer: r2(6.5 * W.dayF(d) * noise(0.15, 'colp', s.region, d)), checkin: r0(8 * f * noise(0.35, 'chk', s.id, d)), checkinPeer: r2(4.2 * W.dayF(d) * noise(0.15, 'chkp', s.region, d)),
    review: rp.good + rp.mid + rp.bad, reviewPeer: r2(4.8 * W.dayF(d) * noise(0.15, 'rvp', s.region, d)) };
  const tu = W.tuanDay(s, d);
  const o = Object.assign({}, r, { seats: s.seats, seg, hours, refund, gift, loss, topAll: dishes.concat(drinks), openRate: Math.min(1, r2(0.84 + seed('or', s.id, d) * 0.16 * Math.min(1.2, W.dayF(d)))), mealMin: int(58, 82, 'mm', s.id, d),
    dp: rp.dpScore, mt: rp.score, dy: s.ads.dy ? r2(4.5 + seed('dys', s.id) * 0.4) : null, wm: r2(4.6 + seed('wms', s.id) * 0.3), dpBad, mtBad, dyBad, wmBad, bad, core, dyl: tu.dy });
  o.dy = o.dy == null ? null : Math.round(o.dy * 10) / 10; o.wm = Math.round(o.wm * 10) / 10;
  CACHE.set(key, o); return o;
}

/* ---------- 环比 / 同比的时段（和真接口一样） ---------- */
const monthShift = (d, k) => { const y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + k; const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12; const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate(); return `${yy}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(+d.slice(8), last)).padStart(2, '0')}`; };
const monthEnd = d => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return `${d.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
function periods(mode, from, to) {
  const n = span(from, to);
  if (mode === 'month') { const pf = monthShift(from.slice(0, 7) + '-01', -1); return { prev: [pf, n >= span(from.slice(0, 7) + '-01', monthEnd(from)) ? monthEnd(pf) : addDays(pf, n - 1)], ly: [monthShift(from, -12), monthShift(to, -12)], prevName: '上个月', lyName: '去年同月' }; }
  if (mode === 'day' || n === 1) return { prev: [addDays(from, -7), addDays(to, -7)], ly: [addDays(from, -364), addDays(to, -364)], prevName: '上周同一天', lyName: '去年同星期几' };
  if (mode === 'week') return { prev: [addDays(from, -7), addDays(to, -7)], ly: [addDays(from, -364), addDays(to, -364)], prevName: '上一周', lyName: '去年同周' };
  return { prev: [addDays(from, -n), addDays(from, -1)], ly: [addDays(from, -364), addDays(to, -364)], prevName: `前 ${n} 天`, lyName: '去年同期' };
}

/* ---------- 某店一段时间合计 ---------- */
function agg(s, f, t, full) {
  const o = { store: SN(s), src: '管家', total: 0, dine: 0, takeout: 0, tables: 0, guests: 0, orders: 0, discount: 0, n: 0, gjN: 0, tkN: 0, seatDays: 0, ftables: 0, refundAmt: null, refundCnt: null, giftAmt: null, giftManual: null, giftPromo: null, loss: null, lossN: 0, seg: null };
  const dishes = {}, hrs = {}, rt = {}, gt = {}; const open = [], meal = [];
  for (const d of dates(f, t)) {
    const x = storeDay(s, d); if (!x) continue; o.n++; o.gjN++; o.tkN++;
    for (const k of ['total', 'dine', 'takeout', 'tables', 'guests', 'orders', 'discount']) o[k] += x[k] || 0;
    o.seatDays += x.seats; o.ftables += x.tables; o.seats = x.seats;
    o.refundAmt = (o.refundAmt || 0) + x.refund.amt; o.refundCnt = (o.refundCnt || 0) + x.refund.cnt;
    o.giftAmt = (o.giftAmt || 0) + x.gift.total; o.giftManual = (o.giftManual || 0) + x.gift.manual; o.giftPromo = (o.giftPromo || 0) + x.gift.promo;
    o.loss = (o.loss || 0) + x.loss; o.lossN++;
    o.seg = o.seg || {}; for (const [k, z] of Object.entries(x.seg)) { const q = o.seg[k] = o.seg[k] || { tables: 0, people: 0, amt: 0, seatDays: 0 }; q.tables += z.tables; q.people += z.people; q.amt += z.amt; q.seatDays += x.seats; }
    for (const h of x.hours) { const q = hrs[h.hh] = hrs[h.hh] || { hh: h.hh, tables: 0, people: 0, amt: 0 }; q.tables += h.tables; q.people += h.people; q.amt += h.amt; }
    open.push(x.openRate);
    if (!full) continue;
    for (const z of x.refund.top) { const q = rt[z.name] = rt[z.name] || { name: z.name, cnt: 0, amt: 0 }; q.cnt += z.cnt; q.amt += z.amt; }
    for (const z of x.gift.types) gt[z.name] = (gt[z.name] || 0) + z.amt;
    meal.push(x.mealMin);
    for (const z of x.topAll) { const q = dishes[z.name] = dishes[z.name] || { name: z.name, qty: 0, amt: 0 }; q.qty += z.qty; q.amt += z.amt; }
    for (const k of ['dpBad', 'mtBad', 'dyBad', 'wmBad']) o[k] = (o[k] || 0) + (x[k] || 0);
    Object.assign(o, { dp: x.dp, mt: x.mt, dy: x.dy, wm: x.wm });
  }
  if (!o.n) return null;
  o.tableAvg = o.tables ? o.dine / o.tables : null; o.perCap = o.guests ? o.dine / o.guests : null;
  o.flip = o.seatDays ? o.ftables / o.seatDays : null; o.openRate = open.length ? open.reduce((a, b) => a + b, 0) / open.length : null;
  for (const z of Object.values(o.seg)) z.flip = z.seatDays ? z.tables / z.seatDays : null;
  const nd = Math.max(1, o.gjN);
  o.hours = Object.values(hrs).sort((a, b) => hk(a.hh) - hk(b.hh)).map(h => ({ hh: h.hh, tables: h.tables / nd, people: h.people / nd, amt: h.amt / nd, flip: o.seats ? h.tables / nd / o.seats : null }));
  if (full) {
    o.giftTop = Object.entries(gt).filter(z => z[1]).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([name, amt]) => ({ name, amt }));
    o.refundTop = Object.values(rt).sort((a, b) => b.amt - a.amt).slice(0, 5);
    const all = Object.values(dishes).sort((a, b) => b.qty - a.qty); o.top = all.filter(z => !DRINKS.includes(z.name)).slice(0, 15); o.drinks = all.filter(z => DRINKS.includes(z.name)).slice(0, 3);
    o.peak = o.hours.filter(h => hk(h.hh) >= 16).sort((a, b) => b.tables - a.tables)[0] || null;
    o.mealMin = meal.length ? Math.round(meal.reduce((a, b) => a + b, 0) / meal.length) : null;
  }
  return o;
}
/* 经营宝（本店 vs 商圈同行）、收藏打卡、抖音核销按一段时间加起来 */
function jAgg(s, f, t) {
  const o = { n: 0 }; const K = ['view', 'viewPeer', 'visit', 'visitPeer', 'buy', 'buyPeer', 'collect', 'collectPeer', 'checkin', 'checkinPeer', 'review', 'reviewPeer']; K.forEach(k => { o[k] = 0; }); let cv = 0, cvp = 0;
  const bad = []; const dy = { verAmt: 0, payAmt: 0, refAmt: 0, verCnt: 0 };
  for (const d of dates(f, t)) { const x = storeDay(s, d); if (!x) continue; o.n++; K.forEach(k => { o[k] += x.core[k]; }); cv += x.core.cvr || 0; cvp += x.core.cvrPeer || 0; bad.push(...x.bad); dy.verAmt += x.dyl.verAmt; dy.payAmt += x.dyl.payAmt; dy.refAmt += x.dyl.refAmt; dy.verCnt += x.dyl.verCnt; }
  if (!o.n) return null;
  for (const k of K) if (/Peer$/.test(k)) o[k] = r2(o[k]);
  o.cvr = cv / o.n; o.cvrPeer = cvp / o.n; o.bad = bad.reverse(); o.dy = dy; return o;
}
/* 新客 / 老客：只有按周的数（最近一个完整的周一到周日，美团 + 点评团购） */
function custWeek(s) {
  const y = W.yesterday(); const mon = addDays(y, -((wd(y) + 6) % 7) - 7), sun = addDays(mon, 6);
  let sold = 0; for (const d of dates(mon, sun)) { const t = W.tuanDay(s, d); sold += t.mt.payCnt + t.dp.payCnt; }
  const oldBuy = r0(sold * (0.08 + seed('ob', s.id, mon) * 0.1)), newBuy = sold - oldBuy;
  const rep = 0.05 + seed('rpc', s.id, mon) * 0.05, peer = 0.06 + seed('rpp', s.region, mon) * 0.02;
  const ds = x => x.replace(/-/g, '');
  return { from: ds(mon), to: ds(sun), newBuy, newPot: r0(newBuy * (22 + seed('np', s.id) * 12)), oldBuy, oldPot: r0(oldBuy * (30 + seed('op', s.id) * 15)), repurchase: r2(rep * 1e4) / 1e4, repurchasePeer: ps((rep - peer) / peer), sold, week: `${mon.replace(/-/g, '/')}-${sun.replace(/-/g, '/')}` };
}

/* ---------- 合计 + 分市 + 全品牌每小时 + 今日重点（照 opsreport.totals） ---------- */
function totals(has) {
  const sum = (L, f) => L.reduce((t, r) => t + (f(r) || 0), 0); const T = {};
  T.ftables = sum(has, r => r.ftables); T.seatDays = sum(has, r => r.seatDays); T.flip = T.seatDays ? T.ftables / T.seatDays : null;
  const pv = has.filter(r => r.prev && r.prev.seatDays); const pF = sum(pv, r => r.prev.seatDays) ? sum(pv, r => r.prev.ftables) / sum(pv, r => r.prev.seatDays) : null; T.flipPrev = pF; T.flipWow = pc(T.flip, pF);
  T.seg = {}; for (const k of ['meal', 'lunch', 'dinner', 'night']) { const L = has.filter(r => r.seg && r.seg[k]); const z = { amt: sum(L, r => r.seg[k].amt), tables: sum(L, r => r.seg[k].tables), seatDays: sum(L, r => r.seg[k].seatDays) }; z.flip = z.seatDays ? z.tables / z.seatDays : null;
    const P = L.filter(r => r.prev && r.prev.seg && r.prev.seg[k]); const pa = sum(P, r => r.prev.seg[k].amt), pt = sum(P, r => r.prev.seg[k].tables), ps_ = sum(P, r => r.prev.seg[k].seatDays); const ca = sum(P, r => r.seg[k].amt), ct = sum(P, r => r.seg[k].tables), cs = sum(P, r => r.seg[k].seatDays);
    z.amtWow = pa ? pc(ca, pa) : null; z.flipWow = ps_ && cs && pt ? pc(ct / cs, pt / ps_) : null; if (L.length) T.seg[k] = z; }
  T.refund = sum(has, r => r.refundAmt); T.refundCnt = sum(has, r => r.refundCnt); T.refundWow = pc(T.refund, sum(has, r => r.prev && r.prev.refundAmt));
  T.gift = sum(has, r => r.giftAmt); T.giftManual = sum(has, r => r.giftManual); T.giftPromo = sum(has, r => r.giftPromo); T.giftWow = pc(T.gift, sum(has, r => r.prev && r.prev.giftAmt));
  const C = has.filter(r => r.cc); if (C.length) { T.collect = sum(C, r => r.cc.collect); T.checkin = sum(C, r => r.cc.checkin); T.collectPeer = sum(C, r => r.cc.collectPeer); T.checkinPeer = sum(C, r => r.cc.checkinPeer); T.collectPeerX = T.collectPeer ? T.collect / T.collectPeer : null; T.checkinPeerX = T.checkinPeer ? T.checkin / T.checkinPeer : null; const CW2 = C.filter(r => r.cc.prevCollect != null); T.collectWow = CW2.length ? pc(sum(CW2, r => r.cc.collect), sum(CW2, r => r.cc.prevCollect)) : null; T.checkinWow = CW2.length ? pc(sum(CW2, r => r.cc.checkin), sum(CW2, r => r.cc.prevCheckin)) : null; }
  T.loss = sum(has, r => r.loss); T.lossN = has.length; T.lossWow = pc(T.loss, sum(has, r => r.prev && r.prev.loss));
  const H = {}; let seats = 0; for (const r of has) { seats += r.seats || 0; for (const h of r.hoursCmp || []) { const q = H[h.hh] = H[h.hh] || { hh: h.hh, tables: 0, prev: null, amt: 0, prevAmt: null }; q.tables += h.tables || 0; q.amt += h.amt || 0; if (h.prev != null) q.prev = (q.prev || 0) + h.prev; if (h.prevAmt != null) q.prevAmt = (q.prevAmt || 0) + h.prevAmt; } }
  T.hours = Object.values(H).sort((a, b) => hk(a.hh) - hk(b.hh)).map(h => Object.assign(h, { flip: seats ? h.tables / seats : null }));
  /* 今日重点 */
  const A = []; const S = r => short(r.store);
  const down = has.filter(r => r.c.total.wow != null && r.c.total.wow < -0.1).sort((a, b) => a.c.total.wow - b.c.total.wow);
  for (const r of down.slice(0, 4)) { const hd = (r.hoursCmp || []).filter(h => h.prev != null).map(h => Object.assign({ d: h.tables - h.prev }, h)).sort((a, b) => a.d - b.d)[0]; const why = []; if (r.c.tables.wow != null && r.c.tables.wow < -0.08) why.push(`开台 ${ps(r.c.tables.wow)}`); if (r.c.perCap.wow != null && r.c.perCap.wow < -0.08) why.push(`人均 ${ps(r.c.perCap.wow)}`); if (r.c.takeout.wow != null && r.c.takeout.wow < -0.2 && r.takeout > 2000) why.push(`外卖 ${ps(r.c.takeout.wow)}`); if (hd && hd.d <= -2) why.push(`${String(hd.hh).slice(0, 2)} 点少开 ${Math.round(-hd.d)} 桌`);
    A.push({ lvl: 'bad', store: r.store, text: `${S(r)} 营业额 ${ps(r.c.total.wow)}${why.length ? '：' + why.join('，') : ''}` }); }
  const fl = has.filter(r => r.flip != null).sort((a, b) => a.flip - b.flip);
  if (fl.length >= 3) { const b = fl[0]; A.push({ lvl: 'bad', store: b.store, text: `翻台垫底：${S(b)} ${dec(b.flip, 2)}（全品牌 ${dec(T.flip, 2)}）${b.c.flip.wow != null ? '，比上期 ' + ps(b.c.flip.wow) : ''}` }); }
  const hdrop = T.hours.filter(h => h.prev != null && h.prev >= 3).map(h => Object.assign({ d: h.tables - h.prev, r: pc(h.tables, h.prev) }, h)).filter(h => h.d <= -3 && h.r <= -0.15).sort((a, b) => a.d - b.d).slice(0, 2);
  for (const h of hdrop) A.push({ lvl: 'warn', text: `${String(h.hh).slice(0, 2)} 点时段全品牌少开 ${Math.round(-h.d)} 桌（${ps(h.r)}）` });
  if (T.seg.night && T.seg.night.amtWow != null && T.seg.night.amtWow < -0.1) A.push({ lvl: 'warn', text: `宵夜营收 ${ps(T.seg.night.amtWow)}，翻台 ${dec(T.seg.night.flip, 2)}（${ps(T.seg.night.flipWow)}）` });
  if (T.seg.meal && T.seg.meal.amtWow != null && T.seg.meal.amtWow < -0.1) A.push({ lvl: 'warn', text: `饭市营收 ${ps(T.seg.meal.amtWow)}，翻台 ${dec(T.seg.meal.flip, 2)}（${ps(T.seg.meal.flipWow)}）` });
  const rf = has.filter(r => r.refundAmt && r.dine).map(r => ({ r, x: r.refundAmt / r.dine })).sort((a, b) => b.x - a.x)[0];
  if (rf && rf.x >= 0.01) A.push({ lvl: 'warn', store: rf.r.store, text: `退菜最多：${S(rf.r)} 退 ${fmt(rf.r.refundAmt)} 元（占堂食 ${(rf.x * 100).toFixed(1)}%）${(rf.r.refundTop || [])[0] ? '，最多是 ' + rf.r.refundTop[0].name.slice(0, 10) : ''}` });
  const lo = has.filter(r => r.loss && r.dine).map(r => ({ r, x: r.loss / r.dine })).sort((a, b) => b.x - a.x)[0];
  if (lo && lo.x >= 0.006) A.push({ lvl: 'warn', store: lo.r.store, text: `报损最高：${S(lo.r)} ${fmt(lo.r.loss)} 元（占堂食 ${(lo.x * 100).toFixed(1)}%）${lo.r.c.loss.wow != null ? '，比上期 ' + ps(lo.r.c.loss.wow) : ''}` });
  const gf = has.filter(r => r.giftManual && r.dine).map(r => ({ r, x: r.giftManual / r.dine })).sort((a, b) => b.x - a.x)[0];
  if (gf && gf.x >= 0.01) A.push({ lvl: 'warn', store: gf.r.store, text: `手动赠菜最多：${S(gf.r)} ${fmt(gf.r.giftManual)} 元（占堂食 ${(gf.x * 100).toFixed(1)}%）${gf.r.c.gift.wow != null ? '，赠菜合计比上期 ' + ps(gf.r.c.gift.wow) : ''}` });
  const ck = has.filter(r => r.cc && r.cc.checkinPeer).map(r => ({ r, x: r.cc.checkin / r.cc.checkinPeer })).sort((a, b) => a.x - b.x)[0];
  if (ck && ck.x < 3) A.push({ lvl: 'warn', store: ck.r.store, text: `打卡最弱：${S(ck.r)} 打卡 ${fmt(ck.r.cc.checkin)} 人，是同行店均的 ${ck.x.toFixed(1)} 倍${ck.r.cc.checkinWow != null ? '，比上期 ' + ps(ck.r.cc.checkinWow) : ''}` });
  const bad = has.map(r => ({ r, n: Math.max((r.dpBad || 0) + (r.mtBad || 0) + (r.dyBad || 0) + (r.wmBad || 0), (r.badText || []).length) })).filter(z => z.n).sort((a, b) => b.n - a.n);
  if (bad.length) A.push({ lvl: 'warn', text: `差评：${bad.slice(0, 3).map(z => S(z.r) + ' ' + z.n + ' 条').join('、')}` });
  const best = has.filter(r => r.c.total.wow != null).sort((a, b) => b.c.total.wow - a.c.total.wow)[0];
  if (best && best.c.total.wow > 0.05) A.push({ lvl: 'good', store: best.store, text: `涨得最好：${S(best)} ${ps(best.c.total.wow)}${best.c.tables.wow != null ? '（开台 ' + ps(best.c.tables.wow) + '）' : ''}` });
  T.alerts = A; return T;
}

/* ---------- 管家 / 经营宝取数状态：演示里一直是好的 ---------- */
function gjStatus() {
  const y = W.yesterday(); const first = '2025-08-18';
  const at = (h, m) => Date.parse(W.today() + 'T00:00:00+08:00') + (h * 60 + m) * 60e3;
  return { days: dates(first, y).length, first, last: y, lastOk: at(6, 12), lastErr: '', failAt: 0, jOk: at(6, 31), jErr: '' };
}

function rangeData(from, to, mode) {
  const yday = W.yesterday(); if (to > yday) to = yday; if (from > to) from = to;
  const P = periods(mode, from, to); const n = span(from, to);
  const rows = [];
  for (const s of STORES) {
    const a = agg(s, from, to, true); if (!a) { rows.push({ store: SN(s), missing: true }); continue; }
    const w = agg(s, P.prev[0], P.prev[1], false), y = agg(s, P.ly[0], P.ly[1], false);
    const ok = b => b && b.n >= Math.max(1, Math.round(a.n * 0.8));
    const cmp = k => ({ wow: ok(w) ? pc(a[k], w[k]) : null, yoy: ok(y) ? pc(a[k], y[k]) : null });
    const jc = jAgg(s, from, to), jp = jAgg(s, P.prev[0], P.prev[1]), jy = jAgg(s, P.ly[0], P.ly[1]);
    a.jyb = { view: jc.view, viewPeer: jc.viewPeer, visit: jc.visit, visitPeer: jc.visitPeer, buy: jc.buy, buyPeer: jc.buyPeer, cvr: jc.cvr, cvrPeer: jc.cvrPeer, collect: jc.collect, collectPeer: jc.collectPeer, checkin: jc.checkin, checkinPeer: jc.checkinPeer, review: jc.review, reviewPeer: jc.reviewPeer, days: jc.n };
    a.badText = jc.bad;
    a.cc = { collect: jc.collect, checkin: jc.checkin, collectPeer: jc.collectPeer, checkinPeer: jc.checkinPeer, days: jc.n, collectWow: jp ? pc(jc.collect, jp.collect) : null, collectYoy: jy ? pc(jc.collect, jy.collect) : null, checkinWow: jp ? pc(jc.checkin, jp.checkin) : null, checkinYoy: jy ? pc(jc.checkin, jy.checkin) : null, prevCollect: jp ? jp.collect : null, prevCheckin: jp ? jp.checkin : null };
    a.dyl = { verAmt: jc.dy.verAmt, payAmt: jc.dy.payAmt, refAmt: jc.dy.refAmt, verCnt: jc.dy.verCnt, days: jc.n, verWow: jp && jp.dy.verAmt ? pc(jc.dy.verAmt, jp.dy.verAmt) : null };
    a.cust = custWeek(s);
    const segC = (k, f) => ({ wow: ok(w) && a.seg[k] && w.seg[k] ? pc(a.seg[k][f], w.seg[k][f]) : null, yoy: ok(y) && a.seg[k] && y.seg[k] ? pc(a.seg[k][f], y.seg[k][f]) : null });
    const cmpN = k => ({ wow: ok(w) && w[k] != null ? pc(a[k], w[k]) : null, yoy: ok(y) && y[k] != null ? pc(a[k], y[k]) : null });
    const wH = {}; for (const h of w.hours) wH[h.hh] = h;
    a.hoursCmp = a.hours.map(h => ({ hh: h.hh, tables: h.tables, prev: wH[h.hh] ? wH[h.hh].tables : 0, amt: h.amt, prevAmt: wH[h.hh] ? wH[h.hh].amt : null, flip: h.flip }));
    for (const h of w.hours) if (!a.hoursCmp.some(z => z.hh === h.hh)) a.hoursCmp.push({ hh: h.hh, tables: 0, prev: h.tables, amt: 0, prevAmt: h.amt, flip: 0 });
    a.hoursCmp.sort((p, q) => hk(p.hh) - hk(q.hh));
    a.prev = { flip: w.flip, refundAmt: w.refundAmt, giftAmt: w.giftAmt, loss: w.loss, seg: w.seg, tables: w.tables, total: w.total, ftables: w.ftables, seatDays: w.seatDays, dine: w.dine };
    rows.push(Object.assign(a, { c: { total: cmp('total'), dine: cmp('dine'), takeout: cmp('takeout'), tables: cmp('tables'), guests: cmp('guests'), perCap: cmp('perCap'), tableAvg: cmp('tableAvg'), flip: cmpN('flip'), openRate: cmpN('openRate'), refund: cmpN('refundAmt'), gift: cmpN('giftAmt'), loss: cmpN('loss'), mealAmt: segC('meal', 'amt'), mealFlip: segC('meal', 'flip'), nightAmt: segC('night', 'amt'), nightFlip: segC('night', 'flip'), lunchAmt: segC('lunch', 'amt'), dinnerAmt: segC('dinner', 'amt') }, last: { wTotal: ok(w) ? w.total : null, yTotal: ok(y) ? y.total : null } }));
  }
  const has = rows.filter(r => !r.missing); const sum = (L, k) => L.reduce((t, r) => t + (r[k] || 0), 0);
  const T = { total: sum(has, 'total'), dine: sum(has, 'dine'), takeout: sum(has, 'takeout'), tables: sum(has, 'tables'), guests: sum(has, 'guests') };
  const wHas = has.filter(r => r.last.wTotal), yHas = has.filter(r => r.last.yTotal);
  T.wow = wHas.length ? pc(sum(wHas, 'total'), wHas.reduce((t, r) => t + r.last.wTotal, 0)) : null; T.yoy = yHas.length ? pc(sum(yHas, 'total'), yHas.reduce((t, r) => t + r.last.yTotal, 0)) : null; T.yoyN = yHas.length;
  T.bad = has.reduce((t, r) => t + (r.dpBad || 0) + (r.mtBad || 0) + (r.dyBad || 0) + (r.wmBad || 0), 0);
  T.badText = has.reduce((t, r) => t + (r.badText || []).length, 0);
  Object.assign(T, totals(has));
  const brand = {}; has.forEach(r => (r.top || []).forEach(z => { brand[z.name] = (brand[z.name] || 0) + z.qty; }));
  T.top = Object.entries(brand).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, qty]) => ({ name, qty }));
  const label = n === 1 ? `${from.slice(5).replace('-', '/')}（${wk(from)}）` : mode === 'month' ? `${from.slice(0, 4)} 年 ${+from.slice(5, 7)} 月${to < monthEnd(from) ? '（到 ' + to.slice(5).replace('-', '/') + '）' : ''}` : `${from.slice(5).replace('-', '/')}–${to.slice(5).replace('-', '/')}（${n} 天）`;
  return { date: to, from, to, n, mode: mode || (n === 1 ? 'day' : 'custom'), label, week: wk(to), prevName: P.prevName, lyName: P.lyName, rows, T, gjOk: true, jybOk: true, gjStatus: gjStatus() };
}

/* ---------- 每店每天营业额走势 ---------- */
function trend(days, end) {
  const yd = W.yesterday(); if (!end || end > yd) end = yd; const out = [];
  for (let k = days - 1; k >= 0; k--) { const d = addDays(end, -k); const o = { date: d }; for (const s of STORES) { const r = W.rev(s, d); o[short(SN(s))] = r ? r.total : null; } out.push(o); }
  return out;
}

/* ---------- 最近推送的日报 / 周报 / 月报（文字格式照真的，分析那段用数字套句子） ---------- */
function storeLine(r, lbl) {
  const L = [];
  L.push(`【${short(r.store)}】营业额 ${wan(r.total)}（${lbl[0]} ${ps(r.c.total.wow)}，${lbl[1]} ${ps(r.c.total.yoy)}）`);
  L.push(`  堂食 ${wan(r.dine)}（${ps(r.c.dine.wow)}）· 外卖 ${wan(r.takeout)}（${ps(r.c.takeout.wow)}）`);
  L.push(`  开台 ${fmt(r.tables)}（${ps(r.c.tables.wow)}）· 人数 ${fmt(r.guests)}（${ps(r.c.guests.wow)}）· 桌均 ${fmt(r.tableAvg)} · 人均 ${fmt(r.perCap)}（${ps(r.c.perCap.wow)}）`);
  L.push(`  翻台 ${dec(r.flip, 2)}（${ps(r.c.flip.wow)}）· 开台率 ${Math.round(r.openRate * 100)}% · 饭市 ${wan(r.seg.meal.amt)} 翻台 ${dec(r.seg.meal.flip, 2)}（${ps(r.c.mealAmt.wow)}） · 宵夜 ${wan(r.seg.night.amt)} 翻台 ${dec(r.seg.night.flip, 2)}（${ps(r.c.nightAmt.wow)}）`);
  { const hd = r.hoursCmp.filter(h => h.prev > 0).map(h => ({ hh: h.hh, d: h.tables - h.prev, r: (h.tables - h.prev) / h.prev })).filter(h => h.d <= -2 && h.r <= -0.2).sort((a, b) => a.d - b.d).slice(0, 2); if (hd.length) L.push(`  掉的时段：${hd.map(h => `${String(h.hh).slice(0, 2)} 点少开 ${Math.round(-h.d)} 桌（${ps(h.r)}）`).join('、')}`); }
  if (r.peak) L.push(`  晚市高峰 ${r.peak.hh} 开台 ${Math.round(r.peak.tables)} · 平均用餐 ${r.mealMin} 分钟`);
  L.push(`  销量前五：${r.top.slice(0, 5).map(x => `${x.name} ${x.qty}`).join('、')}`);
  L.push(`  收藏 ${fmt(r.cc.collect)}（${ps(r.cc.collectWow)}，同行店均 ${fmt(r.cc.collectPeer)}，是同行 ${(r.cc.collect / r.cc.collectPeer).toFixed(1)} 倍）· 打卡 ${fmt(r.cc.checkin)}（${ps(r.cc.checkinWow)}，同行店均 ${fmt(r.cc.checkinPeer)}，是同行 ${(r.cc.checkin / r.cc.checkinPeer).toFixed(1)} 倍）`);
  L.push(`  赠菜 ${fmt(r.giftAmt)} 元（${ps(r.c.gift.wow)}）：手动赠菜 ${fmt(r.giftManual)} · 券/活动赠送 ${fmt(r.giftPromo)}${(r.giftTop || [])[0] ? '，最多 ' + r.giftTop[0].name : ''}`);
  L.push(`  退菜 ${fmt(r.refundAmt)} 元（${ps(r.c.refund.wow)}）${(r.refundTop || [])[0] ? '，最多 ' + r.refundTop[0].name : ''} · 报损 ${fmt(r.loss)} 元（${ps(r.c.loss.wow)}）`);
  const x = r.jyb; const times = (a, b) => a != null && b ? (a / b >= 10 ? Math.round(a / b) : (a / b).toFixed(1)) + '倍' : '—';
  L.push(`  同商圈：曝光 ${wan(x.view)}（同行均 ${fmt(x.viewPeer)}，${times(x.view, x.viewPeer)}）· 团购购买 ${fmt(x.buy)} 人（同行 ${fmt(x.buyPeer)}，${times(x.buy, x.buyPeer)}）· 访问→购买 ${(x.cvr * 100).toFixed(1)}%（同行 ${(x.cvrPeer * 100).toFixed(1)}%）· 打卡 ${fmt(x.checkin)}（同行 ${fmt(x.checkinPeer)}）`);
  { const c = r.cust, tot = c.newBuy + c.oldBuy; L.push(`  新客/老客（${c.from.slice(4, 6)}/${c.from.slice(6)}那周，美团+点评团购买单）：新客 ${fmt(c.newBuy)} · 老客 ${fmt(c.oldBuy)}${tot ? '（老客占 ' + Math.round(c.oldBuy / tot * 100) + '%）' : ''} · 复购率 ${(c.repurchase * 100).toFixed(1)}%（比同行 ${c.repurchasePeer}）`); }
  const sc = [['点评', r.dp], ['美团', r.mt], ['抖音', r.dy], ['外卖', r.wm]].filter(z => z[1] != null).map(z => z[0] + ' ' + z[1]).join(' · ');
  const bad = (r.dpBad || 0) + (r.mtBad || 0) + (r.dyBad || 0) + (r.wmBad || 0);
  L.push(`  评分 ${sc}｜差评 ${bad}${bad ? '（' + [['点评', r.dpBad], ['美团', r.mtBad], ['抖音', r.dyBad], ['外卖', r.wmBad]].filter(z => z[1]).map(z => z[0] + z[1]).join('、') + '）' : ''}`);
  return L.join('\n');
}
function analysis(D, kind) {
  const rows = D.rows.filter(r => !r.missing); const T = D.T;
  const worst = rows.slice().sort((a, b) => a.c.total.wow - b.c.total.wow).slice(0, 2), best = rows.slice().sort((a, b) => b.c.total.wow - a.c.total.wow)[0];
  const why = r => r.c.tables.wow < r.c.perCap.wow ? `主要是开台少了（${ps(r.c.tables.wow)}）` : `主要是人均掉了（${ps(r.c.perCap.wow)}）`;
  const L = [`${kind === '日报' ? '昨天' : '这段时间'}全部门店营业额 ${wan(T.total)}，比${D.prevName} ${ps(T.wow)}，比${D.lyName} ${ps(T.yoy)}。`];
  for (const r of worst) if (r.c.total.wow < 0) L.push(`${short(r.store)} 营业额 ${ps(r.c.total.wow)}，${why(r)}，建议店长看一下晚市排位和等位安排，今晚在点评、美团上多推一下双人套餐。`);
  if (best && best.c.total.wow > 0) L.push(`${short(best.store)} 表现最好（${ps(best.c.total.wow)}），开台 ${ps(best.c.tables.wow)}，做法可以在其他店复制。`);
  if (T.bad) L.push(`差评 ${T.bad} 条，未回复的今天之内回完。`);
  return L.join('\n');
}
function reportText(D, kind) {
  const T = D.T; const sg = T.seg; const isDay = kind === '日报';
  const lbl = isDay ? ['环比', '同比'] : ['比' + D.prevName, '比' + D.lyName];
  const head = isDay ? [`📊 运营日报 · ${D.date.slice(5).replace('-', '/')}（${D.week}）`, `全部门店营业额 ${wan(T.total)}（环比 ${ps(T.wow)}，同比 ${ps(T.yoy)}）`, `堂食 ${wan(T.dine)} · 外卖 ${wan(T.takeout)} · 开台 ${fmt(T.tables)} · 人数 ${fmt(T.guests)} · 差评 ${T.bad} 条`]
    : [`📅 运营${kind} · ${D.from.slice(5).replace('-', '/')}–${D.to.slice(5).replace('-', '/')}`, `全部门店营业额 ${wan(T.total)}（比${D.prevName} ${ps(T.wow)}，比${D.lyName} ${ps(T.yoy)}）`, `堂食 ${wan(T.dine)} · 外卖 ${wan(T.takeout)} · 开台 ${fmt(T.tables)} · 人数 ${fmt(T.guests)}`];
  head.push([`${isDay ? '总翻台' : '平均每天翻台'} ${dec(T.flip, 2)}（${ps(T.flipWow)}）`, `饭市 ${wan(sg.meal.amt)}（${ps(sg.meal.amtWow)}）${isDay ? '翻台 ' + dec(sg.meal.flip, 2) : ''}`, `宵夜 ${wan(sg.night.amt)}（${ps(sg.night.amtWow)}）${isDay ? '翻台 ' + dec(sg.night.flip, 2) : ''}`, `退菜 ${fmt(T.refund)} 元（${ps(T.refundWow)}）`, `赠菜 ${fmt(T.gift)} 元（${ps(T.giftWow)}）`, `报损 ${fmt(T.loss)} 元${isDay ? '' : '（' + ps(T.lossWow) + '）'}`, `收藏 ${fmt(T.collect)}（${ps(T.collectWow)}）· 打卡 ${fmt(T.checkin)}（${ps(T.checkinWow)}）${isDay ? '，打卡是同行 ' + T.checkinPeerX.toFixed(1) + ' 倍' : ''}`].join(' · '));
  if (T.alerts.length) head.push(`\n🔎 ${isDay ? '今日重点' : '重点'}\n` + T.alerts.map(a => `${a.lvl === 'good' ? '🟢' : a.lvl === 'bad' ? '🔴' : '🟠'} ${a.text}`).join('\n'));
  const rows = D.rows.filter(r => !r.missing).sort((a, b) => b.total - a.total);
  const body = rows.map(r => storeLine(r, lbl)).join('\n\n');
  let badSec = '';
  if (isDay) { const badL = rows.filter(r => r.badText.length).map(r => `【${short(r.store)}】\n` + r.badText.slice(0, 6).map(b => `  · ${b.p} ${b.star}星 ${b.t}${b.replied === false ? '（未回复）' : ''}：${b.text}`).join('\n')).join('\n'); badSec = badL ? '\n\n📝 差评原文（美团经营宝，点评 + 美团）\n' + badL : '\n\n📝 差评原文：昨天点评、美团都没有新差评'; }
  const tail = isDay ? '\n\n说明：环比 = 和上周同一天比；同比 = 和去年同一个星期几比。营业额按实收（美团管家「营业收入」= 应收减优惠），含外卖；桌均、人均按堂食实收算；翻台率 = 消费桌数 ÷ 门店实际桌数；开台率也按实际桌数；饭市 = 22 点前结账，宵夜 = 22 点后。同商圈 = 美团经营宝「商圈同行店均」。新老客只有按周的数，按团购/买单顾客算。'
    : `\n\n说明：营业额按实收（美团管家「营业收入」）；翻台率按门店实际桌数；饭市 = 22 点前结账，宵夜 = 22 点后；括号里是比${D.prevName}。`;
  return head.join('\n') + '\n\n' + body + badSec + '\n\n🤖 分析\n' + analysis(D, kind) + tail;
}
function lastTexts() {
  const y = W.yesterday(); const at = (d, m) => Date.parse(d + 'T08:00:00+08:00') + m * 60e3;
  const sun = addDays(y, -wd(y)), mon = addDays(sun, -6);
  const mf = monthShift(y.slice(0, 7) + '-01', -1), me = monthEnd(mf);
  const out = {};
  out.daily = { text: reportText(rangeData(y, y, 'day'), '日报'), at: at(addDays(y, 1), 1) };
  out.week = { text: reportText(rangeData(mon, sun, 'week'), '周报'), at: at(addDays(sun, 1), 3) };
  out.month = { text: reportText(rangeData(mf, me, 'month'), '月报'), at: at(addDays(me, 1), 5) };
  return out;
}
let LAST = null;

/* ---------- 接口：q = { from, to, mode, days } ---------- */
function ops(q) {
  const okd = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const y = W.yesterday();
  let from = okd(q.from) ? q.from : (okd(q.date) ? q.date : ''), to = okd(q.to) ? q.to : from;
  let mode = ['day', 'week', 'month', 'custom'].includes(q.mode) ? q.mode : '';
  if (!from) { from = to = y; mode = 'day'; }
  if (to > y) to = y; if (from > to) from = to;
  const day = rangeData(from, to, mode || (from === to ? 'day' : 'custom'));
  const n = span(day.from, day.to);
  if (!LAST || LAST.y !== y) LAST = { y, v: lastTexts() };
  return { ok: true, role: 'boss', day, trend: trend(Math.min(Math.max(n, +q.days || 35), 120), day.to), gj: gjStatus(), last: LAST.v };
}

module.exports = { ops };
