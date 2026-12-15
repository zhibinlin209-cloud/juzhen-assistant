/* 老板驾驶舱首页「从发内容到营业额」+「今天先做这几件」+「数据到哪天」，和投放效果那一页最上面的判断（12-16，林总：把案例链路 DEMO 里值得学的搬进自己的驾驶舱）。
   纯函数：不读数据文件、不 require 别的模块、不发消息、不写任何东西。
   - 真驾驶舱：web.js 的 computeState 把 adfx（近 7 天和前 7 天）、各店异常、差评、推广通建议、各数据源状态喂进来 → /api/state 的 loop（只给老板：营销部 mkt、投流 ad 两个账号那里都置空，里面有营业额）
   - 演示版：demo-state.js 喂编的数，算法同一份
   规矩：涨跌一律按「每天平均」比；一段里有数的天不到一半就不算涨跌；前后对比只当线索，不写成「证明了广告有用」。 */
'use strict';

const need = n => Math.min(Math.ceil(n / 2), 7);
const fmt = n => n == null ? '—' : Math.round(n).toLocaleString('en-US');
const sg = x => x == null ? '—' : x === 0 ? '持平' : (x > 0 ? '+' : '') + x + '%';
const md = d => d ? String(d).slice(5, 10).replace('-', '/') : '';
const sh = n => String(n || '').replace(/^(深圳|广州|佛山|珠海|东莞|惠州)(?=.)/, '');
const addD = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/* 一个指标在两段里的合计、有数的天数、每天平均的涨跌 */
function meter(J) {
  const A = J.daily || [], B = J.pdaily || [], memo = {};
  const s = (L, k) => { let t = 0, n = 0; for (const x of L) if (x[k] != null) { t += x[k]; n++; } return { t, n }; };
  return k => memo[k] || (memo[k] = (() => {
    const c = s(A, k), p = s(B, k), full = c.n >= need(A.length) && p.n >= need(B.length), ca = c.n ? c.t / c.n : 0, pa = p.n ? p.t / p.n : 0;
    return { c: c.n ? c.t : null, p: p.n ? p.t : null, cn: c.n, pn: p.n, ca, pa, full, pc: full && p.t > 0 ? Math.round((ca - pa) / pa * 100) : null };
  })());
}
/* 几份数据加在一起（比如美团访问 + 抖音访问）：合计把有数的都加上；涨跌只用两段都有数的那几份算 */
function both(M, ks) {
  const has = ks.filter(k => M(k).c != null), cmp = ks.filter(k => M(k).pc != null);
  const ca = cmp.reduce((t, k) => t + M(k).ca, 0), pa = cmp.reduce((t, k) => t + M(k).pa, 0);
  return { v: has.length ? has.reduce((t, k) => t + M(k).c, 0) : null, pc: cmp.length && pa > 0 ? Math.round((ca - pa) / pa * 100) : null };
}
const SP = [['tgt', '美团推广通'], ['oe', '抖音本地推'], ['ad', '巨量营销'], ['jg', '小红书聚光']];
function spend(M) {
  const tc = SP.reduce((t, [k]) => t + (M(k).c || 0), 0), tp = SP.reduce((t, [k]) => t + (M(k).p || 0), 0);
  const ca = SP.reduce((t, [k]) => t + M(k).ca, 0), pa = SP.reduce((t, [k]) => t + M(k).pa, 0);
  const thin = SP.some(([k]) => (M(k).c > 0 || M(k).p > 0) && !M(k).full); /* 哪一份花费的天数不够，合计就不比 */
  return { tc, tp, pc: !thin && pa > 0 ? Math.round((ca - pa) / pa * 100) : null, used: SP.filter(([k]) => M(k).c > 0).map(x => x[1]), thin };
}

/* ---------- 这段时间的投放，值不值 ----------
   只有推广通能分到每家店，所以判断用「投了的店」和「没投的店、同商圈的同行」比：多涨（多跌）5 个点以上才算有差别；花费变化不到 15% 的，看不出是不是广告带来的 */
