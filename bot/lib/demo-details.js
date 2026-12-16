/* 演示版驾驶舱：经营 / 桌访 / 团购 / 口碑 四个 Agent 的「看详情」（林总 12-10 拍视频用）
   格式照真接口 /api/biz、/api/zf、/api/tuan、/api/rep（web.js、zf.js、tuan.js），数全部由 world.js 编出来，不读任何真实数据。
   时段规矩和真的一样：不带日期默认近 7 天（到昨天为止）；to 超过昨天就截到昨天；最多 120 天；
   不带 cf/ct 时对比期 = 紧挨着前面同样天数。 */
'use strict';
const W = require('./demo-world');
const { STORES, r0, r1, seed, int, pick, addDays, dates } = W;

const okD = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const nDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

/* 算本期和对比期 */
function period(q) {
  q = q || {};
  const yd = W.yesterday();
  let to = okD(q.to) ? q.to : yd; if (to > yd) to = yd;
  let from = okD(q.from) ? q.from : addDays(to, -6); if (from > to) from = to;
  let days = nDays(from, to); if (days > 120) { from = addDays(to, -119); days = 120; }
  let pf, pt, custom = false;
  if (okD(q.cf) && okD(q.ct) && q.cf <= q.ct) {
    pf = q.cf; pt = q.ct > yd ? yd : q.ct; if (pf > pt) pf = pt;
    if (nDays(pf, pt) > 120) pf = addDays(pt, -119);
    custom = true;
  } else { pf = addDays(from, -days); pt = addDays(from, -1); }
  return { from, to, days, pf, pt, custom };
}

/* ======================= 经营 ======================= */
const sumRev = (s, a, b) => {
  const o = { total: 0, dine: 0, takeout: 0, tables: 0, guests: 0, gross: 0, n: 0 };
  for (const d of dates(a, b)) { const r = W.rev(s, d); if (!r) continue; o.total += r.total; o.dine += r.dine; o.takeout += r.takeout; o.tables += r.tables; o.guests += r.guests; o.gross += r.gross; o.n++; }
  return o;
};
const ratio = (a, b) => b ? (a - b) / b : null;

