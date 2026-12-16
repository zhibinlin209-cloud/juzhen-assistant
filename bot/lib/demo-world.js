/* 演示用的虚拟世界（林总 12-10：拍 IP 录屏用，门店、账号、数据全是编的）
   demo.js 和 demo-*.js 这几个文件里的代码一律不读任何真实数据：不 require 飞书、store、gj、tuan 这些模块，也不读 data/ 目录。
   所有的数都由「门店 + 日期 + 指标名」算出来，同一天同一家店每次打开都一样，换时间段也对得上。
   要换品牌名、门店名、老板名，只改这个文件最上面。 */
'use strict';

const BOSS = 'Marklin';
const BRAND = '好味大排档';
const BRAND2 = '岭南食府';

/* size：生意规模（1 = 平均）；ads：投了哪些渠道（mt 推广通 / dy 本地推 / xhs 聚光）；seats：桌数 */
const STORES = [
  { id: 's1', name: `${BRAND}(天河店)`, short: '天河店', brand: BRAND, city: '广州', district: '天河', region: '广州', seats: 46, size: 1.25, ads: { mt: 1, dy: 1, xhs: 1 } },
  { id: 's2', name: `${BRAND}(海珠店)`, short: '海珠店', brand: BRAND, city: '广州', district: '海珠', region: '广州', seats: 36, size: 0.9, ads: { mt: 1 } },
  { id: 's3', name: `${BRAND}(福田店)`, short: '福田店', brand: BRAND, city: '深圳', district: '福田', region: '深圳', seats: 52, size: 1.4, ads: { mt: 1, dy: 1 } },
  { id: 's4', name: `${BRAND}(南山店)`, short: '南山店', brand: BRAND, city: '深圳', district: '南山', region: '深圳', seats: 44, size: 1.1, ads: { mt: 1, xhs: 1 } },
  { id: 's5', name: `${BRAND}(宝安店)`, short: '宝安店', brand: BRAND, city: '深圳', district: '宝安', region: '深圳', seats: 36, size: 0.85, ads: {} },
  { id: 's6', name: `${BRAND}(禅城店)`, short: '禅城店', brand: BRAND, city: '佛山', district: '禅城', region: '佛山', seats: 34, size: 0.8, ads: { mt: 1 } },
  { id: 's7', name: `${BRAND}(香洲店)`, short: '香洲店', brand: BRAND, city: '珠海', district: '香洲', region: '珠海', seats: 31, size: 0.75, ads: {} },
  { id: 's8', name: `${BRAND2}(越秀店)`, short: '越秀店', brand: BRAND2, city: '广州', district: '越秀', region: '广州', seats: 39, size: 0.95, ads: { mt: 1 } },
];
const byName = n => STORES.find(s => s.name === n || s.short === n || s.id === n) || null;

/* ---------- 可重复的随机数：同样的 key 永远给同样的数 ---------- */
function hash(str) { let h = 2166136261 >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } h += h << 13; h ^= h >>> 7; h += h << 3; h ^= h >>> 17; h += h << 5; return h >>> 0; }
const seed = (...k) => hash(k.join('|')) / 4294967296; /* [0,1) */
const noise = (amp, ...k) => 1 + (seed(...k) * 2 - 1) * amp; /* 1±amp */
const pick = (arr, ...k) => arr[Math.floor(seed(...k) * arr.length) % arr.length];
const int = (lo, hi, ...k) => lo + Math.floor(seed(...k) * (hi - lo + 1));
const r0 = n => Math.round(n), r1 = n => Math.round(n * 10) / 10, r2 = n => Math.round(n * 100) / 100;

/* ---------- 日期（北京时间） ---------- */
const bj = (ms = Date.now()) => new Date(ms + 8 * 3600e3);
const today = () => bj().toISOString().slice(0, 10);
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const yesterday = () => addDays(today(), -1);
/* 各 Agent 详情最上面「选月份」的名单：最近 24 个月，新的在前（12-16） */
const months = () => { const L = []; for (let d = yesterday().slice(0, 8) + '01'; L.length < 24; d = addDays(d, -1).slice(0, 8) + '01') L.push(d.slice(0, 7)); return L; };
const dates = (from, to) => { const out = []; if (!from || !to || from > to) return out; for (let d = from; d <= to && out.length < 800; d = addDays(d, 1)) out.push(d); return out; };
const wd = d => new Date(d + 'T00:00:00Z').getUTCDay(); /* 0 = 周日 */
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const isFuture = d => d > yesterday();

