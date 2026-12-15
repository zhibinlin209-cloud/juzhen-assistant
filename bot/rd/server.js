/* 餐饮产品研发中台（第一阶段，林总 2026-12-14 定）
 * 独立进程：由 bot/index.js 用 child_process.fork 启动，只监听本机端口；对外由 web.js 把 /cockpit/rd/* 转过来。
 * 数据单独放 RD_DATA（线上是 /opt/xiju-bot/data/rd），和机器人的 data/ 分开；每天备份一份。
 * 角色：boss（林总）、gm（李总，全部能看能改）、rd（研发，看不到收入金额，在服务器这边就去掉）。
 * 规矩（GPT 审核 12-14 补的 7 条）：配方写明制作基准；基础酱料引用具体版本；定稿≠在售（待上架）；
 *   搜索数量分「款」和「篇」；AI 只提取原文有的，缺的标待确认；原始记录不覆盖；没有数据显示「暂无数据」。
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const xls = require('./xls');

const PORT = +process.env.RD_PORT || 18920;
const D = process.env.RD_DATA || path.join(__dirname, '..', '..', 'data-rd');
const MAIN = process.env.RD_MAIN || 'http://127.0.0.1:18900/cockpit';
const ISEC = process.env.RD_SECRET || ''; /* 和主进程之间的内部口令（每次启动随机，只在环境变量里） */
const BASE = '/cockpit/rd/';
const QK = process.env.RD_QWEN || '', DK = process.env.RD_DEEPSEEK || '';
const DASH = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const UP = path.join(D, 'files'), BK = path.join(D, 'backup');
for (const d of [D, UP, BK]) fs.mkdirSync(d, { recursive: true });
const log = (...a) => { const s = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19).replace('T', ' ') + ' ' + a.join(' '); try { fs.appendFileSync(path.join(D, 'rd.log'), s + '\n'); } catch (e) { } if (process.send) try { process.send({ log: '[研发中台] ' + a.join(' ') }); } catch (e) { } };

/* ---------- 存储：每个集合一个 JSON 文件，写的时候先写临时文件再改名 ---------- */
const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(D, f), 'utf8')); } catch (e) { return d; } };
const wj = (f, v) => { const p = path.join(D, f); fs.writeFileSync(p + '.tmp', JSON.stringify(v)); fs.renameSync(p + '.tmp', p); };
const DB = {};
const COLS = { users: [], items: [], recipes: {}, brands: [], visits: [], projects: [], inbox: [], tags: null, alias: {}, usage: [], meta: {}, picks: [], jobs: [], prices: [] };
for (const k in COLS) DB[k] = rj(k + '.json', COLS[k]);
const save = (...ks) => ks.forEach(k => wj(k + '.json', DB[k]));
const nid = p => p + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const now = () => Date.now();
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
let KEY = (() => { const f = path.join(D, 'secret.key'); try { return fs.readFileSync(f, 'utf8').trim(); } catch (e) { const k = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, k, { mode: 0o600 }); return k; } })();

/* ---------- 标签字典 ---------- */
const BRANDS = { yes: '也是大排档', yj: '粤迹' };
/* 林总 12-14：内部菜分两级——粤迹公司总库（全部内部菜）→ 各品牌从总库里选。x.brands = 用这道菜的品牌（可以几个、也可以一个没有＝只在总库）；x.brand 留着当第一个品牌（价格带口径、老代码用） */
const brandsOf = x => x.brands || (x.brand ? [x.brand] : []);
const inBrand = (x, b) => brandsOf(x).includes(b);
function setBrands(x, list) { x.brands = [...new Set((list || []).filter(b => BRANDS[b]))]; x.brand = x.brands[0] || ''; }
const TAGS0 = {
  v: 1,
  ingredient: [
    ['虾', '虾|罗氏|胡椒虾|皮皮虾|濑尿虾|基围|虾仁|虾饼|虾滑|虾泥|青虾|膏虾'], ['蟹', '蟹'], ['龙虾', '波龙|龙虾'], ['贝', '贝|扇贝|白贝|黄金贝|鲜贝|圣子|蛏|生蚝|蚝|海瓜子|花甲|蛤|鲍鱼'], ['螺', '螺'],
    ['鱿鱼/墨鱼', '鱿鱼|鱿筒|墨鱼'], ['鱼', '鱼(?!腥)|鲈|黄花|九肚|鱼头|鱼扣|鱼皮|鳝|多宝'], ['鸡', '鸡(?!粉|精|蛋)|窑鸡'], ['鸭', '鸭'], ['鹅', '鹅'],
    ['牛', '牛'], ['猪', '猪|排骨|叉烧|大肠|粉肠|猪肝|五花|肉饼|肉丸|红烧肉|咕噜肉|小炒肉|肉沫|肉末|龙骨|猪红|猪手'], ['蛋', '蛋'], ['豆制品', '豆腐'],
    ['蔬菜', '菜心|油麦|芥兰|胜瓜|丝瓜|南瓜|花菜|茄子|豆角|凉瓜|苦瓜|莴笋|土豆|萝卜|时蔬|秋葵|青菜|韭菜|尖椒'], ['水果', '凤梨|菠萝|椰子|芒果|榴莲|柠檬|金桔'], ['主食', '饭|米粉|河粉|牛河|粉丝|面|粥|米线'], ['饮品甜品', '茶|竹蔗|冰沙|龟苓膏|甘露|苏打|可乐|啤酒']
  ],
  taste: ['咸香', '鲜', '咸鲜', '鲜甜', '甜', '酸甜', '酸辣', '辣', '麻辣', '椒麻', '辣鲜', '蒜香', '胡椒香', '黄油奶香', '清淡', '苦甘', '酸'],
  tasteRe: [['椒麻', '椒麻|藤椒|花椒'], ['麻辣', '麻辣'], ['酸辣', '酸辣|泡椒|酸菜'], ['酸甜', '咕噜|酸甜|凤梨|菠萝|番茄'], ['胡椒香', '胡椒'], ['黄油奶香', '奶油|黄油|牛油'], ['蒜香', '蒜'], ['辣', '辣|香辣|小炒'], ['甜', '蜜汁|叉烧|反沙|冰沙|甜'], ['清淡', '白灼|清蒸|上汤|白切|浸'], ['鲜', '蒸|捞汁|粥|汤']],
  method: ['蒸', '炒', '炸', '煎', '焗', '烤', '啫', '煲', '捞汁', '白灼', '盐焗', '卤', '煮', '炖', '凉拌', '明火锅'],
  methodRe: [['捞汁', '捞'], ['白灼', '白灼'], ['盐焗', '盐焗'], ['啫', '啫'], ['焗', '焗'], ['烤', '烤|窑'], ['煎', '煎'], ['炸', '炸|椒盐|酥|反沙|一口'], ['蒸', '蒸'], ['炒', '炒|爆|小炒'], ['煲', '煲'], ['卤', '卤'], ['炖', '炖|汤'], ['煮', '煮|粥|浸'], ['凉拌', '拌|凉'], ['明火锅', '火锅|明火']],
  cat: ['热菜', '小吃', '凉菜', '蔬菜', '汤', '粥', '主食', '饮品', '甜品', '基础酱料'],
  role: ['君', '臣', '佐', '使'],
  scene: ['下酒', '宵夜', '少人份', '聚餐', '出片', '明火保温'],
  bands: { yes: [25, 38, 68, 118], yj: [25, 38, 68, 118], other: [25, 38, 68, 118] }
};
if (!DB.tags || DB.tags.v !== TAGS0.v) { DB.tags = Object.assign({}, TAGS0, DB.tags && DB.tags.bands ? { bands: DB.tags.bands } : {}); save('tags'); }
const T = () => DB.tags;
const reAny = s => new RegExp(s);
function autoTags(name, extra) {
  const t = String(name || '') + ' ' + String(extra || '');
  const ing = T().ingredient.filter(([k, r]) => reAny(r).test(t)).map(x => x[0]);
  const taste = (T().tasteRe.find(([k, r]) => reAny(r).test(t)) || [])[0];
  const method = (T().methodRe.find(([k, r]) => reAny(r).test(t)) || [])[0];
  let cat = '热菜';
  if (/汤/.test(t)) cat = '汤'; else if (/粥/.test(t)) cat = '粥'; else if (/炒饭|米粉|牛河|河粉|白饭|面$|米线/.test(t)) cat = '主食';
  else if (/茶|竹蔗|苏打|可乐|啤酒|柠乐|柠七|王老吉|维他奶|七喜/.test(t)) cat = '饮品'; else if (/冰沙|龟苓膏|甘露|糖水/.test(t)) cat = '甜品';
  else if (/玉米|凤梨|鱼皮|串串|虾饼|一口|鸭下巴|花生/.test(t)) cat = '小吃'; else if (/拌|凉/.test(t)) cat = '凉菜';
  else if (/菜心|油麦|芥兰|胜瓜|时蔬|南瓜|茄子|豆角|土豆丝|花菜/.test(t) && !/牛|肉|叉烧/.test(t)) cat = '蔬菜';
  return { ing: [...new Set(ing)], taste: taste ? [taste] : [], method: method && !/饮品|甜品/.test(cat) ? [method] : [], cat };
}
function band(price, brand) { if (!price) return '价格未知'; const b = (T().bands[brand] || T().bands.other); const lo = [0, ...b]; for (let i = 0; i < b.length; i++) if (price <= b[i]) return `¥${lo[i] ? lo[i] + 1 : 1}–${b[i]}`; return `¥${b[b.length - 1] + 1}+`; }
function bandList(brand) { const b = (T().bands[brand] || T().bands.other); const out = []; let lo = 1; for (const x of b) { out.push(`¥${lo}–${x}`); lo = x + 1; } out.push(`¥${lo}+`); out.push('价格未知'); return out; }

/* 标准产品（概念）：把各来源的菜名归到同一个「标准名」，用于汇总；可人工改（alias） */
const STRIP = /^(YES[！!]?|也是|粤迹|招牌|王牌|古法|经典|老广|88年|99年|调皮|猛火|生猛|港式|台式|广式|客家|外婆|秘制|秘汁|金不换|豆豉鲮鱼|瑶柱金蒜|金银蒜蓉|蒜蓉粉丝|咸蛋黄|紫苏豉汁|豉汁|姜葱|椒盐|避风塘|黑椒|铁板姜汁|XO酱|OX酱|爽脆|清甜|碎碎蛋|藤椒|香茅|沙姜|白切|白灼|盐焗|蒸巴掌大)+/;
function conceptOf(name) {
  const raw = String(name || '').replace(/[（(].*?[）)]/g, '').replace(/[.。·\s]/g, '').replace(/[！!]/g, '');
  if (DB.alias[raw]) return DB.alias[raw];
  const core = raw.replace(STRIP, '') || raw;
  if (DB.alias[core]) return DB.alias[core];
  return core.length >= 2 ? core : raw;
}

