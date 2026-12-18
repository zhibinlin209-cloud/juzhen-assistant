/* 投流 Agent 盯盘规则（林总 12-18 定稿的任务书第五节 + GPT 交接包 SOP 第 13–18 节）
 * 纯函数：不读数据、不 require 别的模块、不发消息、不调任何平台接口。tl.js 和 scripts/check-tl.js 都用它。
 * 约定：
 *   金额一律按「分」（整数）传进来、算出去；页面上再换成元。
 *   时刻用「当天第几分钟」（0–1439，北京时间），日期 YYYY-MM-DD。
 *   百分数和百分点分开：占有率 70 表示 70%，变化写「降 20 个百分点」。
 *   系统只报事实、算差异、提醒；返回里永远没有「已自动处理」。
 */
'use strict';

const fen = v => { if (v === null || v === undefined || v === '') return null; const n = Number(String(v).replace(/[,，¥元\s]/g, '')); return isFinite(n) ? Math.round(n * 100) : null; };
const yuan = f => (f === null || f === undefined || !isFinite(f)) ? '还没填' : (f / 100).toFixed(2) + ' 元';
const hm = s => { if (typeof s === 'number') return s; const m = String(s || '').match(/^(\d{1,2}):(\d{2})$/); return m ? +m[1] * 60 + +m[2] : null; };
const hhmm = m => (m === null || m === undefined) ? '?' : String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const pct1 = x => Math.round(x * 1000) / 10;
const weekDay = d => new Date(d + 'T00:00:00Z').getUTCDay();
const isWeekend = d => { const w = weekDay(d); return w === 0 || w === 6; };

/* ---------- 门店高峰（任务书第三节第 6 条：午高峰 10:00–13:00、晚高峰 16:00–20:00、周末到 21:00；每家店可自己填） ---------- */
const PEAK0 = { lunch: ['10:00', '13:00'], dinner: ['16:00', '20:00'], dinnerWeekend: '21:00', night: ['', ''] };
function peaksOf(cfg, date) {
  const c = Object.assign({}, PEAK0, cfg || {}); const out = [];
  const add = (name, a, b) => { const x = hm(a), y = hm(b); if (x !== null && y !== null && y !== x) out.push({ name, from: x, to: y > x ? y : y + 1440 }); };
  if (c.lunch && c.lunch[0]) add('午市', c.lunch[0], c.lunch[1]);
  if (c.dinner && c.dinner[0]) add('晚市', c.dinner[0], date && isWeekend(date) && c.dinnerWeekend ? c.dinnerWeekend : c.dinner[1]);
  if (c.night && c.night[0]) add('夜宵', c.night[0], c.night[1]);
  return out.sort((a, b) => a.from - b.from);
}
const peakAt = (peaks, m) => peaks.find(p => m >= p.from && m < p.to) || null;
/* 看盘频率：高峰每 30 分钟，平时每小时；晨报 8:00 */
const scanEvery = (peaks, m) => peakAt(peaks, m) ? 30 : 60;

/* ---------- 计划状态（任务书四·5：草案 / 已提交 / 审核中 / 驳回 / 投放中；外加暂停、已结束） ---------- */
const PLAN_ST = ['草案', '已提交', '审核中', '驳回', '投放中', '暂停', '已结束'];
function planGate(plan, today) {
  const st = plan && plan.status || '草案';
  const mat = plan && plan.matExpire && today && plan.matExpire < today;
  if (mat) return { live: false, tag: '待续授权', why: `素材授权 ${plan.matExpire} 已到期，先续授权；不算已开跑，不报高峰零消耗` };
  if (st === '草案') return { live: false, tag: '草案', why: '还是草案，没提交，不算已开跑' };
  if (st === '已提交' || st === '审核中') return { live: false, tag: '待审核', why: `${st}，还没通过审核，不算已开跑，不报高峰零消耗` };
  if (st === '驳回' || st === '暂停') return { live: false, tag: st, why: `计划${st}`, stop: true };
  if (st === '已结束') return { live: false, tag: '已结束', why: '计划已结束' };
  return { live: true, tag: '投放中' };
}

