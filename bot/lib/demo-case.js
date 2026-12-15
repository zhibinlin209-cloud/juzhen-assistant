/* EP03 案例链路演示（林总 12-15：第三条宣传视频 + 6980 元标准驾驶舱的样板）
   网址 /cockpit/demo/case（公开、不用登录），页面 bot/cockpit/case.html，数据 /cockpit/demo/api/case。
   和其他 demo-*.js 一样：一律不读真实数据模块、不读 data/。
   数据分三种，页面上每一块都要标清楚：
   - real：江南西那条抖音图文的作品后台累计数、两笔 DOU+ 记录 —— 林总 12-15 在任务书里给的数，原样写在下面 CASE 里
   - demo：营业额、参照店、每天的走势、发布后 24 小时快照、爆款库、其他作品 —— 全是编的（营业额是私密数据，公开页面不放真的）
   - fn：还没上线、只在这里演示的功能（AI 潜力评分、待投放审核、AI 经营决策卡）
   以后拿到这条作品的真实标题、作品号、发布日期、两笔 DOU+ 的日期，只改 CASE 最上面几行。 */
'use strict';
const W = require('./demo-world');
const { seed, noise, r0, addDays, dates, wd } = W;

const CASE = {
  id: 'DY-JNX-1112', /* 案例编号（贯穿五个模块）；真实作品号拿到后填 itemId */
  itemId: '',
  brand: 'YES也是大排档',
  store: '广州江南西店',
  title: '江南西这家大排档，宵夜被朋友问爆了', /* 待林总给真实标题 */
  plat: '抖音', form: '图文', acct: 'YES也是大排档·广州',
  pub: '2026-11-12', /* 待核实：真实发布日期 */
  real: { play: 488000, like: 15000, share: 12000, cmt: 1240, fav: 575, shareRate: 2.4, likeRate: 3.06, recRate: 96.6 },
  realSrc: '抖音作品后台截图（林总 12-15 提供）',
  /* 两笔 DOU+：任务书原数。花费、播放、分享都是这笔订单带来的，已经包含在作品累计里，不能再往上加 */
  douplus: [
    { no: 1, day: 1, cost: 1585.39, play: 75725, share: 6584 },
    { no: 2, day: 4, cost: 715, play: 33050, share: 2417 },
  ],
  dpCheck: '两笔订单是否独立、是否都投的这条作品：抖+ 接口还没接通，暂按截图录入，待在 DOU+ 订单页核对订单号和作品号',
};
const P = CASE.pub;
const DAYS = 30; /* 发布后观察 30 天 */

/* ---------- 每天的传播：按真实累计数拆成每天（拆法是编的） ---------- */
function spread(total, w) { const s = w.reduce((a, b) => a + b, 0); const out = w.map(x => Math.floor(total * x / s)); let left = total - out.reduce((a, b) => a + b, 0); for (let i = 0; left > 0; i = (i + 1) % out.length, left--) out[i]++; return out; }
const PW = Array.from({ length: DAYS }, (_, t) => { const base = [21300, 52000, 88000, 71000, 60000, 46000, 31000][t]; return base != null ? base : 26000 * Math.pow(0.82, t - 6) + 600; });
const dpOn = Array.from({ length: DAYS }, () => ({ cost: 0, play: 0, share: 0 }));
for (const o of CASE.douplus) { /* 每笔分 3 天跑完 */ for (const [k, f] of [[0, 0.45], [1, 0.35], [2, 0.2]]) { const t = o.day + k; dpOn[t].cost += o.cost * f; dpOn[t].play += r0(o.play * f); dpOn[t].share += r0(o.share * f); } }
const play = spread(CASE.real.play, PW);
const shareW = PW.map((x, t) => x * (t < 6 ? 1.15 : 0.8));
const share = spread(CASE.real.share, shareW), like = spread(CASE.real.like, PW.map((x, t) => x * noise(0.08, 'lk', t))), cmt = spread(CASE.real.cmt, PW.map((x, t) => x * noise(0.15, 'cm', t))), fav = spread(CASE.real.fav, PW);

/* ---------- 营业额（DEMO）：江南西 + 3 家参照店 ---------- */
const REFS = [{ id: 'r1', name: '参照店 A · 广州', b: 31000 }, { id: 'r2', name: '参照店 B · 广州', b: 24000 }, { id: 'r3', name: '参照店 C · 佛山', b: 22000 }];
const WK = [1.24, 0.84, 0.86, 0.9, 0.96, 1.16, 1.32];
const drift = d => 1 + (Date.parse(d) - Date.parse(P)) / 864e5 * 0.0006; /* 大家一起的季节小涨 */
const lift = t => t < 2 ? 0 : t < 5 ? 0.04 * (t - 1) : t < 13 ? 0.14 - (t - 5) * 0.004 : Math.max(0.05, 0.108 - (t - 13) * 0.0035);
const tOf = d => Math.round((Date.parse(d) - Date.parse(P)) / 864e5);
function revJ(d) { const t = tOf(d); return r0(27500 * WK[wd(d)] * drift(d) * noise(0.045, 'jnx', d) * (1 + (t >= 0 && t < DAYS ? lift(t) : 0))); }
function revR(r, d) { return r0(r.b * WK[wd(d)] * drift(d) * noise(0.05, r.id, d)); }
/* 门店页访问、团购核销（DEMO）：跟着传播走，比营业额早 1–2 天 */
function visit(d) { const t = tOf(d); const b = 420 * WK[wd(d)] * noise(0.08, 'uv', d); return r0(b + (t >= 0 && t < DAYS ? play[t] * 0.0042 : 0)); }
function tuanJ(d) { const t = tOf(d); return r0(38 * WK[wd(d)] * noise(0.1, 'tj', d) * (1 + (t >= 1 && t < DAYS ? lift(t + 1) * 1.6 : 0))); }

