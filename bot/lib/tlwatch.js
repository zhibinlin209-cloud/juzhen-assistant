/* 投流 Agent · 盯盘页（林总 12-19 凌晨：「盯盘单开一页，以后要做到半小时或一小时的监测；要一目了然：哪个异常、哪个正常、ROI 多少」）
 * 规矩全部照 12-17、12-18 两天的课和 12-18 下午林总定的口径（tlrules.js 里的 R01–R13），这里不另加线：
 *   平时每小时看一次；午高峰 10:00–13:00、晚高峰 16:00–20:00（周末到 21:00）每 30 分钟一次；
 *   预算在高峰结束前花完（R01）、高峰里整整 60 分钟一分没花（R02）、数据或投放断了（R05）：马上处理；
 *   抖音互动计划曝光比前一天同点少 20% 以上（R06）、全域实际 ROI 比前一天低（R07）、小红书词整天没消耗（R08）、
 *   占有率或位次掉了（R09）、大盘出价比基准变了 0.02 元（R10）、调价后 60/90/120 分钟复查（R13）：当班复查。
 * 灯只由这些规则决定：红 = 马上处理，黄 = 当班复查，绿 = 在投、规则都没触发，灰 = 没在投或没有数。
 * 数从哪来（都是只读，系统不碰任何投放）：
 *   美团推广通：插件每 55 分钟读一次推广列表的「今日」实时数（tgtlive，9:00–24:00）；
 *   抖音本地推：开放平台接口每小时拉一次账户的小时数（oe.hoursOf）；接口不给成交金额，ROI 算不了，只给每个转化花多少；
 *   小红书聚光：接口第二天 10:30 才有数，当天的消耗、大盘价、占有率要插件读或人填（投流档案里的读数）；
 *   投流档案（tl.js）：人登记的计划、词、读数，照原样过一遍规则。
 * 纯计算，不写文件、不发消息。只给老板（web.js /api/tl/* 那道门）。 */
'use strict';
const R = require('./tlrules');
const { canon, RULES, CLOSED } = require('./adfx');
const storeOf = n => { const x = String(n || '').replace(/\s+/g, ''); return RULES.some(([re]) => re.test(x)) ? canon(x) : ''; }; /* 认不出门店就给空，不把原名当店名 */

