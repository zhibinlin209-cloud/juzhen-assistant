/* 营销部驾驶舱自己的接口：网址 /cockpit/api/m/<名字>（只有登录了营销部账号才到得了，只能 GET、只读）
 * 营销部电脑上的 Claude 只许改 bot/mkt/ 这个文件夹（这个文件和 index.html 页面），别的文件一律不动（营销部电脑先跑一次 scripts/mkt-mac-setup.sh，会把别的文件锁住）。
 * handle(name, u, d) 返回一个对象就会原样变成 JSON 给页面；返回 null = 没有这个接口。
 *   name：/api/m/ 后面那段，比如 /api/m/hello → 'hello'
 *   u：URL 对象，u.searchParams.get('from') 取参数
 *   d：能读的数据（只读，不要往里写）：
 *     d.tuan.range(from, to)               美团/点评/抖音团购
 *     d.zf.range(from, to, 店名)           桌访
 *     await d.facts()                      内容发布明细（_items）、推广通明细（_tgtRows）等
 *     await d.rows(表名, 天数)              营销部飞书内容表的原始行（只许 小红书矩阵号-数据 / 抖音-矩阵号-数据 / 抖音-素人号-数据）
 *   营业额（经营）林总 12-08 定不给营销部，这里也拿不到。
 * 出错会被外面接住，不会影响老板的驾驶舱。不要在这里发消息、写表、删文件、调外部网站。
 */
'use strict';

