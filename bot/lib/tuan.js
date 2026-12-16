/* 团购 Agent（林总 2026-12-01）：美团、大众点评、抖音三个平台的团购，每天每店卖了多少、哪个套餐、什么价
 *  美团 / 点评：插件 extension/mtdealrun.js 在美团经营宝「经营参谋 → 商品列表」按 门店 × 平台 × 天 查 → /lib/tuan/need、/lib/tuan/ingest → data/tuan/mt/日期.json
 *  抖音：插件 dylrun.js 的 prod 报表（生意经·报表集市 交易 按日×门店×商品）→ dyl.js 存 data/dyl/prod/日期.json，这里只读
 *  节奏（安全第一、少量多次）：北京时间 8 点后；昨天没有就拉昨天；每次最多再补 6 天历史（一直补到 30 天），每次请求间隔 1–1.6 秒
 */
'use strict';
const fs = require('fs'); const path = require('path');
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, k) => ymd(Date.parse(d + 'T00:00:00+08:00') + k * 864e5);
const PL = { mt: '美团', dp: '点评', dy: '抖音' };

function createTuan({ dataDir, log, dyl, storeOf }) {
  const DIR = path.join(dataDir, 'tuan', 'mt'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const SF = path.join(dataDir, 'tuan', 'state.json'); let st = {}; try { st = JSON.parse(fs.readFileSync(SF, 'utf8')); } catch (e) { }
  const save = () => { try { fs.writeFileSync(SF, JSON.stringify(st)); } catch (e) { } };
  const file = d => path.join(DIR, d + '.json'); const has = d => fs.existsSync(file(d));
  function need(force) {
    const now = Date.now(), today = ymd(now), y = addDays(today, -1);
    if (!force && new Date(now + 8 * 3600e3).getUTCHours() < 8) return { ok: true, need: false, why: '北京时间 8 点以后再拉' };
    if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; }
    if (!force && st.tries >= 4) return { ok: true, need: false, why: '今天已经试了 4 次' };
    if (!force && st.failAt && now - st.failAt < 60 * 60e3) return { ok: true, need: false, why: '上次没拿到，1 小时后再试' };
    const days = []; if (!has(y) || force) days.push(y);
    for (let k = 2; k <= 30 && days.length < 7; k++) { const d = addDays(today, -k); if (!has(d)) days.push(d); }
    if (!days.length) return { ok: true, need: false, why: '近 30 天都有了' };
    return { ok: true, need: true, days };
  }
  function ingest(j) {
    const today = ymd(Date.now()); if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; } st.tries = (st.tries || 0) + 1;
    if (j.err || j.error) { st.failAt = Date.now(); st.err = String(j.err || j.error).slice(0, 200); save(); log('[团购] 美团经营宝没拉到：' + st.err); return { ok: false, login: /登录/.test(st.err) }; }
    let n = 0, skip = new Set();
    for (const [d, D] of Object.entries(j.days || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue; const stores = {};
      for (const [name, S] of Object.entries(D || {})) { const k = storeOf(name); if (!k) { skip.add(name); continue; } const o = stores[k] = stores[k] || { mt: [], dp: [] }; for (const p of ['mt', 'dp']) o[p] = o[p].concat(S[p] || []); }
      try { fs.writeFileSync(file(d), JSON.stringify({ day: d, at: Date.now(), stores })); n++; } catch (e) { }
    }
    if (Array.isArray(j.catalog) && j.catalog.length) st.catalog = j.catalog.slice(0, 200);
    st.failAt = 0; st.err = (j.errors || []).length ? `有 ${j.errors.length} 次查询没成功：${String(j.errors[0]).slice(0, 80)}` : ''; st.okAt = Date.now(); save();
    log(`[团购] 美团/点评入库 ${n} 天${skip.size ? `（没对上门店名的：${[...skip].join('、')}）` : ''}${st.err ? '；' + st.err : ''}`);
    return { ok: true, text: `美团/点评 ${n} 天` };
  }
  const mtDay = d => { try { return JSON.parse(fs.readFileSync(file(d), 'utf8')); } catch (e) { return null; } };
  // 某天各店各平台的团购明细：{ store: { mt:[商品], dp:[商品], dy:[商品] } }，商品统一字段 name/price/payCnt/payAmt/verCnt/verAmt/refCnt/refAmt
  function dayAll(d) {
    const out = {}; const m = mtDay(d);
    if (m) for (const [k, S] of Object.entries(m.stores || {})) { const o = out[k] = out[k] || {}; o.mt = S.mt || []; o.dp = S.dp || []; }
    const y = dyl && dyl.prodDay ? dyl.prodDay(d) : null;
    if (y) for (const [k, L] of Object.entries(y.stores || {})) { const o = out[k] = out[k] || {}; o.dy = (L || []).map(x => Object.assign({}, x, { price: x.payCnt ? Math.round(x.payAmt / x.payCnt * 10) / 10 : null })); }
    return { has: { mt: !!m, dy: !!y }, stores: out };
  }
  // 驾驶舱用：最后一天 + 近 7 天 vs 前 7 天；按平台、按门店、按套餐
  function summary() {
    const last = [...Array(4)].map((_, k) => addDays(ymd(Date.now()), -1 - k)).find(d => { const a = dayAll(d); return a.has.mt || a.has.dy; });
    if (!last) return { none: true, err: st.err || '' };
    const z = () => ({ payCnt: 0, payAmt: 0, verCnt: 0, verAmt: 0, refCnt: 0, refAmt: 0 });
    const NF = ['payCnt', 'payAmt', 'verCnt', 'verAmt', 'refCnt', 'refAmt']; const add = (a, x) => { for (const f of NF) a[f] += +x[f] || 0; };
    const agg = (from, to) => {
      const P = { mt: z(), dp: z(), dy: z() }, S = {}, G = {}, H = { mt: 0, dy: 0 };
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const A = dayAll(d); if (A.has.mt) H.mt++; if (A.has.dy) H.dy++;
        for (const [k, o] of Object.entries(A.stores)) for (const p of ['mt', 'dp', 'dy']) for (const x of o[p] || []) {
          add(P[p], x); const s = (S[k] = S[k] || { mt: z(), dp: z(), dy: z() }); add(s[p], x);
          const gk = p + '|' + String(x.name || '').trim(); const g = G[gk] = G[gk] || Object.assign({ plat: p, name: String(x.name || '').trim(), price: null }, z()); add(g, x); if (x.price) g.price = x.price;
        }
      }
      return { P, S, G, H };
    };
    const cur = agg(addDays(last, -6), last), prev = agg(addDays(last, -13), addDays(last, -7)), y = agg(last, last);
    const prods = Object.values(cur.G).filter(g => g.payCnt || g.verCnt).sort((a, b) => b.payAmt - a.payAmt).slice(0, 30).map(g => { const p = prev.G[g.plat + '|' + g.name]; return Object.assign(g, { payCntPrev: p ? p.payCnt : 0, avg: g.payCnt ? Math.round(g.payAmt / g.payCnt * 10) / 10 : null }); });
    const stores = Object.keys(Object.assign({}, cur.S, y.S)).map(k => ({ store: k, y: y.S[k] || null, w: cur.S[k], p: prev.S[k] || null })).sort((a, b) => ['mt', 'dp', 'dy'].reduce((t, p) => t + (b.w ? b.w[p].payAmt : 0) - (a.w ? a.w[p].payAmt : 0), 0));
    return { last, err: st.err || '', has: cur.H, prevHas: prev.H, y: y.P, w: cur.P, p: prev.P, stores, prods, catalog: st.catalog || [] };
  }
  // 任意时段（驾驶舱选 日/周/月/自定义，林总 12-02）：本期 + 上一期（同样天数），按平台、门店、套餐、每天
  function range(from, to, cmp) {
    const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d); if (!ok(from) || !ok(to) || from > to) throw new Error('日期不对');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; if (days > 120) throw new Error('最多选 120 天');
    const z = () => ({ payCnt: 0, payAmt: 0, verCnt: 0, verAmt: 0, refCnt: 0, refAmt: 0 }); const NF = Object.keys(z()); const add = (a, x) => { for (const f of NF) a[f] += +x[f] || 0; };
    const agg = (f, t, daily) => { const P = { mt: z(), dp: z(), dy: z() }, S = {}, G = {}, H = { mt: 0, dy: 0 }, D = [];
      for (let d = f; d <= t; d = addDays(d, 1)) { const A = dayAll(d); if (A.has.mt) H.mt++; if (A.has.dy) H.dy++; const dd = { d, mt: 0, dp: 0, dy: 0, has: A.has };
        for (const [k, o] of Object.entries(A.stores)) for (const p of ['mt', 'dp', 'dy']) for (const x of o[p] || []) { add(P[p], x); dd[p] += +x.payAmt || 0; const s2 = (S[k] = S[k] || { mt: z(), dp: z(), dy: z() }); add(s2[p], x); const gk = p + '|' + String(x.name || '').trim(); const g = G[gk] = G[gk] || Object.assign({ plat: p, name: String(x.name || '').trim(), price: null }, z()); add(g, x); if (x.price) g.price = x.price; }
        D.push(dd); }
      return { P, S, G, H, D }; };
    const pf = cmp ? cmp[0] : addDays(from, -days), pt = cmp ? cmp[1] : addDays(from, -1); const C = agg(from, to), Pv = agg(pf, pt); /* cmp：驾驶舱「和谁比」指定的对比时段（12-07） */
    const prods = Object.values(C.G).filter(g => g.payCnt || g.verCnt).sort((a, b) => b.payAmt - a.payAmt).slice(0, 40).map(g => Object.assign(g, { prev: (Pv.G[g.plat + '|' + g.name] || {}).payCnt || 0, avg: g.payCnt ? Math.round(g.payAmt / g.payCnt * 10) / 10 : null }));
    const stores = Object.keys(Object.assign({}, C.S, Pv.S)).map(k => ({ store: k, c: C.S[k] || { mt: z(), dp: z(), dy: z() }, p: Pv.S[k] || null })).sort((a, b) => ['mt', 'dp', 'dy'].reduce((t, q) => t + b.c[q].payAmt - a.c[q].payAmt, 0));
    return { from, to, days, pf, pt, P: C.P, PP: Pv.P, has: C.H, phas: Pv.H, stores, prods, daily: C.D, catalog: st.catalog || [], err: st.err || '' };
  }
  const status = () => ({ okAt: st.okAt || 0, err: st.err || '' });
  /* 存了数的月份（'2026-11' 这样），驾驶舱团购详情「选月份」用（林总 12-16）：看有哪几天的文件，美团点评一份、抖音一份，有一份就算 */
  function months() {
    const S = new Set(); for (const D of [DIR, path.join(dataDir, 'dyl', 'prod')]) { let L = []; try { L = fs.readdirSync(D); } catch (e) { } for (const f of L) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) S.add(f.slice(0, 7)); }
    return [...S];
  }
  return { need, ingest, dayAll, summary, range, months, status, PL };
}
module.exports = { createTuan };
