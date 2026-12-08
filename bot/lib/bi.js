/*
 * 禧聚 BI 数据中台（bi.yesyueji.com，美团管家开放平台数据，每天凌晨 4 点自己同步）——试运行：先和插件拉的美团管家数据对照（林总 2026-12-08 定「先接两家对照」）
 * 只用「只读账号」：林总在经营日报群发「BI密钥 应用Key 只读Token」→ 只存服务器 data/bi-app.json（600）。钥匙不进仓库、不打日志。
 * 每天 5 点后拉最近 3 天的 门店营业（总营收/堂食/外卖/团购）+ 菜品销售，存 data/bi/日期.json；来源是 seed 的（系统自带示例数据）不要、已闭店不要、全是 0 的不要。
 * compare(from,to)：同一天同一家店，BI 营业额 vs 管家实收，给驾驶舱「经营」详情看（只老板）。
 * 12-08 晚（林总「先开 1、2」）：加「直连美团」——经 BI 的代调接口 fn_mt_proxy（要 extsync_ 同步凭证，林总在群里和只读 Token 一起发）直接读美团管家开放平台。
 *   代码里写死只许调 MT_OK 里这 4 个查询接口，别的路径一律不发（这把凭证本身能调改数据的接口）。授权只到门店级，总部接口调不了。
 *   每天 5 点后按门店读：店内营收、外卖营收（按营业日）、收款方式（里面「美团点评（自）」「抖音套餐（自）」= 收银台入账的团购核销），
 *   同一家店两套系统的加在一起，存 data/bi/mt/日期.json，金额从「分」换成元。第一次补 7 天，之后每天读最近 3 天。
 */
'use strict';
const fs = require('fs'), path = require('path');
const BASE = 'https://bi.yesyueji.com/rpc/';
const CLOSED = /陈家祠|百信|33小镇|创意产业园|创产/;
const RULES = [[/华强北/, '深圳华强北燕南店'], [/江南西/, '广州江南西店'], [/玖洲/, '珠海玖洲道店'], [/水东/, '惠州水东街店'], [/HOP|前海/i, '深圳前海HOP店'], [/白石洲/, '深圳白石洲店'], [/千灯湖|西街|保利/, '佛山保利西街店'], [/花园城|蛇口|粤迹/, '深圳蛇口招商花园城店']];
const canon = n => { n = String(n || '').replace(/\s+/g, ''); if (!n || CLOSED.test(n)) return null; const r = RULES.find(([re]) => re.test(n)); return r ? r[1] : n; };
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, k) => ymd(Date.parse(d + 'T00:00:00+08:00') + k * 864e5);
const r2 = x => Math.round((+x || 0) * 100) / 100;