/* ---------- 播放榜（日榜/周榜/月榜），带互动量 = 点赞 + 收藏 + 分享 + 评论（洛琳 12-08） ---------- */
const TABLES = [
  { plat: '小红书', name: '小红书矩阵号-数据', acc: ['账号昵称'], views: ['小眼睛(自动)', '小眼睛'], like: ['点赞(自动)', '点赞(供AI读取)', '点赞数'], fav: ['收藏(自动)', '收藏(供AI读取)', '收藏数'], share: ['分享(自动)', '分享(供AI读取)', '分享数'], cmt: ['评论(自动)', '评论(供AI读取)', '评论数'] },
  { plat: '抖音矩阵号', name: '抖音-矩阵号-数据', acc: ['账号名称'], views: ['播放(供AI读取)', '抖音播放(自动)', '播放量'], like: ['点赞(供AI读取)', '点赞量'], fav: ['收藏(供AI读取)', '收藏量'], share: ['分享(供AI读取)', '转发量'], cmt: ['评论(供AI读取)', '评论量'] },
  { plat: '抖音素人号', name: '抖音-素人号-数据', acc: ['账号名称'], views: ['播放(供AI读取)', '播放数_数值', '播放量'], like: ['点赞(供AI读取)', '点赞量'], fav: ['收藏(供AI读取)', '收藏量'], share: ['分享(供AI读取)', '转发量'], cmt: ['评论(供AI读取)', '评论量'] },
];
const num = v => { if (v === null || v === undefined || v === '') return null; const s = String(v).replace(/[,\s，]/g, ''); const w = s.match(/^([\d.]+)[万wW]$/); const n = w ? +w[1] * 1e4 : Number(s); return isFinite(n) ? n : null; }; /* 「-」「未知」之类当没有 */
const maxOf = (f, cols) => { const v = cols.map(c => num(f[c])).filter(x => x !== null); return v.length ? Math.max(...v) : null; };
const bjDate = ms => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
const addDay = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const titleOf = t => { const s = String(t || ''); const m = s.match(/##\s*标题\s*\n+([^\n]+)/); return (m ? m[1] : s.replace(/^#+\s*/, '').split('\n')[0]).trim().slice(0, 60); };

let cache = { at: 0, items: null, err: '' }, loading = null;
async function contentItems(d) {
  if (cache.items && Date.now() - cache.at < 10 * 60e3) return cache;
  if (loading) return loading;
  loading = (async () => {
    const items = [], errs = [];
    for (const T of TABLES) {
      let R; try { R = await d.rows(T.name, 130); /* 130 天：月度总结能看近 4 个月 */ } catch (e) { errs.push(T.name + '：' + String(e.message || e).slice(0, 60)); continue; }
      for (const f of (R && R.rows) || []) {
        if (typeof f['发布日期'] !== 'number') continue;
        let like = maxOf(f, T.like), fav = maxOf(f, T.fav), share = maxOf(f, T.share), cmt = maxOf(f, T.cmt); const views = maxOf(f, T.views);
        let eng = (like || 0) + (fav || 0) + (share || 0) + (cmt || 0);
        /* 抖音的图文在网页版常常打不开（「你要观看的图文不存在」），插件以前会把页面下面自动播放的别人视频的点赞、评论、转发当成这一条的，写进 点赞量/评论量/转发量（林总那边 12-09 查到 6 行：一行 88 万赞、播放才 317，把素人号整月互动带成 24 万）。互动不会比播放还多：多了就只认每组第一列（供AI读取 那列）。小红书的小眼睛更新得慢，不套这条 */
        if (T.plat !== '小红书' && views !== null && eng > views) { const one = c => num(f[c[0]]); like = one(T.like); fav = one(T.fav); share = one(T.share); cmt = one(T.cmt); eng = (like || 0) + (fav || 0) + (share || 0) + (cmt || 0); }
        const it = { plat: T.plat, acc: String(T.acc.map(c => f[c]).find(Boolean) || '').trim(), title: titleOf(f['标题(供AI读取)'] || f['标题']), ds: bjDate(f['发布日期']), views, like, fav, share, cmt, eng, er: views ? Math.round(eng / views * 1000) / 10 : null, boosted: String(f['投流状态'] || '') === '已投流' };
        /* 链接、合作码（林总 12-18：投流驾驶舱 David 的「三天爆文帖」要能点开原帖、小红书带合作码）：藏着放（Object.assign 抄不走、也不进 JSON），所以营销部这边返回的东西一个字没变；只有 ranks 里外面说要（d.links，现在只有投流账号）才带出去 */
        Object.defineProperty(it, '_lk', { value: { url: (String(f['小红书链接'] || f['抖音链接'] || '').match(/https?:\/\/[^\s"'<>，。；、）)]+/) || [''])[0], code: String(f['合作码'] || '').trim() }, enumerable: false });
        items.push(it);
      }
    }
    cache = { at: Date.now(), items, err: errs.join('；') }; loading = null; return cache;
  })().catch(e => { loading = null; throw e; });
  return loading;
}

async function ranks(u, d) {
  const y = bjDate(Date.now() - 864e5); let to = String(u.searchParams.get('to') || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to > y) to = y;
  const C = await contentItems(d), lk = !!(d && d.links); /* lk：「三天爆文帖」那一份（d3）每条带上 url（原帖链接）、code（小红书合作码），没填的是空字符串；日榜、周榜、月榜不带（林总 12-18 只说了三天爆文帖） */
  const pick = (n, k) => { const a = addDay(to, -(n - 1)); const L = C.items.filter(x => x.ds >= a && x.ds <= to && (x.views !== null || x.eng > 0)); return TABLES.flatMap(T => { const P = L.filter(x => x.plat === T.plat), mv = Math.max(0, ...P.map(x => x.views || 0)), me = Math.max(0, ...P.map(x => x.eng)); /* 综合分 = 播放占这个榜最高的比例 × 50 + 互动占最高的比例 × 50；整张表没播放数（素人号）就只看互动 */ return P.map(x => Object.assign({}, x, { score: Math.round(mv ? (x.views || 0) / mv * 50 + (me ? x.eng / me * 50 : 0) : (me ? x.eng / me * 100 : 0)) }, k ? x._lk : null)).sort((p, q) => q.score - p.score || (q.views || 0) - (p.views || 0)).slice(0, 30); }); };
  return { ok: true, end: to, day: pick(1), d3: pick(3, lk), week: pick(7), month: pick(30), at: C.at, err: C.err };
}

/* ---------- 月度账号总结（洛琳 12-08）：每个平台每个号这个月 发了几篇 / 平均曝光 / 平均互动，算「账号权重」和「潜力」 ----------
 * 都是同一平台里的号互相比（排名百分位，0–100），不是平台官方的权重：
 *   权重 = 平均曝光 40% + 平均互动 40% + 发布篇数 20%（没有播放数的平台：平均互动 80% + 篇数 20%）
 *   潜力 = 平均曝光 35% + 平均互动 35% + 比上月的涨势 30%（上月没发的按中间算）；单篇好但发得少 → 多发最划算
 * 曝光、互动都是现在的累计数，月初发的比月底发的多跑了几天。 */
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const pctRank = (v, arr) => { if (v === null || v === undefined) return null; const a = arr.filter(x => x !== null && x !== undefined); if (a.length <= 1) return 0.5; return (a.filter(x => x < v).length + (a.filter(x => x === v).length - 1) / 2) / (a.length - 1); }; /* 同平台里排第几（0 = 最低，1 = 最高，并列取中间） */
function statOf(L) {
  const V = L.map(x => x.views).filter(x => x !== null), E = L.map(x => x.eng), sv = V.reduce((s, x) => s + x, 0);
  const ev = L.filter(x => x.views !== null).reduce((s, x) => s + x.eng, 0);
  const best = L.slice().sort((p, q) => (q.views || 0) - (p.views || 0) || q.eng - p.eng)[0];
  return { n: L.length, views: V.length ? sv : null, avgV: V.length ? Math.round(mean(V)) : null, eng: E.reduce((s, x) => s + x, 0), avgE: Math.round(mean(E) || 0), er: sv ? Math.round(ev / sv * 1000) / 10 : null, boosted: L.filter(x => x.boosted).length, best: best ? { title: best.title, ds: best.ds, views: best.views, eng: best.eng } : null };
}
/* 抖音矩阵号「发了几批」（洛琳 12-08）：一批 = 所有矩阵号在一两天内各发一条（24 个号左右就是 24 条左右）。
 * 按发布日期从早到晚走：一批最多跨 2 天；同一个号在这批里已经发过了，就算下一批开始。
 * 一批里的号 ≥ 号总数的 60% 算「完整一批」，不够的算「零散」。号总数 = 近两个月发过内容的矩阵号。 */
function batchesOf(L, poolN) {
  const out = []; let cur = null;
  for (const x of L.slice().sort((p, q) => p.ds < q.ds ? -1 : p.ds > q.ds ? 1 : 0)) {
    const acc = x.acc || '没写账号';
    if (!cur || x.ds > addDay(cur.from, 1) || cur.accs.has(acc)) { cur = { from: x.ds, to: x.ds, n: 0, accs: new Set(), eng: 0, views: 0, hasV: false }; out.push(cur); }
    cur.to = x.ds; cur.n++; cur.accs.add(acc); cur.eng += x.eng; if (x.views !== null) { cur.views += x.views; cur.hasV = true; }
  }
  const need = Math.max(1, Math.ceil(poolN * 0.6));
  return out.map(b => ({ from: b.from, to: b.to, n: b.n, accN: b.accs.size, full: b.accs.size >= need, views: b.hasV ? b.views : null, eng: b.eng, avgV: b.hasV ? Math.round(b.views / b.n) : null, avgE: Math.round(b.eng / b.n) }));
}
async function accounts(u, d) {
  const y = bjDate(Date.now() - 864e5); let m = String(u.searchParams.get('month') || ''); if (!/^\d{4}-\d{2}$/.test(m) || m > y.slice(0, 7)) m = y.slice(0, 7);
  const pm = addDay(m + '-01', -1).slice(0, 7), mEnd = m === y.slice(0, 7) ? y : addDay(addDay(m + '-01', 32).slice(0, 7) + '-01', -1);
  const days = Math.round((Date.parse(mEnd) - Date.parse(m + '-01')) / 864e5) + 1;
  const C = await contentItems(d), months = [...new Set(C.items.map(x => x.ds.slice(0, 7)))].filter(x => x <= y.slice(0, 7)).sort().reverse().slice(0, 4);
  const out = {};
  for (const T of TABLES) {
    const P = C.items.filter(x => x.plat === T.plat), cur = P.filter(x => x.ds.slice(0, 7) === m && x.ds <= mEnd), prev = P.filter(x => x.ds.slice(0, 7) === pm);
    const by = (L) => { const g = {}; for (const x of L) (g[x.acc || '没写账号'] = g[x.acc || '没写账号'] || []).push(x); return g; };
    const G = by(cur), GP = by(prev), hasV = cur.some(x => x.views !== null);
    const A = Object.keys(G).map(acc => { const s = statOf(G[acc]), p = GP[acc] ? statOf(GP[acc]) : null; const byV = !!(p && s.avgV !== null && p.avgV), base = !p ? null : byV ? s.avgV / p.avgV : (p.avgE ? s.avgE / p.avgE : null); /* 两个月都有曝光才比曝光，不然比互动 */ return Object.assign({ acc, prev: p ? { n: p.n, avgV: p.avgV, avgE: p.avgE } : null, chg: base === null || !isFinite(base) ? null : Math.round((base - 1) * 100), chgBy: byV ? '曝光' : '互动', perWeek: Math.round(s.n / days * 7 * 10) / 10 }, s); });
    const aV = A.map(x => x.avgV), aE = A.map(x => x.avgE), aN = A.map(x => x.n), aC = A.map(x => x.chg), medN = A.length ? A.map(x => x.n).sort((p, q) => p - q)[Math.floor((A.length - 1) / 2)] : 0;
    for (const a of A) {
      const rv = pctRank(a.avgV, aV), re = pctRank(a.avgE, aE), rn = pctRank(a.n, aN), rc = a.chg === null ? 0.5 : pctRank(a.chg, aC);
      const q = hasV && rv !== null ? (rv + re) / 2 : re; /* 单篇表现 */
      a.weight = Math.round(100 * (hasV && rv !== null ? 0.4 * rv + 0.4 * re + 0.2 * rn : 0.8 * re + 0.2 * rn));
      a.potential = Math.round(100 * (0.7 * q + 0.3 * rc)); a.q = Math.round(q * 100);
      const tags = [], tip = [];
      if (a.n < 3) tags.push('样本少');
      if (a.weight >= 70) tags.push('主力');
      if (a.potential >= 65 && a.n <= medN) { tags.push('潜力大'); tip.push('单篇效果排前面但发得少，多发最划算'); }
      else if (a.potential >= 65) { tags.push('潜力大'); tip.push('单篇好、发得也勤，可以挑好的投流放大'); }
      if (a.chg !== null && a.prev && a.prev.n >= 2 && a.chg >= 30) { tags.push('在涨'); tip.push(`单篇${a.chgBy}比上月涨 ${a.chg}%`); }
      if (a.chg !== null && a.prev && a.prev.n >= 2 && a.chg <= -30) { tags.push('在掉'); tip.push(`单篇${a.chgBy}比上月掉 ${-a.chg}%，看看内容方向`); }
      if (rn >= 0.7 && q < 0.35 && a.n >= 3) { tags.push('发得多效果弱'); tip.push('发得多但单篇偏弱，先改内容再加量'); }
      if (!a.prev) tags.push('上月没发');
      a.tags = tags; a.tip = tip.join('；');
    }
    A.sort((p, q) => q.weight - p.weight || q.potential - p.potential);
    const partial = m === y.slice(0, 7), S = statOf(cur), SP = statOf(partial ? prev.filter(x => +x.ds.slice(8) <= days) : prev);
    let batches = null; if (T.plat === '抖音矩阵号') { const poolN = new Set(P.filter(x => x.ds >= addDay(m + '-01', -31) && x.ds <= mEnd).map(x => x.acc || '没写账号')).size; const B = batchesOf(cur, poolN), BP = batchesOf(partial ? prev.filter(x => +x.ds.slice(8) <= days) : prev, poolN); batches = { poolN, need: Math.max(1, Math.ceil(poolN * 0.6)), list: B, n: B.length, full: B.filter(b => b.full).length, prevN: BP.length, prevFull: BP.filter(b => b.full).length }; }
    out[T.plat] = { hasV, batches, accs: A, sum: { accN: A.length, n: S.n, views: S.views, eng: S.eng, avgV: S.avgV, avgE: S.avgE, er: S.er }, prev: { accN: Object.keys(by(partial ? prev.filter(x => +x.ds.slice(8) <= days) : prev)).length, n: SP.n, views: SP.views, eng: SP.eng, avgV: SP.avgV, avgE: SP.avgE }, top: A.filter(x => x.n >= 2).sort((p, q) => q.potential - p.potential).slice(0, 3).map(x => x.acc) };
  }
  let gl = null; try { const sum = P => { const o = { target: 0, made: 0, ok: 0, out: 0, pub: 0, wait: 0 }; for (const c of (P && P.cities) || []) for (const k of Object.keys(o)) o[k] += +c[k] || 0; o.need = Math.max(0, o.target - o.pub); return o; }; const G = d.gl ? d.gl(m) : null; if (G) gl = { w: sum(G.w), ai: sum(G.ai), plat: G.plat || null, writers: G.writers || null, left: G.w ? G.w.left : 0, stores: ((G.w && G.w.cities) || []).flatMap(c => c.stores || []).filter(s => s.target || s.made || s.pub).map(s => ({ name: s.name, city: s.city, target: s.target, made: s.made, ok: s.ok, out: s.out, pub: s.pub, wait: s.wait })) }; } catch (e) { gl = { err: String(e.message || e).slice(0, 80) }; }
  return { ok: true, month: m, prevMonth: pm, partial: m === y.slice(0, 7), gl, from: m + '-01', to: mEnd, days, months, plats: out, at: C.at, err: C.err };
}

/* 抖音门店页访问（洛琳 12-08，放在投放页「抖音本地推」）：来自抖音来客·生意经每天的门店日报（bot/lib/dyl.js）。
 * 只给 访问次数/人数、商品点击、收藏、打卡，不给任何金额（营收不给营销部）。days=7|30，截到生意经最新一天，和前一段同样天数比 */
/* 也是大排档在抖音的搜索量：生意经「搜索词榜单」里带「也是大排档 / yes大排档」的词（每天前 100 个词里有的才有数）。
 * pv = 搜这个词时我们被看到的次数，uv = 人数，click = 点进来的人数，pay = 搜完下单的人数（不给金额） */
const BRAND = /也是大排档|yes\s*大排档/i;
function brandSearch(d, from, to, pf, pt) {
  if (!d.dyl || !d.dyl.searchDay) return null;
  const F = ['pv', 'uv', 'click', 'pay'], z = () => ({ pv: 0, uv: 0, click: 0, pay: 0 });
  const run = (a, b) => { const t = z(), W = {}, daily = []; let n = 0; for (let x = a; x <= b; x = d.dyl.addDays(x, 1)) { const S = d.dyl.searchDay(x); if (!S) continue; n++; const dt = z(); for (const w of S.words || []) { if (!BRAND.test(w.q)) continue; const o = W[w.q] = W[w.q] || Object.assign({ q: w.q, days: 0 }, z()); o.days++; for (const f of F) { o[f] += w[f] || 0; t[f] += w[f] || 0; dt[f] += w[f] || 0; } } daily.push(Object.assign({ d: x }, dt)); } return { n, t, W, daily }; };
  const A = run(from, to), B = run(pf, pt); if (!A.n) return { none: true };
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const words = Object.values(A.W).sort((a, b) => b.pv - a.pv).map(o => Object.assign(o, { p: B.W[o.q] ? B.W[o.q].pv : 0 }));
  return { n: A.n, C: A.t, P: B.n >= Math.ceil(days * 0.7) ? B.t : null, daily: A.daily, words };
}
function dyvisit(u, d) {
  if (!d.dyl) return { ok: false, error: '抖音来客数据没接上' };
  const st = d.dyl.status(); if (!st.last) return { ok: true, none: true, err: st.err || '' };
  const days = Math.min(90, Math.max(1, +u.searchParams.get('days') || 7)), to = st.last, from = d.dyl.addDays(to, -(days - 1)), pt = d.dyl.addDays(from, -1), pf = d.dyl.addDays(pt, -(days - 1));
  const FL = ['pv', 'uv', 'click', 'clickUv', 'fav', 'checkin'];
  const pick = o => Object.fromEntries(FL.map(f => [f, (o && o[f]) || 0]));
  const tot = R => { const t = pick(null); for (const o of Object.values(R.stores)) for (const f of FL) t[f] += o[f] || 0; return t; };
  const A = d.dyl.range(from, to), B = d.dyl.range(pf, pt);
  const daily = []; for (let x = from; x <= to; x = d.dyl.addDays(x, 1)) { const r = d.dyl.range(x, x); if (r.n) daily.push(Object.assign({ d: x }, tot(r))); }
  const stores = Object.keys(A.stores).map(k => ({ store: k, c: pick(A.stores[k]), p: B.n ? pick(B.stores[k]) : null })).sort((a, b) => b.c.pv - a.c.pv);
  return { ok: true, from, to, pf, pt, days, n: A.n, pn: B.n, C: tot(A), P: B.n >= Math.ceil(days * 0.7) ? tot(B) : null, daily, stores, search: brandSearch(d, from, to, pf, pt) };
}

/* 小红书品牌词搜索量（洛琳 12-08，投放页「小红书聚光」）：聚光关键词工具每个品牌词每天的搜索量（bot/lib/xhskw.js）。
 * unit=day 近 30 天每天 / week 近 12 周（截到最新一天的 7 天一段）/ month 近 12 个自然月（本月到最新一天，和上月同样天数比）；
 * 排行 = 最新一段里各词的搜索量，和前一段比 */
function xhskw(u, d) {
  const X = d.xhskw; if (!X) return { ok: false, error: '小红书品牌词数据没接上' };
  const st = X.status(); if (!st.last) return { ok: true, none: true, err: st.err };
  const unit = ['day', 'week', 'month'].includes(u.searchParams.get('unit')) ? u.searchParams.get('unit') : 'day', last = st.last, A = X.addDays;
  const sum = (a, b) => { const W = {}; let t = 0, n = 0; for (let x = a; x <= b; x = A(x, 1)) { const D = X.day(x); if (!D) continue; n++; for (const [q, v] of Object.entries(D.words || {})) { W[q] = (W[q] || 0) + v; t += v; } } return { t, W, n }; };
  const md = x => x.slice(5).replace('-', '/');
  const P = [];
  if (unit === 'day') for (let i = 29; i >= 0; i--) { const x = A(last, -i); P.push({ from: x, to: x, label: md(x) }); }
  else if (unit === 'week') for (let i = 11; i >= 0; i--) { const b = A(last, -7 * i), a = A(b, -6); P.push({ from: a, to: b, label: md(a) + '–' + md(b) }); }
  else { const [y0, m0] = last.split('-').map(Number); for (let i = 11; i >= 0; i--) { let y = y0, m = m0 - i; while (m < 1) { m += 12; y--; } const a = `${y}-${String(m).padStart(2, '0')}-01`, end = A(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1); P.push({ from: a, to: end < last ? end : last, label: `${y !== y0 ? y + '年' : ''}${m}月${end > last ? '（到 ' + +last.slice(8) + ' 日）' : ''}` }); } }
  const per = P.map(p => { const s = sum(p.from, p.to); return { from: p.from, to: p.to, label: p.label, v: s.t, n: s.n }; }).filter(p => p.n);
  const cur = P[P.length - 1]; let pf, pt;
  if (unit === 'month') { const ds = +cur.to.slice(8); const pm = A(cur.from, -1).slice(0, 8); pf = pm + '01'; pt = A(pm + '01', ds - 1); if (pt.slice(0, 7) !== pm.slice(0, 7)) pt = A(cur.from, -1); }
  else { const len = Math.round((Date.parse(cur.to) - Date.parse(cur.from)) / 864e5) + 1; pt = A(cur.from, -1); pf = A(pt, -(len - 1)); }
  const C = sum(cur.from, cur.to), Pv = sum(pf, pt);
  const words = Object.keys(Object.assign({}, C.W, st.month)).map(q => ({ q, v: C.W[q] || 0, p: Pv.n ? (Pv.W[q] || 0) : null, month: st.month[q] ?? null })).sort((a, b) => b.v - a.v || (b.month || 0) - (a.month || 0));
  return { ok: true, unit, last, cur: { from: cur.from, to: cur.to, label: cur.label, v: C.t }, prev: Pv.n ? { from: pf, to: pt, v: Pv.t } : null, periods: per, words, monthAt: st.monthAt, err: st.err };
}

/* 团购·单店页（洛琳 12-08：团购页要有总览 + 每家店一页）：和总览同样的字段，只算这一家店；
 * 另返回 storeList（这段时间和对比期有团购的店，按卖出金额排）给页面做门店切换 */
function tuanStore(u, d) {
  const T = d.tuan; if (!T || !T.dayAll) return { ok: false, error: '团购数据没接上' };
  const ok = x => /^\d{4}-\d{2}-\d{2}$/.test(x), from = String(u.searchParams.get('from') || ''), to = String(u.searchParams.get('to') || ''), store = String(u.searchParams.get('store') || '');
  if (!ok(from) || !ok(to) || from > to) return { ok: false, error: '日期不对' };
  const add1 = (x, k) => new Date(Date.parse(x + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; if (days > 120) return { ok: false, error: '最多选 120 天' };
  let pf = add1(from, -days), pt = add1(from, -1); const cf = String(u.searchParams.get('cf') || ''), ct = String(u.searchParams.get('ct') || '');
  if (cf || ct) { if (!ok(cf) || !ok(ct) || cf > ct) return { ok: false, error: '对比日期不对' }; pf = cf; pt = ct; }
  const PL = ['mt', 'dp', 'dy'], z = () => ({ payCnt: 0, payAmt: 0, verCnt: 0, verAmt: 0, refCnt: 0, refAmt: 0 }), NF = Object.keys(z()), ad = (a, x) => { for (const f of NF) a[f] += +x[f] || 0; };
  const agg = (f, t) => { const P = { mt: z(), dp: z(), dy: z() }, G = {}, H = { mt: 0, dy: 0 }, D = [], ALL = {};
    for (let x = f; x <= t; x = add1(x, 1)) { const Y = T.dayAll(x); if (Y.has.mt) H.mt++; if (Y.has.dy) H.dy++; const dd = { d: x, mt: 0, dp: 0, dy: 0 };
      for (const [k, o] of Object.entries(Y.stores)) for (const p of PL) for (const it of o[p] || []) { ALL[k] = (ALL[k] || 0) + (+it.payAmt || 0); if (k !== store) continue; ad(P[p], it); dd[p] += +it.payAmt || 0; const gk = p + '|' + String(it.name || '').trim(); const g = G[gk] = G[gk] || Object.assign({ plat: p, name: String(it.name || '').trim(), price: null }, z()); ad(g, it); if (it.price) g.price = it.price; }
      D.push(dd); }
    return { P, G, H, D, ALL }; };
  const C = agg(from, to), Pv = agg(pf, pt);
  const prods = Object.values(C.G).filter(g => g.payCnt || g.verCnt || g.refCnt).sort((a, b) => b.payAmt - a.payAmt).map(g => Object.assign(g, { prev: (Pv.G[g.plat + '|' + g.name] || {}).payCnt || 0, avg: g.payCnt ? Math.round(g.payAmt / g.payCnt * 10) / 10 : null }));
  const storeList = Object.keys(Object.assign({}, C.ALL, Pv.ALL)).sort((a, b) => (C.ALL[b] || 0) - (C.ALL[a] || 0));
  /* 门店页访问（洛琳 12-08）：抖音 = 生意经门店日报（访问次数/人数、点团购商品）；美团/点评 = 经营宝核心指标（曝光/访问/购买人数，只取这三个） */
  const dyP = (f, t) => { if (!d.dyl) return null; const r = d.dyl.range(f, t), o = r.stores[store]; return o ? { pv: o.pv || 0, uv: o.uv || 0, click: o.click || 0, n: o.days || 0 } : (r.n ? { pv: 0, uv: 0, click: 0, n: 0 } : null); };
  const mtP = (f, t) => { if (!d.jybDay) return null; const o = { view: 0, visit: 0, buy: 0, n: 0 }; for (let x = f; x <= t; x = add1(x, 1)) { const j = d.jybDay(x), c = j && j.stores && j.stores[store] && j.stores[store].core; if (!c) continue; o.n++; o.view += (c['曝光人数'] || {}).v || 0; o.visit += (c['访问人数'] || {}).v || 0; o.buy += (c['购买人数'] || {}).v || 0; } return o.n ? o : null; };
  const poi = { dy: dyP(from, to), dyp: dyP(pf, pt), mt: mtP(from, to), mtp: mtP(pf, pt) };
  return { ok: true, store, from, to, days, pf, pt, P: C.P, PP: Pv.P, has: C.H, phas: Pv.H, stores: [], prods, daily: C.D, storeList, poi };
}

async function handle(name, u, d) {
  if (name === 'hello') return { ok: true, msg: '营销部接口正常' };
  if (name === 'ranks') return ranks(u, d);
  if (name === 'accounts') return accounts(u, d);
  if (name === 'dyvisit') return dyvisit(u, d);
  if (name === 'xhskw') return xhskw(u, d);
  if (name === 'tuan') return tuanStore(u, d);
  return null;
}

module.exports = { handle };
