/* 演示版「投放 Agent」详情的四个接口（林总 12-10 拍录屏用，数全是编的）：
   /api/ads（推广通、本地推、巨量营销账户、聚光）、/api/adfx（投放效果）、/api/m/dyvisit（抖音门店页流量 + 品牌热搜词）、/api/m/xhskw（小红书品牌词搜索量）。
   只用 world.js 算出来的数，不读任何真实数据。格式照真接口（web.js /api/ads、bot/lib/adfx.js、bot/mkt/api.js）。
   故事：投了广告的店，曝光、访问慢慢比没投的店、比同商圈同行涨得多一点。 */
'use strict';
const W = require('./demo-world');
const { STORES, seed, noise, int, pick, r0, r2, addDays, dates, yesterday, today } = W;

/* ---------- 日期 ---------- */
const okD = x => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
const nDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
/* 本期 from–to（默认近 7 天，截到昨天，最多 120 天）；对比期 cf/ct（没给就是前面同样天数） */
function range(q) {
  const y = yesterday();
  let to = okD(q.to) ? q.to : y; if (to > y) to = y;
  let from = okD(q.from) ? q.from : addDays(to, -6); if (from > to) from = to;
  if (nDays(from, to) > 120) from = addDays(to, -119);
  const days = nDays(from, to);
  let pf, pt;
  if (okD(q.cf) && okD(q.ct) && q.cf <= q.ct) { pf = q.cf; pt = q.ct > y ? y : q.ct; if (nDays(pf, pt) > 120) pf = addDays(pt, -119); }
  else { pt = addDays(from, -1); pf = addDays(pt, -(days - 1)); }
  return { from, to, days, pf, pt };
}

/* ---------- 门店名：和真接口一样是「城市 + 店名」 ---------- */
const sname = s => s.city + s.short;

/* 慢慢涨：9 月起，投了的店每天多涨一点点，没投的店、同行涨得慢 */
const BASE = '2026-09-01';
const gro = (d, k) => 1 + Math.max(0, (Date.parse(d) - Date.parse(BASE)) / 864e5) * k;

/* ---------- 每家店每天的数 ---------- */
/* 美团推广通（只有投了 mt 的店） */
function tgtDay(s, d) {
  const sp = W.spend(s, d); if (!sp || !sp.mt) return null;
  const spend = sp.mt;
  const imp = r0(spend * 15.5 * noise(0.15, 'ti', s.id, d) * gro(d, 0.002));
  const clk = r0(imp * (0.045 + seed('tcr', s.id, d) * 0.015));
  const views = r0(clk * (1.4 + seed('tvw', s.id, d) * 0.3));
  const orders = r0(spend / (28 + seed('tco', s.id) * 12) * noise(0.25, 'tor', s.id, d) * gro(d, 0.0015));
  return { spend, orders, views, imp, clk };
}
/* 门店流量：美团经营宝 + 同商圈同行 + 抖音来客 */
function trafficOf(s, d) {
  const t = W.traffic(s, d); if (!t) return null;
  const gm = gro(d, s.ads.mt ? 0.0035 : 0.001), gp = gro(d, 0.0008), gd = gro(d, s.ads.dy ? 0.004 : 0.0012);
  const dyUv = r0(t.dyUv * gd);
  return {
    mtView: r0(t.mtExpo * gm), mtVisit: r0(t.mtVisit * gm), mtBuy: r0(t.mtBuy * gm),
    pView: r0(t.peerExpo * gp), pVisit: r0(t.peerVisit * gp), pBuy: r0(t.peerBuy * gp),
    dyPv: r0(dyUv * (1.35 + seed('dpv', s.id, d) * 0.15)), dyUv, dyClick: r0(t.dyClick * gd),
    dySearch: r0(t.dySearch * gd),
    fav: r0(dyUv * (0.025 + seed('dfv', s.id, d) * 0.015)), checkin: r0(dyUv * (0.008 + seed('dck', s.id, d) * 0.006)),
  };
}