function createBi({ dataDir, log, gj }) {
  const DIR = path.join(dataDir, 'bi'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const APP_F = path.join(dataDir, 'bi-app.json'), ST_F = path.join(DIR, 'state.json');
  const rd = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  const wr = (f, o) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); try { fs.chmodSync(tmp, 0o600); } catch (e) { } fs.renameSync(tmp, f); };
  let st = rd(ST_F) || {}; const save = () => { try { wr(ST_F, st); } catch (e) { } };
  const app = () => rd(APP_F) || {}; const hasApp = () => { const a = app(); return !!(a.key && a.token); };
  const file = d => path.join(DIR, d + '.json');
  let busy = false;

  function setApp(key, token, sync) {
    key = String(key || '').trim(); token = String(token || '').trim(); sync = String(sync || '').trim();
    if (!/^wbpk_[A-Za-z0-9_]{20,}$/.test(key)) throw new Error('应用 Key 不对（要 wbpk_ 开头那一串）');
    if (token && !/^extro_[a-f0-9]{20,}$/.test(token)) throw new Error('只读 Token 不对（要 extro_ 开头那一串）');
    if (sync && !/^extsync_[A-Za-z0-9_]{20,}$/.test(sync)) throw new Error('同步凭证不对（要 extsync_ 开头那一串）');
    if (!token && !sync) throw new Error('只读 Token（extro_）和同步凭证（extsync_）至少要一个');
    const old = app(); wr(APP_F, { key, token: token || (old.key === key ? old.token : '') || '', sync: sync || (old.key === key ? old.sync : '') || '', at: Date.now() });
    st.err = ''; st.tries = 0; st.day = ''; st.mtErr = ''; st.mtTries = 0; st.mtDay = ''; save(); log('[BI] 账号已录入（只存在服务器）' + (sync ? '，含美团直连' : ''));
  }
  const hasMt = () => { const a = app(); return !!(a.key && a.sync); };
  /* ---- 直连美团（经 fn_mt_proxy）：只许这几个查询接口 ---- */
  const MT_OK = new Set(['/rms/base/v1/auth/resources/get', '/rms/data/api/v1/poi/rms_znb_biz_instore/query', '/rms/data/api/v1/poi/rms_znb_biz_wm/query', '/rms/data/api/v1/poi/business_receipt/query']);
  const MDIR = path.join(DIR, 'mt'); try { fs.mkdirSync(MDIR, { recursive: true }); } catch (e) { }
  const mfile = d => path.join(MDIR, d + '.json'), mday = d => rd(mfile(d));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function mt(p, params) {
    if (!MT_OK.has(p)) throw new Error('不允许调这个美团接口：' + p);
    const A = app(); if (!A.key || !A.sync) throw new Error('还没录美团直连凭证');
    const r = await fetch(BASE + 'fn_mt_proxy', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wb-webapp-access-key': A.key }, body: JSON.stringify({ p_token: A.sync, p_path: p, p_params: params || {} }), signal: AbortSignal.timeout(90000) });
    let j = null; try { j = await r.json(); } catch (e) { }
    if (r.status === 401) throw new Error('BI 应用 Key 或同步凭证不对（HTTP 401）');
    if (!r.ok || !j) throw new Error(`美团代调出错（HTTP ${r.status}${j && j.error ? '：' + String(j.error.message || j.error).slice(0, 60) : ''}）`);
    const d = j.data || {}; if (d.ok === false) throw new Error('BI 拒绝了：' + String(d.error || d.message || '').slice(0, 80));
    const R = d.response || {}; if (R.code !== 'OP_SUCCESS') { const m = String((R.data && R.data.errMsg) || R.msg || R.code || '').replace(/^.*业务Filter响应=/, '').slice(0, 80); throw new Error('美团：' + m); }
    let x = R.data; if (typeof x === 'string') { try { x = JSON.parse(x); } catch (e) { } } return x;
  }
  async function mtOrgs() {
    const today = ymd(Date.now()); if (st.orgs && st.orgs.day === today && st.orgs.list.length) return st.orgs.list;
    const d = await mt('/rms/base/v1/auth/resources/get', {});
    const list = ((d && d.resources) || []).filter(r => r.orgType === 5 && !/测试/.test(r.orgName || '')).map(r => ({ id: r.orgId, name: String(r.orgName || ''), store: canon(r.orgName) })).filter(r => r.store);
    st.orgs = { day: today, list }; save(); return list;
  }
  const TUAN_SKIP = /外卖|扫码|支付|现金|银行|会员|储值|挂账|挂帐/;
  let mtBusy = false;
  async function mtPull(from, to) {
    if (mtBusy) return { ok: false, err: '正在拉' }; mtBusy = true;
    try {
      const orgs = await mtOrgs(); const D = {}; let n = 0; const errs = [];
      const box = (d, s) => ((D[d] = D[d] || {})[s] = D[d][s] || { total: 0, dine: 0, takeout: 0, gross: 0, orders: 0, wmOrders: 0, discount: 0, pay: {}, tuan: { mt: 0, dy: 0 }, orgs: [] });
      for (const o of orgs) {
        for (let d = from; d <= to; d = addDays(d, 1)) {
          const k = +d.replace(/-/g, '');
          try { const a = await mt('/rms/data/api/v1/poi/rms_znb_biz_instore/query', { orgId: o.id, stlmntDatekey: k }); await sleep(1200);
            const b = await mt('/rms/data/api/v1/poi/rms_znb_biz_wm/query', { orgId: o.id, stlmntDatekey: k, wmType: 0 }); await sleep(1200);
            const x = (Array.isArray(a) ? a[0] : a) || {}, y = (Array.isArray(b) ? b[0] : b) || {};
            const dine = (+x.instoreBizIncomeAmt || 0) / 100, take = (+y.wmStlmntAmt || 0) / 100; if (!dine && !take) continue;
            const t = box(d, o.store); t.dine = r2(t.dine + dine); t.takeout = r2(t.takeout + take); t.total = r2(t.dine + t.takeout); t.gross = r2(t.gross + ((+x.instoreBizAmt || 0) + (+y.bizAmt || 0)) / 100);
            t.orders += +x.instoreOrderCnt || 0; t.wmOrders += +y.wmOrderCnt || 0; t.discount = r2(t.discount + ((+x.instoreDiscountAmt || 0) + (+y.wmDiscountAmt || 0)) / 100); if (!t.orgs.includes(o.id)) t.orgs.push(o.id); n++;
          } catch (e) { errs.push(o.name + ' ' + d + '：' + e.message); await sleep(1200); }
        }
        try { /* 收款方式：一次查整段，按 dateKey 分天 */
          for (let pg = 1; pg <= 20; pg++) { const r = await mt('/rms/data/api/v1/poi/business_receipt/query', { orgId: o.id, startDate: Date.parse(from + 'T00:00:00+08:00'), endDate: Date.parse(to + 'T00:00:00+08:00') + 864e5 - 1, pageNo: pg, pageSize: 100 }); await sleep(1200);
            const L = (r && r.items) || []; for (const it of L) { const d = String(it.dateKey || '').replace(/\//g, '-'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || +it.businessType !== 1) continue; const t = D[d] && D[d][o.store]; if (!t) continue;
              const amt = (+it.payAmt || 0) / 100, nm = (it.firstCategoryName || '') + '·' + (it.secondCategoryName || ''); t.pay[nm] = r2((t.pay[nm] || 0) + amt);
              if (!TUAN_SKIP.test(it.firstCategoryName || '')) { if (/美团|点评|大众/.test(it.secondCategoryName || '')) t.tuan.mt = r2(t.tuan.mt + amt); else if (/抖音/.test(it.secondCategoryName || '')) t.tuan.dy = r2(t.tuan.dy + amt); } }
            if (L.length < 100) break; }
        } catch (e) { errs.push(o.name + ' 收款方式：' + e.message); await sleep(1200); }
      }
      for (const [d, stores] of Object.entries(D)) wr(mfile(d), { date: d, at: Date.now(), stores });
      if (!n && errs.length) throw new Error(errs[0]);
      st.mtOk = Date.now(); st.mtErr = errs.length ? `${errs.length} 处没读到，如 ${errs[0]}` : ''; save();
      log(`[BI·美团直连] ${from}~${to}：${Object.keys(D).length} 天 ${n} 店次${errs.length ? '，' + errs.length + ' 处出错：' + errs[0] : ''}`);
      return { ok: true, days: Object.keys(D).sort(), n, errs: errs.length };
    } catch (e) { st.mtErr = e.message; st.mtFail = Date.now(); save(); log('[BI·美团直连] 没拉到：' + e.message); return { ok: false, err: e.message }; }
    finally { mtBusy = false; }
  }
  async function rpc(fn, args) {
    const A = app(); if (!A.key) throw new Error('还没录 BI 密钥');
    const r = await fetch(BASE + fn, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wb-webapp-access-key': A.key }, body: JSON.stringify(Object.assign({ p_token: A.token }, args || {})), signal: AbortSignal.timeout(60000) });
    let j = null; try { j = await r.json(); } catch (e) { }
    if (r.status === 401) throw new Error('BI 应用 Key 不对或被换了（HTTP 401）');
    if (!r.ok || !j) throw new Error(`BI 接口 ${fn} 出错（HTTP ${r.status}）`);
    const d = j.data; if (d && d.ok === false) throw new Error('BI 拒绝了：' + String(d.error || d.message || '').slice(0, 80));
    return d;
  }
  async function test() { const d = await rpc('fn_acct_me'); const s = await rpc('fn_store_list'); return { name: (d.account || {}).display_name || '', stores: (s.stores || []).length, open: (s.stores || []).filter(x => x.status === 'open' && !CLOSED.test(x.name)).map(x => x.name) }; }
  const q = (src, dims, metrics, from, to) => rpc('fn_bi_query', { p_payload: { src, dims, metrics, from, to, limit: 5000 } }).then(d => { const ks = (d.columns || []).map(c => c.key); return (d.rows || []).map(r => { const o = {}; [...dims, ...metrics].forEach((k, i) => { o[k] = r[ks[i]]; }); return o; }); });

  async function pull(from, to) {
    if (busy) return { ok: false, err: '正在拉' }; busy = true;
    try {
      const biz = await q('biz_daily', ['day', 'store', 'source'], ['revenue', 'dine', 'takeout', 'group'], from, to);
      /* 菜品：fn_bi_query 的 src=dish_sales 实测不生效（12-08 还是查营业表），改用原始明细分页读 */
      const dish = []; try { for (let off = 0; off < 20000; off += 500) { const d = await rpc('fn_data_list', { p_kind: 'dish_sales', p_from: from, p_to: to, p_limit: 500, p_offset: off }); const L = d.rows || []; for (const x of L) if (x.source !== 'seed') dish.push({ day: x.biz_date, store: x.store_name, category: x.category, dish: x.dish_name, qty: x.qty, amount: x.amount }); if (L.length < 500) break; } } catch (e) { log('[BI] 菜品没读到：' + e.message); }
      const D = {}; let n = 0, seed = 0;
      for (const r of biz) { if (r.source === 'seed') { seed++; continue; } const s = canon(r.store); if (!s || !r.day) continue; if (!(+r.revenue) && !(+r.dine) && !(+r.takeout)) continue;
        const o = (D[r.day] = D[r.day] || {})[s] = { total: r2(r.revenue), dine: r2(r.dine), takeout: r2(r.takeout), group: r2(r.group), src: r.source || '', dishes: [] }; n++; }
      for (const r of dish) { const s = canon(r.store); const o = s && D[r.day] && D[r.day][s]; if (o && r.dish) { const z = o.dishes.find(x => x[0] === r.dish); if (z) { z[2] += +r.qty || 0; z[3] = r2(z[3] + (+r.amount || 0)); } else o.dishes.push([r.dish, r.category || '', +r.qty || 0, r2(r.amount)]); } }
      for (const [d, stores] of Object.entries(D)) { for (const o of Object.values(stores)) o.dishes.sort((a, b) => b[3] - a[3]); wr(file(d), { date: d, at: Date.now(), stores }); }
      st.lastOk = Date.now(); st.err = ''; save();
      log(`[BI] 拉到 ${from}~${to}：${Object.keys(D).length} 天 ${n} 店次${seed ? `（${seed} 条示例数据没要）` : ''}`);
      return { ok: true, days: Object.keys(D).sort(), n };
    } catch (e) { st.err = e.message; st.failAt = Date.now(); save(); log('[BI] 没拉到：' + e.message); return { ok: false, err: e.message }; }
    finally { busy = false; }
  }
  // 每 10 分钟看一次：北京时间 5 点后，今天还没成功拉过就拉最近 3 天；失败隔 1 小时再试，一天最多 4 次
  async function mtTick() {
    if (!hasMt()) return null; const now = Date.now(), today = ymd(now), h = new Date(now + 8 * 3600e3).getUTCHours();
    if (h < 5 || st.mtDay === today) return null;
    if (st.mtTryDay !== today) { st.mtTryDay = today; st.mtTries = 0; }
    if (st.mtTries >= 4 || (st.mtFail && now - st.mtFail < 60 * 60e3)) return null;
    st.mtTries++; save(); const y = addDays(today, -1); const r = await mtPull(addDays(y, st.mtFirst ? -2 : -6), y);
    if (r.ok) { st.mtDay = today; st.mtFirst = 1; save(); } return Object.assign({ tries: st.mtTries, mt: 1 }, r);
  }
  async function tick() {
    const m = await mtTick().catch(e => ({ ok: false, err: e.message, tries: 0 }));
    if (m && !m.ok) return m;
    if (!hasApp() || !app().token) return null; const now = Date.now(), today = ymd(now), h = new Date(now + 8 * 3600e3).getUTCHours();
    if (h < 5 || st.day === today) return null;
    if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; }
    if (st.tries >= 4 || (st.failAt && now - st.failAt < 60 * 60e3)) return null;
    st.tries++; save(); const y = addDays(today, -1); const r = await pull(addDays(y, -2), y);
    if (r.ok) { st.day = today; save(); } return Object.assign({ tries: st.tries }, r);
  }
  const day = d => rd(file(d));
  // 对照：BI 营业额 vs 管家实收（同一天同一家店）
  function compare(from, to) {
    if (!hasApp() && !hasMt()) return { rows: [], mt: false, none: true, lastOk: 0, err: '' }; /* 还没录密钥：页面上写明白，不是悄悄不显示（12-09） */ const rows = [];
    for (let d = from; d <= to; d = addDays(d, 1)) { const M = mday(d), B = M ? { stores: Object.fromEntries(Object.entries(M.stores || {}).map(([s, v]) => [s, { total: v.total, dine: v.dine, takeout: v.takeout, group: r2(v.tuan.mt + v.tuan.dy), src: 'mt' }])) } : day(d); if (!B) continue; let G = null; try { G = gj && gj.has && !gj.has(d) ? null : gj.day(d); } catch (e) { }
      const gs = {}; for (const [k, v] of Object.entries((G && G.stores) || {})) { const c = canon(k); if (c) gs[c] = v; }
      for (const [s, b] of Object.entries(B.stores || {})) { const g = gs[s]; rows.push({ d, store: s, bi: b.total, biDine: b.dine, biTake: b.takeout, biGroup: b.group, src: b.src === 'mt' ? 'mt' : 'bi', gj: g ? r2(g.total) : null, gjDine: g && g.dine != null ? r2(g.dine) : null, gjTake: g && g.takeout != null ? r2(g.takeout) : null, diff: g ? r2(b.total - g.total) : null, pct: g && g.total ? Math.round((b.total - g.total) / g.total * 1000) / 10 : null }); } }
    return { rows, mt: hasMt(), lastOk: Math.max(st.lastOk || 0, st.mtOk || 0), err: (hasMt() ? st.mtErr : st.err) || '' };
  }
  // 团购：收银台入账的团购核销（收款方式里的「美团点评（自）」「抖音套餐（自）」这类），按店、按平台
  function tuanPos(from, to) {
    if (!hasMt()) return null; const S = {}, T = { mt: 0, dy: 0 }; let days = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) { const M = mday(d); if (!M) continue; days++;
      for (const [s, v] of Object.entries(M.stores || {})) { const o = S[s] = S[s] || { store: s, mt: 0, dy: 0 }; o.mt = r2(o.mt + v.tuan.mt); o.dy = r2(o.dy + v.tuan.dy); T.mt = r2(T.mt + v.tuan.mt); T.dy = r2(T.dy + v.tuan.dy); } }
    return { days, T, stores: Object.values(S).filter(x => x.mt || x.dy).sort((a, b) => (b.mt + b.dy) - (a.mt + a.dy)), err: st.mtErr || '' };
  }
  function status() { const ls = dir => { try { return fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); } catch (e) { return []; } }; const files = ls(DIR), mf = ls(MDIR);
    return { acct: hasApp(), days: files.length, first: (files[0] || '').slice(0, 10), last: (files[files.length - 1] || '').slice(0, 10), lastOk: st.lastOk || 0, err: st.err || '',
      mt: hasMt(), mtDays: mf.length, mtFirst: (mf[0] || '').slice(0, 10), mtLast: (mf[mf.length - 1] || '').slice(0, 10), mtOk: st.mtOk || 0, mtErr: st.mtErr || '', orgs: st.orgs ? st.orgs.list.length : 0 }; }
  /* 读完之后自己和管家实收对一遍，给群里回一句（只说对上几个、差多少个百分点，不带营业额） */
  function checkText(from, to) {
    try { const R = ((compare(from, to) || {}).rows || []).filter(x => x.pct != null); if (!R.length) return '管家那边这几天还没有数，暂时对不了。';
      const bad = R.filter(x => Math.abs(x.pct) > 1); const w = bad.slice().sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))[0];
      return `和管家实收对了 ${R.length} 店次：${R.length - bad.length} 个差在 1% 以内` + (bad.length ? `，${bad.length} 个差得多（最多的是 ${w.d.slice(5)} ${w.store.replace(/^(深圳|广州|珠海|惠州|佛山)/, '')}，差 ${w.pct}%）` : '，都对得上') + '。明细在 AI 驾驶舱「经营」详情最下面。';
    } catch (e) { return ''; }
  }
  return { setApp, test, pull, tick, day, compare, status, hasApp, hasMt, mtPull, mday, tuanPos, checkText };
}
module.exports = { createBi, canon };
