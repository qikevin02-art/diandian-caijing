'use strict';
/* 典典财经独立站前端：单页应用，数据走本站 /api（东方财富公开接口），
   自选/持仓/提醒/设置存 localStorage。默认本站K线，不用节点核心功能可用。 */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const asObj = (v, d) => v && typeof v === 'object' && !Array.isArray(v) ? v : d;
const asArr = (v, d = []) => Array.isArray(v) ? v : d;
let settings = { redUp: false, chart: 'local', ...asObj(store.get('dd-settings', {}), {}) };
let watch = asArr(store.get('dd-watch', null), [
  { secid: '0.002031', code: '002031', name: '巨轮智能', group: '观察' },
  { secid: '1.600519', code: '600519', name: '贵州茅台', group: '观察' },
]).filter(w => w && w.secid && w.code);
let groups = asArr(store.get('dd-groups', null), ['持仓', '观察', '短线']).filter(g => typeof g === 'string' && g); if (!groups.length) groups = ['持仓', '观察', '短线'];
let holdings = asArr(store.get('dd-holdings', []));
let alerts = asArr(store.get('dd-alerts', []));
let alertLog = asArr(store.get('dd-alert-log', []));
const saveAll = () => { store.set('dd-settings', settings); store.set('dd-watch', watch); store.set('dd-groups', groups); store.set('dd-holdings', holdings); store.set('dd-alerts', alerts); store.set('dd-alert-log', alertLog); };
document.body.classList.toggle('red-down', !settings.redUp);

const fmt = (v, d = 2) => v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtYi = (v) => v == null ? '—' : Math.abs(v) >= 1e12 ? fmt(v / 1e12) + '万亿' : Math.abs(v) >= 1e8 ? fmt(v / 1e8) + '亿' : Math.abs(v) >= 1e4 ? fmt(v / 1e4) + '万' : fmt(v, 0);
const cls = (v) => v == null || v === 0 ? 'flat' : v > 0 ? 'up' : 'down';
const pctTxt = (v) => v == null ? '—' : (v > 0 ? '+' : '') + fmt(v) + '%';
/* 克制动效：Anime.js（MIT，本地打包）做数字/卡片入场，AutoAnimate（MIT，本地打包）做列表让位，
   通知堆叠滑出为借鉴 Sonner 质感的原生实现（本站非 React，不引入 React 库）。 */
const REDUCED_MOTION = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function toast(msg) {
  const box = $('#toast'); box.hidden = false;
  while (box.children.length >= 3) box.firstElementChild.remove();
  const item = document.createElement('div');
  item.className = 'toast-item'; item.textContent = msg;
  box.appendChild(item);
  if (!REDUCED_MOTION && window.anime) anime({ targets: item, translateY: [16, 0], opacity: [0, 1], scale: [.97, 1], duration: 320, easing: 'easeOutCubic' });
  setTimeout(() => {
    const done = () => { item.remove(); if (!box.children.length) box.hidden = true; };
    if (!REDUCED_MOTION && window.anime) anime({ targets: item, translateY: 8, opacity: 0, duration: 220, easing: 'easeInCubic', complete: done });
    else done();
  }, 2600);
}
function animateNumber(el) {
  if (REDUCED_MOTION || !window.anime || el.dataset.ddAnimated) return;
  const raw = el.textContent.trim();
  const m = raw.match(/^([+-]?[\d,]+(?:\.\d+)?)(.*)$/);
  if (!m) return;
  const target = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(target) || target === 0) return;
  el.dataset.ddAnimated = '1';
  const decimals = (m[1].split('.')[1] || '').length, suffix = m[2] || '';
  const state = { v: target * 0.985 };
  anime({ targets: state, v: target, duration: 650, easing: 'easeOutCubic',
    update: () => { el.textContent = state.v.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + suffix; },
    complete: () => { el.textContent = raw; } });
}
function enhanceMotion(root = document) {
  if (REDUCED_MOTION) return;
  // 列表增删/排序平滑让位（只挂直接含列表行的容器，不碰 K 线容器）
  if (window.autoAnimate) {
    root.querySelectorAll('.list-row').forEach(row => {
      const parent = row.parentElement;
      if (parent && !parent.dataset.ddAuto && !parent.closest('.chart-box,.landscape')) {
        parent.dataset.ddAuto = '1';
        try { autoAnimate(parent, { duration: 260, easing: 'ease-out' }); } catch {}
      }
    });
  }
  // 关键数字轻微跳动（大盘统计/个股大价/决策分数），列表小价不跳，避免眼花
  root.querySelectorAll('.big-price, .stat .value, .score-big').forEach(animateNumber);
  // 卡片入场：每页前 6 张、含图表的卡片跳过，避免影响 K 线尺寸与滑动；短时间重复渲染不重播，避免闪烁
  if (window.anime && Date.now() - (enhanceMotion._lastCard || 0) > 700) {
    enhanceMotion._lastCard = Date.now();
    const cards = [...root.querySelectorAll('.page .card:not([data-dd-entered])')]
      .filter(c => !c.querySelector('.chart-el, canvas, iframe')).slice(0, 6);
    cards.forEach(c => c.dataset.ddEntered = '1');
    if (cards.length) anime({ targets: cards, opacity: [0, 1], translateY: [8, 0], duration: 380, delay: anime.stagger(45), easing: 'easeOutCubic', clearProps: 'transform,opacity' });
  }
}
let motionTimer = null;
new MutationObserver((mutations) => {
  // K 线滑动时 readout 等内部变化不触发扫描，保证滑动性能；只响应新增卡片/列表/关键数字
  const relevant = mutations.some(m => [...m.addedNodes].some(n => n.nodeType === 1 &&
    !n.closest?.('.chart-box,.landscape') &&
    (n.matches?.('.card,.list-row,.big-price,.stat,.score-big') || n.querySelector?.('.card,.list-row,.big-price,.stat,.score-big'))));
  if (!relevant) return;
  clearTimeout(motionTimer); motionTimer = setTimeout(() => enhanceMotion($('#app')), 60);
}).observe(document.getElementById('app'), { childList: true, subtree: true });
const RULE_NOTE = '规则模型打分，仅供参考，不构成买卖建议';
let lastFetchStaleAt = null; // 接口失败回退上次成功数据时的时间
async function api(path) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    let r;
    try { r = await fetch(path, { signal: ctrl.signal }); }
    catch (e) { throw new Error(e.name === 'AbortError' ? '接口响应超时（10秒），请稍后重试' : e.message); }
    finally { clearTimeout(timer); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `请求失败 ${r.status}`);
    // 空板块数据是接口假成功：不算成功、不写缓存，走上次成功数据回退
    if (path.startsWith('/api/sectors?') && !/[?&]q=/.test(path) && !(j.rows?.length && j.total > 0)) throw new Error('板块数据暂时取不到');
    if (path.startsWith('/api/sector-stocks') && !j.rows?.length) throw new Error('成分股数据暂时取不到');
    lastFetchStaleAt = null;
    try { // 缓存上次成功数据（限大小），接口失败时回退显示并标偏旧
      const txt = JSON.stringify({ t: Date.now(), j });
      if (txt.length < 300000) {
        const cache = asObj(store.get('dd-api-cache', {}), {});
        cache[path] = txt;
        const keys = Object.keys(cache);
        if (keys.length > 40) keys.slice(0, keys.length - 40).forEach(k => delete cache[k]);
        store.set('dd-api-cache', cache);
      }
    } catch {}
    return j;
  } catch (e) {
    const hit = asObj(store.get('dd-api-cache', {}), {})[path];
    if (hit) {
      try {
        const { t, j } = JSON.parse(hit);
        if (path.startsWith('/api/sectors?') && !/[?&]q=/.test(path) && !(j.rows?.length && j.total > 0)) throw e; // 旧版缓存的空数据直接弃用
        lastFetchStaleAt = t;
        freshness(`数据偏旧 · 上次成功 ${new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}`);
        return { ...j, _stale: true, _staleAt: t };
      } catch {}
    }
    throw e;
  }
}
function freshness(text) { $('#freshness').textContent = text; }
function tradingState() {
  const d = new Date(Date.now() + 8 * 3600e3), day = d.getUTCDay(), mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (day === 0 || day === 6) return '周末休市';
  if (mins >= 570 && mins < 690) return '盘中（上午）';
  if (mins >= 780 && mins < 900) return '盘中（下午）';
  if (mins >= 900) return '已收盘';
  return '开盘前';
}
function stamp(source) {
  if (lastFetchStaleAt) { // 偏旧标记优先于当前时间，避免把旧数据装成新数据
    freshness(`数据偏旧 · 上次成功 ${new Date(lastFetchStaleAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}`);
    return;
  }
  const t = new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
  freshness(`${tradingState().replace(/（.*）/, '')} · 数据${t}`); // 来源在各页内容区标注，表头只留时间保持一行
}

// ---------- 导航与两步式 ----------
const MAIN_TABS = [['watch', '自选K线'], ['decision', '决策看板'], ['news', '要闻'], ['market', '大盘'], ['sectors', '板块资金'], ['volume', '量能异动']];
const MORE_TABS = [['lhb', '游资龙虎榜'], ['sentiment', '全球情绪'], ['cycle', '市场周期'], ['chan', '缠论分析']]; // 策略问股已收入决策看板，不再独立占导航
const ALL_TABS = [...MAIN_TABS, ...MORE_TABS];
let decisionTab = 'reports';
let currentTab = store.get('dd-tab', 'watch');
if (typeof currentTab !== 'string') currentTab = 'watch';
if (currentTab === 'strategy') { currentTab = 'decision'; decisionTab = 'strategy'; store.set('dd-tab', currentTab); }
if (!ALL_TABS.some(([k]) => k === currentTab)) currentTab = 'watch';
let detailStack = []; // {title, render, scrollY}
let chanPreset = null; // 从个股详情一键跳缠论时预置股票
let listScroll = 0, highlightSecid = null;

function renderNav() {
  const nav = $('#mainNav');
  const inMore = MORE_TABS.some(([k]) => k === currentTab);
  const unread = alertLog.filter(a => !a.read).length;
  nav.innerHTML = MAIN_TABS.map(([k, label]) =>
    `<button class="nav-tab ${k === currentTab ? 'active' : ''}" data-tab="${k}">${label}${k === 'watch' && unread ? '<span class="red-dot" title="有未读提醒"></span>' : ''}</button>`).join('')
    + `<button class="nav-tab ${inMore ? 'active' : ''}" id="moreBtn">更多 ▾</button>`;
  nav.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => go(b.dataset.tab));
  $('#moreBtn').onclick = (e) => {
    e.stopPropagation();
    document.querySelector('.more-menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'more-menu';
    menu.innerHTML = MORE_TABS.map(([k, label]) => `<button class="${k === currentTab ? 'active' : ''}" data-tab="${k}">${label}</button>`).join('');
    document.body.appendChild(menu);
    const r = e.currentTarget.getBoundingClientRect();
    menu.style.top = (r.bottom + window.scrollY + 6) + 'px';
    menu.style.right = Math.max(10, window.innerWidth - r.right) + 'px';
    menu.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { menu.remove(); go(b.dataset.tab); });
    setTimeout(() => document.addEventListener('click', () => menu.remove(), { once: true }), 0);
  };
}
function go(tab) {
  currentTab = tab; store.set('dd-tab', tab); detailStack = []; listScroll = 0;
  renderNav(); renderPage();
  window.scrollTo({ top: 0 });
}
function openDetail(title, render) {
  detailStack.push({ title, render, scrollY: window.scrollY });
  history.pushState({ detail: detailStack.length }, '');
  renderDetail();
  window.scrollTo({ top: 0 });
}
function backDetail() {
  const prev = detailStack.pop();
  renderNav();
  if (!detailStack.length) {
    renderPage();
    requestAnimationFrame(() => window.scrollTo({ top: prev?.scrollY || listScroll || 0 }));
  } else renderDetail();
}
window.addEventListener('popstate', () => { if (detailStack.length) backDetail(); });
function renderDetail() {
  const top = detailStack[detailStack.length - 1];
  const app = $('#app');
  app.innerHTML = `<div class="page page-detail"><button class="back-btn" id="backBtn">← 返回${esc(top.title)}</button><div id="detailBody"></div></div>`;
  $('#backBtn').onclick = () => history.back();
  top.render($('#detailBody'));
}
function renderPage() {
  const app = $('#app');
  app.innerHTML = '<div class="page"><div class="empty">加载中…</div></div>';
  const pages = { watch: pageWatch, decision: pageDecision, news: pageNews, market: pageMarket, sectors: pageSectors, volume: pageVolume, lhb: pageLhb, sentiment: pageSentiment, cycle: pageCycle, chan: pageChan, strategy: pageStrategy };
  Promise.resolve(pages[currentTab](app)).catch(e => {
    app.innerHTML = `<div class="page"><div class="card empty">加载失败：${esc(e.message)}<br><br><button class="btn" onclick="location.reload()">重新加载</button></div></div>`;
  });
}
function stockRow(r, extra = '') {
  return `<button class="list-row ${r.secid === highlightSecid ? 'highlight' : ''}" data-stock='${esc(JSON.stringify({ secid: r.secid, code: r.code, name: r.name }))}'>
    <span class="grow"><span class="name">${esc(r.name)}</span> <span class="code">${esc(r.code)}${r.industry ? ' · ' + esc(r.industry) : ''}</span>${extra}</span>
    <span><span class="price ${cls(r.pct)}">${fmt(r.price)}</span><br><span class="pct ${cls(r.pct)}">${r.change == null ? '' : (r.change > 0 ? '+' : '') + fmt(r.change) + ' · '}${pctTxt(r.pct)}</span></span></button>`;
}
function bindStockRows(el, backTitle) {
  el.querySelectorAll('[data-stock]').forEach(b => b.onclick = () => {
    const s = JSON.parse(b.dataset.stock);
    highlightSecid = s.secid;
    openDetail(backTitle || '列表', (body) => stockDetail(body, s));
  });
}

// ---------- 设置 ----------
$('#settingsBtn').onclick = () => {
  openDetail('页面', (body) => {
    body.innerHTML = `<h2>设置</h2><div class="card">
      <div class="kv"><span>涨跌颜色</span><span>
        <button class="chip ${settings.redUp ? 'active' : ''}" id="redUp">红涨绿跌</button>
        <button class="chip ${!settings.redUp ? 'active' : ''}" id="greenUp">绿涨红跌</button></span></div>
      <div class="kv"><span>默认K线</span><span>
        <button class="chip ${settings.chart === 'local' ? 'active' : ''}" id="chartLocal">本站K线（不用节点）</button>
        <button class="chip ${settings.chart === 'tv' ? 'active' : ''}" id="chartTv">TradingView</button></span></div>
      <p class="meta">TradingView 在国内不用节点可能加载不出来，加载失败会自动提示切回本站K线。</p>
      <h3>可选 AI 接口（策略问股对话）</h3>
      <p class="meta">不填也能用规则化策略解读。填了你自己的 OpenAI 兼容接口后，策略问股可多轮对话；Key 只存在你浏览器里。</p>
      <div class="form-grid">
        <input id="llmBase" placeholder="接口地址，如 https://api.deepseek.com/v1" value="${esc(store.get('dd-llm', {}).base || '')}">
        <input id="llmModel" placeholder="模型名" value="${esc(store.get('dd-llm', {}).model || '')}">
      </div>
      <p><input id="llmKey" type="password" placeholder="API Key（可选）" value="${esc(store.get('dd-llm', {}).key || '')}"></p>
      <button class="btn" id="saveLlm">保存 AI 配置</button>
      <h3>添加到手机主屏幕</h3>
      <p class="meta">${isStandalone() ? '你正在以主屏幕 App 方式打开本站。' : '把本站添加到主屏幕后，桌面会出现「典典财经」图标，点开全屏打开，像 App 一样用。安卓：点下面按钮（浏览器支持时）或浏览器菜单 ⋮ →「添加到主屏幕 / 安装应用」；iPhone Safari：点「分享」→「添加到主屏幕」。行情数据仍需联网加载。'}</p>
      ${isStandalone() ? '' : '<button class="btn" id="installBtn2">添加到主屏幕</button>'}
      <h3>两版同步码（与 Muse 版互导）</h3>
      <p class="meta">把自选、分组、持仓、提醒和涨跌颜色打包成一段同步码，可粘贴到 Muse 版导入，反之亦然。不含任何 Key 或 Webhook 地址。</p>
      <textarea id="syncExport" readonly placeholder="点「生成同步码」"></textarea>
      <p class="row" style="flex-wrap:wrap"><button class="btn" id="syncGen">生成同步码</button>
      <button class="btn ghost" id="syncCopy">复制同步码</button></p>
      <textarea id="syncImport" placeholder="粘贴另一版生成的同步码（DDCAIJING-SYNC-V1: 开头）"></textarea>
      <p><button class="btn" id="syncPreview">预览导入</button></p>
      <div id="syncPreviewBox"></div>
    </div>`;
    const rerender = () => { saveAll(); document.body.classList.toggle('red-down', !settings.redUp); $('#settingsBtn').click(); };
    body.querySelector('#redUp').onclick = () => { settings.redUp = true; rerender(); };
    body.querySelector('#greenUp').onclick = () => { settings.redUp = false; rerender(); };
    body.querySelector('#chartLocal').onclick = () => { settings.chart = 'local'; rerender(); };
    body.querySelector('#chartTv').onclick = () => { settings.chart = 'tv'; rerender(); };
    body.querySelector('#saveLlm').onclick = () => {
      store.set('dd-llm', { base: body.querySelector('#llmBase').value.trim(), model: body.querySelector('#llmModel').value.trim(), key: body.querySelector('#llmKey').value.trim() });
      toast('AI 配置已保存到本浏览器');
    };
    const ib = body.querySelector('#installBtn2');
    if (ib) ib.onclick = promptInstall;
    bindSyncCode(body);
  });
};

