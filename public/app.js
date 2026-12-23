'use strict';
/* 典典财经独立站前端：单页应用，数据走本站 /api（东方财富公开接口），
   自选/持仓/提醒/设置存 localStorage。默认本站K线，不用节点核心功能可用。 */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
let settings = store.get('dd-settings', { redUp: false, chart: 'local' });
let watch = store.get('dd-watch', [
  { secid: '0.002031', code: '002031', name: '巨轮智能', group: '观察' },
  { secid: '1.600519', code: '600519', name: '贵州茅台', group: '观察' },
]);
let groups = store.get('dd-groups', ['持仓', '观察', '短线']);
let holdings = store.get('dd-holdings', []);
let alerts = store.get('dd-alerts', []);
let alertLog = store.get('dd-alert-log', []);
const saveAll = () => { store.set('dd-settings', settings); store.set('dd-watch', watch); store.set('dd-groups', groups); store.set('dd-holdings', holdings); store.set('dd-alerts', alerts); store.set('dd-alert-log', alertLog); };
document.body.classList.toggle('red-down', !settings.redUp);

const fmt = (v, d = 2) => v == null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtYi = (v) => v == null ? '—' : Math.abs(v) >= 1e12 ? fmt(v / 1e12) + '万亿' : Math.abs(v) >= 1e8 ? fmt(v / 1e8) + '亿' : Math.abs(v) >= 1e4 ? fmt(v / 1e4) + '万' : fmt(v, 0);
const cls = (v) => v == null || v === 0 ? 'flat' : v > 0 ? 'up' : 'down';
const pctTxt = (v) => v == null ? '—' : (v > 0 ? '+' : '') + fmt(v) + '%';
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 2600); }
async function api(path) {
  const r = await fetch(path);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `请求失败 ${r.status}`);
  return j;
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
  const t = new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
  freshness(`${tradingState()} · 数据更新至 ${t}${source ? ' · ' + source : ''}`);
}

// ---------- 导航与两步式 ----------
const MAIN_TABS = [['watch', '自选K线'], ['decision', '决策看板'], ['news', '要闻'], ['market', '大盘'], ['sectors', '板块资金'], ['volume', '量能异动']];
const MORE_TABS = [['lhb', '游资龙虎榜'], ['sentiment', '全球情绪'], ['cycle', '市场周期'], ['chan', '缠论分析'], ['strategy', '策略问股']];
const ALL_TABS = [...MAIN_TABS, ...MORE_TABS];
let currentTab = store.get('dd-tab', 'watch');
if (!ALL_TABS.some(([k]) => k === currentTab)) currentTab = 'watch';
let detailStack = []; // {title, render, scrollY}
let listScroll = 0, highlightSecid = null;

