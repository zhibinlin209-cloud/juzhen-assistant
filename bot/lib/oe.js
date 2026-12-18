/* 巨量引擎开放平台（巨量本地推 API）授权（open.oceanengine.com，开发者主体：广州粤迹引力传媒有限公司）
 * 流程：开发者后台建应用（自研投放系统-客户）→ 审核通过后老板在「经营日报」群发「巨量密钥 应用ID 密钥」（只存服务器 data/oe-app.json）
 *      → 用能访问本地推账户的巨量账号打开应用详情页的授权链接，勾账户点「同意授权」→ 回调 /cockpit/oe/callback?auth_code=…&state=…
 *      → 换 access_token（24 小时）/ refresh_token（30 天），存 data/oe-tokens.json，每小时检查、快过期就自动续。
 * 官方文档（2026-11-28 在开放平台「入门指南」核对过）：
 *   换令牌 POST https://ad.oceanengine.com/open_api/oauth2/access_token/  {app_id, secret, auth_code}
 *   续期   POST https://ad.oceanengine.com/open_api/oauth2/refresh_token/ {app_id, secret, grant_type:'refresh_token', refresh_token}
 *   注意：续期后旧的 refresh_token 立刻作废，新的丢了就得重新授权 → 拿到就先落盘。auth_code 10 分钟有效、只能用一次。
 * 令牌和密钥永远不写进仓库、不打日志。这里只管授权；取数和调投放另写，调投放的动作必须先经林总同意的规则。
 * 可以录几个应用（12-09）：密钥、令牌都按应用号分开存，互相不顶；回调按 state 里的应用号认，没带就先试还没授权过的那个；
 *   本地推 / 巨量营销取数只认自己那个应用的令牌（data/oe/data.json 的 app，见 localApp），别的应用授权进来不影响它。
 * 抖+（DOU+）还没接：要另建「仅Dou+」应用、审核过、林总用投抖+ 的抖音号授权。12-09 在开放平台文档中心（labels/35）查到的，都还没在线上试过：
 *   授权只认抖音号。GET oauth2/advertiser/get/ 返回的 list 里 account_role=PLATFORM_ROLE_AWEME 那条的 account_string_id 就是 aweme_sec_uid。
 *   报表 GET v3.0/douplus/order/report/（权限点「抖加-报表获取-订单报表数据」13020100）：aweme_sec_uid 必填、stat_time{begin_time,end_time}（yyyy-mm-dd，
 *     最多 180 天，不含 end_time 当天）、group_by（默认 GROUP_BY_AD_ID 按订单）、filter、order_create_time、page、page_size（1–100，默认 10）；
 *     返回 order_metrics[{dimension_data{order_id,task_id…}, metrics_data{stat_cost,total_play,custom_like,dy_comment,dy_share,dy_follow,dy_home_visited…}}]。
 *     它是按订单合计、不是按天：要每天的数得一天一天查（begin=那天、end=第二天）。stat_cost 是元还是分文档没写，要拿真订单对。
 *   订单 GET v3.0/douplus/order/list/（权限点「抖加-订单管理-订单列表」13010100；同一组里的创建/终止/续费订单是动钱的，不能勾）。
 *   写取数前先用真令牌试通，正式代码发给平台的每个参数值照试通时的写（12-08 的教训）。
 */
'use strict';
const fs = require('fs'); const path = require('path');
const API = 'https://ad.oceanengine.com/open_api/oauth2/';

