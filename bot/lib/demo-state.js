/* 演示版驾驶舱首页 /api/state（林总 12-10 拍视频用）
   格式照真接口（web.js 的 computeState），数全部由 world.js 编出来：门店、账号、标题、差评都是假的。
   同一天打开几次数都一样；所有「昨天」都是 world.yesterday()，不出今天和以后的数。 */
'use strict';
const W = require('./demo-world');
const { STORES, r0, r1, seed, pick, int, addDays, dates } = W;

const fmt = n => n == null ? '—' : Math.round(n).toLocaleString('en-US');
const pct = x => x == null ? '—' : (x > 0 ? '+' : '') + Math.round(x * 1000) / 10 + '%';
const pc0 = x => x == null ? '—' : (x > 0 ? '+' : '') + Math.round(x * 100) + '%';
const md = d => d.slice(5).replace('-', '/');
const ch = (a, b) => (a == null || b == null || !b) ? null : (a - b) / b;
const sumOf = (list, f) => list.reduce((t, x) => t + (+x[f] || 0), 0);
/* 北京时间某天某时某分对应的毫秒数 */
const bjMs = (d, h, m) => Date.parse(d + 'T00:00:00Z') - 8 * 3600e3 + (h * 60 + m) * 60e3;
const hm = t => new Date(t + 8 * 3600e3).toISOString().slice(11, 16);
const mdhm = t => new Date(t + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');

/* ---------- 营业：每家店昨天 + 上周同日 + 去年同期 ---------- */
function storeRows(y) {
  return STORES.map(s => {
    const a = W.rev(s, y), b = W.rev(s, addDays(y, -7)), ly = W.rev(s, addDays(y, -364));
    let w7 = 0, w7ly = 0; for (let k = 0; k < 7; k++) { w7 += W.rev(s, addDays(y, -k)).total; w7ly += W.rev(s, addDays(y, -k - 364)).total; }
    const rp = W.repDay(s, y);
    /* 差评分到点评 / 美团 */
    const dpBad = rp.bad && seed('bdp', s.id, y) < 0.6 ? rp.bad : 0, mtBad = rp.bad - dpBad;
    return { s, store: s.name, revenue: a.total, lastWeek: b.total, wow: ch(a.total, b.total), yoy: ch(a.total, ly.total), yoy7: ch(w7, w7ly), w7, w7ly,
      bad: rp.bad, dp: rp.dpScore, mt: rp.score, wm: null, dy: null, dpBad, mtBad, wmBad: 0, dyBad: 0, dpPrev: rp.dpScore, mtPrev: rp.score };
  }).sort((p, q) => q.revenue - p.revenue);
}
/* 某一天的提醒（营业额掉得多、差评），和真版 brief.js 的说法一样 */
function alertsOf(d) {
  const out = [];
  for (const s of STORES) {
    const a = W.rev(s, d), b = W.rev(s, addDays(d, -7)), w = ch(a.total, b.total);
    if (w != null && w <= -0.12) out.push({ type: '营业异常', title: `${s.name} 营业额 ${fmt(a.total)}，比上周同日 ${pct(w)}`, d, s });
    const rp = W.repDay(s, d);
    if (rp.bad) { const dpb = seed('bdp', s.id, d) < 0.6 ? rp.bad : 0; out.push({ type: '口碑', title: `${s.name} 昨天差评 ${rp.bad} 条（点评 ${dpb}、美团 ${rp.bad - dpb}、外卖 0、抖音 0）`, d, s }); }
  }
  return out;
}

/* ---------- 团购（美团 / 点评 / 抖音） ---------- */
const z6 = () => ({ payCnt: 0, payAmt: 0, verCnt: 0, verAmt: 0, refCnt: 0, refAmt: 0 });
const add6 = (a, x) => { for (const k of Object.keys(a)) a[k] += +x[k] || 0; };
function tuanAgg(from, to) {
  const P = { mt: z6(), dp: z6(), dy: z6() }, S = {}, G = {};
  for (const d of dates(from, to)) for (const s of STORES) {
    const t = W.tuanDay(s, d); const o = (S[s.name] = S[s.name] || { mt: z6(), dp: z6(), dy: z6() });
    for (const p of ['mt', 'dp', 'dy']) { add6(P[p], t[p]); add6(o[p], t[p]); }
    for (const x of t.prods) { const g = G[x.id] = G[x.id] || Object.assign({ plat: x.plat, name: x.name, price: x.price }, z6()); add6(g, x); }
  }
  return { P, S, G, H: { mt: dates(from, to).length, dy: dates(from, to).length } };
}
function tuanSum(y) {
  const cur = tuanAgg(addDays(y, -6), y), prev = tuanAgg(addDays(y, -13), addDays(y, -7)), yy = tuanAgg(y, y);
  const prods = Object.entries(cur.G).map(([id, g]) => Object.assign(g, { payCntPrev: prev.G[id] ? prev.G[id].payCnt : 0, avg: g.payCnt ? r1(g.payAmt / g.payCnt) : null })).sort((a, b) => b.payAmt - a.payAmt);
  const tot = o => o ? o.mt.payAmt + o.dp.payAmt + o.dy.payAmt : 0;
  const stores = STORES.map(s => ({ store: s.name, y: yy.S[s.name], w: cur.S[s.name], p: prev.S[s.name] })).sort((a, b) => tot(b.w) - tot(a.w));
  const catalog = W.PRODUCTS.filter(p => p.plat !== 'dy').map(p => ({ id: String(1000000000 + Math.floor(seed('cat', p.id) * 8e8)), name: p.name, price: p.price }));
  return { last: y, err: '', has: cur.H, prevHas: prev.H, y: yy.P, w: cur.P, p: prev.P, stores, prods, catalog };
}

/* ---------- 抖音来客（门店页访问 + 抖音团购） ---------- */
function dylSum(y) {
  const F = ['payAmt', 'payCnt', 'verAmt', 'verCnt', 'refAmt', 'uv', 'verNew'];
  const one = (s, from, to) => { const o = Object.fromEntries(F.map(f => [f, 0])); for (const d of dates(from, to)) { const t = W.tuanDay(s, d).dy, tr = W.traffic(s, d); o.payAmt += t.payAmt; o.payCnt += t.payCnt; o.verAmt += t.verAmt; o.verCnt += t.verCnt; o.refAmt += t.refAmt; o.uv += tr.dyUv; o.verNew += r0(t.verCnt * (0.62 + seed('vn', s.id, d) * 0.2)); } return o; };
  const stores = STORES.map(s => ({ store: s.name, y: one(s, y, y), w: one(s, addDays(y, -6), y), p: one(s, addDays(y, -13), addDays(y, -7)) })).sort((a, b) => b.w.verAmt - a.w.verAmt);
  const tot = k => Object.fromEntries(F.map(f => [f, sumOf(stores.map(r => r[k]), f)]));
  return { last: y, err: '', y: tot('y'), w: tot('w'), p: tot('p'), stores };
}

/* ---------- 桌访 ---------- */
const REGION = { 广州: '陈经理', 深圳: '黄经理', 佛山: '梁经理', 珠海: '梁经理' };
const ASPECTS = [['太咸', '口味类'], ['偏淡', '口味类'], ['偏油', '口味类'], ['太辣', '口味类'], ['肉质老', '口感类'], ['不够脆', '口感类'], ['火候过了', '口感类'], ['不新鲜', '品质类'], ['有沙', '品质类'], ['腥味重', '品质类'], ['不够热', '温度类'], ['卖相一般', '外观类'], ['分量少', '其他类'], ['等太久', '其他类']];
const ASP_CAT = Object.fromEntries(ASPECTS);
const REP_WHY = ['口味好', '离家近', '服务热情', '性价比高', '朋友聚会', '上菜快', '食材新鲜', '环境舒服', '宵夜方便', '会员优惠'];
const z8 = () => ({ n: 0, good: 0, mid: 0, bad: 0, dec: 0, nw: 0, rep: 0, hk: 0 });
const memo = {};
/* 一家店一天的桌访：数从 world.zfDay 来，差评/中评每桌编一条明细 */
function zfOne(s, d) {
  const k = s.id + d; if (memo[k]) return memo[k];
  const z = W.zfDay(s, d);
  const T = { n: z.n, good: z.good, mid: z.mid, bad: z.bad, dec: seed('zdec', s.id, d) < 0.12 ? 1 : 0, nw: z.nw, rep: z.rep, hk: r0(z.n * (0.02 + seed('zhk', s.id, d) * 0.05)) };
  const recs = [];
  for (let i = 0; i < z.bad + z.mid; i++) {
    const sat = i < z.bad ? '差评' : '中评', nw = seed('zg', s.id, d, i) < z.nw / Math.max(1, z.n);
    const dish = pick(W.DISHES, 'zd', s.id, d, i), asp = pick(ASPECTS, 'za', s.id, d, i)[0];
    const svc = seed('zsv', s.id, d, i) < 0.12;
    recs.push({ b: d, s: s.name, tb: String(int(1, s.seats, 'ztb', s.id, d, i)), sat, g: nw ? '新客' : '熟客', ch: [nw ? pick(W.ZF_CH.slice(0, 7), 'zch', s.id, d, i) : pick(REP_WHY, 'zrw', s.id, d, i)],
      di: svc ? [] : [{ d: dish, a: [asp] }], ua: svc ? [pick(['等太久', '催菜没人理', '服务员态度一般'], 'zua', s.id, d, i)] : [], ud: '', cm: svc ? '' : (seed('zcm', s.id, d, i) < 0.3 ? pick(W.BAD_TXT, 'zct', s.id, d, i) : ''), dim: svc ? '服务' : '出品', t: i });
  }
  const rp = {}; for (let i = 0; i < z.rep; i++) { const w = pick(REP_WHY, 'zrp', s.id, d, i); rp[w] = (rp[w] || 0) + 1; }
  return (memo[k] = { T, ch: z.ch, recs, rp });
}
const top = (o, n) => Object.entries(o).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, n || 99);
function zfAgg(from, to, only) {
  const T = z8(), S = {}, CH = {}, DS = {}, AS = {}, DM = {}, RP = {};
  for (const d of dates(from, to)) for (const s of STORES) {
    if (only && only !== s) continue;
    const o = zfOne(s, d), st = (S[s.name] = S[s.name] || Object.assign(z8(), { ch: {}, ds: {} }));
    for (const k of Object.keys(T)) { T[k] += o.T[k]; st[k] += o.T[k]; }
    for (const [c, n] of Object.entries(o.ch)) { CH[c] = (CH[c] || 0) + n; st.ch[c] = (st.ch[c] || 0) + n; }
    for (const [c, n] of Object.entries(o.rp)) RP[c] = (RP[c] || 0) + n;
    for (const r of o.recs) {
      DM[r.dim] = (DM[r.dim] || 0) + 1;
      for (const x of r.di) {
        const g = DS[x.d] = DS[x.d] || { dish: x.d, n: 0, bad: 0, mid: 0, a: {}, st: {} }; g.n++; if (r.sat === '差评') g.bad++; else g.mid++;
        for (const a of x.a) { g.a[a] = (g.a[a] || 0) + 1; AS[a] = (AS[a] || 0) + 1; } g.st[s.name] = (g.st[s.name] || 0) + 1;
        st.ds[x.d] = (st.ds[x.d] || 0) + 1;
      }
    }
  }
  return { T, S, CH, DS, AS, DM, RP };
}
function zfSum(y, nowMs) {
  const Y = zfAgg(y, y), Wk = zfAgg(addDays(y, -6), y), P = zfAgg(addDays(y, -13), addDays(y, -7)), M = zfAgg(addDays(y, -29), y);
  const strip = o => { const x = Object.assign({}, o); delete x.ch; delete x.ds; return x; };
  const stores = STORES.map(s => { const n = s.name, w = Wk.S[n], m = M.S[n]; return { store: n, region: REGION[s.city] || '', y: strip(Y.S[n]), w: Object.assign(strip(w), { ch: top(w.ch, 6), ds: top(w.ds, 3) }), p: strip(P.S[n]), m: Object.assign(strip(m), { ch: top(m.ch, 8) }), last: y }; })
    .sort((a, b) => b.w.n - a.w.n);
  const cats = {}; Object.entries(Wk.AS).forEach(([a, n]) => { const c = ASP_CAT[a] || '其他'; cats[c] = (cats[c] || 0) + n; });
  const dishes = Object.values(Wk.DS).sort((a, b) => b.n - a.n).slice(0, 15).map(g => ({ dish: g.dish, n: g.n, bad: g.bad, mid: g.mid, prev: (P.DS[g.dish] || {}).n || 0, a: top(g.a, 6), st: top(g.st, 4) }));
  const trend = []; for (let k = 13; k >= 0; k--) { const d = addDays(y, -k), T = zfAgg(d, d).T; trend.push({ d, n: T.n, bad: T.bad, mid: T.mid }); }
  const recent = [];
  for (const d of dates(addDays(y, -6), y).reverse()) for (const s of STORES) recent.push(...zfOne(s, d).recs);
  recent.sort((a, b) => b.b.localeCompare(a.b) || (a.sat === b.sat ? 0 : a.sat === '差评' ? -1 : 1));
  const wk = []; for (let k = 7; k >= 0; k--) { const a = addDays(y, -k * 7 - 6), b = addDays(y, -k * 7); const A = zfAgg(a, b); wk.push({ a, b, nw: A.T.nw, n: A.T.n, ch: A.CH }); }
  const chNames = top(wk.reduce((o, w) => { Object.entries(w.ch).forEach(([c, n]) => { o[c] = (o[c] || 0) + n; }); return o; }, {})).map(x => x[0]);
  const chStore = stores.map(r => ({ store: r.store, nw: r.m.nw, ch: Object.fromEntries(Object.entries(M.S[r.store].ch).filter(x => x[1])) }));
  return { none: false, acct: true, yDate: y, last: y, okAt: Math.min(nowMs, bjMs(addDays(y, 1), 7, 30 + int(1, 9, 'zok', y))), err: '', role: 'exec', y: Y.T, w: Wk.T, p: P.T, m: M.T, stores, dishes,
    aspects: top(Wk.AS, 14).map(([a, n]) => [a, n, ASP_CAT[a] || '']), cats: top(cats), dims: top(Wk.DM), ch: { w: top(Wk.CH), p: top(P.CH), m: top(M.CH) }, rep: top(M.RP, 10), trend,
    recent: recent.slice(0, 60).map(r => ({ b: r.b, s: r.s, tb: r.tb, sat: r.sat, g: r.g, ch: r.ch, di: r.di, ua: r.ua, ud: r.ud, cm: r.cm, dim: r.dim })), chWeeks: wk, chNames, chStore };
}

