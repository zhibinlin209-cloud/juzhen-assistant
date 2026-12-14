/* 研发中台：读 xlsx 全部工作表（带格子坐标），解析研发记录模板（粤迹研发纪录那种：一个工作表一道菜） */
'use strict';
const { unzip } = require('../lib/xlsx');

const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&');
const colIdx = ref => { const m = ref.match(/^([A-Z]+)/); let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

/* 返回 [{ name, cells: {'r,c': 值}, rows, cols }] */
function readBook(buf) {
  const f = unzip(buf);
  const ss = f['xl/sharedStrings.xml'] ? (f['xl/sharedStrings.xml']().toString('utf8').match(/<si>[\s\S]*?<\/si>/g) || []).map(si => unesc((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join(''))) : [];
  const wb = f['xl/workbook.xml'] ? f['xl/workbook.xml']().toString('utf8') : '';
  const rels = f['xl/_rels/workbook.xml.rels'] ? f['xl/_rels/workbook.xml.rels']().toString('utf8') : '';
  const relMap = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) { const id = (m[0].match(/Id="([^"]+)"/) || [])[1], tg = (m[0].match(/Target="([^"]+)"/) || [])[1]; if (id && tg) relMap[id] = tg.replace(/^\/?xl\//, '').replace(/^\//, ''); }
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unesc((m[0].match(/name="([^"]*)"/) || [])[1] || ''); const rid = (m[0].match(/r:id="([^"]+)"/) || [])[1];
    const tgt = relMap[rid]; const key = tgt ? 'xl/' + tgt : null; if (!key || !f[key]) continue;
    const xml = f[key]().toString('utf8'); const cells = {}; let R = 0, C = 0;
    for (const rm of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = rm[1]; const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1]; if (!ref) continue; const inner = rm[2] || '';
      const t = (attrs.match(/t="([^"]+)"/) || [])[1]; let v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (t === 's') v = ss[+v]; else if (t === 'inlineStr') v = unesc((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join('')); else if (v != null) v = unesc(v);
      if (v == null || String(v).trim() === '') continue;
      const r = +ref.match(/\d+/)[0] - 1, c = colIdx(ref); cells[r + ',' + c] = String(v); R = Math.max(R, r + 1); C = Math.max(C, c + 1);
    }
    sheets.push({ name, cells, rows: R, cols: C });
  }
  return sheets;
}

const GROUP_RE = /^(调味粉类|调味粉|调味酱类|调味酱|酱汁|油类|料头|主辅料|主料|辅料|主副料.*|肉类|添加剂|配料|.*腌制.*|.*配比|碗仔芡|啫啫汁|啫料|豉汁|蛋液浆|生抽水|飞水|炒肉沫|最后放|佐料.*|.*调味粉类|制调味粉类|梅菜加工|猪肉馅|汤底|调味料)$/;
const EVAL = new Set('1.品质感 顾客信任度 调味品有品质 2.食欲感 颜值 汤汁 3.口味 风味 锅气 4.口感 温度 嚼劲 5.分量感 性价比 摆盘 6.可吃感 光盘 7.耐吃感 复购 肠胃舒服 8.高级感 价值感 装盘美观 9.速度感 效率 传菜快 10.整体感 场景 好夹菜 蔬菜新鲜 干货冻货品质 色泽 主次 味型突出 鲜味 回味 大小 比例 立体感 主辅菜 主辅料 熟悉的味道 不燥不腻 刀工精细 餐具匹配 备餐快 做菜快 好看 好吃 建议'.split(' '));
const isNum = s => /^\s*\d+(\.\d+)?\s*$/.test(String(s));

/* 一个工作表 → 配方草稿。只取表里写了的，没写的不补 */
function parseRecipeSheet(sh) {
  const g = (r, c) => sh.cells[r + ',' + c];
  const title = String(g(0, 0) || sh.name).replace(/\s+/g, '').trim();
  const tm = title.match(/^(.*?)[（(]([^）)]*)[）)]?\s*$/); let name = (tm ? tm[1] : title).replace(/\s+/g, '').trim() || sh.name; const inParen = tm ? tm[2] : '';
  const costM = inParen.match(/成本\s*([\d.]+)\s*元?/); const yuanOnly = !costM && inParen.match(/^([\d.]+)\s*元$/);
  const notes = []; const warn = [];
  /* 找配方块：表头一行里「…类 / 重量/g / 备注」三列一组，可能左右两组（第二组常是对照或另一版本） */
  const blocks = [];
  for (let c = 1; c < sh.cols; c++) { const h = g(0, c), h2 = g(0, c + 1); if (h2 && /重量|用量|^克$|^g$/.test(h2)) blocks.push({ c, label: String(h).trim(), extra: g(0, c + 3) && !/重量|备注/.test(g(0, c + 3)) ? String(g(0, c + 3)).trim() : '' }); }
  if (!blocks.length) blocks.push({ c: 3, label: '' });
  const versions = blocks.map((b, bi) => {
    const groups = []; let cur = { g: b.label && !/重量/.test(b.label) ? b.label : '配料', rows: [] }; groups.push(cur);
    const steps = [];
    for (let r = 1; r < sh.rows; r++) {
      const a = g(r, b.c), q = g(r, b.c + 1), n = g(r, b.c + 2), x4 = g(r, b.c + 3);
      if (a == null && q == null && n == null) continue;
      const A = String(a || '').trim();
      if (A && q == null && (GROUP_RE.test(A) || /^(调味|酱|油|料头|主|辅|腌|芡)/.test(A)) && A.length <= 12 && !/[：:]/.test(A)) { cur = { g: A, rows: [] }; groups.push(cur); continue; }
      if (A && (A.length > 14 || /制作|做法|流程|：|:|\n/.test(A)) && q == null) { steps.push(A); continue; }
      if (A && EVAL.has(A)) continue;
      if (q != null && /重量|用量/.test(String(q))) { if (A) { cur = { g: A, rows: [] }; groups.push(cur); } continue; }
      if (/^合计$/.test(A)) continue;
      if (!A && q == null && n) { notes.push(String(n)); continue; }
      if (!A) continue;
      const row = { n: A };
      if (q != null) { const Q = String(q).trim(); if (isNum(Q)) { row.q = +Q; row.u = 'g'; } else { const m = Q.match(/^([\d.]+)\s*([^\d.\s]+.*)$/); if (m) { row.q = +m[1]; row.u = m[2].trim(); } else row.raw = Q; } }
      if (n != null) { const N = String(n).trim(); if (bi === 0 && isNum(N) && blocks.length === 1 && /成本/.test(g(0, b.c + 2) || '')) row.cost = +N; else row.note = N; }
      if (x4 != null && blocks.length === 1 && isNum(x4) && !row.cost) row.cost = +x4;
      if (row.q == null && row.raw == null && row.note == null && row.cost == null) continue; /* 模板里没填用量的空行 */
      cur.rows.push(row);
    }
    return { label: bi === 0 ? '' : (b.extra || b.label || '对照'), groups: groups.filter(x => x.rows.length), steps };
  });
  /* 左边第 0 列、第 1 列的长文本也可能是制作步骤 */
  for (let r = 1; r < sh.rows; r++) { const t = g(r, 0); if (t && String(t).length > 20 && !EVAL.has(String(t).trim())) versions[0].steps.push(String(t).trim()); }
  const numRows = v => v.groups.reduce((a, x) => a + x.rows.filter(r => r.q != null).length, 0);
  versions.sort((a, b) => numRows(b) - numRows(a)); if (versions[0].label) { versions[0].steps = versions[0].steps.concat(versions.slice(1).flatMap(v => v.steps)); }
  const main = versions[0];
  if (!main.groups.length) warn.push('没认出配料表，请人工核对');
  if (yuanOnly) warn.push(`标题写的「${inParen}」没说是成本还是售价，没当成本录`); else if (!costM) warn.push('标题里没写成本');
  const basis = /斤|只|份|克/.test(inParen) && !costM && !yuanOnly ? inParen : '';
  return { sheet: sh.name, name, title, cost: costM ? { amt: +costM[1], per: '份（按标题）', note: '研发记录标题里写的成本' } : null, spec: basis, groups: main.groups, steps: main.steps.join('\n\n'), others: versions.slice(1).filter(v => v.groups.length), notes, warn };
}

function parseRecipeBook(buf) {
  return readBook(buf).filter(s => Object.keys(s.cells).length > 3).map(parseRecipeSheet).filter(r => r.groups.length || r.steps);
}

module.exports = { readBook, parseRecipeSheet, parseRecipeBook };
