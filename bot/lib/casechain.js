/* 营销全链路工作台 · 计算零件（12-16，林总：要沉淀成 6980 元标准驾驶舱能复用的功能，不只是一个案例网页）
   一条作品走完 爆款研究 → 作品监控 → AI 投流决策 → 经营结果验证 → 下一步经营决策，五步的数都在这里算。
   纯函数：不读任何数据文件、不 require 别的模块。
   - 演示版：demo-case.js 把编的营业额、真实的作品数一起喂进来（/cockpit/demo/case）
   - 以后真实版：写一个适配器，把 飞书作品表 + 抖+/本地推花费 + 管家营业额 按下面 daily 的格式喂进来，页面 case.html 不用改
   daily 每天一行：{ d:'YYYY-MM-DD', t:发布后第几天(发布当天=0，发布前为负), play, dpPlay, share, like, cmt, dpCost, rev, uv, tuan, refs:[参照店营业额…] } */
'use strict';

const sum = (L, f) => L.reduce((a, x) => a + (f(x) || 0), 0);
const wan = n => n >= 10000 ? (n / 10000).toFixed(n >= 100000 ? 1 : 2).replace(/\.?0+$/, '') + '万' : String(Math.round(n));
const pct = (x, d = 1) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const md = d => +d.slice(5, 7) + '/' + +d.slice(8);
const WEEK = '日一二三四五六';
const wdOf = d => new Date(d + 'T00:00:00Z').getUTCDay();

/* ---------- ③ 潜力分：只用发布后 24 小时（投放前）的数，和账号平时比 ---------- */
const SCORE_ITEMS = [
  { k: '分享率', f: m => m.share / m.play * 100, u: '%', b: 'shareRate', w: 30, why: '分享 = 愿意推荐给朋友，最接近「想去吃」' },
  { k: '点赞率', f: m => m.like / m.play * 100, u: '%', b: 'likeRate', w: 20, why: '内容本身受不受欢迎' },
  { k: '评论率', f: m => m.cmt / m.play * 100, u: '%', b: 'cmtRate', w: 10, why: '有没有人问地址、问价格' },
  { k: '推荐页流量', f: m => m.rec, u: '%', b: 'rec', w: 15, why: '平台在不在主动推它' },
  { k: '看完率', f: m => m.fin, u: '%', b: 'fin', w: 10, why: '看完才会记住店名' },
  { k: '24 小时播放', f: m => m.play, u: '', b: 'play24', w: 15, why: '起量速度，比账号平时快多少' },
];
function score(m, base) {
  const items = SCORE_ITEMS.map(s => { const v = +s.f(m).toFixed(2), k = v / base[s.b]; return { k: s.k, v, u: s.u, base: base[s.b], w: s.w, why: s.why, x: +k.toFixed(1), pts: Math.round(s.w * Math.min(1, k / 3)) }; });
  const total = items.reduce((a, x) => a + x.pts, 0);
  return { total, level: total >= 75 ? '值得投' : total >= 60 ? '可以试投' : '先观察', items };
}

/* ---------- ④ 经营结果：基准 = 发布前几周「同一个星期几」的平均（江南西和参照店各自算），避开周末效应 ---------- */
function baseline(daily, nRef) {
  const pre = daily.filter(x => x.t < 0), B = {};
  for (let w = 0; w < 7; w++) { const L = pre.filter(x => wdOf(x.d) === w); B[w] = { rev: sum(L, x => x.rev) / L.length, uv: sum(L, x => x.uv) / L.length, refs: Array.from({ length: nRef }, (_, i) => sum(L, x => x.refs[i]) / L.length) }; }
  return B;
}
function dayRow(x, B) {
  const b = B[wdOf(x.d)], c = x.rev / b.rev - 1, rf = sum(x.refs, v => v) / sum(b.refs, v => v) - 1;
  return { d: x.d, t: x.t, wk: '周' + WEEK[wdOf(x.d)], play: x.play, dpPlay: x.dpPlay, share: x.share, dpCost: x.dpCost, rev: x.rev, base: Math.round(b.rev), c, rf, net: c - rf, uv: x.uv, uvBase: Math.round(b.uv), tuan: x.tuan };
}
/* 一个观察窗口：发布后 n 天 vs 对比期（wk = 每天和 7 天前比；pre = 发布前同样天数） */
function view(daily, nRef, n, cmp) {
  const at = t => daily.find(y => y.t === t), back = cmp === 'wk' ? 7 : n;
  const cur = daily.filter(x => x.t >= 0 && x.t < n), C = cur.map(x => at(x.t - back)).filter(Boolean);
  if (C.length < cur.length) return null;
  const rJ = sum(cur, x => x.rev), pJ = sum(C, x => x.rev);
  const refC = Array.from({ length: nRef }, (_, i) => sum(cur, x => x.refs[i])), refP = Array.from({ length: nRef }, (_, i) => sum(C, x => x.refs[i]));
  const refChg = refC.map((v, i) => v / refP[i] - 1), refAvg = refChg.reduce((a, b) => a + b, 0) / nRef, jChg = rJ / pJ - 1;
  const overlap = cmp === 'wk' && n > 7; /* 对比期里混进了发布后的日子，涨幅会算小 */
  return { n, cmp, from: cur[0].d, to: cur[cur.length - 1].d, cmpFrom: C[0].d, cmpTo: C[C.length - 1].d, rJ, pJ, jChg, refC, refP, refChg, refAvg, net: jChg - refAvg, extra: rJ - pJ * (1 + refAvg),
    play: sum(cur, x => x.play), share: sum(cur, x => x.share), dpCost: sum(cur, x => x.dpCost), uvChg: sum(cur, x => x.uv) / sum(C, x => x.uv) - 1, tuanChg: sum(cur, x => x.tuan) / sum(C, x => x.tuan) - 1,
    cmpRev: C.map(x => x.rev), overlap };
}