/* ---------- 跨零点（T10）：按重置前后两段相加；缺日终值先补数 ---------- */
function incAcross({ before, dayEnd, after }) {
  if (dayEnd === null || dayEnd === undefined) return { ok: false, why: '缺前一天的日终累计，先补数再算' };
  if (before === null || before === undefined || after === null || after === undefined) return { ok: false, why: '缺读数' };
  if (dayEnd < before) return { ok: false, why: '日终累计比 23 点那次还少，读数拼不上（R05）' };
  return { ok: true, inc: (dayEnd - before) + after, parts: [dayEnd - before, after] };
}

/* ---------- 一条计划的一次盯盘（R01 / R02 / R03 / R04 / R05） ----------
 * plan：{ id, name, status, hist（有没有历史，人确认）, budget（当日有效预算，分）, exhaustAt（核实过的耗尽时刻，可空）, matExpire }
 * snaps：同一个预算日的读数，按时间排：{ at（采集时刻）, dataAt（报表截至时刻）, spent（累计，分）, status（读到的计划状态，可空） }
 * ctx：{ date, now（当天第几分钟）, peaks, shop: { spent, budget }（全店，可空）, auth（授权还在：true/false/undefined）, balance（可用余额，分，可空） }
 */
function judgePlan(plan, snaps, ctx) {
  const out = [], P = plan || {}, S = (snaps || []).filter(s => s && s.spent !== null && s.spent !== undefined), peaks = ctx.peaks || [], now = ctx.now;
  const g = planGate(P, ctx.date);
  if (!g.live && !g.stop) return { state: g.tag, why: g.why, findings: [] };
  const cur = S[S.length - 1], prev = S[S.length - 2];
  const facts = { plan: P.name || P.id, budget: P.budget, spent: cur ? cur.spent : null, dataAt: cur ? cur.dataAt : null };
  /* R05 数据或投放断了 */
  const r05 = [];
  if (g.stop) r05.push(g.why);
  if (ctx.auth === false) r05.push('授权掉了，读不到报表');
  if (cur && cur.status && cur.status !== '投放中') r05.push(`读到的计划状态是「${cur.status}」`);
  if (cur && prev && cur.at > prev.at && cur.dataAt !== null && prev.dataAt !== null && cur.dataAt <= prev.dataAt) r05.push(`报表时间没往前走（${hhmm(cur.at)} 读到的还是 ${hhmm(cur.dataAt)} 的报表）`);
  if (cur && prev && cur.spent < prev.spent) r05.push('累计消耗比上一次还少，读数拼不上');
  if (ctx.balance !== null && ctx.balance !== undefined && P.budget && cur && ctx.balance < Math.max(0, P.budget - cur.spent)) r05.push(`可用余额 ${yuan(ctx.balance)}，不够今天剩下的预算`);
  if (r05.length) out.push({ rule: 'R05', level: 'now', text: '数据或投放断了：' + r05.join('；') + '。这段时间的效果先不判断，补数后重算', facts: Object.assign({ why: r05 }, facts) });
  if (!cur) return { state: '没有读数', findings: out };
  const budget = P.budget, done = budget > 0 && cur.spent >= budget;
  /* R01 预算提前花完：高峰没结束（含没开始）就花完了；新计划也适用 */
  let r01 = null;
  if (done) {
    const shopPct = ctx.shop && ctx.shop.budget ? pct1(ctx.shop.spent / ctx.shop.budget) : null;
    const known = P.exhaustAt !== null && P.exhaustAt !== undefined ? hm(P.exhaustAt) : null;
    const firstSeen = (S.find(s => s.spent >= budget) || cur).dataAt;
    const lastNot = (S.filter(s => s.spent < budget).pop() || {}).dataAt;
    const left = t => peaks.filter(p => p.to > t);
    const f = Object.assign({}, facts, { pct: 100, shopPct });
    if (known !== null) {
      const L = left(known);
      if (L.length) r01 = { rule: 'R01', level: 'now', text: `预算 ${yuan(budget)} 在 ${hhmm(known)} 花完，${L.map(p => `${p.name}到 ${hhmm(p.to)}`).join('、')} 还没结束` + (shopPct !== null ? `（全店才花了 ${shopPct}%）` : ''), facts: Object.assign(f, { at: known, left: L.map(p => p.name) }) };
      else out.push({ rule: 'R01', level: 'info', text: `预算在 ${hhmm(known)} 花完，高峰已经结束，只记录花完`, facts: f });
    } else if (left(firstSeen).length) {
      const L = left(firstSeen);
      r01 = { rule: 'R01', level: 'now', text: `预算 ${yuan(budget)} 已经花完（${hhmm(firstSeen)} 的报表），${L.map(p => `${p.name}到 ${hhmm(p.to)}`).join('、')} 还没结束` + (shopPct !== null ? `；全店才花了 ${shopPct}%，这条计划已经 100%` : ''), facts: Object.assign(f, { seen: firstSeen, left: L.map(p => p.name) }) };
    } else {
      const lastEnd = peaks.filter(p => p.to <= firstSeen).map(p => p.to).sort((a, b) => b - a)[0];
      if (lastEnd !== undefined && !(lastNot !== undefined && lastNot >= lastEnd)) out.push({ rule: 'R01', level: 'check', text: `只知道 ${hhmm(firstSeen)} 时已经花完，不知道是不是在 ${hhmm(lastEnd)} 高峰结束前花完的：请追查实际耗尽时刻`, facts: Object.assign(f, { seen: firstSeen }) });
      else out.push({ rule: 'R01', level: 'info', text: '预算花完，高峰已经结束，只记录花完', facts: f });
    }
    if (r01) out.unshift(r01);
  }
  /* R03 新计划：只记花没花完、几点花完 */
  if (!P.hist) { out.push({ rule: 'R03', level: 'info', text: done ? `新计划，预算已花完（${hhmm((S.find(s => s.spent >= budget) || cur).dataAt)} 的报表）` : `新计划，到 ${hhmm(cur.dataAt)} 花了 ${yuan(cur.spent)}${budget ? `，预算 ${yuan(budget)}` : ''}`, facts }); return { state: '投放中', findings: out }; }
  /* R04：只摆数，不设线 */
  const pace = budget ? { spent: cur.spent, budget, pct: pct1(cur.spent / budget) } : { spent: cur.spent };
  /* R02 高峰零消耗：有历史、全程可投、预算有余、完整 60 分钟累计一分没涨；R05 或 R01 在就不报 */
  if (!out.some(x => x.rule === 'R05') && !done && cur.dataAt !== null) {
    const p = peakAt(peaks, cur.dataAt);
    if (p) {
      let i = S.length - 1; while (i > 0 && S[i - 1].spent === cur.spent && S[i - 1].dataAt >= p.from && (!S[i - 1].status || S[i - 1].status === '投放中')) i--;
      const dur = cur.dataAt - S[i].dataAt;
      if (dur >= 60) out.push({ rule: 'R02', level: 'now', text: `${p.name}高峰里 ${hhmm(S[i].dataAt)}–${hhmm(cur.dataAt)} 整整 ${dur} 分钟累计消耗一直是 ${yuan(cur.spent)}，一分没涨；全程可投，预算还剩 ${yuan(budget - cur.spent)}`, facts: Object.assign({ from: S[i].dataAt, dur }, facts) });
      else if (dur > 0) out.push({ rule: 'R02', level: 'watch', text: `${p.name}高峰里 ${dur} 分钟没涨（${yuan(cur.spent)}），不满 60 分钟，先观察`, facts: Object.assign({ from: S[i].dataAt, dur }, facts) });
    }
  }
  return { state: '投放中', findings: out, pace };
}

