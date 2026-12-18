/* 驾驶舱网页服务：只监听本机 127.0.0.1，由网站 work.yesyueji.com/cockpit/ 转发进来
 * 登录：简报私聊里附带一次性链接 → 写入 30 天的登录 Cookie（只有老板的飞书账号能生成）
 */
'use strict';
const http = require('http'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DAY = 864e5;
/* 驾驶舱详情「和谁比」：cf/ct 是对比时段（上周同期 / 上月同期 / 自定义，林总 12-07）；不传就是紧挨着的上一段同样天数 */
/* 详情最上面「选月份」的名单（林总 12-16，6 个 Agent 都有）：只列真有数的月份，新的在前；这个月只要以前有过数就列上（月初刚开始、今天的还没收全时，也选得到） */
function monthsOf(it) { const cur = new Date(Date.now() + 8 * 3600e3 - 864e5).toISOString().slice(0, 7), L = [...new Set(it)].filter(m => /^20\d{2}-(0[1-9]|1[0-2])$/.test(m) && m <= cur); if (L.length && !L.includes(cur)) L.push(cur); return L.sort().reverse(); }
function cmpOf(u) { const cf = String(u.searchParams.get('cf') || ''), ct = String(u.searchParams.get('ct') || ''); if (!cf && !ct) return null; const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d); if (!ok(cf) || !ok(ct) || cf > ct) throw new Error('对比日期不对'); if (Math.round((Date.parse(ct) - Date.parse(cf)) / 864e5) + 1 > 120) throw new Error('对比时段最多 120 天'); return [cf, ct]; }