/* ---------- 口碑：近 7 天差评原文（美团 + 点评） ---------- */
function rvSum(y) {
  const from = addDays(y, -6), list = [];
  for (const d of dates(from, y)) for (const s of STORES) {
    const rp = W.repDay(s, d); if (!rp.bad) continue;
    const dp = seed('bdp', s.id, d) < 0.6;
    list.push({ s: s.name, p: dp ? '点评' : '美团', star: pick([1, 1.5, 2, 2.5], 'rvs', s.id, d), t: `${md(d)} ${String(int(12, 23, 'rvh', s.id, d)).padStart(2, '0')}:${String(int(0, 59, 'rvm', s.id, d)).padStart(2, '0')}`, text: pick(W.BAD_TXT, 'rvt', s.id, d) + '，' + pick(['希望改进', '体验打了折扣', '下次再看看', '有点失望'], 'rvx', s.id, d), replied: d < y || seed('rvr', s.id, d) < 0.5 });
  }
  list.sort((a, b) => b.t.localeCompare(a.t));
  return { from, to: y, ok: true, list, n: list.length, y: list.filter(x => x.t.startsWith(md(y))).length, un: list.filter(x => !x.replied).length };
}

/* ---------- 推广通（美团 / 点评）：照真版 tgtAnalyze 的判断标准 ---------- */
const TGT = { up: 0.85, down: 1.3, minOrders: 5, minSpend: 200, trend: 0.3 };
function tgtRow(s, d) {
  const sp = W.spend(s, d).mt; if (!sp) return null;
  const tr = W.traffic(s, d), cpo = (70 + seed('cpo', s.id) * 70) * W.noise(0.35, 'cpod', s.id, d) * (seed('cpot', s.id) < 0.35 && d > addDays(W.yesterday(), -7) ? 1.45 : 1);
  return { spend: sp, orders: Math.max(0, r0(sp / cpo)), views: tr.mtVisit, imp: tr.mtExpo, clk: r0(tr.mtExpo * (0.05 + seed('ctr', s.id, d) * 0.02)) };
}
function tgtSum(y) {
  const K = ['spend', 'orders', 'views', 'imp', 'clk'];
  const agg = (from, to, s) => { const o = { spend: 0, orders: 0, views: 0, imp: 0, clk: 0 }; for (const d of dates(from, to)) for (const x of STORES) { if (s && s !== x) continue; const r = tgtRow(x, d); if (r) K.forEach(k => { o[k] += r[k]; }); } o.cpo = o.orders ? o.spend / o.orders : null; o.ctr = o.imp ? o.clk / o.imp : null; o.cvr = o.views ? o.orders / o.views : null; return o; };
  const r0n = x => x == null ? null : Math.round(x);
  const SS = STORES.filter(s => s.ads.mt).map(s => { const a = agg(addDays(y, -6), y, s), b = agg(addDays(y, -13), addDays(y, -7), s); const spendLast = (tgtRow(s, y) || {}).spend || 0; const avgSame = [7, 14, 21].reduce((t, k) => t + ((tgtRow(s, addDays(y, -k)) || {}).spend || 0), 0) / 3; return { s, a, b, spendLast, avgSame }; });
  const cpos = SS.filter(o => o.a.orders >= 3 && o.a.cpo).map(o => o.a.cpo).sort((p, q) => p - q); const med = cpos.length ? cpos[Math.floor(cpos.length / 2)] : null;
  const flags = [];
  const out = SS.map(o => {
    const { a, b } = o; const dCpo = ch(a.cpo, b.cpo), dOrd = ch(a.orders, b.orders), dCtr = ch(a.ctr, b.ctr), dCvr = ch(a.cvr, b.cvr), dSpend = ch(a.spend, b.spend);
    let verdict = '维持', todo = ''; const why = [];
    const cpoTxt = a.cpo ? `单笔成本 ${r0n(a.cpo)} 元（环比 ${pc0(dCpo)}，全店中位 ${r0n(med)}）` : '近 7 天没有团购订单';
    if (o.avgSame >= 50 && o.spendLast < o.avgSame * 0.5) { verdict = '检查'; why.push(`最新一天花费 ${r0n(o.spendLast)}，前 3 周同一天平均 ${r0n(o.avgSame)}`); todo = '看是不是余额不足或计划被停'; flags.push(`${o.s.name} 推广通花费 ${r0n(o.spendLast)}，前几周同一天平均 ${r0n(o.avgSame)}，可能余额不足或计划被停`); }
    else if (a.spend >= TGT.minSpend && (!a.orders || (med && a.cpo >= med * TGT.down) || (dCpo !== null && dCpo >= TGT.trend && (dOrd === null || dOrd < 0)))) {
      verdict = '要调整'; why.push(cpoTxt); if (dOrd !== null) why.push(`团购订单 ${a.orders}（环比 ${pc0(dOrd)}）`);
      if (dCtr !== null && dCtr <= -0.15) { why.push(`点击率环比 ${pc0(dCtr)}`); todo = '点击率在掉：先换推广主图/标题，再看是否降额'; }
      else if (dCvr !== null && dCvr <= -0.15) { why.push(`浏览→下单转化环比 ${pc0(dCvr)}`); todo = '有人看但不下单：检查团购套餐价格和评价，再考虑降额'; }
      else todo = '成本偏高：先降额 20–30%，或把预算挪到成本低的门店';
    } else if (a.orders >= TGT.minOrders && med && a.cpo <= med * TGT.up && (dCpo === null || dCpo <= 0.1) && (dOrd === null || dOrd >= -0.1)) {
      verdict = '可加投'; why.push(cpoTxt, `团购订单 ${a.orders}（环比 ${pc0(dOrd)}）`); todo = '成本低且稳：预算加 20%，观察 3 天成本有没有涨';
    } else { why.push(cpoTxt, `团购订单 ${a.orders}（环比 ${pc0(dOrd)}）`); todo = '先保持，继续观察'; }
    return { store: o.s.name, verdict, why: why.join('；'), todo, spend7: r0n(a.spend), spendPrev7: r0n(b.spend), dSpend: pc0(dSpend), orders7: a.orders, ordersPrev7: b.orders, dOrders: pc0(dOrd), cpo: r0n(a.cpo), cpoPrev: r0n(b.cpo), dCpo: pc0(dCpo), ctr: a.ctr == null ? null : Math.round(a.ctr * 1000) / 10, dCtr: pc0(dCtr), cvr: a.cvr == null ? null : Math.round(a.cvr * 1000) / 10, dCvr: pc0(dCvr), views7: r0n(a.views), spendLast: r0n(o.spendLast), cpoVal: a.cpo };
  });
  const ord = { 检查: 0, 要调整: 1, 可加投: 2, 维持: 3 }; out.sort((p, q) => ord[p.verdict] - ord[q.verdict] || q.spend7 - p.spend7);
  const A = agg(addDays(y, -6), y), B = agg(addDays(y, -13), addDays(y, -7));
  const wk = s => [3, 2, 1, 0].map(k => { const o = agg(addDays(y, -7 * (k + 1) + 1), addDays(y, -7 * k), s); return { 周: `${md(addDays(y, -7 * (k + 1) + 1))}~${md(addDays(y, -7 * k))}`, 花费: r0n(o.spend), 团购订单: o.orders, 单笔成本: r0n(o.cpo) }; });
  const weeks = { 全部: wk(null) }; SS.forEach(o => { weeks[o.s.name] = wk(o.s); });
  return { weeks, last: md(y), stale: 0, spend7: r0n(A.spend), orders7: A.orders, spendPrev7: r0n(B.spend), ordersPrev7: B.orders, dSpend: pc0(ch(A.spend, B.spend)), dOrders: pc0(ch(A.orders, B.orders)), cpo: r0n(A.cpo), cpoPrev: r0n(B.cpo), dCpo: pc0(ch(A.cpo, B.cpo)), ctr: A.ctr == null ? null : Math.round(A.ctr * 1000) / 10, dCtr: pc0(ch(A.ctr, B.ctr)), medCpo: r0n(med),
    rule: `近 7 天对比再前 7 天；单笔成本 ≤ 中位 ×${TGT.up} 且订单 ≥${TGT.minOrders}、成本和订单都没变差 → 可加投；花费 ≥${TGT.minSpend} 且（没订单 / 成本 ≥ 中位 ×${TGT.down} / 成本涨 ${TGT.trend * 100}% 以上且订单下降）→ 要调整；花费比前 3 周同一天平均掉一半 → 检查`,
    stores: out, flags, a30share: 1 };
}

