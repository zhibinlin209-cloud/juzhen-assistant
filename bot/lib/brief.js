/* 每日 CEO 简报
 * 1) 程序算数字：各店昨天营业额、对比上周同一天、评分变化、差评、缺报门店；内容发布量、起量内容、值得投放还没投的
 * 2) 通义千问结合「老板档案」写分析（只许用程序给的数字）
 * 3) 程序核对 AI 写的数字，对不上就改发纯数字版
 */
'use strict';
const { dbOn } = require('./store');
const DAY = 864e5, TZ = 8 * 3600e3; // 北京时间
const bjDay = t => Math.floor((t + TZ) / DAY);                 // 北京时间的「第几天」
const dayStr = d => new Date(d * DAY).toISOString().slice(5, 10).replace('-', '/');
const fmt = n => n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US');
const pct = x => (x > 0 ? '+' : '') + (Math.round(x * 1000) / 10) + '%';

function val(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map(x => (x && typeof x === 'object' ? (x.text || x.name || x.link || '') : String(x))).join('');
  if (typeof v === 'object') { if (v.link) return v.link; if (v.text) return v.text; if (v.value !== undefined) return val(v.value); if (v.name) return v.name; }
  return String(v);
}
const num = v => { const x = val(v); if (typeof x === 'number') return x; const m = String(x).replace(/,/g, '').match(/(-?[\d.]+)\s*(万|w)?/i); return m ? parseFloat(m[1]) * (m[2] ? 1e4 : 1) : null; };
const maxOf = (...xs) => { const v = xs.map(num).filter(x => x !== null && isFinite(x)); return v.length ? Math.max(...v) : null; };
const titleOf = v => { const t = String(val(v) || '').replace(/\r/g, '').trim(); const m = t.match(/(?:^|\n)[#*\s]*标题[*\s]*[:：]?[ \t]*\n*[ \t]*([^\n#]+)/); return (m && m[1].trim()) || (t.split('\n').map(x => x.replace(/^[#*\s]+/, '').trim()).find(Boolean) || '').slice(0, 60); };
const median = a => { const s = a.filter(x => x !== null).sort((x, y) => x - y); if (!s.length) return null; const i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };

// 默认判断标准（和「老板档案」里的草稿一致；以后可改成从档案读）
// 门店：以日报里的名字为准；其他叫法都归到同一家。陈家祠已闭店，不提醒
const STORES = ['深圳华强北燕南店', '深圳前海HOP店', '深圳白石洲店', '深圳蛇口招商花园城店', '广州江南西店', '珠海玖洲道店', '惠州水东街店', '佛山保利西街店'];
const ALIAS = { '深圳福田华强北店': '深圳华强北燕南店', '华强北': '深圳华强北燕南店', '深圳宝安HOP天地店': '深圳前海HOP店', '宝安HOP天地店': '深圳前海HOP店', '前海HOP店': '深圳前海HOP店', '佛山灯湖西街': '佛山保利西街店', '佛山灯湖西街店': '佛山保利西街店', '佛山东湖西街': '佛山保利西街店', '蛇口花园城店': '深圳蛇口招商花园城店', '粤迹花园城店': '深圳蛇口招商花园城店', '东莞33小镇店': '东莞东城33小镇店' };
const CLOSED = ['广州陈家祠店', '陈家祠', '33小镇', '创意产业园', '创产']; // 林总 2026-11-26：33小镇、创意产业园、陈家祠已闭店
const canon = s => { s = String(s || '').trim(); return ALIAS[s] || ALIAS[s.replace(/店$/, '')] || s; };
// 推广通分析：近 7 天 vs 再前 7 天（环比），按单笔团购成本（CPO）和趋势给每家店一个结论
const TGT = { up: 0.85, down: 1.3, minOrders: 5, minSpend: 200, trend: 0.3 };
function tgtAnalyze(rows, today, dayStr) {
  const last = Math.max(...rows.map(r => r.d)); const K = ['spend', 'orders', 'views', 'imp', 'clk'];
  const agg = (a, b, store) => { const o = { spend: 0, orders: 0, views: 0, imp: 0, clk: 0 }; rows.filter(r => r.d > a && r.d <= b && (!store || r.store === store)).forEach(r => K.forEach(k => { o[k] += r[k]; })); o.cpo = o.orders ? o.spend / o.orders : null; o.ctr = o.imp ? o.clk / o.imp : null; o.cvr = o.views ? o.orders / o.views : null; return o; };
  const ch = (a, b) => (a === null || b === null || !b) ? null : (a - b) / b;
  const pc = x => x === null ? '—' : (x > 0 ? '+' : '') + Math.round(x * 100) + '%';
  const r0 = x => x === null ? null : Math.round(x);
  const stores = [...new Set(rows.filter(r => r.d > last - 14).map(r => r.store))];
  const S = stores.map(store => { const a = agg(last - 7, last, store), b = agg(last - 14, last - 7, store); const spendLast = rows.filter(r => r.store === store && r.d === last).reduce((t, r) => t + r.spend, 0); const prevSame = [7, 14, 21].map(k => rows.filter(r => r.store === store && r.d === last - k).reduce((t, r) => t + r.spend, 0)); const avgSame = prevSame.reduce((x, y) => x + y, 0) / 3; return { store, a, b, spendLast, avgSame }; }).filter(o => o.a.spend > 0 || o.b.spend > 0);
  const cpos = S.filter(o => o.a.orders >= 3 && o.a.cpo).map(o => o.a.cpo).sort((x, y) => x - y); const med = cpos.length ? cpos[Math.floor(cpos.length / 2)] : null;
  const flags = [];
  const out = S.map(o => {
    const { a, b } = o; const dCpo = ch(a.cpo, b.cpo), dOrd = ch(a.orders, b.orders), dCtr = ch(a.ctr, b.ctr), dCvr = ch(a.cvr, b.cvr), dSpend = ch(a.spend, b.spend);
    let verdict = '维持', why = [], todo = '';
    const cpoTxt = a.cpo ? `单笔成本 ${r0(a.cpo)} 元（环比 ${pc(dCpo)}，全店中位 ${r0(med)}）` : '近 7 天没有团购订单';
    if (o.avgSame >= 50 && o.spendLast < o.avgSame * 0.5) { verdict = '检查'; why.push(`最新一天花费 ${r0(o.spendLast)}，前 3 周同一天平均 ${r0(o.avgSame)}`); todo = '看是不是余额不足或计划被停'; flags.push(`${o.store} 推广通花费 ${r0(o.spendLast)}，前几周同一天平均 ${r0(o.avgSame)}，可能余额不足或计划被停`); }
    else if (a.spend >= TGT.minSpend && (!a.orders || (med && a.cpo >= med * TGT.down) || (dCpo !== null && dCpo >= TGT.trend && (dOrd === null || dOrd < 0)))) {
      verdict = '要调整'; why.push(cpoTxt); if (dOrd !== null) why.push(`团购订单 ${a.orders}（环比 ${pc(dOrd)}）`);
      if (dCtr !== null && dCtr <= -0.15) { why.push(`点击率环比 ${pc(dCtr)}`); todo = '点击率在掉：先换推广主图/标题，再看是否降额'; }
      else if (dCvr !== null && dCvr <= -0.15) { why.push(`浏览→下单转化环比 ${pc(dCvr)}`); todo = '有人看但不下单：检查团购套餐价格和评价，再考虑降额'; }
      else todo = '成本偏高：先降额 20–30%，或把预算挪到成本低的门店';
    } else if (a.orders >= TGT.minOrders && med && a.cpo <= med * TGT.up && (dCpo === null || dCpo <= 0.1) && (dOrd === null || dOrd >= -0.1)) {
      verdict = '可加投'; why.push(cpoTxt, `团购订单 ${a.orders}（环比 ${pc(dOrd)}）`); todo = '成本低且稳：预算加 20%，观察 3 天成本有没有涨';
    } else { why.push(cpoTxt, `团购订单 ${a.orders}（环比 ${pc(dOrd)}）`); todo = '先保持，继续观察'; }
    return { store: o.store, verdict, why: why.join('；'), todo, spend7: r0(a.spend), spendPrev7: r0(b.spend), dSpend: pc(dSpend), orders7: a.orders, ordersPrev7: b.orders, dOrders: pc(dOrd), cpo: r0(a.cpo), cpoPrev: r0(b.cpo), dCpo: pc(dCpo), ctr: a.ctr === null ? null : Math.round(a.ctr * 1000) / 10, dCtr: pc(dCtr), cvr: a.cvr === null ? null : Math.round(a.cvr * 1000) / 10, dCvr: pc(dCvr), views7: r0(a.views), spendLast: r0(o.spendLast), cpoVal: a.cpo };
  });
  const ord = { 检查: 0, 要调整: 1, 可加投: 2, 维持: 3 }; out.sort((x, y) => ord[x.verdict] - ord[y.verdict] || y.spend7 - x.spend7);
  const A = agg(last - 7, last), B = agg(last - 14, last - 7);
  const wk = store => [3, 2, 1, 0].map(k => { const o = agg(last - 7 * (k + 1), last - 7 * k, store); return { 周: `${dayStr(last - 7 * (k + 1) + 1)}~${dayStr(last - 7 * k)}`, 花费: r0(o.spend), 团购订单: o.orders, 单笔成本: r0(o.cpo) }; });
  const weeks = { 全部: wk(null) }; out.forEach(o => { weeks[o.store] = wk(o.store); });
  return { weeks, last: dayStr(last), stale: today - 1 - last, spend7: r0(A.spend), orders7: A.orders, spendPrev7: r0(B.spend), ordersPrev7: B.orders, dSpend: pc(ch(A.spend, B.spend)), dOrders: pc(ch(A.orders, B.orders)), cpo: r0(A.cpo), cpoPrev: r0(B.cpo), dCpo: pc(ch(A.cpo, B.cpo)), ctr: A.ctr === null ? null : Math.round(A.ctr * 1000) / 10, dCtr: pc(ch(A.ctr, B.ctr)), medCpo: r0(med), rule: `近 7 天对比再前 7 天；单笔成本 ≤ 中位 ×${TGT.up} 且订单 ≥${TGT.minOrders}、成本和订单都没变差 → 可加投；花费 ≥${TGT.minSpend} 且（没订单 / 成本 ≥ 中位 ×${TGT.down} / 成本涨 ${TGT.trend * 100}% 以上且订单下降）→ 要调整；花费比前 3 周同一天平均掉一半 → 检查`, stores: out, flags };
}
const RULE = { dropPct: -0.15, badRed: 2, scoreDrop: 0.1, hotDays: 14, hotTimes: 2, minXhs: 1000, minDy: 3000, engXhs: 0.05, engDy: 0.03 };

function createBrief({ cfg, api, log, llm, store }) {
  log = log || console.log;
  const tokens = {};
  async function appOf(url) {
    if (tokens[url]) return tokens[url]; let m;
    if ((m = url.match(/\/base\/([A-Za-z0-9]+)/))) return (tokens[url] = m[1]);
    if ((m = url.match(/\/wiki\/([A-Za-z0-9]+)/))) { const d = await api.call('GET', '/wiki/v2/spaces/get_node', null, { token: m[1], obj_type: 'wiki' }); return (tokens[url] = d.node.obj_token); }
    throw new Error('不是多维表格链接：' + url);
  }
  async function tables(app) { const out = []; let pt = ''; do { const d = await api.call('GET', `/bitable/v1/apps/${app}/tables`, null, Object.assign({ page_size: 100 }, pt ? { page_token: pt } : {})); out.push(...(d.items || [])); pt = d.has_more ? d.page_token : ''; } while (pt); return out; }
  async function rows(app, tid) { const out = []; let pt = ''; do { const d = await api.call('POST', `/bitable/v1/apps/${app}/tables/${tid}/records/search`, {}, Object.assign({ page_size: 500 }, pt ? { page_token: pt } : {})); out.push(...(d.items || [])); pt = d.has_more ? d.page_token : ''; } while (pt); return out.map(r => r.fields || {}); }
  const nk = x => String(x).replace(/最新|[-_\s—－·]/g, '');
  // 日报 / 推广通：本地库优先（没有行数限制、读得也快）；库不可用或开关关掉就退回读飞书
  async function table(app, name) {
    if (store && store.ok && store.ready() && dbOn(cfg)) {
      if (name === (cfg.dailyTable || '经营日报数据')) return store.queryDaily({});
      if (name === '推广通数据') return store.queryTgt({});
    }
    const all = await tables(app); const t = all.find(x => x.name === name) || all.find(x => nk(x.name) === nk(name)); const R = t ? await rows(app, t.table_id) : null;
    /* 推广通两年的历史只在本地库里（林总 12-17，tgthist.js）：库的核对没过、退回读飞书时，飞书没有的那些天从库里补上 */
    if (name === '推广通数据' && store && store.ok && dbOn(cfg)) { const k = f => `${typeof f['日期'] === 'number' ? bjDay(f['日期']) : ''}|${canon(val(f['门店']))}`, has = new Set((R || []).map(k)); return (R || []).concat(store.queryTgt({}).filter(f => !has.has(k(f)))); }
    return R; }
  /* 给驾驶舱页面按时段看的明细（推广通每店每天、每条内容）几千行，挂在 F 上但不进 JSON：写简报时整份 F 会交给 AI，带着它们材料太长，核对数字也形同虚设（12-17 推广通补了两年历史时发现） */
  const hide = (F, k, v) => Object.defineProperty(F, k, { value: v, enumerable: false, writable: true, configurable: true });
  const tgtRow = f => ({ d: typeof f['日期'] === 'number' ? bjDay(f['日期']) : null, store: canon(val(f['门店'])), spend: num(f['花费']) || 0, orders: (f['30日团购订单数'] !== undefined && f['30日团购订单数'] !== null) ? (num(f['30日团购订单数']) || 0) : (num(f['团购订单量']) || 0), orders0: num(f['团购订单量']) || 0, a30: f['30日团购订单数'] !== undefined && f['30日团购订单数'] !== null, views: num(f['商户浏览量']) || 0, imp: num(f['曝光']) || 0, clk: num(f['点击']) || 0 });
  const withDs = L => L.map(r => Object.assign({ ds: new Date(r.d * DAY).toISOString().slice(0, 10) }, r));
  async function tgtRows() { return withDs(((await table(await appOf(cfg.dailyBaseUrl), '推广通数据')) || []).map(tgtRow).filter(r => r.d !== null)); } /* 只把推广通明细重读一遍（补历史时存好一份就刷新一次，不用整份重算） */
  // ---------- 1. 程序算数字 ----------
  async function facts(now) {
    now = now || Date.now();
    const today = bjDay(now), y = today - 1, ly = y - 7;
    const F = { rules: { 营业额跌幅标红: '-15%', 差评标红条数: RULE.badRed, 评分规则: '点评只看掉分；美团、外卖、抖音低于 4.5 提醒；任一平台比前一天降 0.1 提醒', 起量统计天数: RULE.hotDays, 起量倍数: RULE.hotTimes, 小红书起量最低小眼睛: RULE.minXhs, 抖音起量最低播放: RULE.minDy, 小红书互动率门槛: '5%', 抖音互动率门槛: '3%' }, date: dayStr(y), weekday: '日一二三四五六'[new Date(y * DAY).getUTCDay()], stores: [], missing: [], alerts: [], content: {}, hot: [], suggest: [], top7: [], notes: [] };
    // 营业日报（私密表格）
    if (cfg.dailyBaseUrl) {
      const priv = await appOf(cfg.dailyBaseUrl);
      const R = (await table(priv, cfg.dailyTable || '经营日报数据')) || [];
      const by = {}; R.forEach(f => { const s = canon(val(f['门店'])); const d = typeof f['日期'] === 'number' ? bjDay(f['日期']) : null; if (s && d !== null) (by[s] = by[s] || {})[d] = f; });
      for (const [s, days] of Object.entries(by)) {
        const recent = Object.keys(days).map(Number).filter(d => d >= today - 14);
        if (!recent.length) continue;
        const a = days[y], b = days[ly];
        if (!a) { F.missing.push(s); continue; }
        const rev = num(a['总营业额']), prev = b ? num(b['总营业额']) : null;
        const prevDay = Object.keys(days).map(Number).filter(d => d < y).sort((p, q) => q - p)[0]; const pd = prevDay !== undefined ? days[prevDay] : null;
        // 同比：去年同一星期几（往前 364 天）；近 7 天 vs 去年同期 7 天（两边都有数据的天才算）
        const lyD = days[y - 364]; const lastYear = lyD ? num(lyD['总营业额']) : null;
        let w7 = 0, w7ly = 0, w7n = 0; for (let k = 0; k < 7; k++) { const c = days[y - k], o = days[y - k - 364]; if (c && o && num(c['总营业额']) && num(o['总营业额'])) { w7 += num(c['总营业额']); w7ly += num(o['总营业额']); w7n++; } }
        const row = { store: s, revenue: rev, lastWeek: prev, wow: rev !== null && prev ? (rev - prev) / prev : null, lastYear, yoy: rev !== null && lastYear ? (rev - lastYear) / lastYear : null, week7: w7n >= 5 ? w7 : null, week7LastYear: w7n >= 5 ? w7ly : null, yoy7: w7n >= 5 && w7ly ? (w7 - w7ly) / w7ly : null, dpScore: num(a['点评评分']), mtScore: num(a['美团评分']), dyScore: num(a['抖音评分']), dpBad: num(a['点评差评']) || 0, mtBad: num(a['美团差评']) || 0, wmScore: num(a['外卖评分']), wmBad: num(a['外卖差评']) || 0, dyBad: num(a['抖音差评']) || 0, dpScorePrev: pd ? num(pd['点评评分']) : null, mtScorePrev: pd ? num(pd['美团评分']) : null, wmScorePrev: pd ? num(pd['外卖评分']) : null, dyScorePrev: pd ? num(pd['抖音评分']) : null };
        F.stores.push(row);
        if (row.wow !== null && row.wow <= RULE.dropPct) F.alerts.push(`${s} 营业额 ${fmt(rev)}，比上周同日 ${pct(row.wow)}`);
        const bad = row.dpBad + row.mtBad + row.wmBad + row.dyBad; if (bad >= RULE.badRed) F.alerts.push(`${s} 昨天差评 ${bad} 条（点评 ${row.dpBad}、美团 ${row.mtBad}、外卖 ${row.wmBad}、抖音 ${row.dyBad}）`);
        [['点评', 'dpScore', 'dpScorePrev', null], ['美团', 'mtScore', 'mtScorePrev', 4.5], ['外卖', 'wmScore', 'wmScorePrev', 4.5], ['抖音', 'dyScore', 'dyScorePrev', 4.5]].forEach(([n, k, kp, min]) => { if (row[k] !== null && row[kp] !== null && row[kp] - row[k] >= RULE.scoreDrop - 1e-9) F.alerts.push(`${s} ${n}评分 ${row[kp]} → ${row[k]}`); else if (min && row[k] !== null && row[k] < min) F.alerts.push(`${s} ${n}评分 ${row[k]}，低于 ${min}`); });
      }
      const expected = (cfg.stores || STORES).filter(n => !CLOSED.some(c => n.includes(c)));
      expected.forEach(n => { if (!F.stores.some(r => r.store === n) && !F.missing.includes(n)) F.missing.push(n); });
      F.missing = F.missing.filter(n => !CLOSED.some(c => n.includes(c)));
      F.storeCount = expected.length;
      F.stores.sort((p, q) => (q.revenue || 0) - (p.revenue || 0));
      F.total = F.stores.reduce((t, r) => t + (r.revenue || 0), 0);
      const both = F.stores.filter(r => r.lastWeek); if (both.length) { const a = both.reduce((t, r) => t + r.revenue, 0), b = both.reduce((t, r) => t + r.lastWeek, 0); F.totalWow = (a - b) / b; }
      const both7 = F.stores.filter(r => r.week7 && r.week7LastYear); if (both7.length) { const a = both7.reduce((t, r) => t + r.week7, 0), b = both7.reduce((t, r) => t + r.week7LastYear, 0); F.totalYoy7 = (a - b) / b; F.yoyNote = `同比口径：近 7 天 vs 去年同期 7 天（往前 364 天、同星期几），${both7.length} 家店有去年数据`; }
      // 推广通（Debbie 每天发报表 → 私密表格「推广通数据」）
      try {
        const T = (await table(priv, '推广通数据')) || [];
        if (T.length) {
          const rows = T.map(tgtRow).filter(r => r.d !== null);
          hide(F, '_tgtRows', withDs(rows)); // 驾驶舱「投放」按时段看用（林总 12-02），不发给页面
          F.tgt = tgtAnalyze(rows, today, dayStr); { const rec = rows.filter(r => r.d > today - 29 && r.spend > 0); F.tgt.a30share = rec.length ? rec.filter(r => r.a30).length / rec.length : 0; }
          const flags = F.tgt.flags;
          flags.forEach(x => F.alerts.push(x));
        }
      } catch (e) { F.notes.push('推广通数据读取失败'); }
    } else F.notes.push('还没设置营业日报私密表格');
    // 内容（营销部共享表格）
    if (cfg.baseUrl) {
      const app = await appOf(cfg.baseUrl);
      const defs = [
        { plat: '小红书', name: cfg.xhsTable || '小红书矩阵号-数据', acc: '账号昵称', person: '人员', store: '笔记门店', views: f => maxOf(f['小眼睛(自动)'], f['小眼睛']), eng: f => (maxOf(f['点赞(自动)'], f['点赞(供AI读取)'], f['点赞数']) || 0) + (maxOf(f['收藏(自动)'], f['收藏(供AI读取)'], f['收藏数']) || 0) + (maxOf(f['评论(自动)'], f['评论(供AI读取)'], f['评论数']) || 0), min: RULE.minXhs, engMin: RULE.engXhs },
        { plat: '抖音矩阵号', name: '抖音-矩阵号-数据', acc: '账号名称', person: '发布人员', store: '区域定位', views: f => maxOf(f['播放(供AI读取)'], f['抖音播放(自动)']), eng: f => (maxOf(f['点赞(供AI读取)']) || 0) + (maxOf(f['收藏(供AI读取)']) || 0) + (maxOf(f['评论(供AI读取)']) || 0), min: RULE.minDy, engMin: RULE.engDy },
        { plat: '抖音素人号', name: '抖音-素人号-数据', acc: '账号名称', person: '发布人员', store: '区域定位', views: f => maxOf(f['播放(供AI读取)'], f['播放数_数值']), eng: f => (maxOf(f['点赞(供AI读取)']) || 0) + (maxOf(f['收藏(供AI读取)']) || 0) + (maxOf(f['评论(供AI读取)']) || 0), min: RULE.minDy, engMin: RULE.engDy }
      ];
      for (const D of defs) {
        let R; try { R = await table(app, D.name); } catch (e) { R = null; }
        if (!R) { F.notes.push(`没读到表「${D.name}」`); continue; }
        const items = R.map(f => ({ d: typeof f['发布日期'] === 'number' ? bjDay(f['发布日期']) : null, acc: String(val(f[D.acc]) || '').trim(), person: String(val(f[D.person]) || '').trim(), store: String(val(f[D.store]) || '').trim(), title: titleOf(f['标题(供AI读取)'] || f['标题']), views: D.views(f), eng: D.eng(f), boosted: String(val(f['投流状态']) || '') === '已投流', url: String(val(f['小红书链接'] || f['抖音链接']) || '').trim(), code: String(val(f['合作码']) || '').trim() })).filter(x => x.d !== null);
        /* 链接、合作码（林总 12-09 给 David 投流驾驶舱「值得投的内容」一键打开、复制合作码用）：只放进不进 JSON 的 F._lk，不进 _items、不进写简报的提示词 */
        if (!F._lk) Object.defineProperty(F, '_lk', { value: {}, enumerable: false }); const lkOf = (x, h) => { if (x.url || x.code) F._lk[[h.plat, h.acc, h.title, h.date].join('|')] = { url: x.url, code: x.code }; return h; };
        const yItems = items.filter(x => x.d === y);
        const persons = {}; yItems.forEach(x => { const k = x.person || '未填人员'; persons[k] = (persons[k] || 0) + 1; });
        if (!F._items) hide(F, '_items', {}); F._items[D.plat] = items.filter(x => x.d !== null).map(x => { const { url, code, ...y } = x; return Object.assign({ ds: new Date(x.d * DAY).toISOString().slice(0, 10) }, y); }); // 驾驶舱「内容」按时段看用
        F.content[D.plat] = { yesterday: yItems.length, last7: items.filter(x => x.d > y - 7 && x.d <= y).length, byPerson: persons };
        const med = {}; items.filter(x => x.d > today - 31 && x.views !== null).forEach(x => (med[x.acc] = med[x.acc] || []).push(x.views));
        items.filter(x => x.d > y - 7 && x.d <= y && x.views !== null).forEach(x => { const m = median(med[x.acc] || []); F.top7.push({ plat: D.plat, acc: x.acc, title: x.title, date: dayStr(x.d), views: x.views, times: m ? Math.round(x.views / m * 10) / 10 : null, engRate: x.views ? Math.round(x.eng / x.views * 1000) / 10 : 0, boosted: x.boosted }); });
        for (const x of items.filter(x => x.d >= today - RULE.hotDays && x.views !== null)) {
          const m = median(med[x.acc] || []); const er = x.views ? x.eng / x.views : 0;
          if (x.views >= D.min && m && x.views >= m * RULE.hotTimes) {
            const h = lkOf(x, { plat: D.plat, acc: x.acc, store: x.store, title: x.title, date: dayStr(x.d), views: x.views, times: Math.round(x.views / m * 10) / 10, engRate: Math.round(er * 1000) / 10, boosted: x.boosted });
            if (x.boosted) h.why = '已投流'; else if (er < D.engMin) h.why = `互动率 ${h.engRate}% 低于门槛 ${Math.round(D.engMin * 100)}%`; F.hot.push(h); if (!x.boosted && er >= D.engMin) F.suggest.push(h);
          }
        }
        /* 没填小眼睛/播放的（12 月起小红书大多只填了赞藏评，原来这些一律进不了「今天数据好的」，林总 12-08 发现）：按赞+藏+评和这个号平时的互动比；只上榜看，不进投放建议（没有小眼睛算不出互动率） */
        const medE = {}; items.filter(x => x.d > today - 31 && x.eng > 0).forEach(x => (medE[x.acc] = medE[x.acc] || []).push(x.eng));
        for (const x of items.filter(x => x.d >= today - RULE.hotDays && x.views === null && x.eng > 0)) { const m = median(medE[x.acc] || []); if (x.eng >= (D.plat === '小红书' ? 50 : 100) && m && x.eng >= m * RULE.hotTimes) F.hot.push(lkOf(x, { plat: D.plat, acc: x.acc, store: x.store, title: x.title, date: dayStr(x.d), views: null, eng: x.eng, times: Math.round(x.eng / m * 10) / 10, engRate: null, byEng: true, boosted: x.boosted, why: '没填小眼睛，按赞藏评算' })); }
      }
      F.hot.sort((a, b) => b.times - a.times); F.suggest.sort((a, b) => b.times - a.times);
      F.hot = F.hot.slice(0, 10); F.suggest = F.suggest.slice(0, 8); F.top7.sort((a, b) => b.views - a.views); F.top7 = F.top7.slice(0, 10);
    }
    return F;
  }

  // ---------- 老板档案 ----------
  async function profile() {
    if (!cfg.dailyBaseUrl) return '';
    try { const R = (await table(await appOf(cfg.dailyBaseUrl), cfg.profileTable || '老板档案')) || []; return R.filter(f => val(f['内容'])).map(f => `【${val(f['类别'])}·${val(f['项目'])}】${val(f['内容'])}${/待/.test(val(f['状态'])) ? '（' + val(f['状态']) + '）' : ''}`).join('\n'); } catch (e) { return ''; }
  }

  // ---------- 2. 纯数字版（AI 不可用或核对不过时用） ----------
  function plain(F) {
    const L = [`📊 ${F.date}（周${F.weekday}）经营简报`];
    if (F.stores.length) {
      L.push(`\n💰 营业额合计 ${fmt(F.total)}${F.totalWow !== undefined ? '，比上周同日 ' + pct(F.totalWow) : ''}`);
      F.stores.forEach(r => L.push(`· ${r.store} ${fmt(r.revenue)}${r.wow !== null ? '（' + pct(r.wow) + '）' : ''}${r.dpBad + r.mtBad + r.wmBad + r.dyBad ? ' 差评' + (r.dpBad + r.mtBad + r.wmBad + r.dyBad) : ''}`));
    } else L.push('\n💰 昨天还没有收到任何门店的营业日报');
    if (F.missing.length) L.push(`⏳ 未收到日报：${F.missing.join('、')}`);
    if (F.alerts.length) { L.push('\n⚠️ 需要关注'); F.alerts.forEach(a => L.push('· ' + a)); }
    const c = Object.entries(F.content); if (c.length) { L.push('\n📝 内容发布（昨天 / 近7天）'); c.forEach(([p, v]) => L.push(`· ${p} ${v.yesterday} / ${v.last7}`)); }
    if (F.suggest.length) { L.push('\n🚀 值得投放、还没投'); F.suggest.forEach(h => L.push(`· ${h.plat}·${h.acc}「${h.title.slice(0, 16)}」${h.date} ${fmt(h.views)}（账号常态 ${h.times} 倍，互动 ${h.engRate}%）`)); }
    const near = F.hot.filter(h => !h.boosted && !h.byEng && !F.suggest.includes(h)).slice(0, 5);
    if (near.length) { L.push('\n👀 数据好但互动不够（暂不建议投）'); near.forEach(h => L.push(`· ${h.plat}·${h.acc}「${h.title.slice(0, 16)}」${fmt(h.views)}（常态 ${h.times} 倍，互动 ${h.engRate}%）`)); }
    if (!F.suggest.length && !near.length) L.push('\n🚀 近 14 天没有达到起量标准的内容');
    if (F.notes.length) L.push('\n' + F.notes.map(n => 'ℹ️ ' + n).join('\n'));
    return L.join('\n');
  }

  // ---------- 3. AI 写分析 + 核对数字 ----------
  function numbersIn(s) { return (String(s).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/g) || []).map(Number); }
  function allowed(F) {
    const S = new Set(); const add = x => { if (x === null || x === undefined || !isFinite(x)) return; [x, Math.round(x), Math.round(x * 10) / 10, Math.round(x * 100) / 100, Math.abs(x), Math.round(Math.abs(x))].forEach(v => S.add(v)); if (Math.abs(x) >= 1e4) { S.add(Math.round(x / 1e3) / 10); S.add(Math.round(x / 1e4)); S.add(Math.round(x / 1e4 * 100) / 100); } };
    const walk = o => { if (o === null || o === undefined) return; if (typeof o === 'number') { add(o); if (Math.abs(o) < 5) add(o * 100); add(Math.round(o * 1000) / 10); } else if (typeof o === 'string') numbersIn(o).forEach(add); else if (Array.isArray(o)) o.forEach(walk); else if (typeof o === 'object') Object.values(o).forEach(walk); };
    walk(F); for (let i = 0; i <= 31; i++) S.add(i); [7, 14, 15, 30].forEach(v => S.add(v));
    return S;
  }
  async function write(F, prof) {
    if (!llm) return { text: plain(F), by: '纯数字（没配 AI）' };
    const prompt = `你是林智斌（禧聚餐饮创始人）的经营助理。根据下面「程序算好的数据」和「老板档案」，写一份今早的经营简报，私聊发给他看。
要求：
1. 只能使用数据里出现的数字（包括 rules 里的判断标准），不许自己计算新数字、不许编造；数据里没有的就说「数据缺」。
2. 日期：简报说的是「昨天（${F.date}）」的情况，不要写成今天。
3. 格式：飞书纯文本，不要用 # 标题、不要用 ** 加粗、不要用表格。用 emoji 小标题分块：先 1–2 句结论，再「💰营业」「⭐口碑」「📝内容与投放」「🙋需要你拍板」。手机一屏读完（450 字以内）。
4. 「建议投放」只能从 suggest 列表里选（写账号+标题前几个字+为什么）；suggest 为空就明确说「今天没有完全达标的投放候选」。hot 里没进 suggest 的，原因一律照抄它的 why 字段（不要自己推断），写成「数据好但暂不建议投：原因」。
5. 推广通：只按 tgt.stores 里每家店的 verdict / why / todo 写（照抄，不要自己判断），先写「检查」「要调整」，再写「可加投」，「维持」的不用逐家写；tgt 为空就不写推广通。\n6. missing 里的门店写「还没收到日报」；不确定的原因用「可能」，给可执行的建议。不要客套话，不要「请审阅」之类的结尾。
【老板档案】
${prof || '（还没有档案）'}
【程序算好的数据（JSON）】
${JSON.stringify(F)}`;
    try {
      const text = (await llm(prompt)).trim();
      const ok = allowed(F); const bad = numbersIn(text).filter(n => !ok.has(n) && !ok.has(Math.abs(n)));
      if (bad.length) { log('[简报] AI 写的数字对不上：' + bad.slice(0, 8).join(',') + '，改发纯数字版'); return { text: plain(F) + '\n\n（AI 分析里有数字和数据对不上，这次先发纯数字版）', by: '纯数字（AI 核对没过）' }; }
      return { text: `📊 ${F.date}（周${F.weekday}）经营简报\n\n` + text.replace(/^\s*(?:📊|📅|🗓)?[^\n]{0,20}简报[^\n]{0,10}\n+/, ''), by: 'AI' };
    } catch (e) { log('[简报] AI 出错：' + e.message); return { text: plain(F) + '\n\n（AI 暂时不可用，这次是纯数字版）', by: '纯数字（AI 出错）' }; }
  }

  // ---------- 存档 + 待办与决策（驾驶舱「今天你要做的事」从这里读） ----------
  const SCHEMA = {
    '简报存档': [['日期', 5], ['类型', 3, ['日报', '周报', '半月报', '月报', '投放分析', '内容分析', '经营复盘']], ['正文', 1], ['数据', 1], ['生成方式', 1], ['生成时间', 5]],
    '待办与决策': [['事项', 1], ['类型', 3, ['投放建议', '营业异常', '口碑', '其他']], ['状态', 3, ['待定', '已同意', '已执行', '不做']], ['详情', 1], ['来源', 1], ['首次出现', 5], ['最近出现', 5], ['唯一键', 1]]
  };
  const ensured = {};
  async function ensure(name) {
    if (ensured[name]) return ensured[name];
    const app = await appOf(cfg.dailyBaseUrl); const all = await tables(app);
    let t = all.find(x => x.name === name);
    const fieldDef = ([field_name, type, opts]) => Object.assign({ field_name, type }, opts ? { property: { options: opts.map(n => ({ name: n })) } } : {});
    if (!t) { const d = await api.call('POST', `/bitable/v1/apps/${app}/tables`, { table: { name, default_view_name: '全部', fields: SCHEMA[name].map(fieldDef) } }); t = { table_id: d.table_id }; log('[简报] 新建表：' + name); }
    else { const fd = await api.call('GET', `/bitable/v1/apps/${app}/tables/${t.table_id}/fields`, null, { page_size: 200 }); const have = new Set((fd.items || []).map(f => f.field_name)); for (const f of SCHEMA[name]) if (!have.has(f[0])) await api.call('POST', `/bitable/v1/apps/${app}/tables/${t.table_id}/fields`, fieldDef(f)); }
    return (ensured[name] = { app, tid: t.table_id });
  }
  function todos(F) {
    const out = [];
    F.suggest.forEach(h => out.push({ key: `投放|${h.plat}|${h.acc}|${h.title.slice(0, 30)}`, type: '投放建议', title: `${h.plat}·${h.acc}「${h.title.slice(0, 20) || '没写标题'}」值得投放`, detail: `${h.date} 发布，${h.plat === '小红书' ? '小眼睛' : '播放'} ${fmt(h.views)}（账号常态的 ${h.times} 倍），互动率 ${h.engRate}%，还没投流` }));
    F.alerts.forEach(a => out.push({ key: `${F.date}|${a}`, type: /差评|评分/.test(a) ? '口碑' : '营业异常', title: a, detail: `${F.date} 经营数据` }));
    return out;
  }
  async function archive(F, r, kind) {
    if (!cfg.dailyBaseUrl) return;
    try {
      const A = await ensure('简报存档');
      await api.call('POST', `/bitable/v1/apps/${A.app}/tables/${A.tid}/records`, { fields: { 日期: (bjDay(Date.now()) - 1) * DAY - TZ, 类型: kind || '日报', 正文: r.text, 数据: JSON.stringify(F).slice(0, 90000), 生成方式: r.by, 生成时间: Date.now() } });
      const T = await ensure('待办与决策'); const list = todos(F); if (!list.length) return;
      const ex = []; let pt = ''; do { const d = await api.call('POST', `/bitable/v1/apps/${T.app}/tables/${T.tid}/records/search`, {}, Object.assign({ page_size: 500 }, pt ? { page_token: pt } : {})); ex.push(...(d.items || [])); pt = d.has_more ? d.page_token : ''; } while (pt);
      const byKey = {}; ex.forEach(x => { const k = val((x.fields || {})['唯一键']); if (k) byKey[k] = x; });
      const now = Date.now(), add = [], upd = [];
      list.forEach(t => { const e = byKey[t.key]; if (e) upd.push({ record_id: e.record_id, fields: { 最近出现: now, 详情: t.detail } }); else add.push({ fields: { 事项: t.title, 类型: t.type, 状态: '待定', 详情: t.detail, 来源: `${F.date} 简报`, 首次出现: now, 最近出现: now, 唯一键: t.key } }); });
      if (add.length) await api.call('POST', `/bitable/v1/apps/${T.app}/tables/${T.tid}/records/batch_create`, { records: add });
      if (upd.length) await api.call('POST', `/bitable/v1/apps/${T.app}/tables/${T.tid}/records/batch_update`, { records: upd });
      log(`[简报] 已存档；待办新增 ${add.length}、更新 ${upd.length}`);
    } catch (e) { log('[简报] 存档失败：' + e.message); }
  }

  // 驾驶舱用：读待办、改状态、取最近一份简报
  async function listTodos() {
    if (!cfg.dailyBaseUrl) return [];
    const T = await ensure('待办与决策'); const out = []; let pt = '';
    do { const d = await api.call('POST', `/bitable/v1/apps/${T.app}/tables/${T.tid}/records/search`, {}, Object.assign({ page_size: 500 }, pt ? { page_token: pt } : {})); out.push(...(d.items || [])); pt = d.has_more ? d.page_token : ''; } while (pt);
    return out.map(x => { const f = x.fields || {}; return { id: x.record_id, title: String(val(f['事项']) || ''), type: String(val(f['类型']) || '其他'), status: String(val(f['状态']) || '待定'), detail: String(val(f['详情']) || ''), first: f['首次出现'] || 0, last: f['最近出现'] || 0 }; }).sort((a, b) => b.last - a.last);
  }
  // 一次改一组（驾驶舱把同店同类的待办并成一条后，点一次要改好几条；一条条改太慢）
  async function setTodos(ids, status) {
    if (!['待定', '已同意', '已执行', '不做'].includes(status)) throw new Error('状态不对');
    const T = await ensure('待办与决策'); for (let i = 0; i < ids.length; i += 400) await api.call('POST', `/bitable/v1/apps/${T.app}/tables/${T.tid}/records/batch_update`, { records: ids.slice(i, i + 400).map(id => ({ record_id: id, fields: { 状态: status } })) });
  }
  async function setTodo(id, status) {
    if (!['待定', '已同意', '已执行', '不做'].includes(status)) throw new Error('状态不对');
    const T = await ensure('待办与决策'); await api.call('PUT', `/bitable/v1/apps/${T.app}/tables/${T.tid}/records/${id}`, { fields: { 状态: status } });
  }
  async function latest() {
    if (!cfg.dailyBaseUrl) return null;
    const A = await ensure('简报存档'); const d = await api.call('POST', `/bitable/v1/apps/${A.app}/tables/${A.tid}/records/search`, { sort: [{ field_name: '生成时间', desc: true }] }, { page_size: 20 });
    const f = ((d.items || []).find(x => !['投放分析', '内容分析', '经营复盘'].includes(val((x.fields || {})['类型']))) || {}).fields; return f ? { text: String(val(f['正文']) || ''), at: f['生成时间'] || 0, by: String(val(f['生成方式']) || '') } : null;
  }

  // ---------- 投放分析（AI 写，给驾驶舱和周一私聊）：只基于程序算好的推广通数据 ----------
  async function ads(o) {
    const F = await facts(); if (!F.tgt) return null;
    const D = { 数据截至: F.tgt.last, 口径: '团购订单和单笔成本按「30 日归因团购订单」算（点了广告 30 天内下单都算），比当天下单更准；最近几天的单还在累积，会偏少，看趋势时以前几周为准' + (F.tgt.a30share < 0.8 ? `；目前只有 ${Math.round(F.tgt.a30share * 100)}% 的天数有 30 日归因，其余按当天团购单` : ''), 判断标准: F.tgt.rule, 全店单笔成本中位: F.tgt.medCpo, 近7天: { 花费: F.tgt.spend7, 团购订单: F.tgt.orders7, 单笔成本: F.tgt.cpo, 点击率: F.tgt.ctr }, 再前7天: { 花费: F.tgt.spendPrev7, 团购订单: F.tgt.ordersPrev7, 单笔成本: F.tgt.cpoPrev }, 环比: { 花费: F.tgt.dSpend, 团购订单: F.tgt.dOrders, 单笔成本: F.tgt.dCpo, 点击率: F.tgt.dCtr }, 门店: F.tgt.stores.map(x => ({ 门店: x.store, 结论: x.verdict, 原因: x.why, 建议: x.todo, 花费: x.spend7, 花费环比: x.dSpend, 团购订单: x.orders7, 订单环比: x.dOrders, 单笔成本: x.cpo, 成本环比: x.dCpo, 点击率: x.ctr, 点击率环比: x.dCtr, 浏览转化: x.cvr, 转化环比: x.dCvr })), 近4周: F.tgt.weeks, 异常提醒: F.tgt.flags };
    let r;
    if (!llm) r = { text: plainAds(D), by: '纯数字（没配 AI）' };
    else {
      const prompt = `你是禧聚餐饮的投放分析师。下面是程序算好的「大众点评推广通」数据（近 7 天对比再前 7 天，以及近 4 周趋势）。请写一份投放分析给老板林智斌看。
要求：
1. 只能使用数据里出现的数字，不许自己计算新数字、不许编造。开头说明「每单成本按 30 日归因算」。
2. 每家店的结论和建议只能照「结论 / 原因 / 建议」字段写，不要自己改判断；可以结合「近4周」说趋势（比如连续几周成本在涨/降），但只能引用里面的数字。
3. 结构（飞书纯文本，不要 # 和 **，不要表格）：
一句话结论
📊 整体：花费、订单、单笔成本的环比，以及近 4 周趋势
🚨 先处理：「检查」「要调整」的门店，每家一行：问题 + 怎么做
✅ 可以加投：「可加投」的门店
➖ 维持：一句话带过
📌 本周要做的 3 件事（具体到门店和动作）
4. 500 字以内，手机一屏能看完。没有的部分写「无」。
【数据】
${JSON.stringify(D)}`;
      try {
        const text = (await llm(prompt)).trim(); const ok = allowed(D); const bad = numbersIn(text).filter(n => !ok.has(n) && !ok.has(Math.abs(n)));
        if (bad.length) { log('[投放分析] AI 数字对不上：' + bad.slice(0, 8).join(',') + '，改用纯数字版'); r = { text: plainAds(D) + '\n\n（AI 分析里有数字对不上，这次先给纯数字版）', by: '纯数字（AI 核对没过）' }; }
        else r = { text, by: 'AI' };
      } catch (e) { log('[投放分析] AI 出错：' + e.message); r = { text: plainAds(D), by: '纯数字（AI 出错）' }; }
    }
    r.text = `📈 推广通投放分析（数据到 ${D.数据截至}）\n\n` + r.text;
    if (cfg.dailyBaseUrl) { try { const A = await ensure('简报存档'); await api.call('POST', `/bitable/v1/apps/${A.app}/tables/${A.tid}/records`, { fields: { 日期: (bjDay(Date.now()) - 1) * DAY - TZ, 类型: '投放分析', 正文: r.text, 数据: JSON.stringify(D).slice(0, 90000), 生成方式: r.by, 生成时间: Date.now() } }); } catch (e) { log('[投放分析] 存档失败：' + e.message); } }
    log(`[投放分析] 已生成（${r.by}）`); return r;
  }
  function plainAds(D) {
    const L = [`近 7 天花费 ${D.近7天.花费} 元（${D.环比.花费}），团购订单 ${D.近7天.团购订单}（${D.环比.团购订单}），单笔成本 ${D.近7天.单笔成本 ?? '—'} 元（${D.环比.单笔成本}）`];
    D.门店.filter(x => x.结论 !== '维持').forEach(x => L.push(`${x.结论 === '可加投' ? '✅' : x.结论 === '要调整' ? '🔧' : '⚠️'} ${x.门店}【${x.结论}】${x.原因}。👉 ${x.建议}`));
    const k = D.门店.filter(x => x.结论 === '维持').map(x => x.门店); if (k.length) L.push('➖ 维持：' + k.join('、'));
    return L.join('\n');
  }
  async function latestAds() {
    if (!cfg.dailyBaseUrl) return null;
    const A = await ensure('简报存档'); const d = await api.call('POST', `/bitable/v1/apps/${A.app}/tables/${A.tid}/records/search`, { sort: [{ field_name: '生成时间', desc: true }] }, { page_size: 20 });
    const f = ((d.items || []).find(x => val((x.fields || {})['类型']) === '投放分析') || {}).fields; return f ? { text: String(val(f['正文']) || ''), at: f['生成时间'] || 0, by: String(val(f['生成方式']) || '') } : null;
  }

  async function make(now, o) { const F = await facts(now); const prof = await profile(); const r = await write(F, prof); if (!(o && o.noArchive)) await archive(F, r, (o && o.kind) || '日报'); return Object.assign(r, { facts: F }); }
  // 其他 AI 分析（如内容分析）存档 / 取最新一份
  async function saveKind(kind, r, data) { if (!cfg.dailyBaseUrl) return; try { const A = await ensure('简报存档'); await api.call('POST', `/bitable/v1/apps/${A.app}/tables/${A.tid}/records`, { fields: { 日期: (bjDay(Date.now()) - 1) * DAY - TZ, 类型: kind, 正文: r.text, 数据: JSON.stringify(data || {}).slice(0, 90000), 生成方式: r.by, 生成时间: Date.now() } }); } catch (e) { log(`[${kind}] 存档失败：` + e.message); } }
  async function latestKind(kind) { if (!cfg.dailyBaseUrl) return null; const A = await ensure('简报存档'); const d = await api.call('POST', `/bitable/v1/apps/${A.app}/tables/${A.tid}/records/search`, { sort: [{ field_name: '生成时间', desc: true }] }, { page_size: 50 }); const f = ((d.items || []).find(x => val((x.fields || {})['类型']) === kind) || {}).fields; return f ? { text: String(val(f['正文']) || ''), at: f['生成时间'] || 0, by: String(val(f['生成方式']) || '') } : null; }
  return { saveKind, latestKind, facts, tgtRows, profile, plain, write, make, archive, listTodos, setTodo, setTodos, latest, ads, latestAds, _allowed: allowed };
}

module.exports = { tgtAnalyze, createBrief, bjDay };
