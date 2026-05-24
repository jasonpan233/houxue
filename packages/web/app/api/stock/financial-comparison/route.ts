import {
  getHongKongStockComparisonByReportDate,
  isComparisonViewMode,
} from "@/lib/hk-stock-financial";

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim() ?? "";
  const mode = searchParams.get("mode")?.trim() ?? "";
  const reportDate = searchParams.get("reportDate")?.trim() ?? "";

  if (!code) {
    return jsonError("缺少 code 参数。", 400);
  }

  if (!mode) {
    return jsonError("缺少 mode 参数。", 400);
  }

  if (!isComparisonViewMode(mode)) {
    return jsonError("mode 只支持 yoy 或 qoq。", 400);
  }

  if (!reportDate) {
    return jsonError("缺少 reportDate 参数。", 400);
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
    return jsonError("reportDate 必须是 YYYY-MM-DD 格式。", 400);
  }

  try {
    const statements = await getHongKongStockComparisonByReportDate(
      code,
      mode,
      reportDate,
    );
    return Response.json(statements);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "暂时无法获取该期间的对比财报。";

    if (
      message.startsWith("Unsupported Hong Kong ticker") ||
      message.startsWith("Invalid reportDate") ||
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