const DAILY = dates(addDays(P, -42), addDays(P, DAYS - 1)).map(d => {
  const t = tOf(d), on = t >= 0 && t < DAYS;
  return { d, t, play: on ? play[t] : 0, like: on ? like[t] : 0, share: on ? share[t] : 0, cmt: on ? cmt[t] : 0, fav: on ? fav[t] : 0,
    dpCost: on ? Math.round(dpOn[t].cost * 100) / 100 : 0, dpPlay: on ? dpOn[t].play : 0, rev: revJ(d), uv: visit(d), tuan: tuanJ(d), refs: REFS.map(r => revR(r, d)) };
});

/* ---------- 发布后 24 小时快照（投放前能看到的数，DEMO）：AI 潜力评分只用这些 ---------- */
const PRE = { asOf: P + ' 次日 10:00（发布后 24 小时）', play: 21300, like: 980, share: 612, cmt: 88, fav: 31, rec: 93.4, fin: 41,
  base: { shareRate: 0.6, likeRate: 2.1, cmtRate: 0.18, rec: 71, fin: 28, play24: 3200 } };
function score(m, base) {
  const r = (a, b) => a / b;
  const items = [
    { k: '分享率', v: +(m.share / m.play * 100).toFixed(2), u: '%', base: base.shareRate, w: 30, why: '分享 = 愿意推荐给朋友，最接近「想去吃」' },
    { k: '点赞率', v: +(m.like / m.play * 100).toFixed(2), u: '%', base: base.likeRate, w: 20, why: '内容本身受不受欢迎' },
    { k: '评论率', v: +(m.cmt / m.play * 100).toFixed(2), u: '%', base: base.cmtRate, w: 10, why: '有没有人问地址、问价格' },
    { k: '推荐页流量占比', v: m.rec, u: '%', base: base.rec, w: 15, why: '平台在不在主动推它' },
    { k: '图文看完率', v: m.fin, u: '%', base: base.fin, w: 10, why: '看完才会记住店名' },
    { k: '24 小时播放', v: m.play, u: '', base: base.play24, w: 15, why: '起量速度，比账号平时快多少' },
  ];
  for (const x of items) { const k = r(x.v, x.base); x.x = +k.toFixed(1); x.pts = Math.round(x.w * Math.min(1, k / 3)); }
  return { total: items.reduce((a, x) => a + x.pts, 0), items };
}
const PRE_SCORE = score(PRE, PRE.base);