/* ---------- 账号与登录 ---------- */
const sign = s => s + '.' + crypto.createHmac('sha256', KEY).update(s).digest('base64url').slice(0, 32);
const unsign = t => { const i = String(t || '').lastIndexOf('.'); if (i < 0) return null; const s = t.slice(0, i); return sign(s) === t ? s : null; };
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
const ROLE_NAME = { boss: '老板', gm: '总经理', rd: '研发' };
function ensureBoss() { let b = DB.users.find(u => u.role === 'boss'); if (!b) { b = { id: 'u' + crypto.randomBytes(4).toString('hex'), name: '林总', role: 'boss', sv: 1, at: now() }; DB.users.push(b); save('users'); } return b; }
const setupLink = (uid, hours) => `${BASE}setpass?t=${encodeURIComponent(sign(`P|${uid}|${now() + (hours || 24) * 3600e3}`))}`;
function cookieUser(req) {
  const c = String(req.headers.cookie || '').match(/(?:^|;\s*)xrd=([^;]+)/); if (!c) return null;
  const s = unsign(decodeURIComponent(c[1])); if (!s) return null; const [k, uid, exp, sv] = s.split('|'); if (k !== 'S' || +exp < now()) return null;
  const u = DB.users.find(x => x.id === uid); if (!u || u.off || String(u.sv || 1) !== sv) return null; return u;
}
/* 林总 12-14 批量录入：探店菜单（target=brand）和公司总库（target=lib）共用。图片一页一次（PDF 在页面里先转成图）；Excel / Word / 文本整份读。AI 只拆出原文写了的，核对后才入库 */
/* 批量入库（核对后点入库、后台读完自动入库都走这里）。总库：同名已在总库就更新价格/图、补品牌；探店：每道进这个品牌的探店库，菜单原图记一条探店记录 */
function saveLib(by, b) {
const brands = (b.brands || []).filter(k => BRANDS[k]); let n = 0, up = 0;
  const st = ['sale', 'dev', 'ready'].includes(b.status) ? b.status : 'dev';
  for (const d of (b.dishes || []).slice(0, 400)) {
    const name = String(d.name || '').trim().slice(0, 40); if (!name) continue;
    let img = ''; const mm = String(d.crop || '').match(/^data:image\/(jpeg|png|webp);base64,/); if (mm) img = saveFile(Buffer.from(String(d.crop).replace(/^data:[^,]*,/, ''), 'base64'), mm[1] === 'jpeg' ? 'jpg' : mm[1], 'img').f;
    const price = d.price === '' || d.price == null || isNaN(+d.price) ? null : +d.price; const src = String(b.src || '批量录入').slice(0, 40);
    const old = DB.items.find(x => x.src === 'in' && !x.hide && !x.base && x.name === name);
    if (old) { if (price != null) old.price = price; if (img) old.imgs = [img, ...(old.imgs || [])].slice(0, 20); if (brands.length) setBrands(old, [...brandsOf(old), ...brands]); (old.hist = old.hist || []).push({ at: now(), by, what: src + '：更新价格/图/品牌' }); up++; continue; }
    const at = autoTags(name); const x = { id: nid('i'), src: 'in', brand: null, name, rawName: name, price, unit: String(d.unit || '份').slice(0, 10), status: st, concept: conceptOf(name), tags: { ing: at.ing, taste: at.taste, method: at.method, cat: String(d.cat || '').slice(0, 10) || at.cat, role: ['君', '臣', '佐', '使'].includes(d.role) ? d.role : '', scene: [] }, tagsSrc: { other: '按菜名自动' + (d.cat ? '，分类看原文' : '') }, check: d.unsure ? 'AI 读的时候拿不准，核对一下菜名和价格' : '', ai: !!b.ai, imgs: img ? [img] : [], files: b.file ? [String(b.file).slice(0, 40)] : [], at: now(), by, hist: [{ at: now(), by, what: src }] };
    setBrands(x, brands); DB.items.push(x); n++;
  }
  save('items'); log(`${by} 批量录入总库：新增 ${n} 道、更新 ${up} 道`); return { n, up };
}
function saveBrand(by, b) {
const br = DB.brands.find(x => x.id === b.brandId); if (!br) throw new Error('要先选是哪个品牌');
  const pages = (b.pages || []).filter(f => /^img\/[0-9a-f]{16}\.(jpg|png|webp)$/.test(f)).slice(0, 10);
  const v = { id: nid('v'), brandId: br.id, date: today(), store: String(b.store || '').slice(0, 60), city: '', area: '', takeaway: '', menus: pages, source: `上传菜单 ${pages.length} 页`, at: now(), by }; DB.visits.push(v);
  let n = 0, up = 0;
  for (const d of (b.dishes || []).slice(0, 300)) {
    const name = String(d.name || '').trim().slice(0, 40); if (!name) continue;
    let img = ''; const mm = String(d.crop || '').match(/^data:image\/(jpeg|png|webp);base64,/); if (mm) img = saveFile(Buffer.from(String(d.crop).replace(/^data:[^,]*,/, ''), 'base64'), mm[1] === 'jpeg' ? 'jpg' : mm[1], 'img').f;
    const price = d.price === '' || d.price == null || isNaN(+d.price) ? null : +d.price;
    const old = DB.items.find(x => x.src === 'brand' && x.brandId === br.id && !x.hide && x.name === name);
    if (old) { if (price != null) old.price = price; if (d.priceRaw) old.priceRaw = String(d.priceRaw).slice(0, 40); if (img) old.imgs = [img, ...(old.imgs || [])].slice(0, 20); (old.hist = old.hist || []).push({ at: now(), by, what: '上传菜单更新价格/图' }); up++; continue; }
    const at = autoTags(name); const cat = String(d.cat || '').slice(0, 10) || at.cat;
    DB.items.push({ id: nid('i'), src: 'brand', brand: null, brandId: br.id, visitId: v.id, name, rawName: name, price, priceRaw: String(d.priceRaw || '').slice(0, 40), unit: String(d.unit || '份').slice(0, 10), concept: conceptOf(name), tags: { ing: at.ing, taste: at.taste, method: at.method, cat, scene: [] }, tagsSrc: { other: '按菜名自动' + (d.cat ? '，分类看菜单' : '') }, notes: '', check: d.unsure ? 'AI 读的时候拿不准，核对一下菜名和价格' : '', ai: !!b.ai, imgs: img ? [img] : [], menuPage: String(d.page || ''), at: now(), by, hist: [{ at: now(), by, what: '上传菜单录入' }] }); n++;
  }
  save('items', 'visits'); log(`${by} 上传 ${br.name} 菜单 ${pages.length} 页：新增 ${n} 道、更新 ${up} 道`); return { n, up };
}
async function readMenu(b) {
  const lib = b.target === 'lib'; const br = lib ? null : DB.brands.find(x => x.id === b.brandId); if (!lib && !br) throw new Error('要先选是哪个品牌');
  const has = new Set(DB.items.filter(x => !x.hide && (lib ? x.src === 'in' && !x.base : x.src === 'brand' && x.brandId === br.id)).map(x => x.name));
  const who = lib ? '我们自己公司（粤迹）的菜品资料' : `一家餐厅（${br.name}）的菜单`;
  const fields = `"name":"","price":数字或null,"priceRaw":"价格原文","unit":"份/斤/只…","cat":"凉菜/热菜/海鲜/主食/汤/粥/小吃/甜品/饮品…原文看得出才写"${lib ? ',"role":"君/臣/佐/使，原文写了才填"' : ''},"unsure":false`;
  const common = `逐道列出菜名和价格，按原来的顺序。价格照写（含单位或份量，比如 88/斤、半只 68），一道菜有几个价格（大/中/小、半只/一只）就把原文都写进 priceRaw、price 填最便宜的那个数字。${RULE}不是菜的（店名、标语、套餐说明、电话、合计）不要列。`;
  const okBox = v => Array.isArray(v) && v.length === 4 && v.every(n => typeof n === 'number' && n >= 0 && n <= 1000) && v[2] - v[0] >= 30 && v[3] - v[1] >= 30;
  let r, file = null;
  const im = String(b.data || '').match(/^data:(image\/(jpeg|png|webp));base64,/);
  if (im) {
    file = saveFile(Buffer.from(String(b.data).replace(/^data:[^,]*,/, ''), 'base64'), im[2] === 'jpeg' ? 'jpg' : im[2], 'img');
    r = await vision(`这是${who}的照片（菜单、菜品表或产品单）。${common}如果这道菜配了菜品照片，给出照片的位置 box: [左, 上, 右, 下]，用千分比（整张图左上角是 0,0，右下角是 1000,1000）；没有照片就不写 box。输出 JSON：{"dishes":[{${fields},"box":[0,0,0,0]}],"warn":["看不清的地方"]}`, [b.data]);
  } else if (b.file && b.file.data) {
    const ext = String(b.file.name || '').toLowerCase().split('.').pop(); const buf = Buffer.from(String(b.file.data).replace(/^data:[^,]*,/, ''), 'base64'); let text = '';
    if (ext === 'xlsx') { const { readXlsx } = require('../lib/xlsx'); text = readXlsx(buf).filter(row => row && row.some(c => String(c || '').trim())).slice(0, 600).map(row => row.map(c => String(c == null ? '' : c).trim()).join('\t')).join('\n'); }
    else if (ext === 'docx') text = docxText(buf);
    else if (ext === 'csv' || ext === 'txt') text = buf.toString('utf8');
    else throw new Error('这种文件读不了：Excel 要 .xlsx（老的 .xls 请另存为 .xlsx），Word 要 .docx，PDF 和照片直接选就行');
    text = text.slice(0, 40000); if (!text.trim()) throw new Error('文件里没读到字');
    file = saveFile(buf, ext, 'doc');
    r = await llmJSON(`下面是${who}（从 ${ext === 'xlsx' ? 'Excel 表格，每行一行、格子之间用制表符隔开' : ext === 'docx' ? 'Word 文档' : '文本文件'}读出来的文字）。${common}输出 JSON：{"dishes":[{${fields}}],"warn":["拿不准的地方"]}\n\n${text}`, '你是餐饮公司的资料整理员，只整理原文，不编造。');
  } else throw new Error('没收到文件');
  const dishes = (r.dishes || []).filter(d => d && d.name).slice(0, 400).map(d => ({ name: String(d.name).trim().slice(0, 40), price: d.price == null || d.price === '' || isNaN(+d.price) ? null : +d.price, priceRaw: String(d.priceRaw || '').slice(0, 40), unit: String(d.unit || '份').slice(0, 10), cat: String(d.cat || '').slice(0, 10), role: lib && ['君', '臣', '佐', '使'].includes(d.role) ? d.role : '', box: im && okBox(d.box) ? d.box : null, unsure: !!d.unsure, exists: has.has(String(d.name).trim()) }));
  return { file: file ? file.f : '', dishes, warn: (r.warn || []).map(String).slice(0, 10) };
}
/* 后台读（林总 12-14：传完就能关窗口；一页菜多的要读一两分钟，网页连着等会被网关断掉）。一次只跑一份，服务器重启后接着读 */
let JOB_RUN = false, CV = undefined;
async function cropSrv(rel, box) { /* 按 AI 给的千分比位置从菜单原图裁菜图（服务器上有 @napi-rs/canvas；没有就不裁） */
  if (CV === undefined) { try { CV = require('@napi-rs/canvas'); } catch (e) { CV = null; log('没有 canvas，后台读菜单不裁菜图'); } }
  if (!CV || !box) return '';
  try { const im = await CV.loadImage(fs.readFileSync(path.join(UP, rel))); const x = box[0] / 1000 * im.width, y = box[1] / 1000 * im.height, w = (box[2] - box[0]) / 1000 * im.width, h = (box[3] - box[1]) / 1000 * im.height; const k = Math.min(1, 600 / Math.max(w, h)); const c = CV.createCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); c.getContext('2d').drawImage(im, x, y, w, h, 0, 0, c.width, c.height); return 'data:image/jpeg;base64,' + c.toBuffer('image/jpeg', 82).toString('base64'); } catch (e) { return ''; }
}
async function jobKick() {
  if (JOB_RUN) return; JOB_RUN = true;
  try {
    for (;;) {
      const j = DB.jobs.find(x => x.state === 'queue' || x.state === 'run'); if (!j) break;
      j.state = 'run'; save('jobs');
      while (j.done < j.items.length) {
        const it = j.items[j.done];
        try {
          const buf = fs.readFileSync(path.join(UP, it.f)); const b = { target: j.target, brandId: j.brandId };
          if (it.img) b.data = 'data:image/' + (it.f.endsWith('.png') ? 'png' : it.f.endsWith('.webp') ? 'webp' : 'jpeg') + ';base64,' + buf.toString('base64'); else b.file = { name: it.label, data: buf.toString('base64') };
          const r = await readMenu(b);
          r.dishes.forEach(d => j.rows.push(Object.assign(d, { page: it.img ? it.f : '', label: it.label })));
          r.warn.forEach(w => j.warns.push(it.label + '：' + w));
        } catch (e) { j.warns.push(it.label + ' 没读出来：' + String(e.message).slice(0, 120)); }
        j.done++; save('jobs');
      }
      /* 林总 12-14：读完直接入库，不用再点确认；拿不准的在卡片上标「待核对」 */
      if (j.rows.length) {
        try {
          const dishes = []; for (const d of j.rows) dishes.push(Object.assign({}, d, { crop: d.box && d.page ? await cropSrv(d.page, d.box) : '' }));
          const pages = j.items.filter(x => x.img).map(x => x.f);
          const r = j.target === 'lib' ? saveLib(j.by, { dishes, brands: j.brands, status: j.status, file: (j.items[0] || {}).f || '', src: '批量录入（' + j.items.map(x => x.label).join('、').slice(0, 30) + '）', ai: 1 }) : saveBrand(j.by, { brandId: j.brandId, store: j.store, pages, dishes, ai: 1 });
          j.n = r.n; j.up = r.up; j.unsure = j.rows.filter(d => d.unsure).length; j.state = 'saved';
        } catch (e) { j.state = 'fail'; j.warns.push('入库没成功：' + String(e.message).slice(0, 120)); }
      } else j.state = 'fail';
      j.end = now(); save('jobs');
      log(`后台读完 ${j.label}：读出 ${j.rows.length} 道${j.state === 'saved' ? `，新增 ${j.n}、更新 ${j.up}` : ''}${j.warns.length ? '，' + j.warns.length + ' 条提示' : ''}`);
    }
  } catch (e) { log('后台读菜单出错：' + e.message); }
  JOB_RUN = false;
}
setTimeout(() => { DB.jobs = (DB.jobs || []).filter(j => now() - j.at < 30 * 86400e3).slice(-100); DB.jobs.forEach(j => { if (j.state === 'done') j.state = 'run'; }); /* 上一版读完要人点入库的，改成接着自动入库 */ jobKick(); }, 3000);
const FAIL = new Map();
const canMoney = u => u && (u.role === 'boss' || u.role === 'gm');
const canEdit = u => !!u; /* 三个角色都能录、能改资料（不做审批） */
const canStatus = u => u && (u.role === 'boss' || u.role === 'gm'); /* 上架/下架只老板和李总 */
/* 收入类字段：研发看不到。递归去掉，覆盖详情、搜索、导出、历史版本和 AI 返回 */
const MONEY_KEY = /^(inc|income|revenue|yinc|amt30|sales_amt|营收|收入)$/i;
function scrub(o, u) { if (canMoney(u) || o == null || typeof o !== 'object') return o; if (Array.isArray(o)) return o.map(x => scrub(x, u)); const r = {}; for (const k in o) { if (MONEY_KEY.test(k)) continue; r[k] = scrub(o[k], u); } return r; }

