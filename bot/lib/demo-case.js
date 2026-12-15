/* EP03 案例链路演示（林总 12-15 / 12-16：第三条宣传视频 + 6980 元标准驾驶舱的样板）
   网址 /cockpit/demo/case（公开、不用登录），页面 bot/cockpit/case.html，数据 /cockpit/demo/api/case。
   计算全在 casechain.js（标准驾驶舱可复用的零件），这里只负责把「真实的作品数 + 编的经营数」喂进去。
   和其他 demo-*.js 一样：一律不读真实数据模块、不读 data/。
   数据四种，页面上每一块都要标清楚：
   - real：江南西那条抖音图文的作品后台累计数、两笔 DOU+ 记录 —— 林总 12-15/12-16 给的数，原样写在下面 CASE 里
   - demo：营业额、参照店、门店页访问、团购核销、发布后 24 小时快照、爆款库、其他作品 —— 全是编的（营业额是私密数据，公开页面不放真的）
   - flow：工作流演示 —— 这条历史作品当时是不是按「爆款研究 → 打分 → 审核」这样走的没核实，前三步是按标准流程还原给大家看
   - fn：功能演示 —— 还没上线的功能（AI 潜力评分、待投放审核、AI 经营决策卡）
   作品真实标题、作品号、发布日期、两笔 DOU+ 起止日期拿到后，只改 CASE 那几行。 */
'use strict';
const W = require('./demo-world');
const CC = require('./casechain');
const { noise, r0, addDays, dates, wd } = W;

const CASE = {
  id: 'DY-JNX-1123', /* 案例编号（贯穿五步）；真实作品号拿到后填 itemId */
  itemId: '',
  brand: 'YES也是大排档', store: '广州江南西店', plat: '抖音', form: '图文', acct: 'YES也是大排档·广州',
  title: '', /* 真实标题待核实：不编 */
  label: '江南西店 · 抖音图文',
  pub: '2026-11-23', pubOk: false, /* 暂按 11 月 23 日（作品趋势、审片里出现的日期），待核实 */
  sim: true, /* 经营数据是模拟的：结论前面要写「按演示数据看」 */
  asOf: '2026-12-15', /* 页面上的数据截至这天 */
  real: { play: 488000, like: 15000, share: 12000, cmt: 1240, fav: 575, incentive: 247000, shareRate: 2.4, likeRate: 3.06, recRate: 96.6 },
  realSrc: '抖音作品后台、DOU+ 订单截图（林总 12-15、12-16 提供）',
  /* 两笔 DOU+：截图原数。这笔订单带来的播放、点赞、分享、评论已经包含在作品累计里，不能再往上加。
     开始时间 = 数据更新时间 − 实际投放时长（推算，待核实） */
  douplus: [
    { no: 1, cost: 1585.39, play: 75725, like: 9173, share: 6584, cmt: 250, dur: '4天11小时', hours: 107, upd: '2026-11-30 22:12' },
    { no: 2, cost: 715, play: 33050, like: 2082, share: 2417, cmt: 107, dur: '1天22小时', hours: 46, upd: '2026-12-04 07:16' },
  ],
  dpCheck: '两笔是不是独立订单、是不是都投的这条作品，还要在 DOU+ 订单页核对订单号和作品号；投放日期是推算的',
};
const P = CASE.pub;
const DAYS = Math.round((Date.parse(CASE.asOf) - Date.parse(P)) / 864e5) + 1; /* 发布当天到截止日 */
const tOf = d => Math.round((Date.parse(d) - Date.parse(P)) / 864e5);

/* ---------- 两笔 DOU+ 按小时摊到每天 ---------- */
const dpOn = Array.from({ length: DAYS }, () => ({ cost: 0, play: 0, like: 0, share: 0, cmt: 0 }));
for (const o of CASE.douplus) {
  const end = Date.parse(o.upd.replace(' ', 'T') + ':00Z'), st = end - o.hours * 36e5;
  const s = new Date(st).toISOString(); o.start = s.slice(0, 10); o.startAt = +s.slice(5, 7) + '/' + +s.slice(8, 10) + ' ' + s.slice(11, 16);
  o.day = tOf(o.start);
  for (let t = 0; t < DAYS; t++) {
    const d0 = Date.parse(addDays(P, t) + 'T00:00:00Z'), ov = Math.max(0, Math.min(end, d0 + 864e5) - Math.max(st, d0)) / (o.hours * 36e5);
    if (ov > 0) for (const k of ['cost', 'play', 'like', 'share', 'cmt']) dpOn[t][k] += o[k] * ov;
  }
}
for (const x of dpOn) { x.cost = Math.round(x.cost * 100) / 100; for (const k of ['play', 'like', 'share', 'cmt']) x[k] = r0(x[k]); }