function biz(q) {
  q = q || {};
  const P = period(q);
  /* 直接选门店（store=）、选月份（mode=month）：参数和返回格式跟 web.js 的 /api/biz 一样（12-16） */
  const mon = q.mode === 'month' && P.from.slice(8) === '01' && P.from.slice(0, 7) === P.to.slice(0, 7), moEnd = mon && addDays(P.to, 1).slice(8) === '01';
  const only = STORES.find(s => s.name === q.store) || null, LS = only ? [only] : STORES;
  const y1 = d => { const y = +d.slice(0, 4) - 1, last = new Date(Date.UTC(y, +d.slice(5, 7), 0)).getUTCDate(); return `${y}-${d.slice(5, 7)}-${String(Math.min(+d.slice(8), last)).padStart(2, '0')}`; };
  const lyF = mon ? y1(P.from) : addDays(P.from, -364), lyT = mon ? y1(P.to) : addDays(P.to, -364); /* 去年同期：往前 52 周，星期几对得上；选整月就是去年同一个月 */
  const T = { total: 0, dine: 0, takeout: 0, tables: 0, guests: 0, avg: 0 }; let PTot = 0, LTot = 0, CW = 0, CY = 0, A0 = 0, A1 = 0;
  const rows = STORES.map(s => {
    const c = sumRev(s, P.from, P.to), p = sumRev(s, P.pf, P.pt), l = sumRev(s, lyF, lyT), on = LS.includes(s), ok = b => b.n && b.n >= Math.max(1, Math.round(c.n * 0.8));
    const wow = ok(p) ? ratio(c.total, p.total) : null, yoy = ok(l) ? ratio(c.total, l.total) : null;
    if (on) {
      T.total += c.total; T.dine += c.dine; T.takeout += c.takeout; T.tables += c.tables; T.guests += c.guests; if (c.n) T.avg += c.total / c.n;
      if (ok(p)) { PTot += p.total; CW += c.total; A0 += p.total / p.n; A1 += c.total / c.n; } if (ok(l)) { LTot += l.total; CY += c.total; }
    }
    return {
      store: s.name, total: c.total, dine: c.dine, takeout: c.takeout, tables: c.tables, guests: c.guests,
      flip: c.n ? c.tables / s.seats / c.n : null, perCap: c.guests ? c.dine / c.guests : null, tableAvg: c.tables ? c.dine / c.tables : null,
      wow, yoy, n: c.n,
      refundAmt: r0(c.total * (0.008 + seed('rfa', s.id, P.from, P.to) * 0.01)),
      giftAmt: r0(c.total * (0.012 + seed('gfa', s.id, P.from, P.to) * 0.01)),
      loss: r1(c.total * (0.0015 + seed('lsa', s.id, P.from, P.to) * 0.002)),
    };
  });
  T.wow = PTot ? ratio(CW, PTot) : null; T.yoy = LTot ? ratio(CY, LTot) : null; T.avgWow = A0 ? ratio(A1, A0) : null; T.gd = P.days;
  /* 卖得最多的菜：按每天客人数和菜的受欢迎程度算 */
  const top = W.DISHES.map(dish => {
    const w = 0.03 + seed('dpop', dish) * 0.12;
    let qty = 0;
    for (const s of LS) for (const d of dates(P.from, P.to)) { const r = W.rev(s, d); if (r) qty += r0(r.guests * w * W.noise(0.25, 'dq', dish, s.id, d)); }
    return { name: dish, qty };
  }).sort((a, b) => b.qty - a.qty).slice(0, 12);
  const daily = dates(P.from, P.to).map(d => ({ d, t: LS.reduce((t, s) => t + ((W.rev(s, d) || {}).total || 0), 0) }));
  const bi = biCompare(P); if (only) bi.rows = bi.rows.filter(x => x.store === only.name);
  const months = W.months();
  return {
    ok: true, from: P.from, to: P.to, days: P.days, pf: P.pf, pt: P.pt,
    mon, moEnd, store: only ? only.name : '', storeList: STORES.map(s => s.name), months,
    prevName: P.custom ? '对比期' : `前 ${P.days} 天`, lyName: moEnd ? '去年同月' : '去年同期',
    T, rows, top, daily, bi, missing: [],
  };
}

/* 美团接口对照（试运行）：演示里接口和管家实收都对得上（差在 1% 以内） */
function biCompare(P) {
  const rows = [];
  const ds = dates(P.from, P.to).slice(-3).reverse();
  for (const d of ds) for (const s of STORES) {
    const r = W.rev(s, d); if (!r) continue;
    const k = (seed('bik', s.id, d) * 2 - 1) * 0.006; /* ±0.6% */
    const bi = r0(r.total * (1 + k)), diff = bi - r.total;
    const biDine = r0(r.dine * (1 + k)), biTake = bi - biDine;
    const tg = W.tuanDay(s, d);
    rows.push({ d, store: s.name, bi, gj: r.total, diff, pct: Math.round(diff / r.total * 1000) / 10, biDine, gjDine: r.dine, biTake, gjTake: r.takeout, biGroup: tg ? tg.mt.verAmt + tg.dp.verAmt + tg.dy.verAmt : 0 });
  }
  return { rows, mt: true, none: false, lastOk: Date.parse(W.today() + 'T05:12:00+08:00'), err: '' };
}

/* ======================= 桌访 ======================= */
const ASPECT = ['偏咸', '偏淡', '分量偏少', '上得慢', '不够热', '火候过了', '有点油', '价格偏贵', '不够新鲜', '口感偏硬'];
const NO_DISH = ['等位太久', '服务没跟上', '环境太吵', '空调太冷', '结账慢'];
const REP_WHY = ['口味好', '上菜快', '性价比高', '离家近', '环境舒服', '服务热情'];
const REP_W = [0.42, 0.22, 0.2, 0.12, 0.08, 0.06];
const ZF_CM_BAD = W.BAD_TXT.concat(['炒蟹的蟹膏不多，和宣传的不一样', '砂锅粥等了半个小时才上', '隔壁桌太吵，聊天听不清']);
const ZF_CM_MID = W.MID_TXT.concat(['整体还可以，宵夜人多上菜慢一点', '烧鹅好吃，其他一般']);