/* ---------- R06 抖音互动计划曝光：比前一个可比日同一时间少 20% 及以上提醒 ---------- */
function exposureDrop({ prev, cur, comparable, why, line }) {
  const L = line || 20;
  if (comparable === false) return { calc: false, why: '对比日不可比' + (why ? `（${why}）` : '') };
  if (prev === null || prev === undefined || cur === null || cur === undefined) return { calc: false, why: '缺读数' };
  if (prev === 0) return { calc: false, why: '对比日同点曝光是 0，跌幅不可算' };
  const d = pct1((prev - cur) / prev);
  return { calc: true, drop: d, alert: d >= L, text: d >= 0 ? `同点曝光 ${prev} → ${cur}，下降 ${d}%` : `同点曝光 ${prev} → ${cur}，增加 ${-d}%` };
}

/* ---------- R07 全域实际 ROI：比前一个可比整天低就提醒；小样本也提醒但标出来；不动目标 ---------- */
function roiDrop({ prev, cur, target, smallN }) {
  const n = smallN || 3;
  if (!prev || !cur || prev.roi === null || prev.roi === undefined || cur.roi === null || cur.roi === undefined) return { calc: false, why: '缺 ROI（分母或回传没到）' };
  const down = cur.roi < prev.roi, small = (cur.orders !== undefined && cur.orders < n) || (prev.orders !== undefined && prev.orders < n);
  return { calc: true, alert: down, small, target: target === undefined ? null : target, text: `全域实际 ROI ${prev.roi} → ${cur.roi}` + (down ? '，下降了，请排查' : '') + (small ? '（小样本，可信度低）' : '') + (target !== undefined && target !== null ? `；目标 ROI 保持 ${target}，要改得人另批` : '') };
}

