// 接口冒烟测试：直接调用 Worker 处理函数，实测主要 API 是否返回真实数据
// 用法：npm test（需要能访问东方财富公开接口的网络）
import worker from '../src/worker.js';

const env = { ASSETS: { fetch: async () => new Response('<html>典典财经</html>', { headers: { 'content-type': 'text/html' } }) } };
const ctx = { waitUntil() {} };
async function call(path) {
  const r = await worker.fetch(new Request(`http://local${path}`), env, ctx);
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}
const cases = [
  ['健康检查', '/api/health', j => j.ok],
  ['行情(茅台/腾讯/英伟达)', '/api/quote?secids=1.600519,116.00700,105.NVDA', j => j.rows?.length >= 2 && j.rows[0].name],
  ['搜索(英伟达)', '/api/search?q=' + encodeURIComponent('英伟达'), j => j.rows?.some(r => r.code === 'NVDA')],
  ['K线(茅台日K)', '/api/kline?secid=1.600519&klt=101&limit=60', j => j.bars?.length > 30],
  ['全球指数', '/api/indices', j => j.groups?.length > 15],
  ['要闻', '/api/news', j => j.rows?.length > 10],
  ['板块资金', '/api/sectors?pz=10', j => j.rows?.length > 5],
  ['龙虎榜', '/api/lhb', j => j.rows?.length > 5 && j.date],
  ['量能异动', '/api/volume', j => Array.isArray(j.rows)],
  ['全球情绪(国内)', '/api/sentiment', j => j.date && (j.ztCount != null || j.hot?.length)],
  ['市场周期', '/api/cycle', j => j.items?.length === 12],
  ['K线(茅台分时1分钟)', '/api/kline?secid=1.600519&klt=1&limit=60', j => j.bars?.length > 10],
  ['板块搜索(半导体)', '/api/sectors?q=' + encodeURIComponent('半导体'), j => j.rows?.length > 0 && j.rows.every(r => r.name.includes('半导体'))],
  ['领跌板块(po=0)', '/api/sectors?pz=5&sort=f3&po=0', j => j.rows?.length > 0],
  ['热议(取不到返回空并标注)', '/api/discussion', j => Array.isArray(j.rows) && (j.rows.length > 0 || !!j.error)],
  ['Polymarket(不可用返回空)', '/api/polymarket', j => Array.isArray(j.rows)],
];
let pass = 0;
for (const [name, path, check] of cases) {
  try {
    const { status, j } = await call(path);
    const ok = status === 200 && check(j);
    console.log(`${ok ? '✓' : '✗'} ${name} HTTP ${status}`, JSON.stringify(j).slice(0, 160));
    if (ok) pass++;
  } catch (e) { console.log(`✗ ${name} ${e.message}`); }
}
console.log(`\n通过 ${pass}/${cases.length}`);
process.exit(pass >= cases.length - 2 ? 0 : 1);
