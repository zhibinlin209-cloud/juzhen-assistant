/* 投流 Agent · 开一轮的「准备包」（林总 12-19 凌晨：「我告诉你这一次投哪家店，你把基础数据、选词等所有前期准备全部完成，直到新建计划开始；
 * 素材可以从飞书现有的数据去选；月预算、日预算这种要我定夺的让我来定。前面做得越细越好：全人群、竞对分析没做好，后面的计划肯定不对」）。
 * 顺序照课程 0→1 推广前八步（tlcourse.js a1–a8）：定目标 → 圈人群 → 查竞对 → 查自己 → 找词 → 选词 → 内容和达人 → 分预算，最后出建计划清单（b2、b3）。
 * 每一步分三块：系统已经查到的（auto）、还缺什么、去哪补（gap：插件去抓 / 店长问 / 人在后台看）、要林总拍板的（decide）。
 * 只读现成的数（抖音来客生意经、本地推、美团经营宝、团购、桌访、聚光、小红书品牌词、飞书内容表、门店日报），不往平台发任何请求；
 * 聚光「以词推词」查候选词的月搜索量和参考出价要插件去读（tl.js need/ingest 的 prep，林总点了才读一次）。
 * 课堂参考数字只当参考摆出来（标「课堂参考」），不当默认值、不当停投线。只给老板。 */
'use strict';
const { canon, RULES, BRAND, CLOSED } = require('./adfx');
const TB = require('./tlboard');

const bj = (k = 0) => new Date(Date.now() + 8 * 3600e3 + k * 864e5).toISOString().slice(0, 10);
const addD = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;
const pct = (a, b) => (a == null || b == null || !b) ? null : r1(a / b * 100);
const safe = async (f, d) => { try { const v = await f(); return v == null ? d : v; } catch (e) { return d; } };
const CITY = ['深圳', '广州', '珠海', '惠州', '佛山'];

/* 门店 → 城市、商圈词（照 adfx 的认店规则：第一个写法就是商圈的叫法） */
function placeOf(s) {
  const city = CITY.find(c => s.startsWith(c)) || '';
  const r = RULES.find(x => x[1] === s); let area = r ? r[0].source.split('|')[0].replace(/[\\^$()?*+.[\]]/g, '') : s.replace(city, '').replace(/店$/, '');
  if (/HOP/i.test(area)) area = '前海'; if (/玖洲/.test(area)) area = '玖洲道'; if (/水东/.test(area)) area = '水东街';
  return { city, area };
}

/* 候选词：课程 a5「候选先凑到 20–30 个：城市美食、地标原词、地标＋美食、商圈＋品类、菜品、夜宵聚餐、品牌和竞对」 */
function seedWords(s, dyWords, xhsWords, dishes) {
  const { city, area } = placeOf(s), L = [], seen = new Set();
  const mineRe = (RULES.find(x => x[1] === s) || [/$^/])[0], other = q => RULES.some(([re, st]) => st !== s && re.test(q)) && !mineRe.test(q); /* 带别的店名、商圈的词（比如水东街店）不进这家店的词表 */
  const add = (q, kind, src, extra) => { q = String(q || '').trim(); if (!q || q.length > 20 || seen.has(q) || other(q)) return; seen.add(q); L.push(Object.assign({ q, kind, src }, extra || {})); };
  add(city + '美食', '城市美食', '课程五类词'); add(area, '地标原词', '课程五类词'); add(area + '美食', '地标＋美食', '课程五类词');
  for (const c of ['粤菜', '海鲜', '大排档', '夜宵', '宵夜', '聚餐', '附近吃什么']) add(area + c, /夜宵|宵夜|聚餐/.test(c) ? '夜宵聚餐' : c === '附近吃什么' ? '地标＋美食' : '商圈＋品类', '课程五类词');
  add(city + '大排档', '城市美食', '课程五类词'); add(city + '夜宵', '夜宵聚餐', '课程五类词');
  for (const d0 of (dishes || []).slice(0, 4)) { const d = String(d0).replace(/^(yes|YES)[!！\s]*/i, '').replace(/^\d+年/, '').trim(); if (!d) continue; add(d, '菜品', '这家店卖得好的菜'); add(area + d, '菜品', '这家店卖得好的菜'); }
  add('yes也是大排档', '品牌', '品牌词'); add('也是大排档' + area, '品牌', '品牌词');
  for (const w of (xhsWords || []).slice(0, 12)) add(w.q, BRAND.test(w.q) ? '品牌' : '商圈＋品类', '小红书品牌词搜索（已在读）', { xhsDay: w.v && w.days ? Math.round(w.v / w.days) : null });
  for (const w of (dyWords || []).slice(0, 15)) add(w.q, BRAND.test(w.q) ? '品牌' : w.store ? '地标＋美食' : '商圈＋品类', '抖音生意经搜索词榜单（顾客原话）', { dyPv: w.pv, dyClick: w.click, dyPay: w.pay });
  return L;
}

