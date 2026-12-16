/* 演示版：内容 Agent 详情要的三个接口（林总 12-10 拍视频用，全是编的）
   /api/content（各平台发了多少、谁发的、哪条好）、/api/m/ranks（日榜/三天/周榜/月榜）、/api/m/accounts（本月账号权重和潜力、写手安排）。
   帖子都来自 world.js 的 posts()，每篇的数一律用 postStat 算到「昨天」为止的累计（页面上写的就是「数是现在的累计」），
   所以三个接口里同一篇帖子的播放、互动永远对得上。格式照真接口（web.js /api/content、bot/mkt/api.js 的 ranks / accounts）。 */
'use strict';
const W = require('./demo-world');

/* 页面上平台的叫法：小红书那张表页面里叫「小红书」 */
const PN = { xhs: '小红书', dym: '抖音矩阵号', dyk: '抖音素人号' };
const PLAT_ORDER = ['小红书', '抖音矩阵号', '抖音素人号'];
/* 负责发帖的同事（编的） */
const PERSONS = ['小林', '阿珍', '阿杰', '小雯', '阿豪', '小敏', '阿琪', '小婷'];
const personOf = acc => W.pick(PERSONS, 'person', acc);
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const md = d => d.slice(5, 7) + '/' + d.slice(8, 10);

/* 一篇帖子变成页面要的样子（累计到昨天） */
const cache = new Map();
function item(po) {
  const asOf = W.yesterday(), k = po.id + '|' + asOf;
  if (cache.has(k)) return cache.get(k);
  const s = W.postStat(po, asOf);
  const st = W.byName(po.store) || W.STORES[0];
  const x = { plat: PN[po.plat], acc: po.acc, person: personOf(po.acc), store: st.short, title: po.title, ds: po.date, views: s.views, like: s.like, fav: s.fav, share: s.share, cmt: s.cmt, eng: s.eng, er: s.views ? Math.round(s.eng / s.views * 1000) / 10 : null, boosted: po.base > 5000 && W.seed('boost', po.id) < 0.6 };
  if (cache.size > 20000) cache.clear();
  cache.set(k, x); return x;
}
const items = (from, to) => W.posts(from, to > W.yesterday() ? W.yesterday() : to).map(item);

/* ---------- /api/content ---------- */
function content(q) {
  const y = W.yesterday();
  let to = isDay(q.to) ? q.to : y, from = isDay(q.from) ? q.from : W.addDays(to, -6);
  if (to > y) to = y;
  if (from > to) return { ok: false, error: '日期不对' };
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  if (days > 120) return { ok: false, error: '最多选 120 天' };
  let pf = W.addDays(from, -days), pt = W.addDays(from, -1);
  if (isDay(q.cf) && isDay(q.ct) && q.cf <= q.ct) { pf = q.cf; pt = q.ct; }
  const P = {}, PP = {}; for (const k of PLAT_ORDER) { P[k] = 0; PP[k] = 0; }
  const daily = {}, per = {}, top = [];
  for (const x of items(from, to)) {
    P[x.plat]++;
    (daily[x.ds] = daily[x.ds] || {})[x.plat] = (daily[x.ds][x.plat] || 0) + 1;
    const pp = per[x.person] = per[x.person] || { n: 0, views: 0 }; pp.n++; pp.views += x.views;
    top.push({ plat: x.plat, acc: x.acc, person: x.person, store: x.store, title: x.title, ds: x.ds, views: x.views, eng: x.eng, er: x.er || 0, boosted: x.boosted });
  }
  for (const x of items(pf, pt)) PP[x.plat]++;
  const D = W.dates(from, to).map(d => Object.assign({ d }, daily[d] || {}));
  /* 播放榜：以选的时段最后一天为准 */
  const all30 = items(W.addDays(to, -29), to);
  const rk = n => { const a0 = W.addDays(to, -(n - 1)); return all30.filter(x => x.ds >= a0 && x.ds <= to).map(x => ({ plat: x.plat, acc: x.acc, person: x.person, title: x.title, ds: x.ds, views: x.views, er: x.er || 0, boosted: x.boosted })).sort((a, b) => b.views - a.views).slice(0, 60); };
  return {
    ok: true, from, to, days, pf, pt, months: W.months(),
    ranks: { day: rk(1), week: rk(7), month: rk(30), end: to },
    P, PP, daily: D,
    persons: Object.entries(per).map(([k, v]) => ({ person: k, n: v.n, views: v.views })).sort((a, b) => b.n - a.n || b.views - a.views).slice(0, 30),
    top: top.sort((a, b) => b.views - a.views).slice(0, 20),
    at: md(y),
  };
}

