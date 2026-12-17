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
const BID = /^(?:[0-9a-f]{24}|dy\d{8,25})$/; /* 小红书笔记 ID，或 dy + 抖音作品号 */
const bjDay = t => new Date((t || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);

const TAXO0 = {
  v: 2, /* 12-03 第二版：GPT 审过后改——产品扩到 90+、后缀按产品配、地区加区县 */
  regions: {
    华南: ['广州', '深圳', '佛山', '东莞', '珠海', '中山', '江门', '惠州', '汕头', '潮州', '揭阳', '湛江', '茂名', '肇庆', '清远', '韶关', '梅州', '阳江', '南宁', '柳州', '桂林', '北海', '海口', '三亚'],
    港澳台: ['香港', '澳门', '台北'],
    华东: ['上海', '杭州', '南京', '苏州', '宁波', '温州', '无锡', '合肥', '福州', '厦门', '泉州', '南昌', '济南', '青岛'],
    华北: ['北京', '天津', '石家庄', '太原', '呼和浩特'],
    华中: ['武汉', '长沙', '郑州'],
    西南: ['成都', '重庆', '昆明', '贵阳', '大理'],
    西北: ['西安', '兰州', '乌鲁木齐', '银川'],
    东北: ['沈阳', '大连', '哈尔滨', '长春']
  },
  /* 区县/特色区域：搜索时当地名用，统计时算进上级城市 */
  districts: { 顺德: '佛山', 番禺: '广州', 南沙: '广州', 西关: '广州', 潮汕: '汕头' },
  /* 后缀分四类，每个品类只配适合它的类（不再所有产品统一拼「老字号」） */
  suffixGroups: { 热度: ['爆款', '网红'], 消费: ['必吃', '排队', '本地人推荐'], 趋势: ['新开'], 长期: ['老字号'] },
  cats: [
    { name: '糖水甜品', w: '糖水', sg: ['热度', '消费', '长期'], prods: ['双皮奶', '姜撞奶', '杨枝甘露', '芋圆', '豆花', '椰子冻', '龟苓膏'] },
    { name: '粤式点心', w: '早茶', sg: ['热度', '消费', '长期'], prods: ['虾饺', '肠粉', '叉烧包', '流沙包', '奶黄包', '蛋挞', '凤爪', '烧卖'] },
    { name: '烧腊卤味', w: '烧腊', sg: ['热度', '消费', '长期'], prods: ['烧鹅', '叉烧', '脆皮烧肉', '白切鸡', '卤味', '鸭脖', '酱板鸭'] },
    { name: '粥粉面饭', w: '粉面', sg: ['热度', '消费', '长期'], prods: ['砂锅粥', '云吞面', '牛腩粉', '车仔面', '螺蛳粉', '热干面', '过桥米线', '猪脚饭', '煲仔饭', '酸辣粉'] },
    { name: '面食', w: '面馆', sg: ['热度', '消费', '长期'], prods: ['羊肉泡馍', '油泼面', 'biangbiang面', '臊子面', '重庆小面', '葱油拌面', '蟹粉面', '沙茶面'] },
    { name: '中式小吃', w: '小吃', sg: ['热度', '消费', '长期'], prods: ['水煎包', '生煎', '小笼包', '煎饼果子', '肉夹馍', '臭豆腐', '锅贴', '鸡蛋仔', '炸串', '牛杂', '烤冷面', '糖油粑粑', '刮凉粉', '土笋冻', '钵钵鸡'] },
    { name: '海鲜', w: '海鲜', sg: ['热度', '消费', '趋势'], prods: ['生蚝', '小龙虾', '濑尿虾', '花甲', '海鲜大排档', '肉蟹煲'] },
    { name: '烧烤', w: '烧烤', sg: ['热度', '消费', '趋势'], prods: ['烤串', '烤鱼', '烤肉', '东北烧烤'] },
    { name: '火锅', w: '火锅', sg: ['热度', '消费', '趋势'], prods: ['打边炉', '潮汕牛肉火锅', '椰子鸡', '猪肚鸡', '重庆火锅', '野生菌火锅', '冒菜'] },
    { name: '小炒正餐', w: '小炒', sg: ['热度', '消费', '趋势'], prods: ['镬气小炒', '啫啫煲', '湘菜小炒', '酸菜鱼', '烤鸭', '铁锅炖', '锅包肉', '汽锅鸡', '姜母鸭'] },
    { name: '饮品', w: '饮品', sg: ['热度', '消费', '趋势'], prods: ['手打柠檬茶', '奶茶', '咖啡', '鲜榨果汁'] },
    { name: '烘焙', w: '面包', sg: ['热度', '消费', '趋势'], prods: ['菠萝包', '菠萝油', '贝果', '碱水面包', '蝴蝶酥', '蛋黄酥', '蛋糕'] }
  ],
  /* 三种组合 + 手动词按比例交替搜（GPT 建议的初始比例，可在页面改） */
  mix: { manual: 20, cityCat: 25, focusProd: 30, prodSuf: 25 },
  focusCities: ['广州', '深圳', '佛山', '长沙', '武汉', '上海', '成都', '重庆', '杭州', '南京'],
  extra: []
};
const PROV = { 广东: '华南', 广西: '华南', 海南: '华南', 香港: '港澳台', 澳门: '港澳台', 台湾: '港澳台', 上海: '华东', 江苏: '华东', 浙江: '华东', 安徽: '华东', 福建: '华东', 江西: '华东', 山东: '华东', 北京: '华北', 天津: '华北', 河北: '华北', 山西: '华北', 内蒙古: '华北', 河南: '华中', 湖北: '华中', 湖南: '华中', 四川: '西南', 重庆: '西南', 贵州: '西南', 云南: '西南', 西藏: '西南', 陕西: '西北', 甘肃: '西北', 青海: '西北', 宁夏: '西北', 新疆: '西北', 辽宁: '东北', 吉林: '东北', 黑龙江: '东北' };
const FORMS = ['探店实拍', '单品特写', '合集清单', '排队现场', '制作教程', '其他'];

function createBplib({ dataDir, log, cfg, on, notify }) {
  const D = path.join(dataDir, 'bp'); const ND = path.join(D, 'notes'); const ID = path.join(D, 'img'); const THD = path.join(D, 'thumb');
  [D, ND, ID, THD].forEach(d => { try { fs.mkdirSync(d, { recursive: true }); } catch (e) { } });
  const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const wj = (f, v) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, f); };
  const TF = path.join(D, 'taxo.json'), KF = path.join(D, 'kw.json'), SF = path.join(D, 'star.json'), LF = path.join(D, 'log.json');
  let TX = (() => { const sv = rj(TF, {}); const base = JSON.parse(JSON.stringify(TAXO0)); if (sv.v !== TAXO0.v) return Object.assign(base, { extra: sv.extra || [] }); return Object.assign(base, sv); })(); /* 分类改版时保留手动词 */ let K = rj(KF, {}); let ST = rj(SF, {}); let LG = rj(LF, []);
  const blog = t => { LG.unshift(new Date(Date.now() + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ') + ' ' + t); LG = LG.slice(0, 120); try { wj(LF, LG); } catch (e) { } };
  const cityOf = c => (TX.districts || {})[c] || c; /* 顺德 → 佛山 */
  const cityRegion = c => { c = cityOf(c); for (const [r, L] of Object.entries(TX.regions)) if (L.includes(c)) return r; return ''; };
  const catOfProd = p => { const c = TX.cats.find(x => x.prods.includes(p)); return c ? c.name : ''; };
  const allCities = () => [].concat(...Object.values(TX.regions));
  const places = () => allCities().concat(Object.keys(TX.districts || {}));
  const suffixesOf = c => [].concat(...(c.sg || Object.keys(TX.suffixGroups || {})).map(g => ((TX.suffixGroups || {})[g] || []).map(w => ({ w, g }))));
  const TYPES = { manual: '手动词', cityCat: '城市+品类', focusProd: '重点城市+产品', prodSuf: '产品+后缀' };
  const IDX = new Map(); const normT0 = s => String(s || '').toLowerCase().replace(/[^一-龥a-z0-9]/g, '');
  function slim(n) { const { desc, topComments, ...r } = n; return Object.assign(r, { descLen: String(desc || '').length, dfp: normT0(desc).slice(0, 60) }); }
  function load() { IDX.clear(); for (const f of fs.readdirSync(ND)) { if (!f.endsWith('.json')) continue; const n = rj(path.join(ND, f), null); if (n && n.id) IDX.set(n.id, slim(n)); } }
  try { load(); } catch (e) { log('[爆品库] 读取出错：' + e.message); }

  /* ---------- 关键词池：每个词带类型和标签 ---------- */
  function pool() {
    const L = []; const seen = new Set(); const add = (kw, type, t, pri) => { if (!kw || seen.has(kw)) return; seen.add(kw); L.push({ kw, type, t, pri }); };
    (TX.extra || []).forEach(x => add(x.kw, 'manual', x.t || {}, 100 + (x.push ? 100 : 0)));
    /* 先跑重点城市，再华南，再其他地区（林总 12-03：优先级高的、重点地区先跑） */ const fc = TX.focusCities || []; const cityPri = (ct, ci) => { const f = fc.indexOf(cityOf(ct)); return f >= 0 ? 100 - f * 2 : cityRegion(ct) === '华南' ? 70 - Math.min(ci, 30) : 40 - Math.min(ci, 40) / 2; };
    places().forEach((ct, ci) => TX.cats.forEach((c, k) => add(ct + c.w, 'cityCat', { region: cityRegion(ct), city: cityOf(ct), place: ct, cat: c.name }, cityPri(ct, ci) - k * 0.5)));
    (TX.focusCities || []).forEach((ct, ci) => TX.cats.forEach(c => c.prods.forEach(p => add(ct + p, 'focusProd', { region: cityRegion(ct), city: cityOf(ct), place: ct, cat: c.name, prod: p }, 100 - ci * 3))));
    TX.cats.forEach((c, k) => c.prods.forEach((p, pi) => suffixesOf(c).forEach((x, si) => add(p + x.w, 'prodSuf', { cat: c.name, prod: p, suf: x.w, sg: x.g }, 100 - k * 3 - pi - si * 4))));
    return L;
  }
  const kk = (plat, kw) => plat === 'dy' ? 'dy:' + kw : kw; /* 小红书、抖音各记各的 */
  /* 按比例交替：每个名额先按 mix 抽一种类型，再在这类里挑最该搜的词（没搜过的先、效果好的先、到了下次搜索时间的才算） */
  function pick(n, plat) {
    plat = plat === 'dy' ? 'dy' : 'xhs'; const today = bjDay(); const now = Date.now();
    const score = x => { const s = K[kk(plat, x.kw)]; if (s && s.day === today) return -1; if (!s || !s.runs) return 1000 + x.pri + Math.random() * 6; if (s.next && now < s.next) return -1; if (!s.next && (now - s.last) / DAY < 20) return -1;
      return (s.good || s.hot || 0) / s.runs * 40 + Math.min((now - (s.next || s.last)) / DAY, 60) + (s.state === 'low' ? -30 : 0); };
    const by = {}; pool().forEach(x => { const sc = score(x); if (sc >= 0) (by[x.type] = by[x.type] || []).push(Object.assign(x, { sc })); });
    /* 林总 12-03 晚：一定从重点城市开始收——重点城市（含算进它的区县）的词没搜完之前，只搜重点城市的词；搜完（都在等下次时间）才轮到华南，再轮到其他城市和不带城市的「产品+后缀」。手动词不受影响 */
    const fc = TX.focusCities || []; const tier = x => { if (x.type === 'manual') return -1; const c = x.t && x.t.city; if (c && fc.includes(cityOf(c))) return 0; if (c && cityRegion(c) === '华南') return 1; return 2; };
    const minT = Math.min(3, ...Object.values(by).flat().map(tier).filter(t => t >= 0)); for (const t of Object.keys(by)) { by[t] = by[t].filter(x => { const r = tier(x); return r < 0 || r === minT; }); if (!by[t].length) delete by[t]; }
    Object.values(by).forEach(L => L.sort((a, b) => b.sc - a.sc)); const mix = TX.mix || TAXO0.mix; const out = [];
    for (let i = 0; i < n; i++) { const ts = Object.keys(TYPES).filter(t => (by[t] || []).length && (mix[t] || 0) > 0); if (!ts.length) break; let r = Math.random() * ts.reduce((a, t) => a + mix[t], 0); let ty = ts[0]; for (const t of ts) { r -= mix[t]; if (r <= 0) { ty = t; break; } } out.push(by[ty].shift()); }
    out.forEach(x => { const k = kk(plat, x.kw); const s = K[k] || (K[k] = { runs: 0, found: 0, good: 0, dup: 0, added: 0, last: 0 }); s.day = today; s.last = now; s.type = x.type; (TX.extra || []).forEach(e => { if (e.kw === x.kw && e.push) { e.push = 0; TX._dirty = 1; } }); });
    if (TX._dirty) { delete TX._dirty; wj(TF, TX); }
    if (out.length) { wj(KF, K); blog(`本轮${plat === 'dy' ? '抖音' : '小红书'}爆品词：` + out.map(x => `${x.kw}（${TYPES[x.type]}）`).join('、')); }
    return out.map(x => x.kw);
  }
  const tagOf = kw => { const x = pool().find(i => i.kw === kw); return x ? x.t : {}; };
  /* 每搜一次记效果，并排好下次什么时候再搜：这次有 3 篇以上达标 → 10 天后；有达标 → 20 天；没有 → 30 天；搜过 2 次以上一篇都没有 → 低效，60 天后再看 */
  function record(plat, kw, r) {
    const now = Date.now(); const k = kk(plat, kw); const s = K[k] || (K[k] = { runs: 0, found: 0, good: 0, dup: 0, added: 0, last: now });
    if (s.hot !== undefined && s.good === undefined) { s.good = s.hot; } delete s.hot;
    s.runs++; s.found += r.found; s.good = (s.good || 0) + r.good; s.dup = (s.dup || 0) + r.dup; s.added = (s.added || 0) + r.added; s.last = now; s.type = s.type || ((pool().find(x => x.kw === kw) || {}).type) || '';
    s.state = s.runs >= 2 && !s.good ? 'low' : 'ok'; s.next = now + (r.good - r.dup >= 3 ? 10 : r.good > 0 ? 20 : s.state === 'low' ? 60 : 30) * DAY; wj(KF, K);
  }
  /* 关键词效果：按类型、按后缀、按平台汇总，再列效果最好和最差的词（给 14 天后复盘用） */
  function kwStats() {
    const P = pool(); const agg = {}; const add = (key, s) => { const a = agg[key] || (agg[key] = { runs: 0, kws: 0, found: 0, good: 0, dup: 0, added: 0 }); a.kws++; a.runs += s.runs; a.found += s.found || 0; a.good += s.good || s.hot || 0; a.dup += s.dup || 0; a.added += s.added || 0; };
    const rows = []; for (const plat of ['xhs', 'dy']) for (const x of P) { const s = K[kk(plat, x.kw)]; if (!s || !s.runs) continue; add(plat + '|type|' + x.type, s); if (x.t.suf) add(plat + '|suf|' + x.t.suf, s); rows.push({ plat, kw: x.kw, type: x.type, runs: s.runs, found: s.found || 0, good: s.good || s.hot || 0, dup: s.dup || 0, added: s.added || 0, state: s.state || 'ok', next: s.next || 0 }); }
    const tot = { all: P.length }; ['xhs', 'dy'].forEach(pl => { tot[pl] = P.filter(x => K[kk(pl, x.kw)] && K[kk(pl, x.kw)].runs).length; });
    rows.sort((a, b) => b.good / b.runs - a.good / a.runs || b.runs - a.runs);
    return { ok: true, tot, types: TYPES, agg: Object.entries(agg).map(([k, v]) => { const [plat, kind, key] = k.split('|'); return Object.assign({ plat, kind, key, name: kind === 'type' ? TYPES[key] : key }, v); }), best: rows.slice(0, 40), worst: rows.filter(r => r.state === 'low').slice(-40).reverse(), low: rows.filter(r => r.state === 'low').length };
  }

  /* ---------- 插件交来的搜索列表 ---------- */
  async function list(b) {
    const kw = String(b.kw || '').slice(0, 40); const now = Date.now(); const plat = b.plat === 'dy' ? 'dy' : 'xhs';
    if (plat === 'dy') return listDy(b, kw, now);
    const L = (Array.isArray(b.list) ? b.list : []).filter(x => x && /^[0-9a-f]{24}$/.test(x.id));
    const cands = L.map(x => { const t = x.time || idTime(x.id) || now; const days = Math.max(1, (now - t) / DAY); return Object.assign({}, x, { days, likes: num(x.likes), collects: num(x.collects), daily: (num(x.collects) + num(x.shares)) / days }); })
      .filter(x => x.days <= 180 ? (x.likes >= 1000 || x.collects >= 500 || x.daily >= 5) : x.days <= 1100 && (x.likes >= 3000 || x.collects >= 1500));
    const good = cands.length; const dup = cands.filter(x => IDX.has(x.id)).length; for (let i = cands.length - 1; i >= 0; i--) if (IDX.has(cands[i].id) || dupCand(cands[i].title, cands[i].author)) cands.splice(i, 1); /* 同样内容库里已有的也不读 */
    cands.sort((a, c) => (c.likes + c.collects) - (a.likes + a.collects));
    const read = cands.slice(0, Math.max(0, Math.min(+b.left || 4, 4))).map(x => ({ id: x.id, url: x.url, cover: x.cover || '', kind: x.kind || x.type || '' }));
    record('xhs', kw, { found: L.length, good, dup, added: read.length });
    blog(`「${kw}」列表 ${L.length} 篇，达标没收过的 ${cands.length} 篇，读 ${read.length} 篇`);
    return { ok: true, read };
  }
  /* 抖音：只读搜索列表（点赞/收藏/封面/文案都在列表里），不点进每条视频，对账号更安全；达标的直接入库 */
  async function listDy(b, kw, now) {
    const L = (Array.isArray(b.list) ? b.list : []).filter(x => x && /^\d{8,25}$/.test(String(x.id)));
    const cands = L.map(x => { const t = x.time || now; return Object.assign({}, x, { nid: 'dy' + x.id, days: Math.max(1, (now - t) / DAY), likes: num(x.likes), collects: num(x.collects) }); })
      .filter(x => x.days <= 180 ? (x.likes >= 5000 || x.collects >= 2000) : x.days <= 1100 && (x.likes >= 30000 || x.collects >= 10000));
    const good = cands.length; const dup = cands.filter(x => IDX.has(x.nid)).length; for (let i = cands.length - 1; i >= 0; i--) if (IDX.has(cands[i].nid) || dupCand(cands[i].title, cands[i].author)) cands.splice(i, 1);
    cands.sort((a, c) => (c.likes + c.collects * 2) - (a.likes + a.collects * 2));
    let added = 0; for (const x of cands.slice(0, 10)) { try { const r = await ingest({ plat: 'dy', kw, cover: x.cover, kind: x.kind, note: { id: x.nid, title: x.title, desc: x.title, author: x.author, time: x.time, likes: x.likes, collects: x.collects, comments: x.comments, shares: x.shares, poi: x.poi || '', type: x.kind === 'note' ? 'note' : 'video', images: [] }, url: `https://www.douyin.com/${x.kind === 'note' ? 'note' : 'video'}/${x.id}` }); if (r && r.id) added++; } catch (e) { } }
    record('dy', kw, { found: L.length, good, dup, added });
    blog(`抖音「${kw}」列表 ${L.length} 条，达标没收过的 ${cands.length} 条，入库 ${added} 条`);
    return { ok: true, read: [], added };
  }
  async function getImg(u) {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36', referer: /douyin|byteimg|bytecdn/.test(u) ? 'https://www.douyin.com/' : 'https://www.xiaohongshu.com/' }, signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error('HTTP ' + r.status); const ct = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
    return { buf: Buffer.from(await r.arrayBuffer()), ext: /png/.test(ct) ? 'png' : /webp/.test(ct) ? 'webp' : 'jpg' };
  }
  let q = Promise.resolve();
  function ingest(b) { const p = q.then(() => ingest1(b)); q = p.catch(() => { }); return p; }
  async function ingest1(b) {
    const x = b.note || {}; const id = String(x.id || ''); if (!BID.test(id)) throw new Error('缺少笔记ID'); const dy = id.startsWith('dy');
    const old = IDX.has(id) ? rj(path.join(ND, id + '.json'), {}) : null; const ok = u => /^https?:\/\/[^/]*(xhscdn|xiaohongshu|douyinpic|douyincdn|byteimg|bytecdn|douyinstatic)\.(com|net|cn)\//.test(u);
    let images = (Array.isArray(x.images) ? x.images : []).filter(ok).slice(0, 9); if (!images.length && ok(String(b.cover || ''))) images = [String(b.cover)];
    const dir = path.join(ID, id); fs.mkdirSync(dir, { recursive: true }); const files = (old && old.files) || [];
    if (!files.length) for (let i = 0; i < images.length; i++) { try { const g = await getImg(images[i]); const f = `${i + 1}.${g.ext}`; fs.writeFileSync(path.join(dir, f), g.buf); files.push(f); } catch (e) { } }
    if (!files.length && !old) { try { fs.rmdirSync(dir); } catch (e) { } blog(`没读到图，不入库：${String(x.title || id).slice(0, 16)}`); return { ok: true, skip: 'noimg', images: 0 }; }
    const kw = String(b.kw || '').slice(0, 40); const t = x.time || (dy ? 0 : idTime(id));
    const note = Object.assign(old || { firstAt: Date.now(), kws: [], kt: {} }, {
      id, platform: dy ? 'dy' : 'xhs', url: dy ? String(b.url || `https://www.douyin.com/video/${id.slice(2)}`) : `https://www.xiaohongshu.com/explore/${id}`, poi: String(x.poi || '').slice(0, 40), title: String(x.title || '').slice(0, 200), desc: String(x.desc || '').slice(0, 4000), tags: (x.tags || []).map(String).slice(0, 20),
      author: String(x.author || ''), time: t, ip: x.ip || '', type: x.type === 'video' || /video/.test(String(b.kind || '')) ? 'video' : 'note',
      likes: num(x.likes), collects: num(x.collects), comments: num(x.comments), shares: num(x.shares), files, at: Date.now(),
      topComments: (Array.isArray(b.comments) ? b.comments : []).filter(c => c && c.text).sort((a, c) => num(c.likes) - num(a.likes)).slice(0, 8).map(c => ({ t: String(c.text).slice(0, 150), l: num(c.likes) }))
    });
    if (kw && !note.kws.includes(kw)) { note.kws.push(kw); note.kt = Object.assign({}, tagOf(kw), note.kt || {}); }
    wj(path.join(ND, id + '.json'), note); IDX.set(id, slim(note)); markDups(); blog(`入库《${note.title.slice(0, 18)}》赞 ${note.likes} 藏 ${note.collects}`);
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
          const p = `下面是一篇${n.platform === 'dy' ? '抖音' : '小红书'}美食帖子。判断它火的是什么吃的，只输出 JSON，不要别的字。
标题：${n.title}
正文：${String(n.desc || '').slice(0, 600)}
话题：${(n.tags || []).join(' ')}
发帖 IP 属地：${n.ip || '不知道'}${n.poi ? `；带的门店定位：${n.poi}` : ''}；搜到它用的词：${(n.kws || []).join('、')}${kt.city ? `（词里的城市：${kt.city}）` : ''}
输出：{"城市":"店或产品所在城市，只写城市名如 广州，看不出写空","省份":"如 广东，看不出写空","品类":"从 ${TX.cats.map(c => c.name).join('/')} 里选一个，都不像写 其他","产品":["火的具体吃的，用通用叫法，最多 3 个，最主要的放第一个；下面清单里有的一定照清单写（如 深井烧鹅 写 烧鹅）：${canonList().join('、')}"],"店名":"写了就填，没有写空","价格":"如 人均50 或 一份18元，没写就空","形式":"${FORMS.join('|')} 选一个","卖点":"10 个字以内，它为什么火","是美食":true}`;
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
  const heat = x => x.likes + x.collects * 2 + x.comments * 3;
  /* ---------- 12-03 晚 整理（林总：品有重复、文章也重复，虽然品类名字不一样）----------
     ① 产品名归一：AI 起的名字（深井烧鹅、烧鹅濑粉、顺德双皮奶…）先查别名表 TX.alias，再对到分类里的标准产品（包含关系，长的优先），对不上的保留原名
     ② 一篇帖子只算在它的主产品（第一个）下面，不再同时出现在三个品里；品类跟着主产品走
     ③ 同一篇内容（同作者同标题、长标题一样、正文开头 60 字一样）只留热度最高的一篇，其余记 dupOf，列表里不显示，以后搜到也不再点进去读 */
  const ALIAS0 = { 柠檬茶: '手打柠檬茶', 鸭仔饭: '烧鹅', 烧鹅饭: '烧鹅', 叉烧饭: '叉烧', 烧肉: '脆皮烧肉', 白切鸡饭: '白切鸡', 早茶: '虾饺', 布拉肠: '肠粉', 猪肠粉: '肠粉', 生滚粥: '砂锅粥', 牛杂: '牛杂' };
  let CANON = null; const canonList = () => CANON || (CANON = [].concat(...TX.cats.map(c => c.prods)).filter(p => p && p.length >= 2).sort((a, b) => b.length - a.length));
  function canonProd(p) { p = String(p || '').replace(/[\s·・,，。!！~～]/g, '').trim(); if (!p) return ''; const A = Object.assign({}, ALIAS0, TX.alias || {}); if (A[p]) return A[p]; const L = canonList(); if (L.includes(p)) return p;
    const r = L.find(t => p.includes(t)) || (p.length >= 2 ? L.find(t => t.includes(p)) : '') || p; return A[r] || r; }
  const normT = s => String(s || '').toLowerCase().replace(/[^一-龥a-z0-9]/g, '');
  const dupKeys = x => { const t = normT(x.title), k = []; if (t.length >= 4 && x.author) k.push('a:' + x.author + '|' + t); if (t.length >= 12) k.push('t:' + t); if (x.dfp && x.dfp.length >= 30) k.push('d:' + x.dfp); return k; };
  const DUPK = new Map(); let dupN = 0;
  function markDups() { DUPK.clear(); dupN = 0; const L = [...IDX.values()].filter(x => !x.hide).sort((a, b) => heat(b) - heat(a) || (a.firstAt || 0) - (b.firstAt || 0));
    for (const x of L) { delete x.dupOf; const ks = dupKeys(x); const hit = ks.map(k => DUPK.get(k)).find(Boolean); if (hit) { x.dupOf = hit; dupN++; } else ks.forEach(k => DUPK.set(k, x.id)); } return dupN; }
  const dupCand = (title, author) => dupKeys({ title, author }).some(k => DUPK.has(k));
  const tg = x => { const a = x.ai && !x.ai.err ? x.ai : {}; const k = x.kt || {}; const ps = [...new Set((a.prods && a.prods.length ? a.prods : k.prod ? [k.prod] : []).map(canonProd).filter(Boolean))]; return { region: a.region || k.region || '', city: cityOf(a.city || k.city || ''), cat: (ps[0] && catOfProd(ps[0])) || a.cat || k.cat || '', prods: ps, form: a.form || '' }; };
  try { markDups(); } catch (e) { }
  function filtered(f) {
    let L = [...IDX.values()].filter(x => !(x.ai && x.ai.food === false) && !x.hide && !x.dupOf);
    const T = x => x._t || (x._t = tg(x));
    if (f.plat) L = L.filter(x => (x.platform || 'xhs') === f.plat);
    if (f.region) L = L.filter(x => T(x).region === f.region);
    if (f.city) L = L.filter(x => T(x).city === f.city);
    if (f.cat) L = L.filter(x => T(x).cat === f.cat);
    if (f.prod) L = L.filter(x => T(x).prods.includes(f.prod));
    if (f.form) L = L.filter(x => T(x).form === f.form);
    if (f.days) L = L.filter(x => (x.time || 0) >= Date.now() - +f.days * DAY);
    if (f.star === '1') L = L.filter(x => ST[x.id]);
    if (f.q) { const ws = String(f.q).trim().split(/\s+/).filter(Boolean); L = L.filter(x => { const t = [x.title, x.author, (x.ai && x.ai.shop) || '', (x.ai && x.ai.why) || '', T(x).prods.join(' '), T(x).city, T(x).cat, (x.kws || []).join(' '), (x.tags || []).join(' '), x.poi || ''].join(' '); return ws.every(w => t.includes(w)); }); }
    return L;
  }
  function facets(L) { const F = { region: {}, city: {}, cat: {}, prod: {}, form: {} }; L.forEach(x => { const t = tg(x); ['region', 'city', 'cat', 'form'].forEach(k => { if (t[k]) F[k][t[k]] = (F[k][t[k]] || 0) + 1; }); t.prods.slice(0, 1).forEach(p => { F.prod[p] = (F.prod[p] || 0) + 1; }); }); const o = {}; for (const k in F) o[k] = Object.entries(F[k]).sort((a, b) => b[1] - a[1]); return o; }
  function query(f) {
    f = f || {}; IDX.forEach(x => { delete x._t; }); const L = filtered(f);
    const key = { heat, likes: x => x.likes, collects: x => x.collects, new: x => x.time || 0, in: x => x.firstAt }[f.sort] || heat; L.sort((a, b) => key(b) - key(a));
    const off = +f.off || 0; return { ok: true, total: L.length, all: IDX.size, items: L.slice(off, off + Math.min(+f.n || 60, 120)).map(x => Object.assign({}, x, { t: tg(x), star: !!ST[x.id] })), facets: facets(L), sum: f.q ? present(L) : null, taxo: taxoBrief() };
  }
  /* 搜某个品时：哪种呈现方式（探店实拍/单品特写/排队现场…）、哪个平台流量好——按平均赞藏评比 */
  function present(L) {
    const g = (key) => { const M = {}; L.forEach(x => { const k = key(x) || '没分出来'; const a = M[k] || (M[k] = { k, n: 0, likes: 0, collects: 0, comments: 0, top: null }); a.n++; a.likes += x.likes; a.collects += x.collects; a.comments += x.comments; if (!a.top || heat(x) > heat(a.top)) a.top = x; }); return Object.values(M).map(a => ({ k: a.k, n: a.n, likes: Math.round(a.likes / a.n), collects: Math.round(a.collects / a.n), comments: Math.round(a.comments / a.n), heat: Math.round((a.likes + a.collects * 2 + a.comments * 3) / a.n), top: { id: a.top.id, title: a.top.title, url: a.top.url, likes: a.top.likes, collects: a.top.collects } })).sort((a, b) => b.heat - a.heat); };
    return { n: L.length, form: g(x => tg(x).form), plat: g(x => (x.platform === 'dy' ? '抖音' : '小红书') + (x.type === 'video' ? '·视频' : '·图文')), city: g(x => tg(x).city).slice(0, 8) };
  }
  /* 按产品汇总：在几个城市火过、火了多久、最近还火不火 */
  function prods(f) {
    f = Object.assign({}, f || {}); const only = f.prod; delete f.prod; IDX.forEach(x => { delete x._t; }); const L = filtered(f); const M = new Map();
    L.forEach(x => { const t = tg(x); t.prods.slice(0, 1).forEach(p => { if (only && p !== only) return; const g = M.get(p) || { prod: p, cat: catOfProd(p) || t.cat, n: 0, likes: 0, collects: 0, cities: {}, regions: {}, t0: Infinity, t1: 0, top: null, prices: [], forms: {}, plats: {} }; g.n++; g.plats[x.platform || 'xhs'] = (g.plats[x.platform || 'xhs'] || 0) + 1; g.likes += x.likes; g.collects += x.collects; if (t.city) g.cities[t.city] = (g.cities[t.city] || 0) + 1; if (t.region) g.regions[t.region] = (g.regions[t.region] || 0) + 1; const tm = x.time || 0; if (tm) { g.t0 = Math.min(g.t0, tm); g.t1 = Math.max(g.t1, tm); } if (!g.top || heat(x) > heat(g.top)) g.top = x; if (x.ai && x.ai.price) g.prices.push(x.ai.price); if (t.form) g.forms[t.form] = (g.forms[t.form] || 0) + 1; M.set(p, g); }); });
    const now = Date.now(); const out = [...M.values()].map(g => ({ prod: g.prod, cat: g.cat, n: g.n, plats: g.plats, likes: g.likes, collects: g.collects, cities: Object.entries(g.cities).sort((a, b) => b[1] - a[1]), regions: Object.entries(g.regions).sort((a, b) => b[1] - a[1]), span: g.t1 && g.t0 < Infinity ? Math.round((g.t1 - g.t0) / DAY) : 0, first: g.t0 < Infinity ? g.t0 : 0, last: g.t1, recent: g.t1 >= now - 30 * DAY, longHot: g.t0 < Infinity && (g.t1 - g.t0) >= 180 * DAY, prices: [...new Set(g.prices)].slice(0, 6), forms: Object.entries(g.forms).sort((a, b) => b[1] - a[1]), top: g.top ? { id: g.top.id, title: g.top.title, file: (g.top.files || [])[0] || '' } : null, star: !!ST['p:' + g.prod] }));
    const key = { n: x => x.n, cities: x => x.cities.length, hot: x => x.likes + x.collects * 2, span: x => x.span, new: x => x.last }[f.sort] || (x => x.n * 1000 + x.likes / 100);
    out.sort((a, b) => key(b) - key(a)); return { ok: true, total: out.length, items: (f.star === 'p' ? out.filter(x => x.star) : out).slice(0, 300) };
  }
  function get(id) { const n = rj(path.join(ND, id + '.json'), null); if (!n) return null; return Object.assign(n, { t: tg(n), star: !!ST[n.id] }); }
  function star(b) { const k = b.prod ? 'p:' + String(b.prod).slice(0, 12) : String(b.id || ''); if (!k || (!b.prod && !IDX.has(k))) return { ok: false, error: '没这篇' }; if (b.on === false || (b.on === undefined && ST[k])) delete ST[k]; else ST[k] = Date.now(); wj(SF, ST); return { ok: true, on: !!ST[k] }; }
  /* 删除（林总 12-03）：只是藏起来、文件留着，库里还认得这篇，以后搜到也不会再收进来；on:false 可以放回来 */
  function hide(b) { const id = String(b.id || ''); const f = path.join(ND, id + '.json'); const n = rj(f, null); if (!n) return { ok: false, error: '没这篇' }; if (b.on === false) delete n.hide; else n.hide = Date.now(); wj(f, n); IDX.set(id, slim(n)); blog((n.hide ? '删除' : '放回') + '《' + String(n.title || id).slice(0, 18) + '》'); return { ok: true, hide: !!n.hide }; }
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
  function taxoBrief() { return { regions: TX.regions, districts: TX.districts || {}, cats: TX.cats.map(c => ({ name: c.name, w: c.w, sg: c.sg || [], prods: c.prods })), suffixGroups: TX.suffixGroups || {}, mix: TX.mix || TAXO0.mix, types: TYPES, focusCities: TX.focusCities, extra: (TX.extra || []).map(x => ({ kw: x.kw, push: !!x.push })) }; }
  function setTaxo(b) {
    const s = v => String(v || '').trim().slice(0, 16); const arr = v => (Array.isArray(v) ? v : String(v || '').split(/[,，、\s]+/)).map(s).filter(Boolean);
    const op = b.op; CANON = null;
    if (op === 'alias') { /* 合并产品：把 from 这个叫法并进 to（to 空 = 取消合并），林总 12-03 */ const f = s(b.from), t = s(b.to); if (!f) return { ok: false, error: '没写要并的产品' }; TX.alias = TX.alias || {}; if (t && t !== f) TX.alias[f] = canonProd(t); else delete TX.alias[f]; }
    else if (op === 'addProd') { const c = TX.cats.find(x => x.name === s(b.cat)); const p = s(b.prod); if (!c || !p) return { ok: false, error: '品类或产品没写' }; if (!c.prods.includes(p)) c.prods.push(p); }
    else if (op === 'delProd') { TX.cats.forEach(c => { c.prods = c.prods.filter(p => p !== s(b.prod)); }); }
    else if (op === 'addCat') { const n = s(b.name); if (!n || TX.cats.some(c => c.name === n)) return { ok: false, error: '品类名没写或重复' }; TX.cats.push({ name: n, w: s(b.w) || n, sg: ['热度', '消费'], prods: arr(b.prods) }); }
    else if (op === 'delCat') { TX.cats = TX.cats.filter(c => c.name !== s(b.name)); }
    else if (op === 'addCity') { const r = s(b.region), c = s(b.city); if (!r || !c) return { ok: false, error: '地区或城市没写' }; Object.values(TX.regions).forEach(L => { const i = L.indexOf(c); if (i >= 0) L.splice(i, 1); }); (TX.regions[r] = TX.regions[r] || []).push(c); }
    else if (op === 'delCity') { Object.values(TX.regions).forEach(L => { const i = L.indexOf(s(b.city)); if (i >= 0) L.splice(i, 1); }); }
    else if (op === 'focus') { TX.focusCities = arr(b.cities).slice(0, 30); }
    else if (op === 'sgWords') { const g = s(b.group); if (!g) return { ok: false, error: '后缀组没写' }; TX.suffixGroups = TX.suffixGroups || {}; const w = arr(b.words).slice(0, 8); if (w.length) TX.suffixGroups[g] = w; else delete TX.suffixGroups[g]; }
    else if (op === 'catSg') { const c = TX.cats.find(x => x.name === s(b.cat)); if (!c) return { ok: false, error: '没这个品类' }; c.sg = arr(b.groups).filter(g => (TX.suffixGroups || {})[g]); }
    else if (op === 'mix') { const m = {}; Object.keys(TYPES).forEach(t => { m[t] = Math.max(0, Math.min(100, Math.round(+((b.mix || {})[t]) || 0))); }); if (!Object.values(m).some(Boolean)) return { ok: false, error: '比例不能全是 0' }; TX.mix = m; }
    else if (op === 'addDist') { const d = s(b.name), c = s(b.city); if (!d || !c) return { ok: false, error: '区县或上级城市没写' }; TX.districts = Object.assign(TX.districts || {}, { [d]: c }); }
    else if (op === 'delDist') { if (TX.districts) delete TX.districts[s(b.name)]; }
    else if (op === 'addKw') { const kw = s(b.kw); if (!kw) return { ok: false, error: '关键词没写' }; TX.extra = (TX.extra || []).filter(x => x.kw !== kw); const t = {}; if (b.city) { t.city = s(b.city); t.region = cityRegion(t.city); } if (b.cat) t.cat = s(b.cat); if (b.prod) t.prod = s(b.prod); TX.extra.unshift({ kw, t, push: b.push !== false ? 1 : 0, at: Date.now() }); TX.extra = TX.extra.slice(0, 200); }
    else if (op === 'delKw') { TX.extra = (TX.extra || []).filter(x => x.kw !== s(b.kw)); }
    else if (op === 'reset') { TX = JSON.parse(JSON.stringify(TAXO0)); }
    else return { ok: false, error: '不认识的操作' };
    wj(TF, TX); return { ok: true, taxo: taxoBrief() };
  }
  function status() {
    const P = pool(); const run = P.filter(x => (K[x.kw] && K[x.kw].runs) || (K['dy:' + x.kw] && K['dy:' + x.kw].runs)).length; const today = bjDay(); const todayKws = Object.entries(K).filter(([, s]) => s.day === today).map(([k]) => k);
    let tagged = 0; IDX.forEach(x => { if (x.ai && !x.ai.err) tagged++; });
    let xhs = 0, dyN = 0; IDX.forEach(x => { if (x.platform === 'dy') dyN++; else xhs++; });
    return { ok: true, total: IDX.size, xhs, dy: dyN, devs: devList(), tagged, tagQ: TQ.length, kwAll: P.length, kwRun: run, today: todayKws, log: LG.slice(0, 40), on: cfg.bpOn !== false && (!on || on()), share: cfg.bpShare || 1 };
  }
  function imgPath(id, f) { if (!BID.test(id) || !/^\d+\.(jpg|png|webp)$/.test(f)) return null; const p = path.join(ID, id, f); return fs.existsSync(p) ? p : null; }
  async function thumb(id, f, w) {
    const src = imgPath(id, f); if (!src) return null; w = Math.max(120, Math.min(+w || 360, 720)); const t = path.join(THD, `${id}-${f.replace(/\W/g, '_')}-${w}.jpg`); if (fs.existsSync(t)) return t;
    try { const C = require('@napi-rs/canvas'); const im = await C.loadImage(fs.readFileSync(src)); if (im.width <= w) return src; const h = Math.round(im.height * w / im.width); const cv = C.createCanvas(w, h); cv.getContext('2d').drawImage(im, 0, 0, w, h); fs.writeFileSync(t, await cv.encode('jpeg', 78)); return t; } catch (e) { return src; }
  }

  /* ---------- 多台电脑 × 小红书/抖音 分别排队（林总 12-03：三台电脑、两个平台一起跑） ----------
   * 每台电脑的插件有自己的编号（dev），每台电脑的每个平台一条线（lane）：各自算轮次、额度、休息、碰到验证各停各的
   * 每个号的节奏和原来夜间采集一样慢；电脑多了总量才多。词由服务器统一发，同一天同一平台不会两台搜同一个词
   * 攻略平台的夜间采集（glib）只给一台电脑（gl=true，第一台来问的那台，一般是林总自己的电脑），其他电脑的小红书只跑爆品
   */
  const DVF = path.join(D, 'dev.json'); let DV = rj(DVF, { devs: {} }); const saveDV = () => wj(DVF, DV);
  const CAPS = { xhs: { n: { kw: 30, detail: 150, per: [2, 3], rest: [20, 40] }, d: { kw: 12, detail: 45, per: [1, 2], rest: [60, 90] } }, dy: { n: { kw: 30, per: [2, 3], rest: [20, 40] }, d: { kw: 15, per: [1, 2], rest: [45, 75] } } };
  const bjH = () => new Date(Date.now() + 8 * 3600e3).getUTCHours(); const isNight = () => { const h = bjH(); return h >= 22 || h < 7; };
  const winKey = () => { const d = new Date(Date.now() + 8 * 3600e3); if (isNight()) { if (d.getUTCHours() < 12) d.setUTCDate(d.getUTCDate() - 1); return 'n' + d.toISOString().slice(0, 10); } return 'd' + d.toISOString().slice(0, 10); };
  const okDev = id => /^[A-Za-z0-9]{6,24}$/.test(String(id || ''));
  function devOf(id, name) {
    if (!okDev(id)) return null; let d = DV.devs[id];
    if (!d) { const first = !Object.values(DV.devs).some(x => x.gl); d = DV.devs[id] = { name: devNo(), first: Date.now(), gl: first, xhs: !first, dy: true, lanes: {}, pause: {} }; blog(`新电脑接入：${d.name} 号${first ? '（跑攻略平台采集 + 抖音爆品）' : '（跑小红书爆品 + 抖音爆品）'}`); }
    /* 林总 12-03：不用自己起名、不用选跑什么，按接入顺序自动编 01、02、03，分工服务器定 */ d.last = Date.now(); return d;
  }
  const devNo = () => { const used = new Set(Object.values(DV.devs).map(x => x.name)); for (let i = 1; ; i++) { const n = String(i).padStart(2, '0'); if (!used.has(n)) return n; } };
  Object.values(DV.devs).sort((a, b) => (a.first || 0) - (b.first || 0)).forEach(x => { if (!/^\d{2}$/.test(x.name || '')) x.name = devNo(); });
  const lane = (d, plat) => { const k = winKey(); let L = d.lanes[plat]; if (!L || L.key !== k) L = d.lanes[plat] = { key: k, kw: 0, detail: 0, rounds: 0, running: 0, nextAt: L && L.nextAt || 0, blocked: '' }; return L; };
  /* glib 问：这台电脑跑不跑攻略平台采集（老插件不带 dev，照旧放行） */
  function glAllowed(id, name) { if (!okDev(id)) return true; const d = devOf(id, name); saveDV(); return !!d.gl; }
  /* 别的电脑在跑小红书爆品时，攻略那台就不再分词给爆品库（攻略恢复原来的速度） */
  const otherXhs = () => Object.values(DV.devs).some(d => !d.gl && d.xhs && Date.now() - (d.last || 0) < 6 * 3600e3);
  function need(id, plat, name) {
    plat = plat === 'dy' ? 'dy' : 'xhs'; const d = devOf(id, name); if (!d) return { ok: true, task: 'none', why: '插件太旧，没有电脑编号' };
    saveDV(); if (cfg.bpOn === false || (on && !on())) return { ok: true, task: 'none', why: '爆品库采集已关' };
    if (!d[plat]) return { ok: true, task: 'none', why: `这台电脑不跑${plat === 'dy' ? '抖音' : '小红书'}爆品` };
    const now = Date.now(); const pz = (d.pause || {})[plat]; if (pz && now < pz.until) return { ok: true, task: 'none', why: '碰到过验证，' + (pz.hand ? '已停，等人点恢复' : '暂停到 ' + new Date(pz.until + 8 * 3600e3).toISOString().slice(5, 16)) };
    const L = lane(d, plat); const C = CAPS[plat][isNight() ? 'n' : 'd'];
    if (L.blocked) return { ok: true, task: 'none', why: '碰到验证，已停' };
    if (L.kw >= C.kw || (C.detail && L.detail >= C.detail)) return { ok: true, task: 'none', why: (isNight() ? '今晚' : '白天') + '额度用完' };
    if (L.nextAt && now < L.nextAt) return { ok: true, task: 'none', why: '休息中' };
    if (L.running && now - L.running < 40 * 60e3) return { ok: true, task: 'none', why: '上一轮还没跑完' };
    const k = C.per[0] + Math.floor(Math.random() * (C.per[1] - C.per[0] + 1)); const kws = pick(Math.min(k, C.kw - L.kw), plat);
    if (!kws.length) { saveDV(); return { ok: true, task: 'none', why: '没有可跑的词' }; }
    L.running = now; L.rounds++; L.kw += kws.length; saveDV(); blog(`${d.name || id} · ${plat === 'dy' ? '抖音' : '小红书'} 第 ${L.rounds} 轮：${kws.join('、')}`);
    return { ok: true, task: 'round', plat, kws, perKw: 4, detailLeft: C.detail ? C.detail - L.detail : 0 };
  }
  function laneLeft(id) { const d = okDev(id) && DV.devs[id]; if (!d) return 0; const L = lane(d, 'xhs'); const C = CAPS.xhs[isNight() ? 'n' : 'd']; return Math.max(0, Math.min(4, C.detail - L.detail)); }
  function laneSpend(id) { const d = okDev(id) && DV.devs[id]; if (!d) return; lane(d, 'xhs').detail++; saveDV(); }
  function roundDone(b) { const d = okDev(b.dev) && DV.devs[b.dev]; if (!d) return { ok: true }; const plat = b.plat === 'dy' ? 'dy' : 'xhs'; const L = lane(d, plat); const [a, z] = CAPS[plat][isNight() ? 'n' : 'd'].rest; L.running = 0; L.nextAt = Date.now() + (a + Math.random() * (z - a)) * 60e3; if (b.err) blog(`${d.name || b.dev} 本轮出错：${String(b.err).slice(0, 60)}`); saveDV(); return { ok: true, nextAt: L.nextAt }; }
  function blockedB(b) {
    const d = okDev(b.dev) && DV.devs[b.dev]; if (!d) return { ok: true }; const plat = b.plat === 'dy' ? 'dy' : 'xhs'; const L = lane(d, plat); const why = String(b.why || '验证').slice(0, 60);
    L.blocked = why; L.running = 0; d.pause = d.pause || {}; d.pause[plat] = { until: Date.now() + 365 * DAY, why, at: Date.now(), hand: 1 }; saveDV(); /* 熔断：不自动恢复，要人在页面上点「恢复」 */
    const msg = `⚠️ 爆品库采集：「${d.name || b.dev}」这台电脑的${plat === 'dy' ? '抖音' : '小红书'}号碰到验证（${why}），这条线已停（其他电脑、其他平台照跑）。请在那台电脑上打开${plat === 'dy' ? '抖音' : '小红书'}看看账号有没有异常、手动过一下验证，没问题了再到攻略平台「爆品库 → 电脑」点「恢复」。`;
    blog(msg); if (notify) notify(msg).catch(() => { }); return { ok: true };
  }
  /* 老板/运营在页面里改：电脑名字、这台跑什么（攻略 / 小红书爆品 / 抖音爆品）、解除暂停 */
  function setDev(b) {
    const d = okDev(b.id) && DV.devs[b.id]; if (!d) return { ok: false, error: '没这台电脑' };
    if (b.name !== undefined) d.name = String(b.name).trim().slice(0, 20);
    if (b.gl === true) Object.values(DV.devs).forEach(x => { x.gl = false; }); if (b.gl !== undefined) d.gl = !!b.gl;
    ['xhs', 'dy'].forEach(k => { if (b[k] !== undefined) d[k] = !!b[k]; });
    if (b.unpause) { d.pause = {}; Object.values(d.lanes || {}).forEach(L => { L.blocked = ''; L.running = 0; L.nextAt = 0; }); }
    if (b.del) delete DV.devs[b.id]; saveDV(); return { ok: true, devs: devList() };
  }
  function devList() {
    const now = Date.now(); return Object.entries(DV.devs).map(([id, d]) => ({ id, name: d.name, gl: !!d.gl, xhs: !!d.xhs, dy: !!d.dy, last: d.last || 0, online: now - (d.last || 0) < 30 * 60e3,
      lanes: Object.fromEntries(['xhs', 'dy'].map(p => { const L = (d.lanes || {})[p] || {}; const pz = (d.pause || {})[p]; return [p, { kw: L.key === winKey() ? L.kw || 0 : 0, detail: L.key === winKey() ? L.detail || 0 : 0, nextAt: L.nextAt || 0, blocked: L.blocked || '', pause: pz && pz.until > now ? pz : null }]; })) }));
  }

  /* ---------- 人工放进来的好帖子（林总 12-03）：页面贴链接 → 排队 → 哪台电脑的插件有空就去打开读 → 入库（不看赞藏门槛），标「人工推荐」 ----------
   * 服务器自己不去打开小红书/抖音（会被拦，也不合规矩），一律交给插件在已登录的浏览器里慢慢读 */
  const AQF = path.join(D, 'addq.json'); let AQ = rj(AQF, []); const saveAQ = () => wj(AQF, AQ.slice(-500));
  function parseLink(t) {
    t = String(t || ''); const u = (t.match(/https?:\/\/[^\s，。！？"'<>（）【】]+/) || [])[0] || ''; if (!u) return null;
    let m = u.match(/xiaohongshu\.com\/(?:explore|discovery\/item|search_result)\/([0-9a-f]{24})/); if (m) return { plat: 'xhs', url: u, nid: m[1] };
    m = u.match(/douyin\.com\/(?:video|note)\/(\d{8,25})/) || u.match(/[?&]modal_id=(\d{8,25})/); if (m) return { plat: 'dy', url: `https://www.douyin.com/video/${m[1]}`, nid: 'dy' + m[1] };
    if (/xhslink\.(com|cn)/.test(u)) return { plat: 'xhs', url: u, nid: '' }; if (/v\.douyin\.com|iesdouyin\.com/.test(u)) return { plat: 'dy', url: u, nid: '' };
    return { bad: '只认小红书、抖音的链接' };
  }
  function addLinks(b, who) {
    const lines = String(b.text || '').split(/\n+/).map(s => s.trim()).filter(Boolean).slice(0, 30); const why = String(b.why || '').trim().slice(0, 200); const out = [];
    for (const line of lines) {
      const p = parseLink(line); if (!p) continue; if (p.bad) { out.push({ line: line.slice(0, 40), err: p.bad }); continue; }
      if (p.nid && IDX.has(p.nid)) { const f = path.join(ND, p.nid + '.json'); const n = rj(f, null); if (n) { delete n.hide; n.pick = n.pick || { by: who, why, at: Date.now() }; wj(f, n); IDX.set(p.nid, slim(n)); } out.push({ line: line.slice(0, 40), ok: '库里已经有了，已标成人工推荐' }); continue; }
      if (AQ.some(x => x.status === 'wait' && (x.url === p.url || (p.nid && x.nid === p.nid)))) { out.push({ line: line.slice(0, 40), ok: '已经在排队了' }); continue; }
      AQ.push({ id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), plat: p.plat, url: p.url, nid: p.nid, why, by: who, at: Date.now(), status: 'wait', tries: 0 }); out.push({ line: line.slice(0, 40), ok: '已排队，插件有空就去读' });
    }
    if (!out.length) return { ok: false, error: '没找到小红书或抖音的链接' }; saveAQ(); blog(`${who || '有人'} 放进来 ${out.filter(x => /排队/.test(x.ok || '')).length} 篇等插件去读`); return { ok: true, out, q: aqList() };
  }
  const aqList = () => AQ.slice(-40).reverse().map(x => ({ id: x.id, plat: x.plat, url: x.url, why: x.why, by: x.by, at: x.at, status: x.status, err: x.err || '', nid: x.nid || '', title: x.title || '' }));
  /* 插件来领：每次 1 篇；这台电脑这个平台碰到过验证就不给；领了 20 分钟没交回来就放回去 */
  function aqNeed(dev, name) {
    const d = devOf(dev, name); if (!d) return { ok: true, item: null }; const now = Date.now(); saveDV();
    const x = AQ.find(y => y.status === 'wait' && (!y.lock || now - y.lock > 20 * 60e3) && !((d.pause || {})[y.plat] && d.pause[y.plat].until > now)); if (!x) return { ok: true, item: null };
    x.lock = now; x.dev = dev; x.tries++; saveAQ(); return { ok: true, item: { id: x.id, plat: x.plat, url: x.url, nid: x.nid } };
  }
  function aqDone(b) {
    const x = AQ.find(y => y.id === b.id); if (!x) return { ok: true }; x.lock = 0;
    if (b.ok) { x.status = 'done'; x.nid = b.nid || x.nid; x.title = String(b.title || '').slice(0, 60); x.doneAt = Date.now(); }
    else { x.err = String(b.err || '没读到').slice(0, 60); if (x.tries >= 3 || b.final) x.status = 'fail'; }
    saveAQ(); return { ok: true };
  }

  /* 网页/插件接口：web.js（插件口令、驾驶舱老板）和 glweb.js（攻略平台老板）共用 */
  async function api(sub, req, res, u, out, glib) {
    const rd = async () => { let b = ''; for await (const c of req) { b += c; if (b.length > 4e6) break; } return JSON.parse(b || '{}'); };
    const J = v => out(res, 200, JSON.stringify(v)); const qs = Object.fromEntries(u.searchParams);
    try {
      if (sub === 'list' && req.method === 'POST') { const b = await rd(); b.left = b.lane === 'bp' ? laneLeft(b.dev) : glib ? Math.min(4, glib.detailLeft()) : 4; return J(await list(b)); }
      if (sub === 'ingest' && req.method === 'POST') { const b = await rd(); if (b.lane === 'bp') laneSpend(b.dev); else if (b.lane !== 'add' && glib) glib.spend(); const r = await ingest(b); if (b.lane === 'add' && b.aq) { const x = AQ.find(y => y.id === b.aq); if (r.id) { const f = path.join(ND, r.id + '.json'); const n = rj(f, null); if (n) { delete n.hide; n.pick = n.pick || { by: (x && x.by) || '', why: (x && x.why) || '', at: Date.now() }; wj(f, n); IDX.set(r.id, slim(n)); } } aqDone({ id: b.aq, ok: !!r.id, nid: r.id, title: (b.note || {}).title, err: r.skip ? '没读到图' : '' }); } return J(r); }
      if (sub === 'q') return J(query(qs));
      if (sub === 'prods') return J(prods(qs));
      if (sub === 'status') { const o = status(); if (glib) { try { const g = glib.status(); o.gl = { day: g.day.kw || 0, dayDetail: g.day.detail || 0, night: g.night.kw || 0, nightDetail: g.night.detail || 0, pause: g.pause ? (g.pause.why || '碰到验证') : '' }; } catch (e) { } } return J(o); } /* 01 号电脑的小红书跑的是攻略平台爆款库，页面上要看得到它在跑 */
      if (sub === 'need') return J(need(qs.dev, qs.plat, qs.name));
      if (sub === 'round' && req.method === 'POST') return J(roundDone(await rd()));
      if (sub === 'blocked' && req.method === 'POST') return J(blockedB(await rd()));
      if (sub === 'dev' && req.method === 'POST') return J(setDev(await rd()));
      if (sub === 'kwstats') return J(kwStats());
      if (sub === 'taxo') return J(req.method === 'POST' ? setTaxo(await rd()) : { ok: true, taxo: taxoBrief() });
      if (sub === 'star' && req.method === 'POST') return J(star(await rd()));
      if (sub === 'tag' && req.method === 'POST') return J(retag(await rd()));
      if (sub === 'hide' && req.method === 'POST') return J(hide(await rd()));
      if (sub === 'add') return J(req.method === 'POST' ? addLinks(await rd(), String(u.searchParams.get('who') || '').slice(0, 20)) : { ok: true, q: aqList() });
      if (sub === 'addq') return J(req.method === 'POST' ? aqDone(await rd()) : aqNeed(qs.dev, qs.name));
      if (sub.startsWith('note/')) { const n = get(sub.slice(5)); return J(n ? { ok: true, note: n } : { ok: false, error: '没这篇' }); }
      const m = sub.match(/^img\/([0-9a-f]{24}|dy\d{8,25})\/(\d+\.(?:jpg|png|webp))$/);
      if (m) { const f = u.searchParams.get('w') ? await thumb(m[1], m[2], u.searchParams.get('w')) : imgPath(m[1], m[2]); if (!f) return out(res, 404, 'not found', 'text/plain'); return out(res, 200, fs.readFileSync(f), /png$/.test(f) ? 'image/png' : /webp$/.test(f) ? 'image/webp' : 'image/jpeg', { 'cache-control': 'private, max-age=2592000' }); }
      return out(res, 404, JSON.stringify({ ok: false, error: '没这个接口' }));
    } catch (e) { return J({ ok: false, error: e.message.slice(0, 200) }); }
  }
  return { api, nameOf: id => (DV.devs[id] || {}).name || '', glAllowed, otherXhs, on: () => cfg.bpOn !== false && (!on || on()), pick, list, ingest, kwStats, query, prods, get, star, retag, setTaxo, taxo: taxoBrief, status, imgPath, thumb, count: () => IDX.size, note: blog };
}
module.exports = { createBplib, TAXO0 };
