/* 抖音来客（生意经·报表集市）每日门店数据（林总 2026-12-01：跟其他的一样，每天拉一次）
 * 插件（extension/dylrun.js）在林总 Chrome 里已登录的 www.life-data.cn 建一个「门店·按日」下载任务，等它跑完解开 xlsx，把表格交到 /lib/dyl/ingest
 * 每天一个文件 data/dyl/日期.json：各店 成交 / 核销 / 退款 / 门店页访问 / 评价 / 收藏
 * 节奏：北京时间 9 点后；第一次一口气补 60 天（一个任务就够），之后每天拉最近 3 天（顺手更新晚到的退款）；没拿到隔 1 小时再试，一天最多建 3 个任务（报表集市每天限 10 次）
 */
'use strict';
const fs = require('fs'); const path = require('path');
const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, k) => ymd(Date.parse(d + 'T00:00:00+08:00') + k * 864e5);
const CLOSED = /33小镇|创意产业园|陈家祠|百信/;
const RULES = [[/华强北/, '深圳华强北燕南店'], [/江南西/, '广州江南西店'], [/玖洲/, '珠海玖洲道店'], [/水东/, '惠州水东街店'], [/HOP|前海/i, '深圳前海HOP店'], [/白石洲/, '深圳白石洲店'], [/保利|西街|千灯湖/, '佛山保利西街店'], [/蛇口|花园城/, '深圳蛇口招商花园城店']];
const storeOf = n => { n = String(n || ''); if (CLOSED.test(n)) return null; const r = RULES.find(([re]) => re.test(n)); return r ? r[1] : null; };
// 表头 → 字段（按报表集市的中文列名认，列的顺序变了也不怕）
const COLS = { '门店ID': 'poiId', '门店名称': 'name', '天': 'day', '门店页访问次数': 'pv', '门店页访问人数': 'uv', '商品点击次数': 'click', '商品点击人数': 'clickUv',
  '门店页成交券数': 'payCnt', '门店页成交人数': 'payUser', '门店页成交金额': 'payAmt', '门店页成交后退款金额': 'payRefundAmt',
  '门店意向成交金额': 'intAmt', '门店意向成交券数': 'intCnt', '门店意向成交人数': 'intUser',
  '门店核销金额': 'verAmt', '门店核销券数': 'verCnt', '门店核销人数': 'verUser', '门店核销新客数': 'verNew', '门店核销老客数': 'verOld',
  '门店意向退款金额': 'refAmt', '门店意向退款券数': 'refCnt', '门店意向退款人数': 'refUser',
  '门店评分': 'score', '新增评价数': 'newRate', '新增好评数': 'newGood', '新增中差评数': 'newBad', '累计评价数': 'allRate', '累计中差评数': 'allBad', '评价回复率': 'replyRate', '门店收藏数': 'fav', '门店点亮数': 'checkin' };
const NUM = v => { const s = String(v ?? '').replace(/[,¥\s]/g, ''); if (s === '' || s === '-' || s === '--') return null; const m = s.match(/^-?[\d.]+/); if (!m) return null; return /%$/.test(s) ? +m[0] / 100 : +m[0]; };