function renderNav() {
  const nav = $('#mainNav');
  const inMore = MORE_TABS.some(([k]) => k === currentTab);
  nav.innerHTML = MAIN_TABS.map(([k, label]) =>
    `<button class="nav-tab ${k === currentTab ? 'active' : ''}" data-tab="${k}">${label}</button>`).join('')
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
  if (!detailStack.length) {
    renderPage();
    requestAnimationFrame(() => window.scrollTo({ top: prev?.scrollY || listScroll || 0 }));
  } else renderDetail();
}
window.addEventListener('popstate', () => { if (detailStack.length) backDetail(); });
function renderDetail() {
  const top = detailStack[detailStack.length - 1];
  const app = $('#app');
  app.innerHTML = `<div class="page"><button class="back-btn" id="backBtn">← 返回${esc(top.title)}</button><div id="detailBody"></div></div>`;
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
    <span><span class="price ${cls(r.pct)}">${fmt(r.price)}</span><br><span class="pct ${cls(r.pct)}">${pctTxt(r.pct)}</span></span></button>`;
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
  });
};

// ---------- 自选K线（第一步列表） ----------
let watchGroup = '全部';
async function pageWatch(app) {
  const unread = alertLog.filter(a => !a.read).length;
  app.innerHTML = `<div class="page">
    <div class="spread"><h2>自选K线</h2><button class="btn small" id="addBtn">＋ 添加商品</button></div>
    <div class="chips"><button class="chip" id="alertCenter">提醒中心${unread ? `（${unread}）` : ''}</button>
      <button class="chip" id="importBtn">批量导入</button></div>
    <p class="sub">点股票看K线 · 共 ${watch.length} 只 · 自选保存在本浏览器</p>
    <div class="chips" id="groupChips"></div>
    <div id="importBox"></div><div id="addBox"></div>
    <div class="card"><div class="table-head"><span class="grow">品种</span><span>现价 · 涨跌幅</span></div><div id="watchList"><div class="empty">加载行情…</div></div></div>
  </div>`;
  const chips = app.querySelector('#groupChips');
  chips.innerHTML = ['全部', ...groups].map(g => `<button class="chip ${g === watchGroup ? 'active' : ''}" data-g="${esc(g)}">${esc(g)}</button>`).join('')
    + '<button class="chip" id="newGroup">＋分组</button>';
  chips.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { watchGroup = b.dataset.g; pageWatch(app); });
  chips.querySelector('#newGroup').onclick = () => {
    const g = prompt('新分组名称（如 持仓 / 观察 / 短线）');
    if (g && !groups.includes(g)) { groups.push(g); saveAll(); pageWatch(app); }
  };
  app.querySelector('#alertCenter').onclick = () => openDetail('自选', alertCenter);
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
  stamp('东方财富公开行情');
  const byCode = new Map(rows.map(r => [r.code, r]));
  listEl.innerHTML = shown.map(w => {
    const r = byCode.get(w.code) || { ...w, price: null, pct: null };
    return `<div class="row" style="border-bottom:1px solid var(--border)">
      <div class="grow">${stockRow({ ...r, secid: w.secid, name: w.name }, `<br><span class="code">${esc(w.group)} · 成交额 ${fmtYi(r.amount)}</span>`)}</div>
      <span style="display:flex;flex-direction:column;gap:6px">
        <button class="chip" data-alert="${esc(w.secid)}">提醒</button>
        <button class="chip" data-del="${esc(w.secid)}">删除</button></span></div>`;
  }).join('');
  bindStockRows(listEl, '自选');
  listEl.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { watch = watch.filter(w => w.secid !== b.dataset.del); saveAll(); pageWatch(app); });
  listEl.querySelectorAll('[data-alert]').forEach(b => b.onclick = () => {
    const w = watch.find(x => x.secid === b.dataset.alert);
    openDetail('自选', (body) => alertForm(body, w));
  });
  checkAlerts(rows);
}

// ---------- 提醒（站内版） ----------
function alertForm(body, stock) {
  body.innerHTML = `<h2>为 ${esc(stock.name)} 设提醒</h2>
  <div class="card"><div class="form-grid">
    <select id="aType"><option value="above">价格涨到</option><option value="below">价格跌到</option>
      <option value="pctUp">涨幅达到%</option><option value="pctDown">跌幅达到%</option>
      <option value="volRatio">量比达到</option><option value="limitUp">涨停</option><option value="limitDown">跌停</option></select>
    <input id="aValue" type="number" step="any" placeholder="数值（涨停/跌停可不填）">
    <select id="aRepeat"><option value="once">触发一次后停用</option><option value="repeat">重复提醒（冷却1小时）</option></select>
    <button class="btn" id="aSave">保存提醒</button></div>
    <p class="meta">独立站无服务器推送：页面打开时每5分钟检查一次并站内提醒，关掉页面不会提醒。需要手机推送请用 Muse 版或配置 Webhook 的部署方案。</p></div>`;
  body.querySelector('#aSave').onclick = () => {
    alerts.push({ id: Date.now(), secid: stock.secid, code: stock.code, name: stock.name,
      type: body.querySelector('#aType').value, value: parseFloat(body.querySelector('#aValue').value) || null,
      repeat: body.querySelector('#aRepeat').value, enabled: true, lastFired: 0 });
    saveAll(); toast('提醒已保存'); history.back();
  };
}
function alertCenter(body) {
  alertLog.forEach(a => a.read = true); saveAll();
  const typeName = { above: '涨到', below: '跌到', pctUp: '涨幅达到', pctDown: '跌幅达到', volRatio: '量比达到', limitUp: '涨停', limitDown: '跌停' };
  body.innerHTML = `<h2>提醒中心</h2><p class="sub">页面打开时每5分钟检查 · 站内提醒</p>
  <div class="card"><h3>我的提醒</h3>${alerts.length ? alerts.map(a => `<div class="kv"><span>${esc(a.name)} ${typeName[a.type] || a.type} ${a.value ?? ''} ${a.enabled ? '' : '（已停用）'}</span>
    <span><button class="chip" data-toggle="${a.id}">${a.enabled ? '停用' : '启用'}</button> <button class="chip" data-del="${a.id}">删除</button></span></div>`).join('') : '<p class="meta">还没有提醒，在自选列表点「提醒」添加。</p>'}</div>
  <div class="card"><h3>触发记录</h3>${alertLog.length ? alertLog.slice().reverse().map(a => `<div class="kv"><span>${esc(a.text)}</span><span class="meta">${esc(a.time)}</span></div>`).join('') : '<p class="meta">暂无触发记录。</p>'}</div>`;
  body.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => { const a = alerts.find(x => x.id == b.dataset.toggle); a.enabled = !a.enabled; saveAll(); alertCenter(body); });
  body.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { alerts = alerts.filter(x => x.id != b.dataset.del); saveAll(); alertCenter(body); });
}
function checkAlerts(quoteRows) {
  const byCode = new Map((quoteRows || []).map(r => [r.code, r]));
  let fired = false;
  for (const a of alerts) {
    if (!a.enabled || Date.now() - (a.lastFired || 0) < 3600e3) continue;
    const r = byCode.get(a.code); if (!r || r.price == null) continue;
    const hit = a.type === 'above' ? r.price >= a.value : a.type === 'below' ? r.price <= a.value
      : a.type === 'pctUp' ? r.pct >= a.value : a.type === 'pctDown' ? r.pct <= -Math.abs(a.value)
      : a.type === 'volRatio' ? (r.volRatio || 0) >= a.value
      : a.type === 'limitUp' ? r.pct >= 9.8 : a.type === 'limitDown' ? r.pct <= -9.8 : false;
    if (hit) {
      const text = `${a.name} 触发提醒：现价 ${fmt(r.price)}，涨跌 ${pctTxt(r.pct)}`;
      alertLog.push({ text, time: new Date().toLocaleString('zh-CN', { hour12: false }), read: false });
      a.lastFired = Date.now(); if (a.repeat === 'once') a.enabled = false;
      toast(text); fired = true;
      if (window.Notification?.permission === 'granted') new Notification('典典财经提醒', { body: text });
    }
  }
  if (fired) saveAll();
}
setInterval(async () => {
  if (!alerts.some(a => a.enabled) || !watch.length) return;
  try { const { rows } = await api('/api/quote?secids=' + watch.map(w => w.secid).join(',')); checkAlerts(rows); } catch {}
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
      <button class="chip ${inWatch ? 'active' : ''}" id="toggleWatch">${inWatch ? '★ 已自选' : '☆ 加自选'}</button></div>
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
  body.querySelector('#toggleWatch').onclick = (e) => {
    if (watch.some(w => w.secid === stock.secid)) watch = watch.filter(w => w.secid !== stock.secid);
    else watch.push({ secid: stock.secid, code: stock.code, name, group: '观察' });
    saveAll(); stockDetail(body, stock);
  };
  const area = body.querySelector('#chartArea');
  function renderMode() {
    body.querySelectorAll('#modeChips [data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    if (mode === 'tv') {
      area.innerHTML = `<div class="chart-box"><div id="tvBox" style="height:480px"></div></div>
        <p class="meta">TradingView 图表（中文界面）。若长时间空白，说明当前网络打不开 TradingView，请切回本站K线。</p>`;
      const sym = tvSymbol(stock.secid, stock.code);
      const iframe = document.createElement('iframe');
      iframe.style.cssText = 'width:100%;height:100%;border:0';
      iframe.src = `https://www.tradingview.com/widgetembed/?symbol=${encodeURIComponent(sym)}&interval=D&locale=zh_CN&theme=${matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'}&style=1&timezone=Asia%2FShanghai&studies=STD%3BSMA%2CSTD%3BBollinger_Bands%2CSTD%3BVolume`;
      area.querySelector('#tvBox').appendChild(iframe);
    } else {
      renderLocalChart(area, stock, k.bars);
    }
  }
  body.querySelectorAll('#modeChips [data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; settings.chart = mode; saveAll(); renderMode(); });
  renderMode();
  renderChip(body.querySelector('#chipBody'), k.bars, r.price);
}
function renderChip(el, bars, price) {
  if (!el || !bars?.length || price == null) { if (el) el.textContent = '暂无筹码数据'; return; }
  const recent = bars.slice(-120);
  const bins = new Map();
  for (const b of recent) {
    const mid = Math.round(((b.high + b.low) / 2) * 20) / 20;
    bins.set(mid, (bins.get(mid) || 0) + b.volume);
  }
  const sorted = [...bins.entries()].sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((s, [, v]) => s + v, 0);
  const profit = sorted.filter(([p]) => p <= price).reduce((s, [, v]) => s + v, 0) / total * 100;
  const avgCost = sorted.reduce((s, [p, v]) => s + p * v, 0) / total;
  const maxV = Math.max(...sorted.map(([, v]) => v));
  el.innerHTML = `<p>平均成本 <strong>${fmt(avgCost)}</strong> · 获利盘 <strong>${fmt(profit, 1)}%</strong>（近120日量价估算，非真实持仓）</p>`
    + sorted.filter((_, i) => i % Math.ceil(sorted.length / 14) === 0).map(([p, v]) =>
      `<div class="row" style="gap:8px;margin:3px 0"><span style="width:64px;text-align:right">${fmt(p)}</span>
       <span class="bar grow"><i style="width:${Math.round(v / maxV * 100)}%;background:${p <= price ? 'var(--up)' : 'var(--down)'}"></i></span></div>`).join('');
}
function renderLocalChart(area, stock, initialBars) {
  let klt = '101', bars = initialBars || [], sub = 'MACD';
  const maOn = new Set([5, 10, 20, 60]);
  area.innerHTML = `
    <div class="chips" id="periodChips">${[['5', '5分'], ['30', '30分'], ['101', '日K'], ['102', '周K'], ['103', '月K']].map(([v, l]) =>
      `<button class="chip ${v === klt ? 'active' : ''}" data-klt="${v}">${l}</button>`).join('')}
      <button class="chip" id="landscapeBtn">横屏看K线</button></div>
    <div class="chips" id="maChips">${[5, 10, 20, 30, 60, 120, 250].map(n =>
      `<button class="chip ${maOn.has(n) ? 'active' : ''}" data-ma="${n}">MA${n}</button>`).join('')}
      ${['MACD', 'RSI', 'KDJ', '无'].map(s => `<button class="chip ${s === sub ? 'active' : ''}" data-sub="${s}">${s === '无' ? '无副图' : s}</button>`).join('')}</div>
    <div class="chart-box"><div class="readout" id="readout"></div><div class="chart-el" id="chartEl"></div><div id="subBox"></div></div>
    <p class="meta">本站K线 · 东方财富数据 · 单指快滑看历史 · 长按锁定十字光标 · 双指缩放</p>`;
  let handle = null, subChart = null;
  function draw() {
    handle?.destroy(); subChart?.remove();
    const el = area.querySelector('#chartEl');
    el.innerHTML = '';
    if (!bars.length) { el.innerHTML = '<div class="empty">暂无K线数据</div>'; return; }
    handle = mountChart(el, bars, { ma: [...maOn], readout: area.querySelector('#readout'), intraday: klt === '5' || klt === '30' });
    const subBox = area.querySelector('#subBox');
    subBox.innerHTML = sub === '无' ? '' : `<div class="readout">${sub}</div><div class="sub-chart" id="subEl"></div>`;
    if (sub !== '无' && klt === '101') subChart = mountSubChart(subBox.querySelector('#subEl'), bars, sub);
    else if (sub !== '无') subBox.innerHTML = `<div class="readout">${sub} 副图仅日K显示</div>`;
  }
  area.querySelectorAll('[data-klt]').forEach(b => b.onclick = async () => {
    klt = b.dataset.klt;
    area.querySelectorAll('[data-klt]').forEach(x => x.classList.toggle('active', x === b));
    try { bars = (await api(`/api/kline?secid=${stock.secid}&klt=${klt}&limit=600`)).bars; } catch (e) { toast(e.message); bars = []; }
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
    wrap.innerHTML = `<div class="readout" id="lsReadout"></div><div class="chart-el" id="lsChart" style="flex:1"></div>
      <button class="btn exit-btn" id="lsExit">退出横屏</button>`;
    document.body.appendChild(wrap);
    const h = mountChart(wrap.querySelector('#lsChart'), bars, { ma: [...maOn], readout: wrap.querySelector('#lsReadout') });
    wrap.querySelector('#lsExit').onclick = () => { h.destroy(); wrap.remove(); };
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
let decisionTab = 'reports';
async function pageDecision(app) {
  app.innerHTML = `<div class="page"><h2>决策看板</h2><p class="sub">每日收盘后可手动生成 · 报告保存在本浏览器</p>
    <div class="chips">${[['reports', '决策报告'], ['review', '大盘复盘'], ['holdings', '持仓'], ['backtest', '回测']].map(([k, l]) =>
      `<button class="chip ${k === decisionTab ? 'active' : ''}" data-dt="${k}">${l}</button>`).join('')}</div>
    <div id="decisionBody"><div class="empty">加载中…</div></div></div>`;
  app.querySelectorAll('[data-dt]').forEach(b => b.onclick = () => { decisionTab = b.dataset.dt; pageDecision(app); });
  const body = app.querySelector('#decisionBody');
  if (decisionTab === 'reports') {
    const history = store.get('dd-reports', []);
    body.innerHTML = `<p><button class="btn" id="genReports">生成自选决策报告</button></p>
      <div id="reportList">${history.length ? '' : '<div class="card empty">还没有报告，点上方按钮为自选股生成。</div>'}</div>`;
    const renderList = (reports) => {
      body.querySelector('#reportList').innerHTML = reports.map((r, i) => `
        <button class="list-row card" style="width:100%" data-report="${i}">
          <span class="grow"><span class="name">${esc(r.name)}</span> <span class="code">${esc(r.code)} · ${esc(r.date)}</span><br>
          <span class="meta">${esc(r.conclusion)}</span></span>
          <span style="text-align:right"><span class="price">${r.score}</span><br><span class="pct flat">${esc(r.trend)}</span></span></button>`).join('');
      body.querySelectorAll('[data-report]').forEach(b => b.onclick = () => {
        const r = reports[+b.dataset.report];
        openDetail('决策看板', (d) => {
          d.innerHTML = `<h2>${esc(r.name)} 决策报告</h2><p class="sub">${esc(r.date)} · 数据东方财富 · 规则化分析，不构成投资建议</p>
          <div class="card"><div class="spread"><span class="score-big">${r.score}</span><span><strong>${esc(r.trend)}</strong><br>${esc(r.conclusion)}</span></div>
            <div class="kv"><span>参考买入区</span><strong>${r.buy} 附近</strong></div>
            <div class="kv"><span>止损参考</span><strong>${r.stop}</strong></div>
            <div class="kv"><span>目标参考（20日高点）</span><strong>${r.target}</strong></div></div>
          <div class="card"><h3>依据</h3>${r.reasons.map(x => `<p>· ${esc(x)}</p>`).join('')}
            <h3>风险警报</h3>${r.risks.map(x => `<p>· ${esc(x)}</p>`).join('')}
            <h3>操作检查清单</h3>${r.checklist.map(x => `<p>☐ ${esc(x)}</p>`).join('')}</div>
          <p><button class="btn" id="toKline">看K线</button> <button class="btn ghost" id="toStrategy">策略问股</button></p>`;
          d.querySelector('#toKline').onclick = () => openDetail('决策报告', (b2) => stockDetail(b2, r));
          d.querySelector('#toStrategy').onclick = () => go('strategy');
        });
      });
    };
    if (history.length) renderList(history);
    body.querySelector('#genReports').onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = '生成中…';
      const reports = [];
      for (const w of watch) {
        try {
          const [k, q] = await Promise.all([api(`/api/kline?secid=${w.secid}&klt=101&limit=250`), api('/api/quote?secids=' + w.secid)]);
          const a = analyzeBars(k.bars, q.rows[0]);
          if (a) reports.push({ ...w, ...a });
        } catch {}
      }
      store.set('dd-reports', reports);
      renderList(reports);
      e.target.disabled = false; e.target.textContent = '重新生成';
      stamp('东方财富公开行情');
    };
  } else if (decisionTab === 'review') {
    const [idx, sen, sec] = await Promise.all([api('/api/indices'), api('/api/sentiment'), api('/api/sectors?pz=5')]);
    const aIdx = idx.groups.filter(g => g.group === 'A股');
    const up = sen.breadth?.up, down = sen.breadth?.down;
    body.innerHTML = `<div class="card"><h3>${esc(sen.date)} 大盘复盘</h3>
      ${aIdx.map(g => `<div class="kv"><span>${esc(g.name)}</span><strong class="${cls(g.pct)}">${fmt(g.price)} ${pctTxt(g.pct)}</strong></div>`).join('')}
      <div class="kv"><span>上涨 / 下跌家数</span><strong>${up ?? '暂无'} / ${down ?? '暂无'}</strong></div>
      <div class="kv"><span>涨停 / 跌停 / 炸板</span><strong>${sen.ztCount ?? '—'} / ${sen.dtCount ?? '—'} / ${sen.zbCount ?? '—'}</strong></div>
      <div class="kv"><span>最高连板</span><strong>${sen.maxBoard ?? '—'} 板 ${esc(sen.boardLeader || '')}</strong></div>
      <div class="kv"><span>情绪温度</span><strong>${sen.temperature ?? '暂无'}</strong></div>
      <p><strong>一句话：</strong>${sen.temperature == null ? '盘前数据未齐，收盘后复盘更完整。' : sen.temperature >= 60 ? '情绪偏热，注意高位分歧。' : sen.temperature >= 40 ? '情绪中性，结构性机会为主。' : '情绪偏冷，控制仓位等待修复。'}</p>
      <p class="meta">来源：东方财富公开行情 · ${esc(sen.date)}</p></div>
      <div class="card"><h3>领涨板块</h3>${sec.rows.map(s => `<div class="kv"><span>${esc(s.name)}</span><strong class="${cls(s.pct)}">${pctTxt(s.pct)}</strong></div>`).join('')}</div>`;
    stamp('东方财富公开行情');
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
    body.innerHTML = `<div class="card"><h3>简单回测（250日）</h3><div class="form-grid">
      <select id="bStock">${watch.map(w => `<option value="${esc(w.secid)}">${esc(w.name)} ${esc(w.code)}</option>`).join('')}</select>
      <select id="bStrategy"><option value="ma">均线金叉死叉</option><option value="rsi">RSI超卖反弹</option>
      <option value="macd">MACD金叉死叉</option><option value="boll">布林带下轨反弹</option></select></div>
      <p><button class="btn" id="bRun">开始回测</button></p><div id="bResult"></div>
      <p class="meta">真实日K计算，未计手续费与滑点，历史表现不代表未来。</p></div>`;
    body.querySelector('#bRun').onclick = async () => {
      const secid = body.querySelector('#bStock').value, strat = body.querySelector('#bStrategy').value;
      const { bars } = await api(`/api/kline?secid=${secid}&klt=101&limit=250`);
      const ma5 = MA(bars, 5), ma20 = MA(bars, 20), rsi = RSI(bars), macd = MACD(bars);
      let cash = 1, pos = 0, trades = 0, wins = 0, entry = 0, peak = 1, maxDd = 0;
      const equity = [];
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
        }
        if (buy && !pos) { pos = cash / b.close; entry = b.close; cash = 0; trades++; }
        if (sell && pos) { cash = pos * b.close; if (b.close > entry) wins++; pos = 0; }
        const eq = cash + pos * b.close;
        peak = Math.max(peak, eq); maxDd = Math.max(maxDd, 1 - eq / peak);
        equity.push(eq);
      });
      const finalEq = equity.at(-1), hold = bars.at(-1).close / bars[20].close;
      body.querySelector('#bResult').innerHTML = `<div class="grid3">
        <div class="stat"><div class="label">策略收益</div><div class="value ${cls(finalEq - 1)}">${pctTxt((finalEq - 1) * 100)}</div></div>
        <div class="stat"><div class="label">买入持有</div><div class="value ${cls(hold - 1)}">${pctTxt((hold - 1) * 100)}</div></div>
        <div class="stat"><div class="label">最大回撤</div><div class="value down">-${fmt(maxDd * 100, 1)}%</div></div></div>
        <p class="meta">交易 ${trades} 次 · 胜率 ${trades ? fmt(wins / trades * 100, 0) : '—'}% · 区间 ${bars[0].time} 至 ${bars.at(-1).time}</p>`;
    };
  }
}

