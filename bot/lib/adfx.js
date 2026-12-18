/* 投放效果（林总 2026-12-09）：「投了之后，门店的品牌曝光、门店访问、点击、团购有没有增加」。
 * 把现成的几份数据按天对到一起，给 AI 驾驶舱「投放」详情的第一个页签用（接口 /cockpit/api/adfx，只老板）：
 *   花的钱：推广通（私密表「推广通数据」）、抖音本地推 / 巨量营销（oe.js）、小红书聚光（jgdata.js）
 *   美团·点评这条线：经营宝核心指标 曝光人数 → 访问人数 → 购买人数（带「商圈同行店均」当参照），团购卖出（tuan.js 的美团 + 点评）
 *   抖音这条线：生意经搜索词榜单里品牌词的搜索曝光 → 门店页访问 → 点团购商品（dyl.js），团购卖出（抖音）
 *   小红书：聚光关键词工具里品牌词每天的搜索量（xhskw.js）
 *   最后的结果：全部门店营业额（opsreport.trend）
 * 只读现成文件，不往外发请求、不写任何东西。哪天哪份数据没有就给 null（页面上线会断开、并写明只有几天有数）。
 * 已闭店的店不算。
 */
'use strict';
const CLOSED = /陈家祠|百信|33小镇|创意产业园/;
const BRAND = /也是大排档|yes\s*大排档|大排档\s*yes/i;
const RULES = [[/华强北/, '深圳华强北燕南店'], [/江南西/, '广州江南西店'], [/玖洲/, '珠海玖洲道店'], [/水东/, '惠州水东街店'], [/HOP|前海/i, '深圳前海HOP店'], [/白石洲/, '深圳白石洲店'], [/千灯湖|西街|保利/, '佛山保利西街店'], [/花园城|蛇口/, '深圳蛇口招商花园城店']];
const canon = n => { n = String(n || '').replace(/\s+/g, ''); const r = RULES.find(([re]) => re.test(n)); return r ? r[1] : n; }; /* 推广通表、经营宝、生意经、团购几份数据里同一家店统一成一个名字 */
const addD = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const r2 = x => Math.round((+x || 0) * 100) / 100;
const SF = ['tgt', 'imp', 'clk', 'tviews', 'torders', 'mtView', 'mtVisit', 'mtBuy', 'mtN', 'pView', 'pVisit', 'pBuy', 'pN', 'dyPv', 'dyUv', 'dyClick', 'dyN', 'mtCnt', 'mtAmt', 'mtTN', 'dyCnt', 'dyAmt', 'dyTN']; /* 每家店的合计；mtN / pN / dyN / mtTN / dyTN = 这家店这份数据有几天有数 */