/* ---------- /api/m/ranks ---------- */
function ranks(q) {
  const y = W.yesterday();
  let to = isDay(q.to) ? q.to : y; if (to > y) to = y;
  const L30 = items(W.addDays(to, -29), to);
  const pick = n => {
    const a = W.addDays(to, -(n - 1)), L = L30.filter(x => x.ds >= a && x.ds <= to);
    return PLAT_ORDER.flatMap(pl => {
      const P = L.filter(x => x.plat === pl), mv = Math.max(0, ...P.map(x => x.views || 0)), me = Math.max(0, ...P.map(x => x.eng));
      /* 综合分 = 播放占这个榜最高的比例 × 50 + 互动占最高的比例 × 50 */
      return P.map(x => ({ plat: x.plat, acc: x.acc, title: x.title, ds: x.ds, views: x.views, like: x.like, fav: x.fav, share: x.share, cmt: x.cmt, eng: x.eng, er: x.er, boosted: x.boosted, score: Math.round(mv ? (x.views || 0) / mv * 50 + (me ? x.eng / me * 50 : 0) : (me ? x.eng / me * 100 : 0)) }))
        .sort((p, q2) => q2.score - p.score || (q2.views || 0) - (p.views || 0)).slice(0, 30);
    });
  };
  return { ok: true, end: to, day: pick(1), d3: pick(3), week: pick(7), month: pick(30), at: Date.now() - 6 * 60e3, err: '' };
}

/* ---------- /api/m/accounts ---------- */
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const pctRank = (v, arr) => { if (v === null || v === undefined) return null; const a = arr.filter(x => x !== null && x !== undefined); if (a.length <= 1) return 0.5; return (a.filter(x => x < v).length + (a.filter(x => x === v).length - 1) / 2) / (a.length - 1); };
function statOf(L) {
  const V = L.map(x => x.views), E = L.map(x => x.eng), sv = V.reduce((s, x) => s + x, 0), ev = E.reduce((s, x) => s + x, 0);
  const best = L.slice().sort((p, q) => q.views - p.views || q.eng - p.eng)[0];
  return { n: L.length, views: L.length ? sv : null, avgV: L.length ? Math.round(mean(V)) : null, eng: ev, avgE: Math.round(mean(E) || 0), er: sv ? Math.round(ev / sv * 1000) / 10 : null, boosted: L.filter(x => x.boosted).length, best: best ? { title: best.title, ds: best.ds, views: best.views, eng: best.eng } : null };
}
/* 抖音矩阵号「发了几批」：一批最多跨 2 天，同一个号在这批里发过了就算下一批 */
function batchesOf(L, poolN) {
  const out = []; let cur = null;
  for (const x of L.slice().sort((p, q) => p.ds < q.ds ? -1 : p.ds > q.ds ? 1 : 0)) {
    if (!cur || x.ds > W.addDays(cur.from, 1) || cur.accs.has(x.acc)) { cur = { from: x.ds, to: x.ds, n: 0, accs: new Set(), eng: 0, views: 0 }; out.push(cur); }
    cur.to = x.ds; cur.n++; cur.accs.add(x.acc); cur.eng += x.eng; cur.views += x.views;
  }
  const need = Math.max(1, Math.ceil(poolN * 0.6));
  return out.map(b => ({ from: b.from, to: b.to, n: b.n, accN: b.accs.size, full: b.accs.size >= need, views: b.views, eng: b.eng, avgV: Math.round(b.views / b.n), avgE: Math.round(b.eng / b.n) }));
}
const monthEnd = m => W.addDays(W.addDays(m + '-01', 32).slice(0, 7) + '-01', -1);

