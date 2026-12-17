/* 小红书聚光报表取数（12-08 林总授权应用 15951 之后加）
 * 接口（小红书开放平台文档中心「数据报表」，12-08 核对）：POST https://adapi.xiaohongshu.com/api/open/jg/data/report/offline/{account|campaign|keyword}
 *   头 Access-Token；参数 advertiser_id、start_date、end_date、time_unit（DAY/HOUR/SUMMARY）、columns（驼峰指标名）、page_num、page_size（最大 500）
 *   离线数据最早次日 10 点产出。返回 data.data_list[]（指标在 data_map 或同名字段里）。
 * 只读报表，不建不改计划。令牌由 jg.js 管（jg.token()）。
 * 存 data/jg/data.json：days[日期][账户] 合计、camp[日期][账户][计划]、kw[日期][账户][关键词]。
 * 节奏：北京时间 10:30 后，昨天还没有就拉（每 2 小时最多一次）：账户和计划近 3 天（第一次 90 天），关键词近 3 天（第一次 30 天）。
 */
'use strict';
const fs = require('fs'); const path = require('path');
const BASE = 'https://adapi.xiaohongshu.com/api/open/jg/data/report/offline/';
const COLS = ['fee', 'impression', 'click', 'like', 'comment', 'collect', 'follow', 'share', 'interaction'];

