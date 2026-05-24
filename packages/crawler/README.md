# HK Crawler

这个包负责把港股股票池、财报期次和财报明细抓取到 Supabase。

## Commands

在仓库根目录运行：

```bash
pnpm crawler:hk:stocks
pnpm crawler:hk:quotes
pnpm crawler:hk:periods
pnpm crawler:hk:details
pnpm crawler:hk:sync
```

可选参数：

```bash
pnpm crawler:hk:periods -- --code 00700
pnpm crawler:hk:quotes -- --code 00700
pnpm crawler:hk:quotes -- --limit 50
pnpm crawler:hk:details -- --limit 50
```

`crawler:hk:quotes` 会从 `hk_stocks` 读取活跃港股，刷新东方财富
`f116/f117/f162/f163/f164/f167` 对应的市值和估值指标。`crawler:hk:sync`
会按 `stocks -> quotes -> periods -> details` 顺序执行。

## Required Environment Variables

推荐在仓库根目录创建共享的 `.env`。Crawler 会按顺序读取 `packages/crawler/.env`、当前工作目录 `.env`、仓库根目录 `.env`。

```bash
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
```

## Optional Environment Variables

```bash
CRAWLER_CONCURRENCY=2
CRAWLER_REQUEST_TIMEOUT_MS=15000
CRAWLER_RETRY_COUNT=3
CRAWLER_JITTER_MIN_MS=300
CRAWLER_JITTER_MAX_MS=800
CRAWLER_COOLDOWN_MINUTES=15
```

## Windows Task Scheduler

Task Scheduler 只负责定时调用 CLI，不会写任何 Windows 专属逻辑到业务代码里。推荐把任务动作配置成：

```powershell
pnpm --dir E:\code\ai-report crawler:hk:sync
```

后续如果切到 `cron`、GitHub Actions 或容器定时任务，直接复用同一组 CLI 即可。
