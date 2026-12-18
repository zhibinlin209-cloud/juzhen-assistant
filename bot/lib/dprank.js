/* 点评热门榜排名（林总 12-18：「点评榜单的取数来源于经营宝-经营参谋里面的门店榜单-点评热门榜榜单排名，需要每日抓取前一天的，我想知道推广通这一变量对每日榜单变化的影响」）
 * 插件 2.33.8（extension/dprankrun.js）在林总登录的经营参谋「报表 → 取数报表」里生成一份只勾这一个指标的报表，在页面里下载，原样交过来，这里用 xlsx.js 解开。
 *   每天北京时间 9 点后要前一天的（近 30 天里漏了的一起补，一份报表就够）；经营参谋里前一天的数还没出，就一小时后再要。
 *   第一次往前补到 2025-01-01（和推广通历史一样）：一份最多 90 天，一次给一份，两份之间隔 8 分钟以上，补齐了就不再补。
 *   几台电脑都装了插件：各记各的（哪台没登录只让那台歇着）；一台领了活，15 分钟内不再派给别的电脑（免得同一份报表生成两遍）。
 * 存 data/dprank/日期.json：{ day, at, stores: { 店名（和推广通同一套）: { poi, name, area, lists: { 榜单名: 名次 } } } }。lists 是空的 = 那天哪个榜都没上；那天报表里没有这家店 = 没有数。已闭店的不存。只读，不发消息。
 * view() 给驾驶舱「投放 → 点评榜单」：每家店每张榜每天的名次和推广通每天的花费放在一起；再拿存下来的全部历史看两件事：
 *   ① 按天看：名次变了的那天，和前 3 天推广通花得比平时多还是少，方向对不对得上（一半一半 = 没关系）；
 *   ② 连着 7 天以上没投推广通的几段：停投前 2 周 → 停投后第 2、3 周 名次怎么走，和同一段时间照常投的店比（按比例），恢复投放后第 3–6 周回没回来。
 *   这些只是把两件事放在一起看：名次还跟季节、节假日、差评、同行有关，是线索，不是证明。 */
'use strict';
const fs = require('fs'), path = require('path');
const { readXlsx } = require('./xlsx');
const { canon } = require('./tgt');
const DAY = 864e5, HIST_FROM = '2025-01-01';
const CLOSED = /陈家祠|百信|33小镇|创意产业园/;
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10); /* 北京时间的日期 */
const addDays = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * DAY).toISOString().slice(0, 10);
const isD = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const spanDays = (a, b) => { const L = []; if (!isD(a) || !isD(b)) return L; for (let d = a; d <= b && L.length < 800; d = addDays(d, 1)) L.push(d); return L; };
const r1 = v => v == null ? null : Math.round(v * 10) / 10;
/* 「深圳海鲜热门榜第1名|华强北商圈美食热门榜第3名」→ { 深圳海鲜热门榜: 1, 华强北商圈美食热门榜: 3 } */
function parseLists(v) { const o = {}; for (const p of String(v == null ? '' : v).split('|')) { const m = p.trim().match(/^(.+?)第\s*(\d+)\s*名$/); if (m) { const k = m[1].trim().slice(0, 40), n = +m[2]; if (n > 0 && (o[k] == null || n < o[k])) o[k] = n; } } return o; }
/* 春节前后、五一、国庆：这几段吃饭的人和平时不一样，名次本来就会动，碰上了要说一声 */
const holiday = (a, b) => spanDays(a, b).some(d => { const md = d.slice(5); return (md >= '01-20' && md <= '02-28') || (md >= '04-30' && md <= '05-05') || (md >= '09-28' && md <= '10-08'); });

