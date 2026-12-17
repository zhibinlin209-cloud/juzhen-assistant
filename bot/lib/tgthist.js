/* 推广通历史补数（林总 2026-12-17：「今年全年的都拉进去，还有去年全年的也都给我拉进去」）
 * 推广通后台一张报表最多 180 天，所以两年切成 8 个季度，一次只要一份。插件不用更新：它照旧每 5 分钟问一次 /lib/tgt/need，从哪天到哪天由服务器说了算。
 * · 每天该拉的那份（近 30 天）永远排在前面，没拉完不给历史（index.js 的 tgtNeed）。
 * · 一份交给一台电脑，存好了歇 8 分钟再给下一份；没成的隔一阵再试，次数越多隔得越久。
 * · 有几台电脑装了插件，有的没登录推广通后台。服务器分不清它们时（插件问这一句时不带电脑编号，同一个网络、同一个浏览器版本看着一样），
 *   碰到「没登录」就放开几分钟，谁来问都给，登录着的那台自然会交上来。
 * · 历史只进服务器的本地库，飞书那张表里本来就有的行才顺手更新（tgt.js 的 ingestHist）；不发群消息、不做投放分析、不提醒掉线。
 * 8 份都存好以后这个模块就不再做任何事。进度存在 data/tgt-hist.json。
 */
'use strict';
const fs = require('fs'), path = require('path');
/* 先今年、后去年；7 月在第一份里（林总 12-17 截图看的就是 7 月）。最后一份到 12-16，之后的日子每天那份（近 30 天）会接上 */
const PIECES = [['2026-07-01', '2026-09-30'], ['2026-04-01', '2026-06-30'], ['2026-01-01', '2026-03-31'], ['2026-10-01', '2026-12-16'], ['2025-10-01', '2025-12-31'], ['2025-07-01', '2025-09-30'], ['2025-04-01', '2025-06-30'], ['2025-01-01', '2025-03-31']];
const MIN = 60e3, GAP = 8 * MIN, HOLD = 9 * MIN /* 插件一次最多跑 8 分多钟 */, OPEN = 6 * MIN, REST = 3 * 3600e3;

function createTgtHist({ dataDir, log, save, usable, now }) {
  const F = path.join(dataDir, 'tgt-hist.json'), clock = now || (() => Date.now());
  let st = {}; try { st = JSON.parse(fs.readFileSync(F, 'utf8')) || {}; } catch (e) { }
  st = Object.assign({ done: {}, given: [], no: {}, good: {} }, st);
  const keep = () => { try { fs.writeFileSync(F, JSON.stringify(st)); } catch (e) { log('[推广通·历史] 进度没存上：' + e.message); } };
  const left = () => PIECES.filter(p => !st.done[p[0]]);

  /* 插件来问：给它一份，或者 null（不用拉） */
  function need(key) {
    const t = clock(), p = left()[0]; key = String(key || '-');
    if (!p || !usable()) return null;
    if (t < (st.wait || 0) || t - (st.last || 0) < GAP) return null;
    const q = st.no[key]; if (q && q.n >= 2 && !st.good[key] && t - q.at < REST) return null; /* 这台连着两次都说没登录：3 小时以后再问它 */
    st.given = st.given.filter(g => t - g.at < HOLD);
    if (st.given.length && t >= (st.open || 0)) return null; /* 有一台正在拉 */
    st.given.push({ key, a: p[0], at: t }); keep();
    log(`[推广通·历史] 让插件去拉 ${p[0]}~${p[1]}（还剩 ${left().length} 份）`);
    return p;
  }

  /* 插件交回来的这一次，是不是历史里的哪一份。成了的带着起止日期；没成的只有一句原因，就看这台电脑刚才领的是什么 */
  function match(j, key) {
    key = String(key || '-'); const t = clock();
    if (j.begin && j.end) return PIECES.find(p => p[0] === j.begin && p[1] === j.end) || null;
    const g = j.err ? st.given.filter(x => x.key === key && t - x.at < HOLD + 2 * MIN).pop() : null;
    return g ? PIECES.find(p => p[0] === g.a) || null : null;
  }
  const back = (p, key) => { let cut = false; st.given = st.given.filter(g => { if (!cut && g.key === key && g.a === p[0]) { cut = true; return false; } return true; }); };

  function fail(p, key, why) {
    const t = clock(); back(p, key); if (st.done[p[0]]) { keep(); return; }
    if (/登录/.test(why)) { const q = st.no[key] = st.no[key] || { n: 0, at: 0 }; q.n++; q.at = t; st.open = t + OPEN; }
    else { st.n = (st.n || 0) + 1; st.wait = t + Math.min(120, 10 * Math.pow(2, st.n - 1)) * MIN; }
    st.err = String(why).slice(0, 80); st.errAt = t; keep();
    log(`[推广通·历史] ${p[0]}~${p[1]} 这次没拉成：${String(why).slice(0, 120)}`);
  }

  /* 交回来了：下载、核对天数、存库。少了天数的也先存下，但这一份不算完，隔一阵再拉（最多三次，免得平台真缺一天时没完没了） */
  async function take(p, j, key) {
    key = String(key || '-');
    if (j.err) { fail(p, key, j.err); return { ok: false }; }
    if (st.done[p[0]]) { back(p, key); keep(); return { ok: true, rows: 0, last: p[1] }; } /* 两台一起交的，后到的不用再存 */
    let r; try { r = await save(j, p); } catch (e) { fail(p, key, e.message); return { ok: false }; }
    const want = Math.round((Date.parse(p[1]) - Date.parse(p[0])) / 864e5) + 1;
    if (r.days < want && (st.n || 0) < 3) { fail(p, key, `${want} 天里只有 ${r.days} 天有数`); return { ok: true, rows: r.rows, added: r.added, updated: r.updated, last: p[1] }; }
    back(p, key); st.done[p[0]] = { to: p[1], rows: r.rows, days: r.days, spend: r.spend, at: clock() }; st.last = clock(); st.n = 0; st.wait = 0; st.err = ''; st.good[key] = clock(); delete st.no[key]; keep();
    log(`[推广通·历史] ${p[0]}~${p[1]} 存好了：${r.rows} 行、${r.days} 天、花费 ${r.spend} 元（还剩 ${left().length} 份）`);
    return { ok: true, rows: r.rows, added: r.added, updated: r.updated, last: p[1] };
  }

  /* 给驾驶舱用：全补完了就是 null；没补完时说清进度，miss = 看的这一段里有还没补到的 */
  function progress(from, to) { const L = left(); return L.length && usable() ? { done: PIECES.length - L.length, total: PIECES.length, miss: L.some(p => p[0] <= to && p[1] >= from) } : null; }
  return { need, match, take, progress, state: () => st };
}

module.exports = { createTgtHist, PIECES };
