import {
  getHongKongStockStatementByReportDate,
  getHongKongStockStatementsByReportDate,
  isFinancialStatementKey,
} from "@/lib/hk-stock-financial";

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim() ?? "";
  const reportDate = searchParams.get("reportDate")?.trim() ?? "";
  const statementKey = searchParams.get("statementKey")?.trim() ?? "";

  if (!code) {
    return jsonError("缺少 code 参数。", 400);
  }

  if (!reportDate) {
    return jsonError("缺少 reportDate 参数。", 400);
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
    return jsonError("reportDate 必须是 YYYY-MM-DD 格式。", 400);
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

  try {
    const statements = scopedStatementKey
      ? await getHongKongStockStatementByReportDate(
          code,
          reportDate,
          scopedStatementKey,
        )
      : await getHongKongStockStatementsByReportDate(code, reportDate);

    return Response.json(statements);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "暂时无法获取该期间的财务报表。";

    if (
      message.startsWith("Unsupported Hong Kong ticker") ||
      message.startsWith("Invalid reportDate") ||
      message.startsWith("Invalid statementKey")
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