/* ---------- ⑤ 下一步决策：规则判断（标准版以后可以换成大模型写理由，判断规则不变） ---------- */
function decide(c, v, G, dp, pre) {
  const R = c.real, org = R.play - dp.play, dpShare = dp.play / R.play, cpm = dp.cost / dp.play * 1000;
  const spreadOk = R.shareRate >= pre.base.shareRate * 1.5 || R.play >= pre.base.play24 * 10;
  const revOk = v.net >= 0.03, revBad = v.net < 0;
  const last3 = G.rows.slice(-3), playNow = sum(last3, x => x.play) / 3, fade = playNow / G.pPlay.play;
  const dpDays = Math.max(1, Math.round(c.douplus.reduce((a, o) => a + (o.hours || 72), 0) / 24));
  const daily = Math.max(300, Math.round(dp.cost / dpDays / 100) * 100);
  const verdict = revBad ? { v: '暂停投放', opt: 2, tone: 'bd', why: '传播有了，但门店生意没跟着动，先查承接（团购、座位、出品）再说。' }
    : revOk && fade < 0.35 ? { v: '值得继续投，但要换个投法', opt: 1, tone: 'ok', why: `${c.sim ? "按演示数据看，" : ""}内容能带客；但作品热度只剩高峰的 ${Math.round(fade * 100)}%，原样再投效果会变差，所以换定向、小额试。` }
    : revOk ? { v: '继续投', opt: 0, tone: 'ok', why: '内容在带客，热度也还在，按原来的投法加一点。' }
    : { v: '小额试一轮再定', opt: 1, tone: 'wa', why: '生意有一点涨，但还不够说明问题，先小额试、看核销。' };
  const roi = v.extra / dp.cost;
  return {
    verdict, opts: ['继续原样投', '调整后投', '暂停'],
    lights: [
      { k: '传播', v: spreadOk ? '有效' : '一般', tone: spreadOk ? 'ok' : 'wa', sub: `${wan(R.play)} 播放 · 分享率 ${R.shareRate}%`, tag: 'real' },
      { k: '营业额', v: revOk ? '涨了' : revBad ? '没涨' : '小涨', tone: revOk ? 'ok' : revBad ? 'bd' : 'wa', sub: `扣掉参照店 ${pct(v.net)}`, tag: 'demo' },
      { k: '广告增量', v: '还没证明', tone: 'wa', sub: '投放和自然流量叠在一起', tag: 'fn' },
    ],
    money: { cost: dp.cost, extra: v.extra, roi, n: v.n },
    actions: [
      { b: `${daily} 元/天 × 3 天`, t: 'DOU+ 只投门店 5 公里、晚 6–10 点（饭点前刷到）' },
      { b: '配一张专属团购券', t: '这条作品专用，核销数能对上是它带来的' },
      { b: '留 1 家参照店不投', t: '做对照，才能算清广告到底多带了多少' },
      { b: '第 3 天看数', t: '门店页访问、专属券核销达标再加，不达标就停' },
    ],
    watch: [['门店页访问', '比投前 ≥ +20%'], ['专属团购券核销', '3 天 ≥ 30 张'], ['每千次播放成本', `≤ ${Math.ceil(cpm * 1.3)} 元`], ['营业额（扣参照店）', '7 天 ≥ +5%'], ['差评有没有跟着变多', '桌访 / 点评']],
    qa: [
      { q: '这条内容有没有获得有效传播？', a: spreadOk ? '有，而且是「愿意转发」的那种' : '一般', tone: spreadOk ? 'ok' : 'wa', why: [`累计 <b>${wan(R.play)}</b> 播放，推荐页 ${R.recRate}%`, `分享率 <b>${R.shareRate}%</b>，账号平时约 ${pre.base.shareRate}%${c.sim ? "（演示值）" : ""}`, `自然流量 ${wan(org)}，DOU+ 只占 ${Math.round(dpShare * 100)}%`], tv: '分享的人在不在门店 5 公里内（要平台人群数据）', tag: 'real' },
      { q: '门店营业额有没有增长？', a: revOk ? `有，扣掉大盘多涨 ${pct(v.net)}` : revBad ? '没有' : '有一点，还不明显', tone: revOk ? 'ok' : revBad ? 'bd' : 'wa', why: [`门店 ${pct(v.jChg)}，参照店 ${pct(v.refAvg)}`, `约多出 <b>${wan(v.extra)} 元</b>`, `门店页访问 ${pct(v.uvChg, 0)}、团购核销 ${pct(v.tuanChg, 0)}`], tv: '同期有没有别的活动（新菜、节日、团购调价）', tag: 'demo' },
      { q: '增长出现在什么时候？', a: G.start ? `发布后第 ${G.start.t + 1} 天开始` : '还没出现', tone: G.start ? 'ok' : 'wa', why: [`播放最高在第 ${G.pPlay.t + 1} 天（${md(G.pPlay.d)}）`, `营业额多涨最多在第 ${G.pRev.t + 1} 天（${md(G.pRev.d)} ${G.pRev.wk}）`, `晚了约 <b>${G.lag} 天</b>：刷到 → 收藏 → 约朋友 → 来吃`], tv: '桌访里问「从哪知道我们」，对上抖音来的新客', tag: 'demo' },
      { q: '能不能证明是广告带来的增量？', a: '还不能单独证明', tone: 'wa', why: ['DOU+ 和自然流量叠在同几天，拆不开', '参照店对比只能说明「这条内容」有用', '证据等级：<b>中</b>（有参照店，没有停投对照）'], tv: '下一轮留一家同类店不投，做对照', tag: 'fn' },
      { q: '接下来继续、调整还是暂停？', a: verdict.v, tone: verdict.tone, why: [`作品热度只剩高峰的 ${Math.round(fade * 100)}%`, `每千次播放 ${cpm.toFixed(1)} 元`, '原样再投，边际效果会变差'], tv: '改投「5 公里 + 晚 6–10 点」能不能把核销拉上去', tag: 'fn' },
      { q: '下一阶段重点盯什么？', a: '门店页访问 → 团购核销 → 营业额', tone: 'ok', why: ['每天看门店页访问有没有跟着投放动', '3 天看专属券核销', '7 天看营业额和参照店的差'], tv: '核销要能分出是不是这条带来的（专属券）', tag: 'fn' },
    ],
  };
}