/* 某店某天的中差评桌（每条都是编的） */
function zfRevs(s, d) {
  const z = W.zfDay(s, d); if (!z) return [];
  const out = [];
  const one = (sat, i) => {
    const k = [s.id, d, sat, i];
    const isNew = seed('zg', ...k) < 0.6;
    const ch = isNew ? [W.ZF_CH[Math.min(W.ZF_CH.length - 1, Math.floor(seed('zrc', ...k) * 6))]] : [];
    const nd = seed('znd', ...k) < 0.18 ? 0 : (seed('znd2', ...k) < 0.8 ? 1 : 2);
    const di = []; for (let j = 0; j < nd; j++) di.push({ d: pick(W.DISHES.slice(0, 12), 'zdd', ...k, j), a: [pick(ASPECT, 'zda', ...k, j)] });
    const ua = di.length ? di.map(x => x.a[0]) : [pick(NO_DISH, 'zua', ...k)];
    const cm = seed('zcm', ...k) < 0.3 ? pick(sat === '差评' ? ZF_CM_BAD : ZF_CM_MID, 'zcmt', ...k) : '';
    out.push({ b: d, s: s.name, tb: String(int(1, s.seats + 20, 'ztb', ...k)), sat, g: isNew ? '新客' : '熟客', ch, di, ua, ud: '', cm, _t: int(17, 23, 'zt', ...k) * 60 + int(0, 59, 'ztm', ...k) });
  };
  for (let i = 0; i < z.bad; i++) one('差评', i);
  for (let i = 0; i < z.mid; i++) one('中评', i);
  return out;
}
function zfAgg(list, a, b) {
  const T = { n: 0, good: 0, mid: 0, bad: 0, dec: 0, nw: 0, rep: 0, hk: 0 }, CH = {}, S = {}, RP = {};
  for (const s of list) for (const d of dates(a, b)) {
    const z = W.zfDay(s, d); if (!z) continue;
    const dec = seed('zdec', s.id, d) < 0.08 ? 1 : 0, hk = r0(z.n * (0.02 + seed('zhk', s.id, d) * 0.04));
    T.n += z.n; T.good += z.good; T.mid += z.mid; T.bad += z.bad; T.dec += dec; T.nw += z.nw; T.rep += z.rep; T.hk += hk;
    const o = S[s.name] = S[s.name] || { n: 0, nw: 0, bad: 0, mid: 0, ch: {} };
    o.n += z.n; o.nw += z.nw; o.bad += z.bad; o.mid += z.mid;
    for (const [c, v] of Object.entries(z.ch)) { if (!v) continue; CH[c] = (CH[c] || 0) + v; o.ch[c] = (o.ch[c] || 0) + v; }
    /* 熟客为什么回来：一桌可以选一两个 */
    for (let i = 0; i < z.rep; i++) { const x = seed('zrp', s.id, d, i); let acc = 0; for (let j = 0; j < REP_WHY.length; j++) { acc += REP_W[j] / 1.1; if (x < acc || j === REP_WHY.length - 1) { RP[REP_WHY[j]] = (RP[REP_WHY[j]] || 0) + 1; break; } } if (seed('zrp2', s.id, d, i) < 0.3) { const c = pick(REP_WHY, 'zrp3', s.id, d, i); RP[c] = (RP[c] || 0) + 1; } }
  }
  return { T, CH, S, RP };
}
const topE = (o, n) => Object.entries(o).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, n || 99);

