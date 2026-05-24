import { StockDetailClient } from '@/components/stock/stock-detail-client';
import { getHongKongStockDetailPageData } from '@/lib/hk-stock-financial';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface StockDetailPageProps {
  searchParams: Promise<{
    code?: string | string[] | undefined;
  }>;
}

function pickFirstQueryValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0]?.trim() || "";
  }

  return value?.trim() || "";
}

function toErrorMessage(error: unknown, stockCode: string) {
  if (error instanceof Error) {
    if (error.message.startsWith("Unsupported Hong Kong ticker")) {
      return `不支持的港股代码格式：${stockCode}。请输入 5 位港股代码，例如 00700。`;
    }

    if (error.message.startsWith("Unknown Hong Kong ticker")) {
      return `未找到对应的港股代码：${stockCode}。请输入已收录的 5 位港股代码，例如 00700。`;
    }

    if (error.message.startsWith("No common financial periods returned")) {
      return `暂未同步 ${stockCode} 的财报周期数据，请稍后重试。`;
    }

    if (
      error.message.startsWith("No single-period financial data returned") ||
      error.message.startsWith("No financial detail records returned")
    ) {
      return `${stockCode} 暂无可用财务报表数据，可能尚未同步或上游暂未提供明细。`;
    }

    if (
      error.message.startsWith("Failed to query hk_financial_periods") ||
      error.message.startsWith(
        "Failed to query hk_financial_statement_snapshots",
      ) ||
      error.message.startsWith("Failed to query hk_financial_metrics")
    ) {
      return "暂时无法读取财务报表数据，请稍后重试。";
    }

    return error.message;
  }

  return "暂时无法获取该股票的财务报表，请稍后重试。";
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatMarketValue(value: number | null | undefined) {
  if (!isFiniteNumber(value)) {
    return "--";
  }

  const absValue = Math.abs(value);
  const sign = value < 0 ? "-" : "";

  if (absValue >= 1_000_000_000_000) {
    return `${sign}${(absValue / 1_000_000_000_000).toFixed(2)} 万亿`;
  }

  if (absValue >= 100_000_000) {
    return `${sign}${(absValue / 100_000_000).toFixed(2)} 亿`;
  }

  if (absValue >= 10_000) {
    return `${sign}${(absValue / 10_000).toFixed(2)} 万`;
  }

  return value.toFixed(2);
}

function formatRatioValue(value: number | null | undefined) {
  return isFiniteNumber(value) ? value.toFixed(2) : "--";
}

async function StockDetailPage({ searchParams }: StockDetailPageProps) {
  const { code } = await searchParams;
  const stockCode = pickFirstQueryValue(code);

  if (!stockCode) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-8">
        <Card>
          <CardHeader>
            <CardTitle>请输入港股代码</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              在地址栏通过 code 参数传入 5 位港股代码，例如 /stock?code=00700
              或 /stock?code=09988。
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  let pageData: Awaited<
    ReturnType<typeof getHongKongStockDetailPageData>
  > | null = null;
  let errorMessage = "";

  try {
    pageData = await getHongKongStockDetailPageData(stockCode);
  } catch (error) {
    errorMessage = toErrorMessage(error, stockCode);
  }

  if (!pageData) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-8">
        <Card>
          <CardHeader>
            <CardTitle>数据加载失败</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">{errorMessage}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const title = pageData.stock.name || pageData.stock.code;
  const showCode =
    pageData.stock.name && pageData.stock.name !== pageData.stock.code;
  const quoteMetrics = [
    {
      label: "总市值",
      value: formatMarketValue(pageData.stock.marketCap),
    },
    {
      label: "流通市值",
      value: formatMarketValue(pageData.stock.floatMarketCap),
    },
    {
      label: "动态市盈率",
      value: formatRatioValue(pageData.stock.dynamicPe),
    },
    {
      label: "静态市盈率",
      value: formatRatioValue(pageData.stock.staticPe),
    },
    {
      label: "TTM 市盈率",
      value: formatRatioValue(pageData.stock.ttmPe),
    },
    {
      label: "市净率",
      value: formatRatioValue(pageData.stock.priceToBook),
    },
  ];

  return (
    <div className="container mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div>
                <CardTitle className="text-2xl font-bold">
                  {title}
                  {showCode ? (
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      {pageData.stock.code}
                    </span>
                  ) : null}
                </CardTitle>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge variant="secondary">{pageData.stock.market}</Badge>
                  {pageData.stock.industry ? (
                    <Badge variant="outline">{pageData.stock.industry}</Badge>
                  ) : null}
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {quoteMetrics.map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-md border bg-background px-4 py-3"
                >
                  <div className="text-xs text-muted-foreground">
                    {metric.label}
                  </div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>

            {(pageData.stock.quoteFetchedAt || pageData.stock.fetchedAt) ? (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {pageData.stock.quoteFetchedAt ? (
                  <span>行情指标更新时间：{pageData.stock.quoteFetchedAt}</span>
                ) : null}
                {pageData.stock.fetchedAt ? (
                  <span>财报数据抓取时间：{pageData.stock.fetchedAt}</span>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
        <StockDetailClient
          stockCode={pageData.stock.code}
          periodOptionsByMode={pageData.periodOptionsByMode}
          financialMetrics={pageData.financialMetrics}
          initialReportDate={pageData.initialReportDate}
          initialStatements={pageData.initialStatements}
        />
      </div>
    </div>
  );
}

export default StockDetailPage;
