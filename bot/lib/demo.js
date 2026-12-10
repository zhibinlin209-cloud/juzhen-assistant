/* 演示版驾驶舱的接口（林总 12-10）：/cockpit/demo/api/* → 这里。
   只用 world.js 编的数，一律不读真实数据。页面要的格式和真接口一样（真接口在 web.js / brief.js / opsreport.js 等）。
   以后驾驶舱页面加了新接口，这里也要加一个，不然演示版那块会显示「没读到」。 */
'use strict';
const ROUTES = {
  '/api/state': () => require('./demo-state').state,
  '/api/biz': () => require('./demo-details').biz,
  '/api/zf': () => require('./demo-details').zf,
  '/api/tuan': () => require('./demo-details').tuan,
  '/api/rep': () => require('./demo-details').rep,
  '/api/ads': () => require('./demo-ads').ads,
  '/api/adfx': () => require('./demo-ads').adfx,
  '/api/m/dyvisit': () => require('./demo-ads').dyvisit,
  '/api/m/xhskw': () => require('./demo-ads').xhskw,
  '/api/content': () => require('./demo-content').content,
  '/api/m/ranks': () => require('./demo-content').ranks,
  '/api/m/accounts': () => require('./demo-content').accounts,
  '/api/ops': () => require('./demo-ops').ops,
};
function api(p, q, method) {
  if (method && method !== 'GET') return { ok: true, demo: true };
  const r = ROUTES[p];
  if (!r) return { ok: false, error: '演示版没有这个接口' };
  const fn = r();
  if (typeof fn !== 'function') return { ok: false, error: '演示数据还没做好' };
  return fn(q || {});
}
/* 把真页面改成演示页：接口、链接指到 /cockpit/demo/；页面里写死的自家品牌名、店名换成编的；
   页面里所有「写」的请求（标待拍板、改设置）一律假装成功，什么都不存 */
const SHIM = '<script>window.DEMOX=1;(function(){var f=window.fetch.bind(window);window.fetch=function(u,o){var m=((o&&o.method)||"GET").toUpperCase();if(m!=="GET")return Promise.resolve(new Response(JSON.stringify({ok:true,demo:true}),{status:200,headers:{"content-type":"application/json"}}));return f(u,o);};})();</script>';
const SWAP = () => { const { BRAND: B, BOSS } = require('./demo-world'); return [
  ['<div class="av">林</div>', '<div class="av">' + BOSS.slice(0, 1).toUpperCase() + '</div>'], ['林智斌', BOSS],
  ['/cockpit/api/', '/cockpit/demo/api/'], ['/cockpit/ops', '/cockpit/demo/ops'], ['/cockpit/logout', '/cockpit/demo/'], ['href="/cockpit/"', 'href="/cockpit/demo/"'], ["'/cockpit/login?next=ops'", "'/cockpit/demo/ops'"],
  ['YES也是大排档', B], ['也是大排档', B], ['yes大排档', '好味'], ['惠州水东街、佛山保利西街', '天河、福田'],
]; };
function page(h) { let s = String(h); for (const [a, b] of SWAP()) s = s.split(a).join(b); return SHIM + s; }
module.exports = { api, page };
