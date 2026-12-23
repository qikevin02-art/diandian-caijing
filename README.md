# 典典财经独立站

典典财经的独立部署版：部署到 Cloudflare Workers 免费版 + 免费域名后，国内不用代理节点也能打开。
数据走东方财富公开行情接口（国内可直连），默认本站K线；TradingView 仅作可选图表。

- 站名：典典财经（典典设计）
- 联系：有问题或想法，欢迎联系我：qikevin02@gmail.com
- 许可证：MIT（见 LICENSE）

## 功能

- **自选K线**：自选列表/分组、添加商品（A股/港股/美股代码与中文名、拼音）、批量导入粘贴、点股进K线详情、行情头指标格、本站K线（5分/30分/日/周/月、MA5–MA250、成交量、MACD/RSI/KDJ副图、横屏、单指快滑惯性、双指缩放、长按十字光标锁定）、筹码分布估算、价格/异动提醒（站内版）
- **决策看板**：自选决策报告（评分/趋势/买卖点/风险/检查清单，历史保存在浏览器）、大盘复盘、持仓盈亏、简单回测
- **要闻**：东方财富快讯约50条，分类筛选，蓝色显眼标题
- **大盘**：全球指数（A股/港股/亚太含日经225、韩国KOSPI/美股/欧洲/商品汇率），点指数看K线
- **板块资金**：行业（含细分）/概念板块、主力净流入、成分股
- **游资龙虎榜**：上榜全列表、买卖席位明细、知名游资席位标注、近几日切换
- **量能异动**：放量扫描（较昨日/5日均量、板块标注）+ 选股筛选器
- **全球情绪**：国内指标（情绪温度/涨跌家数/涨停跌停炸板/连板/成交额/两融/股吧人气榜）；Polymarket 为可选国外源
- **市场周期**：12项指标、综合分、状态卡片、详情对比（本站历史分位口径，界面已标注）
- **缠论分析**：分型/笔/中枢（简化实现）
- **策略问股**：21种策略评分 + 规则化解读；可在「设置」填自己的 OpenAI 兼容接口做多轮对话（Key 只存浏览器）
- 红涨绿跌 / 绿涨红跌设置；Apple 式极简界面，手机优先，两步式列表→详情

自选、持仓、提醒、报告与设置保存在浏览器 localStorage，**与 Muse 版典典财经数据不互通**，换设备需重新添加或批量导入。提醒为站内版：页面打开时每5分钟检查，关掉页面不会推送。

## 本地运行

无需安装依赖（Node 18+）：

```bash
npm run dev
# 打开 http://127.0.0.1:8787
npm test   # 接口冒烟测试（需能访问东方财富公开接口）
```

也可以用 Wrangler：`npx wrangler dev`。

## 部署到 Cloudflare（免费版，不用绑卡）

方式一（推荐，自动部署）：

1. 把本目录推到你的 GitHub 仓库（公开或私有均可）。
2. 登录 Cloudflare → Workers & Pages → 创建 → 导入仓库，选择该仓库。
3. 构建命令留空，部署命令填 `npx wrangler deploy`，根目录 `/`。
4. 部署完成后会得到 `https://diandian-caijing.<你的子域>.workers.dev`。
   注意：`workers.dev` 在国内经常打不开，必须绑自定义域名（见下）。

方式二（命令行）：`npx wrangler login` 后 `npm run deploy`。

## 绑免费域名（国内直连关键一步）

1. 在 DigitalPlat FreeDomain 申请免费域名（如 `diandiancaijing.dpdns.org`），免费期1年，到期前手动免费续期。
2. Cloudflare → 添加站点 → 输入该域名 → 选 Free 计划，记下分配的两个 nameserver。
3. 回 DigitalPlat 把域名 nameserver 改成 Cloudflare 给的两个，等 Cloudflare 显示 Active。
4. Cloudflare → Workers → diandian-caijing → 设置 → 域和路由 → 添加自定义域，填该域名。
5. 关掉代理节点，用手机打开 `https://你的域名` 验证。

## 免费额度与限制

- Cloudflare Workers 免费版：每天10万次请求，本站接口有服务端缓存，个人使用足够；超限当天接口会失败，次日恢复。
- 东方财富公开接口无官方 SLA，偶有抖动/限流；本站已做多主机竞速、重试与缓存，取不到时显示暂无或最近交易日数据并标注日期，**不编造数据**。
- TradingView、Polymarket 等国外源不用节点可能加载不出来：K线默认本站K线兜底，全球情绪以国内指标为主，国外源失败不影响页面。
- 分析为规则化计算，标注数据日期与来源，**不构成投资建议**。

## 目录

```
public/          前端（index.html / style.css / app.js / vendor 图表库）
src/worker.js    Cloudflare Worker：静态资源 + /api/* 数据接口
scripts/dev.mjs  本地开发服务器（无依赖）
test/smoke.mjs   接口冒烟测试
wrangler.jsonc   Cloudflare 配置
```

## 开源致谢

借鉴设计：ZhuLinsen/daily_stock_analysis（MIT）、run-bigpig/jcp（MIT）、
Open-Dev-Society/OpenStock（AGPL-3.0，仅布局思路）、HuaYaoAI/FinGenius（GPL-3.0，仅多专家思路）、
waditu/czsc（缠论结构参考）。本站K线使用 TradingView Lightweight Charts（Apache-2.0，已随站打包在 public/vendor/）。