const DIFF = 5, MOVE = 15;
function verdict(J) {
  if (!J || !J.ok) return null;
  const A = J.daily || [], B = J.pdaily || [], M = meter(J), S = spend(M), tg = M('tgt');
  const okD = (c, p) => c >= need(A.length) && p >= need(B.length);
  const grp = (L, k, nk) => { let c = 0, cn = 0, p = 0, pn = 0; for (const s of L) { if (!s.c || !s.p || !okD(s.c[nk] || 0, s.p[nk] || 0)) continue; c += s.c[k]; cn += s.c[nk]; p += s.p[k]; pn += s.p[nk]; } return cn && pn && p > 0 ? Math.round((c / cn - p / pn) / (p / pn) * 100) : null; };
  const ST = (J.stores || []).filter(s => s.c && s.p && s.c.mtN), on = ST.filter(s => s.c.tgt > 0), never = ST.filter(s => !(s.c.tgt > 0) && !(s.p.tgt > 0)), stop = ST.filter(s => !(s.c.tgt > 0) && s.p.tgt > 0);
  const main = on.length ? on : stop, word = on.length ? '投了的' : '停投的';
  const onV = grp(main, 'mtVisit', 'mtN'), offV = grp(never, 'mtVisit', 'mtN'), peV = grp(main, 'pVisit', 'pN'), onT = grp(main, 'mtAmt', 'mtTN');
  const base = [offV, peV].filter(x => x != null), up = onV != null && base.length ? onV - Math.max(...base) : null, dn = onV != null && base.length ? onV - Math.min(...base) : null;
  /* 每家投了的店，比自己商圈的同行多涨了几个点（同行没数就和没投的店比） */
  const rank = main.map(s => { const v = grp([s], 'mtVisit', 'mtN'), q = grp([s], 'pVisit', 'pN'), b = q != null ? q : offV; return { s: sh(s.store), d: v != null && b != null ? v - b : null }; }).filter(x => x.d != null).sort((a, b) => b.d - a.d);
  const rl = rank.length, best = rl && rank[0].d >= DIFF && (rl < 2 || rank[0].d > rank[1].d) ? rank[0].s : '', worst = rl > 1 && rank[rl - 1].d < 0 && rank[rl - 1].d < rank[rl - 2].d ? rank[rl - 1].s : ''; /* 几家一样的就不点名 */
  const tu = both(M, ['mtAmt', 'dyAmt']), vi = both(M, ['mtVisit', 'dyUv']), rev = M('rev');
  const cmp = onV == null ? '' : [`${word} ${main.length} 家店，点开门店页的人 ${sg(onV)}`, offV != null ? `没投的 ${never.length} 家 ${sg(offV)}` : '', peV != null ? `同商圈的同行 ${sg(peV)}` : ''].filter(Boolean).join('，');
  let k = '', tone = '', v = '', why = '', todo = [];
  if (!S.tc && !S.tp) { k = 'none'; v = '这段时间没有投广告'; why = '门店这几天的涨跌，都和投放没关系。'; todo = ['想投就先挑一两家店小额试，别一次全开；开投前记住这一页的数，两周后回来比']; }
  else if (!(tg.c > 0) && !(tg.p > 0)) { k = 'front'; v = '钱花在抖音、小红书上，还看不出值不值'; why = `这几笔花费分不到每家店，没有「没投的店」可以对照，只能看前后：抖音门店页访问 ${sg(M('dyUv').pc)}，小红书搜品牌词 ${sg(M('xhsSearch').pc)}。`; todo = ['下次先只投一家店的定位，别的店不投，两周后回来比这两家']; }
  else if (!tg.full) { k = 'few'; v = '推广通的天数还不够，先不下结论'; why = `推广通的报表，这段只有 ${tg.cn}/${A.length} 天，前面那段只有 ${tg.pn}/${B.length} 天。`; }
  else if (onV == null || !base.length) { k = 'few'; v = '门店访问的天数还不够，先不下结论'; why = '美团经营宝的访问人数两段都要有一半以上的天才能比。'; }
  else {
    const fresh = tg.c > 0 && !(tg.p > 0), off = !(tg.c > 0), sc = fresh ? null : tg.pc, more = fresh || sc >= MOVE, less = !fresh && sc <= -MOVE;
    const mt = fresh ? '推广通是这段时间才开始投的' : off ? '推广通这段时间停投了' : `推广通每天花的钱${sc === 0 ? '没变' : (sc > 0 ? '多了 ' : '少了 ') + Math.abs(sc) + '%'}`;
    why = `${mt}。${cmp}。`;
    if (more && up >= DIFF) { k = 'up'; tone = 'good'; v = '钱多花了，点开门店的人也比别人多涨'; why += `比没投的、比同行至少多涨 ${up} 个点。`; todo = ['先按现在的预算再跑一周，还是多涨再加']; if (best) todo.push(`要加就先加在「${best}」，它比自己商圈的同行多涨最多`); if (onT != null && onT <= 0) todo.push('人多了，美团团购没多卖：先换套餐或主图，再谈加钱'); }
    else if (more) { k = 'upno'; tone = 'warn'; v = '钱多花了，点开门店的人没有比别人多涨'; todo = ['多花的那部分先退回去，别继续加']; if (worst) todo.push(`「${worst}」投了还不如自己商圈的同行：先换主图、换套餐，再投`); }
    else if (less && dn <= -DIFF) { k = 'down'; tone = 'warn'; v = off ? '推广通停投以后，点开门店的人也比别人少' : '钱少花了，点开门店的人也比别人少'; why += `比没投的、比同行至少多跌 ${-dn} 个点。`; todo = [worst ? `「${worst}」掉得最多：${off ? '可以先只给它开回来' : '可以先把它的预算加回一半'}，一周后再看` : off ? '可以先挑一家店开回来，一周后再看' : '可以先挑一家店把预算加回一半，一周后再看']; }
    else if (less) { k = 'downok'; tone = 'good'; v = off ? '推广通停投以后，点开门店的人没怎么少' : '钱少花了，点开门店的人没怎么少'; todo = [off ? '先不用急着开回来，再看一周' : '先别加回去，再看一周', '访问人数要是比同行多掉 5 个点以上，再考虑加回来']; }
    else { k = 'flat'; v = Math.abs(onV) < DIFF ? '花的钱没怎么变，点开门店的人也没怎么变' : `花的钱没怎么变，点开门店的人${onV > 0 ? '多' : '少'}了，算不到广告头上`; if (up >= DIFF) why += `投了的店多涨 ${up} 个点，是好苗头。`; todo = [`想弄清楚：挑一家投了的店${worst ? `（比如「${worst}」）` : ''}停投一周，别的店照投，再回来看这一页`, '弄清楚之前，预算先不动']; }
  }
  const lack = []; if (A.length < 14) lack.push(`只有 ${A.length} 天`); if (never.length < 2) lack.push(never.length ? '没投的店只有 1 家' : '没有一直没投的店做对照'); if (k !== 'front' && tg.cn < A.length) lack.push('推广通报表没收全');
  const sure = k === 'none' || k === 'few' ? '' : `把握${lack.length ? '低' : '中'}：${lack.length ? lack.join('、') + '。' : ''}这是前后对比，只当线索，不算证明。`;
  return { k, tone, v, why, todo: todo.slice(0, 3), sure, lights: [
    { t: '投放一共花了', v: S.tc, u: ' 元', chg: S.pc, s: S.used.length ? S.used.join('、') : '没投', tone: '', money: true },
    !main.length ? { t: '点开门店页的人（全部门店）', v: vi.v, u: ' 人', chg: vi.pc, s: `美团点评 ${sg(M('mtVisit').pc)} · 抖音 ${sg(M('dyUv').pc)}`, tone: '' } : { t: `${word}店，点开门店页的人`, v: main.reduce((t, s) => t + (s.c.mtVisit || 0), 0), u: ' 人', chg: onV, s: [offV != null ? `没投的店 ${sg(offV)}` : '', peV != null ? `同行 ${sg(peV)}` : ''].filter(Boolean).join(' · ') || '还没有可以对照的', tone: up == null ? '' : up >= DIFF ? 'good' : dn <= -DIFF ? 'bad' : '' },
    { t: '团购卖出（三个平台）', v: tu.v, u: ' 元', chg: tu.pc, s: `美团·点评 ${sg(M('mtAmt').pc)} · 抖音 ${sg(M('dyAmt').pc)}`, tone: '' },
    { t: '全部门店营业额', v: rev.c, u: ' 元', chg: rev.pc, s: rev.c != null && rev.cn < A.length ? `只收到 ${rev.cn}/${A.length} 天` : '还受天气、节假日影响，不能全算在广告头上', tone: '' }
  ] };
}

