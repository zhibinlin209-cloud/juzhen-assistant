/* 投流 Agent · 抖音 / 小红书 两个看板（林总 12-18 晚：「抖音、小红书要分开，点开一家店，日、周、月看得清清楚楚，才能判断要不要投」）。
 * 只读现成的数，不加任何采集、不往外发请求、不写文件：
 *   抖音：抖音来客·生意经门店日报（dyl.day：门店页访问、点商品、成交、核销、新老客、退款、评价、收藏）、
 *         生意经搜索词榜单（dyl.searchDay，整个来客账户的前 100 个词，按店名/商圈词挑出这家店的）、抖音团购商品（dyl.prodDay）、
 *         本地推 / 巨量营销（oe.summary：账户名或项目名里带店名/商圈词的才算到这家店）、飞书 抖音矩阵号 / 素人号（区域定位、标题里认店）。
 *   小红书：飞书 小红书矩阵号-数据（笔记门店）、聚光关键词工具里的品牌词每天搜索量（xhskw.day，带店名/商圈的词算这家店）、
 *         聚光报表（jgd.summary：计划名里带店名/商圈词的才算这家店；关键词只有整个账户的）。
 * 规矩（和驾驶舱一样）：以后的日子没有数，一律截到昨天；涨跌按每天平均比；一段里有数的天不到八成不比（写明）；没有数写「没有数」，不写 0；
 * 缺分子、缺分母、分母是 0 的比例不算，写原因。不同目标的转化不放在一起比。这里只摆事实，不替人决定投不投。
 * 只给老板（web.js 里 /api/tl/* 那段挡住运营、营销部、投流账号）。 */
'use strict';
const { canon, RULES, BRAND, CLOSED } = require('./adfx');
const STORES = RULES.map(r => r[1]).filter((s, i, a) => a.indexOf(s) === i && !CLOSED.test(s));
const reOf = s => (RULES.find(r => r[1] === s) || [/$^/])[0];
const bj = (k = 0) => new Date(Date.now() + 8 * 3600e3 + k * 864e5).toISOString().slice(0, 10);
const addD = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const nDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;
const num = v => { if (v === null || v === undefined || v === '') return null; const s = String(v).replace(/[,\s，]/g, ''); const w = s.match(/^([\d.]+)[万wW]$/); const n = w ? +w[1] * 1e4 : Number(s); return isFinite(n) ? n : null; };
const maxOf = (f, cols) => { const v = cols.map(c => num(f[c])).filter(x => x !== null); return v.length ? Math.max(...v) : null; };
const safe = (f, d) => { try { const v = f(); return v == null ? d : v; } catch (e) { return d; } };
const WD = '日一二三四五六';

/* 时间段：日 = 近 30 天每天；周 = 近 12 个自然周（周一到周日）；月 = 近 12 个月。最后一段没过完就写到昨天为止 */
function periods(unit, Y) {
  const out = [];
  if (unit === 'week') { const dow = (new Date(Y + 'T00:00:00Z').getUTCDay() + 6) % 7; let s = addD(Y, -dow); for (let i = 0; i < 12; i++) { const e = addD(s, 6); out.unshift({ a: s, b: e > Y ? Y : e, full: e <= Y, n: 7, label: s.slice(5).replace('-', '/') + ' 那周' + (e > Y ? '（到周' + WD[new Date(Y + 'T00:00:00Z').getUTCDay()] + '）' : '') }); s = addD(s, -7); } }
  else if (unit === 'month') { let m = Y.slice(0, 7); for (let i = 0; i < 12; i++) { const a = m + '-01', nx = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 10), e = addD(nx, -1); out.unshift({ a, b: e > Y ? Y : e, full: e <= Y, n: nDays(a, e), label: +m.slice(5, 7) + ' 月' + (e > Y ? '（到 ' + +Y.slice(8) + ' 号）' : ''), y: m.slice(0, 4) }); m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 2, 1)).toISOString().slice(0, 7); } }
  else for (let i = 29; i >= 0; i--) { const d = addD(Y, -i); out.push({ a: d, b: d, full: true, n: 1, label: d.slice(5).replace('-', '/') + ' 周' + WD[new Date(d + 'T00:00:00Z').getUTCDay()] }); }
  return out;
}