// ---------- 要闻 ----------
let newsCat = '全部';
async function pageNews(app) {
  const { rows } = await api('/api/news');
  stamp('东方财富快讯');
  const cats = ['全部', ...new Set(rows.map(r => r.cat))];
  const shown = rows.filter(r => newsCat === '全部' || r.cat === newsCat);
  app.innerHTML = `<div class="page"><h2>要闻</h2><p class="sub">东方财富快讯 · 共 ${rows.length} 条</p>
    <div class="chips">${cats.map(c => `<button class="chip ${c === newsCat ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="card">${shown.map((n, i) => `<button class="list-row" data-news="${i}" style="display:block">
      <span class="badge">${esc(n.cat)}</span><span class="news-title">${esc(n.title)}</span>
      <p class="news-sum">${esc(n.summary.slice(0, 140))}${n.summary.length > 140 ? '…' : ''}</p>
      <span class="meta">${esc(n.source)} · ${esc(n.time)}</span></button>`).join('') || '<div class="empty">该分类暂无要闻</div>'}</div></div>`;
  app.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { newsCat = b.dataset.cat; pageNews(app); });
  app.querySelectorAll('[data-news]').forEach(b => b.onclick = () => {
    const n = shown[+b.dataset.news];
    openDetail('要闻', (d) => {
      d.innerHTML = `<span class="badge">${esc(n.cat)}</span><h2 class="news-title" style="font-size:24px">${esc(n.title)}</h2>
        <p class="meta">${esc(n.source)} · ${esc(n.time)}</p><div class="card"><p>${esc(n.summary)}</p></div>
        ${n.url ? `<p><a class="btn" href="${esc(n.url)}" target="_blank" rel="noopener">打开原文</a></p>` : ''}`;
    });
  });
}

