/* 「爆品库」（林总 2026-12-03）：全国餐饮爆品，按 地区 → 城市 → 美食品类 → 产品 分好
 * 数据在禧聚服务器（bot/lib/bplib.js），每台电脑按服务器分的词采集小红书和抖音，这里只看、筛、收藏、改分类和关键词
 * 需要 ingest-key.js（服务器口令），通用版插件不带这个文件
 */
(function () {
  'use strict';
  const h = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => window.__rmToast && window.__rmToast(m);
  const render = () => window.__rmRender && window.__rmRender();
  const CFG = () => window.__rmIngest || {};
  const fmt = n => { n = +n || 0; return n >= 1e4 ? (n / 1e4).toFixed(n >= 1e5 ? 0 : 1) + '万' : String(n); };
  const ago = t => { if (!t) return ''; const d = Math.round((Date.now() - t) / 864e5); return d <= 0 ? '今天' : d < 30 ? d + ' 天前' : d < 365 ? Math.round(d / 30) + ' 个月前' : (d / 365).toFixed(1) + ' 年前'; };
  const ST = { view: 'prod', f: { q: '', region: '', city: '', cat: '', prod: '', days: '', sort: '', star: '' }, q: null, P: null, status: null, taxo: null, loading: false, err: '', imgs: {}, off: 0 };

  async function srv(p, body) {
    const c = CFG(); if (!c.url || !c.key) throw new Error('插件里没有服务器口令（ingest-key.js），爆品库用不了');
    const r = await fetch(c.url.replace(/\/$/, '') + '/lib/bp/' + p, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'x-rm-key': c.key }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status })); if (j.ok === false && j.error) throw new Error(j.error); return j;
  }
  const qs = o => Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  async function load() {
    ST.loading = true; ST.err = ''; render();
    try {
      const [st, tx] = await Promise.all([srv('status'), ST.taxo ? Promise.resolve({ taxo: ST.taxo }) : srv('taxo')]); ST.status = st; ST.taxo = tx.taxo;
      if (ST.view === 'prod') ST.P = await srv('prods?' + qs(Object.assign({}, ST.f, { prod: '', star: ST.f.star ? 'p' : '' })));
      if (ST.view === 'post') { ST.q = await srv('q?' + qs(Object.assign({}, ST.f, { off: ST.off, n: 40 }))); thumbs(ST.q.items); }
    } catch (e) { ST.err = e.message; }
    ST.loading = false; render();
  }
  /* 图片要带口令，先下载成本地地址再显示 */
  async function thumbs(items) {
    const c = CFG(); const L = (items || []).filter(x => (x.files || [])[0] && !ST.imgs[x.id]); let i = 0;
    const one = async () => { while (i < L.length) { const x = L[i++]; try { const r = await fetch(c.url.replace(/\/$/, '') + `/lib/bp/img/${x.id}/${x.files[0]}?w=300`, { headers: { 'x-rm-key': c.key } }); if (r.ok) ST.imgs[x.id] = URL.createObjectURL(await r.blob()); } catch (e) { } } };
    await Promise.all([one(), one(), one(), one()]); render();
  }
  const count = () => (ST.status ? ST.status.total : 0);

  function sel(k, label, opts) { return `<label class="hint" style="display:inline-flex;gap:4px;align-items:center">${label}<select data-bpf="${k}"><option value="">全部</option>${opts.map(([v, t]) => `<option value="${h(v)}" ${ST.f[k] === v ? 'selected' : ''}>${h(t)}</option>`).join('')}</select></label>`; }
  function filters() {
    const T = ST.taxo || { regions: {}, cats: [] }; const fc = (ST.view === 'post' && ST.q && ST.q.facets) || {};
    const cnt = (k, v) => { const e = (fc[k] || []).find(x => x[0] === v); return e ? `（${e[1]}）` : ''; };
    const regions = Object.keys(T.regions); const cities = ST.f.region ? (T.regions[ST.f.region] || []) : [].concat(...Object.values(T.regions));
    const extraCity = (fc.city || []).map(x => x[0]).filter(c => !cities.includes(c)); const cats = T.cats.map(c => c.name);
    const prods = ST.f.cat ? ((T.cats.find(c => c.name === ST.f.cat) || {}).prods || []) : [].concat(...T.cats.map(c => c.prods));
    const extraProd = (fc.prod || []).map(x => x[0]).filter(p => !prods.includes(p)).slice(0, 40);
    return `<div class="row" style="gap:6px;margin:8px 0 0"><input data-bpk="q" value="${h(ST.f.q)}" placeholder="搜一个品，如 双皮奶（看哪种拍法流量好）" style="flex:1"><button class="btn sm primary" data-action="bp-search">搜</button></div>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin:8px 0">
      ${sel('region', '地区', regions.map(r => [r, r + cnt('region', r)]))}
      ${sel('city', '城市', cities.concat(extraCity).map(c => [c, c + cnt('city', c)]))}
      ${sel('cat', '品类', cats.map(c => [c, c + cnt('cat', c)]))}
      ${ST.view === 'post' ? sel('prod', '产品', prods.concat(extraProd).map(p => [p, p + cnt('prod', p)])) : ''}
      ${sel('days', '发布', [['30', '近 30 天'], ['90', '近 90 天'], ['365', '近一年']])}
      ${ST.view === 'prod' ? sel('sort', '排序', [['n', '帖子多'], ['cities', '火的城市多'], ['hot', '赞藏多'], ['span', '火得久'], ['new', '最近还在火']]) : sel('sort', '排序', [['likes', '点赞'], ['collects', '收藏'], ['new', '最新发布'], ['in', '最新入库']])}
      <label class="hint"><input type="checkbox" data-bpf="star" ${ST.f.star ? 'checked' : ''}> 只看收藏</label>
      ${Object.values(ST.f).some(Boolean) ? '<button class="btn ghost sm" data-action="bp-clear">清空筛选</button>' : ''}
    </div>`;
  }
  function prodView() {
    const P = ST.P; if (!P) return '<div class="empty">加载中…</div>';
    if (!P.items.length) return `<div class="empty"><b>还没有爆品</b>装了插件的电脑会自动分工、慢慢采集小红书和抖音，入库后自动分好地区、城市、品类、产品。</div>`;
    return `<div class="hint" style="margin-bottom:6px">共 ${P.total} 个产品，点一个看它的帖子</div><div class="stack">${P.items.map(x => `<div class="panel" style="padding:8px 10px">
      <div class="row"><button class="btn ghost sm" data-action="bp-pstar" data-p="${h(x.prod)}" title="收藏这个产品">${x.star ? '★' : '☆'}</button>
        <b class="grow" style="cursor:pointer" data-action="bp-prod" data-p="${h(x.prod)}">${h(x.prod)} <span class="hint">· ${h(x.cat || '')}</span></b>
        ${x.longHot ? '<span class="pf both">常青</span>' : ''}${x.recent ? '<span class="pf hot">最近在火</span>' : ''}</div>
      <div class="hint">${x.n} 篇 · 赞 ${fmt(x.likes)} 藏 ${fmt(x.collects)} · ${x.cities.length} 个城市：${h(x.cities.slice(0, 6).map(c => c[0] + c[1]).join('、'))}${x.cities.length > 6 ? '…' : ''}</div>
      <div class="hint">${x.span ? `火了 ${x.span} 天（${ago(x.first)} → ${ago(x.last)}）` : '最近 ' + ago(x.last)}${x.regions.length ? ' · ' + h(x.regions.map(r => r[0]).join('/')) : ''}${x.prices.length ? ' · 价格 ' + h(x.prices.slice(0, 3).join('、')) : ''}${x.forms.length ? ' · 多是' + h(x.forms[0][0]) : ''}</div>
    </div>`).join('')}</div>`;
  }
  function sumBox(S) {
    if (!S || !S.n) return ''; const best = S.form.find(x => x.k !== '没分出来') || S.form[0];
    const tb = (L, t) => `<table class="tbl" style="width:100%;font-size:12px;margin-top:4px"><tr><th>${t}</th><th>篇</th><th>均赞</th><th>均藏</th><th>最火</th></tr>${L.slice(0, 6).map((a, i) => `<tr><td>${i === 0 ? '🏆 ' : ''}${h(a.k)}</td><td>${a.n}</td><td>${a.likes}</td><td>${a.collects}</td><td><a href="${h(a.top.url)}" target="_blank" rel="noopener">${h(String(a.top.title || '').slice(0, 14))}</a></td></tr>`).join('')}</table>`;
    return `<div class="panel" style="margin-bottom:8px"><b>「${h(ST.f.q)}」${S.n} 篇${best ? `：「${h(best.k)}」平均流量最好` : ''}</b>${tb(S.form, '怎么呈现')}${tb(S.plat, '平台')}</div>`;
  }
  function postView() {
    const Q = ST.q; if (!Q) return '<div class="empty">加载中…</div>';
    if (!Q.items.length) return '<div class="empty"><b>没有符合条件的帖子</b>换个筛选试试。</div>';
    return `${sumBox(Q.sum)}<div class="row hint" style="margin-bottom:6px"><span class="grow">${ST.f.q ? `搜「${h(ST.f.q)}」` : ''}${ST.f.prod ? `「${h(ST.f.prod)}」` : ''}共 ${Q.total} 篇（库里 ${Q.all} 篇）</span>${ST.off ? '<button class="btn ghost sm" data-action="bp-pg" data-d="-1">上一页</button>' : ''}${ST.off + 40 < Q.total ? '<button class="btn ghost sm" data-action="bp-pg" data-d="1">下一页</button>' : ''}</div>
    <div class="lib-grid">${Q.items.map(x => { const t = x.t || {}; const a = x.ai || {}; return `<div class="lib-card">
      <div class="lib-cover-w">${ST.imgs[x.id] ? `<img class="lib-cover ok" src="${ST.imgs[x.id]}" alt="">` : '<div class="lib-cover"></div>'}</div>
      <div class="lib-bd"><div class="lib-title"><a href="${h(x.url)}" target="_blank" rel="noopener">${h(x.title || '（没标题）')}</a></div>
        <div class="hint">${x.type === 'video' ? '🎬 ' : ''}赞 ${fmt(x.likes)} · 藏 ${fmt(x.collects)} · 评 ${fmt(x.comments)} · ${ago(x.time)}</div>
        <div class="hint">${h([t.region, t.city, t.cat].filter(Boolean).join(' · '))}${t.prods && t.prods.length ? ' · <b>' + h(t.prods.join('、')) + '</b>' : ''}</div>
        ${a.shop || a.price || a.why ? `<div class="hint">${h([a.shop, a.price, a.why].filter(Boolean).join(' · '))}</div>` : ''}
        <div class="row"><button class="btn ghost sm" data-action="bp-star" data-id="${x.id}">${x.star ? '★ 已收藏' : '☆ 收藏'}</button><button class="btn ghost sm" data-action="bp-retag" data-id="${x.id}">改分类</button><button class="btn ghost sm" data-action="bp-hide" data-id="${x.id}">🗑 删除</button></div>
      </div></div>`; }).join('')}</div>`;
  }
  function setView() {
    const T = ST.taxo; const S = ST.status || {}; if (!T) return '<div class="empty">加载中…</div>';
    return `<div class="stack">
      <div class="panel"><b>采集进度</b><div class="hint">关键词一共 ${S.kwAll || 0} 个，搜过 ${S.kwRun || 0} 个；库里 ${S.total || 0} 篇（小红书 ${S.xhs || 0}、抖音 ${S.dy || 0}），AI 分好类 ${S.tagged || 0} 篇${S.tagQ ? `（排队 ${S.tagQ}）` : ''}。${S.on === false ? '<b>现在是关的</b>' : '开着'}。电脑分工、关键词效果在攻略平台「爆品库」页看和改。</div>
        ${S.today && S.today.length ? `<div class="hint">今天搜过：${h(S.today.join('、'))}</div>` : ''}
        <pre class="small-pre">${h((S.log || []).slice(0, 12).join('\n'))}</pre></div>
      <div class="panel"><b>想先搜的词</b><div class="hint">加进来的词下一轮优先搜（可带上城市/品类/产品，搜到的帖子按这个归类）</div>
        <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:6px"><input data-bpk="kw" placeholder="关键词，如 广州双皮奶" style="flex:1;min-width:140px"><input data-bpk="city" placeholder="城市（可空）" style="width:90px"><input data-bpk="prod" placeholder="产品（可空）" style="width:90px"><button class="btn sm primary" data-action="bp-addkw">加入</button></div>
        <div class="chips" style="margin-top:6px">${(T.extra || []).slice(0, 40).map(x => `<span class="chip">${h(x.kw)}${x.push ? ' ·待搜' : ''} <a href="#" data-action="bp-delkw" data-kw="${h(x.kw)}">✕</a></span>`).join('')}</div></div>
      <div class="panel"><b>美食品类 → 产品</b><div class="hint">关键词按「产品 + 后缀（每个品类配自己的后缀组）」「城市 + 品类」「重点城市 + 产品」和手动词按比例交替搜</div>
        ${T.cats.map(c => `<div style="margin-top:6px"><b>${h(c.name)}</b> <span class="hint">搜索用「${h(c.w)}」</span> <a href="#" class="hint" data-action="bp-delcat" data-c="${h(c.name)}">删品类</a>
          <div class="chips">${c.prods.map(p => `<span class="chip">${h(p)} <a href="#" data-action="bp-delprod" data-p="${h(p)}">✕</a></span>`).join('')}<span class="chip-in"><input data-bpadd="${h(c.name)}" placeholder="+ 产品，回车" style="width:96px"></span></div></div>`).join('')}
        <div class="row" style="margin-top:8px"><input data-bpk="ncat" placeholder="新品类名" style="width:110px"><input data-bpk="nw" placeholder="搜索用词（可空）" style="width:110px"><button class="btn sm" data-action="bp-addcat">加品类</button></div></div>
      <div class="panel"><b>地区 → 城市</b>
        ${Object.entries(T.regions).map(([r, L]) => `<div style="margin-top:6px"><b>${h(r)}</b><div class="chips">${L.map(c => `<span class="chip">${h(c)}${(T.focusCities || []).includes(c) ? ' ◆' : ''} <a href="#" data-action="bp-delcity" data-c="${h(c)}">✕</a></span>`).join('')}<span class="chip-in"><input data-bpcity="${h(r)}" placeholder="+ 城市，回车" style="width:96px"></span></div></div>`).join('')}
        <div class="hint" style="margin-top:8px">◆ 重点城市（城市 × 每个产品都会搜）：</div>
        <div class="row"><input data-bpk="focus" value="${h((T.focusCities || []).join('、'))}" style="flex:1"><button class="btn sm" data-action="bp-focus">保存</button></div>
        <div class="hint" style="margin-top:6px">后缀组：${Object.entries(T.suffixGroups || {}).map(([g, w]) => `${h(g)}（${h(w.join('/'))}）`).join('，')}</div></div>
    </div>`;
  }
  /* 这台电脑：编号和名字（服务器按编号分词，三台电脑同一天同一平台不会搜同一个词） */
  function devBox() {
    if (!ST.dev && window.__rmDevInfo) window.__rmDevInfo().then(d => { ST.dev = d; render(); }).catch(() => { });
    const d = ST.dev || {}; const me = ((ST.status && ST.status.devs) || []).find(x => x.id === d.id); const L = window.__rmBpLogs ? window.__rmBpLogs() : { xhs: [], dy: [] };
    const job = me ? [me.gl ? '攻略平台采集' : '', me.xhs ? '小红书爆品' : '', me.dy ? '抖音爆品' : ''].filter(Boolean).join(' + ') || '什么都不跑' : '还没连上服务器（第一次要等几分钟）';
    const ps = me ? ['xhs', 'dy'].filter(p => me.lanes[p] && (me.lanes[p].pause || me.lanes[p].blocked)).map(p => (p === 'dy' ? '抖音' : '小红书') + '已停：' + ((me.lanes[p].pause || {}).why || me.lanes[p].blocked)) : [];
    return `<div class="panel"><b>${me ? h(me.name) + ' 号电脑' : '这台电脑'}</b><div class="hint">${me ? '服务器自动分工，现在跑：' + h(job) + '（关键词服务器统一分，重点城市先跑，几台电脑不会重复）' : h(job)}${ps.length ? ` · <b style="color:#c0392b">${h(ps.join('；'))}（过完验证去攻略平台点「恢复」）</b>` : ''}</div>
      <pre class="small-pre">${h(['— 小红书 —'].concat(L.xhs.slice(0, 6), ['— 抖音 —'], L.dy.slice(0, 6)).join(String.fromCharCode(10)))}</pre></div>`;
  }
  function view() {
    if (!ST.status && !ST.loading && !ST.err) setTimeout(load, 0);
    const S = ST.status || {}; const c = CFG();
    const tabs = [['prod', '按产品'], ['post', '按帖子'], ['set', '分类和关键词']];
    return `<div class="section-h" style="margin-top:0"><h2>爆品库</h2><span class="hint">全国餐饮爆品，按 地区 → 城市 → 美食品类 → 产品 分好</span></div>
    <div class="row" style="margin-bottom:8px"><span class="hint grow">${S.total !== undefined ? `库里 ${S.total} 篇 · 关键词搜过 ${S.kwRun}/${S.kwAll}` : ''}${ST.loading ? ' · 读取中…' : ''}</span>
      <button class="btn sm" data-action="bp-reload">刷新</button>${c.url ? `<a class="btn sm" href="${h(c.url.replace(/\/$/, '') + '/bp')}" target="_blank" rel="noopener">网页版</a>` : ''}</div>
    ${ST.err ? `<div class="banner">${h(ST.err)}</div>` : ''}
    <div style="margin-bottom:8px">${devBox()}</div>
    <nav class="tabs sub" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-action="bp-view" data-v="${k}" aria-selected="${ST.view === k}">${l}</button>`).join('')}</nav>
    ${ST.view === 'set' ? '' : filters()}
    <div style="margin-top:8px">${ST.view === 'set' ? setView() : ST.view === 'post' ? postView() : prodView()}</div>`;
  }
  async function taxo(b) { try { const j = await srv('taxo', b); ST.taxo = j.taxo; ST.status = await srv('status'); render(); toast('已保存'); } catch (e) { toast(e.message); } }
  const val = k => { const el = document.querySelector(`[data-bpk="${k}"]`); return el ? el.value.trim() : ''; };
  async function act(a, el) {
    const d = el.dataset;
    if (a === 'bp-view') { ST.view = d.v; ST.off = 0; return load(); }
    if (a === 'bp-reload') { ST.taxo = null; return load(); }
    if (a === 'bp-clear') { Object.keys(ST.f).forEach(k => { ST.f[k] = ''; }); ST.off = 0; return load(); }
    if (a === 'bp-prod') { ST.f.prod = d.p; ST.view = 'post'; ST.off = 0; return load(); }
    if (a === 'bp-pg') { ST.off = Math.max(0, ST.off + (+d.d) * 40); return load(); }
    if (a === 'bp-star') { try { const j = await srv('star', { id: d.id }); const x = ST.q.items.find(i => i.id === d.id); if (x) x.star = j.on; render(); } catch (e) { toast(e.message); } return; }
    if (a === 'bp-pstar') { try { const j = await srv('star', { prod: d.p }); const x = ST.P.items.find(i => i.prod === d.p); if (x) x.star = j.on; render(); } catch (e) { toast(e.message); } return; }
    if (a === 'bp-retag') {
      const x = ST.q.items.find(i => i.id === d.id); const t = (x && x.t) || {};
      const city = prompt('城市（地区会按城市自动对）', t.city || ''); if (city === null) return;
      const cat = prompt('美食品类（' + ST.taxo.cats.map(c => c.name).join('/') + '）', t.cat || ''); if (cat === null) return;
      const prods = prompt('产品，多个用顿号隔开', (t.prods || []).join('、')); if (prods === null) return;
      try { const j = await srv('tag', { id: d.id, city, cat, prods }); if (x) x.t = j.t; render(); toast('已改'); } catch (e) { toast(e.message); } return;
    }
    if (a === 'bp-search') { ST.f.q = val('q'); if (ST.f.q) ST.view = 'post'; ST.off = 0; return load(); }
    if (a === 'bp-hide') { if (!confirm('删掉这篇？删了之后列表里看不到，以后搜到也不会再收进来')) return; try { await srv('hide', { id: d.id }); ST.q.items = ST.q.items.filter(i => i.id !== d.id); render(); toast('已删除'); } catch (e) { toast(e.message); } return; }
    if (a === 'bp-addkw') { const kw = val('kw'); if (!kw) return toast('先写关键词'); return taxo({ op: 'addKw', kw, city: val('city'), prod: val('prod') }); }
    if (a === 'bp-delkw') return taxo({ op: 'delKw', kw: d.kw });
    if (a === 'bp-delprod') { if (!confirm(`从分类里去掉「${d.p}」？已经收进来的帖子不会删`)) return; return taxo({ op: 'delProd', prod: d.p }); }
    if (a === 'bp-delcat') { if (!confirm(`删掉品类「${d.c}」？已经收进来的帖子不会删`)) return; return taxo({ op: 'delCat', name: d.c }); }
    if (a === 'bp-delcity') return taxo({ op: 'delCity', city: d.c });
    if (a === 'bp-addcat') { const name = val('ncat'); if (!name) return toast('先写品类名'); return taxo({ op: 'addCat', name, w: val('nw') }); }
    if (a === 'bp-focus') return taxo({ op: 'focus', cities: val('focus') });
    if (a === 'bp-devname') { const n = val('devname'); if (!n) return toast('先写名字'); try { ST.dev = await window.__rmDevName(n); render(); toast('已改名，下一轮起服务器用新名字'); } catch (e) { toast(e.message); } return; }
  }
  function attach(root) {
    root.addEventListener('change', e => { const t = e.target; if (!t || !t.dataset || t.dataset.bpf === undefined) return; const k = t.dataset.bpf; ST.f[k] = t.type === 'checkbox' ? (t.checked ? '1' : '') : t.value; if (k === 'region') ST.f.city = ''; if (k === 'cat') ST.f.prod = ''; ST.off = 0; load(); });
    root.addEventListener('keydown', e => { const t = e.target; if (e.key !== 'Enter' || !t || !t.dataset) return; if (t.dataset.bpk === 'q') { e.preventDefault(); return act('bp-search', t); } if (t.dataset.bpadd && t.value.trim()) { e.preventDefault(); taxo({ op: 'addProd', cat: t.dataset.bpadd, prod: t.value.trim() }); } else if (t.dataset.bpcity && t.value.trim()) { e.preventDefault(); taxo({ op: 'addCity', region: t.dataset.bpcity, city: t.value.trim() }); } });
    root.addEventListener('click', e => { const t = e.target.closest && e.target.closest('a[data-action^="bp-"]'); if (t) e.preventDefault(); }, true);
  }
  window.Baopin = { view, act, attach, count };
})();