/* ---------- 种子数据：第一次启动时导入（只导一次，记在 meta） ---------- */
function seed() {
  if (!DB.meta.seedYes) {
    try {
      const S = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'yes-menu.json'), 'utf8'));
      for (const d of S.dishes) {
        if (DB.items.some(x => x.src === 'in' && x.brand === 'yes' && x.name === d.name)) continue;
        const at = autoTags(d.name);
        const cat = d.cat0 === '现制茶饮' ? '饮品' : d.cat0 === '生鲜蔬菜' ? '蔬菜' : d.cat0 === '经典主食' ? '主食' : /汤/.test(d.name) ? '汤' : /粥/.test(d.name) ? '粥' : at.cat;
        const tasteMap = { '咸香': '咸香', '鲜': '鲜', '咸鲜': '咸鲜', '鲜甜': '鲜甜', '甜': '甜', '辣': '辣', '辣鲜': '辣鲜', '酸辣': '酸辣', '酸': '酸', '苦甜': '苦甘' };
        DB.items.push({ id: nid('i'), src: 'in', brand: 'yes', name: d.name, rawName: d.name, price: d.price || null, unit: '份', concept: conceptOf(d.name),
          tags: { ing: at.ing, taste: d.taste ? [tasteMap[d.taste] || d.taste] : at.taste, method: at.method, cat, role: d.role || '', scene: [] }, tagsSrc: { taste: '营销部分类表', role: '营销部分类表', other: '按菜名自动' },
          status: d.status === 'stop' ? 'stop' : 'sale', statusNote: d.status === 'stop' ? '营销部分类表标为下架（待确认）' : '', cat0: d.cat0,
          perf: d.perf, perfMeta: S.meta, at: now(), by: '系统导入', hist: [{ at: now(), by: '系统', what: '从营销部分类表 + 全年数据导入' }] });
      }
      DB.meta.seedYes = now(); save('items', 'meta'); log('导入也是大排档菜品', S.dishes.length, '道');
    } catch (e) { log('导入也是大排档菜品出错：' + e.message); }
  }
  if (!DB.meta.seedVisit) {
    try {
      const S = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'visits-1209.json'), 'utf8'));
      for (const b of S.brands) {
        let br = DB.brands.find(x => x.name === b.name);
        if (!br) { br = { id: nid('b'), name: b.name, positioning: b.positioning, avg: null, signature: '', notes: '', at: now(), by: '系统导入' }; DB.brands.push(br); }
        const v = { id: nid('v'), brandId: br.id, date: '2026-12-09', store: b.store, city: b.city, area: b.area, takeaway: b.takeaway.join('\n'), source: S.source, at: now(), by: '系统导入' }; DB.visits.push(v);
        for (const d of b.dishes) { const at = autoTags(d.name, d.notes); DB.items.push({ id: nid('i'), src: 'brand', brand: null, brandId: br.id, visitId: v.id, name: d.name, rawName: d.name, price: d.price || null, unit: d.unit || '份', concept: conceptOf(d.name), tags: { ing: at.ing, taste: at.taste, method: at.method, cat: at.cat, scene: [] }, tagsSrc: { other: '按菜名和记录自动' }, notes: d.notes, idea: d.idea, at: now(), by: '系统导入' }); }
      }
      DB.meta.seedVisit = now(); save('brands', 'visits', 'items', 'meta'); log('导入 12/9 探店', S.brands.length, '家');
    } catch (e) { log('导入探店出错：' + e.message); }
  }
}