/* 每天的客流系数：周五六日高，周一二低；整体每年慢慢涨一点；每天有小波动 */
function dayF(d) {
  const w = [1.22, 0.86, 0.88, 0.92, 0.97, 1.15, 1.3][wd(d)];
  const days = (Date.parse(d) - Date.parse('2026-01-01')) / 864e5;
  return w * (1 + days * 0.0003) * noise(0.06, 'day', d);
}

/* ---------- 营业 ---------- */
function rev(s, d) {
  if (typeof s === 'string') s = byName(s);
  if (!s || isFuture(d)) return null;
  const f = dayF(d) * s.size * noise(0.09, 'rev', s.id, d);
  const total = r0(54700 * f); /* 8 家店一个月合计约 1500 万（林总 12-10 定） */
  const takeRate = 0.12 + seed('tk', s.id) * 0.1;
  const takeout = r0(total * takeRate * noise(0.15, 'tko', s.id, d));
  const dine = total - takeout;
  const avg = 95 + seed('avg', s.id) * 30; /* 人均 */
  const guests = r0(dine / avg);
  const tables = r0(guests / (3.1 + seed('tp', s.id) * 0.6));
  const flip = r1(tables / s.seats);
  const gross = r0(total * (1.12 + seed('gr', s.id, d) * 0.05));
  return { total, dine, takeout, gross, discount: gross - total, guests, tables, flip, orders: r0(tables + takeout / 70), avg: r0(dine / Math.max(1, guests)), wmOrders: r0(takeout / 68) };
}

/* ---------- 团购（美团 / 点评 / 抖音） ---------- */
const PRODUCTS = [
  { id: 'p1', plat: 'mt', name: '招牌双人餐', price: 168 },
  { id: 'p2', plat: 'mt', name: '四人欢聚餐', price: 328 },
  { id: 'p3', plat: 'mt', name: '100元代金券', price: 88 },
  { id: 'p4', plat: 'dp', name: '招牌双人餐', price: 168 },
  { id: 'p5', plat: 'dp', name: '六人宴请套餐', price: 528 },
  { id: 'p6', plat: 'dp', name: '100元代金券', price: 89 },
  { id: 'p7', plat: 'dy', name: '爆款双人套餐', price: 158 },
  { id: 'p8', plat: 'dy', name: '宵夜三人餐', price: 238 },
  { id: 'p9', plat: 'dy', name: '50元代金券', price: 42 },
];
const PLAT_NAME = { mt: '美团', dp: '点评', dy: '抖音' };
function tuanDay(s, d) {
  if (typeof s === 'string') s = byName(s);
  if (!s || isFuture(d)) return null;
  const f = dayF(d) * s.size;
  const out = { mt: z6(), dp: z6(), dy: z6(), prods: [] };
  for (const p of PRODUCTS) {
    const base = 2.5 * { mt: 6, dp: 3.5, dy: 5 }[p.plat] * (p.price > 300 ? 0.35 : p.price < 100 ? 1.6 : 1);
    const payCnt = Math.max(0, r0(base * f * noise(0.35, 'tg', s.id, p.id, d)));
    const verCnt = Math.max(0, r0(payCnt * (0.72 + seed('tv', s.id, p.id, d) * 0.25)));
    const refCnt = seed('tr', s.id, p.id, d) < 0.25 ? 1 : 0;
    const row = { payCnt, payAmt: payCnt * p.price, verCnt, verAmt: verCnt * p.price, refCnt, refAmt: refCnt * p.price };
    out.prods.push(Object.assign({ id: p.id, plat: p.plat, name: p.name, price: p.price }, row));
    for (const k of Object.keys(row)) out[p.plat][k] += row[k];
  }
  return out;
}
function z6() { return { payCnt: 0, payAmt: 0, verCnt: 0, verAmt: 0, refCnt: 0, refAmt: 0 }; }

/* ---------- 桌访 ---------- */
const ZF_CH = ['小红书', '抖音', '大众点评', '美团', '朋友推荐', '路过', '老顾客带', '其他'];
const ZF_CH_W = [0.24, 0.2, 0.16, 0.1, 0.13, 0.08, 0.06, 0.03];
function zfDay(s, d) {
  if (typeof s === 'string') s = byName(s);
  if (!s || isFuture(d)) return null;
  const r = rev(s, d);
  const n = r0(r.tables * (0.35 + seed('zfr', s.id) * 0.2));
  const bad = seed('zb', s.id, d) < 0.35 ? int(1, 2, 'zbn', s.id, d) : 0;
  const mid = int(0, 3, 'zm', s.id, d);
  const good = Math.max(0, n - bad - mid);
  const nw = r0(n * (0.38 + seed('zn', s.id, d) * 0.15));
  const ch = {};
  ZF_CH.forEach((c, i) => { ch[c] = 0; });
  for (let i = 0; i < nw; i++) { const x = seed('zc', s.id, d, i); let acc = 0; for (let j = 0; j < ZF_CH.length; j++) { acc += ZF_CH_W[j]; if (x < acc || j === ZF_CH.length - 1) { ch[ZF_CH[j]]++; break; } } }
  return { n, good, mid, bad, nw, rep: n - nw, ch };
}