/* ---------- 爆款库（DEMO 示意，非真实账号） ---------- */
const HOT = [
  { id: 'h1', title: '广州宵夜｜凌晨一点还要排队的大排档', acct: '湾区美食地图', plat: '抖音', form: '图文', play: 1260000, like: 48000, share: 31000, cmt: 3900, kw: ['广州宵夜', '大排档', '排队'], angle: '宵夜 + 排队场面' },
  { id: 'h2', title: '本地人带路：海珠这家镬气小炒人均 80', acct: '广州探店日记', plat: '抖音', form: '视频', play: 830000, like: 26000, share: 9800, cmt: 2100, kw: ['镬气', '人均80', '本地人'], angle: '本地人视角 + 价格锚点' },
  { id: 'h3', title: '朋友来广州，我只带他吃这一家', acct: '阿七的饭桌', plat: '抖音', form: '图文', play: 2140000, like: 71000, share: 52000, cmt: 6100, kw: ['朋友来广州', '必吃', '聚餐'], angle: '「带朋友去」= 天然分享动机' },
  { id: 'h4', title: '大排档菜单避雷：这 5 道一定要点', acct: '周末去哪吃', plat: '小红书', form: '图文', play: 410000, like: 18000, share: 6200, cmt: 1500, kw: ['避雷', '必点', '大排档'], angle: '清单 + 避雷' },
  { id: 'h5', title: '下班第一站｜一锅砂锅粥治好周一', acct: '下班去吃宵夜', plat: '抖音', form: '视频', play: 560000, like: 21000, share: 4300, cmt: 900, kw: ['下班', '砂锅粥', '治愈'], angle: '情绪 + 单品' },
  { id: 'h6', title: '广州人从小吃到大的老字号大排档', acct: '吃货小鹿', plat: '小红书', form: '图文', play: 290000, like: 12000, share: 3900, cmt: 760, kw: ['老字号', '广州', '从小吃到大'], angle: '情怀 + 老字号' },
  { id: 'h7', title: '江南西夜市旁边，这家炒蟹被问爆了', acct: '晚风小食堂', plat: '抖音', form: '图文', play: 970000, like: 33000, share: 24000, cmt: 2800, kw: ['江南西', '炒蟹', '问爆'], angle: '商圈词 + 「被问爆」' },
  { id: 'h8', title: '一个人也能吃的大排档小份菜', acct: '芒果不吃芒果', plat: '小红书', form: '图文', play: 180000, like: 9000, share: 1300, cmt: 420, kw: ['一人食', '小份菜'], angle: '新人群：一人食' },
].map(h => Object.assign(h, { shareRate: +(h.share / h.play * 100).toFixed(2), likeRate: +(h.like / h.play * 100).toFixed(2) }));
const TOPIC = { from: ['h3', 'h7'], name: '「带朋友去」+ 江南西商圈', why: ['h3 分享率 2.43%，是同类均值 4 倍：「带朋友去」让人愿意转发', 'h7 用商圈词「江南西」+「被问爆」，搜商圈的人能刷到', '两条都是图文：门店有现成菜品图，当天就能发'], plan: { store: CASE.store, form: '图文 6–9 张', hook: '封面一句话：朋友来广州我只带他来这', must: ['店名和「江南西」写进标题', '第 2 张放招牌菜 + 价格', '最后一张放地址和营业到几点'] } };

/* ---------- 内容监控：同一时期的其他作品（DEMO） ---------- */
const OTHERS = [
  ['DY-HZ-1109', '惠州水东街｜海鲜大排档人均 90', '惠州水东街店', '抖音', '视频', '2026-11-09', 'h1', 18400, 410, 96, 22, 38, 81, 0.31],
  ['XHS-SZ-1110', '华强北下班聚餐，这家不用排队', '深圳华强北店', '小红书', '图文', '2026-11-10', 'h4', 9600, 520, 70, 41, 62, 58, 0.62],
  ['DY-SZ-1111', '深圳宵夜｜炒蟹一上桌全场安静', '深圳白石洲店', '抖音', '视频', '2026-11-11', 'h7', 36200, 1180, 410, 63, 71, 88, 0.48],
  ['DY-FS-1113', '佛山老街的镬气小炒', '佛山保利西街店', '抖音', '图文', '2026-11-13', 'h2', 5200, 96, 12, 4, 25, 64, 0.12],
  ['XHS-ZH-1114', '珠海玖洲道｜一家人的周末饭', '珠海玖洲道店', '小红书', '图文', '2026-11-14', 'h6', 4100, 188, 31, 12, 40, 52, 0.4],
  ['DY-GZ-1115', '江南西砂锅粥｜下班第一站', '广州江南西店', '抖音', '视频', '2026-11-15', 'h5', 12800, 270, 54, 19, 33, 77, 0.21],
  ['DY-SZ-1116', '前海 HOP｜朋友聚会的海鲜桌', '深圳前海HOP店', '抖音', '图文', '2026-11-16', 'h3', 27400, 960, 380, 58, 46, 90, 0.36],
].map(a => { const [id, title, store, plat, form, pub, from, p, l, s, c, fin, rec, kk] = a; const m = { play: p, like: l, share: s, cmt: c, fav: r0(l * 0.05), rec, fin }; return { id, title, store, plat, form, pub, from, m24: m, score: score(m, PRE.base).total, real: false }; });

function caseData() {
  const mainPre = { id: CASE.id, title: CASE.title, store: CASE.store, plat: CASE.plat, form: CASE.form, pub: P, from: 'h3', m24: PRE, score: PRE_SCORE.total, real: true };
  const works = [mainPre].concat(OTHERS).sort((a, b) => b.pub.localeCompare(a.pub));
  const dpTotal = { cost: Math.round(CASE.douplus.reduce((a, o) => a + o.cost, 0) * 100) / 100, play: CASE.douplus.reduce((a, o) => a + o.play, 0), share: CASE.douplus.reduce((a, o) => a + o.share, 0) };
  return { ok: true, demo: true, case: CASE, dpTotal, pre: PRE, preScore: PRE_SCORE, hot: HOT, topic: TOPIC, works, daily: DAILY, refs: REFS.map(r => r.name),
    note: { real: '作品后台累计数据、两笔 DOU+ 记录：真实（林总 12-15 提供的后台数）', demo: '营业额、参照店、每天走势、24 小时快照、爆款库、其他作品：DEMO 模拟数据，不是真实经营结果', fn: 'AI 潜力评分、待投放审核、AI 经营决策：功能演示，标准版还在做' } };
}
module.exports = { caseData, CASE };