/* ---------- R08 小红书某个词整天没消耗：先看相关性；三种都不放弃词 ---------- */
function wordZero({ spent, dayOver, relevance, planDone, approved, own }) {
  if (spent === null || spent === undefined) return { alert: false, why: '没读到这个词的消耗' };
  if (spent > 0) return { alert: false };
  if (!dayOver) return { alert: false, note: '截至目前未起量' };
  if (approved === false) return { alert: true, act: 'limit', keep: true, text: '这个词没获准投放，先处理限制' };
  if (planDone) return { alert: true, act: 'limit', keep: true, text: '所在计划预算已花完，先处理预算（走 R01），不按词处理' };
  if (relevance === '相关') { const t = own ? socTrial(own) : null; return { alert: true, act: 'raise', keep: true, text: '整天没消耗，笔记和词相关：建议提价' + (t ? `（试算：${t.text}，只展示不自动填）` : '') }; }
  if (relevance === '不相关') return { alert: true, act: 'content', keep: true, text: '整天没消耗，笔记和词不相关：建议换内容、补笔记，词保留' };
  return { alert: true, act: 'verify', keep: true, text: '整天没消耗，还不知道笔记和词相不相关：先派人核实，词保留' };
}

/* ---------- R09 占有率下降或位次后退：任一发生就报 ---------- */
function socChange({ prevShare, curShare, prevRank, curRank, status }) {
  if (status && status !== '已更新') return { alert: false, why: status };
  const t = [];
  if (prevShare !== null && prevShare !== undefined && curShare !== null && curShare !== undefined && curShare < prevShare) t.push(`占有率 ${prevShare}% → ${curShare}%，降 ${Math.round((prevShare - curShare) * 10) / 10} 个百分点`);
  if (prevRank && curRank && curRank > prevRank) t.push(`位次 ${prevRank} → ${curRank}，退 ${curRank - prevRank} 位`);
  return { alert: t.length > 0, text: t.join('；') };
}

/* ---------- R10 大盘出价（任务书第三节第 4 条，林总定）：
 * 基准 = 建计划那一刻的大盘价；我们每调一次价，基准换成调价那一刻的大盘价，从新基准重新算 0.02。
 * 按分比较，涨跌都报，恰好 0.02 也报；建计划价和每次调价时的大盘价都留着、不覆盖。
 * openBid：建计划时大盘价（分，缺 → 提示补基准，不跨计划借）；adjusts：[{ at, market }]（每次调价那一刻的大盘价）；scans：[{ at, market }]
 * 返回每次扫描的结果 act：none / new（开新事件，提醒）/ merge（同一件事，不再发）/ update（变了，更新同一事件并提醒）/ recover（回到阈值内）/ rebase（调价换基准，旧事件收掉） */