/* ---------- 抖音本地推（巨量接口那套） ---------- */
const z5 = () => ({ cost: 0, show: 0, click: 0, conv: 0, clue: 0 });
const add5 = (a, r) => { for (const k of ['cost', 'show', 'click', 'conv', 'clue']) a[k] += r[k] || 0; return a; };
const OE_ACC = STORES.filter(s => s.ads.dy).map(s => ({ id: String(1700000000000000 + Math.floor(seed('oeid', s.id) * 9e14)), name: `${W.BRAND}·${s.short}本地推`, s }));
const OE_PROJ = ['团购引流', '门店直播间', '宵夜套餐推广'];
function oeAcc(a, d) {
  const sp = W.spend(a.s, d); if (!sp || !sp.dy) return z5();
  const cost = r2(sp.dy), show = r0(cost * (42 + seed('oes', a.id, d) * 14)), click = r0(show * (0.028 + seed('oec', a.id, d) * 0.012));
  const conv = r0(click * (0.1 + seed('oev', a.id, d) * 0.06)), clue = r0(conv * 0.2);
  return { cost, show, click, conv, clue };
}
/* 巨量营销账户（品牌推广，花得少） */
const AD_ACC = { id: String(1800000000000000 + Math.floor(seed('adid') * 9e14)), name: `${W.BRAND}·品牌推广` };
function adAcc(d) {
  if (d > yesterday()) return z5();
  const cost = r2(200 * noise(0.3, 'adc', d)), show = r0(cost * (60 + seed('ads', d) * 20)), click = r0(show * (0.022 + seed('adk', d) * 0.01));
  const conv = r0(click * 0.08), clue = r0(conv * 0.3);
  return { cost, show, click, conv, clue };
}
/* 把一份「每天每个账户」的数按本期 / 对比期合计，格式照 oe.summary 的 agg */
function oeAgg(L, dayOf, projs, from, to, pf, pt) {
  const C = z5(), P = z5(), A = {}, AP = {}, daily = [], PJ = {};
  for (const d of dates(from, to)) { const t = z5(); for (const a of L) { const r = dayOf(a, d); add5(t, r); add5(C, r); add5(A[a.id] = A[a.id] || z5(), r);
    const ws = projs.map((nm, i) => [0.55, 0.3, 0.15][i] * noise(0.15, 'pjs', a.id, i, d)), wt = ws.reduce((t, x) => t + x, 0);
    projs.forEach((nm, i) => { const sh = ws[i] / wt; const k = a.id + i; const pj = PJ[k] = PJ[k] || Object.assign({ name: a.s ? `${a.s.short}-${nm}` : nm }, z5()); for (const f of ['cost', 'show', 'click', 'conv', 'clue']) pj[f] += f === 'cost' ? r[f] * sh : Math.round(r[f] * sh); }); }
    daily.push(Object.assign({ d }, t, { cost: r2(t.cost) })); }
  for (const d of dates(pf, pt)) for (const a of L) { const r = dayOf(a, d); add5(P, r); add5(AP[a.id] = AP[a.id] || z5(), r); }
  const y = yesterday(), lo = addDays(y, -364), MON = {};
  for (const d of dates(lo, y)) { const m = d.slice(0, 7); const o = MON[m] = MON[m] || Object.assign({ m }, z5()); for (const a of L) add5(o, dayOf(a, d)); }
  const fix = o => Object.assign(o, { cost: r2(o.cost) });
  return { last: today(), lastCost: y, first: lo, months: Object.values(MON).map(fix), C: fix(C), P: fix(P),
    accts: L.map(a => ({ id: a.id, name: a.name, c: fix(A[a.id] || z5()), p: AP[a.id] ? fix(AP[a.id]) : null })).sort((a, b) => b.c.cost - a.c.cost),
    daily, proj: Object.values(PJ).map(fix).filter(x => x.cost > 0).sort((a, b) => b.cost - a.cost).slice(0, 15) };
}
/* 今天每小时（截到现在这个钟点） */
const HW = [0.2, 0.1, 0.05, 0.03, 0.02, 0.02, 0.05, 0.2, 0.5, 0.8, 1.1, 1.6, 1.8, 1.3, 0.9, 0.8, 1.0, 1.5, 1.9, 1.8, 1.5, 1.2, 0.9, 0.5];
function oeHours() {
  const td = today(), y = yesterday(), h0 = new Date(Date.now() + 8 * 3600e3).getUTCHours(), tw = HW.reduce((t, x) => t + x, 0);
  const base = OE_ACC.reduce((t, a) => add5(t, oeAcc(a, y)), z5());
  return HW.map((w, h) => { if (h >= h0) return null; const k = w / tw * noise(0.2, 'oeh', td, h);
    return { cost: r2(base.cost * k), show: r0(base.show * k), click: r0(base.click * k), conv: r0(base.conv * k), clue: r0(base.clue * k) }; });
}
function oeSummary(from, to, pf, pt) {
  const at = Date.now();
  const O = oeAgg(OE_ACC, oeAcc, OE_PROJ, from, to, pf, pt);
  const A = oeAgg([AD_ACC], (a, d) => adAcc(d), ['品牌曝光-门店引流'], from, to, pf, pt);
  return Object.assign({ ok: true, at }, O, {
    hours: oeHours(), today: today(),
    pull: { at: at - int(5, 40, 'pull', today()) * 60e3, ok: true, msg: `${OE_ACC.length} 个账户，30 天数据，巨量营销 1 个账户` },
    ad: Object.assign({ ok: true, names: [AD_ACC.name], back: true, dou: false }, A),
  });
}

