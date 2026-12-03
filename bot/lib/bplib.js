/* 爆品库（林总 2026-12-03：从攻略平台的「爆款库」单独拿出来，专门囤「什么产品在哪里火」）
 * 分类四层：地区（华南/华东…）→ 城市 → 美食品类（糖水甜品/烧腊…）→ 产品（双皮奶/烧鹅…），关键词也按这四层生成，每个词自带标签
 * 采集：不另开一套。和攻略平台夜间采集共用插件、共用额度（总动作量不变）：每轮 2–3 个词里让 1 个给爆品库
 *   插件搜索列表交 /lib/bp/list → 服务器挑达标没收过的 → 插件点进去读 → /lib/bp/ingest 入库（视频笔记也收，存封面）
 * 入库后用便宜的文字模型（qwen-plus）判断 城市/省份/品类/产品/店名/价格/形式/卖点，地区按城市自动对
 * 数据：data/bp/notes/<笔记ID>.json、data/bp/img/<笔记ID>/<序号>.jpg、data/bp/taxo.json（分类可改）、kw.json、star.json
 */
'use strict';
const fs = require('fs'); const path = require('path');
const DAY = 864e5;
const num = v => { if (v === null || v === undefined || v === '') return 0; if (typeof v === 'number') return v; const m = String(v).replace(/,/g, '').match(/([\d.]+)\s*(万|w|W|千|k)?/); if (!m) return 0; let n = parseFloat(m[1]); if (/万|w/i.test(m[2] || '')) n *= 1e4; else if (/千|k/i.test(m[2] || '')) n *= 1e3; return Math.round(n); };
const idTime = id => { const s = parseInt(String(id).slice(0, 8), 16); return s > 1.4e9 && s < 2.2e9 ? s * 1000 : null; };
const bjDay = t => new Date((t || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);

const TAXO0 = {
  regions: {
    华南: ['广州', '深圳', '佛山', '东莞', '珠海', '中山', '江门', '惠州', '汕头', '潮州', '揭阳', '湛江', '茂名', '肇庆', '清远', '韶关', '梅州', '阳江', '顺德', '南宁', '柳州', '桂林', '北海', '海口', '三亚'],
    港澳台: ['香港', '澳门', '台北'],
    华东: ['上海', '杭州', '南京', '苏州', '宁波', '温州', '无锡', '合肥', '福州', '厦门', '泉州', '南昌', '济南', '青岛'],
    华北: ['北京', '天津', '石家庄', '太原', '呼和浩特'],
    华中: ['武汉', '长沙', '郑州'],
    西南: ['成都', '重庆', '昆明', '贵阳', '大理'],
    西北: ['西安', '兰州', '乌鲁木齐', '银川'],
    东北: ['沈阳', '大连', '哈尔滨', '长春']
  },
  cats: [
    { name: '糖水甜品', w: '糖水', prods: ['双皮奶', '姜撞奶', '杨枝甘露', '芋圆', '豆花', '椰子冻', '龟苓膏'] },
    { name: '粤式点心', w: '早茶', prods: ['虾饺', '肠粉', '叉烧包', '流沙包', '蛋挞', '凤爪', '烧卖'] },
    { name: '烧腊卤味', w: '烧腊', prods: ['烧鹅', '叉烧', '脆皮烧肉', '白切鸡', '卤味', '鸭脖'] },
    { name: '粥粉面饭', w: '粉面', prods: ['砂锅粥', '云吞面', '牛腩粉', '螺蛳粉', '热干面', '米线', '猪脚饭', '煲仔饭'] },
    { name: '中式小吃', w: '小吃', prods: ['水煎包', '生煎', '煎饼果子', '肉夹馍', '臭豆腐', '锅贴', '鸡蛋仔', '炸串'] },
    { name: '海鲜', w: '海鲜', prods: ['生蚝', '小龙虾', '濑尿虾', '花甲', '海鲜大排档', '肉蟹煲'] },
    { name: '烧烤', w: '烧烤', prods: ['烤串', '烤鱼', '烤肉'] },
    { name: '火锅', w: '火锅', prods: ['打边炉', '潮汕牛肉火锅', '椰子鸡', '猪肚鸡', '重庆火锅'] },
    { name: '小炒正餐', w: '小炒', prods: ['镬气小炒', '啫啫煲', '湘菜小炒', '酸菜鱼', '烤鸭'] },
    { name: '饮品', w: '饮品', prods: ['手打柠檬茶', '奶茶', '咖啡', '鲜榨果汁'] },
    { name: '烘焙', w: '面包', prods: ['菠萝包', '贝果', '碱水面包', '蛋糕'] }
  ],
  suffix: ['爆款', '排队', '必吃', '老字号'],
  focusCities: ['广州', '深圳', '佛山', '长沙', '武汉', '上海', '成都', '重庆', '杭州', '南京'],
  extra: []
};
const PROV = { 广东: '华南', 广西: '华南', 海南: '华南', 香港: '港澳台', 澳门: '港澳台', 台湾: '港澳台', 上海: '华东', 江苏: '华东', 浙江: '华东', 安徽: '华东', 福建: '华东', 江西: '华东', 山东: '华东', 北京: '华北', 天津: '华北', 河北: '华北', 山西: '华北', 内蒙古: '华北', 河南: '华中', 湖北: '华中', 湖南: '华中', 四川: '西南', 重庆: '西南', 贵州: '西南', 云南: '西南', 西藏: '西南', 陕西: '西北', 甘肃: '西北', 青海: '西北', 宁夏: '西北', 新疆: '西北', 辽宁: '东北', 吉林: '东北', 黑龙江: '东北' };
const FORMS = ['探店实拍', '单品特写', '合集清单', '排队现场', '制作教程', '其他'];

function createBplib({ dataDir, log, cfg, on }) {
  const D = path.join(dataDir, 'bp'); const ND = path.join(D, 'notes'); const ID = path.join(D, 'img'); const THD = path.join(D, 'thumb');
  [D, ND, ID, THD].forEach(d => { try { fs.mkdirSync(d, { recursive: true }); } catch (e) { } });
  const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const wj = (f, v) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, f); };
  const TF = path.join(D, 'taxo.json'), KF = path.join(D, 'kw.json'), SF = path.join(D, 'star.json'), LF = path.join(D, 'log.json');
  let TX = Object.assign({}, TAXO0, rj(TF, {})); let K = rj(KF, {}); let ST = rj(SF, {}); let LG = rj(LF, []);
  const blog = t => { LG.unshift(new Date(Date.now() + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ') + ' ' + t); LG = LG.slice(0, 120); try { wj(LF, LG); } catch (e) { } };
  const cityRegion = c => { for (const [r, L] of Object.entries(TX.regions)) if (L.includes(c)) return r; return ''; };
  const catOfProd = p => { const c = TX.cats.find(x => x.prods.includes(p)); return c ? c.name : ''; };
  const allCities = () => [].concat(...Object.values(TX.regions));

  const IDX = new Map();
  function slim(n) { const { desc, topComments, ...r } = n; return Object.assign(r, { descLen: String(desc || '').length }); }
  function load() { IDX.clear(); for (const f of fs.readdirSync(ND)) { if (!f.endsWith('.json')) continue; const n = rj(path.join(ND, f), null); if (n && n.id) IDX.set(n.id, slim(n)); } }
  try { load(); } catch (e) { log('[爆品库] 读取出错：' + e.message); }

  /* ---------- 关键词池：每个词带标签 ---------- */
  function pool() {
    const L = []; const seen = new Set(); const add = (kw, t, pri) => { if (!kw || seen.has(kw)) return; seen.add(kw); L.push({ kw, t, pri }); };
    (TX.extra || []).forEach(x => add(x.kw, x.t || {}, 400 + (x.push ? 200 : 0)));
    TX.cats.forEach(c => c.prods.forEach(p => (TX.suffix || []).forEach((s, si) => add(p + s, { cat: c.name, prod: p }, 120 - si * 15))));
    const cities = allCities(); cities.forEach((ct, ci) => TX.cats.forEach(c => add(ct + c.w, { region: cityRegion(ct), city: ct, cat: c.name }, 100 - Math.min(ci, 40))));
    (TX.focusCities || []).forEach(ct => TX.cats.forEach(c => c.prods.forEach(p => add(ct + p, { region: cityRegion(ct), city: ct, cat: c.name, prod: p }, 50))));
    return L;
  }
  function pick(n) {
    const today = bjDay(); const score = x => { const s = K[x.kw]; if (!s) return 1000 + x.pri; if (s.day === today) return -1; const days = (Date.now() - s.last) / DAY; if (days < 20 && x.pri < 400) return -1; return x.pri * 0.3 + Math.min(days, 60) * 3 + (s.runs ? (s.hot / s.runs) * 30 : 0); };
    const L = pool().filter(x => score(x) >= 0).sort((a, b) => score(b) - score(a)).slice(0, n);
    L.forEach(x => { const s = K[x.kw] || (K[x.kw] = { runs: 0, found: 0, hot: 0, last: 0 }); s.day = today; s.last = Date.now(); TX.extra.forEach(e => { if (e.kw === x.kw) e.push = 0; }); });
    if (L.length) { wj(KF, K); wj(TF, TX); blog('本轮爆品词：' + L.map(x => x.kw).join('、')); }
    return L.map(x => x.kw);
  }
  const tagOf = kw => { const x = pool().find(i => i.kw === kw); return x ? x.t : {}; };

  /* ---------- 插件交来的搜索列表 ---------- */
  function list(b) {
    const kw = String(b.kw || '').slice(0, 40); const now = Date.now();
    const L = (Array.isArray(b.list) ? b.list : []).filter(x => x && /^[0-9a-f]{24}$/.test(x.id));
    const cands = L.map(x => { const t = x.time || idTime(x.id) || now; const days = Math.max(1, (now - t) / DAY); return Object.assign({}, x, { days, likes: num(x.likes), collects: num(x.collects), daily: (num(x.collects) + num(x.shares)) / days }); })
      .filter(x => !IDX.has(x.id) && (x.days <= 180 ? (x.likes >= 1000 || x.collects >= 500 || x.daily >= 5) : x.days <= 1100 && (x.likes >= 3000 || x.collects >= 1500)));
    cands.sort((a, c) => (c.likes + c.collects) - (a.likes + a.collects));
    const read = cands.slice(0, Math.max(0, Math.min(+b.left || 4, 4))).map(x => ({ id: x.id, url: x.url, cover: x.cover || '', kind: x.kind || x.type || '' }));
    const s = K[kw] || (K[kw] = { runs: 0, found: 0, hot: 0, last: now }); s.runs++; s.found += L.length; s.hot += cands.length; s.last = now; wj(KF, K);
    blog(`「${kw}」列表 ${L.length} 篇，达标没收过的 ${cands.length} 篇，读 ${read.length} 篇`);
    return { ok: true, read };
  }
  async function getImg(u) {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', referer: 'https://www.xiaohongshu.com/' }, signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error('HTTP ' + r.status); const ct = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
    return { buf: Buffer.from(await r.arrayBuffer()), ext: /png/.test(ct) ? 'png' : /webp/.test(ct) ? 'webp' : 'jpg' };
  }
  let q = Promise.resolve();
  function ingest(b) { const p = q.then(() => ingest1(b)); q = p.catch(() => { }); return p; }
  async function ingest1(b) {
    const x = b.note || {}; const id = String(x.id || ''); if (!/^[0-9a-f]{24}$/.test(id)) throw new Error('缺少笔记ID');
    const old = IDX.has(id) ? rj(path.join(ND, id + '.json'), {}) : null; const ok = u => /^https?:\/\/[^/]*(xhscdn|xiaohongshu)\.(com|net)\//.test(u);
    let images = (Array.isArray(x.images) ? x.images : []).filter(ok).slice(0, 9); if (!images.length && ok(String(b.cover || ''))) images = [String(b.cover)];
    const dir = path.join(ID, id); fs.mkdirSync(dir, { recursive: true }); const files = (old && old.files) || [];
    if (!files.length) for (let i = 0; i < images.length; i++) { try { const g = await getImg(images[i]); const f = `${i + 1}.${g.ext}`; fs.writeFileSync(path.join(dir, f), g.buf); files.push(f); } catch (e) { } }
    if (!files.length && !old) { try { fs.rmdirSync(dir); } catch (e) { } blog(`没读到图，不入库：${String(x.title || id).slice(0, 16)}`); return { ok: true, skip: 'noimg', images: 0 }; }
    const kw = String(b.kw || '').slice(0, 40); const t = x.time || idTime(id);
    const note = Object.assign(old || { firstAt: Date.now(), kws: [], kt: {} }, {
      id, platform: 'xhs', url: `https://www.xiaohongshu.com/explore/${id}`, title: String(x.title || '').slice(0, 200), desc: String(x.desc || '').slice(0, 4000), tags: (x.tags || []).map(String).slice(0, 20),
      author: String(x.author || ''), time: t, ip: x.ip || '', type: x.type === 'video' || /video/.test(String(b.kind || '')) ? 'video' : 'note',
      likes: num(x.likes), collects: num(x.collects), comments: num(x.comments), shares: num(x.shares), files, at: Date.now(),
      topComments: (Array.isArray(b.comments) ? b.comments : []).filter(c => c && c.text).sort((a, c) => num(c.likes) - num(a.likes)).slice(0, 8).map(c => ({ t: String(c.text).slice(0, 150), l: num(c.likes) }))
    });
    if (kw && !note.kws.includes(kw)) { note.kws.push(kw); note.kt = Object.assign({}, tagOf(kw), note.kt || {}); }
    wj(path.join(ND, id + '.json'), note); IDX.set(id, slim(note)); blog(`入库《${note.title.slice(0, 18)}》赞 ${note.likes} 藏 ${note.collects}`);
    tagLater(id); return { ok: true, id, images: files.length };
  }

  /* ---------- AI 打标签（文字模型，便宜） ---------- */
  async function llm(prompt) {
    if (!cfg.qwenKey) throw new Error('没有模型 key');
    const r = await fetch('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.qwenKey }, body: JSON.stringify({ model: cfg.bpModel || 'qwen-plus', temperature: 0.1, max_tokens: 500, messages: [{ role: 'user', content: prompt }] }), signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j.error && (j.error.message || j.error.code)) || 'HTTP ' + r.status); return ((j.choices || [])[0] || {}).message.content || '';
  }
  const TQ = []; let tBusy = false;
  function tagLater(id) { if (!TQ.includes(id)) TQ.push(id); runT(); }
  async function runT() {
    if (tBusy || !TQ.length || !cfg.qwenKey) return; tBusy = true;
    try {
      while (TQ.length) {
        const id = TQ.shift(); const f = path.join(ND, id + '.json'); const n = rj(f, null); if (!n || (n.ai && !n.ai.err)) continue;
        try {
          const kt = n.kt || {};
          const p = `下面是一篇小红书美食笔记。判断它火的是什么吃的，只输出 JSON，不要别的字。
标题：${n.title}
正文：${String(n.desc || '').slice(0, 600)}
话题：${(n.tags || []).join(' ')}
发帖 IP 属地：${n.ip || '不知道'}；搜到它用的词：${(n.kws || []).join('、')}${kt.city ? `（词里的城市：${kt.city}）` : ''}
输出：{"城市":"店或产品所在城市，只写城市名如 广州，看不出写空","省份":"如 广东，看不出写空","品类":"从 ${TX.cats.map(c => c.name).join('/')} 里选一个，都不像写 其他","产品":["火的具体吃的，用通用叫法，如 双皮奶、烧鹅、水煎包，最多 3 个"],"店名":"写了就填，没有写空","价格":"如 人均50 或 一份18元，没写就空","形式":"${FORMS.join('|')} 选一个","卖点":"10 个字以内，它为什么火","是美食":true}`;
          const t = await llm(p); const m = String(t).match(/\{[\s\S]*\}/); if (!m) throw new Error('没返回 JSON'); const j = JSON.parse(m[0]);
          const city = String(j['城市'] || kt.city || '').replace(/市$/, '').slice(0, 10); const prods = (Array.isArray(j['产品']) ? j['产品'] : [j['产品']]).map(s => String(s || '').trim().slice(0, 12)).filter(Boolean).slice(0, 3);
          if (kt.prod && !prods.length) prods.push(kt.prod);
          let cat = String(j['品类'] || '').trim(); if (!TX.cats.some(c => c.name === cat)) cat = (prods.map(catOfProd).find(Boolean)) || kt.cat || '其他';
          n.ai = { city, prov: String(j['省份'] || '').replace(/省$/, '').slice(0, 8), region: cityRegion(city) || PROV[String(j['省份'] || '').replace(/省|市|自治区|壮族|回族|维吾尔/g, '')] || kt.region || '', cat, prods, shop: String(j['店名'] || '').slice(0, 30), price: String(j['价格'] || '').slice(0, 20), form: FORMS.includes(j['形式']) ? j['形式'] : '其他', why: String(j['卖点'] || '').slice(0, 20), food: j['是美食'] !== false, at: Date.now() };
          wj(f, n); IDX.set(id, slim(n));
        } catch (e) { n.ai = { err: e.message.slice(0, 60), tries: ((n.ai && n.ai.tries) || 0) + 1, at: Date.now() }; if (n.ai.tries < 3) setTimeout(() => tagLater(id), 30 * 60e3); wj(f, n); IDX.set(id, slim(n)); log('[爆品库] 打标签出错：' + e.message); }
        await new Promise(r => setTimeout(r, 1200));
      }
    } finally { tBusy = false; }
  }
  setTimeout(() => { for (const [id, n] of IDX) if (!n.ai || (n.ai.err && (n.ai.tries || 0) < 3)) TQ.push(id); runT(); }, 90e3);

  /* ---------- 查询 ---------- */
  const tg = x => { const a = x.ai && !x.ai.err ? x.ai : {}; const k = x.kt || {}; return { region: a.region || k.region || '', city: a.city || k.city || '', cat: a.cat || k.cat || '', prods: (a.prods && a.prods.length ? a.prods : k.prod ? [k.prod] : []), form: a.form || '' }; };
  const heat = x => x.likes + x.collects * 2 + x.comments * 3;
  function filtered(f) {
    let L = [...IDX.values()].filter(x => !(x.ai && x.ai.food === false) && !x.hide);
    const T = x => x._t || (x._t = tg(x));
    if (f.region) L = L.filter(x => T(x).region === f.region);
    if (f.city) L = L.filter(x => T(x).city === f.city);
    if (f.cat) L = L.filter(x => T(x).cat === f.cat);
    if (f.prod) L = L.filter(x => T(x).prods.includes(f.prod));
    if (f.form) L = L.filter(x => T(x).form === f.form);
    if (f.days) L = L.filter(x => (x.time || 0) >= Date.now() - +f.days * DAY);
    if (f.star === '1') L = L.filter(x => ST[x.id]);
    if (f.q) L = L.filter(x => (x.title + ' ' + x.author + ' ' + ((x.ai && x.ai.shop) || '') + ' ' + T(x).prods.join(' ')).includes(f.q));
    return L;
  }
  function facets(L) { const F = { region: {}, city: {}, cat: {}, prod: {}, form: {} }; L.forEach(x => { const t = tg(x); ['region', 'city', 'cat', 'form'].forEach(k => { if (t[k]) F[k][t[k]] = (F[k][t[k]] || 0) + 1; }); t.prods.forEach(p => { F.prod[p] = (F.prod[p] || 0) + 1; }); }); const o = {}; for (const k in F) o[k] = Object.entries(F[k]).sort((a, b) => b[1] - a[1]); return o; }
  function query(f) {
    f = f || {}; IDX.forEach(x => { delete x._t; }); const L = filtered(f);
    const key = { heat, likes: x => x.likes, collects: x => x.collects, new: x => x.time || 0, in: x => x.firstAt }[f.sort] || heat; L.sort((a, b) => key(b) - key(a));
    const off = +f.off || 0; return { ok: true, total: L.length, all: IDX.size, items: L.slice(off, off + Math.min(+f.n || 60, 120)).map(x => Object.assign({}, x, { t: tg(x), star: !!ST[x.id] })), facets: facets(L), taxo: taxoBrief() };
  }
  /* 按产品汇总：在几个城市火过、火了多久、最近还火不火 */
  function prods(f) {
    f = Object.assign({}, f || {}); const only = f.prod; delete f.prod; IDX.forEach(x => { delete x._t; }); const L = filtered(f); const M = new Map();
    L.forEach(x => { const t = tg(x); t.prods.forEach(p => { if (only && p !== only) return; const g = M.get(p) || { prod: p, cat: catOfProd(p) || t.cat, n: 0, likes: 0, collects: 0, cities: {}, regions: {}, t0: Infinity, t1: 0, top: null, prices: [], forms: {} }; g.n++; g.likes += x.likes; g.collects += x.collects; if (t.city) g.cities[t.city] = (g.cities[t.city] || 0) + 1; if (t.region) g.regions[t.region] = (g.regions[t.region] || 0) + 1; const tm = x.time || 0; if (tm) { g.t0 = Math.min(g.t0, tm); g.t1 = Math.max(g.t1, tm); } if (!g.top || heat(x) > heat(g.top)) g.top = x; if (x.ai && x.ai.price) g.prices.push(x.ai.price); if (t.form) g.forms[t.form] = (g.forms[t.form] || 0) + 1; M.set(p, g); }); });
    const now = Date.now(); const out = [...M.values()].map(g => ({ prod: g.prod, cat: g.cat, n: g.n, likes: g.likes, collects: g.collects, cities: Object.entries(g.cities).sort((a, b) => b[1] - a[1]), regions: Object.entries(g.regions).sort((a, b) => b[1] - a[1]), span: g.t1 && g.t0 < Infinity ? Math.round((g.t1 - g.t0) / DAY) : 0, first: g.t0 < Infinity ? g.t0 : 0, last: g.t1, recent: g.t1 >= now - 30 * DAY, longHot: g.t0 < Infinity && (g.t1 - g.t0) >= 180 * DAY, prices: [...new Set(g.prices)].slice(0, 6), forms: Object.entries(g.forms).sort((a, b) => b[1] - a[1]), top: g.top ? { id: g.top.id, title: g.top.title, file: (g.top.files || [])[0] || '' } : null, star: !!ST['p:' + g.prod] }));
    const key = { n: x => x.n, cities: x => x.cities.length, hot: x => x.likes + x.collects * 2, span: x => x.span, new: x => x.last }[f.sort] || (x => x.n * 1000 + x.likes / 100);
    out.sort((a, b) => key(b) - key(a)); return { ok: true, total: out.length, items: (f.star === 'p' ? out.filter(x => x.star) : out).slice(0, 300) };
  }
  function get(id) { const n = rj(path.join(ND, id + '.json'), null); if (!n) return null; return Object.assign(n, { t: tg(n), star: !!ST[n.id] }); }
  function star(b) { const k = b.prod ? 'p:' + String(b.prod).slice(0, 12) : String(b.id || ''); if (!k || (!b.prod && !IDX.has(k))) return { ok: false, error: '没这篇' }; if (b.on === false || (b.on === undefined && ST[k])) delete ST[k]; else ST[k] = Date.now(); wj(SF, ST); return { ok: true, on: !!ST[k] }; }
  /* 人工改标签（AI 标错了）：城市/品类/产品 */
  function retag(b) {
    const id = String(b.id || ''); const f = path.join(ND, id + '.json'); const n = rj(f, null); if (!n) return { ok: false, error: '没这篇' };
    const a = n.ai && !n.ai.err ? n.ai : { at: Date.now() };
    if (b.city !== undefined) { a.city = String(b.city).trim().slice(0, 10); a.region = cityRegion(a.city) || a.region || ''; }
    if (b.cat !== undefined) a.cat = String(b.cat).trim().slice(0, 12);
    if (b.prods !== undefined) a.prods = (Array.isArray(b.prods) ? b.prods : String(b.prods).split(/[,，、\s]+/)).map(s => String(s).trim().slice(0, 12)).filter(Boolean).slice(0, 5);
    if (b.food !== undefined) a.food = !!b.food; a.by = 'hand'; n.ai = a; wj(f, n); IDX.set(id, slim(n)); return { ok: true, t: tg(n) };
  }

  /* ---------- 分类和关键词可改 ---------- */
  function taxoBrief() { return { regions: TX.regions, cats: TX.cats.map(c => ({ name: c.name, w: c.w, prods: c.prods })), suffix: TX.suffix, focusCities: TX.focusCities, extra: (TX.extra || []).map(x => ({ kw: x.kw, push: !!x.push })) }; }
  function setTaxo(b) {
    const s = v => String(v || '').trim().slice(0, 16); const arr = v => (Array.isArray(v) ? v : String(v || '').split(/[,，、\s]+/)).map(s).filter(Boolean);
    const op = b.op;
    if (op === 'addProd') { const c = TX.cats.find(x => x.name === s(b.cat)); const p = s(b.prod); if (!c || !p) return { ok: false, error: '品类或产品没写' }; if (!c.prods.includes(p)) c.prods.push(p); }
    else if (op === 'delProd') { TX.cats.forEach(c => { c.prods = c.prods.filter(p => p !== s(b.prod)); }); }
    else if (op === 'addCat') { const n = s(b.name); if (!n || TX.cats.some(c => c.name === n)) return { ok: false, error: '品类名没写或重复' }; TX.cats.push({ name: n, w: s(b.w) || n, prods: arr(b.prods) }); }
    else if (op === 'delCat') { TX.cats = TX.cats.filter(c => c.name !== s(b.name)); }
    else if (op === 'addCity') { const r = s(b.region), c = s(b.city); if (!r || !c) return { ok: false, error: '地区或城市没写' }; Object.values(TX.regions).forEach(L => { const i = L.indexOf(c); if (i >= 0) L.splice(i, 1); }); (TX.regions[r] = TX.regions[r] || []).push(c); }
    else if (op === 'delCity') { Object.values(TX.regions).forEach(L => { const i = L.indexOf(s(b.city)); if (i >= 0) L.splice(i, 1); }); }
    else if (op === 'focus') { TX.focusCities = arr(b.cities).slice(0, 30); }
    else if (op === 'suffix') { TX.suffix = arr(b.words).slice(0, 8); }
    else if (op === 'addKw') { const kw = s(b.kw); if (!kw) return { ok: false, error: '关键词没写' }; TX.extra = (TX.extra || []).filter(x => x.kw !== kw); const t = {}; if (b.city) { t.city = s(b.city); t.region = cityRegion(t.city); } if (b.cat) t.cat = s(b.cat); if (b.prod) t.prod = s(b.prod); TX.extra.unshift({ kw, t, push: b.push !== false ? 1 : 0, at: Date.now() }); TX.extra = TX.extra.slice(0, 200); }
    else if (op === 'delKw') { TX.extra = (TX.extra || []).filter(x => x.kw !== s(b.kw)); }
    else if (op === 'reset') { TX = JSON.parse(JSON.stringify(TAXO0)); }
    else return { ok: false, error: '不认识的操作' };
    wj(TF, TX); return { ok: true, taxo: taxoBrief() };
  }
  function status() {
    const P = pool(); const run = P.filter(x => K[x.kw]).length; const today = bjDay(); const todayKws = Object.entries(K).filter(([, s]) => s.day === today).map(([k]) => k);
    let tagged = 0; IDX.forEach(x => { if (x.ai && !x.ai.err) tagged++; });
    return { ok: true, total: IDX.size, tagged, tagQ: TQ.length, kwAll: P.length, kwRun: run, today: todayKws, log: LG.slice(0, 40), on: cfg.bpOn !== false && (!on || on()), share: cfg.bpShare || 1 };
  }
  function imgPath(id, f) { if (!/^[0-9a-f]{24}$/.test(id) || !/^\d+\.(jpg|png|webp)$/.test(f)) return null; const p = path.join(ID, id, f); return fs.existsSync(p) ? p : null; }
  async function thumb(id, f, w) {
    const src = imgPath(id, f); if (!src) return null; w = Math.max(120, Math.min(+w || 360, 720)); const t = path.join(THD, `${id}-${f.replace(/\W/g, '_')}-${w}.jpg`); if (fs.existsSync(t)) return t;
    try { const C = require('@napi-rs/canvas'); const im = await C.loadImage(fs.readFileSync(src)); if (im.width <= w) return src; const h = Math.round(im.height * w / im.width); const cv = C.createCanvas(w, h); cv.getContext('2d').drawImage(im, 0, 0, w, h); fs.writeFileSync(t, await cv.encode('jpeg', 78)); return t; } catch (e) { return src; }
  }
  /* 网页/插件接口：web.js（插件口令、驾驶舱老板）和 glweb.js（攻略平台老板）共用 */
  async function api(sub, req, res, u, out, glib) {
    const rd = async () => { let b = ''; for await (const c of req) { b += c; if (b.length > 4e6) break; } return JSON.parse(b || '{}'); };
    const J = v => out(res, 200, JSON.stringify(v)); const qs = Object.fromEntries(u.searchParams);
    try {
      if (sub === 'list' && req.method === 'POST') { const b = await rd(); if (glib) b.left = Math.min(4, glib.detailLeft()); return J(list(b)); }
      if (sub === 'ingest' && req.method === 'POST') { const b = await rd(); if (glib) glib.spend(); return J(await ingest(b)); }
      if (sub === 'q') return J(query(qs));
      if (sub === 'prods') return J(prods(qs));
      if (sub === 'status') return J(status());
      if (sub === 'taxo') return J(req.method === 'POST' ? setTaxo(await rd()) : { ok: true, taxo: taxoBrief() });
      if (sub === 'star' && req.method === 'POST') return J(star(await rd()));
      if (sub === 'tag' && req.method === 'POST') return J(retag(await rd()));
      if (sub.startsWith('note/')) { const n = get(sub.slice(5)); return J(n ? { ok: true, note: n } : { ok: false, error: '没这篇' }); }
      const m = sub.match(/^img\/([0-9a-f]{24})\/(\d+\.(?:jpg|png|webp))$/);
      if (m) { const f = u.searchParams.get('w') ? await thumb(m[1], m[2], u.searchParams.get('w')) : imgPath(m[1], m[2]); if (!f) return out(res, 404, 'not found', 'text/plain'); return out(res, 200, fs.readFileSync(f), /png$/.test(f) ? 'image/png' : /webp$/.test(f) ? 'image/webp' : 'image/jpeg', { 'cache-control': 'private, max-age=2592000' }); }
      return out(res, 404, JSON.stringify({ ok: false, error: '没这个接口' }));
    } catch (e) { return J({ ok: false, error: e.message.slice(0, 200) }); }
  }
  return { api, on: () => cfg.bpOn !== false && (!on || on()), pick, list, ingest, query, prods, get, star, retag, setTaxo, taxo: taxoBrief, status, imgPath, thumb, count: () => IDX.size, note: blog };
}
module.exports = { createBplib, TAXO0 };