function bidWatch({ openBid, adjusts, scans, line }) {
  const L = line || 2;
  if (openBid === null || openBid === undefined) return { ok: false, why: '这个计划这个词没有建计划时的大盘价：请补基准（不能借别的计划的）', rows: [] };
  const A = (adjusts || []).filter(a => a && a.market !== null && a.market !== undefined).slice().sort((a, b) => a.at - b.at);
  const rows = []; let ev = null, baseNow = openBid;
  for (const s of (scans || []).slice().sort((a, b) => a.at - b.at)) {
    const adj = A.filter(a => a.at <= s.at).pop(), base = adj ? adj.market : openBid;
    if (base !== baseNow) { if (ev) rows.push({ at: adj.at, act: 'rebase', base, text: `调价换基准：新基准 ${yuan(base)}（调价那一刻的大盘价），原来那件事收掉` }); ev = null; baseNow = base; }
    const diff = s.market - base, hit = Math.abs(diff) >= L, dir = diff > 0 ? '涨' : '跌';
    let act = 'none';
    if (hit && !ev) { act = 'new'; ev = { dir, market: s.market, peak: Math.abs(diff) }; }
    else if (hit && ev) { if (ev.dir !== dir || s.market !== ev.market) { act = 'update'; ev.dir = dir; ev.market = s.market; ev.peak = Math.max(ev.peak, Math.abs(diff)); } else act = 'merge'; }
    else if (!hit && ev) { act = 'recover'; ev = null; }
    rows.push({ at: s.at, market: s.market, base, open: openBid, diff, act, text: act === 'none' ? `大盘 ${yuan(s.market)}，比基准 ${yuan(base)} 差 ${yuan(Math.abs(diff))}，没到 0.02 元` : act === 'recover' ? `大盘 ${yuan(s.market)} 回到基准 ${yuan(base)} 两分以内，标恢复` : `大盘 ${yuan(base)} → ${yuan(s.market)}，${dir}了 ${yuan(Math.abs(diff))}` + (act === 'merge' ? '（同一件事，不再发）' : act === 'update' ? '（又变了，更新同一件事）' : '') });
  }
  return { ok: true, open: openBid, base: baseNow, rows, event: ev };
}

/* ---------- 本方生效价 和 SOC 提价试算（任务书第三节第 5 条：按我们最近一次生效的出价上浮 15% 左右，只展示试算） ---------- */
function effectiveBid(ownOpen, changes) {
  const ok = (changes || []).filter(c => c && c.field === '出价' && c.execAt !== null && c.execAt !== undefined && c.execAt !== '' && c.newVal !== null && c.newVal !== undefined && c.result !== '失败').sort((a, b) => String(a.execAt).localeCompare(String(b.execAt)));
  return ok.length ? ok[ok.length - 1].newVal : ownOpen;
}
function socTrial(own, pctUp) {
  const p = pctUp === undefined ? 15 : pctUp;
  if (own === null || own === undefined) return null;
  const v = Math.round(own * (100 + p) / 100);
  return { base: own, pct: p, val: v, text: `按本方最近生效价 ${yuan(own)} × ${(100 + p) / 100} = ${yuan(v)}` };
}

/* ---------- R11 阅读好、品牌搜索没涨：交内容团队复盘，不建议加价加预算 ---------- */
function readNoSearch({ readGood, brandUp }) {
  if (readGood === undefined || readGood === null) return { alert: false, why: '「阅读好」还没定义，等人标记' };
  if (!readGood || brandUp !== false) return { alert: false };
  return { alert: true, to: '内容团队', text: '阅读好但品牌搜索没同步涨：派内容团队复盘「为什么要搜这家」（店名、主品、价格、位置、到店理由）', forbid: ['加价', '加预算', '弃词'] };
}