function zf(q) {
  const P = period(q);
  const storeList = STORES.map(s => s.name);
  let store = String((q && q.store) || ''); const st0 = W.byName(store); store = st0 ? st0.name : '';
  const list = store ? STORES.filter(s => s.name === store) : STORES;
  const A = zfAgg(list, P.from, P.to), B = zfAgg(list, P.pf, P.pt);
  const stores = Object.entries(A.S).map(([n, x]) => ({ store: n, n: x.n, nw: x.nw, bad: x.bad, mid: x.mid, ch: x.ch, pnw: (B.S[n] || {}).nw || 0, pch: (B.S[n] || {}).ch || {} })).sort((a, b) => b.nw - a.nw);
  const daily = dates(P.from, P.to).map(d => { let n = 0, nw = 0, bad = 0; for (const s of list) { const z = W.zfDay(s, d); if (z) { n += z.n; nw += z.nw; bad += z.bad; } } return { d, n, nw, bad }; });
  const revs = []; for (const s of list) for (const d of dates(P.from, P.to)) revs.push(...zfRevs(s, d));
  const DS = {};
  for (const r of revs) for (const x of r.di) {
    const g = DS[x.d] = DS[x.d] || { dish: x.d, n: 0, bad: 0, mid: 0, a: {}, st: {} };
    g.n++; if (r.sat === '差评') g.bad++; else g.mid++;
    for (const a of x.a) g.a[a] = (g.a[a] || 0) + 1; g.st[r.s] = (g.st[r.s] || 0) + 1;
  }
  const dishes = Object.values(DS).sort((a, b) => b.n - a.n).slice(0, 10).map(g => ({ dish: g.dish, n: g.n, bad: g.bad, mid: g.mid, a: topE(g.a, 4), st: topE(g.st, 3) }));
  const recent = revs.sort((a, b) => b.b.localeCompare(a.b) || b._t - a._t).slice(0, 80).map(r => ({ b: r.b, s: r.s, tb: r.tb, sat: r.sat, g: r.g, ch: r.ch.slice(0, 3), di: r.di, ua: r.ua, ud: r.ud, cm: r.cm }));
  return {
    ok: true, from: P.from, to: P.to, days: P.days, pf: P.pf, pt: P.pt,
    T: A.T, PT: B.T, CH: topE(A.CH), PCH: Object.fromEntries(topE(B.CH)), RP: topE(A.RP, 8),
    stores, daily, dishes, recent, last: P.to, okAt: Date.parse(W.today() + 'T07:31:00+08:00'), err: '', store, storeList,
    dn: daily.filter(x => x.n).length, pdn: dates(P.pf, P.pt).filter(d => list.some(s => (W.zfDay(s, d) || {}).n)).length, months: W.months(),
  };
}

