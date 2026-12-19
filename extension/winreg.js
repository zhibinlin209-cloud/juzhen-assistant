/* 插件自己在后台开的窗口登记在这里，读完一定关掉（林总 12-19：读小红书、读抖音的窗口弹完不关，后台一堆）。
   做法：页面里调 chrome.windows.create 且 focused:false（后台读数开的）时，把窗口号记进 chrome.storage.session（关浏览器自动清空）；
   chrome.windows.remove 时去掉。每个页面每分钟报一次「我还活着」。
   开窗口的那个页面没了（侧边栏关了、插件重新加载、后台页被换掉），它开的窗口就没人关了：
   background.js 每 5 分钟、页面每次打开时，把「主人已经没了 5 分钟」或「开了超过 2 小时」的窗口关掉。
   必须在 sidepanel.html 里第一个加载。 */
(function () {
  if (!(typeof chrome !== 'undefined' && chrome.windows && chrome.storage && chrome.storage.session)) return;
  const SS = chrome.storage.session;
  const PID = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const beat = () => SS.set({ ['rmpg_' + PID]: Date.now() }).catch(() => { });
  beat(); setInterval(beat, 60e3);
  const oc = chrome.windows.create.bind(chrome.windows), orm = chrome.windows.remove.bind(chrome.windows);
  chrome.windows.create = async function (opt, cb) {
    const w = await oc(opt);
    try { if (w && opt && opt.focused === false && !String(opt.url || '').includes('sidepanel.html')) await SS.set({ ['rmwin_' + w.id]: { at: Date.now(), pid: PID } }); } catch (e) { }
    if (typeof cb === 'function') cb(w);
    return w;
  };
  chrome.windows.remove = async function (id, cb) {
    try { await SS.remove('rmwin_' + id); } catch (e) { }
    const r = await orm(id);
    if (typeof cb === 'function') cb(r);
    return r;
  };
  /* 刚打开的页面：先把以前死掉的页面留下的窗口关了 */
  setTimeout(async () => {
    try {
      const all = await SS.get(null), now = Date.now();
      for (const [k, v] of Object.entries(all)) {
        if (!k.startsWith('rmwin_') || !v) continue;
        const hb = all['rmpg_' + v.pid] || 0;
        if (v.pid !== PID && (now - hb > 5 * 60e3 || now - v.at > 2 * 3600e3)) { try { await orm(Number(k.slice(6))); } catch (e) { } await SS.remove(k).catch(() => { }); }
      }
    } catch (e) { }
  }, 5000);
})();