/* ---------- R12 人群或素材异常：摆证据，人判断；过期、AIGC 开关这类明确的直接提示 ---------- */
function crowdMat({ expired, aigc, evidence }) {
  const t = []; if (expired) t.push('有过期内容在投'); if (aigc) t.push('全域 AIGC 开着');
  return { alert: t.length > 0, text: t.join('；'), evidence: evidence || [] };
}

/* ---------- R13 调整和夜间风险 ---------- */
function adjRisk({ now, closeAt, items }) {
  const out = [];
  for (const c of items || []) {
    if (c.backend !== undefined && c.backend !== null && c.newVal !== undefined && c.execAt && c.backend !== c.newVal) out.push({ id: c.id, text: `后台现在是 ${c.unit === '元' ? yuan(c.backend) : c.backend}，登记的是 ${c.unit === '元' ? yuan(c.newVal) : c.newVal}，对不上` });
    if (c.temp && !c.nightDone && closeAt !== undefined && now >= closeAt) out.push({ id: c.id, text: '白天临时提的价到收市还没复核' });
    for (const k of reviewDue(c, now)) out.push({ id: c.id, text: `到 ${k} 分钟复查时间了` });
  }
  return out;
}

/* ---------- 调整：批准版本、只执行一次、60/90/120 复查、1 小时内不再动同一个对象（T21–T23） ---------- */
const verOf = c => [c.obj, c.field, c.unit, c.oldVal, c.newVal, c.from || ''].join('|');
function approvalCheck(c) {
  if (!c.approved) return { ok: false, why: '还没批准' };
  if (c.approvedVer !== verOf(c)) return { ok: false, void: true, why: '批准之后参数又变了，旧批准作废，退回重审' };
  return { ok: true };
}
function execRegister(c, key) {
  const a = approvalCheck(c); if (!a.ok) return Object.assign({ ok: false }, a);
  if (c.execKey && c.execKey === key) return { ok: false, dup: true, why: '这个确认点已经登记过一次执行，不重复算' };
  if (c.execKey) return { ok: false, dup: true, why: '这项改动已经执行过，要再改请另起一条' };
  return { ok: true };
}
const REVIEW = [60, 90, 120];
function reviewSlots(execAt) { const m = hm(execAt); return m === null ? [] : REVIEW.map(k => ({ k, at: m + k })); }
function reviewDue(c, now) { if (!c.execAt) return []; return reviewSlots(c.execAt).filter(s => now >= s.at && !(c.rv && c.rv[s.k])).map(s => s.k); }
function canAdjust(lastExecAt, now, lockMin) { const m = hm(lastExecAt); if (m === null) return { ok: true }; const L = lockMin === undefined ? 60 : lockMin; return now - m >= L ? { ok: true } : { ok: false, until: m + L, why: `${hhmm(m)} 刚调过，${hhmm(m + L)} 前不再动同一个对象，只提醒` }; }
function execState({ submitted, receipt, timeout, parts }) {
  if (parts && parts.length) { const ok = parts.filter(p => p.ok === true).length, bad = parts.filter(p => p.ok === false), unk = parts.filter(p => p.ok !== true && p.ok !== false); if (ok && (bad.length || unk.length)) return { state: '部分成功', why: '先停下后续动作，回后台核对差额', affected: bad.concat(unk).map(p => ({ obj: p.obj, amount: p.amount })) }; if (!ok && unk.length) return { state: '结果未知', why: '先回后台查真实状态，不要重复提交' }; return { state: bad.length ? '失败' : '成功' }; }
  if (submitted && !receipt && timeout) return { state: '结果未知', why: '回执超时：先回后台查真实状态，不要重复提交，避免重复扣费' };
  return { state: receipt ? '成功' : '待回执' };
}

