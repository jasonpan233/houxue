// 财务报表数据类型定义

export interface StockInfo {
  code: string;
  name?: string | null;
  market: string;
  industry?: string | null;
  marketCap?: number | null;
  floatMarketCap?: number | null;
  dynamicPe?: number | null;
  staticPe?: number | null;
  ttmPe?: number | null;
  priceToBook?: number | null;
  quoteFetchedAt?: string;
  fetchedAt?: string;
}

export interface HongKongStockSearchItem {
  code: string;
  name: string;
  industry?: string | null;
}

export interface HongKongStockSearchResponse {
  items: HongKongStockSearchItem[];
}

export type FinancialValue = number | string | null;
export type FinancialViewMode = "single" | "yoy" | "qoq";
export type FinancialStatementKey =
  | "balanceSheet"
  | "incomeStatement"
  | "cashFlowStatement";
export type FinancialMetricKey =
  | "currentRatio"
  | "debtAssetRatio"
  | "returnOnEquity"
  | "returnOnAssets"
  | "grossMargin"
  | "netMargin"
  | "operatingCashFlowNet"
  | "investingCashFlowNet"
  | "financingCashFlowNet";

export interface FinancialItem {
  code: string;
  label: string;
  value: FinancialValue;
  unit?: string;
  isTotal?: boolean;
}

export interface FinancialSection {
  title?: string;
  items: FinancialItem[];
}

export interface StatementSectionsData {
  sections: FinancialSection[];
}

export type FinancialPeriodKind = "annual" | "q1" | "interim" | "q3";
export type FinancialPeriodOrder = 1 | 2 | 3 | 4;

export interface FinancialPeriodOption {
  reportDate: string;
  label: string;
  reportType: string;
  startDate: string | null;
  fiscalYearEndMd: string;
  fiscalYearDisplayYear: number;
  fiscalYearLabel: string;
  periodKind: FinancialPeriodKind;
  periodOrder: FinancialPeriodOrder;
}

export type FinancialPeriodOptionsByMode = Record<
  FinancialViewMode,
  FinancialPeriodOption[]
>;

export type FinancialDefaultReportDates = Record<
  FinancialViewMode,
  string | null
>;

export interface FinancialMetricColumn {
  reportDate: string;
  label: string;
}

export interface FinancialMetricPoint {
  reportDate: string;
  label: string;
  value: number | null;
  missingReasons: string[];
}

export interface FinancialMetricSeries {
  key: FinancialMetricKey;
  label: string;
  unit: string;
  fractionDigits: number;
  points: FinancialMetricPoint[];
}

export interface FinancialMetricsData {
  columns: FinancialMetricColumn[];
  metrics: FinancialMetricSeries[];
  requestedPeriodCount: number;
}

export interface PeriodStatementSet {
  balanceSheet: StatementSectionsData;
  incomeStatement: StatementSectionsData;
  cashFlowStatement: StatementSectionsData;
}

export interface FinancialComparisonItem {
  code: string;
  label: string;
  currentValue: FinancialValue;
  compareValue: FinancialValue;
  deltaValue: number | null;
  deltaPercent: number | null;
  isTotal?: boolean;
}

export interface FinancialComparisonSection {
  title?: string;
  items: FinancialComparisonItem[];
}

export interface ComparisonStatementSectionsData {
  sections: FinancialComparisonSection[];
}

export interface ComparisonStatementSet {
  currentLabel: string;
  balanceSheet: ComparisonStatementSectionsData;
  incomeStatement: ComparisonStatementSectionsData;
  cashFlowStatement: ComparisonStatementSectionsData;
}

export interface FinancialComparisonSeriesColumn {
  reportDate: string;
  label: string;
}

export interface FinancialComparisonSeriesCell {
  value: FinancialValue;
  deltaValue: number | null;
  deltaPercent: number | null;
}

export interface FinancialComparisonSeriesItem {
  code: string;
  label: string;
  cells: FinancialComparisonSeriesCell[];
  isTotal?: boolean;
}

export interface FinancialComparisonSeriesSection {
  title?: string;
  items: FinancialComparisonSeriesItem[];
}

export interface ComparisonStatementSeriesData {
  columns: FinancialComparisonSeriesColumn[];
  sections: FinancialComparisonSeriesSection[];
}

export interface ComparisonSeriesStatementSet {
  columns: FinancialComparisonSeriesColumn[];
  balanceSheet: FinancialComparisonSeriesSection[];
  incomeStatement: FinancialComparisonSeriesSection[];
  cashFlowStatement: FinancialComparisonSeriesSection[];
}