/* ---------- 口碑 ---------- */
function repDay(s, d) {
  if (typeof s === 'string') s = byName(s);
  if (!s || isFuture(d)) return null;
  const f = dayF(d) * s.size;
  const good = r0(22 * f * noise(0.3, 'rg', s.id, d));
  const bad = seed('rb', s.id, d) < 0.22 ? 1 : 0;
  return { good, mid: int(0, 2, 'rm', s.id, d), bad, score: r1(4.5 + seed('rs', s.id) * 0.4), dpScore: r1(4.4 + seed('rds', s.id) * 0.5) };
}

/* ---------- 投放花费 ---------- */
function spend(s, d) {
  if (typeof s === 'string') s = byName(s);
  if (!s || isFuture(d)) return null;
  const k = noise(0.2, 'sp', s.id, d);
  return {
    mt: s.ads.mt ? r0(600 * s.size * k) : 0, /* 美团推广通 */
    dy: s.ads.dy ? r0(880 * s.size * noise(0.3, 'spd', s.id, d)) : 0, /* 抖音本地推 */
    xhs: s.ads.xhs ? r0(500 * noise(0.35, 'spx', s.id, d)) : 0, /* 小红书聚光 */
  };
}
/* 门店自己的流量（美团经营宝 + 抖音来客 + 同商圈同行） */
function traffic(s, d) {
  if (typeof s === 'string') s = byName(s);
  if (!s || isFuture(d)) return null;
  const f = dayF(d) * s.size, sp = spend(s, d);
  const lift = 1 + (sp.mt ? 0.35 : 0);
  const mtExpo = r0(12000 * f * lift * noise(0.12, 'te', s.id, d));
  const mtVisit = r0(mtExpo * (0.11 + seed('tvr', s.id) * 0.04));
  const mtBuy = r0(mtVisit * (0.055 + seed('tbr', s.id, d) * 0.02));
  const peerExpo = r0(9800 * dayF(d) * noise(0.08, 'pe', s.region, d)), peerVisit = r0(peerExpo * 0.1), peerBuy = r0(peerVisit * 0.05);
  const dyUv = r0(1450 * f * (sp.dy ? 1.6 : 1) * noise(0.18, 'du', s.id, d));
  const dySearch = r0(dyUv * 0.32 * noise(0.2, 'ds', s.id, d));
  const dyClick = r0(dyUv * 0.18);
  return { mtExpo, mtVisit, mtBuy, peerExpo, peerVisit, peerBuy, dyUv, dySearch, dyClick };
}
/* 小红书品牌词每天搜索量（整个品牌一份） */
const xhsBrand = d => isFuture(d) ? null : r0(1200 * dayF(d) * noise(0.15, 'xb', d));