/* ---------- 小红书聚光 ---------- */
const JK = ['cost', 'show', 'click', 'like', 'cmt', 'fav', 'fol', 'share', 'inter'];
const z9 = () => Object.fromEntries(JK.map(k => [k, 0]));
const add9 = (a, r) => { for (const k of JK) a[k] += r[k] || 0; return a; };
const JG_CAMP = [];
STORES.filter(s => s.ads.xhs).forEach(s => { JG_CAMP.push({ id: s.id + 'a', s, name: `${s.short}-笔记推广`, sh: 0.6 }, { id: s.id + 'b', s, name: `${s.short}-搜索品牌词`, sh: 0.4 }); });
const JG_KW = [W.BRAND, `${W.BRAND}推荐`, '广州大排档', '深圳宵夜', '天河美食', '南山美食', '炒蟹推荐', '粤菜馆推荐'];
function jgCamp(c, d) {
  const sp = W.spend(c.s, d); if (!sp || !sp.xhs) return z9();
  const cost = r2(sp.xhs * c.sh), show = r0(cost * (55 + seed('jgs', c.id, d) * 20)), click = r0(show * (0.06 + seed('jgc', c.id, d) * 0.03));
  const like = r0(click * 0.22), fav = r0(click * 0.15), cmt = r0(click * 0.03), share = r0(click * 0.02), fol = r0(click * 0.015);
  return { cost, show, click, like, cmt, fav, fol, share, inter: like + fav + cmt + share + fol };
}
function jgSummary(from, to, pf, pt) {
  const C = z9(), P = z9(), daily = [], CP = {}, KW = {};
  for (const d of dates(from, to)) { const t = z9();
    for (const c of JG_CAMP) { const r = jgCamp(c, d); add9(t, r); add9(C, r); add9(CP[c.id] = CP[c.id] || Object.assign({ name: c.name }, z9()), r);
      if (/品牌词/.test(c.name)) { const ws = JG_KW.map((k, i) => (1 / (i + 1.6)) * noise(0.25, 'jkw', c.id, i, d)), wt = ws.reduce((t, x) => t + x, 0); JG_KW.forEach((k, i) => { const sh = ws[i] / wt; const o = KW[k] = KW[k] || Object.assign({ name: k }, z9()); for (const f of JK) o[f] += f === 'cost' ? r[f] * sh : Math.round(r[f] * sh); }); } }
    daily.push(Object.assign({ d }, t, { cost: r2(t.cost) })); }
  for (const d of dates(pf, pt)) for (const c of JG_CAMP) add9(P, jgCamp(c, d));
  const fix = o => Object.assign(o, { cost: r2(o.cost) }), srt = (a, b) => b.cost - a.cost;
  return { ok: true, at: Date.now() - 3 * 3600e3, last: yesterday(), C: fix(C), P: fix(P), daily,
    camp: Object.values(CP).map(fix).filter(x => x.cost > 0).sort(srt), kw: Object.values(KW).map(fix).filter(x => x.cost > 0).sort(srt),
    accts: [`${W.BRAND}·品牌号`], pull: { at: Date.now() - 3 * 3600e3, ok: true, msg: `1 个账户，${dates(from, to).length} 天数据` } };
}

