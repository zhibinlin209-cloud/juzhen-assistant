/* 桌访（「禧聚餐饮桌访 CEM」，自己做的系统，托管在 workbuddy）接进 AI 驾驶舱（林总 2026-12-02：先只做这一件，别的 BI 功能先放着）
 *
 * 取数：用桌访网页自己那套接口（它的 js/store.js），不用另外开发：
 *   POST {endpoint}/.cloud/database/rest/rpc/<函数名>   头 x-wb-webapp-access-key: <publishableKey>   正文 JSON
 *   api_login {p_username, p_password} → {token, staff}；其余都带 p_token：
 *   api_session / api_list_stores / api_aspect_list / api_query_surveys {p_filter:{dateFrom,dateTo,page,pageSize}} → {rows, count}（按录入时间倒序，一页最多取 500）
 *   endpoint 和 publishableKey 写在桌访页面的 js/config.js（window.APP_CONFIG）里；托管层要求「页面和静态文件」的请求带 ?sharecode=，接口本身不用
 * 账号：林总在桌访「员工账号」开一个驾驶舱专用账号（角色「运营总监 / 老板」＝只看全部门店），自己发「桌访账号 链接 用户名 密码」
 *   → 只存服务器 data/zf-app.json（600）。链接、密码、令牌、钥匙都不进仓库、不打日志。
 * 节奏（林总定）：每天早上拉一次（7:30 以后），不用每小时——门店 17 点开到凌晨 2 点，桌访是收档后 1–4 点录的，早上和简报一起看。
 *   每次拉近 7 天，按桌访日期整天覆盖（晚补的、改过的、删掉的都跟得上）；第一次把 2026-10-01 以来的历史拉全。没拉到 30 分钟后再试，一天最多 4 次。
 * 营业日：凌晨 0–6 点录、日期又写的是当天 → 算前一晚（店员有时不改日期，有时改成前一天，两种都归到同一晚）。所以每天的条数会和桌访自己看板差一点。
 * 只存看板要用的字段；顾客姓名、联系方式、回访时间不存。数据只进老板的 AI 驾驶舱和早上简报（/api/state 只老板）。
 */
'use strict';
const fs = require('fs'); const path = require('path');
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, k) => ymd(Date.parse(d + 'T00:00:00+08:00') + k * 864e5);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
const ROLE = { admin: '超级管理员', exec: '运营总监 / 老板', regional: '区域经理', area: '区域经理', manager: '店长 / 厨师长', staff: '一线员工' };
const FIRST = '2026-10-01'; // 桌访系统 10 月 1 日建的门店，之前没有数据
const CLOSED = /33小镇|创意产业园|陈家祠|百信/; // 已闭店，不算「没录」

