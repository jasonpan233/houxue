export const STATEMENT_KINDS = [
  "balanceSheet",
  "incomeStatement",
  "cashFlowStatement",
] as const;

export type StatementKind = (typeof STATEMENT_KINDS)[number];

export const JOB_NAMES = [
  "hk:stocks",
  "hk:quotes",
  "hk:periods",
  "hk:details",
  "hk:sync",
] as const;

export type JobName = (typeof JOB_NAMES)[number];

export interface HongKongStockListItem {
  code: string;
  seccode: string;
  name: string;
  industry: string | null;
  market: string;
  source: string;
}

export interface HkStockRow {
  code: string;
  seccode: string;
  name: string;
  industry: string | null;
  market: string;
  source: string;
  is_active: boolean;
  last_seen_at: string;
}

export interface HkStockQuoteRow {
  code: string;
  market_cap: number | null;
  float_market_cap: number | null;
  dynamic_pe: number | null;
  static_pe: number | null;
  ttm_pe: number | null;
  price_to_book: number | null;
  quote_fetched_at: string;
}

export interface HkFinancialPeriodRow {
  stock_code: string;
  statement_kind: StatementKind;
  report_date: string;
  start_date: string | null;
  fiscal_year: string | null;
  report_type: string | null;
  currency: string | null;
  account_standard: string | null;
  security_name_snapshot: string | null;
  fetched_at: string;
}

export interface HkFinancialStatementSnapshotItem {
  item_code: string;
  label: string;
  amount: number | null;
  date_type_code: string | null;
  fiscal_year: string | null;
  start_date: string | null;
  std_report_date: string | null;
  org_code: string | null;
  display_order: number;
  is_total: boolean;
}

export interface HkFinancialStatementSnapshotRow {
  stock_code: string;
  statement_kind: StatementKind;
  report_date: string;
  items: HkFinancialStatementSnapshotItem[];
  fetched_at: string;
}

export interface HkFinancialMetricPeriodInputRow {
  statement_kind: StatementKind;
  report_date: string;
  start_date: string | null;
  fiscal_year: string | null;
  report_type: string | null;
  fetched_at: string | null;
}

export interface HkFinancialMetricSnapshotInputRow {
  statement_kind: StatementKind;
  report_date: string;
  items: unknown;
  fetched_at: string | null;
}

export type HkFinancialMetricKey =
  | "currentRatio"
  | "debtAssetRatio"
  | "returnOnEquity"
  | "returnOnAssets"
  | "grossMargin"
  | "netMargin"
  | "operatingCashFlowNet"
  | "investingCashFlowNet"
  | "financingCashFlowNet";

export interface HkFinancialMetricRow {
  report_date: string;
  metric_key: HkFinancialMetricKey;
  metric_label: string;
  unit: string;
  fraction_digits: number;
  value: number | null;
  missing_reasons: string[];
  source_fetched_at: string | null;
  calculated_at: string;
}

export interface StockListPageResult {
  total: number;
  items: HongKongStockListItem[];
}

export interface EastmoneyHongKongStockListRecord {
  f12?: string;
  f14?: string;
  f100?: string | null;
}

export interface EastmoneyHongKongStockListPayload {
  data?: {
    total?: number;
    diff?: EastmoneyHongKongStockListRecord[];
  };
}

export type EastmoneyQuoteValue = number | string | null;

export interface EastmoneyHongKongQuoteRecord {
  f57?: string;
  f58?: string;
  f116?: EastmoneyQuoteValue;
  f117?: EastmoneyQuoteValue;
  f162?: EastmoneyQuoteValue;
  f163?: EastmoneyQuoteValue;
  f164?: EastmoneyQuoteValue;
  f167?: EastmoneyQuoteValue;
}

export interface EastmoneyHongKongQuotePayload {
  data?: EastmoneyHongKongQuoteRecord | null;
}

export interface EastmoneyFinancialSummaryRecord {
  SECUCODE?: string;
  SECURITY_CODE?: string;
  SECURITY_NAME_ABBR?: string;
  REPORT_DATE?: string;
  START_DATE?: string;
  FISCAL_YEAR?: string;
  CURRENCY?: string;
  ACCOUNT_STANDARD?: string;
  REPORT_TYPE?: string;
}

export interface EastmoneyFinancialDetailRecord {
  SECUCODE?: string;
  SECURITY_CODE?: string;
  SECURITY_NAME_ABBR?: string;
  ORG_CODE?: string;
  REPORT_DATE?: string;
  DATE_TYPE_CODE?: string;
  FISCAL_YEAR?: string;
  START_DATE?: string;
  STD_ITEM_CODE?: string;
  STD_ITEM_NAME?: string;
  AMOUNT?: number | null;
  STD_REPORT_DATE?: string;
}

export interface HkStockLookupRow {
  code: string;
  seccode: string;
  name: string;
}

export interface StatementSnapshotCandidateRow {
  stock_code: string;
  statement_kind: StatementKind;
  report_date: string;
  priority: number;
  reason: string;
}

export interface FailureSample {
  scope: string;
  key: string;
  message: string;
}

export interface JobStats {
  success_count: number;
  failure_count: number;
  skip_count: number;
  retried_request_count: number;
  cooldown_trigger_count: number;
  recent_failures: FailureSample[];
  [key: string]: unknown;
}

export interface JobResult {
  jobName: JobName;
  stats: JobStats;
  failed: boolean;
  fatal: boolean;
  errorMessage: string | null;
}

export interface ProgressSnapshot {
  stage: string;
  completed: number;
  total: number;
  remaining: number;
  successCount: number;
  failureCount: number;
  skipCount: number;
  currentKey: string | null;
}

export interface RequestMetrics {
  retryCount: number;
  cooldownTriggerCount: number;
}

export interface CommandOptions {
  code?: string;
  limit?: number;
}