/* ---------- /api/ads ---------- */
const z5t = () => ({ spend: 0, orders: 0, views: 0, imp: 0, clk: 0 });
const addT = (a, r) => { if (r) for (const k of ['spend', 'orders', 'views', 'imp', 'clk']) a[k] += r[k]; return a; };
const MT = STORES.filter(s => s.ads.mt);
/* 系统建议：按近 7 天 vs 前 7 天，每单成本变化 */
function verdicts() {
  const y = yesterday(), a = addDays(y, -6), pb = addDays(a, -1), pa = addDays(pb, -6);
  const L = MT.map(s => { const c = z5t(), p = z5t(); for (const d of dates(a, y)) addT(c, tgtDay(s, d)); for (const d of dates(pa, pb)) addT(p, tgtDay(s, d));
    const cc = c.orders ? c.spend / c.orders : 0, pc = p.orders ? p.spend / p.orders : 0; return { s, c, p, cc, pc, ch: pc ? (cc - pc) / pc : 0 }; }).sort((x, y2) => x.ch - y2.ch);
  return L.map((o, i) => { const nm = sname(o.s), cpo = Math.round(o.cc), pcpo = Math.round(o.pc), oc = o.c.orders - o.p.orders;
    if (i === 0 || o.ch <= -0.08) return { store: nm, verdict: '可加投', why: `近 7 天花 ${r0(o.c.spend)} 元带来 ${o.c.orders} 单，每单成本 ${pcpo} → ${cpo} 元，订单${oc >= 0 ? '多了 ' + oc : '少了 ' + -oc} 单`, todo: '日预算可以加 20%，先加一周看每单成本' };
    if (i === L.length - 1 || o.ch >= 0.15) return { store: nm, verdict: '要调整', why: `每单成本 ${pcpo} → ${cpo} 元，点击率 ${o.c.imp ? (o.c.clk / o.c.imp * 100).toFixed(1) : '—'}%，花的钱没换来更多单`, todo: '换一张主图、把晚市时段的出价降一点' };
    return { store: nm, verdict: '维持', why: `每单成本 ${cpo} 元，和前 7 天差不多`, todo: '' }; });
}
/* 值得投的内容：近 14 天发的、跑得比账号平时好的帖子 */
const hex = (n, ...k) => Array.from({ length: n }, (_, i) => Math.floor(seed('hx', i, ...k) * 16).toString(16)).join('');
const digits = (n, ...k) => String(1 + Math.floor(seed('dg0', ...k) * 9)) + Array.from({ length: n - 1 }, (_, i) => Math.floor(seed('dg', i, ...k) * 10)).join('');
function suggest() {
  const y = yesterday(), L = W.posts(addDays(y, -29), y), avg = {};
  for (const p of L) { const s = W.postStat(p, y); const a = avg[p.plat + p.acc] = avg[p.plat + p.acc] || { t: 0, n: 0 }; a.t += s.views; a.n++; }
  const lo = addDays(y, -13);
  return L.filter(p => p.date >= lo).map(p => { const s = W.postStat(p, y), a = avg[p.plat + p.acc]; return { p, s, times: a.n > 1 ? s.views / (a.t / a.n) : 1 }; })
    .filter(x => x.times >= 1.5 && x.s.views >= 800 && x.p.engRate >= 0.035).sort((a, b) => b.times - a.times).slice(0, 8)
    .map(({ p, s, times }) => { const xhs = p.plat === 'xhs';
      return { plat: p.platName, acc: p.acc, store: sname(W.byName(p.store)), title: p.title, date: p.date.slice(5).replace('-', '/'), views: s.views,
        times: Math.round(times * 10) / 10, engRate: Math.round(p.engRate * 1000) / 10, boosted: seed('bst', p.id) < 0.25,
        url: xhs ? `https://www.xiaohongshu.com/explore/${hex(24, p.id)}` : `https://www.douyin.com/video/7${digits(18, p.id)}`, code: xhs ? digits(18, 'code', p.id) : '' }; });
}
function ads(q) {
  const { from, to, days, pf, pt } = range(q || {});
  const C = z5t(), P = z5t(), S = {}, SP = {}, daily = [], one = (q && q.store && MT.find(s => sname(s) === q.store)) || null, on = s => !one || s === one; /* 选了一家店：合计、每天只算这家，门店那张表照旧全有（12-16） */
  for (const d of dates(from, to)) { const t = z5t(); for (const s of MT) { const r = tgtDay(s, d); if (on(s)) { addT(t, r); addT(C, r); } addT(S[s.id] = S[s.id] || z5t(), r); } daily.push(Object.assign({ d }, t)); }
  for (const d of dates(pf, pt)) for (const s of MT) { const r = tgtDay(s, d); if (on(s)) addT(P, r); addT(SP[s.id] = SP[s.id] || z5t(), r); }
  const stores = MT.map(s => ({ store: sname(s), c: S[s.id] || z5t(), p: SP[s.id] || null })).sort((a, b) => b.c.spend - a.c.spend);
  return { ok: true, from, to, days, pf, pt, months: W.months(), store: one ? q.store : '', C, P, stores, daily, last: yesterday(), verdicts: verdicts(), suggest: suggest(), chan: null,
    oe: oeSummary(from, to, pf, pt), jg: jgSummary(from, to, pf, pt) };
}

