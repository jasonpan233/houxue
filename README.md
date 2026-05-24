# 厚雪

厚雪是一个面向港股投资研究的 AI 财报分析工具。项目由 Web 应用和数据爬虫两部分组成：Web 应用用于股票搜索、财报展示、指标对比和 AI 问答；Crawler 负责同步港股股票池、估值行情、财报期次和财报明细到 Supabase。

## 功能概览

- 港股代码或名称搜索，并跳转到个股详情页。
- 展示港股基础信息、市值、PE、PB 等行情指标。
- 展示资产负债表、利润表、现金流量表及同比、环比对比。
- 汇总流动比率、资产负债率、ROE、ROA、毛利率、净利率和三类现金流指标。
- 通过用户填写的 `API_KEY`、`MODEL_NAME`、`BASE_URL` 调用兼容 OpenAI 接口的模型，生成个股财报分析和自由问答。
- AI 工具支持只读查询 Supabase 财报数据库，并可联网搜索公开信息。
- Crawler 支持按股票池、行情指标、财报期次、财报明细或全量同步执行。

## 项目结构

```text
.
├── packages
│   ├── web       # Next.js Web 应用
│   └── crawler   # 港股数据同步 CLI
├── package.json  # 根工作区脚本
└── pnpm-workspace.yaml
```

## 技术栈

- 包管理：pnpm workspace
- Web：Next.js 16、React 19、TypeScript、Tailwind CSS 4
- UI：shadcn/ui、Radix UI、lucide-react、Recharts
- 数据：Supabase
- AI：OpenAI Responses API 兼容接口
- Crawler：TypeScript、tsx、Supabase JS

## 环境要求

- Node.js 20 或更高版本
- pnpm 10.28.2
- 可用的 Supabase 项目和 service role key

安装依赖：

```bash
pnpm install
```

## 环境变量

推荐在仓库根目录创建 `.env`。该文件已被 `.gitignore` 忽略，不要提交真实密钥。

```bash
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
```

Crawler 可选配置：

```bash
CRAWLER_CONCURRENCY=2
CRAWLER_REQUEST_TIMEOUT_MS=15000
CRAWLER_SUPABASE_TIMEOUT_MS=30000
CRAWLER_RETRY_COUNT=3
CRAWLER_JITTER_MIN_MS=300
CRAWLER_JITTER_MAX_MS=800
CRAWLER_COOLDOWN_MINUTES=15
```

Web 端的 AI 模型配置不是环境变量，而是在页面里填写：

```text
API_KEY
MODEL_NAME
BASE_URL
```

`SUPABASE_SERVICE_ROLE_KEY` 只应在服务端使用，不能暴露到浏览器或公开仓库。

## 启动 Web 应用

在仓库根目录运行：

```bash
pnpm --filter web dev
```

默认访问：

```text
http://localhost:3000
```

常用页面：

```text
/                  首页和 AI 问答入口
/stock?code=00700  港股详情页示例
```

生产构建：

```bash
pnpm --filter web build
pnpm --filter web start
```

代码检查：

```bash
pnpm --filter web lint
```

## 运行 Crawler

在仓库根目录运行：

```bash
pnpm crawler:hk:stocks
pnpm crawler:hk:quotes
pnpm crawler:hk:periods
pnpm crawler:hk:details
pnpm crawler:hk:sync
```

命令说明：

- `stocks`：同步港股股票池。
- `quotes`：刷新市值和估值指标。
- `periods`：同步财报报告期。
- `details`：同步财报明细和财务指标。
- `sync`：按 `stocks -> quotes -> periods -> details` 顺序执行。

可选参数：

```bash
pnpm crawler:hk:periods -- --code 00700
pnpm crawler:hk:quotes -- --code 00700
pnpm crawler:hk:quotes -- --limit 50
pnpm crawler:hk:details -- --limit 50
```

单独类型检查 Crawler：

```bash
pnpm crawler:typecheck
```

更多 Crawler 细节见 [packages/crawler/README.md](packages/crawler/README.md)。

## 数据库说明

Web 和 AI 工具主要依赖以下 Supabase 表或 RPC：

- `hk_stocks`：港股基础信息、行业、市值和估值指标。
- `hk_financial_periods`：财报报告期。
- `hk_financial_statement_snapshots`：三张财报快照。
- `hk_financial_metrics`：结构化财务指标。
- `run_ai_readonly_sql_query`：供 AI 工具执行白名单内只读 SQL 查询。

在首次运行 Web 前，建议先运行一次：

```bash
pnpm crawler:hk:sync
```

## 开发注意事项

- 本项目使用 Next.js 16。修改 Next 相关代码前，请优先阅读 `packages/web/node_modules/next/dist/docs/` 中的对应本地文档。
- Web 端路径别名定义在 `packages/web/components.json` 和 `packages/web/tsconfig.json`，常用别名包括 `@/components`、`@/lib`、`@/hooks`。
- Supabase service role key 仅用于服务端 Route Handler、Server Component 和 Crawler。
- 没有明确需求时，不需要新增单元测试。
- 排查交互问题时，优先复用 `http://localhost:3000` 上已有的 Next dev server。

