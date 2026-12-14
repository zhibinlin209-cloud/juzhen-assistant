/* 攻略平台网页：https://work.yesyueji.com/cockpit/gl/（以后切到 gl.yesyueji.com）
 * 独立登录（和驾驶舱账号不通），读不到任何经营数据；角色：boss 老板（全部）/ ops 运营策划 / review 只审稿
 * 页面：bot/cockpit/gl.html（单页），接口都在 /cockpit/gl/api/*
 * 数据：data/gl/users.json、stores.json、briefs.json、batches/<批次>.json；爆款库在 lib/glib.js
 */
'use strict';
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const DAY = 864e5;
const LAYOUTS = {
  clean: { name: '纯文字清单（落地X第1顿）', desc: '米白底大字封面＋大分类标题＋空心圆店名清单（照我们 88 号华强北稿），最后放主店实拍拼图' },
  green: { name: '绿底备忘录攻略（去了X次我的建议是）', desc: '绿底手机备忘录：钩子封面＋值得去/不值得去/美食街区括号图＋建议1…＋美食推荐，最后主店实拍拼图（照我们 81 号华强北稿）' },
  nav: { name: '导航避坑（X旅游规则怪谈）', desc: '粉底大字封面＋白色备忘录：1、某景点：不要只搜「某景点」＋导航建议高亮，后面吃饭清单和主店实拍拼图（照我们 83 号华强北稿）；导航细节发布前要人工核实' },
  memo: { name: '存一下（纯文字备忘录）', desc: '黄底大字封面＋备忘录空心圆清单，按类分，最后一页实拍' },
  hand: { name: 'X吃什么（手写批注）', desc: '手机备忘录：吃什么/玩什么分组，编号店名＋紫色手写招牌菜' },
  star: { name: '星级＋短评', desc: '星级图例封面＋备忘录：店名⭐＋一句短评（招牌、人均、位置）' },
  route: { name: '一日游路线表', desc: '路线时间表＋景点小贴士＋吃饭清单＋主店介绍' },
  // 以下照爆文工厂模板库里的文字类爆款版式做（林总 2026-11-27）：多是纯清单，一般 2–5 页＋最后实拍
  allcheck: { name: '美食超全合集', desc: '白底多页：品类小标题，黄色打勾圆圈＋店名（位置）', list: 1 },
  treat: { name: '招待外地朋友', desc: '备忘录按品类分，店名（一句短评），最后实拍', list: 1 },
  friends: { name: '和朋友一致认为（按区域）', desc: '按商圈分组：店名（招牌菜、招牌菜）', list: 1 },
  icloud: { name: '和朋友一致认为（iCloud 按区）', desc: 'iCloud 备忘录：一、二、三…区域彩色标签，下面列店名', list: 1 },
  chat: { name: '聊天气泡「X最好吃的XX」', desc: '灰底聊天截图：绿色气泡「X最好吃的品类：店名」＋头像，一页 8–9 条', list: 1 },
  helpme: { name: '大家帮我看看这些店可以吃吗', desc: '一页求助口吻：「品类：店（菜）/店（菜）」密排，引评论', list: 1 },
  tier: { name: 'X美食分级表', desc: '一页分级表：夯／顶级／人上人／宝藏四级色块，右边店名', list: 1 },
  kraft: { name: 'X最值得吃的好饭（牛皮纸）', desc: '牛皮纸笔记本手写：一行一家「X最值得吃的品类：店名」', list: 1 },
  table: { name: 'X各区特色美食（表格）', desc: '渐变大标题＋表格「区域｜特色美食（店名）」', list: 1 },
  news: { name: '最近想去吃的（报纸风）', desc: '米黄报纸风：宋体大标题，两栏编号，店名＋品类｜人均＋推荐菜', list: 1 },
  mint: { name: 'X人的嘴真的很会挑（绿底卡片）', desc: '薄荷绿底两列卡片：01 店名，品类｜人均，推荐菜', list: 1 },
  greyblock: { name: '分类编号灰底块', desc: '手机备忘录：一、二、三…品类，灰底块里 1、店名（短评）', list: 1 },
  thumbs: { name: '朋友一致认为👍', desc: '备忘录宋体：按区域每组几家，后面 👍 个数', list: 1 },
  bjcat: { name: '照爆款：为什么我去北京之前没人告诉我这些', desc: '灰底猫头像对话气泡清单（吃饭/怎么玩）＋平板笔记括号分组页（必打卡/不值得去/路线/美食街区）＋右边配照片的美食页', like: 'green', fromTitle: '为什么我去北京之前没人告诉我这些' },
  bigarea: { name: '按区 品类＋店名（大字）', desc: '白底大字：区域，下面一行「品类 店名 店名」', list: 1 }
};