/* ---------- 首页：从发内容到营业额，哪一步没跟上 ---------- */
function chain(visit, tuan, rev, sp) {
  const a = visit.pc, b = tuan.pc, r = rev.pc, n = x => Math.abs(x) + '%', F = 5;
  if (r == null && a == null) return { stuck: '', line: '数据的天数还不够，这一周先不比涨跌。' };
  if (r == null) return { stuck: '', line: `营业额的天数还不够比；点开门店页的人${a === 0 ? '和前 7 天持平' : `比前 7 天${a > 0 ? '多' : '少'}了 ${n(a)}`}。` };
  if (r <= -F) {
    if (a != null && a <= -F) return { stuck: 'visit', line: `营业额掉了 ${n(r)}，点开门店页的人也少了 ${n(a)}：先看引流，内容和投放是不是停了。` };
    if (b != null && b <= -F) return { stuck: 'tuan', line: `点开门店页的人没少，团购少卖了 ${n(b)}，营业额掉了 ${n(r)}：先看团购套餐、价格和主图。` };
    return { stuck: 'rev', line: `营业额掉了 ${n(r)}，${a == null ? '团购没少卖' : '点开门店页的人没少'}：多半掉在店里，看经营里是哪家店、哪个时段。` };
  }
  if (r >= F) {
    if (a != null && a >= F) return { stuck: '', line: `营业额涨了 ${n(r)}，点开门店页的人也多了 ${n(a)}，前后是顺的。` };
    return { stuck: '', line: `营业额涨了 ${n(r)}，${a == null ? '点开门店页的人数还不够比' : '点开门店页的人没跟着多'}：可能是节假日、天气或者老客，先别算在投放头上。` };
  }
  if (a != null && a >= F && (b == null || b < F)) return { stuck: 'tuan', line: `点开门店页的人多了 ${n(a)}，团购和营业额没跟上：看看是不是团购套餐、评分或差评拦住了人。` };
  if (a != null && a <= -F) return { stuck: 'visit', line: `营业额还稳，但点开门店页的人少了 ${n(a)}：先留意，过几天可能会反应到营业额上。` };
  if (sp != null && sp >= MOVE) return { stuck: '', line: `广告多花了 ${n(sp)}，${a == null ? '团购和营业额' : '来看店的人、团购和营业额'}都没跟着多。` };
  if (sp != null && sp <= -MOVE) return { stuck: '', line: `广告少花了 ${n(sp)}，${a == null ? '团购和营业额' : '来看店的人、团购和营业额'}都没跟着掉。` };
  return { stuck: '', line: '这 7 天和前 7 天差不多，没有哪一步明显掉下来。' };
}