function createOe({ dataDir, log, notify }) {
  const APP_F = path.join(dataDir, 'oe-app.json'), TOK_F = path.join(dataDir, 'oe-tokens.json');
  const rd = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return {}; } };
  const wr = (f, o) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); try { fs.chmodSync(tmp, 0o600); } catch (e) { } fs.renameSync(tmp, f); }; // 先写临时文件再改名，断电也不会把令牌写坏
  const apps = () => rd(APP_F).apps || {};
  const toks = () => rd(TOK_F);

  function setSecret(appId, secret) { const a = rd(APP_F); a.apps = a.apps || {}; a.apps[String(appId)] = { secret: String(secret), at: Date.now() }; wr(APP_F, a); log(`[巨量授权] 应用 ${appId} 的密钥已录入`); }

  /* 巨量的账户号有 19 位，超过 JS 数字精度（7481248322653521956 会变成 …522000）：解析前把 16 位以上的整数改成字符串 */
  const bigStr = t => String(t).replace(/([:\[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"');
  async function post(kind, body) {
    const r = await fetch(API + kind + '/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) }).then(x => x.text()).then(t => JSON.parse(bigStr(t)));
    if (!r || r.code !== 0 || !r.data || !r.data.access_token) throw new Error(`${kind} 失败：${(r && (r.message || r.code)) || '无返回'}`);
    return r.data;
  }

  function save(appId, d) {
    const T = toks(); const now = Date.now(); const old = T[String(appId)] || {};
    const ids = (Array.isArray(d.advertiser_ids) && d.advertiser_ids.length ? d.advertiser_ids : (d.advertiser_id ? [d.advertiser_id] : old.advertiser_ids || [])).map(String);
    T[String(appId)] = { app_id: Number(appId), advertiser_ids: ids, access_token: d.access_token, refresh_token: d.refresh_token,
      expires_at: now + (d.expires_in || 86400) * 1000, refresh_expires_at: now + (d.refresh_token_expires_in || 30 * 86400) * 1000, at: now, authAt: old.authAt || now };
    wr(TOK_F, T); return T[String(appId)];
  }

  /* 换成功过的授权码记一下（只存哈希，data/oe-codes.json）：授权成功的结果页被浏览器重新打开时（12-08 晚碰到过：旧标签页自己刷新了一下），
   * 同一个码会再来一次，平台回「授权码无效」，机器人就私聊林总「授权没成功」，其实早就成功了。同一个码再来直接当成功，不再换、不再发消息。 */
  const CODE_F = path.join(dataDir, 'oe-codes.json');
  const codeH = c => require('crypto').createHash('sha256').update(String(c)).digest('hex').slice(0, 16);
  // 回调：state 里放应用 ID；没有就挨个试已录入的应用
  async function onCallback({ code, state }) {
    const h = codeH(code); if ((rd(CODE_F).used || []).includes(h)) { log('[巨量授权] 这个授权码之前已经换成功过（多半是授权结果页被重新打开了），不再处理'); return { ok: true, dup: true }; }
    const A = apps(), T0 = toks(); const ids = A[state] ? [state] : Object.keys(A).sort((a, b) => (T0[a] ? 1 : 0) - (T0[b] ? 1 : 0)); /* 回调没带应用号时挨个试：还没授权过的应用排前面（多半就是刚录的那个），少拿新应用的授权码去碰老应用。给林总的授权链接最好带上 state=应用号，就直接认得出是哪个 */
    if (!ids.length) { log('[巨量授权] 收到授权码，但还没录入应用密钥'); await notify('⚠️ 有巨量账号点了授权，但机器人还没有应用密钥，换不了令牌。请在巨量引擎开放平台 → 开发者后台 → 应用管理 里复制 APP_ID 和 Secret，在经营日报群发「巨量密钥 应用ID 密钥」，再重新点一次授权（授权码只有 10 分钟）。'); return { ok: false }; }
    let lastErr = null;
    for (const id of ids) {
      try { const t = save(id, await post('access_token', { app_id: Number(id), secret: A[id].secret, auth_code: code })); t.authAt = Date.now();
        try { const c = rd(CODE_F); c.used = (c.used || []).concat(h).slice(-20); wr(CODE_F, c); } catch (e) { }
        log(`[巨量授权] 应用 ${id} 授权成功，账户 ${t.advertiser_ids.length} 个`); setTimeout(() => pull(true).catch(() => { }), 5000);
        await notify(`✅ 巨量授权成功：应用 ${id}，可操作账户 ${t.advertiser_ids.length} 个（${t.advertiser_ids.join('、') || '没返回账户号'}）。令牌会自动续期。`); return { ok: true, app: id };
      } catch (e) { lastErr = e; }
    }
    log('[巨量授权] 换令牌失败：' + (lastErr ? lastErr.message : '')); await notify('⚠️ 巨量授权没成功：' + (lastErr ? lastErr.message.slice(0, 80) : '') + '。授权码 10 分钟内有效、只能用一次，请重新打开授权链接再点一次。');
    return { ok: false };
  }

  // 每小时：access_token 三小时内过期就续；连续续不上、或 refresh_token 过期就提醒重新授权
  async function refreshAll() {
    const T = toks(), A = apps(), now = Date.now();
    for (const id of Object.keys(T)) {
      const t = T[id]; if (!A[id] || !t.refresh_token) continue;
      if (t.refresh_expires_at && t.refresh_expires_at < now) { if (!t.deadNotified) { t.deadNotified = 1; wr(TOK_F, T); await notify(`⚠️ 巨量应用 ${id} 的授权已过期，需要重新打开授权链接点一次「同意授权」。`); } continue; }
      if (t.expires_at - now > 3 * 3600e3) continue;
      try { save(id, await post('refresh_token', { app_id: Number(id), secret: A[id].secret, grant_type: 'refresh_token', refresh_token: t.refresh_token })); log(`[巨量授权] 应用 ${id} 令牌已续期`); }
      catch (e) { log(`[巨量授权] 应用 ${id} 续期失败：${e.message}`); const T2 = toks(); const t2 = T2[id]; if (t2) { t2.failN = (t2.failN || 0) + 1; wr(TOK_F, T2); if (t2.failN === 3) await notify(`⚠️ 巨量应用 ${id} 的令牌连续 3 次续期失败（${e.message.slice(0, 60)}），这个应用的数据可能会断，可能要重新授权。`); } }
    }
  }

  // 给取数用：拿一个还没过期的 access_token。写了应用号就只认那个应用的（过期了就是没有，不拿别的应用的顶）
  function token(pref) { const T = toks(); const ok = t => !!(t && t.access_token && t.expires_at > Date.now()); const t = pref ? T[String(pref)] : Object.values(T).find(ok); return ok(t) ? { app_id: t.app_id, access_token: t.access_token, advertiser_ids: t.advertiser_ids } : null; }

  // 状态（不含任何令牌/密钥）
  function status() { const A = apps(), T = toks(); const fmt = ms => ms ? new Date(ms + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '';
    return Object.keys(Object.assign({}, A, T)).map(id => { const t = T[id] || {}; return { app_id: id, 有密钥: !!A[id], 已授权: !!t.access_token, 账户: t.advertiser_ids || [], 令牌到期: fmt(t.expires_at), 续期截止: fmt(t.refresh_expires_at) }; }); }

  /* ===== 本地推取数（12-08 林总授权后加）=====
   * 接口（照 bububa/oceanengine SDK 核对）：GET open_api/v3.0/local/report/{account|project}/get/，头 Access-Token，
   * 参数 local_account_id、time_granularity（DAILY/HOURLY）、start_date、end_date、metrics（JSON 数组）、page、page_size。按天最多 365 天，按小时最多 7 天。
   * 只读报表，不动任何计划/预算。存 data/oe/data.json：accts（账户名）、days[日期][账户] 合计、hours[日期][账户][小时]、proj[日期][账户][项目]。
   * 每小时拉一次（北京时间 7–24 点）：账户按天近 3 天（第一次 90 天）、账户按小时今天、项目按天近 3 天（第一次 30 天）。 */
  const DATA_F = path.join(dataDir, 'oe', 'data.json');
  const rdD = () => { const o = rd(DATA_F); o.accts = o.accts || {}; o.days = o.days || {}; o.hours = o.hours || {}; o.proj = o.proj || {}; o.ad = o.ad || {}; o.ad.accts = o.ad.accts || {}; o.ad.days = o.ad.days || {}; o.ad.proj = o.ad.proj || {}; return o; };
  const wrD = o => { try { fs.mkdirSync(path.dirname(DATA_F), { recursive: true }); } catch (e) { } const tmp = DATA_F + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); fs.renameSync(tmp, DATA_F); };
  const BASES = ['https://api.oceanengine.com/open_api/', 'https://ad.oceanengine.com/open_api/'];
  async function get(gw, q, tk) {
    const qs = Object.entries(q).filter(([, v]) => v != null && v !== '').map(([k, v]) => k + '=' + encodeURIComponent(typeof v === 'object' ? JSON.stringify(v) : v)).join('&');
    let err = null;
    for (const b of BASES) {
      try { const r = await fetch(b + gw + (qs ? '?' + qs : ''), { headers: { 'Access-Token': tk }, signal: AbortSignal.timeout(30000) }); const t = await r.text(); let j = null; try { j = JSON.parse(bigStr(t)); } catch (e) { }
        if (!j) { err = new Error(`${gw} 返回不是 JSON（HTTP ${r.status}）`); continue; }
        if (j.code !== 0) { const e = new Error(`${gw} ${j.code} ${String(j.message || '').slice(0, 80)}`); e.code = j.code; throw e; }
        return j.data || {};
      } catch (e) { if (e.code != null) throw e; err = e; }
    }
    throw err || new Error(gw + ' 失败');
  }
  const arrOf = d => { if (Array.isArray(d)) return d; for (const v of Object.values(d || {})) if (Array.isArray(v)) return v; return []; };
  const M_FULL = ['stat_cost', 'show_cnt', 'click_cnt', 'convert_cnt', 'clue_pay_order_cnt'], M_BASE = ['stat_cost', 'show_cnt', 'click_cnt', 'convert_cnt'];
  let metrics = M_FULL;
  async function report(kind, tk, acct, gran, sd, ed) {
    const out = [];
    for (let page = 1; page <= 30; page++) {
      let d; try { d = await get(`v3.0/local/report/${kind}/get/`, { local_account_id: acct, time_granularity: gran, start_date: sd, end_date: ed, metrics, page, page_size: 100 }, tk); }
      catch (e) { if (metrics === M_FULL && /metric|指标|参数/i.test(e.message)) { metrics = M_BASE; page--; continue; } throw e; }
      const L = arrOf(d); out.push(...L); const pi = d.page_info || {}; if (!L.length || !pi.total_page || page >= pi.total_page) break;
      await new Promise(r => setTimeout(r, 400));
    }
    return out;
  }
  const num = v => Number(v) || 0;
  const pick = r => ({ cost: Math.round(num(r.stat_cost) * 100) / 100, show: num(r.show_cnt), click: num(r.click_cnt), conv: num(r.convert_cnt), clue: num(r.clue_pay_order_cnt) });
  const dayOf = r => String(r.stat_time_day || r.stat_time_hour || r.stat_datetime || r.date || '').slice(0, 10);
  const hourOf = r => { const m = String(r.stat_time_hour || r.stat_datetime || '').match(/\s(\d{1,2})/); return m ? Number(m[1]) : -1; };
  const bj = (k = 0) => new Date(Date.now() + 8 * 3600e3 + k * 864e5).toISOString().slice(0, 10);
  /* 本地推 / 巨量营销账户用哪个应用的令牌（12-09）：以后还会录别的应用（「仅Dou+」应用是用抖音号授权的，它的令牌查不了本地推报表），
   * 不能再「随便拿一个没过期的」。拉成功时把用的应用号记在 data/oe/data.json 的 app 里，以后只认它；还没记过就用最早授权的那个（本地推这个应用 12-08 就授权了）。 */
  const localApp = () => { const pin = String(rd(DATA_F).app || ''), T = toks(); if (pin && T[pin]) return pin; return Object.keys(T).filter(id => T[id].access_token).sort((a, b) => (T[a].authAt || T[a].at || 0) - (T[b].authAt || T[b].at || 0))[0] || ''; };
  const localTok = () => { const id = localApp(); return id ? token(id) : null; };
  let pulling = null, lastPull = { at: 0, ok: false, msg: '还没拉过' };
  async function accounts(T) {
    /* 授权时返回的账户号不一定都是本地推账户：挨个试一下账户报表，能查的才算；顺带用 oauth2/advertiser/get 拿名字 */
    const D = rdD(); const ids = (T.advertiser_ids || []).map(String).filter(id => !(id.length >= 17 && /000$/.test(id))); /* 以前存坏了精度的号去掉，靠下面 oauth2/advertiser/get 拿准的 */
    try { const a = apps()[String(T.app_id)]; if (a) { const d = await get('oauth2/advertiser/get/', { access_token: T.access_token, app_id: T.app_id, secret: a.secret }, T.access_token); for (const x of arrOf(d)) { const id = String(x.advertiser_id || x.account_id || ''); if (id) { if (!ids.includes(id)) ids.push(id); if (x.advertiser_name || x.account_name) D.accts[id] = Object.assign(D.accts[id] || {}, { name: x.advertiser_name || x.account_name, role: x.account_role || '' }); } } } } catch (e) { log('[巨量取数] 读账户名没成：' + e.message); }
    /* 授权给的是公司级账号（管家、星图、抖音来客总账户），本身查不了本地推报表。真正的本地推投放账户挂在来客账户下面：
     * v3.0/local/life/advertiser/list/（life_account_id=来客账户号，权限「查询本地推账户」）列出来（12-08 线上试通，列出 6 个，报表都能查） */
    for (const life of ids.filter(id => /LIFE/.test((D.accts[id] || {}).role || ''))) {
      try { for (let page = 1; page <= 5; page++) { const d = await get('v3.0/local/life/advertiser/list/', { life_account_id: life, page, page_size: 50 }, T.access_token); const L = arrOf(d);
          for (const x of L) { const id = String(x.local_account_id || x.advertiser_id || ''); if (!id) continue; if (!ids.includes(id)) ids.push(id); D.accts[id] = Object.assign(D.accts[id] || {}, { life, main: x.account_main_copy_tag === 'MAIN_ACCOUNT' }); }
          const pi = d.page_info || {}; if (!L.length || !pi.total_page || page >= pi.total_page) break; } }
      catch (e) { log(`[巨量取数] 用来客账户 ${life} 列本地推账户没成：` + e.message); }
    }
    /* 投放账户的名字：2/advertiser/public_info/（不用另外的权限） */
    const noName = ids.filter(id => !(D.accts[id] || {}).name);
    if (noName.length) { try { const d = await get('2/advertiser/public_info/', { advertiser_ids: noName }, T.access_token); for (const x of arrOf(d)) { const id = String(x.id || ''); if (id && x.name) D.accts[id] = Object.assign(D.accts[id] || {}, { name: x.name }); } } catch (e) { log('[巨量取数] 读投放账户名没成：' + e.message); } }
    const ok = [];
    const CO = /^(CUSTOMER_ADMIN|CUSTOMER_OPERATOR|PLATFORM_ROLE_STAR|PLATFORM_ROLE_LIFE)$/; /* 公司级账号，不是投放账户，不用试 */
    for (const id of ids) {
      if (CO.test((D.accts[id] || {}).role || '')) { D.accts[id] = Object.assign(D.accts[id] || {}, { local: false, why: '公司级账号，不是投放账户' }); continue; }
      if ((D.accts[id] || {}).local === false && Date.now() - ((D.accts[id] || {}).chk || 0) < 6 * 3600e3) continue; /* 刚试过查不了的（比如代理商开的那个户没授权给我们），6 小时后再试，免得每小时记一行 */
      try { await report('account', T.access_token, id, 'TIME_GRANULARITY_DAILY', bj(-1), bj(-1)); D.accts[id] = Object.assign(D.accts[id] || {}, { local: true, chk: Date.now() }); ok.push(id); }
      catch (e) { D.accts[id] = Object.assign(D.accts[id] || {}, { local: false, chk: Date.now(), why: e.message.slice(0, 120) }); log(`[巨量取数] 账户 ${id}${D.accts[id].name ? '（' + D.accts[id].name + '）' : ''} 查不了本地推报表：` + e.message.replace(/v3\.0\/local\/report\/account\/get\/ /, '')); }
    }
    wrD(D); return Object.keys(D.accts).filter(id => D.accts[id].local);
  }
  /* ===== 巨量营销账户取数（12-08 晚：林总说「加上」，应用多勾了 获取投放账户数据、自定义报表、获取巨量引擎工作台下投放账户列表 三项只读权限，并重新授权）=====
   * 巨量工作台下面的投放账户（不是本地推）：
   *   列账户 GET 2/customer_center/advertiser/list/（cc_account_id=工作台账号，account_source=AD）→ data.list[{advertiser_id, advertiser_name, advertiser_type}]
   *   报表   GET v3.0/report/custom/get/（advertiser_id、dimensions、metrics、filters、start_time、end_time、order_by、data_topic=BASIC_DATA，一次最多 30 天）
   *          → data.rows[{dimensions:{stat_time_day…}, metrics:{stat_cost…（都是字符串）}}]，没投放的日子不返回行
   * 12-08 晚线上试过：工作台下只列出一个「YES也是大排档」1854460703331337，advertiser_type 是 DOU+（抖+ 账户），报表接口能调通，但过去一年一行数据都没有
   * （在抖音 App 里投的抖+ 不走这份报表，要另建「仅Dou+」应用、用抖音号授权后调 v3.0/douplus/order/report/ 才有，这个没做，查到的文档记在文件最上面）。
   * 老的 2/report/advertiser/get/ 不在我们应用的白名单里（40118），不用它。
   * 只读报表，不动计划和预算。存 data/oe/data.json 的 ad：accts（名字、能不能查、历史补没补完）、days[日期][账户]、proj[日期][账户][项目]。
   * 每小时跟本地推一起拉近 4 天；第一次往前补一年（30 天一段，哪段没成下个小时接着补）。 */
  const AD_NO = /grant|permission|权限|allow list|exist/i; /* 这类是账户本身查不了（没给权限、账户不存在、接口不在白名单） */
  const adWhy = m => /grant|permission|权限/i.test(m) ? '这个账户还没把看报表的权限给到我们的应用（重新打开授权链接点一次确认就行）' : m;
  async function adReport(tk, id, dims, sd, ed) {
    const out = [];
    for (let page = 1; page <= 40; page++) {
      const d = await get('v3.0/report/custom/get/', { advertiser_id: id, dimensions: dims, metrics: M_BASE, filters: [], start_time: sd, end_time: ed, order_by: [], data_topic: 'BASIC_DATA', page, page_size: 100 }, tk); /* 这个接口一页最多 100 行（12-08 晚线上第一遍用 200，平台报 40000 page_size: number must be most 100） */
      const L = Array.isArray(d.rows) ? d.rows : []; out.push(...L); const pi = d.page_info || {}; if (!L.length || !pi.total_page || page >= pi.total_page) break;
      await new Promise(r => setTimeout(r, 400));
    }
    return out;
  }
  const adPick = r => pick(r.metrics || {});
  const addDay = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
  async function pullAd(T, D) {
    const A = D.ad, ids = Object.keys(A.accts), tk = T.access_token; /* 以前列到过的账户接着拉，这次新列到的加进来 */
    for (const [cc, a] of Object.entries(D.accts)) { if (!/^CUSTOMER_(ADMIN|OPERATOR)$/.test(a.role || '')) continue; /* 工作台账号 */
      try { for (let page = 1; page <= 5; page++) { const d = await get('2/customer_center/advertiser/list/', { cc_account_id: cc, account_source: 'AD', page, page_size: 100 }, tk); const L = arrOf(d);
          for (const x of L) { const id = String(x.advertiser_id || x.account_id || ''); if (!id) continue; if (!ids.includes(id)) ids.push(id); const nm = x.advertiser_name || x.account_name; A.accts[id] = Object.assign(A.accts[id] || {}, nm ? { name: nm } : {}, { type: String(x.advertiser_type || x.account_type || '') }); }
          const pi = d.page_info || {}; if (!L.length || !pi.total_page || page >= pi.total_page) break; } }
      catch (e) { log(`[巨量取数] 列工作台 ${cc} 下面的巨量营销账户没成：` + e.message); }
    }
    const noName = ids.filter(id => !(A.accts[id] || {}).name);
    if (noName.length) { try { for (const x of arrOf(await get('2/advertiser/public_info/', { advertiser_ids: noName }, tk))) { const id = String(x.id || ''); if (id && x.name) A.accts[id] = Object.assign(A.accts[id] || {}, { name: x.name }); } } catch (e) { } }
    const today = bj(); let okN = 0;
    for (const id of ids) {
      const a = A.accts[id] = A.accts[id] || {};
      if (a.ok === false && AD_NO.test(a.why || '') && Date.now() - (a.chk || 0) < 6 * 3600e3) continue; /* 账户本身查不了的 6 小时后再试，免得每小时记一行；别的错（参数、频控、网络）下个小时照常再试 */
      const spans = [[bj(-3), today]]; if (!a.back) for (let k = 0; k < 13; k++) spans.push([bj(-30 * (k + 1) - 3), bj(-30 * k - 4)]); /* 往前补一年：一次最多查 30 天 */
      let allOk = true;
      for (const [s, e] of spans) {
        try {
          const rows = await adReport(tk, id, ['stat_time_day'], s, e); const got = {};
          for (const r of rows) { const d = String((r.dimensions || {}).stat_time_day || '').slice(0, 10); if (d) got[d] = adPick(r); }
          for (let d = s; d <= e; d = addDay(d, 1)) (A.days[d] = A.days[d] || {})[id] = got[d] || { cost: 0, show: 0, click: 0, conv: 0, clue: 0 }; /* 没投的日子接口不返回，补成 0 */
          Object.assign(a, { ok: true, chk: Date.now(), why: '' });
          if (Object.values(got).some(x => x.cost > 0 || x.show > 0)) { /* 这段有投放才去拉项目明细 */
            try { const byDay = {};
              for (const r of await adReport(tk, id, ['stat_time_day', 'cdp_project_id', 'cdp_project_name'], s, e)) { const m = r.dimensions || {}; const d = String(m.stat_time_day || '').slice(0, 10); if (!d) continue; (byDay[d] = byDay[d] || []).push(Object.assign({ id: String(m.cdp_project_id || ''), name: m.cdp_project_name || '' }, adPick(r))); }
              for (const [d, L] of Object.entries(byDay)) (A.proj[d] = A.proj[d] || {})[id] = L.filter(x => x.cost || x.show); }
            catch (e3) { allOk = false; log('[巨量取数] 巨量营销账户 ' + s + '~' + e + ' 的项目明细没拉成（' + id + '）：' + e3.message.slice(0, 100)); }
          }
        } catch (e2) { allOk = false;
          if (s === spans[0][0]) { if (!a.ok || AD_NO.test(e2.message)) Object.assign(a, { ok: false, chk: Date.now(), why: e2.message.slice(0, 120) }); /* 以前能查、这次只是频控/网络这类临时错误的，不标成查不了，下个小时照常再拉 */
            log(`[巨量取数] 巨量营销账户 ${id}${a.name ? '（' + a.name + '）' : ''} 查不了报表：` + e2.message.slice(0, 120)); break; }
          log('[巨量取数] 巨量营销账户补 ' + s + '~' + e + ' 的历史没成（' + id + '）：' + e2.message.slice(0, 100)); }
        await new Promise(r => setTimeout(r, 400));
      }
      if (a.ok) { okN++; if (allOk && !a.back) { a.back = Date.now(); log(`[巨量取数] 巨量营销账户 ${a.name || id} 过去一年的历史已补齐`); } }
    }
    return okN ? `巨量营销 ${okN} 个账户` : '';
  }
  async function pull(force) {
    if (pulling) return pulling;
    pulling = (async () => {
      const T = localTok(); if (!T) { lastPull = { at: Date.now(), ok: false, msg: '没有可用的令牌（没授权或过期）' }; return lastPull; }
      try {
        const ids = await accounts(T); if (!ids.length) throw new Error('授权的账户里没有能查本地推报表的（' + Object.entries(rdD().accts).map(([k, v]) => k + ' ' + (v.why || '')).join('；').slice(0, 160) + '）');
        const D = rdD(); const first = !Object.keys(D.days).length; const today = bj();
        let n = 0;
        const putProj = (id, pl) => { const byDay = {}; for (const r of pl) { const d = dayOf(r); if (!d) continue; (byDay[d] = byDay[d] || []).push(Object.assign({ id: String(r.project_id || r.cdp_project_id || ''), name: r.project_name || r.cdp_project_name || '' }, pick(r))); } for (const [d, L] of Object.entries(byDay)) (D.proj[d] = D.proj[d] || {})[id] = L.filter(x => x.cost || x.show); };
        for (const id of ids) {
          const dl = await report('account', T.access_token, id, 'TIME_GRANULARITY_DAILY', bj(first ? -89 : -3), today);
          for (const r of dl) { const d = dayOf(r); if (!d) continue; (D.days[d] = D.days[d] || {})[id] = pick(r); n++; }
          const hl = await report('account', T.access_token, id, 'TIME_GRANULARITY_HOURLY', today, today);
          const H = []; for (const r of hl) { const h = hourOf(r); if (h >= 0) H[h] = pick(r); } (D.hours[today] = D.hours[today] || {})[id] = H;
          putProj(id, await report('project', T.access_token, id, 'TIME_GRANULARITY_DAILY', bj(first ? -29 : -3), today));
        }
        /* 一次性往前补到一年（12-08：这 6 个户 2026-07-18 之后没再花钱，只看近 90 天全是 0）。按 90 天一段拉，哪段没成（比如碰到接口总频控 40100）下个小时整轮再补，全成了记 D.back365 */
        if (!D.back365) { let okAll = true;
          for (const id of ids) for (const [s, e] of [[bj(-364), bj(-271)], [bj(-270), bj(-181)], [bj(-180), bj(-90)]]) {
            try { for (const r of await report('account', T.access_token, id, 'TIME_GRANULARITY_DAILY', s, e)) { const d = dayOf(r); if (!d) continue; (D.days[d] = D.days[d] || {})[id] = pick(r); n++; }
              putProj(id, await report('project', T.access_token, id, 'TIME_GRANULARITY_DAILY', s, e)); }
            catch (e2) { okAll = false; log('[巨量取数] 补 ' + s + '~' + e + ' 的历史没成（' + id + '）：' + e2.message.slice(0, 100)); }
            await new Promise(r => setTimeout(r, 500));
          }
          if (okAll) { D.back365 = Date.now(); log('[巨量取数] 过去一年的历史已补齐'); }
        }
        let adMsg = ''; try { adMsg = await pullAd(T, D); } catch (e) { log('[巨量取数] 巨量营销账户没拉成：' + e.message.slice(0, 120)); } /* 巨量营销账户（只读），没成不影响本地推 */
        const cut = bj(-400), hcut = bj(-14); for (const k of Object.keys(D.days)) if (k < cut) delete D.days[k]; for (const k of Object.keys(D.hours)) if (k < hcut) delete D.hours[k]; for (const k of Object.keys(D.proj)) if (k < cut) delete D.proj[k];
        for (const o of [D.ad.days, D.ad.proj]) for (const k of Object.keys(o)) if (k < cut) delete o[k];
        D.at = Date.now(); D.app = String(T.app_id); /* 记下本地推用的是哪个应用，见 localApp */ wrD(D);
        lastPull = { at: Date.now(), ok: true, msg: `${ids.length} 个账户，${n} 天数据` + (adMsg ? '，' + adMsg : '') + (metrics === M_BASE ? '（团购线索数这个指标不给，已去掉）' : '') };
        if (first || force) log('[巨量取数] ' + lastPull.msg);
      } catch (e) { lastPull = { at: Date.now(), ok: false, msg: e.message.slice(0, 200) }; log('[巨量取数] 没成：' + lastPull.msg); }
      return lastPull;
    })().finally(() => { pulling = null; });
    return pulling;
  }
  /* 给驾驶舱：本期 from–to 和对比期 pf–pt 的合计、每个账户、每天、项目排行、今天每小时；ad = 巨量营销账户的同一套（没有每小时） */
  function summary(from, to, pf, pt) {
    const D = rdD(); if (!D.at) return { ok: false, msg: lastPull.msg, at: 0 };
    const z = () => ({ cost: 0, show: 0, click: 0, conv: 0, clue: 0 }); const add = (a, r) => { for (const k of ['cost', 'show', 'click', 'conv', 'clue']) a[k] += r[k] || 0; return a; };
    const agg = (DAYS, PROJ, ACC) => { /* 本地推、巨量营销共用的合计算法 */
      const C = z(), P = z(), A = {}, AP = {}, daily = [];
      for (const [d, o] of Object.entries(DAYS)) { const inC = d >= from && d <= to, inP = d >= pf && d <= pt; if (!inC && !inP) continue; for (const [id, r] of Object.entries(o)) { if (inC) { add(C, r); add(A[id] = A[id] || z(), r); } if (inP) { add(P, r); add(AP[id] = AP[id] || z(), r); } } }
      for (let d = from; d <= to; d = new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10)) daily.push(Object.assign({ d }, Object.values(DAYS[d] || {}).reduce(add, z())));
      const PJ = {}; for (const [d, o] of Object.entries(PROJ)) { if (d < from || d > to) continue; for (const L of Object.values(o)) for (const x of L) { const k = x.id || x.name; PJ[k] = PJ[k] || Object.assign({ name: x.name || x.id }, z()); add(PJ[k], x); } }
      let last = '', lastCost = '', first = ''; const MON = {}, lo = bj(-365).slice(0, 7); /* months = 过去一年每个月合计（和选的时间段无关）：本期没花费时驾驶舱直接摆出来，不用自己选日期；first = 存着的最早一天（那个月不满一个月，页面上要写明从哪天起） */
      for (const [d, o] of Object.entries(DAYS)) { if (!first || d < first) first = d; const m = d.slice(0, 7); if (m >= lo) { const a = MON[m] = MON[m] || Object.assign({ m }, z()); for (const r of Object.values(o)) add(a, r); }
        if (d > last) last = d; if (d > lastCost && Object.values(o).some(r => r.cost > 0)) lastCost = d; }
      return { last, lastCost, first, months: Object.values(MON).filter(x => x.cost > 0).sort((a, b) => a.m < b.m ? -1 : 1).map(x => Object.assign(x, { cost: Math.round(x.cost * 100) / 100 })), C, P, accts: Object.keys(Object.assign({}, A, AP)).map(id => ({ id, name: (ACC[id] || {}).name || id, c: A[id] || z(), p: AP[id] || null })).sort((a, b) => b.c.cost - a.c.cost),
        daily, proj: Object.values(PJ).filter(x => x.cost > 0).sort((a, b) => b.cost - a.cost).slice(0, 15) };
    };
    const today = bj(); const H = []; for (const L of Object.values(D.hours[today] || {})) (L || []).forEach((r, h) => { if (r) H[h] = add(H[h] || z(), r); });
    /* 巨量营销账户：有能查的就给同一套合计；一个都查不了就给原因；还没列出过账户就不给（驾驶舱不显示这一块） */
    const AA = Object.entries(D.ad.accts), okA = AA.filter(([, a]) => a.ok);
    const ad = !AA.length ? null : okA.length ? Object.assign({ ok: true, names: okA.map(([id, a]) => a.name || id), back: okA.every(([, a]) => !!a.back), dou: okA.every(([, a]) => /DOU/i.test(a.type || '')) }, agg(D.ad.days, D.ad.proj, D.ad.accts)) : { ok: false, msg: adWhy(((AA.find(([, a]) => a.why) || [0, {}])[1].why) || '') };
    return Object.assign({ ok: true, at: D.at }, agg(D.days, D.proj, D.accts), { hours: Array.from({ length: 24 }, (_, h) => H[h] || null), today, pull: lastPull, ad });
  }
  setInterval(() => { const h = new Date(Date.now() + 8 * 3600e3).getUTCHours(); if (h >= 7 && localTok()) pull().catch(() => { }); }, 3600e3);
  setTimeout(() => { if (localTok()) pull().catch(() => { }); }, 150e3);

  setInterval(() => refreshAll().catch(e => log('[巨量授权] 续期出错：' + e.message)), 3600e3);
  setTimeout(() => refreshAll().catch(() => { }), 90e3);
  /* 盯盘页用（12-19）：某一天每个本地推账户的每小时数（只读文件，存着最近 14 天；拉取是每小时一次） */
  function hoursOf(d) { const D = rdD(); return { at: D.at || 0, accts: Object.fromEntries(Object.entries(D.accts).map(([id, a]) => [id, (a && a.name) || id])), hours: D.hours[d] || {} }; }
  return { setSecret, onCallback, refreshAll, token, status, pull, summary, hoursOf, lastPull: () => lastPull };
}

module.exports = { createOe };