function createGlweb({ dataDir, log, cfg, glib, bplib, base, bossDm, sucai, vision, roster: rosterSrc, register, onSrList }) {
  const D = path.join(dataDir, 'gl'); const BD = path.join(D, 'batches'), PD = path.join(D, 'photos'); [D, BD, PD].forEach(d => fs.mkdirSync(d, { recursive: true }));
  const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const wj = (f, v) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f); };
  const UF = path.join(D, 'users.json'), SF = path.join(D, 'stores.json'), BF = path.join(D, 'briefs.json'), MF = path.join(D, 'meta.json'), RF = path.join(D, 'refs.json');
  let U = rj(UF, { users: [] }), META = rj(MF, {});
  if (!fs.existsSync(SF) || !fs.existsSync(BF)) { const seed = require('./glseed'); if (!fs.existsSync(SF)) wj(SF, seed.shops); if (!fs.existsSync(BF)) wj(BF, [seed.brief]); log('[攻略平台] 导入初始门店池和白石洲任务书'); }
  { const L = rj(RF, []); const del = (rj(path.join(D, 'meta.json'), {}).refDel || []); const add = (require('./glseed').refs || []).filter(r => !L.some(x => x.id === r.id) && !del.includes(r.id)); if (add.length || !fs.existsSync(RF)) wj(RF, L.concat(add)); } // 新加进初始数据的范文自动补进来
  const stores = () => rj(SF, []), briefs = () => rj(BF, []), refs = () => rj(RF, []);
  try { Object.values(LAYOUTS).forEach(v => { if (v.fromTitle && !v.from && glib && glib.query) { const g = (glib.query({ n: 1e6 }).items || []).find(x => String(x.title || '').includes(v.fromTitle)); if (g) v.from = g.id; } }); } catch (e) { } // 专属版式按原帖标题找回原帖编号
  { const f = path.join(D, 'layreq.json'), R = rj(f, {}); let ch = false; Object.entries(LAYOUTS).forEach(([k, v]) => { if (v.from && R[v.from] && R[v.from].status !== 'done') { R[v.from].status = 'done'; R[v.from].key = k; ch = true; } }); if (ch) wj(f, R); } // 照爆款做好的新版式（LAYOUTS 里写 from: 原帖编号），启动时把「做成新版式」的排队标成已做好
  // 爆款库分类（林总 2026-11-30）：大类「品宣爆款」「攻略爆款」两个固定（可改名、不能删），其余同事自己加；一篇可以多选。范文录入时选攻略/品宣，自动进爆款库对应分类
  const LTF = path.join(D, 'libtags.json'); const BASE_TAGS = [{ id: 'px', name: '品宣爆款' }, { id: 'gl', name: '攻略爆款' }, { id: 'dy', name: '抖音模板' }]; // 抖音模板：林总 12-02，爆文工厂导入的抖音图文默认归这一类
  const libTags = () => { const T = rj(LTF, {}); T.list = Array.isArray(T.list) ? T.list : []; BASE_TAGS.slice().reverse().forEach(b => { if (!T.list.some(x => x.id === b.id)) T.list.unshift(Object.assign({}, b)); }); T.map = T.map || {}; return T; };
  const refKind = r => (r.kind === 'px' ? 'px' : 'gl'); // 老范文都是攻略
  const refTags = (r, T) => T.map[r.id] || [refKind(r)];
  const refItem = (r, T) => ({ id: r.id, ref: 1, title: r.name, author: r.by || '我们', files: r.imgs || [], img: (r.imgs || [])[0] ? `/refimg/${r.id}/${r.imgs[0]}` : '', pages: (r.imgs || []).length, heat: 0, collects: 0, daily: 0, firstAt: r.at || 0, ut: refTags(r, T), kind: refKind(r) });
  function libQuery(f) { const T = libTags(); const ut = String(f.ut || ''); const off = +f.off || 0, n = +f.n || 60;
    const r0 = glib.query(Object.assign({}, f, { off: 0, n: 1e6 })); let items = r0.items.map(x => Object.assign({}, x, { ut: T.map[x.id] || (x.platform === 'dy' ? ['dy'] : []) }));
    const aiF = ['cat', 'type', 'trick', 'text', 'hot', 'days'].some(k => f[k]); // 筛了 AI 拆解的条件，就不混范文进来
    let own = aiF ? [] : refs().map(r => refItem(r, T)).filter(x => !f.q || (x.title + x.author).includes(f.q));
    if (ut === 'none') { items = items.filter(x => !x.ut.length); own = []; } else if (ut) { items = items.filter(x => x.ut.includes(ut)); own = own.filter(x => x.ut.includes(ut)); }
    const all = own.concat(items); const cnt = {}; let none = 0; glib.query({ n: 1e6 }).items.forEach(x => { const t = T.map[x.id] || (x.platform === 'dy' ? ['dy'] : []); if (!t.length) none++; t.forEach(k => { cnt[k] = (cnt[k] || 0) + 1; }); }); refs().forEach(r => refTags(r, T).forEach(k => { cnt[k] = (cnt[k] || 0) + 1; }));
    return Object.assign(r0, { total: all.length, all: r0.all + refs().length, items: all.slice(off, off + n), tags: T.list.map(t => Object.assign({ n: cnt[t.id] || 0, base: BASE_TAGS.some(b => b.id === t.id) }, t)), untagged: none }); }
  { const L = refs(); if (L.some(r => r.imgDesc && !(r.imgs || []).length)) { L.forEach(r => { if (!(r.imgs || []).length) delete r.imgDesc; }); wj(RF, L); } } // 图删光了，版式说明也去掉
  { const L = briefs(); let ch = false; L.forEach(b => { if (!b.city) { b.city = '深圳'; ch = true; } if (b.id === 'b1' && !b.placeWords) { b.placeWords = ['白石洲', '华侨城', '蛇口', '南头', '深圳湾']; b.storeType = b.storeType || '海鲜大排档'; ch = true; } if (b.id === 'b1' && !b.nearAreas) { b.nearAreas = ['白石洲', '世界之窗', '华侨城', '欢乐谷', '沙河', '深圳湾']; b.facts = b.facts || '店在博耐家居广场一楼，白石洲站 C 口出来步行约 260 米；营业 17:00-次日02:00；爆膏奶油虾用的是罗氏虾（不是龙虾）'; ch = true; } }); if (ch) wj(BF, L); }
  { const L = briefs(); let ch = false; const more = ['#深圳美食攻略', '#深圳旅游攻略', '#南山宵夜', '#海鲜大排档', '#广式大排档', '#深圳本地人推荐', '#华侨城', '#深圳湾公园']; L.forEach(b => { if (!b.tagsTotal) { b.tagsTotal = 9; b.tagsOpt = [...new Set([...(b.tagsOpt || []), ...more])]; if (!(b.tagsMust || []).includes('#YES也是大排档')) b.tagsMust = [...(b.tagsMust || []), '#YES也是大排档']; ch = true; } }); if (ch) wj(BF, L); } // 林总 2026-11-27：话题 8–10 个，必带 #YES也是大排档
  { const L = briefs(); let ch = false; L.forEach(b => { if ((b.banned || []).includes('第一')) { b.banned = b.banned.filter(w => w !== '第一').concat(['全网第一', '深圳第一', '第一名']); ch = true; } }); if (ch) wj(BF, L); } // 「第一」会误伤「第一站」「第一天」
  const key = crypto.createHash('sha256').update('xiju-gl:' + (cfg.appSecret || '') + ':' + (cfg.cockpitSalt || '')).digest();
  const b64 = b => Buffer.from(b).toString('base64url');
  const sign = (body) => b64(body) + '.' + crypto.createHmac('sha256', key).update(body).digest('base64url');
  const verify = (tok, kind) => { try { const [b, s] = String(tok || '').split('.'); const body = Buffer.from(b, 'base64url').toString(); const good = crypto.createHmac('sha256', key).update(body).digest('base64url'); if (!s || s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return null; const [k, who, exp] = body.split('|'); if (k !== kind || +exp < Date.now()) return null; return who; } catch (e) { return null; } };
  const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
  const saveU = () => wj(UF, U); const saveMeta = () => wj(MF, META);
  const esc = x => String(x === null || x === undefined ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 林总 12-02「比爆文工厂慢」：页面和接口原来不压缩（首页 238KB、爆款库列表 129KB），浏览器说支持就 gzip（一般小 5–8 倍）
  const zlib = require('zlib');
  const send = (res, code, body, type, extra) => { const h = Object.assign({ 'content-type': type || 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' }, extra || {});
    if (res._gz && body && (typeof body === 'string' || Buffer.isBuffer(body)) && Buffer.byteLength(body) > 1400 && /json|html|javascript|text|svg/.test(h['content-type'])) { try { body = zlib.gzipSync(body, { level: 6 }); h['content-encoding'] = 'gzip'; h.vary = 'Accept-Encoding'; } catch (e) { } }
    res.writeHead(code, h); res.end(body); };
  // 爆款库卡片用小图（原图 130–400KB 一张，一页 60 张就是十几兆）：/img/<id>/<f>?w=360 第一次现做、存 data/gl/thumb/，以后直接给
  const THD = path.join(D, 'thumb'); try { fs.mkdirSync(THD, { recursive: true }); } catch (e) { }
  async function thumbOf(f, key, w) { const t = path.join(THD, key.replace(/[^0-9A-Za-z_.-]/g, '_') + '-' + w + '.jpg'); if (fs.existsSync(t)) return t;
    try { const C = require('@napi-rs/canvas'); const im = await C.loadImage(fs.readFileSync(f)); if (im.width <= w) return f; const h = Math.round(im.height * w / im.width); const cv = C.createCanvas(w, h); cv.getContext('2d').drawImage(im, 0, 0, w, h); fs.writeFileSync(t, await cv.encode('jpeg', 78)); return t; } catch (e) { return f; } }
  const IMGCC = 'private, max-age=2592000'; // 图片文件名不会变内容，浏览器存 30 天
  const J = (res, v) => send(res, 200, JSON.stringify(v));
  const cookie = req => { const m = String(req.headers.cookie || '').match(/(?:^|;\s*)xgl=([^;]+)/); return m ? m[1] : ''; };
  const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  async function body(req, max) { let b = ''; for await (const c of req) { b += c; if (b.length > (max || 2e6)) break; } return b; }
  const ROLE = { boss: '老板', ops: '运营/策划', review: '审稿', writer: '写手' };
  const userOf = req => { const id = verify(cookie(req), 'S'); return id ? U.users.find(x => x.id === id && !x.off) : null; };
  const setupLink = (uid, hours) => `${base}setpass?t=${sign(`P|${uid}|${Date.now() + (hours || 24) * 3600e3}`)}`;
  function ensureBoss() { let b = U.users.find(x => x.role === 'boss'); if (!b) { b = { id: 'u' + crypto.randomBytes(4).toString('hex'), name: cfg.bossName || '林总', role: 'boss', at: Date.now() }; U.users.push(b); saveU(); } return b; }
  // 早上 8 点：老板还没设密码，就私聊一个设置链接（当天 6 小时内有效）
  setInterval(async () => { try { const d = new Date(Date.now() + 8 * 3600e3); const today = d.toISOString().slice(0, 10); const b = ensureBoss(); if (b.hash || META.setupSent === today || d.getUTCHours() < 8) return; META.setupSent = today; saveMeta(); await bossDm(`🧭 攻略平台已经上线，先设置你的账号密码（6 小时内有效、只能用一次，别转发）：\n${setupLink(b.id, 6)}\n\n以后登录网址：${base}\n员工账号在平台「账号」页里开，员工看不到驾驶舱和经营数据。`); log('[攻略平台] 已私聊老板设置链接'); } catch (e) { log('[攻略平台] 发设置链接出错：' + e.message); } }, 60e3);
  const usedTok = new Set(); const fails = new Map();
  const shell = (title, inner) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(1200px 600px at 50% -10%,#12234080,transparent 70%),#070d18;color:#e6edf7;font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}form{background:#0d1626;border:1px solid #1e2c45;border-radius:12px;padding:28px 26px;width:min(340px,90vw)}h1{font-size:18px;margin:0 0 4px}p{color:#8b9bb4;font-size:13px;margin:0 0 18px}input{width:100%;box-sizing:border-box;margin:6px 0 12px;padding:10px 12px;border-radius:8px;border:1px solid #1e2c45;background:#070d18;color:#e6edf7;font:inherit}button{width:100%;padding:10px;border:0;border-radius:8px;background:#4cc9f0;color:#04121c;font-weight:700;font:inherit;cursor:pointer}.e{color:#ff6b6b;font-size:13px;margin-bottom:10px}</style></head><body>${inner}</body></html>`;
  const loginPage = (msg) => shell('攻略平台 · 登录', `<form method="post" action="/cockpit/gl/login"><h1>粤迹 · 攻略平台</h1><p>爆款库 · AI 出稿 · 审稿派单</p>${msg ? `<div class="e">${esc(msg)}</div>` : ''}<label>账号<input name="u" autocomplete="username" required></label><label>密码<input name="p" type="password" autocomplete="current-password" required></label><button>登录</button></form>`);
  const setPage = (t, name, msg) => shell('攻略平台 · 设置账号', `<form method="post" action="/cockpit/gl/setpass"><h1>设置账号密码</h1><p>${esc(name)}，设置你登录攻略平台用的账号和密码</p>${msg ? `<div class="e">${esc(msg)}</div>` : ''}<input type="hidden" name="t" value="${esc(t)}"><label>账号（字母或数字）<input name="u" pattern="[A-Za-z0-9_]{3,20}" required></label><label>密码（至少 8 位）<input name="p" type="password" minlength="8" required></label><button>保存并登录</button></form>`);
  const sess = uid => `xgl=${sign(`S|${uid}|${Date.now() + 7 * DAY}`)}; Path=/cockpit/gl/; Max-Age=${7 * 86400}; HttpOnly; Secure; SameSite=Lax`;
  const page = () => { try { return fs.readFileSync(path.join(__dirname, '..', 'cockpit', 'gl.html')); } catch (e) { return null; } };

  // ---------- AI 出稿 ----------
  // 大模型用量和余额（林总 2026-11-27：要知道 DeepSeek、千问还够不够，不够好去充值）
  // 千问 key 可以在平台上换（林总 2026-11-27：原来那把不知道是哪个阿里云账号开的、看不到余额 → 换成自己能充值的账号的 key）。
  // 新 key 只存在服务器 data/gl/llmkey.json，不进仓库、页面上只显示头尾几位；换了以后整个机器人都用新的，原来那把留作备用（新的被拒时攻略平台自动退回去用）。
  // 11-28：百炼新建的 key 是「业务空间 key」（sk-ws- 开头、中间带点），有的只能在业务空间自己的地址上用、在老地址 dashscope.aliyuncs.com 上用不了。
  // 所以换 key 时先试老地址：通了就整个机器人都换；不通再试业务空间地址（页面上可以贴，或者写在 config 的 glBase），通了就只给攻略平台用，机器人其它功能照旧用原来那把。
  const DASH = 'https://dashscope.aliyuncs.com/compatible-mode/v1'; const KF = path.join(D, 'llmkey.json'); const QWEN_ORIG = cfg.qwenKey || ''; let GLK = null; // GLK = { key, base }：只给攻略平台用的 key
  { const K0 = rj(KF, {}); if (K0.qwenKey) { if (K0.base && K0.base !== DASH) GLK = { key: K0.qwenKey, base: K0.base }; else cfg.qwenKey = K0.qwenKey; } }
  const qwenKeys = () => { const L = []; if (GLK) L.push([GLK.base, GLK.key]); [cfg.qwenKey, QWEN_ORIG].filter(Boolean).forEach(k => { if (!L.some(x => x[1] === k)) L.push([DASH, k]); }); return L; };
  async function testKey(k, model, base) { const r = await fetch((base || DASH) + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k }, signal: AbortSignal.timeout(40000), body: JSON.stringify({ model: model || 'qwen-plus', max_tokens: 8, messages: [{ role: 'user', content: '回复：好' }] }) }); const j = await r.json().catch(() => ({})); return { ok: r.ok, err: r.ok ? '' : String((j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status).slice(0, 160) }; }
  async function setQwenKey(k, who, base) { k = String(k || '').trim(); if (/\*{2,}|…/.test(k)) throw new Error('这是打了星号的 key，不完整。要贴刚创建时显示的那一整串（点「复制」按钮复制的）'); if (!/^sk-[A-Za-z0-9._-]{16,}$/.test(k)) throw new Error('这不像百炼的 API Key（应该是 sk- 开头的一长串，中间不能有空格）');
    base = String(base || cfg.glBase || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, ''); if (base && !/^https:\/\/[a-z0-9.-]+\.aliyuncs\.com\/compatible-mode\/v1$/.test(base)) throw new Error('Base URL 不对：要贴控制台「按量付费 Base URL」第一行（https:// 开头、compatible-mode/v1 结尾）');
    const t = await testKey(k);
    if (t.ok) { wj(KF, { qwenKey: k, at: Date.now(), by: who }); cfg.qwenKey = k; GLK = null; log(`[攻略平台] ${who} 换了千问 key（尾号 ${k.slice(-4)}），整个机器人都用它`); return { scope: 'all' }; }
    if (!base) throw new Error('这把 key 在通用地址上用不了（' + t.err + '）。请把控制台 API Key 页上「按量付费 Base URL」的第一行也贴到下面那个框里，再点一次');
    const t2 = await testKey(k, 'qwen-plus', base); if (!t2.ok) throw new Error('这把 key 两个地址都试了，用不了：' + t2.err);
    wj(KF, { qwenKey: k, base, at: Date.now(), by: who }); GLK = { key: k, base }; cfg.qwenKey = QWEN_ORIG; log(`[攻略平台] ${who} 换了千问 key（尾号 ${k.slice(-4)}），只有攻略平台用它（业务空间地址）`); return { scope: 'gl' }; }
  const UGF = path.join(D, 'llmuse.json'); const USE = rj(UGF, {}); const LLMERR = {}; let useT = null;
  function useAdd(model, u) { const d = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); const o = (USE[d] = USE[d] || {}); const m = (o[model] = o[model] || [0, 0, 0]); m[0]++; m[1] += (u && u.prompt_tokens) || 0; m[2] += (u && u.completion_tokens) || 0; if (!useT) useT = setTimeout(() => { useT = null; const ks = Object.keys(USE).sort(); while (ks.length > 60) delete USE[ks.shift()]; wj(UGF, USE); }, 5000); }
  async function llmStat() { const tail = k => k ? String(k).slice(0, 3) + '…' + String(k).slice(-4) : ''; // 只露头 3 位和尾 4 位，方便老板在控制台对上是哪一把
    const out = { deepseek: { has: !!cfg.deepseekKey, tail: tail(cfg.deepseekKey) }, qwen: { has: !!cfg.qwenKey, tail: tail(GLK ? GLK.key : cfg.qwenKey), changed: !!GLK || cfg.qwenKey !== QWEN_ORIG, scope: GLK ? 'gl' : 'all', origTail: tail(QWEN_ORIG), changedAt: (rj(KF, {}).at) || null, models: [] }, use: USE, errs: LLMERR, keyNames: Object.keys(cfg).filter(k => /key|token|secret|deepseek|qwen|dashscope|model/i.test(k)) };
    if (cfg.deepseekKey) { try { const r = await fetch('https://api.deepseek.com/user/balance', { headers: { authorization: 'Bearer ' + cfg.deepseekKey }, signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => ({})); out.deepseek.ok = r.ok; out.deepseek.available = j.is_available; out.deepseek.balances = (j.balance_infos || []).map(b => ({ currency: b.currency, total: b.total_balance, granted: b.granted_balance, topped: b.topped_up_balance })); if (!r.ok) out.deepseek.err = (j.error && j.error.message) || 'HTTP ' + r.status; } catch (e) { out.deepseek.err = e.message; } }
    const [pb, pk] = qwenKeys()[0] || []; if (pk) for (const m of [...new Set([...(cfg.glModels || ['deepseek-v4-pro', 'deepseek-v4.1-flash', 'qwen-plus']), ...(cfg.glReviewModels || ['qwen-max'])])].slice(0, 6)) { const t0 = Date.now(); try { const r = await fetch(pb + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pk }, signal: AbortSignal.timeout(40000), body: JSON.stringify({ model: m, max_tokens: 8, messages: [{ role: 'user', content: '回复：好' }] }) }); const j = await r.json().catch(() => ({})); out.qwen.models.push({ model: m, ok: r.ok, ms: Date.now() - t0, err: r.ok ? '' : String((j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status).slice(0, 160) }); } catch (e) { out.qwen.models.push({ model: m, ok: false, err: e.message }); } }
    return out; }
  // 会思考的模型（百炼上的 deepseek-v4 系列默认先思考再写）：思考和正文共用 max_tokens 这一个额度。
  // 11-29 查出来：额度 8000 时一篇平均就用掉 7000 多，近六成的稿写到后半截被截断（出发前注意、导航避坑、甚至主店那段没写出来，程序补上括号照收）。
  // 所以这类模型：额度放宽到 10000（约 40 字/秒，295 秒内写得完；Node 自带的 fetch 等响应头最多 300 秒，再大也等不到）；
  // 写到一半额度用完、或者额度全花在思考上正文一个字没出 → 同一个模型关掉思考（enable_thinking=false）再写一遍，快而且一定写得完；
  // 关思考那遍也没成 → 退回原来的办法：有半截的用半截（缺的由出稿门槛判断要不要重写），一个字没有的加大额度再试一次。
  const THINKS = m => /^deepseek-v4/.test(String(m));
  async function llm(prompt, models) {
    const tries = [];
    if (cfg.deepseekKey && !models) tries.push(['https://api.deepseek.com/chat/completions', cfg.deepseekKey, 'deepseek-chat']);
    for (const m of models || cfg.glModels || ['deepseek-v4-pro', 'deepseek-v4.1-flash', 'qwen-plus']) for (const [bu, k] of qwenKeys()) tries.push([bu + '/chat/completions', k, m]); // 同一个模型先用新 key，被拒再用原来那把
    let last = '没有配置大模型', cut = null;
    for (let i = 0; i < tries.length; i++) {
      const [u, k, model, mode] = tries[i]; const big = mode === 'big', lite = mode === 'lite', think = THINKS(model) && !lite; let liteFail = false;
      const req = { model, temperature: 0.85, max_tokens: big ? 16000 : think ? 10000 : 8000, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }; if (lite) req.enable_thinking = false;
      try { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k }, signal: AbortSignal.timeout(big ? 360000 : think ? 295000 : 240000), body: JSON.stringify(req) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) { useAdd(model, j.usage); const ch = (j.choices || [])[0] || {}; const t = (ch.message || {}).content || '', fr = ch.finish_reason || '';
          if (t && fr === 'length' && think && !big) { cut = { text: t, model, cut: true }; log(`[攻略平台] 模型 ${model} 写到一半额度用完，关掉思考重写一遍`); tries.splice(i + 1, 0, [u, k, model, 'lite']); }
          else if (t && lite && fr === 'length') { if (!cut || t.length > cut.text.length) cut = { text: t, model, cut: true }; liteFail = true; }
          else if (t) return lite ? { text: t, model, lite: true } : { text: t, model };
          else { last = '返回空内容（' + fr + '）'; log(`[攻略平台] 模型 ${model} ${last}${big ? '（已加大额度）' : lite ? '（已关思考）' : ''}`); if (lite) liteFail = true; else if (fr === 'length' && !big) tries.splice(i + 1, 0, [u, k, model, think ? 'lite' : 'big']); } // 额度全花在思考上、正文一个字没出：别直接降级到差一档的模型
        } else { last = (j.error && (j.error.message || j.error.code)) || ('HTTP ' + r.status);
          if (lite) { liteFail = true; log(`[攻略平台] 模型 ${model} 关掉思考重写没成：${String(last).slice(0, 120)}`); } // 关思考是补救的一步，不成不算这个模型坏了
          else { log(`[攻略平台] 模型 ${model} 不可用：${last}`); LLMERR[model] = { at: Date.now(), msg: String(last).slice(0, 160) }; if (/Arrearage|FreeTierOnly|insufficient|overdue|欠费|余额不足|Quota/i.test(String(last)) && bossDm && Date.now() - (META.llmAlertAt || 0) > 6 * 3600e3) { META.llmAlertAt = Date.now(); saveMeta(); bossDm(`⚠️ 攻略平台的大模型调用被拒了（${model}）：${String(last).slice(0, 120)}\n多半是阿里云百炼欠费或免费额度用完，要去充值，不然出稿和审稿会停。`).catch(() => { }); } } }
      } catch (e) { last = e.message; if (lite) liteFail = true; log(`[攻略平台] 模型 ${model} 没等到结果${lite ? '（关思考那遍）' : big ? '（加大额度那遍）' : ''}：${String(e.message).slice(0, 80)}`); } // 超时、断网以前不留痕迹，查问题时看不出一篇稿卡在哪
      if (liteFail) { if (cut) return cut; tries.splice(i + 1, 0, [u, k, model, 'big']); }
    }
    if (cut) return cut;
    throw new Error(last);
  }
  const norm = s => String(s || '').replace(/[（(].*?[)）]/g, '').replace(/[\s·・.]/g, '');
  function matchShop(name, pool) { const n = norm(name); if (!n) return null; return pool.find(s => norm(s.name) === n) || pool.find(s => norm(s.name).includes(n) || n.includes(norm(s.name))) || null; }
  // 任务书通用化（林总 2026-11-27：其他门店也要能建任务书）：地点词、品牌词、城市都从任务书来，没填就按白石洲的老规则
  const reEsc = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const placeWordsOf = B => [...new Set([...(B.placeWords || []), B.city || '深圳', B.district, ...(B.mustSpots || []), ...(B.optSpots || [])].filter(Boolean))];
  const brandWordsOf = B => [...new Set([...(B.brandWords && B.brandWords.length ? B.brandWords : /YES|也是大排档/.test(B.brand || B.storeTitle || '') ? ['大排档', 'YES', '也是'] : [String(B.brand || '').slice(0, 6)])].filter(Boolean))];
  const brandRe = B => new RegExp(brandWordsOf(B).map(reEsc).join('|'), 'i');
  // 周边店：任务书「周边商圈」里的店优先；不够 6 家才用同区别的店补，并标「远」，AI 不能把它们写成步行顺路（林总 2026-11-27）
  function poolOf(B, all, main) {
    const ok = s => s.id !== main.id && !(s.planted && brandRe(B).test(s.name)) && !(B.sameCat && B.sameCat.length && sameCatRe(B).test(s.cat + s.name));
    const near = nearOf(B); const isNear = s => near.some(a => (s.area + (s.addr || '') + s.name).includes(a));
    const N = all.filter(s => ok(s) && isNear(s)); if (N.length >= 6 || !near.length) return N.length ? N : all.filter(s => s.district === B.district && ok(s));
    return [...N, ...all.filter(s => s.district === B.district && ok(s) && !isNear(s)).map(s => Object.assign({}, s, { far: true }))];
  }

  // ---------- 爆款模板池（林总 2026-11-27：爆文工厂模板库 + 我们爆款库里的文字类爆款，都当写稿的角度/结构参考）----------
  // 每篇分一个不同的「标题套路」和一篇这个套路下的真实爆款：学它的角度、开头和结构，不抄它的城市、店名和原句
  const TF = path.join(D, 'tpl.json'); let TP = rj(TF, { at: 0, items: [] });
  async function tplFetch() { try { const r = await fetch(cfg.glSeedUrl || 'https://pai.kyrinflow.com/data.json', { signal: AbortSignal.timeout(30000) }); const a = await r.json();
    TP = { at: Date.now(), items: (Array.isArray(a) ? a : []).filter(x => x && (x.text || '').length > 40 && /美食清单|文字页|指南排版|行程排版|手账|大字报|地图|路线/.test(x.type || '')).map(x => ({ id: x.id, title: String(x.title || '').slice(0, 60), sub: x.sub || x.tag || '通用', tag: x.tag || '', type: x.type, kind: x.kind || x.cat || '', text: String(x.text || '').slice(0, 700), daily: +x.daily || 0, fav: +x.fav || 0, src: '爆文工厂' })) }; wj(TF, TP); log(`[攻略平台] 爆款模板池 ${TP.items.length} 篇`); } catch (e) { log('[攻略平台] 拉爆款模板出错：' + e.message); } }
  setTimeout(() => { if (Date.now() - TP.at > 3 * DAY) tplFetch(); }, 40e3);
  function tplPool() { // 爆文工厂的 + 我们自己爆款库里拆解过的文字类（带内页结构）
    const own = glib && glib.query ? (glib.query({ n: 5000, text: '1' }).items || []).filter(x => x.ai && x.ai.trick).map(x => { const g = glib.get(x.id) || {}; return { id: x.id, title: String(g.title || '').slice(0, 60), sub: x.ai.trick, type: x.ai.type, kind: x.ai.cat, text: String(g.desc || '').slice(0, 700), pages: (g.ai && g.ai.pagesText) || '', layout: x.ai.layout, daily: x.daily || 0, src: '爆款库' }; }) : [];
    const byId = new Map(); [...TP.items, ...own].forEach(t => { const o = byId.get(t.id); byId.set(t.id, o ? Object.assign({}, o, t, { text: o.text.length > t.text.length ? o.text : t.text }) : t); }); return [...byId.values()];
  }
  function pickTpls(n, B, layout) { // 一批里每篇不同套路；同一任务书最近用过的套路往后放
    const used = new Map(); batches().filter(b => b.brief === B.id).slice(0, 8).forEach(b => b.notes.forEach(x => x.tpl && used.set(x.tpl.sub, (used.get(x.tpl.sub) || 0) + 1)));
    const P = tplPool().filter(t => !/^(其他|通用|未分类|运营派单表导入|)$/.test(t.sub || '') && !/必比登|米其林|黑珍珠|必吃榜|官方|领导人|APEC|明星同款|总统|总理/.test(t.title + t.text + t.sub) && /美食|吃|旅游|攻略|游/.test((t.kind || '') + t.type + t.sub + t.title) && t.text.length >= 60 && t.text.length <= 1200 && !/第\d+天/.test(t.text.slice(0, 200)));
    const groups = new Map(); P.forEach(t => { if (!groups.has(t.sub)) groups.set(t.sub, []); groups.get(t.sub).push(t); });
    const subs = [...groups.keys()].map(k => ({ k, n: groups.get(k).length, used: used.get(k) || 0, heat: Math.max(...groups.get(k).map(t => t.daily)) })).sort((a, c) => a.used - c.used || c.heat - a.heat).slice(0, Math.max(n * 3, 12)).sort(() => Math.random() - 0.5);
    return subs.slice(0, n).map(s => { const L = groups.get(s.k).sort((a, c) => (c.pages ? 1 : 0) - (a.pages ? 1 : 0) || c.daily - a.daily); return L[Math.floor(Math.random() * Math.min(3, L.length))]; });
  }

  // 指定照某一篇爆款写（林总 2026-11-28：学爆文工厂的「攻略改写」——爆款库里点一篇，这批都学它的句式、开头和内页分法；照抄检查照常）
  // ---------- 照爆款原帖版式（林总 2026-11-30：爆款库选的模板直接变成出稿页的一个版式）----------
  // 看原帖封面和第 2 张图，记下配色（底色/标题/正文/高亮）、字体、纸面（备忘录/横线本/牛皮纸/纯色）、每条前的符号；出图时按这套样式排
  const TSF = path.join(D, 'tplstyle.json'); const TSB = new Map();
  const hex = v => /^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim().toUpperCase() : '';
  function tplImgs(id) { if (/^r[0-9a-z]+$/.test(id)) { const r = refs().find(x => x.id === id); return r ? (r.imgs || []).slice(0, 3).map(f => refImgFile(r.id, f)).filter(Boolean) : []; } const g = glib && glib.get ? glib.get(id) : null; return g ? (g.files || []).slice(0, 3).map(f => glib.imgPath(id, f)).filter(Boolean) : []; }
  async function tplStyle(id) { id = String(id || ''); const C = rj(TSF, {}); if (C[id] && (C[id].v || 1) >= 2 && !((C[id].partial || (C[id].src === 'vision' && !C[id].bg)) && Date.now() - C[id].at > 6e5)) return C[id]; // 林总 12-02：v2＝版式说明书（封面样式、小标题样式、条目样式），通用画图器照着画，不再一篇篇手写代码 if (TSB.has(id)) return TSB.get(id);
    const p = (async () => { const ims = tplImgs(id); const out = { id, v: 2, at: Date.now(), src: ims.length ? 'vision' : 'default' }; const pick = (v, L, d) => L.includes(v) ? v : d;
      const ask = async (f, q) => { try { const buf = fs.readFileSync(f); const ext = /png$/.test(f) ? 'png' : /webp$/.test(f) ? 'webp' : 'jpeg'; const t = await vision(q, `data:image/${ext};base64,${buf.toString('base64')}`); const m = String(t || '').match(/\{[\s\S]*\}/); if (!m) log('[攻略平台] 看原帖版式没拿到 JSON：' + String(t || '').slice(0, 80)); return m ? JSON.parse(m[0]) : null; } catch (e) { log('[攻略平台] 看原帖版式出错：' + e.message); return null; } };
      if (vision && ims[0]) { const j = await ask(ims[0], '这是一篇小红书/抖音图文的封面。只看排版和颜色，不管写了什么，只输出 JSON：{"bg":"封面背景主色 #RRGGBB（照片铺底就填照片整体最主要的颜色）","ink":"大标题文字颜色 #RRGGBB","hl":"标题上的高亮色块/描边/装饰颜色 #RRGGBB，没有填空","font":"标题字体：hei 黑体 / song 宋体 / kai 楷体或手写 / yuan 圆体","kind":"quote 左上大引号＋大字 / center 大字居中 / left 大字靠左 / block 每行字下面有实色色块 / boxed 字在一个框或卡片里 / photo 照片铺底上面压字，选一个","deco":"none 没装饰 / underline 字下划线 / circle 手画圈 / sticker 贴纸表情 / stars 星星闪光 / tape 胶带，选一个","weight":"标题粗细：heavy 特粗 / bold 粗 / normal 常规"}'); if (j) { out.cover = { bg: hex(j.bg), ink: hex(j.ink), hl: hex(j.hl), kind: pick(j.kind, ['quote', 'center', 'left', 'block', 'boxed', 'photo'], 'quote'), deco: pick(j.deco, ['none', 'underline', 'circle', 'sticker', 'stars', 'tape'], 'none'), weight: pick(j.weight, ['heavy', 'bold', 'normal'], 'heavy') }; out.font = pick(j.font, ['hei', 'song', 'kai', 'yuan'], ''); } }
      const QI = '这是一篇小红书/抖音图文攻略的内页。只看排版和颜色，不管写了什么，只输出 JSON：{"bg":"页面背景色 #RRGGBB","paper":"memo 手机备忘录截图 / notebook 横线本 / grid 方格纸 / kraft 牛皮纸 / chat 聊天截图 / plain 纯色底，选一个","title":"页顶大标题颜色 #RRGGBB","ink":"店名或小标题颜色 #RRGGBB","body":"正文小字颜色 #RRGGBB","hl":["小标题色块或高亮颜色 #RRGGBB，1-4 个"],"sec":"分组小标题的样子：block 字下半截压一条高亮色块 / tag 实色圆角标签里写白字 / pill 浅色圆角胶囊底 / underline 下划线 / bracket 【】括号 / num 一、二、三编号 / plain 只是加粗大字，选一个","item":"每一条的排法：list 一行一条 / card 每条在一个圆角卡片里 / bubble 聊天气泡 / twocol 两列卡片，选一个","card":"卡片或气泡的底色 #RRGGBB，没有填空","mark":"每条前面的符号：circle 空心圆 / num 数字编号 / check 打勾 / dot 圆点 / star 星星 / emoji 表情 / none 没有","align":"left 靠左 / center 居中","font":"正文字体：hei / song / kai / yuan","dense":"字多不多：dense 密密麻麻 / normal 适中 / airy 字大留白多"}';
      for (const im of (ims.length > 1 ? ims.slice(1, 3) : ims)) { if (!vision) break; /* 只有一张图的帖子（抖音单图清单）：封面就是正文，用这张看内页样子 */ const j = await ask(im, QI); if (!j) continue; Object.assign(out, { bg: hex(j.bg), paper: pick(j.paper, ['memo', 'notebook', 'grid', 'kraft', 'chat', 'plain'], 'plain'), title: hex(j.title), ink: hex(j.ink), body: hex(j.body), hl: [].concat(j.hl || []).map(hex).filter(Boolean).slice(0, 4), sec: pick(j.sec, ['block', 'tag', 'pill', 'underline', 'bracket', 'num', 'plain'], 'block'), item: pick(j.item, ['list', 'card', 'bubble', 'twocol'], 'list'), card: hex(j.card), mark: pick(j.mark, ['circle', 'num', 'check', 'dot', 'star', 'emoji', 'none'], 'circle'), align: pick(j.align, ['left', 'center'], 'left'), bfont: pick(j.font, ['hei', 'song', 'kai', 'yuan'], ''), dense: pick(j.dense, ['dense', 'normal', 'airy'], 'normal') }); break; }
      if (out.src === 'vision' && !out.cover && !out.bg) out.src = 'fail'; if (out.src === 'vision' && ims.length > 1 && !out.bg) out.partial = 1; // 内页没看成：先用封面配色，10 分钟后再看一次
      if (out.src !== 'fail') { const C2 = rj(TSF, {}); C2[id] = out; wj(TSF, C2); } TSB.delete(id); return out; })();
    TSB.set(id, p); return p; }
  const builtFor = id => (Object.entries(LAYOUTS).find(([, v]) => v.from && v.from === String(id)) || [])[0] || ''; // 照这篇爆款做好的专属版式
  // 林总 11-30：爆款库点「加入版式」→ 马上出现在版式列表（key tp_<原帖编号>）；专属版式做好前按原帖配色出相近版，做好后自动换成一模一样的
  const dynLayouts = () => ({}); // 林总 12-02：照爆款自动版式改写出来不像原帖，不在出稿里用了，改用「爆款改写」（照爆文工厂的模板改写）
  const dynLayouts0 = () => { const R = rj(path.join(D, 'layreq.json'), {}); const o = {}; Object.values(R).forEach(r => { if (!r || builtFor(r.id) || r.status === 'done') return; o['tp_' + r.id] = { name: `照爆款：${String(r.title || '').slice(0, 24)}`, desc: 'AI 看过原帖自动记下的版式：封面样子、配色、纸面、小标题和每条的排法，照着画', tp: r.id }; }); return o; };
  const layHidden = () => new Set(META.layHide || []); // 林总 11-30：照爆款加进来的版式可以「移出版式」（专属版式在代码里，移出就是藏起来）
  const allLayouts = () => { const hid = layHidden(); const o = Object.assign({}, LAYOUTS, dynLayouts()); Object.keys(o).forEach(k => { if (hid.has(k)) o[k] = Object.assign({}, o[k], { hidden: 1 }); }); return o; }; // 移出的只是不在列表里显示，已出的稿照样按它画
  function layReq(id, me) { const R = rj(path.join(D, 'layreq.json'), {}); if (R[id]) return R[id]; if (builtFor(id)) return { id, status: 'done', key: builtFor(id) };
    let title = '', lay = '', pages = ''; if (/^r[0-9a-z]+$/.test(id)) { const r = refs().find(x => x.id === id); if (!r) throw new Error('没有这篇范文'); title = r.name; pages = r.imgDesc || ''; } else { const g = (glib && glib.NID || /^[0-9a-f]{24}$/).test(id) && glib.get(id); if (!g) throw new Error('爆款库里没有这篇'); title = g.title; lay = (g.ai && g.ai.layout) || ''; pages = (g.ai && g.ai.pagesText) || ''; }
    void lay; void pages; // 林总 12-02：不再排进需求箱等人手写代码；加进来马上让 AI 看原帖写「版式说明书」，通用画图器照着画（一两分钟）
    R[id] = { id, title: String(title).slice(0, 60), by: me.name, at: Date.now(), status: 'auto' }; wj(path.join(D, 'layreq.json'), R); tplStyle(id).catch(() => { }); return R[id]; }
  function pinTpl(id) { if (/^r[0-9a-z]+$/.test(String(id || ''))) { const r = refs().find(x => x.id === String(id)); if (!r) throw new Error('没有这篇范文'); return { id: r.id, title: String(r.name || '').slice(0, 60), sub: '自家范文', text: String(r.text || ''), pages: r.imgDesc || '', src: '范文', pin: true }; }
    const g = glib && glib.get && (glib && glib.NID || /^[0-9a-f]{24}$/).test(String(id || '')) ? glib.get(String(id)) : null; if (!g) throw new Error('爆款库里没有这一篇');
    const text = String(g.desc || '').trim().slice(0, 900), pages = String((g.ai && g.ai.pagesText) || '').trim().slice(0, 900); if ((text + pages).length < 30) throw new Error(`《${String(g.title || '').slice(0, 20)}》没读到正文和内页文字，没法照着写，把它去掉再试`);
    return { id: String(id), title: String(g.title || '').slice(0, 60), sub: (g.ai && g.ai.trick) || '指定爆款', text, pages, src: '爆款库', pin: true }; }
  // 一键出一套（林总 2026-11-28：学爆文工厂一次出 30 篇、30 个版式）：每篇换一个版式，这家店用得少的排前面
  function pickLayouts(n, B, scope, picked) { const keys = scope === 'pick' ? picked : Object.keys(LAYOUTS).filter(k => scope === 'all' || LAYOUTS[k].list); const used = new Map(); // scope=pick：出稿页自己勾了哪几个版式就在这几个里轮
    batches().filter(b => b.brief === B.id && b.kind !== 'manual' && b.kind !== 'oc').forEach(b => b.notes.forEach(x => { const k = x.layout || b.layout; used.set(k, (used.get(k) || 0) + 1); }));
    const order = keys.map(k => ({ k, u: used.get(k) || 0, r: Math.random() })).sort((a, c) => a.u - c.u || a.r - c.r).map(x => x.k); const out = []; for (let i = 0; i < n; i++) out.push(order[i % order.length]); return out; }

  // 林总 2026-11-27 发的 YES 菜单（各店通用；必吃榜是水东街店、宝藏榜是华强北店的，别的店不能说上榜）
  const YES_MENU = { '王牌推荐': [['爆膏奶油虾', 99], ['蒜巴掌大生蚝', 29], ['椒盐玉米', 32], ['秘汁捞花甲', 38], ['XO酱啫花菜煲', 38], ['榨菜蒸鲜吊龙', 49], ['古法酥脆黄花鱼', 58], ['爆炒鱿鱼须', 65], ['黑椒雪花牛肉粒', 68], ['海胆炒饭2.0', 58], ['椒盐皮皮虾', 108]],
    '海鲜粥': [['青虾粥', 88], ['青虾蟹粥', 118]],
    '粤味海鲜': [['蒜蓉粉丝蒸扇贝', 16], ['金不换炒海瓜子', 26], ['金银蒜蓉蒸黄金贝', 48], ['椒盐鱿鱼须', 49], ['白灼火箭鱿鱼筒', 58], ['豉汁炒花甲', 58], ['古法盐焗海螺', 68], ['紫苏豉汁炒圣子王', 78], ['咸蛋黄鸡翅虾', 78], ['秘汁捞花螺', 98], ['港式避风塘炒肉蟹', 178], ['牛油黑椒波龙', 238], ['椒盐九肚鱼', 49], ['秋葵捞鱿筒', 56], ['藤椒蒸鲈鱼', 58], ['吊龙牛肉粥', 68], ['台式胡椒花螺', 98], ['招牌胡椒虾', 98], ['爆膏奶油蟹', 99], ['生猛姜葱炒蟹', 108]],
    '锅气小炒': [['反沙凤梨', 26], ['白切鲜粉肠', 38], ['姜葱爆炒猪肝', 38], ['沙姜猪手', 38], ['避风塘鸡中翅', 48], ['椒盐鸭下巴', 49], ['姜葱爆炒鲜吊龙', 58], ['韭菜爆炒鱿鱼筒', 59], ['爽脆拌鱼皮', 26], ['金不换炒白贝', 28], ['串串香鱿鱼须', 28], ['胜瓜滑蛋浸鲜贝', 36]],
    '啫煲': [['枸杞猪肝瘦肉汤', 33], ['咸蛋黄焗贝贝南瓜', 36], ['猛火啫大肠', 49], ['猛火啫靓鱼扣', 56], ['广式牛杂煲', 58]],
    '蔬菜': [['猪油渣炒菜心', 29], ['瑶柱金蒜蒸胜瓜', 35], ['豆豉鲮鱼炒油麦菜', 35], ['铁板姜汁芥兰吊龙', 42]],
    '主食': [['碎碎蛋爆炒米粉', 26], ['老广干炒牛河', 29]],
    '饮品': [['清甜茅根竹蔗', 15], ['爆打柠檬茶', 19]] };
  { const L = briefs(); let ch = false; L.forEach(b => { if (!b.menu && /YES|也是大排档/.test((b.brand || '') + b.storeTitle)) { b.menu = YES_MENU; b.dishes = { '海鲜': ['秘汁捞花甲', '蒜巴掌大生蚝', '椒盐皮皮虾', '台式胡椒花螺', '金不换炒海瓜子', '咸蛋黄鸡翅虾'], '小炒': ['椒盐玉米', '反沙凤梨', '椒盐鸭下巴', '黑椒雪花牛肉粒', '避风塘鸡中翅', '猛火啫大肠'], '主食': ['海胆炒饭2.0', '碎碎蛋爆炒米粉', '老广干炒牛河', '青虾粥'], '饮品': ['爆打柠檬茶', '清甜茅根竹蔗'] }; b.facts = String(b.facts || '').replace(/；?爆膏奶油虾用的是罗氏虾（不是龙虾）/, '') + '；爆膏奶油虾 99 元，用的是罗氏虾（不能写成龙虾）；这家店没有上必吃榜/宝藏榜（那是水东街店、华强北店的），不能写上榜'; ch = true; } }); if (ch) wj(BF, L); }
  { if (!META.seed5) { try { const S5 = require('./glseed5'); const L = briefs(), ST0 = stores(); let i = 0; const b1 = L.find(x => x.id === 'b1') || {};
      S5.stores.forEach(st => { if (!ST0.some(x => x.id === st.id || x.name === st.name)) ST0.push(Object.assign({ slot: '', star: '', years: '' }, st)); });
      S5.pool.forEach(sh => { if (!ST0.some(x => x.name === sh.name)) ST0.push(Object.assign({ id: 'sp' + Date.now().toString(36) + (i++), planted: false, slot: '', price: '', star: '', years: '', hours: '', addr: '', src: '自家内容库', verify: true }, sh)); });
      S5.briefs.forEach(b => { if (!L.some(x => x.id === b.id || x.store === b.store)) L.push(Object.assign({}, b, { menu: YES_MENU, dishes: b1.dishes || {} })); });
      wj(SF, ST0); wj(BF, L); META.seed5 = Date.now(); saveMeta(); log(`[攻略平台] 新建 ${S5.briefs.length} 份门店任务书，门店池补 ${S5.pool.length} 家周边店（待核对）`); } catch (e) { log('[攻略平台] 建门店任务书出错：' + e.message); } } }
  const menuText = B => B.menu ? Object.entries(B.menu).map(([c, l]) => `${c}：${l.map(([n, pz]) => `${n}${pz}`).join('、')}`).join('；') : '';

  // ---------- AI 复审（林总 2026-11-27）：写完交给另一个模型当审稿员挑错并改一版；改完程序再核一遍，错更少才采用，改前改后都留着给人看 ----------
  // 逐句替换：edits=[{old,new}]，只动字符串，不动店单结构/话题/状态
  function applyEdits(got, edits, nt) { const fixed = JSON.parse(JSON.stringify(got)); let hit = 0;
    const walk = (o, k) => { const v = o[k]; if (typeof v === 'string') { let t = v; edits.forEach(e => { if (t.includes(e.old)) { t = t.split(e.old).join(e.new); hit++; } }); o[k] = t.replace(/[，,]{2,}/g, '，').replace(/^[，,]\s*/, ''); } else if (v && typeof v === 'object') Object.keys(v).forEach(x => walk(v, x)); };
    Object.keys(fixed).filter(k => !['tags', 'id', 'no', 'status', 'aiReview', 'check', 'notes', 'plan', 'tpl', 'revs', 'images', 'pinStyle'].includes(k)).forEach(k => walk(fixed, k)); if (nt) fixed.title = nt; return { fixed, hit }; }
  // ---------- 审稿员写意见 → AI 按意见改（林总 2026-11-27：员工直接在上面填哪里要改，AI 自动改好返回，不用都经过我）----------
  const revising = new Set();
  // 服务器更新会打断正在改的稿：启动时把卡住的「正在改」清掉，留一句话让人再点一次
  setTimeout(() => { try { batches().forEach(b => { let ch = false; b.notes.forEach(n => { if (n.revising) { delete n.revising; n.notes.push({ t: '🤖 AI 改稿被系统更新打断了，请再点一次「要改」', who: 'AI', at: Date.now() }); ch = true; } }); if (ch) wj(path.join(BD, b.id + '.json'), b); }); } catch (e) { } }, 20e3);
  // 审稿人可以要求「加几条」：只允许往这些列表后面加，形状固定（不让加新店、新菜）
  const ADDF = { tips: null, route: ['t', 'place', 'do', 'tip'], spots: ['place', 'tip'], good: ['place', 'why'], skip: ['place', 'why'], streets: ['place', 'why'], navs: ['place', 'why', 'nav', 'tip'], stay: ['area', 'why', 'fit'], traffic: ['how', 'detail'] };
  function applyAdds(n, adds) { let cnt = 0; (Array.isArray(adds) ? adds : []).slice(0, 4).forEach(a => { const f = String((a && a.field) || ''); if (!(f in ADDF) || !Array.isArray(a.items)) return; const keys = ADDF[f]; const arr = Array.isArray(n[f]) ? n[f] : (n[f] = []);
      a.items.slice(0, 10).forEach(it => { if (arr.length >= 18) return; let v; if (!keys) { v = String(typeof it === 'string' ? it : (it && (it.text || it.tip)) || '').trim().slice(0, 70); if (!v || arr.includes(v)) return; } else { if (!it || typeof it !== 'object') return; v = {}; keys.forEach(k => { v[k] = String(it[k] || '').trim().slice(0, 60); }); if (!v[keys[0]] && !v[keys[1]]) return; } arr.push(v); cnt++; }); }); return cnt; }
  async function aiRevise(bid, no, ask, who, pg) {
    const key = bid + ':' + no; if (revising.has(key)) return; revising.add(key);
    const f = path.join(BD, bid + '.json'); const setN = fn => { const b = getBatch(bid); const n = b && b.notes.find(x => x.no === +no); if (n) { fn(n, b); wj(f, b); } return n; };
    setN(n => { n.revising = { ask, who, at: Date.now() }; });
    try {
      const b0 = getBatch(bid); const n0 = b0.notes.find(x => x.no === +no); const B = briefs().find(x => x.id === b0.brief) || {};
      const pick = n => ({ title: n.title, cover: n.cover, body: n.body, sections: (n.sections || []).map(sc => ({ h: sc.h, items: sc.items.map(i => ({ shop: i.name, say: i.main ? undefined : i.say })) })), route: n.route, stay: n.stay, traffic: n.traffic, spots: n.spots, tips: n.tips, yes: n.yes, good: n.good, skip: n.skip, intro: n.intro, tagline: n.tagline, coverSub: n.coverSub, tags: n.tags });
      const PG = pg && Array.isArray(pg.pages) ? pg.pages.map(t => String(t || '').slice(0, 600)).slice(0, 14) : []; const pno = pg && +pg.page > 0 ? +pg.page : 0;
      const pgTxt = PG.length ? `【每一页图上的字（审稿人说「图5／第5张／第5页」就是下面的第 5 页；一行是图上的一段，长句会被拆成几行）】\n${PG.map((t, i) => `—— 第 ${i + 1} 页 ——\n${t}`).join('\n')}\n` : '';
      const prompt = `你是这篇小红书攻略的作者。审稿同事看完提了修改意见，请按意见改。
【审稿意见（${who}）】${ask}
${pno ? `【审稿人是点开第 ${pno} 页的图提的意见】意见里的「这里／这张图／这一页」都指第 ${pno} 页，只改这一页上的内容。\n` : ''}${pgTxt}【门店事实（以这个为准）】${B.storeTitle || ''}｜${B.address || ''}｜营业${B.hours || ''}｜人均${B.price || ''}｜${B.facts || ''}
【菜单（菜名价格只能用这些）】${B.menu ? menuText(B) : ''}
【规矩】只改意见说到的地方，其他一个字都别动；意见里关于字号、字体、颜色、图片位置的部分不归你管（另有人处理），没有文字要改就 edits 留空、reply 写「文字不用改」。审稿人没让你加内容，就不要自己为了「排满」去加长文字；审稿人明确说要「加几条／多写点／补充／太空了加点内容」，就照他说的条数加（没说条数加 3 条），用 adds 加在那一页对应的列表后面。新加的内容只写稳妥、通用、肯定不会错的（怎么排队、什么时候去、带什么、怎么避坑），不写具体票价、车次线路号、营业时间、电话，不和已有的重复，口吻和长度跟原来那几条一样；不加新店、新菜、新景点、新营业时间；正文里「${B.storeTitle || 'YES也是大排档'}」的全称要保留；封面和标题不能有店名；不用套话（${CLICHE.join('、')}）。意见里要你删的就删（new 写空）。
改的方式：不要重写整篇，只给「把哪句原话换成什么」。old 必须是原稿里一字不差能找到的一段，new 是换掉后的话。意见要改标题才给 title（≤20 字）；意见要改话题才给 tags（完整的新话题列表，8–10 个，要有 #YES也是大排档）。
要加内容时用 adds：field 只能是这几个之一，items 的样子要和原稿里那一项一模一样——tips（每项是一句话）、route（{"t":"时间","place":"","do":"","tip":""}）、spots（{"place":"","tip":""}）、good／skip／streets（{"place":"","why":""}）、navs（{"place":"","why":"","nav":"","tip":""}）、stay（{"area":"","why":"","fit":""}）、traffic（{"how":"","detail":""}）。先看那一页图上的字对应原稿的哪个字段，再往那个字段加。要删掉列表里的某一条：edits 里 old 写那一条的原话、new 写空。
只输出 JSON：{"edits":[{"old":"","new":""}],"adds":[{"field":"tips","items":[]}],"title":"","tags":[],"reply":"一句话告诉审稿同事改了什么（加了几条、改了哪句），≤40字；要是没法改，说清为什么、请他怎么写"}
原稿：
${JSON.stringify(pick(n0)).slice(0, 9000)}`;
      const r = await llm(prompt); const J0 = parseJ(r.text);
      const edits = (Array.isArray(J0.edits) ? J0.edits : []).map(e => ({ old: String((e && e.old) || ''), new: String((e && e.new) || '') })).filter(e => e.old.length >= 2 && e.old !== e.new && !(/YES也是大排档/i.test(e.old) && !/YES也是大排档/i.test(e.new) && !/删|去掉|不要/.test(ask))).slice(0, 20);
      let nt = J0.title && String(J0.title).trim() !== n0.title ? String(J0.title).trim().slice(0, 24) : ''; if (nt && brandRe(B.storeTitle ? B : { storeTitle: 'YES也是大排档', brand: [] }).test(nt)) nt = '';
      const tags = Array.isArray(J0.tags) && J0.tags.length >= 5 ? J0.tags.map(t => '#' + String(t).trim().replace(/^#/, '')).filter(t => t.length > 1).slice(0, 10) : null;
      const { fixed, hit: hit0 } = applyEdits(n0, edits, nt); const added = applyAdds(fixed, J0.adds); const hit = hit0 + added;
      // 删空的那几条从列表里拿掉
      Object.keys(ADDF).forEach(k => { if (Array.isArray(fixed[k])) fixed[k] = fixed[k].filter(v => typeof v === 'string' ? v.trim() : v && Object.values(v).some(x => String(x || '').trim())); });
      setN((n, b) => { const before = { title: n.title, body: n.body, tags: n.tags };
        const changed = hit || nt || tags; if (changed) { ['title', 'cover', 'body', 'sections', 'route', 'stay', 'traffic', 'spots', 'tips', 'yes', 'good', 'skip', 'streets', 'navs', 'intro', 'tagline', 'coverSub', 'ending'].forEach(k => { if (fixed[k] !== undefined) n[k] = fixed[k]; }); if (tags) { if (!tags.includes('#YES也是大排档')) tags.unshift('#YES也是大排档'); n.tags = tags.slice(0, 10); } n.edited = { who: 'AI（按' + who + '的意见）', at: Date.now() }; }
        n.revs = (n.revs || []).concat([{ ask, who, at: Date.now(), ok: !!changed, n: hit + (nt ? 1 : 0) + (tags ? 1 : 0), reply: String(J0.reply || '').slice(0, 80), before }]).slice(-10);
        n.status = changed ? 'todo' : n.status; n.notes.push({ t: changed ? `🤖 AI 已按意见改好（${String(J0.reply || '改了 ' + hit + ' 处').slice(0, 60)}），请再看一眼` : LAYRE.test(ask) ? '🤖 文字不用改（排版方面的意见已转到「提需求」）' : `🤖 AI 这次没改动：${String(J0.reply || '').trim().slice(0, 70) || '没找到意见说的地方'}。可以点上面那一页的图，在图旁边直接写这一页要改什么`, who: 'AI', at: Date.now() });
        if (b.kind !== 'manual' && b.kind !== 'oc' && B.storeTitle) { try { n.check = check(n, B, b); } catch (e) { } } delete n.revising; });
    } catch (e) { setN(n => { delete n.revising; n.notes.push({ t: '🤖 AI 改稿出错：' + e.message.slice(0, 60) + '，请稍后再点一次「要改」', who: 'AI', at: Date.now() }); }); log('[攻略平台] AI 按意见改稿出错：' + e.message); }
    finally { revising.delete(key); }
  }
  async function aiReview(got, B, pool, main, batch, plan) {
    const pick = n => ({ title: n.title, cover: n.cover, body: n.body, ending: n.ending, tags: n.tags, sections: n.sections.map(sc => ({ h: sc.h, items: sc.items.filter(i => !i.main).map(i => ({ shop: i.name, say: i.say })) })), route: n.route, spots: n.spots, yes: n.yes, stay: n.stay, traffic: n.traffic, tips: n.tips, navs: n.navs, good: n.good, skip: n.skip });
    const shops = pool.map(sh => `${sh.name}｜${sh.area}${sh.far ? '｜离主店远（要坐车）' : '｜主店附近'}｜营业${sh.hours || '不详'}`).join('\n');
    const prompt = `你是小红书攻略的审稿编辑，专门挑会被本地人挑错、会被平台判成广告或 AI 文的地方。下面是一篇刚写好的稿子（JSON），请逐项检查，然后指出要改的句子。${batch.voice === 'brand' ? '\n【这篇是品牌官方号发的攻略，店家口吻说「我们家」是对的，不要改成游客或顾客口吻；反过来，凡是写成顾客亲身体验的句子（吃过、排过队、朋友推荐）都要改掉；菜的产地、到货频率、用料品种如果门店事实里没写，也要删掉】' : ''}
【门店事实（以这个为准）】${B.storeTitle}｜${B.address}｜营业${B.hours}｜人均${B.price}｜${B.facts || ''}
【菜单（菜名价格只能用这些）】${menuText(B) || ''}
【可用的周边店（店名、位置、营业时间以这个为准）】
${shops}
【同一批别的篇已经用过的标题】${batch.notes.map(x => x.title).join('；') || '无'}
【程序已经查出来的硬伤（必须改掉）】${check(got, B, batch).filter(c => c[0] === 'err').map(c => c[1]).join('；') || '无'}
【这些不算问题，别改】话题里的 ${B.tagsMust.join(' ')} 是固定话题；正文和清单里写「${B.storeTitle}」全称是对的、必须保留（只是封面和标题不能有），别把它改成「那家排档」；周边店营业时间写「不详」的照常可以写，只是不写具体几点；sections 里没有主店是对的（程序会自己放进去）。
【标题】程序已经查过标题（地点词、需求词、长度、店名、重复）。上面「硬伤」里没提标题，就说明标题合格，不要给 title、也不要把标题列进 problems；口语化、带标点表情的标题是故意学的爆款句式。
【要检查的】
1. 事实：地址、地铁口、营业时间、价格、菜名和上面对不上的；把罗氏虾写成龙虾的；说上了什么榜但事实里没写的。
2. 地理和时间：路线来回折返；「离主店远」的店被写成步行顺路；排的时间不在店的营业时间里；正文和清单里的店对不上。
3. 不像真人：套话（嘬手指、不踩雷、天花板、封神、绝绝子、救命、谁懂啊等）、排比堆砌、每段一个格式、太书面；编造的亲身经历细节（刚好碰上、土著朋友甩来）；正文里提主店超过 2 次或写「见图片」。
4. 规则：标题 ≤20 字要有地点词和需求词；封面和标题不能有店名/大排档；禁用词：${(B.banned || []).join('、')}。
5. 同批重复：标题、开头和别的篇太像。
改的方式：edits 只用来改硬伤——禁用词、上面列的套话词、「见图片」、说上榜、把虾写成龙虾。old 是原稿里一字不差、带着那个词的一小段（≤40 字），new 只把那个词换掉或删掉，其余字不动。口吻、文风、开头结尾、「去了几次」这类说法、你觉得不够好的句子，一律不要改写（这些稿子是故意写得口语、像真人随手记的，润色会让它更像 AI）；这类意见和事实疑点只写进 problems，由人来判断。标题有问题才给 title（≤20 字，必须有地点词，且含 吃/美食/夜宵/攻略/逛/玩/清单/推荐/去哪 其中一个）。problems 只写你有把握的真问题，没问题就写空数组、edits 也空。
只输出 JSON：{"problems":[{"level":"err 或 warn","where":"title/body/route/…","text":"问题，≤40字"}],"title":"新标题，没问题就不写","edits":[{"old":"原稿里的原话","new":"换成的话"}]}
原稿：
${JSON.stringify(pick(got)).slice(0, 9000)}`;
    const r = await llm(prompt, cfg.glReviewModels || ['qwen-max', 'deepseek-v4.1-flash', 'qwen-plus']); const J0 = parseJ(r.text);
    const problems = (J0.problems || []).slice(0, 20).map(x => ({ level: x.level === 'err' ? 'err' : 'warn', where: String(x.where || '').slice(0, 16), text: String(x.text || '').slice(0, 80) })).filter(x => x.text);
    const out = { model: r.model, problems, adopted: false, at: Date.now() };
    // 只按「原话→新话」逐处替换，其余字段（店单、路线、景点、话题）原样保留，改不坏结构
    const allEdits = (Array.isArray(J0.edits) ? J0.edits : []).map(e => ({ old: String((e && e.old) || ''), new: String((e && e.new) || '') })).filter(e => e.old.length >= 2 && e.old !== e.new && !(/YES也是大排档/i.test(e.old) && !/YES也是大排档/i.test(e.new))).slice(0, 12);
    // 11-28 自查：审稿员爱「润色」，把「五点开门就排队，必冲」改成「非常推荐」、把开头的钩子改成「有很多美食，推荐大家试试」，越改越像 AI。
    // 所以只自动改硬伤（禁用词、套话清单里的词、见图片、上榜、龙虾），而且只许小改；别的意见照样列出来给人看，由人决定。
    const hardRe = new RegExp([...(B.banned || []), ...CLICHE, '见图', '看图片', '主店部分', '必吃榜', '宝藏榜', '上榜', '龙虾'].filter(Boolean).map(reEsc).join('|'));
    const edits = allEdits.filter(e => hardRe.test(e.old) && e.old.length <= 60 && e.new.length <= e.old.length + 8); out.skipped = allEdits.length - edits.length; // 正文里的全称要留着（林总：关键词要完整的 YES也是大排档）
    let nt = J0.title && String(J0.title).trim() !== got.title ? String(J0.title).trim().slice(0, 24) : ''; if (nt && (CLICHE.some(w => nt.includes(w)) || brandRe(B).test(nt) || /不踩雷|避雷|闭眼/.test(nt))) nt = '';
    if (nt && !check(got, B, batch).some(c => /标题/.test(c[1]))) { nt = ''; out.titleKept = true; } // 程序没查出标题有毛病就不让审稿员换标题：它爱把学来的爆款句式改成「XX美食推荐清单」这种平的
    if (edits.length || nt) {
      const fixed = JSON.parse(JSON.stringify(got)); let hit = 0;
      const walk = (o, k) => { const v = o[k]; if (typeof v === 'string') { let t = v; edits.forEach(e => { if (t.includes(e.old)) { t = t.split(e.old).join(e.new); hit++; } }); o[k] = t.replace(/[，,]{2,}/g, '，').replace(/^[，,]\s*/, ''); } else if (v && typeof v === 'object') Object.keys(v).forEach(x => walk(v, x)); };
      Object.keys(fixed).filter(k => !['tags', 'id', 'no', 'status', 'aiReview', 'check', 'notes', 'plan', 'tpl', 'pinStyle'].includes(k)).forEach(k => walk(fixed, k));
      if (nt) fixed.title = nt;
      const bx = Object.assign({}, batch, { notes: batch.notes.filter(o => o !== got && o.no !== got.no) }); // 别拿原稿自己跟改后的比
      const errs = n => check(n, B, bx).filter(c => c[0] === 'err').length, warns = n => check(n, B, bx).filter(c => c[0] === 'warn').length;
      const better = errs(fixed) < errs(got) || (errs(fixed) === errs(got) && warns(fixed) <= warns(got));
      out.edits = edits.length; out.hit = hit;
      if (!hit && !nt) out.why = '审稿员给的原话在稿子里找不到，没改';
      else if ([...String(fixed.body)].length < [...String(got.body)].length * 0.6) out.why = '改后的正文砍得太多，没采用';
      else if (better) { out.adopted = true; out.before = { title: got.title, body: got.body }; return { note: fixed, review: out }; }
      if (!out.why) { out.why = '改完的版本问题没变少，没采用'; out.fixedCheck = check(fixed, B, bx).map(c => c.join(':')).slice(0, 8); out.fixedTitle = fixed.title; }
    } else if (!problems.length) out.why = '没挑出问题';
    return { note: got, review: out };
  }
  // ---------- 每篇的变量由程序分配（林总 2026-11-27：重复率高的根子是输入一样、规则锁死骨架、没人管差异）----------
  const ANGLES = {
    list: ['纯清单', '按品类分组列店名，开头一两句纠结/求助口吻就够，正文短', [150, 230]],
    order: ['点单清单', '按店分段，写几个人去、点了什么、怎么点不浪费，像吃完回来记的账', [260, 380]],
    qa: ['问答式', '用 3–5 个读者真会问的问题当小标题（如「出来几点去不排队？」），每个问题下面直接给答案', [280, 420]],
    rank: ['红黑榜', '分「值得去 / 顺路打卡 / 不建议专程」三档，每档说清楚理由，敢说缺点', [300, 450]],
    nav: ['导航避坑', '列 4–6 个会走错、会白跑的点：只搜名字会导到哪、该导航到哪、几点去', [320, 480]],
    truth: ['大实话', '「去之前希望有人告诉我的几件事」，一条一个真实可用的提醒', [260, 400]],
    route: ['时间轴', '按一天的时间顺序写，几点到哪、做什么、在哪吃，路线不走回头路', [360, 550]]
  };
  const LAYOUT_ANGLE = { allcheck: ['list'], treat: ['list', 'order'], friends: ['list'], icloud: ['list'], chat: ['list'], helpme: ['qa'], tier: ['rank'], kraft: ['list'], table: ['list'], news: ['order'], mint: ['order'], greyblock: ['list'], thumbs: ['list'], bigarea: ['list'], clean: ['list', 'order'], green: ['rank', 'truth'], nav: ['nav'], memo: ['list', 'qa'], hand: ['qa', 'order'], star: ['rank', 'list'], route: ['route'] };
  const CLICHE = ['嘬手指', '舔', '鲜掉眉毛', '不踩雷', '天花板', '封神', '绝绝子', '救命', 'yyds', '闭眼冲', '前胸贴后背', '完美收官', '一绝', '无限回购', '谁懂啊'];
  function makePlans(n, B, layout, pool) {
    const recent = batches().filter(b => b.brief === B.id).slice(0, 6).flatMap(b => b.notes);
    const useOf = f => { const m = new Map(); recent.forEach(x => [].concat(f(x) || []).forEach(v => m.set(v, (m.get(v) || 0) + 1))); return m; };
    const angU = useOf(x => x.plan && x.plan.angle), tagU = useOf(x => x.tags), leadU = useOf(x => x.plan && x.plan.lead), shopU = useOf(x => x.sections && x.sections.flatMap(sc => sc.items.map(i => i.name)));
    const mixL = Array.isArray(layout) ? layout : null; const angB = new Map(); // 每篇不同版式时：各篇按自己版式偏好的角度来，一批里尽量不重复
    const pref = mixL ? [] : (LAYOUT_ANGLE[layout] || []); const angles = [...pref, ...Object.keys(ANGLES).filter(a => !pref.includes(a)).sort((a, c) => (angU.get(a) || 0) - (angU.get(c) || 0) || Math.random() - 0.5)];
    const dishes = [...new Set([B.mustDish, ...Object.entries(B.dishes || {}).filter(([c]) => !/饮|甜品|主食|酒|茶/.test(c)).flatMap(([, l]) => l)])].filter(Boolean).sort((a, c) => (leadU.get(a) || 0) - (leadU.get(c) || 0) || Math.random() - 0.5);
    const opt = (B.tagsOpt || []).filter(t => !(B.tagsMust || []).includes(t)); const nOpt = Math.max(2, Math.min(4, (B.tagsTotal || 9) - (B.tagsMust || []).length - 3));
    const plans = []; const usedTags = new Map();
    for (let k = 0; k < n; k++) {
      let angle = angles[k % angles.length]; if (mixL) { const pk = (LAYOUT_ANGLE[mixL[k]] || []).filter(a => ANGLES[a]); angle = (pk.length ? pk : angles).slice().sort((a, c) => (angB.get(a) || 0) - (angB.get(c) || 0))[0]; angB.set(angle, (angB.get(angle) || 0) + 1); }
      const A = ANGLES[angle];
      const tags = opt.slice().sort((a, c) => (usedTags.get(a) || 0) - (usedTags.get(c) || 0) || (tagU.get(a) || 0) - (tagU.get(c) || 0) || Math.random() - 0.5).slice(0, nOpt); tags.forEach(t => usedTags.set(t, (usedTags.get(t) || 0) + 1));
      const near = pool.filter(sh => !sh.far), far = pool.filter(sh => sh.far).sort((a, c) => (shopU.get(a.name) || 0) - (shopU.get(c.name) || 0) || Math.random() - 0.5);
      // 附近的店多了以后（门店池补到 20 多家），每篇只给 15 家、按最近用得少的排、每篇错开 5 家，免得同一批每篇都写同样几家
      const nearS = near.slice().sort((a, c) => (shopU.get(a.name) || 0) - (shopU.get(c.name) || 0)); const nearK = nearS.length > 16 ? [...nearS.slice(k * 5 % nearS.length), ...nearS].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, 15) : nearS;
      const shops = [...nearK, ...far.slice(k * 3 % Math.max(1, far.length)), ...far].filter((v, i, arr) => arr.indexOf(v) === i).slice(0, Math.max(nearK.length, 10));
      plans.push({ angle, angleName: A[0], angleHow: A[1], len: A[2], lead: dishes[k % dishes.length], tags, aiTags: (B.tagsTotal || 9) - (B.tagsMust || []).length - tags.length, nextDay: k === 0 && Math.random() < 0.5, shops: shops.map(sh => sh.name) });
    }
    return plans;
  }
  function promptFor(B, layout, dir, pool, spots, prev, k, tpl, plan, voice) {
    const P = plan || {}; const brand = voice === 'brand'; /* 品牌官方攻略（林总 2026-11-29）：店家自己的号发，用店家口吻，不装游客/本地博主 */ const dishes = Object.entries(B.dishes).map(([c, l]) => `${c}：${l.join('、')}`).join('；');
    const shops = P.shops ? pool.filter(sh => P.shops.includes(sh.name)) : pool;
    const shopLines = shops.map(sh => `- ${sh.name}｜${sh.area}${sh.far ? '｜离主店远（坐地铁才到，只能写成另找时间去，不能写成步行顺路）' : '｜主店附近'}｜${sh.cat}｜人均${sh.price}｜营业${sh.hours}｜招牌：${sh.dishes}`).join('\n');
    const L = LAYOUTS[layout]; const ref = refs().filter(r => refKind(r) === 'gl').sort(() => Math.random() - 0.5)[0]; // 品宣范文不拿来学攻略写法
    return `${brand ? `你是「${B.storeTitle}」品牌官方账号的内容编辑，以店家身份（我们／我们家）写一篇「${dir.name}」方向的图文攻略：帮来${B.city || '深圳'}的人把附近的吃喝玩安排好，顺带介绍我们自己的店。这篇由品牌官方号发布，大方说是我们家，不装成游客、本地博主或顾客，不写任何「我去吃过」「朋友带我去」之类的消费体验；介绍别家店用「值得去试试」「招牌是…」这种推荐口吻。标题、封面、正文都不能用博主人设的说法：「本地人」「私藏」「熬夜整理」「帮你踩坑」「亲测」「抄作业」「为什么没人告诉我」之类都不行；下面给的爆款范文只学它的分类和信息顺序，不学它的口吻。` : `你是小红书本地生活博主，写一篇「${dir.name}」方向的图文攻略（顺带推荐${B.city || '深圳'}一家${B.storeType || '海鲜大排档'}），要像真实游客或本地人自己整理的，不能像广告。`}版式「${L.name}」只决定图怎么排，你只写文字。
【读者】${B.audience}
【这篇的写法（程序已定，必须照做）】
- 角度：${P.angleName || '自选'}——${P.angleHow || ''}；正文 ${P.len ? P.len[0] + '–' + P.len[1] : '300–500'} 字。
${tpl && tpl.pin ? `- 同事指定这篇要照着下面这篇真实爆款写：《${tpl.title}》\n  它的正文：${tpl.text.replace(/\s+/g, ' ').slice(0, 600)}\n${tpl.pages ? `  它每一页图上写的：${String(tpl.pages).replace(/\s+/g, ' ').slice(0, 500)}\n` : ''}  学它${brand ? '' : '的标题句式、开头口吻、'}${brand ? '的' : ''}段落顺序和内容的分法（先写什么后写什么、分几类、每类放几家），换成我们的城市、店和菜${brand ? '；口吻一律用店家自己的' : ''}。原句不能照搬（连着十来个字一样会被打回重写），不借它的榜单名义和数字，它提到的店一家都不能写。\n` : tpl ? `- ${brand ? '参考这篇真实爆款的信息结构（只学怎么分类、先写什么，不学口吻，标题用店家自己的话）' : '学这篇真实爆款的标题句式和开头口吻'}（套路「${tpl.sub}」）：《${tpl.title}》 ${tpl.text.replace(/\s+/g, ' ').slice(0, 260)}\n  ${brand ? '只学结构，' : '只学句式和口吻，'}城市、店、原句都不能照搬，不借它的榜单名义和数字。\n` : ''}- 菜名、价格只能用菜单上的（不能编菜名）：${menuText(B) || dishes}
- 主店这篇主推「${P.lead || B.mustDish}」，yes.dishes 第一道写它${P.lead && P.lead !== B.mustDish ? `；「${B.mustDish}」也要写，放后面` : ''}，再从菜单里挑 1–2 道。菜单：${dishes}
- ${P.nextDay ? '可以有 1 个「第二天早餐」分类。' : '不要写「第二天早餐」。'}
${B.facts ? `【固定事实，原样写，不能改】${B.facts}\n` : ''}【规则】
1. 标题 ≤20 字，有地点词＋需求词（${B.titleRule}），往「${dir.words.join('」「')}」靠。${brand ? '封面和标题以攻略信息为主，不用堆店名。' : '封面和标题不能出现店名、品牌名、「大排档」。'}
2. 主店「${B.storeTitle}」程序会单独放成「${B.mainCat || '晚饭·' + (B.storeType || '海鲜大排档')}」排第 2 家，sections 里不要写它；正文里提它时用一句具体的话（菜＋什么时候去），不能写「见图片」这种话，全文提主店不超过 2 次。
3. sections 只用下面列的店（店名照抄）：第一类叫「中午垫一口」放 1 家粉面/小吃，后面 2–3 类按真实品类分（不同品类别混一起），共 ${L.list ? '8–14' : '6–9'} 家，每家 say 写 18–30 字招牌菜＋口感。正文里提到的店也要写全名。
4. route 7–9 站，时间要在各店营业时间内，按地理顺序走不折返，「离主店远」的店不能进同一天步行路线；spots 必须有 ${(B.mustSpots || []).join('、') || '1 个景点'}，可再加：${B.optSpots.join('、')}。
5. 只写常识性、不会错的信息：不写门票价格、开放时间、具体门/出口编号（固定事实里给的除外），不编亲身经历细节（「刚好碰上」「土著朋友甩来」这类别写）${brand ? '，也不写任何顾客视角的体验和评价（「吃完」「排了多久」「回头客都说」）；自家菜只写口感、吃法和菜单上有的信息，产地、到货频率、用料品种、做法工序这些只有固定事实里写了才能写（比如没写产地就不能写「湛江来的」「每日到货」），不写「全网最」「必吃榜第一」「点单率最高」「卖得最好」这种夸大或没数据撑的说法' : ''}；不写哪家店搬走了、关门了、被清退了、导航会带错到哪里这种你没法确定的事。
6. 不用这些词：${[...B.banned, ...CLICHE].join('、')}；也不说「无广」「自费」「不是广告」。分条内容每段 4–6 条。
7. tags 只写 ${P.aiTags || 3} 个跟这篇内容贴的（地点、景点、菜名、场景，如 #白石洲夜宵 #生腌），不带别家店名品牌名；固定话题 ${[...B.tagsMust, ...(P.tags || [])].join(' ')} 程序会加，你不要重复写。
8. cover 2 行（导航避坑可 3–4 行），每行 ≤9 字，像随手记的一句话。
9. 同一批前面写过的标题和结尾不能再用：${prev.length ? prev.map(p => `《${p.title}》「${p.ending}」`).join('；') : '无'}
${ref ? `【我们以前发过的一篇（只学信息密度和 emoji 小标题，不抄）】\n${String(ref.text).slice(0, 700)}\n` : ''}【主店（程序照抄）】${B.storeTitle}｜${B.address}｜人均${B.price}｜${B.hours}
【可用的店】
${shopLines}
【景点】${spots.join('、')}
只输出 JSON：
{"title":"","cover":["",""],"body":"","ending":"正文最后一句","tags":["#"],
"sections":[{"h":"分类名","items":[{"shop":"店名","say":"","stars":4}]}],
"route":[{"t":"10:00","place":"","do":"≤16字","tip":"≤24字"}],
"stay":[{"area":"住宿区域（不写酒店名和价格），写 2–3 个不同区域","why":"≤36字","fit":"≤14字"}],"traffic":[{"how":"3–4 条：从高铁站/机场/口岸过来、市内怎么走、晚上怎么回，如 从深圳北站过来","detail":"≤45字，只写确定的线路站名，不写票价"}],
"spots":[{"place":"","tip":"≤24字"}],
"yes":{"dishes":[{"name":"","line":"≤22字口感/吃法"}],"order":["2人：…","4人：…"],"when":"","fit":"","blurb":"≤70字，${brand ? '店家口吻介绍 2–3 道菜的做法和口感' : '像朋友安利，写 2–3 道菜的口感'}"},
"coverSub":"≤14字","intro":["60–100字","40–70字"],"tagline":"≤16字",
"good":[{"place":"","why":"≤26字"}],"skip":[{"place":"","why":"≤26字真实原因"}],"streets":[{"place":"","why":"≤22字"}],
"tips":["6–8 条，每条 ≤40 字"],
"navs":[{"place":"","why":"≤40字","nav":"≤40字，拿不准就写到正门/游客中心","tip":"≤30字"}]}`;
  }

  function check(n, B, batch) {
    const out = []; const allText = [n.title, n.body, ...(n.cover || []), ...n.sections.flatMap(s => s.items.map(i => i.say)), ...(n.yes.dishes || []).map(d => d.line), ...(n.yes.order || []), n.yes.when, n.yes.fit, ...(n.spots || []).map(s => s.tip), n.yes.blurb, ...(n.intro || []), n.tagline, ...(n.tips || []), ...(n.navs || []).map(v => v.why + v.nav + v.tip), ...['good', 'skip', 'streets'].flatMap(k => (n[k] || []).map(x => x.place + x.why)), ...(n.route || []).map(r => r.do + (r.tip || '')), ...(n.stay || []).map(x => x.area + x.why + x.fit), ...(n.traffic || []).map(x => x.how + x.detail)].join('\n');
    B.banned.forEach(w => { if (allText.includes(w)) out.push(['err', `出现禁用词「${w}」`]); });
    if (!new RegExp(placeWordsOf(B).map(reEsc).join('|')).test(n.title)) out.push(['err', '标题没有地点词']);
    if (n.stay !== undefined && (!(n.route || []).length || !(n.traffic || []).length || !(n.stay || []).length)) out.push(['warn', '行程/住宿/交通有缺，图会少几页']);
    if ((n.traffic || []).length || (n.stay || []).length) out.push(['warn', '住宿、交通的线路站名请人工核对一遍']);
    const lay0 = n.layout || batch.layout; if ((lay0 === 'pin' || (LAYOUTS[lay0] && !LAYOUTS[lay0].list)) && n.tips !== undefined && !(n.tips || []).length) out.push(['warn', '「出发前注意」没写出来，图会少一两页']);
    if (lay0 === 'nav' && n.navs !== undefined && !(n.navs || []).length) out.push(['warn', '「导航避坑」那几页没写出来（这个版式主要看这页），建议这篇重出']);
    if (n.gateWarn) out.push(['warn', 'AI 重写了 3 次还有没达标的：' + String(n.gateWarn).replace(/^不合格：/, '').slice(0, 100)]);
    if (!/(吃|美食|夜宵|攻略|一日游|逛|玩|清单|推荐|去哪)/.test(n.title)) out.push(['err', '标题没有需求词']);
    if ([...n.title].length > 22) out.push(['warn', `标题 ${[...n.title].length} 字，偏长`]);
    if (n.voice === 'brand' || batch.voice === 'brand') out.push(['warn', '品牌官方攻略：只用品牌官方号发；发布时在平台勾选「AI 辅助创作」']);
    if ((n.voice === 'brand' || batch.voice === 'brand') && /本地人|私藏|熬夜|帮你踩|亲测|抄作业|没人告诉我|博主/.test([n.title, (n.cover || []).join(''), n.body].join(''))) out.push(['err', '品牌官方攻略里出现了博主人设的说法（本地人、私藏、熬夜整理、亲测之类），品牌号不能这样写，请改掉']);
    if ((n.voice === 'brand' || batch.voice === 'brand') && /产地|直供|每日|当天|空运|到货|现杀|现开|活虾|活杀|湛江|阳江|大连|进口|点单率|卖得最好|销量第|最受欢迎|回头客/.test(JSON.stringify([n.body, n.yes]))) out.push(['warn', '店家口吻里写了产地／到货／现做／卖得最好这类说法，品牌号发出去就是商家承诺，发布前请和门店核对是真的']);
    if ((n.navs || []).length && (n.layout || batch.layout) === 'nav') out.push(['warn', '导航入口（门、出口、方向）是 AI 写的，发布前要人工核实']);
    if ((n.cover || []).some(l => brandRe(B).test(l))) out.push(['err', '封面出现店名，像广告']);
    if (brandRe(B).test(n.title)) out.push(['warn', '标题出现店名，像广告']);
    if ((n.sections[1] || {}).items && !(n.sections[1].items.length === 1 && n.sections[1].items[0].main)) out.push(['warn', '主店没有单独成一个分类']);
    const flat = n.sections.flatMap(s => s.items); if (!flat[1] || !flat[1].main) out.push(['err', '主店不在清单第 2 位']);
    const dn = (n.yes.dishes || []).map(d => d.name); if (!dn.includes(B.mustDish)) out.push(['err', `主店介绍缺「${B.mustDish}」`]);
    if (dn.length < B.minDishes) out.push(['err', `主店菜品只有 ${dn.length} 道（至少 ${B.minDishes} 道）`]);
    const okD = new Set([B.mustDish, ...Object.values(B.dishes).flat()]); dn.filter(d => !okD.has(d)).forEach(d => out.push(['err', `「${d}」不在主店可写的菜单里`]));
    (B.mustSpots || []).forEach(sp => { if (!(n.spots || []).some(s => String(s.place).includes(sp)) && !(n.route || []).some(r => String(r.place).includes(sp))) out.push(['err', `没写${sp}`]); });
    B.tagsMust.forEach(t => { if (!n.tags.includes(t)) out.push(['err', `缺话题 ${t}`]); });
    if (B.tagsTotal ? n.tags.length < 8 || n.tags.length > 10 : n.tags.filter(t => B.tagsOpt.includes(t)).length !== B.tagsOptN) out.push(['warn', B.tagsTotal ? `话题 ${n.tags.length} 个，应 8–10 个` : `可选话题应选 ${B.tagsOptN} 个`]);
    (n.dropped || []).forEach(s => out.push(['warn', `「${s}」不在门店池，已去掉`]));
    if (flat.length < 5) out.push(['warn', `清单只有 ${flat.length} 家店`]);
    const bl = [...String(n.body || '')].length; if (bl < 120 || bl > 750) out.push(['warn', `正文 ${bl} 字`]);
    const yesMentions = (String(n.body).match(new RegExp(brandWordsOf(B).filter(w => w !== '大排档').map(reEsc).join('|') || 'YES', 'gi')) || []).length; if (yesMentions > 3) out.push(['warn', `正文提主店 ${yesMentions} 次，像广告`]);
    const cl = CLICHE.filter(w => String(n.body).includes(w) || String(n.title).includes(w)); if (cl.length) out.push(['warn', `套话：${cl.join('、')}`]);
    if (/见图|看图片|主店部分/.test(String(n.body).slice(0, -40))) out.push(['err', '正文里写了「见图片」这类话']);
    if (/龙虾[^，。！\n]{0,6}(奶油|爆膏)|(奶油|爆膏)[^，。！\n]{0,6}龙虾/.test(allText)) out.push(['err', '把爆膏奶油虾写成了龙虾（用的是罗氏虾）']);
    if (/必吃榜|宝藏榜|上榜/.test(allText) && B.honors !== true) out.push(['err', '写了上榜（必吃榜/宝藏榜是水东街店、华强北店的，这家店没有）']);
    const fixed = new Set(B.tagsMust); batch.notes.forEach(o => { if (o === n) return; const ov = n.tags.filter(t => !fixed.has(t) && o.tags.includes(t)); if (ov.length > 3) out.push(['warn', `话题和第 ${o.no} 篇重了 ${ov.length} 个`]); });
    if (batch.notes.filter(o => o.sections.some(sc => /第二天/.test(sc.h))).length > 1 && n.sections.some(sc => /第二天/.test(sc.h))) out.push(['warn', '同批不止一篇写了第二天早餐']);
    batch.notes.forEach(o => { if (o !== n && o.ending && o.ending === n.ending) out.push(['err', '结尾和本批另一篇重复']); if (o !== n && o.title === n.title) out.push(['err', '标题和本批另一篇重复']); });
    return out;
  }
  // 主店单独成一个分类、排全篇第 2 家：第一个分类只留 1 家（中午垫一口），主店分类第二，第一类剩下的店按原分类名接在后面
  function regroup(secs, yes, yesH) {
    secs = secs.map(x => ({ h: x.h, items: x.items.filter(i => !i.main) })).filter(x => x.items.length);
    if (!secs.length) return [{ h: yesH, items: [yes] }];
    const f = secs[0]; const rest = f.items.slice(1);
    const out = [{ h: rest.length ? '中午垫一口' : f.h, items: [f.items[0]] }, { h: yesH, items: [yes] }];
    if (rest.length) { const same = secs.slice(1).find(x => x.h === f.h); if (same) same.items.unshift(...rest); else out.push({ h: f.h, items: rest }); }
    return out.concat(secs.slice(1));
  }
  function build(j, B, pool, main, plan) {
    j = Object.assign({}, j); const AR = ['cover', 'tags', 'sections', 'route', 'stay', 'traffic', 'spots', 'intro', 'good', 'skip', 'streets', 'tips', 'navs']; AR.forEach(k => { if (j[k] !== undefined && !Array.isArray(j[k])) j[k] = k === 'intro' || k === 'cover' || k === 'tips' ? [j[k]].filter(Boolean) : []; }); // 模型偶尔把数组写成字符串/对象
    if (j.yes && typeof j.yes === 'object') { j.yes = Object.assign({}, j.yes); ['dishes', 'order'].forEach(k => { if (j.yes[k] !== undefined && !Array.isArray(j.yes[k])) j.yes[k] = k === 'order' ? [String(j.yes[k])] : []; }); } else j.yes = {};
    const dropped = []; const used = new Set();
    const sections = (j.sections || []).map(s => ({ h: String(s.h || '').slice(0, 10), items: (s.items || []).map(it => { const sh = matchShop(it.shop, pool); if (!sh) { if (it.shop && !/YES|也是大排档/.test(it.shop)) dropped.push(it.shop); return null; } if (used.has(sh.id)) return null; used.add(sh.id); return { id: sh.id, name: sh.name, area: sh.area, price: sh.price, kind: sh.cat || '', say: String(it.say || '').slice(0, 40), stars: Math.max(3, Math.min(5, +it.stars || 4)) }; }).filter(Boolean) })).filter(s => s.items.length);
    if (!sections.length) sections.push({ h: '吃饭', items: [] });
    const yesItem = { id: main.id, name: main.name, area: main.area, price: B.price, kind: main.cat || B.storeType || '', say: `${B.mustDish}、猛火小炒`, stars: 5, main: true };
    const secs2 = regroup(sections.filter(s => s.items.length), yesItem, B.mainCat || '晚饭·' + (B.storeType || '海鲜大排档'));
    sections.length = 0; secs2.forEach(x => sections.push(x));
    const TT = B.tagsTotal || (B.tagsMust.length + B.tagsOptN); const shopNames = pool.map(x => x.name.replace(/[（(].*$/, '')).filter(x => x.length >= 2);
    const okTag = t => /^#[\u4e00-\u9fa5A-Za-z0-9]{2,14}$/.test(t) && !B.banned.some(w => t.includes(w)) && !shopNames.some(x => t.includes(x)) && !/广告|无广|自费/.test(t);
    const tags = [...B.tagsMust, ...((plan && plan.tags) || [])]; for (const t of (j.tags || []).map(t => '#' + String(t).trim().replace(/^#/, ''))) { if (tags.length >= TT) break; if (!tags.includes(t) && okTag(t)) tags.push(t); }
    for (const t of B.tagsOpt.slice().sort(() => Math.random() - 0.5)) { if (tags.length >= TT) break; if (!tags.includes(t)) tags.push(t); }
    const yes = j.yes || {}; const dishes = (yes.dishes || []).map(d => ({ name: String(d.name || '').trim(), line: String(d.line || '').slice(0, 40) })).filter(d => d.name);
    if (!dishes.some(d => d.name === B.mustDish)) dishes.unshift({ name: B.mustDish, line: '奶油香裹着虾膏，趁热先吃' });
    if (plan && plan.lead) { const i = dishes.findIndex(d => d.name === plan.lead); if (i > 0) dishes.unshift(dishes.splice(i, 1)[0]); }
    const full = /YES|也是大排档/i.test(B.brand || B.storeTitle || '') ? s0 => String(s0 || '').replace(/(?<!也是)(YES|Yes|yes)\s*!?\s*(也是)?\s*大排档/g, 'YES也是大排档') : s0 => String(s0 || '');
    j.body = full(j.body); j.ending = full(j.ending); if (j.yes && j.yes.blurb) j.yes.blurb = full(j.yes.blurb);
    return { title: String(j.title || '').trim(), cover: (j.cover || []).map(String).filter(l => !brandRe(B).test(l)).slice(0, 4), place: placeWordsOf(B).find(w => String(j.title || '').includes(w) && w !== (B.city || '深圳')) || B.district, city: B.city || '深圳', body: String(j.body || '').trim(), ending: String(j.ending || '').trim(), tags, sections, dropped,
      route: (j.route || []).slice(0, 10).map(r => ({ t: String(r.t || ''), place: String(r.place || ''), do: String(r.do || ''), tip: String(r.tip || '').slice(0, 40) })), stay: (j.stay || []).slice(0, 4).map(x => ({ area: String(x.area || '').slice(0, 16), why: String(x.why || '').slice(0, 60), fit: String(x.fit || '').slice(0, 20) })).filter(x => x.area), traffic: (j.traffic || []).slice(0, 6).map(x => ({ how: String(x.how || '').slice(0, 20), detail: String(x.detail || '').slice(0, 70) })).filter(x => x.how), spots: (j.spots || []).slice(0, 3).map(s => ({ place: String(s.place || ''), tip: String(s.tip || '') })),
      yes: { dishes: dishes.slice(0, 5), order: (yes.order || []).map(String).slice(0, 3), when: String(yes.when || ''), fit: String(yes.fit || ''), blurb: String(yes.blurb || '').slice(0, 120) },
      coverSub: String(j.coverSub || '').slice(0, 20), intro: (Array.isArray(j.intro) ? j.intro : [j.intro]).filter(Boolean).map(x => String(x).slice(0, 200)).slice(0, 2), tagline: String(j.tagline || '').slice(0, 24),
      good: (j.good || []).slice(0, 6).map(x => ({ place: String(x.place || ''), why: String(x.why || '').slice(0, 40) })).filter(x => x.place), skip: (j.skip || []).slice(0, 4).map(x => ({ place: String(x.place || ''), why: String(x.why || '').slice(0, 40) })).filter(x => x.place),
      streets: (j.streets || []).slice(0, 4).map(x => ({ place: String(x.place || ''), why: String(x.why || '').slice(0, 36) })).filter(x => x.place), tips: (j.tips || []).map(String).map(x => x.slice(0, 60)).slice(0, 12), navs: (j.navs || []).slice(0, 7).map(v => ({ place: String(v.place || '').slice(0, 16), why: String(v.why || '').slice(0, 60), nav: String(v.nav || '').slice(0, 60), tip: String(v.tip || '').slice(0, 40) })).filter(v => v.place), main: { name: B.storeTitle, address: B.address, price: B.price, hours: B.hours } };
  }
  function parseJ(t) { // 模型偶尔多一个逗号、少括号、输出被截断：先原样解析，不行就修一下再试
    const raw = String(t || '').replace(/```(json)?/g, ''); const i0 = raw.indexOf('{'); if (i0 < 0) throw new Error('没返回 JSON');
    const i1 = raw.lastIndexOf('}'); let s = i1 > i0 ? raw.slice(i0, i1 + 1) : raw.slice(i0);
    try { return JSON.parse(s); } catch (e) { }
    const fix = x => x.replace(/,\s*([\]}])/g, '$1').replace(/[“”]/g, '"').replace(/\}\s*\{/g, '},{').replace(/\]\s*\[/g, '],[');
    try { return JSON.parse(fix(s)); } catch (e) { }
    // 截断：从头扫一遍，补上没闭合的字符串和括号
    s = raw.slice(i0); let inStr = false, esc = false; const st = [];
    for (const ch of s) { if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; } if (ch === '"') inStr = true; else if (ch === '{' || ch === '[') st.push(ch); else if (ch === '}' || ch === ']') st.pop(); }
    if (inStr) s += '"'; s = s.replace(/[,:]\s*$/, '').replace(/([,{]\s*)"[^"]*"\s*$/, '$1').replace(/,\s*$/, '');
    while (st.length) s += st.pop() === '{' ? '}' : ']';
    return JSON.parse(fix(s));
  }
  // 门店实拍图库：每家店一个文件夹，最后一页实拍拼图从这里挑
  // ---------- 素材库实拍（林总 2026-11-27：最后一页拼图用素材库里的图）：飞书「原图素材库」→ 缩到长边 1440 存 photos/sc/N.jpg ----------
  const SCF = path.join(D, 'sucai.json'); let SC = rj(SCF, { items: [], at: 0 }); const SCD = path.join(PD, 'sc'); fs.mkdirSync(SCD, { recursive: true });
  const SC_OK = x => !/有字/.test(x.clean) && /封面候选|内页|环境门头|待定|^$/.test(x.use) && !/人物动作/.test(x.use);
  let scBusy = null;
  async function syncSucai(max) {
    if (!sucai) throw new Error('素材库没接上'); if (scBusy) return scBusy;
    scBusy = (async () => {
      const L = await sucai.list(); const have = new Map(SC.items.map(x => [x.rec, x])); let add = 0, fail = 0; let n = Math.max(0, ...SC.items.map(x => x.n || 0));
      let C = null; try { C = require('@napi-rs/canvas'); } catch (e) { }
      for (const r of L) {
        const o = have.get(r.rec); if (o) { Object.assign(o, { store: r.store, dish: r.dish, use: r.use, clean: r.clean }); continue; }
        if (!SC_OK(r) || add >= (max || 300)) continue;
        try { let buf = await sucai.dl(r.url); if (C) try { const im = await C.loadImage(buf); const k = Math.min(1, 1440 / Math.max(im.width, im.height)); const c = C.createCanvas(Math.round(im.width * k), Math.round(im.height * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); buf = await c.encode('jpeg', 85); } catch (e) { }
          n++; fs.writeFileSync(path.join(SCD, n + '.jpg'), buf); SC.items.push({ rec: r.rec, n, store: r.store, dish: r.dish, use: r.use, clean: r.clean }); add++; } catch (e) { fail++; }
      }
      const live = new Set(L.map(r => r.rec)); SC.items = SC.items.filter(x => { if (live.has(x.rec)) return true; try { fs.unlinkSync(path.join(SCD, x.n + '.jpg')); } catch (e) { } return false; });
      SC.at = Date.now(); wj(SCF, SC); log(`[攻略平台] 素材库同步：新增 ${add} 张，失败 ${fail}，共 ${SC.items.length} 张`); return { ok: true, add, fail, total: SC.items.length };
    })().finally(() => { scBusy = null; });
    return scBusy;
  }
  if (sucai) { setTimeout(() => syncSucai().catch(e => log('[攻略平台] 素材库同步出错：' + e.message)), 90e3); setInterval(() => syncSucai().catch(e => log('[攻略平台] 素材库同步出错：' + e.message)), 6 * 3600e3); }
  // 某家店能用的素材：素材库里写了这家店的（含门头环境），加上没写门店的菜品图（各店出品一样）；按菜品错开，每篇拼图尽量不同的菜
  function sucaiFor(sid) {
    const st = stores().find(x => x.id === sid) || {}; const nm = String(st.name || '') + String(st.area || '');
    const mine = SC.items.filter(x => SC_OK(x) && (x.store ? (nm.includes(x.store) || x.store.split(/[\s、,，/]+/).some(k => k.length >= 2 && nm.includes(k))) : !/环境门头/.test(x.use)));
    const rnd = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
    const by = new Map(); mine.sort((a, b) => rnd(sid + a.rec) - rnd(sid + b.rec)).forEach(x => { const k = x.dish || ('_' + x.n); if (!by.has(k)) by.set(k, []); by.get(k).push(x); });
    const groups = [...by.values()]; const out = []; for (let i = 0; out.length < mine.length; i++) groups.forEach(g => { if (g[i]) out.push(g[i]); });
    const door = out.filter(x => /环境门头/.test(x.use)), food = out.filter(x => !/环境门头/.test(x.use));
    const res = []; let di = 0; food.forEach((x, i) => { if (i % 7 === 6 && door[di]) res.push(door[di++]); res.push(x); }); // 大约每两篇拼图里有一张门头
    return res.map(x => `sc/${x.n}.jpg`);
  }
  // ---------- 素材库（林总 2026-11-30）：同事上传素材时选分类——门店产品图 / 门店招牌图 / 其他门店·景点图；存 photos/as/N.jpg，清单在 assets.json ----------
  const ASF = path.join(D, 'assets.json'), ASD = path.join(PD, 'as'); fs.mkdirSync(ASD, { recursive: true }); const ACATS = { product: '门店产品图', sign: '门店招牌图', other: '其他门店·景点图' };
  const assets = () => rj(ASF, { items: [] }).items || [];
  const brandOf = nm => String(nm || '').split(/[（(·]/)[0].trim(); // 「YES也是大排档(南山白石洲店)」→「YES也是大排档」，「粤迹·嶺南家宴(…)」→「粤迹」
  const brandsList = () => [...new Set(stores().filter(x => x.planted).map(x => brandOf(x.name)).filter(Boolean))];
  const catsAll = () => Object.assign({}, ACATS, Object.fromEntries((rj(ASF, {}).cats || []).map(c => [c.id, c.name]))); // 林总 11-30：分类可以自己加
  function assetsFor(sid) { const st = stores().find(x => x.id === sid) || {}; const br = brandOf(st.name); const L = assets().filter(a => a.store === sid || (!a.store && a.brand && a.brand === br)); /* 选了品牌（全部门店）的图，这个品牌每家店都能用 */ const food = L.filter(a => a.cat === 'product'), door = L.filter(a => a.cat === 'sign'); const out = []; let di = 0; food.forEach((a, i) => { if (i % 6 === 5 && door[di]) out.push(door[di++]); out.push(a); }); while (di < door.length) out.push(door[di++]); return out.map(a => `as/${a.n}.jpg`); } // 出稿配图：这家店的产品图，大约每 6 张夹一张招牌图
  const photosOf = sid => { if (!/^[A-Za-z0-9_-]+$/.test(String(sid || ''))) return []; try { return fs.readdirSync(path.join(PD, sid)).filter(f => /^\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)); } catch (e) { return []; } };
  const jobs = new Map();
  async function generate(briefId, layout, n, by, opt) { opt = opt || {};
    const picked = Array.isArray(opt.layouts) ? [...new Set(opt.layouts.map(String))].filter(k => LAYOUTS[k] || k === 'pin' || /^tp_/.test(k)) : []; // 'pin'＝照爆款原帖版式 // 出稿页勾了多个版式（林总 2026-11-28：选版式要能多选）
    if (picked.length === 1) layout = picked[0]; else if (layout === 'mix_pick' && !picked.length) throw new Error('先选版式');
    const mix = picked.length > 1 ? 'pick' : layout === 'mix_all' ? 'all' : /^mix/.test(String(layout)) ? 'list' : ''; // 一批里每篇换一个版式：自己勾的几个 / 全部清单类 / 全部版式
    const B = briefs().find(b => b.id === briefId); if (!B) throw new Error('没找到任务书'); if (!mix && !LAYOUTS[layout] && layout !== 'pin' && !/^tp_/.test(String(layout))) throw new Error('没有这个版式');
    const pinIds = [...new Set([].concat(opt.tpls || [], opt.tpl || []).map(String).filter(Boolean))].slice(0, 30); for (const id of pinIds) { try { if (glib && glib.readPages) await glib.readPages(id); } catch (e) { } } // 爆文工厂导入的纯文字图先读一次内页文字
    const pins = pinIds.map(pinTpl); // 爆款库里选了几篇当模板：每篇稿学其中一篇，按顺序轮着来
    if ((layout === 'pin' || picked.includes('pin')) && !pins.length) throw new Error('「照原帖版式」要先在爆款库选模板'); pins.forEach(t => tplStyle(t.id).catch(() => { })); // 林总 12-02：照模板出就用自动版式说明书，不再排进需求箱 // 先去看原帖版式，写稿的时候就看完了
    const all = stores(); const main = all.find(s => s.id === B.store); if (!main) throw new Error('任务书的主店不在门店池');
    const pool = poolOf(B, all, main);
    const id = 'g' + Date.now().toString(36); const batch = { id, brief: B.id, briefName: B.name, layout: mix ? 'mix' : layout, layoutName: mix ? `每篇换版式（${mix === 'pick' ? '选了 ' + picked.length + ' 个' : mix === 'all' ? '全部版式' : '清单类'}）` : layout === 'pin' ? '照爆款模板出' : (allLayouts()[layout] || { name: '照爆款' }).name, by, at: Date.now(), n, status: 'running', notes: [], err: '' };
    if (opt.voice === 'brand') { batch.voice = 'brand'; batch.layoutName += ' · 品牌官方攻略'; }
    if (mix) batch.layouts = pickLayouts(n, B, mix, picked); if (pins.length) { batch.tplPins = pins; batch.pin = pins.map(t => ({ id: t.id, title: t.title })); }
    wj(path.join(BD, id + '.json'), batch); runBatch(batch);
    return batch;
  }
  // 出稿后的硬门槛（林总 2026-11-27：店太少图空空的、照抄范文原句、行程住宿交通空着）：不过就带着原因重写，最多 3 次
  function copiedFrom(tpl, n) { if (!tpl) return ''; const norm = t => String(t || '').replace(/[\s，。！？、～~｜|：:；;“”"'（）()【】\[\]…·\-—]+/g, ''); // 标题句式本来就是要学的（换城市换内容），只拦正文里整句照搬范文的：连着 12 个字一样才算
    const a = norm(String(tpl.title || '') + String(tpl.text || '')); if (a.length < 12) return ''; for (const seg of String(n.body || '').split(/[。！？\n]/)) { const b = norm(seg); for (let i = 0; i + 12 <= b.length; i++) { const w = b.slice(i, i + 12); if (a.includes(w)) return w; } } return ''; }
  const TAIL_RE = /^(tips「出发前注意」|route 行程|stay 住宿|traffic 交通|navs「导航避坑」|标题)/;
  async function fillTail(j0, B, main, bad) { /* 只补缺的几段：给它看已经写好的标题、正文和店单，照原来的 JSON 形状写缺的那几个字段 */
    const want = []; const has = re => bad.some(x => re.test(x));
    if (has(/^标题/)) want.push('"title":"新标题，≤20字，要有地点词（城市或商圈），并且含 吃/美食/夜宵/攻略/逛/玩/清单/推荐/去哪 其中一个，别和原标题意思差太远"');
    if (has(/^tips/)) want.push('"tips":["出发前注意，6–8 条，每条 ≤40 字，写实用的：排队、营业时间要提前查、停车、天气、穿着、预约这类，拿不准的不写具体数字"]');
    if (has(/^route/)) want.push('"route":[{"t":"10:00","place":"","do":"≤16字","tip":"≤24字"}]（5–6 站，用正文和店单里出现过的地方）');
    if (has(/^stay/)) want.push('"stay":[{"area":"住宿区域（不写酒店名和价格）","why":"≤36字","fit":"≤14字"}]（2–3 个不同区域）');
    if (has(/^traffic/)) want.push('"traffic":[{"how":"如 从高铁站过来","detail":"≤45字，只写确定的线路站名，不写票价"}]（3–4 条）');
    if (has(/^navs/)) want.push('"navs":[{"place":"","why":"≤40字","nav":"≤40字，拿不准就写到正门/游客中心","tip":"≤30字"}]（3–4 个容易导错的地方）');
    if (!want.length) return null;
    const shops = (j0.sections || []).flatMap(x => (x.items || []).map(i => i.shop)).filter(Boolean).slice(0, 20).join('、');
    const prompt = `下面是一篇${B.city || ''}${B.name ? '（' + B.name + '）' : ''}的小红书美食攻略，已经写好了大半，只差几段。照它的内容和口吻，把缺的几段补上。主店：${main ? main.name : ''}。\n标题：${j0.title || ''}\n正文：${String(j0.body || '').slice(0, 1200)}\n写到的店：${shops}\n${(B.banned || []).length ? '不能出现这些词：' + B.banned.join('、') + '\n' : ''}不编造营业时间、价格、产地这类拿不准的事。只输出 JSON，只要这几个字段：\n{${want.join(',\n')}}`;
    const r = await llm(prompt, ['deepseek-v4.1-flash', 'qwen-plus']); const J = parseJ(r.text) || {}; const out = {};
    for (const key of ['title', 'tips', 'route', 'stay', 'traffic', 'navs']) if (J[key] && (Array.isArray(J[key]) ? J[key].length : String(J[key]).trim())) out[key] = J[key];
    return Object.keys(out).length ? out : null;
  }
  function gate(n, tpl, layout, avail) { const bad = []; const others = n.sections.flatMap(sc => sc.items).filter(i => !i.main).length;
    const need = Math.max(3, Math.min((LAYOUTS[layout] || {}).list ? 8 : 5, (avail || 99) - 1)); // 清单类版式店少了一页都排不满；可用的店本来就少的门店不强求
    if (others < need) bad.push(`清单只写了 ${others} 家别的店，至少要 ${need + 1} 家（按品类分好）`);
    const cv = (n.cover || []).find(l => [...String(l)].length > 10); if (cv) bad.push(`封面「${cv}」太长，每行最多 9 个字`);
    if (layout !== 'list' && !(LAYOUTS[layout] || {}).list) { if ((n.route || []).length < 4) bad.push('route 行程至少 5 站'); if (!(n.stay || []).length) bad.push('stay 住宿建议没写'); if (!(n.traffic || []).length) bad.push('traffic 交通没写');
      if ((n.tips || []).length < 3) bad.push('tips「出发前注意」没写够（要 6–8 条，每条 ≤40 字）；整份 JSON 要写完整，别停在半截'); } // 11-29：这几页常常因为模型字数额度用完没写出来，图就少一两页
    if (layout === 'nav' && (n.navs || []).length < 2) bad.push('navs「导航避坑」没写（这个版式主要就看这页，写 3–4 个容易导错的地方）');
    const cp = copiedFrom(tpl, n); if (cp) bad.push(`照抄了范文原句「${cp}」，要用自己的话`);
    if (/搬走|已关门|关门了|倒闭|被清退|早已清退|拆了/.test(String(n.body))) bad.push('写了哪家店搬走/关门/被清退这种拿不准的事');
    return bad; }
  // 出稿在后台一篇篇跑；服务器重启（更新代码）打断的批次，启动后从断的那篇接着跑
  function runBatch(batch) {
    const B = briefs().find(b => b.id === batch.brief); const all = stores(); const main = B && all.find(s => s.id === B.store);
    const id = batch.id, n = batch.n, layout = batch.layout, f = path.join(BD, id + '.json');
    if (!B || !main) { batch.status = 'error'; batch.err = '任务书或主店不见了'; wj(f, batch); return; }
    const pool = poolOf(B, all, main);
    const save = () => { const d = rj(f, null); if (d && d.notes) d.notes.forEach(o => { const x = batch.notes.find(y => y.no === o.no); if (x) { x.status = o.status; x.notes = o.notes; } }); wj(f, batch); }; // 跑的过程中审稿标记不被覆盖
    jobs.set(id, true);
    (async () => {
      for (let k = (batch.k || 0) + 1; k <= n; k++) {
        const dir = B.directions[(k - 1) % B.directions.length];
        const pinsL = batch.tplPins || (batch.tpl1 ? [batch.tpl1] : null);
        if (!batch.tpls && !pinsL) { try { batch.tpls = pickTpls(n, B, layout).map(t => t && { id: t.id, sub: t.sub, title: t.title, text: t.text, pages: t.pages || '', src: t.src }); } catch (e) { batch.tpls = []; } }
        let tpl = pinsL ? pinsL[(k - 1) % pinsL.length] : (batch.tpls || [])[k - 1]; const lay = (batch.layouts && batch.layouts[k - 1]) || layout; const tpId = /^tp_/.test(lay) ? lay.slice(3) : ''; if (tpId) { try { tpl = pinTpl(tpId); } catch (e) { } } const isPin = lay === 'pin' || !!tpId; const built = isPin && tpl ? builtFor(tpl.id) : ''; const layP = isPin ? ((LAYOUTS[built] || {}).like || built || 'clean') : ((LAYOUTS[lay] || {}).like || lay); // like：专属版式按哪个老版式的字段写（如 bjcat 要 good/skip/streets，跟 green 一样） // 这一篇用哪个版式（照原帖版式的稿，文字结构按 8–10 页攻略写）
        if (!batch.plans) { try { batch.plans = makePlans(n, B, batch.layouts ? batch.layouts.map(x => x === 'pin' || /^tp_/.test(x) ? 'clean' : (LAYOUTS[x] || {}).like || x) : layout === 'pin' || /^tp_/.test(String(layout)) ? 'clean' : (LAYOUTS[layout] || {}).like || layout, pool); } catch (e) { batch.plans = []; log('[攻略平台] 分配变量出错：' + e.message); } }
        const plan = (batch.plans || [])[k - 1];
        const shuffled = pool.slice().sort(() => Math.random() - 0.5);
        const spots = [...B.mustSpots, ...B.optSpots.slice().sort(() => Math.random() - 0.5).slice(0, 2)];
        let got = null, err = '', best = null, bestBad = 99, bestWhy = '';
        for (let t = 0; t < 3 && !got; t++) {
          try { const r = await llm(promptFor(B, layP, dir, shuffled, spots, batch.notes.map(x => ({ title: x.title, ending: x.ending })), k, tpl, plan, batch.voice) + (err && /^不合格/.test(err) ? `\n【上一次写的不合格，这次一定避开】${err.slice(4)}` : '')); const j0 = parseJ(r.text); let g = build(j0, B, pool, main, plan); g.model = r.model; if (r.lite) g.lite = 1; if (r.cut) g.cut = 1; // lite＝关掉思考写的，cut＝字数额度用完、后半截没写完
            const badOf = g => { const bad = gate(g, tpl, layP, plan && plan.shops ? plan.shops.length : pool.length);
            try { check(g, B, batch).filter(c => c[0] === 'err').forEach(c => { if (/标题/.test(c[1])) bad.push(c[1] + '（标题要有地点词，并且含 吃/美食/夜宵/攻略/逛/玩/清单/推荐/去哪 其中一个）'); else if (/主店菜品只有/.test(c[1])) bad.push(`${c[1]}：yes.dishes 要从菜单里写够 ${B.minDishes} 道、每道一句口感，yes.order、yes.when、yes.fit、yes.blurb 也都要写`); }); } catch (e) { } // 主店那段空着审稿的人改不了（改文案只能改标题正文），所以出稿时就拦
            return bad; };
            let bad = badOf(g);
            if (bad.length && bad.every(x => TAIL_RE.test(x))) { /* 林总 12-14：只是标题或后面几页（出发前注意/行程/住宿/交通/导航）没写够，不整篇重写（一遍 2–3 分钟），用快的模型只补这几段 */
              try { const fx = await fillTail(j0, B, main, bad); if (fx) { const g2 = build(Object.assign({}, j0, fx), B, pool, main, plan); Object.assign(g2, { model: g.model, lite: g.lite, cut: g.cut, patched: Object.keys(fx) }); const bad2 = badOf(g2); if (bad2.length < bad.length) { log(`[攻略平台] 第 ${k} 篇只补写了 ${Object.keys(fx).join('、')}${bad2.length ? '，还差：' + bad2.join('；') : ''}`); g = g2; bad = bad2; } } } catch (e) { log('[攻略平台] 补写没成：' + e.message); } }
            if (!bad.length) got = g; else { err = '不合格：' + bad.join('；'); if (bad.length < bestBad) { best = g; bestBad = bad.length; bestWhy = bad.join('；'); } log(`[攻略平台] 第 ${k} 篇重写：${bad.join('；')}`); } }
          catch (e) { err = e.message; }
        }
        if (!got && best) { got = best; got.gateWarn = bestWhy; }
        batch.k = k;
        if (!got) { batch.err = `第 ${k} 篇失败：${err}`; log('[攻略平台] 出稿失败：' + err); save(); continue; }
        if (cfg.glReview !== false && B.aiReview !== false) { try { const rv = await aiReview(got, B, pool, main, batch, plan); const keepModel = got.model; got = rv.note; got.model = keepModel; got.aiReview = rv.review; } catch (e) { got.aiReview = { error: e.message.slice(0, 80), at: Date.now() }; } }
        if (isPin && tpl) { if (built) got.layout = built; else { got.layout = 'pin'; try { got.pinStyle = await tplStyle(tpl.id); } catch (e) { } } } got.no = k; got.dir = dir.name; if (batch.voice === 'brand') { got.voice = 'brand'; const AIL = '（本篇由 AI 辅助整理，菜品和营业信息以门店为准）'; if (!String(got.body || '').includes('AI 辅助')) got.body = String(got.body || '').replace(/\s+$/, '') + '\n\n' + AIL; } if (plan) got.plan = { angle: plan.angle, angleName: plan.angleName, lead: plan.lead }; if (tpl) got.tpl = { sub: tpl.sub, title: tpl.title, id: tpl.id, src: tpl.src, pin: tpl.pin ? 1 : undefined }; if (batch.layouts) got.layout = lay; got.status = 'todo'; got.notes = []; batch.notes.push(got); got.check = check(got, B, batch);
        batch.notes.forEach(x => { x.check = check(x, B, batch); }); save();
      }
      batch.status = 'done'; batch.doneAt = Date.now(); save(); jobs.delete(id); log(`[攻略平台] 出稿完成：${B.name} ${batch.notes.length}/${n} 篇`);
    })().catch(e => { batch.status = 'error'; batch.err = e.message; save(); jobs.delete(id); });
  }
  setTimeout(() => { for (const b of batches()) { if (b.status !== 'running' || jobs.has(b.id)) continue; const full = rj(path.join(BD, b.id + '.json'), null); if (!full) continue; if (full.k === undefined) full.k = Math.max(0, ...(full.notes || []).map(x => x.no || 0)); log(`[攻略平台] 接着跑被重启打断的批次 ${b.id}（已出 ${full.notes.length}/${full.n}）`); runBatch(full); } }, 15e3);
  const TDEL = path.join(D, 'batches-del'); try { fs.mkdirSync(TDEL, { recursive: true }); } catch (e) { } // 林总 12-02：删掉的写手稿挪到这里（不真删，要找回把文件挪回 batches/ 就行）
  const batches = () => fs.readdirSync(BD).filter(x => x.endsWith('.json')).map(x => rj(path.join(BD, x), null)).filter(Boolean).sort((a, b) => b.at - a.at);
  const getBatch = id => /^g[0-9a-z]+$/.test(id) ? rj(path.join(BD, id + '.json'), null) : null;
  const LAYRE = /排版|版式|字号|字体|字.{0,4}(太大|太小|大一点|小一点|大小)|文字.{0,6}(大|小)|留白|空白|太空|排满|颜色|配色|背景|居中|对齐|间距|图片.{0,6}(位置|大小|出界|压)|封面图|拼图|重叠|叠在|压在|压住|挡住|盖住|框框|边框|出界|切掉|被切|显示不全|不齐全|显示不出|挤在一起|错位|歪了/; // 11-30：林总写「框框打到左边的文字里、左边的字显示不齐全」没被认出是排版问题
  function mark(id, i, st, note, who, pg) {
    const f = path.join(BD, id + '.json'); const b = getBatch(id); if (!b) throw new Error('没有这个批次'); const n = b.notes.find(x => x.no === +i); if (!n) throw new Error('没有这一篇');
    if (st) { n.status = st; if (/ok/.test(st) && !n.okAt) n.okAt = Date.now(); } const pno = pg && +pg.page > 0 && +pg.page < 30 ? Math.floor(+pg.page) : 0; if (note) n.notes.push({ t: (pno ? `【第 ${pno} 页】` : '') + String(note).slice(0, 500), who, at: Date.now() }); wj(f, b);
    const revToday = (n.revs || []).filter(r => Date.now() - r.at < 24 * 3600e3).length; if (/fix/.test(st || '') && note && revToday >= 20) { n.notes.push({ t: '🤖 这篇今天已经让 AI 改了 20 次，先不自动改了，请直接点「改文案」手动改', who: 'AI', at: Date.now() }); wj(f, b); }
    // 排版、字号、留白、图片这类意见，AI 改稿管不了（它只会改字，11-28 有人提「第 2 张图不要留白、字小一点」，它去把文字加长了）→ 自动转进需求箱，每小时那一轮按版式改，改好对所有用这个版式的稿生效
    if (b.kind === 'oc') { if (/fix/.test(st || '')) { n.notes.push({ t: '这篇是「爆款改写」出的：到「爆款改写」页点「写过的」打开它，「改对话」或「换一版」，再点「放进审稿」。', who: '系统', at: Date.now() }); wj(f, b); } return n; }
    if (b.kind === 'manual') { if (/fix/.test(st || '')) { n.notes.push({ t: '↩️ 已退回给写手修改：写手在「写手投稿 → 我交过的稿」里能看到上面的意见，改好点「改了重交」就回到待审。', who: '系统', at: Date.now() }); wj(f, b); } return n; } // 写手稿要改＝退回写手自己改，不让 AI 动写手的稿（12-01 同事问怎么退回给写手）
    const isPic = /fix/.test(st || '') && note && /换.{0,6}(图|照片)|(图|照片).{0,8}(不全|不完整|不好看|模糊|不清|换|裁)/.test(String(note)); // 换图不用找 AI，自己挑
    if (isPic) { n.notes.push({ t: '🤖 想换图不用写给 AI：点这篇下面的「换配图」，从门店图库里自己挑，也可以直接粘贴图片（美食页 2 张、最后一页拼图 1–9 张），保存后马上重新出图。', who: 'AI', at: Date.now() }); wj(f, b); }
    const wantAdd = /增加|添加|补充|多写|再写|写多|加[上几一两三四五六七八九十多点\d]|补[上几一两点]|删掉|去掉/.test(String(note || '')); // 说了要加/删/改内容，就是文字的事，交给 AI 改
    const isLay = !isPic && !wantAdd && /fix/.test(st || '') && note && LAYRE.test(String(note));
    if (isLay) { try { const A = rj(AF, { items: [] }); const B0 = briefs().find(x => x.id === b.brief) || {}; A.items.push({ id: 'a' + Date.now().toString(36), text: `【审稿时提的排版意见】${B0.name || b.brief || ''} · 版式「${(LAYOUTS[n.layout || b.layout] || {}).name || b.layout || '手工稿'}」（${n.layout || b.layout || '-'}）· 第 ${n.no} 篇《${String(n.title).slice(0, 20)}》（批次 ${b.id}）：${String(note).slice(0, 400)}`, page: 'review', by: who, byId: '', role: 'review', at: Date.now(), status: 'todo' }); wj(AF, A);
      n.notes.push({ t: '🤖 这条里有排版/出图方面的意见（字号、留白、图片这些），AI 改稿只能改文字。字的大小、字体、颜色可以自己点这篇下面的「字号」「字体·颜色」马上改；其他排版问题已自动转到「提需求」，改好后所有用这个版式的稿都会跟着变。文字方面的意见照常改。', who: 'AI', at: Date.now() }); wj(f, b); } catch (e) { log('[攻略平台] 排版意见转需求箱出错：' + e.message); } }
    else if (false) { }
    if (/fix/.test(st || '') && note && revToday < 20 && String(note).replace(/【商家】/, '').trim().length >= 3 && cfg.glAutoRevise !== false) { n.revising = { ask: note, who, at: Date.now() }; aiRevise(id, n.no, String(note).replace(/^【商家】/, '').slice(0, 500), who, pg).catch(() => { }); }
    return n;
  }



  // ---------- 范文配图（林总 2026-11-27）：范文可以带原稿图片；通义看图写一句版式说明，AI 出稿时一起参考 ----------
  const RID = path.join(D, 'refimg'); fs.mkdirSync(RID, { recursive: true });
  const refImgFile = (id, f) => /^r[0-9a-z]+$/.test(id) && /^\d+\.jpg$/.test(f) ? path.join(RID, id, f) : null;
  function addRefImgs(r, imgs) { const dir = path.join(RID, r.id); fs.mkdirSync(dir, { recursive: true }); r.imgs = r.imgs || []; let n = Math.max(0, ...r.imgs.map(f => parseInt(f))); for (const d of (imgs || []).slice(0, 18)) { n++; fs.writeFileSync(path.join(dir, n + '.jpg'), jpg(d)); r.imgs.push(n + '.jpg'); } }
  let rq = Promise.resolve();
  function describeRef(id) { if (!vision) return; rq = rq.then(async () => { const L = refs(); const r = L.find(x => x.id === id); if (!r || !(r.imgs || []).length) return; const out = [];
    for (const f of r.imgs.slice(0, 12)) { try { const buf = fs.readFileSync(path.join(RID, id, f)); const t = await vision('这是一篇小红书文字攻略里的一张图。用一句话（≤50字）说清这页的版式：背景颜色/样式、标题怎么写、内容怎么排（清单/分组/编号/高亮/手写批注/拼图等）。只写版式，不写具体店名。', 'data:image/jpeg;base64,' + buf.toString('base64')); out.push(`P${parseInt(f)}：${String(t || '').replace(/\s+/g, ' ').slice(0, 80)}`); } catch (e) { } }
    const L2 = refs(); const r2 = L2.find(x => x.id === id); if (r2) { r2.imgDesc = out.join('\n'); wj(RF, L2); log(`[攻略平台] 范文「${r2.name}」看图写好版式说明 ${out.length} 张`); } }).catch(e => log('[攻略平台] 范文看图出错：' + e.message)); }
  // ---------- 写手投稿 / 派发卡片 / 发布回填（洛琳 2026-11-27） ----------
  const UPD = path.join(D, 'up'), CDD = path.join(D, 'cards'); [UPD, CDD].forEach(d => fs.mkdirSync(d, { recursive: true }));
  const bjDay = (t) => new Date((t || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);
  const jpg = d => { const buf = Buffer.from(String(d || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64'); if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('只收 jpg 图片'); return buf; };
  const serveJpg = async (res, f, tw) => { if (!f || !fs.existsSync(f)) return send(res, 404, ''); /* 12-12 林总嫌卡：列表里的缩略图带 ?w=480 给小图（原图 300–800KB，服务器带宽小，几十张排队要一分多钟）；文件名带修改时间，重交换了图不会拿到旧小图 */ tw = +tw; if (tw >= 120 && tw <= 800) { try { f = await thumbOf(f, path.relative(D, f) + '-' + Math.round(fs.statSync(f).mtimeMs), Math.round(tw / 60) * 60); } catch (e) { } } const buf = fs.readFileSync(f); res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': buf.length, 'cache-control': 'private, max-age=604800' }); return res.end(buf); };
  const upFile = (bid, f) => /^g[0-9a-z]+$/.test(bid) && /^\d+\.jpg$/.test(f) ? path.join(UPD, bid, f) : null;
  const cardFile = (bid, no, f) => /^g[0-9a-z]+$/.test(bid) && /^\d+\.jpg$/.test(f) ? path.join(CDD, `${bid}-${+no}`, f) : null;
  function checkManual(n, B) {
    const out = []; const banned = ((B || briefs()[0] || {}).banned) || []; const t = [n.title, n.body, ...(n.tags || [])].join('\n');
    banned.forEach(w => { if (t.includes(w)) out.push(['err', `出现禁用词「${w}」`]); });
    if (!n.title) out.push(['err', '没有标题']); else if ([...n.title].length > 20) out.push(['warn', `标题 ${[...n.title].length} 字，小红书最多 20 字`]);
    const k = (n.images || []).length; if (!k) out.push(['err', '没有图片']); else if (k < 6) out.push(['warn', `只有 ${k} 张图，建议 8–10 张`]);
    if (String(n.body || '').length < 80) out.push(['warn', '正文偏短']); if (/无广|自费|不是广告/.test(t)) out.push(['err', '不要写「无广/自费/不是广告」']);
    return out;
  }
  const checkOf = (n, B, b) => b.kind === 'oc' ? checkManual(n, B).filter(c => !/张图|正文偏短/.test(c[1])) : b.kind === 'manual' ? checkManual(n, B) : check(n, B, b); // 爆款改写是一张聊天截图、正文短，不按攻略稿的张数和字数提示
  const cardUrl = (bid, no, at) => `${base}c/${sign(`C|${bid}~${no}${at ? '~' + at : ''}|${Date.now() + 60 * DAY}`)}`; // at = 这次派发的时间：撤回后旧卡片链接作废，重新派发是新链接（林总 12-01）
  function saveUp(bid, imgs) { const dir = path.join(UPD, bid); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { } fs.mkdirSync(dir, { recursive: true }); return imgs.slice(0, 18).map((d, i) => { fs.writeFileSync(path.join(dir, (i + 1) + '.jpg'), jpg(d)); return (i + 1) + '.jpg'; }); }
  function submit(j, me) {
    const title = String(j.title || '').trim().slice(0, 40), bodyT = String(j.body || '').trim().slice(0, 3000); const tags = String(j.tags || '').split(/[\s,，]+/).filter(Boolean).map(t => '#' + t.replace(/^#/, '')).slice(0, 10);
    if (!title || !bodyT) throw new Error('标题和正文都要写');
    const seq = String(j.seq ?? '').replace(/^[#＃No.\s]+/i, '').trim().slice(0, 20); // 林总 12-02：写手给每篇标的序号（如 1–500），派发按序号派
    const B = briefs().find(x => x.id === j.brief);
    if (me.role !== 'writer' && j.writer) { const w = U.users.find(z => z.id === j.writer && z.role === 'writer'); if (w) me = { id: w.id, name: w.name, role: 'writer', proxy: true }; } // 运营代写手上传，记在写手名下
    if (j.batch) { // 改了重交
      const b = getBatch(j.batch); if (!b || b.kind !== 'manual') throw new Error('没有这篇稿'); if (me.role === 'writer' && b.byId !== me.id) throw new Error('只能改自己的稿');
      const n = b.notes[0]; Object.assign(n, { title, body: bodyT, tags, status: 'todo' }, seq ? { seq } : {}); if (Array.isArray(j.images) && j.images.length) n.images = saveUp(b.id, j.images);
      n.notes.push({ t: '改好重交了', who: me.name, at: Date.now() }); n.check = checkManual(n, B); b.at = Date.now(); wj(path.join(BD, b.id + '.json'), b); return b;
    }
    if (!Array.isArray(j.images) || !j.images.length) throw new Error('至少传 1 张图');
    const id = 'g' + Date.now().toString(36); const images = saveUp(id, j.images);
    const n = { no: 1, seq, title, body: bodyT, tags, images, status: 'todo', notes: [], dir: me.name, ending: '' }; n.check = checkManual(n, B);
    const b = { id, kind: 'manual', brief: B ? B.id : '', briefName: B ? B.name : '写手投稿', layout: 'manual', layoutName: '写手投稿 · ' + me.name, by: me.name, byId: me.id, at: Date.now(), firstAt: Date.now(), n: 1, status: 'done', notes: [n], err: '' };
    wj(path.join(BD, id + '.json'), b); log(`[攻略平台] ${me.name} 交了一篇稿《${title}》`);
    if (bossDm && me.role === 'writer' && !me.proxy) bossDm(`✍️ 写手 ${me.name} 在攻略平台交了一篇稿《${title}》，去「审稿」看：${base}#review`).catch(() => { });
    return b;
  }
  function edit(bid, j, who) { const f = path.join(BD, bid + '.json'); const b = getBatch(bid); if (!b) throw new Error('没有这个批次'); const n = b.notes.find(x => x.no === +j.no); if (!n) throw new Error('没有这一篇');
    if (j.title !== undefined) n.title = String(j.title).trim().slice(0, 40); if (j.body !== undefined) n.body = String(j.body).trim().slice(0, 3000); if (j.tags !== undefined) n.tags = String(j.tags).split(/[\s,，]+/).filter(Boolean).map(t => '#' + t.replace(/^#/, '')).slice(0, 10);
    n.edited = { who, at: Date.now() }; n.notes.push({ t: '改了文案', who, at: Date.now() }); if (b.kind !== 'manual' && b.kind !== 'oc') { const B = briefs().find(x => x.id === b.brief); if (B) { try { n.check = check(n, B, b); } catch (e) { } } } wj(f, b); return n; } // 手动改完重新核对一遍，提示跟着更新
  // 11-30 林总：审稿时在图上点一段字直接改。图上的字有的是几段拼的（店名＋人均等），找出真正改了的那一截，带上能在稿里找到的最长上下文去替换
  function retext(bid, j, who) { const b = getBatch(bid); if (!b) throw new Error('没有这个批次'); const n = b.notes.find(x => x.no === +j.no); if (!n) throw new Error('没有这一篇');
    const oldT = String(j.old || ''), newT = String(j.new || '').slice(0, 600); if (!oldT) throw new Error('没选中字'); if (oldT === newT) return n;
    const strs = []; const walk = (v, k) => { if (['tags', 'id', 'no', 'status', 'aiReview', 'check', 'notes', 'plan', 'tpl', 'revs', 'images', 'edited', 'assign', 'pub', 'sty', 'pics', 'pinStyle'].includes(k)) return; if (typeof v === 'string') strs.push(v); else if (v && typeof v === 'object') Object.keys(v).forEach(x => walk(v[x], x)); }; Object.keys(n).forEach(k => walk(n[k], k));
    const has = t => t && strs.some(z => z.includes(t));
    let p = 0; while (p < oldT.length && p < newT.length && oldT[p] === newT[p]) p++; let q = 0; while (q < oldT.length - p && q < newT.length - p && oldT[oldT.length - 1 - q] === newT[newT.length - 1 - q]) q++;
    let ed = null; for (let L = p; L >= 0 && !ed; L--) for (let R = q; R >= 0; R--) { const o = oldT.slice(p - L, oldT.length - q + R); if (o.length < 2 && !(o.length === 1 && /[\u4e00-\u9fa5]/.test(o) && L + R === 0 && newT.length)) continue; if (has(o)) { ed = { old: o, new: newT.slice(p - L, newT.length - q + R) }; break; } }
    if (!ed) throw new Error('这段字是程序按格式拼出来的（编号、人均、标点这类），没法直接改；在右边写给 AI 改'); const { fixed, hit } = applyEdits(n, [ed]); if (!hit) throw new Error('稿里没找到这段字，刷新一下再试');
    Object.assign(n, fixed); n.edited = { who, at: Date.now() }; n.notes.push({ t: `图上改字：「${ed.old.slice(0, 30)}」→「${ed.new.slice(0, 30)}」`, who, at: Date.now() }); if (b.kind !== 'manual') { const B = briefs().find(x => x.id === b.brief); if (B) { try { n.check = check(n, B, b); } catch (e) { } } } wj(path.join(BD, bid + '.json'), b); n._hit = hit; return n; }
  function savePages(bid, no, pages) { const b = getBatch(bid); if (!b) throw new Error('没有这个批次'); const n = b.notes.find(x => x.no === +no); if (!n) throw new Error('没有这一篇');
    const dir = path.join(CDD, `${bid}-${+no}`); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { } fs.mkdirSync(dir, { recursive: true });
    (pages || []).slice(0, 18).forEach((d, i) => fs.writeFileSync(path.join(dir, (i + 1) + '.jpg'), jpg(d))); n.cardPages = Math.min(18, (pages || []).length); n.cardAt = Date.now(); wj(path.join(BD, bid + '.json'), b); return n; }
  const PLATS = [{ k: 'xhs', n: '小红书', re: /xiaohongshu\.com|xhslink\.(com|cn)/ }, { k: 'dy', n: '抖音', re: /douyin\.com|iesdouyin\.com/ }, { k: 'dp', n: '大众点评', re: /dianping\.com|dpurl\.cn/ }, { k: 'ctrip', n: '携程', re: /ctrip\.(com|cn)|trip\.com/ }, { k: 'wx', n: '微信贴图', re: /weixin\.qq\.com|wx\.qq\.com/ }];
  const KINDS = ['外部达人', '自己的号', '员工代发'];
  function assign(bid, j, who) { const b = getBatch(bid); if (!b) throw new Error('没有这个批次'); const n = b.notes.find(x => x.no === +j.no); if (!n) throw new Error('没有这一篇');
    if (j.clear) { if (n.pub) throw new Error('这篇已经发布了，要撤回先点「撤回回填」'); if (n.assign) { n.notes = n.notes || []; n.notes.push({ t: `↩️ 撤回派发（原来派给 ${n.assign.acct}${n.assign.who ? '·' + n.assign.who : ''}，${n.assign.date}），旧卡片链接已作废`, who, at: Date.now() }); } delete n.assign; wj(path.join(BD, bid + '.json'), b); log(`[攻略平台] ${who} 撤回派发 ${bid} 第 ${n.no} 篇`); return { ok: true }; }
    const person = String(j.person || j.who || '').trim().slice(0, 20); const plats = (Array.isArray(j.plats) ? j.plats : []).filter(k => PLATS.some(x => x.k === k)); const accts = {}; PLATS.forEach(x => { const v = String((j.accts || {})[x.k] || '').trim().slice(0, 30); if (v) accts[x.k] = v; });
    const acct = String(j.acct || accts.xhs || accts.dy || person || '').trim().slice(0, 30); if (!acct) throw new Error('先选发布人'); const date = /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : bjDay();
    const locs = {}; PLATS.forEach(x => { const v = String((j.locs || {})[x.k] || '').trim().slice(0, 40); if (v && plats.includes(x.k)) locs[x.k] = v; }); /* 每个平台发布时定位到哪（林总 12-04：小红书/携程定位到市区，点评定位到门店） */
    n.assign = { acct, person, plats: plats.length ? plats : ['xhs'], accts, locs, kind: KINDS.includes(j.kind) ? j.kind : '员工代发', who: person || String(j.who || '').trim().slice(0, 20), fee: Math.max(0, +j.fee || 0), date, by: who, at: Date.now() }; wj(path.join(BD, bid + '.json'), b); return { ok: true, url: cardUrl(bid, n.no, n.assign.at) }; }
  function pub(bid, no, url, who, opt) { const b = getBatch(bid); if (!b) throw new Error('没有这个批次'); const n = b.notes.find(x => x.no === +no); if (!n) throw new Error('没有这一篇');
    const pl = platOf(url); if (!pl) throw new Error(/[a-z0-9-]+\.(com|cn|net)/i.test(String(url)) ? '认不出这是哪个平台的链接：在 App 里点「分享 → 复制链接」再粘贴（小红书 / 抖音 / 大众点评 / 携程 / 微信贴图）' : '粘贴的这段文字里没有链接：在 App 里点「分享 → 复制链接」（不是复制标题或文字），再粘贴'); const a = n.assign || {};
    const one = { url: pl.url, at: Date.now(), who, plat: pl.k, acct: (a.accts || {})[pl.k] || (pl.k === 'xhs' ? a.acct : '') || '' };
    n.pubs = n.pubs || {}; n.pubs[pl.k] = one; if (!n.pub) n.pub = one; // n.pub = 第一个发出去的平台：结算按「一篇稿一个价」只认它
    wj(path.join(BD, bid + '.json'), b); log(`[攻略平台] 第 ${n.no} 篇已发布到${pl.n}（${a.person || a.acct || ''}）`);
    if (register && !(opt && opt.noReg)) regOnce(bid, n.no).catch(e => log('[攻略平台] 发布链接写飞书失败：' + e.message)); return one; }
  /* 12-05 慧琦：每个平台点一次「我发好了」，飞书就新登记一行（4 个平台变 4 行）→ 改成一篇稿只往飞书写一次：
     一次提交所有平台的链接（pubMany），抖音进抖音表一次、其余平台合成一行一次；已经写过的不再写，之后补的链接提示手动补到飞书那一行 */
  const REG_CUT = Date.parse('2026-12-05T03:00:00Z'); /* 这之前发的都已经写过飞书了（当时每次都写），不再写 */
  async function regOnce(bid, no) { const b = getBatch(bid); const n = b && b.notes.find(x => x.no === +no); if (!n) return []; const P = n.pubs || {};
    if (!n.reg) { const old = Object.keys(P).filter(k => P[k] && P[k].at < REG_CUT); n.reg = { dy: old.includes('dy') ? 1 : 0, rowKs: old.filter(k => k !== 'dy') }; } const P0 = { rowKs: (n.reg.rowKs || []).slice(), code: n.reg.code, row: n.reg.row };
    const ks = ['xhs', 'dp', 'ctrip', 'wx'].filter(x => P[x]); const late = []; let doDy = false, doRow = false;
    if (P.dy && !n.reg.dy) { n.reg.dy = Date.now(); doDy = true; }
    if (ks.length) { const newKs = ks.filter(k => !(n.reg.rowKs || []).includes(k)); const newCode = (n.coopCode || '') !== (n.reg.code || '');
      if (!(n.reg.rowKs || []).length) { n.reg.rowKs = ks; n.reg.row = Date.now(); n.reg.code = n.coopCode || ''; doRow = true; }
      else if ((newKs.length || newCode) && n.reg.rowKs.some(k => k === 'xhs' || k === 'dp' || k === 'wx')) { n.reg.rowKs = ks; n.reg.code = n.coopCode || ''; doRow = true; } /* 飞书那行有小红书/点评/公众号链接：按这几个链接找到同一行更新（补链接、补合作码），不会多出一行。12-07：原来只认小红书链接，116、117 两篇先交点评/携程/微信、后交小红书，小红书就一直没写进去 */
      else late.push(...newKs); }
    wj(path.join(BD, bid + '.json'), b);
    /* 12-07 慧琦：小红书链接偶尔没登记上 → 原来写飞书之前就记成「已写」，写失败（飞书限流、网络、链接没认出来）就再也不写了。
       现在失败了把记号退回去，10 分钟后自动再试，试 3 次还不行私聊林总手动补 */
    const undo = fn => { const b2 = getBatch(bid); const n2 = b2 && b2.notes.find(x => x.no === +no); if (n2 && n2.reg) { fn(n2.reg); wj(path.join(BD, bid + '.json'), b2); } };
    let err = null;
    if (doDy) try { await regPub(b, n, 'dy'); } catch (e) { err = e; undo(R => { R.dy = 0; }); }
    if (doRow) try { await regPub(b, n, 'xhs'); } catch (e) { err = err || e; undo(R => { R.rowKs = P0.rowKs; R.code = P0.code; if (P0.row) R.row = P0.row; else delete R.row; }); }
    const rk = bid + '~' + no;
    if (err) { const t = (regTry[rk] || 0) + 1; regTry[rk] = t;
      if (t <= 3) setTimeout(() => { regOnce(bid, no).then(() => log(`[攻略平台] 《${n.title}》写飞书重试成功`)).catch(() => { }); }, 10 * 60e3);
      else { delete regTry[rk]; if (bossDm) bossDm(`⚠️ 《${n.title}》的发布链接试了几次都没写进飞书（${String(err.message).slice(0, 80)}），请手动补到飞书：\n` + Object.values(n.pubs || {}).map(x => x.url).join('\n')).catch(() => { }); }
      throw err; }
    delete regTry[rk]; return late.map(k => (PLATS.find(x => x.k === k) || {}).n || k); }
  const regTry = {};
  // 多平台发布（林总 12-01）：小红书 / 抖音 / 大众点评 / 携程 / 微信贴图；按实名派给人，账号挂在人名下；一篇稿发几个平台都算一个价
  function platOf(url) { /* 12-05 慧琦：小红书「复制链接」带标题的整段分享文字认不出 → 把文字里所有像网址的都找出来（带不带 http 都认），挑能认出平台的那个 */
    const t = String(url || ''); const all = t.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:com|cn|net)(?:\/[^\s，。、"'<>（）【】\u4e00-\u9fa5]*)?/gi) || [];
    for (const raw of all) { let u = raw.replace(/[.,;:）)】]+$/, ''); if (!/^https?:\/\//i.test(u)) u = 'https://' + u; const x = PLATS.find(p => p.re.test(u)); if (x) return Object.assign({ url: u }, x); }
    if (t.trim()) log('[攻略平台] 认不出的发布链接：' + t.replace(/\s+/g, ' ').slice(0, 160)); return null; }
  function unpub(bid, no, plat) { const b = getBatch(bid); const n = b && b.notes.find(x => x.no === +no); if (!n) return null; if (plat && n.pubs) { delete n.pubs[plat]; const rest = Object.values(n.pubs); if (!n.pub || n.pub.plat === plat || !n.pub.plat) { if (rest.length) n.pub = rest.sort((x, y) => x.at - y.at)[0]; else delete n.pub; } if (!rest.length) delete n.pubs; } else { delete n.pub; delete n.pubs; } wj(path.join(BD, bid + '.json'), b); return null; } // 只撤这里的记录，飞书里已经写进去的那行不删（红线：不删飞书记录）
  async function regPub(b, n, k, o) { // 回填的链接按原来群里登记的路子写进飞书：抖音进抖音表，其余几个平台的链接合在同一行（小红书矩阵号-数据：小红书链接/点评链接/携程链接/微信贴图）
    const a = n.assign || {}; const P = n.pubs || {}; const head = [`《${n.title}》`, a.person ? `人员：${a.person}` : ''];
    if (k === 'dy') return register.douyin([...head, (a.accts || {}).dy ? `账号：${a.accts.dy}` : '', P.dy.url].filter(Boolean).join('\n'));
    const links = ['xhs', 'dp', 'ctrip', 'wx'].filter(x => P[x]).map(x => P[x].url); if (!links.length) return;
    const r = await register.text([head[1], (a.accts || {}).xhs ? `账号：${a.accts.xhs}` : '', String(n.title || '').replace(/\s+/g, ' ').trim(), ...links].filter(Boolean).join('\n'), Object.assign(await noteMeta(b, n), o || {}));
    if (!r || !((r.created || []).length + (r.updated || []).length)) throw new Error('飞书没登记上（链接没认出来）：' + links.join(' ')); return r; } /* 12-05：标题紧挨在链接上面一行，解析才认得出是同一篇（原来标题在最上面，隔着人员/账号认不到） */
  /* 12-05 慧琦：飞书「小红书矩阵号-数据」还要填 合作码、笔记城市、笔记门店、笔记类型 → 登记时一起给：
     城市/门店按派发时的定位（点评定位到哪家店最准），再看任务书和标题；笔记类型让便宜模型看标题正文判（逛吃帖/美食贴/品宣帖/互动帖），判不了按规则 */
  const PP = require('./postparse'); const NTYPES = ['逛吃帖', '美食贴', '品宣帖', '互动帖'];
  async function noteType(b, n) { if (n.ptype) return n.ptype; const txt = `${n.title || ''}\n${String(n.body || '').slice(0, 900)}`; let t = '';
    /* 12-07 慧琦：类型有时认错 → 平台自己出的稿按稿本身定，不让模型猜：爆款改写（聊天截图，写一家店）= 品宣帖；
       AI 稿清单类版式（只列店）= 美食贴；其余 AI 版式都带行程/住宿/交通 = 逛吃帖。只有写手稿才让模型看正文判 */
    const lay = n.layout || b.layout;
    if (b.kind === 'oc') t = '品宣帖'; else if (b.kind !== 'manual' && lay && lay !== 'manual') t = (LAYOUTS[lay] || {}).list ? '美食贴' : '逛吃帖';
    if (t) { n.ptype = t; return t; }
    try { const r = await llm(`下面是一篇小红书笔记，判断它属于哪一类，只能从这四个里选一个：\n逛吃帖：旅游攻略，有几天几夜、行程路线、景点，吃喝穿插在玩里（例：广州3日游路线、来珠海玩这样玩就对了）\n美食贴：好几家店的美食清单/合集，主要讲吃，没有完整的行程（例：广州会一直去的9家店、珠海本地吃了又吃的小店清单）\n品宣帖：主要写一家店（例：深圳白石洲我愿意等的大排档）\n互动帖：提问、求推荐\n只回 JSON：{"type":"四个之一"}\n\n笔记：\n${txt}`, cfg.glTypeModels || ['qwen-plus', 'deepseek-v4.1-flash']); const J = parseJ(r.text) || {}; if (NTYPES.includes(J.type)) t = J.type; } catch (e) { log('[攻略平台] 判笔记类型失败：' + e.message); }
    if (!t) t = /day\s*\d|第\s*\d\s*天|\d\s*天\s*\d\s*夜|日游|行程|路线|景点/i.test(txt) ? '逛吃帖' : /有无|有没有|求推荐|求问|吗[？?]/.test(n.title || '') ? '互动帖' : '美食贴';
    n.ptype = t; return t; }
  async function noteMeta(b, n) { const a = n.assign || {}, L = a.locs || {}; const B = briefs().find(x => x.id === b.brief) || {};
    const pick = f => [L.dp, L.xhs, L.ctrip, L.dy, L.wx, B.name, B.storeTitle, B.city, b.briefName, n.title].map(x => f(String(x || ''))).find(Boolean) || '';
    let type = ''; try { type = await noteType(b, n); } catch (e) { } return { code: n.coopCode || '', city: pick(PP.cityOf), store: pick(PP.storeOf), type }; }
  // ---------- 大盘：按门店看本月进度（林总 2026-11-28：学爆文工厂的商单进度；目标可以按城市设，也可以按门店设，如深圳 12 月 600 条）----------
  // 出稿按批次时间、通过按 okAt、派出按 assign.at、发布按 pub.at 落在哪个月算；「还没通过」是现在手上待审/要改的总数，不分月
  const monOf = t => t ? new Date(+t + 8 * 3600e3).toISOString().slice(0, 7) : '';
  /* 写手稿进度看板的门店（林总 12-03）：任务书里的店 + 看板上自己加的店（META.wStores，默认带江南西）；
     写手稿归哪家店：手动指定的（b.wstore）> 交稿时选的任务书 > 按标题正文里的店名/商圈词自动认（认不出或两家一样多才算「没归到门店」） */
  function wStores() { if (!Array.isArray(META.wStores)) { META.wStores = [{ id: 'jnx', name: '江南西', city: '广州', words: ['江南西'] }]; saveMeta(); } return META.wStores; }
  const CITY_W = /^(深圳|广州|佛山|惠州|珠海|东莞|中山|江门|香港|澳门|南山|福田|罗湖|宝安|龙岗|海珠|天河|越秀|南海|顺德|惠城|香洲|广东)$/;
  function areaOf(city, dist) { city = String(city || '').trim(); dist = String(dist || '').trim(); if (!city) return ''; const c = /市$/.test(city) ? city : city + '市'; if (!dist) return c; return c + ' ' + (/[区县市]$/.test(dist) ? dist : dist + '区'); }
  function shopName(nm) { return String(nm || '').replace(/\((.*)\)$/, '（$1）'); }
  function locOpts(bid) { /* 派发弹窗里「定位」的选项：市区（任务书里的城市+区）和我们自己的门店（门店池 ★）；带批次时按这篇的任务书给默认值 */
    const BS = briefs(); const areas = [...new Set(BS.flatMap(B => [areaOf(B.city, B.district), areaOf(B.city, '')]).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'zh'));
    const shops = [...new Set(stores().filter(x => x.planted).map(x => shopName(x.name)))];
    let def = {}; const b = bid ? getBatch(bid) : null; if (b) { let B = BS.find(x => x.id === b.brief); if (!B) { try { const k = wKeyOf(b); if (k && k.startsWith('b:')) B = BS.find(x => x.id === k.slice(2)); else if (k && k.startsWith('s:')) { const w = wStores().find(x => 's:' + x.id === k); if (w) def = { area: areaOf(w.city, ''), shop: shops.find(x => x.includes(w.name)) || '' }; } } catch (e) { } }
      if (B) { const st = stores().find(x => x.id === B.store); def = { area: areaOf(B.city, B.district), shop: shopName(B.storeTitle || (st && st.name) || '') }; } }
    return { areas, shops, def }; }
  function wRows() { const L = briefs().map(b => { const nm = String(b.name || '').split(' · ')[0]; const base = nm.replace(new RegExp('^' + (b.city || '@@')), '').replace(/试点|店$/g, '').trim();
      const inP = (String(b.storeTitle || '').match(/[（(]([^）)]+)[）)]/) || [])[1]; const w = [base, inP && inP.replace(/店$/, ''), ...(b.placeWords || [])].map(x => String(x || '').trim()).filter(x => x.length >= 2 && !CITY_W.test(x));
      const o = (META.wNames || {})['b:' + b.id] || {}; /* 看板上改过的名字/城市/认店词（只改看板显示，不动任务书，林总 12-03） */
      return { key: 'b:' + b.id, id: b.id, name: o.name || nm, city: o.city || b.city || '其他', words: [...new Set([...w, ...(o.words || []), o.name].filter(x => x && x.length >= 2 && !CITY_W.test(x)))] }; });
    wStores().forEach(x => L.push({ key: 's:' + x.id, id: 's:' + x.id, name: x.name, city: x.city || '其他', words: (x.words && x.words.length ? x.words : [x.name]).filter(Boolean), extra: true })); return L; }
  function wKeyOf(b, R) { R = R || wRows(); if (b.wstore && R.some(r => r.key === b.wstore)) return b.wstore; if (b.brief && R.some(r => r.key === 'b:' + b.brief)) return 'b:' + b.brief;
    const n = b.notes[0] || {}; const txt = [n.title, n.body, (n.tags || []).join(' ')].join('\n'); let best = '', bn = 0, tie = false;
    for (const r of R) { let c = 0; for (const w of r.words) c += txt.split(w).length - 1; if (c > bn) { best = r.key; bn = c; tie = false; } else if (c && c === bn) tie = true; }
    return bn && !tie ? best : ''; }
  function wProgress(month, T, zero) { const R = wRows(); const rows = new Map(); R.forEach(r => { const t = T['w:' + r.key]; rows.set(r.key, Object.assign({ id: r.id, key: r.key, name: r.name, city: r.city, extra: !!r.extra, target: t !== undefined ? +t || 0 : +T[r.key] || 0 }, zero())); });
    for (const b of batches()) { if (b.kind !== 'manual') continue; const k = wKeyOf(b, R); let r = rows.get(k || '_'); if (!r) { r = Object.assign({ id: '_', key: '_', name: '没归到门店的稿', city: '其他', target: 0 }, zero()); rows.set('_', r); }
      for (const n of b.notes) { if (monOf(b.firstAt || b.at) === month) r.made++; if (/ok/.test(n.status || '') && monOf(n.okAt || (n.assign && n.assign.at) || b.firstAt || b.at) === month) r.ok++; if (n.assign && monOf(n.assign.at) === month) r.out++; if (n.pub && monOf(n.pub.at) === month) r.pub++; if (!/ok/.test(n.status || '')) r.wait++; } }
    /* 看板上手动改过的数（林总 12-03：已发/交稿/通过/待审都能直接改），META.wAdj[月][门店key][字段]；r.auto 留着自动算的数，清空格子就回到自动 */
    const A = (META.wAdj || {})[month] || {}; for (const [k, o] of Object.entries(A)) { const r = rows.get(k); if (!r) continue; r.auto = {}; r.man = []; for (const f of W_ADJ) if (o[f] !== undefined) { r.auto[f] = r[f]; r[f] = o[f]; r.man.push(f); } }
    return rows; }
  const W_ADJ = ['pub', 'made', 'ok', 'wait'];
  function progress(month, src) { const today = bjDay(), cur = today.slice(0, 7); if (!/^\d{4}-\d{2}$/.test(String(month || ''))) month = cur;
    const T = (META.targets || {})[month] || {}; const zero = () => ({ made: 0, ok: 0, out: 0, pub: 0, wait: 0 }); let rows = new Map();
    if (src === 'writer') rows = wProgress(month, T, zero); else
    briefs().forEach(b => rows.set(b.id, Object.assign({ id: b.id, name: String(b.name || '').split(' · ')[0], city: b.city || '其他', target: +T['b:' + b.id] || 0 }, zero())));
    if (src !== 'writer') for (const b of batches()) { let r = rows.get(b.brief); if (!r) { r = rows.get('_'); if (!r) { r = Object.assign({ id: '_', name: '没归到门店的稿', city: '其他', target: 0 }, zero()); rows.set('_', r); } }
      for (const n of b.notes) { if (monOf(b.firstAt || b.at) === month) r.made++; if (/ok/.test(n.status || '') && monOf(n.okAt || (n.assign && n.assign.at) || b.firstAt || b.at) === month) r.ok++; /* 11-27 之前通过的稿没记通过时间，按派出或出稿时间算 */ if (n.assign && monOf(n.assign.at) === month) r.out++; if (n.pub && monOf(n.pub.at) === month) r.pub++; if (!/ok/.test(n.status || '')) r.wait++; } }
    const [y, mo] = month.split('-').map(Number); const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate(); const left = month === cur ? dim - (+today.slice(8)) + 1 : month > cur ? dim : 0;
    const cities = []; for (const r of rows.values()) { let c = cities.find(x => x.city === r.city); if (!c) { c = Object.assign({ city: r.city, target: src === 'writer' ? 0 : +T['c:' + r.city] || 0, stores: [] }, zero()); cities.push(c); } c.stores.push(r); if (src === 'writer') c.target += r.target; ['made', 'ok', 'out', 'pub', 'wait'].forEach(k => { c[k] += r[k]; }); }
    const per = x => { x.need = x.target > x.pub ? x.target - x.pub : 0; x.perDay = x.need && left ? Math.ceil(x.need / left) : 0; }; cities.forEach(c => { per(c); c.stores.forEach(per); });
    const mons = []; for (let i = -2; i <= 1; i++) mons.push(new Date(Date.UTC(+cur.slice(0, 4), +cur.slice(5) - 1 + i, 1)).toISOString().slice(0, 7));
    const nextM = mons[3]; const nextSet = Object.entries((META.targets || {})[nextM] || {}).filter(([, v]) => +v > 0).map(([k, v]) => `${/^c:/.test(k) ? k.slice(2) : ((briefs().find(b => 'b:' + b.id === k) || {}).name || '').split(' · ')[0]} ${v} 条`); // 本月页面上提醒一句：下个月的目标已经设了哪些
    return { month, cur, months: mons, left, dim, cities, nextM, nextSet }; }
  /* 按平台数派发（营销部驾驶舱用，只读，洛琳 12-08）：这个月派出去的稿各派到哪个平台、各平台这个月发了几篇、派了还没发的；写手稿和 AI 稿分开 */
  function platStat(month) { const out = {}; const get = p => (out[p] = out[p] || { out: 0, outW: 0, pub: 0, todo: 0 });
    for (const b of batches()) for (const n of b.notes) { const a = n.assign, pubs = n.pubs || {};
      if (a && monOf(a.at) === month) for (const p of (a.plats && a.plats.length ? a.plats : ['xhs'])) { const o = get(p); o.out++; if (b.kind === 'manual') o.outW++; if (!pubs[p]) o.todo++; }
      for (const p of Object.keys(pubs)) if (pubs[p] && monOf(pubs[p].at) === month) get(p).pub++; }
    return out; }
  /* 每个写手这个月交了几篇（初稿）、通过/要改/待审、派发出去、已发布（营销部驾驶舱用，只读，和「写手稿」页 /api/writers 同一个算法） */
  function writerStat(month) { const W = new Map(); const z = (id, name) => ({ id, name, sub: 0, ok: 0, fix: 0, todo: 0, assigned: 0, pub: 0 });
    U.users.filter(x => x.role === 'writer' && !x.off).forEach(x => W.set(x.id, z(x.id, x.name)));
    batches().filter(b => b.kind === 'manual' && bjDay(b.firstAt || b.at).slice(0, 7) === month).forEach(b => { const n = b.notes[0]; if (!n) return; if (!W.has(b.byId)) W.set(b.byId, z(b.byId, b.by)); const w = W.get(b.byId); w.sub++; if (/ok/.test(n.status)) w.ok++; else if (/fix/.test(n.status)) w.fix++; else w.todo++; if (n.assign) w.assigned++; if (n.pub) w.pub++; });
    return [...W.values()].map(({ id, ...r }) => r).sort((a, c) => c.sub - a.sub); }
  function setTarget(month, key, v) { if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new Error('月份不对'); key = String(key || ''); const wk = /^w:/.test(key); const ok = wk ? wRows().some(r => 'w:' + r.key === key) : /^c:/.test(key) ? briefs().some(b => (b.city || '其他') === key.slice(2)) : /^b:/.test(key) ? briefs().some(b => b.id === key.slice(2)) : false; if (!ok) throw new Error('没有这个城市或门店');
    const n = Math.max(0, Math.min(100000, Math.floor(+v || 0))); META.targets = META.targets || {}; const T = META.targets[month] = META.targets[month] || {}; if (n || wk) T[key] = n; else delete T[key]; saveMeta(); return n; }
  function wStoreOp(j) { const L = wStores(); const nm = String(j.name || '').trim().slice(0, 20); const city = String(j.city || '').trim().slice(0, 10); const words = String(j.words || '').split(/[\s、,，]+/).map(x => x.trim()).filter(x => x.length >= 2).slice(0, 10);
    if (j.op === 'adjStore') { const mon = String(j.month || ''), k = String(j.key || ''), f = String(j.field || ''); if (!/^\d{4}-\d{2}$/.test(mon)) throw new Error('月份不对'); if (!W_ADJ.includes(f)) throw new Error('这一格不能改'); if (k !== '_' && !wRows().some(r => r.key === k)) throw new Error('没有这家店');
      META.wAdj = META.wAdj || {}; const M = META.wAdj[mon] = META.wAdj[mon] || {}; const o = M[k] = M[k] || {}; const v = String(j.v ?? '').trim();
      if (v === '') delete o[f]; else o[f] = Math.max(0, Math.min(100000, Math.floor(+v || 0))); if (!Object.keys(o).length) delete M[k]; saveMeta(); return; }
    if (j.op === 'addStore') { if (!nm) throw new Error('写一下门店名'); if (wRows().some(r => r.name === nm)) throw new Error('已经有这家店了'); L.push({ id: 'x' + Date.now().toString(36), name: nm, city: city || '其他', words: words.length ? words : [nm] }); }
    else if (/^b:/.test(String(j.id || ''))) { if (j.op !== 'renStore') throw new Error('任务书里的店不能从看板去掉'); if (!briefs().some(b => 'b:' + b.id === j.id)) throw new Error('没有这家店');
      META.wNames = META.wNames || {}; const o = META.wNames[j.id] = META.wNames[j.id] || {}; if (nm) o.name = nm; if (city) o.city = city; if (words.length) o.words = words; saveMeta(); return; }
    else { const x = L.find(z => z.id === String(j.id || '').replace(/^s:/, '')); if (!x) throw new Error('没有这家店');
      if (j.op === 'delStore') L.splice(L.indexOf(x), 1); else if (j.op === 'renStore') { if (nm && nm !== x.name) { x.words = [...new Set([...(x.words || []), nm])]; x.name = nm; } if (city) x.city = city; if (words.length) x.words = words; } else throw new Error('不认识的操作'); }
    META.wStores = L; saveMeta(); }
  function pubs() { const today = bjDay(); const L = []; for (const b of batches()) for (const n of b.notes) { if (!n.assign) continue; const late = !n.pub && n.assign.date < today ? Math.round((Date.parse(today) - Date.parse(n.assign.date)) / DAY) : 0;
    L.push({ pubs: n.pubs || (n.pub ? { [n.pub.plat || 'xhs']: n.pub } : {}), bid: b.id, no: n.no, seq: n.seq || '', title: (n.seq ? `【${n.seq}】` : '') + n.title, briefName: b.briefName, src: b.kind === 'manual' ? '写手·' + b.by : 'AI', ...n.assign, pub: n.pub || null, late, due: !n.pub && n.assign.date === today, url: cardUrl(b.id, n.no, n.assign.at) }); }
    return L.sort((a, c) => (a.pub ? 1 : 0) - (c.pub ? 1 : 0) || a.date.localeCompare(c.date)); }
  // 自动提醒：每天上午 10 点后，把「排到昨天及以前还没发」的和「今天要发」的私信给老板
  setInterval(() => { try { const h = new Date(Date.now() + 8 * 3600e3).getUTCHours(); const today = bjDay(); if (h < 10 || META.remindDay === today) return; META.remindDay = today; saveMeta();
    const L = pubs(); const late = L.filter(x => x.late), due = L.filter(x => x.due); if (!late.length && !due.length) return;
    const line = x => `· ${x.acct}（${x.kind}${x.who ? '·' + x.who : ''}）《${x.title}》${x.late ? `，排在 ${x.date.slice(5)}，已超 ${x.late} 天` : ''}`;
    const t = `📮 攻略发布提醒\n${late.length ? `还没发（超期）${late.length} 篇：\n${late.slice(0, 20).map(line).join('\n')}\n` : ''}${due.length ? `今天要发 ${due.length} 篇：\n${due.slice(0, 20).map(line).join('\n')}\n` : ''}发完让对方在卡片链接里贴笔记链接，或在攻略平台「派发·发布」里回填：${base}#dispatch`;
    if (bossDm) bossDm(t).catch(e => log('[攻略平台] 发布提醒没发出去：' + e.message)); } catch (e) { log('[攻略平台] 发布提醒出错：' + e.message); } }, 10 * 60e3);

  // ---------- 爆款改写（林总 12-02：照爆文工厂「爆款模板改写」的做法）----------
  // 模板 = 爆文工厂的 own_chat.json（每个抖音爆款聊天截图：谁说的每一句、哪几句放店和菜、笑点 idea），每天看一次更新；
  // AI 只照原帖写我店版本的对话＋标题正文话题（一次调用几秒），图在浏览器里用代码画成聊天截图（字 100% 准、不花钱）。
  const OCF = path.join(D, 'oc.json'), OCD = path.join(D, 'oc'), OCP = path.join(D, 'oc-posts.json'); try { fs.mkdirSync(OCD, { recursive: true }); } catch (e) { }
  const OC_BASE = (cfg.ocBase || 'https://pai.kyrinflow.com/').replace(/\/?$/, '/');
  let ocMem = null;
  async function ocTpls() {
    const c = ocMem || rj(OCF, null); if (c && Date.now() - c.at < 864e5) return (ocMem = c).tpls;
    try { const r = await fetch(OC_BASE + 'own_chat.json?t=' + Date.now(), { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); const L = await r.json(); if (!Array.isArray(L) || !L.length) throw new Error('空的');
      const tpls = L.filter(t => t && /^[a-z0-9]+$/i.test(t.id) && Array.isArray(t.lines)).map(t => ({ id: t.id, name: String(t.name || '').slice(0, 40), skin: t.skin || 'light', rel: t.rel || '', kind: t.kind || 'chat', cap: t.cap || '', peer: t.peer || '', idea: String(t.idea || '').slice(0, 600), lines: t.lines.slice(0, 40).map(l => [String(l[0] || 'y'), String(l[1] || '').slice(0, 200), l[2] ? String(l[2]) : '']), title: String(t.title || '').slice(0, 60), plat: t.plat || '抖音', like: +t.like || 0, fav: +t.fav || 0, share: +t.share || 0, cat: t.cat || '', scenes: t.scenes || [] }));
      ocMem = { at: Date.now(), tpls }; wj(OCF, ocMem); return tpls; } catch (e) { log('[爆款改写] 模板没拉到：' + e.message); if (c) return c.tpls; throw new Error('模板库读不到：' + e.message); }
  }
  async function ocImg(tid) { const f = path.join(OCD, tid + '.jpg'); if (fs.existsSync(f)) return f; const r = await fetch(OC_BASE + 'img/' + tid + '.jpg', { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); return f; }
  function ocShop(B) { const dishes = []; const mustD = String(B.mustDish || '').split(/[、,，\s]+/).filter(Boolean); mustD.forEach(d => dishes.push(d)); if (B.menu) Object.values(B.menu).forEach(l => l.forEach(([n]) => { if (dishes.length < 12 && !dishes.includes(n)) dishes.push(n); }));
    const title = B.storeTitle || B.name || ''; const short = String(title).replace(/^(YES)?也是大排档/i, '也是大排档').replace(/[（(].*?[)）]/g, '').slice(0, 10) || '也是大排档';
    return { shop: title, short, city: B.city || '', area: [B.district, ...(B.placeWords || []).slice(0, 2)].filter(Boolean).join('、'), dishes }; }
  async function ocGen(tid, briefId, me, prev) {
    const T = (await ocTpls()).find(t => t.id === tid); if (!T) throw new Error('没有这个模板'); const B = briefs().find(x => x.id === briefId); if (!B) throw new Error('先选门店（任务书）');
    const P = ocShop(B); const W = { y: '对方', m: '我', t: '时间/系统提示' };
    const prompt = `你在帮餐饮店做抖音/小红书的「聊天截图」图文。照下面这条真火过的爆款原帖，改写成我们店的版本。
【原帖】${T.name}（${T.plat} · ${T.cat || T.rel}，点赞 ${T.like}）
【原帖的梗】${T.idea}
【原帖对话】（每行：谁说的｜原句；标了★的句子是原帖提到店名或菜的位置）
${T.lines.map((l, i) => `${i + 1}. ${W[l[0]] || l[0]}｜${l[1]}${l[2] ? ' ★' : ''}`).join('\n')}
【原帖标题】${T.title}
【我们店】${P.shop}（对话里自然叫法：${P.short}）；城市 ${P.city}${P.area ? '，商圈 ' + P.area : ''}；可以提的菜：${P.dishes.join('、') || '（没给，就说招牌菜）'}
【要求】
1. 保留原帖的梗、情绪和节奏：句数和每句是谁说的跟原帖一样（最多多 1 句或少 1 句），每句意思对应原句，但换成自己的说法，不要照抄原句（语气词、表情可以留）。
2. 店名、菜名只放在标★的那几句里；其他句子不要硬塞广告。菜只能从上面「可以提的菜」里挑。
3. 不编价格、不写优惠活动，不用「最、第一、全网、必吃、顶级、绝对」这类词，不说「本地人才知道」「私藏」。
4. 像真人在微信里聊天：口语、短句，每句不超过 28 个字。原句是「[表情]…」「[转账]…」的，照这个格式写；时间/系统提示行照原样保留。
5. 标题照原帖标题的味道改写，不超过 20 个字；正文 2–4 句，像本人发帖随口一说，自然带一下店名；话题 4–6 个（带 #，含城市和店名相关）。
${prev && prev.title ? `6. 上一版标题是「${prev.title}」，这次写得不一样。\n` : ''}只输出 JSON：{"lines":[["y或m或t","这句话"],...],"title":"标题","body":"正文","tags":["#话题"]}`;
    const r = await llm(prompt, cfg.ocModels || ['deepseek-v4.1-flash', 'qwen-plus', 'deepseek-v4-pro']); const J = parseJ(r.text) || {};
    const lines = (Array.isArray(J.lines) ? J.lines : []).map(l => Array.isArray(l) ? [/^[ymt]$/.test(l[0]) ? l[0] : 'y', String(l[1] || '').slice(0, 120)] : null).filter(l => l && l[1]);
    if (lines.length < Math.max(2, T.lines.length - 3)) throw new Error('AI 没写好，再点一次');
    const out = { id: 'oc' + Date.now().toString(36), at: Date.now(), by: me.name, tpl: T.id, tplName: T.name, brief: B.id, shop: P.shop, lines, title: String(J.title || '').slice(0, 30), body: String(J.body || '').slice(0, 600), tags: (Array.isArray(J.tags) ? J.tags : []).map(t => '#' + String(t).replace(/^#/, '').trim()).filter(t => t.length > 1).slice(0, 8), model: r.model || '' };
    const L = rj(OCP, []); L.unshift(out); wj(OCP, L.slice(0, 500)); log(`[爆款改写] ${me.name} 用模板《${T.name}》给 ${P.shop} 写了一篇`); return out;
  }
  function cleanBrief(b) { // 网页上改/新建任务书：只收这些字段，列表统一成数组
    const str = (v, n) => String(v === undefined || v === null ? '' : v).trim().slice(0, n || 200); const arr = v => (Array.isArray(v) ? v : String(v || '').split(/[、,，\n]+/)).map(x => String(x).trim()).filter(Boolean).slice(0, 40);
    const tag = v => arr(v).map(t => '#' + t.replace(/^#/, '')); const o = {};
    for (const k of ['id', 'name', 'store', 'brand', 'storeTitle', 'storeType', 'mainCat', 'city', 'district', 'address', 'price', 'hours', 'audience', 'message', 'mustDish', 'titleRule', 'practical', 'note', 'facts']) if (b[k] !== undefined) o[k] = str(b[k], ['message', 'audience', 'facts'].includes(k) ? 300 : 120);
    for (const k of ['mustSpots', 'optSpots', 'banned', 'placeWords', 'brandWords', 'nearAreas', 'sameCat']) if (b[k] !== undefined) o[k] = arr(b[k]);
    for (const k of ['tagsMust', 'tagsOpt']) if (b[k] !== undefined) o[k] = tag(b[k]);
    if (b.minDishes !== undefined) o.minDishes = Math.max(1, Math.min(6, +b.minDishes || 3)); if (b.tagsTotal !== undefined) o.tagsTotal = Math.max(5, Math.min(10, +b.tagsTotal || 9));
    if (b.directions !== undefined) o.directions = (Array.isArray(b.directions) ? b.directions : String(b.directions).split('\n').map(l => { const [n, w] = l.split(/[:：]/); return n && n.trim() ? { name: n.trim(), words: String(w || '').split(/[\/、,，]+/).map(x => x.trim()).filter(Boolean) } : null; }).filter(Boolean)).slice(0, 6);
    if (b.dishes !== undefined) o.dishes = typeof b.dishes === 'object' && !Array.isArray(b.dishes) ? b.dishes : Object.fromEntries(String(b.dishes).split('\n').map(l => { const [c, d] = l.split(/[:：]/); return c && d ? [c.trim(), d.split(/[、,，]+/).map(x => x.trim()).filter(Boolean)] : null; }).filter(Boolean));
    if (o.directions && !o.directions.length) throw new Error('至少写一个方向'); return o;
  }

  // ---------- 发布名单（飞书营销部「小红书-笔记-分发名单」，10 分钟缓存）----------
  let RO = { at: 0, list: [] };
  // 林总 2026-11-27：名单就是营销部这 6 张表里的人和账号（分发名单 + 各平台矩阵号/素人号数据表），合并去重
  const ROSTER_T = [['小红书-笔记-分发名单', '小红书', '分发名单'], ['抖音-视频-分发名单', '抖音', '分发名单'], ['小红书矩阵号-数据', '小红书', '矩阵号'], ['抖音-素人号-数据', '抖音', '素人号'], ['抖音-矩阵号-数据', '抖音', '矩阵号'], ['视频号-矩阵号-数据', '视频号', '矩阵号']];
  const pick = (o, ks) => { for (const k of ks) { const v = String(o[k] === undefined || o[k] === null ? '' : o[k]).trim(); if (v) return v; } return ''; };
  let roP = null; /* 12-05 林总嫌点「派发给人」要等：名单过期了先给旧的，后台再去飞书读新的（同一时间只读一份） */
  const LK_BLK = { '小红书矩阵号-数据': 'xhs', '抖音-素人号-数据': 'sr', '抖音-矩阵号-数据': 'jz' }; const LK_SYNC = [[/^小红书链接/, '小红书'], [/点评/, '点评'], [/携程/, '携程'], [/贴图/, '贴图号'], [/^抖音链接/, '抖音'], [/^视频号(链接)?$/, '视频号']];
  async function roster() {
    if (!rosterSrc) return []; if (Date.now() - RO.at < 10 * 60e3 && RO.list.length) return RO.list;
    if (!roP) roP = roster0().finally(() => { roP = null; }); if (RO.list.length) { roP.catch(() => { }); return RO.list; } return roP; }
  async function roster0() {
    const M = new Map(); RO.diag = []; const REG = {}, PPL = {}, PUB = new Map(); /* PUB：结算页发布名单（12-14 林总）按 账号+发布人员 一行，记主发平台和同步了哪些平台 */ /* 区域定位（12-14）：各张抖音表里用过的区域定位，回收链接下拉用 */
    for (const [t, plat, kind] of ROSTER_T) {
      let r; try { r = await rosterSrc(t); } catch (e) { RO.diag.push(`${t}：${e.message}`); log(`[攻略平台] 读「${t}」出错：` + e.message); continue; }
      RO.diag.push(`${t}：${(r.rows || []).length} 行，列 ${(r.fields || []).map(f => f.name).slice(0, 12).join('/')}`);
      for (const x of r.rows || []) {
        { const blk = LK_BLK[t]; if (blk) { const pn = pick(x, ['发布人员', '人员']), ac = pick(x, [plat + '昵称', '账号昵称', '账号名称', '昵称', '账号']); if (pn || ac) { const k2 = blk + '|' + ac + '|' + pn; const o = PUB.get(k2) || { blk, acct: ac, name: pn, main: blk === 'xhs' ? '小红书' : '抖音', sync: {}, posts: 0, home: '', last: 0 }; o.posts++; if (!o.home) o.home = pick(x, [plat + '主页链接', '主页链接', '账号主页', '主页']); if (typeof x['发布日期'] === 'number') o.last = Math.max(o.last, x['发布日期']);
            const mon = typeof x['发布日期'] === 'number' ? bjDay(x['发布日期']).slice(0, 7) : '', mm = (o.m = o.m || {})[mon] = (o.m || {})[mon] || { posts: 0, c: {} }; mm.posts++; /* 按月记每个平台几条（结算页发布名单按月筛，林总 12-14） */
            for (const [re, nm] of LK_SYNC) if (Object.keys(x).some(k => re.test(k) && /https?:/.test(String(x[k] || '')))) { if (nm !== o.main) o.sync[nm] = (o.sync[nm] || 0) + 1; mm.c[nm] = (mm.c[nm] || 0) + 1; } PUB.set(k2, o); } } }
        { const pn = pick(x, ['发布人员']); if (pn && pn.length <= 30) { const dt = typeof x['发布日期'] === 'number' ? x['发布日期'] : 1; const o = (PPL[t] = PPL[t] || {}); o[pn] = Math.max(o[pn] || 0, dt); } } /* 值 = 这个人最近一次的发布日期 */ /* 各张表里的发布人员（回收链接人员下拉，12-14） */
        { const rg = pick(x, ['区域定位']); if (rg && rg.length <= 30) (REG[t] = REG[t] || {})[rg] = ((REG[t] || {})[rg] || 0) + 1; }
        const name = pick(x, ['发布人员', '人员', '负责人', '运营人员']); const acct = pick(x, [plat + '昵称', '账号昵称', '账号名称', '昵称', '账号']); if (!name && !acct) continue;
        const k = plat + '|' + (acct || name); const o = M.get(k) || { name, acct, plat, kinds: [], home: '', posts: 0 };
        if (!o.name && name) o.name = name; if (!o.kinds.includes(kind)) o.kinds.push(kind); if (!o.home) o.home = pick(x, [plat + '主页链接', '主页链接', '账号主页', '主页']); if (kind !== '分发名单') o.posts++; M.set(k, o);
      }
    }
    if (!M.size && RO.list.length) return RO.list; /* 飞书没读到：留着旧名单，下次再试 */
    RO = { diag: RO.diag, reg: REG, ppl: PPL, pub: [...PUB.values()], at: M.size ? Date.now() : 0, list: [...M.values()].sort((a, c) => a.plat.localeCompare(c.plat) || (a.name || '').localeCompare(c.name || '')) }; return RO.list;
  }

  // ---------- 结算（林总 2026-11-27）：写手按「通过」篇数，发布按「已发布」篇数；单价在页面上设，外部达人按派发时填的报价 ----------
  const RATE0 = { writer: 0, staff: 0, kol: 0, self: 0, comment: 0, dsr: 0, djz: 0 }; /* dsr / djz：抖音素人号、抖音矩阵号每条（12-14 林总） */
  const rates = () => Object.assign({}, RATE0, META.rates || {});
  function settle(mon) {
    const R = rates(); const P = new Map(); const add = (key, o, item, amt) => { if (!P.has(key)) P.set(key, Object.assign({ key, n: 0, amt: 0, links: 0, items: [] }, o)); const x = P.get(key); x.n++; x.amt += amt; x.links += item.links || 0; x.items.push(item); }; const WU = META.wunit || {};
    for (const b of batches()) for (const n of b.notes) {
      if (b.kind === 'manual' && /ok/.test(n.status) && bjDay(n.okAt || b.firstAt || b.at).slice(0, 7) === mon) { const wu = (META.wunit || {})['w:' + b.byId]; const u = wu !== undefined ? wu : R.writer; /* 12-05：每个写手可以单独定单价（只老板改），没定的用统一单价 */ add('w:' + b.byId, { role: '写手', name: b.by, unit: u, own: wu !== undefined }, { bid: b.id, no: n.no, title: n.title, day: bjDay(n.okAt || b.at) }, u); }
      if (n.assign && n.pub && bjDay(n.pub.at).slice(0, 7) === mon) { const a = n.assign; const kind = a.kind || '员工代发'; const pk = 'p:' + kind + ':' + (a.who || a.acct), own = kind !== '外部达人' && WU[pk] !== undefined; const unit = own ? WU[pk] : kind === '外部达人' ? (+a.fee || R.kol) : kind === '自己的号' ? R.self : R.staff; /* 12-14 慧琦：矩阵号每个人的单价也能单独改（只老板），没改的用统一单价 */
        const links = Math.max(1, Object.values(n.pubs || {}).filter(Boolean).length); /* 12-14 慧琦：一篇发了几个平台、回收了几条链接 */
        add(pk, { role: kind, name: a.who || a.acct, acct: a.acct, unit: kind === '外部达人' ? null : unit, own }, { bid: b.id, no: n.no, title: n.title, day: bjDay(n.pub.at), url: n.pub.url, acct: a.acct, fee: kind === '外部达人' ? unit : unit * links, links }, kind === '外部达人' ? unit : unit * links); } /* 12-14 林总：员工代发、自己的号按发布条数算钱（单价 × 回收的链接条数）；外部达人还是按篇报价 */
    }
    for (const t of tasks()) for (const f of t.floors) if (f.claim && f.done && f.done.ok !== false && bjDay(f.done.at).slice(0, 7) === mon) add('c:' + f.claim.name, { role: '评论', name: f.claim.name, acct: f.claim.acct, unit: R.comment || 0 }, { title: `第${t.no}组 ${f.seat}楼：${f.text}`, day: bjDay(f.done.at), url: t.url, acct: f.claim.acct, fee: R.comment || 0 }, R.comment || 0);
    /* 12-14 林总：结算分三大块，抖音素人号 / 抖音矩阵号按「回收链接」里交上来、回填成功的链接条数算（月份按交的那天）；同一条链接交两次只算一次 */
    const seen = new Set();
    for (const x of (rj(LKF, { list: [] }).list || [])) { if (!x.person || bjDay(x.at).slice(0, 7) !== mon || !/已回填|已更新|视频号已补上/.test(x.st || '')) continue;
      const urls = String(x.url || '').split(/\s+/).filter(Boolean).filter(u => !seen.has(x.kind + u)); if (!urls.length) continue; urls.forEach(u => seen.add(x.kind + u)); if (x.sph && !seen.has(x.kind + x.sph)) { seen.add(x.kind + x.sph); urls.push(x.sph); }
      const jz = x.kind === 'jz', key = (jz ? 'dj:' : 'ds:') + x.person, own = WU[key] !== undefined, unit = own ? WU[key] : (jz ? R.djz : R.dsr) || 0;
      add(key, { role: jz ? '抖音矩阵号' : '抖音素人号', name: x.person, acct: x.acct || '', unit, own }, { title: [x.form, x.region, x.plats].filter(Boolean).join(' · ') || (jz ? '抖音矩阵号' : '抖音素人号'), day: bjDay(x.at), url: urls[0], acct: x.acct || '', fee: unit * urls.length, links: urls.length }, unit * urls.length);
      const o = P.get(key); if (x.acct && o.acct && !o.acct.split('、').includes(x.acct)) o.acct += '、' + x.acct; else if (x.acct && !o.acct) o.acct = x.acct; }
    const paid = (META.paid || {})[mon] || {};
    return [...P.values()].map(x => Object.assign(x, { paid: paid[x.key] || null })).sort((a, c) => a.role.localeCompare(c.role) || c.amt - a.amt);
  }
  // ---------- 评论区维护（林总 2026-11-27，照爆文工厂「爆评库」的打法）：贴笔记链接 → 按打法写评论稿，叠楼按 A/B/C/D… 楼排好 ----------
  const CD2 = path.join(D, 'cmts'); fs.mkdirSync(CD2, { recursive: true });
  const PLAYS = {
    rec: ['直接推荐', '一上来就推荐这家店：开头说区域/地标＋店名（也可以先说品类，最后点店名）；一句真实感受（吃了好几次、这边吃过最正宗的一家）；1–2 道招牌菜，可带一句点单建议（几个人点××就够）；一个去过才知道的细节（怎么找、几点人少、菜量、好停车）；可以带一个不伤口味的小缺点（要排队、有点辣）'],
    list: ['发攻略', '一条评论列 3–5 家店，我们的店放第 2 或第 3 位，不放第 1；排法任选：排名（1.×× 2.×× 3.××，我称之为××三大巨头）、按品类（湘菜（店名）粤菜（店名））、店名＋招牌罗列；别家只写店名＋一道招牌，只用给你的周边店；我们那一项和别家写法、字数一样，不单独多夸'],
    stack: ['叠楼互动', '一楼几个人接力：A 开楼用直接推荐的写法，但店名或位置不说全（××那边有一家××馆），留给后面的人问；B 问，短，像随口一问（在哪／叫什么／多少钱／是不是××那家）；C 答，店名全称＋好找的地标，也可以是 A 自己回；D 说去过：确实/吃过＋一个具体细节（菜量、排队、好停车）；可选 E 发帖人回一句「那我一定要去试试」或再问价格；可选 F、G 再追问一个细节和回答'],
    pic: ['作者带图评论', '只用于我们自己发的笔记：发帖人自己在评论区发一条，点名一道菜（全称），像随口一句（谁能帮我打包一份××／最想再吃的是××／漏写了××），写清配什么图（特写、打包盒、刚上桌）；可以不带店名，留给网友问'],
    qa: ['作者答疑对话', '只用于我们自己发的笔记：A 网友问（这个好吃吗／哪家啊／人均多少）；B 作者答，点 1–2 道具体菜名，不夸张；C 网友追问一个细节（××是烤的吗／要排队吗）；D 作者一两句答（是啊／工作日不用）；E 网友收尾（那我知道了！×× ／收藏了），复述一次店名或菜名']
  };
  const cmtList = () => fs.readdirSync(CD2).filter(f => f.endsWith('.json')).map(f => rj(path.join(CD2, f), null)).filter(Boolean).sort((a, c) => c.at - a.at);
  function noteTextOf(url) { // 链接如果是我们平台发出去的稿，或爆款库里有，就直接拿正文
    const id = (String(url).match(/(?:explore|discovery\/item)\/([0-9a-f]{24})/) || [])[1];
    for (const b of batches()) for (const n of b.notes) if (n.pub && (n.pub.url === url || (id && n.pub.url.includes(id)))) return { from: '我们自己发的', own: true, title: n.title, text: n.body };
    if (id && glib && glib.get) { const g = glib.get(id); if (g && (g.title || g.desc)) return { from: '爆款库', title: g.title, text: g.desc }; }
    return null;
  }
  async function genCmt(j, who) {
    const B = briefs().find(x => x.id === j.brief) || briefs()[0]; if (!B) throw new Error('先建任务书');
    const url = String(j.url || '').trim().slice(0, 500); const known = noteTextOf(url); const own = j.own !== undefined ? !!j.own : !!(known && known.own);
    const noteText = String(j.noteText || '').trim().slice(0, 3000) || (known ? `${known.title}\n${known.text}` : '');
    const plays = (j.plays || ['rec', 'list', 'stack']).filter(k => PLAYS[k] && (own || !['pic', 'qa'].includes(k))); if (!plays.length) throw new Error('至少选一种打法');
    const per = Math.max(2, Math.min(10, +j.per || 5)); const dy = j.platform === 'dy';
    const pool = stores().filter(s => s.district === B.district && s.id !== B.store && !(s.planted && brandRe(B).test(s.name))).sort(() => Math.random() - 0.5).slice(0, 20);
    const dishes = [B.mustDish, ...Object.values(B.dishes || {}).flat()].filter(Boolean).join('、');
    const prompt = `你在帮餐饮店做${dy ? '抖音' : '小红书'}评论区维护：给一条目标笔记写评论稿，让我们的店名在评论区被自然提到、被追问、被搜。评论由我们的员工号/素人号分别去发，要像不同的真人。
【我们的店】${B.storeTitle}｜${B.address}｜人均${B.price}｜${B.hours}｜可写的菜：${dishes}｜卖点：${B.message}${B.facts ? '\n【固定事实，不能改】' + B.facts : ''}
【周边别家店（发攻略时只能用这些，店名照抄）】
${pool.map(s => `- ${s.name}｜${s.cat}｜招牌：${s.dishes}`).join('\n') || '（没有，就写【别家店名】占位）'}
【目标笔记】${url || '（没给链接）'}${noteText ? `\n${noteText.slice(0, 1500)}` : '\n（没拿到原文，按「' + ({ need: '求推荐帖', guide: '攻略／美食清单', single: '单店探店笔记' }[j.noteType] || '本地美食帖') + '」写，内容要能接得上这类帖子）'}
${own ? '【这是我们自己发的笔记，可以用发帖人身份】' : '【这不是我们发的笔记，不能用发帖人身份，不能代替博主说话】'}
【打法】每种写 ${per} 组：
${plays.map(k => `- ${k}｜${PLAYS[k][0]}：${PLAYS[k][1]}`).join('\n')}
【通用规则】
1. 店名每次都用同一个写法「${B.storeTitle.replace(/（.*$/, '')}」${B.storeTitle.includes('（') ? '，需要时带分店名' : ''}，常和招牌菜一起出现（容易被平台做成「大家都在搜」的搜索词）。
2. 每条带一个具体场景（带对象、朋友聚餐、宵夜、带爸妈、逛完××）或一个到店理由（招牌菜、离哪近、几点去不排队），不要只说「好吃」。
3. 口语短句，${dy ? '可以用抖音方括号表情如 [捂脸][舔屏][呲牙][比心]' : '可以用小红书表情如 [哭惹R][赞R][笑哭R][doge]，或少量 emoji'}；一组里最多一两条用网络热词（夯、上人）。
4. 不写禁用词：${(B.banned || []).join('、')}；不写「不是广告／无广／自费」这类此地无银的话；不编造优惠活动；营业时间、人均只能照上面写的（${B.hours}、人均${B.price}），几点人少可以说「六点前」这种模糊说法，不要编具体开门时间和人数价格。
5. 同一组里每楼像不同的人，语气、长短要有差别；问的那楼要短。
6. 每组给一句 tip：建议谁发（员工号/素人号/发帖人）、隔多久发、要不要给哪楼点赞。
只输出 JSON：{"groups":[{"play":"rec","floors":[{"tag":"A","who":"素人号/员工号/发帖人/路人","role":"开楼/问/答/去过/发帖人","text":"评论内容"}],"tip":"≤40字"}]}
单条评论的打法（直接推荐、发攻略、作者带图评论）也放在 floors 里，只有一个 A 楼；叠楼和答疑按 A、B、C、D、E… 依次排。作者带图评论的 text 末尾用【配图：……】写清楚配什么图。`;
    const r = await llm(prompt); const J0 = parseJ(r.text);
    const groups = (J0.groups || []).map(g => ({ play: PLAYS[g.play] ? g.play : 'rec', floors: (g.floors || []).slice(0, 8).map((f, i) => ({ tag: String.fromCharCode(65 + i), who: String(f.who || '').slice(0, 10), role: String(f.role || '').slice(0, 8), text: String(f.text || '').slice(0, 400) })).filter(f => f.text), tip: String(g.tip || '').slice(0, 80) })).filter(g => g.floors.length);
    const bad = groups.flatMap(g => g.floors).filter(f => (B.banned || []).some(w => f.text.includes(w))).length;
    const rec = { id: 'c' + Date.now().toString(36), at: Date.now(), by: who, url, brief: B.id, briefName: B.name, platform: dy ? 'dy' : 'xhs', own, from: known ? known.from : (noteText ? '手动粘贴' : ''), noteText: noteText.slice(0, 400), plays, groups, model: r.model, bad };
    wj(path.join(CD2, rec.id + '.json'), rec); log(`[攻略平台] 评论稿 ${groups.length} 组（${url.slice(0, 60)}）`); return rec;
  }

  // ---------- 周边店候选（林总 2026-11-27：周边店从爆款库里找，放进门店池，不要和主店同品类）----------
  // 1) 按任务书的商圈给采集插件加「本地调研词」；2) 采到的本地笔记让 AI 抽出店名/品类/招牌/地址；3) 候选在「门店池」里一键加入
  const CF = path.join(D, 'cands.json'); let CA = rj(CF, { items: [], done: [] }); const saveC = () => wj(CF, CA);
  const nearOf = B => [...new Set((B.nearAreas && B.nearAreas.length ? B.nearAreas : [...(B.placeWords || []), ...(B.mustSpots || []), ...(B.optSpots || []).slice(0, 2)]).filter(Boolean))];
  const sameCatRe = B => new RegExp((B.sameCat && B.sameCat.length ? B.sameCat : /大排档|海鲜/.test(B.storeType || '') ? ['大排档', '海鲜', '烧烤', '生蚝', '砂锅粥', '小龙虾'] : [B.storeType || '无']).join('|'));
  function syncFocus() { if (!glib || !glib.setFocus) return; const kws = []; briefs().forEach(B => { const N = nearOf(B).slice(0, 4); N.forEach((a, i) => { kws.push((B.city && !a.includes(B.city) && i ? B.city : '') + a + '美食'); if (!i) kws.push(a + '附近吃什么'); }); }); glib.setFocus([...new Set(kws)].slice(0, 36)); }
  setTimeout(syncFocus, 30e3); setInterval(syncFocus, 6 * 3600e3);
  async function extractCands() {
    if (!glib || !glib.focus) return; const F = new Set(glib.focus().map(x => x.kw)); const done = new Set(CA.done); const all = stores();
    const L = (glib.query ? glib.query({ n: 5000, sort: 'in' }) : { items: [] }).items || []; let n = 0;
    for (const it of L) {
      if (done.has(it.id) || !(it.kws || []).some(k => F.has(k))) continue; const g = glib.get(it.id); if (!g) continue; done.add(it.id); CA.done.push(it.id);
      const text = `${g.title}\n${g.desc}\n${(g.ai && g.ai.text) || ''}`.slice(0, 3500); if (text.length < 40) continue;
      try {
        const r = await llm(`下面是一篇小红书本地美食笔记（标题、正文、图片里的字）。把里面提到的、能找得到的具体餐饮店抽出来（必须有店名；连锁店带上分店名）。没有具体店名的不要，景点、商场不要。
只输出 JSON：{"shops":[{"name":"店名（分店）","area":"商圈/街道/地铁站，原文怎么写就怎么写","cat":"品类，如 糖水甜品/粉面/茶餐厅/潮汕牛肉火锅/烘焙/咖啡","dishes":"原文提到的招牌菜，顿号隔开","addr":"原文给的地址，没有就空","price":"人均数字，没有就空","hours":"营业时间，没有就空"}]}
笔记：
${text}`, ['qwen-plus', 'deepseek-v4.1-flash']);
        const J0 = parseJ(r.text);
        for (const x of (J0.shops || []).slice(0, 30)) {
          const name = String(x.name || '').trim().slice(0, 40); if (name.length < 2) continue; const key = name.replace(/[（(].*$/, '').replace(/\s/g, '');
          if (all.some(st => st.name.replace(/[（(].*$/, '').replace(/\s/g, '') === key && (!x.area || st.name.includes(String(x.area).slice(0, 2)) || st.area === x.area))) continue;
          const o = CA.items.find(c => c.name === name) || (CA.items.push({ name, area: '', cat: '', dishes: '', addr: '', price: '', hours: '', notes: [], st: 'new' }), CA.items[CA.items.length - 1]);
          for (const k of ['area', 'cat', 'dishes', 'addr', 'price', 'hours']) if (!o[k] && x[k]) o[k] = String(x[k]).slice(0, 80);
          if (!o.notes.some(z => z.id === it.id)) o.notes.push({ id: it.id, title: String(g.title || '').slice(0, 40), likes: g.likes || 0, collects: g.collects || 0 });
        }
        n++;
      } catch (e) { log('[攻略平台] 抽周边店出错：' + e.message); }
      saveC(); if (n >= 25) break;
    }
    if (n) log(`[攻略平台] 从 ${n} 篇本地笔记里抽周边店，候选共 ${CA.items.length} 家`); saveC();
  }
  // 从「自家内容库」（我们各店发过的逛吃攻略）里抽周边店，近的、不同品类的直接进门店池（林总 2026-11-27：新门店门店池只有 8–9 家，以前的攻略里写过的店要用上）
  const OWN_STORE = [[/白石洲/, 'b1'], [/华强北/, 'b_hqb'], [/前海/, 'b_hop'], [/水东/, 'b_sdj'], [/玖洲|九洲/, 'b_jzd'], [/千灯湖/, 'b_qdh']];
  const shopKey = n => String(n || '').replace(/[（(].*$/, '').replace(/[\s·・.]/g, '');
  let ownRun = null;
  async function ownCands() {
    if (ownRun || !rosterSrc) return; ownRun = { at: Date.now(), total: 0, done: 0 }; CA.ownDone = CA.ownDone || [];
    try {
      const R = await rosterSrc('自家内容库'); const done = new Set(CA.ownDone); const bs = briefs();
      const rows = (R.rows || []).map(o => ({ o, bid: (OWN_STORE.find(([re]) => re.test(String(o['门店'] || ''))) || [])[1] })).filter(x => x.bid && bs.some(b => b.id === x.bid) && !done.has(x.o._id) && String(x.o['正文'] || '').length > 150 && !/品宣/.test(String(x.o['内容类型'] || '')));
      ownRun.total = rows.length; let i = 0;
      const one = async () => { while (i < rows.length) { const { o, bid } = rows[i++]; const text = `${o['标题'] || ''}\n${o['正文'] || ''}`.slice(0, 3500);
        try { const r = await llm(`下面是一篇小红书本地逛吃笔记。把里面提到的、能找得到的具体餐饮店抽出来（必须有店名；连锁店带上分店名）。没有具体店名的不要，景点、商场不要，「YES也是大排档」不要。
只输出 JSON：{"shops":[{"name":"店名（分店）","area":"商圈/街道/地铁站，原文怎么写就怎么写","cat":"品类，如 糖水甜品/粉面/茶餐厅/潮汕牛肉火锅/烘焙/咖啡","dishes":"原文提到的招牌菜，顿号隔开","addr":"原文给的地址，没有就空","price":"人均数字，没有就空","hours":"营业时间，没有就空"}]}
笔记：
${text}`, ['qwen-plus', 'deepseek-v4.1-flash']);
          for (const x of (parseJ(r.text).shops || []).slice(0, 30)) { const name = String(x.name || '').trim().slice(0, 40); if (name.length < 2 || /YES|也是大排档/i.test(name)) continue;
            const c = CA.items.find(z => shopKey(z.name) === shopKey(name)) || (CA.items.push({ name, area: '', cat: '', dishes: '', addr: '', price: '', hours: '', notes: [], st: 'new' }), CA.items[CA.items.length - 1]);
            for (const k of ['area', 'cat', 'dishes', 'addr', 'price', 'hours']) if (!c[k] && x[k]) c[k] = String(x[k]).slice(0, 80);
            c.own = (c.own || 0) + 1; c.for = [...new Set([...(c.for || []), bid])]; if (c.notes.length < 6) c.notes.push({ id: o['笔记ID'] || o._id, title: String(o['标题'] || '').slice(0, 40), own: true }); }
          CA.ownDone.push(o._id);
        } catch (e) { log('[攻略平台] 自家内容库抽店出错：' + e.message); }
        ownRun.done++; if (ownRun.done % 10 === 0) saveC(); } };
      await Promise.all([one(), one(), one()]); saveC();
      const added = ownPick(); CA.ownLog = { at: Date.now(), read: ownRun.done, cands: CA.items.filter(c => c.own).length, added }; saveC(); log(`[攻略平台] 自家内容库抽店完成：读 ${ownRun.done} 篇，进门店池 ${JSON.stringify(added)}`);
    } catch (e) { log('[攻略平台] 自家内容库抽店失败：' + e.message); CA.ownLog = { at: Date.now(), err: e.message.slice(0, 100) }; saveC(); }
    ownRun = null;
  }
  // 挑进门店池：这家店的攻略里写过、在主店附近、不是同品类、池里还没有；同一品类最多 3 家，每家门店池补到 24 家为止；都标「待核对」
  const cleanArea = a => String(a || '').replace(/(美食|附近|片区)$/, '').replace(/^(.{2,6})店$/, '$1').replace(/区$/, m => m).slice(0, 20); // 「华强北美食」「燕南店」这种抽出来的商圈写法收拾一下
  setTimeout(() => { try { const L = stores(); let n = 0; L.forEach(x => { if (x.src === '自家内容库' && x.ownN) { const a = cleanArea(x.area); if (a !== x.area) { x.area = a; n++; } } }); if (n) { wj(SF, L); log(`[攻略平台] 门店池里 ${n} 家店的商圈写法收拾了一下`); } } catch (e) { } }, 15e3);
  function ownPick() { const out = {}; const L = stores(); const catKey = c => String(c || '其他').replace(/[·\/、，,].*$/, '').slice(0, 4);
    briefs().forEach(B => { const main = L.find(x => x.id === B.store); if (!main) return; const near = nearOf(B); const same = sameCatRe(B); const isNear = c => near.some(a => (c.area + (c.addr || '') + c.name).includes(a));
      const pool = L.filter(x => x.id !== main.id && near.some(a => (x.area + (x.addr || '') + x.name).includes(a))); const perCat = {}; pool.forEach(x => { const k = catKey(x.cat); perCat[k] = (perCat[k] || 0) + 1; }); let n = pool.length, add = 0;
      CA.items.filter(c => c.st === 'new' && c.own && (c.for || []).includes(B.id) && isNear(c) && !same.test(c.cat + c.name) && c.cat && !L.some(x => shopKey(x.name) === shopKey(c.name)))
        .sort((a, c) => (c.own - a.own) || ((c.dishes ? 1 : 0) - (a.dishes ? 1 : 0)))
        .forEach(c => { if (n >= 24) return; const k = catKey(c.cat); if ((perCat[k] || 0) >= 3) return; perCat[k] = (perCat[k] || 0) + 1;
          L.push({ id: 's' + Date.now().toString(36) + L.length, name: c.name, planted: false, district: B.district, area: cleanArea(c.area), cat: c.cat, slot: '', dishes: c.dishes, price: c.price, star: '', years: '', hours: c.hours, addr: c.addr, src: '自家内容库', verify: true, ownN: c.own }); c.st = 'added'; n++; add++; });
      out[B.name] = [add, n]; });
    wj(SF, L); return out; }
  setInterval(() => { const hh = new Date(Date.now() + 8 * 3600e3).getUTCHours(); if (hh === 4) ownCands().catch(() => { }); }, 3600e3); // 每天凌晨 4 点看一眼自家内容库有没有新攻略，有就接着抽店、补门店池
  setInterval(() => extractCands().catch(() => { }), 3 * 3600e3); setTimeout(() => extractCands().catch(() => { }), 120e3);
  function candList(bid) { const B = briefs().find(x => x.id === bid) || briefs()[0] || {}; const near = nearOf(B); const same = sameCatRe(B);
    return CA.items.filter(c => c.st === 'new' && (!c.for || c.for.includes(B.id))).map(c => Object.assign({}, c, { near: near.some(a => (c.area + c.addr + c.name).includes(a)), same: same.test(c.cat + c.name) })).sort((a, c) => (c.near - a.near) || (a.same - c.same) || ((c.own || 0) - (a.own || 0)) || c.notes.length - a.notes.length).slice(0, 150); }

  // ---------- 评论任务大厅（林总 2026-11-27）：我们维护自己的评论区。运营生成「一组」评论（首评＋几楼回复），放进大厅；
  // 评论的人打开大厅链接（不用登录）自己领一楼、复制文案、存配图、评论完传截图，自动计进结算。文案照君游现在的写法：短、口语、像朋友聊天。
  const TD = path.join(D, 'ctask'); fs.mkdirSync(TD, { recursive: true }); const SHD = path.join(D, 'cshots'); fs.mkdirSync(SHD, { recursive: true });
  const tasks = () => fs.readdirSync(TD).filter(f => f.endsWith('.json')).map(f => rj(path.join(TD, f), null)).filter(Boolean).sort((a, c) => c.no - a.no);
  const getTask = id => /^t[0-9a-z]+$/.test(id) ? rj(path.join(TD, id + '.json'), null) : null; const saveTask = t => wj(path.join(TD, t.id + '.json'), t);
  // ---------- 需求箱（员工提需求 → 定时任务读 /q/<askKey> → 改代码 → glreplies.js 登记 → 这里写回）----------
  const AF = path.join(D, 'asks.json'); const askKey = () => { if (!META.askKey) { META.askKey = crypto.randomBytes(12).toString('base64url'); saveMeta(); } return META.askKey; };
  function mergeReplies() { let R = []; try { R = require('./glreplies'); } catch (e) { return; } const A = rj(AF, { items: [] }); const done = [];
    (Array.isArray(R) ? R : []).forEach(r => { const it = A.items.find(x => x.id === r.id); if (!it || !r.at || (it.replyAt || 0) >= r.at) return; it.status = ['done', 'no', 'doing'].includes(r.status) ? r.status : 'done'; it.reply = String(r.reply || '').slice(0, 300); it.replyAt = r.at; done.push(it); });
    if (!done.length) return; wj(AF, A); const SN = { done: '已改好', no: '暂不做', doing: '等你点头' };
    if (bossDm) setTimeout(() => bossDm(`📮 攻略平台需求箱处理了 ${done.length} 条：\n` + done.map(x => `· ${x.by}：「${x.text.slice(0, 40)}」→ ${SN[x.status]}${x.reply ? '（' + x.reply.slice(0, 60) + '）' : ''}`).join('\n')).catch(() => { }), 60000); }
  try { mergeReplies(); } catch (e) { log('[攻略平台] 需求箱回复写回出错：' + e.message); }
  /* ===== 回收链接（12-14 林总）：老板/运营在「回收链接」里交，或把分享链接 /l/<签名> 发给素人自己填（不用登录、90 天有效）；都回填进飞书对应的抖音表 ===== */
  const LKF = path.join(D, 'links.json');
  const lkUrl = (kind, person) => `${base}l/${sign(`L|${kind}~${person || ''}~${META.lkv || 1}|${Date.now() + 90 * 864e5}`)}`;
  const LK_NT = { 品宣视频: '品宣帖', 品宣图文: '品宣帖', 单图攻略: '美食贴', 攻略美食图文: '美食贴', 攻略逛吃图文: '逛吃帖', 互动贴: '互动帖' }; /* 内容形式 → 小红书表的「笔记类型」 */
  const LK_FORM = { 品宣视频: '品宣视频', 品宣图文: '品宣图文', 单图攻略: '单图图文', 攻略美食图文: '攻略美食图文', 攻略逛吃图文: '攻略逛吃图文', 互动贴: '互动图文' }; /* 素人号「内容形式」（林总 12-14）：页面上的名字 → 飞书「发布内容」里的选项 */
  async function regLinks(kind0, person0, acct0, text0, by, more) { more = more || {};
    if (!register || !register.douyin) return { ok: false, error: '登记功能没接上，等服务器更新后再试' };
    const kind = kind0 === 'jz' ? 'jz' : 'sr', only = kind === 'jz' ? '矩阵' : '素人', person = String(person0 || '').replace(/[\r\n]/g, ' ').trim().slice(0, 30), acct = String(acct0 || '').replace(/[\r\n]/g, ' ').trim().slice(0, 40);
    const lines = String(text0 || '').split(/\n+/).map(x => x.trim()).filter(x => /douyin\.com|iesdouyin\.com/i.test(x));
    const oneL = x => (String(x || '').match(/https?:\/\/[^\s，。]+/) || [''])[0], ex = kind === 'sr' ? { xhs: oneL(more.xhs), dp: oneL(more.dp), wx: oneL(more.wx) } : {}, hasEx = !!(ex.xhs || ex.dp || ex.wx); /* 素人号的小红书 / 大众点评 / 贴图号链接（林总 12-14）：抖音表里没有这几列，写进「小红书矩阵号-数据」同一行（和派发卡片回填一样），抖音链接不进那张表 */
    if (!lines.length && !hasEx) return { ok: false, error: '没认出链接（抖音要 v.douyin.com 短链或 douyin.com 的链接）' };
    if (hasEx && lines.length > 1) return { ok: false, error: '填了小红书 / 点评 / 贴图号的时候，抖音一次只交一条（它们是同一条内容）' };
    if (lines.length > 10) return { ok: false, error: '一次最多 10 条，分几次交' };
    const region = String(more.region || '').replace(/[\r\n]/g, ' ').trim().slice(0, 30), form = kind === 'sr' && LK_FORM[more.form] ? more.form : '', sphs = String(more.sph || '').split(/\n+/).map(x => x.trim()).filter(x => /channels\.weixin\.qq\.com|weixin\.qq\.com\/sph|^https?:\/\/\S*sph/i.test(x)); /* 视频号链接按顺序和抖音链接一条对一条 */
    const LL = rj(LKF, { list: [] }), out = [];
    const LKTTL = [];
    for (const [li, ln] of lines.entries()) { const url = (ln.match(/https?:\/\/[^\s，。]+/) || [ln])[0]; let r = null, err = ''; const sph = sphs.length === lines.length ? sphs[li] : lines.length === 1 ? (sphs[0] || '') : '';
      try { r = await register.douyin([person ? `人员：${person}` : '', acct ? `账号：${acct}` : '', ln, sph].filter(Boolean).join('\n'), { hint: only, only, extra: form || region ? Object.assign(form ? { 发布内容: LK_FORM[form] } : {}, region ? { 区域定位: region } : {}) : null }); } catch (e) { err = String(e.message || e).slice(0, 120); }
      const st = err ? '失败' : !r ? '没认出链接' : r.created.length ? '已回填' : r.updated.length ? '已更新' : r.dups.length ? '飞书里已经有了' : r.noCol.length ? '表里没有链接那一列' : r.noAcct.length ? '没认出账号' : '没写进去';
      const tb = r && ([...r.created, ...r.updated, ...r.dups][0] || {}).table || ''; { const t0 = r && ([...r.created, ...r.updated, ...r.dups][0] || {}).title; if (t0) LKTTL.push(t0); } /* 抖音的标题给同一条内容的小红书那行当标题用 */
      const it = { at: Date.now(), by, kind, person, acct, url, form, region, sph, st: st === '飞书里已经有了' && r && r.dups[0] && r.dups[0].sphAdded ? '视频号已补上' : st, table: tb, err }; out.push(it); (LL.list = LL.list || []).push(it); }
    if (hasEx) { const links = [ex.xhs, ex.dp, ex.wx].filter(Boolean); let r = null, err = ''; const ttl = (LKTTL[0] || '').replace(/\s+/g, ' ').trim();
      try { if (!register.text) throw new Error('登记功能没接上'); r = await register.text([person ? `人员：${person}` : '', ttl, ...links].filter(Boolean).join('\n'), { type: LK_NT[form] || '' }); } catch (e) { err = String(e.message || e).slice(0, 120); }
      const st = err ? '失败' : r && (r.created || []).length ? '已回填' : r && (r.updated || []).length ? '已更新' : r && (r.dups || []).length ? '飞书里已经有了' : '没写进去';
      const it = { at: Date.now(), by, kind, person, acct, url: links.join(' '), form, plats: ['xhs', 'dp', 'wx'].filter(k => ex[k]).map(k => ({ xhs: '小红书', dp: '大众点评', wx: '贴图号' }[k])).join('、'), st, table: '小红书矩阵号-数据', err }; out.push(it); LL.list.push(it); }
    LL.list = LL.list.slice(-3000); wj(LKF, LL); log(`[攻略平台] 回收链接 ${by} ${only} ${out.length} 条：${out.map(x => x.st).join('、')}`);
    return { ok: true, items: out };
  }
  async function lkAccts(person) { /* 这个人的抖音号：素人号名单优先，再加营销部表格里的 */ const S = new Set(); (rj(path.join(D, 'srlist.json'), { rows: [] }).rows || []).forEach(r => { if (r.person === person && r.plat === 'dy') S.add(r.acct); }); try { (await roster()).forEach(r => { if (r.name === person && r.plat === '抖音' && r.acct) S.add(r.acct); }); } catch (e) { } return [...S]; }
  const lkPage = () => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>交抖音链接</title><style>body{margin:0;background:#f4f6fa;font:15px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#1b2433}main{max-width:560px;margin:0 auto;padding:18px}h1{font-size:20px;margin:6px 0 2px}.s{color:#5b6b82;font-size:13px}.c{background:#fff;border-radius:12px;padding:14px;margin:12px 0;box-shadow:0 1px 3px #0001}label{display:block;font-weight:600;margin:10px 0 4px}input,select,textarea{width:100%;box-sizing:border-box;font:inherit;padding:9px 10px;border:1px solid #d9e0ea;border-radius:8px;background:#fff}input,select,textarea.one{height:42px}textarea.one{resize:none;overflow:auto;line-height:22px}button{width:100%;margin-top:12px;padding:12px;border:0;border-radius:10px;background:#fe2c55;color:#fff;font:inherit;font-weight:700}button:disabled{opacity:.5}table{width:100%;border-collapse:collapse;font-size:13px}td{padding:6px 4px;border-top:1px solid #eef2f7;vertical-align:top;word-break:break-all}.ok{color:#16a34a;font-weight:600}.no{color:#dc2626;font-weight:600}.du{color:#888;font-weight:600}#ms{margin-top:8px;font-size:14px}</style></head><body><main><h1 id="t">交抖音链接</h1><div class="s" id="st"></div>
<div class="c"><div id="pw"><label>发布人员（你的名字）</label><select id="ps"></select><input id="p" placeholder="填你的名字" style="display:none;margin-top:6px"></div><label>抖音账号</label><select id="a"></select><input id="a2" placeholder="账号昵称（可空，空着就按链接自动认）" style="display:none;margin-top:6px"><div id="sr1" style="display:none"><label>内容形式</label><select id="f"><option value="">请选</option><option>品宣视频</option><option>品宣图文</option><option>单图攻略</option><option>攻略美食图文</option><option>攻略逛吃图文</option><option>互动贴</option></select></div><label>抖音链接</label><textarea id="x" rows="4" placeholder="在抖音里点「分享 → 复制链接」，粘贴到这里；一行一条，一次最多 10 条"></textarea><div id="sr2" style="display:none"><div class="s" style="margin-top:8px">同一条内容也发了下面这些平台，就把链接贴上（可空）：</div><label>小红书链接</label><input id="xh"><label>大众点评链接</label><input id="dp"><label>贴图号链接</label><input id="wx"></div><label>视频号链接（可空）</label><input id="sp"><button id="go">交上去</button><div id="ms"></div></div>
<div class="c"><b>我交过的</b><div id="li" class="s">加载中…</div></div></main><script>
const B=location.pathname.replace(/[/]+$/,'');const $=i=>document.getElementById(i);const h=t=>String(t==null?'':t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));let D=null;
const cl=s=>/已回填|已更新/.test(s)?'ok':/已经有了/.test(s)?'du':'no';
async function load(){const q=D&&!D.person?('?name='+encodeURIComponent($('p').value.trim())):'';const r=await fetch(B+'/data'+q,{cache:'no-store'});D=await r.json();if(!D.ok){document.querySelector('main').innerHTML='<h1>链接失效</h1><p>找运营要一个新的链接。</p>';return;}
$('t').textContent='交链接 · '+D.kindName;if(D.kind==='sr'){$('sr1').style.display='block';$('sr2').style.display='block';}$('x').rows=1;$('x').classList.add('one');$('st').textContent='交上去的链接会自动登记进「'+D.table+'」。';if(D.person){$('pw').style.display='none';$('st').textContent=D.person+'，你好！'+$('st').textContent;}
if(!D.person&&!$('ps').dataset.ok){$('ps').dataset.ok=1;$('ps').innerHTML='<option value="">请选你的名字</option>'+(D.people||[]).map(n=>'<option>'+h(n)+'</option>').join('')+'<option value="__self">名单里没有我，自己填</option>';}const nm=D.person||$('p').value.trim(),AA=D.allAccts||[],mine=[...new Set([...(D.accts||[]),...AA.filter(x=>nm&&x.name===nm).map(x=>x.acct)])],rest=AA.filter((x,i)=>!mine.includes(x.acct)&&AA.findIndex(y=>y.acct===x.acct)===i);$('a').innerHTML='<option value="">不选（按链接自动认）</option>'+mine.map(a=>'<option>'+h(a)+'</option>').join('')+(rest.length?'<optgroup label="其他账号">'+rest.map(x=>'<option value="'+h(x.acct)+'">'+h(x.acct)+(x.name?'（'+h(x.name)+'）':'')+'</option>').join('')+'</optgroup>':'')+'<option value="__self">都不是，自己填</option>';$('a').onchange();
$('li').innerHTML=(D.mine||[]).length?'<table>'+D.mine.map(x=>'<tr><td>'+h(x.d)+'</td><td>'+h(x.acct||'')+'<br><a href="'+h(x.url)+'" target="_blank">'+h(String(x.url).replace(/^https?:[/][/]/,'').slice(0,34))+'</a></td><td class="'+cl(x.st)+'">'+h(x.st)+'</td></tr>').join('')+'</table>':'还没交过';}
$('a').onchange=()=>{$('a2').style.display=$('a').value==='__self'?'block':'none';};$('ps').onchange=()=>{const v=$('ps').value;$('p').style.display=v==='__self'?'block':'none';$('p').value=v==='__self'?'':v;if(v!=='__self')load();};
$('p').onchange=()=>load();
$('go').onclick=async()=>{const text=$('x').value.trim();const v=i=>$(i).value.trim();const sr=D.kind==='sr';if(!text&&!(sr&&(v('xh')||v('dp')||v('wx')))){$('ms').textContent='先粘贴链接';return;}if(sr&&!v('f')){$('ms').textContent='先选内容形式';return;}if(!D.person&&!$('p').value.trim()){$('ms').textContent='先填你的名字';return;}const b=$('go');b.disabled=true;$('ms').textContent='正在登记…一条大概要几秒';
try{const r=await fetch(B+'/sub',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({person:$('p').value.trim(),acct:$('a').value==='__self'?$('a2').value.trim():$('a').value,text,form:sr?v('f'):'',xhs:sr?v('xh'):'',dp:sr?v('dp'):'',wx:sr?v('wx'):'',sph:v('sp')})});const j=await r.json();if(!j.ok)throw new Error(j.error||'没交上');const ok=j.items.filter(x=>/已回填|已更新/.test(x.st)).length;$('ms').innerHTML='<span class="ok">登记好 '+ok+' 条</span>'+(j.items.length>ok?'，<span class="no">'+(j.items.length-ok)+' 条没登记上，看下面的结果</span>':'');$('x').value='';['xh','dp','wx','sp'].forEach(i=>{$(i).value='';});load();}catch(e){$('ms').innerHTML='<span class="no">'+h(e.message)+'</span>';}b.disabled=false;};
load();</script></body></html>`;
  const hallKey = () => { if (!META.hallKey) { META.hallKey = crypto.randomBytes(9).toString('base64url'); saveMeta(); } return META.hallKey; };
  const hallUrl = () => `${base}h/${hallKey()}`;
  setTimeout(() => { try { tasks().forEach(t => { let ch = false; t.floors.forEach(f => { if (t.status === 'draft' && f.img && !f.imgBy && !f.wantImg) { f.wantImg = true; f.img = ''; ch = true; } if (t.status !== 'done' && !f.done && /yes\s*大排档/i.test(f.text)) { f.text = f.text.replace(/(yes|YES|Yes)\s*(也是)?\s*大排档/g, 'YES也是大排档'); ch = true; } }); if (ch) saveTask(t); }); } catch (e) { } }, 5e3); // 之前自动配的图改成让领的人自己选
  const CMT_BAD = ['推荐', '种草', '必点', '必吃', '绝绝子', 'yyds', '安利', '强烈', '性价比', '广告', '探店', '宝藏', '天花板', '封神', '回购', '打卡', '上榜'];
  const SAMPLE = `【第50组】A（首评）：你看看人家，你啥时候带我去吃YES也是大排档的暖冬套餐啊@B ／ B回复A：周末给你安排上 ／ C回复A：也太幸福了吧，我也想吃这家YES也是大排档 ／ D回复A：已和闺蜜吃上了老香了哈哈哈（配图） ／ E回复D：想吃这家，看起来食欲绝了
【第51组】A（首评）：终于把朋友骗来吃YES也是大排档了哈哈 ／ B回复A：哇！这家还不错哎，人均怎么样啊 ／ C回复A：感觉这家会很好吃@D ／ D回复C：找个时间带你去吃~ ／ E回复A：你是懂吃的，这家我吃过挺多次了`;
  async function genTasks(j, who) {
    // 不一定要任务书（林总 2026-11-27）：选门店就用这家店的资料；不选就只提品牌，不提分店
    const st = stores().find(x => x.id === j.store && x.planted); const B0 = st ? briefs().find(x => x.store === st.id) : null; const yesLike = n => /YES|也是大排档/i.test(n || '');
    const B = B0 || (st ? { id: '', store: st.id, storeTitle: st.name, brand: st.name.replace(/[（(].*$/, ''), price: st.price || '', banned: (briefs()[0] || {}).banned || [], menu: yesLike(st.name) ? YES_MENU : null, dishes: { 招牌: String(st.dishes || '').split(/[、,，]/).filter(Boolean) } } : { id: '', store: '', storeTitle: 'YES也是大排档', brand: 'YES也是大排档', price: '85-100', banned: (briefs()[0] || {}).banned || [], menu: YES_MENU, dishes: {} });
    const urls = [].concat(j.urls || []).map(u => String(u).trim()).filter(Boolean).slice(0, 10); if (!urls.length) throw new Error('贴至少一条笔记链接');
    const G = Math.max(1, Math.min(8, +j.groups || 2)), F = Math.max(3, Math.min(7, +j.floors || 5)); const dy = j.platform === 'dy' || urls.every(u => /douyin/.test(u));
    const short = /YES|也是大排档/i.test(B.brand || B.storeTitle || '') ? 'YES也是大排档' : String(B.brand || B.storeTitle).replace(/[（(].*$/, ''); const out = []; // 林总 2026-11-27：评论里的关键词用全称「YES也是大排档」
    for (const url of urls) {
      const known = noteTextOf(url); const recent = tasks().slice(0, 12).flatMap(t => t.floors.filter(f => f.seat === 'A').map(f => f.text));
      const prompt = `我们在维护自己店「${st ? B.storeTitle : 'YES也是大排档（不指定哪家分店，评论里不要提分店和地址）'}」发出去的${dy ? '抖音' : '小红书'}笔记评论区。写 ${G} 组评论，每组 ${F} 楼：A 是首评，后面每一楼都回复前面的某一楼（写清回复谁），像几个朋友在评论区随口聊天，让刷到的人觉得这家店有人去、有人想去。
${known ? `笔记内容：${known.title} ${String(known.text || '').slice(0, 300)}\n` : ''}照我们现在的真实写法（这是同事写的，评论区效果好）：
${SAMPLE}
要求：
1. 每楼 4–25 个字，像手机上随手打的，口语，可以用「哈哈」「~」「@某楼」，标点随意，别写成通顺的作文。
2. 店名只写全称「${short}」（一个字都不能少，不能写成 yes大排档、也是大排档、大排档），这是要让人搜到的关键词；一组里出现 1–2 次；有的组首评可以不提店名，让后面的人问「这是哪家」再说。
3. 一组里最多 1 楼提到一道菜，菜名只能用菜单上的：${menuText(B) || Object.values(B.dishes || {}).flat().join('、')}；价格只能说菜单价或人均 ${B.price}，没把握就不说价格。
4. 每组有 1 楼要配图（img 写 "1"，dish 写配哪道菜），那一楼的话要和图对得上（如「已和闺蜜吃上了（配图）」）。
5. 每组换一个场景：约朋友、带对象、带爸妈、下班宵夜、生日、下雨天、加班后、看完球……${G} 组之间首评的说法不能像，也不能和这些已经用过的首评像：${recent.slice(0, 8).join(' ／ ') || '无'}
6. 不能出现：${[...CMT_BAD, ...(B.banned || [])].join('、')}；不写地址导航，不写长句夸菜，不写「不是广告」这类话；不能说上了什么榜。
只输出 JSON：{"groups":[{"scene":"场景","floors":[{"seat":"A","reply":"","text":"","img":"","dish":""},{"seat":"B","reply":"A","text":"","img":"","dish":""}]}]}`;
      const r = await llm(prompt); const J0 = parseJ(r.text);
      for (const g of (J0.groups || []).slice(0, G)) {
        const sc = B.store ? sucaiFor(B.store) : (stores().filter(x => x.planted && yesLike(x.name)).flatMap(x => sucaiFor(x.id))); const floors = (g.floors || []).slice(0, F).map((f, i) => {
          const seat = String.fromCharCode(65 + i); let text = String(f.text || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (short === 'YES也是大排档') text = text.replace(/(?<!也是)(yes|YES|Yes)\s*(也是)?\s*大排档/g, 'YES也是大排档'); let img = '';
          // 配图不替他们选（林总 2026-11-27）：只标「这楼要配图、建议配哪道菜」，领的人自己在素材库里挑
          return { seat, reply: i ? String(f.reply || 'A').slice(0, 1).toUpperCase() : '', text, img, wantImg: !!f.img, dish: String(f.dish || '').slice(0, 20), bad: CMT_BAD.filter(w => text.includes(w)) };
        }).filter(f => f.text);
        if (floors.length < 2) continue;
        const noKw = !floors.some(f => f.text.includes(short));
        META.taskNo = (META.taskNo || 0) + 1; saveMeta();
        const t = { id: 't' + Date.now().toString(36) + out.length, no: META.taskNo, url, brief: B.id, store: B.store, storeName: st ? st.name : '不指定分店', platform: dy ? 'dy' : 'xhs', scene: String(g.scene || '').slice(0, 12), noKw, kw: short, due: /^\d{4}-\d{2}-\d{2}$/.test(j.due || '') ? j.due : bjDay(), floors, status: 'draft', by: who, at: Date.now(), model: r.model };
        saveTask(t); out.push(t);
      }
    }
    log(`[攻略平台] 评论任务 ${out.length} 组（草稿）`); return out;
  }
  // 大厅给评论的人看的：只给开放中的组，不给截图和别人的账号细节
  function hallView(name) {
    const today = bjDay(); const L = tasks().filter(t => t.status === 'open');
    return L.map(t => ({ id: t.id, no: t.no, url: t.url, platform: t.platform, store: t.storeName, scene: t.scene, due: t.due, late: t.due < today,
      floors: t.floors.map(f => ({ seat: f.seat, reply: f.reply, text: f.text, img: f.img, wantImg: !!f.wantImg, dish: f.dish || '', taken: f.claim ? (f.claim.name === name ? 'me' : 'other') : '', by: f.claim && f.claim.name !== name ? f.claim.acct || '已领' : '', done: !!f.done, rejected: !!(f.done && f.done.ok === false) })) }));
  }
  function hallAct(j) {
    const t = getTask(j.id); if (!t || t.status !== 'open') throw new Error('这组已经关了'); const f = t.floors.find(x => x.seat === j.seat); if (!f) throw new Error('没有这一楼');
    const name = String(j.name || '').trim().slice(0, 20), acct = String(j.acct || '').trim().slice(0, 30); if (!name) throw new Error('先填你的名字');
    if (j.act === 'claim') { if (f.claim && f.claim.name !== name) throw new Error('这一楼已经被领了'); if (t.floors.some(x => x !== f && x.claim && x.claim.name === name)) throw new Error('同一组里一个人只能领一楼（不能自己回自己）'); f.claim = { name, acct, at: Date.now() }; }
    else if (j.act === 'drop') { if (!f.claim || f.claim.name !== name || f.done) throw new Error('放不了'); delete f.claim; }
    else if (j.act === 'img') { if (!f.claim || f.claim.name !== name) throw new Error('先领这一楼'); const im = String(j.img || ''); if (im && !(/^(sc|s[0-9a-z]+)\/\d+\.jpg$/.test(im) && fs.existsSync(path.join(PD, im)))) throw new Error('图不对'); f.img = im; f.imgBy = name; }
    else if (j.act === 'text') { if (!f.claim || f.claim.name !== name || (f.done && f.done.ok !== false)) throw new Error('改不了'); const tx = String(j.text || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (!tx) throw new Error('不能空'); const kw = t.kw || 'YES也是大排档'; if (f.text.includes(kw) && !tx.includes(kw)) throw new Error(`这句里的「${kw}」要保留全称，不能删也不能改成简称`); if (!f.orig) f.orig = f.text; f.text = tx; f.bad = CMT_BAD.filter(w => tx.includes(w)); }
    else if (j.act === 'done') { if (!f.claim || f.claim.name !== name) throw new Error('先领这一楼'); if (f.wantImg && !f.img) throw new Error('这一楼要配图，先在素材库里选一张'); const dir = path.join(SHD, t.id); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, f.seat + '.jpg'), jpg(j.shot)); f.done = { at: Date.now(), ok: null }; if (t.floors.every(x => x.done)) t.status = 'done'; }
    else throw new Error('不认识的操作');
    saveTask(t); return { ok: true };
  }
  const imgUse = () => { const m = new Map(); tasks().forEach(t => t.floors.forEach(f => { if (f.img) m.set(f.img, (m.get(f.img) || 0) + 1); })); return m; };
  function hallLib() { const out = []; for (const st of stores().filter(x => x.planted)) { const L = [...photosOf(st.id).map(f => ({ f: `${st.id}/${f}`, dish: '' })), ...sucaiFor(st.id).slice(0, 60).map(f => { const x = (SC.items || []).find(y => `sc/${y.n}.jpg` === f) || {}; return { f, dish: x.dish || '' }; })]; if (L.length) out.push({ id: st.id, store: st.name, photos: L }); } const U = imgUse(); out.forEach(g => g.photos.forEach(p => { p.used = U.get(p.f) || 0; })); return out; }
  // ---------- 路由 ----------
  async function handle(req, res, p, u) {
    res._gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    if (p === '/login' && req.method === 'POST') {
      const ip = ipOf(req); const fl = fails.get(ip) || { n: 0, at: 0 }; if (fl.n >= 5 && Date.now() - fl.at < 15 * 60e3) return send(res, 429, loginPage('输错太多次，15 分钟后再试'), 'text/html; charset=utf-8');
      const f = Object.fromEntries(new URLSearchParams(await body(req, 4096))); const x = U.users.find(z => z.login === String(f.u || '').trim() && !z.off && z.hash);
      if (!x || hashPw(f.p || '', x.salt) !== x.hash) { fails.set(ip, { n: fl.n + 1, at: Date.now() }); return send(res, 200, loginPage('账号或密码不对'), 'text/html; charset=utf-8'); }
      fails.delete(ip); x.last = Date.now(); saveU(); return send(res, 303, '', 'text/plain', { location: '/cockpit/gl/', 'set-cookie': sess(x.id) });
    }
    if (p === '/logout') return send(res, 303, '', 'text/plain', { location: '/cockpit/gl/', 'set-cookie': 'xgl=; Path=/cockpit/gl/; Max-Age=0; HttpOnly; Secure; SameSite=Lax' });
    if (p === '/setpass') {
      if (req.method === 'GET') { const t = u.searchParams.get('t') || ''; const uid = verify(t, 'P'); const x = uid && U.users.find(z => z.id === uid); if (!x || usedTok.has(t)) return send(res, 200, shell('链接失效', '<form><h1>链接已失效</h1><p>请让老板在攻略平台「账号」页重新生成。</p></form>'), 'text/html; charset=utf-8'); return send(res, 200, setPage(t, x.name), 'text/html; charset=utf-8'); }
      const f = Object.fromEntries(new URLSearchParams(await body(req, 4096))); const uid = verify(f.t, 'P'); const x = uid && U.users.find(z => z.id === uid);
      if (!x || usedTok.has(f.t)) return send(res, 200, shell('链接失效', '<form><h1>链接已失效</h1></form>'), 'text/html; charset=utf-8');
      const login = String(f.u || '').trim(); if (!/^[A-Za-z0-9_]{3,20}$/.test(login)) return send(res, 200, setPage(f.t, x.name, '账号只能用 3–20 位字母、数字'), 'text/html; charset=utf-8');
      if (String(f.p || '').length < 8) return send(res, 200, setPage(f.t, x.name, '密码至少 8 位'), 'text/html; charset=utf-8');
      if (U.users.some(z => z.login === login && z.id !== x.id)) return send(res, 200, setPage(f.t, x.name, '这个账号名已被占用'), 'text/html; charset=utf-8');
      x.login = login; x.salt = crypto.randomBytes(16).toString('hex'); x.hash = hashPw(f.p, x.salt); x.setAt = Date.now(); usedTok.add(f.t); saveU(); log(`[攻略平台] ${x.name} 设置了账号`);
      return send(res, 303, '', 'text/plain', { location: '/cockpit/gl/', 'set-cookie': sess(x.id) });
    }
    // 商家/店长审稿链接（不用登录，只能看这一批、点没问题/要改）
    let m = p.match(/^\/r\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(\/.*)?$/);
    if (m) {
      const bid = verify(m[1], 'R'); const b = bid && getBatch(bid); if (!b) return send(res, 403, shell('链接失效', '<form><h1>审稿链接已失效</h1></form>'), 'text/html; charset=utf-8');
      const sub = m[2] || '/';
      if (sub === '/') { const h = page(); return h ? send(res, 200, h, 'text/html; charset=utf-8') : send(res, 503, '页面更新中'); }
      if (sub === '/data') { const sid = (briefs().find(x => x.id === b.brief) || {}).store; return J(res, { ok: true, share: true, batch: b, layouts: allLayouts(), photos: photosOf(sid).map(f => `${sid}/${f}`).concat(assetsFor(sid), sucaiFor(sid)) }); }
      const pm = sub.match(/^\/photo\/([A-Za-z0-9_-]+)\/(\d+\.jpg)$/); if (pm) { const f = path.join(PD, pm[1], pm[2]); if (!fs.existsSync(f)) return send(res, 404, ''); const buf = fs.readFileSync(f); res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': buf.length, 'cache-control': 'private, max-age=86400' }); return res.end(buf); }
      { const um = sub.match(/^\/up\/(\d+\.jpg)$/); if (um) return serveJpg(res, upFile(bid, um[1]), u.searchParams.get('w')); }
      if (sub === '/mark' && req.method === 'POST') { const j = JSON.parse(await body(req, 90000) || '{}'); return J(res, { ok: true, note: mark(bid, j.no, j.status === 'ok' ? 'shop_ok' : j.status === 'fix' ? 'shop_fix' : '', j.note ? '【商家】' + j.note : '', '商家', { page: j.page, pages: j.pages }) }); }
      return send(res, 404, '{}');
    }
    // 需求箱待处理清单（给定时任务读的，凭密钥链接；只有没处理的需求，纯文字）
    m = p.match(/^\/q\/([A-Za-z0-9_-]{12,})$/);
    if (m) { if (m[1] !== META.askKey) return send(res, 403, 'no'); const A = rj(AF, { items: [] }); const pend = A.items.filter(x => x.status === 'todo');
      const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      return send(res, 200, `<!doctype html><meta charset="utf-8"><title>需求箱</title><h1>待处理 ${pend.length} 条</h1>` + pend.map(x => `<article><h2>编号 ${x.id}</h2><p>提的人：${esc(x.by)}（${esc(ROLE[x.role] || x.role)}）｜页面：${esc(x.page || '-')}｜时间：${new Date(x.at + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')}</p><blockquote>${esc(x.text)}</blockquote></article>`).join('') + (pend.length ? '' : '<p>NONE 没有待处理的需求</p>'), 'text/html; charset=utf-8'); }
    // 回收链接分享页（不用登录，凭签名链接；12-14 林总：发给素人自己填发好的抖音链接）
    m = p.match(/^\/l\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(\/.*)?$/);
    if (m) {
      const w = verify(m[1], 'L'); const [lk, lp, lv] = String(w || '').split('~');
      if (!w || String(lv) !== String(META.lkv || 1)) return send(res, 403, shell('链接失效', '<form><h1>链接已失效</h1><p>找运营要一个新的链接。</p></form>'), 'text/html; charset=utf-8');
      const kind = lk === 'jz' ? 'jz' : 'sr', sub = m[2] || '/';
      if (sub === '/') return send(res, 200, lkPage(), 'text/html; charset=utf-8');
      if (sub === '/data') { const nm = lp || String(u.searchParams.get('name') || '').trim().slice(0, 30); const mine = nm ? (rj(LKF, { list: [] }).list || []).filter(x => x.kind === kind && x.person === nm).slice(-40).reverse().map(x => ({ d: bjDay(x.at).slice(5), acct: x.acct, url: x.url, st: x.st })) : [];
        let ro = []; try { ro = await roster(); } catch (e) { } const tb = kind === 'jz' ? '抖音矩阵号-数据' : '抖音素人号-数据'; /* 分享填写页也有发布人员、抖音账号下拉（林总 12-14，和电脑端一样从飞书对应表里读） */
        const allAccts = (RO.pub || []).filter(o => o.blk === kind && o.acct).sort((a, c) => c.last - a.last).map(o => ({ acct: o.acct, name: o.name || '' })), people = Object.entries((RO.ppl || {})[kind === 'jz' ? '抖音-矩阵号-数据' : '抖音-素人号-数据'] || {}).sort((a, c) => c[1] - a[1]).map(x => x[0]);
        return J(res, { ok: true, kind, kindName: kind === 'jz' ? '抖音矩阵号' : '抖音素人号', table: tb, person: lp || '', accts: nm ? await lkAccts(nm) : [], allAccts: lp ? allAccts.filter(x => x.name === lp) : allAccts, people: lp ? [] : people, mine }); }
      if (sub === '/sub' && req.method === 'POST') { let q = {}; try { q = JSON.parse(await body(req, 1e5) || '{}'); } catch (e) { }
        const nm = lp || String(q.person || '').replace(/[\r\n]/g, ' ').trim().slice(0, 30); if (!nm) return J(res, { ok: false, error: '先填你的名字' });
        const day = bjDay(), cnt = (rj(LKF, { list: [] }).list || []).filter(x => x.by === '分享链接' && x.person === nm && bjDay(x.at) === day).length; if (cnt >= 40) return J(res, { ok: false, error: '今天交得太多了，明天再交，或找运营' }); /* 一个人一天最多 40 条，防误刷 */
        return J(res, await regLinks(kind, nm, q.acct, q.text, '分享链接', { form: q.form, sph: q.sph, xhs: q.xhs, dp: q.dp, wx: q.wx, region: q.region })); }
      return send(res, 404, '{}');
    }
    // 评论任务大厅（不用登录，凭大厅链接）
    m = p.match(/^\/h\/([A-Za-z0-9_-]{8,})(\/.*)?$/);
    if (m) {
      if (m[1] !== META.hallKey) return send(res, 403, shell('链接失效', '<form><h1>大厅链接已更换</h1><p>找运营要新链接。</p></form>'), 'text/html; charset=utf-8');
      const sub = m[2] || '/';
      if (sub === '/') { const h0 = page(); return h0 ? send(res, 200, h0, 'text/html; charset=utf-8') : send(res, 503, '页面更新中'); }
      if (sub === '/data') { const name = String(u.searchParams.get('name') || '').slice(0, 20); const mine = tasks().filter(t => t.floors.some(f => f.claim && f.claim.name === name)).slice(0, 40).map(t => ({ id: t.id, no: t.no, url: t.url, status: t.status, due: t.due, floors: t.floors.filter(f => f.claim && f.claim.name === name).map(f => ({ seat: f.seat, text: f.text, img: f.img, wantImg: !!f.wantImg, dish: f.dish || '', store: t.store, done: f.done ? { at: f.done.at, ok: f.done.ok } : null })) }));
        const mon = bjDay().slice(0, 7); const doneN = tasks().reduce((a, t) => a + t.floors.filter(f => f.claim && f.claim.name === name && f.done && f.done.ok !== false && bjDay(f.done.at).slice(0, 7) === mon).length, 0);
        return J(res, { ok: true, today: bjDay(), open: hallView(name), mine, doneN }); }
      if (sub === '/lib') return J(res, { ok: true, lib: hallLib() });
      if (sub === '/act' && req.method === 'POST') { try { return J(res, hallAct(JSON.parse(await body(req, 8e6) || '{}'))); } catch (e) { return J(res, { ok: false, error: e.message }); } }
      const pm2 = sub.match(/^\/photo\/([A-Za-z0-9_-]+)\/(\d+\.jpg)$/); if (pm2) return serveJpg(res, path.join(PD, pm2[1], pm2[2]));
      return send(res, 404, '{}');
    }
    // 派发卡片（不用登录，只能看这一篇：存图、复制文案、发完贴链接）
    m = p.match(/^\/c\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(\/.*)?$/);
    if (m) {
      const w = verify(m[1], 'C'); const [cbid, cno, cat] = String(w || '').split('~'); const cb = w && getBatch(cbid); const cn0 = cb && cb.notes.find(x => x.no === +cno); const cn = cn0 && cn0.assign && (!cat || String(cn0.assign.at) === cat) ? cn0 : null; // 撤回派发或改派给别人后，旧链接打不开
      if (cn0 && !cn) return send(res, 403, shell('已撤回', '<form><h1>这篇稿已经撤回</h1><p>发稿的同事撤回或改派了这篇，不用再发。有疑问找发稿的同事。</p></form>'), 'text/html; charset=utf-8');
      if (!cn) return send(res, 403, shell('链接失效', '<form><h1>卡片链接已失效</h1><p>找发稿的同事重新发一个。</p></form>'), 'text/html; charset=utf-8');
      const sub = m[2] || '/';
      if (sub === '/') { const h = page(); return h ? send(res, 200, h, 'text/html; charset=utf-8') : send(res, 503, '页面更新中'); }
      if (sub === '/data') return J(res, { ok: true, briefName: cb.briefName, note: { no: cn.no, title: cn.title, body: cn.body, tags: cn.tags, coopCode: cn.coopCode || '', assign: cn.assign || null, pub: cn.pub || null, pubs: cn.pubs || (cn.pub ? { [cn.pub.plat || 'xhs']: cn.pub } : {}) }, plats: PLATS.map(x => ({ k: x.k, n: x.n })), today: bjDay(), pages: cn.cardPages ? Array.from({ length: cn.cardPages }, (_, i) => `img/${i + 1}.jpg`) : cb.kind === 'manual' ? (cn.images || []).map(f => 'up/' + f) : [] });
      if (sub === '/all.zip') { /* 电脑上一键下载全部原图（林总 12-04）：服务器存的原图打成一个压缩包 */
        const fl = cn.cardPages ? Array.from({ length: cn.cardPages }, (_, i) => cardFile(cbid, cno, (i + 1) + '.jpg')) : cb.kind === 'manual' || cb.kind === 'oc' ? (cn.images || []).map(f => upFile(cbid, f)) : [];
        const files = fl.filter(f => f && fs.existsSync(f)).map((f, i) => ({ name: `${String(i + 1).padStart(2, '0')}.jpg`, data: fs.readFileSync(f) })); if (!files.length) return send(res, 404, '没有图片');
        const buf = require('./xlsxwrite').zip(files); const nm = String(cn.title || '图片').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 30) || '图片';
        res.writeHead(200, { 'content-type': 'application/zip', 'content-length': buf.length, 'content-disposition': `attachment; filename="images.zip"; filename*=UTF-8''${encodeURIComponent(nm + '.zip')}`, 'cache-control': 'private, no-store' }); return res.end(buf); }
      let dl = sub.match(/^\/dl\/(\d+)\.jpg$/); if (dl) { /* 安卓一键存图（林总 12-05）：服务器直接按「下载」发每一张，国产手机浏览器不认网页里拼出来的图片下载 */
        const k = +dl[1], f = cn.cardPages ? (k >= 1 && k <= cn.cardPages ? cardFile(cbid, cno, k + '.jpg') : null) : cb.kind === 'manual' || cb.kind === 'oc' ? ((cn.images || [])[k - 1] ? upFile(cbid, cn.images[k - 1]) : null) : null;
        if (!f || !fs.existsSync(f)) return send(res, 404, '没有这张图'); const buf = fs.readFileSync(f); const nm = (String(cn.title || '图片').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 12) || '图片') + '-' + String(k).padStart(2, '0') + '.jpg';
        res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': buf.length, 'content-disposition': `attachment; filename="${String(k).padStart(2, '0')}.jpg"; filename*=UTF-8''${encodeURIComponent(nm)}`, 'cache-control': 'private, no-store' }); return res.end(buf); }
      let im = sub.match(/^\/img\/(\d+\.jpg)$/); if (im) return serveJpg(res, cardFile(cbid, cno, im[1]));
      im = sub.match(/^\/up\/(\d+\.jpg)$/); if (im) return serveJpg(res, upFile(cbid, im[1]));
      if (sub === '/pubs' && req.method === 'POST') { const j = JSON.parse(await body(req, 12000) || '{}'); const who = (cn.assign || {}).person || (cn.assign || {}).acct || '发布人'; const ok = [], bad = [];
        const code = String(j.code || '').replace(/\D/g, ''); let codeSet = false; if (j.code !== undefined && String(j.code).trim()) { if (!/^\d{16,20}$/.test(code)) return J(res, { ok: false, error: '合作码是 16–20 位数字，再核对一下' }); if (code !== (cn.coopCode || '')) { const b0 = getBatch(cbid); const n0 = b0.notes.find(x => x.no === +cno); n0.coopCode = code; wj(path.join(BD, cbid + '.json'), b0); codeSet = true; } } /* 小红书合作码（12-05 慧琦） */
        for (const [k, v] of Object.entries(j.urls || {}).slice(0, 8)) { if (!String(v || '').trim()) continue; try { ok.push(pub(cbid, cno, v, who, { noReg: true })); } catch (e) { bad.push({ k, error: e.message }); } }
        let late = []; if ((ok.length || codeSet) && register) { try { late = await regOnce(cbid, cno); } catch (e) { log('[攻略平台] 发布链接写飞书失败：' + e.message); } }
        if (!ok.length && codeSet && !bad.length) return J(res, { ok: true, pubs: [], bad, late, code: true });
        if (ok.length && bossDm) bossDm(`✅ ${who} 发好了《${cn.title}》：\n` + ok.map(r => `${(PLATS.find(x => x.k === r.plat) || {}).n || ''}：${r.url}`).join('\n')).catch(() => { });
        return J(res, { ok: !bad.length && ok.length > 0, pubs: ok, bad, late }); }
      if (sub === '/pub' && req.method === 'POST') { const j = JSON.parse(await body(req, 4000) || '{}'); try { const r = pub(cbid, cno, j.url, (cn.assign || {}).person || (cn.assign || {}).acct || '发布人'); if (bossDm) bossDm(`✅ ${(cn.assign || {}).person || (cn.assign || {}).acct || ''} 把《${cn.title}》发到了${(PLATS.find(x => x.k === r.plat) || {}).n || ''}：${r.url}`).catch(() => { }); return J(res, { ok: true, pub: r }); } catch (e) { return J(res, { ok: false, error: e.message }); } }
      return send(res, 404, '{}');
    }
    const me = userOf(req);
    if (!me) { if (p.startsWith('/api/') || p.startsWith('/img/')) return send(res, 401, '{"ok":false,"error":"请先登录"}'); return send(res, 200, loginPage(''), 'text/html; charset=utf-8'); }
    if (p === '/' || p === '/index.html') { const h = page(); return h ? send(res, 200, h, 'text/html; charset=utf-8') : send(res, 503, '页面更新中'); }
    m = p.match(/^\/img\/([0-9a-f]{24}|dy[0-9A-Za-z]{2,30})\/(\d+\.(?:jpg|png|webp))$/);
    if (m) { let f = glib.imgPath(m[1], m[2]); if (!f) return send(res, 404, ''); const tw = +u.searchParams.get('w'); if (tw >= 120 && tw <= 800) f = await thumbOf(f, m[1] + '-' + m[2], Math.round(tw / 60) * 60); const buf = fs.readFileSync(f); res.writeHead(200, { 'content-type': /png$/.test(f) ? 'image/png' : /webp$/.test(f) ? 'image/webp' : 'image/jpeg', 'content-length': buf.length, 'cache-control': IMGCC }); return res.end(buf); }
    const isBoss = me.role === 'boss', canWork = me.role === 'boss' || me.role === 'ops';
    if (p.startsWith('/api/bp/') && bplib) { if (!canWork) return send(res, 403, '{"ok":false,"error":"爆品库只给老板和运营看"}'); if (p === '/api/bp/hide' && !isBoss) return send(res, 403, '{"ok":false,"error":"删除只有老板能点"}'); if (p === '/api/bp/add') u.searchParams.set('who', me.name || ''); return await bplib.api(p.slice(8), req, res, u, send, glib); } /* 爆品库（林总 12-03：放进攻略平台；老板和运营能看） */
    if (me.role === 'writer' && !/^\/(api\/(me|mine|submit|briefs|asks)|up\/)/.test(p)) return send(res, 403, '{"ok":false,"error":"写手账号只能投稿"}');
    m = p.match(/^\/up\/(g[0-9a-z]+)\/(\d+\.jpg)$/); if (m) { if (me.role === 'writer' && (getBatch(m[1]) || {}).byId !== me.id) return send(res, 403, ''); return serveJpg(res, upFile(m[1], m[2]), u.searchParams.get('w')); }
    try {
      // 需求箱（林总 2026-11-27：员工对软件有什么需求直接提，不用都经过我）：谁都能提；自己看自己的，老板看全部；处理完写回复
      // 11-30 林总：爆款库选的模板要「一模一样」做成我们自己的固定版式 → 点「做成新版式」排进需求箱，照原帖做好后加进 LAYOUTS（data/gl/layreq.json 记状态）
      if (p === '/api/layreq' && req.method === 'GET') return J(res, { ok: true, items: rj(path.join(D, 'layreq.json'), {}) });
      if (p === '/api/layreq' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 4000)); const id = String(j.id || ''); const bk = builtFor(id);
        if (j.del) { const f = path.join(D, 'layreq.json'), R = rj(f, {}); delete R[id]; wj(f, R); if (bk) { META.layHide = [...new Set([...(META.layHide || []), bk])]; saveMeta(); } log(`[攻略平台] ${me.name} 把照爆款 ${id} 的版式移出版式列表`); return J(res, { ok: true }); }
        if (bk && (META.layHide || []).includes(bk)) { META.layHide = META.layHide.filter(k => k !== bk); saveMeta(); return J(res, { ok: true, item: { id, status: 'done', key: bk } }); } // 移出过的专属版式，再点加入就放回来
        return J(res, { ok: true, item: layReq(id, me) }); }
      if (p === '/api/asks') { const A = rj(AF, { items: [] });
        if (req.method === 'POST') { const j = JSON.parse(await body(req, 6000)); const text = String(j.text || '').trim().slice(0, 1000); if (text.length < 4) throw new Error('写具体一点：哪个页面、想怎么改');
          if (j.id && isBoss) { const it = A.items.find(x => x.id === j.id); if (!it) throw new Error('没有这条'); it.status = ['todo', 'doing', 'done', 'no'].includes(j.status) ? j.status : it.status; it.reply = text; it.replyAt = Date.now(); wj(AF, A); return J(res, { ok: true }); }
          const it = { id: 'a' + Date.now().toString(36), text, page: String(j.page || '').slice(0, 30), by: me.name, byId: me.id, role: me.role, at: Date.now(), status: 'todo' }; A.items.push(it); wj(AF, A);
          if (bossDm && !isBoss) bossDm(`📮 攻略平台需求箱：${me.name}（${ROLE[me.role] || me.role}）提了一条\n「${text.slice(0, 200)}」\n${it.page ? '页面：' + it.page + '\n' : ''}已记下，处理完会在平台上回复他。`).catch(() => { });
          return J(res, { ok: true, id: it.id }); }
        return J(res, { ok: true, boss: isBoss, feed: isBoss ? `${base}q/${askKey()}` : undefined, items: A.items.filter(x => isBoss || x.byId === me.id).slice(-80).reverse() }); }
      if (p === '/api/me') return J(res, { ok: true, me: { name: me.name, role: me.role, roleName: ROLE[me.role] }, layouts: allLayouts() });
      if (p === '/api/progress') { if (req.method === 'POST') { const j = JSON.parse(await body(req, 2000)); const wb = /Store$/.test(j.op || '') || /^w:/.test(j.key || ''); /* 写手稿看板的目标和门店：老板、运营都能改（林总 12-03） */
          if (wb ? !canWork : !isBoss) throw new Error(wb ? '没有权限' : '只有老板能改目标'); if (/Store$/.test(j.op || '')) wStoreOp(j); else setTarget(j.month, j.key, j.target); return J(res, Object.assign({ ok: true, boss: isBoss }, progress(j.month, wb ? 'writer' : ''))); } return J(res, Object.assign({ ok: true, boss: isBoss }, progress(u.searchParams.get('month'), u.searchParams.get('src')))); }
      if (p === '/api/dash') { const B = batches(); const st = glib.status(); return J(res, { ok: true, lib: { total: st.total, night: st.night, day: st.day, pause: st.pause, window: st.window, authors: st.authors, seed: st.seed }, stores: stores().length, briefs: briefs().length, batches: B.length, notes: B.reduce((s, b) => s + b.notes.length, 0), late: pubs().filter(x => x.late).length, due: pubs().filter(x => x.due).length, todo: B.reduce((s, b) => s + b.notes.filter(n => n.status === 'todo').length, 0), recent: B.slice(0, 5).map(b => ({ id: b.id, briefName: b.briefName, layoutName: b.layoutName, at: b.at, n: b.notes.length, status: b.status })) }); }
      if (p === '/api/submit' && req.method === 'POST') { const j = JSON.parse(await body(req, 30e6)); const b = submit(j, me); return J(res, { ok: true, id: b.id }); }
      if (p === '/api/mine') { const del = fs.readdirSync(TDEL).filter(x => x.endsWith('.json')).map(x => rj(path.join(TDEL, x), null)).filter(b => b && b.kind === 'manual' && b.byId === me.id && Date.now() - (b.delAt || 0) < 30 * 864e5); return J(res, { ok: true, mine: batches().filter(b => b.kind === 'manual' && b.byId === me.id).map(b => ({ id: b.id, at: b.at, brief: b.brief, briefName: b.briefName, note: b.notes[0] })).concat(del.map(b => ({ id: b.id, at: b.at, brief: b.brief, briefName: b.briefName, note: b.notes[0], del: { by: b.delBy, at: b.delAt, why: b.delWhy || '' } }))).sort((a, c) => c.at - a.at) }); }
      if (p === '/api/oc' && req.method === 'GET' && canWork) { const tpls = await ocTpls(); return J(res, { ok: true, tpls, briefs: briefs().map(b => ({ id: b.id, name: b.name, shop: ocShop(b) })), posts: rj(OCP, []).slice(0, 60) }); }
      m = p.match(/^\/api\/ocimg\/([a-z0-9]+)$/i); if (m && canWork) { try { const f = await ocImg(m[1]); res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=2592000' }); return fs.createReadStream(f).pipe(res); } catch (e) { return send(res, 404, 'no'); } }
      if (p === '/api/oc/gen' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 4000) || '{}'); try { return J(res, Object.assign({ ok: true }, await ocGen(String(j.tpl || ''), String(j.brief || ''), me, j.prev || null))); } catch (e) { return J(res, { ok: false, error: e.message.slice(0, 200) }); } }
      if (p === '/api/oc/review' && req.method === 'POST' && canWork) { // 爆款改写的一篇 → 放进 AI 审稿（一篇一个批次，图是前端画好传上来的），之后审稿、派发都跟 AI 稿一样
        const j = JSON.parse(await body(req, 2e7) || '{}'); const L = rj(OCP, []); const x = L.find(y => y.id === j.id); if (!x) return J(res, { ok: false, error: '没有这篇' }); if (!Array.isArray(j.images) || !j.images.length) return J(res, { ok: false, error: '图没传上来' });
        const B = briefs().find(y => y.id === x.brief); const id = 'g' + Date.now().toString(36); const images = saveUp(id, j.images.slice(0, 3));
        const n = { no: 1, title: x.title, body: x.body, tags: x.tags || [], images, status: 'todo', notes: [{ t: `爆款改写：照《${x.tplName}》写的`, who: me.name, at: Date.now() }], dir: '爆款改写', ending: '', oc: x.id };
        const b = { id, kind: 'oc', brief: B ? B.id : '', briefName: B ? B.name : x.shop, layout: 'manual', layoutName: '爆款改写 · ' + x.tplName, by: me.name, byId: me.id, at: Date.now(), firstAt: Date.now(), n: 1, status: 'done', notes: [n], err: '' };
        n.check = checkOf(n, B, b); wj(path.join(BD, id + '.json'), b); x.review = id; wj(OCP, L); log(`[爆款改写] ${me.name} 把《${x.title}》放进审稿 ${id}`); return J(res, { ok: true, batch: id }); }
      if (p === '/api/oc/edit' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 20000) || '{}'); const L = rj(OCP, []); const x = L.find(y => y.id === j.id); if (!x) return J(res, { ok: false, error: '没有这篇' }); if (Array.isArray(j.lines)) x.lines = j.lines.map(l => [/^[ymt]$/.test(l[0]) ? l[0] : 'y', String(l[1] || '').slice(0, 120)]).filter(l => l[1]).slice(0, 40); ['title', 'body'].forEach(k => { if (typeof j[k] === 'string') x[k] = j[k].slice(0, k === 'title' ? 30 : 600); }); if (Array.isArray(j.tags)) x.tags = j.tags.slice(0, 8); wj(OCP, L); return J(res, { ok: true }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/seq$/); if (m && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 2000) || '{}'); const b = getBatch(m[1]); if (!b || b.kind !== 'manual') return J(res, { ok: false, error: '只能给写手稿填序号' }); const n = b.notes[0]; n.seq = String(j.seq ?? '').replace(/^[#＃No.\s]+/i, '').trim().slice(0, 20); wj(path.join(BD, b.id + '.json'), b); return J(res, { ok: true, seq: n.seq }); } // 林总 12-02：运营在写手稿上补填/改序号
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/rereg$/); if (m && req.method === 'POST' && isBoss) { /* 12-07 林总：以前登漏的格子（类型/城市/门店/合作码/后交的小红书）补进飞书原来那一行；只更新，找不到那一行就不写，不会多出新行 */
        const j = JSON.parse(await body(req, 1000) || '{}'); const b = getBatch(m[1]); const n = b && b.notes.find(x => x.no === +j.no); if (!n) throw new Error('没有这一篇');
        const ks = ['xhs', 'dp', 'ctrip', 'wx'].filter(x => (n.pubs || {})[x]); if (!ks.length) throw new Error('这篇还没有回填链接');
        if (NTYPES.includes(j.type)) n.ptype = j.type; n.reg = Object.assign(n.reg || {}, { rowKs: ks, code: n.coopCode || '' }); wj(path.join(BD, b.id + '.json'), b);
        const r = await regPub(b, n, 'xhs', { onlyUpd: 1 }); log(`[攻略平台] 补登飞书《${n.title}》：更新 ${(r.updated || []).length} 行`); return J(res, { ok: true, updated: (r.updated || []).length, type: n.ptype }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/wstore$/); if (m && req.method === 'POST' && canWork) { /* 写手稿手动归到哪家店（写手看板用，林总 12-03）；key 空 = 回到自动认 */
        const b = getBatch(m[1]); if (!b || b.kind !== 'manual') throw new Error('没有这篇写手稿'); const j = JSON.parse(await body(req, 1000)); const k = String(j.key || ''); if (k && !wRows().some(r => r.key === k)) throw new Error('没有这家店');
        if (k) b.wstore = k; else delete b.wstore; wj(path.join(BD, b.id + '.json'), b); return J(res, { ok: true, wkey: wKeyOf(b) }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/del$/); if (m && req.method === 'POST' && canWork) { // 林总 12-02：删掉写手传错的稿（挪进 batches-del，可找回），写手那边显示「已被删除，请重新上传」
        const j = JSON.parse(await body(req, 4000) || '{}'); const b = getBatch(m[1]); if (!b || b.kind !== 'manual') return J(res, { ok: false, error: '只能删写手稿' });
        const n = b.notes[0] || {}; if (n.pub || (n.pubs && Object.keys(n.pubs).length)) return J(res, { ok: false, error: '这篇已经发布了，不能删；要删先在「派发·发布」撤回回填' });
        if (n.assign && !j.force) return J(res, { ok: false, error: '这篇已经派发出去了，确定要删就再点一次（派出去的卡片链接会作废）', needForce: true });
        Object.assign(b, { delBy: me.name, delAt: Date.now(), delWhy: String(j.why || '').slice(0, 200) }); fs.writeFileSync(path.join(TDEL, b.id + '.json'), JSON.stringify(b)); fs.unlinkSync(path.join(BD, b.id + '.json'));
        log(`[攻略平台] ${me.name} 删掉写手稿 ${b.id}（${b.by}《${String(n.title || '').slice(0, 20)}》）`); return J(res, { ok: true }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/rereview$/); if (m && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 2000)); const b = getBatch(m[1]); const B = b && briefs().find(x => x.id === b.brief); if (!b || !B || b.kind === 'manual') throw new Error('这篇不能复审'); const i = b.notes.findIndex(x => x.no === +j.no); if (i < 0) throw new Error('没有这一篇');
        const all = stores(); const main = all.find(x => x.id === B.store); const pool = poolOf(B, all, main); const plan = b.plans ? b.plans[i] : null; const old = b.notes[i]; const rv = await aiReview(old, B, pool, main, b, plan);
        const nn = Object.assign({}, rv.note, { no: old.no, dir: old.dir, plan: old.plan, tpl: old.tpl, status: old.status, notes: old.notes, model: old.model, aiReview: rv.review }); b.notes[i] = nn; nn.check = check(nn, B, b); wj(path.join(BD, b.id + '.json'), b); return J(res, { ok: true, review: rv.review }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/pics$/); if (m && req.method === 'POST' && me.role !== 'writer') { const j = JSON.parse(await body(req, 4000)); const f = path.join(BD, m[1] + '.json'); const b = getBatch(m[1]); const n = b && b.notes.find(x => x.no === +j.no); if (!n) throw new Error('没有这一篇'); // 审稿的人自己挑配图：美食页 2 张、最后一页 4 张，存文件名
        const clean = (a, k) => (Array.isArray(a) ? a : []).map(String).filter(x => /^[\w.\-\/]+$/.test(x) && !x.includes('..')).slice(0, k); if (j.sty) { const y = j.sty || {}; const pickv = (x, arr, d) => arr.includes(x) ? x : d; const sty = { fk: pickv(+y.fk, [0.88, 1, 1.14], 0), tk: pickv(+y.tk, [0.88, 1, 1.12], 1), tf: pickv(String(y.tf || ''), ['hei', 'song', 'kai', 'yuan'], ''), bf: pickv(String(y.bf || ''), ['hei', 'song', 'kai', 'yuan'], ''), tc: pickv(String(y.tc || ''), ['black', 'red', 'orange', 'brown', 'green', 'blue', 'purple'], ''), ac: pickv(String(y.ac || ''), ['black', 'red', 'orange', 'brown', 'green', 'blue', 'purple'], '') };
          const plain = !sty.fk && sty.tk === 1 && !sty.tf && !sty.bf && !sty.tc && !sty.ac; (j.all ? b.notes : [n]).forEach(x => { if (plain) { delete x.sty; delete x.fk; } else { x.sty = sty; if (sty.fk) x.fk = sty.fk; else delete x.fk; } }); n.notes.push({ t: (j.all ? '整批' : '') + '改了字体/字号/颜色', who: me.name, at: Date.now() }); wj(f, b); return J(res, { ok: true }); } // 每篇稿的排版选项，只收预设值
        if (j.fk !== undefined) { const v = +j.fk; if ([0.88, 1, 1.14].includes(v)) n.fk = v; else delete n.fk; if (n.sty) n.sty.fk = n.fk || 0; n.notes.push({ t: '字号改成' + ({ 0.88: '小', 1: '中', 1.14: '大' }[n.fk] || '自动'), who: me.name, at: Date.now() }); wj(f, b); return J(res, { ok: true }); } // 这篇稿每页统一字号
        const pics = { food: clean((j.pics || {}).food, 2), last: clean((j.pics || {}).last, 9) }; if (pics.food.length || pics.last.length) n.pics = pics; else delete n.pics; n.notes.push({ t: '换了配图', who: me.name, at: Date.now() }); wj(f, b); return J(res, { ok: true }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/retext$/); if (m && req.method === 'POST' && me.role !== 'writer') { const n = retext(m[1], JSON.parse(await body(req, 20000)), me.name); const hit = n._hit; delete n._hit; return J(res, { ok: true, note: n, hit }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/edit$/); if (m && req.method === 'POST' && me.role !== 'writer') return J(res, { ok: true, note: edit(m[1], JSON.parse(await body(req, 50000)), me.name) });
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/pages$/); if (m && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 40e6)); savePages(m[1], j.no, j.pages); return J(res, { ok: true }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/assign$/); if (m && req.method === 'POST' && canWork) return J(res, assign(m[1], JSON.parse(await body(req, 4000)), me.name));
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/pub$/); if (m && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 4000)); return J(res, { ok: true, pub: j.clear ? unpub(m[1], j.no, j.plat) : pub(m[1], j.no, j.url, me.name) }); }
      if (p === '/api/writers') { // 写手稿：按月统计每个写手交稿/通过/要改/已发布，和这个月的稿
        const mon = /^\d{4}-\d{2}$/.test(u.searchParams.get('month') || '') ? u.searchParams.get('month') : bjDay().slice(0, 7); const who = u.searchParams.get('w') || '';
        const L = batches().filter(b => b.kind === 'manual' && bjDay(b.firstAt || b.at).slice(0, 7) === mon); const W = new Map();
        U.users.filter(x => x.role === 'writer' && !x.off).forEach(x => W.set(x.id, { id: x.id, name: x.name, sub: 0, ok: 0, fix: 0, todo: 0, assigned: 0, pub: 0 }));
        L.forEach(b => { const n = b.notes[0]; const w = W.get(b.byId) || (W.set(b.byId, { id: b.byId, name: b.by, sub: 0, ok: 0, fix: 0, todo: 0, assigned: 0, pub: 0 }), W.get(b.byId)); w.sub++; if (/ok/.test(n.status)) w.ok++; else if (/fix/.test(n.status)) w.fix++; else w.todo++; if (n.assign) w.assigned++; if (n.pub) w.pub++; });
        const WR = wRows(); const list = L.filter(b => !who || b.byId === who).map(b => { const B = briefs().find(x => x.id === b.brief); b.notes.forEach(n => { n.check = checkManual(n, B); }); b.wkey = wKeyOf(b, WR); return b; });
        const months = [...new Set(batches().filter(b => b.kind === 'manual').map(b => bjDay(b.firstAt || b.at).slice(0, 7)))].sort().reverse();
        return J(res, { ok: true, month: mon, months: months.includes(mon) ? months : [mon, ...months], stats: [...W.values()].sort((a, c) => c.sub - a.sub), list, wstores: WR.map(r => ({ key: r.key, name: r.name, city: r.city })), writers: U.users.filter(x => x.role === 'writer' && !x.off).map(x => ({ id: x.id, name: x.name })) });
      }
      if (p === '/api/writerlist') return J(res, { ok: true, writers: me.role === 'writer' ? [] : U.users.filter(x => x.role === 'writer' && !x.off).map(x => ({ id: x.id, name: x.name })) });
      if (p === '/api/cands' && req.method === 'GET') { const B = briefs().find(x => x.id === u.searchParams.get('brief')) || briefs()[0]; return J(res, { ok: true, brief: B && B.id, near: B ? nearOf(B) : [], focus: glib && glib.focus ? glib.focus() : [], items: candList(B && B.id) }); }
      if (p === '/api/cands' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 20000)); const B = briefs().find(x => x.id === j.brief) || briefs()[0];
        if (j.run) { extractCands().catch(() => { }); return J(res, { ok: true }); }
        if (j.own) { ownCands().catch(() => { }); return J(res, { ok: true, running: true }); }
        const names = [].concat(j.names || []); let add = 0;
        for (const nm of names) { const c = CA.items.find(x => x.name === nm); if (!c) continue; if (j.ignore) { c.st = 'ignored'; continue; }
          const L2 = stores(); L2.push({ id: 's' + Date.now().toString(36) + add, name: c.name, planted: false, district: B.district, area: String(j.area || c.area || '').slice(0, 20), cat: c.cat, slot: '', dishes: c.dishes, price: c.price, star: '', years: '', hours: c.hours, addr: c.addr, src: '爆款库', verify: true, refNotes: c.notes.map(z => z.id) }); wj(SF, L2); c.st = 'added'; add++; }
        saveC(); return J(res, { ok: true, add }); }
      if (p === '/api/llmstat' && isBoss) return J(res, Object.assign({ ok: true }, await llmStat()));
      if (p === '/api/llmkey' && isBoss && req.method === 'POST') { const j = JSON.parse(await body(req, 2000)); if (j.reset) { try { fs.unlinkSync(KF); } catch (e) { } cfg.qwenKey = QWEN_ORIG; GLK = null; return J(res, { ok: true, reset: true }); } const r0 = await setQwenKey(j.qwenKey, me.name, j.base); return J(res, { ok: true, scope: r0.scope, tail: String(j.qwenKey).trim().slice(-4) }); }
      if (p === '/api/ownstat') return J(res, { ok: true, run: ownRun, log: CA.ownLog || null, cands: CA.items.filter(c => c.own).length });
      if (p === '/api/mkt' && isBoss && rosterSrc) { const r = await rosterSrc(String(u.searchParams.get('table') || '')); return J(res, { ok: true, fields: r.fields, n: r.n, rows: r.rows.slice(0, +u.searchParams.get('n') || 3000) }); } // 老板读营销部表格（建任务书用，敏感表 core 那边会拒）
      // 派发用的下拉名单（林总 2026-11-30）：账号名单、人员名单，在「派发·发布」页粘贴，一行一个
      if (p === '/api/picks' && req.method === 'GET') { const P = rj(path.join(D, 'picks.json'), {}); return J(res, { ok: true, accts: P.accts || [], people: P.people || [] }); }
      if (p === '/api/picks' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 200000)); const clean = a => [...new Set(String(a || '').split(/\r?\n/).map(x => x.replace(/\t+/g, ' ').trim()).filter(Boolean))].slice(0, 500).map(x => x.slice(0, 40)); const P = rj(path.join(D, 'picks.json'), {}); if (j.accts !== undefined) P.accts = clean(j.accts); if (j.people !== undefined) P.people = clean(j.people); wj(path.join(D, 'picks.json'), P); return J(res, { ok: true, accts: P.accts || [], people: P.people || [] }); }
      // 素人号名单（林总 12-02：以同事发来的最新 Excel 为准）：人员 / 账号 / 主页链接；派发选人时按它带账号
      if (p === '/api/links') { /* 回收链接（林总 12-14）：抖音素人号 / 抖音矩阵号两块，贴发好的抖音链接 → 回填进飞书「抖音素人号-数据」「抖音矩阵号-数据」（和群里登记同一套，只写对应那张表）；记录存 data/gl/links.json；老板、运营能用 */
        if (!(me.role === 'boss' || me.role === 'ops')) return send(res, 403, '{"ok":false,"error":"没有权限"}');
        if (req.method !== 'POST') { let ro = []; try { ro = await roster(); } catch (e) { } /* 抖音账号下拉（林总 12-14）：飞书「抖音素人号-数据」「抖音矩阵号-数据」里的账号名称 + 发布人员 */
          const accs = k => (RO.pub || []).filter(o => o.blk === (k === '矩阵号' ? 'jz' : 'sr') && o.acct).sort((a, c) => c.last - a.last).map(o => ({ name: o.name || '', acct: o.acct, posts: o.posts || 0 })); /* 账号和人员按飞书这张表里同一行的配对（以前按分发名单第一个人，会对错人） */
          const ppl = t => Object.entries((RO.ppl || {})[t] || {}).sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0])).map(x => x[0]); /* 最近发过的在前 */
          const regs = t => Object.entries((RO.reg || {})[t] || {}).sort((a, c) => c[1] - a[1]).map(x => x[0]);
          return J(res, { ok: true, list: (rj(LKF, { list: [] }).list || []).slice().reverse(), accs: { sr: accs('素人号'), jz: accs('矩阵号') }, regs: { sr: regs('抖音-素人号-数据'), jz: regs('抖音-矩阵号-数据') }, ppl: { sr: ppl('抖音-素人号-数据'), jz: ppl('抖音-矩阵号-数据') } }); }
        let q = {}; try { q = JSON.parse(await body(req, 2e5) || '{}'); } catch (e) { }
        if (q.share) { const kind = q.kind === 'jz' ? 'jz' : 'sr', person = String(q.person || '').replace(/[|~\r\n]/g, ' ').trim().slice(0, 30); return J(res, { ok: true, url: lkUrl(kind, person), days: 90 }); } /* 分享给素人的填写链接（12-14）：带上人员名字就只给这个人填 */
        return J(res, await regLinks(q.kind, q.person, q.acct, q.text, me.name, { form: q.form, sph: q.sph, xhs: q.xhs, dp: q.dp, wx: q.wx, region: q.region })); }
      if (p === '/api/srlist') { const SRF = path.join(D, 'srlist.json');
        if (req.method !== 'POST') return J(res, { ok: true, list: rj(SRF, { rows: [] }) });
        if (!isBoss) return send(res, 403, '{"ok":false,"error":"只有林总能换名单"}');
        const j = JSON.parse(await body(req, 4e6) || '{}'); let rows = Array.isArray(j.rows) ? j.rows : [];
        if (j.xlsx) { const R = require('./xlsx').readXlsx(Buffer.from(String(j.xlsx), 'base64')); const hi = R.findIndex(r => r.some(c => /人员/.test(c || '')) && r.some(c => /账号/.test(c || ''))); if (hi < 0) throw new Error('表里要有「人员」「账号」两列'); const H = R[hi].map(c => String(c || '').trim()); const iP = H.findIndex(c => /人员/.test(c)), iA = H.findIndex(c => /账号/.test(c)), iU = H.findIndex(c => /链接|主页/.test(c)); rows = R.slice(hi + 1).map(r => ({ person: r[iP], acct: r[iA], url: iU >= 0 ? r[iU] : '' })); }
        rows = rows.map(r => ({ person: String(r.person || '').trim(), acct: String(r.acct ?? '').trim(), url: String(r.url || '').trim() })).filter(r => r.person);
        const names = [...new Set(rows.map(r => r.person))]; rows = rows.filter(r => r.acct).map(r => Object.assign(r, { plat: /douyin\.com/.test(r.url) ? 'dy' : 'xhs' })); // 林总 12-02：名单上的人就是派发下拉的全部人员（没账号的人也列出来）
        if (!rows.length) throw new Error('名单是空的'); wj(SRF, { at: Date.now(), by: me.name, rows, names }); let fs2 = null; if (onSrList) { try { fs2 = await onSrList(rows); } catch (e) { fs2 = { error: e.message.slice(0, 120) }; } }
        log(`[攻略平台] ${me.name} 更新素人号名单 ${rows.length} 个账号`); return J(res, { ok: true, n: rows.length, people: names.length, feishu: fs2 }); }
      if (p === '/api/people') { const L = await roster(); const P = rj(path.join(D, 'picks.json'), {}); const M = new Map(); const get = nm => { if (!M.has(nm)) M.set(nm, { name: nm, accts: {} }); return M.get(nm); }; const PK = { 小红书: 'xhs', 抖音: 'dy' };
        L.forEach(r => { if (!r.name) return; const o = get(r.name); const k = PK[r.plat]; if (k && r.acct) { o.accts[k] = o.accts[k] || []; if (!o.accts[k].includes(r.acct)) o.accts[k].push(r.acct); } }); (P.people || []).forEach(nm => get(nm));
        const SRJ = rj(path.join(D, 'srlist.json'), { rows: [] }); const SR = SRJ.rows || []; if (SR.length) { const keep = new Set([...(SRJ.names || []), ...SR.map(r => r.person)]); [...M.keys()].forEach(k => { if (!keep.has(k)) M.delete(k); }); (SRJ.names || []).forEach(nm => get(nm)); } /* 林总 12-02：上传过素人号名单就只列名单上的人，其他人要派就手动填 */ const srSeen = new Set(); SR.forEach(r => { const o = get(r.person); o.sr = 1; const k = r.plat || 'xhs'; if (!srSeen.has(r.person + k)) { srSeen.add(r.person + k); o.accts[k] = []; } if (!o.accts[k].includes(r.acct)) o.accts[k].push(r.acct); }); // 素人号名单以最新的为准：名单里有的人，这个平台的账号只用名单上的
        return J(res, { ok: true, srAt: SR.length ? rj(path.join(D, 'srlist.json'), {}).at : 0, people: [...M.values()].sort((a, c) => a.name.localeCompare(c.name, 'zh')), pool: { xhs: SR.filter(r => r.plat === 'xhs').map(r => ({ acct: r.acct, person: r.person })), dy: SR.filter(r => r.plat === 'dy').map(r => ({ acct: r.acct, person: r.person })) }, plats: PLATS.map(x => ({ k: x.k, n: x.n })), loc: locOpts(u.searchParams.get('bid')) }); }
      if (p === '/api/roster') { const L = await roster(); /* pub：按 账号+发布人员 一行；抖音两块再加上「回收链接」里交的同步平台（小红书/点评/贴图号/视频号写在别的表或别的列） */
        const PB = new Map((RO.pub || []).map(o => [o.blk + '|' + o.acct + '|' + o.name, JSON.parse(JSON.stringify(o))]));
        for (const x of (rj(LKF, { list: [] }).list || [])) { if (!/已回填|已更新|视频号已补上/.test(x.st || '') || !x.person) continue; const blk = x.kind === 'jz' ? 'jz' : 'sr';
          const k = [...PB.keys()].find(k => k.startsWith(blk + '|') && k.endsWith('|' + x.person) && (!x.acct || k.split('|')[1] === x.acct)) || blk + '|' + (x.acct || '') + '|' + x.person; const o = PB.get(k) || { blk, acct: x.acct || '', name: x.person, main: '抖音', sync: {}, posts: 0, home: '', last: 0 };
          const mon = bjDay(x.at).slice(0, 7), mm = (o.m = o.m || {})[mon] = (o.m || {})[mon] || { posts: 0, c: {} }; const add = nm => { o.sync[nm] = (o.sync[nm] || 0) + 1; mm.c[nm] = (mm.c[nm] || 0) + 1; }; String(x.plats || '').split('、').filter(Boolean).forEach(nm => add(nm === '大众点评' ? '点评' : nm)); /* 视频号已经写进抖音表那一行，上面读表时算过了，这里不重复算 */ o.last = Math.max(o.last, x.at); PB.set(k, o); }
        return J(res, { ok: true, roster: L, pub: [...PB.values()].sort((a, c) => c.last - a.last), diag: isBoss ? RO.diag : undefined }); }
      if (p === '/api/settle' && req.method === 'GET') { if (me.role === 'review') return send(res, 403, '{"ok":false,"error":"审稿账号看不了结算"}'); /* 审稿账号的导航里本来就没有结算，接口也拦上 */ const mon = /^\d{4}-\d{2}$/.test(u.searchParams.get('month') || '') ? u.searchParams.get('month') : bjDay().slice(0, 7); return J(res, { ok: true, month: mon, rates: rates(), rows: settle(mon) }); }
      if (p === '/api/settle' && req.method === 'POST' && isBoss) { const j = JSON.parse(await body(req, 20000));
        if (j.rates) { const R = {}; for (const k of Object.keys(RATE0)) if (j.rates[k] !== undefined) R[k] = Math.max(0, Math.round(+j.rates[k] * 100) / 100 || 0); META.rates = Object.assign(rates(), R); }
        if (j.wunit && /^([wp]|d[sj]):/.test(j.wunit.key || '') && String(j.wunit.key).length < 200) { META.wunit = META.wunit || {}; const v = String(j.wunit.v ?? '').trim(); if (v === '') delete META.wunit[j.wunit.key]; else META.wunit[j.wunit.key] = Math.max(0, Math.round(+v * 100) / 100 || 0); }
        if (j.paid && /^\d{4}-\d{2}$/.test(j.month)) { META.paid = META.paid || {}; const m2 = META.paid[j.month] = META.paid[j.month] || {}; if (j.undo) delete m2[j.paid]; else m2[j.paid] = { at: Date.now(), who: me.name, amt: +j.amt || 0 }; }
        saveMeta(); return J(res, { ok: true }); }
      if (p === '/api/ctask' && req.method === 'GET') { const L = tasks().slice(0, 120).map(t => Object.assign({}, t, { floors: t.floors.map(f => Object.assign({}, f, { shot: f.done ? `${t.id}/${f.seat}.jpg` : '' })) })); return J(res, { ok: true, list: L, hall: canWork ? hallUrl() : '', pubs: pubs().filter(x => x.pub).slice(0, 40).map(x => ({ url: x.pub.url, title: x.title, acct: x.acct })), plays: Object.fromEntries(Object.entries(PLAYS).map(([k, v]) => [k, v[0]])) }); }
      if (p === '/api/ctask' && req.method === 'POST' && me.role !== 'writer') { const j = JSON.parse(await body(req, 200000));
        if (j.gen) return J(res, { ok: true, list: await genTasks(j, me.name) });
        if (j.resetHall && isBoss) { META.hallKey = ''; return J(res, { ok: true, hall: hallUrl() }); }
        const t = getTask(j.id); if (!t) throw new Error('没有这组');
        if (j.del) { fs.unlinkSync(path.join(TD, t.id + '.json')); return J(res, { ok: true }); }
        if (j.floors) t.floors.forEach(f => { const e = j.floors.find(x => x.seat === f.seat); if (e && e.text !== undefined) { f.text = String(e.text).slice(0, 80); f.bad = CMT_BAD.filter(w => f.text.includes(w)); } if (e && e.img !== undefined) f.img = String(e.img).slice(0, 40); });
        if (j.status && ['draft', 'open', 'done'].includes(j.status)) t.status = j.status; if (j.due) t.due = String(j.due).slice(0, 10); if (j.url) t.url = String(j.url).slice(0, 500);
        if (j.review) { const f = t.floors.find(x => x.seat === j.review.seat); if (f && f.done) { f.done.ok = !!j.review.ok; f.done.by = me.name; if (!f.done.ok) t.status = 'open'; } }
        if (j.release) { const f = t.floors.find(x => x.seat === j.release); if (f && !f.done) delete f.claim; }
        saveTask(t); return J(res, { ok: true }); }
      m = p.match(/^\/cshot\/(t[0-9a-z]+)\/([A-Z])\.jpg$/); if (m) return serveJpg(res, path.join(SHD, m[1], m[2] + '.jpg'));
      if (p === '/api/cmt' && req.method === 'GET') return J(res, { ok: true, list: cmtList().slice(0, 60), plays: Object.fromEntries(Object.entries(PLAYS).map(([k, v]) => [k, v[0]])) });
      if (p === '/api/cmt' && req.method === 'POST' && me.role !== 'writer') { const j = JSON.parse(await body(req, 20000)); if (j.del) { try { fs.unlinkSync(path.join(CD2, String(j.del).replace(/[^a-z0-9]/g, '') + '.json')); } catch (e) { } return J(res, { ok: true }); } return J(res, { ok: false, error: '评论大厅已停用：不再用 AI 生成评论稿（林总 2026-11-29）。手上已有的评论任务照旧做完、照旧结算。' }); }
      if (p === '/api/cmt/peek') return J(res, { ok: true, known: noteTextOf(u.searchParams.get('url') || '') });
      if (p === '/api/pubs') return J(res, { ok: true, pubs: pubs(), today: bjDay() });
      if (p === '/api/lib') return J(res, libQuery(Object.fromEntries(u.searchParams)));
      m = p.match(/^\/api\/lib\/([0-9a-f]{24}|dy[0-9A-Za-z]{2,30})$/); if (m) { const n = glib.get(m[1]); if (n) n.ut = libTags().map[n.id] || (n.platform === 'dy' ? ['dy'] : []); return J(res, n ? { ok: true, note: n } : { ok: false, error: '没有这篇' }); }
      m = p.match(/^\/api\/tplstyle\/([0-9a-f]{24}|dy[0-9A-Za-z]{2,30}|r[0-9a-z]+)$/); if (m) return J(res, { ok: true, style: await tplStyle(m[1]) });
      m = p.match(/^\/api\/lib\/(r[0-9a-z]+)$/); if (m) { const r = refs().find(x => x.id === m[1]); if (!r) return J(res, { ok: false, error: '没有这篇范文' }); return J(res, { ok: true, note: Object.assign(refItem(r, libTags()), { desc: r.text, imgDesc: r.imgDesc || '' }) }); }
      if (p === '/api/libtags' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req)); const T = libTags(); const nm = String(j.name || '').trim().slice(0, 12);
        if (j.op === 'add') { if (!nm) throw new Error('分类名不能空'); if (T.list.some(x => x.name === nm)) throw new Error('已经有这个分类'); T.list.push({ id: 't' + Date.now().toString(36), name: nm }); }
        else if (j.op === 'ren') { const t = T.list.find(x => x.id === j.id); if (!t) throw new Error('没有这个分类'); if (!nm) throw new Error('分类名不能空'); if (T.list.some(x => x.name === nm && x.id !== t.id)) throw new Error('已经有这个分类'); t.name = nm; }
        else if (j.op === 'del') { if (BASE_TAGS.some(b => b.id === j.id)) throw new Error('品宣爆款、攻略爆款、抖音模板是固定大类，可以改名，不能删'); T.list = T.list.filter(x => x.id !== j.id); Object.keys(T.map).forEach(k => { T.map[k] = T.map[k].filter(x => x !== j.id); if (!T.map[k].length) delete T.map[k]; }); }
        else if (j.op === 'set') { const id = String(j.note || ''); const isRef = /^r[0-9a-z]+$/.test(id) && refs().some(x => x.id === id); if (!isRef && !((glib && glib.NID || /^[0-9a-f]{24}$/).test(id) && glib.get(id))) throw new Error('没有这篇'); const ids = [...new Set([].concat(j.ids || []).map(String))].filter(x => T.list.some(t => t.id === x)); if (ids.length || isRef) T.map[id] = ids; else delete T.map[id]; }
        else throw new Error('不认识的操作');
        wj(LTF, T); return J(res, { ok: true, tags: T.list, ut: j.op === 'set' ? T.map[String(j.note)] || [] : undefined }); }
      if (p === '/api/night') return J(res, glib.status());
      m = p.match(/^\/photo\/([A-Za-z0-9_-]+)\/(\d+\.jpg)$/); if (m) { if (u.searchParams.get('w')) return serveJpg(res, path.join(PD, m[1], m[2]), u.searchParams.get('w')); const f = path.join(PD, m[1], m[2]); if (!fs.existsSync(f)) return send(res, 404, ''); const buf = fs.readFileSync(f); res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': buf.length, 'cache-control': 'private, max-age=86400' }); return res.end(buf); }
      m = p.match(/^\/api\/photos\/([A-Za-z0-9_-]+)$/);
      if (m && req.method === 'GET') return J(res, { ok: true, photos: photosOf(m[1]), sucai: sucaiFor(m[1]), sucaiAt: SC.at, sucaiOn: !!sucai });
      if (p === '/api/sucai/sync' && req.method === 'POST') { if (!canWork) return J(res, { ok: false, error: '没有权限' }); syncSucai().catch(e => log('[攻略平台] 素材库同步出错：' + e.message)); return J(res, { ok: true, started: true, total: SC.items.length }); }
      if (m && req.method === 'POST' && (canWork || me.role === 'review')) { const j = JSON.parse(await body(req, 8e6)); if (j.del && !canWork) throw new Error('删图要运营或老板来'); const dir = path.join(PD, m[1]); fs.mkdirSync(dir, { recursive: true }); // 审稿的人换配图时可以往图库加图，不能删
        if (j.del) { if (/^\d+\.jpg$/.test(j.del)) try { fs.unlinkSync(path.join(dir, j.del)); } catch (e) { } return J(res, { ok: true, photos: photosOf(m[1]) }); }
        const b64 = String(j.data || '').replace(/^data:image\/jpeg;base64,/, ''); const buf = Buffer.from(b64, 'base64'); if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('只收 jpg 图片');
        const n = Math.max(0, ...photosOf(m[1]).map(f => parseInt(f))) + 1; fs.writeFileSync(path.join(dir, n + '.jpg'), buf); return J(res, { ok: true, photos: photosOf(m[1]) }); }
      if (p === '/api/assets' && req.method === 'GET') return J(res, { ok: true, cats: catsAll(), base: Object.keys(ACATS), brands: brandsList(), items: assets().slice().reverse() });
      if (p === '/api/assets' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 12e6)); const A = rj(ASF, { items: [] }); A.items = A.items || []; const all = stores();
        const CA = catsAll(); const clean = o => { const cat = CA[o.cat] ? o.cat : ''; if (!cat) throw new Error('先选素材类型'); const st = all.find(x => x.id === o.store); const brand = !st && brandsList().includes(String(o.brand || '')) ? String(o.brand) : ''; const place = st || brand ? '' : String(o.place || '').trim().slice(0, 40);
          if ((cat === 'product' || cat === 'sign') && !st && !brand) throw new Error('门店产品图、招牌图要选品牌（全部门店）或者某一家店'); if (!st && !brand && !place) throw new Error('选品牌、门店，或者填店名/景点名'); return { cat, store: st ? st.id : '', storeName: st ? st.name : '', brand, place, name: String(o.name || '').trim().slice(0, 40) }; };
        if (j.addCat !== undefined) { const nm = String(j.addCat).trim().slice(0, 12); if (!nm) throw new Error('分类名不能空'); if (Object.values(CA).includes(nm)) throw new Error('已经有这个分类'); A.cats = (A.cats || []).concat({ id: 'c' + Date.now().toString(36), name: nm }); wj(ASF, A); return J(res, { ok: true, cats: catsAll() }); }
        if (j.delCat) { if (ACATS[j.delCat]) throw new Error('这三个分类是固定的，不能删'); if (A.items.some(x => x.cat === j.delCat)) throw new Error('这个分类里还有图，先把图删掉或改到别的分类'); A.cats = (A.cats || []).filter(c => c.id !== j.delCat); wj(ASF, A); return J(res, { ok: true, cats: catsAll() }); }
        if (j.del) { const i = A.items.findIndex(x => x.id === j.del); if (i < 0) throw new Error('没有这张'); try { fs.unlinkSync(path.join(ASD, A.items[i].n + '.jpg')); } catch (e) { } A.items.splice(i, 1); wj(ASF, A); return J(res, { ok: true }); }
        if (j.id) { const a = A.items.find(x => x.id === j.id); if (!a) throw new Error('没有这张'); Object.assign(a, clean(Object.assign({}, a, j))); wj(ASF, A); return J(res, { ok: true, item: a }); }
        const meta = clean(j); const buf = Buffer.from(String(j.data || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64'); if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('只收 jpg 图片');
        const n = Math.max(0, ...A.items.map(x => x.n || 0), ...fs.readdirSync(ASD).map(f => parseInt(f) || 0)) + 1; fs.writeFileSync(path.join(ASD, n + '.jpg'), buf);
        const a = Object.assign({ id: 'as' + n, n, by: me.name, at: Date.now() }, meta); A.items.push(a); wj(ASF, A); return J(res, { ok: true, item: a }); }
      if (p === '/api/stores' && req.method === 'GET') return J(res, { ok: true, stores: stores() });
      if (p === '/api/stores' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req)); const L = stores(); const s = j.store || {}; if (!s.name) throw new Error('店名不能空'); const i = L.findIndex(x => x.id === s.id); const clean = { id: s.id || 's' + Date.now().toString(36), name: String(s.name).slice(0, 40), planted: !!s.planted, district: String(s.district || ''), area: String(s.area || ''), cat: String(s.cat || ''), slot: String(s.slot || ''), dishes: String(s.dishes || ''), price: +s.price || null, star: +s.star || null, hours: String(s.hours || ''), addr: String(s.addr || ''), checked: s.checked ? Date.now() : (i >= 0 ? L[i].checked : null) }; if (j.del && i >= 0) L.splice(i, 1); else if (i >= 0) L[i] = Object.assign(L[i], clean); else L.push(clean); wj(SF, L); return J(res, { ok: true }); }
      if (p === '/api/refs' && req.method === 'GET') return J(res, { ok: true, refs: refs() });
      if (p === '/api/refs' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req, 40e6)); const L = refs(); let touched = '';
        if (j.del) { const i = L.findIndex(x => x.id === j.del); if (i >= 0) L.splice(i, 1); try { fs.rmSync(path.join(RID, String(j.del).replace(/[^a-z0-9]/g, '')), { recursive: true, force: true }); } catch (e) { } META.refDel = (META.refDel || []).concat(j.del); saveMeta(); const T = libTags(); if (T.map[j.del]) { delete T.map[j.del]; wj(LTF, T); } }
        else if (j.id) { const r = L.find(x => x.id === j.id); if (!r) throw new Error('没有这篇范文'); if (j.delImg) { r.imgs = (r.imgs || []).filter(f => f !== j.delImg); const f = refImgFile(r.id, j.delImg); if (f) try { fs.unlinkSync(f); } catch (e) { } if (r.imgs.length) touched = r.id; else delete r.imgDesc; } if (j.imgs) addRefImgs(r, j.imgs); touched = r.id; }
        else { const t = String(j.text || '').trim(); if (t.length < 50) throw new Error('范文太短'); const r = { id: 'r' + Date.now().toString(36), name: String(j.name || t.split('\n')[0]).slice(0, 40), text: t.slice(0, 5000), kind: j.kind === 'px' ? 'px' : 'gl', by: me.name, at: Date.now() }; if (j.imgs && j.imgs.length) { addRefImgs(r, j.imgs); touched = r.id; } L.push(r); }
        wj(RF, L); if (touched) describeRef(touched); return J(res, { ok: true, n: L.length }); }
      m = p.match(/^\/refimg\/(r[0-9a-z]+)\/(\d+\.jpg)$/); if (m) return serveJpg(res, refImgFile(m[1], m[2]));
      if (p === '/api/briefs' && req.method === 'GET') return J(res, { ok: true, briefs: briefs() });
      if (p === '/api/briefs' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req)); const L = briefs();
        if (j.del) { const i = L.findIndex(x => x.id === j.del); if (i >= 0 && L.length > 1) L.splice(i, 1); else throw new Error('至少留一份任务书'); wj(BF, L); return J(res, { ok: true }); }
        const b = cleanBrief(j.brief || {}); const i = L.findIndex(x => x.id === b.id); if (i >= 0) L[i] = Object.assign(L[i], b); else { const nb = Object.assign({}, b, { id: 'b' + Date.now().toString(36) }); for (const k of ['name', 'store', 'storeTitle', 'mustDish']) if (!nb[k]) throw new Error('任务书名字、主店、主店标题、必写菜都要填'); L.push(Object.assign({ yesPos: 2, minDishes: 3, tagsOptN: 2, tagsTotal: 9, directions: [], dishes: {}, mustSpots: [], optSpots: [], tagsMust: [], tagsOpt: [], banned: [] }, nb)); } wj(BF, L); return J(res, { ok: true }); }
      if (p === '/api/gen' && req.method === 'POST' && canWork) { const j = JSON.parse(await body(req)); const many = /^mix/.test(String(j.layout)) || (Array.isArray(j.tpls) && j.tpls.length > 1); const n = Math.max(1, Math.min(many ? 30 : 10, +j.n || 3)); return J(res, { ok: true, batch: await generate(j.brief, j.layout, n, me.name, { tpl: j.tpl, tpls: Array.isArray(j.tpls) ? j.tpls : [], layouts: j.layouts, voice: j.voice }) }); } // 多个版式或多篇模板时一次最多 30 篇
      if (p === '/api/batches') return J(res, { ok: true, batches: batches().filter(b => u.searchParams.get('kind') === 'manual' ? b.kind === 'manual' : u.searchParams.get('kind') === 'ai' ? b.kind !== 'manual' : true).map(b => ({ id: b.id, briefName: b.briefName, layoutName: b.layoutName, at: b.at, n: b.n, got: b.notes.length, status: b.status, err: b.err, ok: b.notes.filter(x => /ok/.test(x.status)).length, fix: b.notes.filter(x => /fix/.test(x.status)).length, errs: b.notes.filter(x => x.check.some(c => c[0] === 'err')).length })) });
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)$/); if (m) { const b = getBatch(m[1]); if (b) { const B = briefs().find(x => x.id === b.brief); if (B && b.kind !== 'manual' && B.tagsTotal && b.notes.some(n => (n.tags || []).length < 8)) { b.notes.forEach(n => { for (const t of [...B.tagsMust, ...B.tagsOpt]) { if (n.tags.length >= B.tagsTotal) break; if (!n.tags.includes(t)) n.tags.push(t); } }); wj(path.join(BD, b.id + '.json'), b); } // 改规则前出的稿：话题补到 8–10 个
        if (B || b.kind === 'manual' || b.kind === 'oc') b.notes.forEach(n => { n.check = checkOf(n, B, b); }); } return J(res, b ? { ok: true, batch: b, layouts: allLayouts(), sid: (briefs().find(x => x.id === b.brief) || {}).store || '', photos: (sid => photosOf(sid).map(f => `${sid}/${f}`).concat(assetsFor(sid), sucaiFor(sid)))((briefs().find(x => x.id === b.brief) || {}).store) } : { ok: false, error: '没有这个批次' }); } // 按最新任务书重新核对
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/mark$/); if (m && req.method === 'POST') { const j = JSON.parse(await body(req, 90000)); return J(res, { ok: true, note: mark(m[1], j.no, ['ok', 'fix', 'todo'].includes(j.status) ? j.status : '', j.note, me.name, { page: j.page, pages: j.pages }) }); }
      m = p.match(/^\/api\/batch\/(g[0-9a-z]+)\/share$/); if (m && req.method === 'POST' && canWork) { if (!getBatch(m[1])) throw new Error('没有这个批次'); return J(res, { ok: true, url: `${base}r/${sign(`R|${m[1]}|${Date.now() + 14 * DAY}`)}` }); }
      if (p === '/api/users' && req.method === 'GET' && isBoss) return J(res, { ok: true, users: U.users.filter(x => !x.del).map(x => ({ id: x.id, name: x.name, role: x.role, roleName: ROLE[x.role], login: x.login || '', set: !!x.hash, off: !!x.off, last: x.last || null })) });
      if (p === '/api/users' && req.method === 'POST' && isBoss) { const j = JSON.parse(await body(req, 4096)); if (j.off) { const x = U.users.find(z => z.id === j.id && z.role !== 'boss'); if (!x) throw new Error('没有这个人'); x.off = true; saveU(); return J(res, { ok: true }); }
        if (j.del) { const x = U.users.find(z => z.id === j.id && z.role !== 'boss' && !z.del); if (!x) throw new Error('没有这个人'); x.off = true; x.del = Date.now(); x.delBy = me.name; if (x.login) { x.oldLogin = x.login; x.login = ''; } saveU(); log('[攻略平台] ' + me.name + ' 删除账号 ' + x.name); return J(res, { ok: true }); } /* 12-14 林总：删除账号 = 从列表里拿掉、登录不了、登录名空出来给别人用；记录留着（他交过的稿、结算还认这个人），不真删 */
        if (j.reset) { const x = U.users.find(z => z.id === j.id && !z.del); if (!x) throw new Error('没有这个人'); x.off = false; saveU(); return J(res, { ok: true, link: setupLink(x.id, 24) }); }
        const name = String(j.name || '').trim().slice(0, 20); if (!name) throw new Error('名字不能空'); const role = ['ops', 'review', 'writer'].includes(j.role) ? j.role : 'ops'; const x = { id: 'u' + crypto.randomBytes(4).toString('hex'), name, role, at: Date.now() }; U.users.push(x); saveU(); return J(res, { ok: true, link: setupLink(x.id, 24) }); }
      return send(res, 404, '{"ok":false,"error":"没有这个接口或没有权限"}');
    } catch (e) { return J(res, { ok: false, error: e.message.slice(0, 200) }); }
  }
  ensureBoss();
  // 第一次上线：没有任何出稿就自动用白石洲任务书出一批样稿（每个版式 2 篇），老板早上直接验收
  // 第一次出样稿有几篇失败（模型 JSON 不规范，已修）：把没出满的系统样稿重出一次
  setTimeout(() => { try { if (META.sampled2 || !META.sampled) return; META.sampled2 = Date.now(); saveMeta(); let i = 0; for (const b of batches()) { if (b.by !== '系统样稿' || b.status === 'running' || b.notes.length >= b.n) continue; try { fs.unlinkSync(path.join(BD, b.id + '.json')); } catch (e) { } const l = b.layout; setTimeout(() => generate(b.brief, l, 2, '系统样稿').catch(e => log('[攻略平台] 样稿出错：' + e.message)), (i++) * 20e3); } } catch (e) { log('[攻略平台] 补样稿出错：' + e.message); } }, 60e3);
  setTimeout(() => { try { if (batches().length || !(cfg.qwenKey || cfg.deepseekKey) || META.sampled) return; META.sampled = Date.now(); saveMeta(); const b = briefs()[0]; if (!b) return; ['clean', 'green', 'nav', 'memo'].forEach((l, i) => setTimeout(() => generate(b.id, l, 2, '系统样稿').catch(e => log('[攻略平台] 样稿出错：' + e.message)), i * 20e3)); log('[攻略平台] 开始出样稿'); } catch (e) { log('[攻略平台] 样稿出错：' + e.message); } }, 90e3);
  return { genCmt, genTasks, handle, generate, LAYOUTS, syncSucai, sucaiFor, _t: { submit, assign, pubs, pub, edit, getBatch, checkManual, makePlans, promptFor, poolOf, briefs, stores, pickLayouts, pinTpl, progress, platStat, writerStat, setTarget }, bossSetupLink: (h) => setupLink(ensureBoss().id, h || 6) };
}
module.exports = { createGlweb };
