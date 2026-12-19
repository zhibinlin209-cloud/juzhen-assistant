/* 投流 Agent 的数据源（12-19，林总：「课程里老师说到的平台数据都要接进来，抖音指数要和生意经结合着看，插件采集全部去做」）
 * 插件在林总已登录的浏览器里只读这 5 个后台，交到 /lib/tlsrc/need|ingest，存 data/tlsrc/<来源>/<日期>.json：
 *   jg    小红书聚光：定向报表（每个词的消费、点击、SOC 占有率和位次）、笔记报表、计划报表、受众分析（性别年龄省市）   每天 10:40 后一次
 *   sjy   抖音生意经：投放分析（本地推的消耗、成交、人群、地域、商品）、视频分析（每条视频的播放和成交）、搜索词榜（种草搜占比）、门店页漏斗、人群资产   每天 9:30 后一次
 *   lamp  巨量本地推：每个户按项目的消耗、展示、点击、完播、成交、ROI，受众（年龄、性别、省、市）   每天 10:30 后一次，近 3 天这个户没花钱就不读
 *   mt    美团经营参谋：每家店的流失人数、流量来源、流失去向（页面上那块）   每周一 9:40 后一次
 *   dyidx 抖音指数：关键词的搜索指数和综合指数（30 天）、关联词、搜这个词的人的省市年龄性别兴趣   每周一次 + 准备包要的时候
 * 规矩：只读，不点任何改投放、花钱的按钮；一次只派一件活、隔 8 分钟以上；没拉成的原因照实记，同一件活一天最多试 3 次。
 * 抖音指数的接口返回是加密的，插件不去解，直接读页面上已经画出来的数（React 组件里的数据）。 */
const fs = require('fs'), path = require('path');
const bjNow = () => new Date(Date.now() + 8 * 3600e3);
const ymd = d => d.toISOString().slice(0, 10);
const today = () => ymd(bjNow());
const addD = (d, n) => ymd(new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5));
const hm = () => { const d = bjNow(); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const MINV = '2.35.0';
const vge = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return true; };
const LIFE = '7481248322653521956';
/* 聚光定向报表要的列：和 12-19 早上在后台「自定义列」里看到的名字一样 */
const JG_KW = ['time', 'keyword', 'unitName', 'unitId', 'campaignName', 'campaignId', 'fee', 'impression', 'click', 'ctr', 'acp', 'cpm', 'interaction', 'cpi', 'like', 'comment', 'collect', 'share', 'follow', 'wordAvgLocation', 'wordImpressionRankFirst', 'wordImpressionRateFirst', 'wordImpressionRankThird', 'wordImpressionRateThird', 'wordImpressionRateAll', 'wordImpressionRankAll', 'wordClickRankFirst', 'wordClickRateFirst', 'wordClickRankThird', 'wordClickRateThird', 'wordClickRateAll', 'wordClickRankAll'];
const JG_NOTE = ['time', 'noteId', 'fee', 'impression', 'click', 'ctr', 'acp', 'cpm', 'interaction', 'cpi', 'like', 'comment', 'collect', 'share', 'follow'];
const JG_CAMP = ['time', 'campaignName', 'campaignId', 'fee', 'impression', 'click', 'ctr', 'acp', 'cpm', 'interaction', 'cpi'];
/* 本地推「标准投放 · 数据明细」：发给平台的参数照页面自己发的一样（FrameId、ModuleId、筛选条件都不能少，少了平台回「参数校验未通过」） */
const LAMP_PROJ = { FrameId: '7379450748158918693', ModuleId: '7379450408353136690', DataSetKey: 'pc_data_adv2_detail', Dimensions: ['cdp_promotion_id', 'cdp_promotion_name', 'stat_time_day', 'cdp_marketing_goal', 'campaign_type'], OrderBy: [{ Type: 2, Field: 'stat_time_day' }, { Type: 2, Field: 'stat_cost' }], Metrics: ['stat_cost', 'show_cnt', 'click_cnt', 'ctr', 'cpm_platform', 'cpc_platform', 'convert_cnt', 'conversion_cost', 'oto_pay_order_count', 'oto_pay_order_amount', 'oto_pay_order_roi', 'total_play', 'play_duration_3s', 'play_duration_5s', 'play_over_rate', 'dy_like', 'dy_comment', 'dy_share', 'poi_homepage_view_count', 'video_oto_product_view_count', 'ad_poi_verification_uv_cnt', 'poi_convert_cnt'], Filters: adv => ({ ConditionRelationshipType: 1, Conditions: [{ Field: 'advertiser_id', Values: [adv], Operator: 7 }, { Field: 'platform_version', Values: ['2'], Operator: 7 }, { ConditionRelationshipType: 2, Conditions: [{ Field: 'one_campaign_mode', Values: ['0'], Operator: 7 }, { Field: 'one_campaign_mode', Operator: 12 }] }] }) };
const LAMP_AUD = { FrameId: '7396886432406568998', ModuleId: '7396884705070546995', DataSetKey: '100302', Metrics: ['stat_cost', 'show_cnt', 'click_cnt', 'video_oto_pay_order_stat_amount'], Dims: ['age', 'gender', 'province_name', 'city_name'], Filters: adv => ({ ConditionRelationshipType: 1, Conditions: [{ Field: 'advertiser_id', Values: [adv], Operator: 7 }, { ConditionRelationshipType: 2, Conditions: [{ Field: 'adlab_mode', Values: ['0'], Operator: 7 }, { Field: 'adlab_mode', Values: ['2'], Operator: 7 }, { Field: 'adlab_mode', Values: ['0'], Operator: 12 }] }, { Field: 'platform_version', Values: ['2'], Operator: 7 }, { ConditionRelationshipType: 2, Conditions: [{ Field: 'one_campaign_mode', Values: ['0', '1'], Operator: 7 }, { Field: 'one_campaign_mode', Operator: 12 }] }, { Field: 'is_order', Values: ['0'], Operator: 7 }] }) };
const SRC = {
  jg: { name: '小红书聚光', after: 10 * 60 + 40, every: 1, days: 7, url: 'https://ad.xiaohongshu.com/aurora/ad/datareports-basic/keyword', fn: '__rmTlsJg' },
  sjy: { name: '抖音生意经', after: 9 * 60 + 30, every: 1, days: 7, url: 'https://www.life-data.cn/ad/analysis/overview?groupid=1826477027960835', fn: '__rmTlsSjy' },
  lamp: { name: '巨量本地推', after: 10 * 60 + 30, every: 1, days: 7, url: 'https://localads.chengzijianzhan.cn/lamp/pc/data2/standard?advid=', fn: '__rmTlsLamp' },
  mt: { name: '美团经营参谋', after: 9 * 60 + 40, every: 7, days: 7, url: 'https://ecom.meituan.com/bizguide/flow-analysis/overview', fn: '__rmTlsMt' },
  dyidx: { name: '抖音指数', after: 9 * 60 + 50, every: 7, days: 30, url: 'https://trendinsight.oceanengine.com/arithmetic-index', fn: '__rmTlsFiber' }
};
const ORDER = ['sjy', 'mt', 'dyidx', 'lamp', 'jg'];