/* ---------- 数据到哪天 ----------
   L 每项：{ k, name, last:'YYYY-MM-DD', due: 每天几点后（北京时间）该有昨天的数, err, at, maxH, off, need }；at + maxH：按「多久拉过一次」算的（本地推每小时拉） */
function sources(L, now) {
  const bj = new Date(now + 8 * 3600e3), hour = bj.getUTCHours(), yd = addD(bj.toISOString().slice(0, 10), -1);
  return (L || []).map(x => {
    const o = { k: x.k, name: x.name, what: x.what || '', last: x.last ? md(x.last) : '', lv: 'ok', tip: '' };
    if (x.off) return Object.assign(o, { lv: 'off', last: '', tip: x.off });
    const login = /登录|登陆|login/i.test(String(x.err || ''));
    if (x.maxH) { const h = x.at ? (now - x.at) / 3600e3 : 1e9; o.lv = h <= x.maxH ? 'ok' : h <= x.maxH * 4 ? 'warn' : 'bad'; o.last = !x.at ? '还没拉到' : o.lv === 'ok' ? md(new Date(x.at + 8 * 3600e3).toISOString()) : h < 24 ? `${Math.floor(h)} 小时没拉到` : `${Math.floor(h / 24)} 天没拉到`; }
    else if (!x.last) { o.lv = 'bad'; o.last = '还没有数'; }
    else { const exp = hour >= (x.due || 9) + 2 ? yd : addD(yd, -1), late = gap(x.last, exp); o.lv = late <= 0 ? 'ok' : late === 1 ? 'warn' : 'bad'; if (late > 0) o.tip = `停在 ${md(x.last)}`; }
    if (login && o.lv !== 'ok') { o.lv = 'bad'; o.login = true; }
    if (o.lv !== 'ok') o.tip = [o.tip || o.last, x.need && (o.login || o.lv === 'bad') ? x.need : ''].filter(Boolean).join('：');
    return o;
  });
}