/* ---------- 全网（爆品库）：从主进程只读拿，每小时同步一次 ---------- */
let WEB = rj('web.json', { at: 0, items: [], posts: 0 });
async function mainGet(p) { const r = await fetch(MAIN + p, { headers: { 'x-rd-secret': ISEC }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('主程序 HTTP ' + r.status); return r.json(); }
async function syncWeb() {
  if (!ISEC) return;
  try {
    const all = []; let off = 0, total = 1;
    while (off < total && off < 20000) { const j = await mainGet(`/rd-int/bp/q?n=120&off=${off}&sort=heat`); if (!j.ok) throw new Error(j.error || '爆品库没返回'); total = j.total; all.push(...j.items); off += 120; if (!j.items.length) break; }
    /* 款 = 同一家店（或同一作者）的同一个主产品；篇 = 帖子 */
    const M = new Map();
    for (const x of all) {
      const t = x.t || {}; const prod = (t.prods || [])[0]; if (!prod) continue; const shop = String((x.ai && x.ai.shop) || x.poi || '').trim();
      const key = prod + '|' + (shop || '作者:' + (x.author || '')); let k = M.get(key);
      if (!k) { k = { id: 'w' + crypto.createHash('md5').update(key).digest('hex').slice(0, 12), src: 'web', name: prod + (shop ? '（' + shop + '）' : ''), rawName: prod, shop, city: t.city || '', cat0: t.cat || '', price: null, posts: [], likes: 0, collects: 0 }; M.set(key, k); }
      k.posts.push({ id: x.id, title: x.title, url: x.url, likes: x.likes || 0, collects: x.collects || 0, plat: x.platform || 'xhs', file: (x.files || [])[0] || '', time: x.time || 0 });
      k.likes += x.likes || 0; k.collects += x.collects || 0;
      const pr = x.ai && x.ai.price; if (pr && !k.price) { const m = String(pr).match(/(\d+(\.\d+)?)/); if (m) { k.price = +m[1]; k.priceRaw = String(pr).slice(0, 20); } }
    }
    const items = [...M.values()].map(k => { const at = autoTags(k.rawName); return Object.assign(k, { concept: conceptOf(k.rawName), tags: { ing: at.ing, taste: at.taste, method: at.method, cat: at.cat, scene: [] }, tagsSrc: { other: '按产品名自动' }, posts: k.posts.sort((a, b) => (b.likes + b.collects) - (a.likes + a.collects)).slice(0, 12), nPosts: k.posts.length }); });
    WEB = { at: now(), items, posts: all.length }; wj('web.json', WEB); log(`同步爆品库：${all.length} 篇帖子，${items.length} 款产品`);
  } catch (e) { log('同步爆品库没成功：' + e.message); }
}

/* ---------- 搜索与筛选 ---------- */
const DIMS = ['src', 'brand', 'ing', 'taste', 'method', 'cat', 'band', 'role', 'status', 'scene'];
const SRC_NAME = { in: '内部', brand: '品牌探店', web: '全网' };
const STATUS_NAME = { dev: '研发中', ready: '待上架', sale: '在售', stop: '下架' };
const INTERNAL_ONLY = new Set(['role', 'status']);
function allItems() { return DB.items.filter(x => !x.hide && !x.base).concat(WEB.items); }
function valsOf(x, dim) {
  const t = x.tags || {};
  switch (dim) {
    case 'src': return [x.src];
    case 'brand': return x.src === 'in' ? brandsOf(x) : [];
    case 'ing': return t.ing || [];
    case 'taste': return t.taste || [];
    case 'method': return t.method || [];
    case 'cat': return t.cat ? [t.cat] : [];
    case 'band': return [band(x.price, x.src === 'in' ? (x.brand || 'yes') : 'other')];
    case 'role': return x.src === 'in' && t.role ? [t.role] : [];
    case 'status': return x.src === 'in' ? [x.status || 'sale'] : [];
    case 'scene': return t.scene || [];
  }
  return [];
}
function search(q, u) {
  const f = {}; for (const d of DIMS) { const v = q.get(d); if (v) f[d] = v.split(','); }
  const brandSel = q.get('b') || 'all'; /* 顶上的品牌切换：内部菜只看这个品牌；全网、探店不分品牌 */
  const kw = String(q.get('q') || '').trim().split(/\s+/).filter(Boolean);
  let L = allItems().filter(x => x.src !== 'in' || brandSel === 'all' || inBrand(x, brandSel)); /* all ＝ 总库 */
  const prodSel = String(q.get('prod') || ''); if (prodSel) L = L.filter(x => x.src === 'web' && x.rawName === prodSel); /* 全网：点进某个产品 */
  if (kw.length) L = L.filter(x => { const s =[x.name, x.rawName, x.concept, x.shop, x.city, x.notes, x.idea, (x.tags && Object.values(x.tags).flat().join(' ')) || '', x.src === 'web' ? (x.posts || []).map(p => p.title).join(' ') : ''].join(' '); return kw.every(w => s.includes(w)); });
  const pass = (x, skip) => { for (const d in f) { if (d === skip) continue; if (INTERNAL_ONLY.has(d) && x.src !== 'in') return false; const vs = valsOf(x, d); if (!f[d].some(v => vs.includes(v))) return false; } return true; };
  const facets = {};
  for (const d of DIMS) { const C = {}; for (const x of L) if (pass(x, d)) for (const v of valsOf(x, d)) C[v] = (C[v] || 0) + 1; facets[d] = C; }
  const R = L.filter(x => pass(x));
  const cnt = { in: 0, brand: 0, web: 0, webPosts: 0 }; R.forEach(x => { cnt[x.src]++; if (x.src === 'web') cnt.webPosts += x.nPosts || 0; });
  const src = q.get('tab') || ''; const sort = q.get('sort') || '';
  let out = src ? R.filter(x => x.src === src) : R;
  const heat = x => x.src === 'web' ? (x.likes + x.collects * 2) : x.src === 'in' ? ((x.perf && x.perf.pen) || 0) * 1e4 : 0;
  out = out.slice().sort((a, b) => sort === 'price' ? (a.price || 1e9) - (b.price || 1e9) : sort === 'new' ? (b.at || 0) - (a.at || 0) : (a.src !== b.src ? 'in brand web'.indexOf(a.src) - 'in brand web'.indexOf(b.src) : heat(b) - heat(a)));
  /* 同名汇总：标准名下三个来源各几个 */
  const G = {}; R.forEach(x => { const c = x.concept || x.name; const g = G[c] || (G[c] = { concept: c, in: 0, brand: 0, web: 0, posts: 0 }); g[x.src]++; if (x.src === 'web') g.posts += x.nPosts || 0; });
  const groups = Object.values(G).filter(g => (g.in > 0) + (g.brand > 0) + (g.web > 0) >= 2 || g.in + g.brand + g.web >= 3).sort((a, b) => (b.in + b.brand + b.web) - (a.in + a.brand + a.web)).slice(0, 12);
  const off = +q.get('off') || 0; const n = Math.min(+q.get('n') || 60, 200);
  const notes = Object.keys(f).filter(d => INTERNAL_ONLY.has(d)).length ? ['「君臣佐使」「状态」只对内部菜有效，选了之后全网和探店的结果不显示'] : [];
  return scrub({ ok: true, total: R.length, cnt, facets, groups, notes, items: out.slice(off, off + n).map(x => card(x)), web: { at: WEB.at, posts: WEB.posts, items: WEB.items.length }, bands: bandList(brandSel === 'all' ? 'yes' : brandSel) }, u);
}
/* 全网按产品看（照爆品库「按产品」）：同一个产品的各家店并成一块，带封面图 */
function webProds(q) {
  const kw = String(q.get('q') || '').trim().split(/\s+/).filter(Boolean); const cat = q.get('cat') || '';
  const M = new Map();
  for (const x of WEB.items) {
    const s = [x.rawName, x.shop, x.city, x.cat0, (x.posts || []).map(p => p.title).join(' ')].join(' ');
    if (kw.length && !kw.every(w => s.includes(w))) continue;
    let g = M.get(x.rawName); if (!g) { g = { prod: x.rawName, cat: x.cat0 || '其他', shops: 0, posts: 0, likes: 0, collects: 0, cities: {}, cover: null, cv: -1 }; M.set(x.rawName, g); }
    g.shops++; g.posts += x.nPosts || 0; g.likes += x.likes || 0; g.collects += x.collects || 0; if (x.city) g.cities[x.city] = (g.cities[x.city] || 0) + 1;
    for (const p of x.posts || []) if (p.file && p.likes + p.collects > g.cv) { g.cv = p.likes + p.collects; g.cover = { id: p.id, file: p.file }; }
  }
  const all = [...M.values()]; const cats = {}; all.forEach(g => { cats[g.cat] = (cats[g.cat] || 0) + 1; });
  const L = all.filter(g => !cat || g.cat === cat).sort((a, b) => (b.likes + b.collects * 2) - (a.likes + a.collects * 2));
  const off = +q.get('off') || 0, n = Math.min(+q.get('n') || 60, 200);
  return { ok: true, total: L.length, cats, at: WEB.at, posts: WEB.posts, items: L.slice(off, off + n).map(({ cv, cities, ...g }) => Object.assign(g, { cities: Object.entries(cities).sort((a, b) => b[1] - a[1]).slice(0, 3).map(c => c[0]) })) };
}
function card(x) {
  const c = { id: x.id, src: x.src, name: x.name, concept: x.concept, price: x.price, priceRaw: x.priceRaw, unit: x.unit, tags: x.tags, brand: x.brand, brands: x.src === 'in' ? brandsOf(x) : undefined, status: x.status, band: band(x.price, x.src === 'in' ? (x.brand || 'yes') : 'other') };
  if (x.src === 'in') { const p = x.perf || {}; c.perf = p.yq != null ? { avg: p.avg, pen: p.pen, ptrend: p.ptrend, rf_rate: p.rf_rate, zrate: p.zrate } : null; c.hasRecipe = !!DB.recipes[x.id]; c.img = (x.imgs || [])[0] || ''; }
  if (x.check) c.check = x.check;
  if (x.src === 'brand') { const b = DB.brands.find(y => y.id === x.brandId); c.brandName = b ? b.name : ''; c.notes = x.notes; c.img = (x.imgs || [])[0] || ''; }
  if (x.src === 'web') { c.shop = x.shop; c.city = x.city; c.nPosts = x.nPosts; c.likes = x.likes; c.collects = x.collects; c.top = (x.posts || [])[0] || null; }
  return c;
}

/* ---------- 配方版本 ---------- */
const recOf = id => DB.recipes[id] || (DB.recipes[id] = { versions: [] });
function diffRec(a, b) {
  if (!a) return ['第一版'];
  const names = r => { const c = {}; (r.groups || []).forEach(g => (g.rows || []).forEach(x => { c[x.n] = (c[x.n] || 0) + 1; })); return c; };
  const NA = names(a), NB = names(b);
  const flat = (r, N) => { const m = {}; (r.groups || []).forEach((g, gi) => (g.rows || []).forEach(x => { const dupN = N[x.n] > 1 || (NA[x.n] || 0) + (NB[x.n] || 0) > 2; let k = dupN ? `${x.n}（${g.g}）` : x.n; while (m[k]) k += ' '; m[k] = x; })); return m; };
  const A = flat(a, NA), B = flat(b, NB), out = [];
  for (const k in B) { const x = A[k], y = B[k]; const fy = (y.q != null ? y.q + (y.u || '') : (y.raw || '')); if (!x) out.push(`加了 ${k} ${fy}`); else { const fx = (x.q != null ? x.q + (x.u || '') : (x.raw || '')); if (fx !== fy) out.push(`${k} ${fx || '—'} → ${fy || '—'}`); if (x.ref && y.ref && x.ref.v !== y.ref.v) out.push(`${k} 引用改成第 ${y.ref.v} 版`); } }
  for (const k in A) if (!B[k]) out.push(`去掉 ${k}`);
  if ((a.steps || '') !== (b.steps || '')) out.push('改了制作步骤');
  if ((a.std || '') !== (b.std || '')) out.push('改了出品标准');
  if (JSON.stringify(a.basis || {}) !== JSON.stringify(b.basis || {})) out.push('改了制作基准');
  if (JSON.stringify(a.cost || {}) !== JSON.stringify(b.cost || {})) out.push('改了成本');
  return out.length ? out : ['没有改动'];
}
function addVersion(itemId, d, u, src) {
  const R = recOf(itemId); const prev = R.versions[R.versions.length - 1];
  const v = { v: R.versions.length + 1, at: now(), by: u ? u.name : '系统', src: src || '页面录入',
    basis: { portions: d.basis && d.basis.portions || '', yield: d.basis && d.basis.yield || '', unit: d.basis && d.basis.unit || '' },
    groups: (d.groups || []).map(g => ({ g: String(g.g || '配料').slice(0, 30), rows: (g.rows || []).filter(r => r && r.n).map(r => { const o = { n: String(r.n).slice(0, 40) }; if (r.q !== '' && r.q != null && !isNaN(+r.q)) o.q = +r.q; if (r.u) o.u = String(r.u).slice(0, 10); if (r.raw) o.raw = String(r.raw).slice(0, 40); if (r.note) o.note = String(r.note).slice(0, 300); if (r.cost != null && r.cost !== '') o.cost = +r.cost; if (r.ref && r.ref.id) o.ref = { id: r.ref.id, v: +r.ref.v || 1 }; if (r.unsure) o.unsure = true; return o; }) })),
    steps: String(d.steps || '').slice(0, 20000), std: String(d.std || '').slice(0, 5000), cost: d.cost && d.cost.amt !== '' && d.cost.amt != null ? { amt: +d.cost.amt, per: String(d.cost.per || '').slice(0, 30), date: d.cost.date || today(), scope: String(d.cost.scope || '').slice(0, 100) } : null,
    files: (d.files || []).slice(0, 30), note: String(d.note || '').slice(0, 1000), warn: (d.warn || []).slice(0, 20) };
  v.diff = diffRec(prev, v);
  R.versions.push(v); save('recipes');
  const it = DB.items.find(x => x.id === itemId); if (it) { (it.hist = it.hist || []).push({ at: now(), by: v.by, what: `配方第 ${v.v} 版：${v.diff.slice(0, 4).join('；')}` }); save('items'); }
  return v;
}

/* ---------- AI：文字、看图、语音 ---------- */
const USE = (kind, model, n) => { DB.usage.push({ at: now(), kind, model, n }); if (DB.usage.length > 20000) DB.usage = DB.usage.slice(-15000); save('usage'); };
async function llmJSON(prompt, sys, models) {
  const tries = []; for (const m of models || ['qwen-plus', 'deepseek-v4.1-flash']) { if (QK) tries.push([DASH, QK, m]); }
  if (DK) tries.push(['https://api.deepseek.com', DK, 'deepseek-chat']);
  let last = '';
  for (const [b, k, m] of tries) {
    try {
      const r = await fetch(b + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k }, signal: AbortSignal.timeout(120000), body: JSON.stringify({ model: m, temperature: 0.1, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: sys || '你是餐饮研发助理，只输出 JSON。' }, { role: 'user', content: prompt }] }) });
      const j = await r.json(); if (!r.ok) { last = (j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status; continue; }
      USE('text', m, (j.usage && j.usage.total_tokens) || 0);
      const s = String(j.choices[0].message.content || '').replace(/^```(json)?|```$/g, '').trim(); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
    } catch (e) { last = e.message; }
  }
  throw new Error('AI 整理没成功：' + String(last).slice(0, 120));
}
let VL_OK = '';
async function vision(prompt, dataUrls) {
  if (!QK) throw new Error('服务器上没有千问的 key');
  let last = ''; const errs = [];
  /* 12-14 线上报 Model not exist：照主程序看截图那套，一个模型用不了就换下一个，记住用通的那个 */
  const VL = [VL_OK, 'qwen3-vl-plus', 'qwen-vl-max', 'qwen-vl-max-latest', 'qwen2.5-vl-72b-instruct', 'qwen3-vl-flash', 'qwen-vl-plus'].filter((m, i, l) => m && l.indexOf(m) === i);
  for (const m of VL) {
    try {
      const r = await fetch(DASH + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + QK }, signal: AbortSignal.timeout(150000), body: JSON.stringify({ model: m, temperature: 0.1, max_tokens: 8000, messages: [{ role: 'user', content: [...dataUrls.map(u => ({ type: 'image_url', image_url: { url: u } })), { type: 'text', text: prompt }] }] }) });
      const j = await r.json(); if (!r.ok) { last = (j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status; errs.push(m + '：' + String(last).slice(0, 60)); if (r.status === 401 || r.status === 429 || /Arrearage|quota|InvalidApiKey|欠费|额度/i.test(String(last))) break; continue; }
      if (VL_OK !== m) { VL_OK = m; log('[看图] 用 ' + m + (errs.length ? '（前面用不了：' + errs.join('；') + '）' : '')); }
      USE('vision', m, (j.usage && j.usage.total_tokens) || 0);
      const s = String(j.choices[0].message.content || ''); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
    } catch (e) { last = e.message; }
  }
  log('[看图] 全部模型都没成功：' + errs.join('；').slice(0, 400)); throw new Error('看图没成功：' + String(last).slice(0, 120));
}
/* 语音转文字：百炼 qwen3-asr-flash（录完再转）。先走兼容接口，不行再走原生接口。context 放这道菜的配料名，帮它听准厨房里的叫法 */
async function asr(buf, mime, context, secs) {
  if (!QK) throw new Error('服务器上没有千问的 key');
  const fmt = /mp4|m4a|aac/.test(mime) ? 'mp4' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'webm';
  const dataUrl = `data:${mime || 'audio/webm'};base64,` + buf.toString('base64');
  const errs = [];
  try {
    const r = await fetch(DASH + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + QK }, signal: AbortSignal.timeout(120000), body: JSON.stringify({ model: 'qwen3-asr-flash', stream: false, messages: [{ role: 'system', content: [{ type: 'text', text: context || '' }] }, { role: 'user', content: [{ type: 'input_audio', input_audio: { data: dataUrl, format: fmt } }] }], asr_options: { language: 'zh', enable_itn: true } }) });
    const j = await r.json(); if (r.ok && j.choices) { USE('asr', 'qwen3-asr-flash', Math.round(secs || 0)); return String(j.choices[0].message.content || '').trim(); }
    errs.push((j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status);
  } catch (e) { errs.push(e.message); }
  try {
    const r = await fetch('https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + QK }, signal: AbortSignal.timeout(120000), body: JSON.stringify({ model: 'qwen3-asr-flash', input: { messages: [{ role: 'system', content: [{ text: context || '' }] }, { role: 'user', content: [{ audio: dataUrl }] }] }, parameters: { asr_options: { language: 'zh', enable_itn: true } } }) });
    const j = await r.json(); const c = j.output && j.output.choices && j.output.choices[0].message.content; if (r.ok && c) { USE('asr', 'qwen3-asr-flash', Math.round(secs || 0)); return (Array.isArray(c) ? c.map(x => x.text || '').join('') : String(c)).trim(); }
    errs.push((j.message || j.code) || 'HTTP ' + r.status);
  } catch (e) { errs.push(e.message); }
  throw new Error('语音转文字没成功：' + errs.join(' / ').slice(0, 200));
}
const RULE = '规则：只提取原文里写了（或说了）的信息，不要编、不要补全常识；用量的单位照原文写（克、毫升、个、勺、斤都照写，不要换算成克）；数字或单位听不清、看不清的，在该行加 "unsure": true；原文没写的字段留空。';
const RECIPE_SHAPE = '{"name":"菜名","basis":{"portions":"制作基准，例如 1 份 / 10 份备料 / 一批酱，原文没写留空","yield":"成品产量，没写留空","unit":""},"groups":[{"g":"分组名，如 调味粉类/调味酱类/油类/料头/主辅料","rows":[{"n":"配料名","q":数字或null,"u":"单位","raw":"不是数字时照抄原文","cost":"这一项花多少钱（元），原文说了才写，比如「一只乳鸽成本 18 块」→ 18","note":"备注","unsure":false}]}],"steps":"制作步骤原文","std":"出品标准（装盘、份量、温度等），没写留空","cost":{"amt":数字或null,"per":"每份/每批","scope":"包含哪些成本"},"prices":[{"n":"原材料名","amt":"多少钱（元）","q":"多少量，比如 500","u":"单位，比如 克/斤/只/瓶"}],"warn":["哪里看不清、哪里缺信息"]}';
/* 林总 12-14：原材料单价（多少钱 / 多少量），配方里按用量自动算每项成本 */
function setPrice(p, by) {
  const n = String(p.n || '').trim().slice(0, 30); const amt = +p.amt; if (!n || !(amt >= 0) || p.amt === '' || p.amt == null) return null;
  const q = +p.q > 0 ? +p.q : 1; const u = String(p.u || '').trim().slice(0, 8) || '份';
  let x = DB.prices.find(y => y.n === n); if (!x) { x = { id: nid('pr'), n, hist: [] }; DB.prices.push(x); }
  if (x.amt !== amt || x.q !== q || x.u !== u) { if (x.amt != null) x.hist = [...(x.hist || []), { amt: x.amt, q: x.q, u: x.u, at: x.at, by: x.by }].slice(-20); x.amt = amt; x.q = q; x.u = u; x.at = now(); x.by = by; }
  return x;
}
/* 研发项目状态（林总 12-14：每道菜标 未开始 / 研发中 / 试菜中 / 已完成） */
const PJ_ST = { todo: '未开始', doing: '研发中', trial: '试菜中', done: '已完成', pause: '暂停', drop: '不做了' };
function pjStatusOf(t) { t = String(t || ''); if (/通过|完成|定稿|上线/.test(t)) return 'done'; if (/试菜|试吃|测试/.test(t)) return 'trial'; if (/暂停|搁置/.test(t)) return 'pause'; if (/不做|放弃|取消|淘汰/.test(t)) return 'drop'; if (/研发|进行|在做/.test(t)) return 'doing'; if (/未开始|没开始|待/.test(t) || !t.trim()) return 'todo'; return 'doing'; }
async function pjParse(file) {
  const ext = String(file.name || '').toLowerCase().split('.').pop(); const buf = Buffer.from(String(file.data || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (ext === 'xlsx') {
    const { readXlsx } = require('../lib/xlsx'); const rows = readXlsx(buf).map(r => (r || []).map(c => String(c == null ? '' : c).trim()));
    const hi = rows.findIndex(r => r.some(c => /^(菜品|菜名|产品|品名|菜品名称)$/.test(c)));
    if (hi >= 0) { /* 有表头的照表头认列，不过 AI，一行不漏 */
      const H = rows[hi]; const col = re => H.findIndex(c => re.test(c));
      const C = { seq: col(/^序号|^编号/), cat: col(/分类|品类|类别/), name: col(/^(菜品|菜名|产品|品名|菜品名称)$/), price: col(/单价|售价|价格$/), note: col(/特点|工艺|描述|说明|做法/), statusRaw: col(/状态/), progress: col(/进度/), adjust: col(/原因|调整|意见|问题|备注/), band: col(/价格带/) };
      let cat = ''; const out = [];
      for (const r of rows.slice(hi + 1)) {
        const g = k => C[k] >= 0 ? r[C[k]] || '' : ''; if (C.cat >= 0 && g('cat')) cat = g('cat'); const name = g('name'); if (!name) continue;
        let pg = g('progress').replace('%', ''); pg = pg === '' || isNaN(+pg) ? null : (+pg <= 1 ? +pg * 100 : +pg);
        out.push({ seq: g('seq'), cat, name, price: g('price'), note: g('note'), statusRaw: g('statusRaw'), status: pjStatusOf(g('statusRaw')), progress: pg, adjust: g('adjust'), band: g('band') });
      }
      const title = rows.slice(0, hi).map(r => r.filter(Boolean).join(' ')).filter(Boolean).join('｜').slice(0, 200);
      return { rows: out, title, how: '按表头读' };
    }
    var text = rows.filter(r => r.some(Boolean)).slice(0, 600).map(r => r.join('\t')).join('\n');
  } else if (ext === 'docx') text = docxText(buf); else if (ext === 'csv' || ext === 'txt') text = buf.toString('utf8');
  else throw new Error('读不了这种文件：Excel 要 .xlsx（老的 .xls 另存为 .xlsx），Word 要 .docx');
  if (!String(text || '').trim()) throw new Error('文件里没读到字');
  const r = await llmJSON(`下面是餐厅的菜品研发进度资料。逐道菜列出：序号、分类、菜名、单价（照原文）、产品和工艺特点、研发状态原文、试菜进度（百分数，原文是 0.9 就写 90，没写留空）、不通过原因或调整方向、价格带。${RULE}输出 JSON：{"rows":[{"seq":"","cat":"","name":"","price":"","note":"","statusRaw":"","progress":null,"adjust":"","band":""}],"title":"资料标题"}\n\n${String(text).slice(0, 30000)}`, '你是餐饮公司的资料整理员，只整理原文，不编造。');
  return { rows: (r.rows || []).filter(x => x && x.name).map(x => Object.assign(x, { status: pjStatusOf(x.statusRaw) })), title: String(r.title || '').slice(0, 200), how: 'AI 整理' };
}
async function aiRecipeFromText(text, cur) {
  const ctx = cur ? `\n这道菜当前版本的配料（口述里只说了改动的部分，没提到的配料沿用当前版本，照原样带上）：${JSON.stringify(cur.groups)}\n当前步骤：${String(cur.steps || '').slice(0, 1500)}` : '';
  const r = await llmJSON(`把下面的研发记录整理成配方 JSON。${RULE}${ctx}\n成本：原文说了某样东西花多少钱，写进那一行的 cost（元）；原文说了原材料的单价（比如「盐 500 克 2 块」「乳鸽一只 18 块」），另外写进 prices。说的是一类东西的总价（比如「盐这些调味料大概 2 块 8」），就单独一行（名字照原话，比如「调味料（盐等）」）只写 cost，不编用量。\n输出格式：${RECIPE_SHAPE}\n另外加一个字段 "changes": ["这次口述/文字里明确说到的改动，一条一句"]。\n\n原文：\n${String(text).slice(0, 12000)}`);
  if (Array.isArray(r.prices) && r.prices.length) { r.pricesSaved = r.prices.map(p => setPrice(p, 'AI 从口述整理')).filter(Boolean).map(x => x.n); if (r.pricesSaved.length) save('prices'); }
  return r;
}

/* ---------- 文件 ---------- */
function saveFile(buf, ext, kind) { const h = crypto.createHash('sha1').update(buf).digest('hex'); const name = h.slice(0, 16) + '.' + (ext || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 5); const dir = path.join(UP, kind || 'misc'); fs.mkdirSync(dir, { recursive: true }); const p = path.join(dir, name); if (!fs.existsSync(p)) fs.writeFileSync(p, buf); return { f: (kind || 'misc') + '/' + name, sha: h, size: buf.length }; }
const dup = sha => DB.inbox.find(x => x.sha === sha && x.status !== 'drop');

/* ---------- 每天备份（数据库 JSON；附件只增不改，单独留着） ---------- */
function backup() {
  try {
    const d = today(); const dir = path.join(BK, d); if (fs.existsSync(dir)) return; fs.mkdirSync(dir, { recursive: true });
    for (const k in COLS) { const f = path.join(D, k + '.json'); if (fs.existsSync(f)) fs.copyFileSync(f, path.join(dir, k + '.json')); }
    const ok = Object.keys(COLS).every(k => { const f = path.join(dir, k + '.json'); if (!fs.existsSync(f)) return true; try { JSON.parse(fs.readFileSync(f, 'utf8')); return true; } catch (e) { return false; } });
    fs.writeFileSync(path.join(dir, 'CHECK.txt'), (ok ? '能读回' : '有文件读不回') + ' ' + new Date().toISOString());
    const all = fs.readdirSync(BK).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort(); for (const x of all.slice(0, -14)) fs.rmSync(path.join(BK, x), { recursive: true, force: true });
    log('备份完成', d, ok ? '（校验能读回）' : '（有文件读不回！）');
  } catch (e) { log('备份出错：' + e.message); }
}

/* ---------- HTTP ---------- */
const zlib = require('zlib');
function send(req, res, code, body, type, extra) {
  const h = Object.assign({ 'content-type': type || 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, extra || {});
  let b = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  if (b.length > 1400 && /json|html|javascript|text/.test(h['content-type']) && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) { b = zlib.gzipSync(b); h['content-encoding'] = 'gzip'; }
  res.writeHead(code, h); res.end(b);
}
const J = (req, res, v, code) => send(req, res, code || 200, JSON.stringify(v));
async function body(req, max) { const ch = []; let n = 0; for await (const c of req) { n += c.length; if (n > (max || 30e6)) throw new Error('文件太大（超过 ' + Math.round((max || 30e6) / 1e6) + 'MB）'); ch.push(c); } return Buffer.concat(ch); }
const jbody = async (req, max) => JSON.parse((await body(req, max)).toString('utf8') || '{}');
const PAGE = () => fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const LOGIN = (msg, setp, who) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>研发中台</title><link rel=stylesheet href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;700;900&display=swap"><style>body{font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;background:radial-gradient(1200px 600px at 50% -10%,#12234080,transparent 70%),#070d18;color:#e6edf7;color-scheme:dark;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}form{background:#0d1626;border:1px solid #1e2c45;border-top:3px solid #4cc9f0;padding:28px;border-radius:14px;width:320px;box-shadow:0 30px 80px -20px #000}h1{font-size:13px;font-weight:900;letter-spacing:.08em;margin:0 0 6px}h1 b{color:#4cc9f0}p{color:#8b9bb4;font-size:13px;margin:0 0 18px}input{width:100%;box-sizing:border-box;padding:12px;margin:6px 0;border:1px solid #1e2c45;background:#111d31;color:#e6edf7;border-radius:8px;font-size:15px}input:focus{outline:none;border-color:#4cc9f099}button{width:100%;padding:12px;margin-top:10px;background:#4cc9f0;color:#04121c;font-weight:700;border:0;border-radius:8px;font-size:15px;cursor:pointer}.e{color:#ff6b6b;font-size:13px}</style><form method=post><h1>粤迹 <b>研发中台</b></h1><p>${setp ? (who ? `给「<b style=color:#4cc9f0>${String(who.name).replace(/[<>&]/g, '')}（${ROLE_NAME[who.role] || ''}）</b>」这个账号设置登录名和密码${who.role === 'boss' ? '<br><span style=color:#ff6b6b>这是林总本人的老板账号，不是林总请不要设置；李总、荣哥的账号由林总在中台「设置」里单独开</span>' : ''}` : '第一次使用：设置你的登录名和密码') : '也是大排档 · 粤迹'}</p>${msg ? `<div class=e>${msg}</div>` : ''}<input name=user placeholder="登录名" autocomplete=username required><input name=pw type=password placeholder="密码${setp ? '（至少 8 位）' : ''}" autocomplete=${setp ? 'new-password' : 'current-password'} required>${setp ? '<input name=pw2 type=password placeholder="再输一次密码" required>' : ''}<button>${setp ? '保存并登录' : '登录'}</button></form>`;
const form = b => Object.fromEntries(new URLSearchParams(b.toString('utf8')));
const setCookie = u => `xrd=${encodeURIComponent(sign(`S|${u.id}|${now() + 14 * 86400e3}|${u.sv || 1}`))}; Path=${BASE}; HttpOnly; Secure; SameSite=Lax; Max-Age=${14 * 86400}`;

const server = http.createServer(async (req, res) => {
  try {
    const u0 = new URL(req.url, 'http://x'); let p = u0.pathname; if (p.startsWith('/cockpit/rd')) p = p.slice('/cockpit/rd'.length) || '/'; const q = u0.searchParams;
    /* 主进程拿设置链接、看状态（只认内部口令） */
    if (p.startsWith('/int/')) { if (!ISEC || req.headers['x-rd-secret'] !== ISEC) return J(req, res, { ok: false }, 403); if (p === '/int/bosslink') return J(req, res, { ok: true, link: setupLink(ensureBoss().id, +q.get('h') || 6), hasPass: !!ensureBoss().hash }); if (p === '/int/status') return J(req, res, { ok: true, items: DB.items.length, web: WEB.items.length, users: DB.users.length }); return J(req, res, { ok: false }, 404); }
    if (p === '/setpass') {
      const s = unsign(q.get('t') || ''); const [k, uid, exp] = (s || '').split('|'); const u = DB.users.find(x => x.id === uid);
      if (k !== 'P' || !u || +exp < now() || (u.usedTok || []).includes(q.get('t'))) return send(req, res, 403, LOGIN('链接已过期或已经用过了，请找林总重新发一个'), 'text/html; charset=utf-8');
      if (req.method === 'POST') { const b = form(await body(req, 4000)); const login = String(b.user || '').trim().slice(0, 30); if (!login) return send(req, res, 200, LOGIN('登录名不能空', 1, u), 'text/html; charset=utf-8'); if (String(b.pw).length < 8) return send(req, res, 200, LOGIN('密码至少 8 位', 1, u), 'text/html; charset=utf-8'); if (b.pw !== b.pw2) return send(req, res, 200, LOGIN('两次密码不一样', 1, u), 'text/html; charset=utf-8'); if (DB.users.some(x => x.login === login && x.id !== u.id)) return send(req, res, 200, LOGIN('这个登录名有人用了', 1, u), 'text/html; charset=utf-8'); u.login = login; u.salt = crypto.randomBytes(8).toString('hex'); u.hash = hashPw(b.pw, u.salt); u.sv = (u.sv || 1) + 1; (u.usedTok = u.usedTok || []).push(q.get('t')); u.usedTok = u.usedTok.slice(-5); save('users'); log(`${u.name} 设置了密码`); return send(req, res, 302, '', 'text/plain', { location: BASE, 'set-cookie': setCookie(u) }); }
      return send(req, res, 200, LOGIN('', 1, u), 'text/html; charset=utf-8');
    }
    if (p === '/login') {
      if (req.method === 'POST') { const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0]; const fl = FAIL.get(ip) || { n: 0, t: now() }; if (fl.n >= 5 && now() - fl.t < 15 * 60e3) return send(req, res, 429, LOGIN('输错太多次，15 分钟后再试'), 'text/html; charset=utf-8'); const b = form(await body(req, 4000)); const u = DB.users.find(x => x.login && x.login === String(b.user || '').trim() && !x.off); if (!u || !u.hash || hashPw(b.pw, u.salt) !== u.hash) { FAIL.set(ip, { n: fl.n + 1, t: now() }); return send(req, res, 200, LOGIN('登录名或密码不对'), 'text/html; charset=utf-8'); } FAIL.delete(ip); return send(req, res, 302, '', 'text/plain', { location: BASE, 'set-cookie': setCookie(u) }); }
      return send(req, res, 200, LOGIN(''), 'text/html; charset=utf-8');
    }
    if (p === '/logout') return send(req, res, 302, '', 'text/plain', { location: BASE + 'login', 'set-cookie': `xrd=; Path=${BASE}; Max-Age=0` });
    const me = cookieUser(req);
    if (!me) { if (p.startsWith('/api/')) return J(req, res, { ok: false, error: '请先登录', login: true }, 401); return send(req, res, 302, '', 'text/plain', { location: BASE + 'login' }); }
    if (p === '/' || p === '/index.html') return send(req, res, 200, PAGE().replace('/*ME*/', 'window.ME=' + JSON.stringify({ id: me.id, name: me.name, login: me.login || '', role: me.role, roleName: ROLE_NAME[me.role], money: canMoney(me), status: canStatus(me) }) + ';'), 'text/html; charset=utf-8');
    if (p.startsWith('/f/')) { /* 附件：要登录才能看 */ const rel = decodeURIComponent(p.slice(3)); if (!/^[a-z]+\/[0-9a-f]{16}\.[a-z0-9]{1,5}$/.test(rel)) return send(req, res, 404, 'not found', 'text/plain'); const fp = path.join(UP, rel); if (!fs.existsSync(fp)) return send(req, res, 404, 'not found', 'text/plain'); const ext = rel.split('.').pop(); const ty = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', webm: 'audio/webm', mp4: 'audio/mp4', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }[ext] || 'application/octet-stream'; return send(req, res, 200, fs.readFileSync(fp), ty, { 'cache-control': 'private, max-age=2592000' }); }
    if (p.startsWith('/webimg/')) { /* 全网帖子的图：经主进程只读拿 */ const m = p.match(/^\/webimg\/([0-9a-f]{24}|dy\d{8,25})\/(\d+\.(?:jpg|png|webp))$/); if (!m || !ISEC) return send(req, res, 404, 'x', 'text/plain'); const r = await fetch(`${MAIN}/rd-int/bp/img/${m[1]}/${m[2]}?w=360`, { headers: { 'x-rd-secret': ISEC } }); if (!r.ok) return send(req, res, 404, 'x', 'text/plain'); return send(req, res, 200, Buffer.from(await r.arrayBuffer()), r.headers.get('content-type') || 'image/jpeg', { 'cache-control': 'private, max-age=2592000' }); }
    if (!p.startsWith('/api/')) return send(req, res, 404, 'not found', 'text/plain');
    const a = p.slice(5); const POST = req.method === 'POST';
    const R = v => J(req, res, scrub(v, me));
    try {
      if (a === 'search') return J(req, res, search(q, me));
      if (a === 'webprods') return R(webProds(q));
      if (a === 'brandset' && POST) { /* 从总库选菜放进某个品牌 / 从品牌拿掉（不删菜，菜还在总库） */
        const b = await jbody(req, 1e6); if (!BRANDS[b.brand]) throw new Error('没有这个品牌'); let n = 0;
        for (const id of (b.ids || []).slice(0, 500)) { const x = DB.items.find(y => y.id === id && y.src === 'in'); if (!x || inBrand(x, b.brand) === !!b.on) continue; setBrands(x, b.on ? [...brandsOf(x), b.brand] : brandsOf(x).filter(k => k !== b.brand)); (x.hist = x.hist || []).push({ at: now(), by: me.name, what: (b.on ? '放进 ' : '从 ') + BRANDS[b.brand] + (b.on ? '' : ' 拿掉（还在总库）') }); n++; }
        save('items'); return R({ ok: true, n });
      }
      if (a === 'websearch') { /* 全网搜：先搜爆品库里已经收到的帖子（只读）；搜不到可以让插件去小红书/抖音搜这个词 */
        const kw = String(q.get('q') || '').trim().slice(0, 40); if (!kw) return R({ ok: true, items: [] });
        const j = await mainGet('/rd-int/bp/q?' + new URLSearchParams({ q: kw, n: String(Math.min(+q.get('n') || 60, 120)), off: String(+q.get('off') || 0), sort: q.get('sort') || 'heat' })); if (!j.ok) throw new Error(j.error || '爆品库没返回');
        const picked = new Set(DB.picks.map(p => p.id));
        return R({ ok: true, total: j.total, items: (j.items || []).map(x => ({ id: x.id, title: x.title, url: x.url, plat: x.platform || 'xhs', type: x.type, likes: x.likes || 0, collects: x.collects || 0, comments: x.comments || 0, file: (x.files || [])[0] || '', prod: ((x.t || {}).prods || [])[0] || '', cat: (x.t || {}).cat || '', city: (x.t || {}).city || '', shop: String((x.ai && x.ai.shop) || x.poi || ''), price: (x.ai && x.ai.price) || '', time: x.time || 0, picked: picked.has(x.id) })) });
      }
      if (a === 'webkw' && POST) { /* 让插件去小红书/抖音搜这个词：排进爆品库「手动词」，优先搜，次数照爆品库原来的慢节奏，不加量 */
        const b = await jbody(req, 1e5); const kw = String(b.kw || '').trim().slice(0, 30); if (!kw) throw new Error('关键词没写');
        const r = await fetch(MAIN + '/rd-int/bp/kw', { method: 'POST', headers: { 'x-rd-secret': ISEC, 'content-type': 'application/json' }, body: JSON.stringify({ kw }), signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => ({ ok: false })); if (!j.ok) throw new Error(j.error || '爆品库没接住');
        log(me.name + ' 让插件去搜：' + kw); return R({ ok: true });
      }
      if (a === 'weblink' && POST) { /* 贴小红书/抖音链接：交给爆品库「放一篇好帖子进来」，插件打开读 */
        const b = await jbody(req, 1e5); const r = await fetch(MAIN + '/rd-int/bp/add?who=' + encodeURIComponent(me.name), { method: 'POST', headers: { 'x-rd-secret': ISEC, 'content-type': 'application/json' }, body: JSON.stringify({ text: String(b.text || '').slice(0, 5000), why: String(b.why || '研发中台加入').slice(0, 200) }), signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => ({ ok: false })); if (!j.ok) throw new Error(j.error || '爆品库没接住');
        return R(Object.assign({ ok: true }, j));
      }
      if (a === 'menuread' && POST) { const b = await jbody(req, 25e6); return R(Object.assign({ ok: true }, await readMenu(b))); }
      if (a === 'menujob' && POST) { /* 交给后台读：页面把图片（PDF 已转成图）和 Excel/Word 一次交上来，马上返回 */
        const b = await jbody(req, 25e6); let j0 = null; /* 一份一份传（一次传太大会被网关拒）：第一次建，带 id 往里加，go=1 开始读 */
        if (b.id) { j0 = DB.jobs.find(x => x.id === b.id && x.uid === me.id && x.state === 'up'); if (!j0) throw new Error('这份已经开始读了，或者找不到了'); }
        const lib = j0 ? j0.target === 'lib' : b.target === 'lib'; const br = lib ? null : DB.brands.find(x => x.id === (j0 ? j0.brandId : b.brandId)); if (!lib && !br) throw new Error('要先选是哪个品牌');
        const items = [];
        for (const p of (b.pages || []).slice(0, 10)) { const m = String(p.data || '').match(/^data:image\/(jpeg|png|webp);base64,/); if (!m) continue; items.push({ img: 1, label: String(p.label || '图').slice(0, 60), f: saveFile(Buffer.from(String(p.data).replace(/^data:[^,]*,/, ''), 'base64'), m[1] === 'jpeg' ? 'jpg' : m[1], 'img').f }); }
        for (const x of (b.files || []).slice(0, 10)) { const ext = String(x.name || '').toLowerCase().split('.').pop(); if (!['xlsx', 'docx', 'csv', 'txt'].includes(ext)) continue; items.push({ label: String(x.name).slice(0, 60), f: saveFile(Buffer.from(String(x.data || '').replace(/^data:[^,]*,/, ''), 'base64'), ext, 'doc').f }); }
        if (j0) { j0.items.push(...items); if (j0.items.length > 20) j0.items = j0.items.slice(0, 20); if (b.go) { j0.state = 'queue'; j0.label = j0.label.replace(/（\d+ 份）$/, '') + `（${j0.items.length} 份）`; } save('jobs'); if (b.go) jobKick(); return R({ ok: true, id: j0.id }); }
        if (!items.length) throw new Error('没收到能读的文件');
        const j = { id: nid('j'), target: lib ? 'lib' : 'brand', brandId: br ? br.id : '', store: String(b.store || '').slice(0, 60), brands: (b.brands || []).filter(k => BRANDS[k]), status: b.status === 'sale' && !canStatus(me) ? 'dev' : String(b.status || '').slice(0, 8), label: (lib ? '公司总库' : br.name) + (b.store ? ' · ' + String(b.store).slice(0, 30) : '') + `（${items.length} 份）`, items, done: 0, rows: [], warns: [], state: b.go ? 'queue' : 'up', at: now(), by: me.name, uid: me.id };
        DB.jobs.push(j); save('jobs'); jobKick(); return R({ ok: true, id: j.id, wait: DB.jobs.filter(x => x.state === 'queue' || x.state === 'run').length });
      }
      if (a === 'jobs' && !POST) { const mine = j => j.uid === me.id || canStatus(me); const all = q.get('all') === '1'; return R({ ok: true, jobs: DB.jobs.filter(j => mine(j) && j.state !== 'up' && j.state !== 'gone' && (all || (!j.seen && (j.state === 'queue' || j.state === 'run' || now() - (j.end || j.at) < 3 * 86400e3)))).slice(-30).reverse().map(j => ({ id: j.id, label: j.label, state: j.state, done: j.done, total: j.items.length, read: j.rows.length, n: j.n || 0, up: j.up || 0, unsure: j.unsure || 0, warns: j.warns.length, target: j.target, brandId: j.brandId, at: j.at, end: j.end, by: j.by })) }); }
      if (a === 'job' && !POST) { const j = DB.jobs.find(x => x.id === q.get('id')); if (!j || (j.uid !== me.id && !canStatus(me))) throw new Error('找不到这份'); return R({ ok: true, job: j }); }
      if (a === 'jobend' && POST) { const b = await jbody(req, 4000); const j = DB.jobs.find(x => x.id === b.id); if (j && (j.uid === me.id || canStatus(me))) { j.seen = 1; if (b.saved) j.state = 'saved'; save('jobs'); } return R({ ok: true }); }
      if (a === 'libsave' && POST) { const b = await jbody(req, 40e6); if (b.status === 'sale' && !canStatus(me)) throw new Error('只有林总和李总能直接录成「在售」'); return R(Object.assign({ ok: true }, saveLib(me.name, b))); }
      if (a === 'menusave' && POST) { const b = await jbody(req, 40e6); return R(Object.assign({ ok: true }, saveBrand(me.name, b))); }
      if (a === 'prices' && !POST) return R({ ok: true, items: DB.prices.slice().sort((a, b) => a.n.localeCompare(b.n, 'zh')) });
      if (a === 'price' && POST) { const b = await jbody(req, 1e5); if (b.del) { DB.prices = DB.prices.filter(x => x.id !== b.del); save('prices'); log(`${me.name} 删了原料价格`); return R({ ok: true }); } if (b.id && b.n) { const x = DB.prices.find(y => y.id === b.id); if (x && x.n !== String(b.n).trim()) x.n = String(b.n).trim().slice(0, 30); } const x = setPrice(b, me.name); if (!x) throw new Error('名字和价格都要填'); save('prices'); return R({ ok: true, item: x }); }
      if (a === 'pricesay' && POST) { /* 说一段 / 贴一段价格，AI 拆成一条条存 */ const b = await jbody(req, 1e5); const t = String(b.text || '').trim(); if (!t) throw new Error('没有内容'); const r = await llmJSON(`下面是餐厅原材料价格（口述或文字）。逐样列出：原材料名、多少钱（元）、多少量、单位。比如「盐 500 克 2 块」→ {"n":"盐","amt":2,"q":500,"u":"克"}；「乳鸽一只 18」→ {"n":"乳鸽","amt":18,"q":1,"u":"只"}；「花生油一桶 5 升 98 块」→ {"n":"花生油","amt":98,"q":5,"u":"升"}。${RULE}没说量的 q 写 1、u 写「份」并加 "unsure": true。输出 JSON：{"prices":[{"n":"","amt":0,"q":1,"u":"","unsure":false}]}\n\n${t.slice(0, 6000)}`); const saved = (r.prices || []).map(p => setPrice(p, me.name)).filter(Boolean); save('prices'); return R({ ok: true, items: saved, unsure: (r.prices || []).filter(p => p.unsure).map(p => p.n) }); }
      if (a === 'recipetext' && POST) { /* 配方编辑页里说一段 / 打一段：AI 按当前表格整理成新的配方（没说的沿用），价格顺手存进价格表 */ const b = await jbody(req, 2e6); const r = await aiRecipeFromText(String(b.text || ''), b.cur && b.cur.groups ? b.cur : null); return R({ ok: true, recipe: r }); }
      if (a === 'pjrecipes' && !POST) { const pj = DB.projects.find(x => x.id === q.get('id')); if (!pj) throw new Error('找不到这个研发'); return R({ ok: true, versions: recOf('p:' + pj.id).versions }); }
      if (a === 'pjrecipe' && POST) { /* 研发过程中的第 1、2、3… 版配方（存在 recipes['p:研发id']），定稿时选一版进产品档案 */ const b = await jbody(req, 2e6); const pj = DB.projects.find(x => x.id === b.id); if (!pj) throw new Error('找不到这个研发'); const v = addVersion('p:' + pj.id, b.recipe || {}, me, b.src || '页面录入'); pj.log.push({ at: now(), by: me.name, what: `配方第 ${v.v} 版${v.diff && v.diff.length ? '：' + v.diff.slice(0, 4).join('；') : ''}${v.note ? '（' + v.note + '）' : ''}` }); pj.up = now(); save('projects'); return R({ ok: true, v }); }
      if (a === 'picks' && !POST) return R({ ok: true, items: DB.picks });
      if (a === 'pick' && POST) { /* 加入 / 移出「我们的全网爆品库」 */
        const b = await jbody(req, 1e5);
        if (b.del) { DB.picks = DB.picks.filter(p => p.id !== b.del); save('picks'); return R({ ok: true }); }
        const p = b.post || {}; if (!/^([0-9a-f]{24}|dy\d{8,25})$/.test(String(p.id || ''))) throw new Error('帖子编号不对');
        if (!DB.picks.some(y => y.id === p.id)) { const k = ['title', 'url', 'plat', 'type', 'file', 'prod', 'cat', 'city', 'shop', 'price']; const o = { id: p.id }; k.forEach(f => { o[f] = String(p[f] || '').slice(0, 300); }); ['likes', 'collects', 'comments', 'time'].forEach(f => { o[f] = +p[f] || 0; }); Object.assign(o, { note: String(b.note || '').slice(0, 500), by: me.name, at: now() }); DB.picks.unshift(o); }
        else if (b.note !== undefined) DB.picks.find(y => y.id === p.id).note = String(b.note).slice(0, 500);
        save('picks'); return R({ ok: true });
      }
      if (a === 'dict') return R({ ok: true, tags: { ing: T().ingredient.map(x => x[0]), taste: T().taste, method: T().method, cat: T().cat, role: T().role, scene: T().scene }, bands: T().bands, brands: BRANDS, srcName: SRC_NAME, statusName: STATUS_NAME, alias: DB.alias });
      if (a === 'item' && !POST) {
        const id = q.get('id'); const x = DB.items.find(y => y.id === id) || WEB.items.find(y => y.id === id); if (!x) return R({ ok: false, error: '没有这道菜' });
        const out = Object.assign({}, x, { brands: x.src === 'in' ? brandsOf(x) : undefined, band: band(x.price, x.src === 'in' ? (x.brand || 'yes') : 'other') });
        if (x.src === 'in') { const rr = DB.recipes[x.id]; out.recipe = rr ? rr.versions : []; out.projects = DB.projects.filter(pj => pj.finalItem === x.id || (pj.refs || []).includes(x.id)).map(pj => ({ id: pj.id, name: pj.name, status: pj.status })); }
        if (x.src === 'brand') { out.brandObj = DB.brands.find(b => b.id === x.brandId) || null; out.visit = DB.visits.find(v => v.id === x.visitId) || null; }
        /* 同一个标准名下的其他产品 */
        const c = x.concept; out.same = allItems().filter(y => y.id !== x.id && y.concept === c).slice(0, 40).map(card);
        return R({ ok: true, item: out });
      }
      if (a === 'item' && POST) { /* 新建或修改一道菜的资料（不含配方；配方走 recipe） */
        const b = await jbody(req, 1e6); let x = b.id ? DB.items.find(y => y.id === b.id) : null;
        if (!x) { if (!b.name) throw new Error('菜名不能空'); const src = b.src === 'brand' ? 'brand' : 'in'; x = { id: nid('i'), src, brand: null, brandId: b.brandId || null, visitId: b.visitId || null, name: '', rawName: String(b.name).slice(0, 40), status: src === 'in' ? (b.base ? 'sale' : 'dev') : undefined, base: !!b.base, at: now(), by: me.name, hist: [] }; if (src === 'in') setBrands(x, b.brands || (b.brand ? [b.brand] : [])); DB.items.push(x); }
        else if (b.brands && x.src === 'in') { const old = brandsOf(x).map(k => BRANDS[k]).join('、') || '只在总库'; setBrands(x, b.brands); (x.hist = x.hist || []).push({ at: now(), by: me.name, what: `用在哪些品牌：${old} → ${brandsOf(x).map(k => BRANDS[k]).join('、') || '只在总库'}` }); }
        if (b.status && b.status !== x.status) { if (!canStatus(me) && !(b.status === 'ready')) throw new Error('上架、下架只有林总和李总能改'); (x.hist = x.hist || []).push({ at: now(), by: me.name, what: `状态 ${STATUS_NAME[x.status] || '—'} → ${STATUS_NAME[b.status]}${b.statusNote ? '：' + b.statusNote : ''}` }); x.status = b.status; x.statusNote = String(b.statusNote || '').slice(0, 300); }
        for (const k of ['name', 'price', 'unit', 'notes', 'idea', 'std', 'spec']) if (b[k] !== undefined) x[k] = k === 'price' ? (b.price === '' || b.price == null ? null : +b.price) : String(b[k]).slice(0, 3000);
        if (!x.name) x.name = x.rawName;
        if (b.tags) { x.tags = Object.assign(x.tags || {}, b.tags); x.tagsSrc = Object.assign(x.tagsSrc || {}, { hand: me.name + ' ' + today() }); }
        if (!x.tags) { const at = autoTags(x.name, x.notes); x.tags = { ing: at.ing, taste: at.taste, method: at.method, cat: b.base ? '基础酱料' : at.cat, role: '', scene: [] }; x.tagsSrc = { other: '按菜名自动' }; }
        if (b.concept !== undefined) { const c = String(b.concept).trim(); if (c) { DB.alias[x.rawName.replace(/[（(].*?[）)]/g, '')] = c; save('alias'); } x.concept = c || conceptOf(x.rawName); } else if (!x.concept) x.concept = conceptOf(x.rawName);
        if (b.imgs) x.imgs = b.imgs.slice(0, 20);
        if (x.check && (b.checked || b.name !== undefined || b.price !== undefined)) { delete x.check; (x.hist = x.hist || []).push({ at: now(), by: me.name, what: '核对过了' }); } /* AI 录入拿不准的：人改过名字/价格或点「没问题」就去掉「待核对」 */
        if (b.hide !== undefined) { x.hide = b.hide ? now() : undefined; (x.hist = x.hist || []).push({ at: now(), by: me.name, what: b.hide ? '删除（藏起来，可以放回来）' : '放回来' }); }
        save('items'); return R({ ok: true, id: x.id });
      }
      if (a === 'img' && POST) { /* 给一道菜（内部菜、探店菜）传图，传的这张当首图；del=文件 去掉一张 */
        const b = await jbody(req, 15e6); const x = DB.items.find(y => y.id === b.id && (y.src === 'in' || y.src === 'brand')); if (!x) throw new Error('没有这道菜');
        if (b.del) { x.imgs = (x.imgs || []).filter(f => f !== b.del); (x.hist = x.hist || []).push({ at: now(), by: me.name, what: '去掉一张图' }); save('items'); return R({ ok: true, imgs: x.imgs }); }
        const mime = String(b.data || '').match(/^data:(image\/(jpeg|png|webp));base64,/); if (!mime) throw new Error('只能传 jpg / png / webp 图片');
        const buf = Buffer.from(String(b.data).replace(/^data:[^,]*,/, ''), 'base64'); if (buf.length > 10e6) throw new Error('图片太大');
        const file = saveFile(buf, mime[2] === 'jpeg' ? 'jpg' : mime[2], 'img');
        x.imgs = [file.f, ...(x.imgs || []).filter(f => f !== file.f)].slice(0, 20); (x.hist = x.hist || []).push({ at: now(), by: me.name, what: '传了一张图（当首图）' }); save('items');
        return R({ ok: true, imgs: x.imgs });
      }
      if (a === 'recipe' && POST) { const b = await jbody(req, 2e6); const x = DB.items.find(y => y.id === b.id && y.src === 'in'); if (!x) throw new Error('只有内部菜能存配方'); const v = addVersion(x.id, b.recipe || {}, me, b.src); return R({ ok: true, v }); }
      if (a === 'trash' && !POST) { /* 删掉的菜（其实是藏起来的），可以放回来 */ const src = q.get('src') === 'brand' ? 'brand' : 'in'; return R({ ok: true, items: DB.items.filter(x => x.hide && !x.base && x.src === src).sort((a, b) => b.hide - a.hide).slice(0, 300).map(x => Object.assign(card(x), { hideAt: x.hide, hideBy: ((x.hist || []).filter(h => /藏起来|删除/.test(h.what)).pop() || {}).by || '' })) }); }
      if (a === 'bases') return R({ ok: true, items: DB.items.filter(x => x.base && !x.hide && (q.get('b') === 'all' || !q.get('b') || x.brand === q.get('b'))).map(x => ({ id: x.id, name: x.name, brand: x.brand, versions: (DB.recipes[x.id] || { versions: [] }).versions.map(v => ({ v: v.v, at: v.at, basis: v.basis })) })) });
      if (a === 'brands' && !POST) return R({ ok: true, brands: DB.brands.map(b => ({ ...b, visits: DB.visits.filter(v => v.brandId === b.id).sort((x, y) => (y.date || '').localeCompare(x.date || '')), dishes: DB.items.filter(x => x.src === 'brand' && x.brandId === b.id && !x.hide).map(card) })) });
      if (a === 'brand' && POST) { const b = await jbody(req, 1e6); let br = b.id ? DB.brands.find(x => x.id === b.id) : null; if (!br) { if (!b.name) throw new Error('品牌名不能空'); br = { id: nid('b'), at: now(), by: me.name }; DB.brands.push(br); } for (const k of ['name', 'positioning', 'avg', 'signature', 'notes', 'audience']) if (b[k] !== undefined) br[k] = String(b[k]).slice(0, 2000); save('brands'); return R({ ok: true, id: br.id }); }
      if (a === 'vphoto' && POST) { /* 探店记录加照片 / 去掉一张（12-14） */ const b = await jbody(req, 20e6); const v = DB.visits.find(x => x.id === b.id); if (!v) throw new Error('找不到这次探店'); v.photos = v.photos || []; if (b.del) v.photos = v.photos.filter(f => f !== b.del); else for (const d of (b.photos || []).slice(0, 30)) { const f = saveFile(Buffer.from(String(d).replace(/^data:[^,]*,/, ''), 'base64'), 'jpg', 'img').f; if (!v.photos.includes(f)) v.photos.push(f); } save('visits'); return R({ ok: true, photos: v.photos }); }
      if (a === 'visit' && POST) { const b = await jbody(req, 1e6); let v = b.id ? DB.visits.find(x => x.id === b.id) : null; if (!v) { if (!b.brandId) throw new Error('要先选品牌'); v = { id: nid('v'), brandId: b.brandId, at: now(), by: me.name }; DB.visits.push(v); } for (const k of ['date', 'store', 'city', 'area', 'takeaway', 'menu', 'experience']) if (b[k] !== undefined) v[k] = String(b[k]).slice(0, 5000); save('visits'); return R({ ok: true, id: v.id }); }
      if (a === 'projects' && !POST) return R({ ok: true, items: DB.projects.filter(x => q.get('b') === 'all' || !q.get('b') || x.brand === q.get('b')).sort((x, y) => (y.up || y.at) - (x.up || x.at)).map(pj => ({ ...pj, refCards: (pj.refs || []).map(id => { const x = DB.items.find(y => y.id === id) || WEB.items.find(y => y.id === id); return x ? card(x) : { id, name: '（已不在库里）' }; }) })) });
      if (a === 'pjparse' && POST) { /* 林总 12-14：导入研发进度表（Excel / Word），先拆出来给页面核对 */ const b = await jbody(req, 25e6); return R(Object.assign({ ok: true }, await pjParse(b.file || {}))); }
      if (a === 'pjimport' && POST) { /* 核对后导入：同品牌同名的研发更新，没有的新建（一道菜一个研发项目） */
        const b = await jbody(req, 4e6); if (!BRANDS[b.brand]) throw new Error('要选给哪个品牌'); let n = 0, up = 0;
        for (const r of (b.rows || []).slice(0, 500)) {
          const name = String(r.name || '').trim().slice(0, 40); if (!name) continue;
          let pj = DB.projects.find(x => x.brand === b.brand && x.name === name && x.status !== 'drop'); const isNew = !pj;
          if (!pj) { pj = { id: nid('p'), name, brand: b.brand, status: 'todo', refs: [], log: [], at: now(), by: me.name }; DB.projects.push(pj); n++; } else up++;
          for (const k of ['cat', 'price', 'note', 'adjust', 'band', 'seq']) if (r[k] != null && String(r[k]).trim() !== '') pj[k] = String(r[k]).trim().slice(0, 2000);
          if (b.store) pj.store = String(b.store).slice(0, 60);
          if (r.progress != null && r.progress !== '' && !isNaN(+r.progress)) pj.progress = Math.max(0, Math.min(100, Math.round(+r.progress)));
          const st = PJ_ST[r.status] ? r.status : pjStatusOf(r.statusRaw);
          if (st && st !== pj.status) { if (!isNew) pj.log.push({ at: now(), by: me.name, what: `状态改成「${PJ_ST[st]}」（导入研发表）` }); pj.status = st; }
          pj.log.push({ at: now(), by: me.name, what: (isNew ? '从研发表导入' : '研发表更新') + (b.src ? '：' + String(b.src).slice(0, 40) : '') + (r.adjust ? '｜' + String(r.adjust).slice(0, 200) : '') }); pj.up = now();
        }
        save('projects'); log(`${me.name} 导入研发表：新建 ${n}、更新 ${up}`); return R({ ok: true, n, up });
      }
      if (a === 'project' && POST) {
        const b = await jbody(req, 1e6); let pj = b.id ? DB.projects.find(x => x.id === b.id) : null;
        if (!pj) { if (!b.name) throw new Error('名字不能空'); if (!BRANDS[b.brand]) throw new Error('要选给哪个品牌做'); pj = { id: nid('p'), status: 'doing', refs: [], log: [], at: now(), by: me.name }; DB.projects.push(pj); }
        for (const k of ['name', 'brand', 'owner', 'note', 'cat', 'price', 'adjust', 'band', 'store', 'seq']) if (b[k] !== undefined) pj[k] = String(b[k]).slice(0, 2000);
        if (b.progress !== undefined) pj.progress = b.progress === '' || b.progress == null ? null : Math.max(0, Math.min(100, Math.round(+b.progress)));
        if (b.addRef) { if (!pj.refs.includes(b.addRef)) pj.refs.push(b.addRef); }
        if (b.delRef) pj.refs = pj.refs.filter(x => x !== b.delRef);
        if (b.status && b.status !== pj.status) { if (!PJ_ST[b.status]) throw new Error('状态不对'); pj.log.push({ at: now(), by: me.name, what: `状态改成「${PJ_ST[b.status]}」` + (b.why ? '：' + b.why : '') }); pj.status = b.status; }
        pj.up = now();
        if (b.say) pj.log.push({ at: now(), by: me.name, what: String(b.say).slice(0, 1000) });
        if (b.finalize) { /* 定稿：新菜建档（待上架），老菜生成新版本；不自动变在售 */
          let x = b.finalize.itemId ? DB.items.find(y => y.id === b.finalize.itemId && y.src === 'in') : null;
          if (!x) { const at = autoTags(pj.name); x = { id: nid('i'), src: 'in', brand: pj.brand, name: pj.name, rawName: pj.name, price: null, unit: '份', concept: conceptOf(pj.name), tags: { ing: at.ing, taste: at.taste, method: at.method, cat: at.cat, role: '', scene: [] }, tagsSrc: { other: '按菜名自动' }, status: 'ready', at: now(), by: me.name, hist: [{ at: now(), by: me.name, what: `研发项目「${pj.name}」定稿，建档（待上架）` }] }; DB.items.push(x); save('items'); }
          if (b.finalize.recipe) addVersion(x.id, b.finalize.recipe, me, '研发定稿');
          pj.finalItem = x.id; pj.status = 'done'; pj.log.push({ at: now(), by: me.name, what: '定稿，产品档案：' + x.name });
        }
        pj.up = now(); save('projects'); return R({ ok: true, id: pj.id, finalItem: pj.finalItem });
      }
      /* ---------- 录入：上传文件/贴文字/录音 → AI 整理成草稿 → 人确认 ---------- */
      if (a === 'upload' && POST) {
        const b = await jbody(req, 40e6); const kind = b.kind; const buf = b.data ? Buffer.from(String(b.data).replace(/^data:[^,]*,/, ''), 'base64') : null;
        let file = null; if (buf) { file = saveFile(buf, b.ext || (b.mime || '').split('/')[1] || 'bin', kind === 'audio' ? 'audio' : /image/.test(b.mime || '') ? 'img' : 'doc'); const d = dup(file.sha); if (d && !b.force) return R({ ok: false, dup: { id: d.id, at: d.at, by: d.by, status: d.status, title: d.title }, error: '这个文件之前传过了' }); }
        const box = { id: nid('x'), kind, target: b.target || '', brand: b.brand || '', sha: file ? file.sha : '', file: file ? file.f : '', name: String(b.name || '').slice(0, 80), text: String(b.text || '').slice(0, 20000), status: 'work', at: now(), by: me.name, drafts: [] };
        if (Array.isArray(b.photos) && b.photos.length) box.photos = b.photos.slice(0, 30).map(d => saveFile(Buffer.from(String(d).replace(/^data:[^,]*,/, ''), 'base64'), 'jpg', 'img').f); /* 探店现场拍的照片（林总 12-14），入库时挂到这次探店记录上 */
        DB.inbox.unshift(box); save('inbox');
        const tgt = box.target && DB.items.find(x => x.id === box.target); const cur = tgt && DB.recipes[tgt.id] ? DB.recipes[tgt.id].versions.slice(-1)[0] : null;
        try {
          if (kind === 'xlsx') {
            const L = xls.parseRecipeBook(buf); if (!L.length) throw new Error('这个 Excel 里没认出配方，请发给林总看看格式');
            box.drafts = L.map(r => ({ type: 'recipe', name: r.name, sheet: r.sheet, matchId: (DB.items.find(x => x.src === 'in' && inBrand(x, box.brand) && (x.name === r.name || x.rawName === r.name)) || {}).id || '', recipe: { basis: { portions: '', yield: r.spec ? '原料规格：' + r.spec : '', unit: '' }, groups: r.groups, steps: r.steps, std: '', cost: r.cost ? { amt: r.cost.amt, per: r.cost.per, scope: r.cost.note } : null, warn: r.warn.concat(r.others.length ? [`表里右边还有一组「${r.others[0].label}」的配料（可能是对照或另一版本），没并进来，原文件里能看`] : []) }, others: r.others }));
            box.title = `Excel：${box.name || '研发记录'}（${L.length} 道）`;
          } else if (kind === 'audio') {
            const ctxWords = cur ? cur.groups.flatMap(g => g.rows.map(r => r.n)).join('、') : '';
            box.text = await asr(buf, b.mime, '餐饮厨房研发配方口述，常见词：' + (ctxWords || '盐、味精、白糖、鸡粉、生抽、老抽、蚝油、花生油、黄油、奶油、料头、姜、蒜、干葱头、克、毫升'), b.secs);
            const r = await aiRecipeFromText(box.text, cur); box.drafts = [{ type: 'recipe', name: (tgt && tgt.name) || r.name || '', matchId: tgt ? tgt.id : '', recipe: r, changes: r.changes || [] }];
            box.title = `语音：${(tgt && tgt.name) || r.name || '口述配方'}`;
          } else if (kind === 'image') {
            const want = b.what === 'menu' ? `这是一张餐厅菜单照片。逐道列出菜名、价格（照写，含单位或份量，看不清标 unsure）。${RULE}输出 {"dishes":[{"name":"","price":数字或null,"priceRaw":"原文","unit":"份/斤/只…","unsure":false}],"warn":[]}` : `这是一份菜品配方/SOP/成本卡的照片（可能是手写本子）。${RULE}输出 ${RECIPE_SHAPE}`;
            const r = await vision(want, [String(b.data).startsWith('data:') ? b.data : `data:${b.mime || 'image/jpeg'};base64,${b.data}`]);
            if (b.what === 'menu') { box.drafts = (r.dishes || []).map(d => ({ type: 'dish', name: d.name, price: d.price, priceRaw: d.priceRaw, unit: d.unit, unsure: !!d.unsure })); box.title = `菜单照片（${box.drafts.length} 道）`; box.warn = r.warn || []; }
            else { box.drafts = [{ type: 'recipe', name: (tgt && tgt.name) || r.name || '', matchId: tgt ? tgt.id : '', recipe: r }]; box.title = `图片：${(tgt && tgt.name) || r.name || '配方'}`; }
          } else if (kind === 'text' || kind === 'doc') {
            let text = box.text; if (buf && /docx/.test(b.ext || b.mime || '')) text = docxText(buf); else if (buf && !text) text = buf.toString('utf8');
            box.text = text.slice(0, 20000);
            if (b.what === 'visit') { const r = await llmJSON(`把下面的探店记录拆成结构化 JSON。${RULE}输出 {"brand":"品牌名","store":"门店","city":"","area":"","date":"YYYY-MM-DD 或空","takeaway":"整体心得","dishes":[{"name":"","price":数字或null,"notes":"口味/呈现/体验","idea":"可借鉴点"}]}\n\n${text.slice(0, 12000)}`); box.drafts = [{ type: 'visit', visit: r }]; box.title = `探店记录：${r.brand || ''}`; }
            else { const r = await aiRecipeFromText(text, cur); box.drafts = [{ type: 'recipe', name: (tgt && tgt.name) || r.name || '', matchId: tgt ? tgt.id : '', recipe: r, changes: r.changes || [] }]; box.title = `文字：${(tgt && tgt.name) || r.name || '配方'}`; }
          } else throw new Error('不认识的录入类型');
          box.status = 'todo';
        } catch (e) { box.status = 'err'; box.err = e.message; log('录入出错：' + e.message); }
        save('inbox'); return R({ ok: box.status !== 'err', box });
      }
      if (a === 'inbox' && !POST) return R({ ok: true, items: DB.inbox.slice(0, 80) });
      if (a === 'inbox' && POST) { /* 确认草稿入库：每条草稿单独确认 */
        const b = await jbody(req, 4e6); const box = DB.inbox.find(x => x.id === b.id); if (!box) throw new Error('没有这条');
        if (b.drop) { box.status = 'drop'; save('inbox'); return R({ ok: true }); }
        const dft = box.drafts[b.i]; if (!dft) throw new Error('没有这条草稿'); if (dft.done) throw new Error('这条已经入库了');
        const d = Object.assign({}, dft, b.draft || {}); let made = '';
        if (d.type === 'recipe') {
          let x = d.matchId ? DB.items.find(y => y.id === d.matchId) : null;
          if (!x && !d.base) x = DB.items.find(y => y.src === 'in' && inBrand(y, b.brand || box.brand) && (y.name === d.name || y.rawName === d.name)); /* 同品牌同名的菜已经有了：成为它的新版本，不重复建 */
          if (!x) { const br = b.brand || box.brand; if (!BRANDS[br]) throw new Error('新建内部菜要选品牌'); const at = autoTags(d.name); x = { id: nid('i'), src: 'in', brand: br, brands: [br], name: d.name, rawName: d.name, price: null, unit: '份', concept: conceptOf(d.name), tags: { ing: at.ing, taste: at.taste, method: at.method, cat: d.base ? '基础酱料' : at.cat, role: '', scene: [] }, tagsSrc: { other: '按菜名自动' }, status: d.base ? 'sale' : (b.status || 'sale'), statusNote: b.status ? '' : '从录入中心建档，是否在售请确认', base: !!d.base, at: now(), by: me.name, hist: [{ at: now(), by: me.name, what: '从录入中心建档' }] }; DB.items.push(x); save('items'); }
          const rec = Object.assign({}, d.recipe, { files: box.file ? [box.file] : [] }); const v = addVersion(x.id, rec, me, box.title || box.kind); made = x.id; dft.v = v.v;
        } else if (d.type === 'dish') {
          if (!b.visitId) throw new Error('菜单照片要先选是哪一次探店'); const v = DB.visits.find(y => y.id === b.visitId); const at = autoTags(d.name);
          const x = { id: nid('i'), src: 'brand', brand: null, brandId: v.brandId, visitId: v.id, name: d.name, rawName: d.name, price: d.price == null || d.price === '' ? null : +d.price, priceRaw: d.priceRaw || '', unit: d.unit || '份', concept: conceptOf(d.name), tags: { ing: at.ing, taste: at.taste, method: at.method, cat: at.cat, scene: [] }, tagsSrc: { other: '按菜名自动' }, notes: d.notes || '', imgs: box.file ? [box.file] : [], at: now(), by: me.name }; DB.items.push(x); save('items'); made = x.id;
        } else if (d.type === 'visit') {
          const r = d.visit; let br = DB.brands.find(x => x.name === r.brand); if (!br) { br = { id: nid('b'), name: r.brand || '未命名品牌', positioning: '', at: now(), by: me.name }; DB.brands.push(br); }
          const v = { id: nid('v'), brandId: br.id, date: r.date || today(), store: r.store || '', city: r.city || '', area: r.area || '', takeaway: r.takeaway || '', photos: box.photos || [], source: box.title, at: now(), by: me.name }; DB.visits.push(v);
          for (const dd of r.dishes || []) { const at = autoTags(dd.name, dd.notes); DB.items.push({ id: nid('i'), src: 'brand', brand: null, brandId: br.id, visitId: v.id, name: dd.name, rawName: dd.name, price: dd.price == null ? null : +dd.price, unit: '份', concept: conceptOf(dd.name), tags: { ing: at.ing, taste: at.taste, method: at.method, cat: at.cat, scene: [] }, tagsSrc: { other: '按菜名和记录自动' }, notes: dd.notes || '', idea: dd.idea || '', at: now(), by: me.name }); }
          save('brands', 'visits', 'items'); made = v.id;
        }
        dft.done = now(); dft.doneBy = me.name; dft.made = made; if (box.drafts.every(x => x.done)) box.status = 'done'; save('inbox');
        return R({ ok: true, made });
      }
      if (a === 'asr' && POST) { /* 只转文字（李总试吃说一句话、写备注时用） */ const b = await jbody(req, 20e6); const buf = Buffer.from(String(b.data).replace(/^data:[^,]*,/, ''), 'base64'); const f = saveFile(buf, b.ext || 'webm', 'audio'); const t = await asr(buf, b.mime, b.context || '餐饮研发', b.secs); return R({ ok: true, text: t, file: f.f }); }
      /* ---------- 设置 ---------- */
      if (a === 'tags' && POST) { const b = await jbody(req, 1e6); if (!(me.role === 'boss' || me.role === 'gm')) throw new Error('标签字典只有林总和李总能改'); const dim = b.dim; if (dim === 'bands') { const v = String(b.v || '').split(/[,，\s]+/).map(Number).filter(x => x > 0).sort((x, y) => x - y); if (v.length < 2) throw new Error('至少两个分界'); DB.tags.bands[b.brand || 'yes'] = v; } else if (['taste', 'method', 'cat', 'scene'].includes(dim)) { if (b.add && !DB.tags[dim].includes(b.add)) DB.tags[dim].push(String(b.add).slice(0, 10)); if (b.del) DB.tags[dim] = DB.tags[dim].filter(x => x !== b.del); } else if (dim === 'ing') { if (b.add && !DB.tags.ingredient.some(x => x[0] === b.add)) DB.tags.ingredient.push([String(b.add).slice(0, 10), String(b.re || b.add)]); if (b.del) DB.tags.ingredient = DB.tags.ingredient.filter(x => x[0] !== b.del); } else if (dim === 'alias') { const f = String(b.from || '').trim(); if (!f) throw new Error('没写叫法'); if (b.to) DB.alias[f] = String(b.to).trim(); else delete DB.alias[f]; save('alias'); DB.items.forEach(x => { x.concept = conceptOf(x.rawName); }); WEB.items.forEach(x => { x.concept = conceptOf(x.rawName); }); save('items'); } save('tags'); return R({ ok: true }); }
      if (a === 'users') {
        if (me.role !== 'boss') return J(req, res, { ok: false, error: '账号只有林总能管' }, 403);
        if (!POST) return J(req, res, { ok: true, users: DB.users.map(u => ({ id: u.id, name: u.name, role: u.role, roleName: ROLE_NAME[u.role], login: u.login || '', off: !!u.off, hasPass: !!u.hash, at: u.at })) });
        const b = await jbody(req, 1e5);
        if (b.op === 'add') { const name = String(b.name || '').trim().slice(0, 20); if (!name) throw new Error('名字不能空'); const role = ['gm', 'rd'].includes(b.role) ? b.role : 'rd'; const x = { id: 'u' + crypto.randomBytes(4).toString('hex'), name, role, sv: 1, at: now() }; DB.users.push(x); save('users'); log(`林总开了账号：${name}（${ROLE_NAME[role]}）`); return J(req, res, { ok: true, link: setupLink(x.id, 24) }); }
        const x = DB.users.find(u => u.id === b.id); if (!x) throw new Error('没有这个人'); if (x.role === 'boss' && b.op !== 'reset') throw new Error('老板账号不能停用');
        if (b.op === 'off') { x.off = true; x.sv = (x.sv || 1) + 1; save('users'); return J(req, res, { ok: true }); } /* 停用：已登录的也立刻失效 */
        if (b.op === 'on') { x.off = false; save('users'); return J(req, res, { ok: true }); }
        if (b.op === 'reset') { x.sv = (x.sv || 1) + 1; save('users'); return J(req, res, { ok: true, link: setupLink(x.id, 24) }); }
        if (b.op === 'role' && ['gm', 'rd'].includes(b.role) && x.role !== 'boss') { x.role = b.role; x.sv = (x.sv || 1) + 1; save('users'); return J(req, res, { ok: true }); }
        throw new Error('不认识的操作');
      }
      if (a === 'usage') { const since = now() - 31 * 86400e3; const L = DB.usage.filter(x => x.at >= since); const by = {}; L.forEach(x => { const k = x.kind; const o = by[k] || (by[k] = { n: 0, calls: 0 }); o.n += x.n || 0; o.calls++; }); return R({ ok: true, days: 31, by, note: '语音按秒、文字和看图按 token 记；实际花费以阿里云百炼账单为准' }); }
      if (a === 'sync' && POST) { await syncWeb(); return R({ ok: true, web: { at: WEB.at, items: WEB.items.length, posts: WEB.posts } }); }
      return J(req, res, { ok: false, error: '没有这个接口' }, 404);
    } catch (e) { return J(req, res, { ok: false, error: String(e.message || e).slice(0, 300) }); }
  } catch (e) { try { send(req, res, 500, JSON.stringify({ ok: false, error: e.message })); } catch (e2) { } }
});

/* docx 取纯文字（不依赖第三方包） */
function docxText(buf) { try { const { unzip } = require('../lib/xlsx'); const f = unzip(buf); const x = f['word/document.xml'] ? f['word/document.xml']().toString('utf8') : ''; return x.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); } catch (e) { return ''; } }

seed(); ensureBoss();
{ let n = 0; for (const x of DB.items) if (x.src === 'in' && !x.brands) { setBrands(x, x.brand ? [x.brand] : []); n++; } if (n) { save('items'); log(`内部菜补上品牌归属 ${n} 道`); } }
server.listen(PORT, '127.0.0.1', () => log(`已启动（本机 ${PORT} 端口），数据在 ${D}`));
setTimeout(syncWeb, 20e3); setInterval(syncWeb, 3600e3);
setTimeout(backup, 60e3); setInterval(backup, 3600e3);
process.on('uncaughtException', e => log('出错：' + (e.stack || e.message).slice(0, 400)));
module.exports = { _t: { autoTags, band, conceptOf, search, diffRec, addVersion, pjParse, pjStatusOf, DB } };
