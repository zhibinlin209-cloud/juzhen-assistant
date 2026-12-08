/* 营销部驾驶舱自己的接口：网址 /cockpit/api/m/<名字>（只有登录了营销部账号才到得了，只能 GET、只读）
 * 营销部电脑上的 Claude 只许改 bot/mkt/ 这个文件夹（这个文件和 index.html 页面），别的文件一律不动（营销部电脑先跑一次 scripts/mkt-mac-setup.sh，会把别的文件锁住）。
 * handle(name, u, d) 返回一个对象就会原样变成 JSON 给页面；返回 null = 没有这个接口。
 *   name：/api/m/ 后面那段，比如 /api/m/hello → 'hello'
 *   u：URL 对象，u.searchParams.get('from') 取参数
 *   d：能读的数据（只读，不要往里写）：
 *     d.ops.rangeData(from, to, 'custom')  营业额、堂食外卖、开台（按店）
 *     d.tuan.range(from, to)               美团/点评/抖音团购
 *     d.zf.range(from, to, 店名)           桌访
 *     await d.facts()                      内容发布明细（_items）、推广通明细（_tgtRows）等
 * 出错会被外面接住，不会影响老板的驾驶舱。不要在这里发消息、写表、删文件、调外部网站。
 */
'use strict';

async function handle(name, u, d) {
  if (name === 'hello') return { ok: true, msg: '营销部接口正常' };
  return null;
}

module.exports = { handle };