// 一条记录算哪个营业日（vd = 桌访里填的日期，t = 录入时间）
const bizOf = r => { if (!r.t) return r.vd; const bj = new Date(r.t + 8 * 3600e3); return bj.getUTCHours() < 6 && bj.toISOString().slice(0, 10) === r.vd ? addDays(r.vd, -1) : r.vd; };
const S = (v, n) => v == null ? '' : String(v).slice(0, n);
// 只留看板要用的字段（不存 customer_name / customer_contact / callback_time）
function slim(r, nameById) {
  const ua = [].concat(r.unsatisfied_aspects || []).map(x => S(x, 30)).filter(Boolean).slice(0, 16);
  let di = [].concat(r.dish_issues || []).filter(x => x && x.dish).map(x => ({ d: S(x.dish, 40), a: [].concat(x.aspects || []).map(a => S(a, 30)).filter(Boolean).slice(0, 12) })).slice(0, 12);
  if (!di.length && r.dish_name) di = [{ d: S(r.dish_name, 40), a: r.dish_issue ? [S(r.dish_issue, 30)] : ua.slice(0, 12) }]; // 旧版一条只记一个菜
  return { id: r.id, s: S(r.store_name || (nameById && nameById.get(r.store_id)) || '门店' + r.store_id, 40), vd: S(r.visit_date, 10), t: Date.parse(r.created_at) || 0, tb: S(r.table_no, 12), g: S(r.guest_type, 6), ch: [].concat(r.channels || []).map(x => S(x, 20)).filter(Boolean).slice(0, 12), co: S(r.channel_other, 40), hk: !!r.is_hk_mo, og: S(r.guest_origin, 10), sat: S(r.dish_satisfied, 6), dim: S(r.review_dimension, 10), di, ua, ud: S(r.unsatisfied_detail, 200), cm: S(r.dining_comment, 300), fu: !!r.need_followup, dec: !!r.guest_declined };
}
const z = () => ({ n: 0, good: 0, mid: 0, bad: 0, dec: 0, nw: 0, rep: 0, hk: 0 });
// 汇总一批记录：合计 T、每店 S、新客渠道 CH、熟客回购原因 RP、中差评提到的菜 DS、不满意原因 AS、评价维度 DM
function agg(rows) {
  const T = z(), St = {}, CH = {}, RP = {}, DS = {}, AS = {}, DM = {}; const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const r of rows) {
    const s = St[r.s] = St[r.s] || Object.assign({ ch: {}, ds: {} }, z());
    for (const o of [T, s]) { o.n++; if (r.dec) o.dec++; if (r.sat === '好评') o.good++; else if (r.sat === '中评') o.mid++; else if (r.sat === '差评') o.bad++; if (r.g === '熟客') o.rep++; else if (r.g === '新客') o.nw++; if (r.hk) o.hk++; }
    if (r.g === '熟客') r.ch.forEach(c => inc(RP, c)); else r.ch.forEach(c => { inc(CH, c); inc(s.ch, c); }); // 熟客这一栏填的是「回购原因」
    if (r.sat === '中评' || r.sat === '差评') {
      if (r.dim) inc(DM, r.dim);
      for (const x of r.di) { const g = DS[x.d] = DS[x.d] || { dish: x.d, n: 0, bad: 0, mid: 0, a: {}, st: {} }; g.n++; g[r.sat === '差评' ? 'bad' : 'mid']++; inc(g.st, r.s); x.a.forEach(a => inc(g.a, a)); inc(s.ds, x.d); }
      r.ua.forEach(a => inc(AS, a));
    }
  }
  return { T, S: St, CH, RP, DS, AS, DM };
}
const top = (o, n) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n || 99);
const sh = n => String(n || '').replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, '').replace(/店$/, '');