function createJgData({ jg, dataDir, log }) {
  const F = path.join(dataDir, 'jg', 'data.json');
  const rd = () => { let o = {}; try { o = JSON.parse(fs.readFileSync(F, 'utf8')); } catch (e) { } o.days = o.days || {}; o.camp = o.camp || {}; o.kw = o.kw || {}; o.accts = o.accts || {}; return o; };
  const wr = o => { try { fs.mkdirSync(path.dirname(F), { recursive: true }); } catch (e) { } const tmp = F + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); fs.renameSync(tmp, F); };
  const bigStr = t => String(t).replace(/([:\[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"');
  const bj = (k = 0) => new Date(Date.now() + 8 * 3600e3 + k * 864e5).toISOString().slice(0, 10);
  const addD = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
  const num = v => { const n = Number(String(v == null ? '' : v).replace(/[,%]/g, '')); return isFinite(n) ? n : 0; };
  const val = (r, k) => { const m = r.data_map || r.dataMap || {}; const s = k.replace(/[A-Z]/g, c => '_' + c.toLowerCase()); return num(m[k] != null ? m[k] : m[s] != null ? m[s] : r[k] != null ? r[k] : r[s]); };
  const pick = r => ({ cost: Math.round(val(r, 'fee') * 100) / 100, show: val(r, 'impression'), click: val(r, 'click'), like: val(r, 'like'), cmt: val(r, 'comment'), fav: val(r, 'collect'), fol: val(r, 'follow'), share: val(r, 'share'), inter: val(r, 'interaction') });
  const dayOf = r => String(r.time || r.date || '').slice(0, 10);

  async function call(kind, body, tk) {
    const r = await fetch(BASE + kind, { method: 'POST', headers: { 'content-type': 'application/json', 'Access-Token': tk }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    const t = await r.text(); let j = null; try { j = JSON.parse(bigStr(t)); } catch (e) { }
    if (!j) throw new Error(`${kind} 返回不是 JSON（HTTP ${r.status}）`);
    if (j.code !== 0 && j.success !== true) throw new Error(`${kind} ${j.code} ${String(j.msg || j.message || '').slice(0, 100)}`);
    return j.data || {};
  }
  async function report(kind, tk, adv, sd, ed, unit) {
    const out = [];
    for (let page = 1; page <= 40; page++) {
      const d = await call(kind, { advertiser_id: adv, start_date: sd, end_date: ed, time_unit: unit || 'DAY', columns: COLS, page_num: page, page_size: 500 }, tk);
      const L = d.data_list || d.list || []; out.push(...L);
      const tot = Number(d.total_count || (d.page && d.page.total_count) || 0);
      if (L.length < 500 || (tot && out.length >= tot)) break;
      await new Promise(r => setTimeout(r, 600));
    }
    return out;
  }

  let pulling = null, lastPull = { at: 0, ok: false, msg: '还没拉过' }, lastTry = 0;
  async function pull(force) {
    if (pulling) return pulling;
    pulling = (async () => {
      const T = jg.token(); if (!T) { lastPull = { at: Date.now(), ok: false, msg: '没有可用的聚光令牌（没授权或过期）' }; return lastPull; }
      const advs = (T.advertisers || []).filter(a => a && a.id); if (!advs.length) { lastPull = { at: Date.now(), ok: false, msg: '授权里没有聚光账户' }; return lastPull; }
      try {
        const D = rd(); const first = !Object.keys(D.days).length; const y = bj(-1); let n = 0;
        for (const a of advs) {
          const adv = a.id; D.accts[String(adv)] = { name: a.name || String(adv) };
          /* 账户、计划按天：第一次补 90 天（按 30 天一段拉），之后近 3 天 */
          const spans = []; if (first) { D.from = bj(-90); for (let s = bj(-90); s <= y; s = addD(s, 30)) { const e = addD(s, 29) < y ? addD(s, 29) : y; spans.push([s, e]); } } else spans.push([bj(-3), y]);
          for (const [s, e] of spans) {
            for (const r of await report('account', T.access_token, adv, s, e)) { const d = dayOf(r); if (!d) continue; (D.days[d] = D.days[d] || {})[String(adv)] = pick(r); n++; }
            const byDay = {}; for (const r of await report('campaign', T.access_token, adv, s, e)) { const d = dayOf(r); if (!d) continue; (byDay[d] = byDay[d] || []).push(Object.assign({ id: String(r.campaign_id || ''), name: r.campaign_name || '' }, pick(r))); }
            for (const [d, L] of Object.entries(byDay)) (D.camp[d] = D.camp[d] || {})[String(adv)] = L.filter(x => x.cost || x.show);
            await new Promise(r => setTimeout(r, 800));
          }
          /* 关键词：按天，第一次 30 天，之后近 3 天；只留有花费的 */
          const ks = first ? bj(-30) : bj(-3); const byK = {};
          for (const r of await report('keyword', T.access_token, adv, ks, y)) { const d = dayOf(r); const k = String(r.keyword || '').trim(); if (!d || !k) continue; const o = pick(r); if (!o.cost && !o.click) continue; const L = (byK[d] = byK[d] || {}); const cur = L[k] || Object.assign({ kw: k }, Object.fromEntries(Object.keys(o).map(x => [x, 0]))); for (const x of Object.keys(o)) cur[x] += o[x]; L[k] = cur; }
          for (const [d, L] of Object.entries(byK)) (D.kw[d] = D.kw[d] || {})[String(adv)] = Object.values(L);
        }
        const cut = bj(-400); for (const o of [D.days, D.camp, D.kw]) for (const k of Object.keys(o)) if (k < cut) delete o[k];
        D.at = Date.now(); wr(D);
        lastPull = { at: Date.now(), ok: true, msg: `${advs.length} 个聚光账户，${n} 天数据` };
        if (first || force) log('[聚光取数] ' + lastPull.msg);
      } catch (e) { lastPull = { at: Date.now(), ok: false, msg: e.message.slice(0, 200) }; log('[聚光取数] 没成：' + lastPull.msg); }
      return lastPull;
    })().finally(() => { pulling = null; });
    return pulling;
  }

  function summary(from, to, pf, pt) {
    const D = rd(); if (!D.at) return { ok: false, msg: lastPull.msg, at: 0 };
    const K = ['cost', 'show', 'click', 'like', 'cmt', 'fav', 'fol', 'share', 'inter'];
    const z = () => Object.fromEntries(K.map(k => [k, 0])); const add = (a, r) => { for (const k of K) a[k] += r[k] || 0; return a; };
    const C = z(), P = z(), daily = [];
    for (const [d, o] of Object.entries(D.days)) { for (const r of Object.values(o)) { if (d >= from && d <= to) add(C, r); else if (d >= pf && d <= pt) add(P, r); } }
    for (let d = from; d <= to; d = addD(d, 1)) daily.push(Object.assign({ d }, Object.values(D.days[d] || {}).reduce(add, z())));
    const grp = (src, keyOf, nameOf) => { const G = {}; for (const [d, o] of Object.entries(src)) { if (d < from || d > to) continue; for (const L of Object.values(o)) for (const x of L) { const k = keyOf(x); G[k] = G[k] || Object.assign({ name: nameOf(x) }, z()); add(G[k], x); } } return Object.values(G).filter(x => x.cost > 0).sort((a, b) => b.cost - a.cost); };
    let last = ''; for (const d of Object.keys(D.days)) if (d > last) last = d;
    const months = [...new Set(Object.entries(D.days).filter(([, o]) => Object.values(o).some(r => r.cost > 0)).map(([d]) => d.slice(0, 7)))]; /* 有花费的月份，投放详情「选月份」用（12-16） */
    const first = D.from || '2026-09-09'; /* 数从哪天开始有：第一次拉的时候往前补了 90 天（线上是 12-08 拉的，那时没记下来），更早的是不知道，不是没花（12-17） */
    return { ok: true, at: D.at, last, first, months, C, P, daily, camp: grp(D.camp, x => x.id || x.name, x => x.name || x.id).slice(0, 15), kw: grp(D.kw, x => x.kw, x => x.kw).slice(0, 20), accts: Object.values(D.accts).map(a => a.name), pull: lastPull };
  }

  setInterval(() => {
    const now = new Date(Date.now() + 8 * 3600e3); const hm = now.getUTCHours() * 60 + now.getUTCMinutes(); if (hm < 630) return;
    if (!jg.token() || Date.now() - lastTry < 2 * 3600e3) return; if (rd().days[bj(-1)]) return;
    lastTry = Date.now(); pull().catch(() => { });
  }, 15 * 60e3);
  setTimeout(() => { if (jg.token()) { lastTry = Date.now(); pull().catch(() => { }); } }, 200e3);
  return { pull, summary, lastPull: () => lastPull };
}

module.exports = { createJgData };