/* ---------- /api/adfx ---------- */
const SF = ['tgt', 'imp', 'clk', 'tviews', 'torders', 'mtView', 'mtVisit', 'mtBuy', 'mtN', 'pView', 'pVisit', 'pBuy', 'pN', 'dyPv', 'dyUv', 'dyClick', 'dyN', 'mtCnt', 'mtAmt', 'mtTN', 'dyCnt', 'dyAmt', 'dyTN'];
function fxDay(d, box) {
  const o = { d, tgt: 0, imp: 0, clk: 0, tviews: 0, torders: 0, oe: 0, oeShow: 0, oeClick: 0, oeConv: 0, ad: 0, jg: 0, jgShow: 0, jgClick: 0,
    mtView: 0, mtVisit: 0, mtBuy: 0, pView: 0, pVisit: 0, pBuy: 0, dyPv: 0, dyUv: 0, dyClick: 0, dySearch: 0, xhsSearch: xhsDay(d).t, mtCnt: 0, mtAmt: 0, dyCnt: 0, dyAmt: 0, rev: 0 };
  for (const a of OE_ACC) { const r = oeAcc(a, d); o.oe += r.cost; o.oeShow += r.show; o.oeClick += r.click; o.oeConv += r.conv; }
  o.ad = adAcc(d).cost;
  for (const c of JG_CAMP) { const r = jgCamp(c, d); o.jg += r.cost; o.jgShow += r.show; o.jgClick += r.click; }
  for (const s of STORES) {
    const b = box[s.id] = box[s.id] || Object.assign({ store: sname(s) }, Object.fromEntries(SF.map(k => [k, 0])));
    const T = tgtDay(s, d); if (T) { o.tgt += T.spend; o.imp += T.imp; o.clk += T.clk; o.tviews += T.views; o.torders += T.orders; b.tgt += T.spend; b.imp += T.imp; b.clk += T.clk; b.tviews += T.views; b.torders += T.orders; }
    const F = trafficOf(s, d);
    for (const k of ['mtView', 'mtVisit', 'mtBuy', 'pView', 'pVisit', 'pBuy', 'dyPv', 'dyUv', 'dyClick']) { o[k] += F[k]; b[k] += F[k]; }
    o.dySearch += F.dySearch; b.mtN++; b.pN++; b.dyN++;
    const G = W.tuanDay(s, d); o.mtCnt += G.mt.payCnt + G.dp.payCnt; o.mtAmt += G.mt.payAmt + G.dp.payAmt; o.dyCnt += G.dy.payCnt; o.dyAmt += G.dy.payAmt;
    b.mtCnt += G.mt.payCnt + G.dp.payCnt; b.mtAmt += G.mt.payAmt + G.dp.payAmt; b.dyCnt += G.dy.payCnt; b.dyAmt += G.dy.payAmt; b.mtTN++; b.dyTN++;
    o.rev += W.rev(s, d).total;
  }
  for (const k of ['oe', 'ad', 'jg', 'tgt']) o[k] = r2(o[k]);
  return o;
}
function adfx(q) {
  const { from, to, days, pf, pt } = range(q || {});
  const BC = {}, BP = {};
  const daily = dates(from, to).map(d => fxDay(d, BC)), pdaily = dates(pf, pt).map(d => fxDay(d, BP));
  const strip = o => { const x = Object.assign({}, o); delete x.store; x.tgt = r2(x.tgt); return x; };
  const stores = STORES.map(s => ({ store: sname(s), c: strip(BC[s.id]), p: BP[s.id] ? strip(BP[s.id]) : null })).sort((a, b) => b.c.tgt - a.c.tgt || b.c.mtVisit - a.c.mtVisit);
  const cv = n => ({ days: n, tgt: n, jyb: n, dy: n, dys: n, xhs: n, tuanMt: n, tuanDy: n, rev: n, oe: true, jg: true });
  const y = yesterday();
  const R = { ok: true, from, to, pf, pt, days, daily, pdaily, stores, cover: { C: cv(daily.length), P: cv(pdaily.length) },
    last: { tgt: y, oe: today(), oeCost: y, jg: y, dyl: y, dylErr: '' } };
  R.vd = require('./bossloop').verdict(R); /* 最上面「值不值」那块的判断，和真驾驶舱同一份算法（12-16；bossloop.js 是纯函数，不读真实数据） */
  return R;
}