// ---------- 自选K线（第一步列表） ----------
let watchGroup = '全部';
let watchSort = store.get('dd-watch-sort', 'default'); if (!['default','pct','price','amount'].includes(watchSort)) watchSort = 'default';
async function pageWatch(app) {
  const unread = alertLog.filter(a => !a.read).length;
  app.innerHTML = `<div class="page">
    <div class="spread"><h2>自选K线</h2><button class="btn small" id="addBtn">＋ 添加商品</button></div>
    <div class="chips"><button class="chip" id="alertCenter">提醒中心${unread ? `（${unread}条未读）<span class="red-dot"></span>` : ''}</button>
      <button class="chip" id="importBtn">批量导入</button>
      <button class="chip" id="syncBtn">两版同步码</button>
      ${[['default', '默认排序'], ['pct', '按涨跌幅'], ['price', '按现价'], ['amount', '按成交额']].map(([k, l]) =>
        `<button class="chip ${watchSort === k ? 'active' : ''}" data-wsort="${k}">${l}</button>`).join('')}</div>
    <p class="sub">点股票看K线 · 共 ${watch.length} 只 · 自选保存在本浏览器</p>
    <div class="chips" id="groupChips"></div>
    <div id="importBox"></div><div id="addBox"></div>
    <div class="card"><div class="table-head"><span class="grow">品种</span><span>现价 / 涨跌额 · 涨跌幅</span></div><div id="watchList"><div class="empty">加载行情…</div></div></div>
  </div>`;
  const chips = app.querySelector('#groupChips');
  chips.innerHTML = ['全部', ...groups].map(g => `<button class="chip ${g === watchGroup ? 'active' : ''}" data-g="${esc(g)}">${esc(g)}</button>`).join('')
    + '<button class="chip" id="newGroup">＋分组</button>'
    + (watchGroup !== '全部' ? `<button class="chip" id="delGroup">删除「${esc(watchGroup)}」分组</button>` : '');
  app.querySelectorAll('[data-wsort]').forEach(b => b.onclick = () => { watchSort = b.dataset.wsort; store.set('dd-watch-sort', watchSort); pageWatch(app); });
  const delGroupBtn = chips.querySelector('#delGroup');
  if (delGroupBtn) delGroupBtn.onclick = () => {
    if (watchGroup === '观察') return toast('「观察」是默认分组，不能删除');
    if (!confirm(`删除分组「${watchGroup}」？组内股票将回到默认观察组。`)) return;
    if (!groups.includes('观察')) groups.push('观察');
    watch.forEach(w => { if (w.group === watchGroup) w.group = '观察'; });
    groups = groups.filter(g => g !== watchGroup);
    watchGroup = '全部'; saveAll(); toast('分组已删除，股票已回观察组'); pageWatch(app);
  };
  chips.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { watchGroup = b.dataset.g; pageWatch(app); });
  chips.querySelector('#newGroup').onclick = () => {
    const g = prompt('新分组名称（如 持仓 / 观察 / 短线）');
    if (g && !groups.includes(g)) { groups.push(g); saveAll(); pageWatch(app); }
  };
  app.querySelector('#alertCenter').onclick = () => openDetail('自选', alertCenter);
  app.querySelector('#syncBtn').onclick = () => $('#settingsBtn').click();
  app.querySelector('#importBtn').onclick = () => {
    const box = app.querySelector('#importBox');
    box.innerHTML = box.innerHTML ? '' : `<div class="card"><h3>批量导入自选</h3>
      <p class="meta">粘贴文本或 CSV，自动识别 A股6位、港股 hk00700、美股字母代码。</p>
      <textarea id="importText" placeholder="例如：&#10;600519 贵州茅台&#10;000858,五粮液&#10;hk00700 腾讯&#10;NVDA 英伟达"></textarea>
      <p><button class="btn" id="doImport">识别并加入自选</button></p><p class="meta" id="importResult"></p></div>`;
    const btn = box.querySelector('#doImport');
    if (btn) btn.onclick = async () => {
      const text = box.querySelector('#importText').value;
      const tokens = [...new Set(text.match(/hk\d{5}|\d{6}|[A-Za-z]{1,5}(?:\.[A-Za-z])?/g) || [])];
      let added = 0, skipped = 0, unknown = 0;
      for (const t of tokens.slice(0, 50)) {
        try {
          const q = /^hk/i.test(t) ? t.slice(2) : t;
          const { rows } = await api('/api/search?q=' + encodeURIComponent(q));
          const hit = rows.find(r => r.code.toUpperCase() === q.toUpperCase()) || rows[0];
          if (!hit) { unknown++; continue; }
          if (watch.some(w => w.secid === hit.secid)) { skipped++; continue; }
          watch.push({ secid: hit.secid, code: hit.code, name: hit.name, group: watchGroup === '全部' ? '观察' : watchGroup }); added++;
        } catch { unknown++; }
      }
      saveAll();
      box.querySelector('#importResult').textContent = `新增 ${added} 只，跳过已有 ${skipped} 只，未识别 ${unknown} 个。`;
      setTimeout(() => pageWatch(app), 900);
    };
  };
  app.querySelector('#addBtn').onclick = () => {
    const box = app.querySelector('#addBox');
    box.innerHTML = box.innerHTML ? '' : `<div class="card"><div class="search-wrap">
      <input id="addInput" placeholder="搜代码或名称：600519 / 茅台 / NVDA / 英伟达 / gzmt" autocomplete="off">
      <div class="suggest" id="suggest" hidden></div></div>
      <p class="meta">支持 A股、港股、美股代码与中文名、拼音首字母。</p></div>`;
    const input = box.querySelector('#addInput');
    if (!input) return;
    input.focus();
    let timer;
    input.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = input.value.trim(); const sug = box.querySelector('#suggest');
        if (!q) { sug.hidden = true; return; }
        try {
          const { rows } = await api('/api/search?q=' + encodeURIComponent(q));
          sug.innerHTML = rows.slice(0, 8).map(r => `<button data-add='${esc(JSON.stringify(r))}'><span><strong>${esc(r.name)}</strong> <span class="code">${esc(r.code)}</span></span><span class="code">${esc(r.market)}</span></button>`).join('') || '<button>没搜到，换个代码试试</button>';
          sug.hidden = false;
          sug.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
            const r = JSON.parse(b.dataset.add);
            if (!watch.some(w => w.secid === r.secid)) {
              watch.push({ secid: r.secid, code: r.code, name: r.name, group: watchGroup === '全部' ? '观察' : watchGroup });
              saveAll(); toast(`已添加 ${r.name}`);
            } else toast('已在自选里');
            pageWatch(app);
          });
        } catch (e) { toast(e.message); }
      }, 180);
    };
  };
  const listEl = app.querySelector('#watchList');
  const shown = watch.filter(w => watchGroup === '全部' || w.group === watchGroup);
  if (!shown.length) { listEl.innerHTML = '<div class="empty">这个分组还没有股票，点「＋ 添加商品」或「批量导入」。</div>'; stamp('东方财富'); return; }
  const { rows } = await api('/api/quote?secids=' + shown.map(w => w.secid).join(','));
  stamp('东方财富');
  const byCode = new Map(rows.map(r => [r.code, r]));
  const merged = shown.map(w => ({ w, r: byCode.get(w.code) || { ...w, price: null, pct: null, amount: null } }));
  if (watchSort !== 'default') merged.sort((a, b) => (b.r[watchSort] ?? -Infinity) - (a.r[watchSort] ?? -Infinity));
  listEl.innerHTML = merged.map(({ w, r }) => {
    return `<div class="row" style="border-bottom:1px solid var(--border)">
      <div class="grow">${stockRow({ ...r, secid: w.secid, name: w.name, industry: null }, `<br><span class="code">${esc(w.group)} · 成交额 ${fmtYi(r.amount)}</span>`)}</div>
      <span style="display:flex;flex-direction:column;gap:6px;align-items:stretch">
        <button class="chip small" data-alert="${esc(w.secid)}">提醒</button>
        <select class="mini-select" data-move="${esc(w.secid)}" title="移动分组">${groups.map(g =>
          `<option value="${esc(g)}" ${g === w.group ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
        <button class="chip small" data-del="${esc(w.secid)}">删除</button></span></div>`;
  }).join('');
  listEl.querySelectorAll('[data-move]').forEach(sel => sel.onchange = () => {
    const w = watch.find(x => x.secid === sel.dataset.move);
    if (w) { w.group = sel.value; saveAll(); toast(`${w.name} 已移到「${sel.value}」`); pageWatch(app); }
  });
  bindStockRows(listEl, '自选');
  listEl.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { watch = watch.filter(w => w.secid !== b.dataset.del); saveAll(); pageWatch(app); });
  listEl.querySelectorAll('[data-alert]').forEach(b => b.onclick = () => {
    const w = watch.find(x => x.secid === b.dataset.alert);
    openDetail('自选', (body) => alertForm(body, w));
  });
  checkAlerts(rows);
}

// ---------- 提醒（站内版） ----------
const ALERT_TYPES = { above: '价格涨到', below: '价格跌到', pctUp: '涨幅达到%', pctDown: '跌幅达到%', volRatio: '量比达到', limitUp: '涨停', limitDown: '跌停', maCrossUp: 'MA5上穿MA20（金叉）', maCrossDown: 'MA5下穿MA20（死叉）' };
function alertForm(body, stock, existing = null) {
  body.innerHTML = `<h2>${existing ? '编辑提醒' : '为 ' + esc(stock.name) + ' 设提醒'}</h2>
  <div class="card"><p class="meta">${esc(stock.name)} ${esc(stock.code)}</p><div class="form-grid">
    <select id="aType">${Object.entries(ALERT_TYPES).map(([v, l]) =>
      `<option value="${v}" ${existing?.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <input id="aValue" type="number" step="any" placeholder="数值（涨停/跌停/金叉/死叉可不填）" value="${existing?.value ?? ''}">
    <select id="aRepeat"><option value="once" ${existing?.repeat === 'once' ? 'selected' : ''}>触发一次后停用</option>
      <option value="repeat" ${existing?.repeat === 'repeat' ? 'selected' : ''}>重复提醒（冷却1小时）</option></select>
    <button class="btn" id="aSave">${existing ? '保存修改' : '保存提醒'}</button></div>
    <p class="meta">独立站无服务器推送：页面打开时每5分钟检查一次并站内提醒，关掉页面不会提醒。金叉/死叉在检查时取日K计算 MA5 与 MA20。需要手机推送可用决策看板的 Webhook 手动推送。</p></div>`;
  body.querySelector('#aSave').onclick = () => {
    const data = { type: body.querySelector('#aType').value,
      value: parseFloat(body.querySelector('#aValue').value) || null,
      repeat: body.querySelector('#aRepeat').value };
    if (existing) { Object.assign(existing, data, { enabled: true, lastSignalDate: null }); toast('提醒已更新'); }
    else {
      alerts.push({ id: Date.now(), secid: stock.secid, code: stock.code, name: stock.name, ...data, enabled: true, lastFired: 0 });
      toast('提醒已保存');
    }
    saveAll(); history.back();
  };
}
function alertCenter(body, markRead = true) {
  if (markRead) { alertLog.forEach(a => a.read = true); saveAll(); renderNav(); }
  const unread = alertLog.filter(a => !a.read).length;
  body.innerHTML = `<div class="spread"><h2>提醒中心${unread ? `<span class="red-dot"></span>` : ''}</h2>
    <span class="row"><button class="btn small ghost" id="testAlert">发一条测试提醒</button>
    <button class="btn small" id="checkNow">立即检查</button></span></div>
  <div id="testAlertResult"></div>
  <p class="sub">页面打开时每5分钟自动检查 · 站内提醒${unread ? ` · ${unread}条未读` : ''}</p>
  <div class="card"><h3>我的提醒</h3>${alerts.length ? alerts.map(a => `<div class="kv"><span>${esc(a.name)} ${ALERT_TYPES[a.type] || a.type} ${a.value ?? ''} ${a.repeat === 'repeat' ? '· 重复' : ''} ${a.enabled ? '' : '（已停用）'}</span>
    <span><button class="chip small" data-edit="${a.id}">编辑</button> <button class="chip small" data-toggle="${a.id}">${a.enabled ? '停用' : '启用'}</button> <button class="chip small" data-del="${a.id}">删除</button></span></div>`).join('') : '<p class="meta">还没有提醒，在自选列表点「提醒」添加。</p>'}</div>
  <div class="card"><div class="spread"><h3>触发记录</h3>${unread ? '<button class="chip small" id="markAllRead">全部已读</button>' : ''}</div>
  ${alertLog.length ? alertLog.slice().reverse().map(a => `<div class="kv"><span>${a.read ? '' : '<span class="red-dot"></span>'}${esc(a.text)}</span><span class="meta">${esc(a.time)}</span></div>`).join('') : '<p class="meta">暂无触发记录。</p>'}</div>`;
  body.querySelector('#checkNow').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = '检查中…';
    try {
      const secids = [...new Set([...watch.map(w => w.secid), ...alerts.map(a => a.secid)])];
      const { rows } = secids.length ? await api('/api/quote?secids=' + secids.join(',')) : { rows: [] };
      const fired = await checkAlerts(rows, { force: true });
      toast(fired ? `检查完成，新触发 ${fired} 条提醒` : '检查完成，暂无新触发');
    } catch (err) { toast('检查失败：' + err.message); }
    alertCenter(body, false); // 新触发保持未读，红点可见
  };
  body.querySelector('#testAlert').onclick = async (e) => {
    e.target.disabled = true;
    const time = new Date().toLocaleString('zh-CN', { hour12: false });
    const text = `【测试提醒】提醒通道正常，这是你手动发送的测试（${time}）`;
    alertLog.push({ text, time, read: false }); saveAll(); renderNav();
    toast(text);
    if (window.Notification?.permission === 'granted') new Notification('典典财经测试提醒', { body: text });
    const box = body.querySelector('#testAlertResult');
    const cfg = store.get('dd-push', {});
    if (!cfg.url) {
      box.innerHTML = '<p class="meta">✓ 站内测试记录已生成（见下方触发记录，未读红点已亮）。未配置 Webhook，未发手机推送；在决策看板「推送」里配置后可真发。</p>';
    } else {
      box.innerHTML = '<p class="meta">站内记录已生成，正在发 Webhook…</p>';
      try { await sendPush('典典财经测试提醒', text); box.innerHTML = '<p>✓ 站内记录已生成，Webhook 推送成功（对方已确认接收）。</p>'; }
      catch (err) { box.innerHTML = `<p class="down">站内记录已生成；Webhook 推送失败：${esc(err.message)}</p>`; }
    }
    e.target.disabled = false;
  };
  const mar = body.querySelector('#markAllRead');
  if (mar) mar.onclick = () => alertCenter(body, true);
  body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const a = alerts.find(x => x.id == b.dataset.edit);
    if (a) openDetail('提醒中心', (d) => alertForm(d, a, a));
  });
  body.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => { const a = alerts.find(x => x.id == b.dataset.toggle); a.enabled = !a.enabled; saveAll(); alertCenter(body, false); });
  body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { alerts = alerts.filter(x => x.id != b.dataset.del); saveAll(); alertCenter(body, false); });
}
async function checkAlerts(quoteRows, { force = false } = {}) {
  const byCode = new Map((quoteRows || []).map(r => [r.code, r]));
  let fired = 0;
  // 金叉/死叉：检查时取日K计算（同股只取一次）
  const maAlerts = alerts.filter(a => a.enabled && (a.type === 'maCrossUp' || a.type === 'maCrossDown'));
  const crossBySecid = new Map();
  await Promise.all([...new Set(maAlerts.map(a => a.secid))].map(async (secid) => {
    try {
      const { bars } = await api(`/api/kline?secid=${secid}&klt=101&limit=60`);
      if (bars.length < 22) return;
      const ma5 = MA(bars, 5), ma20 = MA(bars, 20), i = bars.length - 1;
      crossBySecid.set(secid, { date: bars[i].time, ma5: ma5[i], ma20: ma20[i],
        up: ma5[i - 1] <= ma20[i - 1] && ma5[i] > ma20[i],
        down: ma5[i - 1] >= ma20[i - 1] && ma5[i] < ma20[i] });
    } catch { /* 取不到日K则本次不判断，不编造 */ }
  }));
  for (const a of alerts) {
    if (!a.enabled) continue;
    if (Date.now() - (a.lastFired || 0) < 3600e3 && a.lastFired) continue; // 重复提醒1小时冷却，立即检查也不重复刷
    const r = byCode.get(a.code);
    let hit = false, extra = '';
    if (a.type === 'maCrossUp' || a.type === 'maCrossDown') {
      const c = crossBySecid.get(a.secid);
      if (!c || a.lastSignalDate === c.date) continue;
      hit = a.type === 'maCrossUp' ? c.up : c.down;
      if (hit) { a.lastSignalDate = c.date; extra = `，${c.date} MA5 ${fmt(c.ma5)} ${a.type === 'maCrossUp' ? '上穿' : '下穿'} MA20 ${fmt(c.ma20)}`; }
    } else {
      if (!r || r.price == null) continue;
      hit = a.type === 'above' ? r.price >= a.value : a.type === 'below' ? r.price <= a.value
        : a.type === 'pctUp' ? r.pct >= a.value : a.type === 'pctDown' ? r.pct <= -Math.abs(a.value)
        : a.type === 'volRatio' ? (r.volRatio || 0) >= a.value
        : a.type === 'limitUp' ? r.pct >= 9.8 : a.type === 'limitDown' ? r.pct <= -9.8 : false;
    }
    if (hit) {
      const text = `${a.name} 触发提醒（${ALERT_TYPES[a.type] || a.type}）：现价 ${fmt(r?.price)}，涨跌 ${pctTxt(r?.pct)}${extra}`;
      alertLog.push({ text, time: new Date().toLocaleString('zh-CN', { hour12: false }), read: false });
      a.lastFired = Date.now(); if (a.repeat === 'once') a.enabled = false;
      toast(text); fired++;
      if (window.Notification?.permission === 'granted') new Notification('典典财经提醒', { body: text });
    }
  }
  if (fired) { saveAll(); renderNav(); }
  return fired;
}
setInterval(async () => {
  if (!alerts.some(a => a.enabled) || !watch.length) return;
  try { const { rows } = await api('/api/quote?secids=' + watch.map(w => w.secid).join(',')); await checkAlerts(rows); } catch {}
}, 5 * 60e3);

// ---------- 指标计算 ----------
const MA = (bars, n) => bars.map((b, i) => i < n - 1 ? null : bars.slice(i - n + 1, i + 1).reduce((s, x) => s + x.close, 0) / n);
function EMA(vals, n) { const k = 2 / (n + 1); let e = vals[0]; return vals.map(v => (e = v * k + e * (1 - k))); }
function RSI(bars, n = 14) {
  const out = Array(bars.length).fill(null); let gain = 0, loss = 0;
  for (let i = 1; i < bars.length; i++) {
    const d = bars[i].close - bars[i - 1].close;
    if (i <= n) { gain += Math.max(d, 0) / n; loss += Math.max(-d, 0) / n; }
    else { gain = (gain * (n - 1) + Math.max(d, 0)) / n; loss = (loss * (n - 1) + Math.max(-d, 0)) / n; }
    if (i >= n) out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}
function MACD(bars) {
  const closes = bars.map(b => b.close);
  const dif = EMA(closes, 12).map((v, i) => v - EMA(closes, 26)[i]);
  const dea = EMA(dif, 9);
  return { dif, dea, hist: dif.map((v, i) => (v - dea[i]) * 2) };
}
function KDJ(bars, n = 9) {
  const K = [], D = [], J = []; let k = 50, d = 50;
  bars.forEach((b, i) => {
    const win = bars.slice(Math.max(0, i - n + 1), i + 1);
    const hi = Math.max(...win.map(x => x.high)), lo = Math.min(...win.map(x => x.low));
    const rsv = hi === lo ? 50 : (b.close - lo) / (hi - lo) * 100;
    k = 2 / 3 * k + 1 / 3 * rsv; d = 2 / 3 * d + 1 / 3 * k;
    K.push(k); D.push(d); J.push(3 * k - 2 * d);
  });
  return { K, D, J };
}

// ---------- 本站K线组件（Lightweight Charts + 自定义手势） ----------
function mountChart(container, bars, opts = {}) {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const up = settings.redUp ? '#d92d20' : '#079455', down = settings.redUp ? '#079455' : '#d92d20';
  const chart = LightweightCharts.createChart(container, {
    layout: { background: { color: 'transparent' }, textColor: dark ? '#a1a1a6' : '#6e6e73', fontSize: 11 },
    grid: { vertLines: { color: dark ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)' }, horzLines: { color: dark ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)' } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, timeVisible: !!opts.intraday },
    crosshair: { mode: LightweightCharts.CrosshairMode.Magnet },
    handleScroll: false, handleScale: false,
    width: container.clientWidth, height: container.clientHeight || 380,
  });
  const candle = chart.addCandlestickSeries({ upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false });
  const toTime = (t) => opts.intraday ? Math.floor(new Date(t.replace(' ', 'T') + ':00+08:00').getTime() / 1000) : t.slice(0, 10);
  candle.setData(bars.map(b => ({ time: toTime(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));
  const vol = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' } });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  vol.setData(bars.map(b => ({ time: toTime(b.time), value: b.volume, color: (b.close >= b.open ? up : down) + '55' })));
  const maColors = { 5: '#f59e0b', 10: '#2997ff', 20: '#bf5af2', 30: '#30d158', 60: '#ff6482', 120: '#64d2ff', 250: '#ac8e68' };
  const maSeries = {};
  for (const n of [5, 10, 20, 30, 60, 120, 250]) {
    const s = chart.addLineSeries({ color: maColors[n], lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    const vals = MA(bars, n);
    s.setData(bars.map((b, i) => vals[i] == null ? null : { time: toTime(b.time), value: vals[i] }).filter(Boolean));
    s.applyOptions({ visible: (opts.ma || [5, 10, 20, 60]).includes(n) });
    maSeries[n] = s;
  }
  // 缠论叠加：笔线段 + 中枢区间（opts.overlay = {strokes:[{time,price,type}], hubs:[{from,to,hi,lo}]}）
  if (opts.overlay?.strokes?.length) {
    const seen = new Map();
    for (const st of opts.overlay.strokes) seen.set(toTime(st.time), st);
    const pts = [...seen.values()].sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const line = chart.addLineSeries({ color: '#ff9500', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    line.setData(pts.map(st => ({ time: toTime(st.time), value: st.price })));
    try {
      candle.setMarkers(pts.map(st => ({ time: toTime(st.time),
        position: st.type === 'top' ? 'aboveBar' : 'belowBar',
        color: '#ff9500', shape: st.type === 'top' ? 'arrowDown' : 'arrowUp',
        text: st.type === 'top' ? '顶' : '底' })));
    } catch {}
    for (const hub of (opts.overlay.hubs || []).slice(-5)) {
      for (const v of [hub.hi, hub.lo]) {
        const hs = chart.addLineSeries({ color: '#bf5af2', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        const t1 = toTime(hub.from), t2 = toTime(hub.to);
        if (t1 !== t2) hs.setData([{ time: t1, value: v }, { time: t2, value: v }]);
      }
    }
  }
  const total = bars.length;
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, total - 80), to: total + 2 });
  const ro = new ResizeObserver(() => chart.applyOptions({ width: container.clientWidth, height: container.clientHeight || 380 }));
  ro.observe(container);

  // 自定义手势：单指快滑（2.4倍+惯性）、双指缩放、长按/点按十字光标锁定
  const readout = opts.readout;
  const maVals = {}; for (const n of [5, 10, 20, 60]) maVals[n] = MA(bars, n);
  function showReadout(i, locked) {
    if (!readout || i == null || !bars[i]) return;
    const b = bars[i];
    readout.className = 'readout' + (locked ? ' locked' : '');
    readout.textContent = `${locked ? '已锁定 ' : ''}${b.time} 开${fmt(b.open)} 高${fmt(b.high)} 低${fmt(b.low)} 收${fmt(b.close)} ${pctTxt(b.pct)} · MA5 ${fmt(maVals[5][i])} MA10 ${fmt(maVals[10][i])} MA20 ${fmt(maVals[20][i])} MA60 ${fmt(maVals[60][i])} · 量 ${fmtYi(b.volume)}`;
  }
  showReadout(total - 1, false);
  let pointers = new Map(), lastX = 0, velocity = 0, lastT = 0, moved = 0, pressTimer = null, lockedIdx = null, pinchDist = 0, inertiaId = null;
  const logicalAt = (x) => chart.timeScale().coordinateToLogical(x);
  function panBy(dxPx) {
    const r = chart.timeScale().getVisibleLogicalRange(); if (!r) return;
    const span = r.to - r.from;
    const barsPerPx = span / Math.max(1, container.clientWidth);
    const shift = -dxPx * barsPerPx * 2.4;
    chart.timeScale().setVisibleLogicalRange({ from: r.from + shift, to: r.to + shift });
  }
  function lockAt(x) {
    const idx = Math.round(logicalAt(x) ?? total - 1);
    lockedIdx = Math.max(0, Math.min(total - 1, idx));
    const b = bars[lockedIdx];
    try { chart.setCrosshairPosition(b.close, toTime(b.time), candle); } catch {}
    showReadout(lockedIdx, true);
  }
  container.addEventListener('pointerdown', (e) => {
    container.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cancelAnimationFrame(inertiaId);
    if (pointers.size === 1) {
      lastX = e.clientX; moved = 0; velocity = 0; lastT = performance.now();
      pressTimer = setTimeout(() => lockAt(e.offsetX), 320);
    } else if (pointers.size === 2) {
      clearTimeout(pressTimer);
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  container.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0 && dist > 0) {
        const r = chart.timeScale().getVisibleLogicalRange();
        const center = logicalAt((a.x + b.x) / 2 - container.getBoundingClientRect().left) ?? (r.from + r.to) / 2;
        const span = Math.max(12, Math.min(total, (r.to - r.from) * pinchDist / dist));
        const ratio = (center - r.from) / (r.to - r.from);
        chart.timeScale().setVisibleLogicalRange({ from: center - span * ratio, to: center + span * (1 - ratio) });
      }
      pinchDist = dist; return;
    }
    const dx = e.clientX - prev.x;
    moved += Math.abs(dx);
    if (moved > 9) clearTimeout(pressTimer);
    if (lockedIdx != null && moved > 9 && performance.now() - lastT < 400 && e.buttons) {
      // 已锁定且按住移动：逐根跟随
      lockAt(e.offsetX);
    } else if (moved > 3) {
      panBy(dx);
      const now = performance.now();
      velocity = dx / Math.max(1, now - lastT) * 16;
      lastT = now;
    }
    lastX = e.clientX;
  });
  function endPointer(e) {
    clearTimeout(pressTimer);
    const wasTap = pointers.size === 1 && moved <= 9;
    pointers.delete(e.pointerId);
    if (wasTap) {
      if (lockedIdx != null) { lockedIdx = null; chart.clearCrosshairPosition(); showReadout(total - 1, false); }
      else lockAt(e.offsetX);
      return;
    }
    if (Math.abs(velocity) > 2) {
      let v = Math.max(-60, Math.min(60, velocity));
      const step = () => { v *= 0.94; if (Math.abs(v) < 0.4) return; panBy(v); inertiaId = requestAnimationFrame(step); };
      inertiaId = requestAnimationFrame(step);
    }
  }
  container.addEventListener('pointerup', endPointer);
  container.addEventListener('pointercancel', endPointer);
  container.addEventListener('wheel', (e) => { e.preventDefault(); panBy(-e.deltaY * 0.6); }, { passive: false });
  return { chart, setMa(n, visible) { maSeries[n]?.applyOptions({ visible }); }, destroy() { ro.disconnect(); chart.remove(); } };
}
function mountSubChart(container, bars, kind) {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const chart = LightweightCharts.createChart(container, {
    layout: { background: { color: 'transparent' }, textColor: dark ? '#a1a1a6' : '#6e6e73', fontSize: 10 },
    grid: { vertLines: { visible: false }, horzLines: { color: dark ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)' } },
    rightPriceScale: { borderVisible: false }, timeScale: { visible: false },
    handleScroll: false, handleScale: false, width: container.clientWidth, height: 110,
  });
  const t = (b) => b.time.slice(0, 10);
  if (kind === 'MACD') {
    const m = MACD(bars);
    const hist = chart.addHistogramSeries({});
    hist.setData(bars.map((b, i) => ({ time: t(b), value: m.hist[i], color: m.hist[i] >= 0 ? '#d92d2088' : '#07945588' })));
    chart.addLineSeries({ color: '#2997ff', lineWidth: 1, priceLineVisible: false }).setData(bars.map((b, i) => ({ time: t(b), value: m.dif[i] })));
    chart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false }).setData(bars.map((b, i) => ({ time: t(b), value: m.dea[i] })));
  } else if (kind === 'RSI') {
    const r = RSI(bars);
    chart.addLineSeries({ color: '#bf5af2', lineWidth: 1, priceLineVisible: false }).setData(bars.map((b, i) => r[i] == null ? null : { time: t(b), value: r[i] }).filter(Boolean));
  } else if (kind === 'KDJ') {
    const k = KDJ(bars);
    chart.addLineSeries({ color: '#2997ff', lineWidth: 1, priceLineVisible: false }).setData(bars.map((b, i) => ({ time: t(b), value: k.K[i] })));
    chart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false }).setData(bars.map((b, i) => ({ time: t(b), value: k.D[i] })));
    chart.addLineSeries({ color: '#bf5af2', lineWidth: 1, priceLineVisible: false }).setData(bars.map((b, i) => ({ time: t(b), value: k.J[i] })));
  }
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - 80), to: bars.length + 2 });
  return chart;
}