/* 攻略平台写手安排（编的）：按这个月过了几天算进度，同一个月每次打开都一样 */
const WRITERS = ['写手小林', '写手阿珍', '写手小雨', '写手阿凯', '写手米粒', '写手小周'];
function glOf(m, to, partial) {
  const dim = +monthEnd(m).slice(8), passed = +to.slice(8), f = passed / dim, left = partial ? dim - passed : 0;
  const stores = W.STORES.map(s => {
    const target = W.int(6, 12, 'glt', s.id); /* 一家店一个月 6–12 篇，合计和小红书矩阵号一个月发的篇数对得上 */
    const made = Math.round(target * Math.min(1, f * (0.85 + W.seed('glm', s.id, m) * 0.35)));
    const ok = Math.round(made * (0.7 + W.seed('glo', s.id, m) * 0.2));
    const out = Math.round(ok * (0.75 + W.seed('glu', s.id, m) * 0.2));
    const pub = Math.round(out * (0.8 + W.seed('glp', s.id, m) * 0.18));
    return { name: `${s.city} ${s.short}`, city: s.city, target, made, ok, out, pub, wait: made - ok };
  });
  const w = { target: 0, made: 0, ok: 0, out: 0, pub: 0, wait: 0 };
  for (const s of stores) for (const k of Object.keys(w)) w[k] += s[k];
  w.need = Math.max(0, w.target - w.pub);
  /* 把总数分给几个写手 */
  const wt = WRITERS.map((n, i) => 0.6 + W.seed('gww', n) + (i < 3 ? 0.8 : 0)), ws = wt.reduce((a, b) => a + b, 0);
  const split = tot => { const a = wt.map(x => Math.floor(tot * x / ws)); let r = tot - a.reduce((s, x) => s + x, 0); for (let i = 0; r > 0; i = (i + 1) % a.length, r--) a[i]++; return a; };
  const sub = split(w.made), okA = split(w.ok), outA = split(w.out), pubA = split(w.pub);
  const writers = WRITERS.map((name, i) => {
    const s = sub[i], o = Math.min(okA[i], s), a = Math.min(outA[i], o), p = Math.min(pubA[i], a), rest = s - o, fix = Math.min(rest, Math.round(rest * W.seed('gwf', name, m) * 0.4));
    return { name, sub: s, ok: o, fix, todo: rest - fix, assigned: a, pub: p };
  }).sort((a, b) => b.sub - a.sub);
  const aiT = Math.round(w.target * 0.6), aiMade = Math.round(aiT * f * 0.9), aiOk = Math.round(aiMade * 0.7), aiOut = Math.round(aiOk * 0.6), aiPub = Math.round(aiOut * 0.85);
  const ai = { target: aiT, made: aiMade, ok: aiOk, out: aiOut, pub: aiPub, wait: aiMade - aiOk, need: Math.max(0, aiT - aiPub) };
  const pl = (k, r) => { const out = Math.round((w.out + aiOut) * r), outW = Math.round(w.out * r), pub = Math.round((w.pub + aiPub) * r); return { out, outW, pub, todo: out - pub }; };
  return { w, ai, plat: { xhs: pl('xhs', 1), dp: pl('dp', 0.45), ctrip: pl('ctrip', 0.3), wx: pl('wx', 0.5) }, writers, left, stores };
}