/* 飞书三张内容表：10 分钟读一次（和营销部那边一样），只要发布日期、账号、门店、播放/小眼睛、互动、链接、投流状态 */
const TB = {
  xhs: { name: '小红书矩阵号-数据', views: ['小眼睛(自动)', '小眼睛'], like: ['点赞(自动)', '点赞(供AI读取)', '点赞数'], fav: ['收藏(自动)', '收藏(供AI读取)', '收藏数'], share: ['分享(自动)', '分享(供AI读取)', '分享数'], cmt: ['评论(自动)', '评论(供AI读取)', '评论数'], acc: ['账号昵称'], store: ['笔记门店'], link: '小红书链接' },
  dym: { name: '抖音-矩阵号-数据', views: ['播放(供AI读取)', '抖音播放(自动)', '播放量'], like: ['点赞(供AI读取)', '点赞量'], fav: ['收藏(供AI读取)', '收藏量'], share: ['分享(供AI读取)', '转发量'], cmt: ['评论(供AI读取)', '评论量'], acc: ['账号名称'], store: ['区域定位', '门店'], link: '抖音链接', kind: '矩阵号' },
  dys: { name: '抖音-素人号-数据', views: ['播放(供AI读取)', '播放数_数值', '播放量'], like: ['点赞(供AI读取)', '点赞量'], fav: ['收藏(供AI读取)', '收藏量'], share: ['分享(供AI读取)', '转发量'], cmt: ['评论(供AI读取)', '评论量'], acc: ['账号名称'], store: ['区域定位', '门店'], link: '抖音链接', kind: '素人号' },
};
const CC = {};
async function posts(rows, key) {
  const c = CC[key]; if (c && Date.now() - c.at < 10 * 60e3) return c;
  const T = TB[key]; let R, err = '';
  try { R = await rows(T.name, 130); } catch (e) { err = String(e.message || e).slice(0, 80); }
  const L = [];
  for (const f of (R && R.rows) || []) {
    if (typeof f['发布日期'] !== 'number') continue;
    const title = String(f['标题(供AI读取)'] || f['标题'] || '').replace(/\s+/g, ' ').slice(0, 60);
    const st0 = T.store.map(k => String(f[k] || '')).find(Boolean) || ''; let store = st0 ? canon(st0) : '';
    if (!STORES.includes(store)) { const hit = STORES.filter(s => reOf(s).test(title)); store = hit.length === 1 ? hit[0] : ''; }
    const views = maxOf(f, T.views); let like = maxOf(f, T.like), fav = maxOf(f, T.fav), share = maxOf(f, T.share), cmt = maxOf(f, T.cmt);
    let eng = (like || 0) + (fav || 0) + (share || 0) + (cmt || 0);
    if (key !== 'xhs' && views !== null && eng > views) { const one = cs => num(f[cs[0]]); like = one(T.like); fav = one(T.fav); share = one(T.share); cmt = one(T.cmt); eng = (like || 0) + (fav || 0) + (share || 0) + (cmt || 0); } /* 抖音图文网页版读错别人视频的数（12-09 那 6 行）：互动比播放还多就只认「供AI读取」那列 */
    L.push({ ds: new Date(f['发布日期'] + 8 * 3600e3).toISOString().slice(0, 10), store, kind: T.kind || '', acc: String(T.acc.map(k => f[k]).find(Boolean) || '').trim().slice(0, 24), title, views, like, fav, share, cmt, eng,
      url: (String(f[T.link] || '').match(/https?:\/\/[^\s"'<>，。；、）)]+/) || [''])[0], boosted: String(f['投流状态'] || '') === '已投流' });
  }
  const o = { at: Date.now(), L, err: R ? '' : err || '没读到' }; if (R) CC[key] = o; return o;
}

/* 一段里一个数：本段合计 + 有数的天数；天数不到八成算「不全」 */
const sumF = (days, f) => { let s = 0, n = 0; for (const x of days) if (x && x[f] != null) { s += x[f]; n++; } return n ? { v: s, n } : { v: null, n: 0 }; };

function dyDay(dyl, d, s) {
  const Y = safe(() => dyl.day(d), null); if (!Y) return null; let o = null;
  for (const [k, x] of Object.entries(Y.stores || {})) { if (canon(k) !== s || !x) continue; o = o || {}; for (const [f, v] of Object.entries(x)) if (typeof v === 'number' && f !== 'score' && f !== 'replyRate' && f !== 'allRate' && f !== 'allBad') o[f] = (o[f] || 0) + v; if (x.score) o.score = x.score; }
  return o || (Object.keys(Y.stores || {}).length ? { none: 1 } : null); /* 那天报表在、这家店没有行：当这天没数（不当 0） */
}
const DYF = ['pv', 'uv', 'click', 'clickUv', 'payCnt', 'payUser', 'payAmt', 'intCnt', 'intAmt', 'intUser', 'verCnt', 'verAmt', 'verUser', 'verNew', 'verOld', 'refCnt', 'refAmt', 'newRate', 'newGood', 'newBad', 'fav', 'checkin'];

/* 本地推 / 巨量营销：账户名、项目名里带这家店的店名或商圈词才算这家店。一段一段问 oe.summary（每段读一次文件） */
function oeSpend(oe, a, b, s) {
  const S = safe(() => oe && oe.summary(a, b, a, b), null); if (!S || !S.ok) return { ok: false };
  if (S.first && b < S.first) return { ok: false, before: true };
  const re = reOf(s), z = { cost: 0, show: 0, click: 0, conv: 0 }, add = (t, x) => { for (const k of Object.keys(z)) t[k] += +x[k] || 0; };
  const acc = (S.accts || []).filter(x => re.test(x.name || '')), tot = Object.assign({}, z); let how = '';
  if (acc.length) { for (const x of acc) add(tot, x.c || {}); how = '账户'; }
  else { const P = (S.proj || []).filter(x => re.test(x.name || '')); if (P.length) { for (const x of P) add(tot, x); how = '项目'; } }
  const all = Object.assign({}, z); add(all, S.C || {});
  return { ok: true, how, tot: how ? tot : null, all, partial: !!(S.first && a < S.first) };
}
function jgSpend(jgd, a, b, s) {
  const S = safe(() => jgd && jgd.summary(a, b, a, b), null); if (!S || !S.ok) return { ok: false };
  if (S.first && b < S.first) return { ok: false, before: true };
  const re = reOf(s), K = ['cost', 'show', 'click', 'inter', 'like', 'fav', 'cmt', 'share', 'fol'], z = () => Object.fromEntries(K.map(k => [k, 0])), add = (t, x) => { for (const k of K) t[k] += +x[k] || 0; };
  const P = (S.camp || []).filter(x => re.test(x.name || '')), tot = z(); for (const x of P) add(tot, x);
  return { ok: true, tot: P.length ? tot : null, plans: P.map(x => x.name), all: S.C, kw: S.kw || [] };
}

/* 同一个指标本期 vs 上一期：按每天平均比；任一段有数的天不到八成就不比 */
function cmp(c, p, nc, np) {
  if (c.v == null) return { v: null, why: '没有数' };
  const o = { v: c.v, avg: c.v / c.n, n: c.n, of: nc };
  if (c.n < nc * 0.8) { o.why = `这一段 ${nc} 天里只有 ${c.n} 天有数，先不比`; return o; }
  if (!p || p.v == null) { o.why = '上一段没有数'; return o; }
  if (p.n < np * 0.8) { o.why = `上一段 ${np} 天里只有 ${p.n} 天有数，先不比`; return o; }
  const pa = p.v / p.n; o.pavg = pa; o.chg = pa ? r1((o.avg - pa) / pa * 100) : null; if (!pa) o.why = '上一段是 0，算不了涨跌'; return o;
}
const ratio = (a, b, why) => (a == null || b == null) ? { v: null, why: why || '缺数' } : !b ? { v: null, why: '分母是 0' } : { v: r1(a / b * 100) };

async function board(q, src) {
  const plat = q.plat === 'xhs' ? 'xhs' : 'dy', unit = ['day', 'week', 'month'].includes(q.unit) ? q.unit : 'day', Y = bj(-1);
  if (!q.store) return overview(plat, src, Y);
  const s = canon(q.store); if (!STORES.includes(s)) return { ok: false, error: '门店不在名单里（已闭店的不看）' };
  return plat === 'dy' ? dyStore(s, unit, src, Y) : xhsStore(s, unit, src, Y);
}

/* 抖音 · 一家店 */
async function dyStore(s, unit, src, Y) {
  const P = periods(unit, Y), lo = P[0].a, re = reOf(s), D = {}, W = {};
  for (let d = lo; d <= Y; d = addD(d, 1)) { D[d] = src.dyl ? dyDay(src.dyl, d, s) : null; if (D[d] && D[d].none) D[d] = null;
    const sw = safe(() => src.dyl.searchDay(d), null); if (sw) { const o = { sPv: 0, sClick: 0, sPay: 0, bPv: 0, bClick: 0, bPay: 0, words: {} }; for (const x of sw.words || []) { const q0 = x.q || ''; if (BRAND.test(q0) || re.test(q0)) { o.bPv += x.pv || 0; o.bClick += x.click || 0; o.bPay += x.pay || 0; } if (re.test(q0)) { o.sPv += x.pv || 0; o.sClick += x.click || 0; o.sPay += x.pay || 0; } } W[d] = o; } }
  const C = await Promise.all(['dym', 'dys'].map(k => posts(src.rows, k))); const POST = [].concat(...C.map(c => c.L)).filter(x => x.store === s && x.ds >= lo && x.ds <= Y);
  const series = P.map(p => {
    const days = []; for (let d = p.a; d <= p.b; d = addD(d, 1)) days.push(d);
    const row = { label: p.label, a: p.a, b: p.b, n: days.length, full: p.full };
    for (const f of DYF) row[f] = sumF(days.map(d => D[d]), f);
    for (const f of ['sPv', 'sClick', 'sPay', 'bPv', 'bClick', 'bPay']) row[f] = sumF(days.map(d => W[d]), f);
    const sc = days.map(d => D[d] && D[d].score).filter(Boolean); row.score = sc.length ? sc[sc.length - 1] : null;
    const oe = oeSpend(src.oe, p.a, p.b, s); row.oe = oe;
    const ps = POST.filter(x => x.ds >= p.a && x.ds <= p.b); row.posts = { n: ps.length, views: ps.reduce((t, x) => t + (x.views || 0), 0), vn: ps.filter(x => x.views != null).length, eng: ps.reduce((t, x) => t + (x.eng || 0), 0), boosted: ps.filter(x => x.boosted).length };
    return row;
  });
  /* 卡片：最后一段 vs 前一段（日 = 近 7 天 vs 前 7 天） */
  const pick = (a, b) => { const days = []; for (let d = a; d <= b; d = addD(d, 1)) days.push(d); const r = { n: days.length }; for (const f of DYF) r[f] = sumF(days.map(d => D[d]), f); for (const f of ['sPv', 'sClick', 'sPay', 'bPv']) r[f] = sumF(days.map(d => W[d]), f); return r; };
  const cur = unit === 'day' ? Object.assign(pick(addD(Y, -6), Y), { label: '近 7 天', a: addD(Y, -6), b: Y }) : Object.assign(pick(P[P.length - 1].a, P[P.length - 1].b), { label: P[P.length - 1].label, a: P[P.length - 1].a, b: P[P.length - 1].b });
  const prv = unit === 'day' ? Object.assign(pick(addD(Y, -13), addD(Y, -7)), { label: '前 7 天' }) : Object.assign(pick(P[P.length - 2].a, P[P.length - 2].b), { label: P[P.length - 2].label });
  const K = f => cmp(cur[f], prv[f], cur.n, prv.n);
  const rate = (r, a, b) => ratio(r[a].v, r[b].v);
  const cards = {
    uv: K('uv'), pv: K('pv'), clickUv: K('clickUv'), payCnt: K('payCnt'), payAmt: K('payAmt'), verCnt: K('verCnt'), verAmt: K('verAmt'), verNew: K('verNew'), refCnt: K('refCnt'), newBad: K('newBad'), fav: K('fav'), sPv: K('sPv'), bPv: K('bPv'),
    ctr: { c: rate(cur, 'clickUv', 'uv'), p: rate(prv, 'clickUv', 'uv') }, cvr: { c: rate(cur, 'payUser', 'uv'), p: rate(prv, 'payUser', 'uv') },
    ver: { c: rate(cur, 'verCnt', 'payCnt'), p: rate(prv, 'verCnt', 'payCnt') }, newShare: { c: ratio(cur.verNew.v, cur.verNew.v == null ? null : (cur.verNew.v || 0) + (cur.verOld.v || 0)), p: ratio(prv.verNew.v, prv.verNew.v == null ? null : (prv.verNew.v || 0) + (prv.verOld.v || 0)) },
    refRate: { c: rate(cur, 'refCnt', 'intCnt'), p: rate(prv, 'refCnt', 'intCnt') }, aov: { c: cur.payCnt.v ? r1(cur.payAmt.v / cur.payCnt.v) : null, p: prv.payCnt.v ? r1(prv.payAmt.v / prv.payCnt.v) : null },
  };
  /* 和全部在营门店比（同一段）：承接好不好、核销和新客 */
  const allR = { uv: 0, clickUv: 0, payUser: 0, payCnt: 0, verCnt: 0, verNew: 0, verOld: 0 }; for (let d = cur.a; d <= cur.b; d = addD(d, 1)) { const Y0 = safe(() => src.dyl.day(d), null); for (const [k, x] of Object.entries((Y0 && Y0.stores) || {})) { if (CLOSED.test(k) || !x) continue; for (const f of Object.keys(allR)) allR[f] += +x[f] || 0; } }
  const peer = { ctr: ratio(allR.clickUv, allR.uv).v, cvr: ratio(allR.payUser, allR.uv).v, ver: ratio(allR.verCnt, allR.payCnt).v, newShare: ratio(allR.verNew, allR.verNew + allR.verOld).v };
  /* 这一段的套餐、搜索词、作品 */
  const prod = {}; for (let d = cur.a; d <= cur.b; d = addD(d, 1)) { const y = safe(() => src.dyl.prodDay(d), null); for (const [k, L] of Object.entries((y && y.stores) || {})) { if (canon(k) !== s) continue; for (const x of L || []) { const g = prod[x.prod || x.name || '没写名字'] = prod[x.prod || x.name || '没写名字'] || { name: x.prod || x.name || '没写名字', payCnt: 0, payAmt: 0, verCnt: 0, verAmt: 0, refCnt: 0 }; for (const f of ['payCnt', 'payAmt', 'verCnt', 'verAmt', 'refCnt']) g[f] += +x[f] || 0; } } }
  const words = {}; for (let d = cur.a; d <= cur.b; d = addD(d, 1)) { const sw = safe(() => src.dyl.searchDay(d), null); for (const x of (sw && sw.words) || []) { const q0 = x.q || ''; if (!re.test(q0) && !BRAND.test(q0)) continue; const g = words[q0] = words[q0] || { q: q0, store: re.test(q0), pv: 0, uv: 0, click: 0, pay: 0, days: 0 }; g.pv += x.pv || 0; g.uv += x.uv || 0; g.click += x.click || 0; g.pay += x.pay || 0; g.days++; } }
  const curPosts = POST.filter(x => x.ds >= addD(Y, -29)).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 12);
  const viewsAll = POST.map(x => x.views).filter(v => v != null).sort((a, b) => a - b), med = viewsAll.length ? viewsAll[Math.floor(viewsAll.length / 2)] : null;
  const oeCur = oeSpend(src.oe, cur.a, cur.b, s), oePrv = oeSpend(src.oe, addD(cur.a, -cur.n), addD(cur.a, -1), s);
  return { ok: true, plat: 'dy', store: s, unit, Y, series, cur: { label: cur.label, a: cur.a, b: cur.b, n: cur.n }, prv: { label: prv.label, n: prv.n }, cards, peer,
    prod: Object.values(prod).filter(x => x.payCnt || x.verCnt).sort((a, b) => b.payAmt - a.payAmt).slice(0, 15).map(x => Object.assign(x, { payAmt: r2(x.payAmt), verAmt: r2(x.verAmt) })),
    words: Object.values(words).sort((a, b) => b.pv - a.pv).slice(0, 20), posts: curPosts, n30: POST.filter(x => x.ds >= addD(Y, -29)).length, med, postErr: C.map(c => c.err).filter(Boolean).join('；'),
    oe: { cur: oeCur, prv: oePrv }, stores: STORES };
}

/* 小红书 · 一家店 */
async function xhsStore(s, unit, src, Y) {
  const P = periods(unit, Y), lo = P[0].a, re = reOf(s), X = {};
  for (let d = lo; d <= Y; d = addD(d, 1)) { const x = safe(() => src.xhskw && src.xhskw.day(d), null); if (!x) continue; const o = { sS: 0, sB: 0, w: {} }; for (const [q0, v] of Object.entries(x.words || {})) { if (re.test(q0)) { o.sS += +v || 0; o.w[q0] = +v || 0; } if (BRAND.test(q0)) o.sB += +v || 0; } X[d] = o; }
  const PC = await posts(src.rows, 'xhs'); const ALL = PC.L.filter(x => x.ds >= addD(Y, -129)), POST = ALL.filter(x => x.store === s);
  const nb = ALL.filter(x => !x.store).length;
  const series = P.map(p => {
    const days = []; for (let d = p.a; d <= p.b; d = addD(d, 1)) days.push(d);
    const ps = POST.filter(x => x.ds >= p.a && x.ds <= p.b), vn = ps.filter(x => x.views != null);
    const row = { label: p.label, a: p.a, b: p.b, n: days.length, full: p.full, old: p.a < addD(Y, -129),
      sS: sumF(days.map(d => X[d]), 'sS'), sB: sumF(days.map(d => X[d]), 'sB'),
      notes: { n: ps.length, vn: vn.length, views: vn.reduce((t, x) => t + x.views, 0), eng: ps.reduce((t, x) => t + (x.eng || 0), 0), engV: vn.reduce((t, x) => t + (x.eng || 0), 0), boosted: ps.filter(x => x.boosted).length } };
    row.jg = jgSpend(src.jgd, p.a, p.b, s);
    /* 搜阅比（这家店）：带店名/商圈的品牌词搜索 ÷ 这一段发的这家店笔记的小眼睛；搜索量有数的天不到八成、填了小眼睛的不到一半、早于 130 天、没有带店名的搜索词，都先不算 */
    const sy = row.sS.v, nv = row.notes;
    row.syb = row.old ? { v: null, why: '飞书只读最近 130 天的笔记' } : !nv.n ? { v: null, why: '这一段没登记这家店的笔记' } : nv.vn < nv.n / 2 ? { v: null, why: `${nv.n} 篇里只有 ${nv.vn} 篇填了小眼睛` } : sy == null || row.sS.n < row.n * 0.8 ? { v: null, why: '这家店的搜索词这一段有数的天不到八成' } : !nv.views ? { v: null, why: '小眼睛加起来是 0' } : { v: r2(sy / nv.views * 100), s: sy, r: nv.views };
    return row;
  });
  const cur = unit === 'day' ? { label: '近 7 天', a: addD(Y, -6), b: Y } : { label: P[P.length - 1].label, a: P[P.length - 1].a, b: P[P.length - 1].b };
  const prv = unit === 'day' ? { label: '前 7 天', a: addD(Y, -13), b: addD(Y, -7) } : { label: P[P.length - 2].label, a: P[P.length - 2].a, b: P[P.length - 2].b };
  cur.n = nDays(cur.a, cur.b); prv.n = nDays(prv.a, prv.b);
  const seg = r => { const days = []; for (let d = r.a; d <= r.b; d = addD(d, 1)) days.push(d); const ps = POST.filter(x => x.ds >= r.a && x.ds <= r.b), vn = ps.filter(x => x.views != null); return { sS: sumF(days.map(d => X[d]), 'sS'), sB: sumF(days.map(d => X[d]), 'sB'), n: ps.length, vn: vn.length, views: vn.reduce((t, x) => t + x.views, 0), eng: ps.reduce((t, x) => t + (x.eng || 0), 0), engV: vn.reduce((t, x) => t + (x.eng || 0), 0), boosted: ps.filter(x => x.boosted).length, jg: jgSpend(src.jgd, r.a, r.b, s) }; };
  const C = seg(cur), Pv = seg(prv);
  const words = {}; for (let d = cur.a; d <= cur.b; d = addD(d, 1)) for (const [q0, v] of Object.entries((X[d] || {}).w || {})) { const g = words[q0] = words[q0] || { q: q0, v: 0, days: 0 }; g.v += v; g.days++; }
  const top = POST.filter(x => x.ds >= addD(Y, -29)).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 12);
  const va = POST.map(x => x.views).filter(v => v != null).sort((a, b) => a - b), med = va.length ? va[Math.floor(va.length / 2)] : null;
  return { ok: true, plat: 'xhs', store: s, unit, Y, series, cur, prv, C, P: Pv,
    cards: { sS: cmp(C.sS, Pv.sS, cur.n, prv.n), sB: cmp(C.sB, Pv.sB, cur.n, prv.n), er: { c: ratio(C.engV, C.views), p: ratio(Pv.engV, Pv.views) } },
    words: Object.values(words).sort((a, b) => b.v - a.v), posts: top, med, noStore: nb, postErr: PC.err, stores: STORES };
}

/* 总览：每家店一行（日 = 近 7 天 vs 前 7 天），外加近 14 天每天一根小柱 */
async function overview(plat, src, Y) {
  const a = addD(Y, -6), pa = addD(Y, -13), pb = addD(Y, -7);
  if (plat === 'dy') {
    const PC = await Promise.all(['dym', 'dys'].map(k => posts(src.rows, k))); const AP = [].concat(...PC.map(c => c.L));
    const rows = STORES.map(s => {
      const spark = [], cur = {}, prv = {}; for (const f of ['uv', 'clickUv', 'payCnt', 'payAmt', 'verCnt', 'verNew', 'verOld']) { cur[f] = { v: null, n: 0 }; prv[f] = { v: null, n: 0 }; }
      for (let d = pa; d <= Y; d = addD(d, 1)) { const x = src.dyl ? dyDay(src.dyl, d, s) : null; const ok = x && !x.none; spark.push({ d, v: ok ? x.uv || 0 : null }); if (!ok) continue; const T = d >= a ? cur : prv; for (const f of Object.keys(T)) { T[f].v = (T[f].v || 0) + (x[f] || 0); T[f].n++; } }
      const oe = oeSpend(src.oe, a, Y, s), ps = AP.filter(x => x.store === s && x.ds >= addD(Y, -29));
      return { store: s, spark, uv: cmp(cur.uv, prv.uv, 7, 7), clickUv: cmp(cur.clickUv, prv.clickUv, 7, 7), payCnt: cmp(cur.payCnt, prv.payCnt, 7, 7), payAmt: cmp(cur.payAmt, prv.payAmt, 7, 7), verCnt: cmp(cur.verCnt, prv.verCnt, 7, 7),
        ctr: ratio(cur.clickUv.v, cur.uv.v), newShare: ratio(cur.verNew.v, cur.verNew.v == null ? null : (cur.verNew.v || 0) + (cur.verOld.v || 0)), oe: oe.ok && oe.tot ? oe.tot.cost : null, oeOk: oe.ok, posts30: ps.length, views30: ps.reduce((t, x) => t + (x.views || 0), 0) };
    });
    return { ok: true, plat, Y, a, pa, rows, postErr: PC.map(c => c.err).filter(Boolean).join('；') };
  }
  const PC = await posts(src.rows, 'xhs');
  const rows = STORES.map(s => { const re = reOf(s), spark = [], cur = { v: null, n: 0 }, prv = { v: null, n: 0 };
    for (let d = pa; d <= Y; d = addD(d, 1)) { const x = safe(() => src.xhskw && src.xhskw.day(d), null); if (!x) { spark.push({ d, v: null }); continue; } let v = 0; for (const [q0, n] of Object.entries(x.words || {})) if (re.test(q0)) v += +n || 0; spark.push({ d, v }); const T = d >= a ? cur : prv; T.v = (T.v || 0) + v; T.n++; }
    const ps = PC.L.filter(x => x.store === s && x.ds >= addD(Y, -29)), vn = ps.filter(x => x.views != null); const jg = jgSpend(src.jgd, a, Y, s);
    return { store: s, spark, sS: cmp(cur, prv, 7, 7), notes30: ps.length, vn30: vn.length, views30: vn.reduce((t, x) => t + x.views, 0), er30: ratio(vn.reduce((t, x) => t + (x.eng || 0), 0), vn.reduce((t, x) => t + x.views, 0)), boosted30: ps.filter(x => x.boosted).length, jg: jg.ok && jg.tot ? jg.tot.cost : null, jgOk: jg.ok };
  });
  return { ok: true, plat, Y, a, pa, rows, noStore: PC.L.filter(x => !x.store && x.ds >= addD(Y, -29)).length, postErr: PC.err };
}

module.exports = { board, periods, STORES, _posts: posts, _cc: CC };
