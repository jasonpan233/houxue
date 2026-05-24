import {
  getHongKongStockComparisonStatementSeries,
  getHongKongStockComparisonSeries,
  isFinancialStatementKey,
  isComparisonViewMode,
} from "@/lib/hk-stock-financial";

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim() ?? "";
  const mode = searchParams.get("mode")?.trim() ?? "";
  const statementKey = searchParams.get("statementKey")?.trim() ?? "";
  const reportDatesParam = searchParams.get("reportDates")?.trim() ?? "";
  const reportDates = reportDatesParam
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (!code) {
    return jsonError("缺少 code 参数。", 400);
  }

  if (!mode) {
    return jsonError("缺少 mode 参数。", 400);
  }

  if (!isComparisonViewMode(mode)) {
    return jsonError("mode 只支持 yoy 或 qoq。", 400);
  }

  if (statementKey && !isFinancialStatementKey(statementKey)) {
    return jsonError(
      "statementKey 只支持 balanceSheet、incomeStatement 或 cashFlowStatement。",
      400,
    );
  }

  const scopedStatementKey = statementKey && isFinancialStatementKey(statementKey)
    ? statementKey
    : null;

  if (!reportDates.length) {
    return jsonError("缺少 reportDates 参数。", 400);
  }

  const invalidReportDate = reportDates.find(
    (reportDate) => !/^\d{4}-\d{2}-\d{2}$/.test(reportDate),
  );
  if (invalidReportDate) {
    return jsonError("reportDates 必须是 YYYY-MM-DD 格式的逗号分隔列表。", 400);
  }

  try {
    const statements = scopedStatementKey
      ? await getHongKongStockComparisonStatementSeries(
          code,
          mode,
          reportDates,
          scopedStatementKey,
        )
      : await getHongKongStockComparisonSeries(code, mode, reportDates);

    return Response.json(statements);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "暂时无法获取该批次的对比财报。";

    if (
      message.startsWith("Unsupported Hong Kong ticker") ||
      message.startsWith("Invalid reportDate") ||
      message.startsWith("Invalid statementKey") ||
      message.startsWith("Report period is unavailable") ||
      message.startsWith("YoY comparison only supports annual reports")
    ) {
      return jsonError(message, 400);
    }

    if (
      message.startsWith("Unknown Hong Kong ticker") ||
      message.startsWith("No financial detail records returned")
    ) {
      return jsonError(message, 404);
    }

    return jsonError(message, 502);
  }
}