function accounts(q) {
  const y = W.yesterday(), ym = y.slice(0, 7);
  let m = String(q.month || ''); if (!/^\d{4}-\d{2}$/.test(m) || m > ym) m = ym;
  const pm = W.addDays(m + '-01', -1).slice(0, 7), mEnd = m === ym ? y : monthEnd(m);
  const days = Math.round((Date.parse(mEnd) - Date.parse(m + '-01')) / 864e5) + 1;
  const partial = m === ym;
  const months = []; for (let k = ym; months.length < 4; k = W.addDays(k + '-01', -1).slice(0, 7)) months.push(k);
  const ALL = items(W.addDays(m + '-01', -31) < pm + '-01' ? W.addDays(m + '-01', -31) : pm + '-01', mEnd);
  const out = {};
  for (const pl of PLAT_ORDER) {
    const P = ALL.filter(x => x.plat === pl), cur = P.filter(x => x.ds.slice(0, 7) === m), prev = P.filter(x => x.ds.slice(0, 7) === pm);
    const by = L => { const g = {}; for (const x of L) (g[x.acc] = g[x.acc] || []).push(x); return g; };
    const G = by(cur), GP = by(prev);
    const A = Object.keys(G).map(acc => {
      const s = statOf(G[acc]), p = GP[acc] ? statOf(GP[acc]) : null, byV = !!(p && p.avgV), base = !p ? null : byV ? s.avgV / p.avgV : (p.avgE ? s.avgE / p.avgE : null);
      return Object.assign({ acc, prev: p ? { n: p.n, avgV: p.avgV, avgE: p.avgE } : null, chg: base === null || !isFinite(base) ? null : Math.round((base - 1) * 100), chgBy: byV ? '曝光' : '互动', perWeek: Math.round(s.n / days * 7 * 10) / 10 }, s);
    });
    const aV = A.map(x => x.avgV), aE = A.map(x => x.avgE), aN = A.map(x => x.n), aC = A.map(x => x.chg), medN = A.length ? A.map(x => x.n).sort((p, q2) => p - q2)[Math.floor((A.length - 1) / 2)] : 0;
    for (const a of A) {
      const rv = pctRank(a.avgV, aV), re = pctRank(a.avgE, aE), rn = pctRank(a.n, aN), rc = a.chg === null ? 0.5 : pctRank(a.chg, aC);
      const qq = (rv + re) / 2;
      a.weight = Math.round(100 * (0.4 * rv + 0.4 * re + 0.2 * rn));
      a.potential = Math.round(100 * (0.7 * qq + 0.3 * rc)); a.q = Math.round(qq * 100);
      const tags = [], tip = [];
      if (a.n < 3) tags.push('样本少');
      if (a.weight >= 70) tags.push('主力');
      if (a.potential >= 65 && a.n <= medN) { tags.push('潜力大'); tip.push('单篇效果排前面但发得少，多发最划算'); }
      else if (a.potential >= 65) { tags.push('潜力大'); tip.push('单篇好、发得也勤，可以挑好的投流放大'); }
      if (a.chg !== null && a.prev && a.prev.n >= 2 && a.chg >= 30) { tags.push('在涨'); tip.push(`单篇${a.chgBy}比上月涨 ${a.chg}%`); }
      if (a.chg !== null && a.prev && a.prev.n >= 2 && a.chg <= -30) { tags.push('在掉'); tip.push(`单篇${a.chgBy}比上月掉 ${-a.chg}%，看看内容方向`); }
      if (rn >= 0.7 && qq < 0.35 && a.n >= 3) { tags.push('发得多效果弱'); tip.push('发得多但单篇偏弱，先改内容再加量'); }
      if (!a.prev) tags.push('上月没发');
      a.tags = tags; a.tip = tip.join('；');
    }
    A.sort((p, q2) => q2.weight - p.weight || q2.potential - p.potential);
    const prevCut = partial ? prev.filter(x => +x.ds.slice(8) <= days) : prev, S = statOf(cur), SP = statOf(prevCut);
    let batches = null;
    if (pl === '抖音矩阵号') {
      const poolN = new Set(P.filter(x => x.ds >= W.addDays(m + '-01', -31) && x.ds <= mEnd).map(x => x.acc)).size;
      const B = batchesOf(cur, poolN), BP = batchesOf(prevCut, poolN);
      batches = { poolN, need: Math.max(1, Math.ceil(poolN * 0.6)), list: B, n: B.length, full: B.filter(b => b.full).length, prevN: BP.length, prevFull: BP.filter(b => b.full).length };
    }
    out[pl] = {
      hasV: cur.length > 0, batches, accs: A,
      sum: { accN: A.length, n: S.n, views: S.views || 0, eng: S.eng, avgV: S.avgV || 0, avgE: S.avgE, er: S.er || 0 },
      prev: { accN: Object.keys(by(prevCut)).length, n: SP.n, views: SP.views || 0, eng: SP.eng, avgV: SP.avgV || 0, avgE: SP.avgE },
      top: A.filter(x => x.n >= 2).sort((p, q2) => q2.potential - p.potential).slice(0, 3).map(x => x.acc),
    };
  }
  return { ok: true, month: m, prevMonth: pm, partial, gl: glOf(m, mEnd, partial), from: m + '-01', to: mEnd, days, months, plats: out, at: Date.now() - 6 * 60e3, err: '' };
}

module.exports = { content, ranks, accounts };