/* ---------- 自然流量：作品累计 − DOU+，按编的走势拆到每天（拆法是编的，合计是真的） ---------- */
function spread(total, w) { const s = w.reduce((a, b) => a + b, 0); const out = w.map(x => Math.floor(total * x / s)); let left = total - out.reduce((a, b) => a + b, 0); for (let i = 0; left > 0; i = (i + 1) % out.length, left--) out[i]++; return out; }
const OW = Array.from({ length: DAYS }, (_, t) => ([0.6, 1.9, 2.6, 2.0, 1.5, 1.15, 0.9][t] != null ? [0.6, 1.9, 2.6, 2.0, 1.5, 1.15, 0.9][t] : 0.9 * Math.pow(0.84, t - 6)) + (t === 9 || t === 10 ? 0.25 : 0));
const dpSum = k => dpOn.reduce((a, x) => a + x[k], 0); /* 用摊到每天、取整之后的数，合计才对得上作品累计 */
const orgOf = (k, w) => spread(CASE.real[k] - dpSum(k), w);
const oPlay = orgOf('play', OW), oShare = orgOf('share', OW.map((x, t) => x * (t < 5 ? 1.3 : 0.8))), oLike = orgOf('like', OW.map((x, t) => x * noise(0.08, 'lk', t))), oCmt = orgOf('cmt', OW.map((x, t) => x * noise(0.15, 'cm', t)));

/* ---------- 营业额（DEMO）：江南西 + 3 家参照店 ---------- */
const REFS = [{ id: 'r1', name: '参照店 A', b: 31000 }, { id: 'r2', name: '参照店 B', b: 24000 }, { id: 'r3', name: '参照店 C', b: 22000 }];
const WK = [1.24, 0.84, 0.86, 0.9, 0.96, 1.16, 1.32];
const drift = d => 1 + (Date.parse(d) - Date.parse(P)) / 864e5 * 0.0006; /* 大家一起的季节小涨 */
const lift = t => (t < 2 ? 0 : t < 6 ? 0.0325 * (t - 1) : Math.max(0.05, 0.13 - (t - 6) * 0.007)) + (t >= 10 && t <= 13 ? 0.025 : 0);
const on = t => t >= 0 && t < DAYS;
function revJ(d) { const t = tOf(d); return r0(27500 * WK[wd(d)] * drift(d) * noise(0.04, 'jnx7', d) * (1 + (on(t) ? lift(t) : 0))); }
function revR(r, d) { return r0(r.b * WK[wd(d)] * drift(d) * noise(0.05, r.id, d)); }
const playOf = t => on(t) ? oPlay[t] + dpOn[t].play : 0;
function visit(d) { const t = tOf(d); return r0(420 * WK[wd(d)] * noise(0.08, 'uv', d) + playOf(t) * 0.0042); }
function tuanJ(d) { const t = tOf(d); return r0(38 * WK[wd(d)] * noise(0.1, 'tj', d) * (1 + (t >= 1 && on(t) ? lift(t + 1) * 1.6 : 0))); }

const DAILY = dates(addDays(P, -42), addDays(P, DAYS - 1)).map(d => {
  const t = tOf(d), o = on(t);
  return { d, t, play: playOf(t), dpPlay: o ? dpOn[t].play : 0, like: o ? oLike[t] + dpOn[t].like : 0, share: o ? oShare[t] + dpOn[t].share : 0, cmt: o ? oCmt[t] + dpOn[t].cmt : 0,
    dpCost: o ? dpOn[t].cost : 0, rev: revJ(d), uv: visit(d), tuan: tuanJ(d), refs: REFS.map(r => revR(r, d)) };
});