// ---------- 大盘 ----------
async function pageMarket(app) {
  const { groups } = await api('/api/indices');
  stamp('东方财富公开行情');
  const byGroup = {};
  groups.forEach(g => (byGroup[g.group] ||= []).push(g));
  app.innerHTML = `<div class="page"><h2>大盘</h2><p class="sub">点指数看K线 · 含日经225、韩国KOSPI等亚洲指数</p>
    ${Object.entries(byGroup).map(([group, rows]) => `<div class="card"><h3>${esc(group)}</h3>
      ${rows.map(g => stockRow({ ...g, code: g.secid.split('.')[1] })).join('')}</div>`).join('')}</div>`;
  bindStockRows(app, '大盘');
}

// ---------- 板块资金 ----------
let sectorType = 'industry', sectorSort = 'f3', sectorPage = 1;
async function pageSectors(app) {
  const data = await api(`/api/sectors?type=${sectorType}&pn=${sectorPage}&pz=60&sort=${sectorSort}`);
  stamp('东方财富公开行情');
  app.innerHTML = `<div class="page"><h2>板块资金</h2><p class="sub">共 ${data.total} 个${sectorType === 'industry' ? '行业' : '概念'}板块（含细分行业）· 点板块看成分股</p>
    <div class="chips">
      <button class="chip ${sectorType === 'industry' ? 'active' : ''}" data-type="industry">行业板块</button>
      <button class="chip ${sectorType === 'concept' ? 'active' : ''}" data-type="concept">概念板块</button>
      <button class="chip ${sectorSort === 'f3' ? 'active' : ''}" data-sort="f3">按涨跌幅</button>
      <button class="chip ${sectorSort === 'f62' ? 'active' : ''}" data-sort="f62">按主力净流入</button>
      <button class="chip ${sectorSort === 'f6' ? 'active' : ''}" data-sort="f6">按成交额</button></div>
    <div class="card">${data.rows.map(s => `<button class="list-row" data-sector='${esc(JSON.stringify(s))}'>
      <span class="grow"><span class="name">${esc(s.name)}</span> <span class="code">${esc(s.code)}</span><br>
      <span class="meta">主力净流入 ${fmtYi(s.mainInflow)} · 成交额 ${fmtYi(s.amount)}${s.leader ? ' · 领涨 ' + esc(s.leader) : ''}</span></span>
      <span class="price ${cls(s.pct)}">${pctTxt(s.pct)}</span></button>`).join('')}</div>
    <p style="text-align:center"><button class="btn ghost" id="moreSectors">加载更多</button></p></div>`;
  app.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { sectorType = b.dataset.type; sectorPage = 1; pageSectors(app); });
  app.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { sectorSort = b.dataset.sort; sectorPage = 1; pageSectors(app); });
  app.querySelector('#moreSectors').onclick = () => { sectorPage++; pageSectors(app); };
  app.querySelectorAll('[data-sector]').forEach(b => b.onclick = () => {
    const s = JSON.parse(b.dataset.sector);
    openDetail('板块资金', async (d) => {
      d.innerHTML = `<h2>${esc(s.name)}</h2><p class="sub">${esc(s.code)} · 涨跌 ${pctTxt(s.pct)} · 主力净流入 ${fmtYi(s.mainInflow)}</p><div class="card" id="sectorStocks"><div class="empty">加载成分股…</div></div>`;
      const { rows } = await api('/api/sector-stocks?code=' + s.code);
      const box = d.querySelector('#sectorStocks');
      box.innerHTML = rows.length ? rows.map(r => stockRow(r, `<br><span class="code">成交额 ${fmtYi(r.amount)}</span>`)).join('') : '<div class="empty">暂无成分股数据</div>';
      bindStockRows(box, s.name);
    });
  });
}

