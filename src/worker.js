// 典典财经独立站 Worker：静态资源 + /api/* 数据接口
// 数据以东方财富公开行情接口为主（国内可直连），服务端转发、竞速多主机并缓存。
// 国外源（Polymarket 等）仅作可选，失败不影响核心功能。

import { iconResponse } from './icons.js';

const EM_HOSTS = ['48.push2.eastmoney.com', '82.push2.eastmoney.com', '17.push2.eastmoney.com', '29.push2.eastmoney.com', '79.push2.eastmoney.com'];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';

function json(data, status = 200, cacheSec = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheSec ? `public, max-age=${cacheSec}` : 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}
const num = (v) => (v === '-' || v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const nowISO = () => new Date().toISOString();
function beijingDate(offsetDays = 0) {
  const d = new Date(Date.now() + 8 * 3600e3 + offsetDays * 86400e3);
  return d.toISOString().slice(0, 10);
}
const ymd = (s) => String(s).replaceAll('-', '');

async function fetchJSON(url, { timeout = 9000, method = 'GET', body = null, headers = {} } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, {
      method, body, signal: ctl.signal,
      headers: { 'user-agent': UA, referer: 'https://quote.eastmoney.com/', ...headers },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// 东方财富 push2 多主机竞速：任一主机返回有效内容即采用（避免慢主机空数据误判）
async function emGet(path, validate = (j) => j && j.data) {
  // 多主机竞速 + 整轮重试：空 diff/空 total 等“假成功”由 validate 判失败，
  // 绝不把空数据当成功返回（板块资金页曾因此显示行业/概念均为 0）。
  for (let round = 0; round < 2; round++) {
    const attempts = EM_HOSTS.map(async (h) => {
      const j = await fetchJSON(`https://${h}${path}`, { timeout: 8000 });
      if (!validate(j)) throw new Error('empty');
      return j;
    });
    try { return await Promise.any(attempts); } catch {}
  }
  throw new Error('东方财富接口暂时无响应或返回空数据');
}

async function cached(ctx, key, ttlSec, producer) {
  const cache = globalThis.caches?.default;
  const req = new Request(`https://cache.diandian.local/${encodeURIComponent(key)}`);
  if (cache) {
    const hit = await cache.match(req);
    if (hit) return hit.json();
  }
  const data = await producer();
  if (cache && ctx) {
    ctx.waitUntil(cache.put(req, new Response(JSON.stringify(data), {
      headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttlSec}` },
    })));
  }
  return data;
}

// ---------- 行情 ----------
const QUOTE_FIELDS = 'f12,f14,f2,f3,f4,f5,f6,f7,f8,f9,f10,f15,f16,f17,f18,f20,f21,f23,f100,f124';
function mapQuote(d) {
  return {
    code: d.f12, name: d.f14, price: num(d.f2), pct: num(d.f3), change: num(d.f4),
    volume: num(d.f5), amount: num(d.f6), amplitude: num(d.f7), turnover: num(d.f8),
    pe: num(d.f9), volRatio: num(d.f10), high: num(d.f15), low: num(d.f16), open: num(d.f17),
    prevClose: num(d.f18), mktCap: num(d.f20), floatCap: num(d.f21), pb: num(d.f23),
    industry: d.f100 && d.f100 !== '-' ? d.f100 : null,
  };
}
async function quotes(secids) {
  const j = await emGet(`/api/qt/ulist.np/get?fltt=2&invt=2&fields=${QUOTE_FIELDS}&secids=${secids}`);
  const diff = j.data?.diff || [];
  return diff.map(mapQuote);
}
async function search(q) {
  const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(q)}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=12`;
  const j = await fetchJSON(url);
  const rows = j?.QuotationCodeTable?.Data || [];
  return rows.filter(r => r.QuoteID).map(r => ({
    code: r.Code, name: r.Name, secid: r.QuoteID, market: r.SecurityTypeName || '',
    pinyin: r.PinYin || '', classify: r.Classify || '',
  }));
}
async function kline(secid, klt = '101', limit = 600) {
  const days = klt === '101' ? Math.ceil(limit * 1.6) : klt === '102' ? limit * 8 : klt === '103' ? limit * 32 : klt === '1' ? 7 : 30;
  const beg = ymd(beijingDate(-days));
  const path = `/api/qt/stock/kline/get?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=${klt}&fqt=1&beg=${beg}&end=20500101`;
  // 多主机竞速：裸域名 push2his 实测不稳定（无节点时本站K线打不开的根因之一），
  // 编号主机与裸域名同时竞速，任一返回有效K线即采用，全部失败再整轮重试一次。
  const hosts = ['1.push2his.eastmoney.com', '82.push2his.eastmoney.com', '48.push2his.eastmoney.com', 'push2his.eastmoney.com'];
  let j, lastErr;
  for (let attempt = 0; attempt < 2 && !j?.data?.klines?.length; attempt++) {
    try {
      j = await Promise.any(hosts.map(async (h) => {
        const r = await fetchJSON(`https://${h}${path}`, { timeout: 10000 });
        if (!r?.data?.klines?.length) throw new Error('empty');
        return r;
      }));
    } catch (e) { lastErr = e; }
  }
  if (!j?.data?.klines?.length && lastErr) throw new Error('K线数据接口暂时无响应（国内数据源重试后仍失败），请稍后再试');
  const d = j?.data;
  if (!d?.klines?.length) throw new Error('暂无K线数据');
  const seen = new Map();
  for (const s of d.klines.slice(-limit)) {
    const p = s.split(',');
    // 分时首根 close 可能为 0（开盘分钟数据未齐），用 open 兜底，避免整图被过滤成空
    const bar = { time: p[0], open: +p[1], close: +p[2] || +p[1], high: +p[3] || +p[1], low: +p[4] || +p[1], volume: +p[5], amount: +p[6], pct: +p[8], turnover: +p[10] };
    if (bar.close > 0) seen.set(bar.time, bar); // 同时间去重，图表库要求时间严格递增
  }
  const bars = [...seen.values()];
  return { code: d.code, name: d.name, bars };
}

// 全球指数清单（东方财富 secid）
const INDICES = [
  ['A股', '1.000001', '上证指数'], ['A股', '0.399001', '深证成指'], ['A股', '0.399006', '创业板指'], ['A股', '1.000688', '科创50'], ['A股', '1.000300', '沪深300'],
  ['港股', '100.HSI', '恒生指数'], ['港股', '100.HSCEI', '恒生国企指数'], ['港股', '100.HSTECH', '恒生科技指数'],
  ['亚太', '100.N225', '日经225'], ['亚太', '100.KS11', '韩国KOSPI'], ['亚太', '100.TWII', '台湾加权'], ['亚太', '100.SENSEX', '印度孟买SENSEX'],
  ['亚太', '100.STI', '新加坡海峡时报'], ['亚太', '100.AS51', '澳大利亚标普200'], ['亚太', '100.KLSE', '马来西亚KLCI'],
  ['亚太', '100.SET', '泰国SET'], ['亚太', '100.JKSE', '印尼雅加达综合'], ['亚太', '100.VNINDEX', '越南胡志明'],
  ['美股', '100.SPX', '标普500'], ['美股', '100.NDX', '纳斯达克100'], ['美股', '100.DJIA', '道琼斯'],
  ['欧洲', '100.FTSE', '英国富时100'], ['欧洲', '100.GDAXI', '德国DAX30'], ['欧洲', '100.FCHI', '法国CAC40'],
  ['商品汇率', '101.GC00Y', 'COMEX黄金'], ['商品汇率', '102.CL00Y', 'NYMEX原油'], ['商品汇率', '100.UDI', '美元指数'], ['商品汇率', '171.US10Y', '美国10年期国债收益率'],
];

// ---------- 要闻（东方财富快讯，关键词分类） ----------
const NEWS_CATS = [
  ['宏观政策', /央行|美联储|利率|降息|加息|财政|政策|国务院|证监会|通胀|CPI|PCE|就业|GDP/],
  ['美股全球', /美股|纳斯达克|标普|道指|华尔街|英伟达|苹果|特斯拉|微软|谷歌|亚马逊|Meta/],
  ['港股', /港股|恒生|腾讯|阿里|美团|小米|港交所/],
  ['商品汇率', /黄金|原油|油价|美元|汇率|人民币|铜|锂|碳酸锂|天然气/],
  ['行业公司', /公司|股份|科技|半导体|新能源|汽车|医药|银行|业绩|订单|芯片/],
];
async function news() {
  const j = await fetchJSON('https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=50&req_trace=1');
  const list = j?.data?.fastNewsList || [];
  return list.map(n => {
    const text = `${n.title || ''} ${n.summary || ''}`;
    const cat = NEWS_CATS.find(([, re]) => re.test(text))?.[0] || 'A股市场';
    return { title: n.title || (n.summary || '').slice(0, 40), summary: n.summary || '', time: n.showTime || '', source: '东方财富快讯', cat, url: n.url || '' };
  });
}

// ---------- 板块 ----------
async function sectors(type = 'industry', pn = 1, pz = 60, sort = 'f3', po = '1', q = '') {
  const fs = type === 'concept' ? 'm:90+t:3+f:!50' : 'm:90+t:2+f:!50';
  const fields = 'f12,f14,f2,f3,f6,f62,f184,f104,f105,f128,f136';
  const valid = (x) => x?.data?.total > 0 && Array.isArray(x.data.diff) && x.data.diff.length > 0 && x.data.diff.some(d => d.f14 && d.f14 !== '-');
  const page = (p, z) => emGet(`/api/qt/clist/get?pn=${p}&pz=${z}&po=${po === '0' ? 0 : 1}&np=1&fltt=2&invt=2&fid=${sort}&fs=${encodeURIComponent(fs)}&fields=${fields}`, valid);
  // 搜索需全量过滤，但东方财富单页 pz 上限实测 100（pz=600 只回 100 条，
  // 曾导致搜「半导体」等排在后面的板块返回 0），故分页并行取全。
  let j, diff;
  if (q) {
    const first = await page(1, 100);
    const pages = Math.ceil(first.data.total / 100);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2, 100).catch(() => null)));
    j = first;
    diff = [first, ...rest].flatMap(x => x?.data?.diff || []);
    if (!diff.length) throw new Error('板块数据暂时取不到');
  } else {
    j = await page(pn, pz);
    diff = j.data.diff;
  }
  let rows = diff.map(d => ({
    code: d.f12, name: d.f14, price: num(d.f2), pct: num(d.f3), amount: num(d.f6),
    mainInflow: num(d.f62), mainRatio: num(d.f184), upCount: num(d.f104), downCount: num(d.f105),
    leader: d.f128 && d.f128 !== '-' ? d.f128 : null, leaderPct: num(d.f136),
  }));
  if (q) rows = rows.filter(r => (r.name || '').includes(q) || (r.code || '').includes(q));
  return { total: q ? rows.length : j.data.total, rows, updatedAt: nowISO() };
}
async function sectorStocks(code, pz = 50) {
  const j = await emGet(`/api/qt/clist/get?pn=1&pz=${pz}&po=1&np=1&fltt=2&invt=2&fid=f3&fs=${encodeURIComponent('b:' + code)}&fields=${QUOTE_FIELDS}`,
    (x) => Array.isArray(x?.data?.diff) && x.data.diff.length > 0);
  return (j.data?.diff || []).map(d => ({ ...mapQuote(d), secid: `${String(d.f12).startsWith('6') || String(d.f12).startsWith('9') ? 1 : 0}.${d.f12}` }));
}

// ---------- 龙虎榜 ----------
async function datacenter(report, filter, pageSize = 100, sortCol = 'TRADE_DATE') {
  const u = `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=${report}&columns=ALL&pageNumber=1&pageSize=${pageSize}&sortColumns=${sortCol}&sortTypes=-1&source=WEB&client=WEB&filter=${encodeURIComponent(filter)}`;
  const j = await fetchJSON(u, { timeout: 12000 });
  return j?.result?.data || [];
}
async function lhb(date) {
  // 无日期时先取最新一天
  let rows;
  if (date) rows = await datacenter('RPT_DAILYBILLBOARD_DETAILSNEW', `(TRADE_DATE='${date}')`, 200, 'BILLBOARD_NET_AMT');
  else {
    const latest = await datacenter('RPT_DAILYBILLBOARD_DETAILSNEW', '', 1);
    date = (latest[0]?.TRADE_DATE || '').slice(0, 10);
    rows = date ? await datacenter('RPT_DAILYBILLBOARD_DETAILSNEW', `(TRADE_DATE='${date}')`, 200, 'BILLBOARD_NET_AMT') : [];
  }
  const byCode = new Map();
  for (const r of rows) {
    const prev = byCode.get(r.SECURITY_CODE);
    const item = {
      code: r.SECURITY_CODE, name: r.SECURITY_NAME_ABBR, date: (r.TRADE_DATE || '').slice(0, 10),
      close: num(r.CLOSE_PRICE), pct: num(r.CHANGE_RATE), turnover: num(r.TURNOVERRATE),
      netAmt: num(r.BILLBOARD_NET_AMT), buyAmt: num(r.BILLBOARD_BUY_AMT), sellAmt: num(r.BILLBOARD_SELL_AMT),
      reason: r.EXPLANATION || r.EXPLAIN || '', industry: r.INDUSTRY_NAME || null,
      secid: `${String(r.SECURITY_CODE).startsWith('6') || String(r.SECURITY_CODE).startsWith('9') ? 1 : 0}.${r.SECURITY_CODE}`,
    };
    if (!prev || Math.abs(item.netAmt || 0) > Math.abs(prev.netAmt || 0)) byCode.set(r.SECURITY_CODE, item);
  }
  return { date, rows: [...byCode.values()].sort((a, b) => (b.netAmt || 0) - (a.netAmt || 0)) };
}
async function lhbSeats(code, date) {
  const [buy, sell] = await Promise.all([
    datacenter('RPT_BILLBOARD_DAILYDETAILSBUY', `(TRADE_DATE='${date}')(SECURITY_CODE="${code}")`, 10, 'BUY'),
    datacenter('RPT_BILLBOARD_DAILYDETAILSSELL', `(TRADE_DATE='${date}')(SECURITY_CODE="${code}")`, 10, 'SELL'),
  ]);
  const map = (r) => ({ dept: r.OPERATEDEPT_NAME, buy: num(r.BUY), sell: num(r.SELL), net: num(r.NET) });
  return { buy: buy.slice(0, 5).map(map), sell: sell.slice(0, 5).map(map) };
}

// ---------- 量能异动 / 选股 ----------
async function clistA(pz = 300, fid = 'f10') {
  const fs = 'm:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048';
  const j = await emGet(`/api/qt/clist/get?pn=1&pz=${pz}&po=1&np=1&fltt=2&invt=2&fid=${fid}&fs=${encodeURIComponent(fs)}&fields=${QUOTE_FIELDS},f13`,
    (x) => x?.data?.diff?.some(d => num(d.f2) != null));
  return (j.data?.diff || []).map(d => ({ ...mapQuote(d), secid: `${d.f13 ?? (String(d.f12).startsWith('6') ? 1 : 0)}.${d.f12}` }));
}
async function volumeScan() {
  let cand = (await clistA(300, 'f10').catch(() => [])).filter(r => r.volRatio != null && r.price != null).slice(0, 60);
  if (cand.length < 10) {
    // 开盘前量比为空：用最近龙虎榜上榜股作候选，按日K量能计算（数据为最近交易日）
    try {
      const { rows } = await lhb('');
      const qs = await quotes(rows.slice(0, 40).map(r => r.secid).join(','));
      const byCode = new Map(qs.map(q => [q.code, q]));
      cand = rows.slice(0, 40).map(r => ({ ...(byCode.get(r.code) || {}), secid: r.secid, code: r.code, name: r.name, industry: r.industry }));
    } catch { /* ignore */ }
  }
  const out = [];
  await Promise.all(cand.map(async (r) => {
    try {
      const k = await kline(r.secid, '101', 12);
      const bars = k.bars; if (bars.length < 7) return;
      const last = bars[bars.length - 1], prev = bars[bars.length - 2];
      const avg5 = bars.slice(-6, -1).reduce((s, b) => s + b.volume, 0) / 5;
      out.push({ ...r, date: last.time, volVsPrev: prev.volume ? +(last.volume / prev.volume).toFixed(2) : null,
        volVs5d: avg5 ? +(last.volume / avg5).toFixed(2) : null, todayVol: last.volume, prevVol: prev.volume, avg5Vol: Math.round(avg5) });
    } catch { /* 单只失败跳过 */ }
  }));
  out.sort((a, b) => (b.volVs5d || 0) - (a.volVs5d || 0));
  return out.slice(0, 50);
}

// ---------- 全球情绪（国内指标为主） ----------
async function ztPool(kind, date) {
  const api = { zt: 'getTopicZTPool', dt: 'getTopicDTPool', zb: 'getTopicZBPool' }[kind];
  const j = await fetchJSON(`https://push2ex.eastmoney.com/${api}?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=200&sort=fbt:asc&date=${ymd(date)}`);
  return j?.data || null;
}
async function sentiment() {
  let today = beijingDate();
  let [zt, dt, zb] = await Promise.all([
    ztPool('zt', today).catch(() => null), ztPool('dt', today).catch(() => null), ztPool('zb', today).catch(() => null),
  ]);
  // 开盘前当日池为空：回退最近一个有数据的交易日并标注日期
  for (let back = 1; back <= 5 && !(zt?.tc > 0); back++) {
    const d = beijingDate(-back);
    const [z2, d2, b2] = await Promise.all([
      ztPool('zt', d).catch(() => null), ztPool('dt', d).catch(() => null), ztPool('zb', d).catch(() => null),
    ]);
    if (z2?.tc > 0) { zt = z2; dt = d2; zb = b2; today = d; }
  }
  const marginRows = await datacenter('RPTA_RZRQ_LSHJ', '', 2, 'DIM_DATE').catch(() => []);
  // 涨跌家数：全A列表统计（开盘前价格为空时回退为空，界面标注）
  let breadth = null;
  try {
    const rows = await clistA(6000, 'f3');
    const valid = rows.filter(r => r.pct != null);
    if (valid.length > 500) breadth = {
      up: valid.filter(r => r.pct > 0).length, down: valid.filter(r => r.pct < 0).length,
      flat: valid.filter(r => r.pct === 0).length,
      amount: valid.reduce((s, r) => s + (r.amount || 0), 0),
    };
  } catch { /* ignore */ }
  // 股吧人气榜 + 名称现价
  let hot = [];
  try {
    const j = await fetchJSON('https://emappdata.eastmoney.com/stockrank/getAllCurrentList', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appId: 'appId01', globalId: '786e4c21-70dc-435a-93bb-38', marketType: '', pageNo: 1, pageSize: 10 }),
    });
    const codes = (j?.data || []).map(x => x.sc);
    const secids = codes.map(c => `${c.startsWith('SH') ? 1 : 0}.${c.slice(2)}`).join(',');
    const qs = secids ? await quotes(secids) : [];
    hot = codes.map((c, i) => {
      const q = qs.find(x => x.code === c.slice(2)) || {};
      return { rank: i + 1, code: c.slice(2), secid: `${c.startsWith('SH') ? 1 : 0}.${c.slice(2)}`, name: q.name || c.slice(2), price: q.price ?? null, pct: q.pct ?? null };
    });
  } catch { /* ignore */ }
  const ztCount = zt?.tc ?? null, dtCount = dt?.tc ?? null, zbCount = zb?.tc ?? null;
  const maxBoard = zt?.pool?.length ? Math.max(...zt.pool.map(p => p.lbc || 0)) : null;
  const boardLeader = zt?.pool?.find(p => p.lbc === maxBoard)?.n || null;
  let temperature = null;
  if (breadth && ztCount != null) {
    const upRatio = breadth.up / Math.max(1, breadth.up + breadth.down);
    temperature = Math.round(Math.min(100, Math.max(0, upRatio * 70 + Math.min(ztCount, 100) * 0.3 - Math.min(dtCount || 0, 50) * 0.2)));
  }
  const m = marginRows[0], mPrev = marginRows[1];
  return {
    date: today, temperature, breadth, ztCount, dtCount, zbCount, maxBoard, boardLeader, hot,
    margin: m ? { date: (m.DIM_DATE || '').slice(0, 10), balance: num(m.RZYE), change: mPrev ? num(m.RZYE) - num(mPrev.RZYE) : null } : null,
    source: '东方财富公开行情（涨跌停池/两融/股吧人气榜）',
  };
}
async function polymarket() {
  const j = await fetchJSON('https://gamma-api.polymarket.com/markets?limit=60&active=true&closed=false&order=volume24hr&ascending=false', { timeout: 7000 });
  return (Array.isArray(j) ? j : []).map(m => ({
    title: m.question, prob: m.outcomePrices ? Math.round(parseFloat(JSON.parse(m.outcomePrices)[0]) * 100) : null,
    vol24: num(m.volume24hr), end: (m.endDate || '').slice(0, 10),
  })).filter(x => x.title);
}

// ---------- 热议（Reddit 公开接口尝试；X 无免费公开源） ----------
// 服务端直连 Reddit 不用节点大概率被拒：取到才返回真实帖子，取不到返回空并如实标注，绝不编造。
async function discussion() {
  const j = await fetchJSON('https://www.reddit.com/r/stocks/hot.json?limit=12&raw_json=1', { timeout: 7000 });
  const rows = (j?.data?.children || []).map(c => c.data).filter(d => d && d.title).map(d => ({
    title: d.title, source: 'Reddit r/' + (d.subreddit || 'stocks'),
    score: num(d.score), comments: num(d.num_comments),
    url: d.permalink ? 'https://www.reddit.com' + d.permalink : '',
    time: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : '',
  }));
  if (!rows.length) throw new Error('Reddit 暂未返回热议数据');
  return rows;
}

// ---------- 市场周期（本站口径 12 项，东方财富数据 + 历史分位评分） ----------
async function seriesStats(secid, limit = 750) {
  const k = await kline(secid, '101', limit);
  const closes = k.bars.map(b => b.close);
  const last = closes[closes.length - 1], prev = closes[closes.length - 6] ?? closes[0];
  const ma200 = closes.length >= 200 ? closes.slice(-200).reduce((a, b) => a + b, 0) / 200 : null;
  const sorted = [...closes].sort((a, b) => a - b);
  const pctile = Math.round(sorted.filter(v => v <= last).length / sorted.length * 100);
  return { name: k.name, last, date: k.bars[k.bars.length - 1].time, prev5: prev, ma200, pctile,
    vsMa200: ma200 ? +((last / ma200 - 1) * 100).toFixed(1) : null, change5: +((last / prev - 1) * 100).toFixed(2) };
}
async function cycle() {
  const defs = [
    ['标普500位置', '100.SPX', 'price'], ['纳斯达克100位置', '100.NDX', 'price'], ['道琼斯位置', '100.DJIA', 'price'],
    ['恒生指数位置', '100.HSI', 'price'], ['日经225位置', '100.N225', 'price'], ['上证指数位置', '1.000001', 'price'],
    ['美元指数', '100.UDI', 'inverse'], ['美国10年期国债收益率', '171.US10Y', 'inverse'],
    ['COMEX黄金', '101.GC00Y', 'price'], ['NYMEX原油', '102.CL00Y', 'price'],
    ['韩国KOSPI位置', '100.KS11', 'price'], ['台湾加权位置', '100.TWII', 'price'],
  ];
  const items = await Promise.all(defs.map(async ([name, secid, kind]) => {
    try {
      const s = await seriesStats(secid);
      const score = kind === 'inverse' ? 100 - s.pctile : s.pctile;
      return { name, secid, value: s.last, date: s.date, score, vsMa200: s.vsMa200, change5: s.change5,
        note: `近3年历史分位 ${s.pctile}%，距200日均线 ${s.vsMa200 ?? '—'}%` };
    } catch { return { name, value: null, score: null, note: '暂无数据' }; }
  }));
  const scored = items.filter(i => i.score != null);
  const composite = scored.length ? Math.round(scored.reduce((s, i) => s + i.score, 0) / scored.length) : null;
  const stage = composite == null ? '暂无' : composite >= 80 ? '极端高位区' : composite >= 65 ? '偏高' : composite >= 36 ? '中段' : composite >= 21 ? '偏低' : '极端低位区';
  return { items, composite, stage, date: beijingDate(),
    method: '本站口径：12项全球主要指数/商品/利率的近3年历史分位评分（美元与美债收益率反向），0为极端低位、100为极端高位。标普市盈率无可靠免费自动源，本页以标普500历史分位近似估值位置并如实标注。' };
}

// ---------- 路由 ----------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (p.startsWith('/icons/')) {
      const icon = iconResponse(p);
      if (icon) return icon;
    }
    if (!p.startsWith('/api/')) {
      if (env?.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not Found', { status: 404 });
    }
    const q = url.searchParams;
    try {
      if (p === '/api/health') return json({ ok: true, time: nowISO(), date: beijingDate() });
      if (p === '/api/quote') {
        const secids = (q.get('secids') || '').slice(0, 500);
        if (!secids) return json({ error: '缺少 secids' }, 400);
        return json({ rows: await quotes(secids), updatedAt: nowISO(), source: '东方财富公开行情' }, 200, 15);
      }
      if (p === '/api/search') return json({ rows: await search(q.get('q') || '') }, 200, 300);
      if (p === '/api/kline') {
        const data = await cached(ctx, `kline:${q.get('secid')}:${q.get('klt') || '101'}:${q.get('limit') || 600}`, 300,
          () => kline(q.get('secid') || '', q.get('klt') || '101', Math.min(1200, +(q.get('limit') || 600))));
        return json({ ...data, source: '东方财富公开行情' }, 200, 60);
      }
      if (p === '/api/indices') {
        const rows = await quotes(INDICES.map(i => i[1]).join(','));
        const byCode = new Map(rows.map(r => [r.code, r]));
        return json({ groups: INDICES.map(([group, secid, name]) => ({ group, secid, name, ...(byCode.get(secid.split('.')[1]) || {}) })),
          updatedAt: nowISO(), source: '东方财富公开行情' }, 200, 30);
      }
      if (p === '/api/news') return json({ rows: q.get('refresh') ? await news() : await cached(ctx, 'news', 600, news), updatedAt: nowISO() }, 200, 60);
      if (p === '/api/sectors') return json({ ...(await sectors(q.get('type') || 'industry', +(q.get('pn') || 1), Math.min(200, +(q.get('pz') || 60)), q.get('sort') || 'f3', q.get('po') || '1', (q.get('q') || '').slice(0, 30))), source: '东方财富公开行情' }, 200, 60);
      if (p === '/api/sector-stocks') return json({ rows: await sectorStocks(q.get('code') || ''), source: '东方财富公开行情' }, 200, 60);
      if (p === '/api/lhb') return json({ ...(await cached(ctx, `lhb:${q.get('date') || 'latest'}`, 1800, () => lhb(q.get('date') || ''))), source: '东方财富龙虎榜公开数据' }, 200, 300);
      if (p === '/api/lhb-seats') return json({ ...(await lhbSeats(q.get('code') || '', q.get('date') || '')), source: '东方财富龙虎榜公开数据' }, 200, 300);
      if (p === '/api/volume') return json({ rows: await cached(ctx, 'volume', 900, volumeScan), updatedAt: nowISO(), source: '东方财富公开行情（量比候选+日K量能计算）' }, 200, 300);
      if (p === '/api/screen') {
        const rows = await cached(ctx, 'screen-base', 600, () => clistA(6000, 'f6'));
        const f = (k) => q.get(k) === '' || q.get(k) == null ? null : +q.get(k);
        const filtered = rows.filter(r => r.price != null)
          .filter(r => f('minVolRatio') == null || (r.volRatio ?? -1) >= f('minVolRatio'))
          .filter(r => f('minTurnover') == null || (r.turnover ?? -1) >= f('minTurnover'))
          .filter(r => f('minPct') == null || (r.pct ?? -999) >= f('minPct'))
          .filter(r => f('maxPct') == null || (r.pct ?? 999) <= f('maxPct'))
          .filter(r => f('minAmountYi') == null || (r.amount ?? 0) >= f('minAmountYi') * 1e8)
          .filter(r => f('minCapYi') == null || (r.mktCap ?? 0) >= f('minCapYi') * 1e8)
          .filter(r => !q.get('industry') || (r.industry || '').includes(q.get('industry')))
          .slice(0, 100);
        return json({ rows: filtered, total: filtered.length, source: '东方财富公开行情' }, 200, 120);
      }
      if (p === '/api/sentiment') return json({ ...(await cached(ctx, 'sentiment', 600, sentiment)), updatedAt: nowISO() }, 200, 120);
      if (p === '/api/polymarket') {
        try { return json({ rows: await cached(ctx, 'polymarket', 900, polymarket), source: 'Polymarket（国外源，不用节点可能不可用）' }, 200, 300); }
        catch { return json({ rows: [], error: 'Polymarket 暂时不可用（国外源）', source: 'Polymarket' }); }
      }
      if (p === '/api/discussion') {
        try { return json({ rows: await cached(ctx, 'discussion', 900, discussion), source: 'Reddit 公开接口（国外源）' }, 200, 300); }
        catch (e) { return json({ rows: [], error: '热议暂时不可用：' + String(e?.message || e) + '（Reddit/X 为国外源，不用节点通常打不开；X 无免费公开接口）', source: 'Reddit/X' }); }
      }
      if (p === '/api/cycle') return json({ ...(await cached(ctx, 'cycle', 3600, cycle)), updatedAt: nowISO() }, 200, 600);
      return json({ error: '接口不存在' }, 404);
    } catch (e) {
      return json({ error: String(e?.message || e), updatedAt: nowISO() }, 502);
    }
  },
};