/* ---------- /api/m/dyvisit：抖音门店页流量 + 品牌热搜词 ---------- */
const DYW = [[W.BRAND, 1], [`${W.BRAND}团购`, 0.32], [`${W.BRAND}天河`, 0.22], [`${W.BRAND}福田`, 0.2], ['好味 大排档', 0.14], [`${W.BRAND}宵夜`, 0.12], [`${W.BRAND}怎么样`, 0.08], [`${W.BRAND}菜单`, 0.06], [`${W.BRAND}南山`, 0.05], [`${W.BRAND}地址`, 0.04]];
const DYWT = DYW.reduce((t, x) => t + x[1], 0);
function dyWords(d) {
  const tot = STORES.reduce((t, s) => t + trafficOf(s, d).dySearch, 0) * 1.6;
  return DYW.map(([q, w], i) => { if (i >= 6 && seed('dyin', q, d) < 0.3) return null; /* 小的叫法有的天排不进前 100 */
    const pv = r0(tot * w / DYWT * noise(0.2, 'dyw', q, d)), uv = r0(pv * 0.78), click = r0(uv * (0.55 + seed('dwc', q, d) * 0.15)), pay = r0(click * (0.1 + seed('dwp', q, d) * 0.05));
    return { q, pv, uv, click, pay }; }).filter(Boolean);
}
function dyvisit(q) {
  const days = Math.min(90, Math.max(1, +(q && q.days) || 7)), to = yesterday(), from = addDays(to, -(days - 1)), pt = addDays(from, -1), pf = addDays(pt, -(days - 1));
  const FL = ['pv', 'uv', 'click', 'clickUv', 'fav', 'checkin'], z = () => Object.fromEntries(FL.map(f => [f, 0]));
  const one = (s, d) => { const F = trafficOf(s, d); return { pv: F.dyPv, uv: F.dyUv, click: r0(F.dyClick * 1.3), clickUv: F.dyClick, fav: F.fav, checkin: F.checkin }; };
  const run = (a, b, S) => { const t = z(), daily = []; for (const d of dates(a, b)) { const dt = z(); for (const s of STORES) { const r = one(s, d), o = S[s.id] = S[s.id] || z(); for (const f of FL) { o[f] += r[f]; t[f] += r[f]; dt[f] += r[f]; } } daily.push(Object.assign({ d }, dt)); } return { t, daily }; };
  const SA = {}, SB = {}, A = run(from, to, SA), B = run(pf, pt, SB);
  const stores = STORES.map(s => ({ store: sname(s), c: SA[s.id], p: SB[s.id] })).sort((a, b) => b.c.pv - a.c.pv);
  /* 品牌热搜词 */
  const sz = () => ({ pv: 0, uv: 0, click: 0, pay: 0 });
  const srun = (a, b) => { const t = sz(), Wd = {}, daily = []; for (const d of dates(a, b)) { const dt = sz(); for (const w of dyWords(d)) { const o = Wd[w.q] = Wd[w.q] || Object.assign({ q: w.q, days: 0 }, sz()); o.days++; for (const f of ['pv', 'uv', 'click', 'pay']) { o[f] += w[f]; t[f] += w[f]; dt[f] += w[f]; } } daily.push(Object.assign({ d }, dt)); } return { t, Wd, daily }; };
  const SC = srun(from, to), SPv = srun(pf, pt);
  const words = Object.values(SC.Wd).sort((a, b) => b.pv - a.pv).map(o => Object.assign(o, { p: SPv.Wd[o.q] ? SPv.Wd[o.q].pv : 0 }));
  return { ok: true, from, to, pf, pt, days, n: days, pn: days, C: A.t, P: B.t, daily: A.daily, stores,
    search: { n: days, C: SC.t, P: SPv.t, daily: SC.daily, words } };
}

