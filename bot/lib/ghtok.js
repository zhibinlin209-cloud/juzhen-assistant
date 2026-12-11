/* GitHub 只读令牌（林总 12-11：仓库要改成私密，服务器自动更新、插件代下代码包都得带令牌才拉得到）
   林总在经营日报群发「GitHub令牌 github_pat_…」→ 存服务器 data/gh-token（只有令牌本身一行，600 权限），update.sh 也读这个文件。
   令牌的值不进仓库、不打日志、不回显。只该是「只读这个仓库代码」的细粒度令牌。 */
'use strict';
const fs = require('fs'), path = require('path');
const REPO = 'zhibinlin209-cloud/juzhen-assistant';
const FILE = () => path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..'), 'gh-token');
function get() { try { const t = fs.readFileSync(FILE(), 'utf8').trim(); return /^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t) ? t : ''; } catch (e) { return ''; } }
const headers = t => Object.assign({ 'user-agent': 'xiju-bot', accept: 'application/vnd.github+json' }, t ? { authorization: 'Bearer ' + t } : {});
/* 试一下令牌：能不能读到仓库、仓库现在是不是私密、有没有写权限（有写权限说明给大了，提醒换） */
async function test(t) {
  const r = await fetch('https://api.github.com/repos/' + REPO, { headers: headers(t), signal: AbortSignal.timeout(20000) });
  if (r.status === 401) throw new Error('令牌不对或已过期');
  if (r.status === 404) throw new Error('这个令牌读不到仓库（建令牌时「Repository access」要选上 juzhen-assistant）');
  if (!r.ok) throw new Error('GitHub 返回 ' + r.status);
  const j = await r.json();
  return { private: !!j.private, write: !!(j.permissions && (j.permissions.push || j.permissions.admin)) };
}
function set(t) {
  t = String(t || '').trim();
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) throw new Error('看着不像 GitHub 令牌（应该是 github_pat_ 开头的一长串）');
  fs.writeFileSync(FILE(), t + '\n', { mode: 0o600 }); try { fs.chmodSync(FILE(), 0o600); } catch (e) { }
}
/* 整个仓库的 zip（插件自动更新用）：有令牌走带令牌的接口，没有走公开地址 */
async function zip() {
  const t = get();
  const url = t ? `https://api.github.com/repos/${REPO}/zipball/main` : `https://codeload.github.com/${REPO}/zip/refs/heads/main`;
  const r = await fetch(url, { headers: headers(t), redirect: 'follow', signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error('GitHub HTTP ' + r.status + (r.status === 404 && !t ? '（仓库是私密的，要先录 GitHub 令牌）' : ''));
  return Buffer.from(await r.arrayBuffer());
}
module.exports = { get, set, test, zip, has: () => !!get() };