function adfx({ from, to, pf, pt, rows, oe, jgd, gj, dyl, tuan, xhskw, ops }) {
  const safe = (f, dflt) => { try { const v = f(); return v == null ? dflt : v; } catch (e) { return dflt; } };
  /* 推广通：按天、按店 */
  const TG = {}; let tgtLast = ''; const closed = { c: 0, p: 0 }, cn = new Set(), sd = { c: [new Set(), new Set()], p: [new Set(), new Set()] }, share = x => x[0].size ? r2(x[1].size / x[0].size) : 0; /* closed = 已闭店那几家在这两段里花过的推广通：不算进来，但页面上要写明另有多少（林总 12-17 补了两年历史，以前的月份它们还开着） */
  for (const r of rows || []) { if (!r || !r.ds || !r.store) continue; if (CLOSED.test(r.store)) { if (r.spend > 0) { if (r.ds >= from && r.ds <= to) { closed.c += r.spend; cn.add(r.store); } else if (r.ds >= pf && r.ds <= pt) closed.p += r.spend; } continue; } if (r.ds > tgtLast) tgtLast = r.ds; if ((r.ds < from || r.ds > to) && (r.ds < pf || r.ds > pt)) continue; (TG[r.ds] = TG[r.ds] || []).push(r); if (r.spend > 0) { const q = sd[r.ds >= from && r.ds <= to ? 'c' : 'p']; q[0].add(r.ds); if (r.a30 === false) q[1].add(r.ds); } } /* sd：团购单有多少天只能按「当天下单」算（平台 2025-02-28 以前没有 30 日归因），两段不一样就不比单数 */
  /* 本地推 / 巨量营销 / 聚光：各自的 summary 里有这一段每天的合计 */
  const oeOf = (a, b) => { const o = {}; const s = safe(() => oe && oe.summary(a, b, a, b), null); if (s && s.ok) { for (const x of s.daily || []) o[x.d] = s.first && x.d < s.first ? {} /* 本地推、巨量营销的数是从 first 那天才开始拉的：更早的是不知道，不是没花（12-16） */ : { oe: r2(x.cost), oeShow: x.show || 0, oeClick: x.click || 0, oeConv: x.conv || 0, ad: 0 }; if (s.ad && s.ad.ok) for (const x of s.ad.daily || []) if (!(s.first && x.d < s.first)) (o[x.d] = o[x.d] || { ad: 0 }).ad = r2(x.cost); } return { o, ok: !!(s && s.ok), last: (s && s.last) || '', lastCost: (s && s.lastCost) || '' }; };
  const jgOf = (a, b) => { const o = {}; const s = safe(() => jgd && jgd.summary(a, b, a, b), null); if (s && s.ok) for (const x of s.daily || []) if (!(s.first && x.d < s.first)) o[x.d] = { jg: r2(x.cost), jgShow: x.show || 0, jgClick: x.click || 0 }; return { o, ok: !!(s && s.ok), last: (s && s.last) || '' }; };
  /* 营业额：一天里报上来的店比平时少、管家那天的数又还没进来，就是还没收全（凌晨看昨天，常常只有一两家店交了日报：12-09 凌晨线上 12/08 只有 2 万多，画进图里像暴跌），这一天先不算 */
  const revL = (a, b) => { const n = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; return safe(() => ops && ops.trend ? ops.trend(Math.min(n, 120), b) : [], []).map(x => ({ d: x.date, v: Object.entries(x).filter(([k, y]) => k !== 'date' && y != null).map(([, y]) => y) })); };
  const RL = { C: revL(from, to), P: revL(pf, pt) }, revFull = Math.max(0, ...RL.C.concat(RL.P).map(x => x.v.length));
  const revOf = w => { const o = {}; for (const x of RL[w]) { if (!x.v.length) continue; if (x.v.length < revFull && !safe(() => gj && gj.day && gj.day(x.d), null)) continue; o[x.d] = x.v.reduce((t, y) => t + y, 0); } return o; };
  const S = { C: {}, P: {} }; const box = (w, k0) => { const k = canon(k0); return (S[w][k] = S[w][k] || Object.fromEntries(SF.map(f => [f, 0]))); };
  const cover = { C: {}, P: {} };
  function span(a, b, w) {
    const OE = oeOf(a, b), JG = jgOf(a, b), REV = revOf(w), out = []; const cv = cover[w] = { days: 0, tgt: 0, jyb: 0, dy: 0, dys: 0, xhs: 0, tuanMt: 0, tuanDy: 0, rev: 0, oe: OE.ok, jg: JG.ok };
    for (let d = a; d <= b; d = addD(d, 1)) { cv.days++;
      const o = { d, tgt: null, imp: null, clk: null, tviews: null, torders: null, oe: null, oeShow: null, oeClick: null, oeConv: null, ad: null, jg: null, jgShow: null, jgClick: null,
        mtView: null, mtVisit: null, mtBuy: null, pView: null, pVisit: null, pBuy: null, dyPv: null, dyUv: null, dyClick: null, dySearch: null, xhsSearch: null, mtCnt: null, mtAmt: null, dyCnt: null, dyAmt: null, rev: null };
      const T = TG[d]; if (T) { cv.tgt++; o.tgt = 0; o.imp = 0; o.clk = 0; o.tviews = 0; o.torders = 0; for (const r of T) { o.tgt += r.spend || 0; o.imp += r.imp || 0; o.clk += r.clk || 0; o.tviews += r.views || 0; o.torders += r.orders || 0; const s = box(w, r.store); s.tgt += r.spend || 0; s.imp += r.imp || 0; s.clk += r.clk || 0; s.tviews += r.views || 0; s.torders += r.orders || 0; } o.tgt = r2(o.tgt); }
      if (OE.o[d]) Object.assign(o, OE.o[d]); if (JG.o[d]) Object.assign(o, JG.o[d]);
      /* 美团经营宝：曝光人数 / 访问人数 / 购买人数（v = 我们的店，peer = 商圈同行店均） */
      const J = safe(() => gj && gj.jybDay ? gj.jybDay(d) : null, null); let jn = 0;
      for (const [k, x] of Object.entries((J && J.stores) || {})) { if (CLOSED.test(k)) continue; const c = x && x.core; if (!c || !c['访问人数'] || c['访问人数'].v == null) continue; const g = (n2, f) => (c[n2] && c[n2][f] != null ? +c[n2][f] || 0 : null);
        if (!jn) { o.mtView = 0; o.mtVisit = 0; o.mtBuy = 0; } jn++; o.mtView += g('曝光人数', 'v') || 0; o.mtVisit += g('访问人数', 'v') || 0; o.mtBuy += g('购买人数', 'v') || 0;
        const s = box(w, k); s.mtView += g('曝光人数', 'v') || 0; s.mtVisit += g('访问人数', 'v') || 0; s.mtBuy += g('购买人数', 'v') || 0; s.mtN++;
        if (g('访问人数', 'peer') != null) { o.pView = (o.pView || 0) + (g('曝光人数', 'peer') || 0); o.pVisit = (o.pVisit || 0) + (g('访问人数', 'peer') || 0); o.pBuy = (o.pBuy || 0) + (g('购买人数', 'peer') || 0);
          s.pView += g('曝光人数', 'peer') || 0; s.pVisit += g('访问人数', 'peer') || 0; s.pBuy += g('购买人数', 'peer') || 0; s.pN++; } }
      if (jn) cv.jyb++;
      /* 抖音来客·生意经：门店页访问、点团购商品 */
      const Y = safe(() => dyl && dyl.day ? dyl.day(d) : null, null); let yn = 0;
      for (const [k, x] of Object.entries((Y && Y.stores) || {})) { if (CLOSED.test(k) || !x) continue; if (!yn) { o.dyPv = 0; o.dyUv = 0; o.dyClick = 0; } yn++; o.dyPv += x.pv || 0; o.dyUv += x.uv || 0; o.dyClick += x.clickUv != null ? x.clickUv || 0 : x.click || 0; const s = box(w, k); s.dyPv += x.pv || 0; s.dyUv += x.uv || 0; s.dyClick += x.clickUv != null ? x.clickUv || 0 : x.click || 0; s.dyN++; }
      if (yn) cv.dy++;
      /* 品牌词搜索：抖音（生意经搜索词榜单）、小红书（聚光关键词工具） */
      const W = safe(() => dyl && dyl.searchDay ? dyl.searchDay(d) : null, null); if (W) { cv.dys++; o.dySearch = 0; for (const x of W.words || []) if (BRAND.test(x.q || '')) o.dySearch += x.pv || 0; }
      const X = safe(() => xhskw && xhskw.day ? xhskw.day(d) : null, null); if (X) { cv.xhs++; o.xhsSearch = 0; for (const [q, v] of Object.entries(X.words || {})) if (BRAND.test(q)) o.xhsSearch += +v || 0; }
      /* 团购卖出：美团 + 点评、抖音 */
      const A = safe(() => tuan && tuan.dayAll ? tuan.dayAll(d) : null, null);
      if (A && A.has) { if (A.has.mt) { cv.tuanMt++; o.mtCnt = 0; o.mtAmt = 0; } if (A.has.dy) { cv.tuanDy++; o.dyCnt = 0; o.dyAmt = 0; }
        for (const [k, x] of Object.entries(A.stores || {})) { if (CLOSED.test(k)) continue; const s = box(w, k);
          if (A.has.mt && (x.mt || x.dp)) { for (const it of [].concat(x.mt || [], x.dp || [])) { o.mtCnt += +it.payCnt || 0; o.mtAmt += +it.payAmt || 0; s.mtCnt += +it.payCnt || 0; s.mtAmt += +it.payAmt || 0; } s.mtTN++; } /* 这家店在美团那份里才算有数（有的店不在这个美团账号下面，只有抖音的） */
          if (A.has.dy && x.dy) { for (const it of x.dy) { o.dyCnt += +it.payCnt || 0; o.dyAmt += +it.payAmt || 0; s.dyCnt += +it.payCnt || 0; s.dyAmt += +it.payAmt || 0; } s.dyTN++; } }
        if (o.mtAmt != null) o.mtAmt = r2(o.mtAmt); if (o.dyAmt != null) o.dyAmt = r2(o.dyAmt); }
      if (REV[d] != null) { o.rev = Math.round(REV[d]); cv.rev++; }
      out.push(o); }
    return { out, OE, JG };
  }
  const C = span(from, to, 'C'), P = span(pf, pt, 'P');
  const names = Object.keys(Object.assign({}, S.C, S.P));
  const stores = names.map(k => { const c = S.C[k] || null, p = S.P[k] || null; for (const x of [c, p]) if (x) { x.tgt = r2(x.tgt); x.mtAmt = r2(x.mtAmt); x.dyAmt = r2(x.dyAmt); } return { store: k, c, p }; }).sort((a, b) => ((b.c && b.c.tgt) || 0) - ((a.c && a.c.tgt) || 0) || ((b.c && b.c.mtVisit) || 0) - ((a.c && a.c.mtVisit) || 0));
  return { ok: true, from, to, pf, pt, days: C.out.length, daily: C.out, pdaily: P.out, stores, closed: { c: r2(closed.c), p: r2(closed.p), n: cn.size }, same: { c: share(sd.c), p: share(sd.p) }, cover, last: { tgt: tgtLast, oe: C.OE.last, oeCost: C.OE.lastCost, jg: C.JG.last, dyl: safe(() => dyl.status().last, ''), dylErr: safe(() => dyl.status().err, '') } };
}

module.exports = { adfx, canon, RULES, BRAND, CLOSED };
