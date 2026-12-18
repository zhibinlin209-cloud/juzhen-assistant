/* 小红书聚光「关键词规划工具」：读也是大排档品牌词的搜索量（洛琳 12-08，林总同意每天读一次）
 *   1) 以词推词：用几个种子词找出所有带品牌名的词和「月搜索指数」
 *   2) 关键词洞察·按天分布：每个品牌词每天的搜索量（一个词一个请求，隔 1–2 秒）
 * 只读，不建计划、不改出价。这个函数会被整段注入页面（world: MAIN）执行，不能引用外部变量。
 */
// eslint-disable-next-line no-unused-vars
async function __rmXhsKwRun(from, to, seeds) {
  const BRAND = /也是大排档|yes\s*大排档|大排档\s*yes/i;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const post = async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify(b) }); let j; try { j = await r.json(); } catch (e) { throw new Error('聚光返回的不是数据 HTTP ' + r.status); } if (j.code !== 0) throw new Error(/登录/.test(String(j.msg)) ? '没登录聚光：请在这个浏览器打开 ad.xiaohongshu.com 登录' : '聚光：' + String(j.msg || j.code).slice(0, 80)); return j.data || {}; };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const words = {};
  try {
    for (const s of seeds || []) {
      const d = await post('/api/leona/rtb/tool/keyword/common/recommend', { requestType: 'search', priceUplift: 0, keywordSearchList: [s], trackId: uuid(), filterPurchasedWord: 0, platform: 11 });
      for (const x of d.wordList || []) if (BRAND.test(x.keyword || '')) words[x.keyword] = +x.monthpv || 0;
      await sleep(1000 + Math.random() * 1000);
    }
    const list = Object.keys(words).sort((a, b) => words[b] - words[a]).slice(0, 30);
    if (!list.length) return { error: '聚光关键词推荐里没找到品牌词' };
    const days = {};
    for (const q of list) {
      const d = await post('/api/light/ad/keyword/analysis/distribution', { timeUnit: 'DAY', startDate: from, endDate: to, columns: ['keywordSearchNum'], filters: [{ column: 'searchWord', operator: 'in', values: [q] }] });
      const o = {}; for (const x of d.dataList || []) { try { const v = JSON.parse(x.dataValueJson || '{}'); if (v.time) o[String(v.time).slice(0, 10)] = +v.keywordSearchNum || 0; } catch (e) { } }
      days[q] = o; await sleep(1000 + Math.random() * 1000);
    }
    return { from, to, words: list.map(q => ({ q, monthpv: words[q] })), days };
  } catch (e) { return { error: String(e && e.message || e) }; }
}

/* 投流 Agent（林总 12-18）：读「投放中」计划里每个词的大盘出价。用的是上面同一个「以词推词」请求、同样的参数，只读。
 * 12-18 晚还没在登录着的聚光里看过返回里出价那一栏叫什么，所以这里把名字像出价的数字栏（bid / price / cpc）原样带回去，
 * 服务器在核对过字段名之前只记下来给林总看，不当成大盘价用。 */
// eslint-disable-next-line no-unused-vars
async function __rmTlBidRun(words) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const post = async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify(b) }); let j; try { j = await r.json(); } catch (e) { throw new Error('聚光返回的不是数据 HTTP ' + r.status); } if (j.code !== 0) throw new Error(/登录/.test(String(j.msg)) ? '没登录聚光：请在这个浏览器打开 ad.xiaohongshu.com 登录' : '聚光：' + String(j.msg || j.code).slice(0, 80)); return j.data || {}; };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const BIDK = /bid|price|cpc/i, out = []; let keys = [];
  try {
    for (const w of (words || []).slice(0, 20)) {
      const d = await post('/api/leona/rtb/tool/keyword/common/recommend', { requestType: 'search', priceUplift: 0, keywordSearchList: [w], trackId: uuid(), filterPurchasedWord: 0, platform: 11 });
      const L = d.wordList || [], x = L.find(z => z.keyword === w);
      if (!keys.length && L[0]) keys = Object.keys(L[0]).slice(0, 60);
      const cand = {}; if (x) for (const k of Object.keys(x)) { const v = x[k]; if (BIDK.test(k) && v !== null && v !== '' && !isNaN(+v)) cand[k] = +v; }
      out.push({ kw: w, found: !!x, cand });
      await sleep(1500 + Math.random() * 1500);
    }
    return { words: out, keys };
  } catch (e) { return { error: String(e && e.message || e) }; }
}

/* 投流 Agent · 开一轮的准备包（林总 12-19：「查不到的就靠插件抓」）：林总在准备包里点「让插件去查词」才跑一次。
 * 用和上面同一个「以词推词」请求、同样参数，对每个种子词读推荐列表：种子词自己的月搜索（monthpv）+ 推出来的上下游词，
 * 出价那一栏没核对前照样只把像出价的数字栏原样带回。只读，不建计划、不改出价。 */
// eslint-disable-next-line no-unused-vars
async function __rmTlPrepRun(seeds) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const post = async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify(b) }); let j; try { j = await r.json(); } catch (e) { throw new Error('聚光返回的不是数据 HTTP ' + r.status); } if (j.code !== 0 && j.success !== true) throw new Error('聚光：' + (j.msg || j.message || j.code)); return j.data || {}; };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const BIDK = /bid|price|cpc/i, out = []; let keys = [];
  try {
    for (const s of (seeds || []).slice(0, 30)) {
      const d = await post('/api/leona/rtb/tool/keyword/common/recommend', { requestType: 'search', priceUplift: 0, keywordSearchList: [s], trackId: uuid(), filterPurchasedWord: 0, platform: 11 });
      const L = d.wordList || []; if (!keys.length && L[0]) keys = Object.keys(L[0]).slice(0, 60);
      let self = false;
      for (const x of L.slice(0, 40)) { const cand = {}; for (const k of Object.keys(x)) { const v = x[k]; if (BIDK.test(k) && v !== null && v !== '' && !isNaN(+v)) cand[k] = +v; } const me = x.keyword === s; if (me) self = true; out.push({ kw: x.keyword, monthpv: x.monthpv === undefined ? null : +x.monthpv, cand, rec: !me, from: s }); }
      if (!self) out.push({ kw: s, monthpv: null, cand: {}, rec: false, from: s, miss: true });
      await sleep(1500 + Math.random() * 1500);
    }
    return { words: out, keys };
  } catch (e) { return { error: String(e && e.message || e) }; }
}
