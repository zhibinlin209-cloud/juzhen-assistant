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
      let R; try { R = await d.rows(T.name, 40); } catch (e) { errs.push(T.name + '：' + String(e.message || e).slice(0, 60)); continue; }
      for (const f of (R && R.rows) || []) {
        if (typeof f['发布日期'] !== 'number') continue;
        const like = maxOf(f, T.like), fav = maxOf(f, T.fav), share = maxOf(f, T.share), cmt = maxOf(f, T.cmt), views = maxOf(f, T.views);
        const eng = (like || 0) + (fav || 0) + (share || 0) + (cmt || 0);
        items.push({ plat: T.plat, acc: String(T.acc.map(c => f[c]).find(Boolean) || '').trim(), title: titleOf(f['标题(供AI读取)'] || f['标题']), ds: bjDate(f['发布日期']), views, like, fav, share, cmt, eng, er: views ? Math.round(eng / views * 1000) / 10 : null, boosted: String(f['投流状态'] || '') === '已投流' });
      }
    }
    cache = { at: Date.now(), items, err: errs.join('；') }; loading = null; return cache;
  })().catch(e => { loading = null; throw e; });
  return loading;
}

async function ranks(u, d) {
  const y = bjDate(Date.now() - 864e5); let to = String(u.searchParams.get('to') || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to > y) to = y;
  const C = await contentItems(d);
  const pick = n => { const a = addDay(to, -(n - 1)); const L = C.items.filter(x => x.ds >= a && x.ds <= to); return { views: L.filter(x => x.views !== null).sort((p, q) => q.views - p.views).slice(0, 60), eng: L.filter(x => x.eng > 0).sort((p, q) => q.eng - p.eng).slice(0, 60) }; };
  return { ok: true, end: to, day: pick(1), week: pick(7), month: pick(30), at: C.at, err: C.err };
}

async function handle(name, u, d) {
  if (name === 'hello') return { ok: true, msg: '营销部接口正常' };
  if (name === 'ranks') return ranks(u, d);
  return null;
}

module.exports = { handle };