const bjD = t => new Date((t || Date.now()) + 8 * 3600e3);
const ymd = t => bjD(t).toISOString().slice(0, 10);
const minOf = t => { const d = bjD(t); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const addD = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const r2 = x => Math.round(x * 100) / 100;
const short = s => String(s || '').replace(/^YES也是大排档|^YES/, '').replace(/[()（）]/g, '').trim();

/* 老师怎么说：每条规则对应的处理办法（原话整理自 c2 每天盯盘、c3 调价和复查两步，见 tlcourse.js） */
const ADVICE = {
  R01: '高峰还没结束钱就花完了：马上处理。先看是哪个词、哪条素材吃掉的；要挪预算还是补预算由您定，系统不加钱。',
  R02: '高峰里整整一小时没花钱：马上处理。先排除数据断了（报表时间没走、计划暂停、余额不够）；词没消耗先看笔记和词相不相关，相关再按我们自己的出价上浮 15% 左右试，不相关换内容，不放弃这个词。',
  R03: '新计划只看预算花没花完、几点花完，不拿别的店来比。',
  R05: '这是数据或投放断了，不是零消耗：先补数，这段时间的效果不判断。',
  R06: '曝光比前一天同点少 20% 以上：先看素材、出价、预算有没有变，排查后再定。',
  R07: '全域实际 ROI 比前一天低：先查订单、退款、直播、素材；实际下滑本身不能决定把目标往下调。高峰跑不动才降目标，参照昨天实际 ROI 或今天最近两小时最高的实际 ROI。',
  R08: '这个词一整天没消耗：先看笔记和词相不相关；相关再提价（按我们自己的出价上浮 15% 左右），不相关换内容。不放弃这个词。',
  R09: '占有率或位次掉了：目标第一实际第二第三，看大盘价和我们的出价，可以提价争位；已经第一、占有率只有 40%–50%，先查当天预算是不是花完了。',
  R10: '大盘出价比基准（建计划那一刻，调过价就是调价那一刻）变了 0.02 元：大盘变了、我们的消耗没变就维持；要提价按我们自己的出价上浮 15% 左右。',
  R13: '调完 1 小时内不再动同一个对象；60、90、120 分钟各看一次，效果一般 40–60 分钟才显出来。',
};
const lightOf = lv => lv === 'now' ? 'red' : (lv === 'shift' || lv === 'check' || lv === 'morning') ? 'yellow' : null;
const worst = L => L.includes('red') ? 'red' : L.includes('yellow') ? 'yellow' : null;

/* 一个计划的一串累计读数 → 过一遍课程规则（R01 R02 R03 R05） */
function judge(plan, snaps, now, date, peaks) {
  const r = R.judgePlan(plan, snaps, { date, now, peaks });
  const F = r.findings.filter(f => f.level !== 'info');
  return { light: worst(F.map(f => lightOf(f.level))) || (r.state === '投放中' ? 'green' : 'grey'), state: r.state, findings: F, info: r.findings.filter(f => f.level === 'info').map(f => f.text) };
}

/* 美团推广通：今天每次快照里每个计划的累计花费 */
function mtChannel(tgtLive, date, now, peaks) {
  const o = tgtLive && tgtLive.snapsOf ? tgtLive.snapsOf(date) : null, snaps = (o && o.snaps) || [];
  const ch = { key: 'mt', name: '美团推广通', src: '插件每 55 分钟读一次推广列表「今日」实时数（平台 5 分钟更新），9:00–24:00', rows: [], every: '约 1 小时一次' };
  if (!tgtLive) { ch.why = '推广通小时监测没接上'; return ch; }
  if (!snaps.length) { ch.why = now < 9 * 60 ? '9 点以后插件才开始读' : '今天还没读到（看装了插件的电脑开着没有、推广通登录着没有）'; return ch; }
  const last = snaps[snaps.length - 1]; ch.last = R.hhmm(minOf(last.t));
  if (last.fin) ch.balance = { bal: last.fin.bal, voucher: last.fin.voucher };
  const yo = tgtLive.snapsOf(addD(date, -1)); const ySet = new Set(((yo.snaps || []).slice(-1)[0] || { rows: [] }).rows.map(r => r.id));
  for (const r of last.rows) {
    const store = storeOf(r.shop) || short(r.shop); if (CLOSED.test(store) || CLOSED.test(r.shop || '')) continue;
    const on = r.status === 1; if (!on && !r.charge) continue;
    const S = snaps.map(s => { const x = s.rows.find(z => z.id === r.id); return x ? { at: minOf(s.t), dataAt: minOf(s.t), spent: Math.round((x.charge || 0) * 100), status: x.status === 1 ? '投放中' : '暂停' } : null; }).filter(Boolean);
    const j = on ? judge({ id: r.id, name: r.name, status: '投放中', hist: ySet.has(r.id), budget: r.budget ? Math.round(r.budget * 100) : null }, S, now, date, peaks) : { light: 'grey', state: '没在投（今天花过）', findings: [], info: [] };
    const hourly = []; for (let i = 0; i < S.length; i++) hourly.push({ h: R.hhmm(S[i].at), v: r2(((S[i].spent - (i ? S[i - 1].spent : 0)) / 100)) });
    ch.rows.push({ id: r.id, store, plan: r.name || r.id, light: j.light, state: j.state, spend: r2(r.charge || 0), budget: r.budget || null, pct: r.budget ? Math.round(r.charge / r.budget * 100) : null,
      orders: r.tg || 0, cpo: r.tg ? r2(r.charge / r.tg) : null, click: r.click || 0, cpc: r.click ? r2(r.charge / r.click) : null, pv: r.pv || 0,
      roi: null, roiWhy: '推广通实时数只给团购单数、不给成交金额，ROI 第二天日报表才有；这里先看每单成本', hourly, findings: j.findings, info: j.info });
  }
  return ch;
}

/* 抖音本地推：每个账户今天每小时的消耗；账户层没有预算，只看高峰零消耗和数据断没断 */
function dyChannel(oe, date, now, peaks) {
  const ch = { key: 'dy', name: '抖音本地推', src: '开放平台接口每小时拉一次账户的小时数（7 点以后）', rows: [], every: '1 小时一次' };
  if (!oe || !oe.hoursOf) { ch.why = '本地推接口没接上'; return ch; }
  const T = oe.hoursOf(date), Y = oe.hoursOf(addD(date, -1)); ch.last = T.at ? R.hhmm(minOf(T.at)) + (ymd(T.at) === date ? '' : `（${ymd(T.at)}）`) : '';
  const ids = Object.keys(T.hours);
  if (!ids.length) { ch.why = now < 7 * 60 ? '7 点以后才开始拉' : '今天还没拉到小时数'; return ch; }
  for (const id of ids) {
    const H = T.hours[id] || [], YH = (Y.hours || {})[id] || [];
    const name = T.accts[id] || id, store = storeOf(name);
    if (store && CLOSED.test(store)) continue;
    let cum = 0; const S = [], hourly = []; const nowH = Math.floor(now / 60);
    for (let h = 0; h <= Math.min(23, nowH); h++) { const x = H[h]; if (!x) continue; cum += x.cost || 0; S.push({ at: (h + 1) * 60, dataAt: (h + 1) * 60, spent: Math.round(cum * 100), status: '投放中' }); hourly.push({ h: String(h).padStart(2, '0') + ':00', v: r2(x.cost || 0), show: x.show || 0, conv: x.conv || 0 }); }
    const sum = k => H.reduce((t, x) => t + ((x && x[k]) || 0), 0), spend = r2(sum('cost')), conv = sum('conv'), show = sum('show');
    const ySpend = YH.reduce((t, x) => t + ((x && x.cost) || 0), 0);
    const live = spend > 0 || ySpend > 0;
    /* 同点曝光比前一天（R06 只对互动计划；账户层分不出计划目标，只摆数不亮灯） */
    let yShow = 0; for (let h = 0; h < Math.min(24, nowH); h++) yShow += (YH[h] && YH[h].show) || 0;
    let tShow = 0; for (let h = 0; h < Math.min(24, nowH); h++) tShow += (H[h] && H[h].show) || 0;
    const j = live ? judge({ id, name, status: '投放中', hist: ySpend > 0, budget: null }, S, now, date, peaks) : { light: 'grey', state: '今天、昨天都没花钱', findings: [], info: [] };
    ch.rows.push({ id, store: store || '分不出门店', plan: name, light: j.light, state: j.state, spend, budget: null, pct: null, conv, cpo: conv ? r2(spend / conv) : null, show,
      expo: yShow ? { y: yShow, t: tShow, chg: Math.round((tShow - yShow) / yShow * 100) } : null,
      roi: null, roiWhy: '本地推接口不给成交金额，ROI 算不了；看每个转化花多少，全域 ROI 要在后台看或人填', hourly, findings: j.findings, info: j.info });
  }
  ch.rows.sort((a, b) => b.spend - a.spend);
  if (!ch.rows.some(r => r.light !== 'grey')) ch.why = '今天没有在投的本地推账户';
  ch.auto = ch.rows.length;
  return ch;
}

/* 投流档案（人登记的计划、词、读数）：照 tl.evaluate 原样过规则 */
function caseParts(tl, now) {
  const all = tl && tl._t ? tl._t.all() : [], real = all.filter(c => !c.drill), use = real.length ? real : all.filter(c => c.drill).slice(0, 1);
  const plans = [], words = [], alerts = [];
  for (const c of use) {
    const ev = tl.evaluate(c, now), sec = c.sec || {}, store = (sec.store || {}).门店 || c.title || '';
    const be = ev.calc && ev.calc.be;
    for (const p of (sec.plans || []).filter(p => p.计划编号)) {
      const S = (sec.snaps || []).filter(s => s.计划编号 === p.计划编号 && s.日期 === ev.today).sort((a, b) => String(a.本次数据时间).localeCompare(String(b.本次数据时间)));
      const last = S[S.length - 1] || {}, ro = S.filter(s => s.当日实际ROI !== undefined).pop();
      const F = ev.findings.filter(f => f.plan === p.计划编号 && !f.obj);
      const po = ev.plans[p.计划编号] || {};
      plans.push({ case: c.id, drill: !!c.drill, plat: p.平台, store, plan: p.计划编号, type: p.计划类型 || '', status: p.状态 || '草案',
        light: worst(F.map(f => lightOf(f.level))) || (po.state === '投放中' ? 'green' : 'grey'), state: po.state || p.状态,
        spend: last.今日累计 !== undefined ? r2(last.今日累计 / 100) : null, budget: p.日预算 ? r2(p.日预算 / 100) : null, pct: p.日预算 && last.今日累计 !== undefined ? Math.round(last.今日累计 / p.日预算 * 100) : null,
        last: last.本次数据时间 || '', roi: ro ? ro.当日实际ROI : null, roiPrev: ro ? ro.可比日同点ROI : null, roiTarget: p.目标ROI !== undefined ? p.目标ROI : null,
        be: be && be.calc ? be.be : null, beWhy: be && !be.calc ? be.why : '',
        hourly: S.map((s, i) => ({ h: s.本次数据时间, v: r2(((s.今日累计 || 0) - (i ? (S[i - 1].今日累计 || 0) : 0)) / 100) })) });
    }
    for (const w of (sec.words || []).filter(w => w.计划编号 && w.计划词编号)) {
      const wo = ev.words[w.计划词编号] || {}, F = ev.findings.filter(f => f.obj === w.关键词);
      const sc = (sec.scans || []).filter(s => s.计划词编号 === w.计划词编号).sort((a, b) => String(a.日期 + a.扫描时间).localeCompare(String(b.日期 + b.扫描时间)));
      const lastSc = sc[sc.length - 1] || {}, lastSoc = sc.filter(s => s.本期占有率 !== undefined || s.本期位次 !== undefined).pop() || {};
      const plan = (sec.plans || []).find(p => p.计划编号 === w.计划编号) || {};
      words.push({ case: c.id, drill: !!c.drill, store, plan: w.计划编号, word: w.关键词, target: w.目标位次 || '', live: plan.状态 === '投放中',
        light: worst(F.map(f => lightOf(f.level))) || (plan.状态 === '投放中' ? 'green' : 'grey'),
        own: wo.own != null ? r2(wo.own / 100) : null, base: wo.base != null ? r2(wo.base / 100) : null, open: wo.open != null ? r2(wo.open / 100) : null,
        market: lastSc.当前大盘价 !== undefined ? r2(lastSc.当前大盘价 / 100) : null, marketAt: lastSc.扫描时间 ? `${lastSc.日期 === ev.today ? '' : lastSc.日期 + ' '}${lastSc.扫描时间}` : '',
        diff: lastSc.当前大盘价 !== undefined && wo.base != null ? r2((lastSc.当前大盘价 - wo.base) / 100) : null,
        trial: wo.trial && wo.trial.val != null ? r2(wo.trial.val / 100) : null, share: lastSoc.本期占有率 !== undefined ? lastSoc.本期占有率 : null, rank: lastSoc.本期位次 !== undefined ? lastSoc.本期位次 : null,
        spentY: (x => x === undefined ? null : r2(x / 100))((sc.filter(s => s.日期 === addD(ev.today, -1) && s.当日消耗 !== undefined).pop() || {}).当日消耗) });
    }
    for (const f of ev.findings) { const l = lightOf(f.level); if (!l) continue; const o = (c.events || {})[f.key] || {}; alerts.push({ src: 'case', case: c.id, drill: !!c.drill, key: f.key, light: l, rule: f.rule, plat: f.plat || '', store, plan: f.plan || '', obj: f.obj || '', text: f.text, advice: ADVICE[f.rule] || '', claimed: !!o.claimed, first: o.first || 0 }); }
  }
  return { plans, words, alerts, drill: !real.length && use.length > 0, cases: real.length };
}

function watch({ tl, oe, tgtLive, jgd }, t) {
  const at = t || Date.now(), date = ymd(at), now = minOf(at), peaks = R.peaksOf(null, date), pk = R.peakAt(peaks, now), every = R.scanEvery(peaks, now);
  const next = Math.ceil((now + 1) / every) * every;
  const C = caseParts(tl, at), chans = [mtChannel(tgtLive, date, now, peaks), dyChannel(oe, date, now, peaks)];
  /* 小红书聚光：当天的数只有档案里登记的；接口第二天才有 */
  const js = jgd && jgd.summary ? (() => { try { return jgd.summary(addD(date, -1), addD(date, -1), addD(date, -2), addD(date, -2)); } catch (e) { return null; } })() : null;
  const xhs = { key: 'xhs', name: '小红书聚光', src: '聚光接口第二天 10:30 才有前一天的数；当天消耗、大盘出价、占有率要插件读或在投流档案里登记', rows: C.plans.filter(p => p.plat === '小红书').map(p => Object.assign({}, p)), every: '人登记 / 插件读',
    yday: js && js.ok ? { d: addD(date, -1), cost: r2((js.C || {}).cost || 0), show: (js.C || {}).show || 0, click: (js.C || {}).click || 0 } : null };
  if (!xhs.rows.length) xhs.why = C.drill ? '' : '投流档案里还没有登记在投的小红书计划';
  const dyCase = C.plans.filter(p => p.plat === '抖音');
  chans.unshift(xhs); if (dyCase.length) { chans[2].rows = dyCase.concat(chans[2].rows); if (chans[2].why === '今天没有在投的本地推账户') chans[2].why = '自动读到的本地推账户今天都没花钱'; }
  /* 自动读到的数也进「先处理」 */
  const alerts = C.alerts.slice();
  for (const ch of chans) for (const r of ch.rows) if (!r.case) for (const f of r.findings || []) { const l = lightOf(f.level); if (l) alerts.push({ src: ch.key, light: l, rule: f.rule, plat: ch.name, store: r.store, plan: r.plan, obj: '', text: f.text, advice: ADVICE[f.rule] || '' }); }
  /* 同一个对象的调价复查只留最近到点的那一次（60/90/120 三条并成一条） */
  for (let i = alerts.length - 1; i >= 0; i--) { const a = alerts[i]; if (a.rule !== 'R13') continue; if (alerts.some((b, j) => j > i && b.rule === 'R13' && b.case === a.case && b.plan === a.plan && b.obj === a.obj)) alerts.splice(i, 1); }
  alerts.sort((a, b) => (a.light === 'red' ? 0 : 1) - (b.light === 'red' ? 0 : 1) || (a.claimed ? 1 : 0) - (b.claimed ? 1 : 0));
  const rows = [].concat(...chans.map(c => c.rows)).concat(C.words.map(w => Object.assign({ isWord: 1 }, w)));
  const cnt = l => rows.filter(r => r.light === l).length;
  const inSum = r => C.drill || !r.drill; /* 没有真档案时总数用演练档案的，页面上标「演练」 */
  const spendAll = chans.reduce((s, c) => s + c.rows.filter(r => inSum(r) && r.spend).reduce((a, r) => a + r.spend, 0), 0);
  const budAll = chans.reduce((s, c) => s + c.rows.filter(r => inSum(r) && r.budget && r.light !== 'grey').reduce((a, r) => a + r.budget, 0), 0);
  return { ok: true, date, now: R.hhmm(now), weekend: R.isWeekend(date),
    mode: { peak: pk ? pk.name : '', every, next: R.hhmm(next % 1440), peaks: peaks.map(p => ({ name: p.name, from: R.hhmm(p.from), to: R.hhmm(p.to % 1440) })) },
    sum: { spend: r2(spendAll), budget: r2(budAll), red: alerts.filter(a => a.light === 'red').length, yellow: alerts.filter(a => a.light === 'yellow').length, /* 红黄按要处理的事数，绿灰按计划和词数 */ green: cnt('green'), grey: cnt('grey') },
    alerts, chans, words: C.words, drill: C.drill, cases: C.cases, advice: ADVICE };
}

module.exports = { watch, ADVICE };