function createDpRank({ dataDir, log }) {
  const DIR = path.join(dataDir, 'dprank'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const SF = path.join(DIR, 'state.json'); let st = {}; try { st = JSON.parse(fs.readFileSync(SF, 'utf8')); } catch (e) { }
  st.devs = st.devs || {}; st.empty = st.empty || {};
  const save = () => { try { fs.writeFileSync(SF, JSON.stringify(st)); } catch (e) { } };
  const file = d => path.join(DIR, d + '.json');
  const M = new Map(); /* 日期 → { 店: { poi, name, area, lists } }，启动时整个读进来（两年也就几百个小文件） */
  try { for (const f of fs.readdirSync(DIR)) { const m = f.match(/^(\d{4}-\d{2}-\d{2})\.json$/); if (!m) continue; try { const j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); if (j && j.stores) M.set(m[1], j.stores); } catch (e) { } } } catch (e) { }
  let ver = 0; /* 存了新数就加一，view 里算过的历史就重算 */
  const gone = d => (st.empty[d] || 0) >= 2; /* 要过两次都是一行没有的老日子，不再要 */

  /* ---------- 几台电脑：各记各的（照 gj.js 12-17 的办法）---------- */
  function devOf(who) {
    who = who || {}; const now = Date.now();
    for (const [k, x] of Object.entries(st.devs)) if (now - (x.ask || x.back || 0) > 3 * DAY) delete st.devs[k];
    const k = String(who.key || 'old').slice(0, 40), w = st.devs[k] = st.devs[k] || {}; w.key = k; if (who.v) w.v = String(who.v).slice(0, 20); return w;
  }
  /* 数断了的时候照实说卡在哪：只有真的没登录才叫人去登录（林总 12-17） */
  function why() {
    const now = Date.now(), A = Object.values(st.devs).filter(x => now - (x.ask || 0) < 26 * 3600e3), noLogin = x => /登录|登陆/.test(x.err || '');
    if (!Object.keys(st.devs).length) return '还没有一台电脑的插件来拉过：点评榜单是插件 2.33.8 才加的，装了插件的电脑更新插件、点一下「重新加载」以后会自己拉';
    if (!A.length) return '这一天没有一台电脑的插件来取数：看看装了插件的电脑开着没有、谷歌浏览器开着没有';
    if (st.wait && st.wait.day === ymd(now)) return `经营参谋里 ${addDays(ymd(now), -1)} 的数还没出，过一个小时会自己再拉`;
    const err = A.filter(x => x.err && !noLogin(x)), out = A.filter(noLogin);
    if (err.length) return `插件去拉了没拉成（${String(err[0].err).slice(0, 50)}），过 50 分钟会自己再试，不用重新登录`;
    if (out.length === A.length) return '装了插件的电脑都没登录美团经营宝：在其中一台的谷歌浏览器里打开 ecom.meituan.com 登录一下，插件会自动补上';
    return '插件正在拉，过一会再看';
  }
  const waitMore = (today, now) => { if (!st.wait || st.wait.day !== today) st.wait = { day: today, n: 0 }; st.wait.at = now; st.wait.n++; };

  /* 要拉哪几天：先近 30 天漏了的（一份：从最早漏的那天到昨天）；都有了，再往前补历史（一份最多 90 天，两份之间隔 8 分钟以上） */
  function need(force, who) {
    const now = Date.now(), today = ymd(now), y = addDays(today, -1), w = devOf(who);
    if (w.gave > (w.back || 0)) w.quiet = (w.quiet || 0) + 1; /* 插件拉着的时候不会再来问：又来问了，说明上次那趟没下文 */ w.gave = 0; w.ask = now;
    const out = o => { save(); return Object.assign({ ok: true }, o); };
    const bjH = new Date(now + 8 * 3600e3).getUTCHours();
    if (!force && bjH < 9) return out({ need: false, why: '北京时间 9 点以后再拉' });
    if (!force && w.failAt && now - w.failAt < 50 * 60e3) return out({ need: false, why: '这台电脑上次没拉成，过一会再试' });
    if (!force && st.job && st.job.dev !== w.key && now - st.job.at < 15 * 60e3) return out({ need: false, why: '别的电脑正在拉' });
    const give = (from, to, kind) => { w.gave = now; st.job = { dev: w.key, at: now, from, to, kind }; return out({ need: true, from, to, kind }); };
    const wt = st.wait && st.wait.day === today ? st.wait : null, waiting = !!wt && (now - wt.at < 60 * 60e3 || wt.n >= 8); /* 昨天的数还没出：一小时后再看，一天最多看 8 次 */
    let a = null; for (let k = 29; k >= 0; k--) { const d = addDays(y, -k); if (d >= HIST_FROM && !M.has(d) && !gone(d)) { a = d; break; } }
    if (a && (force || !waiting || a < y)) return give(a, y, 'day');
    if (!force && st.histAt && now - st.histAt < 8 * 60e3) return out({ need: false, why: waiting ? `经营参谋里 ${y} 的数还没出` : '历史隔一会再补下一份' });
    let e = null; for (let d = addDays(y, -30); d >= HIST_FROM; d = addDays(d, -1)) if (!M.has(d) && !gone(d)) { e = d; break; }
    if (e) { let s = e; for (let k = 1; k < 90; k++) { const d = addDays(e, -k); if (d < HIST_FROM || M.has(d) || gone(d)) break; s = d; } st.histAt = now; return give(s, e, 'hist'); }
    return out({ need: false, why: waiting ? (wt.n >= 8 ? `经营参谋今天一直没出 ${y} 的数，明天再拉` : `经营参谋里 ${y} 的数还没出，过一会再看`) : `${y} 的点评热门榜已经有了` });
  }

  function ingest(j, who) {
    j = j || {}; const now = Date.now(), today = ymd(now), y = addDays(today, -1), w = devOf(who); w.back = now; w.quiet = 0;
    if (st.job && st.job.dev === w.key) st.job = null;
    if (j.err) { w.err = String(j.err).slice(0, 200); w.failAt = now; save(); log('[点评榜单] 插件没拉到：' + w.err); return { ok: false, error: w.err, login: /登录|登陆/.test(w.err) }; }
    if (j.notReady) { waitMore(today, now); w.err = ''; w.failAt = 0; save(); return { ok: true, text: `经营参谋里的数只出到 ${j.ready || '前天'}，过一个小时再拉` }; }
    let rows = null; try { rows = readXlsx(Buffer.from(String(j.b64 || ''), 'base64')); } catch (e) { }
    const bad = m => { w.err = m; w.failAt = now; save(); log('[点评榜单] ' + m); return { ok: false, error: m }; };
    if (!rows || !rows.length) return bad('报表解不开（下载下来的不是 Excel）');
    const clean = x => String(x == null ? '' : x).trim(), hi = rows.findIndex(r => r.map(clean).includes('日期') && r.map(clean).includes('门店名称'));
    if (hi < 0) return bad('报表里找不到「日期」「门店名称」这两列（经营参谋可能改了报表的样子）');
    const H = rows[hi].map(clean), ci = n => H.indexOf(n), cD = ci('日期'), cN = ci('门店名称'), cP = ci('美团门店ID'), cA = ci('归属商圈'), cR = H.findIndex(x => /点评热门榜/.test(x));
    if (cR < 0) return bad('报表里没有「点评热门榜榜单排名」这一列');
    const by = {}; let n = 0;
    for (const r of rows.slice(hi + 1)) {
      const d = clean(r[cD]), raw = clean(r[cN]); if (!isD(d) || !raw || CLOSED.test(raw)) continue;
      (by[d] = by[d] || {})[canon(raw)] = { poi: cP >= 0 ? clean(r[cP]).slice(0, 30) : '', name: raw.slice(0, 60), area: cA >= 0 ? clean(r[cA]).slice(0, 30) : '', lists: parseLists(r[cR]) }; n++;
    }
    const days = Object.keys(by).sort();
    for (const d of days) { M.set(d, by[d]); try { fs.writeFileSync(file(d), JSON.stringify({ day: d, at: now, stores: by[d] })); } catch (e) { } }
    /* 要的那几天里一行都没有的：老日子记一次「空」，空两次就不再要；近 7 天的不记（可能只是平台还没出） */
    const want = Array.isArray(j.want) ? j.want : [j.from, j.to];
    for (const d of spanDays(want[0], j.to || want[1])) if (!by[d] && d < addDays(y, -7)) st.empty[d] = (st.empty[d] || 0) + 1;
    if (isD(want[1]) && want[1] >= y && !by[y]) waitMore(today, now); else if (by[y]) st.wait = null;
    if (j.kind === 'hist' || (isD(want[1]) && want[1] < addDays(y, -29))) st.histAt = now;
    w.err = ''; w.failAt = 0; w.okAt = now; st.okAt = now; ver++; save();
    const ns = new Set(days.flatMap(d => Object.keys(by[d]))).size;
    log(`[点评榜单] 入库 ${days[0] || '-'}～${days[days.length - 1] || '-'} 共 ${days.length} 天、${ns} 家店（${n} 行）`);
    return { ok: true, text: days.length ? `${days.length === 1 ? days[0] : days[0] + '～' + days[days.length - 1]}，${ns} 家店` : '报表里一行都没有' };
  }

  const allDays = () => [...M.keys()].sort();
  function status() { const L = allDays(); return { first: L[0] || '', last: L[L.length - 1] || '', okAt: st.okAt || 0, why: why() }; }

  /* ---------- 看历史：按天对不对得上、停投以后名次怎么走（只用存下来的数，数多了自己会变）---------- */
  let HC = null;
  function hist(rows) {
    const key = ver + '|' + (rows || []).length; if (HC && HC.key === key) return HC.v;
    const SP = new Map(), TD = new Set(); for (const r of rows || []) { if (!r || !r.ds || !r.store) continue; TD.add(r.ds); SP.set(r.store + '|' + r.ds, (SP.get(r.store + '|' + r.ds) || 0) + (r.spend || 0)); }
    const sp = (s, d) => TD.has(d) ? SP.get(s + '|' + d) || 0 : null; /* null = 那天推广通报表没有 */
    const days = allDays(), stores = [...new Set(days.flatMap(d => Object.keys(M.get(d))))].filter(s => !CLOSED.test(s));
    const rk = (s, L, d) => { const x = (M.get(d) || {})[s]; return x && x.lists[L] != null ? x.lists[L] : null; };
    const avgRk = (s, L, a, b, cov) => { let t = 0, n = 0, all = 0; for (const d of spanDays(a, b)) { all++; const v = rk(s, L, d); if (v != null) { t += v; n++; } } return n && n >= all * (cov || 0.6) ? t / n : null; };
    const avgSp = (s, a, b) => { let t = 0, n = 0, all = 0; for (const d of spanDays(a, b)) { all++; const v = sp(s, d); if (v != null) { t += v; n++; } } return n >= all * 0.7 ? t / n : null; };
    /* 每家店「会动的榜」：这家店有数的日子里六成以上在这张榜上、名次前后差 3 名以上；按在榜天数排，取前两张（海鲜榜和鱼鲜海鲜榜名次一样的，只算一张） */
    const main = {};
    for (const s of stores) {
      const cnt = {}, mn = {}, mx = {}, sig = {}; let nd = 0;
      for (const d of days) { const x = (M.get(d) || {})[s]; if (!x) continue; nd++; for (const [L, v] of Object.entries(x.lists)) { cnt[L] = (cnt[L] || 0) + 1; mn[L] = Math.min(mn[L] == null ? 1e9 : mn[L], v); mx[L] = Math.max(mx[L] || 0, v); sig[L] = (sig[L] || '') + d.slice(2) + ':' + v + ','; } }
      const seen = new Set(); main[s] = Object.keys(cnt).filter(L => cnt[L] >= nd * 0.6 && mx[L] - mn[L] >= 3).sort((a, b) => cnt[b] - cnt[a]).filter(L => { if (seen.has(sig[L])) return false; seen.add(sig[L]); return true; }).slice(0, 2);
    }
    /* ① 按天：名次今天比昨天变了，前 3 天推广通花得比前 4 周平均多 → 应该往前；少 → 应该往后。花得和平时差不多的不算 */
    const ag = { ok: 0, bad: 0, flat: 0, still: 0 };
    for (const s of stores) for (const L of main[s]) for (const d of days) {
      const a = rk(s, L, addDays(d, -1)), b = rk(s, L, d); if (a == null || b == null) continue; if (a === b) { ag.still++; continue; }
      const x = avgSp(s, addDays(d, -3), addDays(d, -1)), base = avgSp(s, addDays(d, -31), addDays(d, -4)); if (x == null || base == null) continue;
      const dev = x - base; if (Math.abs(dev) < 0.15 * base + 20) { ag.flat++; continue; }
      if ((dev > 0) === (b < a)) ag.ok++; else ag.bad++;
    }
    ag.pct = ag.ok + ag.bad ? Math.round(ag.ok / (ag.ok + ag.bad) * 100) : null;
    /* ② 连着 7 天以上没投（花费不到前 4 周平均的一成，前 4 周平均每天至少 50 元） */
    const stops = [], last = days[days.length - 1] || '';
    for (const s of stores) {
      let d = days[0] || HIST_FROM;
      while (d && d <= last) {
        const base = avgSp(s, addDays(d, -28), addDays(d, -1)), v = sp(s, d);
        if (base == null || base < 50 || v == null || v > Math.max(5, base * 0.1)) { d = addDays(d, 1); continue; }
        const lim = Math.max(5, base * 0.1); let e = d; while (e < last) { const nv = sp(s, addDays(e, 1)); if (nv == null || nv > lim) break; e = addDays(e, 1); }
        const len = spanDays(d, e).length;
        if (len >= 7) {
          const back = e < last && sp(s, addDays(e, 1)) != null ? addDays(e, 1) : null; /* 哪天又开始投 */
          /* 对照：同一段时间（停投前 2 周到停投后第 3 周）一直照常投的店：没停过两天以上、花费前后变化不到三成 */
          const ctl = []; for (const o of stores) { if (o === s) continue; const zs = spanDays(addDays(d, -14), addDays(d, 20)).filter(x => { const q = sp(o, x); return q != null && q <= 5; }).length, b0 = avgSp(o, addDays(d, -14), addDays(d, -1)), b1 = avgSp(o, addDays(d, 7), addDays(d, 20)); if (zs > 2 || !b0 || !b1 || Math.abs(b1 - b0) > 0.3 * b0) continue; for (const L of main[o].slice(0, 1)) { const x0 = avgRk(o, L, addDays(d, -14), addDays(d, -1)), x1 = avgRk(o, L, addDays(d, 7), addDays(d, 20)); if (x0 && x1) ctl.push({ s: o, r: x1 / x0 }); } }
          const cr = ctl.length ? Math.exp(ctl.reduce((t, x) => t + Math.log(x.r), 0) / ctl.length) : null;
          for (const L of main[s]) {
            const before = avgRk(s, L, addDays(d, -14), addDays(d, -1)), during = avgRk(s, L, addDays(d, 7), addDays(d, 20)); if (before == null || during == null) continue;
            const exp = cr == null ? null : before * cr, after = back ? avgRk(s, L, addDays(back, 14), addDays(back, 41)) : null;
            stops.push({ store: s, list: L, a: d, b: e, n: len, base: Math.round(base), back, before: r1(before), during: r1(during), exp: r1(exp), extra: exp == null ? null : r1(during - exp), ctl: ctl.map(x => x.s).filter((x, i, A) => A.indexOf(x) === i), after: r1(after), hol: holiday(addDays(d, -14), addDays(d, 20)) });
          }
        }
        d = addDays(e, 1);
      }
    }
    stops.sort((x, y2) => x.a < y2.a ? 1 : x.a > y2.a ? -1 : 0);
    HC = { key, v: { from: days[0] || '', to: last, ag, stops, main } }; return HC.v;
  }

  function sumOf(stops) {
    const wc = stops.filter(x => x.extra != null), back = stops.filter(x => x.after != null && x.during >= x.before + 1); /* 停投时掉了 1 名以上的，恢复投放后回来没有 */
    return { sum: { n: new Set(stops.map(x => x.store + x.a)).size, ctl: wc.length, worse: wc.filter(x => x.extra >= 1).length, better: wc.filter(x => x.extra <= -1).length, avg: wc.length ? r1(wc.reduce((t, x) => t + x.extra, 0) / wc.length) : null }, bsum: { n: back.length, up: back.filter(x => x.after <= x.during - 1).length } };
  }
  /* 驾驶舱用：选的这段（from–to）和对比的那段（pf–pt），每家店每张榜每天的名次 + 推广通每天花费；再带上历史那两件事 */
  function view(o) {
    o = o || {}; const { from, to, pf, pt } = o, sf = o.store || '', rows = o.rows || [];
    const L = allDays(); if (!L.length) return { ok: true, none: true, why: why() };
    const SP = new Map(), TD = new Set(); for (const r of rows) { if (!r || !r.ds || !r.store) continue; TD.add(r.ds); SP.set(r.store + '|' + r.ds, (SP.get(r.store + '|' + r.ds) || 0) + (r.spend || 0)); }
    const sp = (s, d) => TD.has(d) ? Math.round((SP.get(s + '|' + d) || 0) * 100) / 100 : null;
    const C = spanDays(from, to), P = spanDays(pf, pt), H = hist(rows);
    const names = [...new Set([...C, ...P].flatMap(d => Object.keys(M.get(d) || {})))].filter(s => !CLOSED.test(s) && (!sf || s === sf));
    const stores = names.map(s => {
      const at = d => (M.get(d) || {})[s], info = [...C].reverse().map(at).find(Boolean) || [...P].reverse().map(at).find(Boolean) || {};
      const lists = [...new Set([...C, ...P].flatMap(d => Object.keys((at(d) || {}).lists || {})))];
      /* 每天：数字 = 第几名；0 = 那天有这家店的数但不在这张榜上；null = 那天没有数 */
      const ser = (D, Lk) => D.map(d => { const x = at(d); return !x ? null : x.lists[Lk] != null ? x.lists[Lk] : 0; });
      const stat = A => { const v = A.filter(x => x > 0); return { avg: v.length ? r1(v.reduce((t, x) => t + x, 0) / v.length) : null, on: v.length, off: A.filter(x => x === 0).length, best: v.length ? Math.min(...v) : null, worst: v.length ? Math.max(...v) : null }; };
      const seen = {}; const out = [];
      for (const Lk of lists) { const c = ser(C, Lk), p = ser(P, Lk), sig = c.join(',') + '|' + p.join(','); if (seen[sig]) { seen[sig].tw.push(Lk); continue; } const x = { n: Lk, tw: [], c, p, cs: stat(c), ps: stat(p) }; seen[sig] = x; out.push(x); }
      const mv = x => x.cs.on ? (x.cs.worst - x.cs.best) + (x.ps.on ? Math.abs((x.cs.avg || 0) - (x.ps.avg || 0)) : 0) : -1;
      out.sort((a, b) => (b.cs.on > 0) - (a.cs.on > 0) || mv(b) - mv(a) || b.cs.on - a.cs.on);
      const sc = C.map(d => sp(s, d)), spv = P.map(d => sp(s, d)), sst = A => { const v = A.filter(x => x != null); return { avg: v.length ? Math.round(v.reduce((t, x) => t + x, 0) / v.length) : null, n: v.length, zero: v.filter(x => x <= 5).length }; };
      return { store: s, name: info.name || s, area: info.area || '', lists: out, sp: { c: sc, cs: sst(sc), ps: sst(spv) }, main: (H.main[s] || []) };
    }).sort((a, b) => (b.sp.cs.avg || 0) - (a.sp.cs.avg || 0));
    const all = names.length ? null : [...new Set(L.slice(-30).flatMap(d => Object.keys(M.get(d) || {})))].filter(s => !CLOSED.test(s));
    return { ok: true, first: L[0], last: L[L.length - 1], why: L[L.length - 1] < addDays(ymd(Date.now()), -1) ? why() : '', days: C, pdays: P, stores, storeList: all || [...new Set(L.slice(-30).flatMap(d => Object.keys(M.get(d) || {})))].filter(s => !CLOSED.test(s)), hist: Object.assign({ from: H.from, to: H.to, ag: H.ag, stops: H.stops.filter(x => !sf || x.store === sf).slice(0, 40) }, sumOf(H.stops.filter(x => !sf || x.store === sf))) };
  }
  return { need, ingest, status, view, day: d => M.get(d) || null, parseLists, _t: { hist, allDays, sumOf } };
}
module.exports = { createDpRank, parseLists };