/* ---------- 总装：五步要的数一次给齐 ---------- */
function build(o) {
  const { c, daily, refs, pre, hot, topic, works } = o, nRef = refs.length;
  const dp = { cost: Math.round(sum(c.douplus, x => x.cost) * 100) / 100 };
  for (const k of ['play', 'like', 'share', 'cmt']) dp[k] = sum(c.douplus, x => x[k]);
  const org = {}; for (const k of ['play', 'like', 'share', 'cmt']) org[k] = c.real[k] - dp[k];
  const B = baseline(daily, nRef), rows = daily.filter(x => x.t >= 0).map(x => dayRow(x, B));
  const peak = (L, f) => L.reduce((a, x) => f(x) > f(a) ? x : a, L[0]);
  let start = null; for (let i = 0; i + 1 < rows.length; i++) if (rows[i].net > 0.05 && rows[i + 1].net > 0.05) { start = rows[i]; break; }
  const pPlay = peak(rows, x => x.play), wk1 = rows.filter(x => x.t > pPlay.t && x.t <= pPlay.t + 7); /* 营业额多涨最多：只在播放高峰后一周里找，免得被后面某一天的偶然波动带走 */
  const G = { rows, start, pPlay, pUv: peak(rows, x => x.uv - x.uvBase), pRev: wk1.length ? peak(wk1, x => x.net) : pPlay };
  G.lag = G.pRev.t - G.pPlay.t;
  const total = rows.length, wins = (total >= 30 ? [7, 14, 30] : [7, 14, 21]).filter(n => n <= total); /* 不满 30 天先看 21 天（整三周，星期对得齐） */
  const views = {}; for (const n of wins) for (const cmp of ['pre', 'wk']) { const v = view(daily, nRef, n, cmp); if (v) views[n + '|' + cmp] = v; }
  const main = views['14|pre'] || views[wins[wins.length - 1] + '|pre'];
  const pScore = score(pre, pre.base);
  const W = works.map(w => Object.assign({}, w, { score: w.real ? pScore.total : score(w.m24, pre.base).total }));
  return { ok: true, case: c, dp, org, pre, preScore: pScore, hot, topic, works: W, refs, days: total, wins, rows, G, views, main: main.n + '|pre', decision: decide(c, main, G, dp, pre), note: o.note };
}

module.exports = { build, score, view, baseline, decide };