/* ---------- 预算：平台 → 计划两层，分超了要拦（T04）；拆计划总额不变 ---------- */
function budgetCheck(cap, parts) {
  const sum = (parts || []).reduce((a, b) => a + (b || 0), 0);
  if (cap === null || cap === undefined) return { ok: false, why: '平台获批上限还没填' };
  return sum > cap ? { ok: false, over: sum - cap, sum, why: `分配合计 ${yuan(sum)} 超过获批上限 ${yuan(cap)}，多了 ${yuan(sum - cap)}，这份草案拦下` } : { ok: true, sum, left: cap - sum };
}
function splitCheck(orig, parts) { const sum = (parts || []).reduce((a, b) => a + (b || 0), 0); return sum === orig ? { ok: true, sum } : { ok: false, sum, why: `拆完合计 ${yuan(sum)}，原来是 ${yuan(orig)}，总额变了` }; }

/* ---------- 搜阅比（同来源同批笔记：先加分子、再加分母，不平均百分比）（T18、T19） ---------- */
function sybNotes(notes) {
  const per = (notes || []).map(n => { if (!n.reads) return { id: n.id, calc: false, why: '没有阅读数' }; if (n.searches === null || n.searches === undefined) return { id: n.id, calc: false, why: '没有阅读后搜索的归因数据，不可算（不能拿品牌总搜回填）' }; return { id: n.id, calc: true, reads: n.reads, searches: n.searches, pct: Math.round(n.searches / n.reads * 10000) / 100 }; });
  const ok = per.filter(x => x.calc), R = ok.reduce((a, b) => a + b.reads, 0), Q = ok.reduce((a, b) => a + b.searches, 0);
  return { per, total: R ? { reads: R, searches: Q, pct: Math.round(Q / R * 10000) / 100 } : null };
}
const seedRatio = (seed, plays) => (!plays || seed === null || seed === undefined) ? { calc: false, why: '缺播放或种草搜' } : { calc: true, pct: Math.round(seed / plays * 10000) / 100, perK: Math.round(seed / plays * 1e5) / 100 };

/* ---------- 同批券核销（直播单独剔，T24） ---------- */
function redemption({ sold, used, liveSold, liveUsed }) {
  if (!sold) return { calc: false, why: '有效售券数还没填' };
  const all = Math.round(used / sold * 1000) / 10;
  const ls = liveSold || 0, lu = liveUsed || 0; if (sold - ls <= 0) return { calc: true, all, noLive: null, why: '全是直播券' };
  return { calc: true, all, noLive: Math.round((used - lu) / (sold - ls) * 1000) / 10, text: `全体 ${used}÷${sold}=${all}%；剔直播（${used}−${lu}）÷（${sold}−${ls}）=${Math.round((used - lu) / (sold - ls) * 1000) / 10}%` };
}
/* 品牌费分摊（T25）：按比例分，合计不变 */
function splitFee(total, shares) {
  const s = (shares || []).reduce((a, b) => a + b, 0); if (!s) return null;
  const parts = shares.map(x => Math.floor(total * x / s)); let rest = total - parts.reduce((a, b) => a + b, 0); for (let i = 0; rest > 0; i++, rest--) parts[i % parts.length]++;
  return { parts, sum: parts.reduce((a, b) => a + b, 0) };
}
/* 保本线（SOP 04.3）：缺值或分母不对就写原因、不给结论 */
function breakEven({ price, gross, commission, redeem, coef, ad, kol, paid }) {
  const miss = []; [['券均价', price], ['单券毛利', gross], ['佣金率', commission], ['核销率', redeem], ['门店系数', coef], ['广告消耗', ad]].forEach(([n, v]) => { if (v === null || v === undefined || v === '') miss.push(n); });
  if (miss.length) return { calc: false, why: '还没填：' + miss.join('、') };
  if (!price) return { calc: false, why: '券均价是 0，算不了' }; if (!ad) return { calc: false, why: '广告消耗是 0，算不了' }; if (!redeem) return { calc: false, why: '核销率是 0，没有保本线' };
  const m = (gross - price * commission / 100) / price; if (m <= 0) return { calc: false, why: '扣佣后毛利率不是正数，没有保本线' }; if (coef <= 0) return { calc: false, why: '门店系数不是正数' };
  const be = (1 + (kol || 0) / ad) / (redeem / 100 * m * coef); const r = { calc: true, margin: Math.round(m * 1000) / 10, be: Math.round(be * 100) / 100 };
  if (paid !== null && paid !== undefined && paid !== '') { r.roi = Math.round(paid / ad * 100) / 100; r.text = r.roi >= r.be ? '实际支付 ROI 不低于这组假设的保本线' : '实际支付 ROI 低于这组假设的保本线，复核成本和核销后再决定'; }
  return r;
}
const smallSample = (orders, n) => orders !== null && orders !== undefined && orders < (n || 3);

