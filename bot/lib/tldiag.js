/* 投流 Agent 的「诊断」和「素材榜」（12-19，林总：「丢一个户给你，你要能判断行不行；不行是计划、素材，还是人群年龄地区这些设置的问题」）
 * 只算、不读不写：数由 tlsrc.js 存好的各后台报表喂进来。
 * 诊断照课程的主线：花出去 → 被看到 → 被点 / 看完 → 去搜店 → 钱花给了对的人 → 进门店页 → 下单 → 来吃，从上往下查，第一个断的层就是主因。
 * 规矩（照课程和 SOP 第 12、14、15、16 节）：
 *   没有通用的「低于多少就停」的线，判断只用三种比法：和自己可比的一段比、和同账户同批比、和同行比；课堂上的数字只标「课堂参考」。
 *   系统自己定的少数几个门槛（下面 TH）都写明「系统暂定」，林总可以改；样本不够的不下结论。
 *   每一层都给：看到的事实、为什么这么判断、先改什么。 */
const TH = { localMin: 0.8 /* 系统暂定：钱花在本省的不到八成就提示看一眼（课程没给线） */, lowCtr: 0.7 /* 系统暂定：点击率不到同账户平均的七成算偏低 */, minClick: 20, minFee: 20, minPlay: 1000 /* 系统暂定：样本不够不下结论 */ };
const num = v => { if (v == null || v === '' || v === '-') return null; if (typeof v === 'number') return v; const m = String(v).replace(/,/g, '').match(/-?[\d.]+/); if (!m) return null; return /%/.test(String(v)) ? +m[0] / 100 : +m[0]; };
const mid = v => { const m = String(v || '').match(/([\d.]+)%\s*-\s*([\d.]+)%/); if (m) return (+m[1] + +m[2]) / 200; return num(v); };
const r2 = x => x == null || !isFinite(x) ? null : Math.round(x * 100) / 100;
const pct = x => x == null || !isFinite(x) ? '—' : (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%';
const sum = (L, k) => L.reduce((t, x) => t + (num(x[k]) || 0), 0);
const L8 = ['数据是新的吗', '钱花出去了吗', '位置站住了吗（小红书搜索）', '有人点、有人看完吗', '看了的人去搜店了吗', '钱花给对的人了吗（地域、年龄）', '进了门店页买不买', '买了来不来吃'];
const KIND = ['数据', '计划', '计划', '素材', '素材', '设置', '门店', '门店 + 人群'];
const layer = (i, state, fact, why, fix) => ({ n: i + 1, name: L8[i], kind: KIND[i], state, fact, why: why || '', fix: fix || '' });
const ageOf = s => { s = String(s); const m = s.match(/\d+/); if (!m) return s; const a = +m[0]; return a < 24 ? '18–23' : a < 31 ? '24–30' : a < 41 ? '31–40' : a < 50 ? '41–49' : '50+'; };

function share(rows, nameK, valK) { const tot = sum(rows, valK); if (!tot) return []; const by = {}; for (const r of rows) { const n = r[nameK]; if (!n) continue; by[n] = (by[n] || 0) + (num(r[valK]) || 0); } return Object.entries(by).map(([n, v]) => ({ n, v: r2(v), p: v / tot })).sort((a, b) => b.v - a.v); }
const ageAt = (d, ms) => ms ? Math.floor((d - ms) / 864e5) : null;

/* ---------- 小红书聚光 ---------- */
function xhs(J, xk, now) {
  const P = { key: 'xhs', name: '小红书聚光', layers: [] };
  if (!J) { P.layers.push(layer(0, 'none', '插件还没读过聚光的报表', '', '插件更新到 2.35.0、聚光保持登录，每天 10:40 后自动读')); return P; }
  P.at = J.at; P.range = [J.from, J.to]; const D = J.data || {};
  const age = ageAt(now, J.at); P.layers.push(layer(0, age > 2 ? 'bad' : 'ok', `报表读于 ${new Date(J.at + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ')}，范围 ${J.from}～${J.to}`, age > 2 ? `已经 ${age} 天没读到新的` : ''));
  const camp = D.camp || [], byC = {};
  for (const r of camp) { const k = r.campaignName || r.campaignId; const c = byC[k] = byC[k] || { name: k, id: r.campaignId, fee: 0, imp: 0, click: 0, inter: 0, days: {}, }; c.fee += num(r.fee) || 0; c.imp += num(r.impression) || 0; c.click += num(r.click) || 0; c.inter += num(r.interaction) || 0; c.days[r.time] = (c.days[r.time] || 0) + (num(r.fee) || 0); }
  const C = Object.values(byC).map(c => Object.assign(c, { ctr: c.imp ? c.click / c.imp : null, acp: c.click ? c.fee / c.click : null, cpi: c.inter ? c.fee / c.inter : null, nd: Object.values(c.days).filter(v => v > 0).length })).filter(c => c.fee > 0 || c.imp > 0).sort((a, b) => b.fee - a.fee);
  P.camps = C.map(c => ({ name: c.name, fee: r2(c.fee), imp: c.imp, click: c.click, ctr: c.ctr, acp: r2(c.acp), cpi: r2(c.cpi), nd: c.nd }));
  const fee = C.reduce((t, c) => t + c.fee, 0), imp = C.reduce((t, c) => t + c.imp, 0), clk = C.reduce((t, c) => t + c.click, 0);
  P.total = { fee: r2(fee), imp, click: clk, ctr: imp ? clk / imp : null, acp: clk ? r2(fee / clk) : null };
  if (!fee) { P.layers.push(layer(1, 'none', `${J.from}～${J.to} 这个户没花钱`, '没在投，下面几层都不判断')); return P; }
  const nDays = Math.round((Date.parse(J.to) - Date.parse(J.from)) / 864e5) + 1, stopped = C.filter(c => c.nd > 0 && c.nd < nDays && !c.days[J.to]);
  P.layers.push(layer(1, stopped.length ? 'look' : 'ok', `${nDays} 天花了 ${r2(fee)} 元，${C.length} 个计划在花`, stopped.length ? `${stopped.map(c => c.name).slice(0, 3).join('、')} 最后一天没花钱（前面花过）` : '', stopped.length ? '先看是不是预算花完、被暂停或审核没过（课程：先排除数据和投放中断，再看别的）' : ''));
  const kw = D.kw || [], byK = {};
  for (const r of kw) { const k = r.keyword; if (!k) continue; const o = byK[k] = byK[k] || { kw: k, plan: r.campaignName, fee: 0, click: 0, imp: 0, last: null }; o.fee += num(r.fee) || 0; o.click += num(r.click) || 0; o.imp += num(r.impression) || 0; if (!o.last || r.time >= o.last.time) o.last = r; }
  const K = Object.values(byK).map(o => ({ kw: o.kw, plan: o.plan, fee: r2(o.fee), click: o.click, ctr: o.imp ? o.click / o.imp : null, acp: o.click ? r2(o.fee / o.click) : null, day: o.last && o.last.time, loc: num(o.last && o.last.wordAvgLocation), r1: mid(o.last && o.last.wordImpressionRateFirst), r3: mid(o.last && o.last.wordImpressionRateThird), rk3: num(o.last && o.last.wordImpressionRankThird), c3: mid(o.last && o.last.wordClickRateThird) })).sort((a, b) => b.fee - a.fee);
  P.kws = K.slice(0, 40);
  if (!K.length) P.layers.push(layer(2, 'none', '这段时间没有搜索计划（定向报表里没有词）', '只投信息流的话这一层不看'));
  else { const zero = K.filter(k => !k.fee), weak = K.filter(k => k.fee && k.r3 != null && k.r3 < 0.5); P.layers.push(layer(2, zero.length || weak.length ? 'look' : 'ok', `${K.length} 个词：${K.filter(k => k.fee).length} 个花了钱` + (K[0] && K[0].r3 != null ? `；花得最多的「${K[0].kw}」前三位展现占有率约 ${pct(K[0].r3)}` : ''), [zero.length ? `${zero.length} 个词一分没花（${zero.slice(0, 3).map(k => k.kw).join('、')}）` : '', weak.length ? `${weak.length} 个词前三位占有率不到一半` : ''].filter(Boolean).join('；'), zero.length || weak.length ? '课程：词没花钱先查笔记和词相不相关，相关才提价；占有率低先看当天预算是不是花完了，花完了挪预算，没花完再查时段、词包' : '')); }
  const avg = P.total.ctr, low = C.filter(c => c.click >= TH.minClick && c.ctr != null && avg && c.ctr < avg * TH.lowCtr);
  P.layers.push(layer(3, low.length ? 'bad' : 'ok', `平均点击率 ${pct(avg)}，平均点击 ${P.total.acp} 元`, low.length ? `${low.map(c => `${c.name}（${pct(c.ctr)}）`).slice(0, 3).join('、')} 点击率不到账户平均的七成（系统暂定）` : '', low.length ? '素材问题：换封面、标题，同一条 SOC 素材测 2–3 次还占不住位就换' : ''));
  if (xk) { const s = (a, b) => { let t = 0, n = 0; for (let d = a; d <= b; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) { const o = xk.day(d); if (o && o.words) { t += Object.values(o.words).reduce((x, y) => x + (+y || 0), 0); n++; } } return n ? t / n : null; }; const pf = new Date(Date.parse(J.from) - nDays * 864e5).toISOString().slice(0, 10), pt = new Date(Date.parse(J.from) - 864e5).toISOString().slice(0, 10); const cur = s(J.from, J.to), prev = s(pf, pt); const ch = cur != null && prev ? cur / prev - 1 : null; P.layers.push(layer(4, ch == null ? 'none' : ch <= 0 ? 'look' : 'ok', ch == null ? '品牌词搜索量这两段没有数' : `品牌词每天搜索 ${Math.round(cur)} 次，前一段 ${Math.round(prev)} 次（${ch >= 0 ? '+' : ''}${pct(ch)}）`, ch != null && ch <= 0 ? '花了钱、品牌搜索没跟着涨' : '', ch != null && ch <= 0 ? '课程：阅读好、品牌搜没涨是内容问题，补「为什么要来这家」（店名、招牌菜、价格、位置），看投放「小红书聚光」里的搜阅比' : '')); } else P.layers.push(layer(4, 'none', '品牌词搜索量没接上'));
  const au = D.aud || {}, prov = ((au.frequent_province || {}).tableResult || []).map(x => ({ n: x.name, v: num(x.value), p: num(x.ratio) })), ages = ((au.age || {}).tableResult || []).map(x => ({ n: x.name, v: num(x.value), p: num(x.ratio) })), gd = ((au.gender || {}).tableResult || []).map(x => ({ n: x.name, p: num(x.ratio) }));
  P.aud = { prov: prov.slice(0, 8), age: ages, gender: gd, city: (((au.frequent_city || {}).tableResult) || []).slice(0, 8).map(x => ({ n: x.name, p: num(x.ratio) })) };
  const gdp = (prov.find(x => /广东/.test(x.n)) || {}).p;
  P.layers.push(layer(5, gdp == null ? 'none' : gdp < TH.localMin ? 'bad' : 'ok', gdp == null ? '受众分析没读到' : `广东 ${pct(gdp)}，其余：${prov.filter(x => !/广东/.test(x.n)).slice(0, 4).map(x => `${x.n} ${pct(x.p)}`).join('、')}`, gdp != null && gdp < TH.localMin ? `有 ${pct(1 - gdp)} 的钱花在广东以外（系统暂定：本省不到八成就提示）` : '', gdp != null && gdp < TH.localMin ? '设置问题：计划的地域没卡住。课程：本地生意先圈本地，游客词单独拆计划、单独看；改完用 3–5 天受众分析复查' : ''));
  P.layers.push(layer(6, 'none', '小红书没有门店页的数', '看准备包第 4 步：美团、抖音门店页漏斗'));
  P.layers.push(layer(7, 'none', '小红书不卖券', '看团购 Agent 的核销'));
  return P;
}

/* ---------- 抖音：本地推（按户、按项目）+ 生意经（投放分析、搜索、门店页） ---------- */
const pad = (P, k, why) => { while (P.layers.length < k) P.layers.push(layer(P.layers.length, 'none', why)); return P; };
function dy(Lp, S, now, lampSkip) {
  const P = { key: 'dy', name: '抖音本地推', layers: [] };
  if (!Lp) { P.layers.push(layer(0, 'none', lampSkip || '插件还没读过本地推的报表', '', lampSkip ? '要看以前的投放：在下面选个月份，让插件去拉' : '插件更新到 2.35.0、本地推保持登录')); return sjyPart(pad(P, 4, '本地推没有数'), S); }
  P.at = Lp.at; P.range = [Lp.from, Lp.to]; P.hist = !!(Lp.from && Lp.at && Date.parse(Lp.to) < now - 5 * 864e5);
  const age = ageAt(now, Lp.at); P.layers.push(layer(0, age > 2 && !P.hist ? 'bad' : 'ok', `报表读于 ${new Date(Lp.at + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ')}，范围 ${Lp.from}～${Lp.to}` + (P.hist ? '（以前的数）' : '')));
  const proj = [], aud = { age: [], gender: [], province_name: [], city_name: [] };
  for (const [adv, o] of Object.entries(Lp.data || {})) { for (const r of o.proj || []) proj.push(Object.assign({ adv }, r)); for (const k of Object.keys(aud)) aud[k].push(...((o.aud || {})[k] || [])); }
  const by = {}; for (const r of proj) { const k = r.cdp_promotion_name || r.cdp_promotion_id; const o = by[k] = by[k] || { name: k, goal: r.cdp_marketing_goal, days: {}, f: {} }; for (const m of ['stat_cost', 'show_cnt', 'click_cnt', 'total_play', 'play_duration_3s', 'play_over_rate', 'oto_pay_order_count', 'oto_pay_order_amount', 'poi_homepage_view_count', 'convert_cnt', 'ad_poi_verification_uv_cnt', 'dy_like']) { const v = num(r[m]); if (m === 'play_over_rate') { o.f.over = (o.f.over || 0) + (v || 0) * (num(r.total_play) || 0); } else o.f[m] = (o.f[m] || 0) + (v || 0); } o.days[r.stat_time_day] = (o.days[r.stat_time_day] || 0) + (num(r.stat_cost) || 0); }
  const C = Object.values(by).map(o => { const f = o.f; return { name: o.name, goal: o.goal, cost: r2(f.stat_cost), show: f.show_cnt, click: f.click_cnt, ctr: f.show_cnt ? f.click_cnt / f.show_cnt : null, cpm: f.show_cnt ? r2(f.stat_cost / f.show_cnt * 1000) : null, play: f.total_play, p3: f.total_play ? f.play_duration_3s / f.total_play : null, over: f.total_play ? f.over / f.total_play : null, conv: f.convert_cnt, cpc: f.convert_cnt ? r2(f.stat_cost / f.convert_cnt) : null, orders: f.oto_pay_order_count, gmv: r2(f.oto_pay_order_amount), roi: f.stat_cost ? r2(f.oto_pay_order_amount / f.stat_cost) : null, poi: f.poi_homepage_view_count, verify: f.ad_poi_verification_uv_cnt, nd: Object.values(o.days).filter(v => v > 0).length }; }).filter(c => c.cost > 0 || c.show > 0).sort((a, b) => b.cost - a.cost);
  P.camps = C.slice(0, 30);
  const T = k => C.reduce((t, c) => t + (c[k] || 0), 0), cost = T('cost'), show = T('show'), click = T('click'), play = T('play');
  P.total = { cost: r2(cost), show, click, ctr: show ? click / show : null, cpm: show ? r2(cost / show * 1000) : null, play, orders: T('orders'), gmv: r2(T('gmv')), roi: cost ? r2(T('gmv') / cost) : null, poi: T('poi') };
  if (!cost) { P.layers.push(layer(1, 'none', `${Lp.from}～${Lp.to} 没花钱`, '没在投，下面不判断')); return sjyPart(pad(P, 4, '没在投'), S); }
  P.layers.push(layer(1, 'ok', `花了 ${r2(cost)} 元，${C.length} 个项目，千次展示 ${P.total.cpm} 元`));
  P.layers.push(layer(2, 'none', '抖音不比位次', '课程里抖音看的是曝光有没有掉（盯盘页 R06）'));
  const wp = C.filter(c => c.play >= TH.minPlay && c.p3 != null), avg3 = play ? T('play') && C.reduce((t, c) => t + (c.p3 || 0) * (c.play || 0), 0) / play : null, low = wp.filter(c => avg3 && c.p3 < avg3 * TH.lowCtr);
  const ov = play ? C.reduce((t, c) => t + (c.over || 0) * (c.play || 0), 0) / play : null;
  P.layers.push(layer(3, low.length ? 'bad' : wp.length ? 'ok' : 'none', `播放 ${play}，3 秒留住 ${pct(avg3)}，完播 ${pct(ov)}，点击率 ${pct(P.total.ctr)}`, low.length ? `${low.slice(0, 3).map(c => `${c.name}（3 秒 ${pct(c.p3)}）`).join('、')} 开头留不住人，不到平均的七成（系统暂定）` : wp.length ? '' : '播放太少，先不判断', low.length ? '素材问题：换开头 3 秒；同批素材里差的停掉，好的留在原计划（课程 12.2）' : ''));
  sjyPart(P, S, aud);
  return P;
}
function sjyPart(P, S, aud) {
  const D = (S && S.data) || {}; P.sjyAt = S ? S.at : 0;
  const blk = (k, re) => { const o = D[k] || {}; const e = Object.entries(o).find(([n]) => re.test(n)); return e ? e[1] : null; };
  const srch = blk('search', /hotCodeList$/), hot = srch ? srch.data : [];
  if (hot.length) { const zc = hot.filter(x => num(x.reco_search_show_uv_ratio) != null); const top = zc.slice().sort((a, b) => (num(b.search_show_uv) || 0) - (num(a.search_show_uv) || 0)).slice(0, 5); P.search = hot.slice(0, 30).map(x => ({ q: x.query, uv: num(x.search_show_uv), zc: num(x.reco_search_show_uv_ratio), me: num(x.search_show_uv_ratio), pay: num(x.search_pay_uv), cvr: num(x.search_convert_rate) })); if (P.layers.length >= 4 && !P.layers[4]) P.layers.push(layer(4, 'ok', `生意经搜索词：搜得最多的 ${top.map(x => `「${x.query}」种草搜占 ${pct(num(x.reco_search_show_uv_ratio))}`).slice(0, 3).join('、')}`, '种草搜 = 看了内容再去搜的，越高说明内容带得动搜索')); }
  if (P.layers.length === 4) P.layers.push(layer(4, 'none', '生意经搜索分析还没读到'));
  const ageB = blk('ad', /TargetSexAgeDistribute$/), cityB = blk('ad', /CityDistribution$/), provB = blk('ad', /ProvinceDistribution$/);
  const prov = aud && aud.province_name && aud.province_name.length ? share(aud.province_name, 'province_name', 'stat_cost') : provB ? provB.data.map(x => ({ n: x.province_resident || x.province, v: num(x.sub_ad_cost), p: num(x.sub_ad_cost_rate) })) : [];
  const ages = aud && aud.age && aud.age.length ? share(aud.age.map(x => Object.assign({}, x, { age: ageOf(x.age) })), 'age', 'stat_cost') : ageB ? ageB.data.map(x => ({ n: x.age_range, v: (num(x.man_ad_cost_1d) || 0) + (num(x.woman_ad_cost_1d) || 0) })) : [];
  P.aud = { prov: prov.slice(0, 8), age: ages, city: aud && aud.city_name && aud.city_name.length ? share(aud.city_name, 'city_name', 'stat_cost').slice(0, 8) : cityB ? cityB.data.slice(0, 8).map(x => ({ n: x.city_resident, p: num(x.sub_ad_cost_rate) })) : [] };
  if (P.layers.length === 5) { const gd = (prov.find(x => /广东/.test(x.n)) || {}).p; P.layers.push(layer(5, gd == null ? 'none' : gd < TH.localMin ? 'bad' : 'ok', gd == null ? '受众还没读到' : `广东 ${pct(gd)}；年龄 ${ages.slice(0, 3).map(x => x.n + (x.p != null ? ' ' + pct(x.p) : '')).join('、')}`, gd != null && gd < TH.localMin ? `有 ${pct(1 - gd)} 的钱花在广东以外（系统暂定）` : '', gd != null && gd < TH.localMin ? '设置问题：地域、半径没卡住。课程 A3 七项：拿受众的年龄地域对生意经「新客特征」，不符先换素材，再分群试年龄、半径' : '')); }
  const poi = blk('poi', /ConversionFunnel$/); if (P.layers.length === 6) { const f = poi && poi.data[0], mk = poi ? poi.meta.map(m => m[0]) : []; if (f && mk.length >= 3) { const a = num(f[mk[0]]), b = num(f[mk[1]]), c = num(f[mk[2]]); P.funnel = { visit: a, shelf: b, pay: c }; P.layers.push(layer(6, a && b / a < 0.5 ? 'look' : 'ok', `抖音门店页（全部门店）：访问 ${a} → 点货架 ${b}（${pct(a ? b / a : null)}）→ 成交 ${c}（${pct(a ? c / a : null)}）`, a && b / a < 0.5 ? '一半以上的人进了门店页没点商品（系统暂定）：看五图和商品摆放' : '', '课程：有访问没点商品看摆放，有点击没成交看组品和价格（课堂参考：访问→成交约 5%–12%）')); } else P.layers.push(layer(6, 'none', '门店页漏斗还没读到')); }
  if (P.layers.length === 7) P.layers.push(layer(7, 'none', '核销看团购 Agent', '课程：卖了 100 张来了几张；剔掉直播再算一遍'));
  const vid = blk('ad', /SceneVideoRankTop/); P.adVideos = vid ? vid.data.slice(0, 10) : null;
  const card = blk('ad', /PayTransferCard|InvestCardInfo|BudgetCardInfo/); P.adCard = card ? card.data[0] : null;
  return P;
}

function diag(src, q) {
  const now = Date.now(); const T = src.tlsrc;
  const J = T ? T.latest('jg') : null, Lh = T ? T.hist('lamp') : null, Ll = T ? T.latest('lamp') : null, S = T ? T.latest('sjy') : null;
  const Lp = q && q.hist && Lh ? Lh : Ll || Lh;
  const skip = T && !Ll ? (((T.status().find(x => x.src === 'lamp') || {}).skip) || '') : '';
  const out = { now, th: TH, layers: L8, kinds: KIND, plats: [xhs(J, src.xhskw, now), dy(Lp, S, now, skip)] };
  for (const P of out.plats) { const i = P.layers.findIndex(l => l.state === 'bad'); P.first = i; P.verdict = i < 0 ? (P.layers.some(l => l.state === 'look') ? '没有明显断的地方，有几处要人看一眼' : P.layers.every(l => l.state === 'none' || l.n === 1) ? '这段时间没投或没数' : '各层都没断') : `第 ${i + 1} 层断了：${P.layers[i].kind}问题`; }
  out.advs = T ? T.lampAdvs().all : [];
  return out;
}

/* ---------- 素材榜：抖音视频（生意经视频分析）、小红书笔记（聚光笔记报表） ---------- */
function mats(src) {
  const T = src.tlsrc, S = T ? T.latest('sjy') : null, J = T ? T.latest('jg') : null; const out = { th: TH };
  const vb = S && S.data && S.data.video ? Object.values(S.data.video).find(b => b.data && b.data[0] && b.data[0].item_play_cnt !== undefined) : null;
  if (vb) {
    const V = vb.data.map(x => ({ id: x.item_id, title: String(x.item_title || '').slice(0, 60), who: x.nickname, type: x.item_author_type_name, at: x.item_create_ts, play: num(x.item_play_cnt) || 0, all: num(x.item_pay_gmv_all) || 0, direct: num(x.item_pay_gmv) || 0, seed: num(x.item_indirect_pay_gmv) || 0 })).map(v => Object.assign(v, { k: v.play ? v.all / v.play * 1000 : null }));
    const ok = V.filter(v => v.play >= TH.minPlay).sort((a, b) => b.k - a.k), n = ok.length;
    ok.forEach((v, i) => { v.rank = i + 1; v.verdict = i < n / 3 ? '保留' : i >= n * 2 / 3 ? '换内容' : '复测'; v.why = `每千次播放带来 ${r2(v.k)} 元成交，同批 ${n} 条里排第 ${i + 1}`; });
    V.filter(v => v.play < TH.minPlay).forEach(v => { v.verdict = '样本不足'; v.why = `播放 ${v.play} 次，不到 ${TH.minPlay}（系统暂定），先不下结论`; });
    out.dy = { at: S.at, range: [S.from, S.to], seed: V.slice().sort((a, b) => b.seed - a.seed).slice(0, 30), pay: V.slice().sort((a, b) => b.direct - a.direct).slice(0, 30), all: V };
  }
  if (J && J.data && J.data.note) {
    const by = {}; for (const r of J.data.note) { const k = r.noteId; if (!k) continue; const o = by[k] = by[k] || { id: k, title: r.noteDesc || '', fee: 0, imp: 0, click: 0, inter: 0 }; o.fee += num(r.fee) || 0; o.imp += num(r.impression) || 0; o.click += num(r.click) || 0; o.inter += num(r.interaction) || 0; }
    const N = Object.values(by).map(o => Object.assign(o, { fee: r2(o.fee), ctr: o.imp ? o.click / o.imp : null, acp: o.click ? r2(o.fee / o.click) : null, cpi: o.inter ? r2(o.fee / o.inter) : null }));
    const fee = N.reduce((t, o) => t + o.fee, 0), imp = N.reduce((t, o) => t + o.imp, 0), clk = N.reduce((t, o) => t + o.click, 0), inter = N.reduce((t, o) => t + o.inter, 0), avg = imp ? clk / imp : null, ci = inter ? fee / inter : null;
    for (const o of N) { if (o.click < TH.minClick || o.fee < TH.minFee) { o.verdict = '样本不足'; o.why = `点击 ${o.click}、花 ${o.fee} 元，不够下结论（系统暂定：点击 ${TH.minClick}、花费 ${TH.minFee} 元以上才判断）`; continue; } if (avg && o.ctr < avg * TH.lowCtr) { o.verdict = '换内容'; o.why = `点击率 ${pct(o.ctr)}，账户平均 ${pct(avg)}：封面和标题没吸引人点`; } else if (avg && o.ctr >= avg && (ci == null || o.cpi == null || o.cpi <= ci)) { o.verdict = '保留'; o.why = `点击率 ${pct(o.ctr)} 不低于平均，互动成本 ${o.cpi} 元不高于平均 ${r2(ci)} 元`; } else { o.verdict = '复测'; o.why = `点击率 ${pct(o.ctr)}、互动成本 ${o.cpi ?? '—'} 元，和平均差不多，再测一轮`; } }
    out.xhs = { at: J.at, range: [J.from, J.to], avg: { ctr: avg, cpi: r2(ci) }, notes: N.sort((a, b) => b.fee - a.fee).slice(0, 60) };
  }
  return out;
}
module.exports = { diag, mats, TH, L8 };
