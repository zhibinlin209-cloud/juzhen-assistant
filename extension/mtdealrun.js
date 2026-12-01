/* 美团 / 大众点评 团购商品日报（团购 Agent，林总 12-01）：在林总自己登录的美团经营宝（ecom.meituan.com）里，走页面自带的美团安全签名
 *   经营参谋 → 商品 → 商品列表：按 门店 × 平台（美团 / 点评分开）× 天，查每个团购套餐的 售价、成交券数、成交金额、核销、退款、访问
 *   另外查一次全部在售套餐（含当天没卖的），拿价格表
 * 慢慢查：每次请求之间歇 1–1.6 秒。这个函数会被整段注入页面（world: MAIN）执行，不能引用外部变量。
 */
// eslint-disable-next-line no-unused-vars
async function __rmMtDealRun(days) {
  const H = { 'x-requested-with': 'XMLHttpRequest', 'Content-Type': 'application/json;charset=UTF-8' };
  const post = (u, b) => new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('POST', u); for (const [k, v] of Object.entries(H)) x.setRequestHeader(k, v);
    x.timeout = 60000; x.onload = () => { try { res(JSON.parse(x.responseText)); } catch (e) { rej(new Error('返回的不是数据（可能没登录美团经营宝）HTTP ' + x.status)); } };
    x.onerror = () => rej(new Error('网络错误')); x.ontimeout = () => rej(new Error('超时')); x.send(JSON.stringify(b));
  });
  const sleep = ms => new Promise(r => setTimeout(r, ms + Math.random() * 600));
  const n = v => { if (v == null || v === '' || v === '-') return 0; const m = String(v).replace(/,/g, '').match(/-?[\d.]+/); return m ? +m[0] : 0; };
  // 门店列表（经营宝门店对比，和插件拉经营宝用的是同一个）
  const L = await post('/emis/gw/TEcomBusinessAnalysisService/getTPagePoiCompareDataV3', { optionType: 1, page: { currPage: 0, pageSize: 50, totalNum: 0 }, sortOrder: 'desc', startTime: 0, endTime: 0, sortKey: 'viewUv' });
  const pois = ((L.data || {}).tPoiCompareDatas || []).map(r => ({ id: String(r.poiId), name: r.poiName })).filter(p => !/陈家祠|百信|33小镇|创意产业园|创产|嘉禾金铂/.test(p.name || ''));
  if (!pois.length) return { error: '门店列表是空的（可能没登录美团经营宝）' };
  const list = async (day, poi, platform, mode) => {
    const s = new Date(day + 'T00:00:00+08:00').getTime();
    const j = await post('/emis/gw/TProductAnalysisService/getProductList', { startTime: s, endTime: s + 86399999, poiIds: poi, platform, tOptionType: 'DAY', showProductModeType: mode || 1, page: { currPage: 1, pageSize: 50 }, order: { orderBy: '', orderType: 'DESC' } });
    if (j.error) throw new Error('商品列表：' + (j.error.message || j.error.code));
    return ((j.data || {}).tableData || []).map(r => { let i = {}; try { i = JSON.parse(r['商品信息'] || '{}'); } catch (e) { }
      return { id: String(i.productIdString || i.productId || ''), name: i.productName || '', price: n(i.salePrice), payCnt: n(r['商品成交券数']), payAmt: n(r['商品成交金额(优惠后)']), payAmtPre: n(r['商品成交金额(优惠前)']), payUser: n(r['商品购买人数']), verCnt: n(r['商品核销券数']), verAmt: n(r['商品核销金额']), refCnt: n(r['商品退款券数']), refAmt: n(r['商品退款金额']), uv: n(r['商品访问人数']), subsidy: n(r['平台补贴金额']) }; });
  };
  const out = { days: {}, catalog: [], pois: pois.map(p => p.name), errors: [] };
  for (const day of days) {
    const D = out.days[day] = {};
    for (const p of pois) {
      const S = D[p.name] = {};
      for (const [pf, key] of [[0, 'mt'], [1, 'dp']]) {
        try { S[key] = (await list(day, p.id, pf)).filter(x => x.payCnt || x.verCnt || x.refCnt || x.uv); } catch (e) { out.errors.push(`${day} ${p.name} ${key}：${e.message}`); if (/登录/.test(e.message)) return { error: e.message }; }
        await sleep(1000);
      }
    }
  }
  try { out.catalog = (await list(days[days.length - 1], '-1', 2, 1)).map(x => ({ id: x.id, name: x.name, price: x.price })); } catch (e) { out.errors.push('价格表：' + e.message); }
  return out;
}
