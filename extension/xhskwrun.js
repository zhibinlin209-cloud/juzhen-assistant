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
