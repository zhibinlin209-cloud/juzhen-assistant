/* 投流 Agent 验收：把 GPT 交接包 SOP 第 21 节的 T01–T27 逐条喂给 bot/lib/tlrules.js，打印「应得到 / 实际得到 / 过没过」。
 * T15、T16 按林总任务书第三节第 4 条的新口径（我们调价后基准换成调价那一刻的大盘价）另加 T15b、T16b。
 * 用法：node scripts/check-tl.js    全部过才退出码 0，有一条不过就是 1（不过不能提交）。 */
'use strict';
const R = require('../bot/lib/tlrules');
const f = R.fen, m = R.hm;
const cases = [];
const T = (id, input, expect, fn) => cases.push({ id, input, expect, fn });
const peaks = R.peaksOf({}, '2026-12-17'); /* 周四：午市 10–13、晚市 16–20 */

T('T01', '新开华强北，缺灵犀权限、无投放历史', '灵犀标缺、其余五路照做；无历史不拿白石洲当基准', () => {
  const s = R.routesState(R.ROUTES6.map(n => ({ src: n, state: n === '小红书灵犀' ? '缺权限' : '已查' })));
  const b = R.baselineFor({ hist: false }, '白石洲');
  return { got: `${s.text}；${b.why}`, ok: s.miss.length === 1 && s.miss[0] === '小红书灵犀' && s.go === 5 && b.base === null };
});
T('T02', '同词聚光给指数，灵犀给月搜，地区不同', '分列、标不可直接比、不换算、不自动分档', () => {
  const r = R.wordComparable({ kind: '搜索指数', region: '深圳' }, { kind: '月搜索量', region: '全国' });
  return { got: r.why, ok: !r.ok && /不能直接比/.test(r.why) && /不换算/.test(r.why) };
});
T('T03', '品牌下游有竞对，没成交证据', '只存为竞对线索，待核分店价格受众结果', () => {
  const r = R.compLead({ name: '某店', deal: false });
  return { got: `${r.kind}：${r.todo}`, ok: r.kind === '竞对线索' && /分店/.test(r.todo) };
});
T('T04', '搜索只批 250，拟分 200＋100＋100；300 拆 220＋80', '拒绝超出 150 元的草案；拆完总额不变', () => {
  const a = R.budgetCheck(f(250), [f(200), f(100), f(100)]), b = R.splitCheck(f(300), [f(220), f(80)]);
  return { got: `${a.why}；拆分合计 ${R.yuan(b.sum)}`, ok: !a.ok && a.over === f(150) && b.ok };
});
T('T05', '笔记授权已过期；或计划仅提交未通过', '前者待续授权、后者待审核，都不算开跑、不报 R02', () => {
  const sn = [{ at: m('16:00'), dataAt: m('16:00'), spent: 0 }, { at: m('17:00'), dataAt: m('17:00'), spent: 0 }];
  const a = R.judgePlan({ status: '投放中', hist: true, budget: f(300), matExpire: '2026-12-10' }, sn, { date: '2026-12-17', now: m('17:00'), peaks });
  const b = R.judgePlan({ status: '已提交', hist: true, budget: f(300) }, sn, { date: '2026-12-17', now: m('17:00'), peaks });
  return { got: `${a.state}；${b.state}`, ok: a.state === '待续授权' && b.state === '待审核' && !a.findings.length && !b.findings.length };
});
T('T06', '店总额 500，某计划 200 已用完，17:00 仍要投到 20:00', 'R01 报该计划 100%，全店才 40%；不叠报 R02', () => {
  const sn = [{ at: m('16:00'), dataAt: m('16:00'), spent: f(200) }, { at: m('17:00'), dataAt: m('17:00'), spent: f(200) }];
  const r = R.judgePlan({ name: '晚市计划', status: '投放中', hist: true, budget: f(200) }, sn, { date: '2026-12-17', now: m('17:00'), peaks, shop: { spent: f(200), budget: f(500) } });
  const r01 = r.findings.find(x => x.rule === 'R01');
  return { got: r.findings.map(x => `${x.rule}[${x.level}] ${x.text}`).join(' / '), ok: !!r01 && r01.level === 'now' && r01.facts.pct === 100 && r01.facts.shopPct === 40 && !r.findings.some(x => x.rule === 'R02') };
});
T('T07', '核实耗尽 20:00、高峰正好 20:00 结束；或只知 20:05 已花完', '前者只记花完、不报提前耗尽；后者提示追查耗尽时刻', () => {
  const sn = [{ at: m('19:30'), dataAt: m('19:30'), spent: f(150) }, { at: m('20:05'), dataAt: m('20:05'), spent: f(200) }];
  const a = R.judgePlan({ status: '投放中', hist: true, budget: f(200), exhaustAt: '20:00' }, sn, { date: '2026-12-17', now: m('20:05'), peaks });
  const b = R.judgePlan({ status: '投放中', hist: true, budget: f(200) }, sn, { date: '2026-12-17', now: m('20:05'), peaks });
  const ra = a.findings.find(x => x.rule === 'R01'), rb = b.findings.find(x => x.rule === 'R01');
  return { got: `${ra && ra.level}：${ra && ra.text}；${rb && rb.level}：${rb && rb.text}`, ok: ra && ra.level === 'info' && rb && rb.level === 'check' };
});
T('T08', '有历史全程可投，16:00、16:30、17:00 都是 86 元；或 17:00 是 86.01', '16:30 观察，17:00 R02；86.01 不报', () => {
  const pl = { status: '投放中', hist: true, budget: f(300) }, c = now => ({ date: '2026-12-17', now, peaks });
  const s = [{ at: m('16:00'), dataAt: m('16:00'), spent: f(86) }, { at: m('16:30'), dataAt: m('16:30'), spent: f(86) }, { at: m('17:00'), dataAt: m('17:00'), spent: f(86) }];
  const a = R.judgePlan(pl, s.slice(0, 2), c(m('16:30'))).findings.find(x => x.rule === 'R02');
  const b = R.judgePlan(pl, s, c(m('17:00'))).findings.find(x => x.rule === 'R02');
  const s2 = s.slice(0, 2).concat([{ at: m('17:00'), dataAt: m('17:00'), spent: f(86.01) }]);
  const d = R.judgePlan(pl, s2, c(m('17:00'))).findings.find(x => x.rule === 'R02');
  return { got: `16:30 ${a && a.level}；17:00 ${b && b.level}；86.01 ${d ? d.level : '不报'}`, ok: a && a.level === 'watch' && b && b.level === 'now' && !d };
});
T('T09', '17:00 读到的还是 16:00 报表，或中途暂停', 'R05，不误报 R02', () => {
  const pl = { status: '投放中', hist: true, budget: f(300) }, c = { date: '2026-12-17', now: m('17:00'), peaks };
  const a = R.judgePlan(pl, [{ at: m('16:00'), dataAt: m('16:00'), spent: f(86) }, { at: m('17:00'), dataAt: m('16:00'), spent: f(86) }], c).findings;
  const b = R.judgePlan(pl, [{ at: m('16:00'), dataAt: m('16:00'), spent: f(86) }, { at: m('16:30'), dataAt: m('16:30'), spent: f(86), status: '暂停' }, { at: m('17:00'), dataAt: m('17:00'), spent: f(86), status: '暂停' }], c).findings;
  return { got: a.concat(b).map(x => x.rule).join('、'), ok: a.some(x => x.rule === 'R05') && !a.some(x => x.rule === 'R02') && b.some(x => x.rule === 'R05') && !b.some(x => x.rule === 'R02') };
});
T('T10', '夜宵跨日，23:30 累计 190，日终 200，00:30 新日 5', '新增 10＋5＝15 元；缺日终先补数', () => {
  const a = R.incAcross({ before: f(190), dayEnd: f(200), after: f(5) }), b = R.incAcross({ before: f(190), after: f(5) });
  return { got: `${R.yuan(a.inc)}；${b.why}`, ok: a.ok && a.inc === f(15) && !b.ok };
});
T('T11', '昨日同点展示 10000，今天 7600；昨日 0；节假日', '下降 24% 提醒；0 不可算；节假日不可比', () => {
  const a = R.exposureDrop({ prev: 10000, cur: 7600 }), b = R.exposureDrop({ prev: 0, cur: 50 }), c = R.exposureDrop({ prev: 10000, cur: 7600, comparable: false, why: '节假日' });
  return { got: `${a.text}；${b.why}；${c.why}`, ok: a.drop === 24 && a.alert && !b.calc && !c.calc };
});
T('T12', '全域可比整日实际 ROI 18 → 17.9', 'R07 提醒，目标保持原值', () => {
  const r = R.roiDrop({ prev: { roi: 18, orders: 40 }, cur: { roi: 17.9, orders: 38 }, target: 20 });
  return { got: r.text, ok: r.alert && r.target === 20 && !r.small };
});
T('T13', '已选词当日消耗为零：相关 / 不相关 / 未知', '提价建议 / 换内容 / 核实任务，三种都保留词', () => {
  const a = R.wordZero({ spent: 0, dayOver: true, relevance: '相关', own: f(0.40) }), b = R.wordZero({ spent: 0, dayOver: true, relevance: '不相关' }), c = R.wordZero({ spent: 0, dayOver: true, relevance: '' });
  return { got: [a, b, c].map(x => x.text).join(' / '), ok: a.act === 'raise' && b.act === 'content' && c.act === 'verify' && a.keep && b.keep && c.keep };
});
T('T14', '位次 1 → 2，占有率 70% → 50%；任一单独发生', '退一位、降 20 个百分点；单独也报', () => {
  const a = R.socChange({ prevShare: 70, curShare: 50, prevRank: 1, curRank: 2 }), b = R.socChange({ prevShare: 70, curShare: 70, prevRank: 1, curRank: 2 }), c = R.socChange({ prevShare: 70, curShare: 50, prevRank: 1, curRank: 1 });
  return { got: a.text, ok: a.alert && /退 1 位/.test(a.text) && /降 20 个百分点/.test(a.text) && b.alert && c.alert };
});
T('T15', '同计划词开盘 0.40，依次 0.41、0.42、0.42、0.44（没调过价）', '不报、提醒、合并、更新；开盘价始终 0.40', () => {
  const r = R.bidWatch({ openBid: f(0.40), scans: [0.41, 0.42, 0.42, 0.44].map((v, i) => ({ at: 900 + i * 30, market: f(v) })) });
  const acts = r.rows.map(x => x.act).join(',');
  return { got: acts + `；开盘 ${R.yuan(r.open)}`, ok: acts === 'none,new,merge,update' && r.open === f(0.40) };
});
T('T15b', '新口径：开盘 0.40，0.42 提醒；15:40 我们调价（那时大盘 0.42），之后 0.43、0.44', '调价后基准换成 0.42：0.43 不报，0.44 提醒；开盘 0.40 和调价时 0.42 都留着', () => {
  const r = R.bidWatch({ openBid: f(0.40), adjusts: [{ at: m('15:40'), market: f(0.42) }], scans: [{ at: m('15:30'), market: f(0.42) }, { at: m('16:10'), market: f(0.43) }, { at: m('16:40'), market: f(0.44) }] });
  const acts = r.rows.map(x => x.act).join(',');
  return { got: acts + `；开盘 ${R.yuan(r.open)}，现在基准 ${R.yuan(r.base)}`, ok: acts === 'new,rebase,none,new' && r.open === f(0.40) && r.base === f(0.42) };
});
T('T16', '开盘 0.40，后来 0.38；另一个计划缺开盘价', '前者报下跌；后者提示补基准，不跨计划借', () => {
  const a = R.bidWatch({ openBid: f(0.40), scans: [{ at: 900, market: f(0.38) }] }), b = R.bidWatch({ openBid: null, scans: [{ at: 900, market: f(0.38) }] });
  return { got: `${a.rows[0].text}；${b.why}`, ok: a.rows[0].act === 'new' && a.rows[0].diff === -2 && !b.ok && /补基准/.test(b.why) };
});
T('T16b', '新口径：开盘 0.40，我们在大盘 0.38 时调价，之后扫到 0.39、0.40', '基准换成 0.38：0.39 不报，0.40 报涨', () => {
  const r = R.bidWatch({ openBid: f(0.40), adjusts: [{ at: 900, market: f(0.38) }], scans: [{ at: 930, market: f(0.39) }, { at: 960, market: f(0.40) }] });
  const acts = r.rows.map(x => x.act).join(',');
  return { got: acts + '；' + r.rows[1].text, ok: acts === 'none,new' && r.rows[1].diff === 2 && r.open === f(0.40) };
});
T('T17', 'SOC 本方价 0.40，市场 0.42，候选 0.46 未获批', '试算写清基准；未确认本方仍 0.40；执行后从 0.46 算', () => {
  const t = R.socTrial(f(0.40)); const ch = [{ field: '出价', newVal: f(0.46), approved: false }];
  const e1 = R.effectiveBid(f(0.40), ch), e2 = R.effectiveBid(f(0.40), [{ field: '出价', newVal: f(0.46), execAt: '16:10' }]);
  return { got: `${t.text}；未执行本方 ${R.yuan(e1)}；执行后 ${R.yuan(e2)}`, ok: t.val === f(0.46) && e1 === f(0.40) && e2 === f(0.46) };
});
T('T18', '同类笔记 A 阅读 10000 搜 100，B 阅读 2000 搜 60', 'A 1%，B 3%，合并 160÷12000≈1.33%', () => {
  const r = R.sybNotes([{ id: 'A', reads: 10000, searches: 100 }, { id: 'B', reads: 2000, searches: 60 }]);
  return { got: `${r.per.map(x => x.id + ' ' + x.pct + '%').join('，')}，合并 ${r.total.pct}%`, ok: r.per[0].pct === 1 && r.per[1].pct === 3 && r.total.pct === 1.33 };
});
T('T19', '阅读 10000 搜索确为 0；另一篇没有归因数据', '第一篇 0%，第二篇不可算，不拿品牌总搜回填', () => {
  const r = R.sybNotes([{ id: 'A', reads: 10000, searches: 0 }, { id: 'B', reads: 3000, searches: null }]);
  return { got: `A ${r.per[0].pct}%；B ${r.per[1].why}`, ok: r.per[0].calc && r.per[0].pct === 0 && !r.per[1].calc };
});
T('T20', '单篇阅读好，品牌同期没涨，SOC 已有排名', 'R11 派内容复盘；不能直接加价、加预算或弃词', () => {
  const r = R.readNoSearch({ readGood: true, brandUp: false });
  return { got: `${r.text}；不做：${r.forbid.join('、')}`, ok: r.alert && r.to === '内容团队' && ['加价', '加预算', '弃词'].every(x => r.forbid.includes(x)) };
});
T('T21', '审批后参数改变；或同一确认点两次', '前者退回重审；后者只算一次执行；驳回延后已读不改后台', () => {
  const c = { obj: '华强北美食', field: '出价', unit: '元', oldVal: f(0.40), newVal: f(0.46), approved: true };
  c.approvedVer = R.verOf(c); c.newVal = f(0.48); const a = R.approvalCheck(c);
  const d = { obj: 'x', field: '出价', unit: '元', oldVal: 40, newVal: 46, approved: true }; d.approvedVer = R.verOf(d); const first = R.execRegister(d, 'k1'); d.execKey = 'k1'; const second = R.execRegister(d, 'k1');
  return { got: `${a.why}；第一次 ${first.ok ? '登记' : first.why}；第二次 ${second.why}`, ok: a.void && first.ok && !second.ok && second.dup };
});
T('T22', '16:10 执行成功，16:40 大盘再变', '马上提醒、不二次改价；17:10、17:40、18:10 各反馈一次', () => {
  const lock = R.canAdjust('16:10', m('16:40')), s = R.reviewSlots('16:10').map(x => R.hhmm(x.at));
  const bw = R.bidWatch({ openBid: f(0.40), adjusts: [{ at: m('16:10'), market: f(0.42) }], scans: [{ at: m('16:40'), market: f(0.44) }] });
  return { got: `${bw.rows.filter(x => x.act !== 'rebase').map(x => x.act).join(',')}；${lock.why}；复查 ${s.join('、')}`, ok: !lock.ok && s.join() === '17:10,17:40,18:10' && bw.rows.some(x => x.act === 'new') };
});
T('T23', '已提交但回执超时；或拆词时原计划改了、新计划失败', '回查真实状态，标结果未知 / 部分成功，列受影响金额', () => {
  const a = R.execState({ submitted: true, timeout: true }), b = R.execState({ parts: [{ obj: '原计划', ok: true, amount: f(120) }, { obj: '新计划', ok: false, amount: f(80) }] });
  return { got: `${a.state}：${a.why}；${b.state}：受影响 ${b.affected.map(x => x.obj + ' ' + R.yuan(x.amount)).join('、')}`, ok: a.state === '结果未知' && b.state === '部分成功' && b.affected[0].amount === f(80) };
});
T('T24', '100 张有效券核销 56，其中直播 20 张核销 4', '非直播核销率 52÷80＝65%', () => {
  const r = R.redemption({ sold: 100, used: 56, liveSold: 20, liveUsed: 4 });
  return { got: r.text, ok: r.all === 56 && r.noLive === 65 };
});
T('T25', '两店共用 300 元品牌费，按 60% 和 40% 分摊', '180 元、120 元，合计 300', () => {
  const r = R.splitFee(f(300), [60, 40]);
  return { got: r.parts.map(R.yuan).join('、') + '，合计 ' + R.yuan(r.sum), ok: r.parts[0] === f(180) && r.parts[1] === f(120) && r.sum === f(300) };
});
T('T26', '付费归因仅一单；或核销率为零、毛利非正', '一单标小样本；没有保本线时不给达标结论', () => {
  const a = R.roiDrop({ prev: { roi: 10, orders: 1 }, cur: { roi: 9, orders: 1 } });
  const b = R.breakEven({ price: 100, gross: 50, commission: 10, redeem: 0, coef: 0.7, ad: 1000, kol: 400, paid: 8000 });
  const c = R.breakEven({ price: 100, gross: 5, commission: 10, redeem: 50, coef: 0.7, ad: 1000, kol: 400, paid: 8000 });
  const d = R.breakEven({ price: 100, gross: 50, commission: 10, redeem: 50, coef: 0.7, ad: 1000, kol: 400, paid: 8000 });
  return { got: `${a.small ? '小样本' : '没标'}；${b.why}；${c.why}；示例保本 ROI ${d.be}、实际 ${d.roi}`, ok: a.small && !b.calc && !c.calc && !b.text && !c.text && d.be === 10 && d.roi === 8 };
});
T('T27', '试投结束后查第 7、14、15 天', 'D7 调整决定，D14 追未结券，D15 下一轮任务', () => {
  const r = R.milestones('2026-12-01', '2026-12-15');
  return { got: r.map(x => `${x.name}(${x.date}${x.due ? ' 到期' : ''})`).join('，'), ok: r.length === 3 && r[0].date === '2026-12-08' && r[1].date === '2026-12-15' && r[1].due && !r[2].due && /加/.test(r[0].need) && /未结清/.test(r[1].need) && /下一轮/.test(r[2].need) };
});

let bad = 0;
for (const c of cases) {
  let r; try { r = c.fn(); } catch (e) { r = { got: '出错：' + e.message, ok: false }; }
  if (!r.ok) bad++;
  console.log(`${r.ok ? '✅ 过' : '❌ 不过'}  ${c.id}  ${c.input}\n      应得到：${c.expect}\n      实得到：${r.got}`);
}
console.log(`\n共 ${cases.length} 条，过 ${cases.length - bad} 条，不过 ${bad} 条`);
process.exit(bad ? 1 : 0);