/* ---------- /api/m/xhskw：小红书品牌词搜索量 ---------- */
const XW = [[W.BRAND, 1], [`${W.BRAND}深圳`, 0.34], [`${W.BRAND}广州`, 0.3], [`${W.BRAND}天河`, 0.18], [`${W.BRAND}福田`, 0.15], [`${W.BRAND}推荐`, 0.12], ['好味 大排档', 0.09], [`${W.BRAND}南山`, 0.08], [`${W.BRAND}菜单`, 0.05], [`${W.BRAND}团购`, 0.04]];
const XWT = XW.reduce((t, x) => t + x[1], 0);
function xhsDay(d) {
  const base = (W.xhsBrand(d) || 0) * 1.6 * gro(d, 0.003), Wd = {}; let t = 0;
  XW.forEach(([q, w]) => { const v = r0(base * w / XWT * noise(0.2, 'xw', q, d)); Wd[q] = v; t += v; });
  return { t, W: Wd };
}
function xhskw(q) {
  const unit = ['day', 'week', 'month'].includes(q && q.unit) ? q.unit : 'day', last = yesterday(), A = addDays;
  const sum = (a, b) => { const Wd = {}; let t = 0, n = 0; for (const d of dates(a, b)) { const D = xhsDay(d); n++; for (const [k, v] of Object.entries(D.W)) { Wd[k] = (Wd[k] || 0) + v; t += v; } } return { t, W: Wd, n }; };
  const md = x => x.slice(5).replace('-', '/');
  const P = [];
  if (unit === 'day') for (let i = 29; i >= 0; i--) { const x = A(last, -i); P.push({ from: x, to: x, label: md(x) }); }
  else if (unit === 'week') for (let i = 11; i >= 0; i--) { const b = A(last, -7 * i), a = A(b, -6); P.push({ from: a, to: b, label: md(a) + '–' + md(b) }); }
  else { const [y0, m0] = last.split('-').map(Number); for (let i = 11; i >= 0; i--) { let y = y0, m = m0 - i; while (m < 1) { m += 12; y--; } const a = `${y}-${String(m).padStart(2, '0')}-01`, end = A(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1); P.push({ from: a, to: end < last ? end : last, label: `${y !== y0 ? y + '年' : ''}${m}月${end > last ? '（到 ' + +last.slice(8) + ' 日）' : ''}` }); } }
  const periods = P.map(p => { const s = sum(p.from, p.to); return { from: p.from, to: p.to, label: p.label, v: s.t, n: s.n }; });
  const cur = P[P.length - 1]; let pf, pt;
  if (unit === 'month') { const ds = +cur.to.slice(8); const pm = A(cur.from, -1).slice(0, 8); pf = pm + '01'; pt = A(pm + '01', ds - 1); if (pt.slice(0, 7) !== pm.slice(0, 7)) pt = A(cur.from, -1); }
  else { const len = nDays(cur.from, cur.to); pt = A(cur.from, -1); pf = A(pt, -(len - 1)); }
  const C = sum(cur.from, cur.to), Pv = sum(pf, pt), M30 = sum(A(last, -29), last);
  const words = XW.map(([k]) => ({ q: k, v: C.W[k] || 0, p: Pv.W[k] || 0, month: r0((M30.W[k] || 0) * noise(0.1, 'xmi', k)) })).sort((a, b) => b.v - a.v || b.month - a.month);
  return { ok: true, unit, last, cur: { from: cur.from, to: cur.to, label: cur.label, v: C.t }, prev: { from: pf, to: pt, v: Pv.t }, periods, words,
    monthAt: Date.parse(last + 'T01:30:00Z'), err: '' };
}

/* ---------- /api/syb：搜阅比（12-18）。算法用真的那份 bot/lib/syb.js（纯函数），笔记和小眼睛是编的 ---------- */
function syb(q) {
  const last = yesterday(), notes = [];
  for (const d of dates(addDays(last, -125), last)) { const n = r0(2 * noise(0.9, 'sybn', d)); for (let i = 0; i < n; i++) notes.push({ ds: d, views: noise(1, 'sybf', d, i) < 0.25 ? null : r0(26000 * noise(0.9, 'sybv', d, i)) }); }
  return require('./syb').syb({ notes, day: d => ({ words: xhsDay(d).W }), last, first: addDays(last, -125), unit: q && q.unit });
}

module.exports = { ads, adfx, dyvisit, xhskw, syb, trafficOf };
