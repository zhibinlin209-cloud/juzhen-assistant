/* 搜阅比（林总 2026-12-18，爆传投流课第二天定的）：小红书种草效率 = 品牌词搜索量 ÷ 我们自己笔记的阅读量（小眼睛）。
 *   - 搜索量：聚光关键词规划工具里各品牌词每天的搜索次数（bot/lib/xhskw.js 已经每天在拉）。
 *   - 阅读量：飞书「小红书矩阵号-数据」里这一段发布的笔记的小眼睛加起来。小眼睛是每篇的累计数，不是每天的，
 *     所以只能按周、按月算，算不了每天的。
 *   - 老师用的是小红书灵犀后台的「阅读总量」（平台上所有相关内容），我们没有灵犀，只算自己登记的笔记，
 *     所以这个数只能自己和自己比，不能拿去和别人家的比。
 * 规矩（和驾驶舱别处一样）：哪一段的数没收全就不算，写明为什么；没有数就是没有，不写成 0。
 * 纯函数，不读数据、不 require 别的模块；演示版 demo-ads.js 用同一份。 */
'use strict';

const num = v => { if (v === null || v === undefined || v === '') return null; const s = String(v).replace(/[,\s，]/g, ''); const w = s.match(/^([\d.]+)[万wW]$/); const n = w ? +w[1] * 1e4 : Number(s); return isFinite(n) ? n : null; };
const bjDate = ms => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
const add = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const md = d => d.slice(5).replace('-', '/');

/* 飞书「小红书矩阵号-数据」的行 → [{ ds 发布日期, views 小眼睛（没填是 null）}] */
function notesFromRows(rows) {
  const out = [];
  for (const f of rows || []) {
    if (!f || typeof f['发布日期'] !== 'number') continue;
    const v = ['小眼睛(自动)', '小眼睛'].map(c => num(f[c])).filter(x => x !== null);
    out.push({ ds: bjDate(f['发布日期']), views: v.length ? Math.max(...v) : null });
  }
  return out;
}

/* o = { notes, day(d) → { words: { 词: 次数 } } | null, last 搜索量最新到哪天, first 笔记最早读到哪天, unit: 'week' | 'month' } */
function syb(o) {
  const unit = o.unit === 'month' ? 'month' : 'week', last = o.last, notes = o.notes || [];
  if (!last) return { ok: true, none: true, unit };
  const P = [];
  if (unit === 'week') for (let i = 7; i >= 0; i--) { const b = add(last, -7 * i), a = add(b, -6); P.push({ from: a, to: b, label: md(a) + '–' + md(b) }); }
  else { const [y0, m0] = last.split('-').map(Number); for (let i = 3; i >= 0; i--) { let y = y0, m = m0 - i; while (m < 1) { m += 12; y--; } const a = `${y}-${String(m).padStart(2, '0')}-01`, end = add(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1); P.push({ from: a, to: end < last ? end : last, label: `${y !== y0 ? y + ' 年 ' : ''}${m} 月${end > last ? '（到 ' + +last.slice(8) + ' 日）' : ''}` }); } }
  const per = P.map(p => {
    const len = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 864e5) + 1;
    let s = 0, sn = 0; for (let x = p.from; x <= p.to; x = add(x, 1)) { const D = o.day(x); if (!D) continue; sn++; for (const v of Object.values(D.words || {})) s += +v || 0; }
    const L = notes.filter(x => x.ds >= p.from && x.ds <= p.to), F = L.filter(x => x.views !== null), reads = F.reduce((t, x) => t + x.views, 0);
    const r = { from: p.from, to: p.to, label: p.label, days: len, search: sn ? s : null, sn, n: L.length, nv: F.length, reads: F.length ? reads : null, ratio: null, per: null, why: '' };
    /* 先不算的几种情况，按这个顺序写原因 */
    if (o.first && p.from < o.first) r.why = '笔记只读得到最近 130 天，这一段不全';
    else if (!sn) r.why = '这一段没有搜索量的数';
    else if (sn < len * 0.8) r.why = `搜索量只有 ${sn}/${len} 天有数`;
    else if (!L.length) r.why = '这一段没有登记发布的笔记';
    else if (F.length * 2 < L.length) r.why = `${L.length} 篇里只有 ${F.length} 篇填了小眼睛`;
    else if (!reads) r.why = '填的小眼睛加起来是 0';
    if (!r.why) { r.ratio = Math.round(s / reads * 10000) / 100; /* 百分比，两位小数 */ r.per = s ? Math.round(reads / s * 10) / 10 : null; /* 多少次阅读带来 1 次搜索 */ }
    return r;
  });
  /* 和上一段比：两段都算得出来才比 */
  for (let i = 1; i < per.length; i++) { const a = per[i], b = per[i - 1]; a.chg = a.ratio !== null && b.ratio !== null && b.ratio > 0 ? Math.round((a.ratio - b.ratio) / b.ratio * 1000) / 10 : null; }
  return { ok: true, unit, last, periods: per };
}

/* 飞书那张表 10 分钟读一次就够（和营销部接口一样）；load 由外面给（web.js 传 core.mktRows），这里只管记着 */
let C = { at: 0, notes: null }, loading = null;
async function getNotes(load) {
  if (C.notes && Date.now() - C.at < 10 * 60e3) return C.notes;
  if (loading) return loading;
  loading = (async () => { const R = await load(); C = { at: Date.now(), notes: notesFromRows((R && R.rows) || []) }; loading = null; return C.notes; })().catch(e => { loading = null; throw e; });
  return loading;
}

module.exports = { syb, notesFromRows, getNotes, add, bjDate };
