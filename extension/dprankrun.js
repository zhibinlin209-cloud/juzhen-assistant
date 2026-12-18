/* 点评热门榜排名（林总 12-18：「点评榜单的取数来源于经营宝-经营参谋里面的门店榜单-点评热门榜榜单排名，需要每日抓取前一天的」）
 * 在林总自己登录的美团经营宝 → 经营参谋 → 报表 → 取数报表里，生成一份只勾「门店榜单 · 点评热门榜榜单排名」的报表，等它生成好，在页面里下载，原样交给服务器解开。
 *   发给平台的参数和 12-18 线上试通时一模一样：按日、平台 = 点评、全部门店、不要环比同比和渠道；一份最多 90 天（页面上按日最多也只能选 90 天）。
 *   先看昨天的数出来没有（readyStatusInfo.dayCycle = 按日的数出到哪天）：没出完就只要出了的那几天，一天都没出就直接说没出。
 *   不点页面上的按钮，也不动页面记着的「上次选的指标」（不调 saveCache）。
 * 这个函数会被整段注入页面（world: MAIN）执行，不能引用外部变量。 */
// eslint-disable-next-line no-unused-vars
async function __rmDpRankRun(from, to) {
  const IND = '1795637'; /* 点评热门榜榜单排名（经营参谋给的指标号） */
  const S = '/emis/gw/TOperationReportDownloadService/';
  const call = (m, u, b) => new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open(m, u); x.setRequestHeader('x-requested-with', 'XMLHttpRequest'); if (b) x.setRequestHeader('Content-Type', 'application/json');
    x.withCredentials = true; x.timeout = 20000;
    x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e) { } if (!j) return rej(new Error('经营参谋返回的不是数据（可能没登录美团经营宝）HTTP ' + x.status)); res(j); };
    x.onerror = () => rej(new Error('网络不通，连不上经营参谋')); x.ontimeout = () => rej(new Error('经营参谋 20 秒没回话'));
    x.send(b ? JSON.stringify(b) : null);
  });
  const code = j => (j && j.resp && j.resp.code) || (j && j.code);
  const msg = j => String((j && j.resp && j.resp.msg) || (j && j.msg) || (j && j.error && (j.error.message || j.error.code)) || '').slice(0, 80);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ms0 = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - 8 * 3600e3; /* 北京时间那天 0 点 */
  const ymd = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
  /* 1) 这个账号有没有这个指标、按日的数出到哪天 */
  const A = await call('GET', S + 'getAllDataIndicatorsV2');
  if (code(A) !== 200) return { error: '经营参谋的指标列表没拿到' + (msg(A) ? '：' + msg(A) : '') };
  const d = A.data || {}, all = [...(d.indicators || []), ...(d.indicatorsV2 || [])];
  if (!all.some(x => String(x.indicator) === IND)) return { error: '经营参谋「取数报表」里找不到「点评热门榜榜单排名」这个指标（平台可能改了名字或换了号）' };
  const dc = ((d.readyStatusInfo || {}).dayCycle || []).filter(x => x > 0), ready = dc.length ? ymd(Math.max(...dc)) : '';
  if (ready && ready < to) to = ready;
  if (ready && to < from) return { notReady: true, ready };
  /* 2) 生成一份报表（和页面上点「生成报表」发的一样，只是只勾这一个指标） */
  const req = { cycleType: 1, beginDate: ms0(from), endDate: ms0(to) + 864e5 - 1, platform: 1, dateRatio: false, dateYoY: false, showChannel: false, indicators: [IND], poiChooseInfo: { allPoi: true }, productId: '', brandId: null };
  const G = await call('POST', S + 'generateReportFile', req);
  const info = G && G.data && G.data.reportInfo;
  if (code(G) !== 200 || !info || !info.recordId) return { error: '经营参谋没接这份报表' + (msg(G) ? '：' + msg(G) : '') };
  /* 3) 等它生成好（试通时 6–10 秒），最多等 3 分钟 */
  let hit = null;
  for (let i = 0; i < 36 && !hit; i++) {
    await sleep(5000);
    let R; try { R = await call('POST', S + 'getReportRecords', { pageSize: 10, currPage: 1 }); } catch (e) { continue; }
    const c = (((R && R.data) || {}).reports || []).find(x => x.recordId === info.recordId);
    if (!c) continue;
    if (c.status === 1 && c.url) hit = c;
    else if (c.status === 3) return { error: '经营参谋生成报表失败了（' + (info.fileName || '') + '）' };
    else if (c.status === 4) return { error: '经营参谋说这份报表超量了，没生成' };
    else if (c.status === 2) return { error: '报表已经过期了' };
  }
  if (!hit) return { error: '经营参谋 3 分钟还没生成好报表' };
  /* 4) 在页面里下载（文件地址要从经营参谋的页面里打开才给下），转成 base64 交给插件 */
  const rs = await fetch(hit.url, { credentials: 'omit' });
  if (!rs.ok) return { error: '报表下载不下来 HTTP ' + rs.status };
  const b = new Uint8Array(await rs.arrayBuffer()); if (b.length < 200) return { error: '下载下来的报表是空的' };
  let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return { from, to, ready, file: hit.fileName || info.fileName || '', bytes: b.length, b64: btoa(s) };
}
window.__rmDpRankRun = __rmDpRankRun;