function createWeb({ jgd, oe, zf, bi, dyl, xhskw, dprank, tl, tlProbe, tuan, tijianReal, feat, cfg, brief, log, activity, bossId, port, dispatch, download, registerLinks, ownlib, official, exporter, dailyCheck, annualFacts, drafts, campaign, creator, creatorLast, studioSetup, studioDedupe, studio, rows, tgtIngest, tgtAuto, tgtNeed, tgtProgress, tgtLive, adsWeekly, lastXlsx, reingestLast, chatMsgs, onDyAuth, onJgAuth, jgStatus, onOeAuth, oeStatus, exportTable, mktSnap, rereadDaily, feedbackList, moveLibs, moveStatus, dbCheck, archivable, chats, core, tableMeta, gj, ops, onGj, cmtlib, glib, glweb, bplib, rd }) {
  const key = crypto.createHash('sha256').update('xiju-cockpit:' + (cfg.appSecret || '') + ':' + (cfg.cockpitSalt || '')).digest();
  const b64 = b => Buffer.from(b).toString('base64url');
  const sign = (who, exp, kind) => { const body = `${kind}.${who}.${exp}`; return b64(body) + '.' + crypto.createHmac('sha256', key).update(body).digest('base64url'); };
  const verify = (tok, kind) => { try { const [b, sig] = String(tok || '').split('.'); const body = Buffer.from(b, 'base64url').toString(); const good = crypto.createHmac('sha256', key).update(body).digest('base64url'); if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null; const [k, who, exp] = body.split('.'); if (k !== kind || Date.now() > +exp) return null; if (k === 'P' && who !== bossId()) return null; if (k === 'Q' && who !== 'ops') return null; if (k === 'M' && who !== 'mkt') return null; if (k === 'D' && who !== 'ad') return null; if (k === 'S' && who !== bossId() && !(who === 'ops' && OPS) && !(who === 'mkt' && MKT) && !(who === 'ad' && AD)) return null; return who; } catch (e) { return null; } };
  const base = (cfg.cockpitUrl || 'https://work.yesyueji.com/cockpit/').replace(/\/?$/, '/');
  // 领稿页：每条稿件一个签名链接（30 天有效），发布人不用登录
  const tsign = (id, exp) => { const body = `T.${id}.${exp}`; return b64(body) + '.' + crypto.createHmac('sha256', key).update(body).digest('base64url'); };
  const tverify = tok => { try { const [b, sig] = String(tok || '').split('.'); const body = Buffer.from(b, 'base64url').toString(); const good = crypto.createHmac('sha256', key).update(body).digest('base64url'); if (!sig || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null; const [k, id, exp] = body.split('.'); if (k !== 'T' || Date.now() > +exp || !/^rec[A-Za-z0-9]+$/.test(id)) return null; return id; } catch (e) { return null; } };
  function taskLink(id) { return `${base}t/${tsign(id, Date.now() + 30 * DAY)}`; }
  const mcache = new Map(); let msize = 0;
  async function media(tokn, url) { if (mcache.has(tokn)) return mcache.get(tokn); const buf = await download(url); mcache.set(tokn, buf); msize += buf.length; while (msize > 150e6 && mcache.size > 1) { const [k, v] = mcache.entries().next().value; mcache.delete(k); msize -= v.length; } return buf; }
  async function task(req, res, p) {
    const m = p.match(/^\/t\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(\/.*)?$/); const id = m && tverify(m[1]); if (!id || !dispatch) return send(res, 403, '{"error":"链接失效"}');
    const sub = m[2] || '/'; const mb = `${base}t/${m[1]}`;
    if (sub === '/' ) { const h = page('task.html'); return h ? send(res, 200, h, 'text/html; charset=utf-8') : send(res, 503, '页面更新中'); }
    let r; try { r = await dispatch.getRec(id); } catch (e) { if (/RecordIdNotFound|1254043/.test(e.message)) return send(res, 404, '{"error":"这条稿件已被删除"}'); throw e; }
    if (sub === '/data') return send(res, 200, JSON.stringify(dispatch.view(r, mb)));
    const mm = sub.match(/^\/m\/(\d+)$/);
    if (mm && req.method === 'GET') {
      const x = (r.f['素材'] || [])[+mm[1]]; if (!x) return send(res, 404, '{}');
      const buf = await media(x.file_token, x.url); const type = x.type || (/\.(mp4|m4v)$/i.test(x.name || '') ? 'video/mp4' : 'image/jpeg');
      const extra = { 'cache-control': 'private, max-age=3600', 'accept-ranges': 'bytes' }; const u = new URL(req.url, 'http://x');
      if (u.searchParams.get('dl')) extra['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(x.name || 'file')}`;
      const rg = String(req.headers.range || '').match(/bytes=(\d*)-(\d*)/);
      if (rg) { const a = rg[1] ? +rg[1] : 0, b = rg[2] ? Math.min(+rg[2], buf.length - 1) : buf.length - 1; res.writeHead(206, Object.assign({ 'content-type': type, 'content-range': `bytes ${a}-${b}/${buf.length}`, 'content-length': b - a + 1 }, extra)); return res.end(buf.subarray(a, b + 1)); }
      res.writeHead(200, Object.assign({ 'content-type': type, 'content-length': buf.length }, extra)); return res.end(buf);
    }
    if (sub === '/links' && req.method === 'POST') {
      let b = ''; for await (const c of req) { b += c; if (b.length > 8000) break; }
      const text = String((JSON.parse(b || '{}')).text || '').slice(0, 4000); if (!/https?:\/\//.test(text)) return send(res, 200, JSON.stringify({ ok: false, text: '没看到链接，请粘贴各平台的分享链接' }));
      const who = String(dispatch.view(r, mb).who || '');
      let msg = ''; try { msg = await registerLinks(text, who); } catch (e) { msg = '⚠️ 数据表登记出错：' + e.message.slice(0, 80); }
      const done = await dispatch.markDone(id, text); log(`[领稿] ${who} 提交链接${done ? '，已改为已发布' : ''}`);
      return send(res, 200, JSON.stringify({ ok: true, text: (msg || '已收到链接') + (done ? '\n✅ 派稿状态已改成「已发布」' : '') }));
    }
    return send(res, 404, '{}');
  }
  // 账号密码登录（2026-11-13 起）：密码只存加盐哈希在服务器 data/cockpit-pass.json；第一次 / 忘记密码 用私聊给老板的「设置密码链接」（30 分钟有效、只能用一次）
  const PASS_F = path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..'), 'cockpit-pass.json');
  let PASS = null; try { PASS = JSON.parse(fs.readFileSync(PASS_F, 'utf8')); } catch (e) { }
  // 运营副总的账号（2026-11-14 起）：单独一份 data/cockpit-pass-ops.json；登录后只看运营驾驶舱，操作权限和老板一样
  const OPS_F = path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..'), 'cockpit-pass-ops.json');
  let OPS = null; try { OPS = JSON.parse(fs.readFileSync(OPS_F, 'utf8')); if (OPS && OPS.user) OPS = { users: [OPS] }; if (!OPS || !(OPS.users || []).length) OPS = null; } catch (e) { } // 可以有多个运营账号（运营副总、Mable…）
  // 营销部账号（林总 12-08）：单独一份 data/cockpit-pass-mkt.json；登录后看「营销部驾驶舱」bot/mkt/index.html（和老板的一样，去掉口碑和待拍板），只能读下面 MKT_OK 里的接口
  const MKT_F = path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..'), 'cockpit-pass-mkt.json');
  let MKT = null; try { MKT = JSON.parse(fs.readFileSync(MKT_F, 'utf8')); if (!MKT || !(MKT.users || []).length) MKT = null; } catch (e) { }
  function mktSetupLink(min) { return `${base}login?s=${sign('mkt', Date.now() + (min || 30) * 60e3, 'M')}`; }
  function mktRemove() { MKT = null; try { fs.unlinkSync(MKT_F); } catch (e) { } }
  const hasMkt = () => !!MKT;
  /* 投流账号（林总 12-09，营销部 David）：单独一份 data/cockpit-pass-ad.json；登录后看「投流驾驶舱」= 老板驾驶舱同一个页面，只有 内容 / 投放 / 桌访 三个 Agent（页面里 ROLE === 'ad'）；接口只放 AD_OK 里的，投放效果里不给营业额 */
  const AD_F = path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..'), 'cockpit-pass-ad.json');
  let AD = null; try { AD = JSON.parse(fs.readFileSync(AD_F, 'utf8')); if (!AD || !(AD.users || []).length) AD = null; } catch (e) { }
  function adSetupLink(min) { return `${base}login?s=${sign('ad', Date.now() + (min || 30) * 60e3, 'D')}`; }
  function adRemove() { AD = null; try { fs.unlinkSync(AD_F); } catch (e) { } }
  const hasAd = () => !!AD;
  const AD_OK = p => /^\/api\/(state|content|ads|adfx|zf|tuan)$/.test(p) || p.startsWith('/api/m/'); /* 投流账号能调的接口：只读，没有经营（营业额）、口碑、待拍板、推数据；团购 12-14 林总放开（含收银台入账那块） */
  const MKT_OK = p => /^\/api\/(state|content|ads|tuan|zf)$/.test(p) || p.startsWith('/api/m/'); /* 营销部能调的接口：只读，没有经营（营业额，林总 12-08 定不给）、口碑、待拍板、推数据、体检、爆品库 */
  const MKT_DIR = path.join(__dirname, '..', 'mkt'); let mktApi = null; try { mktApi = require(path.join(MKT_DIR, 'api.js')); } catch (e) { log('[驾驶舱] 营销部接口 bot/mkt/api.js 没加载：' + e.message); } /* 营销部自己的页面和接口都在 bot/mkt/（营销部电脑上只许改这个文件夹）；这里出错只影响营销部，不影响老板的驾驶舱 */
  function opsSetupLink(min) { return `${base}login?s=${sign('ops', Date.now() + (min || 30) * 60e3, 'Q')}`; }
  function opsRemove() { OPS = null; try { fs.unlinkSync(OPS_F); } catch (e) { } }
  const hasOps = () => !!OPS;
  const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
  const usedSetup = new Set(); const fails = new Map();
  function setupLink(min) { const b = bossId(); return b ? `${base}login?s=${sign(b, Date.now() + (min || 30) * 60e3, 'P')}` : ''; }
  function loginLink() { return base; } // 简报里只附网址，不再附带能直接登录的链接
  const hasPass = () => !!PASS;
  const esc = x => String(x || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const shell = (title, body) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{margin:0;background:#f5f5f4;font:16px/1.6 -apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#1c1917}main{max-width:360px;margin:12vh auto;padding:28px 24px;background:#fff;border-radius:14px;box-shadow:0 1px 3px #0001}h1{font-size:20px;margin:0 0 16px}label{display:block;font-size:14px;color:#57534e;margin:12px 0 4px}input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d6d3d1;border-radius:8px;font-size:16px}button{margin-top:18px;width:100%;padding:11px;border:0;border-radius:8px;background:#b91c1c;color:#fff;font-size:16px}.m{color:#b91c1c;font-size:14px;margin-top:10px}.h{color:#78716c;font-size:13px;margin-top:14px}</style></head><body><main>${body}</main></body></html>`;
  const loginPage = (msg, next) => shell('粤迹驾驶舱 · 登录', `<h1>${next === 'ops' ? '粤迹运营驾驶舱' : '粤迹经营驾驶舱'}</h1><form method="post" action="${base}login">${next === 'ops' ? '<input type="hidden" name="next" value="ops">' : ''}<label>账号</label><input name="user" autocomplete="username" required><label>密码</label><input name="pass" type="password" autocomplete="current-password" required><button>登录</button></form>${msg ? `<div class="m">${esc(msg)}</div>` : ''}<div class="h">${PASS ? '忘记密码：在飞书「经营日报」群发「重设驾驶舱密码」，机器人会私聊老板一个重设链接。' : '还没有设置密码：在飞书「经营日报」群发「驾驶舱」，机器人会私聊老板一个设置链接。'}</div>`);
  const setPage = (tok, msg, role) => shell('设置驾驶舱密码', `<h1>${role === 'ops' ? '设置运营驾驶舱账号密码' : role === 'mkt' ? '设置营销部驾驶舱账号密码' : role === 'ad' ? '设置投流驾驶舱账号密码' : '设置驾驶舱账号密码'}</h1><form method="post" action="${base}setpass"><input type="hidden" name="s" value="${esc(tok)}"><label>账号（自己起一个，如 linzong）</label><input name="user" autocomplete="username" required minlength="2" maxlength="30" value="${esc(role !== 'boss' ? '' : (PASS && PASS.user))}"><label>密码（至少 8 位，建议字母+数字）</label><input name="pass" type="password" autocomplete="new-password" required minlength="8"><label>再输一次密码</label><input name="pass2" type="password" autocomplete="new-password" required minlength="8"><button>保存并登录</button></form>${msg ? `<div class="m">${esc(msg)}</div>` : ''}<div class="h">${role === 'ops' || role === 'ad' ? '账号自己起一个（不能和别人的一样；用自己以前的账号名就是改密码）。设置后用这个账号密码登录运营驾驶舱。' : '设置后，旧的登录链接全部失效，所有人都要用账号密码重新登录。'}</div>`);
  const sessCookie = who => `xck2=${sign(who, Date.now() + 7 * DAY, 'S')}; Path=/cockpit/; Max-Age=${7 * 86400}; HttpOnly; Secure; SameSite=Lax`;
  async function form(req) { let b = ''; for await (const c of req) { b += c; if (b.length > 8192) break; } return Object.fromEntries(new URLSearchParams(b)); }
  const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  const cookie = req => { const m = String(req.headers.cookie || '').match(/(?:^|;\s*)xck2=([^;]+)/); return m ? m[1] : ''; };
  const zlib = require('zlib'); // 林总 12-02 嫌慢：驾驶舱页面和接口浏览器支持就 gzip
  const send = (res, code, body, type, extra) => { const h = Object.assign({ 'content-type': type || 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }, extra || {});
    if (res._gz && !h['content-encoding'] && body && (typeof body === 'string' || Buffer.isBuffer(body)) && Buffer.byteLength(body) > 1400 && /json|html|javascript|text|svg/.test(h['content-type'])) { try { body = zlib.gzipSync(body, { level: 6 }); h['content-encoding'] = 'gzip'; h.vary = 'Accept-Encoding'; } catch (e) { } }
    res.writeHead(code, h); res.end(body); };
  const bpApi = (sub, req, res, u, out) => bplib.api(sub, req, res, u, out, glib); /* 爆品库：插件 /lib/bp/*（口令）和驾驶舱 /api/bp/*（只老板）共用，逻辑在 bplib.api */
  /* 是哪台电脑的插件：2.33.7 起会带编号和版本号；老插件没带，先按网络出口和浏览器分开，免得一台没登录连累别的（美团管家用） */
  const plugOf = (req, id, v) => { const x = 'x' + crypto.createHash('sha1').update(ipOf(req) + '|' + (req.headers['user-agent'] || '')).digest('hex').slice(0, 10), ok = /^[A-Za-z0-9]{6,24}$/.test(String(id || '')); return { key: ok ? String(id) : x, old: ok ? x : '', name: ok && bplib && bplib.nameOf ? bplib.nameOf(String(id)) : '', v: String(v || '').slice(0, 12) }; };
  const page = p => { try { return fs.readFileSync(path.join(__dirname, '..', 'cockpit', p)); } catch (e) { return null; } };

  // 老板驾驶舱的数据：算一次要读好几张飞书表（约 10 秒）。原来缓存 3 分钟就作废，林总每次打开都要等 10 秒，等的时候页面上还摆着示例数字（2026-11-29 夜里巡检发现）。
  // 现在：有旧的先给旧的（标 stale，页面显示「N 分钟前的数据，更新中」并自己再取一次），后台同一时间只算一份；算好存盘，服务重启后也能马上给上一次的。不额外定时去读飞书，没人看就不算。
  const STATE_F = path.join(process.env.BOT_DATA_DIR || path.join(__dirname, '..'), 'cockpit-state.json');
  let lastFacts = null; // 最近一次读到的飞书数据（内容发布明细、推广通明细），给按时段看的接口用
  let cache = null, flight = null; try { const c = JSON.parse(fs.readFileSync(STATE_F, 'utf8')); if (c && c.v && c.at) cache = c; } catch (e) { }
  function refreshState() { if (!flight) flight = computeState().then(v => { cache = { at: Date.now(), v }; try { const t = STATE_F + '.tmp'; fs.writeFileSync(t, JSON.stringify(cache), { mode: 0o600 }); fs.renameSync(t, STATE_F); } catch (e) { } return v; }).finally(() => { flight = null; }); return flight; }
  async function state() {
    if (cache && Date.now() - cache.at < 3 * 60e3) return Object.assign({}, cache.v, { at: cache.at });
    if (cache && Date.now() - cache.at < 36 * 3600e3) { refreshState().catch(e => log('[驾驶舱] 取数出错：' + e.message)); return Object.assign({}, cache.v, { at: cache.at, stale: true }); }
    const v = await refreshState(); return Object.assign({}, v, { at: cache ? cache.at : Date.now() });
  }
  // 抖音来客：昨天 + 近 7 天 vs 前 7 天，各店成交 / 核销 / 退款（只老板的 /api/state 里有）
  function dylSum() {
    if (!dyl) return null; try {
      const st = dyl.status(); if (!st.last) return { none: true, err: st.err };
      const y = st.last, a = dyl.range(dyl.addDays(y, -6), y), b = dyl.range(dyl.addDays(y, -13), dyl.addDays(y, -7)), d1 = dyl.range(y, y);
      const tot = (R, f) => Object.values(R.stores).reduce((t, o) => t + (o[f] || 0), 0);
      const F = ['payAmt', 'payCnt', 'verAmt', 'verCnt', 'refAmt', 'uv', 'verNew'];
      const pick = (o, R) => Object.fromEntries(F.map(f => [f, R ? tot(R, f) : (o && o[f]) || 0]));
      const stores = Object.keys(Object.assign({}, a.stores, d1.stores)).map(k => ({ store: k, y: pick(d1.stores[k]), w: pick(a.stores[k]), p: pick(b.stores[k]) })).sort((x, z) => z.w.verAmt - x.w.verAmt);
      return { last: y, err: st.err, y: pick(null, d1), w: pick(null, a), p: b.n >= 5 ? pick(null, b) : null, stores };
    } catch (e) { return { none: true, err: e.message }; }
  }
  /* 老板首页「从发内容到营业额」+「今天先做这几件」+「数据到哪天」（算法在 bossloop.js，林总 12-16：把案例链路 DEMO 里值得学的搬进来）。只读，不发消息、不写表 */
  function bossLoop(F, RV, D7, TU, ZF, todos) {
    const BL = require('./bossloop'), now = Date.now(), bd = k => new Date(now + 8 * 3600e3 - k * 864e5).toISOString().slice(0, 10), safe = f => { try { return f() || {}; } catch (e) { return {}; } };
    const run = e => require('./adfx').adfx({ from: bd(e + 6), to: bd(e), pf: bd(e + 13), pt: bd(e + 7), rows: F._tgtRows || [], oe, jgd, gj, dyl, tuan, xhskw, ops });
    let e = 1, fx = run(1); { const L = fx.daily || []; if (L.length && L[L.length - 1].rev == null && L.slice(0, -1).some(x => x.rev != null)) { e = 2; fx = run(2); } } /* 昨天的营业额还没收全（日报没交齐、管家还没拉到）：整段往前挪一天，不拿 6 天和 7 天比 */
    let alerts = []; if (ops) { const D = e === 1 && D7 ? D7 : ops.rangeData(fx.from, fx.to, 'custom'), full = new Set((D.rows || []).filter(r => !r.missing && r.n >= D.n).map(r => r.store)); alerts = ((D.T && D.T.alerts) || []).filter(a => a.store && full.has(a.store)); } /* 这 7 天每天都有数的店，才拿来说「掉了」 */
    const done = (todos || []).filter(t => t.type === '投放建议' && t.status !== '待定').map(t => String(t.title)); /* 已经点过同意 / 不投的，不再算「等你点头」 */
    const G = safe(() => gj && gj.status()), D = safe(() => dyl && dyl.status()), X = safe(() => xhskw && xhskw.status()), TS = safe(() => tuan && tuan.status()), B = safe(() => bi && bi.status()), OE = safe(() => oe && oe.summary(bd(1), bd(1), bd(2), bd(2))), JG = safe(() => jgd && jgd.summary(bd(1), bd(1), bd(2), bd(2)));
    let jy = ''; for (let k = 1; k <= 14 && !jy; k++) if (safe(() => gj && gj.jybDay && gj.jybDay(bd(k))).stores) jy = bd(k);
    const W = safe(() => gj && gj.why && gj.why());
    /* 真的掉了登录才叫人去登录（林总 12-17：明明登录着，还一直提示去登录）；别的原因照实说 */
    const re = (s, err) => /登录|登陆|login/i.test(String(err || '')) ? `在装了插件的谷歌浏览器里打开 ${s} 登录一下，插件会自动补上` : err ? `插件去拉了没拉成（${String(err).slice(0, 50)}），过一阵会自己再试，不用重新登录` : '插件还没把数交上来：看看装了插件的电脑开着没有、谷歌浏览器开着没有';
    return BL.loop({ now, fx, items: F._items || null, alerts, rv: RV, tgt: F.tgt && (F.tgt.stale || 0) <= 2 ? F.tgt : null, suggest: (F.suggest || []).filter(h => !done.some(t => t.startsWith(`${h.plat}·${h.acc}「${String(h.title || '').slice(0, 20) || '没写标题'}」`))), missing: F.missing, late: e === 2 ? `昨天的营业额还没收全，先算到 ${bd(2).slice(5).replace('-', '/')}` : '', src: [
      { k: 'gj', name: '美团管家', what: '营业额、桌数、菜品', last: G.last, due: 7, err: W.k === 'login' ? '没登录' : '', need: W.text || re('美团管家 pos.meituan.com', G.lastErr) },
      { k: 'jyb', name: '美团经营宝', what: '门店曝光访问、差评原文', last: jy, due: 8, err: G.jErr, need: re('美团经营宝 ecom.meituan.com', G.jErr) },
      { k: 'tgt', name: '美团推广通', what: '花费、团购单', last: fx.last && fx.last.tgt, due: 10, need: '在插件的飞书页点「推广通报表 · 现在拉一次」' },
      { k: 'tuan', name: '美团点评团购', what: '卖出、核销', last: TU && TU.last, due: 9, err: TS.err, need: re('美团经营宝 ecom.meituan.com', TS.err) },
      { k: 'dyl', name: '抖音来客', what: '门店页访问、抖音团购、搜索词', last: D.last, due: 10, err: D.err, need: re('抖音来客 life.douyin.com', D.err) },
      { k: 'zf', name: '桌访', what: '新客从哪来、中差评', last: ZF && ZF.last, due: 8, err: ZF && ZF.err, need: '在经营日报群发「桌访状态」看原因' },
      { k: 'oe', name: '抖音本地推', what: '花费、转化', at: OE.at, maxH: 10 /* 0–7 点不拉，夜里隔 8 小时是正常的 */, need: '在经营日报群发「巨量状态」看原因' },
      { k: 'jg', name: '小红书聚光', what: '花费、关键词', at: JG.at, maxH: 30, need: '在经营日报群发「聚光状态」看原因' },
      { k: 'xhskw', name: '小红书品牌词', what: '每天多少人搜我们', last: X.last, due: 10, err: X.err, need: re('小红书聚光 ad.xiaohongshu.com', X.err) },
      { k: 'bi', name: '美团接口', what: '和管家对账用', off: B.acct ? '' : '还没录密钥：在经营日报群发「BI密钥 …」', last: [B.last, B.mtLast].filter(Boolean).sort().pop() || '', due: 6, err: B.mtErr || B.err, need: '在经营日报群发「BI状态」看原因' }
    ] });
  }
  async function computeState() {
    const [F, todos, last, adsA, pipe, deepA] = await Promise.all([brief.facts().then(f => { lastFacts = f; return f; }), brief.listTodos().catch(() => []), brief.latest().catch(() => null), brief.latestAds ? brief.latestAds().catch(() => null) : null, dispatch && dispatch.pipeline ? dispatch.pipeline().catch(() => null) : null, brief.latestKind ? brief.latestKind('内容分析').catch(() => null) : null]);
    const A = activity();
    const fmt = n => n == null ? '—' : Math.round(n).toLocaleString('en-US');
    const pct = x => x == null ? '—' : (x > 0 ? '+' : '') + Math.round(x * 1000) / 10 + '%';
    const hm = t => t ? new Date(t + 8 * 3600e3).toISOString().slice(11, 16) : '—';
    const open = todos.filter(t => t.status === '待定');
    const reported = F.stores.length, known = reported + F.missing.length;
    const bad = F.stores.reduce((s, r) => s + r.dpBad + r.mtBad + (r.wmBad || 0) + (r.dyBad || 0), 0);
    const C = F.content || {}; const cy = Object.values(C).reduce((s, v) => s + v.yesterday, 0), c7 = Object.values(C).reduce((s, v) => s + v.last7, 0);
    const partial = reported > 0 && known > reported; // 半夜和清晨日报还没收全：数字只是已收到的几家，要说清楚
    const chanDay = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); /* live()：数据已经拉下来过就写「已接通」（12-08 晚：取数早通了，页面还写着「取数在接」） */
    const chan = (fn, none, live, liveTxt) => { try { const L = fn ? fn() : []; if (L.some(x => x.已授权)) { let ok = false; try { ok = !!(live && live()); } catch (e) { } return ok ? liveTxt : '已授权，取数在接'; } if (L.some(x => x.有密钥)) return '密钥已录，等授权'; } catch (e) { } return none; }; // 原来写死「接口待申请」，早就不是了
    const chJg = chan(jgStatus, '应用已建，等录密钥授权', () => jgd && jgd.summary(chanDay, chanDay, chanDay, chanDay).ok, '已接通，每天上午更新，数据在这一页上面「小红书聚光」'), chOe = chan(oeStatus, '应用已通过，等录密钥授权', () => oe && oe.summary(chanDay, chanDay, chanDay, chanDay).ok, '已接通，每小时更新，数据在这一页上面「抖音本地推」');
    // 待拍板：同一家店同一种提醒每天都会新生成一条（美团评分一直 4.4 就天天一条），攒成一大串。「待定」里同店同类的并成一条，页面上点一次按钮整组处理
    const gkey = t => t.type === '投放建议' ? 'ad|' + t.id : t.type + '|' + String(t.title).replace(/[\d.,，%+\-→←\s]+/g, '#');
    const groups = new Map(), shown = []; const dayOf = t => (String(t.detail).match(/\d{1,2}\/\d{1,2}/) || [''])[0];
    todos.forEach(t => { const pend = t.status === '待定'; if (!pend && Date.now() - t.last >= 3 * DAY) return; /* 处理过的只留近 3 天的，也按同店同类并成一条 */ const k = (pend ? '' : t.status + '|') + gkey(t), g = groups.get(k); if (g) { g.ids.push(t.id); g.n++; g.since = dayOf(t) || g.since; } else { const o = Object.assign({ ids: [t.id], n: 1, since: '' }, t); groups.set(k, o); shown.push(o); } });
    let RV = null, D7x = null; try { if (ops) { const bd = k => new Date(Date.now() + 8 * 3600e3 - k * 864e5).toISOString().slice(0, 10); const yd = bd(1), D7 = ops.rangeData(bd(7), yd, 'custom'), DY = ops.rangeData(yd, yd, 'day'); D7x = D7; const L = (D7.rows || []).flatMap(r => (r.badText || []).map(b => ({ s: r.store, p: b.p || '', star: b.star ?? null, t: b.t || '', text: String(b.text || '').slice(0, 1500), replied: b.replied }))).sort((a, b) => String(b.t).localeCompare(String(a.t))); RV = { from: bd(7), to: yd, ok: !!D7.jybOk, list: L.slice(0, 120), n: L.length, y: (DY.rows || []).reduce((t, r) => t + (r.badText || []).length, 0), un: L.filter(b => b.replied === false).length }; } } catch (e) { RV = { err: e.message }; } // 林总 12-02：口碑 Agent 接运营驾驶舱那套差评原文（美团经营宝 点评+美团）
    let ZF = null; try { ZF = zf ? zf.summary() : null; } catch (e) { ZF = { none: true, err: e.message }; }
    const zpc = (a, b) => b ? Math.round(a / b * 1000) / 10 + '%' : '—';
    let TU = null; try { TU = tuan ? tuan.summary() : null; } catch (e) { TU = { none: true, err: e.message }; }
    const tuSum = P => P ? ['mt', 'dp', 'dy'].reduce((t, k) => t + (P[k] ? P[k].payAmt : 0), 0) : 0;
    const tuPl = (k, nm) => [nm + ' 昨天', TU && !TU.none && (k === 'dy' ? TU.has.dy : TU.has.mt) ? `${fmt(TU.y[k].payAmt)} 元 / ${TU.y[k].payCnt} 张` : '等插件拉'];
    let LOOP = null; try { LOOP = bossLoop(F, RV, D7x, TU, ZF, todos); } catch (e) { log('[驾驶舱] 首页「从发内容到营业额」没算出来：' + e.message); } /* 算不出来就不显示这一块，别的照旧 */
    const v = {
      loop: LOOP, /* 里面有营业额，只给老板：下面营销部（mkt）、投流（ad）两个账号都要置空 */
      sample: false, boss: cfg.bossName || '林智斌', briefTime: cfg.briefTime || '09:00', date: F.date, weekday: F.weekday, now: Date.now(),
      ceo: { patrols: A.patrols, reports: A.count('ceo'), say: (F.alerts[0] ? F.alerts.slice(0, 2).join('；') : (reported ? `${partial ? `昨天的日报才收到 ${reported}/${known} 家，这 ${reported} 家` : `昨天 ${reported} 家店`}营业额合计 ${fmt(F.total)}${F.totalWow != null ? '，比上周同日 ' + pct(F.totalWow) : ''}` : '昨天还没有收到门店日报')) + (F.suggest.length ? `；${F.suggest.length} 条内容值得投放还没投` : '') + '。', last: hm(A.last('ceo').at) },
      agents: [
        { key: 'biz', name: '经营 Agent', hue: 'amber', status: 'ok', big: reported ? fmt(F.total) : '—', unit: partial ? `元 · 昨天 ${reported}/${known} 家合计` : '元 · 昨天合计', last: `${hm(A.last('biz').at)} ${A.last('biz').what || '等日报'}`, next: '每 10 分钟', up: `日报 ${hm(A.last('biz').at)}`, down: '补收 每10分钟',
          sub: [['日报已收', known ? `${reported} / ${known} 家` : '—'], ['比上周同日', pct(F.totalWow)], ['近7天同比去年', pct(F.totalYoy7)], ['未收到', F.missing.length ? F.missing.slice(0, 3).map(n => n.replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, '')).join('、') + (F.missing.length > 3 ? ` 等 ${F.missing.length} 家` : '') : '无']],
          kids: F.stores.slice(0, 6).map(r => ({ name: r.store.replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, ''), note: r.wow != null ? '比上周 ' + pct(r.wow) : '无上周数据', val: fmt(r.revenue), tone: r.wow != null && r.wow < -0.15 ? 'bad' : 'ok' })) },
        { key: 'content', name: '内容 Agent', hue: 'cyan', status: 'ok', big: String(cy), unit: '条 · 昨天发布', last: `${hm(A.last('content').at)} ${A.last('content').what || '—'}`, next: '随群消息', up: `登记 今天 ${A.count('content')} 次`, down: '截图/分享 随到随办',
          sub: [['近 7 天', `${c7} 条`], ['今日派稿', pipe ? `${pipe.done} / ${pipe.today} 已发` : '—'], ['稿件库待派', pipe ? `${pipe.unassigned} 篇` : '—']],
          kids: Object.entries(C).map(([p, x]) => ({ name: p, note: `近7天 ${x.last7} 条`, val: `${x.yesterday}`, tone: x.yesterday ? 'ok' : 'warn' })) },
        { key: 'ads', name: '投放 Agent', hue: 'green', status: F.suggest.length ? 'wait' : 'ok', big: String(F.suggest.length), unit: '条 · 建议投放', last: `${hm(A.last('ceo').at)} 筛选`, next: `明天 ${cfg.briefTime || '09:00'}`, up: `建议 ${F.suggest.length} 条`, down: '按档案标准筛选',
          sub: [['推广通 近7天', F.tgt ? `${fmt(F.tgt.spend7)} 元 / ${F.tgt.orders7} 单（${F.tgt.dOrders}）` : '等报表接入'], ['推广通建议', F.tgt ? (['可加投', '要调整', '检查'].map(k => [k, F.tgt.stores.filter(o => o.verdict === k).length]).filter(x => x[1]).map(x => x[0] + ' ' + x[1]).join(' · ') || '都维持') : '—'], ['聚光', chJg], ['本地推', chOe]],
          kids: F.suggest.concat(F.hot.filter(h => !F.suggest.includes(h) && !h.boosted)).slice(0, 5).map(h => ({ name: `${h.acc}`, note: `${h.plat} · ${F.suggest.includes(h) ? '建议投' : (h.why || '')}`, val: fmt(h.views), tone: F.suggest.includes(h) ? 'ok' : 'warn' })) },
        { key: 'rep', name: '口碑 Agent', hue: 'rose', status: bad ? 'wait' : 'ok', big: String(bad), unit: '条 · 昨天差评', last: `${hm(A.last('biz').at)} 读日报`, next: '每 10 分钟', up: `差评 ${bad} 条`, down: '评分随日报更新',
          sub: [['差评原文 昨天 / 近7天', RV && RV.list ? `${RV.y} / ${RV.n} 条${RV.un ? `（${RV.un} 条未回复）` : ''}` : '等经营宝'], ['评分下降', `${F.alerts.filter(a => /评分/.test(a)).length} 家`], ['外卖评分', F.stores.some(r => r.wmScore != null) ? '已接入' : '日报待加'], ['抖音评分', F.stores.some(r => r.dyScore != null) ? '已接入' : '日报待加']],
          kids: F.stores.filter(r => r.dpScore != null || r.mtScore != null).slice(0, 6).map(r => { const b = r.dpBad + r.mtBad + (r.wmBad || 0) + (r.dyBad || 0); return { name: r.store.replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, ''), note: `点评 ${r.dpScore ?? '—'} · 美团 ${r.mtScore ?? '—'}`, val: b ? `差评 ${b}` : '0', tone: b ? 'bad' : 'ok' }; }) },
        { key: 'tuan', name: '团购 Agent', hue: 'violet', status: TU && !TU.none ? 'ok' : 'wait', big: TU && !TU.none ? fmt(tuSum(TU.y)) : '—', unit: TU && !TU.none ? `元 · ${TU.last.slice(5).replace('-', '/')} 团购成交` : '元 · 等插件拉数据', last: TU && !TU.none ? `数据到 ${TU.last.slice(5).replace('-', '/')}` : '—', next: '每天 8–9 点后', up: '美团 · 点评 · 抖音', down: '插件每天拉一次',
          sub: [tuPl('mt', '美团'), tuPl('dp', '点评'), tuPl('dy', '抖音'), ['近 7 天', TU && !TU.none ? `${fmt(tuSum(TU.w))} 元` + (TU.p && tuSum(TU.p) && TU.prevHas.mt >= 5 && TU.prevHas.dy >= 5 ? `（${pct((tuSum(TU.w) - tuSum(TU.p)) / tuSum(TU.p))}）` : '') : '—']],
          kids: TU && !TU.none ? TU.stores.slice(0, 6).map(r => { const w = r.w ? tuSum(r.w) : 0, pv = r.p && TU.prevHas.mt >= 5 && TU.prevHas.dy >= 5 ? tuSum(r.p) : 0; return { name: r.store.replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, ''), note: pv ? '比前 7 天 ' + pct((w - pv) / pv) : '近 7 天', val: fmt(w), tone: pv && (w - pv) / pv < -0.15 ? 'bad' : 'ok' }; }) : [] },
        { key: 'zf', name: '桌访 Agent', hue: 'cyan', status: ZF && !ZF.none ? 'ok' : 'wait', big: ZF && !ZF.none ? String(ZF.y.n) : '—', unit: ZF && !ZF.none ? `桌 · 昨晚桌访（${ZF.yDate.slice(5).replace('-', '/')}）` : (ZF && ZF.acct ? '桌 · 等第一次拉数据' : '桌 · 等录入桌访账号'), last: ZF && ZF.okAt ? `拉到 ${new Date(ZF.okAt + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ')}` : '—', next: '每天 7:30 后', up: '桌访 CEM 系统', down: '每天早上拉一次',
          sub: ZF && !ZF.none ? [['昨晚差评 / 中评', `${ZF.y.bad} / ${ZF.y.mid}`], ['近 7 天差评率', zpc(ZF.w.bad, ZF.w.n) + (ZF.p.n ? `（前 7 天 ${zpc(ZF.p.bad, ZF.p.n)}）` : '')], ['近 7 天新客占比', zpc(ZF.w.nw, ZF.w.n)], ['新客最多来自', ZF.ch.w.slice(0, 2).map(x => x[0]).join('、') || '—']] : [['状态', ZF && ZF.err ? '⚠️ ' + ZF.err.slice(0, 30) : '等数据']],
          kids: ZF && !ZF.none ? ZF.stores.filter(r => r.w).slice(0, 6).map(r => ({ name: r.store.replace(/^(深圳|广州|佛山|珠海|东莞|惠州)/, ''), note: `近7天 ${r.w.n} 桌 · 差评 ${r.w.bad}`, val: r.y ? `${r.y.n} 桌` : '昨晚没录', tone: !r.y ? 'warn' : r.w.n && r.w.bad / r.w.n > 0.08 ? 'bad' : 'ok' })) : [] }
      ],
      dyl: dylSum(),
      tuan: TU,
      zf: ZF,
      rv: RV,
      todos: shown.slice(0, 40), todoN: shown.filter(t => t.status === '待定').length, todoRaw: todos.filter(t => t.status === '待定').length, chan: { jg: chJg, oe: chOe }, partial: partial ? { got: reported, all: known } : null,
      stores: F.stores.map(r => ({ store: r.store, revenue: r.revenue, wow: r.wow, yoy: r.yoy ?? null, yoy7: r.yoy7 ?? null, bad: r.dpBad + r.mtBad + (r.wmBad || 0) + (r.dyBad || 0), dp: r.dpScore, mt: r.mtScore, wm: r.wmScore ?? null, dy: r.dyScore ?? null, dpBad: r.dpBad, mtBad: r.mtBad, wmBad: r.wmBad || 0, dyBad: r.dyBad || 0, dpPrev: r.dpScorePrev, mtPrev: r.mtScorePrev })),
      rules: { scoreMin: 4.5, minBy: Object.assign({ dp: null, mt: 4.5, wm: 4.5, dy: 4.5 }, cfg.scoreMinBy || {}), engXhs: 5, engDy: 3, minXhs: 1000, minDy: 3000, hotTimes: 2 },
      content: F.content, top7: F.top7 || [], hot: F.hot, tgt: F.tgt || null, ads: adsA ? { text: adsA.text, at: adsA.at, by: adsA.by } : null, deep: deepA ? { text: deepA.text, at: deepA.at, by: deepA.by } : null, pipe: pipe || null,
      missing: F.missing, brief: last ? last.text : '', briefAt: last ? last.at : 0,
      suggest: F.suggest, near: F.hot.filter(h => !F.suggest.includes(h) && !h.boosted).slice(0, 6), spend: [], notes: F.notes
    };
    return v;
  }

  const rdProxy = (req, res) => new Promise(ok => { const pr = http.request({ host: '127.0.0.1', port: rd.port, path: req.url, method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); r.on('end', ok); r.on('error', ok); }); pr.setTimeout(300e3, () => pr.destroy(new Error('超时'))); pr.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' }); res.end('<meta name="viewport" content="width=device-width"><p style="font:16px system-ui;padding:30px">研发中台正在启动，过一会儿再刷新。</p>'); } ok(); }); req.pipe(pr); });
  const server = http.createServer(async (req, res) => {
    res._gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    try {
      const u = new URL(req.url, 'http://x'); let p = u.pathname.replace(/^\/cockpit/, '') || '/';
      if (p.startsWith('/t/')) return await task(req, res, p);
      if (p === '/rd-int' || p.startsWith('/rd-int/')) { /* 研发中台进程只读拿爆品库：凭每次启动随机的内部口令，只给 q 和 img */ if (!rd || !rd.sec || req.headers['x-rd-secret'] !== rd.sec) return send(res, 403, '{"ok":false}'); const sub = p.slice(11); if (bplib && req.method === 'POST' && sub === 'kw') { /* 林总 12-14：研发中台「让插件去搜这个词」→ 爆品库手动词（照原来的慢节奏，不加量） */ let bd = ''; for await (const c of req) { bd += c; if (bd.length > 1e5) break; } const b = JSON.parse(bd || '{}'); return send(res, 200, JSON.stringify(bplib.setTaxo({ op: 'addKw', kw: String(b.kw || '').slice(0, 30), push: true }))); } if (bplib && req.method === 'POST' && sub === 'add') return await bpApi('add', req, res, u, send); /* 贴链接 → 爆品库「放一篇好帖子进来」 */ if (req.method !== 'GET' || !bplib || !(sub === 'q' || sub.startsWith('img/'))) return send(res, 404, '{"ok":false}'); return await bpApi(sub, req, res, u, send); }
      if ((p === '/rd' || p.startsWith('/rd/')) && rd) { if (p.startsWith('/rd/int/')) return send(res, 404, 'not found', 'text/plain'); return await rdProxy(req, res); } /* 研发中台（bot/rd/server.js，单独进程、独立登录） */
      if ((p === '/gl' || p.startsWith('/gl/')) && glweb) return await glweb.handle(req, res, p.slice(3) || '/', u); // 攻略平台（独立登录，见 lib/glweb.js）
      if (p.startsWith('/lib/') && ownlib) { // 插件「自家内容入库」/ 官方号同步（凭口令，允许从创作者后台页面直接提交）
        const cors = { 'access-control-allow-origin': req.headers.origin && /^https:\/\/(creator\.douyin\.com|channels\.weixin\.qq\.com)$/.test(req.headers.origin) ? req.headers.origin : 'null', 'access-control-allow-headers': 'content-type, x-rm-key', 'access-control-allow-methods': 'GET, POST' };
        if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain', cors);
        const sendc = (r, c, b, t, e) => send(r, c, b, t, Object.assign({}, cors, e || {}));
        const bossRead = req.method === 'GET' && /^\/lib\/(mkt\/(tables|rows|file|snap)|log|chatmsgs)$/.test(p) && verify(cookie(req), 'S') && !['mkt', 'ad'].includes(verify(cookie(req), 'S')); // 老板登录驾驶舱后，在同一浏览器里可只读营销表（不用口令）
        if (!bossRead && !ownlib.okKey(req.headers['x-rm-key'])) return sendc(res, 403, JSON.stringify({ ok: false, error: '入库口令不对' }));
        if (p === '/lib/ext/zip' && req.method === 'GET') { // 插件自动更新：代下 GitHub 上最新的代码包（电脑上的更新脚本来取）
          try { const buf = await require('./ghtok').zip(); /* 仓库改私密后要带 GitHub 令牌（ghtok.js，林总 12-11） */
            res.writeHead(200, { 'content-type': 'application/zip', 'content-length': buf.length, 'cache-control': 'no-store' }); return res.end(buf); } catch (e) { return sendc(res, 502, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/mkt/export' && exportTable) { try { return sendc(res, 200, JSON.stringify(await exportTable(String(u.searchParams.get('name') || '')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/mkt/file' && download) { // 代下飞书表格里的附件（图片）：只认飞书附件下载地址
          const fu = String(u.searchParams.get('u') || ''); if (!/^https:\/\/open\.feishu\.cn\/open-apis\/drive\/v1\/medias\/[A-Za-z0-9_-]+\/download/.test(fu)) return sendc(res, 400, JSON.stringify({ ok: false, error: '地址不对' }));
          try { const buf = await download(fu); res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': buf.length, 'cache-control': 'no-store' }); return res.end(buf); } catch (e) { return sendc(res, 502, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/mkt/tables' && core && core.mktTables) { try { return sendc(res, 200, JSON.stringify({ ok: true, tables: await core.mktTables() })); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/mkt/rows' && core && core.mktRows) { try { return sendc(res, 200, JSON.stringify(await core.mktRows(String(u.searchParams.get('name') || ''), +u.searchParams.get('days') || 0))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/mkt/write' && req.method === 'POST' && core && core.mktWrite) { let b = ''; for await (const c of req) { b += c; if (b.length > 5e6) break; } try { const j = JSON.parse(b || '{}'); return sendc(res, 200, JSON.stringify(await core.mktWrite(String(j.table || ''), j.rows, j.by))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/mkt/snap' && mktSnap) { try { return sendc(res, 200, JSON.stringify(await mktSnap(String(u.searchParams.get('date') || '')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/mkt/candidates' && req.method === 'POST' && core && core.mktCandidates) { let b = ''; for await (const c of req) { b += c; if (b.length > 3e6) break; } try { const j = JSON.parse(b || '{}'); return sendc(res, 200, JSON.stringify(await core.mktCandidates(j.rows, j.by))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/unreadable' && req.method === 'GET') return sendc(res, 200, JSON.stringify(await ownlib.unreadable()));
        if (p === '/lib/todo' && req.method === 'GET') return sendc(res, 200, JSON.stringify(Object.assign({ ok: true }, await ownlib.todo(u.searchParams.get('limit')), { stats: ownlib.stats() })));
        if (p === '/lib/note' && req.method === 'POST') { let b = ''; for await (const c of req) { b += c; if (b.length > 600000) return sendc(res, 413, '{"ok":false,"error":"太大"}'); } try { return sendc(res, 200, JSON.stringify(await ownlib.ingest(JSON.parse(b || '{}')))); } catch (e) { log('[内容库] 入库失败：' + e.message); return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 120) })); } }
        if (p === '/lib/market' && req.method === 'POST') { let b = ''; for await (const c of req) { b += c; if (b.length > 600000) return sendc(res, 413, '{"ok":false}'); } try { return sendc(res, 200, JSON.stringify(await ownlib.market(JSON.parse(b || '{}')))); } catch (e) { log('[同类爆款] 入库失败：' + e.message); return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 120) })); } }
        if (p === '/lib/market-seen' && req.method === 'GET') return sendc(res, 200, JSON.stringify({ ok: true, ids: ownlib.marketSeen() }));
        if (p === '/lib/latest' && req.method === 'GET') return sendc(res, 200, JSON.stringify(await brief.latestKind(String(u.searchParams.get('kind') || '经营复盘'))));
        if (p === '/lib/camp/create' && req.method === 'POST' && campaign) { let b = ''; for await (const c of req) { b += c; if (b.length > 500000) break; } const j = JSON.parse(b || '{}'); const r = await campaign.create(j.name, j.rows || []); campaign.crawl(r.table).catch(e => log('[链接追踪] 读取出错：' + e.message)); if (campaign.remember) campaign.remember(r.table); return sendc(res, 200, JSON.stringify(Object.assign({ ok: true }, r))); }
        if (p === '/lib/camp/status' && req.method === 'GET' && campaign) return sendc(res, 200, JSON.stringify(await campaign.status(String(u.searchParams.get('name') || ''))));
        if (p === '/lib/camp/list' && req.method === 'GET' && campaign) return sendc(res, 200, JSON.stringify({ ok: true, names: campaign.names ? campaign.names() : [] }));
        if (p === '/lib/camp/pending' && req.method === 'GET' && campaign) return sendc(res, 200, JSON.stringify({ ok: true, items: await campaign.pending(String(u.searchParams.get('name') || ''), u.searchParams.get('all') === '1') }));
        if (p === '/lib/camp/note' && req.method === 'POST' && campaign) { let b = ''; for await (const c of req) { b += c; if (b.length > 300000) break; } const j = JSON.parse(b || '{}'); try { return sendc(res, 200, JSON.stringify(await campaign.writeNote(String(j.name || ''), String(j.rec || ''), j.note, j.error))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 100) })); } }
        if (p === '/lib/log' && req.method === 'GET') { const q = String(u.searchParams.get('q') || ''); let t = ''; try { const fs2 = require('fs'), pth = require('path'); const f = pth.join(process.env.BOT_DATA_DIR || pth.join(__dirname, '..'), 'bot.log'); const st = fs2.statSync(f); const fd = fs2.openSync(f, 'r'); const len = Math.min(st.size, 400000); const b = Buffer.alloc(len); fs2.readSync(fd, b, 0, len, st.size - len); fs2.closeSync(fd); t = b.toString('utf8'); } catch (e) { t = 'ERR ' + e.message; } const lines = t.split('\n').filter(l => !q || l.includes(q)).slice(-40).map(l => l.slice(0, 300)); return sendc(res, 200, JSON.stringify({ lines })); }
        if (p === '/lib/camp/move' && req.method === 'POST' && campaign) { try { return sendc(res, 200, JSON.stringify(Object.assign({ ok: true }, await campaign.moveToMarketing(String(u.searchParams.get('name') || ''))))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/camp/crawl' && req.method === 'POST' && campaign) { const n = String(u.searchParams.get('name') || ''); campaign.crawl(n).catch(e => log('[链接追踪] 读取出错：' + e.message)); return sendc(res, 200, '{"ok":true}'); }
        if (p === '/lib/studio/covertest' && req.method === 'GET' && studio) { try { const b = await studio().coverTest(String(u.searchParams.get('store') || ''), String(u.searchParams.get('plan') || '')); return b ? sendc(res, 200, b, 'image/jpeg') : sendc(res, 200, JSON.stringify({ ok: false, error: require('./cover').error() || '没图' })); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/studio/coverize' && req.method === 'POST' && studio) { try { return sendc(res, 200, JSON.stringify(await studio().coverize(+u.searchParams.get('n') || 10))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/studio/tag' && req.method === 'POST' && studio) { try { return sendc(res, 200, JSON.stringify(await studio().tagLib(+u.searchParams.get('n') || 60, String(u.searchParams.get('store') || '')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/studio/libstats' && req.method === 'GET' && studio) { try { return sendc(res, 200, JSON.stringify(await studio().libStats())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/studio/rejudge' && req.method === 'POST' && studio) { try { return sendc(res, 200, JSON.stringify(await studio().rejudge())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/studio/importpai' && req.method === 'POST' && studio) { try { return sendc(res, 200, JSON.stringify(await studio().importPai(+u.searchParams.get('n') || 300))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/studio/import' && req.method === 'POST' && studio) { try { return sendc(res, 200, JSON.stringify(await studio().importLib(+u.searchParams.get('n') || 200))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/studio/dedupe' && req.method === 'POST' && studioDedupe) return sendc(res, 200, JSON.stringify(await studioDedupe()));
        if (p === '/lib/studio/setup' && req.method === 'POST' && studioSetup) { try { return sendc(res, 200, JSON.stringify(await studioSetup())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/create/last' && req.method === 'GET' && creatorLast) return sendc(res, 200, JSON.stringify(creatorLast()));
        if (p === '/lib/create' && req.method === 'POST' && creator) { try { return sendc(res, 200, JSON.stringify(await creator({ n: +u.searchParams.get('n') || 2, store: u.searchParams.get('store') || '' }))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/draft' && req.method === 'GET' && drafts) { const k = u.searchParams.get('kind'); const r = await (k === 'deep' ? drafts.deep() : drafts.annual()); return sendc(res, 200, JSON.stringify({ text: r.text, by: r.by, raw: r.raw, bad: r.bad })); }
        if (p === '/lib/annualfacts' && req.method === 'GET' && annualFacts) return sendc(res, 200, JSON.stringify(await annualFacts()));
        if (p === '/lib/rows' && req.method === 'GET' && rows) { try { return sendc(res, 200, JSON.stringify(await rows(String(u.searchParams.get('table') || ''), +u.searchParams.get('days') || 45))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/tgt/live/need' && tgtLive) return sendc(res, 200, JSON.stringify(tgtLive.need()));
        if (p === '/lib/tgt/live/ingest' && req.method === 'POST' && tgtLive) { let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { return sendc(res, 200, JSON.stringify(await tgtLive.ingest(JSON.parse(b || '{}')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/tgt/live' && req.method === 'GET' && tgtLive) return sendc(res, 200, JSON.stringify(Object.assign({ ok: true, digest: tgtLive.digest() }, tgtLive.today())));
        if (p === '/lib/tgt/need' && tgtNeed) return sendc(res, 200, JSON.stringify(tgtNeed(plugOf(req, u.searchParams.get('dev'), u.searchParams.get('v')))));
        if (p === '/lib/tgt/ingest' && req.method === 'POST' && tgtIngest) { let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { const j = JSON.parse(b); return (j.url || j.err) && tgtAuto ? sendc(res, 200, JSON.stringify(await tgtAuto(j, plugOf(req, j.dev, j.v)))) : sendc(res, 200, JSON.stringify(await tgtIngest(Buffer.from(j.b64, 'base64')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/adsweekly' && req.method === 'POST' && adsWeekly) { try { return sendc(res, 200, JSON.stringify(await adsWeekly())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/lastxlsx' && lastXlsx) { try { return sendc(res, 200, JSON.stringify(req.method === 'POST' ? await reingestLast(String(u.searchParams.get('q') || '')) : await lastXlsx(String(u.searchParams.get('q') || '')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/chatmsgs' && chatMsgs) { try { return sendc(res, 200, JSON.stringify(await chatMsgs(String(u.searchParams.get('q') || ''), +u.searchParams.get('pages') || 4, String(u.searchParams.get('chat') || '')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/movebase' && moveLibs) { try { return sendc(res, 200, JSON.stringify(req.method === 'POST' ? await moveLibs() : moveStatus())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/feedback' && feedbackList) return sendc(res, 200, JSON.stringify(feedbackList()));
        if (p === '/lib/rereaddaily' && rereadDaily) { try { return sendc(res, 200, JSON.stringify(await rereadDaily() || { ok: false })); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/chats' && chats) { try { return sendc(res, 200, JSON.stringify(await chats())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/hot' && req.method === 'GET' && core) return sendc(res, 200, JSON.stringify(Object.assign({ ok: true }, core.hot())));
        if (p === '/lib/dy/pending' && req.method === 'GET' && core) { try { return sendc(res, 200, JSON.stringify({ ok: true, items: (feat && !feat.on('pluginFill') ? [] : await core.dyPending(+u.searchParams.get('limit') || 5, { notes: (v => { const a = String(v || '').split('.').map(Number); return a.length === 3 && !a.some(isNaN) && (a[0] - 2 || a[1] - 33 || a[2] - 6) >= 0; })(u.searchParams.get('v')) /* 插件 2.33.6 起才会带版本号来；没带的是老插件，图文不派给它（见 core.dyPending） */ })) })); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/dy/fill' && req.method === 'POST' && core) { let b = ''; for await (const c of req) { b += c; if (b.length > 20000) break; } try { const j = JSON.parse(b); return sendc(res, 200, JSON.stringify(await core.dyFill(j.table, j.rec, j))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/xhs/noacct' && req.method === 'GET' && core) { try { return sendc(res, 200, JSON.stringify({ ok: true, items: (feat && !feat.on('pluginFill') ? [] : await core.noAcct(+u.searchParams.get('limit') || 5)) })); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/xhs/acct' && req.method === 'POST' && core) { let b = ''; for await (const c of req) { b += c; if (b.length > 20000) break; } try { const j = JSON.parse(b); return sendc(res, 200, JSON.stringify(await core.fillAcct(j.rec, j))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/tablemeta' && tableMeta) { try { return sendc(res, 200, JSON.stringify(await tableMeta(String(u.searchParams.get('name') || '')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        // 美团管家每日数据（插件早上在老板浏览器里查好交过来）
        if (p === '/lib/comments/word' && req.method === 'POST' && cmtlib) { try { return sendc(res, 200, JSON.stringify(await cmtlib.exportWord(String(u.searchParams.get('post') || '')))); } catch (e) { log('[评论采集] 导出 Word 出错：' + e.message); return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/comments/send-latest' && req.method === 'POST' && cmtlib) { try { return sendc(res, 200, JSON.stringify(await cmtlib.sendLatest())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/comments/ingest' && req.method === 'POST' && cmtlib) { let b = ''; for await (const c of req) { b += c; if (b.length > 24e6) break; } try { return sendc(res, 200, JSON.stringify(await cmtlib.ingest(JSON.parse(b || '{}')))); } catch (e) { log('[评论采集] 写表出错：' + e.message); return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/gj/need' && gj) return sendc(res, 200, JSON.stringify(gj.need(u.searchParams.get('force') === '1', plugOf(req, u.searchParams.get('dev'), u.searchParams.get('v')))));
        if (p === '/lib/gj/ingest' && req.method === 'POST' && gj) { let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { const j = JSON.parse(b || '{}'); const r = gj.ingest(j, plugOf(req, j.dev, j.v)); if (onGj) onGj(r, j).catch(e => log('[美团管家] 后续处理出错：' + e.message)); return sendc(res, 200, JSON.stringify(r)); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/jyb/need' && gj) return sendc(res, 200, JSON.stringify(gj.jybNeed(u.searchParams.get('force') === '1')));
        if (p === '/lib/jyb/ingest' && req.method === 'POST' && gj) { let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { const j = JSON.parse(b || '{}'); const r = gj.jybIngest(j); if (onGj) onGj(Object.assign({ jyb: true }, r), j).catch(e => log('[经营宝] 后续处理出错：' + e.message)); return sendc(res, 200, JSON.stringify(r)); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/tuan/need' && tuan) return sendc(res, 200, JSON.stringify(tuan.need(u.searchParams.get('force') === '1'))); // 团购 Agent：美团/点评团购商品（插件拉）
        if (p === '/lib/tuan/ingest' && req.method === 'POST' && tuan) { let b = ''; for await (const c of req) { b += c; if (b.length > 2e7) break; } try { const r = tuan.ingest(JSON.parse(b || '{}')); if (onGj) onGj(Object.assign({ tuan: true }, r), {}).catch(() => { }); cache && (cache.at = Math.min(cache.at, Date.now() - 4 * 60e3)); return sendc(res, 200, JSON.stringify(r)); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/dyl/need' && dyl) return sendc(res, 200, JSON.stringify(dyl.need(u.searchParams.get('force') === '1'))); // 抖音来客·生意经每日门店数据（插件拉）
        if (p === '/lib/dyl/ingest' && req.method === 'POST' && dyl) { let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { const r = dyl.ingest(JSON.parse(b || '{}')); if (onGj) onGj(Object.assign({ dyl: true }, r), {}).catch(() => { }); cache && (cache.at = Math.min(cache.at, Date.now() - 4 * 60e3)); return sendc(res, 200, JSON.stringify(r)); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/dprank/need' && dprank) return sendc(res, 200, JSON.stringify(dprank.need(u.searchParams.get('force') === '1', { key: String(u.searchParams.get('dev') || ''), v: String(u.searchParams.get('v') || '') }))); /* 点评热门榜排名（插件在经营参谋取数报表里拉，林总 12-18） */
        if (p === '/lib/dprank/ingest' && req.method === 'POST' && dprank) { let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { const j = JSON.parse(b || '{}'); return sendc(res, 200, JSON.stringify(dprank.ingest(j, { key: String(j.dev || ''), v: String(j.v || '') }))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message })); } }
        if (p === '/lib/tl/need' && tl) return sendc(res, 200, JSON.stringify(tl.need({ dev: u.searchParams.get('dev'), v: u.searchParams.get('v') }))); /* 投流 Agent：插件只读聚光大盘出价（只读登记在「投放中」的计划的词；开关 tlAgent 关着就不读） */
        if (p === '/lib/tl/ingest' && req.method === 'POST' && tl) { let b = ''; for await (const c of req) { b += c; if (b.length > 2e6) break; } try { return sendc(res, 200, JSON.stringify(tl.ingest(JSON.parse(b || '{}')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
        if (p === '/lib/xhskw/need' && xhskw) return sendc(res, 200, JSON.stringify(xhskw.need(u.searchParams.get('force') === '1'))); // 小红书品牌词搜索量（插件在聚光关键词工具里读）
        if (p === '/lib/xhskw/ingest' && req.method === 'POST' && xhskw) { let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { return sendc(res, 200, JSON.stringify(xhskw.ingest(JSON.parse(b || '{}')))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message })); } }
        if (p === '/lib/dailycheck' && req.method === 'GET' && dailyCheck) return sendc(res, 200, JSON.stringify(await dailyCheck()));
        // 数据库核对：每家店在飞书和本地库里的行数、日期范围、营业额合计，逐店对比
        if (p.startsWith('/lib/gl/') && glib) { // 攻略平台 · 夜间爆款采集（插件）
          const body = async () => { let b = ''; for await (const c of req) { b += c; if (b.length > 4e6) break; } return JSON.parse(b || '{}'); };
          try {
            if (p === '/lib/gl/need') return sendc(res, 200, JSON.stringify(glib.need(u.searchParams.get('dev'), u.searchParams.get('name'))));
            if (p === '/lib/gl/list' && req.method === 'POST') return sendc(res, 200, JSON.stringify(glib.list(await body())));
            if (p === '/lib/gl/ingest' && req.method === 'POST') return sendc(res, 200, JSON.stringify(await glib.ingest(await body())));
            if (p === '/lib/gl/blocked' && req.method === 'POST') return sendc(res, 200, JSON.stringify(glib.blocked(await body())));
            if (p === '/lib/gl/round' && req.method === 'POST') return sendc(res, 200, JSON.stringify(glib.roundDone(await body())));
            if (p === '/lib/gl/seedfail' && req.method === 'POST') return sendc(res, 200, JSON.stringify(glib.seedFail(await body())));
            if (p === '/lib/gl/seedfetch') return sendc(res, 200, JSON.stringify(await glib.seedFetch(true)));
            if (p === '/lib/gl/status') return sendc(res, 200, JSON.stringify(glib.status()));
          } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); }
        }
        if (p.startsWith('/lib/bp/') && bplib) return await bpApi(p.slice(8), req, res, u, sendc); // 爆品库（插件）
        if (p === '/lib/oe/status' && req.method === 'GET' && oeStatus) return sendc(res, 200, JSON.stringify({ ok: true, apps: oeStatus() })); // 巨量本地推授权状态（不含令牌）
        if (p === '/lib/jg/status' && req.method === 'GET' && jgStatus) return sendc(res, 200, JSON.stringify({ ok: true, apps: jgStatus() })); // 聚光授权状态（不含令牌）
        if (p === '/lib/dbcheck' && req.method === 'GET' && dbCheck) { try { return sendc(res, 200, JSON.stringify(await dbCheck())); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        // 可归档统计：库里已有 + 核对一致 + 日期早于 N 天（默认 120）的飞书行，只统计不删除
        if (p === '/lib/archivable' && req.method === 'GET' && archivable) { try { return sendc(res, 200, JSON.stringify(await archivable(+u.searchParams.get('days') || 120))); } catch (e) { return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 300) })); } }
        if (p === '/lib/export' && req.method === 'GET' && exporter) return sendc(res, 200, JSON.stringify(await exporter()));
        if (p === '/lib/official/need' && official && official.need) return sendc(res, 200, JSON.stringify(official.need(String(u.searchParams.get('platform') || ''), String(u.searchParams.get('account') || ''))));
        if (p === '/lib/official' && req.method === 'POST' && official) { let b = ''; for await (const c of req) { b += c; if (b.length > 4e6) return sendc(res, 413, '{"ok":false,"error":"太大"}'); } try { return sendc(res, 200, JSON.stringify(await official.sync(JSON.parse(b || '{}')))); } catch (e) { log('[官方号] 同步失败：' + e.message); return sendc(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 120) })); } }
        return sendc(res, 404, '{}');
      }
      // 公开页：抖音开放平台「应用官网」介绍页 + 网页授权回调（用户扫码授权后跳回这里）
      if (p === '/about') return send(res, 200, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>粤迹账号数据助手</title><style>body{font:16px/1.75 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:720px;margin:0 auto;padding:32px 20px;color:#1f2329;background:#fff}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:28px 0 6px}.sub{color:#646a73;margin:0 0 20px}ul{padding-left:20px}footer{margin-top:40px;padding-top:16px;border-top:1px solid #eee;color:#8f959e;font-size:13px}a{color:#3370ff}</style></head><body>
<h1>粤迹账号数据助手</h1><p class="sub">广州粤迹引力传媒有限公司 · 服务 YES也是大排档、粤迹·岭南家宴 的内部内容运营工具</p>
<p>粤迹账号数据助手（原名禧聚内容数据助手）由广州粤迹引力传媒有限公司开发运营，是禧聚餐饮旗下门店（YES也是大排档、粤迹·岭南家宴）的内部运营工具，帮助运营同事统一查看品牌官方抖音账号与门店矩阵账号的作品数据，复盘哪些内容更受顾客欢迎，改进门店的内容创作。</p>
<h2>主要功能</h2><ul><li>账号授权后，按日汇总已发布作品的播放、点赞、评论、分享等数据</li><li>把作品数据写入团队的飞书多维表格，生成每周内容复盘</li><li>按门店、内容类型对比表现，给出选题和拍摄建议</li></ul>
<h2>使用对象</h2><p>仅供禧聚餐饮内部运营人员使用；只读取主动授权账号自己发布的作品数据，不读取粉丝个人信息，不发布、不修改任何内容。</p>
<h2>访问说明</h2><p>本页是公开的产品介绍页，无需登录即可访问。工具后台只开放给公司内部运营人员，不对外注册。</p>
<h2>授权与数据</h2><p>账号所有者在抖音授权页确认后才会读取数据，可随时在抖音「设置 → 账号与安全 → 授权管理」中取消授权。数据仅用于内部内容复盘，不对外提供。</p>
<footer>© 广州粤迹引力传媒有限公司 · <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener">粤ICP备2026162066号-1</a></footer></body></html>`, 'text/html; charset=utf-8');
      if (p === '/dy/callback') { // 抖音网页授权回调：先记下授权码，后续换取令牌
        const code = String(u.searchParams.get('code') || ''), state = String(u.searchParams.get('state') || ''), scopes = String(u.searchParams.get('scopes') || '');
        if (code && typeof onDyAuth === 'function') { try { await onDyAuth({ code, state, scopes }); } catch (e) { log('[抖音授权] 处理出错：' + e.message); } }
        return send(res, 200, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>授权结果</title><div style="font:17px/1.7 -apple-system,'PingFang SC',sans-serif;padding:40px 24px;text-align:center">${code ? '✅ 授权成功，可以关掉这个页面了。<br><span style="color:#888;font-size:14px">机器人稍后会开始同步这个抖音号的作品数据</span>' : '⚠️ 没有收到授权，请回到抖音授权页重新点「同意授权」'}</div>`, 'text/html; charset=utf-8');
      }
      if (p === '/oe/callback') { // 巨量引擎开放平台（本地推）授权回调：auth_code 10 分钟内换令牌（bot/lib/oe.js）
        const code = String(u.searchParams.get('auth_code') || ''), state = String(u.searchParams.get('state') || '');
        let ok = false; if (code && typeof onOeAuth === 'function') { try { ok = !!(await onOeAuth({ code, state })).ok; } catch (e) { log('[巨量授权] 处理出错：' + e.message); } }
        return send(res, 200, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>巨量授权结果</title><div style="font:17px/1.7 -apple-system,'PingFang SC',sans-serif;padding:40px 24px;text-align:center">${ok ? '✅ 巨量授权成功，可以关掉这个页面了。<br><span style="color:#888;font-size:14px">机器人已私聊林总授权结果</span>' : code ? '⚠️ 收到了授权，但换令牌没成功，机器人已私聊林总原因。' : '这是巨量（本地推、抖+）的授权回调地址，授权时会自动跳到这里。'}</div>`);
      }
      if (p === '/xhs/callback') { // 小红书聚光授权回调：auth_code 10 分钟内换令牌（bot/lib/jg.js）
        const code = String(u.searchParams.get('auth_code') || u.searchParams.get('code') || ''), state = String(u.searchParams.get('state') || '');
        let ok = false; if (code && typeof onJgAuth === 'function') { try { ok = !!(await onJgAuth({ code, state })).ok; } catch (e) { log('[聚光授权] 处理出错：' + e.message); } }
        return send(res, 200, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>聚光授权结果</title><div style="font:17px/1.7 -apple-system,'PingFang SC',sans-serif;padding:40px 24px;text-align:center">${ok ? '✅ 聚光授权成功，可以关掉这个页面了。<br><span style="color:#888;font-size:14px">机器人已私聊林总授权结果</span>' : code ? '⚠️ 收到了授权，但换令牌没成功，机器人已私聊林总原因。' : '⚠️ 没有收到授权，请回到授权页重新点「确认授权」'}</div>`, 'text/html; charset=utf-8');
      }
      if (p === '/logout') return send(res, 302, '', 'text/plain', { location: base + 'login', 'set-cookie': 'xck2=; Path=/cockpit/; Max-Age=0; HttpOnly; Secure; SameSite=Lax' });
      if (p === '/login' && req.method === 'GET') {
        const st = u.searchParams.get('s'); const H = 'text/html; charset=utf-8';
        if (st) { const role = verify(st, 'P') ? 'boss' : verify(st, 'Q') ? 'ops' : verify(st, 'M') ? 'mkt' : verify(st, 'D') ? 'ad' : ''; if (!role || usedSetup.has(st)) return send(res, 403, shell('链接失效', '<h1>设置链接已失效</h1><p>链接 30 分钟内有效、只能用一次。请让林总在飞书「经营日报」群重新发一个设置链接。</p>'), H); return send(res, 200, setPage(st, '', role), H); }
        return send(res, 200, loginPage(u.searchParams.get('t') ? '旧的登录链接已停用，请用账号密码登录。' : '', u.searchParams.get('next') === 'ops' ? 'ops' : ''), H);
      }
      if (p === '/login' && req.method === 'POST') {
        const H = 'text/html; charset=utf-8', ip = ipOf(req), now = Date.now(); const f = (fails.get(ip) || []).filter(t => now - t < 15 * 60e3); fails.set(ip, f);
        if (f.length >= 5) { log(`[驾驶舱] 登录失败次数过多，暂时锁定 ${ip}`); return send(res, 429, loginPage('输错太多次，请 15 分钟后再试。'), H); }
        const b = await form(req);
        if (!PASS && !OPS && !MKT && !AD) return send(res, 200, loginPage('还没有设置密码。'), H);
        const chk = A => !!A && String(b.user || '').trim() === A.user && crypto.timingSafeEqual(Buffer.from(hashPw(b.pass || '', A.salt), 'hex'), Buffer.from(A.hash, 'hex'));
        const role = chk(PASS) ? 'boss' : (OPS && OPS.users.some(chk)) ? 'ops' : (MKT && MKT.users.some(chk)) ? 'mkt' : (AD && AD.users.some(chk)) ? 'ad' : '';
        if (!role) { f.push(now); log(`[驾驶舱] 登录失败（${ip}，第 ${f.length} 次）`); return send(res, 401, loginPage('账号或密码不对。'), H); }
        fails.delete(ip); log(`[驾驶舱] ${role === 'ops' ? '运营副总' : role === 'mkt' ? '营销部' : role === 'ad' ? '投流' : '老板'}账号登录成功（${ip}）`); return send(res, 302, '', 'text/plain', { location: base + (b.next === 'ops' && role !== 'mkt' && role !== 'ad' ? 'ops' : ''), 'set-cookie': sessCookie(role === 'ops' ? 'ops' : role === 'mkt' ? 'mkt' : role === 'ad' ? 'ad' : (bossId() || 'boss')) });
      }
      if (p === '/setpass' && req.method === 'POST') {
        const H = 'text/html; charset=utf-8'; const b = await form(req); const isAd = !verify(b.s, 'P') && !verify(b.s, 'Q') && !verify(b.s, 'M') && !!verify(b.s, 'D'); const isMkt = !verify(b.s, 'P') && !verify(b.s, 'Q') && !!verify(b.s, 'M'); const isOps = !verify(b.s, 'P') && !!verify(b.s, 'Q'); const who = isAd ? 'ad' : isMkt ? 'mkt' : isOps ? 'ops' : verify(b.s, 'P'); const role = isAd ? 'ad' : isMkt ? 'mkt' : isOps ? 'ops' : 'boss';
        if (!who || usedSetup.has(b.s)) return send(res, 403, shell('链接失效', '<h1>设置链接已失效</h1><p>请在飞书「经营日报」群发「重设驾驶舱密码」拿新链接。</p>'), H);
        const user = String(b.user || '').trim(), pass = String(b.pass || '');
        if (user.length < 2 || user.length > 30) return send(res, 200, setPage(b.s, '账号 2–30 个字。', role), H);
        const taken = [PASS && PASS.user, ...((OPS && OPS.users) || []).map(x => x.user), ...((MKT && MKT.users) || []).map(x => x.user), ...((AD && AD.users) || []).map(x => x.user)].filter(Boolean); const mine = isAd ? ((AD && AD.users) || []).map(x => x.user) : isMkt ? ((MKT && MKT.users) || []).map(x => x.user) : isOps ? ((OPS && OPS.users) || []).map(x => x.user) : [PASS && PASS.user]; if (taken.includes(user) && !mine.includes(user)) return send(res, 200, setPage(b.s, '这个账号名已经被占用，换一个。', role), H);
        if (pass.length < 8) return send(res, 200, setPage(b.s, '密码至少 8 位。', role), H);
        if (pass !== b.pass2) return send(res, 200, setPage(b.s, '两次输入的密码不一样。', role), H);
        const salt = crypto.randomBytes(16).toString('hex'); const rec = { user, salt, hash: hashPw(pass, salt), at: Date.now() };
        const opsNext = isOps ? { users: ((OPS && OPS.users) || []).filter(x => x.user !== user).concat([rec]) } : null; const mktNext = isMkt ? { users: ((MKT && MKT.users) || []).filter(x => x.user !== user).concat([rec]) } : null; const adNext = isAd ? { users: ((AD && AD.users) || []).filter(x => x.user !== user).concat([rec]) } : null; try { fs.writeFileSync(isAd ? AD_F : isMkt ? MKT_F : isOps ? OPS_F : PASS_F, JSON.stringify(isAd ? adNext : isMkt ? mktNext : isOps ? opsNext : rec), { mode: 0o600 }); } catch (e) { log('[驾驶舱] 保存密码失败：' + e.message); return send(res, 500, setPage(b.s, '保存失败，请稍后再试。', role), H); }
        if (isAd) AD = adNext; else if (isMkt) MKT = mktNext; else if (isOps) OPS = opsNext; else PASS = rec;
        usedSetup.add(b.s); log(`[驾驶舱] 已设置${isAd ? '投流' : isMkt ? '营销部' : isOps ? '运营副总' : '老板'}账号密码`); return send(res, 302, '', 'text/plain', { location: base, 'set-cookie': sessCookie(who) });
      }
      const who = verify(cookie(req), 'S');
      const mktCall = async () => { if (!mktApi || !mktApi.handle) return send(res, 404, JSON.stringify({ error: '没有这个接口' })); try { const r = await mktApi.handle(p.slice(7), u, { tuan, zf, dyl, xhskw, jybDay: gj && gj.jybDay, links: who === 'ad' /* 「三天爆文帖」那份名单（ranks 的 d3）每条带上原帖链接、小红书合作码：林总 12-18 只说给投流账号（David）；营销部、老板照旧不带。老板页要用时改成 who !== 'mkt'，页面收到链接就会自己画出来（老板页选整月时爆文帖用的是 month 那份，bot/mkt/api.js 的 ranks 里要一起带） */, rows: (n, days) => { if (!['小红书矩阵号-数据', '抖音-矩阵号-数据', '抖音-素人号-数据'].includes(n) || !core || !core.mktRows) throw new Error('这张表营销部接口读不了'); return core.mktRows(n, days); }, gl: m => (glweb && glweb._t && glweb._t.progress ? { w: glweb._t.progress(m, 'writer'), ai: glweb._t.progress(m), plat: glweb._t.platStat ? glweb._t.platStat(m) : null, writers: glweb._t.writerStat ? glweb._t.writerStat(m) : null } : null) /* 攻略平台本月进度（只读）：写手稿看板 + AI 稿 */, facts: async () => lastFacts || await brief.facts().then(f => (lastFacts = f)) }); return send(res, 200, JSON.stringify(r == null ? { error: '没有这个接口' } : r)); } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: String(e.message || e).slice(0, 200) })); } }; /* 营销部那套只读接口（bot/mkt/api.js）：营销部账号和老板都走这一句（12-09 老板驾驶舱的内容、投放详情也用它，运营账号不给） */
      if (who === 'mkt') { /* 营销部：首页给 mkt.html；接口只放 MKT_OK 里的，其余一律 403（老板的驾驶舱、运营驾驶舱、待拍板都动不了） */
        if (p === '/' || p === '/index.html' || p === '/mkt' || p === '/mkt/') { let h = null; try { h = fs.readFileSync(path.join(MKT_DIR, 'index.html')); } catch (e) { } if (!h) return send(res, 503, '营销部驾驶舱页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); return send(res, 200, '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex"><style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}</style></head><body>' + h + '</body></html>', 'text/html; charset=utf-8'); }
        if (!MKT_OK(p) || req.method !== 'GET') return send(res, 403, JSON.stringify({ error: '营销部账号看不了这个' }));
        if (p === '/api/state') { const v = await state(); const sv = Object.assign({}, v, { agents: (v.agents || []).filter(a => a.key !== 'rep' && a.key !== 'biz'), todos: [], todoN: 0, todoRaw: 0, rv: null, stores: [], missing: [], partial: null, brief: '', deep: null, notes: null, loop: null, role: 'mkt' }); /* 营业额（经营 Agent、各店营业额、简报原文、深度分析）不给营销部（林总 12-08） */ if (sv.ceo && sv.ceo.say) sv.ceo = Object.assign({}, sv.ceo, { say: String(sv.ceo.say).split(/(?<=[；。])/).filter(x => !/评分|差评|口碑|中评|营业额|日报|实收|营收/.test(x)).join('').replace(/^；/, '').replace(/；$/, '。') || `昨天发布内容 ${((v.agents || []).find(a => a.key === 'content') || {}).big || '—'} 条。` }); return send(res, 200, JSON.stringify(sv)); }
        if (p.startsWith('/api/m/')) return mktCall();
      }
      const wrapPage = h => '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex"><style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}</style></head><body>' + h + '</body></html>';
      if (p === '/demo' || p.startsWith('/demo/')) { /* 演示版驾驶舱（林总 12-10，拍 IP 录屏、给客户看）：不用登录；页面和真的同一份，数据全是 bot/lib/demo*.js 编的（那里一律不读真实数据），写的操作一律假装成功 */
        if (p === '/demo') return send(res, 302, '', 'text/plain', { location: base + 'demo/' });
        if (p.startsWith('/demo/api/')) { let out; try { out = require('./demo').api(p.slice(5), Object.fromEntries(u.searchParams), req.method); } catch (e) { log('[演示] ' + p + ' 出错：' + e.message); out = { ok: false, error: '演示数据出错' }; } return send(res, 200, JSON.stringify(out)); }
        const fix = h => require('./demo').page(h); /* 换链接、换写死的品牌名、拦住写操作：都在 bot/lib/demo.js */
        if (p === '/demo/' || p === '/demo/index.html') { const h = page('index.html'); if (!h) return send(res, 503, '演示页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); return send(res, 200, wrapPage(require('./demo').page(h, { caseBtn: true })), 'text/html; charset=utf-8'); }
        if (p === '/demo/case' || p === '/demo/case/') { const h = page('case.html'); if (!h) return send(res, 503, '演示页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); return send(res, 200, require('./demo').casePage(h), 'text/html; charset=utf-8'); } /* EP03 案例链路（12-15） */
        if (p === '/demo/ops' || p === '/demo/ops/') { const h = page('ops.html'); if (!h) return send(res, 503, '演示页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); return send(res, 200, wrapPage(fix(h)), 'text/html; charset=utf-8'); }
        return send(res, 404, '{}');
      }
      if (who === 'ad') { /* 投流账号（David）：首页 = 老板驾驶舱同一个页面带 ROLE='ad'（只摆内容、投放、桌访）；接口只放 AD_OK 里的，其余一律 403 */
        if (p === '/' || p === '/index.html') { const h = page('index.html'); if (!h) return send(res, 503, '投流驾驶舱页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); return send(res, 200, wrapPage('<script>window.ROLE="ad"</script>' + h), 'text/html; charset=utf-8'); }
        if (!AD_OK(p) || req.method !== 'GET') return send(res, 403, JSON.stringify({ error: '投流账号看不了这个' }));
        if (p === '/api/state') { const v = await state(); const sv = Object.assign({}, v, { agents: (v.agents || []).filter(a => ['content', 'ads', 'zf', 'tuan'].includes(a.key)), todos: [], todoN: 0, todoRaw: 0, rv: null, stores: [], missing: [], partial: null, brief: '', deep: null, notes: null, loop: null, role: 'ad' }); { const F = lastFacts || await brief.facts().then(f => (lastFacts = f)).catch(() => null); const LK = (F && F._lk) || {}; const lk = L => (L || []).map(h => Object.assign({ url: '', code: '' }, h, LK[[h.plat, h.acc, h.title, h.date].join('|')] || {})); sv.suggest = lk(sv.suggest); sv.near = lk(sv.near); sv.hot = lk(sv.hot); } /* 值得投的内容带上链接、合作码（老板页 12-16 也加了，在下面 /api/state 那里） */ sv.ceo = Object.assign({}, sv.ceo || {}, { say: String((sv.ceo && sv.ceo.say) || '').split(/(?<=[；。])/).filter(x => !/评分|差评|口碑|中评|营业额|日报|实收|营收|团购/.test(x)).join('').replace(/^；/, '').replace(/；$/, '。') || `昨天发布内容 ${((v.agents || []).find(a => a.key === 'content') || {}).big || '—'} 条。` }); return send(res, 200, JSON.stringify(sv)); } /* 营业额、口碑、团购 Agent 都不给 */
        if (p.startsWith('/api/m/')) return mktCall();
      } /* 投流账号的 content / ads / adfx / zf 走下面老板那几句（adfx 里不给营业额） */
      if ((p === '/' && who === 'ops') || p === '/ops' || p === '/ops/') { if (!who) return send(res, 302, '', 'text/plain', { location: base + 'login?next=ops' }); const h = page('ops.html'); if (!h) return send(res, 503, '运营驾驶舱页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); return send(res, 200, wrapPage(h), 'text/html; charset=utf-8'); }
      if (p === '/tijian' || p === '/tijian/') { if (!who) return send(res, 302, '', 'text/plain', { location: base + 'login' }); const h = page('tijian.html'); if (!h) return send(res, 503, '页面更新中', 'text/plain; charset=utf-8'); return send(res, 200, wrapPage(h), 'text/html; charset=utf-8'); } // 门店营销体检报告·演示样板（林总 12-01 拍视频用，全是演示数据）
      if (p === '/' || p === '/index.html') { const h = page('index.html'); if (!h) return send(res, 503, '驾驶舱页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); if (!who) return send(res, 302, '', 'text/plain', { location: base + 'login' }); return send(res, 200, '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex"><style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}</style></head><body>' + h + '</body></html>', 'text/html; charset=utf-8'); }
      /* 投流 Agent（林总 12-18）：页面 /cockpit/tl、接口 /cockpit/api/tl/* 只老板；运营 403；营销部、投流账号在前面 MKT_OK / AD_OK 那里就挡掉了（这里再挡一遍） */
      if (p === '/tl' || p === '/tl/' || p === '/tl/data' || p === '/tl/watch') { if (!who) return send(res, 302, '', 'text/plain', { location: base + 'login' }); if (who === 'ops' || who === 'mkt' || who === 'ad') return send(res, 403, '这是老板的页面', 'text/plain; charset=utf-8'); const h = page(p === '/tl/data' ? 'tl-data.html' : p === '/tl/watch' ? 'tl-watch.html' : 'tl.html'); if (!h) return send(res, 503, '投流 Agent 页面还在更新，请 5 分钟后再刷新', 'text/plain; charset=utf-8'); return send(res, 200, wrapPage(h), 'text/html; charset=utf-8'); } /* 12-18 夜：/tl 是照课程走的主线页；原来那版（每家店的抖音、小红书看板 + 台账全表）挪到 /tl/data */
      if (p.startsWith('/api/tl/')) { if (!who) return send(res, 401, JSON.stringify({ error: '需要登录' })); if (who === 'ops' || who === 'mkt' || who === 'ad') return send(res, 403, JSON.stringify({ error: '只老板' })); if (!tl) return send(res, 503, JSON.stringify({ error: '投流 Agent 还没起来' })); const sub = p.slice(8); if (sub === 'watch' && req.method === 'GET') { try { return send(res, 200, JSON.stringify(require('./tlwatch').watch({ tl, oe, tgtLive, jgd }))); } catch (e) { log('[投流Agent] 盯盘页出错：' + e.message); return send(res, 200, JSON.stringify({ ok: false, error: String(e.message || e).slice(0, 200) })); } } /* 盯盘页（12-19）：推广通、本地推自动读到的今天的数 + 投流档案里登记的，全部照课程规则亮灯，只读 */ if (sub === 'board' && req.method === 'GET') { try { return send(res, 200, JSON.stringify(await require('./tlboard').board(Object.fromEntries(u.searchParams), { dyl, oe, jgd, xhskw, rows: (n, d) => core && core.mktRows ? core.mktRows(n, d) : Promise.reject(new Error('读不了飞书')) }))); } catch (e) { log('[投流Agent] 看板出错：' + e.message); return send(res, 200, JSON.stringify({ ok: false, error: String(e.message || e).slice(0, 200) })); } } const GET = ['schema', 'list', 'count', 'c', 'course']; if (GET.includes(sub) !== (req.method === 'GET')) return send(res, 405, JSON.stringify({ error: '请求方式不对' })); let body = {}; if (req.method === 'POST') { let b = ''; for await (const c of req) { b += c; if (b.length > 4e6) break; } try { body = JSON.parse(b || '{}'); } catch (e) { return send(res, 400, JSON.stringify({ error: '格式不对' })); } } try { return send(res, 200, JSON.stringify(await tl.api(sub, Object.fromEntries(u.searchParams), body, { probe: tlProbe }))); } catch (e) { log('[投流Agent] 接口出错：' + e.message); return send(res, 200, JSON.stringify({ ok: false, error: String(e.message || e).slice(0, 200) })); } }
      if (!who) return send(res, 401, JSON.stringify({ error: '需要登录' }));
      if (p.startsWith('/api/m/')) { if (who === 'ops' || req.method !== 'GET') return send(res, 403, JSON.stringify({ error: '只老板' })); return mktCall(); } /* 老板驾驶舱的内容、投放详情用营销部那套只读接口（12-09）；运营账号不给 */
      if (p === '/api/ops' && req.method === 'GET' && ops) { const q = k => String(u.searchParams.get(k) || ''), ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d); const from = ok(q('from')) ? q('from') : (ok(q('date')) ? q('date') : ''), to = ok(q('to')) ? q('to') : from, mode = ['day', 'week', 'month', 'custom'].includes(q('mode')) ? q('mode') : ''; try { const day = from ? ops.rangeData(from, to, mode || (from === to ? 'day' : 'custom')) : ops.dailyData(); const n = Math.round((Date.parse(day.to) - Date.parse(day.from)) / 864e5) + 1; return send(res, 200, JSON.stringify({ ok: true, role: who === 'ops' ? 'ops' : 'boss', day, trend: ops.trend(Math.min(Math.max(n, +u.searchParams.get('days') || 35), 120), day.to), gj: gj ? gj.status() : null, last: onGj && onGj.lastTexts ? onGj.lastTexts() : {} })); } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
      // 老板在自己浏览器里手动推一次团购数据（Claude 帮拉时用）：只老板、必须带 x-rm-push 头（别的网站跨站发不了这个头）
      if (p === '/api/tuan/push' && req.method === 'POST') { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '只老板' })); if (req.headers['x-rm-push'] !== '1') return send(res, 400, JSON.stringify({ error: 'bad' })); let b = ''; for await (const c of req) { b += c; if (b.length > 2e7) break; } try { const j = JSON.parse(b || '{}'); const r = j.src === 'dy' ? dyl.ingest(j.data || {}) : tuan.ingest(j.data || {}); cache && (cache.at = Math.min(cache.at, Date.now() - 4 * 60e3)); return send(res, 200, JSON.stringify(r)); } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
      /* 搜阅比（林总 12-18）：小红书品牌词搜索量 ÷ 我们自己笔记的小眼睛，按周 / 按月。只老板：运营 403；营销部、投流账号在前面 MKT_OK / AD_OK 那里就挡掉了 */
      if (p === '/api/syb' && req.method === 'GET') { if (who === 'ops' || who === 'mkt' || who === 'ad') return send(res, 403, JSON.stringify({ error: '只老板' })); try { const S = require('./syb'); if (!xhskw) return send(res, 200, JSON.stringify({ ok: false, error: '小红书品牌词数据没接上' })); const st = xhskw.status(); if (!st.last) return send(res, 200, JSON.stringify({ ok: true, none: true, err: st.err })); if (!core || !core.mktRows) return send(res, 200, JSON.stringify({ ok: false, error: '读不了飞书的小红书表' })); const notes = await S.getNotes(() => core.mktRows('小红书矩阵号-数据', 130)); const R = S.syb({ notes, day: xhskw.day, last: st.last, first: S.add(S.bjDate(Date.now()), -129), unit: u.searchParams.get('unit') }); return send(res, 200, JSON.stringify(R)); } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: String(e.message || e).slice(0, 200) })); } }
      if ((p === '/api/biz' || p === '/api/content' || p === '/api/ads' || p === '/api/adfx') && req.method === 'GET') { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '只老板' })); const from = String(u.searchParams.get('from') || ''), to = String(u.searchParams.get('to') || '');
        try { if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new Error('日期不对'); const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; if (days > 120) throw new Error('最多选 120 天');
          const ad = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10); const cmp = cmpOf(u); const pf = cmp ? cmp[0] : ad(from, -days), pt = cmp ? cmp[1] : ad(from, -1); const base = { ok: true, from, to, days, pf, pt };
          if (p === '/api/biz') { // 经营：营业额、堂食外卖、开台、各店，和上一段（同样天数）、去年同期比
            /* 12-16 林总：直接选门店、选月份。store=店名 → 合计、每天、菜只算这家（每家店的列表照旧全给，看得出排第几）；mode=month（整月，或这个月到昨天）→ 同比按去年同一个月（不是往前 364 天），上个月那段由页面用 cf/ct 传 */
            const mon = u.searchParams.get('mode') === 'month' && from.slice(8) === '01' && from.slice(0, 7) === to.slice(0, 7), moEnd = mon && ad(to, 1).slice(8) === '01';
            const C = ops.rangeData(from, to, mon ? 'month' : from === to ? 'day' : 'custom', cmp ? [pf, pt] : null), has = (C.rows || []).filter(r => !r.missing);
            const s0 = String(u.searchParams.get('store') || ''), sf = (C.rows || []).some(r => r.store === s0) ? s0 : '', sk = sf ? (ops.STORES || []).find(x => sf.includes(x)) || sf : '', L = sf ? has.filter(r => r.store === sf) : has;
            /* 人均、桌均：开台和人数只有美团管家有。一段里只有几天有管家数时（比如 10 月前半月只有门店日报），只拿有管家数的那几天的堂食去除，不然整月堂食除半个月人数会虚高。只改老板这页，运营驾驶舱和日报照旧 */
            const pg = (r, n, v) => r.gjN && r.gjN < r.n && n ? r.gDine / n : v;
            const rows = has.map(r => ({ store: r.store, total: r.total, dine: r.dine, takeout: r.takeout, tables: r.tables, guests: r.guests, flip: r.flip, perCap: pg(r, r.guests, r.perCap), tableAvg: pg(r, r.tables, r.tableAvg), wow: r.c && r.c.total ? r.c.total.wow : null, yoy: r.c && r.c.total ? r.c.total.yoy : null, n: r.n, refundAmt: r.refundAmt, giftAmt: r.giftAmt, loss: r.loss }));
            const tr = ops.trend(Math.min(days, 92), to).map(o => { const v = Object.entries(o).filter(([k]) => k !== 'date' && (!sf || k === sk)).map(([, x]) => x); return { d: o.date, t: v.some(x => x != null) ? v.reduce((t, x) => t + (x || 0), 0) : null }; }); /* t = null：那天一家店的数都没有 */
            const one = sf ? rows.find(r => r.store === sf) || { total: 0, dine: 0, takeout: 0 } : C.T, T = { total: one.total, dine: one.dine, takeout: one.takeout, tables: one.tables, guests: one.guests, wow: one.wow == null ? null : one.wow, yoy: one.yoy == null ? null : one.yoy };
            /* avg = 平均每天（每家店按自己有数的天数平均，再加起来）：大月小月、有几天没收到数，都不影响比较。gd = 有开台和人数的天数：要看美团管家的数，以前的月份只有门店日报，没有 */
            const per = (t, n) => n ? t / n : 0, pv = L.filter(r => r.last && r.last.wTotal && r.last.wN), a0 = pv.reduce((t, r) => t + per(r.last.wTotal, r.last.wN), 0), a1 = pv.reduce((t, r) => t + per(r.total, r.n), 0);
            T.avg = L.reduce((t, r) => t + per(r.total, r.n), 0); T.avgWow = a0 ? (a1 - a0) / a0 : null; T.gd = L.reduce((t, r) => Math.max(t, r.gjN || 0), 0);
            let top = C.T.top || []; if (sf) { const q = {}; for (const z of (L[0] && L[0].top) || []) { const n = z.name.replace(/[（(].*?[)）]/g, '').replace(/[.。\s]+$/, ''); q[n] = (q[n] || 0) + z.qty; } top = Object.entries(q).sort((a, b) => b[1] - a[1]).map(([name, qty]) => ({ name, qty })); }
            const B = bi ? bi.compare(from, to) : null; if (B && sf) B.rows = B.rows.filter(x => String(x.store).includes(sk));
            return send(res, 200, JSON.stringify(Object.assign(base, { mon, moEnd, store: sf, storeList: (C.rows || []).map(r => r.store), months: ops.months ? ops.months() : [], prevName: C.prevName, lyName: mon && !moEnd ? '去年同期' : C.lyName, T, rows, top: top.slice(0, 12), daily: tr, bi: B, missing: (C.rows || []).filter(r => r.missing).map(r => r.store) }))); }
          const F = lastFacts || await brief.facts().then(f => (lastFacts = f));
          if (p === '/api/adfx') { const R = require('./adfx').adfx({ from, to, pf, pt, rows: F._tgtRows || [], oe, jgd, gj, dyl, tuan, xhskw, ops: who === 'ad' ? null : ops }); if (who !== 'ad') try { R.vd = require('./bossloop').verdict(R); } catch (e) { log('[驾驶舱] 投放判断没算出来：' + e.message); } /* 最上面那块「这段时间的投放，值不值」（12-16，只老板：里面有营业额） */ return send(res, 200, JSON.stringify(R)); } /* 投放效果（林总 12-09，只老板）：花的钱和门店曝光、访问、团购、营业额按天对在一起 */
          if (p === '/api/content') { // 内容：各平台发了多少、谁发的、哪条数据好
            const P = {}, PP = {}, per = {}, daily = {}, top = [];
            for (const [plat, L] of Object.entries(F._items || {})) { P[plat] = 0; PP[plat] = 0;
              for (const x of L) { if (x.ds >= from && x.ds <= to) { P[plat]++; daily[x.ds] = daily[x.ds] || {}; daily[x.ds][plat] = (daily[x.ds][plat] || 0) + 1; const pk = x.person || '（没写人员）'; per[pk] = per[pk] || { n: 0, views: 0 }; per[pk].n++; per[pk].views += x.views || 0; if (x.views != null) top.push({ plat, acc: x.acc, person: x.person, store: x.store, title: x.title, ds: x.ds, views: x.views, eng: x.eng, er: x.views ? Math.round(x.eng / x.views * 1000) / 10 : 0, boosted: !!x.boosted }); } else if (x.ds >= pf && x.ds <= pt) PP[plat]++; } }
            const D = []; for (let d = from; d <= to; d = ad(d, 1)) D.push(Object.assign({ d }, daily[d] || {}));
            /* 播放榜（林总 12-08）：以选的时段最后一天为准，日榜 = 当天发的、周榜 = 近 7 天发的、月榜 = 近 30 天发的，按现在的累计播放/小眼睛排 */
            const rk = n => { const a0 = ad(to, -(n - 1)), L = []; for (const [plat, X] of Object.entries(F._items || {})) for (const x of X) if (x.ds >= a0 && x.ds <= to && x.views != null) L.push({ plat, acc: x.acc, person: x.person, title: x.title, ds: x.ds, views: x.views, er: x.views ? Math.round(x.eng / x.views * 1000) / 10 : 0, boosted: !!x.boosted }); return L.sort((a, b) => b.views - a.views).slice(0, 60); };
            const ranks = { day: rk(1), week: rk(7), month: rk(30), end: to };
            return send(res, 200, JSON.stringify(Object.assign(base, { months: monthsOf(Object.values(F._items || {}).flatMap(L => L.map(x => x.ds.slice(0, 7)))), ranks, P, PP, daily: D, persons: Object.entries(per).map(([k, v]) => ({ person: k, n: v.n, views: v.views })).sort((a, b) => b.n - a.n).slice(0, 30), top: top.sort((a, b) => b.views - a.views).slice(0, 20), at: F.date }))); }
          // 投放：推广通花费、带来的团购单、浏览、每单成本，按店，和上一段比
          const R = F._tgtRows || []; const z = () => ({ spend: 0, orders: 0, views: 0, imp: 0, clk: 0 }); const add = (a, r) => { a.spend += r.spend; a.orders += r.orders; a.views += r.views; a.imp += r.imp; a.clk += r.clk; };
          const s0 = String(u.searchParams.get('store') || ''), sf = s0 && R.some(r => r.store === s0) ? s0 : ''; /* 12-14 林总：推广通可以只看一家店（store=店名；上面的合计、漏斗、每天的图只算这家，每家店的列表照旧全给） */ const C = z(), Pv = z(), S = {}, SP = {}, dd = {}; for (const r of R) { const on = !sf || r.store === sf; if (r.ds >= from && r.ds <= to) { if (on) { add(C, r); add(dd[r.ds] = dd[r.ds] || z(), r); } add(S[r.store] = S[r.store] || z(), r); } else if (r.ds >= pf && r.ds <= pt) { if (on) add(Pv, r); add(SP[r.store] = SP[r.store] || z(), r); } }
          let last = ''; const dayOn = new Set(); R.forEach(r => { dayOn.add(r.ds); if (r.ds > last) last = r.ds; }); const D = []; for (let d = from; d <= to; d = ad(d, 1)) D.push(Object.assign({ d }, dd[d] || z(), dayOn.has(d) ? null : { none: 1 })); /* none = 那天的报表没有，页面不画成 0 */
          const stores = Object.keys(Object.assign({}, S, SP)).map(k => Object.assign({ store: k, c: S[k] || z(), p: SP[k] || null }, /陈家祠|百信|33小镇|创意产业园/.test(k) ? { closed: 1 } : null)).sort((a, b) => b.c.spend - a.c.spend); /* closed = 已闭店：以前真花过的钱照算，页面上标出来（林总 12-17 要两年全年的） */
          const same = (a, b) => { const t = new Set(), o = new Set(); for (const r of R) if (r.ds >= a && r.ds <= b && r.spend > 0 && (!sf || r.store === sf)) { t.add(r.ds); if (r.a30 === false) o.add(r.ds); } return t.size ? Math.round(o.size / t.size * 100) / 100 : 0; }; /* 团购单里有多少天只能按「当天下单」算（平台 2025-02-28 以前没有 30 日归因）：两段算法不一样，单数和每单成本就不能比 */
          /* 今年和去年每个月的合计（选了一家店就只算这家）：一次最多只能选 120 天，全年只能这样看（林总 12-17 让把两年全年的都拉进来） */
          const MB = {}; for (const r of R) { if (sf && r.store !== sf) continue; const m = r.ds.slice(0, 7), x = MB[m] = MB[m] || { m, spend: 0, orders: 0, d: new Set(), t: new Set(), o: new Set() }; x.d.add(r.ds); x.spend += r.spend; x.orders += r.orders; if (r.spend > 0) { x.t.add(r.ds); if (r.a30 === false) x.o.add(r.ds); } }
          const y0 = last ? +last.slice(0, 4) - 1 : 0, byM = Object.values(MB).filter(x => +x.m.slice(0, 4) >= y0).sort((a, b) => a.m < b.m ? -1 : 1).map(x => ({ m: x.m, spend: Math.round(x.spend * 100) / 100, orders: x.orders, days: x.d.size, same: x.t.size ? Math.round(x.o.size / x.t.size * 100) / 100 : 0 }));
          const OE = oe ? oe.summary(from, to, pf, pt) : null /* 巨量本地推（12-08） */, JG = jgd ? jgd.summary(from, to, pf, pt) : null /* 小红书聚光（12-08） */;
          const months = monthsOf([...R.filter(r => r.spend > 0 || r.orders > 0).map(r => r.ds.slice(0, 7)), ...((OE && OE.months) || []).map(x => x.m), ...((OE && OE.ad && OE.ad.months) || []).map(x => x.m), ...((JG && JG.months) || [])]); /* 推广通、本地推、巨量营销、聚光，有一个花过钱的月份就列 */
          const nDs = (a, b) => new Set(R.filter(r => r.ds >= a && r.ds <= b).map(r => r.ds)).size; /* 推广通报表这两段各有几天有数（不管选了哪家店）：最早那个月常常不满一个月，页面按有数的天数平均比 */
          return send(res, 200, JSON.stringify(Object.assign(base, { months, tdn: nDs(from, to), tpdn: nDs(pf, pt), same: { c: same(from, to), p: same(pf, pt) }, hist: tgtProgress ? tgtProgress(from, to) : null, rank: dprank && who !== 'mkt' ? dprank.view({ from, to, pf, pt, store: sf, rows: R }) : null /* 点评热门榜排名和推广通（12-18，老板和投流账号；没有营业额） */, byM: who === 'mkt' || who === 'ad' ? undefined : byM, C, P: Pv, stores, daily: D, last, store: sf, verdicts: F.tgt ? (F.tgt.stores || []).map(o => ({ store: o.store, verdict: o.verdict, why: o.why, todo: o.todo })) : [], suggest: (F.suggest || []).slice(0, 8), chan: null, oe: OE, jg: JG })));
        } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
      if ((p === '/api/tuan' || p === '/api/rep') && req.method === 'GET') { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '只老板' })); const from = String(u.searchParams.get('from') || ''), to = String(u.searchParams.get('to') || '');
        try { if (p === '/api/tuan') { const R = tuan.range(from, to, cmpOf(u)); return send(res, 200, JSON.stringify(Object.assign({ ok: true }, R, { months: monthsOf(tuan.months ? tuan.months() : []), pos: bi && bi.tuanPos ? bi.tuanPos(R.from || from, R.to || to) : null /* 收银台入账的团购（美团管家）：12-14 林总定投流账号也给 */ }))); }
          // 口碑：评分（每店取这段里最后一天）、各平台差评数、差评原文；和上一段比（林总 12-02）
          if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw new Error('日期不对'); const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; if (days > 120) throw new Error('最多选 120 天');
          const ad = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10); const cmp = cmpOf(u); const pf = cmp ? cmp[0] : ad(from, -days), pt = cmp ? cmp[1] : ad(from, -1);
          const C = ops.rangeData(from, to, from === to ? 'day' : 'custom'), Pv = ops.rangeData(pf, pt, pf === pt ? 'day' : 'custom'); const pm = Object.fromEntries((Pv.rows || []).map(r => [r.store, r]));
          const bad = r => ({ dp: r.dpBad || 0, mt: r.mtBad || 0, dy: r.dyBad || 0, wm: r.wmBad || 0, text: (r.badText || []).length });
          const stores = (C.rows || []).filter(r => !r.missing || (r.badText || []).length).map(r => { const q = pm[r.store] || {}; return { store: r.store, sc: { dp: r.dp ?? null, mt: r.mt ?? null, dy: r.dy ?? null, wm: r.wm ?? null }, psc: { dp: q.dp ?? null, mt: q.mt ?? null, dy: q.dy ?? null, wm: q.wm ?? null }, bad: bad(r), pbad: bad(q) }; });
          const list = (C.rows || []).flatMap(r => (r.badText || []).map(b => ({ s: r.store, p: b.p || '', star: b.star ?? null, t: b.t || '', text: String(b.text || '').slice(0, 1500), replied: b.replied }))).sort((a, b) => String(b.t).localeCompare(String(a.t)));
          const daily = []; if (days <= 62) for (let d = from; d <= to; d = ad(d, 1)) { const R = ops.rangeData(d, d, 'day').rows || []; daily.push({ d, n: R.reduce((t, r) => t + Math.max((r.dpBad || 0) + (r.mtBad || 0) + (r.dyBad || 0) + (r.wmBad || 0), (r.badText || []).length), 0) }); }
          return send(res, 200, JSON.stringify({ ok: true, from, to, days, pf, pt, months: ops.months ? ops.months('rep') : [], dn: ops.repDays ? ops.repDays(from, to) : null, pdn: ops.repDays ? ops.repDays(pf, pt) : null /* 两段各有几天报了评分、差评数 */, txtFrom: gj && gj.jybTextFrom ? gj.jybTextFrom() : '' /* 差评原文从哪天开始收的：之前只有门店日报报的条数 */, jybOk: !!C.jybOk, stores, list: list.slice(0, 200), n: list.length, un: list.filter(b => b.replied === false).length, daily }));
        } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
      if (p === '/api/zf' && req.method === 'GET') { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '只老板' })); try { return send(res, 200, JSON.stringify(Object.assign({ ok: true }, zf.range(String(u.searchParams.get('from') || ''), String(u.searchParams.get('to') || ''), String(u.searchParams.get('store') || ''), ...(cmpOf(u) || [])), { months: monthsOf(zf.months ? zf.months() : []) }))); } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } } // 桌访按时段（林总 12-02）
      if (p === '/api/zf/push' && req.method === 'POST') { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '只老板' })); if (req.headers['x-rm-push'] !== '1' || !zf) return send(res, 400, JSON.stringify({ error: 'bad' })); let b = ''; for await (const c of req) { b += c; if (b.length > 3e7) break; } try { const j = JSON.parse(b || '{}'); const r = zf.ingestRaw(j.rows, j.from, j.to); cache && (cache.at = 0); return send(res, 200, JSON.stringify(r)); } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } } // 林总 12-02：桌访先手动推一次（账号还没录） /* 洛琳 12-08：小红书品牌词搜索量先由老板登录的浏览器读好手动推一次（插件所在浏览器还没登聚光），格式同插件 /lib/xhskw/ingest */
      if (p === '/api/xhskw/push' && req.method === 'POST') { if (who === 'ops' || who === 'mkt') return send(res, 403, JSON.stringify({ error: '只老板' })); if (req.headers['x-rm-push'] !== '1' || !xhskw) return send(res, 400, JSON.stringify({ error: 'bad' })); let b = ''; for await (const c of req) { b += c; if (b.length > 8e6) break; } try { return send(res, 200, JSON.stringify(xhskw.ingest(JSON.parse(b || '{}')))); } catch (e) { return send(res, 200, JSON.stringify({ ok: false, error: e.message.slice(0, 200) })); } }
      if (p === '/api/tijian' && req.method === 'GET') { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '这是老板的页面' })); if (!tijianReal) return send(res, 503, JSON.stringify({ error: '还没接好' })); return send(res, 200, JSON.stringify(await tijianReal())); } // 体检·真实数据，只老板
      if (p === '/bp' || p === '/bp/') { if (!who) return send(res, 302, '', 'text/plain', { location: base + 'login' }); if (who === 'ops') return send(res, 403, '这是老板的页面', 'text/plain; charset=utf-8'); const h = page('bp.html'); if (!h) return send(res, 503, '页面更新中', 'text/plain; charset=utf-8'); return send(res, 200, wrapPage(h), 'text/html; charset=utf-8'); } // 爆品库网页版（林总 12-03，只老板）
      if (p.startsWith('/api/bp/') && bplib) { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '只老板' })); if (!who) return send(res, 401, JSON.stringify({ error: '没登录' })); return await bpApi(p.slice(8), req, res, u, send); }
      if (p === '/api/state' && req.method === 'GET') { if (who === 'ops') return send(res, 403, JSON.stringify({ error: '这是老板的页面' })); const v = await state(), LK = (lastFacts && lastFacts._lk) || null, lk = L => (L || []).map(h => Object.assign({ url: '', code: '' }, h, LK[[h.plat, h.acc, h.title, h.date].join('|')] || {})); /* 值得投的内容带上链接、合作码，一键打开、复制（12-16，和投流驾驶舱一样）；刚重启还没读过飞书就先不带，页面那一排按钮先不显示 */ return send(res, 200, JSON.stringify(LK ? Object.assign({}, v, { suggest: lk(v.suggest), near: lk(v.near), hot: lk(v.hot) }) : v)); }
      if (p === '/api/todo' && req.method === 'POST') { let b = ''; for await (const c of req) { b += c; if (b.length > 30000) break; } const j = JSON.parse(b || '{}');
        const ids = [...new Set((Array.isArray(j.ids) && j.ids.length ? j.ids : [j.id]).map(x => String(x || '')).filter(x => x && x.length < 60))].slice(0, 300), st = String(j.status || ''); if (!ids.length) return send(res, 400, JSON.stringify({ error: '没有要改的事项' }));
        if (ids.length > 1 && brief.setTodos) await brief.setTodos(ids, st); else for (const id of ids) await brief.setTodo(id, st);
        if (cache) { (cache.v.todos || []).forEach(t => { if ((t.ids || [t.id]).some(x => ids.includes(x))) t.status = st; }); cache.at = Math.min(cache.at, Date.now() - 4 * 60e3); } // 下次打开先给改过的，后台再重算
        log(`[驾驶舱] 待办 ${ids.join(',')} → ${st}`); return send(res, 200, '{"ok":true}'); }
      return send(res, 404, '{"error":"没有这个页面"}');
    } catch (e) { log('[驾驶舱] 出错：' + e.message); send(res, 500, JSON.stringify({ error: '服务器出错，稍后再试' })); }
  });
  server.on('error', e => log('[驾驶舱] 网页服务启动失败：' + e.message));
  server.listen(port || cfg.cockpitPort || 18900, '127.0.0.1', () => log(`[驾驶舱] 网页服务已就绪（本机 ${port || cfg.cockpitPort || 18900} 端口）`));
  /* 推广通补历史时，存好一份就把页面用的明细换成新的（林总 12-17），不用等下一次整份重算 */
  const tgtFresh = async () => { if (lastFacts && brief.tgtRows) lastFacts._tgtRows = await brief.tgtRows(); };
  return { tgtFresh, loginLink, setupLink, hasPass, taskLink, state, server, opsSetupLink, opsRemove, hasOps, mktSetupLink, mktRemove, hasMkt, adSetupLink, adRemove, hasAd };
}

module.exports = { createWeb };