// ---------- 个股详情（第二步） ----------
function tvSymbol(secid, code) {
  const m = secid.split('.')[0];
  if (m === '1') return 'SSE:' + code;
  if (m === '0') return 'SZSE:' + code;
  if (m === '116') return 'HKEX:' + code.replace(/^0+/, '');
  if (['105', '106', '107'].includes(m)) return code;
  if (m === '100') return code;
  return code;
}
async function stockDetail(body, stock) {
  body.innerHTML = '<div class="empty">加载行情…</div>';
  const [{ rows }, k] = await Promise.all([
    api('/api/quote?secids=' + stock.secid).catch(() => ({ rows: [] })),
    api(`/api/kline?secid=${stock.secid}&klt=101&limit=600`).catch(() => ({ bars: [] })),
  ]);
  const r = rows[0] || {};
  const name = r.name || stock.name || k.name || stock.code;
  const inWatch = watch.some(w => w.secid === stock.secid);
  const isHK = stock.secid.startsWith('116.');
  let mode = isHK ? 'local' : settings.chart;
  body.innerHTML = `
    <div class="card">
      <div class="spread"><div><span class="name" style="font-size:22px">${esc(name)}</span> <span class="code">${esc(stock.code)}${r.industry ? ' · ' + esc(r.industry) : ''}</span></div>
      <span><button class="chip blue" id="analyzeThis">分析这只</button>
      <button class="chip" id="toChan">缠论</button>
      <button class="chip" id="refreshQuote">刷新</button>
      <button class="chip ${inWatch ? 'active' : ''}" id="toggleWatch">${inWatch ? '★ 已自选' : '☆ 加自选'}</button></span></div>
      <div class="row" style="align-items:baseline;gap:16px;margin-top:8px">
        <span class="big-price ${cls(r.pct)}">${fmt(r.price)}</span>
        <span class="${cls(r.pct)}" style="font-weight:700">${r.change == null ? '' : (r.change > 0 ? '+' : '') + fmt(r.change)}<br>${pctTxt(r.pct)}</span>
      </div>
      <p class="meta">实时 · ${new Date().toLocaleString('zh-CN', { hour12: false })} 更新（可能有延迟）· 来源东方财富</p>
      <div class="quote-grid">
        ${[['高', fmt(r.high)], ['低', fmt(r.low)], ['开', fmt(r.open)], ['昨收', fmt(r.prevClose)],
           ['市值', fmtYi(r.mktCap)], ['流通市值', fmtYi(r.floatCap)], ['市盈TTM', r.pe == null ? '—' : r.pe < 0 ? '亏损' : fmt(r.pe, 1)], ['量比', fmt(r.volRatio)],
           ['换手率', r.turnover == null ? '—' : fmt(r.turnover) + '%'], ['成交额', fmtYi(r.amount)], ['振幅', r.amplitude == null ? '—' : fmt(r.amplitude) + '%'], ['市净率', fmt(r.pb)]]
          .map(([l, v]) => `<div class="quote-cell"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('')}
      </div>
    </div>
    <div class="chips" id="modeChips">
      <button class="chip blue ${mode === 'local' ? 'active' : ''}" data-mode="local">本站K线</button>
      <button class="chip blue ${mode === 'tv' ? 'active' : ''}" data-mode="tv">TradingView</button>
      <span class="meta" style="align-self:center">${isHK ? '港股默认本站K线' : '不用节点请用本站K线'}</span>
    </div>
    <div id="chartArea"></div>
    <div class="card" id="chipCard"><h3>筹码分布（估算）</h3><div id="chipBody" class="meta">计算中…</div></div>`;
  body.querySelector('#refreshQuote').onclick = () => stockDetail(body, stock);
  body.querySelector('#analyzeThis').onclick = () => openDetail(name, (d) => analysisDetail(d, { secid: stock.secid, code: stock.code, name }));
  body.querySelector('#toChan').onclick = () => { chanPreset = { secid: stock.secid, code: stock.code, name }; go('chan'); };
  body.querySelector('#toggleWatch').onclick = (e) => {
    if (watch.some(w => w.secid === stock.secid)) watch = watch.filter(w => w.secid !== stock.secid);
    else watch.push({ secid: stock.secid, code: stock.code, name, group: '观察' });
    saveAll(); stockDetail(body, stock);
  };
  const area = body.querySelector('#chartArea');
  let tvTimer = null;
  function renderMode() {
    clearTimeout(tvTimer);
    body.querySelectorAll('#modeChips [data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    if (mode === 'tv') {
      area.innerHTML = `<div class="card" style="padding:10px 14px"><strong>TradingView 需境外网络</strong>
        <span class="meta">不用节点时多半打不开（白屏/转圈）。本站K线走国内数据，不用节点可直接看。</span>
        <button class="btn small" id="tvToLocalNow">一键切本站K线</button></div>
        <div id="tvWarn"></div><div class="chart-box"><div id="tvBox" style="height:480px"></div></div>
        <p class="meta">TradingView 图表（中文界面）。</p>`;
      area.querySelector('#tvToLocalNow').onclick = () => { mode = 'local'; settings.chart = 'local'; saveAll(); renderMode(); };
      const sym = tvSymbol(stock.secid, stock.code);
      const iframe = document.createElement('iframe');
      iframe.style.cssText = 'width:100%;height:100%;border:0';
      let tvLoaded = false;
      iframe.onload = () => { tvLoaded = true; clearTimeout(tvTimer); };
      iframe.src = `https://www.tradingview.com/widgetembed/?symbol=${encodeURIComponent(sym)}&interval=D&locale=zh_CN&theme=${matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'}&style=1&timezone=Asia%2FShanghai&studies=STD%3BSMA%2CSTD%3BBollinger_Bands%2CSTD%3BVolume`;
      area.querySelector('#tvBox').appendChild(iframe);
      tvTimer = setTimeout(() => {
        if (tvLoaded || mode !== 'tv') return;
        const warn = area.querySelector('#tvWarn');
        if (!warn) return;
        warn.innerHTML = `<div class="card"><strong>TradingView 12秒未加载</strong>
          <p class="meta">当前网络（不用节点）可能打不开 TradingView。本站K线数据与手势一样完整。</p>
          <button class="btn" id="tvToLocal">一键切本站K线</button></div>`;
        warn.querySelector('#tvToLocal').onclick = () => { mode = 'local'; settings.chart = 'local'; saveAll(); renderMode(); };
      }, 12000);
    } else {
      renderLocalChart(area, stock, k.bars);
    }
  }
  body.querySelectorAll('#modeChips [data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; settings.chart = mode; saveAll(); renderMode(); });
  renderMode();
  renderChip(body.querySelector('#chipBody'), k.bars, r.price);
}
function chipStats(bars, price) {
  const recent = bars.slice(-120);
  const hi = Math.max(...recent.map(b => b.high)), lo = Math.min(...recent.map(b => b.low));
  const width = Math.max((hi - lo) / 40, price / 1000, 0.01);
  const bins = new Map();
  for (const b of recent) {
    const mid = Math.round(((b.high + b.low) / 2) / width) * width;
    bins.set(mid, (bins.get(mid) || 0) + b.volume);
  }
  const sorted = [...bins.entries()].sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((sum, [, v]) => sum + v, 0);
  const profit = sorted.filter(([p]) => p <= price).reduce((sum, [, v]) => sum + v, 0) / total * 100;
  const avgCost = sorted.reduce((sum, [p, v]) => sum + p * v, 0) / total;
  const peak = sorted.reduce((best, cur) => cur[1] > best[1] ? cur : best, sorted[0]);
  const concentration = (ratio) => {
    const byVol = [...sorted].sort((a, b) => b[1] - a[1]);
    let acc = 0; const picked = [];
    for (const [p, v] of byVol) { picked.push(p); acc += v; if (acc >= total * ratio) break; }
    const top = Math.max(...picked), bottom = Math.min(...picked);
    return { top, bottom, pct: (top + bottom) ? (top - bottom) / (top + bottom) * 100 : 0 };
  };
  return { sorted, total, profit, avgCost, peakPrice: peak[0], c70: concentration(0.7), c90: concentration(0.9) };
}
function renderChip(el, bars, price) {
  if (!el || !bars?.length || price == null) { if (el) el.textContent = '暂无筹码数据'; return; }
  const { sorted, profit, avgCost, peakPrice, c70, c90 } = chipStats(bars, price);
  const maxV = Math.max(...sorted.map(([, v]) => v));
  el.innerHTML = `<p>平均成本 <strong>${fmt(avgCost)}</strong> · 获利盘 <strong>${fmt(profit, 1)}%</strong> · 筹码峰 <strong>${fmt(peakPrice)}</strong></p>
    <div class="kv"><span>70%筹码集中区</span><strong>${fmt(c70.bottom)} – ${fmt(c70.top)} · 集中度 ${fmt(c70.pct, 1)}%</strong></div>
    <div class="kv"><span>90%筹码集中区</span><strong>${fmt(c90.bottom)} – ${fmt(c90.top)} · 集中度 ${fmt(c90.pct, 1)}%</strong></div>
    <p class="meta">集中度 =（区间高−区间低）÷（区间高＋区间低），越小越集中。近120日量价估算，非真实持仓数据。</p>`
    + sorted.filter((_, i) => i % Math.ceil(sorted.length / 14) === 0).map(([p, v]) =>
      `<div class="row" style="gap:8px;margin:3px 0"><span style="width:64px;text-align:right">${fmt(p)}</span>
       <span class="bar grow"><i style="width:${Math.round(v / maxV * 100)}%;background:${p <= price ? 'var(--up)' : 'var(--down)'}"></i></span>
       ${Math.abs(p - peakPrice) < 1e-9 ? '<span class="code">筹码峰</span>' : ''}</div>`).join('');
}
function renderLocalChart(area, stock, initialBars) {
  let klt = '101', bars = initialBars || [], sub = 'MACD';
  const maOn = new Set([5, 10, 20, 60]);
  area.innerHTML = `
    <div class="chips" id="periodChips">${[['1', '分时'], ['5', '5分'], ['30', '30分'], ['101', '日K'], ['102', '周K'], ['103', '月K']].map(([v, l]) =>
      `<button class="chip ${v === klt ? 'active' : ''}" data-klt="${v}">${l}</button>`).join('')}
      <button class="chip" id="landscapeBtn">横屏看K线</button></div>
    <div class="chips" id="maChips">${[5, 10, 20, 30, 60, 120, 250].map(n =>
      `<button class="chip ${maOn.has(n) ? 'active' : ''}" data-ma="${n}">MA${n}</button>`).join('')}
      ${['MACD', 'RSI', 'KDJ', '无'].map(s => `<button class="chip ${s === sub ? 'active' : ''}" data-sub="${s}">${s === '无' ? '无副图' : s}</button>`).join('')}</div>
    <div class="chart-box"><div class="readout" id="readout"></div><div class="chart-el" id="chartEl"></div><div id="subBox"></div></div>
    <p class="meta" id="periodNote">本站K线 · 东方财富数据 · 单指快滑看历史 · 长按锁定十字光标 · 双指缩放</p>`;
  let handle = null, subChart = null;
  function draw() {
    handle?.destroy(); subChart?.remove();
    const el = area.querySelector('#chartEl');
    el.innerHTML = '';
    if (!bars.length) {
      el.innerHTML = `<div class="empty">本站K线数据暂时取不到（已自动重试国内数据源）。<br><br>
        <button class="btn" id="klineRetry">重新加载K线</button></div>`;
      el.querySelector('#klineRetry').onclick = async (e) => {
        e.target.disabled = true; e.target.textContent = '加载中…';
        try { bars = (await api(`/api/kline?secid=${stock.secid}&klt=${klt}&limit=${klt === '1' ? 480 : 600}`)).bars; }
        catch (err) { toast('K线加载失败：' + err.message); bars = []; }
        draw();
      };
      return;
    }
    handle = mountChart(el, bars, { ma: [...maOn], readout: area.querySelector('#readout'), intraday: ['1', '5', '30'].includes(klt) });
    const note = area.querySelector('#periodNote');
    if (note) note.textContent = klt === '1' ? '分时为1分钟K线（东方财富数据）· 单指快滑 · 长按锁定十字光标' : '本站K线 · 东方财富数据 · 单指快滑看历史 · 长按锁定十字光标 · 双指缩放';
    const subBox = area.querySelector('#subBox');
    subBox.innerHTML = sub === '无' ? '' : `<div class="readout">${sub}</div><div class="sub-chart" id="subEl"></div>`;
    if (sub !== '无' && klt === '101') subChart = mountSubChart(subBox.querySelector('#subEl'), bars, sub);
    else if (sub !== '无') subBox.innerHTML = `<div class="readout">${sub} 副图仅日K显示</div>`;
  }
  area.querySelectorAll('[data-klt]').forEach(b => b.onclick = async () => {
    klt = b.dataset.klt;
    area.querySelectorAll('[data-klt]').forEach(x => x.classList.toggle('active', x === b));
    try { bars = (await api(`/api/kline?secid=${stock.secid}&klt=${klt}&limit=${klt === '1' ? 480 : 600}`)).bars; } catch (e) { toast(e.message); bars = []; }
    draw();
  });
  area.querySelectorAll('[data-ma]').forEach(b => b.onclick = () => {
    const n = +b.dataset.ma;
    maOn.has(n) ? maOn.delete(n) : maOn.add(n);
    b.classList.toggle('active'); handle?.setMa(n, maOn.has(n));
  });
  area.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => {
    sub = b.dataset.sub;
    area.querySelectorAll('[data-sub]').forEach(x => x.classList.toggle('active', x === b));
    draw();
  });
  area.querySelector('#landscapeBtn').onclick = () => {
    const wrap = document.createElement('div');
    const portrait = innerHeight > innerWidth;
    wrap.className = 'landscape' + (portrait ? ' rotated' : '');
    let lsKlt = klt, lsBars = bars, lsHandle = null;
    wrap.innerHTML = `<div class="ls-bar" id="lsBar">
        ${[['1', '分时'], ['5', '5分'], ['30', '30分'], ['101', '日K'], ['102', '周K'], ['103', '月K']].map(([v, l]) =>
          `<button class="chip small ${v === lsKlt ? 'active' : ''}" data-lsklt="${v}">${l}</button>`).join('')}
        <span class="meta">MA</span>
        ${[5, 10, 20, 30, 60, 120, 250].map(n =>
          `<button class="chip small ${maOn.has(n) ? 'active' : ''}" data-lsma="${n}">${n}</button>`).join('')}
        <button class="chip small" id="lsExit" style="margin-left:auto">退出横屏</button></div>
      <div class="readout" id="lsReadout"></div><div class="chart-el" id="lsChart" style="flex:1"></div>`;
    document.body.appendChild(wrap);
    const drawLs = () => {
      lsHandle?.destroy();
      const el = wrap.querySelector('#lsChart');
      el.innerHTML = '';
      if (!lsBars.length) { el.innerHTML = '<div class="empty">暂无K线数据</div>'; return; }
      lsHandle = mountChart(el, lsBars, { ma: [...maOn], readout: wrap.querySelector('#lsReadout'), intraday: ['1', '5', '30'].includes(lsKlt) });
    };
    wrap.querySelectorAll('[data-lsklt]').forEach(b => b.onclick = async () => {
      lsKlt = b.dataset.lsklt;
      wrap.querySelectorAll('[data-lsklt]').forEach(x => x.classList.toggle('active', x === b));
      try { lsBars = (await api(`/api/kline?secid=${stock.secid}&klt=${lsKlt}&limit=${lsKlt === '1' ? 480 : 600}`)).bars; }
      catch (e) { toast(e.message); lsBars = []; }
      drawLs();
    });
    wrap.querySelectorAll('[data-lsma]').forEach(b => b.onclick = () => {
      const n = +b.dataset.lsma;
      maOn.has(n) ? maOn.delete(n) : maOn.add(n);
      b.classList.toggle('active'); lsHandle?.setMa(n, maOn.has(n));
    });
    wrap.querySelector('#lsExit').onclick = () => {
      lsHandle?.destroy(); wrap.remove();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      draw(); // 同步横屏里改的 MA 开关
    };
    drawLs();
    if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  };
  draw();
}