/* ---------- 复盘节点（T27）：第 7 天调整决定、第 14 天追未结券、第 15 天下一轮 ---------- */
const MILESTONES = [
  { d: 7, name: '第 7 天', need: '每条计划、词、素材写 加 / 保 / 换 / 停 / 继续观察；词无消耗仍走相关性和提价规则' },
  { d: 14, name: '第 14 天', need: '补录同批支付和核销，没到期的券标未结清，继续追' },
  { d: 15, name: '第 15 天', need: '套餐、内容、达人、预算、下一轮任务；没成熟的核销继续挂账' }];
function milestones(first, today) {
  if (!first) return MILESTONES.map(m => Object.assign({ date: null, due: false }, m));
  const t0 = Date.parse(first + 'T00:00:00Z'); return MILESTONES.map(m => { const date = new Date(t0 + m.d * 864e5).toISOString().slice(0, 10); return Object.assign({ date, due: !!today && today >= date }, m); });
}

/* ---------- 调研和选词的几条检查（T01–T03） ---------- */
const ROUTES6 = ['抖音指数', '来客生意经', '美团经营宝', '小红书灵犀', '生意经热点洞察', '生意经搜索分析'];
function routesState(rows) { const miss = ROUTES6.filter(n => { const r = (rows || []).find(x => x.src === n); return !r || r.state === '缺权限'; }); return { miss, go: ROUTES6.length - miss.length, text: miss.length ? `${miss.join('、')} 标缺，其余照常做` : '六路都有' }; }
function baselineFor(plan, other) { if (!plan.hist) return { base: null, why: '没有投放历史：只看预算花没花完，不拿别的店当基准' + (other ? `（不借 ${other}）` : '') }; return { base: plan.histRef || null }; }
function wordComparable(a, b) {
  const why = []; if (a.kind !== b.kind) why.push(`一个是${a.kind}、一个是${b.kind}`); if (a.region !== b.region) why.push('地区不同');
  return why.length ? { ok: false, why: why.join('，') + '：分列，不能直接比，不换算，暂不自动分档' } : { ok: true };
}
const compLead = c => (c && c.deal) ? { kind: '对标店' } : { kind: '竞对线索', todo: '待核对应分店、价格、受众和结果' };

/* 一件事的识别：店、平台、计划、对象、规则、事件周期 */
const eventKey = o => [o.store, o.plat, o.plan || '', o.obj || '', o.rule, o.cycle || ''].join('|');
const LEVEL = { now: '马上处理', shift: '当班复查', morning: '晨报里带', check: '当班复查', watch: '观察', info: '记录' };
const RULE_LV = { R01: 'now', R02: 'now', R05: 'now', R03: 'morning', R04: 'morning', R06: 'shift', R07: 'shift', R08: 'shift', R09: 'shift', R10: 'shift', R11: 'morning', R12: 'morning', R13: 'shift' };

module.exports = { fen, yuan, hm, hhmm, isWeekend, PEAK0, peaksOf, peakAt, scanEvery, PLAN_ST, planGate, incAcross, judgePlan, exposureDrop, roiDrop, wordZero, socChange, bidWatch, effectiveBid, socTrial, readNoSearch, crowdMat, adjRisk, verOf, approvalCheck, execRegister, reviewSlots, reviewDue, canAdjust, execState, budgetCheck, splitCheck, sybNotes, seedRatio, redemption, splitFee, breakEven, smallSample, MILESTONES, milestones, ROUTES6, routesState, baselineFor, wordComparable, compLead, eventKey, LEVEL, RULE_LV, REVIEW };