/* ---------- 文字素材（全是编的） ---------- */
const DISHES = ['椒盐濑尿虾', '避风塘炒蟹', '啫啫鸡煲', '烧鹅', '白切鸡', '豉汁蒸排骨', '干炒牛河', '咸蛋黄炒蟹', '砂锅粥', '蒜蓉粉丝扇贝', '姜葱炒花甲', '椒盐九肚鱼', '菠萝咕噜肉', '猪肚鸡', '生滚牛肉粥', '炸两', '豉油皇炒面', '冰镇咕噜肉'];
const XHS_ACC = ['吃货小鹿', '深圳胡吃海喝', '广州探店日记', '阿七的饭桌', '周末去哪吃', '湾区美食地图', '珠海小馋猫', '佛山觅食君'];
const DY_ACC = ['好味大排档官方号', '好味大排档·深圳', '好味大排档·广州', '好味大排档·佛山', '好味大排档·珠海', '岭南食府官方号'];
const DY_KOC = ['小陈爱吃', '肥仔阿杰', '下班去吃宵夜', '芒果不吃芒果', '阿May的日常', '吃不胖的星星', '老王说美食', '一只饭桶', '晚风小食堂', '大胃王小琳'];
const TITLE_A = ['终于吃到了', '本地人私藏', '人均100吃到撑', '宵夜天花板', '周末带爸妈来', '朋友聚餐首选', '被问爆的', '一口就爱上', '排队也要吃的', '下班第一站'];
const TITLE_B = ['大排档', '粤菜馆', '镬气小炒', '海鲜大排档', '宵夜摊', '炒蟹', '砂锅粥', '烧鹅'];
const title = (s, ...k) => { const a = pick(TITLE_A, 'ta', ...k), b = pick(TITLE_B, 'tb', ...k); return seed('tf', ...k) < 0.5 ? `${s.city}${s.district}｜${a}${b}` : `${a}${b}！${s.district}这家${pick(DISHES, 'td', ...k)}绝了`; };
const GOOD_TXT = ['菜上得很快，镬气很足，下次还来', '服务员很热情，主动帮我们推荐菜', '椒盐虾很香，分量也足', '环境干净，适合朋友聚会', '性价比高，人均不到一百吃得很饱'];
const BAD_TXT = ['等位等了四十分钟，没有人安排', '蟹有点小，和图片差距大', '上菜太慢，催了两次', '空调太冷，提了也没人调', '菜偏咸，粥有点糊底', '结账时团购券核销出问题，等了很久'];
const MID_TXT = ['味道还行，就是有点贵', '菜不错，但是太吵了', '分量可以，口味一般'];
const KEYWORDS = [`${BRAND}`, '好味大排档', '大排档推荐', '宵夜推荐', '炒蟹', '砂锅粥', '粤菜馆', '附近美食', '聚餐餐厅', '海鲜大排档'];

/* ---------- 内容（小红书矩阵号 / 抖音矩阵号 / 抖音素人号） ---------- */
/* 每天每个平台发几篇；每篇的数按发布后天数慢慢涨 */
const PLATS = [
  { key: 'xhs', name: '小红书矩阵号', accs: XHS_ACC, per: 2.2, unit: '小眼睛' },
  { key: 'dym', name: '抖音矩阵号', accs: DY_ACC, per: 1.2, unit: '播放' },
  { key: 'dyk', name: '抖音素人号', accs: DY_KOC, per: 1.6, unit: '播放' },
];
function postsOn(d) {
  if (isFuture(d)) return [];
  const out = [];
  for (const p of PLATS) {
    const n = Math.floor(p.per * noise(0.6, 'pn', p.key, d) + seed('pn2', p.key, d));
    for (let i = 0; i < n; i++) {
      const k = [p.key, d, i];
      const acc = pick(p.accs, 'pa', ...k);
      const s = STORES[int(0, STORES.length - 1, 'ps', ...k)];
      const hit = seed('ph', ...k);
      const base = hit > 0.96 ? 30000 : hit > 0.85 ? 6000 : hit > 0.5 ? 1200 : 300;
      out.push({ id: `${p.key}-${d}-${i}`, plat: p.key, platName: p.name, acc, store: s.name, title: title(s, ...k), date: d, base: base * noise(0.4, 'pb', ...k), engRate: 0.02 + seed('pe', ...k) * 0.06, note: p.key === 'xhs' || seed('pnote', ...k) < 0.4 });
    }
  }
  return out;
}
/* 某篇到某一天为止的累计数 */
function postStat(po, asOf) {
  const age = Math.max(0, (Date.parse(asOf) - Date.parse(po.date)) / 864e5);
  const grow = 1 - Math.exp(-(age + 1) / 3);
  const views = r0(po.base * grow);
  const eng = r0(views * po.engRate);
  const like = r0(eng * 0.62), fav = r0(eng * 0.25), cmt = r0(eng * 0.09), share = Math.max(0, eng - like - fav - cmt);
  return { views, like, fav, cmt, share, eng };
}
function posts(from, to) { const out = []; for (const d of dates(from, to)) out.push(...postsOn(d)); return out; }

module.exports = { BOSS, BRAND, BRAND2, STORES, byName, seed, noise, pick, int, r0, r1, r2, today, yesterday, months, addDays, dates, wd, WEEK, dayF, rev, PRODUCTS, PLAT_NAME, tuanDay, zfDay, ZF_CH, repDay, spend, traffic, xhsBrand, DISHES, XHS_ACC, DY_ACC, DY_KOC, title, GOOD_TXT, BAD_TXT, MID_TXT, KEYWORDS, PLATS, postsOn, postStat, posts };