function createTlsrc({ dataDir, log, oe, kwsFn }) {
  const DIR = path.join(dataDir, 'tlsrc'); try { fs.mkdirSync(DIR, { recursive: true }); } catch (e) { }
  const SF = path.join(DIR, 'state.json');
  let st = {}; try { st = JSON.parse(fs.readFileSync(SF, 'utf8')); } catch (e) { }
  st.last = st.last || {}; st.tries = st.tries || {}; st.q = st.q || []; st.lock = st.lock || null;
  const save = () => { try { fs.writeFileSync(SF, JSON.stringify(st)); } catch (e) { log('[投流数据源] 状态没存上：' + e.message); } };
  const fileOf = (src, d) => path.join(DIR, src, d + '.json');
  const write = (src, d, o) => { fs.mkdirSync(path.join(DIR, src), { recursive: true }); fs.writeFileSync(fileOf(src, d), JSON.stringify(o)); };
  function latest(src) { try { const fs2 = fs.readdirSync(path.join(DIR, src)).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort(); if (!fs2.length) return null; return JSON.parse(fs.readFileSync(path.join(DIR, src, fs2[fs2.length - 1]), 'utf8')); } catch (e) { return null; } }
  function hist(src) { try { const L = fs.readdirSync(path.join(DIR, src)).filter(f => /^h-.*\.json$/.test(f)).map(f => ({ f, t: fs.statSync(path.join(DIR, src, f)).mtimeMs })).sort((a, b) => b.t - a.t); return L.length ? JSON.parse(fs.readFileSync(path.join(DIR, src, L[0].f), 'utf8')) : null; } catch (e) { return null; } }
  function kwIdx() { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'dyidx', 'kw.json'), 'utf8')); } catch (e) { return {}; } }
  /* 本地推哪些户这 3 天花过钱：没花钱就不读（林总：没在投的时候一次都不读） */
  function lampAdvs() {
    if (!oe || !oe.hoursOf) return { advs: [], all: [] };
    const all = new Set(), spent = new Set();
    for (let i = 0; i < 3; i++) { const H = oe.hoursOf(addD(today(), -i)); Object.keys(H.accts || {}).forEach(id => all.add(id)); for (const [id, hs] of Object.entries(H.hours || {})) if ((hs || []).some(x => x && x.cost > 0)) spent.add(id); }
    return { advs: [...spent], all: [...all] };
  }
  function due(src) {
    const S = SRC[src], L = st.last[src] || {}, d = today();
    if (hm() < S.after) return { why: `北京时间 ${Math.floor(S.after / 60)}:${String(S.after % 60).padStart(2, '0')} 以后才读` };
    if (L.okDay && (S.every === 1 ? L.okDay === d : Date.parse(d) - Date.parse(L.okDay) < S.every * 864e5)) return { why: '这一轮已经读过了' };
    const t = st.tries[src + '|' + d] || 0; if (t >= 3) return { why: '今天已经试了 3 次没成，明天再试' };
    if (L.failAt && Date.now() - L.failAt < 60 * 60e3) return { why: '上次没成，1 小时后再试' };
    return null;
  }
  function task(src, extra) {
    const to = addD(today(), -1), from = addD(to, -(SRC[src].days - 1)), S = SRC[src];
    const t = { src, fn: S.fn, url: S.url, from, to, name: S.name };
    if (src === 'jg') Object.assign(t, { kw: JG_KW, note: JG_NOTE, camp: JG_CAMP });
    if (src === 'sjy') {
      const cp = { start_date: from, end_date: to, date_type: 'custom' };
      t.life = LIFE; t.url = S.url;
      t.calls = [
        { k: 'ad', path: '/dito/pc/ad/analysis', cp: Object.assign({ AdBaseInfo: { rank_type_v2: 'ad_analysis' } }, cp), mods: { BudgetCardInfo: {}, PayTransferCard: {}, InvestCardInfo: {}, SceneNonLivePaySource: {}, ScenePoiRankTop: {}, TargetAreaDistribute: { first_ad_source: 0, province_resident: '' }, TargetCrowdBuyDistribute: { first_ad_source: 0 }, TargetSexAgeDistribute: { first_ad_source: 0 }, InvestLiveProductRankTop: { first_order_source: '0' } } },
        { k: 'video', path: '/flow/content/analysis/video', cp: Object.assign({ is_sub_account: false, author_id: [], result_version: 'v2' }, cp), mods: { ItemRank: { limit: 100, offset: 0, order_type: 'desc', order_field: 'item_pay_gmv_all' } } },
        { k: 'search', path: '/search/analysis', cp: Object.assign({ search_flow_source: 1000, is_hotel_agent: false, compare_type: 'hb' }, cp), mods: { SearchTypeAnalysis: {}, SearchTypeAnalysisHotCodeIndex: {}, SearchTypeAnalysisHotCodeList: { limit: 100, offset: 0, rank_type: 1, order_type: '', order_field: '', search_word_type: 1000 } } },
        { k: 'poi', path: '/poi/my/chain/overview', cp, mods: { TrafficSource: {}, PoiConvertDistribution: {}, ConvertDistributionDetail: { convert_label: 'total' } } },
        { k: 'crowd', path: '/customer/overview/basic', cp: {}, mods: {}, fr: true }
      ];
    }
    if (src === 'lamp') { const A = (extra && extra.advs) || lampAdvs().advs; t.advs = A; t.url = S.url + (A[0] || ''); t.start = (extra && extra.from || from) + ' 00:00:00'; t.end = (extra && extra.to || to) + ' 23:59:59'; t.proj = { FrameId: LAMP_PROJ.FrameId, ModuleId: LAMP_PROJ.ModuleId, DataSetKey: LAMP_PROJ.DataSetKey, Dimensions: LAMP_PROJ.Dimensions, OrderBy: LAMP_PROJ.OrderBy, Metrics: LAMP_PROJ.Metrics, F: A.map(a => LAMP_PROJ.Filters(a)) }; t.aud = { FrameId: LAMP_AUD.FrameId, ModuleId: LAMP_AUD.ModuleId, DataSetKey: LAMP_AUD.DataSetKey, Metrics: LAMP_AUD.Metrics, Dims: LAMP_AUD.Dims, F: A.map(a => LAMP_AUD.Filters(a)) }; }
    if (src === 'dyidx') { const kws = ((extra && extra.kws) || (kwsFn ? kwsFn() : [])).filter(Boolean).slice(0, 12); t.kws = kws; t.tabs = ['heat_index', 'correlation', 'crowd']; }
    if (extra) t.extra = extra;
    return t;
  }
  function need(q) {
    q = q || {};
    if (!vge(q.v, MINV)) return { need: false, why: `插件要更新到 ${MINV} 才读投流数据源` };
    if (st.lock && Date.now() - st.lock.at < 25 * 60e3 && st.lock.dev !== q.dev) return { need: false, why: '另一台电脑正在读' };
    if (st.gapAt && Date.now() - st.gapAt < 8 * 60e3 && !q.force) return { need: false, why: '两份之间隔 8 分钟以上' };
    /* 先做页面上点了要的（准备包要查抖音指数、诊断要拉某个户的历史） */
    if (st.q.length) { const x = st.q[0]; const t = task(x.src, x); t.qid = x.id; if (x.src === 'dyidx' && !t.kws.length) { st.q.shift(); save(); } else { st.lock = { dev: q.dev, at: Date.now(), src: x.src, qid: x.id }; save(); return { need: true, task: t }; } }
    for (const src of ORDER) {
      const why = due(src); if (why) continue;
      if (src === 'lamp' && !lampAdvs().advs.length) { st.last.lamp = Object.assign(st.last.lamp || {}, { skip: '本地推近 3 天没花钱，不读', skipAt: Date.now() }); continue; }
      if (src === 'dyidx' && !(kwsFn ? kwsFn() : []).length) continue;
      st.lock = { dev: q.dev, at: Date.now(), src }; save();
      return { need: true, task: task(src) };
    }
    return { need: false, why: '今天要读的都读过了' };
  }
  function ingest(j) {
    const src = String(j.src || ''); if (!SRC[src]) return { ok: false, error: '不认识的数据源' };
    const d = today(), L = st.last[src] = st.last[src] || {}; st.lock = null; st.gapAt = Date.now();
    const qd = j.qid ? st.q.findIndex(x => x.id === j.qid) : -1; if (qd >= 0) st.q.splice(qd, 1);
    if (j.err) { st.tries[src + '|' + d] = (st.tries[src + '|' + d] || 0) + 1; Object.assign(L, { err: String(j.err).slice(0, 200), failAt: Date.now(), dev: j.dev || '' }); save(); log(`[投流数据源] ${SRC[src].name}没读成：${String(j.err).slice(0, 120)}`); return { ok: true, text: '记下了没读成的原因' }; }
    const o = { at: Date.now(), from: j.from, to: j.to, dev: j.dev || '', v: j.v || '', data: j.data || {} };
    if (src === 'dyidx') { const K = kwIdx(); for (const [kw, v] of Object.entries(o.data || {})) K[kw] = Object.assign({ at: o.at }, v); write('dyidx', 'kw', K); }
    if (!(j.extra && j.extra.hist)) write(src, d, o); else write(src, 'h-' + j.extra.from + '-' + j.extra.to, o);
    Object.assign(L, { okAt: Date.now(), okDay: j.extra ? L.okDay : d, err: '', failAt: 0, dev: j.dev || '', n: JSON.stringify(o.data).length }); save();
    const text = `${SRC[src].name} ${j.from || ''}～${j.to || ''} 存好了`; log('[投流数据源] ' + text); return { ok: true, text };
  }
  function ask(src, opt) { if (!SRC[src]) return { ok: false, error: '不认识的数据源' }; const id = Date.now().toString(36); if (st.q.length >= 10) return { ok: false, error: '排着的已经有 10 件，等插件读完再加' }; st.q.push(Object.assign({ id, src, at: Date.now() }, opt || {})); save(); return { ok: true, id, text: `排上了：插件下一次来（10 分钟内）会去读${SRC[src].name}` }; }
  function status() {
    return ORDER.map(src => { const L = st.last[src] || {}, D = due(src); return { src, name: SRC[src].name, okAt: L.okAt || 0, err: L.err || '', failAt: L.failAt || 0, skip: L.skip || '', next: D ? D.why : '下一次插件来就读', every: SRC[src].every === 1 ? '每天一次' : '每周一次', after: `${Math.floor(SRC[src].after / 60)}:${String(SRC[src].after % 60).padStart(2, '0')} 以后` }; }).concat([{ queue: st.q.map(x => ({ src: x.src, at: x.at })), lock: st.lock }]);
  }
  return { need, ingest, ask, status, latest, hist, kwIdx, lampAdvs, SRC, _t: { task, due } };
}
module.exports = { createTlsrc, SRC, MINV };
