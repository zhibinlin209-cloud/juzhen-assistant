/* 小红书品牌词搜索量（洛琳 12-08，林总同意每天读一次）：插件在林总登录的聚光「关键词规划工具」页面里读
 *   1) 关键词推荐（以词推词）：用 也是大排档 / yes也是大排档 / yes大排档 / YES大排档 找出所有带品牌名的词和它们的「月搜索指数」
 *   2) 关键词洞察·按天分布：每个品牌词每天的搜索量（第一次补 365 天，之后每天补最近 7 天）
 * 存 data/xhskw/日期.json（{ day, words: { 词: 当天搜索量 } }）和 data/xhskw/state.json（月搜索指数、状态）。只读，不碰投放。 */
const fs = require('fs'), path = require('path');
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, k) => ymd(Date.parse(d + 'T00:00:00+08:00') + k * 864e5);
const SEEDS = ['也是大排档', 'yes也是大排档', 'yes大排档', 'YES大排档'];
const BRAND = /也是大排档|yes\s*大排档|大排档\s*yes/i;

function createXhsKw({ dataDir, log }) {
  const DIR = path.join(dataDir, 'xhskw'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const SF = path.join(DIR, 'state.json'); let st = {}; try { st = JSON.parse(fs.readFileSync(SF, 'utf8')); } catch (e) { }
  const save = () => { try { fs.writeFileSync(SF, JSON.stringify(st)); } catch (e) { } };
  const file = d => path.join(DIR, d + '.json'); const has = d => fs.existsSync(file(d));
  const day = d => { try { return JSON.parse(fs.readFileSync(file(d), 'utf8')); } catch (e) { return null; } };
  const anyDay = () => fs.readdirSync(DIR).some(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
  // 要不要拉：北京时间 9 点后、昨天还没有才拉；一天最多试 4 次，没拿到隔 1 小时
  function need(force) {
    const now = Date.now(), bj = new Date(now + 8 * 3600e3), today = ymd(now), y = addDays(today, -1);
    if (!force && bj.getUTCHours() < 9) return { ok: true, need: false, why: '北京时间 9 点以后再拉' };
    if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; st.failAt = 0; }
    if (!force && has(y)) return { ok: true, need: false, why: '昨天的小红书品牌词搜索量已经有了' };
    if (!force && st.tries >= 4) return { ok: true, need: false, why: '今天已经试了 4 次' };
    if (!force && st.failAt && now - st.failAt < 60 * 60e3) return { ok: true, need: false, why: '上次没拿到，1 小时后再试' };
    return { ok: true, need: true, from: addDays(y, anyDay() ? -6 : -364), to: y, seeds: SEEDS };
  }
  function ingest(j) {
    const today = ymd(Date.now()); if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; } st.tries = (st.tries || 0) + 1;
    if (j.err) { st.failAt = Date.now(); st.err = String(j.err).slice(0, 200); save(); log('[小红书品牌词] 插件没拉到：' + st.err); return { ok: false, login: /登录/.test(st.err) }; }
    const month = {}; for (const w of j.words || []) { const q = String(w.q || '').slice(0, 40); if (q && BRAND.test(q)) month[q] = +w.monthpv || 0; }
    const by = {}; for (const [q, L] of Object.entries(j.days || {})) { if (!BRAND.test(q)) continue; for (const [d, v] of Object.entries(L || {})) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue; (by[d] = by[d] || {})[q.slice(0, 40)] = +v || 0; } }
    const days = Object.keys(by).sort();
    for (const d of days) { const old = day(d); try { fs.writeFileSync(file(d), JSON.stringify({ day: d, at: Date.now(), words: Object.assign({}, old && old.words, by[d]) })); } catch (e) { } }
    if (Object.keys(month).length) { st.month = month; st.monthAt = Date.now(); }
    const y = addDays(today, -1);
    if (!by[y]) { st.failAt = Date.now(); st.err = `聚光里还没有 ${y} 的搜索量`; save(); return { ok: true, text: `存了 ${days.length} 天，昨天的还没出` }; }
    st.failAt = 0; st.err = ''; st.okAt = Date.now(); save();
    log(`[小红书品牌词] 入库 ${days[0]}~${days[days.length - 1]} 共 ${days.length} 天、${Object.keys(month).length} 个词；昨天合计 ${Object.values(by[y]).reduce((a, b) => a + b, 0)}`);
    return { ok: true, text: `${days.length} 天、${Object.keys(month).length} 个品牌词` };
  }
  const status = () => ({ okAt: st.okAt || 0, err: st.err || '', month: st.month || {}, monthAt: st.monthAt || 0, last: (fs.readdirSync(DIR).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().pop() || '').slice(0, 10) });
  return { need, ingest, day, status, addDays, ymd };
}
module.exports = { createXhsKw };