/* ======================= 团购 ======================= */
const z6 = () => ({ payCnt: 0, payAmt: 0, verCnt: 0, verAmt: 0, refCnt: 0, refAmt: 0 });
const F6 = Object.keys(z6());
const add6 = (a, x) => { for (const f of F6) a[f] += x[f] || 0; };
function tuanAgg(a, b, only) {
  const P = { mt: z6(), dp: z6(), dy: z6() }, S = {}, G = {}, H = { mt: 0, dy: 0 }, D = [];
  for (const d of dates(a, b)) {
    const dd = { d, mt: 0, dp: 0, dy: 0, has: { mt: true, dy: true } }; let any = false;
    for (const s of only ? [only] : STORES) {
      const t = W.tuanDay(s, d); if (!t) continue; any = true;
      const o = S[s.name] = S[s.name] || { mt: z6(), dp: z6(), dy: z6() };
      for (const p of ['mt', 'dp', 'dy']) { add6(P[p], t[p]); add6(o[p], t[p]); dd[p] += t[p].payAmt; }
      for (const x of t.prods) { const g = G[x.id] = G[x.id] || Object.assign({ plat: x.plat, name: x.name, price: x.plat === 'dy' ? null : x.price }, z6()); add6(g, x); }
    }
    if (any) { H.mt++; H.dy++; D.push(dd); }
  }
  return { P, S, G, H, D };
}
function tuan(q) {
  const P = period(q);
  const C = tuanAgg(P.from, P.to), V = tuanAgg(P.pf, P.pt);
  const prods = Object.entries(C.G).filter(([, g]) => g.payCnt || g.verCnt).sort((a, b) => b[1].payAmt - a[1].payAmt).slice(0, 40)
    .map(([id, g]) => Object.assign(g, { prev: (V.G[id] || {}).payCnt || 0, avg: g.payCnt ? Math.round(g.payAmt / g.payCnt * 10) / 10 : null }));
  const tot = o => ['mt', 'dp', 'dy'].reduce((t, k) => t + o[k].payAmt, 0);
  const stores = STORES.map(s => ({ store: s.name, c: C.S[s.name] || { mt: z6(), dp: z6(), dy: z6() }, p: V.S[s.name] || null })).sort((a, b) => tot(b.c) - tot(a.c));
  const catalog = W.PRODUCTS.filter(p => p.plat !== 'dy').map(p => ({ id: String(1000000000 + Math.floor(seed('cat', p.id) * 899999999)), name: p.name, price: p.price }));
  /* 收银台入账的团购：核销金额的九成多被收银台记上 */
  const pos = { days: P.days, T: { mt: 0, dy: 0 }, stores: [], err: '' };
  for (const r of stores) {
    const mt = r0((r.c.mt.verAmt + r.c.dp.verAmt) * (0.95 + seed('pmt', r.store, P.from) * 0.04)), dy = r0(r.c.dy.verAmt * (0.93 + seed('pdy', r.store, P.from) * 0.05));
    pos.T.mt += mt; pos.T.dy += dy; pos.stores.push({ store: r.store, mt, dy });
  }
  pos.stores.sort((a, b) => (b.mt + b.dy) - (a.mt + a.dy));
  return { ok: true, from: P.from, to: P.to, days: P.days, pf: P.pf, pt: P.pt, P: C.P, PP: V.P, has: C.H, phas: V.H, stores, prods, daily: C.D, catalog, err: '', pos, months: W.months() };
}

/* 单店团购页（12-16 老板页加的「看一家店」）：格式照 bot/mkt/api.js 的 tuanStore */
function tuanStore(q) {
  const P = period(q), s = STORES.find(x => x.name === (q || {}).store) || STORES[0];
  const C = tuanAgg(P.from, P.to, s), V = tuanAgg(P.pf, P.pt, s), A = tuanAgg(P.from, P.to).S, tot = o => o ? ['mt', 'dp', 'dy'].reduce((t, k) => t + o[k].payAmt, 0) : 0;
  const prods = Object.entries(C.G).filter(([, g]) => g.payCnt || g.verCnt).sort((a, b) => b[1].payAmt - a[1].payAmt)
    .map(([id, g]) => Object.assign(g, { prev: (V.G[id] || {}).payCnt || 0, avg: g.payCnt ? Math.round(g.payAmt / g.payCnt * 10) / 10 : null }));
  const { trafficOf } = require('./demo-ads');
  const po = (a, b) => { const dy = { pv: 0, uv: 0, click: 0, n: 0 }, mt = { view: 0, visit: 0, buy: 0, n: 0 }; for (const d of dates(a, b)) { const F = trafficOf(s, d); if (!F) continue; dy.n++; mt.n++; dy.pv += F.dyPv; dy.uv += F.dyUv; dy.click += F.dyClick; mt.view += F.mtView; mt.visit += F.mtVisit; mt.buy += F.mtBuy; } return { dy, mt }; };
  const c = po(P.from, P.to), v = po(P.pf, P.pt);
  return { ok: true, store: s.name, from: P.from, to: P.to, days: P.days, pf: P.pf, pt: P.pt, P: C.P, PP: V.P, has: C.H, phas: V.H, stores: [], prods, daily: C.D,
    storeList: STORES.map(x => x.name).sort((a, b) => tot(A[b]) - tot(A[a])), poi: { dy: c.dy, dyp: v.dy, mt: c.mt, mtp: v.mt } };
}