/* 课程 a6：按日预算选量级（老师讲的经验，课堂参考） */
const TIER = [{ lo: 100, hi: 200, v: '月搜 5000–8000 的词' }, { lo: 300, hi: 500, v: '月搜 3 万左右的词，最多 3–5 万' }, { lo: 1000, hi: 1e9, v: '可以碰月搜 10 万的词' }];
const tierOf = day => day == null ? null : (TIER.find(t => day >= t.lo && day <= t.hi) || (day < 100 ? { v: '日预算不到 100 元：课上没讲这一档，先投小词' } : day < 300 ? TIER[0] : day < 1000 ? TIER[1] : TIER[2]));

async function prep(store, src, dec) {
  const s = canon(store); if (!TB.STORES.includes(s) || CLOSED.test(s)) return { ok: false, error: '门店不在名单里（已闭店的不做）' };
  const Y = bj(-1), A = addD(Y, -29), P0 = addD(A, -30), P1 = addD(A, -1), { city, area } = placeOf(s);
  const [dy, xhs] = await Promise.all([safe(() => TB.board({ store: s, plat: 'dy', unit: 'day' }, src), null), safe(() => TB.board({ store: s, plat: 'xhs', unit: 'day' }, src), null)]);
  const ops = await safe(() => src.ops && src.ops.rangeData(A, Y, 'custom'), null), opsRow = ops ? (ops.rows || []).find(r => canon(r.store) === s) : null;
  const zfL = await safe(() => src.zf && src.zf.range(A, Y), null), zfName = zfL ? (zfL.storeList || []).find(n => canon(n) === s) : '';
  const zfS = zfName ? await safe(() => src.zf.range(A, Y, zfName), null) : null;
  const tu = await safe(() => src.tuan && src.tuan.range(A, Y), null), tuS = tu ? (tu.stores || []).find(x => canon(x.store) === s) : null;

  /* ---------- 抖音漏斗（近 30 天，生意经门店日报）---------- */
  const sum30 = f => { if (!dy || !dy.series) return { v: null, n: 0 }; let v = 0, n = 0; for (const r of dy.series) if (r[f] && r[f].v != null) { v += r[f].v; n += r[f].n; } return n ? { v, n } : { v: null, n: 0 }; };
  const D = {}; for (const f of ['uv', 'clickUv', 'payUser', 'payCnt', 'payAmt', 'verCnt', 'verNew', 'verOld', 'refCnt', 'intCnt']) D[f] = sum30(f);
  const dyFun = { days: D.uv.n, steps: [['门店页访问人数', D.uv.v], ['点商品的人', D.clickUv.v], ['下单的人', D.payUser.v], ['卖出的券', D.payCnt.v], ['核销的券', D.verCnt.v]],
    rates: { 访问到点商品: pct(D.clickUv.v, D.uv.v), 访问到下单: pct(D.payUser.v, D.uv.v), 核销率: pct(D.verCnt.v, D.payCnt.v), 新客占核销: pct(D.verNew.v, D.verNew.v == null ? null : (D.verNew.v || 0) + (D.verOld.v || 0)), 退款率: pct(D.refCnt.v, D.intCnt.v) },
    peer: dy && dy.peer || null, aov: D.payCnt.v ? r2(D.payAmt.v / D.payCnt.v) : null };
  /* ---------- 美团漏斗（经营宝：曝光 → 访问 → 购买，和商圈同行店均比）---------- */
  const j = opsRow && opsRow.jyb;
  const mtFun = j ? { days: j.days, steps: [['曝光人数', j.view, j.viewPeer], ['访问人数', j.visit, j.visitPeer], ['购买人数', j.buy, j.buyPeer]], rates: { 曝光到访问: pct(j.visit, j.view), 访问到购买: pct(j.buy, j.visit), 同行曝光到访问: pct(j.visitPeer, j.viewPeer), 同行访问到购买: pct(j.buyPeer, j.visitPeer) },
    times: { 曝光是同行几倍: j.viewPeer ? r1(j.view / j.viewPeer) : null, 购买是同行几倍: j.buyPeer ? r1(j.buy / j.buyPeer) : null } } : null;

  const dishes = ((zfS && zfS.dishAll) || []).filter(x => x.n >= 3).sort((a, b) => b.n - a.n).map(x => x.dish).slice(0, 6);
  const prods = (dy && dy.prod || []).slice(0, 8);
  const words = seedWords(s, dy && dy.words, xhs && xhs.words, dishes.length ? dishes : prods.map(p => String(p.name).replace(/[【\[].*?[】\]]|\d+人.*$|套餐|单人|双人/g, '').trim()).filter(x => x && x.length <= 6));
  const fetched = (dec && dec.kw && dec.kw.words) || null; /* 插件以词推词查回来的（月搜索、参考出价） */
  if (fetched) { const M = {}; for (const x of fetched) M[x.kw] = x; for (const w of words) { const x = M[w.q]; if (x) { w.monthpv = x.monthpv; w.bid = x.bid; } }
    for (const x of fetched.filter(x => x.rec && !words.find(w => w.q === x.kw)).sort((a, b) => (b.monthpv || 0) - (a.monthpv || 0)).slice(0, 25)) words.push({ q: x.kw, kind: BRAND.test(x.kw) ? '品牌' : '以词推词', src: '聚光以词推词：' + (x.from || ''), monthpv: x.monthpv, bid: x.bid }); }
  const day = dec ? dec.dayXhs : null, tier = tierOf(day);
  for (const w of words) { const v = w.monthpv; w.size = v == null ? '' : v >= 50000 ? '大词' : v >= 10000 ? '中词' : '小词'; }

  /* ---------- 素材：飞书三张内容表里这家店的笔记 / 视频（近 130 天），按小眼睛 / 播放排 ---------- */
  const P = await safe(async () => { const c = await Promise.all(['xhs', 'dym', 'dys'].map(k => TB._posts(src.rows, k))); return { L: [].concat(...c.map((x, i) => x.L.map(p => Object.assign({ plat: i ? (i === 1 ? '抖音矩阵号' : '抖音素人号') : '小红书' }, p)))), err: c.map(x => x.err).filter(Boolean).join('；') }; }, { L: [], err: '飞书没读到' });
  const mine = P.L.filter(p => p.store === s);
  const medOf = plat => { const v = mine.filter(p => p.plat.startsWith(plat) && p.views != null).map(p => p.views).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const mx = { 小红书: medOf('小红书'), 抖音: medOf('抖音') };
  const mats = mine.filter(p => p.views != null || p.eng).map(p => { const m = mx[p.plat.startsWith('小红书') ? '小红书' : '抖音']; return Object.assign({}, p, { title: String(p.title || '').replace(/^#+\s*标题\s*/, '').split(/#+\s*正文/)[0].trim().slice(0, 60), times: m && p.views != null ? r1(p.views / m) : null, er: p.views ? r1((p.eng || 0) / p.views * 100) : null, age: Math.round((Date.parse(Y) - Date.parse(p.ds)) / 864e5) + 1 }); })
    .sort((a, b) => (b.times || 0) - (a.times || 0) || (b.views || 0) - (a.views || 0)).slice(0, 30);

  /* ---------- 基线（课程 a1「先留一份没动过的基线」）---------- */
  const oe30 = dy && dy.series && dy.series.some(r => r.oe && r.oe.ok && r.oe.tot) ? dy.series.reduce((t, r) => t + (r.oe && r.oe.tot ? r.oe.tot.cost : 0), 0) : null; /* 认不出这家店的账户、或接口没数：给空，不当 0 */
  const jg30 = xhs && xhs.series && xhs.series.some(r => r.jg && r.jg.ok && r.jg.tot) ? xhs.series.reduce((t, r) => t + (r.jg && r.jg.tot ? r.jg.tot.cost : 0), 0) : null;
  const base = { from: A, to: Y, rev: opsRow && !opsRow.missing ? { total: Math.round(opsRow.total || 0), tables: opsRow.tables, perCap: opsRow.perCap ? Math.round(opsRow.perCap) : null, n: opsRow.n } : null,
    tuan: tuS ? { mt: tuS.c.mt, dp: tuS.c.dp, dy: tuS.c.dy } : null, oe: oe30 != null ? r2(oe30) : null, jg: jg30 != null ? r2(jg30) : null,
    dyUv: D.uv.v, xhsSearch: xhs && xhs.series ? xhs.series.reduce((t, r) => t + (r.sS && r.sS.v || 0), 0) : null };

  const bad = ((opsRow && opsRow.badText) || []).slice(0, 40).map(b => ({ text: String(b.text || b.t || '').slice(0, 200), src: b.p || '', star: b.star != null ? b.star : null, d: b.d || b.date || '' })).filter(b => b.text);
  const flat = v => Array.isArray(v) ? v.map(flat).filter(Boolean).join('、') : v && typeof v === 'object' ? String(v.dish || v.name || v.n || v.t || '') : String(v || ''); /* 桌访里菜、原因有的是数组、有的是对象 */
  const zfBad = ((zfS && zfS.recent) || []).slice(0, 20).map(r => ({ text: [r.di, r.ua, r.ud, r.cm].map(flat).filter(Boolean).join('；').slice(0, 160), sat: r.sat, d: r.b })).filter(b => b.text);
  const ch = zfS ? (zfS.CH || []).slice(0, 8) : [];

  /* ---------- 每一步：已查到 / 还缺 / 要拍板 ---------- */
  const st = {
    a1: { auto: ['门店', '基线'], gap: ['问店长：哪一段真的缺客、哪一段已经满座；到店的人多大、从哪来、几个人、什么场景', '午市、晚市、夜宵各几点到几点（不填就按课程默认 午 10–13、晚 16–20、周末到 21）', '首发日期'], decide: ['主目标（补哪一段的客人）', '首发日期'] },
    a2: { auto: ['新客从哪知道我们（桌访）', '抖音新客占核销', '抖音搜索词（顾客原话）'], gap: ['① 抖音指数 → 关键词人群分析（城市＋美食、城市＋旅游的地域、年龄、偏好指数）：插件还没接，要人查', '② 生意经 → 人群 → 新客特征：插件还没接', '③ 美团经营宝 → 顾客构成：现在只读了每周新老客，年龄性别来源地还没读', '④ 小红书灵犀：没有权限（一年广告费满 30 万才开），这一行标「缺」', '⑤ 生意经 → 行业竞争 → 城市趋势 → 客流分析：插件还没接'], decide: ['这家店是本地客为主、游客为主，还是混合（决定小红书信息流和搜索怎么分钱）'] },
    a3: { auto: ['美团商圈同行店均（曝光、访问、购买）'], gap: ['抖音指数区域指南和热门视频、生意经热点洞察和行业竞争榜、抖音门店页和美团点评的流失去向：插件还没接，要人看', '挑 1–2 家看深：主推、人均、套餐价、评论里夸什么担心什么（人看）', '搜商圈词，记带「广告」标的笔记是哪些品牌（人看）'], decide: ['对标哪 1–2 家'] },
    a4: { auto: ['抖音漏斗和核销率', '美团漏斗和同行比', '套餐', '差评原文（经营宝、桌访）', '保本线里能算的几项'], gap: ['近 7 天、30 天带来搜索最多和成交最多的视频（生意经 → 内容分析）：插件还没接', '从顾客端走一遍门店页：五图、营业时间、推荐菜（人看）', '单券毛利、佣金率、门店系数（门店确认；课堂参考：系数 新店 0.85、一般 0.70、老店 0.55）'], decide: ['主推菜和主推套餐', '保本线用的毛利、佣金、门店系数'] },
    a5: { auto: ['候选词（顾客原话 + 课程五类词 + 卖得好的菜）'], gap: ['每个词的月搜索量、参考出价：点「让插件去查词」，插件在聚光关键词规划工具里以词推词查一次', '小红书下拉联想、「大家都在搜」（人搜一遍截图）', '问顾客和店员第一句会搜什么（2–3 个起点词）'], decide: [] },
    a6: { auto: ['按日预算该选什么量级（课堂参考）'], gap: ['每个入选词定：计划、目标位次（首位 / 前三）、挂哪篇笔记'], decide: ['每个词：买 / 只做内容 / 暂缓'] },
    a7: { auto: ['飞书里这家店近 130 天的笔记、视频，按「比这家店平时高几倍」排'], gap: ['每条素材：给哪个客群、回答哪个顾虑、带哪个词、对应哪个套餐', '达人建档（账号、受众、报价、授权到哪天）', '缺素材的词先派人拍'], decide: ['用哪几条素材'] },
    a8: { auto: ['课程分钱比例'], gap: [], decide: ['这一轮月预算', '小红书日预算', '抖音日预算'] },
  };
  return { ok: true, store: s, city, area, Y, A, base, dyFun, mtFun, dyWords: (dy && dy.words || []).slice(0, 20), xhsWords: (xhs && xhs.words || []).slice(0, 20), syb: xhs && xhs.series ? xhs.series.slice(-30).filter(r => r.syb && r.syb.v != null).length : 0,
    zf: zfS ? { n: zfS.T && zfS.T.n, nw: zfS.T && zfS.T.nw, ch, rp: (zfS.RP || []).slice(0, 6), dishes: (zfS.dishes || []).slice(0, 8) } : null, bad, zfBad, prods, dishes, words, tier, TIER, mats, matErr: P.err, matN: mine.length, peers: dyFun.peer, steps: st,
    kw: dec && dec.kw ? { at: dec.kw.at, n: (dec.kw.words || []).length, req: dec.kw.req || 0, err: dec.kw.err || '' } : null };
}

/* 课程 a8 分预算、b2 b3 建计划：照林总拍板的数算一份建计划清单（只算，投手在后台建） */
function plan(dec, words, mats) {
  const d = dec || {}, out = { xhs: [], dy: [], warn: [] }, xd = +d.dayXhs || 0, dd = +d.dayDy || 0;
  if (!d.month) out.warn.push('月预算还没定');
  if (xd) {
    const local = d.crowd === '本地客为主' ? [0.5, 0.6] : d.crowd === '游客为主' ? [0.3, 0.4] : null; /* 小红书：本地客 信息流:搜索 5:5–6:4；游客 3:7–4:6 */
    const fr = local ? local : [0.4, 0.5];
    const feed = Math.round(xd * (fr[0] + fr[1]) / 2), search = xd - feed;
    const buy = (words || []).filter(w => (d.wd || {})[w.q] === '买');
    const big = buy.filter(w => w.size === '大词' || w.size === '中词'), small = buy.filter(w => w.size === '小词' || !w.size);
    out.xhs.push({ name: '信息流 · 互动', budget: feed, how: '营销诉求「产品种草」；目标互动量；关掉搜索快投；智能定向；先全国不限，后面收到目标省市', mats: true });
    if (big.length) out.xhs.push({ name: '搜索 SOC · 大词包', budget: Math.round(search * (small.length ? 0.6 : 1)), how: '手动出价；点击份额 SOC（首位或前三）；只开精准匹配；出价先略高于市场价抢位', words: big.map(w => w.q) });
    if (small.length) out.xhs.push({ name: '搜索 SOC · 小词包', budget: search - (big.length ? Math.round(search * 0.6) : 0), how: '同上；大词和小词不放一个计划，不然大词把小词的钱吃光', words: small.map(w => w.q) });
    if (!buy.length) out.warn.push('还没有词标「买」，搜索计划先不排');
    if (!local) out.warn.push('本地客还是游客没定：信息流和搜索先按 4:6 到 5:5 的中间算，定了再改');
    out.xhs.push({ name: '搜索点击 · 补量（可选）', budget: null, how: '抢前三以外的机会，和 SOC 分开记；钱从搜索那一份里出，加起来不能超' });
  }
  if (dd) {
    out.dy.push({ name: '标准推广 · 互动', budget: Math.round(dd * 0.55), how: '前 3 天全国互动筛素材；关掉定向拓展、关掉智选素材、自己勾这一组素材；第 4–10 天好素材转本地' });
    out.dy.push({ name: '全域推广', budget: dd - Math.round(dd * 0.55), how: '有历史参考实际成交 ROI 手动设目标；第一次没基准可以自动出价先跑 2–3 天，每 30–60 分钟看消耗再转手动；AI 动态创意不要开' });
  }
  out.mats = (mats || []).filter(m => (d.md || {})[m.url || m.title] === '用').map(m => ({ plat: m.plat, title: m.title, url: m.url }));
  out.note = '比例照课程：小红书本地客 信息流:搜索 5:5–6:4、游客 3:7–4:6；抖音 标准:全域 课堂常见 6:4–5:5（这里取中间）。建计划在后台人点，系统不建。建计划那一刻每个词的大盘价要记下来（盯盘的基准）。';
  return out;
}

module.exports = { prep, plan, placeOf, seedWords, tierOf, TIER };