function createZf({ dataDir, log }) {
  const DIR = path.join(dataDir, 'zf'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const APP_F = path.join(dataDir, 'zf-app.json'), ST_F = path.join(DIR, 'state.json');
  const rd = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return {}; } };
  const wr = (f, o) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); try { fs.chmodSync(tmp, 0o600); } catch (e) { } fs.renameSync(tmp, f); };
  let st = rd(ST_F); const save = () => { try { wr(ST_F, st); } catch (e) { } };
  let APP = null; const app = () => APP || (APP = rd(APP_F)); const saveApp = patch => { APP = Object.assign({}, app(), patch); wr(APP_F, APP); };
  const hasApp = () => { const a = app(); return !!(a.link && a.username && a.password); };
  const file = d => path.join(DIR, d + '.json');
  let busy = false, SUM = null, sumKey = '';

  function setApp({ link, username, password }) {
    let u; try { u = new URL(String(link || '').trim()); } catch (e) { throw new Error('链接不对，要整条复制桌访的网址（https 开头）'); }
    if (u.protocol !== 'https:') throw new Error('链接要 https 开头'); if (!username || !password) throw new Error('用户名和密码都要有');
    APP = { link: u.origin + '/' + (u.searchParams.get('sharecode') ? '?sharecode=' + encodeURIComponent(u.searchParams.get('sharecode')) : ''), username: String(username), password: String(password), at: Date.now() }; wr(APP_F, APP);
    st.err = ''; st.failAt = 0; st.tries = 0; save(); log('[桌访] 账号已录入（只存在服务器）');
  }
  const get = (url, headers) => fetch(url, { headers: Object.assign({ 'user-agent': UA }, headers || {}), signal: AbortSignal.timeout(30000) });
  // 从桌访页面拿接口地址和钥匙（它们写在页面的 js/config.js 里）
  async function discover() {
    const A = app(); const u = new URL(A.link); const sc = u.searchParams.get('sharecode') || '';
    const r = await get(A.link); if (!r.ok) throw new Error(`桌访页面打不开（HTTP ${r.status}），链接可能换了`); const html = await r.text();
    const m = html.match(/<script[^>]+src=["']([^"']*config\.js[^"']*)["']/i); const cu = new URL(m ? m[1] : 'js/config.js', u.origin + '/'); if (sc) cu.searchParams.set('sharecode', sc);
    const r2 = await get(cu.href); if (!r2.ok) throw new Error(`桌访的配置读不到（HTTP ${r2.status}）`); const js = await r2.text();
    const key = (js.match(/publishableKey\s*:\s*['"]([^'"]+)['"]/) || [])[1]; const ep = (js.match(/endpoint\s*:\s*['"]([^'"]+)['"]/) || [])[1] || u.origin;
    if (!key) throw new Error('桌访页面里没找到接口钥匙（页面结构可能改了）');
    saveApp({ key, endpoint: ep.replace(/\/+$/, ''), keyAt: Date.now() });
  }
  async function rpc(name, params, retried) {
    if (!app().key) await discover(); const A = app();
    const r = await fetch(`${A.endpoint}/.cloud/database/rest/rpc/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wb-webapp-access-key': A.key, origin: A.endpoint, referer: A.endpoint + '/', 'user-agent': UA }, body: JSON.stringify(params || {}), signal: AbortSignal.timeout(40000) });
    let j = null; try { j = await r.json(); } catch (e) { }
    if (r.status === 401 && j && j.error === 'invalid_client' && !retried) { saveApp({ key: '' }); return rpc(name, params, true); } // 钥匙换了：重新从页面拿一次
    if (!r.ok || !j) throw new Error(`桌访接口 ${name} 出错（HTTP ${r.status}${j && (j.message || j.error) ? '，' + S(j.message || j.error, 60) : ''}）`);
    if (j.ok === false) throw new Error(S(j.message || j.error || '桌访接口拒绝了', 80));
    return j.data;
  }
  async function login() {
    const A = app(); if (!hasApp()) throw new Error('还没录入桌访账号');
    if (A.token) { try { const me = await rpc('api_session', { p_token: A.token }); if (me && me.role) return me; } catch (e) { } }
    let d; try { d = await rpc('api_login', { p_username: A.username, p_password: A.password }); } catch (e) { throw new Error('桌访登录没成功：' + e.message); }
    if (!d || !d.token) throw new Error('桌访登录没成功（没拿到令牌）');
    saveApp({ token: d.token, tokenAt: Date.now() }); return d.staff || {};
  }
  // 试一下账号：能不能登录、是什么角色、看得到几家店
  async function test() {
    const me = await login(); const stores = (await rpc('api_list_stores', { p_token: app().token })) || [];
    st.role = me.role || ''; st.staff = S(me.name, 20); st.stores = stores.map(s => ({ id: s.id, name: S(s.name, 40), region: S(s.region, 20), on: s.is_active !== false })); save();
    return { role: st.role, roleName: ROLE[st.role] || st.role || '未知', all: /^(admin|exec)$/.test(st.role), stores: st.stores.filter(s => s.on && !CLOSED.test(s.name)).length, name: st.staff, storeName: me.store_id ? (stores.find(s => s.id === me.store_id) || {}).name || '' : '' };
  }
  // 拉 [from, to]（桌访日期）这些天，整天覆盖
  async function pull(from, to) {
    if (busy) return { ok: false, err: '正在拉，稍等' }; busy = true; const t0 = Date.now();
    try {
      const me = await login(); const tok = app().token;
      const stores = (await rpc('api_list_stores', { p_token: tok })) || []; const nameById = new Map(stores.map(s => [s.id, s.name]));
      let asp = st.aspects || {}; try { const L = (await rpc('api_aspect_list', { p_token: tok })) || []; if (L.length) { asp = {}; L.forEach(a => { if (a && a.label) asp[a.label] = a.category || '其他类'; }); } } catch (e) { }
      const days = new Map(); for (let d = from; d <= to; d = addDays(d, 1)) days.set(d, new Map()); let n = 0;
      for (let a = from; a <= to; a = addDays(a, 31)) { // 一个月一段，一页 500 条，页与页之间歇 0.4 秒
        const b = addDays(a, 30) > to ? to : addDays(a, 30); let page = 1, got = 0, count = 0;
        do {
          const d = await rpc('api_query_surveys', { p_token: tok, p_filter: { storeId: '', dateFrom: a, dateTo: b, origin: '', satisfaction: '', hkmoOnly: '', legacyOrigin: '', channel: '', keyword: '', needFollowup: '', page, pageSize: 500 } });
          const rows = (d && d.rows) || []; count = (d && d.count) || 0; got += rows.length;
          for (const r of rows) { if (r.deleted_at) continue; const x = slim(r, nameById); const m = days.get(x.vd); if (m && !m.has(x.id)) { m.set(x.id, x); n++; } }
          if (!rows.length) break; page++; if (got < count) await sleep(400);
        } while (got < count && page <= 400);
        if (got < count) throw new Error(`桌访记录没取全（${got}/${count}），这次不落盘`); // 不全就不写，免得把完整的一天盖成半天
      }
      const now = Date.now(); for (const [d, m] of days) wr(file(d), { date: d, at: now, rows: [...m.values()] });
      st.role = me.role || st.role || ''; st.stores = stores.map(s => ({ id: s.id, name: S(s.name, 40), region: S(s.region, 20), on: s.is_active !== false })); st.aspects = asp;
      st.okAt = now; st.err = ''; st.failAt = 0; st.lastPull = { from, to, n, ms: now - t0 }; save(); SUM = null;
      log(`[桌访] 拉到 ${from} ~ ${to} 共 ${n} 条（${Math.round((now - t0) / 1000)} 秒）`);
      return { ok: true, n, from, to };
    } catch (e) { st.err = S(e.message, 200); st.failAt = Date.now(); save(); log('[桌访] 没拉到：' + st.err); return { ok: false, err: st.err }; }
    finally { busy = false; }
  }
  // 老板在自己浏览器里（已登录桌访）拉好、手动推进来一次：raw = 桌访 api_query_surveys 的原始行（林总 12-02 先要近两个月）
  function ingestRaw(raw, from, to) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new Error('日期不对');
    const days = new Map(); for (let d = from; d <= to; d = addDays(d, 1)) days.set(d, new Map()); let n = 0;
    for (const r of raw || []) { if (!r || r.deleted_at) continue; const x = slim(r); const m = days.get(x.vd); if (m && !m.has(x.id)) { m.set(x.id, x); n++; } }
    const now = Date.now(); for (const [d, m] of days) wr(file(d), { date: d, at: now, rows: [...m.values()], src: 'push' });
    st.okAt = now; st.lastPull = { from, to, n, push: 1 }; save(); SUM = null; log(`[桌访] 老板手动推进来 ${from} ~ ${to} 共 ${n} 条`); return { ok: true, n };
  }
  // 定时：每天早上 7:30 以后拉一次；第一次把历史拉全
  function due(now) {
    if (!hasApp() || busy) return false; const bj = new Date(now + 8 * 3600e3), hm = bj.getUTCHours() * 60 + bj.getUTCMinutes(), today = ymd(now);
    if (!st.backfilled) return !(st.failAt && now - st.failAt < 30 * 60e3) && (st.tryDay !== today || (st.tries || 0) < 4); // 刚录入账号：不等早上，马上拉历史
    if (hm < 7 * 60 + 30 || st.okDay === today) return false;
    if (st.tryDay === today && (st.tries || 0) >= 4) return false; if (st.failAt && now - st.failAt < 30 * 60e3) return false; return true;
  }
  async function tick(now) {
    now = now || Date.now(); if (!due(now)) return null; const today = ymd(now); if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; } st.tries = (st.tries || 0) + 1; save();
    const first = !st.backfilled; const r = await pull(first ? FIRST : addDays(today, -7), today);
    if (r.ok) { st.okDay = today; if (first) st.backfilled = today; save(); } return Object.assign({ first, tries: st.tries }, r);
  }

  const loadDay = d => { try { return JSON.parse(fs.readFileSync(file(d), 'utf8')).rows || []; } catch (e) { return null; } };
  // 营业日在 [from, to] 的记录（要多读后一天的文件：凌晨录的可能写成了第二天）
  function rowsBiz(from, to) { const out = []; for (let d = from; d <= addDays(to, 1); d = addDays(d, 1)) { const rows = loadDay(d); if (!rows) continue; for (const r of rows) { const b = bizOf(r); if (b >= from && b <= to) out.push(Object.assign({ b }, r)); } } return out; }
  const anyData = () => { try { return fs.readdirSync(DIR).some(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); } catch (e) { return false; } };

  // 给 AI 驾驶舱：昨晚 / 近 7 天 / 前 7 天 / 近 30 天
  function summary() {
    const today = ymd(Date.now()), y = addDays(today, -1); const key = (st.okAt || 0) + '|' + today + '|' + (st.err || '');
    if (SUM && sumKey === key) return SUM;
    if (!anyData()) return { none: true, acct: hasApp(), err: st.err || '', role: st.role || '' };
    const R30 = rowsBiz(addDays(y, -29), y); const pick = (a, b) => R30.filter(r => r.b >= a && r.b <= b);
    const Y = agg(pick(y, y)), W = agg(pick(addDays(y, -6), y)), P = agg(pick(addDays(y, -13), addDays(y, -7))), M = agg(R30);
    const lastOf = {}; let last = ''; for (const r of R30) { if (!lastOf[r.s] || r.b > lastOf[r.s]) lastOf[r.s] = r.b; if (r.b > last) last = r.b; }
    const names = new Set(Object.keys(M.S)); (st.stores || []).filter(s => s.on && !CLOSED.test(s.name)).forEach(s => names.add(s.name));
    const region = Object.fromEntries((st.stores || []).map(s => [s.name, s.region || '']));
    const stores = [...names].filter(n => !CLOSED.test(n)).map(n => { const w = W.S[n], m = M.S[n]; return { store: n, region: region[n] || '', y: Y.S[n] ? Object.assign({}, Y.S[n], { ch: undefined, ds: undefined }) : null, w: w ? Object.assign({}, w, { ch: top(w.ch, 6), ds: top(w.ds, 3) }) : null, p: P.S[n] ? Object.assign({}, P.S[n], { ch: undefined, ds: undefined }) : null, m: m ? Object.assign({}, m, { ch: top(m.ch, 8), ds: undefined }) : null, last: lastOf[n] || '' }; })
      .sort((a, b) => ((b.w ? b.w.n : 0) - (a.w ? a.w.n : 0)) || a.store.localeCompare(b.store, 'zh'));
    const asp = st.aspects || {}; const cats = {}; Object.entries(W.AS).forEach(([a, n]) => { const c = asp[a] || '其他'; cats[c] = (cats[c] || 0) + n; });
    const dishes = Object.values(W.DS).sort((a, b) => b.n - a.n).slice(0, 15).map(g => ({ dish: g.dish, n: g.n, bad: g.bad, mid: g.mid, prev: (P.DS[g.dish] || {}).n || 0, a: top(g.a, 6), st: top(g.st, 4) }));
    const trend = []; for (let k = 13; k >= 0; k--) { const d = addDays(y, -k); const T = agg(pick(d, d)).T; trend.push({ d, n: T.n, bad: T.bad, mid: T.mid }); }
    const recent = pick(addDays(y, -6), y).filter(r => r.sat === '差评' || r.sat === '中评').sort((a, b) => (b.b.localeCompare(a.b)) || (b.t - a.t)).slice(0, 60).map(r => ({ b: r.b, s: r.s, tb: r.tb, sat: r.sat, g: r.g, ch: r.ch.slice(0, 3), di: r.di, ua: r.di.length ? r.ua.filter(a => !r.di.some(x => x.a.includes(a))) : r.ua, ud: r.ud, cm: r.cm, dim: r.dim }));
    // 林总 12-02：做营销最想看「新客从哪知道我们」→ 近 8 周每周各渠道新客桌数（全部门店）＋ 每家店近 30 天渠道占比
    const R56 = rowsBiz(addDays(y, -55), y); const wk = []; for (let k = 7; k >= 0; k--) { const a = addDays(y, -k * 7 - 6), b2 = addDays(y, -k * 7); const A = agg(R56.filter(r => r.b >= a && r.b <= b2)); wk.push({ a, b: b2, nw: A.T.nw, n: A.T.n, ch: A.CH }); }
    const chNames = top(wk.reduce((o, w) => { Object.entries(w.ch).forEach(([c, n]) => { o[c] = (o[c] || 0) + n; }); return o; }, {})).map(x => x[0]);
    const chStore = stores.filter(r => r.m && r.m.nw).map(r => ({ store: r.store, nw: r.m.nw, ch: Object.fromEntries(Object.entries((M.S[r.store] || {}).ch || {})) }));
    SUM = { none: false, acct: hasApp(), yDate: y, last, okAt: st.okAt || 0, err: st.err || '', role: st.role || '', y: Y.T, w: W.T, p: P.T, m: M.T, stores, dishes, aspects: top(W.AS, 14).map(([a, n]) => [a, n, asp[a] || '']), cats: top(cats), dims: top(W.DM), ch: { w: top(W.CH), p: top(P.CH), m: top(M.CH) }, rep: top(M.RP, 10), trend, recent, chWeeks: wk, chNames, chStore };
    sumKey = key; return SUM;
  }
  // 任意时段（驾驶舱右上角选 日/周/月/自定义）：本期 + 紧挨着的上一期（同样天数），林总 12-02
  function range(from, to, store, cf, ct) {
    const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d); if (!ok(from) || !ok(to) || from > to) throw new Error('日期不对');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; if (days > 120) throw new Error('最多选 120 天');
    const closed = n => CLOSED.test(n);
    let pf = addDays(from, -days), pt = addDays(from, -1);
    /* 指定对比时段（上周同期 / 上月同期 / 自定义，林总 12-07）；不传就是紧挨着的上一段同样天数 */
    if (cf || ct) { if (!ok(cf) || !ok(ct) || cf > ct) throw new Error('对比日期不对'); if (Math.round((Date.parse(ct) - Date.parse(cf)) / 864e5) + 1 > 120) throw new Error('对比时段最多 120 天'); pf = cf; pt = ct; }
    let R = rowsBiz(from, to), RP = rowsBiz(pf, pt);
    /* 门店下拉：还开着的店（桌访系统里在用的 + 近 60 天和本期上期有记录的），已闭店不出现（林总 12-07） */
    const cnt = {}; for (const r of rowsBiz(addDays(to, -60), to).concat(R, RP)) if (!closed(r.s)) cnt[r.s] = (cnt[r.s] || 0) + 1;
    (st.stores || []).filter(s => s.on && !closed(s.name)).forEach(s => { if (!(s.name in cnt)) cnt[s.name] = 0; });
    const storeList = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a] || a.localeCompare(b));
    store = String(store || '').slice(0, 60); if (store && !storeList.includes(store)) store = '';
    if (store) { R = R.filter(r => r.s === store); RP = RP.filter(r => r.s === store); }
    const nd = L => new Set(L.map(r => r.b)).size; /* 两段各有几天有记录（选了一家店就只看这家店）：页面按整月比上个月时，有一段没记全就不比（12-16） */
    const A = agg(R), P = agg(RP);
    const stores = Object.entries(A.S).filter(([n]) => !closed(n)).map(([n, x]) => ({ store: n, n: x.n, nw: x.nw, bad: x.bad, mid: x.mid, ch: x.ch, pnw: (P.S[n] || {}).nw || 0, pch: (P.S[n] || {}).ch || {} })).sort((a, b) => b.nw - a.nw);
    const daily = []; for (let d = from; d <= to; d = addDays(d, 1)) { const T = agg(R.filter(r => r.b === d)).T; daily.push({ d, n: T.n, nw: T.nw, bad: T.bad }); }
    const dishes = Object.values(A.DS).sort((a, b) => b.n - a.n).slice(0, 10).map(g => ({ dish: g.dish, n: g.n, bad: g.bad, mid: g.mid, a: top(g.a, 4), st: top(g.st, 3) }));
    const dishAll = Object.values(A.DS).sort((a, b) => b.n - a.n).map(g => ({ dish: g.dish, n: g.n, bad: g.bad, mid: g.mid, a: top(g.a, 8), st: top(g.st, 8) })); /* 12-10 林总上新调研：每道菜的中差评都要看，页面不画，只给查数用 */
    const recent = R.filter(r => (r.sat === '差评' || r.sat === '中评') && !closed(r.s)).sort((a, b) => b.b.localeCompare(a.b) || b.t - a.t).slice(0, 80).map(r => ({ b: r.b, s: r.s, tb: r.tb, sat: r.sat, g: r.g, ch: r.ch.slice(0, 3), di: r.di, ua: r.ua, ud: r.ud, cm: r.cm }));
    let last = ''; for (const r of rowsBiz(addDays(to, -30), to)) if (r.b > last) last = r.b;
    return { from, to, days, pf, pt, T: A.T, PT: P.T, CH: top(A.CH), PCH: Object.fromEntries(top(P.CH)), RP: top(A.RP, 8), stores, daily, dishes, dishAll, recent, last, okAt: st.okAt || 0, err: st.err || '', store, storeList, dn: nd(R), pdn: nd(RP) };
  }
  /* 有桌访记录的月份（'2026-10' 这样），驾驶舱桌访详情「选月份」用（林总 12-16）：那个月有一天不是空的就算；10 分钟内不重复翻文件 */
  let MC = null;
  function months() {
    if (MC && Date.now() - MC.at < 600e3) return MC.list; const S = new Set(); let F = []; try { F = fs.readdirSync(DIR).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); } catch (e) { }
    for (const f of F) { const m = f.slice(0, 7); if (!S.has(m) && (loadDay(f.slice(0, 10)) || []).length) S.add(m); }
    const list = [...S]; MC = { at: Date.now(), list }; return list;
  }
  // 早上简报里带的一段（只老板）
  function briefText() {
    let D; try { D = summary(); } catch (e) { return ''; } if (!D || D.none) return '';
    const md = d => d ? d.slice(5).replace('-', '/') : ''; const pc = (a, b) => b ? Math.round(a / b * 100) + '%' : '—'; const L = [];
    if (!D.y.n) { L.push(`\n🍽 桌访：昨晚（${md(D.yDate)}）还没有记录${D.last ? '，最近一次是 ' + md(D.last) : ''}`); if (D.err) L.push('· ⚠️ 今天没拉到：' + D.err); return L.join('\n'); }
    L.push(`\n🍽 桌访（昨晚 ${md(D.yDate)}）：${D.y.n} 桌，差评 ${D.y.bad}、中评 ${D.y.mid}（差评率 ${pc(D.y.bad, D.y.n)}；近 7 天 ${pc(D.w.bad, D.w.n)}）`);
    D.stores.filter(s => s.y && s.y.n).forEach(s => L.push(`· ${sh(s.store)} ${s.y.n} 桌｜差评 ${s.y.bad} 中评 ${s.y.mid}`));
    const miss = D.stores.filter(s => !(s.y && s.y.n) && s.m && s.m.n).map(s => sh(s.store)); if (miss.length) L.push('⏳ 昨晚没录桌访：' + miss.join('、'));
    const yd = Object.values(agg(rowsBiz(D.yDate, D.yDate)).DS).sort((a, b) => b.n - a.n).slice(0, 4);
    if (yd.length) L.push('昨晚被说得最多的菜：' + yd.map(g => `${g.dish} ${g.n} 次${top(g.a, 2).length ? '（' + top(g.a, 2).map(([a, n]) => a + (n > 1 ? '×' + n : '')).join('、') + '）' : ''}`).join('；'));
    const tot = D.ch.w.reduce((t, x) => t + x[1], 0); if (tot) L.push('近 7 天新客从哪来：' + D.ch.w.slice(0, 5).map(([c, n]) => `${c} ${pc(n, tot)}`).join('、'));
    if (D.err) L.push('· ⚠️ 今天没拉到新的：' + D.err);
    return L.join('\n');
  }
  const status = () => ({ acct: hasApp(), okAt: st.okAt || 0, err: st.err || '', role: st.role || '', roleName: ROLE[st.role] || st.role || '', backfilled: st.backfilled || '', lastPull: st.lastPull || null, stores: (st.stores || []).length, busy });
  return { range, months, ingestRaw, setApp, test, pull, tick, due, summary, briefText, status, hasApp, rowsBiz };
}
module.exports = { createZf, bizOf, slim, agg, ROLE };