/* ======================= 口碑 ======================= */
const REP_BAD_TXT = W.BAD_TXT.concat([
  '周六晚上来的，排了快一个小时，叫号也没提醒，体验不太好',
  '点的啫啫鸡煲有点糊，跟服务员说了也只是说下次注意',
  '外卖送到的时候粥已经凉了，包装也有点漏',
  '菜品味道还可以，但是价格比上次来贵了不少，分量反而少了',
  '服务员态度一般，加水叫了好几次',
]);
/* 某店某天各平台差评数（合计 = repDay 的 bad，再加一点抖音、外卖的） */
function badOf(s, d) {
  const r = W.repDay(s, d); if (!r) return null;
  const o = { dp: 0, mt: 0, dy: 0, wm: 0 };
  if (r.bad) o[seed('rbp', s.id, d) < 0.55 ? 'dp' : 'mt'] += r.bad;
  if (s.ads.dy && seed('rbd', s.id, d) < 0.05) o.dy++;
  if (seed('rbw', s.id, d) < 0.08) o.wm++;
  return o;
}
/* 某店某天的评分（大部分时候稳定，偶尔某一周掉 0.1） */
function scoreOf(s, d) {
  const r = W.repDay(s, d); if (!r) return { dp: null, mt: null, dy: null, wm: null };
  const wk = Math.floor(Date.parse(d) / 864e5 / 7);
  const dip = seed('rdip', s.id, wk) < 0.15 ? 0.1 : 0;
  return { dp: r1(r.dpScore - dip), mt: r1(r.score), dy: s.ads.dy ? r1(4.6 + seed('rdy', s.id) * 0.3) : null, wm: r1(4.5 + seed('rwm', s.id) * 0.4) };
}
function rep(q) {
  const P = period(q);
  const yd = W.yesterday();
  const list = [];
  const stores = STORES.map(s => {
    const bad = { dp: 0, mt: 0, dy: 0, wm: 0, text: 0 }, pbad = { dp: 0, mt: 0, dy: 0, wm: 0, text: 0 };
    for (const d of dates(P.from, P.to)) {
      const o = badOf(s, d); if (!o) continue;
      for (const k of ['dp', 'mt', 'dy', 'wm']) bad[k] += o[k];
      for (const p of ['dp', 'mt']) for (let i = 0; i < o[p]; i++) {
        const k = [s.id, d, p, i];
        bad.text++;
        const age = nDays(d, yd) - 1;
        list.push({ s: s.name, p: p === 'dp' ? '点评' : '美团', star: [1, 1.5, 2, 2.5][int(0, 3, 'rst', ...k)], t: `${d.slice(5, 7)}/${d.slice(8)} ${String(int(11, 23, 'rhh', ...k)).padStart(2, '0')}:${String(int(0, 59, 'rmm', ...k)).padStart(2, '0')}`, text: pick(REP_BAD_TXT, 'rtx', ...k), replied: age >= 2 || seed('rrp', ...k) < 0.4 });
      }
    }
    for (const d of dates(P.pf, P.pt)) { const o = badOf(s, d); if (!o) continue; for (const k of ['dp', 'mt', 'dy', 'wm']) pbad[k] += o[k]; pbad.text += o.dp + o.mt; }
    return { store: s.name, sc: scoreOf(s, P.to), psc: scoreOf(s, P.pt), bad, pbad };
  });
  list.sort((a, b) => b.t.localeCompare(a.t));
  const daily = P.days <= 62 ? dates(P.from, P.to).map(d => ({ d, n: STORES.reduce((t, s) => { const o = badOf(s, d); return t + (o ? o.dp + o.mt + o.dy + o.wm : 0); }, 0) })) : [];
  return { ok: true, from: P.from, to: P.to, days: P.days, pf: P.pf, pt: P.pt, months: W.months(), txtFrom: '', jybOk: true, stores, list: list.slice(0, 200), n: list.length, un: list.filter(b => b.replied === false).length, daily };
}

module.exports = { biz, zf, tuan, tuanStore, rep, period };