/* ---------- 内容：起量、值得投、近 7 天播放最高 ---------- */
const PLAT_SHOW = { xhs: '小红书', dym: '抖音矩阵号', dyk: '抖音素人号' };
const STAFF = { [W.DY_ACC[0]]: '阿敏（运营）', [W.DY_ACC[1]]: '小周（深圳）', [W.DY_ACC[2]]: 'Kiki（广州）' };
function contentSum(y) {
  const all = W.posts(addDays(y, -29), y).map(p => Object.assign(p, { st: W.postStat(p, y) }));
  const usual = {}; for (const p of all) (usual[p.acc] = usual[p.acc] || []).push(p.st.views);
  /* 账号常态 = 这个号近 30 天每条的平均数 */
  const med = a => a.length ? a.reduce((t, x) => t + x, 0) / a.length : 0;
  /* 门店按标题里写的区认，认不出再用发帖时记的店 */
  const storeOf = p => (STORES.find(s => p.title.includes(s.district)) || STORES.find(s => s.name === p.store)).short;
  const view = p => { const m = med(usual[p.acc]) || 1, st = p.st; return { plat: PLAT_SHOW[p.plat], acc: p.acc, store: storeOf(p), title: p.title, date: md(p.date), views: st.views, times: r1(st.views / m), engRate: r1(st.eng / Math.max(1, st.views) * 100), boosted: seed('boost', p.id) < 0.12, _p: p }; };
  const hot = [], suggest = [];
  for (const p of all.filter(p => p.date >= addDays(y, -13))) {
    const h = view(p), xhs = p.plat === 'xhs', min = xhs ? 1000 : 3000, eng = xhs ? 5 : 3;
    if (h.views < min || h.times < 2) continue;
    if (h.boosted) h.why = '已投流'; else if (h.engRate < eng) h.why = `互动率 ${h.engRate}% 低于门槛 ${eng}%`;
    hot.push(h); if (!h.boosted && h.engRate >= eng) suggest.push(h);
  }
  hot.sort((a, b) => b.times - a.times); suggest.sort((a, b) => b.times - a.times);
  const hot10 = hot.slice(0, 10), sug = suggest.slice(0, 8);
  const near = hot.filter(h => !h.boosted && !sug.includes(h) && h.why).slice(0, 6);
  const top7 = all.filter(p => p.date >= addDays(y, -6)).map(view).sort((a, b) => b.views - a.views).slice(0, 10).map(h => { const o = Object.assign({}, h); delete o.store; delete o.why; return o; });
  const content = {};
  for (const k of ['xhs', 'dym', 'dyk']) {
    const L7 = all.filter(p => p.plat === k && p.date >= addDays(y, -6)), Y = L7.filter(p => p.date === y), by = {};
    if (k === 'dym') Y.forEach(p => { const n = STAFF[p.acc]; by[n] = (by[n] || 0) + 1; });
    content[PLAT_SHOW[k]] = { yesterday: Y.length, last7: L7.length, byPerson: by };
  }
  const clean = h => { const o = Object.assign({}, h); delete o._p; return o; };
  return { all, hot: hot10.map(clean), suggest: sug.map(clean), near: near.map(clean), top7: top7.map(clean), content };
}