function createDyl({ dataDir, log }) {
  const DIR = path.join(dataDir, 'dyl'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const SF = path.join(DIR, 'state.json'); let st = {}; try { st = JSON.parse(fs.readFileSync(SF, 'utf8')); } catch (e) { }
  const save = () => { try { fs.writeFileSync(SF, JSON.stringify(st)); } catch (e) { } };
  const file = d => path.join(DIR, d + '.json'); const has = d => fs.existsSync(file(d));
  const PDIR = path.join(DIR, 'prod'); try { fs.mkdirSync(PDIR, { recursive: true }); } catch (e) { }
  const pfile = d => path.join(PDIR, d + '.json'); const phas = d => fs.existsSync(pfile(d));
  const SDIR = path.join(DIR, 'search'); try { fs.mkdirSync(SDIR, { recursive: true }); } catch (e) { } /* 生意经搜索词榜单（洛琳 12-08）：每天一个文件，前 100 个搜索词的曝光次数/人数、点击、成交人数，不存金额 */
  const sfile = d => path.join(SDIR, d + '.json'); const shas = d => fs.existsSync(sfile(d));
  // 要拉什么：门店日报（poi）、团购商品日报（prod，按门店×商品，团购 Agent 用）。返回第一件还缺的；插件做完一件再问下一件
  function need(force) {
    const now = Date.now(), bj = new Date(now + 8 * 3600e3), today = ymd(now), y = addDays(today, -1);
    if (!force && bj.getUTCHours() < 9) return { ok: true, need: false, why: '北京时间 9 点以后再拉' };
    if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; st.failAt = 0; }
    if (!force && st.tries >= 6) return { ok: true, need: false, why: '今天已经试了 6 次' };
    if (!force && st.failAt && now - st.failAt < 40 * 60e3) return { ok: true, need: false, why: '上次没拿到，40 分钟后再试' };
    const acct = st.acct || '7481248322653521956';
    if (!has(y) || force) { const first = !fs.readdirSync(DIR).some(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); return { ok: true, need: true, kind: 'poi', from: addDays(y, first ? -59 : -2), to: y, acct }; }
    if (!phas(y)) { const first = !fs.readdirSync(PDIR).some(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); return { ok: true, need: true, kind: 'prod', from: addDays(y, first ? -29 : -2), to: y, acct }; }
    if (!shas(y)) { const first = !fs.readdirSync(SDIR).some(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); return { ok: true, need: true, kind: 'search', from: addDays(y, first ? -29 : -2), to: y, acct }; }
    return { ok: true, need: false, why: '昨天的门店、团购商品、搜索词都有了' };
  }
  // 抖音团购商品报表：按 天 × 门店 × 商品
  function ingestProd(j) {
    const head = (j.head || []).map(h => String(h).trim()); const ix = re => head.findIndex(h => re.test(h));
    const I = { day: ix(/日期|^天$/), store: ix(/^门店$|门店名称/), prod: ix(/^商品$|商品名称/), pid: ix(/商品ID/), payAmt: ix(/成交金额/), payCnt: ix(/成交券数/), payUser: ix(/成交人数/), verAmt: ix(/核销金额/), verCnt: ix(/核销券数/), verUser: ix(/核销人数/), refAmt: ix(/退款金额/), refCnt: ix(/退款券数/) };
    if (I.day < 0 || I.store < 0 || I.prod < 0) return { ok: false, error: '团购商品报表表头不认识：' + head.slice(0, 6).join('/') };
    const by = {}; let skip = 0;
    for (const r of j.rows || []) {
      const d = String(r[I.day] || '').slice(0, 10).replace(/\//g, '-'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const k = storeOf(r[I.store]); if (!k) { skip++; continue; }
      const o = { name: String(r[I.prod] || '') }; if (I.pid >= 0) o.id = String(r[I.pid] || ''); for (const f of ['payAmt', 'payCnt', 'payUser', 'verAmt', 'verCnt', 'verUser', 'refAmt', 'refCnt']) if (I[f] >= 0) o[f] = NUM(r[I[f]]) || 0;
      ((by[d] = by[d] || {})[k] = by[d][k] || []).push(o);
    }
    const days = Object.keys(by).sort(); for (const d of days) { try { fs.writeFileSync(pfile(d), JSON.stringify({ day: d, at: Date.now(), stores: by[d] })); } catch (e) { } }
    const y = addDays(ymd(Date.now()), -1); if (!by[y]) { st.failAt = Date.now(); st.err = `团购商品报表里还没有 ${y}`; save(); return { ok: true, text: `团购商品存了 ${days.length} 天，昨天的还没出` }; }
    st.failAt = 0; st.err = ''; save(); log(`[抖音来客] 团购商品入库 ${days[0]}~${days[days.length - 1]} 共 ${days.length} 天${skip ? `（闭店/不认识 ${skip} 行没存）` : ''}`);
    return { ok: true, text: `团购商品 ${days.length} 天` };
  }
  const prodDay = d => { try { return JSON.parse(fs.readFileSync(pfile(d), 'utf8')); } catch (e) { return null; } };
  function ingestSearch(j) {
    const days = Object.keys(j.days || {}).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Array.isArray(j.days[d]) && j.days[d].length).sort();
    for (const d of days) { const words = j.days[d].slice(0, 100).map(x => ({ q: String(x.q || '').slice(0, 40), t: String(x.t || '').slice(0, 8), rank: +x.rank || 0, pv: +x.pv || 0, uv: +x.uv || 0, click: +x.click || 0, pay: +x.pay || 0 })); try { fs.writeFileSync(sfile(d), JSON.stringify({ day: d, at: Date.now(), words })); } catch (e) { } }
    const y = addDays(ymd(Date.now()), -1); if (!days.includes(y)) { st.failAt = Date.now(); st.err = `搜索词榜单里还没有 ${y}`; save(); return { ok: true, text: `搜索词存了 ${days.length} 天，昨天的还没出` }; }
    st.failAt = 0; st.err = ''; save(); log(`[抖音来客] 搜索词入库 ${days[0]}~${days[days.length - 1]} 共 ${days.length} 天`);
    return { ok: true, text: `搜索词 ${days.length} 天` };
  }
  const searchDay = d => { try { return JSON.parse(fs.readFileSync(sfile(d), 'utf8')); } catch (e) { return null; } };
  function ingest(j) {
    const today = ymd(Date.now()); if (st.tryDay !== today) { st.tryDay = today; st.tries = 0; } st.tries = (st.tries || 0) + 1;
    if (!j.err && j.kind === 'prod') { const r = ingestProd(j); save(); return r; }
    if (!j.err && j.kind === 'search') { const r = ingestSearch(j); save(); return r; }
    if (j.err) { st.failAt = /25 分钟还没生成好/.test(String(j.err)) ? 0 : Date.now(); st.err = String(j.err).slice(0, 200); save(); log('[抖音来客] 插件没拉到：' + st.err); return { ok: false, login: /登录/.test(st.err) }; }
    const head = (j.head || []).map(h => COLS[String(h).trim()] || null); if (!head.includes('day') || !head.includes('name')) { st.failAt = Date.now(); st.err = '报表表头不认识'; save(); return { ok: false, error: st.err }; }
    const by = {}; let skip = 0;
    for (const r of j.rows || []) {
      const o = {}; head.forEach((k, i) => { if (k) o[k] = k === 'name' || k === 'poiId' || k === 'day' ? String(r[i] ?? '') : NUM(r[i]); });
      const d = (o.day || '').replace(/\//g, '-'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const k = storeOf(o.name); if (!k) { skip++; continue; } delete o.day;
      const day = by[d] = by[d] || {}; if (day[k]) { for (const [f, v] of Object.entries(o)) if (typeof v === 'number') day[k][f] = (day[k][f] || 0) + v; } else day[k] = o; // 同一家店两个门店号的合并
    }
    const days = Object.keys(by).sort(); for (const d of days) { try { fs.writeFileSync(file(d), JSON.stringify({ day: d, at: Date.now(), stores: by[d] })); } catch (e) { log('[抖音来客] 存文件失败：' + e.message); } }
    const y = addDays(today, -1);
    if (!by[y]) { st.failAt = Date.now(); st.err = `报表里还没有 ${y} 的数据`; save(); log(`[抖音来客] 存了 ${days.length} 天，但还没有昨天的，1 小时后再试`); return { ok: true, text: `存了 ${days.length} 天，昨天的还没出` }; }
    st.failAt = 0; st.err = ''; st.okAt = Date.now(); save();
    const Y = Object.values(by[y]); const sum = f => Math.round(Y.reduce((t, o) => t + (o[f] || 0), 0));
    log(`[抖音来客] 入库 ${days[0]}~${days[days.length - 1]} 共 ${days.length} 天；昨天 ${Y.length} 家店 成交 ${sum('payAmt')} 核销 ${sum('verAmt')}${skip ? `（已闭店/不认识的 ${skip} 行没存）` : ''}`);
    return { ok: true, text: `${days.length} 天，昨天 ${Y.length} 家店` };
  }
  const day = d => { try { return JSON.parse(fs.readFileSync(file(d), 'utf8')); } catch (e) { return null; } };
  // 一段时间各店合计（驾驶舱、运营驾驶舱用）
  function range(from, to) {
    const S = {}; let n = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) { const x = day(d); if (!x) continue; n++; for (const [k, o] of Object.entries(x.stores || {})) { const a = S[k] = S[k] || { days: 0 }; a.days++; for (const [f, v] of Object.entries(o)) if (typeof v === 'number' && !['score', 'replyRate'].includes(f)) a[f] = (a[f] || 0) + v; if (o.score != null) a.score = o.score; } }
    return { from, to, n, stores: S };
  }
  const status = () => ({ okAt: st.okAt || 0, err: st.err || '', last: (fs.readdirSync(DIR).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().pop() || '').slice(0, 10) });
  return { need, ingest, day, prodDay, searchDay, range, status, storeOf, addDays, ymd };
}
module.exports = { createDyl, storeOf };
