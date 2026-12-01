/* 门店营销体检·决策总览（真实数据版，只给老板看；林总 12-01「三个都要」）
 * 两条链：平台链（花费→曝光→点击→浏览→团购）用推广通私表；生意链（实收营业额）用管家/日报（opsreport.rangeData）
 * 增量怎么算：投放店「本期 vs 前一期」营业额变化，减去参照店（这两期都没投或几乎没投的店）同期变化 = 跑赢参照多少
 * 只有一种对比方法 → 证据等级最多「中」；要「高」得做停投/重开实验。核销、本地推、聚光、DOU+ 没接入前一律写「待接入」，不猜
 * 输出给 tijian.html 的 ?real=1 用；营收只在老板登录时返回
 */
'use strict';
const DAY = 864e5;
const norm = s => String(s || '').replace(/YES也是大排档|YES也是|粤迹/g, '').replace(/[()（）\s]/g, '').replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, '').replace(/店$/, '');
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const pc = (a, b) => (b ? (a - b) / b : null);

// spendRows: [{ts, store, 花费, 曝光, 点击, 商户浏览量, 团购订单量}]；rev(from,to) → {rows:[{store,total,n,prev:{total}}], gjOk}
function compute({ spendRows, rev, caps, days = 28, today = Date.now() }) {
  const to = ymd(today - DAY), from = ymd(today - days * DAY), pFrom = ymd(today - 2 * days * DAY), pTo = ymd(today - (days + 1) * DAY);
  const R = rev(from, to); const stores = (R.rows || []).map(r => r.store);
  const sp = {}; const add = (k, per, o) => { const a = (sp[k] = sp[k] || { cur: z(), prev: z() })[per]; for (const f of F) a[f] += +o[f] || 0; a.days.add(ymd(o.ts)); };
  const F = ['花费', '曝光', '点击', '商户浏览量', '团购订单量']; function z() { const o = { days: new Set() }; F.forEach(f => (o[f] = 0)); return o; }
  for (const o of spendRows || []) { const d = ymd(o.ts); const k = norm(o.store); if (d >= from && d <= to) add(k, 'cur', o); else if (d >= pFrom && d <= pTo) add(k, 'prev', o); }
  const lastSpend = (spendRows || []).reduce((m, o) => Math.max(m, o.ts || 0), 0);
  const capOf = s => { const c = caps || {}; for (const [k, v] of Object.entries(c)) if (norm(k) === norm(s)) return v; return 0; };
  const list = (R.rows || []).map(r => {
    const s = sp[norm(r.store)] || { cur: z(), prev: z() };
    const revCur = r.missing ? null : r.total, revPrev = r.missing || !r.prev ? null : r.prev.total;
    return { store: r.store, name: norm(r.store), cap: capOf(r.store), spend: s.cur['花费'], spendPrev: s.prev['花费'], imp: s.cur['曝光'], impPrev: s.prev['曝光'], click: s.cur['点击'], clickPrev: s.prev['点击'], pv: s.cur['商户浏览量'], pvPrev: s.prev['商户浏览量'], tg: s.cur['团购订单量'], tgPrev: s.prev['团购订单量'], rev: revCur, revPrev, revDays: r.missing ? 0 : r.n };
  });
  const isRef = x => x.spend < 300 && x.spendPrev < 300 && x.rev != null && x.revPrev != null;
  let ref = list.filter(isRef), refKind = '停投店';
  const inv = list.filter(x => x.spend >= 300 && x.rev != null && x.revPrev != null);
  if (!ref.length) { ref = list.filter(x => !inv.includes(x) && x.rev != null && x.revPrev != null); refKind = '其他店'; }
  const sum = (L, k) => L.reduce((t, x) => t + (x[k] || 0), 0);
  const refG = ref.length ? pc(sum(ref, 'rev'), sum(ref, 'revPrev')) : null;
  for (const x of inv) {
    x.revG = pc(x.rev, x.revPrev); x.spendG = pc(x.spend, x.spendPrev); x.tgG = pc(x.tg, x.tgPrev); x.diff = x.revG != null && refG != null ? x.revG - refG : null;
    x.lift = x.diff != null ? x.diff * x.revPrev : null; // 跑赢参照折成的营业额（粗估，不是利润）
    x.verdict = verdict(x); x.evidence = refG == null ? '低' : ref.length >= 2 && x.revDays >= days * 0.9 ? '中' : '低';
  }
  const invRev = sum(inv, 'rev'), invPrev = sum(inv, 'revPrev'); const invG = pc(invRev, invPrev);
  const T = { spend: sum(list, 'spend'), spendPrev: sum(list, 'spendPrev'), imp: sum(inv, 'imp'), impPrev: sum(inv, 'impPrev'), click: sum(inv, 'click'), clickPrev: sum(inv, 'clickPrev'), pv: sum(inv, 'pv'), pvPrev: sum(inv, 'pvPrev'), tg: sum(inv, 'tg'), tgPrev: sum(inv, 'tgPrev'), rev: invRev, revPrev: invPrev, revG: invG, refG, diff: invG != null && refG != null ? invG - refG : null };
  T.lift = T.diff != null ? T.diff * invPrev : null;
  const ch = [{ k: 'tgt', n: '推广通', spend: T.spend, verdict: inv.length ? verdict({ diff: T.diff, tgG: pc(T.tg, T.tgPrev), spendG: pc(T.spend, T.spendPrev) }) : '继续验证', live: true }].concat(['本地推', '聚光', 'DOU+'].map(n => ({ k: n, n, spend: null, verdict: '待接入', live: false })));
  const sorted = inv.slice().sort((a, b) => (a.diff ?? 0) - (b.diff ?? 0));
  return { real: true, from, to, pFrom, pTo, days, spendTo: lastSpend ? ymd(lastSpend) : null, gjOk: !!R.gjOk, refKind, ref: ref.map(x => ({ name: x.name, revG: pc(x.rev, x.revPrev) })), inv: inv.map(x => ({ name: x.name, cap: x.cap, spend: x.spend, spendPrev: x.spendPrev, spendG: x.spendG, tg: x.tg, tgPrev: x.tgPrev, tgG: x.tgG, rev: x.rev, revPrev: x.revPrev, revG: x.revG, diff: x.diff, lift: x.lift, verdict: x.verdict, evidence: x.evidence })), T, ch, finding: finding(T, sorted, refKind, ref.length), missing: ['美团后台核销', '本地推', '聚光', 'DOU+'] };
}
// 单店：推广通这一店该怎么办（规则写死在这里，方便林总改）
function verdict(x) {
  if (x.diff == null) return '继续验证';
  if (x.diff >= 0.05 && (x.tgG == null || x.tgG > 0)) return '加投';
  if (x.diff <= -0.05 && (x.spendG == null || x.spendG >= 0)) return '减停';
  if (x.diff < 0.02 && x.spendG != null && x.spendG >= 0.2) return '换法子';
  return '继续验证';
}
function finding(T, sorted, refKind, nRef) {
  const p = v => (v == null ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%');
  if (T.diff == null) return '营业额或参照店数据不全，这期先不下结论，等数据补齐。';
  const L = [`投放店营业额 ${p(T.revG)}，${refKind}（${nRef} 家）${p(T.refG)}，${Math.abs(T.diff) < 0.005 ? '和参照差不多' : `跑${T.diff >= 0 ? '赢' : '输'}参照 ${p(Math.abs(T.diff)).replace('+', '')}`}。`];
  if (Math.abs(T.diff) < 0.02) L.push('花的钱和参照店比，看不出带来了额外营业额。');
  const w = sorted[0], b = sorted[sorted.length - 1];
  if (w && w.diff != null && w.diff < -0.03) L.push(`最需要看的是 ${w.name}：跑输参照 ${p(-w.diff).replace('+', '')}。`);
  if (b && b !== w && b.diff != null && b.diff > 0.03) L.push(`${b.name} 跑赢参照 ${p(b.diff)}，可以考虑先在这里验证加投。`);
  return L.join('');
}
module.exports = { compute, norm };
