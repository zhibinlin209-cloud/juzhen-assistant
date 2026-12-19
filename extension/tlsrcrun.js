/* 投流 Agent 数据源（12-19）：插件在林总已登录的后台页面里只读，交给服务器 /lib/tlsrc/ingest。
 * 每个函数会被整段注入对应后台的页面（world: MAIN）执行，不能引用外部变量；发给平台的参数由服务器给（bot/lib/tlsrc.js），和林总后台页面自己发的一样。
 * 只调「查」的接口，不点任何按钮，不改任何东西。 */
/* eslint-disable no-unused-vars */
async function __rmTlsJg(t) {
  const sleep = ms => new Promise(r => setTimeout(r, ms + Math.random() * 600));
  const post = async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify(b) }); let j; try { j = await r.json(); } catch (e) { throw new Error('聚光返回的不是数据 HTTP ' + r.status); } if (j.code !== 0 && j.success !== true) throw new Error(/登录/.test(String(j.msg)) ? '没登录聚光' : '聚光：' + String(j.msg || j.code).slice(0, 80)); return j.data || {}; };
  const rows = d => (d.dataList || []).map(x => { let v = {}; try { v = JSON.parse(x.dataValueJson || '{}'); } catch (e) { } return Object.assign({}, x, v, { dataValueJson: undefined, noteDesc: x.noteDesc ? String(x.noteDesc).slice(0, 80) : undefined }); });
  const rep = async (src, cols) => { const out = []; for (let p = 1; p <= 10; p++) { const d = await post('/api/leona/rtb/common/data/report', { pageSize: 100, pageNum: p, sorts: [], filters: [], webModule: 'base_report_page', dataPattern: 'table', dataSource: src, splitColumns: [], timeUnit: 'DAY', startDate: t.from, endDate: t.to, columns: cols }); out.push(...rows(d)); const pg = d.page || {}; if (!pg.totalPage || p >= pg.totalPage) break; await sleep(1200); } return out; };
  const data = {};
  data.kw = await rep('keyword', t.kw); await sleep(1500);
  data.note = await rep('note', t.note); await sleep(1500);
  data.camp = await rep('campaign', t.camp); await sleep(1500);
  data.aud = await post('/api/idea/ad/multi_chartview/13005', { dataSource: 'account', startDate: t.from, endDate: t.to, columns: ['fee'], filters: [{ column: 'attributionType', operator: 'in', values: ['gender', 'age', 'consumption_level', 'frequent_province', 'frequent_city', 'interest_1st_preference'] }, { column: 'interest_1st_preference#top', operator: '=', values: [10] }] });
  return { data };
}
async function __rmTlsSjy(t) {
  const sleep = ms => new Promise(r => setTimeout(r, ms + Math.random() * 800));
  const H = { 'content-type': 'application/json', 'root-life-account-id': t.life, 'life-account-id': t.life };
  const clean = o => { const r = {}; for (const [k, v] of Object.entries(o || {})) { if (/DeriveData$|DeriveMeta$|_url$|cover|image|avatar|head_img/i.test(k)) continue; r[k] = v && typeof v === 'object' && !Array.isArray(v) ? (v.value ?? v.text ?? JSON.stringify(v).slice(0, 120)) : v; } return r; };
  const data = {}, errs = [];
  for (const c of t.calls) {
    try {
      const r = await fetch('/api/dito/query', { method: 'POST', credentials: 'include', headers: H, body: JSON.stringify({ biz_params: { path: c.path, query: {}, first_render: !!c.fr, common_params: c.cp, module_params: c.mods }, dito_params: {} }) });
      const j = await r.json(); if (j.code !== 0) { errs.push(c.k + '：' + String(j.msg || j.code).slice(0, 60)); continue; }
      const out = {}; const walk = n => { if (!n) return; if (n.data) for (const [k, v] of Object.entries(n.data)) { if (v && Array.isArray(v.data)) out[n.id + '.' + k] = { meta: (v.meta || []).map(m => [m.dataIndex, m.title]), data: v.data.slice(0, 200).map(clean) }; } (n.children || []).forEach(walk); };
      ((j.data || {}).layout || []).forEach(walk); data[c.k] = out;
    } catch (e) { errs.push(c.k + '：' + String(e.message || e).slice(0, 60)); }
    await sleep(2000);
  }
  if (!Object.keys(data).length) return { error: '生意经一份都没读到（' + errs.join('；') + '）' };
  return { data, errs };
}
async function __rmTlsLamp(t) {
  const sleep = ms => new Promise(r => setTimeout(r, ms + Math.random() * 800));
  const q = async (adv, b) => { const r = await fetch('/api/lamp/pc/v3/data/statQuery?advid=' + adv, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); const j = await r.json(); if (j.status_code !== 0) throw new Error(String(j.message || j.status_code).slice(0, 60)); return ((j.data || {}).StatsData || {}); };
  const flat = R => (R.Rows || []).map(r => { const o = {}; for (const [k, v] of Object.entries(r.Dimensions || {})) o[k] = v.ValueStr; for (const [k, v] of Object.entries(r.Metrics || {})) o[k] = v.Value; return o; });
  const data = {}, errs = [];
  for (let i = 0; i < t.advs.length; i++) {
    const adv = t.advs[i], one = data[adv] = { proj: [], aud: {} };
    try {
      for (let off = 0; off < 1000; off += 100) { const R = await q(adv, { PageParams: { Limit: '100', Offset: String(off) }, StartTime: t.start, EndTime: t.end, Filters: t.proj.F[i], Dimensions: t.proj.Dimensions, OrderBy: t.proj.OrderBy, FrameId: t.proj.FrameId, ModuleId: t.proj.ModuleId, DataSetKey: t.proj.DataSetKey, Metrics: t.proj.Metrics }); one.proj.push(...flat(R)); if (+R.TotalCount <= off + 100) break; await sleep(1500); }
      await sleep(1500);
      for (const dim of t.aud.Dims) { const R = await q(adv, { PageParams: { Limit: '100', Offset: '0' }, StartTime: t.start, EndTime: t.end, Filters: t.aud.F[i], Dimensions: [dim], FrameId: t.aud.FrameId, ModuleId: t.aud.ModuleId, DataSetKey: t.aud.DataSetKey, Metrics: t.aud.Metrics }); one.aud[dim] = flat(R); await sleep(1500); }
    } catch (e) { errs.push(adv + '：' + e.message); one.err = e.message; }
  }
  if (errs.length === t.advs.length) return { error: '本地推一个户都没读到（' + errs.join('；').slice(0, 160) + '）' };
  return { data, errs };
}
async function __rmTlsMt(t) {
  const sleep = ms => new Promise(r => setTimeout(r, ms + Math.random() * 600));
  const post = (u, b) => new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('POST', u); x.setRequestHeader('x-requested-with', 'XMLHttpRequest'); x.setRequestHeader('Content-Type', 'application/json'); x.timeout = 40000; x.onload = () => { try { res(JSON.parse(x.responseText)); } catch (e) { rej(new Error('返回的不是数据（可能没登录经营宝）')); } }; x.onerror = () => rej(new Error('网络错误')); x.ontimeout = () => rej(new Error('超时')); x.send(JSON.stringify(b)); });
  const L = await post('/emis/gw/TEcomBusinessAnalysisService/getTPagePoiCompareDataV3', { optionType: 1, page: { currPage: 0, pageSize: 50, totalNum: 0 }, sortOrder: 'desc', startTime: 0, endTime: 0, sortKey: 'viewUv' });
  const list = (((L || {}).data || {}).tPoiCompareDatas || []).map(r => ({ poiId: String(r.poiId), name: r.poiName })).filter(s => !/陈家祠|百信|33小镇|创意产业园|创产/.test(s.name || ''));
  if (!list.length) return { error: '门店列表是空的（可能没登录美团经营宝）' };
  const s = new Date(t.from + 'T00:00:00+08:00').getTime(), e = new Date(t.to + 'T23:59:59+08:00').getTime();
  const pick = o => { const r = []; const w = x => { if (Array.isArray(x)) return x.forEach(w); if (x && typeof x === 'object') { if (x.name && x.value != null && typeof x.value !== 'object') r.push([x.name, x.value, x.ratio || null]); Object.values(x).forEach(w); } }; w(o); return r.slice(0, 120); };
  const data = { stores: [] };
  for (const st of list) {
    const one = { poiId: st.poiId, name: st.name };
    for (const m of ['getLossUser', 'getFlowSource']) { try { const j = await post('/emis/gw/TPcFlowAnalysisService/' + m, { startTime: s, endTime: e, granularity: 'WEEK', condition: { poiId: st.poiId, platform: 2, tab: '0', cmpType: 'POP' } }); one[m] = pick(j.data); } catch (er) { one[m + 'Err'] = er.message; } await sleep(900); }
    data.stores.push(one);
  }
  /* 流失去向这块接口不给（试过都说没权限），读页面上已经画出来的那块文字 */
  const txt = document.body.innerText.replace(/\n+/g, ' | '); const i = txt.indexOf('流失去向'); data.lossText = i >= 0 ? txt.slice(i, i + 2500) : '';
  return { data };
}
/* 抖音指数：接口返回是加密的，不去解；页面画好以后，从 React 组件里拿已经解开的数（省市、年龄、兴趣、关联词、每天的指数），再读页面上写着的同比、环比、平均值 */
function __rmTlsFiber(tab) {
  const root = document.getElementById('root') || document.body.firstElementChild; const fk = Object.keys(root || {}).find(k => k.startsWith('__reactContainer'));
  if (!fk) return { error: '抖音指数页面没画出来' + (/creator\.douyin|login/.test(location.href) ? '（没登录抖音指数）' : '') };
  let start = root[fk]; if (start && start.stateNode && start.stateNode.current) start = start.stateNode.current;
  const arrs = {}, series = [], seen = new Set(); const stack = [start]; let n = 0;
  while (stack.length && n < 300000) {
    const f = stack.pop(); n++; if (!f) continue;
    const p = f.memoizedProps;
    if (p && typeof p === 'object' && !Array.isArray(p)) for (const [k, v] of Object.entries(p)) {
      if (k === 'children' || !v || typeof v !== 'object' || seen.has(v)) continue; seen.add(v);
      if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && !v[0].$$typeof && !(v[0] instanceof Node)) { const sig = k + ':' + Object.keys(v[0]).slice(0, 6).join(','); if (!arrs[sig]) arrs[sig] = v; }
      else if (!Array.isArray(v)) { const ks = Object.keys(v); if (ks.length && ks.length < 6 && ks.every(x => Array.isArray(v[x]) && v[x][0] && v[x][0].datetime)) { const s = ks.map(x => v[x].map(y => [y.datetime, +y.index])); const sg = JSON.stringify(s).slice(0, 80); if (!series.some(z => z.sg === sg)) series.push({ sg, kw: ks, s }); } }
    }
    if (f.sibling) stack.push(f.sibling); if (f.child) stack.push(f.child);
  }
  const txt = document.body.innerText.replace(/\n+/g, ' | ');
  const g = re => { const m = txt.match(re); return m ? m.slice(1) : null; };
  const out = { tab };
  if (tab === 'heat_index') {
    out.series = series.map(z => ({ kw: z.kw, s: z.s })); /* 页面上的顺序：先「关键词搜索指数」，再「关键词综合指数」 */
    out.notes = (txt.match(/同比 [+-]?[\d.]+%｜环比 [+-]?[\d.]+% \| 平均值 \d+/g) || []).slice(0, 4);
    const rd = Object.entries(arrs).find(([k]) => /^data:x,periodVal/.test(k)); out.radar = rd ? rd[1].map(x => ({ x: x.x, v: x.periodVal, last: x.lastPeriodVal })) : null;
  }
  if (tab === 'correlation') { const r = Object.entries(arrs).find(([k]) => /name,relation_ratio,trend/.test(k) && /^data:/.test(k)) || Object.entries(arrs).find(([k]) => /relation_ratio/.test(k)); out.rel = r ? r[1].slice(0, 60).map(x => ({ name: x.name, rate: x.score_rate, trend: x.trend, ratio: x.relation_ratio })) : null; out.hint = g(/(搜索[^|]{0,40}的人也都在搜[^|]{0,80})/); }
  if (tab === 'crowd') {
    const A = k => { const e = Object.entries(arrs).find(([s]) => s.startsWith(k + ':')); return e ? e[1].map(x => ({ n: x.name_zh, v: x.value, tgi: x.tgi, p: x.parent_name })) : null; };
    out.prov = A('province'); out.city = A('city'); out.cityLevel = A('cityLevel');
    const ds = Object.entries(arrs).filter(([s]) => /^data:label_id,name_zh,value,tgi/.test(s));
    const age = ds.find(([s, v]) => !/child_list/.test(s) && v.length <= 8), it = ds.find(([s]) => /child_list/.test(s));
    out.age = age ? age[1].map(x => ({ n: x.name_zh, v: x.value, tgi: x.tgi })) : null; out.interest = it ? it[1].map(x => ({ n: x.name_zh, v: x.value, tgi: x.tgi })) : null;
    const m = g(/男性 \| 占比 \| (\d+)% \| TGI \| (\d+) \| 女性 \| 占比 \| (\d+)% \| TGI \| (\d+)/); out.gender = m ? { male: +m[0], maleTgi: +m[1], female: +m[2], femaleTgi: +m[3] } : null;
  }
  return out;
}