/* ---------- AI 写的几段话（演示版按数拼出来） ---------- */
function adsText(T, y) {
  const L = [`📈 推广通投放分析（数据到 ${md(y)}）`, '', '一句话结论', '', `近 7 天推广通花了 ${fmt(T.spend7)} 元，带来 ${T.orders7} 张团购订单，花费环比 ${T.dSpend}，订单环比 ${T.dOrders}，单笔成本 ${T.cpo} 元（环比 ${T.dCpo}）。全店单笔成本中位 ${T.medCpo} 元。`, ''];
  const g = v => T.stores.filter(o => o.verdict === v);
  if (g('要调整').length || g('检查').length) { L.push('🚨 要处理：'); g('检查').concat(g('要调整')).forEach(o => L.push(`- ${o.store}：单笔成本 ${o.cpo} 元（环比 ${o.dCpo}）；团购订单 ${o.orders7}（环比 ${o.dOrders}）。建议：${o.todo}。`)); L.push(''); }
  if (g('可加投').length) { L.push('✅ 可以加投：'); g('可加投').forEach(o => L.push(`- ${o.store}：单笔成本 ${o.cpo} 元，团购订单 ${o.orders7}（环比 ${o.dOrders}）。建议：${o.todo}。`)); L.push(''); }
  if (g('维持').length) { L.push('➖ 维持：'); L.push(`- ${g('维持').map(o => o.store).join('、')}：成本和订单都在正常范围，先不动。`); L.push(''); }
  L.push('📌 今天建议做的：');
  let i = 1; g('要调整').slice(0, 2).forEach(o => L.push(`${i++}. ${o.store} 先降额 20%，换一张推广主图，3 天后再看成本。`));
  g('可加投').slice(0, 1).forEach(o => L.push(`${i++}. ${o.store} 预算加 20%，观察 3 天成本有没有涨。`));
  if (i === 1) L.push('1. 各店都稳定，保持现在的预算。');
  return L.join('\n');
}
function deepText(C, y) {
  const all = C.all.filter(p => p.date <= y), n = all.length;
  const avg = L => L.length ? r0(sumOf(L.map(p => p.st), 'views') / L.length) : 0;
  const share = L => n ? Math.round(L.length / n * 1000) / 10 + '%' : '0%';
  const L = ['📊 近 30 天内容表现总结', `近 30 天三个平台一共发了 ${n} 条，平均每条 ${fmt(avg(all))} 次曝光/播放。起量的内容集中在「宵夜」「炒蟹」「砂锅粥」这几类，单店探店比多店合集表现好；带价格和人均的标题点击更高。`, '', '📖 爆款标题套路', '', '按开头写法'];
  const byA = {}; for (const p of all) { const a = ['终于吃到了', '本地人私藏', '人均100吃到撑', '宵夜天花板', '周末带爸妈来', '朋友聚餐首选', '被问爆的', '一口就爱上', '排队也要吃的', '下班第一站'].find(x => p.title.includes(x)) || '其他'; (byA[a] = byA[a] || []).push(p); }
  const base = avg(all) || 1;
  Object.entries(byA).sort((a, b) => avg(b[1]) - avg(a[1])).slice(0, 5).forEach(([a, l]) => L.push(`· 「${a}」 ${r1(avg(l) / base)} 倍（占 ${share(l)}）：${avg(l) >= base ? '比平均好，适合继续用在单店探店上。' : '表现一般，建议换成带具体菜名或价格的说法。'}`));
  L.push('', '按平台');
  for (const k of ['xhs', 'dym', 'dyk']) { const l = all.filter(p => p.plat === k); L.push(`· ${PLAT_SHOW[k]} ${l.length} 条，平均 ${fmt(avg(l))}${k === 'xhs' ? ' 小眼睛' : ' 播放'}（占 ${share(l)}）`); }
  L.push('', '按菜品');
  const byD = {}; for (const p of all) { const d = W.DISHES.find(x => p.title.includes(x)); if (d) (byD[d] = byD[d] || []).push(p); }
  Object.entries(byD).sort((a, b) => avg(b[1]) - avg(a[1])).slice(0, 4).forEach(([d, l]) => L.push(`· ${d} ${r1(avg(l) / base)} 倍（${l.length} 条）：标题直接写菜名，评论区问地址的多。`));
  L.push('', '下周建议', '· 每家店本周至少 2 条单店探店，标题带菜名 + 人均。', '· 宵夜时段（21 点后）发布的抖音播放更高，矩阵号可以集中在这个时段发。', '· 起量的笔记 48 小时内追投，别等一周后再投。');
  return L.join('\n');
}

