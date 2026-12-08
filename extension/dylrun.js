/* 抖音来客·生意经（www.life-data.cn）每日门店数据：在林总自己登录的页面里（带页面自己的登录状态）
 *   1) 报表集市建一个「门店 · 按日」下载任务（成交 / 核销 / 退款 / 门店页访问 / 评价 / 收藏，和林总 12-01 在网页上建的那份一样）
 *   2) 等任务跑完（一般 1–2 分钟），取下载链接，在页面里把 xlsx 解开，只把表格数字交回给插件
 * 报表集市每天限 10 次，这里每天只建 1 次。这个函数会被整段注入页面（world: MAIN）执行，不能引用外部变量。
 */
// eslint-disable-next-line no-unused-vars
async function __rmDylRun(from, to, acct, kind) {
  kind = kind || 'poi'; // poi = 门店·按日（成交/核销/退款/访问/评价）；prod = 交易·按日×门店×商品（团购 Agent 用：每个套餐卖了多少）
  const H = { 'Content-Type': 'application/json', 'root-life-account-id': acct, 'life-account-id': acct };
  const post = b => new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('POST', '/api/lowcode_api/query'); for (const [k, v] of Object.entries(H)) x.setRequestHeader(k, v);
    x.timeout = 60000; x.onload = () => { try { res(JSON.parse(x.responseText)); } catch (e) { rej(new Error('返回的不是数据（可能没登录抖音来客）HTTP ' + x.status)); } };
    x.onerror = () => rej(new Error('网络错误')); x.ontimeout = () => rej(new Error('超时')); x.send(JSON.stringify(b));
  });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  if (kind === 'search') { /* 生意经「流量 → 搜索分析 → 搜索词榜单」（洛琳 12-08 要也是大排档的抖音搜索量）：一天一个请求（前 100 个词），隔 1–2 秒；只交词和 曝光次数/人数、点击人数、成交人数，不交金额 */
    const out = {};
    for (let d = from; d <= to; d = new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10)) {
      const body = { biz_params: { path: '/search/analysis', query: {}, first_render: false, common_params: { start_date: d, end_date: d, date_type: 'custom', search_flow_source: 1000, is_hotel_agent: false, compare_type: 'hb' }, module_params: { SearchTypeAnalysisHotCodeList: { limit: 100, offset: 0, rank_type: 1, order_type: '', order_field: '', search_word_type: 1000 } } }, dito_params: { is_event: true, node_update_map: [{ type: 'refresh', node: 'PcSearchOverviewSearchTypeAnalysisHotCodeList' }] } };
      const r = await fetch('/api/dito/query', { method: 'POST', headers: H, body: JSON.stringify(body), credentials: 'include' });
      let j; try { j = await r.json(); } catch (e) { return { error: '搜索词榜单返回的不是数据（可能没登录抖音来客）HTTP ' + r.status }; }
      if (j.code !== 0) return { error: '搜索词榜单读不到：' + String(j.message || j.msg || j.code).slice(0, 80) };
      const L = ((j.data || {}).layout || []).find(x => x.id === 'PcSearchOverviewSearchTypeAnalysisHotCodeList');
      const arr = (((L || {}).data || {}).hotCodeList || {}).data || [];
      out[d] = arr.map(x => ({ q: String(x.query || ''), t: x.search_word_type || '', rank: x.rank || 0, pv: +x.search_show_pv || 0, uv: +x.search_show_uv || 0, click: +x.search_click_uv || 0, pay: +x.search_pay_uv || 0 }));
      await sleep(1200 + Math.random() * 800);
    }
    return { kind, from, to, days: out };
  }
  const ymd = d => d.replace(/-/g, '');
  // 任务名固定（同一种、同一段日期），上次没等到的任务这次接着用，不重复建（报表集市每天限 10 次）
  const name = `驾驶舱${kind === 'prod' ? '团购商品' : '门店'}日报-${ymd(from)}-${ymd(to)}`;
  const POI = JSON.stringify({ isSelectAll: true, dimension: 101, type: 'struct', structValue: JSON.stringify({ ExpandToPoiAccount: true, SearchAllAccountPoiType: 6, SearchAllAccountPoiStatus: 0, Selections: [], PoiName: '', RelationTypes: [1, 12, 5], TagIDList: [], MainCategoryList: {}, SubCategoryList: {}, PoiAccountMarks: [], PoiOpenStatus: [], PermissionKeyList: ['hermes.data.shengyijing_data_view'], StoreBizTagList: [], SxtSolutionStatusList: [], SxtSolutionPunishStatusList: [], SettleStatusBeforeClaim: [] }) });
  const F = [{ field: { name: 'date' }, filter_operator: 'between', range_values: [ymd(from), ymd(to)] }, { field: { name: 'file_name' }, filter_operator: 'equal', value: name }, { field: { name: 'ignore_zero_rows' }, filter_operator: 'equal', value: 1 }, { field: { name: 'poi_selector_json' }, filter_operator: 'equal', value: POI }];
  const Q = kind === 'prod'
    ? { interface_id: '2605d7e4', data_query: { data_query_type: 'data_query', indicators: ['life_account_name', 'product_name', 'verify_gmv_1d', 'verify_cert_cnt_1d', 'verify_user_cnt', 'verify_avg_gmv', 'intention_pay_gmv_1d', 'intention_pay_cert_cnt_1d', 'intention_pay_user_cnt', 'intention_pay_avg_gmv', 'intention_refund_gmv_1d', 'intention_refund_cert_cnt_1d', 'intention_refund_user_cnt'], filters: { operator: 'and', filters: F }, group_by: ['day', 'poi_id', 'product_id'], extra: {}, order_by: [{ order_field: 'day', order_type: 'desc' }, { order_field: 'poi_id', order_type: 'desc' }, { order_field: 'product_id', order_type: 'desc' }] } }
    : { interface_id: '0ac0bacd', data_query: { data_query_type: 'data_query', indicators: ['poi_id', 'life_account_name', 'enter_poi_cnt', 'enter_poi_uv_cnt', 'click_poi_project_card_cnt_1d', 'click_poi_project_card_uv_cnt_1d', 'pay_cert_cnt_1d', 'pay_user_cnt_1d', 'pay_gmv_1d', 'refund_amount_1d', 'refund_cert_cnt_1d', 'refund_user_cnt_1d', 'pay_intention_gmv_1d', 'pay_intention_cert_cnt_1d', 'pay_intention_user_cnt_1d', 'verify_amount_1d', 'verify_cert_cnt_1d', 'verify_user_cnt_1d', 'verify_new_user_cnt_1d', 'verify_old_user_cnt_1d', 'refund_intention_gmv_1d', 'refund_intention_cert_cnt_1d', 'refund_intention_user_cnt_1d', 'poi_score', 'new_rate_cnt_1d', 'positive_rate_cnt_1d', 'normal_negative_rate', 'all_new_rate_cnt', 'all_positive_rate_cnt', 'all_normal_negative_rate_cnt', 'reply_rate_ratio', 'cs_ticket_ratio', 'bad_comment_ratio', 'account_refund_order_ratio', 'visible_checkin_cnt_1d', 'visible_checkin_item_cnt_1d', 'favorite_cnt_1d'], filters: { operator: 'and', filters: F }, group_by: ['day'], extra: {}, order_by: [{ order_field: 'day', order_type: 'desc' }] } };
  const find = async () => { const j = await post({ interface_id: 'd715cc19', data_query: { data_query_type: 'data_query', indicators: ['task_id', 'task_name', 'task_status', 'download_link'], filters: { operator: 'and', filters: [{ field: { name: 'query_task_name' }, filter_operator: 'equal', value: name }] }, group_by: [], extra: {}, limit: 10, offset: 0 } }); return (j.data || []).filter(x => x.task_name === name); };
  let have = (await find()).filter(t => t.download_link || t.task_status === 4);
  if (!have.length) {
    const mk = await post(Q);
    if (mk.code !== 0) return { error: '建下载任务没成功：' + String(mk.msg || mk.message || mk.code).slice(0, 80) };
  } // 等任务跑完：最多等 25 分钟（后台标签页的定时器会被浏览器放慢，所以按时间算）
  let link = (have.find(t => t.download_link) || {}).download_link || '', st = have[0] ? have[0].task_status : null; const t0 = Date.now();
  for (let i = 0; !link && Date.now() - t0 < 25 * 60e3; i++) {
    await sleep(i ? 15000 : 8000);
    const t = (await find())[0]; if (t) { st = t.task_status; link = t.download_link || ''; }
  }
  if (!link) return { error: `报表 25 分钟还没生成好（状态 ${st}），下次接着等这个任务` };
  const r = await fetch(link); if (!r.ok) return { error: '下载报表 HTTP ' + r.status };
  const buf = new Uint8Array(await r.arrayBuffer()); const dv = new DataView(buf.buffer);
  // 极简解压 xlsx（zip）：只读 sheet1 和 sharedStrings
  let eocd = buf.length - 22; while (eocd > 0 && dv.getUint32(eocd, true) !== 0x06054b50) eocd--; if (eocd <= 0) return { error: '下载的不是 xlsx' };
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true); const files = {};
  for (let i = 0; i < n; i++) { const m = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), fl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true); files[new TextDecoder().decode(buf.slice(p + 46, p + 46 + fl))] = { m, cs, lo }; p += 46 + fl + el + cl; }
  const get = async nm => { const f = files[nm]; if (!f) return ''; const fl = dv.getUint16(f.lo + 26, true), el = dv.getUint16(f.lo + 28, true); const d = buf.slice(f.lo + 30 + fl + el, f.lo + 30 + fl + el + f.cs); if (f.m === 0) return new TextDecoder().decode(d); return await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); };
  const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const ss = await get('xl/sharedStrings.xml'); const strs = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => un(m[1].replace(/<[^>]+>/g, '')));
  const sh = await get('xl/worksheets/sheet1.xml');
  const colIx = ref => { const m = String(ref || '').match(/^([A-Z]+)/); if (!m) return -1; let k = 0; for (const ch of m[1]) k = k * 26 + ch.charCodeAt(0) - 64; return k - 1; };
  const rows = [...sh.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(r => { const out = []; for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) { const a = c[1], b = c[2] || ''; const v = b.match(/<v>([\s\S]*?)<\/v>/), t = b.match(/<t[^>]*>([\s\S]*?)<\/t>/); const val = /t="s"/.test(a) && v ? (strs[+v[1]] ?? '') : un(v ? v[1] : t ? t[1] : ''); const ix = colIx((a.match(/r="([A-Z]+\d+)"/) || [])[1]); if (ix >= 0) out[ix] = val; else out.push(val); } return Array.from(out, x => x ?? ''); }); // 按格子坐标放，空格子不会让后面的列错位
  if (!rows.length) return { error: '报表是空的' };
  return { kind, from, to, head: rows[0], rows: rows.slice(1, 20001) };
}