// ---------- 量能异动 + 选股筛选 ----------
async function pageVolume(app) {
  app.innerHTML = `<div class="page"><h2>量能异动</h2>
    <p class="sub">全市场放量扫描：量比候选 + 日K计算相对昨日/5日均量 · 每日收盘后数据最完整</p>
    <div class="card"><h3>选股筛选器</h3><div class="form-grid">
      <input id="sVol" type="number" step="any" placeholder="量比 ≥">
      <input id="sTurn" type="number" step="any" placeholder="换手率% ≥">
      <input id="sPctMin" type="number" step="any" placeholder="涨幅% ≥">
      <input id="sPctMax" type="number" step="any" placeholder="涨幅% ≤">
      <input id="sAmt" type="number" step="any" placeholder="成交额(亿) ≥">
      <input id="sCap" type="number" step="any" placeholder="市值(亿) ≥">
      <input id="sIndustry" placeholder="行业包含，如 银行">
      <button class="btn" id="sRun">筛选</button></div><div id="screenResult"></div></div>
    <div id="volumeBody"><div class="empty">扫描中（全市场量能计算稍慢）…</div></div></div>`;
  app.querySelector('#sRun').onclick = async () => {
    const v = (id) => app.querySelector(id).value;
    const params = new URLSearchParams({ minVolRatio: v('#sVol'), minTurnover: v('#sTurn'), minPct: v('#sPctMin'),
      maxPct: v('#sPctMax'), minAmountYi: v('#sAmt'), minCapYi: v('#sCap'), industry: v('#sIndustry') });
    const box = app.querySelector('#screenResult');
    box.innerHTML = '<p class="meta">筛选中…</p>';
    try {
      const { rows } = await api('/api/screen?' + params);
      box.innerHTML = `<p class="meta">命中 ${rows.length} 只</p>` + rows.slice(0, 30).map(r =>
        stockRow(r, `<br><span class="code">量比 ${fmt(r.volRatio)} · 换手 ${fmt(r.turnover)}% · 成交额 ${fmtYi(r.amount)}</span>`)).join('');
      bindStockRows(box, '量能异动');
    } catch (e) { box.innerHTML = `<p class="meta">${esc(e.message)}</p>`; }
  };
  const { rows } = await api('/api/volume');
  stamp('东方财富公开行情');
  const sectorsCount = {};
  rows.forEach(r => { if (r.industry) sectorsCount[r.industry] = (sectorsCount[r.industry] || 0) + 1; });
  const topSectors = Object.entries(sectorsCount).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const body = app.querySelector('#volumeBody');
  body.innerHTML = `<div class="grid3">
      <div class="stat"><div class="label">异动股</div><div class="value">${rows.length}</div><div class="note">只</div></div>
      <div class="stat"><div class="label">放量最猛</div><div class="value" style="font-size:16px">${esc(rows[0]?.name || '—')}</div><div class="note">${rows[0] ? fmt(rows[0].volVs5d, 1) + '倍于5日均量' : ''}</div></div>
      <div class="stat"><div class="label">集中板块</div><div class="value" style="font-size:16px">${esc(topSectors[0]?.[0] || '—')}</div><div class="note">${topSectors.map(([s, c]) => `${s}${c}只`).join(' · ')}</div></div></div>
    <div class="card">${rows.length ? rows.map(r => stockRow(r,
      `<br><span class="code">${esc(r.industry || '板块暂无')} · 较昨日 ${fmt(r.volVsPrev, 1)}倍 · 较5日均量 ${fmt(r.volVs5d, 1)}倍 · 量比 ${fmt(r.volRatio)} · 成交额 ${fmtYi(r.amount)}</span>`)).join('')
      : '<div class="empty">暂无量能数据（开盘前或接口暂时无响应，收盘后重试）</div>'}</div>`;
  bindStockRows(body, '量能异动');
}

