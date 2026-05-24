import type {
  EastmoneyFinancialDetailRecord,
  EastmoneyFinancialSummaryRecord,
  EastmoneyHongKongQuoteRecord,
  EastmoneyHongKongStockListRecord,
  HkFinancialPeriodRow,
  HkFinancialStatementSnapshotItem,
  HkFinancialStatementSnapshotRow,
  HkStockQuoteRow,
  HongKongStockListItem,
  StatementKind,
} from "../types.js";

const TOTAL_LABEL_KEYWORDS = [
  "合计",
  "总额",
  "净额",
  "总资产",
  "总负债",
  "净资产",
  "全面收益总额",
  "期初现金",
  "期末现金",
  "现金净额",
] as const;

export function isCanonicalHongKongStockCode(value: string) {
  return /^\d{5}$/.test(value.trim());
}

export function toSeccode(code: string) {
  return `${code}.HK`;
}

export function normalizeEastmoneyDateTime(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const matched = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return matched ? matched[1] : null;
}

export function normalizeHongKongStockListRecord(
  record: EastmoneyHongKongStockListRecord,
): HongKongStockListItem | null {
  const code = typeof record.f12 === "string" ? record.f12.trim() : "";
  const name = typeof record.f14 === "string" ? record.f14.trim() : "";
  const industry =
    typeof record.f100 === "string" ? record.f100.trim() || null : null;

  if (!isCanonicalHongKongStockCode(code) || !name) {
    return null;
  }

  return {
    code,
    seccode: toSeccode(code),
    name,
    industry,
    market: "HK",
    source: "eastmoney_hk_list",
  };
}

export function normalizeFinancialSummaryRecords(options: {
  stockCode: string;
  statementKind: StatementKind;
  records: EastmoneyFinancialSummaryRecord[];
  fetchedAt: string;
}) {
  const { stockCode, statementKind, records, fetchedAt } = options;
  const deduped = new Map<string, HkFinancialPeriodRow>();

  for (const record of records) {
    const reportDate = normalizeEastmoneyDateTime(record.REPORT_DATE);
    if (!reportDate || deduped.has(reportDate)) {
      continue;
    }

    deduped.set(reportDate, {
      stock_code: stockCode,
      statement_kind: statementKind,
      report_date: reportDate,
      start_date: normalizeEastmoneyDateTime(record.START_DATE),
      fiscal_year: normalizeOptionalText(record.FISCAL_YEAR),
      report_type: normalizeOptionalText(record.REPORT_TYPE),
      currency: normalizeOptionalText(record.CURRENCY),
      account_standard: normalizeOptionalText(record.ACCOUNT_STANDARD),
      security_name_snapshot: normalizeOptionalText(record.SECURITY_NAME_ABBR),
      fetched_at: fetchedAt,
    });
  }

  return Array.from(deduped.values());
}

export function normalizeFinancialStatementSnapshot(options: {
  stockCode: string;
  statementKind: StatementKind;
  reportDate: string;
  records: EastmoneyFinancialDetailRecord[];
  fetchedAt: string;
}) {
  const { stockCode, statementKind, reportDate, records, fetchedAt } = options;
  const deduped = new Map<string, HkFinancialStatementSnapshotItem>();

  records.forEach((record, index) => {
    const normalizedReportDate = normalizeEastmoneyDateTime(record.REPORT_DATE);
    if (normalizedReportDate !== reportDate) {
      return;
    }

    const itemCode =
      typeof record.STD_ITEM_CODE === "string" ? record.STD_ITEM_CODE.trim() : "";
    const label =
      typeof record.STD_ITEM_NAME === "string" ? record.STD_ITEM_NAME.trim() : "";

    if (!itemCode || !label || deduped.has(itemCode)) {
      return;
    }

    deduped.set(itemCode, {
      item_code: itemCode,
      label,
      amount: typeof record.AMOUNT === "number" ? record.AMOUNT : null,
      date_type_code: normalizeOptionalText(record.DATE_TYPE_CODE),
      fiscal_year: normalizeOptionalText(record.FISCAL_YEAR),
      start_date: normalizeEastmoneyDateTime(record.START_DATE),
      std_report_date: normalizeEastmoneyDateTime(record.STD_REPORT_DATE),
      org_code: normalizeOptionalText(record.ORG_CODE),
      display_order: index + 1,
      is_total: isTotalItem(itemCode, label),
    });
  });

  const items = Array.from(deduped.values());
  if (items.length === 0) {
    return null;
  }

  const snapshot: HkFinancialStatementSnapshotRow = {
    stock_code: stockCode,
    statement_kind: statementKind,
    report_date: reportDate,
    items,
    fetched_at: fetchedAt,
  };

  return snapshot;
}

export function normalizeHongKongQuoteRecord(options: {
  stockCode: string;
  record: EastmoneyHongKongQuoteRecord;
  fetchedAt: string;
}): HkStockQuoteRow | null {
  const { stockCode, record, fetchedAt } = options;
  const returnedCode = typeof record.f57 === "string" ? record.f57.trim() : "";
  if (returnedCode && returnedCode !== stockCode) {
    return null;
  }

  return {
    code: stockCode,
    market_cap: normalizeQuoteNumber(record.f116),
    float_market_cap: normalizeQuoteNumber(record.f117),
    dynamic_pe: normalizeQuoteNumber(record.f162),
    static_pe: normalizeQuoteNumber(record.f163),
    ttm_pe: normalizeQuoteNumber(record.f164),
    price_to_book: normalizeQuoteNumber(record.f167),
    quote_fetched_at: fetchedAt,
  };
}

function isTotalItem(code: string, label: string) {
  return (
    code.endsWith("999") ||
    TOTAL_LABEL_KEYWORDS.some((keyword) => label.includes(keyword))
  );
}

function normalizeOptionalText(value: string | null | undefined) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed || null;
}

function normalizeQuoteNumber(value: number | string | null | undefined) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed === "-") {
    return null;
  }

  const parsed = Number.parseFloat(trimmed.replace(/,/gu, ""));
  return Number.isFinite(parsed) ? parsed : null;
}
