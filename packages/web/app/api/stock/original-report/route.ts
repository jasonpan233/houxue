import type { FinancialPeriodKind } from "@/lib/types";
import {
  buildOriginalReportFallbackUrl,
  findOriginalHongKongReport,
} from "@/lib/hkex-original-report";

const FINANCIAL_PERIOD_KINDS = new Set<FinancialPeriodKind>([
  "annual",
  "q1",
  "interim",
  "q3",
]);

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

function normalizeHongKongStockCode(value: string) {
  const trimmedValue = value.trim();
  return /^\d{1,5}$/.test(trimmedValue)
    ? trimmedValue.padStart(5, "0")
    : "";
}

function isFinancialPeriodKind(value: string): value is FinancialPeriodKind {
  return FINANCIAL_PERIOD_KINDS.has(value as FinancialPeriodKind);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = normalizeHongKongStockCode(searchParams.get("code") ?? "");
  const reportDate = searchParams.get("reportDate")?.trim() ?? "";
  const periodKindParam = searchParams.get("periodKind")?.trim() ?? "";
  const fiscalYearParam = searchParams.get("fiscalYear")?.trim() ?? "";

  if (!code) {
    return jsonError("code 必须是 1 到 5 位港股数字代码。", 400);
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
    return jsonError("reportDate 必须是 YYYY-MM-DD 格式。", 400);
  }

  if (!isFinancialPeriodKind(periodKindParam)) {
    return jsonError("periodKind 必须是 annual、q1、interim 或 q3。", 400);
  }

  if (fiscalYearParam && !/^\d{4}$/.test(fiscalYearParam)) {
    return jsonError("fiscalYear 必须是 4 位年份。", 400);
  }

  const periodKind = periodKindParam;
  const fallbackUrl = buildOriginalReportFallbackUrl({
    reportDate,
    periodKind,
  });

  try {
    const result = await findOriginalHongKongReport({
      code,
      reportDate,
      periodKind,
      fiscalYear: fiscalYearParam
        ? Number(fiscalYearParam)
        : Number(reportDate.slice(0, 4)),
    });

    return Response.redirect(result.fileUrl ?? result.fallbackUrl, 302);
  } catch {
    return Response.redirect(fallbackUrl, 302);
  }
}