/* ---------- 首页整块 ----------
   o = { fx: adfx 近 7 天和前 7 天, items: {平台:[{ds}]}, alerts: 各店营业额掉得多的（opsreport 的 alerts）, rv: 差评, tgt: 推广通每家店的建议, suggest: 值得投的内容, missing: 昨天没交日报的店, src: 数据源清单, now } */
function loop(o) {
  const J = o.fx; if (!J || !J.ok) return null;
  const now = o.now || Date.now(), M = meter(J), S = spend(M), V = verdict(J), n = (J.daily || []).length;
  const cnt = (a, b) => { const r = {}; for (const [p, L] of Object.entries(o.items || {})) { const c = L.filter(x => x.ds >= a && x.ds <= b).length; if (c) r[p] = c; } return r; };
  const pc = cnt(J.from, J.to), pp = cnt(J.pf, J.pt), sum = r => Object.values(r).reduce((t, x) => t + x, 0), pn = sum(pc), pv = sum(pp);
  const visit = both(M, ['mtVisit', 'dyUv']), tuan = both(M, ['mtAmt', 'dyAmt']), rev = M('rev');
  const part = (nm, k, u) => { const m = M(k); return m.c == null ? `${nm}没数` : `${nm} ${fmt(m.c)}${u || ''}${m.cn < n ? `（${m.cn}/${n} 天）` : ''}`; };
  const C = chain(visit, tuan, rev, S.pc);
  const steps = [
    { k: 'post', t: '发内容', v: o.items ? pn : null, u: ' 条', chg: pv >= 5 ? Math.round((pn - pv) / pv * 100) : null, s: Object.entries(pc).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, c]) => `${p} ${c}`).join(' · ') || '这 7 天没有登记', open: 'content' },
    { k: 'spend', t: '投广告', v: S.tc, u: ' 元', chg: S.pc, s: S.used.length ? S.used.join('、') + (S.thin ? '（报表还没收全）' : '') : '这 7 天没投', open: 'ads', tab: 'fx', money: true },
    { k: 'visit', t: '点开门店页', v: visit.v, u: ' 人', chg: visit.pc, s: part('美团点评', 'mtVisit') + ' · ' + part('抖音', 'dyUv'), open: 'ads', tab: 'fx' },
    { k: 'tuan', t: '团购卖出', v: tuan.v, u: ' 元', chg: tuan.pc, s: part('美团点评', 'mtAmt') + ' · ' + part('抖音', 'dyAmt'), open: 'tuan' },
    { k: 'rev', t: '营业额', v: rev.c, u: ' 元', chg: rev.pc, s: rev.c == null ? '还没收到' : rev.cn < n ? `全部门店实收 · 只收到 ${rev.cn}/${n} 天` : '全部门店实收', open: 'biz' }
  ];
  const src = sources(o.src, now), acts = [];
  const add = (lvl, t, why, open, tab) => acts.push({ lvl, t, why: why || '', open, tab: tab || '' });
  /* 1 哪家店掉了（带原因）；2 差评没回；3 推广通要动的；4 投放值不值；5 等你点头的内容；6 日报没交；7 数据断了 */
  for (const a of (o.alerts || []).filter(x => x.lvl === 'bad' && x.store && /营业额/.test(x.text)).slice(0, 2)) { const [h, ...r] = String(a.text).split('：'); add('bad', `问一下 ${h.replace(/\s*营业额\s*/, '：近 7 天营业额 ')}`, r.join('：') || '先问店长这几天发生了什么', 'biz'); }
  const rv = o.rv || {}; if (rv.un > 0) { const L = (rv.list || []).filter(b => b.replied === false), by = {}; L.forEach(b => { by[b.s] = (by[b.s] || 0) + 1; }); const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0], old = L[L.length - 1], dt = old && (String(old.t || '').match(/(?:\d{4}[-/])?(\d{1,2})[-/](\d{1,2})/) || []), d = dt && dt[1] ? `${dt[1].padStart(2, '0')}/${dt[2].padStart(2, '0')}` : ''; /* 差评时间有的带年份、有的只有 月/日 */
    add('bad', `回掉 ${rv.un} 条差评`, rv.un === 1 && old ? `${sh(old.s)}${d ? ` ${d}` : ''}：「${String(old.text || '').slice(0, 30)}」` : [top ? `最多的是 ${sh(top[0])}（${top[1]} 条）` : '', d ? `最早一条是 ${d} 的` : ''].filter(Boolean).join('，'), 'rep'); }
  const T = ((o.tgt && o.tgt.stores) || []), pick = v => T.filter(x => x.verdict === v), nm = L => L.slice(0, 3).map(x => sh(x.store)).join('、') + (L.length > 3 ? ` 等 ${L.length} 家` : '');
  const chk = pick('检查'), adj = pick('要调整'), inc = pick('可加投');
  if (chk.length) add('bad', `看一下推广通：${nm(chk)} 花费突然少了`, chk[0].todo || '看是不是余额不足、或者计划停了', 'ads', 'tgt');
  if (adj.length) add('warn', `推广通要调整：${nm(adj)}`, [adj.length > 1 ? sh(adj[0].store) + '：' : '', String(adj[0].why || '').split('；')[0], adj[0].todo ? `。${adj[0].todo}` : ''].join(''), 'ads', 'tgt');
  if (V && V.k === 'upno') add('warn', '推广通多花的钱，还没看到多来人', `${V.why}只比了 ${n} 天，点进去看完再定要不要退回去`, 'ads', 'fx');
  if (V && V.k === 'down') add('warn', '推广通少花以后，点开门店的人也少了', `${V.todo[0] || ''}`, 'ads', 'fx');
  const sug = o.suggest || []; if (sug.length) { const b = sug.slice().sort((x, y) => (y.views || 0) - (x.views || 0))[0]; add('todo', `${sug.length} 条内容够得上投放标准，等你点头`, b ? `看得最多的是 ${b.plat}「${String(b.title || '没写标题').slice(0, 18)}」，${fmt(b.views)} 次${b.times ? `，是这个号平时的 ${b.times >= 100 ? Math.round(b.times) : b.times} 倍` : ''}。点了同意也只是记下来，不会自动花钱` : '', 'ads', 'idea'); }
  if (!adj.length && inc.length) add('todo', `推广通可以加一点：${nm(inc)}`, String(inc[0].why || '').split('；').slice(0, 2).join('；'), 'ads', 'tgt');
  const hour = new Date(now + 8 * 3600e3).getUTCHours(), ms = o.missing || []; if (ms.length && hour >= 10) add('warn', `催 ${ms.length} 家店交昨天的日报`, ms.slice(0, 4).map(sh).join('、') + (ms.length > 4 ? ' 等' : ''), 'biz');
  const dead = src.filter(x => x.lv === 'bad'); if (dead.length) add(dead.some(x => x.login) ? 'bad' : 'warn', dead.length === 1 ? `数据断了：${dead[0].name}` : `${dead.length} 份数据断了：${dead.slice(0, 3).map(x => x.name).join('、')}${dead.length > 3 ? ' 等' : ''}`, `${dead.length > 1 ? '这几份' : '这一份'}不更新，上面的数就会缺一块。怎么弄写在「数据到哪天」里`, '', '');
  const LV = { bad: 0, warn: 1, todo: 2 }, keep = acts.map((a, i) => [a, i]).sort((x, y) => LV[x[0].lvl] - LV[y[0].lvl] || x[1] - y[1]).map(x => x[0]).slice(0, 5); /* 先急后缓，最多 5 件；要重新登录的算急事（只有老板自己能登），急事加起来不会超过 5 件，不会被挤掉 */
  return { from: J.from, to: J.to, pf: J.pf, pt: J.pt, late: o.late || '', steps, line: C.line, stuck: C.stuck, ad: V && V.k !== 'none' ? { v: V.v, tone: V.tone } : null, acts: keep, more: Math.max(0, acts.length - keep.length), src };
}

module.exports = { verdict, loop, sources, meter };