/* ---------- 首页 ---------- */
function state() {
  const now = Date.now(), y = W.yesterday(), td = W.today();
  const rows = storeRows(y);
  const total = sumOf(rows, 'revenue'), lastWeek = sumOf(rows, 'lastWeek'), w7 = sumOf(rows, 'w7'), w7ly = sumOf(rows, 'w7ly');
  const totalWow = ch(total, lastWeek), totalYoy7 = ch(w7, w7ly);
  const TU = tuanSum(y), DY = dylSum(y), ZF = zfSum(y, now), RV = rvSum(y), TG = tgtSum(y), C = contentSum(y);

  /* 待拍板：近 3 天的提醒，同店同类并成一条（和真版一样） */
  const raw = [];
  for (let k = 2; k >= 0; k--) { const d = addDays(y, -k); alertsOf(d).forEach(a => raw.push(Object.assign(a, { detail: `${md(d)} 经营数据`, last: bjMs(addDays(d, 1), 9, int(0, 5, 'tl', d)) }))); }
  TG.flags.forEach(f => raw.push({ type: '营业异常', title: f, detail: `${md(y)} 经营数据`, d: y, last: bjMs(td, 9, 1) }));
  C.suggest.forEach(h => raw.push({ type: '投放建议', key: 'ad|' + h.acc + h.title, title: `${h.plat}·${h.acc}「${h.title.slice(0, 20)}」值得投放`, detail: `${h.date} 发布，${h.plat === '小红书' ? '小眼睛' : '播放'} ${fmt(h.views)}（账号常态的 ${h.times} 倍），互动率 ${h.engRate}%，还没投流`, d: y, last: bjMs(td, 9, 2) }));
  const gkey = t => t.type === '投放建议' ? t.key : t.type + '|' + String(t.title).replace(/[\d.,，%+\-→←\s]+/g, '#');
  const groups = new Map(), shown = [];
  for (const t of raw) {
    const id = 'rec' + Math.floor(seed('todo', t.type, t.title, t.d) * 1e12).toString(36);
    const k = gkey(t), g = groups.get(k);
    if (g) { g.ids.push(id); g.n++; g.title = t.title; g.detail = t.detail; g.last = t.last; continue; }
    const o = { id, type: t.type, title: t.title, detail: t.detail, status: '待定', last: t.last, ids: [id], n: 1, since: md(t.d) };
    groups.set(k, o); shown.push(o);
  }
  shown.forEach(o => { if (o.n === 1) o.since = ''; });
  const ord = { 投放建议: 0, 营业异常: 1, 口碑: 2 }; shown.sort((a, b) => ord[a.type] - ord[b.type] || b.last - a.last);
  const todos = shown.slice(0, 8);
  const yAlerts = alertsOf(y).map(a => a.title);

  /* 时间：每 10 分钟巡视一次；9 点出简报 */
  const minToday = Math.floor((now - bjMs(td, 0, 0)) / 60e3), after9 = minToday >= 9 * 60;
  const briefAt = after9 ? bjMs(td, 9, 0) + 12e3 : bjMs(y, 9, 0) + 12e3;
  const adsAt = briefAt + 95e3;
  const mon = addDays(td, -((W.wd(td) + 6) % 7)), deepAt = bjMs(mon, 10, 3);
  const bizAt = bjMs(td, 1, int(30, 55, 'bz', td));
  const contAt = now - int(4, 38, 'ct', Math.floor(now / 1800e3)) * 60e3;

  const tot3 = o => o ? o.mt.payAmt + o.dp.payAmt + o.dy.payAmt : 0;
  const zpc = (a, b) => b ? Math.round(a / b * 1000) / 10 + '%' : '—';
  const sug = C.suggest, best = rows[0], worst = rows.slice().sort((a, b) => a.wow - b.wow)[0];
  const pipe = { total: 28 + int(0, 8, 'pt', td), unassigned: int(2, 6, 'pu', td), today: 6, done: Math.min(6, 2 + Math.floor(Math.max(0, minToday - 600) / 90)), todo: [], list: [] };
  pipe.todo = Array.from({ length: pipe.today - pipe.done }, (_, i) => ({ acc: W.XHS_ACC[(i * 3 + 1) % W.XHS_ACC.length], code: `A${String(int(10, 99, 'pc', td, i))}` }));
  const cy = Object.values(C.content).reduce((t, v) => t + v.yesterday, 0), c7 = Object.values(C.content).reduce((t, v) => t + v.last7, 0);
  const badY = rows.reduce((t, r) => t + r.bad, 0);
  const chJg = '已接通，每天上午更新，数据在这一页上面「小红书聚光」', chOe = '已接通，每小时更新，数据在这一页上面「抖音本地推」';

  const say = (yAlerts.length ? `昨天 ${rows.length} 家店营业额合计 ${fmt(total)}，比上周同日 ${pct(totalWow)}；${yAlerts[0].replace(/^(.+?) 营业额/, '$1 营业额')}` : `昨天 ${rows.length} 家店营业额合计 ${fmt(total)}，比上周同日 ${pct(totalWow)}；最好的是 ${best.s.short} ${fmt(best.revenue)}`) + (sug.length ? `；${sug.length} 条内容值得投放还没投` : '') + '。';

  const brief = [`结论：昨天 ${rows.length} 家店营业额合计 ${fmt(total)} 元，比上周同日 ${pct(totalWow)}，近 7 天比去年同期 ${pct(totalYoy7)}。${best.s.short}最高（${fmt(best.revenue)} 元），${worst.s.short}比上周同日 ${pct(worst.wow)}，${worst.wow < -0.1 ? '建议今天问一下店长是客流少了还是翻台慢了。' : '整体波动正常。'}`,
    '', `🎫 团购：昨天三个平台卖出 ${fmt(tot3(TU.y))} 元，近 7 天 ${fmt(tot3(TU.w))} 元（${pct(ch(tot3(TU.w), tot3(TU.p)))}）。`,
    `🍽 桌访：昨晚 ${ZF.y.n} 桌，差评 ${ZF.y.bad}、中评 ${ZF.y.mid}；新客最多来自${ZF.ch.w.slice(0, 2).map(x => x[0]).join('、')}。`,
    `💬 口碑：近 7 天差评 ${RV.n} 条，${RV.un ? RV.un + ' 条还没回复。' : '都回复了。'}`,
    '', `📝 内容与投放：${sug.length ? sug.map(h => `${h.plat}·${h.acc}「${h.title.slice(0, 14)}」${fmt(h.views)}（常态 ${h.times} 倍）、互动 ${h.engRate}%`).join('；') + '，达标且没投流，建议投。' : '今天没有完全达标的投放候选。'}`,
    `推广通近 7 天 ${fmt(TG.spend7)} 元 / ${TG.orders7} 单，单笔成本 ${TG.cpo} 元（${TG.dCpo}）。`,
    '', `🙋 需要你拍板：${todos.filter(t => t.status === '待定').slice(0, 3).map(t => t.title.replace(/（.*）/, '')).join('；') || '暂时没有'}。`].join('\n');

  const agents = [
    { key: 'biz', name: '经营 Agent', hue: 'amber', status: 'ok', big: fmt(total), unit: '元 · 昨天合计', last: `${hm(bizAt)} 收齐日报`, next: '每 10 分钟', up: `日报 ${hm(bizAt)}`, down: '补收 每10分钟',
      sub: [['日报已收', `${rows.length} / ${rows.length} 家`], ['比上周同日', pct(totalWow)], ['近7天同比去年', pct(totalYoy7)], ['未收到', '无']],
      kids: rows.slice(0, 6).map(r => ({ name: r.s.short, note: '比上周 ' + pct(r.wow), val: fmt(r.revenue), tone: r.wow < -0.15 ? 'bad' : 'ok' })) },
    { key: 'content', name: '内容 Agent', hue: 'cyan', status: 'ok', big: String(cy), unit: '条 · 昨天发布', last: `${hm(contAt)} 登记${pick(['抖音', '小红书'], 'cl', Math.floor(now / 1800e3))}`, next: '随群消息', up: `登记 今天 ${Math.max(1, Math.floor(minToday / 70))} 次`, down: '截图/分享 随到随办',
      sub: [['近 7 天', `${c7} 条`], ['今日派稿', `${pipe.done} / ${pipe.today} 已发`], ['稿件库待派', `${pipe.unassigned} 篇`]],
      kids: Object.entries(C.content).map(([p, x]) => ({ name: p, note: `近7天 ${x.last7} 条`, val: `${x.yesterday}`, tone: x.yesterday ? 'ok' : 'warn' })) },
    { key: 'ads', name: '投放 Agent', hue: 'green', status: sug.length ? 'wait' : 'ok', big: String(sug.length), unit: '条 · 建议投放', last: `${hm(briefAt)} 筛选`, next: '明天 09:00', up: `建议 ${sug.length} 条`, down: '按档案标准筛选',
      sub: [['推广通 近7天', `${fmt(TG.spend7)} 元 / ${TG.orders7} 单（${TG.dOrders}）`], ['推广通建议', ['可加投', '要调整', '检查'].map(k => [k, TG.stores.filter(o => o.verdict === k).length]).filter(x => x[1]).map(x => x[0] + ' ' + x[1]).join(' · ') || '都维持'], ['聚光', chJg], ['本地推', chOe]],
      kids: C.suggest.concat(C.hot.filter(h => !C.suggest.some(s => s.title === h.title && s.acc === h.acc) && !h.boosted)).slice(0, 5).map(h => { const s = C.suggest.some(x => x.title === h.title && x.acc === h.acc); return { name: h.acc, note: `${h.plat} · ${s ? '建议投' : (h.why || '')}`, val: fmt(h.views), tone: s ? 'ok' : 'warn' }; }) },
    { key: 'rep', name: '口碑 Agent', hue: 'rose', status: badY ? 'wait' : 'ok', big: String(badY), unit: '条 · 昨天差评', last: `${hm(bizAt)} 读日报`, next: '每 10 分钟', up: `差评 ${badY} 条`, down: '评分随日报更新',
      sub: [['差评原文 昨天 / 近7天', `${RV.y} / ${RV.n} 条${RV.un ? `（${RV.un} 条未回复）` : ''}`], ['评分下降', '0 家'], ['外卖评分', '日报待加'], ['抖音评分', '日报待加']],
      kids: rows.slice(0, 6).map(r => ({ name: r.s.short, note: `点评 ${r.dp} · 美团 ${r.mt}`, val: r.bad ? `差评 ${r.bad}` : '0', tone: r.bad ? 'bad' : 'ok' })) },
    { key: 'tuan', name: '团购 Agent', hue: 'violet', status: 'ok', big: fmt(tot3(TU.y)), unit: `元 · ${md(y)} 团购成交`, last: `数据到 ${md(y)}`, next: '每天 8–9 点后', up: '美团 · 点评 · 抖音', down: '插件每天拉一次',
      sub: [['美团 昨天', `${fmt(TU.y.mt.payAmt)} 元 / ${TU.y.mt.payCnt} 张`], ['点评 昨天', `${fmt(TU.y.dp.payAmt)} 元 / ${TU.y.dp.payCnt} 张`], ['抖音 昨天', `${fmt(TU.y.dy.payAmt)} 元 / ${TU.y.dy.payCnt} 张`], ['近 7 天', `${fmt(tot3(TU.w))} 元（${pct(ch(tot3(TU.w), tot3(TU.p)))}）`]],
      kids: TU.stores.slice(0, 6).map(r => { const w = tot3(r.w), pv = tot3(r.p), c = ch(w, pv); return { name: W.byName(r.store).short, note: '比前 7 天 ' + pct(c), val: fmt(w), tone: c != null && c < -0.15 ? 'bad' : 'ok' }; }) },
    { key: 'zf', name: '桌访 Agent', hue: 'cyan', status: 'ok', big: String(ZF.y.n), unit: `桌 · 昨晚桌访（${md(y)}）`, last: `拉到 ${mdhm(ZF.okAt)}`, next: '每天 7:30 后', up: '桌访 CEM 系统', down: '每天早上拉一次',
      sub: [['昨晚差评 / 中评', `${ZF.y.bad} / ${ZF.y.mid}`], ['近 7 天差评率', `${zpc(ZF.w.bad, ZF.w.n)}（前 7 天 ${zpc(ZF.p.bad, ZF.p.n)}）`], ['近 7 天新客占比', zpc(ZF.w.nw, ZF.w.n)], ['新客最多来自', ZF.ch.w.slice(0, 2).map(x => x[0]).join('、')]],
      kids: ZF.stores.slice(0, 6).map(r => ({ name: W.byName(r.store).short, note: `近7天 ${r.w.n} 桌 · 差评 ${r.w.bad}`, val: `${r.y.n} 桌`, tone: r.w.n && r.w.bad / r.w.n > 0.08 ? 'bad' : 'ok' })) },
  ];

  return {
    sample: false, boss: W.BOSS, briefTime: '09:00', date: md(y), weekday: W.WEEK[W.wd(y)], now,
    ceo: { patrols: Math.floor(minToday / 10), reports: after9 ? 1 : 0, say, last: after9 ? hm(briefAt) : '—' },
    loop: loopOf(y, now, C, RV, TG), /* 首页「从发内容到营业额」（12-16） */
    agents, dyl: DY, tuan: TU, zf: ZF, rv: RV,
    todos, todoN: todos.filter(t => t.status === '待定').length, todoRaw: todos.reduce((t, x) => t + x.ids.length, 0),
    chan: { jg: chJg, oe: chOe }, partial: null,
    stores: rows.map(r => ({ store: r.store, revenue: r.revenue, wow: r.wow, yoy: r.yoy, yoy7: r.yoy7, bad: r.bad, dp: r.dp, mt: r.mt, wm: null, dy: null, dpBad: r.dpBad, mtBad: r.mtBad, wmBad: 0, dyBad: 0, dpPrev: r.dpPrev, mtPrev: r.mtPrev })),
    rules: { scoreMin: 4.5, minBy: { dp: null, mt: 4.5, wm: 4.5, dy: 4.5 }, engXhs: 5, engDy: 3, minXhs: 1000, minDy: 3000, hotTimes: 2 },
    content: C.content, top7: C.top7, hot: C.hot, tgt: (() => { const t = Object.assign({}, TG); t.flags = []; return t; })(),
    ads: { text: adsText(TG, y), at: adsAt, by: 'AI' }, deep: { text: deepText(C, y), at: deepAt, by: 'AI' }, pipe,
    missing: [], brief, briefAt, suggest: C.suggest, near: C.near, spend: [], notes: [], at: now, stale: false,
  };
}

