/*
 * 禧聚 BI 数据中台（bi.yesyueji.com，美团管家开放平台数据，每天凌晨 4 点自己同步）——试运行：先和插件拉的美团管家数据对照（林总 2026-12-08 定「先接两家对照」）
 * 只用「只读账号」：林总在经营日报群发「BI密钥 应用Key 只读Token」→ 只存服务器 data/bi-app.json（600）。钥匙不进仓库、不打日志。
 * 每天 5 点后拉最近 3 天的 门店营业（总营收/堂食/外卖/团购）+ 菜品销售，存 data/bi/日期.json；来源是 seed 的（系统自带示例数据）不要、已闭店不要、全是 0 的不要。
 * compare(from,to)：同一天同一家店，BI 营业额 vs 管家实收，给驾驶舱「经营」详情看（只老板）。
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

  function setApp(key, token) {
    key = String(key || '').trim(); token = String(token || '').trim();
    if (!/^wbpk_[A-Za-z0-9_]{20,}$/.test(key)) throw new Error('应用 Key 不对（要 wbpk_ 开头那一串）');
    if (!/^extro_[a-f0-9]{20,}$/.test(token)) throw new Error('Token 不对（要 extro_ 开头的「只读」那一串，不要 extsync_ 开头的同步凭证）');
    wr(APP_F, { key, token, at: Date.now() }); st.err = ''; st.tries = 0; st.day = ''; save(); log('[BI] 只读账号已录入（只存在服务器）');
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
  async function tick() {
    if (!hasApp()) return null; const now = Date.now(), today = ymd(now), h = new Date(now + 8 * 3600e3).getUTCHours();
    if (h < 5 || st.day === today) return null;
    if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; }
    if (st.tries >= 4 || (st.failAt && now - st.failAt < 60 * 60e3)) return null;
    st.tries++; save(); const y = addDays(today, -1); const r = await pull(addDays(y, -2), y);
    if (r.ok) { st.day = today; save(); } return Object.assign({ tries: st.tries }, r);
  }
  const day = d => rd(file(d));
  // 对照：BI 营业额 vs 管家实收（同一天同一家店）
  function compare(from, to) {
    if (!hasApp()) return null; const rows = [];
    for (let d = from; d <= to; d = addDays(d, 1)) { const B = day(d); if (!B) continue; let G = null; try { G = gj && gj.has && !gj.has(d) ? null : gj.day(d); } catch (e) { }
      const gs = {}; for (const [k, v] of Object.entries((G && G.stores) || {})) { const c = canon(k); if (c) gs[c] = v; }
      for (const [s, b] of Object.entries(B.stores || {})) { const g = gs[s]; rows.push({ d, store: s, bi: b.total, biDine: b.dine, biTake: b.takeout, biGroup: b.group, gj: g ? r2(g.total) : null, gjDine: g && g.dine != null ? r2(g.dine) : null, gjTake: g && g.takeout != null ? r2(g.takeout) : null, diff: g ? r2(b.total - g.total) : null, pct: g && g.total ? Math.round((b.total - g.total) / g.total * 1000) / 10 : null }); } }
    return { rows, lastOk: st.lastOk || 0, err: st.err || '' };
  }
  function status() { const files = fs.readdirSync(DIR).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); return { acct: hasApp(), days: files.length, first: (files[0] || '').slice(0, 10), last: (files[files.length - 1] || '').slice(0, 10), lastOk: st.lastOk || 0, err: st.err || '' }; }
  return { setApp, test, pull, tick, day, compare, status, hasApp };
}
module.exports = { createBi, canon };