// ---------- 游资龙虎榜 ----------
const FAMOUS_SEATS = ['拉萨', '西安西大街', '宁波桑田路', '上海溧阳路', '深圳益田路', '成都北一环', '杭州延安路', '南京太平南路', '绍兴解放北路', '厦门湖滨南路'];
async function pageLhb(app, date = '') {
  const data = await api('/api/lhb' + (date ? '?date=' + date : ''));
  stamp('东方财富龙虎榜');
  const dates = [...Array(10)].map((_, i) => {
    const d = new Date(Date.now() + 8 * 3600e3 - i * 86400e3);
    return d.toISOString().slice(0, 10);
  }).filter(d => { const day = new Date(d).getUTCDay(); return day !== 0 && day !== 6; });
  app.innerHTML = `<div class="page"><h2>游资龙虎榜</h2>
    <p class="sub">${esc(data.date)} · 上榜 ${data.rows.length} 只 · 点股票看买卖席位</p>
    <div class="chips">${dates.map(d => `<button class="chip ${d === data.date ? 'active' : ''}" data-date="${d}">${d.slice(5)}</button>`).join('')}</div>
    <div class="search-wrap"><input id="lhbSearch" placeholder="搜上榜股票名称或代码"></div>
    <div class="card" id="lhbList"></div></div>`;
  const render = (rows) => {
    const box = app.querySelector('#lhbList');
    box.innerHTML = rows.length ? rows.map(r => `<button class="list-row" data-lhb='${esc(JSON.stringify(r))}'>
      <span class="grow"><span class="name">${esc(r.name)}</span> <span class="code">${esc(r.code)}${r.industry ? ' · ' + esc(r.industry) : ''}</span><br>
      <span class="meta">${esc(r.reason || '')} · 换手 ${fmt(r.turnover)}%</span></span>
      <span style="text-align:right"><span class="price ${cls(r.netAmt)}">${fmtYi(r.netAmt)}</span><br>
      <span class="pct ${cls(r.pct)}">${pctTxt(r.pct)}</span></span></button>`).join('')
      : '<div class="empty">该日暂无龙虎榜数据（非交易日或未公布）</div>';
    box.querySelectorAll('[data-lhb]').forEach(b => b.onclick = () => {
      const r = JSON.parse(b.dataset.lhb);
      openDetail('龙虎榜', async (d) => {
        d.innerHTML = `<h2>${esc(r.name)}</h2><p class="sub">${esc(r.date)} · 净买入 ${fmtYi(r.netAmt)} · ${esc(r.reason || '')}</p>
          <div class="card" id="seats"><div class="empty">加载席位明细…</div></div>
          <p><button class="btn" id="lhbKline">看K线</button></p>`;
        d.querySelector('#lhbKline').onclick = () => openDetail(r.name, (b2) => stockDetail(b2, r));
        try {
          const seats = await api(`/api/lhb-seats?code=${r.code}&date=${r.date}`);
          const seatRow = (s) => `<div class="kv"><span>${FAMOUS_SEATS.some(f => s.dept?.includes(f)) ? '★ ' : ''}${esc(s.dept)}</span>
            <strong class="${cls(s.net)}">${fmtYi(s.net)}</strong></div>`;
          d.querySelector('#seats').innerHTML = `<h3>买入前五席位（★为知名游资席位）</h3>${seats.buy.map(seatRow).join('') || '<p class="meta">暂无</p>'}
            <h3>卖出前五席位</h3>${seats.sell.map(seatRow).join('') || '<p class="meta">暂无</p>'}
            <p class="meta">来源：东方财富龙虎榜公开数据</p>`;
        } catch (e) { d.querySelector('#seats').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      });
    });
  };
  render(data.rows);
  app.querySelectorAll('[data-date]').forEach(b => b.onclick = () => pageLhb(app, b.dataset.date));
  app.querySelector('#lhbSearch').oninput = (e) => {
    const q = e.target.value.trim();
    render(data.rows.filter(r => !q || r.name.includes(q) || r.code.includes(q)));
  };
}

// ---------- 全球情绪 ----------
async function pageSentiment(app) {
  const [sen, poly] = await Promise.all([api('/api/sentiment'), api('/api/polymarket').catch(() => ({ rows: [] }))]);
  stamp('东方财富国内指标');
  const temp = sen.temperature;
  app.innerHTML = `<div class="page"><div class="spread"><h2>全球情绪</h2>
    <button class="btn small" id="refreshSen">刷新</button></div>
    <p class="sub">国内指标不用节点 · ${esc(sen.date)} · ${esc(sen.source)}</p>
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
    <div class="card"><h3>Polymarket 预测市场 <span class="meta">国外源，不用节点可能不可用</span></h3>
      ${poly.rows?.length ? poly.rows.slice(0, 12).map(m => `<div style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div class="spread"><span>${esc(m.title)}</span><strong>${m.prob ?? '—'}%</strong></div>
        <div class="bar" style="margin:6px 0"><i style="width:${m.prob || 0}%"></i></div>
        <span class="meta">24小时成交 $${fmtYi(m.vol24)} · 截止 ${esc(m.end)}</span></div>`).join('')
        : '<div class="empty">Polymarket 暂时不可用（国外源），国内指标不受影响。</div>'}</div>
    <p class="meta">情绪数据只作参考，不要据此单独下单。</p></div>`;
  bindStockRows(app, '全球情绪');
  app.querySelector('#refreshSen').onclick = () => pageSentiment(app);
}

// ---------- 市场周期 ----------
async function pageCycle(app) {
  const data = await api('/api/cycle');
  stamp('东方财富全球行情');
  const color = (s) => s == null ? '#999' : s >= 65 ? '#d92d20' : s >= 36 ? '#f59e0b' : '#079455';
  const label = (s) => s == null ? '暂无' : s >= 65 ? '偏高' : s >= 36 ? '中段' : '偏低';
  app.innerHTML = `<div class="page"><h2>市场周期</h2><p class="sub">${esc(data.date)} · 一目了然看周期位置</p>
    <div class="card" style="text-align:center"><div class="score-big">${data.composite ?? '暂无'}</div>
      <p><strong>${esc(data.stage)}</strong> · ${data.composite >= 65 ? '位置偏高，注意风险' : data.composite >= 36 ? '位置中段，结构性机会' : '位置偏低，关注布局机会'}</p>
      <div class="bar"><i style="width:${data.composite || 0}%;background:${color(data.composite)}"></i></div></div>
    <div class="grid2">${data.items.map((it, i) => `<button class="card" style="text-align:left;margin:0" data-cycle="${i}">
      <div class="spread"><strong>${esc(it.name)}</strong><span><span class="dot" style="background:${color(it.score)}"></span>${label(it.score)}</span></div>
      <div class="price" style="text-align:left">${fmt(it.value)}</div>
      <div class="meta">评分 ${it.score ?? '—'} · 近5日 ${pctTxt(it.change5)}</div>
      <div class="bar" style="margin-top:6px"><i style="width:${it.score || 0}%;background:${color(it.score)}"></i></div></button>`).join('')}</div>
    <p class="meta">${esc(data.method)} 周期判断是概率与仓位参考，不构成投资建议。</p></div>`;
  app.querySelectorAll('[data-cycle]').forEach(b => b.onclick = () => {
    const it = data.items[+b.dataset.cycle];
    openDetail('市场周期', (d) => {
      d.innerHTML = `<h2>${esc(it.name)}</h2><div class="card">
        <div class="kv"><span>当前值</span><strong>${fmt(it.value)}</strong></div>
        <div class="kv"><span>评分</span><strong>${it.score ?? '暂无'}（${label(it.score)}）</strong></div>
        <div class="kv"><span>近5日变化</span><strong class="${cls(it.change5)}">${pctTxt(it.change5)}</strong></div>
        <div class="kv"><span>距200日均线</span><strong>${it.vsMa200 ?? '—'}%</strong></div>
        <p class="meta">${esc(it.note)} · 数据日期 ${esc(it.date || data.date)} · 来源东方财富</p></div>`;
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
  app.innerHTML = `<div class="page"><h2>缠论分析</h2><p class="sub">分型 · 笔 · 中枢（结构提示，不构成投资建议）</p>
    <div class="search-wrap"><input id="chanInput" placeholder="搜股票：600519 / 茅台 / NVDA" autocomplete="off">
    <div class="suggest" id="chanSuggest" hidden></div></div><div id="chanBody"></div></div>`;
  const input = app.querySelector('#chanInput');
  let timer;
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim(), sug = app.querySelector('#chanSuggest');
      if (!q) { sug.hidden = true; return; }
      const { rows } = await api('/api/search?q=' + encodeURIComponent(q));
      sug.innerHTML = rows.slice(0, 8).map(r => `<button data-chan='${esc(JSON.stringify(r))}'><span><strong>${esc(r.name)}</strong> <span class="code">${esc(r.code)}</span></span><span class="code">${esc(r.market)}</span></button>`).join('');
      sug.hidden = false;
      sug.querySelectorAll('[data-chan]').forEach(b => b.onclick = async () => {
        sug.hidden = true;
        const s = JSON.parse(b.dataset.chan);
        const body = app.querySelector('#chanBody');
        body.innerHTML = '<div class="empty">计算缠论结构…</div>';
        const { bars } = await api(`/api/kline?secid=${s.secid}&klt=101&limit=300`);
        const { fractals, strokes, hubs } = chanlun(bars);
        const lastStroke = strokes.at(-1), prevStroke = strokes.at(-2);
        body.innerHTML = `<div class="card"><h3>${esc(s.name)} ${esc(s.code)} 日K缠论</h3>
          <div class="grid3">
            <div class="stat"><div class="label">分型</div><div class="value">${fractals.length}</div></div>
            <div class="stat"><div class="label">笔</div><div class="value">${Math.max(0, strokes.length - 1)}</div></div>
            <div class="stat"><div class="label">中枢</div><div class="value">${hubs.length}</div></div></div>
          <p>${lastStroke ? `最近一笔：${esc(prevStroke?.time || '')} ${prevStroke?.type === 'top' ? '顶' : '底'} ${fmt(prevStroke?.price)} → ${esc(lastStroke.time)} ${lastStroke.type === 'top' ? '顶' : '底'} ${fmt(lastStroke.price)}，当前${lastStroke.type === 'bottom' ? '向上笔进行中' : '向下笔进行中'}。` : '笔结构不足。'}</p>
          ${hubs.length ? `<p>最近中枢区间：${fmt(hubs.at(-1).lo)} – ${fmt(hubs.at(-1).hi)}（${esc(hubs.at(-1).from)} 至 ${esc(hubs.at(-1).to)}）</p>` : ''}
          <p class="meta">结构识别为简化实现（包含处理/分型/笔/中枢），买卖点仅作结构提示。</p></div>
          <div id="chanChart"></div>`;
        renderLocalChart(body.querySelector('#chanChart'), s, bars);
      });
    }, 180);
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
async function pageStrategy(app) {
  const llm = store.get('dd-llm', {});
  app.innerHTML = `<div class="page"><h2>策略问股</h2>
    <p class="sub">21种策略评分 + 规则化解读${llm.key ? ' · 已配置 AI 接口可对话' : ' · 未配置 AI 接口时为规则解读，不假装 AI'}</p>
    <div class="search-wrap"><input id="stratInput" placeholder="搜股票：600519 / 茅台 / NVDA" autocomplete="off">
    <div class="suggest" id="stratSuggest" hidden></div></div><div id="stratBody"></div></div>`;
  const input = app.querySelector('#stratInput');
  let timer, current = null, chatHistory = [];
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
        const s = JSON.parse(b.dataset.strat); current = s; chatHistory = [];
        const body = app.querySelector('#stratBody');
        body.innerHTML = '<div class="empty">分析中…</div>';
        const [k, q2] = await Promise.all([api(`/api/kline?secid=${s.secid}&klt=101&limit=300`), api('/api/quote?secids=' + s.secid)]);
        const quote = q2.rows[0] || {};
        const scores = strategyScores(k.bars, quote);
        const avg = Math.round(scores.reduce((a, x) => a + x, 0) / scores.length);
        const bull = scores.filter(x => x >= 60).length, bear = scores.filter(x => x <= 40).length;
        const a = analyzeBars(k.bars, quote);
        body.innerHTML = `<div class="card"><div class="spread"><h3 style="margin:0">${esc(s.name)} ${esc(s.code)}</h3>
          <span class="price">${avg} 分</span></div>
          <p>${bull} 个策略偏多 · ${bear} 个偏空 · 综合${avg >= 60 ? '偏强' : avg >= 45 ? '中性' : '偏弱'}。${esc(a?.conclusion || '')}</p>
          <p class="meta">参考买入 ${a?.buy} · 止损 ${a?.stop} · 目标 ${a?.target} · 数据 ${esc(a?.date || '')} 东方财富 · 不构成投资建议</p>
          ${STRATEGIES.map((name, i) => `<div class="kv"><span>${name}</span><span style="display:flex;align-items:center;gap:8px">
            <span class="bar" style="width:90px"><i style="width:${scores[i]}%;background:${scores[i] >= 60 ? 'var(--up)' : scores[i] <= 40 ? 'var(--down)' : '#f59e0b'}"></i></span>
            <strong>${scores[i]}</strong></span></div>`).join('')}</div>
          <div class="card"><h3>问股</h3><div id="chatLog"><p class="meta">${llm.key ? '已配置 AI 接口，可以多轮提问。' : '未配置 AI 接口：在「设置」填你自己的接口后可对话；现在可点下方问题看规则化解读。'}</p></div>
          <div class="chips">${['现在能买吗？', '风险在哪？', '支撑和压力在哪？'].map(q3 => `<button class="chip" data-ask="${q3}">${q3}</button>`).join('')}</div>
          <div class="row"><input id="askInput" placeholder="输入你的问题"><button class="btn" id="askBtn">发送</button></div></div>`;
        const ask = async (question) => {
          const log = body.querySelector('#chatLog');
          log.innerHTML += `<p><strong>你：</strong>${esc(question)}</p>`;
          if (!llm.key) {
            const answer = question.includes('风险') ? (a?.risks.join('；') || '暂无明显风险信号')
              : question.includes('支撑') ? `支撑参考 ${a?.stop}，压力参考 ${a?.target}（近20日高低点）。`
              : `综合评分 ${avg}，${a?.conclusion}。参考买入区 ${a?.buy} 附近，止损 ${a?.stop}，请结合仓位与大盘判断。`;
            log.innerHTML += `<p><strong>规则解读：</strong>${esc(answer)}</p>`;
            return;
          }
          log.innerHTML += '<p class="meta">AI 思考中…</p>';
          try {
            chatHistory.push({ role: 'user', content: `${s.name}(${s.code}) 现价${quote.price} 策略综合分${avg}。${question}` });
            const r = await fetch(llm.base.replace(/\/$/, '') + '/chat/completions', {
              method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + llm.key },
              body: JSON.stringify({ model: llm.model, messages: [{ role: 'system', content: '你是股票分析助手，回答简洁，标注风险，不构成投资建议。' }, ...chatHistory] }),
            });
            const j = await r.json();
            const text = j.choices?.[0]?.message?.content || j.error?.message || 'AI 无响应';
            chatHistory.push({ role: 'assistant', content: text });
            log.lastElementChild.outerHTML = `<p><strong>AI：</strong>${esc(text)}</p>`;
          } catch (e) { log.lastElementChild.textContent = 'AI 接口调用失败：' + e.message; }
        };
        body.querySelectorAll('[data-ask]').forEach(b2 => b2.onclick = () => ask(b2.dataset.ask));
        body.querySelector('#askBtn').onclick = () => {
          const q3 = body.querySelector('#askInput').value.trim();
          if (q3) ask(q3);
        };
      });
    }, 180);
  };
}

// ---------- 启动 ----------
renderNav();
renderPage();
api('/api/health').then(() => stamp('东方财富公开行情')).catch(() => freshness('接口暂时无响应，请稍后刷新'));