// ---------- 决策看板 ----------
function analyzeBars(bars, quote = {}) {
  if (!bars?.length) return null;
  const closes = bars.map(b => b.close), last = bars[bars.length - 1];
  const ma5 = MA(bars, 5).at(-1), ma20 = MA(bars, 20).at(-1), ma60 = MA(bars, 60).at(-1);
  const rsi = RSI(bars).at(-1), macd = MACD(bars);
  const volAvg5 = bars.slice(-6, -1).reduce((s, b) => s + b.volume, 0) / 5;
  const volRatio = volAvg5 ? last.volume / volAvg5 : 1;
  let score = 50; const reasons = [], risks = [];
  if (last.close > ma20) { score += 10; reasons.push('股价在20日均线之上，中期趋势偏强'); } else { score -= 10; risks.push('股价在20日均线之下，中期趋势偏弱'); }
  if (ma5 > ma20) { score += 8; reasons.push('5日均线上穿20日均线，短线动能向上'); } else score -= 6;
  if (ma20 > ma60) score += 6; else score -= 6;
  if (rsi > 70) { score -= 8; risks.push(`RSI ${fmt(rsi, 0)} 偏高，短线过热`); }
  else if (rsi < 30) { score += 6; reasons.push(`RSI ${fmt(rsi, 0)} 偏低，存在反弹可能`); }
  if (macd.dif.at(-1) > macd.dea.at(-1)) { score += 6; reasons.push('MACD 在信号线之上'); } else score -= 6;
  if (volRatio > 1.8) { score += 5; reasons.push(`成交量为5日均量 ${fmt(volRatio, 1)} 倍，放量明显`); }
  if (quote.pct != null && quote.pct < -5) { score -= 6; risks.push('今日跌幅较大，注意抛压'); }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const atr = bars.slice(-14).reduce((s, b) => s + (b.high - b.low), 0) / 14;
  const support = Math.min(...bars.slice(-20).map(b => b.low));
  const resistance = Math.max(...bars.slice(-20).map(b => b.high));
  return { score, trend: score >= 65 ? '偏强' : score >= 45 ? '震荡' : '偏弱',
    conclusion: score >= 65 ? '趋势偏强，可关注回踩机会' : score >= 45 ? '多空均衡，观望为主' : '趋势偏弱，谨慎参与',
    buy: fmt(Math.max(support, last.close - atr)), stop: fmt(support * 0.98), target: fmt(resistance),
    reasons, risks: risks.length ? risks : ['未见明显技术风险信号，仍需防大盘系统性风险'],
    checklist: ['仓位是否在计划内', '止损价是否明确', '是否追高', '大盘与板块是否配合'],
    date: last.time, close: last.close };
}
// ---------- 六专家观点（规则化，基于真实指标） ----------
function expertViews(bars, quote = {}) {
  if (!bars?.length || bars.length < 25) return [];
  const last = bars.at(-1);
  const ma5 = MA(bars, 5).at(-1), ma20 = MA(bars, 20).at(-1), ma60 = MA(bars, 60).at(-1);
  const rsi = RSI(bars).at(-1), macd = MACD(bars);
  const volAvg5 = bars.slice(-6, -1).reduce((sum, b) => sum + b.volume, 0) / 5;
  const volX = volAvg5 ? last.volume / volAvg5 : 1;
  const hi20 = Math.max(...bars.slice(-20).map(b => b.high));
  const drawdown = hi20 ? (last.close / hi20 - 1) * 100 : 0;
  const chip = quote.price != null ? chipStats(bars, quote.price) : null;
  const stance = (score) => score >= 58 ? '偏多' : score <= 42 ? '偏空' : '中性';
  const mk = (name, score, text) => ({ name, score: Math.round(Math.max(5, Math.min(95, score))), stance: stance(score), text });
  return [
    mk('游资追踪', 50 + (volX - 1) * 18 + (quote.pct || 0) * 2,
      `量能为5日均量 ${fmt(volX, 1)} 倍，量比 ${fmt(quote.volRatio)}，成交额 ${fmtYi(quote.amount)}。${volX > 1.8 ? '放量明显，短线资金活跃，注意次日承接。' : volX < 0.7 ? '缩量，游资参与度低。' : '量能温和，无明显游资异动。'}`),
    mk('大单异动', 50 + (last.close >= last.open ? 1 : -1) * Math.min(20, (volX - 1) * 14),
      `${last.close >= last.open ? '放量收阳' : '收阴'}，今日量 ${fmtYi(last.volume)} 对比5日均量 ${fmtYi(volAvg5)}。无逐笔大单数据，此为量价代理判断。`),
    mk('筹码分析', chip ? 42 + chip.profit * 0.35 : 50,
      chip ? `平均成本 ${fmt(chip.avgCost)}，获利盘 ${fmt(chip.profit, 0)}%，筹码峰 ${fmt(chip.peakPrice)}，70%集中度 ${fmt(chip.c70.pct, 1)}%（近120日估算）。${chip.profit > 80 ? '获利盘高，抛压风险上升。' : chip.profit < 25 ? '多数筹码套牢，上方压力大。' : '筹码分布相对均衡。'}` : '暂无现价，筹码估算不可用。'),
    mk('技术分析', 50 + (last.close > ma20 ? 12 : -12) + (ma5 > ma20 ? 8 : -8) + (macd.dif.at(-1) > macd.dea.at(-1) ? 8 : -8) + (rsi > 70 ? -10 : rsi < 30 ? 8 : 0),
      `MA5 ${fmt(ma5)} / MA20 ${fmt(ma20)} / MA60 ${fmt(ma60)}，RSI ${fmt(rsi, 0)}，MACD ${macd.dif.at(-1) > macd.dea.at(-1) ? '在信号线之上' : '在信号线之下'}。`),
    mk('舆情', 50 + (quote.pct || 0) * 3 + Math.min(12, Math.max(0, (quote.volRatio || 1) - 1) * 6),
      `无个股真实舆情源，以涨跌 ${pctTxt(quote.pct)} 与量比 ${fmt(quote.volRatio)} 作市场关注度代理，不代表新闻情绪。`),
    mk('风控', 58 + drawdown * 1.2 - (rsi > 75 ? 18 : 0) - (volX > 2.5 ? 10 : 0),
      `距20日高点 ${fmt(drawdown, 1)}%，RSI ${fmt(rsi, 0)}。${rsi > 75 ? '短线过热，追高风险大。' : drawdown < -15 ? '回撤较深，先确认止跌再谈抄底。' : '未见极端风险信号，仍须设止损。'}`),
  ];
}
function expertsHTML(experts) {
  if (!experts?.length) return '<p class="meta">数据不足，专家观点暂不可用。</p>';
  const bull = experts.filter(e => e.stance === '偏多').length;
  const bear = experts.filter(e => e.stance === '偏空').length;
  const majority = bull > bear ? '偏多' : bear > bull ? '偏空' : null;
  const minority = majority ? experts.filter(e => e.stance !== '中性' && e.stance !== majority) : [];
  return `${minority.length ? `<div class="minority"><strong>少数派警示（置顶）</strong>${minority.map(e =>
      `<p style="margin:6px 0 0">⚠ ${esc(e.name)}与多数专家意见相反（${e.stance}）：${esc(e.text)}</p>`).join('')}</div>` : ''}
    <p class="meta">六专家：${bull} 偏多 · ${bear} 偏空 · ${experts.length - bull - bear} 中性（规则化计算，基于真实指标）</p>
    ${experts.map(e => `<div class="expert"><div class="spread"><strong>${esc(e.name)}</strong>
      <span class="${e.stance === '偏多' ? 'up' : e.stance === '偏空' ? 'down' : 'flat'}"><strong>${e.stance}</strong> · ${e.score}分</span></div>
      <p style="margin:4px 0 0">${esc(e.text)}</p></div>`).join('')}
    <p class="meta">${RULE_NOTE}。数据来源：东方财富公开行情。</p>`;
}
// 问AI：有 Key 走用户自己的 OpenAI 兼容接口，无 Key 规则解读（如实标注）
async function askAI(question, context, ruleAnswer) {
  const llm = store.get('dd-llm', {});
  if (!llm.key || !llm.base) return { mode: '规则解读', text: ruleAnswer };
  const r = await fetch(llm.base.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + llm.key },
    body: JSON.stringify({ model: llm.model, messages: [
      { role: 'system', content: '你是股票分析助手，回答简洁，标注数据日期与风险，不构成投资建议。' },
      { role: 'user', content: context + '\n问题：' + question }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `AI 接口 HTTP ${r.status}`);
  return { mode: 'AI', text: j.choices?.[0]?.message?.content || 'AI 无响应' };
}
function bindAskBox(root, { context, ruleAnswerFor, onRecord } = {}) {
  const btn = root.querySelector('#askBtn'), input = root.querySelector('#askInput'), log = root.querySelector('#chatLog');
  if (!btn || !input || !log) return;
  const ask = async (question) => {
    if (!question) return;
    log.innerHTML += `<p><strong>你：</strong>${esc(question)}</p><p class="meta">思考中…</p>`;
    const pending = log.lastElementChild;
    try {
      const { mode, text } = await askAI(question, context, ruleAnswerFor(question));
      pending.outerHTML = `<p><strong>${mode}：</strong>${esc(text)}</p>`;
      onRecord?.(question, text, mode);
    } catch (e) {
      pending.textContent = 'AI 接口调用失败：' + e.message + '（可检查设置里的接口地址/Key，或先看规则解读）';
    }
    input.value = '';
  };
  btn.onclick = () => ask(input.value.trim());
  root.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => ask(b.dataset.ask));
}
const askBoxHTML = (llm) => `<div id="chatLog"><p class="meta">${llm.key ? '已配置 AI 接口，可以提问。' : '未配置 AI 接口：在「设置」填你自己的接口后可对话；现在提问为规则化解读，不假装 AI。'}</p></div>
  <div class="chips">${['现在能买吗？', '风险在哪？', '支撑和压力在哪？'].map(q => `<button class="chip" data-ask="${q}">${q}</button>`).join('')}</div>
  <div class="row"><input id="askInput" placeholder="输入你的问题"><button class="btn" id="askBtn">发送</button></div>`;

// ---------- Webhook 推送（浏览器直发，手动触发） ----------
async function sendPush(title, text) {
  const cfg = store.get('dd-push', {});
  if (!cfg.url) throw new Error('还没配置 Webhook 地址');
  const content = `${title}\n${text}`;
  const payload = cfg.type === 'wecom' ? { msgtype: 'text', text: { content } }
    : cfg.type === 'feishu' ? { msg_type: 'text', content: { text: content } }
    : { title, text, content, time: new Date().toISOString() };
  let r;
  try {
    r = await fetch(cfg.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  } catch (e) {
    throw new Error(`浏览器直发失败（${e.message}）。多半是跨域（CORS）限制或网络不通：企业微信/飞书机器人通常不允许网页跨域直发。独立站无服务器中转，无法绕过；可换支持跨域的通用 Webhook，或用 Muse 版推送。`);
  }
  const bodyText = await r.text().catch(() => '');
  let j = {}; try { j = JSON.parse(bodyText); } catch {}
  const code = j.errcode ?? j.code ?? j.StatusCode;
  if (!r.ok) throw new Error(`推送失败：HTTP ${r.status} ${bodyText.slice(0, 160)}`);
  if (code != null && code !== 0) throw new Error(`推送被对方拒绝：${j.errmsg || j.msg || bodyText.slice(0, 160)}（代码 ${code}）`);
  return bodyText.slice(0, 160);
}
function latestReportBatch() {
  const batches = store.get('dd-report-batches', []);
  if (batches.length) return batches[0];
  const old = store.get('dd-reports', []);
  return old.length ? { time: '历史报告', reports: old } : null;
}
function reportSummaryText(batch) {
  return batch.reports.map(r => `${r.name}(${r.code}) 评分${r.score} ${r.trend}：${r.conclusion}（数据 ${r.date}）`).join('\n')
    + '\n来源：东方财富公开行情，规则化分析，不构成投资建议。';
}
function reviewSummaryText(rv) {
  return `${rv.date} 大盘复盘\n${rv.indices.map(g => `${g.name} ${fmt(g.price)} ${pctTxt(g.pct)}`).join('；')}\n`
    + `上涨/下跌 ${rv.up ?? '暂无'}/${rv.down ?? '暂无'}，涨停/跌停/炸板 ${rv.ztCount ?? '—'}/${rv.dtCount ?? '—'}/${rv.zbCount ?? '—'}，两市成交额 ${fmtYi(rv.amount)}，情绪温度 ${rv.temperature ?? '暂无'}。\n`
    + `领涨：${rv.leaders.map(s => s.name + ' ' + pctTxt(s.pct)).join('、') || '暂无'}；领跌：${rv.laggards.map(s => s.name + ' ' + pctTxt(s.pct)).join('、') || '暂无'}。\n${rv.sentence}\n来源：东方财富公开行情，不构成投资建议。`;
}

async function pageDecision(app) {
  app.innerHTML = `<div class="page"><h2>决策看板</h2><p class="sub">每日收盘后可手动生成 · 报告保存在本浏览器（独立站无服务器定时生成/推送）</p>
    <div class="chips">${[['reports', '决策报告'], ['strategy', '策略问股'], ['review', '大盘复盘'], ['holdings', '持仓'], ['backtest', '回测'], ['push', '推送']].map(([k, l]) =>
      `<button class="chip ${k === decisionTab ? 'active' : ''}" data-dt="${k}">${l}</button>`).join('')}</div>
    <div id="decisionBody"><div class="empty">加载中…</div></div></div>`;
  app.querySelectorAll('[data-dt]').forEach(b => b.onclick = () => { decisionTab = b.dataset.dt; pageDecision(app); });
  const body = app.querySelector('#decisionBody');

  if (decisionTab === 'strategy') {
    await pageStrategy(body, true);
  } else if (decisionTab === 'reports') {
    // 历史按生成批次保留最近7批；旧版单批数据自动迁移
    let batches = store.get('dd-report-batches', []);
    if (!batches.length) {
      const old = store.get('dd-reports', []);
      if (old.length) { batches = [{ id: 'legacy', time: '历史报告（旧版）', reports: old }]; store.set('dd-report-batches', batches); }
    }
    let batchIdx = 0;
    body.innerHTML = `<p><button class="btn" id="genReports">生成自选决策报告</button></p>
      <div class="chips" id="batchChips"></div><div id="reportList"></div>`;
    const renderBatch = () => {
      const chips = body.querySelector('#batchChips');
      chips.innerHTML = batches.map((b, i) =>
        `<button class="chip ${i === batchIdx ? 'active' : ''}" data-batch="${i}">${esc(b.time)}（${b.reports.length}只）</button>`).join('');
      chips.querySelectorAll('[data-batch]').forEach(c => c.onclick = () => { batchIdx = +c.dataset.batch; renderBatch(); });
      const reports = batches[batchIdx]?.reports || [];
      body.querySelector('#reportList').innerHTML = reports.length ? reports.map((r, i) => `
        <button class="list-row card" style="width:100%" data-report="${i}">
          <span class="grow"><span class="name">${esc(r.name)}</span> <span class="code">${esc(r.code)} · ${esc(r.date)}</span><br>
          <span class="meta">${esc(r.conclusion)}</span></span>
          <span style="text-align:right"><span class="price">${r.score}</span><br><span class="pct flat">${esc(r.trend)}</span></span></button>`).join('')
        : '<div class="card empty">还没有报告，点上方按钮为自选股生成。</div>';
      body.querySelectorAll('[data-report]').forEach(b => b.onclick = () => {
        const r = reports[+b.dataset.report];
        openDetail('决策看板', async (d) => {
          const llm = store.get('dd-llm', {});
          d.innerHTML = `<h2>${esc(r.name)} 决策报告</h2><p class="sub">${esc(r.date)} · 数据来源：东方财富公开行情 · ${RULE_NOTE}</p>
          <div class="card"><div class="spread"><span class="score-big">${r.score}</span><span><strong>${esc(r.trend)}</strong><br>${esc(r.conclusion)}</span></div>
            <div class="kv"><span>参考买入区</span><strong>${r.buy} 附近</strong></div>
            <div class="kv"><span>止损参考</span><strong>${r.stop}</strong></div>
            <div class="kv"><span>目标参考（20日高点）</span><strong>${r.target}</strong></div></div>
          <div class="card"><h3>依据</h3>${r.reasons.map(x => `<p>· ${esc(x)}</p>`).join('')}
            <h3>风险警报</h3>${r.risks.map(x => `<p>· ${esc(x)}</p>`).join('')}
            <h3>操作检查清单</h3>${r.checklist.map(x => `<p>☐ ${esc(x)}</p>`).join('')}</div>
          <div class="card"><h3>六专家观点</h3><div id="expertsBox"><p class="meta">计算中…</p></div></div>
          <div class="card"><h3>21种策略评分</h3><div id="stratBox"><p class="meta">计算中…</p></div>
            <p class="meta">${RULE_NOTE}。数据日期 ${esc(r.date)}，来源：东方财富公开行情。</p></div>
          <div class="card"><h3>问AI</h3>${askBoxHTML(llm)}</div>
          <p class="row" style="flex-wrap:wrap"><button class="btn" id="toKline">看K线</button>
          <button class="btn ghost" id="toChan2">缠论分析</button>
          <button class="btn ghost" id="toStrategy">策略问股</button></p>`;
          d.querySelector('#toKline').onclick = () => openDetail('决策报告', (b2) => stockDetail(b2, r));
          d.querySelector('#toChan2').onclick = () => { chanPreset = { secid: r.secid, code: r.code, name: r.name }; go('chan'); };
          d.querySelector('#toStrategy').onclick = () => { decisionTab = 'strategy'; go('decision'); };
          let experts = r.experts || [];
          let stratBars = null, stratQuote = {};
          try {
            const [k, q] = await Promise.all([api(`/api/kline?secid=${r.secid}&klt=101&limit=300`), api('/api/quote?secids=' + r.secid)]);
            stratBars = k.bars; stratQuote = q.rows[0] || {};
            if (!experts.length) experts = expertViews(k.bars, stratQuote);
          } catch { /* 取不到则如实显示暂无，不编造 */ }
          const box = d.querySelector('#expertsBox');
          if (box) box.innerHTML = expertsHTML(experts);
          const sbox = d.querySelector('#stratBox');
          if (sbox) sbox.innerHTML = stratBars?.length ? strategyScoresHTML(stratBars, stratQuote)
            : '<p class="meta">策略评分数据暂时取不到，请稍后重试。</p>';
          bindAskBox(d, {
            context: `${r.name}(${r.code}) 决策报告：评分${r.score} ${r.trend}，${r.conclusion}。参考买入${r.buy}，止损${r.stop}，目标${r.target}，数据日期${r.date}。依据：${r.reasons.join('；')}。风险：${r.risks.join('；')}。`,
            ruleAnswerFor: (question) => question.includes('风险') ? r.risks.join('；')
              : question.includes('支撑') ? `支撑/止损参考 ${r.stop}，压力/目标参考 ${r.target}（近20日高低点）。`
              : `综合评分 ${r.score}，${r.conclusion}。参考买入区 ${r.buy} 附近，止损 ${r.stop}，请结合仓位与大盘判断。`,
          });
        });
      });
    };
    renderBatch();
    body.querySelector('#genReports').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = '生成中…';
      const reports = [];
      for (const w of watch) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const [k, q] = await Promise.all([api(`/api/kline?secid=${w.secid}&klt=101&limit=250`), api('/api/quote?secids=' + w.secid)]);
            const a = analyzeBars(k.bars, q.rows[0]);
            if (a) reports.push({ ...w, ...a, experts: expertViews(k.bars, q.rows[0] || {}) });
            break;
          } catch { if (attempt === 1) toast(`${w.name} 报告生成失败，已跳过`); }
        }
      }
      const time = new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
      batches = [{ id: Date.now(), time, reports }, ...batches].slice(0, 7);
      store.set('dd-report-batches', batches);
      store.set('dd-reports', reports);
      batchIdx = 0; renderBatch();
      e.target.disabled = false; e.target.textContent = '重新生成';
      stamp('东方财富');
      toast(`已生成 ${reports.length} 份报告（保留最近7批）`);
    };

  } else if (decisionTab === 'review') {
    body.innerHTML = '<div class="empty">生成复盘中…</div>';
    const [idx, sen, lead, lag] = await Promise.all([
      api('/api/indices'), api('/api/sentiment'),
      api('/api/sectors?pz=5&sort=f3&po=1'), api('/api/sectors?pz=5&sort=f3&po=0'),
    ]);
    const rv = {
      date: sen.date, savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
      indices: idx.groups.filter(g => g.group === 'A股').map(g => ({ name: g.name, price: g.price, pct: g.pct })),
      up: sen.breadth?.up ?? null, down: sen.breadth?.down ?? null,
      amount: sen.breadth?.amount ?? null,
      ztCount: sen.ztCount, dtCount: sen.dtCount, zbCount: sen.zbCount,
      maxBoard: sen.maxBoard, boardLeader: sen.boardLeader, temperature: sen.temperature,
      leaders: lead.rows.map(s => ({ name: s.name, pct: s.pct })),
      laggards: lag.rows.map(s => ({ name: s.name, pct: s.pct })),
      sentence: sen.temperature == null ? '盘前数据未齐，收盘后复盘更完整。'
        : sen.temperature >= 60 ? '情绪偏热，注意高位分歧。'
        : sen.temperature >= 40 ? '情绪中性，结构性机会为主。' : '情绪偏冷，控制仓位等待修复。',
    };
    let reviews = store.get('dd-reviews', []).filter(x => x.date !== rv.date);
    reviews = [rv, ...reviews].slice(0, 30);
    store.set('dd-reviews', reviews);
    let viewIdx = 0;
    const renderReview = () => {
      const r = reviews[viewIdx];
      body.innerHTML = `<div class="chips">${reviews.map((x, i) =>
          `<button class="chip ${i === viewIdx ? 'active' : ''}" data-rv="${i}">${esc(x.date)}${i === 0 ? '（最新）' : ''}</button>`).join('')}</div>
      <div class="card"><h3>${esc(r.date)} 大盘复盘</h3>
        ${r.indices.map(g => `<div class="kv"><span>${esc(g.name)}</span><strong class="${cls(g.pct)}">${fmt(g.price)} ${pctTxt(g.pct)}</strong></div>`).join('')}
        <div class="kv"><span>上涨 / 下跌家数</span><strong>${r.up ?? '暂无'} / ${r.down ?? '暂无'}</strong></div>
        <div class="kv"><span>两市成交额</span><strong>${r.amount == null ? '暂无（盘前）' : fmtYi(r.amount)}</strong></div>
        <div class="kv"><span>涨停 / 跌停 / 炸板</span><strong>${r.ztCount ?? '—'} / ${r.dtCount ?? '—'} / ${r.zbCount ?? '—'}</strong></div>
        <div class="kv"><span>最高连板</span><strong>${r.maxBoard ?? '—'} 板 ${esc(r.boardLeader || '')}</strong></div>
        <div class="kv"><span>情绪温度</span><strong>${r.temperature ?? '暂无'}</strong></div>
        <p><strong>一句话：</strong>${esc(r.sentence)}</p>
        <p class="meta">来源：东方财富公开行情 · 数据日期 ${esc(r.date)} · 保存于 ${esc(r.savedAt || '')}（历史复盘存本浏览器，最多30天）</p></div>
      <div class="card"><h3>领涨板块</h3>${r.leaders.map(s => `<div class="kv"><span>${esc(s.name)}</span><strong class="${cls(s.pct)}">${pctTxt(s.pct)}</strong></div>`).join('') || '<p class="meta">暂无</p>'}</div>
      <div class="card"><h3>领跌板块</h3>${r.laggards.map(s => `<div class="kv"><span>${esc(s.name)}</span><strong class="${cls(s.pct)}">${pctTxt(s.pct)}</strong></div>`).join('') || '<p class="meta">暂无</p>'}</div>`;
      body.querySelectorAll('[data-rv]').forEach(b => b.onclick = () => { viewIdx = +b.dataset.rv; renderReview(); });
    };
    renderReview();
    stamp('东方财富');

  } else if (decisionTab === 'holdings') {
    body.innerHTML = `<div class="card"><h3>添加持仓</h3><div class="form-grid">
      <select id="hStock">${watch.map(w => `<option value="${esc(w.secid)}">${esc(w.name)} ${esc(w.code)}</option>`).join('')}</select>
      <input id="hCost" type="number" step="any" placeholder="成本价">
      <input id="hShares" type="number" step="any" placeholder="股数">
      <button class="btn" id="hAdd">添加</button></div>
      <p class="meta">持仓保存在本浏览器，不上传。</p></div><div id="hList"></div>`;
    const renderHoldings = async () => {
      if (!holdings.length) { body.querySelector('#hList').innerHTML = '<div class="card empty">暂无持仓记录。</div>'; return; }
      const { rows } = await api('/api/quote?secids=' + holdings.map(h => h.secid).join(','));
      const byCode = new Map(rows.map(r => [r.code, r]));
      body.querySelector('#hList').innerHTML = holdings.map((h, i) => {
        const r = byCode.get(h.code) || {};
        const pnl = r.price != null ? (r.price - h.cost) * h.shares : null;
        const pnlPct = r.price != null && h.cost ? (r.price / h.cost - 1) * 100 : null;
        return `<div class="card"><div class="spread"><span class="name">${esc(h.name)}</span>
          <button class="chip" data-hdel="${i}">删除</button></div>
          <div class="kv"><span>成本 / 现价</span><strong>${fmt(h.cost)} / ${fmt(r.price)}</strong></div>
          <div class="kv"><span>股数 / 市值</span><strong>${h.shares} / ${fmtYi(r.price != null ? r.price * h.shares : null)}</strong></div>
          <div class="kv"><span>盈亏</span><strong class="${cls(pnl)}">${pnl == null ? '—' : fmtYi(pnl)}（${pctTxt(pnlPct)}）</strong></div></div>`;
      }).join('');
      body.querySelectorAll('[data-hdel]').forEach(b => b.onclick = () => { holdings.splice(+b.dataset.hdel, 1); saveAll(); renderHoldings(); });
    };
    body.querySelector('#hAdd').onclick = () => {
      const secid = body.querySelector('#hStock').value;
      const w = watch.find(x => x.secid === secid);
      const cost = parseFloat(body.querySelector('#hCost').value), shares = parseFloat(body.querySelector('#hShares').value);
      if (!w || !cost || !shares) return toast('请填成本价和股数');
      holdings.push({ secid, code: w.code, name: w.name, cost, shares }); saveAll(); renderHoldings();
    };
    renderHoldings();

  } else if (decisionTab === 'backtest') {
    const STRATS = [
      ['ma', '均线金叉死叉（MA5/MA20）'], ['rsi', 'RSI超卖反弹'], ['macd', 'MACD金叉死叉'],
      ['boll', '布林带下轨反弹'], ['breakout', '突破新高（20日）'], ['maBull', '均线多头排列'],
      ['volPrice', '量价配合'], ['kdj', 'KDJ金叉死叉'],
    ];
    body.innerHTML = `<div class="card"><h3>策略回测（250日 · 8种策略）</h3><div class="form-grid">
      <select id="bStock">${watch.map(w => `<option value="${esc(w.secid)}">${esc(w.name)} ${esc(w.code)}</option>`).join('')}</select>
      <select id="bStrategy">${STRATS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
      <p><button class="btn" id="bRun">开始回测</button></p><div id="bResult"></div>
      <p class="meta">真实日K规则计算，未计手续费与滑点，历史表现不代表未来，不构成投资建议。</p></div>`;
    body.querySelector('#bRun').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const secid = body.querySelector('#bStock').value, strat = body.querySelector('#bStrategy').value;
        const { bars } = await api(`/api/kline?secid=${secid}&klt=101&limit=250`);
        const ma5 = MA(bars, 5), ma20 = MA(bars, 20), ma60 = MA(bars, 60);
        const rsi = RSI(bars), macd = MACD(bars), kdj = KDJ(bars);
        let cash = 1, pos = 0, trades = 0, wins = 0, closed = 0, entry = 0, peak = 1, maxDd = 0;
        const equity = [], holdCurve = [];
        const base = bars[20]?.close || bars[0].close;
        bars.forEach((b, i) => {
          let buy = false, sell = false;
          if (i > 20) {
            if (strat === 'ma') { buy = ma5[i - 1] <= ma20[i - 1] && ma5[i] > ma20[i]; sell = ma5[i - 1] >= ma20[i - 1] && ma5[i] < ma20[i]; }
            if (strat === 'rsi') { buy = rsi[i] < 30; sell = rsi[i] > 60; }
            if (strat === 'macd') { buy = macd.dif[i - 1] <= macd.dea[i - 1] && macd.dif[i] > macd.dea[i]; sell = macd.dif[i - 1] >= macd.dea[i - 1] && macd.dif[i] < macd.dea[i]; }
            if (strat === 'boll') {
              const win = bars.slice(i - 20, i).map(x => x.close);
              const mean = win.reduce((a, x) => a + x, 0) / 20;
              const sd = Math.sqrt(win.reduce((a, x) => a + (x - mean) ** 2, 0) / 20);
              buy = b.close < mean - 2 * sd; sell = b.close > mean;
            }
            if (strat === 'breakout') {
              const hi20 = Math.max(...bars.slice(i - 20, i).map(x => x.high));
              buy = b.close > hi20; sell = b.close < ma20[i];
            }
            if (strat === 'maBull') {
              const bullNow = ma5[i] > ma20[i] && ma20[i] > ma60[i];
              const bullPrev = ma5[i - 1] > ma20[i - 1] && ma20[i - 1] > ma60[i - 1];
              buy = bullNow && !bullPrev; sell = !bullNow && bullPrev;
            }
            if (strat === 'volPrice') {
              const avg5 = bars.slice(i - 5, i).reduce((sum, x) => sum + x.volume, 0) / 5;
              buy = b.volume > avg5 * 1.5 && b.close > b.open;
              sell = b.volume > avg5 * 1.5 && b.close < b.open;
            }
            if (strat === 'kdj') {
              buy = kdj.K[i - 1] <= kdj.D[i - 1] && kdj.K[i] > kdj.D[i];
              sell = kdj.K[i - 1] >= kdj.D[i - 1] && kdj.K[i] < kdj.D[i];
            }
          }
          if (buy && !pos) { pos = cash / b.close; entry = b.close; cash = 0; trades++; }
          if (sell && pos) { cash = pos * b.close; if (b.close > entry) wins++; closed++; pos = 0; }
          const eq = cash + pos * b.close;
          peak = Math.max(peak, eq); maxDd = Math.max(maxDd, 1 - eq / peak);
          equity.push(eq); holdCurve.push(b.close / base);
        });
        const finalEq = equity.at(-1), hold = holdCurve.at(-1);
        // 净值曲线 SVG：策略（蓝） vs 买入持有（灰）
        const W = 640, H = 200, PAD = 8;
        const all = [...equity, ...holdCurve];
        const min = Math.min(...all), max = Math.max(...all), span = (max - min) || 1;
        const pts = (arr) => arr.map((v, i) =>
          `${(PAD + i / (arr.length - 1) * (W - PAD * 2)).toFixed(1)},${(H - PAD - (v - min) / span * (H - PAD * 2)).toFixed(1)}`).join(' ');
        const y1 = H - PAD - (1 - min) / span * (H - PAD * 2);
        body.querySelector('#bResult').innerHTML = `<div class="grid3">
          <div class="stat"><div class="label">策略收益</div><div class="value ${cls(finalEq - 1)}">${pctTxt((finalEq - 1) * 100)}</div></div>
          <div class="stat"><div class="label">买入持有</div><div class="value ${cls(hold - 1)}">${pctTxt((hold - 1) * 100)}</div></div>
          <div class="stat"><div class="label">最大回撤</div><div class="value down">-${fmt(maxDd * 100, 1)}%</div></div></div>
          <svg class="equity" viewBox="0 0 ${W} ${H}" role="img" aria-label="净值曲线">
            <line x1="${PAD}" x2="${W - PAD}" y1="${y1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="var(--border)" stroke-dasharray="4 4"/>
            <polyline points="${pts(holdCurve)}" fill="none" stroke="#a1a1a6" stroke-width="1.6"/>
            <polyline points="${pts(equity)}" fill="none" stroke="var(--blue)" stroke-width="2.2"/></svg>
          <p class="meta"><span style="color:var(--blue)">━</span> 策略净值　<span style="color:#a1a1a6">━</span> 买入持有　虚线为初始净值1</p>
          <p class="meta">交易 ${trades} 次（已平仓 ${closed} 次）· 胜率 ${closed ? fmt(wins / closed * 100, 0) : '—'}% · 区间 ${bars[0].time} 至 ${bars.at(-1).time} · 东方财富日K</p>`;
      } catch (err) { toast('回测失败：' + err.message); }
      e.target.disabled = false;
    };

  } else if (decisionTab === 'push') {
    const cfg = store.get('dd-push', { type: 'wecom', url: '' });
    const batch = latestReportBatch();
    const reviews = store.get('dd-reviews', []);
    body.innerHTML = `<div class="card"><h3>Webhook 推送</h3>
      <p class="meta">独立站没有服务器定时推送：这里是<strong>手动推送</strong>，由你的浏览器直接发到 Webhook 地址。企业微信/飞书机器人通常不允许网页跨域直发，失败会如实显示原因，不会假装成功。地址只存本浏览器 localStorage，请勿把含密钥的地址分享给别人。</p>
      <div class="form-grid">
        <select id="pushType">
          <option value="wecom" ${cfg.type === 'wecom' ? 'selected' : ''}>企业微信机器人</option>
          <option value="feishu" ${cfg.type === 'feishu' ? 'selected' : ''}>飞书机器人</option>
          <option value="generic" ${cfg.type === 'generic' ? 'selected' : ''}>通用 Webhook（JSON）</option>
        </select>
        <input id="pushUrl" placeholder="Webhook 地址，如 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…" value="${esc(cfg.url || '')}" autocomplete="off">
      </div>
      <p class="row" style="flex-wrap:wrap">
        <button class="btn" id="pushSave">保存配置</button>
        <button class="btn ghost" id="pushTest">测试推送</button>
        <button class="btn ghost" id="pushReport" ${batch ? '' : 'disabled'}>推送最新决策报告</button>
        <button class="btn ghost" id="pushReview" ${reviews.length ? '' : 'disabled'}>推送最新大盘复盘</button>
      </p>
      ${batch ? `<p class="meta">最新报告批次：${esc(batch.time)}，${batch.reports.length} 只</p>` : '<p class="meta">还没有决策报告，先到「决策报告」生成。</p>'}
      ${reviews.length ? `<p class="meta">最新复盘：${esc(reviews[0].date)}</p>` : '<p class="meta">还没有复盘记录，先打开一次「大盘复盘」。</p>'}
      <div id="pushResult"></div></div>`;
    const result = body.querySelector('#pushResult');
    const saveCfg = () => {
      const next = { type: body.querySelector('#pushType').value, url: body.querySelector('#pushUrl').value.trim() };
      store.set('dd-push', next);
      return next;
    };
    const doPush = async (title, text) => {
      saveCfg();
      result.innerHTML = '<p class="meta">推送中…</p>';
      try {
        await sendPush(title, text);
        result.innerHTML = `<p>✓ 推送成功（对方已确认接收）· ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}</p>`;
      } catch (e) {
        result.innerHTML = `<p class="down">✗ ${esc(e.message)}</p>`;
      }
    };
    body.querySelector('#pushSave').onclick = () => { saveCfg(); toast('推送配置已保存到本浏览器'); };
    body.querySelector('#pushTest').onclick = () => doPush('典典财经测试推送', '这是一条测试消息，收到说明 Webhook 配置可用。');
    const pr = body.querySelector('#pushReport');
    if (pr && batch) pr.onclick = () => doPush(`典典财经决策报告（${batch.time}）`, reportSummaryText(batch));
    const pv = body.querySelector('#pushReview');
    if (pv && reviews.length) pv.onclick = () => doPush('典典财经大盘复盘', reviewSummaryText(reviews[0]));
  }
}