/* 首页「从发内容到营业额」+「今天先做这几件」+「数据到哪天」（12-16）：算法是 bossloop.js（和真驾驶舱同一份），喂的全是编的数 */
function loopOf(y, now, C, RV, TG) {
  try {
    const A = require('./demo-ads'), fx = A.adfx({ from: addDays(y, -6), to: y, pf: addDays(y, -13), pt: addDays(y, -7) });
    const items = {}; for (const p of C.all || []) (items[PLAT_SHOW[p.plat] || p.plat] = items[PLAT_SHOW[p.plat] || p.plat] || []).push({ ds: p.date });
    const sumR = (s, a, b) => dates(a, b).reduce((t, d) => t + ((W.rev(s, d) || {}).total || 0), 0);
    const alerts = STORES.map(s => ({ s, c: ch(sumR(s, fx.from, fx.to), sumR(s, fx.pf, fx.pt)) })).filter(x => x.c != null && x.c <= -0.04).sort((a, b) => a.c - b.c).slice(0, 1).map(x => ({ lvl: 'bad', store: x.s.name, text: `${x.s.short} 营业额 ${pc0(x.c)}：19 点少开 ${int(3, 6, 'lpt', x.s.id, y)} 桌，人均没怎么变` }));
    const day = k => ({ last: k });
    return require('./bossloop').loop({ now, fx, items, alerts, rv: RV, tgt: TG, suggest: C.suggest, missing: [], src: [['gj', '美团管家', '营业额、桌数、菜品'], ['jyb', '美团经营宝', '门店曝光访问、差评原文'], ['tgt', '美团推广通', '花费、团购单'], ['tuan', '美团点评团购', '卖出、核销'], ['dyl', '抖音来客', '门店页访问、抖音团购、搜索词'], ['zf', '桌访', '新客从哪来、中差评'], ['xhskw', '小红书品牌词', '每天多少人搜我们']].map(([k, name, what]) => Object.assign({ k, name, what, due: 8 }, day(y))).concat([{ k: 'oe', name: '抖音本地推', what: '花费、转化', at: now - 25 * 60e3, maxH: 6 }, { k: 'jg', name: '小红书聚光', what: '花费、关键词', at: now - 5 * 3600e3, maxH: 30 }]) });
  } catch (e) { return null; }
}

module.exports = { state };