/* ---------- 发布后 24 小时快照（投放前能看到的数，DEMO）：潜力分只用这些 ---------- */
const PRE = { asOf: md(addDays(P, 1)) + ' 发布后 24 小时（投放前）', play: 21300, like: 980, share: 612, cmt: 88, fav: 31, rec: 93.4, fin: 41,
  base: { shareRate: 0.6, likeRate: 2.1, cmtRate: 0.18, rec: 71, fin: 28, play24: 3200 } };
function md(d) { return +d.slice(5, 7) + '/' + +d.slice(8); }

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
const TOPIC = { from: ['h3', 'h7'], name: '「带朋友去」+ 江南西商圈', why: ['h3 分享率 2.43%，是库里平均的 1.5 倍：「带朋友去」让人愿意转发', 'h7 用商圈词「江南西」+「被问爆」，搜商圈的人能刷到', '两条都是图文：门店有现成菜品图，当天就能发'], plan: { store: CASE.store, form: '图文 6–9 张', hook: '封面一句话：朋友来广州我只带他来这', must: ['店名和「江南西」写进标题', '第 2 张放招牌菜 + 价格', '最后一张放地址和营业到几点'] } };

/* ---------- 作品监控：同一时期的其他作品（DEMO） ---------- */
const OTHERS = [
  ['DY-HZ-1120', '惠州水东街｜海鲜大排档人均 90', '惠州水东街店', '抖音', '视频', '2026-11-20', 'h1', 18400, 410, 96, 22, 38, 81],
  ['XHS-SZ-1121', '华强北下班聚餐，这家不用排队', '深圳华强北店', '小红书', '图文', '2026-11-21', 'h4', 9600, 520, 70, 41, 62, 58],
  ['DY-SZ-1122', '深圳宵夜｜炒蟹一上桌全场安静', '深圳白石洲店', '抖音', '视频', '2026-11-22', 'h7', 36200, 1180, 410, 63, 71, 88],
  ['DY-FS-1124', '佛山老街的镬气小炒', '佛山保利西街店', '抖音', '图文', '2026-11-24', 'h2', 5200, 96, 12, 4, 25, 64],
  ['XHS-ZH-1125', '珠海玖洲道｜一家人的周末饭', '珠海玖洲道店', '小红书', '图文', '2026-11-25', 'h6', 4100, 188, 31, 12, 40, 52],
  ['DY-GZ-1126', '江南西砂锅粥｜下班第一站', '广州江南西店', '抖音', '视频', '2026-11-26', 'h5', 12800, 270, 54, 19, 33, 77],
  ['DY-SZ-1127', '前海 HOP｜朋友聚会的海鲜桌', '深圳前海HOP店', '抖音', '图文', '2026-11-27', 'h3', 27400, 960, 380, 58, 46, 90],
].map(a => { const [id, title, store, plat, form, pub, from, p, l, s, c, fin, rec] = a; return { id, title, store, plat, form, pub, from, m24: { play: p, like: l, share: s, cmt: c, fav: r0(l * 0.05), rec, fin }, real: false }; });

function caseData() {
  const main = { id: CASE.id, title: CASE.title || CASE.label + '（标题待核实）', store: CASE.store, plat: CASE.plat, form: CASE.form, pub: P, from: 'h3', m24: PRE, real: true };
  const works = [main].concat(OTHERS).sort((a, b) => b.pub.localeCompare(a.pub));
  return CC.build({ c: CASE, daily: DAILY, refs: REFS.map(r => r.name), pre: PRE, hot: HOT, topic: TOPIC, works,
    note: { real: '作品后台累计数据、两笔 DOU+ 订单数据：真实（林总提供的后台截图）', demo: '营业额、参照店、门店页访问、团购核销、每天走势、24 小时快照、爆款库、其他作品：DEMO 模拟数据，不是真实经营结果', flow: '爆款研究 → 选题 → 打分 → 审核：本案例是历史作品，前置流程按标准工作流还原演示，当时是否这样操作未核实', fn: 'AI 潜力评分、待投放审核、AI 经营决策：功能演示，标准版在做' } });
}
module.exports = { caseData, CASE };