// ---------- 要闻 ----------
let newsCat = '全部', newsQuery = '', newsShown = 15, newsCache = null;
async function pageNews(app, refresh = false) {
  if (!newsCache || refresh) {
    const { rows } = await api('/api/news' + (refresh ? '?refresh=1' : ''));
    newsCache = rows;
  }
  const rows = newsCache;
  stamp('东方财富快讯');
  const cats = ['全部', ...new Set(rows.map(r => r.cat))];
  app.innerHTML = `<div class="page"><div class="spread"><h2>要闻</h2>
    <button class="btn small" id="newsRefresh">刷新</button></div>
    <p class="sub">东方财富快讯 · 共 ${rows.length} 条 · 蓝色标题点开看详情</p>
    <div class="search-wrap"><input id="newsSearch" placeholder="搜要闻关键词，如 美联储 / 黄金 / 半导体" value="${esc(newsQuery)}"></div>
    <div class="chips">${cats.map(c => `<button class="chip ${c === newsCat ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="card" id="newsList"></div>
    <p style="text-align:center"><button class="btn ghost" id="newsMore">加载更多</button></p></div>`;
  const filtered = () => rows.filter(r =>
    (newsCat === '全部' || r.cat === newsCat) &&
    (!newsQuery || (r.title + r.summary + r.cat).includes(newsQuery)));
  const render = () => {
    const list = filtered();
    const shown = list.slice(0, newsShown);
    app.querySelector('#newsList').innerHTML = shown.map((n, i) => `<button class="list-row" data-news="${i}" style="display:block">
      <span class="badge">${esc(n.cat)}</span><span class="news-title">${esc(n.title)}</span>
      <p class="news-sum">${esc(n.summary.slice(0, 140))}${n.summary.length > 140 ? '…' : ''}</p>
      <span class="meta">${esc(n.source)} · ${esc(n.time)}</span></button>`).join('')
      || '<div class="empty">没有匹配的要闻，换个关键词或分类试试</div>';
    const more = app.querySelector('#newsMore');
    more.style.display = list.length > newsShown ? '' : 'none';
    more.textContent = `加载更多（已显示 ${shown.length} / ${list.length}）`;
    app.querySelectorAll('[data-news]').forEach(b => b.onclick = () => {
      const n = shown[+b.dataset.news];
      openDetail('要闻', (d) => {
        d.innerHTML = `<span class="badge">${esc(n.cat)}</span><h2 class="news-title" style="font-size:24px">${esc(n.title)}</h2>
          <p class="meta">${esc(n.source)} · ${esc(n.time)}</p><div class="card"><p>${esc(n.summary)}</p></div>
          ${n.url ? `<p><a class="btn" href="${esc(n.url)}" target="_blank" rel="noopener">打开原文</a></p>` : ''}`;
      });
    });
  };
  render();
  app.querySelector('#newsRefresh').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = '刷新中…';
    try { await pageNews(app, true); toast('要闻已刷新'); }
    catch (err) { toast('刷新失败：' + err.message); e.target.disabled = false; e.target.textContent = '刷新'; }
  };
  app.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
    newsCat = b.dataset.cat; newsShown = 15;
    app.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('active', x === b));
    render();
  });
  app.querySelector('#newsSearch').oninput = (e) => { newsQuery = e.target.value.trim(); newsShown = 15; render(); };
  app.querySelector('#newsMore').onclick = () => { newsShown += 15; render(); };
}

// ---------- 大盘 ----------
async function pageMarket(app) {
  const { groups } = await api('/api/indices');
  stamp('东方财富');
  const byGroup = {};
  groups.forEach(g => (byGroup[g.group] ||= []).push(g));
  app.innerHTML = `<div class="page"><h2>大盘</h2><p class="sub">点指数看K线 · 含日经225、韩国KOSPI等亚洲指数</p>
    ${Object.entries(byGroup).map(([group, rows]) => `<div class="card"><h3>${esc(group)}</h3>
      ${rows.map(g => stockRow({ ...g, code: g.secid.split('.')[1] })).join('')}</div>`).join('')}</div>`;
  bindStockRows(app, '大盘');
}

// ---------- 板块资金 ----------
let sectorType = 'industry', sectorSort = 'f3', sectorPage = 1, sectorQuery = '', sectorRows = [], sectorTotal = 0, sectorTop = [], sectorError = '';
async function pageSectors(app) {
  sectorPage = 1; sectorRows = []; sectorTop = []; sectorError = '';
  app.innerHTML = `<div class="page"><h2>板块资金</h2>
    <p class="sub" id="sectorSub">加载中…</p>
    <div class="search-wrap"><input id="sectorSearch" placeholder="搜板块，如 半导体 / 银行 / 新能源" value="${esc(sectorQuery)}"></div>
    <div class="chips">
      <button class="chip ${sectorType === 'industry' ? 'active' : ''}" data-type="industry">行业板块</button>
      <button class="chip ${sectorType === 'concept' ? 'active' : ''}" data-type="concept">概念板块</button>
      <button class="chip ${sectorSort === 'f3' ? 'active' : ''}" data-sort="f3">按涨跌幅</button>
      <button class="chip ${sectorSort === 'f62' ? 'active' : ''}" data-sort="f62">按主力净流入</button>
      <button class="chip ${sectorSort === 'f6' ? 'active' : ''}" data-sort="f6">按成交额</button></div>
    <div class="card" id="sectorTop"><h3>主力资金净流入前 8 名（亿元）</h3><div class="empty">加载中…</div></div>
    <div class="card" id="sectorList"><div class="empty">加载板块…</div></div>
    <p style="text-align:center"><button class="btn ghost" id="moreSectors">加载更多</button></p></div>`;
  const render = () => {
    const topBox = app.querySelector('#sectorTop');
    topBox.innerHTML = '<h3>主力资金净流入前 8 名（亿元）</h3>' + (sectorTop.length
      ? sectorTop.map(s => `<button class="list-row" data-sector='${esc(JSON.stringify(s))}'><span class="grow"><span class="name">${esc(s.name)}</span> <span class="code">${esc(s.code)}</span></span><span class="price ${cls(s.mainInflow)}">${fmtYi(s.mainInflow)}</span></button>`).join('')
      : `<div class="empty">${sectorError ? '资金排行暂时取不到，请稍后重试' : '加载中…'}</div>`);
    const box = app.querySelector('#sectorList');
    box.innerHTML = sectorRows.length ? sectorRows.map(s => `<button class="list-row" data-sector='${esc(JSON.stringify(s))}'>
      <span class="grow"><span class="name">${esc(s.name)}</span> <span class="code">${esc(s.code)}</span><br>
      <span class="meta">主力净流入 ${fmtYi(s.mainInflow)} · 成交额 ${fmtYi(s.amount)}${s.leader ? ' · 领涨 ' + esc(s.leader) : ''}</span></span>
      <span class="price ${cls(s.pct)}">${pctTxt(s.pct)}</span></button>`).join('')
      : `<div class="empty">${sectorQuery ? '没搜到这个板块，换个词试试' : '板块数据暂时取不到，请稍后重试'}<br><br><button class="btn" id="sectorRetry">重新加载</button></div>`;
    const more = app.querySelector('#moreSectors');
    more.style.display = sectorRows.length < sectorTotal ? '' : 'none';
    more.textContent = `加载更多（已显示 ${sectorRows.length} / ${sectorTotal}）`;
    app.querySelector('#sectorSub').textContent = sectorTotal > 0
      ? `共 ${sectorTotal} 个${sectorType === 'industry' ? '行业' : '概念'}板块（含细分行业）${sectorQuery ? ` · 搜索「${sectorQuery}」` : ''} · 点板块看成分股`
      : (sectorQuery ? `搜索「${sectorQuery}」无结果` : '板块数据加载失败，可点重新加载');
    const retry = app.querySelector('#sectorRetry');
    if (retry) retry.onclick = () => pageSectors(app);
    app.querySelectorAll('[data-sector]').forEach(b => b.onclick = () => {
      const s = JSON.parse(b.dataset.sector);
      openDetail('板块资金', async (d) => {
        d.innerHTML = `<h2>${esc(s.name)}</h2><p class="sub">${esc(s.code)} · 涨跌 ${pctTxt(s.pct)} · 主力净流入 ${fmtYi(s.mainInflow)}</p><div class="card" id="sectorStocks"><div class="empty">加载成分股…</div></div>`;
        const { rows } = await api('/api/sector-stocks?code=' + s.code);
        const sbox = d.querySelector('#sectorStocks');
        sbox.innerHTML = rows.length ? rows.map(r => stockRow(r, `<br><span class="code">成交额 ${fmtYi(r.amount)}</span>`)).join('') : '<div class="empty">暂无成分股数据</div>';
        bindStockRows(sbox, s.name);
      });
    });
  };
  const load = async (append) => {
    const [data, top] = await Promise.all([
      api(`/api/sectors?type=${sectorType}&pn=${sectorPage}&pz=60&sort=${sectorSort}` +
        (sectorQuery ? '&q=' + encodeURIComponent(sectorQuery) : '')),
      append || sectorQuery ? Promise.resolve(null)
        : api(`/api/sectors?type=${sectorType}&pn=1&pz=8&sort=f62&po=1`).catch(() => null),
    ]);
    stamp('东方财富');
    sectorError = '';
    sectorTotal = data.total;
    sectorRows = append ? [...sectorRows, ...data.rows] : data.rows;
    if (top?.rows?.length) sectorTop = top.rows;
    else if (!append && !sectorQuery && sectorSort === 'f62') sectorTop = sectorRows.slice(0, 8);
    render();
  };
  try { await load(false); } catch (err) { sectorError = err.message; sectorRows = []; sectorTotal = 0; sectorTop = []; render(); }
  app.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { sectorType = b.dataset.type; pageSectors(app); });
  app.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { sectorSort = b.dataset.sort; pageSectors(app); });
  let timer;
  app.querySelector('#sectorSearch').oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      sectorQuery = e.target.value.trim(); sectorPage = 1;
      try { await load(false); } catch (err) { toast(err.message); }
    }, 350);
  };
  app.querySelector('#moreSectors').onclick = async (e) => {
    e.target.disabled = true;
    sectorPage++;
    try { await load(true); } catch (err) { toast(err.message); sectorPage--; }
    e.target.disabled = false;
  };
}

// ---------- 量能异动次日跟踪（独立站本地批次） ----------
// 独立站无服务端定时快照：每次打开量能页把当日扫描批次存 localStorage 从现在积累，
// 不回溯编造历史批次。跟踪指标用真实日K（东方财富）计算，未到期显示待跟踪。
let volTab = 'scan', trackDate = '', trackQuery = '', trackSort = 'd1';
function saveVolBatch(rows) {
  const date = rows.find(r => r.date)?.date;
  if (!date || !rows.length) return;
  const batches = store.get('dd-vol-batches', {});
  batches[date] = {
    date, savedAt: Date.now(),
    rows: rows.map(r => ({ secid: r.secid, code: r.code, name: r.name, industry: r.industry || null,
      price: r.price, pct: r.pct, volRatio: r.volRatio, volVsPrev: r.volVsPrev, volVs5d: r.volVs5d,
      todayVol: r.todayVol, avg5Vol: r.avg5Vol })),
  };
  const keys = Object.keys(batches).sort();
  keys.slice(0, Math.max(0, keys.length - 60)).forEach(k => delete batches[k]); // 只留最近60个批次
  store.set('dd-vol-batches', batches);
}
async function trackBatch(batch) {
  const out = await Promise.all(batch.rows.map(async (r) => {
    try {
      const { bars } = await api(`/api/kline?secid=${r.secid}&klt=101&limit=40`);
      const i = bars.findIndex(b => b.time === batch.date);
      if (i < 0) return { ...r, pending: true };
      const base = bars[i].close;
      const after = bars.slice(i + 1, i + 6);
      const at = (n) => after.length >= n ? +(((after[n - 1].close / base) - 1) * 100).toFixed(2) : null;
      return { ...r, baseClose: base, days: after.length,
        d1: at(1), d3: at(3), d5: at(5),
        maxUp: after.length ? +(((Math.max(...after.map(b => b.high)) / base) - 1) * 100).toFixed(2) : null,
        maxDown: after.length ? +(((Math.min(...after.map(b => b.low)) / base) - 1) * 100).toFixed(2) : null,
        contVol: after.length && r.avg5Vol ? +(after[0].volume / r.avg5Vol).toFixed(2) : null,
        lastDate: after.length ? after[after.length - 1].time : null };
    } catch { return { ...r, pending: true, error: true }; }
  }));
  return out;
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : +(((s[s.length / 2 - 1] + s[s.length / 2]) / 2).toFixed(2)); };
async function renderTrack(body) {
  const batches = store.get('dd-vol-batches', {});
  const dates = Object.keys(batches).sort().reverse();
  if (!dates.length) {
    body.innerHTML = `<div class="card empty">还没有跟踪批次。独立站没有服务端定时快照，批次从你打开量能异动页起存进本机浏览器积累（不回溯编造历史）；先看一次「今日扫描」，明天这里就有次日表现。</div>`;
    return;
  }
  if (!dates.includes(trackDate)) trackDate = dates[0];
  body.innerHTML = `<p class="meta">口径：以扫描日收盘价为基准，跟踪其后 1/3/5 个交易日涨跌、5日内最高/最低、次日量较扫描前5日均量倍数。数据：东方财富日K。批次存本机浏览器，从首次打开起积累，样本少时胜率仅供参考。</p>
    <div class="chips">${dates.map(d => `<button class="chip ${d === trackDate ? 'active' : ''}" data-tdate="${d}">${d.slice(5)} 批次</button>`).join('')}</div>
    <div id="trackBody"><div class="empty">计算跟踪中…</div></div>`;
  body.querySelectorAll('[data-tdate]').forEach(b => b.onclick = () => { trackDate = b.dataset.tdate; renderTrack(body); });
  const rows = await trackBatch(batches[trackDate]);
  const matured = rows.filter(r => r.d1 != null);
  const d1s = matured.map(r => r.d1);
  const win = matured.length ? Math.round(matured.filter(r => r.d1 > 0).length / matured.length * 100) : null;
  const avg = d1s.length ? +(d1s.reduce((s, v) => s + v, 0) / d1s.length).toFixed(2) : null;
  const best = matured.length ? matured.reduce((a, b) => b.d1 > a.d1 ? b : a) : null;
  const worst = matured.length ? matured.reduce((a, b) => b.d1 < a.d1 ? b : a) : null;
  const groupWin = (keyFn) => {
    const g = {};
    matured.forEach(r => { const k = keyFn(r); if (!k) return; (g[k] ||= []).push(r); });
    return Object.entries(g).sort((a, b) => b[1].length - a[1].length)
      .map(([k, v]) => `${esc(k)} ${v.length}只·次日上涨 ${Math.round(v.filter(r => r.d1 > 0).length / v.length * 100)}%`).join('；');
  };
  const tier = (r) => r.volVs5d == null ? null : r.volVs5d >= 5 ? '放量≥5倍' : r.volVs5d >= 3 ? '放量3–5倍' : r.volVs5d >= 2 ? '放量2–3倍' : '放量<2倍';
  const tb = body.querySelector('#trackBody');
  if (!tb) return;
  tb.innerHTML = `
    <div class="grid3">
      <div class="stat"><div class="label">样本</div><div class="value">${rows.length}</div><div class="note">只 · 已到期 ${matured.length} · 待跟踪 ${rows.length - matured.length}</div></div>
      <div class="stat"><div class="label">次日上涨比例</div><div class="value">${win == null ? '待跟踪' : win + '%'}</div><div class="note">${matured.length < 20 ? '样本少，仅供参考' : ''}</div></div>
      <div class="stat"><div class="label">次日平均/中位</div><div class="value" style="font-size:16px">${avg == null ? '—' : pctTxt(avg) + ' / ' + pctTxt(median(d1s))}</div><div class="note">${best ? `最好 ${esc(best.name)} ${pctTxt(best.d1)} · 最差 ${esc(worst.name)} ${pctTxt(worst.d1)}` : '未到期'}</div></div>
    </div>
    ${matured.length ? `<div class="card"><h3>分档胜率（次日）</h3>
      <p class="meta">按板块：${groupWin(r => r.industry) || '暂无'}</p>
      <p class="meta">按放量倍数：${groupWin(tier) || '暂无'}</p></div>` : ''}
    <div class="search-wrap"><input id="trackSearch" placeholder="搜跟踪股名称或代码" value="${esc(trackQuery)}"></div>
    <div class="chips">${[['d1', '按次日涨跌'], ['d5', '按5日涨跌'], ['volVs5d', '按放量倍数'], ['maxUp', '按最高涨幅']].map(([k, l]) =>
      `<button class="chip ${trackSort === k ? 'active' : ''}" data-tsort="${k}">${l}</button>`).join('')}</div>
    <div class="card" id="trackList"></div>`;
  const renderList = () => {
    const list = rows
      .filter(r => !trackQuery || r.name.includes(trackQuery) || r.code.includes(trackQuery))
      .sort((a, b) => (b[trackSort] ?? -Infinity) - (a[trackSort] ?? -Infinity));
    const box = tb.querySelector('#trackList');
    box.innerHTML = list.length ? list.map(r => stockRow({ ...r, price: r.baseClose ?? r.price, pct: r.d1 },
      `<br><span class="code">${esc(r.industry || '板块暂无')} · 扫描日 ${trackDate} · 较5日均量 ${fmt(r.volVs5d, 1)}倍 · 量比 ${fmt(r.volRatio)}<br>${
        r.d1 == null ? '待跟踪（次日未到期或数据未更新）'
        : `次日 ${pctTxt(r.d1)} · 3日 ${r.d3 == null ? '待跟踪' : pctTxt(r.d3)} · 5日 ${r.d5 == null ? '待跟踪' : pctTxt(r.d5)} · 最高 ${pctTxt(r.maxUp)} · 回撤 ${pctTxt(r.maxDown)} · 次日量 ${fmt(r.contVol, 1)}倍${r.contVol >= 2 ? '（继续放量）' : ''} · 数据至 ${esc(r.lastDate || '')}`}</span>`)).join('')
      : '<div class="empty">没有匹配的跟踪股</div>';
    bindStockRows(box, '量能异动');
  };
  renderList();
  tb.querySelector('#trackSearch').oninput = (e) => { trackQuery = e.target.value.trim(); renderList(); };
  tb.querySelectorAll('[data-tsort]').forEach(b => b.onclick = () => {
    trackSort = b.dataset.tsort;
    tb.querySelectorAll('[data-tsort]').forEach(x => x.classList.toggle('active', x === b));
    renderList();
  });
}

// ---------- 量能异动 + 选股筛选 ----------
let volQuery = '', volSector = '全部', volSort = 'volVs5d', volShown = 15;
async function pageVolume(app) {
  app.innerHTML = `<div class="page"><h2>量能异动</h2>
    <p class="sub">全市场放量扫描：量比候选 + 日K计算相对昨日/5日均量 · 每日收盘后数据最完整</p>
    <div class="chips">
      <button class="chip ${volTab === 'scan' ? 'active' : ''}" data-vtab="scan">今日扫描</button>
      <button class="chip ${volTab === 'track' ? 'active' : ''}" data-vtab="track">次日跟踪</button></div>
    <div id="volTrack" ${volTab === 'track' ? '' : 'hidden'}></div>
    <div id="volScan" ${volTab === 'scan' ? '' : 'hidden'}>
    <div class="card"><h3>选股筛选器</h3><div class="form-grid">
      <input id="sVol" type="number" step="any" placeholder="量比 ≥">
      <input id="sTurn" type="number" step="any" placeholder="换手率% ≥">
      <input id="sPctMin" type="number" step="any" placeholder="涨幅% ≥">
      <input id="sPctMax" type="number" step="any" placeholder="涨幅% ≤">
      <input id="sAmt" type="number" step="any" placeholder="成交额(亿) ≥">
      <input id="sCap" type="number" step="any" placeholder="市值(亿) ≥">
      <input id="sIndustry" placeholder="行业包含，如 银行">
      <button class="btn" id="sRun">筛选</button></div><div id="screenResult"></div></div>
    <div id="volumeBody"><div class="empty">扫描中（全市场量能计算稍慢）…</div></div></div></div>`;
  app.querySelectorAll('[data-vtab]').forEach(b => b.onclick = () => { volTab = b.dataset.vtab; pageVolume(app); });
  if (volTab === 'track') {
    // 跟踪页也先拉一次扫描存当日批次（失败不挡跟踪）
    api('/api/volume').then(({ rows }) => saveVolBatch(rows)).catch(() => {});
    await renderTrack(app.querySelector('#volTrack'));
    return;
  }
  app.querySelector('#sRun').onclick = async () => {
    const v = (id) => app.querySelector(id).value;
    const params = new URLSearchParams({ minVolRatio: v('#sVol'), minTurnover: v('#sTurn'), minPct: v('#sPctMin'),
      maxPct: v('#sPctMax'), minAmountYi: v('#sAmt'), minCapYi: v('#sCap'), industry: v('#sIndustry') });
    const box = app.querySelector('#screenResult');
    box.innerHTML = '<p class="meta">筛选中…</p>';
    try {
      const { rows } = await api('/api/screen?' + params);
      box.innerHTML = `<p class="meta">命中 ${rows.length} 只</p>` + rows.slice(0, 30).map(r =>
        stockRow(r, `<br><span class="code">量比 ${fmt(r.volRatio)} · 换手 ${fmt(r.turnover)}% · 成交额 ${fmtYi(r.amount)} · 流通市值 ${fmtYi(r.floatCap)} · 市盈率 ${r.pe == null ? '—' : r.pe < 0 ? '亏损' : fmt(r.pe, 1)}</span>`)).join('');
      bindStockRows(box, '量能异动');
    } catch (e) { box.innerHTML = `<p class="meta">${esc(e.message)}</p>`; }
  };
  const { rows } = await api('/api/volume');
  saveVolBatch(rows);
  stamp('东方财富');
  const sectorsCount = {};
  rows.forEach(r => { if (r.industry) sectorsCount[r.industry] = (sectorsCount[r.industry] || 0) + 1; });
  const topSectors = Object.entries(sectorsCount).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const industries = ['全部', ...Object.keys(sectorsCount).sort()];
  if (!industries.includes(volSector)) volSector = '全部';
  const body = app.querySelector('#volumeBody');
  body.innerHTML = `<div class="grid3">
      <div class="stat"><div class="label">异动股</div><div class="value">${rows.length}</div><div class="note">只${rows[0]?.date ? ' · ' + esc(rows[0].date) : ''}</div></div>
      <div class="stat"><div class="label">放量最猛</div><div class="value" style="font-size:16px">${esc(rows[0]?.name || '—')}</div><div class="note">${rows[0] ? fmt(rows[0].volVs5d, 1) + '倍于5日均量' : ''}</div></div>
      <div class="stat"><div class="label">集中板块</div><div class="value" style="font-size:16px">${esc(topSectors[0]?.[0] || '—')}</div><div class="note">${topSectors.map(([s, c]) => `${s}${c}只`).join(' · ')}</div></div></div>
    <div class="search-wrap"><input id="volSearch" placeholder="搜异动股名称或代码" value="${esc(volQuery)}"></div>
    <div class="chips" id="volSortChips">${[['volVs5d', '较5日均量'], ['volVsPrev', '较昨日'], ['volRatio', '量比'], ['pct', '涨跌幅']].map(([k, l]) =>
      `<button class="chip ${volSort === k ? 'active' : ''}" data-vsort="${k}">按${l}</button>`).join('')}</div>
    <div class="chips" id="volSectorChips">${industries.map(g =>
      `<button class="chip ${volSector === g ? 'active' : ''}" data-vsector="${esc(g)}">${esc(g)}</button>`).join('')}</div>
    <div class="card" id="volList"></div>
    <p style="text-align:center"><button class="btn ghost" id="volMore">加载更多</button></p>`;
  const render = () => {
    const list = rows
      .filter(r => volSector === '全部' || r.industry === volSector)
      .filter(r => !volQuery || r.name.includes(volQuery) || r.code.includes(volQuery))
      .sort((a, b) => (b[volSort] ?? -Infinity) - (a[volSort] ?? -Infinity));
    const shown = list.slice(0, volShown);
    const box = body.querySelector('#volList');
    box.innerHTML = shown.length ? shown.map(r => stockRow(r,
      `<br><span class="code">${esc(r.industry || '板块暂无')} · 较昨日 ${fmt(r.volVsPrev, 1)}倍 · 较5日均量 ${fmt(r.volVs5d, 1)}倍 · 量比 ${fmt(r.volRatio)} · 成交额 ${fmtYi(r.amount)}<br>流通市值 ${fmtYi(r.floatCap)} · 市盈率 ${r.pe == null ? '—' : r.pe < 0 ? '亏损' : fmt(r.pe, 1)}</span>`)).join('')
      : '<div class="empty">没有匹配的异动股（开盘前或接口暂时无响应时，收盘后重试）</div>';
    bindStockRows(box, '量能异动');
    const more = body.querySelector('#volMore');
    more.style.display = list.length > volShown ? '' : 'none';
    more.textContent = `加载更多（已显示 ${shown.length} / ${list.length}）`;
  };
  render();
  body.querySelector('#volSearch').oninput = (e) => { volQuery = e.target.value.trim(); volShown = 15; render(); };
  body.querySelectorAll('[data-vsort]').forEach(b => b.onclick = () => {
    volSort = b.dataset.vsort; volShown = 15;
    body.querySelectorAll('[data-vsort]').forEach(x => x.classList.toggle('active', x === b));
    render();
  });
  body.querySelectorAll('[data-vsector]').forEach(b => b.onclick = () => {
    volSector = b.dataset.vsector; volShown = 15;
    body.querySelectorAll('[data-vsector]').forEach(x => x.classList.toggle('active', x === b));
    render();
  });
  body.querySelector('#volMore').onclick = () => { volShown += 15; render(); };
}

// ---------- 游资龙虎榜 ----------
const FAMOUS_SEATS = ['拉萨', '西安西大街', '宁波桑田路', '上海溧阳路', '深圳益田路', '成都北一环', '杭州延安路', '南京太平南路', '绍兴解放北路', '厦门湖滨南路'];
function seatClass(dept = '') {
  if (/沪股通|深股通|港股通/.test(dept)) return '北向';
  if (/机构专用|机构席位/.test(dept)) return '机构';
  if (dept.includes('拉萨')) return '散户（拉萨系）';
  if (FAMOUS_SEATS.some(f => f !== '拉萨' && dept.includes(f))) return '知名游资';
  if (/证券|营业部/.test(dept)) return '营业部';
  return '其他席位';
}
let lhbSort = 'netAmt', lhbQuery = '';
async function pageLhb(app, date = '') {
  const data = await api('/api/lhb' + (date ? '?date=' + date : ''));
  stamp('东方财富龙虎榜');
  const dates = [...Array(10)].map((_, i) => {
    const d = new Date(Date.now() + 8 * 3600e3 - i * 86400e3);
    return d.toISOString().slice(0, 10);
  }).filter(d => { const day = new Date(d).getUTCDay(); return day !== 0 && day !== 6; });
  app.innerHTML = `<div class="page"><h2>游资龙虎榜</h2>
    <p class="sub">${esc(data.date)} · 上榜 ${data.rows.length} 只 · 点股票看买卖席位与知名游资汇总</p>
    <div class="chips">${dates.map(d => `<button class="chip ${d === data.date ? 'active' : ''}" data-date="${d}">${d.slice(5)}</button>`).join('')}</div>
    <div class="chips">${[['netAmt', '按净买入'], ['pct', '按涨跌幅'], ['turnover', '按换手率']].map(([k, l]) =>
      `<button class="chip ${lhbSort === k ? 'active' : ''}" data-lsort="${k}">${l}</button>`).join('')}</div>
    <div class="search-wrap"><input id="lhbSearch" placeholder="搜上榜股票名称或代码" value="${esc(lhbQuery)}"></div>
    <div class="card" id="lhbList"></div></div>`;
  const render = () => {
    const rows = data.rows
      .filter(r => !lhbQuery || r.name.includes(lhbQuery) || r.code.includes(lhbQuery))
      .sort((a, b) => (b[lhbSort] ?? -Infinity) - (a[lhbSort] ?? -Infinity));
    const box = app.querySelector('#lhbList');
    box.innerHTML = rows.length ? rows.map(r => `<button class="list-row" data-lhb='${esc(JSON.stringify(r))}'>
      <span class="grow"><span class="name">${esc(r.name)}</span> <span class="code">${esc(r.code)}${r.industry ? ' · ' + esc(r.industry) : ''}</span><br>
      <span class="meta">${esc(r.reason || '')} · 换手 ${fmt(r.turnover)}%</span></span>
      <span style="text-align:right"><span class="price ${cls(r.netAmt)}">${fmtYi(r.netAmt)}</span><br>
      <span class="pct ${cls(r.pct)}">${pctTxt(r.pct)}</span></span></button>`).join('')
      : '<div class="empty">该日暂无匹配的龙虎榜数据（非交易日或未公布）</div>';
    box.querySelectorAll('[data-lhb]').forEach(b => b.onclick = () => {
      const r = JSON.parse(b.dataset.lhb);
      openDetail('龙虎榜', async (d) => {
        d.innerHTML = `<h2>${esc(r.name)}</h2><p class="sub">${esc(r.date)} · 净买入 ${fmtYi(r.netAmt)} · ${esc(r.reason || '')}</p>
          <div class="card" id="seats"><div class="empty">加载席位明细…</div></div>
          <p><button class="btn" id="lhbKline">看K线</button></p>`;
        d.querySelector('#lhbKline').onclick = () => openDetail(r.name, (b2) => stockDetail(b2, r));
        try {
          const seats = await api(`/api/lhb-seats?code=${r.code}&date=${r.date}`);
          const all = [...seats.buy, ...seats.sell];
          const famous = all.filter(s => seatClass(s.dept) === '知名游资');
          const famousNet = famous.reduce((sum, s) => sum + (s.net || 0), 0);
          const byClass = {};
          all.forEach(s => { const c = seatClass(s.dept); byClass[c] = (byClass[c] || 0) + (s.net || 0); });
          const seatRow = (s) => `<div class="kv"><span>${seatClass(s.dept) === '知名游资' ? '★ ' : ''}${esc(s.dept)} <span class="badge">${seatClass(s.dept)}</span></span>
            <strong class="${cls(s.net)}">${fmtYi(s.net)}</strong></div>`;
          d.querySelector('#seats').innerHTML = `
            <div class="minority"><strong>知名游资汇总</strong>
              <p style="margin:6px 0 0">${famous.length
                ? `★ ${famous.map(s => esc(s.dept)).join('、')} 合计净${famousNet >= 0 ? '买入' : '卖出'} ${fmtYi(Math.abs(famousNet))}。${famousNet > 0 ? '游资合力做多，关注次日溢价与承接。' : '游资在撤退，追高需谨慎。'}`
                : '买卖前五席位中未见知名游资席位（按席位名规则识别）。'}</p>
              <p class="meta" style="margin:6px 0 0">席位分类净额：${Object.entries(byClass).map(([c, v]) => `${c} ${fmtYi(v)}`).join(' · ')}</p></div>
            <h3>买入前五席位</h3>${seats.buy.map(seatRow).join('') || '<p class="meta">暂无</p>'}
            <h3>卖出前五席位</h3>${seats.sell.map(seatRow).join('') || '<p class="meta">暂无</p>'}
            <p class="meta">席位分类按名称规则：沪/深股通=北向、机构专用=机构、拉萨系=散户、知名营业部=游资，其余为普通营业部。来源：东方财富龙虎榜公开数据。</p>`;
        } catch (e) { d.querySelector('#seats').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      });
    });
  };
  render();
  app.querySelectorAll('[data-date]').forEach(b => b.onclick = () => pageLhb(app, b.dataset.date));
  app.querySelectorAll('[data-lsort]').forEach(b => b.onclick = () => {
    lhbSort = b.dataset.lsort;
    app.querySelectorAll('[data-lsort]').forEach(x => x.classList.toggle('active', x === b));
    render();
  });
  app.querySelector('#lhbSearch').oninput = (e) => { lhbQuery = e.target.value.trim(); render(); };
}

// ---------- 全球情绪 ----------
const POLY_CATS = [
  ['加密', /bitcoin|ethereum|crypto|btc|eth\b|solana|dogecoin/i],
  ['商品', /\boil\b|gold|silver|crude|natural gas|copper|wheat/i],
  ['政治地缘', /election|president|trump|biden|war|ukraine|russia|china|taiwan|nato|congress|senate|tariff|ceasefire|israel|iran/i],
  ['宏观政策', /fed|federal reserve|interest rate|inflation|cpi|gdp|recession|unemployment|rate cut|rate hike|jobs/i],
  ['美股', /s&p|nasdaq|dow|nvidia|apple|tesla|microsoft|amazon|google|meta|stock|earnings/i],
];
const polyCat = (title) => POLY_CATS.find(([, re]) => re.test(title))?.[0] || '其他';
let polyFilter = '全部', polyShown = 8;
async function pageSentiment(app) {
  const [sen, poly, disc] = await Promise.all([
    api('/api/sentiment'),
    api('/api/polymarket').catch(() => ({ rows: [] })),
    api('/api/discussion').catch(() => ({ rows: [], error: '热议接口暂时不可用' })),
  ]);
  stamp('东方财富国内指标');
  const temp = sen.temperature;
  const polyRows = (poly.rows || []).map(m => ({ ...m, cat: polyCat(m.title) }));
  const overview = temp == null
    ? `盘前国内情绪数据未齐（${sen.date}），涨停 ${sen.ztCount ?? '—'} 家、跌停 ${sen.dtCount ?? '—'} 家，收盘后看更准。`
    : `情绪温度 ${temp}（${temp >= 60 ? '偏热' : temp >= 40 ? '中性' : '偏冷'}），上涨 ${sen.breadth?.up ?? '—'} 家对下跌 ${sen.breadth?.down ?? '—'} 家，涨停 ${sen.ztCount ?? '—'} 家、最高 ${sen.maxBoard ?? '—'} 板${polyRows[0] ? `；Polymarket 最热事件概率 ${polyRows[0].prob ?? '—'}%` : ''}。`;
  app.innerHTML = `<div class="page"><div class="spread"><h2>全球情绪</h2>
    <button class="btn small" id="refreshSen">刷新</button></div>
    <p class="sub">国内指标不用节点 · ${esc(sen.date)} · ${esc(sen.source)}</p>
    <div class="card"><p style="margin:0"><strong>情绪总览：</strong>${esc(overview)}</p></div>
    <div class="card"><div class="spread"><span>情绪温度</span><span class="score-big" style="font-size:44px">${temp ?? '暂无'}</span></div>
      <div class="bar"><i style="width:${temp ?? 0}%;background:${temp >= 60 ? 'var(--up)' : temp >= 40 ? '#f59e0b' : 'var(--down)'}"></i></div>
      <p class="meta">${temp == null ? '盘前数据未齐' : temp >= 60 ? '偏热' : temp >= 40 ? '中性' : '偏冷'} · 本站按涨跌家数与涨停数计算，只作参考</p></div>
    <div class="grid3">
      <div class="stat"><div class="label">上涨 / 下跌</div><div class="value">${sen.breadth ? sen.breadth.up + ' / ' + sen.breadth.down : '暂无'}</div></div>
      <div class="stat"><div class="label">涨停 / 跌停</div><div class="value">${sen.ztCount ?? '—'} / ${sen.dtCount ?? '—'}</div><div class="note">炸板 ${sen.zbCount ?? '—'} 家</div></div>
      <div class="stat"><div class="label">最高连板</div><div class="value">${sen.maxBoard ?? '—'} 板</div><div class="note">${esc(sen.boardLeader || '')}</div></div>
      <div class="stat"><div class="label">两市成交额</div><div class="value" style="font-size:17px">${fmtYi(sen.breadth?.amount)}</div></div>
      <div class="stat"><div class="label">融资融券余额</div><div class="value" style="font-size:17px">${fmtYi(sen.margin?.balance)}</div><div class="note">${esc(sen.margin?.date || '')} ${sen.margin?.change != null ? (sen.margin.change > 0 ? '+' : '') + fmtYi(sen.margin.change) : ''}</div></div>
      <div class="stat"><div class="label">数据日期</div><div class="value" style="font-size:17px">${esc(sen.date)}</div></div>
    </div>
    <div class="card"><h3>股吧人气榜 <span class="meta">东方财富 · 点股票看K线</span></h3>
      ${sen.hot.length ? sen.hot.map(h => stockRow(h, '')).join('') : '<div class="empty">暂无人气榜数据</div>'}</div>
    <div class="card"><h3>Polymarket 预测市场 <span class="meta">国外源，不用节点可能不可用 · 按标题关键词分类</span></h3>
      <div class="chips" id="polyChips">${['全部', ...POLY_CATS.map(([c]) => c), '其他'].map(c =>
        `<button class="chip ${polyFilter === c ? 'active' : ''}" data-poly="${c}">${c}</button>`).join('')}</div>
      <div id="polyList"></div>
      <p style="text-align:center"><button class="btn ghost" id="polyMore">加载更多</button></p></div>
    <div class="card"><h3>海外热议（Reddit / X）</h3>
      ${disc.rows?.length ? disc.rows.map(d => `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
          <a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)}</a>
          <div class="meta">${esc(d.source)} · 热度 ${d.score ?? '—'} · 评论 ${d.comments ?? '—'}</div></div>`).join('')
        : `<div class="empty">${esc(disc.error || '热议暂时不可用')}。不用节点时 Reddit/X 通常打不开，本站不编造热议内容；国内情绪以上方指标与股吧人气榜为准。</div>`}
    </div>
    <p class="meta">情绪数据只作参考，不要据此单独下单。</p></div>`;
  bindStockRows(app, '全球情绪');
  app.querySelector('#refreshSen').onclick = () => pageSentiment(app);
  const renderPoly = () => {
    const list = polyRows.filter(m => polyFilter === '全部' || m.cat === polyFilter);
    const shown = list.slice(0, polyShown);
    app.querySelector('#polyList').innerHTML = shown.length ? shown.map(m => `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div class="spread"><span><span class="badge">${esc(m.cat)}</span>${esc(m.title)}</span><strong>${m.prob ?? '—'}%</strong></div>
        <div class="bar" style="margin:6px 0"><i style="width:${m.prob || 0}%"></i></div>
        <span class="meta">24小时成交 $${fmtYi(m.vol24)} · 截止 ${esc(m.end)}</span></div>`).join('')
      : '<div class="empty">该分类暂无 Polymarket 事件（或国外源不可用），国内指标不受影响。</div>';
    const more = app.querySelector('#polyMore');
    more.style.display = list.length > polyShown ? '' : 'none';
    more.textContent = `加载更多（已显示 ${shown.length} / ${list.length}）`;
  };
  renderPoly();
  app.querySelectorAll('[data-poly]').forEach(b => b.onclick = () => {
    polyFilter = b.dataset.poly; polyShown = 8;
    app.querySelectorAll('[data-poly]').forEach(x => x.classList.toggle('active', x === b));
    renderPoly();
  });
  app.querySelector('#polyMore').onclick = () => { polyShown += 8; renderPoly(); };
}

// ---------- 市场周期 ----------
async function pageCycle(app) {
  const data = await api('/api/cycle');
  stamp('东方财富全球行情');
  const color = (s) => s == null ? '#999' : s >= 65 ? '#d92d20' : s >= 36 ? '#f59e0b' : '#079455';
  const label = (s) => s == null ? '暂无' : s >= 65 ? '偏高' : s >= 36 ? '中段' : '偏低';
  // 标普市盈率手动修正（近似口径，存 localStorage）
  const peCfg = store.get('dd-spx-pe', null);
  const peScore = peCfg?.value ? Math.round(Math.max(0, Math.min(100, (peCfg.value - 12) / (35 - 12) * 100))) : null;
  const adjusted = peScore != null && data.composite != null
    ? Math.round((data.composite * 12 + peScore) / 13) : null;
  const shownScore = adjusted ?? data.composite;
  // 综合分历史：每日记录存 localStorage，与上次对比
  let history = store.get('dd-cycle-history', []);
  if (data.composite != null) {
    history = history.filter(h => h.date !== data.date);
    history.push({ date: data.date, composite: data.composite, adjusted, stage: data.stage });
    history = history.sort((a, b) => a.date.localeCompare(b.date)).slice(-90);
    store.set('dd-cycle-history', history);
  }
  const prev = history.filter(h => h.date < data.date).at(-1);
  const prevScore = prev ? (prev.adjusted ?? prev.composite) : null;
  const delta = prevScore != null && shownScore != null ? shownScore - prevScore : null;
  const spark = history.length >= 2 ? (() => {
    const W = 640, H = 90, PAD = 8;
    const vals = history.map(h => h.adjusted ?? h.composite);
    const pts = vals.map((v, i) =>
      `${(PAD + i / (vals.length - 1) * (W - PAD * 2)).toFixed(1)},${(H - PAD - v / 100 * (H - PAD * 2)).toFixed(1)}`).join(' ');
    return `<svg class="equity" viewBox="0 0 ${W} ${H}" role="img" aria-label="综合分历史">
      <polyline points="${pts}" fill="none" stroke="var(--blue)" stroke-width="2.2"/></svg>
      <p class="meta">综合分历史（本浏览器每日记录，共 ${history.length} 天）：${history.slice(-7).map(h =>
        `${h.date.slice(5)} ${h.adjusted ?? h.composite}`).join(' · ')}</p>`;
  })() : '<p class="meta">综合分历史从今天开始记录（存本浏览器），明天起可看走势与较上次变化。</p>';
  app.innerHTML = `<div class="page"><h2>市场周期</h2><p class="sub">${esc(data.date)} · 一目了然看周期位置（本站近似口径）</p>
    <div class="card" style="text-align:center"><div class="score-big">${shownScore ?? '暂无'}</div>
      <p><strong>${esc(data.stage)}</strong> · ${shownScore >= 65 ? '位置偏高，注意风险' : shownScore >= 36 ? '位置中段，结构性机会' : '位置偏低，关注布局机会'}
      ${delta != null ? ` · 较上次（${esc(prev.date)}）<strong class="${cls(delta)}">${delta > 0 ? '+' : ''}${delta}</strong>` : ''}</p>
      ${adjusted != null ? `<p class="meta">12项原始综合分 ${data.composite}，含手动标普市盈率修正后 ${adjusted}</p>` : ''}
      <div class="bar"><i style="width:${shownScore || 0}%;background:${color(shownScore)}"></i></div>
      ${spark}</div>
    <div class="card"><h3>标普500市盈率（手动修正）</h3>
      <p class="meta">标普市盈率无可靠免费自动源，本站默认以标普500历史分位近似估值位置。你可手动填入最新市盈率（如从指数官网查到的 TTM 市盈率），本站按近似口径换算估值分（12倍≈0分、35倍≈100分）并入综合分。数值存本浏览器，记得定期更新。</p>
      <div class="row"><input id="spxPe" type="number" step="any" placeholder="如 24.5" value="${peCfg?.value ?? ''}">
      <button class="btn" id="spxPeSave">保存</button>
      ${peCfg ? '<button class="btn ghost" id="spxPeClear">清除</button>' : ''}</div>
      ${peCfg ? `<p class="meta">当前手动值 ${peCfg.value}（${esc(peCfg.date)} 录入）· 估值参考分 ${peScore} · 近似口径，仅作参考</p>` : ''}</div>
    <div class="grid2">${data.items.map((it, i) => `<button class="card" style="text-align:left;margin:0" data-cycle="${i}">
      <div class="spread"><strong>${esc(it.name)}</strong><span><span class="dot" style="background:${color(it.score)}"></span>${label(it.score)}</span></div>
      <div class="price" style="text-align:left">${fmt(it.value)}</div>
      <div class="meta">评分 ${it.score ?? '—'} · 近5日 ${pctTxt(it.change5)}</div>
      <div class="bar" style="margin-top:6px"><i style="width:${it.score || 0}%;background:${color(it.score)}"></i></div></button>`).join('')}</div>
    <p class="meta">${esc(data.method)} 周期判断是概率与仓位参考，不构成投资建议。</p></div>`;
  app.querySelector('#spxPeSave').onclick = () => {
    const v = parseFloat(app.querySelector('#spxPe').value);
    if (!v || v <= 0) return toast('请填有效的市盈率数值');
    store.set('dd-spx-pe', { value: v, date: new Date().toISOString().slice(0, 10) });
    toast('标普市盈率已保存（近似口径）');
    pageCycle(app);
  };
  const clearBtn = app.querySelector('#spxPeClear');
  if (clearBtn) clearBtn.onclick = () => { localStorage.removeItem('dd-spx-pe'); pageCycle(app); };
  app.querySelectorAll('[data-cycle]').forEach(b => b.onclick = () => {
    const it = data.items[+b.dataset.cycle];
    openDetail('市场周期', (d) => {
      d.innerHTML = `<h2>${esc(it.name)}</h2><div class="card">
        <div class="kv"><span>当前值</span><strong>${fmt(it.value)}</strong></div>
        <div class="kv"><span>评分</span><strong>${it.score ?? '暂无'}（${label(it.score)}）</strong></div>
        <div class="kv"><span>近5日变化</span><strong class="${cls(it.change5)}">${pctTxt(it.change5)}</strong></div>
        <div class="kv"><span>距200日均线</span><strong>${it.vsMa200 ?? '—'}%</strong></div>
        <p class="meta">${esc(it.note)} · 数据日期 ${esc(it.date || data.date)} · 来源东方财富 · 本站近似口径</p></div>
        ${it.secid ? '<p><button class="btn" id="cycleKline">看K线</button></p>' : ''}`;
      const kb = d.querySelector('#cycleKline');
      if (kb) kb.onclick = () => openDetail(it.name, (b2) =>
        stockDetail(b2, { secid: it.secid, code: it.secid.split('.')[1], name: it.name.replace(/位置$/, '') }));
    });
  });
}

// ---------- 缠论分析 ----------
function chanlun(bars) {
  // 包含处理（简化）→ 分型 → 笔 → 中枢
  const merged = [];
  for (const b of bars) {
    const last = merged[merged.length - 1];
    if (last && ((b.high <= last.high && b.low >= last.low) || (b.high >= last.high && b.low <= last.low))) {
      const up = merged.length < 2 || last.high > merged[merged.length - 2].high;
      last.high = up ? Math.max(last.high, b.high) : Math.min(last.high, b.high);
      last.low = up ? Math.max(last.low, b.low) : Math.min(last.low, b.low);
      last.time = b.time;
    } else merged.push({ ...b });
  }
  const fractals = [];
  for (let i = 1; i < merged.length - 1; i++) {
    const a = merged[i - 1], b = merged[i], c = merged[i + 1];
    if (b.high > a.high && b.high > c.high) fractals.push({ i, time: b.time, price: b.high, type: 'top' });
    if (b.low < a.low && b.low < c.low) fractals.push({ i, time: b.time, price: b.low, type: 'bottom' });
  }
  const strokes = [];
  for (const f of fractals) {
    const last = strokes[strokes.length - 1];
    if (!last) { strokes.push(f); continue; }
    if (f.type === last.type) {
      if ((f.type === 'top' && f.price > last.price) || (f.type === 'bottom' && f.price < last.price)) strokes[strokes.length - 1] = f;
    } else if (f.i - last.i >= 4) strokes.push(f);
  }
  const hubs = [];
  for (let i = 0; i + 3 < strokes.length; i++) {
    const seg = strokes.slice(i, i + 4);
    const hi = Math.min(...seg.filter(s => s.type === 'top').map(s => s.price));
    const lo = Math.max(...seg.filter(s => s.type === 'bottom').map(s => s.price));
    if (hi > lo) hubs.push({ from: seg[0].time, to: seg[3].time, hi, lo });
  }
  return { fractals, strokes, hubs };
}
async function pageChan(app) {
  app.innerHTML = `<div class="page"><h2>缠论分析</h2><p class="sub">分型 · 笔 · 中枢（结构提示，不构成投资建议）· 笔线与中枢直接画在K线上</p>
    <div class="search-wrap"><input id="chanInput" placeholder="搜股票：600519 / 茅台 / NVDA" autocomplete="off">
    <div class="suggest" id="chanSuggest" hidden></div></div><div id="chanBody"></div></div>`;
  const input = app.querySelector('#chanInput');
  let timer, current = chanPreset, chanKlt = '101';
  chanPreset = null;
  if (current) input.value = `${current.name} ${current.code}`;
  const PERIODS = [['101', '日K'], ['102', '周K'], ['30', '30分钟']];
  const renderChan = async () => {
    const s = current;
    const body = app.querySelector('#chanBody');
    body.innerHTML = '<div class="empty">计算缠论结构…</div>';
    try {
      const { bars } = await api(`/api/kline?secid=${s.secid}&klt=${chanKlt}&limit=300`);
      const { fractals, strokes, hubs } = chanlun(bars);
      const lastStroke = strokes.at(-1), prevStroke = strokes.at(-2);
      const periodName = PERIODS.find(([v]) => v === chanKlt)[1];
      body.innerHTML = `<div class="chips">${PERIODS.map(([v, l]) =>
          `<button class="chip ${v === chanKlt ? 'active' : ''}" data-cklt="${v}">${l}</button>`).join('')}</div>
        <div class="card"><h3>${esc(s.name)} ${esc(s.code)} ${periodName}缠论</h3>
        <div class="grid3">
          <div class="stat"><div class="label">分型</div><div class="value">${fractals.length}</div></div>
          <div class="stat"><div class="label">笔</div><div class="value">${Math.max(0, strokes.length - 1)}</div></div>
          <div class="stat"><div class="label">中枢</div><div class="value">${hubs.length}</div></div></div>
        <p>${lastStroke ? `最近一笔：${esc(prevStroke?.time || '')} ${prevStroke?.type === 'top' ? '顶' : '底'} ${fmt(prevStroke?.price)} → ${esc(lastStroke.time)} ${lastStroke.type === 'top' ? '顶' : '底'} ${fmt(lastStroke.price)}，当前${lastStroke.type === 'bottom' ? '向上笔进行中' : '向下笔进行中'}。` : '笔结构不足。'}</p>
        ${hubs.length ? `<p>最近中枢区间：<strong>${fmt(hubs.at(-1).lo)} – ${fmt(hubs.at(-1).hi)}</strong>（${esc(hubs.at(-1).from)} 至 ${esc(hubs.at(-1).to)}），图中紫色虚线为最近5个中枢上下沿。</p>` : ''}
        <p class="meta">橙色折线为笔，顶/底为分型端点。结构识别为简化实现（包含处理/分型/笔/中枢），买卖点仅作结构提示。数据东方财富，截至 ${esc(bars.at(-1)?.time || '')}。</p></div>
        <div class="chart-box"><div class="readout" id="chanReadout"></div><div class="chart-el" id="chanChartEl"></div></div>`;
      body.querySelectorAll('[data-cklt]').forEach(b => b.onclick = () => { chanKlt = b.dataset.cklt; renderChan(); });
      mountChart(body.querySelector('#chanChartEl'), bars, {
        ma: [5, 20, 60], readout: body.querySelector('#chanReadout'),
        intraday: chanKlt === '30',
        overlay: { strokes, hubs },
      });
    } catch (e) {
      body.innerHTML = `<div class="card empty">缠论计算失败：${esc(e.message)}</div>`;
    }
  };
  if (current) renderChan();
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim(), sug = app.querySelector('#chanSuggest');
      if (!q) { sug.hidden = true; return; }
      const { rows } = await api('/api/search?q=' + encodeURIComponent(q));
      sug.innerHTML = rows.slice(0, 8).map(r => `<button data-chan='${esc(JSON.stringify(r))}'><span><strong>${esc(r.name)}</strong> <span class="code">${esc(r.code)}</span></span><span class="code">${esc(r.market)}</span></button>`).join('');
      sug.hidden = false;
      sug.querySelectorAll('[data-chan]').forEach(b => b.onclick = () => {
        sug.hidden = true;
        current = JSON.parse(b.dataset.chan);
        renderChan();
      });
    }, 180);
  };
}

function strategyScoresHTML(bars, quote = {}) {
  const scores = strategyScores(bars, quote);
  const avg = Math.round(scores.reduce((a, x) => a + x, 0) / scores.length);
  const bull = scores.filter(x => x >= 60).length, bear = scores.filter(x => x <= 40).length;
  return `<p>综合 <strong>${avg} 分</strong> · ${bull} 个策略偏多 · ${bear} 个偏空</p>`
    + STRATEGIES.map((name, i) => `<div class="kv"><span>${name}</span><span style="display:flex;align-items:center;gap:8px">
      <span class="bar" style="width:90px"><i style="width:${scores[i]}%;background:${scores[i] >= 60 ? 'var(--up)' : scores[i] <= 40 ? 'var(--down)' : '#f59e0b'}"></i></span>
      <strong>${scores[i]}</strong></span></div>`).join('');
}
// K线详情「分析这只」：直达该股决策报告式分析（六专家/21策略/问AI/缠论）
async function analysisDetail(body, stock) {
  body.innerHTML = '<div class="empty">生成分析中…</div>';
  try {
    const [k, q] = await Promise.all([api(`/api/kline?secid=${stock.secid}&klt=101&limit=300`), api('/api/quote?secids=' + stock.secid)]);
    const quote = q.rows[0] || {};
    const a = analyzeBars(k.bars, quote);
    if (!a) { body.innerHTML = '<div class="card empty">历史行情不足，暂时无法分析。K线仍可正常看。</div>'; return; }
    const llm = store.get('dd-llm', {});
    body.innerHTML = `<h2>${esc(stock.name)} 决策分析</h2>
      <p class="sub">${esc(a.date)} · 数据来源：东方财富公开行情 · ${RULE_NOTE}</p>
      <div class="card"><div class="spread"><span class="score-big">${a.score}</span><span><strong>${esc(a.trend)}</strong><br>${esc(a.conclusion)}</span></div>
        <div class="kv"><span>参考买入区</span><strong>${a.buy} 附近</strong></div>
        <div class="kv"><span>止损参考</span><strong>${a.stop}</strong></div>
        <div class="kv"><span>目标参考（20日高点）</span><strong>${a.target}</strong></div></div>
      <div class="card"><h3>依据</h3>${a.reasons.map(x => `<p>· ${esc(x)}</p>`).join('') || '<p>· 暂无</p>'}
        <h3>风险警报</h3>${a.risks.map(x => `<p>· ${esc(x)}</p>`).join('')}
        <h3>操作检查清单</h3>${a.checklist.map(x => `<p>☐ ${esc(x)}</p>`).join('')}</div>
      <div class="card"><h3>六专家观点</h3>${expertsHTML(expertViews(k.bars, quote))}</div>
      <div class="card"><h3>21种策略评分</h3>${strategyScoresHTML(k.bars, quote)}
        <p class="meta">${RULE_NOTE}。数据日期 ${esc(a.date)}，来源：东方财富公开行情。</p></div>
      <div class="card"><h3>问AI</h3>${askBoxHTML(llm)}</div>
      <p class="row" style="flex-wrap:wrap"><button class="btn" id="anKline">看K线</button>
      <button class="btn ghost" id="anChan">缠论分析</button></p>`;
    body.querySelector('#anKline').onclick = () => openDetail('决策分析', (b2) => stockDetail(b2, stock));
    body.querySelector('#anChan').onclick = () => { chanPreset = stock; go('chan'); };
    bindAskBox(body, {
      context: `${stock.name}(${stock.code}) 评分${a.score} ${a.trend}，${a.conclusion}。参考买入${a.buy}，止损${a.stop}，目标${a.target}，数据日期${a.date}。`,
      ruleAnswerFor: (question) => question.includes('风险') ? a.risks.join('；')
        : question.includes('支撑') ? `支撑/止损参考 ${a.stop}，压力/目标参考 ${a.target}（近20日高低点）。`
        : `综合评分 ${a.score}，${a.conclusion}。参考买入区 ${a.buy} 附近，止损 ${a.stop}，请结合仓位与大盘判断。`,
    });
  } catch (e) {
    body.innerHTML = `<div class="card empty">分析失败：${esc(e.message)}<br><br><button class="btn" id="anRetry">重试</button></div>`;
    body.querySelector('#anRetry').onclick = () => analysisDetail(body, stock);
  }
}

// ---------- 两版同步码（与 Muse 版互导） ----------
const SYNC_PREFIX = 'DDCAIJING-SYNC-V1:';
const b64urlEncode = (obj) => btoa(unescape(encodeURIComponent(JSON.stringify(obj))))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const b64urlDecode = (txt) => JSON.parse(decodeURIComponent(escape(atob(
  txt.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(txt.length / 4) * 4, '=')))));
function marketOf(secid) {
  const m = String(secid || '').split('.')[0];
  return m === '116' ? '港股' : ['105', '106', '107'].includes(m) ? '美股' : 'A股';
}
function buildSyncCode() {
  return SYNC_PREFIX + b64urlEncode({
    v: 1, exportedAt: new Date().toISOString(),
    watchlist: watch.map(w => ({ code: w.code, name: w.name, market: marketOf(w.secid), group: w.group || '观察' })),
    groups: [...groups],
    holdings: holdings.map(h => ({ code: h.code, name: h.name, cost: h.cost, shares: h.shares })),
    alerts: alerts.map(a => ({ code: a.code, name: a.name, type: a.type, condition: a.type,
      value: a.value ?? null, repeat: a.repeat === 'repeat', enabled: !!a.enabled })),
    settings: { colorMode: settings.redUp ? 'redUp' : 'greenUp' },
  });
}
async function resolveSecid(code, market) {
  const c = String(code || '').trim();
  try {
    const { rows } = await api('/api/search?q=' + encodeURIComponent(c));
    const hit = rows.find(r => r.code.toUpperCase() === c.toUpperCase()
      && (market !== '港股' || r.secid.startsWith('116.'))
      && (market !== '美股' || ['105', '106', '107'].includes(r.secid.split('.')[0])));
    if (hit) return hit;
  } catch {}
  if (/^\d{6}$/.test(c)) return { secid: (/^[69]/.test(c) ? '1.' : '0.') + c, code: c };
  if (/^\d{4,5}$/.test(c)) return { secid: '116.' + c.padStart(5, '0'), code: c.padStart(5, '0') };
  return { secid: '105.' + c.toUpperCase(), code: c.toUpperCase() };
}
function bindSyncCode(body) {
  const out = body.querySelector('#syncExport'), inp = body.querySelector('#syncImport');
  const box = body.querySelector('#syncPreviewBox');
  if (!out) return;
  body.querySelector('#syncGen').onclick = () => { out.value = buildSyncCode(); out.select(); toast('同步码已生成，复制后粘贴到另一版导入'); };
  body.querySelector('#syncCopy').onclick = async () => {
    if (!out.value) out.value = buildSyncCode();
    try { await navigator.clipboard.writeText(out.value); toast('同步码已复制'); }
    catch { out.select(); toast('自动复制失败，请长按全选手动复制'); }
  };
  body.querySelector('#syncPreview').onclick = async () => {
    const raw = inp.value.trim();
    box.innerHTML = '<p class="meta">解析中…</p>';
    let data;
    try {
      if (!raw.startsWith(SYNC_PREFIX)) throw new Error('不是同步码：应以 DDCAIJING-SYNC-V1: 开头');
      data = b64urlDecode(raw.slice(SYNC_PREFIX.length));
      if (data.v !== 1) throw new Error('同步码版本不支持');
    } catch (e) { box.innerHTML = `<p class="down">✗ ${esc(e.message)}</p>`; return; }
    const inWatch = Array.isArray(data.watchlist) ? data.watchlist : [];
    const inGroups = Array.isArray(data.groups) ? data.groups : [];
    const inHoldings = Array.isArray(data.holdings) ? data.holdings : [];
    const inAlerts = Array.isArray(data.alerts) ? data.alerts : [];
    const resolved = [];
    for (const w of inWatch) resolved.push({ ...w, ...(await resolveSecid(w.code, w.market)) });
    const newWatch = resolved.filter(w => !watch.some(x => x.secid === w.secid));
    const holdConflicts = inHoldings.filter(h => holdings.some(x => x.code === h.code
      && (Number(x.cost) !== Number(h.cost) || Number(x.shares) !== Number(h.shares))));
    const alertConflicts = inAlerts.filter(a => alerts.some(x => x.code === a.code
      && x.type === (a.type || a.condition) && Number(x.value ?? NaN) !== Number(a.value ?? NaN)));
    box.innerHTML = `<div class="card"><h3>导入预览</h3>
      <p class="meta">导出时间 ${esc(data.exportedAt || '未知')} · 自选 ${inWatch.length} 只（新增 ${newWatch.length}，已有 ${inWatch.length - newWatch.length} 并集保留）
      · 分组 ${inGroups.length} 个 · 持仓 ${inHoldings.length} 条 · 提醒 ${inAlerts.length} 条
      · 涨跌颜色 ${data.settings?.colorMode === 'redUp' ? '红涨绿跌' : data.settings?.colorMode === 'greenUp' ? '绿涨红跌' : '未带'}</p>
      ${newWatch.length ? `<p>将新增自选：${newWatch.map(w => esc(w.name || w.code)).join('、')}</p>` : ''}
      ${holdConflicts.length ? `<p class="down">⚠ 持仓冲突 ${holdConflicts.length} 条（${holdConflicts.map(h => esc(h.name || h.code)).join('、')}）：本地成本/股数与同步码不同。</p>` : ''}
      ${alertConflicts.length ? `<p class="down">⚠ 提醒冲突 ${alertConflicts.length} 条（${alertConflicts.map(a => esc(a.name || a.code)).join('、')}）：同股票同类型但数值不同。</p>` : ''}
      ${(holdConflicts.length || alertConflicts.length) ? '<label class="meta"><input type="checkbox" id="syncOverwrite" style="width:auto"> 冲突时用同步码覆盖本地（不勾则保留本地）</label>' : ''}
      <p><button class="btn" id="syncConfirm">确认导入</button></p></div>`;
    box.querySelector('#syncConfirm').onclick = async () => {
      const overwrite = box.querySelector('#syncOverwrite')?.checked;
      for (const g of inGroups) if (g && !groups.includes(g)) groups.push(g);
      for (const w of resolved) {
        if (!watch.some(x => x.secid === w.secid))
          watch.push({ secid: w.secid, code: w.code, name: w.name || w.code, group: w.group || '观察' });
        if (w.group && !groups.includes(w.group)) groups.push(w.group);
      }
      for (const h of inHoldings) {
        const local = holdings.find(x => x.code === h.code);
        if (!local) {
          const r = await resolveSecid(h.code, h.market);
          holdings.push({ secid: r.secid, code: h.code, name: h.name || h.code, cost: Number(h.cost), shares: Number(h.shares) });
        } else if (overwrite) { local.cost = Number(h.cost); local.shares = Number(h.shares); }
      }
      for (const a of inAlerts) {
        const type = a.type || a.condition;
        const dup = alerts.find(x => x.code === a.code && x.type === type && Number(x.value ?? NaN) === Number(a.value ?? NaN));
        if (dup) continue;
        const conflict = alerts.find(x => x.code === a.code && x.type === type);
        if (conflict && !overwrite) continue;
        const r = conflict || await resolveSecid(a.code, a.market);
        const rec = { id: Date.now() + Math.random(), secid: r.secid, code: a.code, name: a.name || a.code,
          type, value: a.value ?? null,
          repeat: (a.repeat === true || a.repeat === 'repeat') ? 'repeat' : 'once',
          enabled: a.enabled !== false, lastFired: 0 };
        if (conflict && overwrite) Object.assign(conflict, rec, { id: conflict.id });
        else alerts.push(rec);
      }
      if (data.settings?.colorMode === 'redUp' || data.settings?.colorMode === 'greenUp') {
        settings.redUp = data.settings.colorMode === 'redUp';
        document.body.classList.toggle('red-down', !settings.redUp);
      }
      saveAll(); renderNav();
      box.innerHTML = `<p>✓ 导入完成：自选共 ${watch.length} 只、持仓 ${holdings.length} 条、提醒 ${alerts.length} 条。回自选K线即可看到。</p>`;
      toast('同步码导入完成');
    };
  };
}

// ---------- 策略问股 ----------
const STRATEGIES = ['均线趋势', '缠论结构', '波浪理论', 'MACD动量', 'RSI超买超卖', 'KDJ金叉', '布林带突破', '量价配合', '突破新高', '回踩支撑', '多头排列', '空头排列', '量化因子', '热点题材', '事件驱动', '成长质量', '预期重估', '低估值', '高股息', '资金流向', '筹码集中'];
function strategyScores(bars, quote = {}) {
  const closes = bars.map(b => b.close), last = bars.at(-1);
  const ma5 = MA(bars, 5).at(-1), ma20 = MA(bars, 20).at(-1), ma60 = MA(bars, 60).at(-1), ma120 = MA(bars, 120).at(-1);
  const rsi = RSI(bars).at(-1), macd = MACD(bars), kdj = KDJ(bars);
  const volAvg = bars.slice(-6, -1).reduce((s, b) => s + b.volume, 0) / 5;
  const hi20 = Math.max(...bars.slice(-20).map(b => b.high)), lo20 = Math.min(...bars.slice(-20).map(b => b.low));
  const win = closes.slice(-20), mean = win.reduce((a, x) => a + x, 0) / 20;
  const sd = Math.sqrt(win.reduce((a, x) => a + (x - mean) ** 2, 0) / 20);
  const s = (cond, good, bad) => cond ? good : bad;
  return [
    s(ma5 > ma20 && ma20 > ma60, 78, 38), s(last.close > ma20, 68, 42), s(last.close > ma60, 66, 40),
    s(macd.dif.at(-1) > macd.dea.at(-1), 72, 36), rsi > 70 ? 32 : rsi < 30 ? 68 : 55,
    s(kdj.K.at(-1) > kdj.D.at(-1), 70, 38), s(last.close > mean + sd, 74, last.close < mean - sd ? 30 : 52),
    s(last.volume > volAvg * 1.5 && last.close > last.open, 76, 46), s(last.close >= hi20 * 0.99, 72, 48),
    s(Math.abs(last.close - ma20) / ma20 < 0.02 && last.close > ma60, 70, 48),
    s(ma5 > ma20 && ma20 > ma60 && ma60 > (ma120 || 0), 82, 40), s(ma5 < ma20 && ma20 < ma60, 22, 58),
    Math.round(50 + (last.close / ma60 - 1) * 200), s((quote.pct || 0) > 3, 72, 48), 55,
    s(quote.pe > 0 && quote.pe < 30, 68, 46), s(last.close > ma120, 66, 42),
    s(quote.pe > 0 && quote.pe < 15, 74, 44), 52, s((quote.volRatio || 1) > 1.5, 70, 48), 54,
  ].map(v => Math.max(5, Math.min(95, Math.round(v))));
}
async function pageStrategy(app, embedded = false) {
  const llm = store.get('dd-llm', {});
  app.innerHTML = `<div class="page">${embedded ? '' : '<h2>策略问股</h2>'}
    <p class="sub">21种策略评分 + 六专家观点 + 规则化解读${llm.key ? ' · 已配置 AI 接口可对话' : ' · 未配置 AI 接口时为规则解读，不假装 AI'} · ${RULE_NOTE}</p>
    <div class="search-wrap"><input id="stratInput" placeholder="搜股票：600519 / 茅台 / NVDA" autocomplete="off">
    <div class="suggest" id="stratSuggest" hidden></div></div><div id="stratBody"></div></div>`;
  const input = app.querySelector('#stratInput');
  let timer;
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim(), sug = app.querySelector('#stratSuggest');
      if (!q) { sug.hidden = true; return; }
      const { rows } = await api('/api/search?q=' + encodeURIComponent(q));
      sug.innerHTML = rows.slice(0, 8).map(r => `<button data-strat='${esc(JSON.stringify(r))}'><span><strong>${esc(r.name)}</strong> <span class="code">${esc(r.code)}</span></span><span class="code">${esc(r.market)}</span></button>`).join('');
      sug.hidden = false;
      sug.querySelectorAll('[data-strat]').forEach(b => b.onclick = async () => {
        sug.hidden = true;
        const s = JSON.parse(b.dataset.strat);
        const body = app.querySelector('#stratBody');
        body.innerHTML = '<div class="empty">分析中…</div>';
        try {
          const [k, q2] = await Promise.all([api(`/api/kline?secid=${s.secid}&klt=101&limit=300`), api('/api/quote?secids=' + s.secid)]);
          const quote = q2.rows[0] || {};
          const scores = strategyScores(k.bars, quote);
          const avg = Math.round(scores.reduce((a, x) => a + x, 0) / scores.length);
          const bull = scores.filter(x => x >= 60).length, bear = scores.filter(x => x <= 40).length;
          const a = analyzeBars(k.bars, quote);
          const experts = expertViews(k.bars, quote);
          const records = store.get('dd-ask-records', {})[s.secid] || [];
          body.innerHTML = `<div class="card"><div class="spread"><h3 style="margin:0">${esc(s.name)} ${esc(s.code)}</h3>
            <span class="price">${avg} 分</span></div>
            <p>${bull} 个策略偏多 · ${bear} 个偏空 · 综合${avg >= 60 ? '偏强' : avg >= 45 ? '中性' : '偏弱'}。${esc(a?.conclusion || '')}</p>
            <p class="meta">现价 ${fmt(quote.price)} ${pctTxt(quote.pct)} · 参考买入 ${a?.buy} · 止损 ${a?.stop} · 目标 ${a?.target} · 数据日期 ${esc(a?.date || '')} · 来源：东方财富公开行情 · ${RULE_NOTE}</p>
            ${STRATEGIES.map((name, i) => `<div class="kv"><span>${name}</span><span style="display:flex;align-items:center;gap:8px">
              <span class="bar" style="width:90px"><i style="width:${scores[i]}%;background:${scores[i] >= 60 ? 'var(--up)' : scores[i] <= 40 ? 'var(--down)' : '#f59e0b'}"></i></span>
              <strong>${scores[i]}</strong></span></div>`).join('')}</div>
            <div class="card"><h3>六专家观点</h3>${expertsHTML(experts)}</div>
            <div class="card"><div class="spread"><h3>问股</h3>
              ${records.length ? '<button class="chip small" id="clearRecords">清空本股问股记录</button>' : ''}</div>
            ${askBoxHTML(llm)}
            <div id="recordBox">${records.length ? `<h4>历史问股记录（本浏览器，按股票保存）</h4>` +
              records.slice().reverse().map(r => `<p><strong>你：</strong>${esc(r.q)}<br><strong>${esc(r.mode)}：</strong>${esc(r.a)}<br><span class="meta">${esc(r.time)}</span></p>`).join('') : ''}</div>
            </div>`;
          bindAskBox(body, {
            context: `${s.name}(${s.code}) 现价${quote.price} 涨跌${pctTxt(quote.pct)}，21策略综合分${avg}（${bull}偏多/${bear}偏空），${a?.conclusion}，参考买入${a?.buy}，止损${a?.stop}，目标${a?.target}，数据日期${a?.date}。`,
            ruleAnswerFor: (question) => question.includes('风险') ? (a?.risks.join('；') || '暂无明显风险信号')
              : question.includes('支撑') ? `支撑参考 ${a?.stop}，压力参考 ${a?.target}（近20日高低点）。`
              : `综合评分 ${avg}，${a?.conclusion}。参考买入区 ${a?.buy} 附近，止损 ${a?.stop}，请结合仓位与大盘判断。`,
            onRecord: (question, text, mode) => {
              const all = store.get('dd-ask-records', {});
              all[s.secid] = [...(all[s.secid] || []),
                { q: question, a: text, mode, time: new Date().toLocaleString('zh-CN', { hour12: false }) }].slice(-30);
              store.set('dd-ask-records', all);
            },
          });
          const clearBtn = body.querySelector('#clearRecords');
          if (clearBtn) clearBtn.onclick = () => {
            const all = store.get('dd-ask-records', {});
            delete all[s.secid];
            store.set('dd-ask-records', all);
            body.querySelector('#recordBox').innerHTML = '';
            clearBtn.remove();
            toast('本股问股记录已清空');
          };
        } catch (e) {
          body.innerHTML = `<div class="card empty">分析失败：${esc(e.message)}</div>`;
        }
      });
    }, 180);
  };
}

// ---------- PWA：添加到主屏幕 ----------
let installPrompt = null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  const btn = $('#installBtn');
  if (btn && !isStandalone()) btn.hidden = false;
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  const btn = $('#installBtn');
  if (btn) btn.hidden = true;
  toast('已添加到主屏幕');
});
async function promptInstall() {
  if (!installPrompt) { toast('请用浏览器菜单「添加到主屏幕」，说明在页脚和设置里'); return; }
  installPrompt.prompt();
  const choice = await installPrompt.userChoice.catch(() => null);
  if (choice && choice.outcome === 'accepted') { const btn = $('#installBtn'); if (btn) btn.hidden = true; }
  installPrompt = null;
}
{ const btn = $('#installBtn'); if (btn) btn.onclick = promptInstall; }
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// ---------- 启动 ----------
window.__ddBooted = true;
renderNav();
renderPage();
api('/api/health').then(() => stamp('东方财富公开行情')).catch(() => freshness('接口暂时无响应，请稍后刷新'));
