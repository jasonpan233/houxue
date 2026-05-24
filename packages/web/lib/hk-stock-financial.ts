import type {
  ComparisonStatementSeriesData,
  ComparisonSeriesStatementSet,
  ComparisonStatementSet,
  FinancialStatementKey,
  FinancialComparisonItem,
  FinancialComparisonSeriesCell,
  FinancialComparisonSeriesColumn,
  FinancialComparisonSeriesItem,
  FinancialComparisonSeriesSection,
  FinancialComparisonSection,
  FinancialDefaultReportDates,
  FinancialItem,
  FinancialMetricKey,
  FinancialMetricsData,
  FinancialMetricSeries,
  FinancialPeriodKind,
  FinancialPeriodOrder,
  FinancialPeriodOption,
  FinancialPeriodOptionsByMode,
  FinancialSection,
  FinancialValue,
  FinancialViewMode,
  PeriodStatementSet,
  StatementSectionsData,
  StockInfo,
} from "./types.ts";
import { getHongKongStockByCode } from "./hk-stock-search-server";
import { getSupabaseServiceRoleClient } from "./supabase-server";

type StatementKey = FinancialStatementKey;
type ComparisonViewMode = Exclude<FinancialViewMode, "single">;

interface HongKongTickerInfo {
  displaySymbol: string;
  stockCode: string;
}

interface SupabaseFinancialPeriodRow {
  statement_kind: string;
  report_date: string;
  start_date: string | null;
  fiscal_year: string | null;
  report_type: string | null;
  security_name_snapshot: string | null;
  fetched_at: string;
}

interface FinancialPeriodRow {
  statementKey: StatementKey;
  reportDate: string;
  startDate: string | null;
  fiscalYearEndMd: string | null;
  reportType: string;
  stockName: string | null;
  fetchedAt: string | null;
}

interface SupabaseFinancialStatementSnapshotRow {
  statement_kind: string;
  report_date: string;
  items: unknown;
  fetched_at: string;
}

interface SupabaseFinancialStatementSnapshotItem {
  item_code?: unknown;
  label?: unknown;
  amount?: unknown;
  display_order?: unknown;
  is_total?: unknown;
}

interface SupabaseFinancialMetricRow {
  report_date: string;
  metric_key: string;
  value: unknown;
  missing_reasons: unknown;
}

interface FinancialItemRow {
  statementKey: StatementKey;
  reportDate: string;
  code: string;
  label: string;
  amount: number | null;
  displayOrder: number;
  isTotal: boolean;
  fetchedAt: string | null;
}

interface FinancialStatementSnapshotRow {
  statementKey: StatementKey;
  reportDate: string;
  items: FinancialItemRow[];
  fetchedAt: string | null;
}

interface NormalizedSummaryRecord {
  reportDate: string;
  startDate: string | null;
  fiscalYearEndMd: string | null;
  reportType: string;
  stockName: string | null;
}

interface NormalizedDetailItem {
  code: string;
  label: string;
  value: number | null;
  isTotal: boolean;
}

interface SectionDefinition {
  title: string;
  match: (item: NormalizedDetailItem) => boolean;
}

interface StatementItemsSet {
  balanceSheet: NormalizedDetailItem[];
  incomeStatement: NormalizedDetailItem[];
  cashFlowStatement: NormalizedDetailItem[];
}

interface ComparisonPeriodContext {
  currentReportDate: string;
  compareReportDate: string;
  currentLabel: string;
  requiredReportDates: string[];
  currentSubtractReportDate: string | null;
  compareSubtractReportDate: string | null;
}

interface ComparisonSeriesSectionAccumulator {
  title?: string;
  items: FinancialComparisonSeriesItem[];
  itemIndexByKey: Map<string, number>;
}

interface FinancialMetricDefinition {
  key: FinancialMetricKey;
  label: string;
  unit: string;
  fractionDigits: number;
}

interface StoredFinancialMetricRow {
  reportDate: string;
  metricKey: FinancialMetricKey;
  value: number | null;
  missingReasons: string[];
}

export interface StockDetailPageData {
  stock: StockInfo;
  periodOptionsByMode: FinancialPeriodOptionsByMode;
  defaultReportDates: FinancialDefaultReportDates;
  financialMetrics: FinancialMetricsData;
  initialReportDate: string;
  initialStatements: PeriodStatementSet;
}

const STATEMENT_KEYS: StatementKey[] = [
  "balanceSheet",
  "incomeStatement",
  "cashFlowStatement",
];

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
];

const PERIOD_KIND_TO_ORDER: Record<FinancialPeriodKind, FinancialPeriodOrder> = {
  q1: 1,
  interim: 2,
  q3: 3,
  annual: 4,
};

const FINANCIAL_METRIC_REQUESTED_PERIOD_COUNT = 8;
const MISSING_DATABASE_METRIC_REASON = "数据库暂无指标，请等待下次爬取";
const EMPTY_DATABASE_METRIC_REASON = "数据库指标值为空";
const FINANCIAL_METRIC_KEYS: FinancialMetricKey[] = [
  "currentRatio",
  "debtAssetRatio",
  "returnOnEquity",
  "returnOnAssets",
  "grossMargin",
  "netMargin",
  "operatingCashFlowNet",
  "investingCashFlowNet",
  "financingCashFlowNet",
];

export async function getHongKongStockDetailPageData(
  inputCode: string,
): Promise<StockDetailPageData> {
  const { tickerInfo, stock } = await resolveHongKongTicker(inputCode);
  const {
    periodGroups,
    periodOptions,
    latestFetchedAt: periodsFetchedAt,
  } = await getFinancialPeriodsByStatementKey(tickerInfo.stockCode);

  if (!periodOptions.length) {
    throw new Error(
      `No common financial periods returned for ${tickerInfo.displaySymbol}`,
    );
  }

  const periodOptionsByMode = buildPeriodOptionsByMode(periodOptions);
  const {
    statements: initialStatements,
    latestFetchedAt: detailFetchedAt,
    reportDate: initialReportDate,
  } = await getFirstAvailablePeriodStatements({
    stockCode: tickerInfo.stockCode,
    periodOptions,
  });
  const defaultReportDates = {
    ...buildDefaultReportDates(periodOptionsByMode),
    single: initialReportDate,
  };
  const financialMetrics = await getHongKongStockFinancialMetricsInternal({
    stockCode: tickerInfo.stockCode,
    periodOptions,
  });
  const latestFetchedAt = findLatestFetchedAt([
    periodsFetchedAt,
    detailFetchedAt,
  ]);

  return {
    stock: {
      code: tickerInfo.displaySymbol,
      name: findFirstStockName(periodGroups) ?? stock.name,
      market: "港股",
      industry: stock.industry,
      marketCap: stock.marketCap,
      floatMarketCap: stock.floatMarketCap,
      dynamicPe: stock.dynamicPe,
      staticPe: stock.staticPe,
      ttmPe: stock.ttmPe,
      priceToBook: stock.priceToBook,
      quoteFetchedAt: stock.quoteFetchedAt
        ? formatTimestamp(stock.quoteFetchedAt)
        : undefined,
      fetchedAt: latestFetchedAt ? formatTimestamp(latestFetchedAt) : undefined,
    },
    periodOptionsByMode,
    defaultReportDates,
    financialMetrics,
    initialReportDate,
    initialStatements,
  };
}

export async function getHongKongStockStatementsByReportDate(
  inputCode: string,
  reportDate: string,
): Promise<PeriodStatementSet> {
  if (!isValidReportDate(reportDate)) {
    throw new Error(`Invalid reportDate: ${reportDate}`);
  }

  const { tickerInfo } = await resolveHongKongTicker(inputCode);

  return (
    await getHongKongStockStatementsByReportDateInternal({
      stockCode: tickerInfo.stockCode,
      reportDate,
    })
  ).statements;
}

export async function getHongKongStockStatementByReportDate(
  inputCode: string,
  reportDate: string,
  statementKey: FinancialStatementKey,
): Promise<StatementSectionsData> {
  if (!isValidReportDate(reportDate)) {
    throw new Error(`Invalid reportDate: ${reportDate}`);
  }

  if (!isStatementKey(statementKey)) {
    throw new Error(`Invalid statementKey: ${statementKey}`);
  }

  const { tickerInfo } = await resolveHongKongTicker(inputCode);

  return (
    await getHongKongStockStatementByReportDateInternal({
      stockCode: tickerInfo.stockCode,
      reportDate,
      statementKey,
    })
  ).statement;
}

export async function getHongKongStockComparisonByReportDate(
  inputCode: string,
  mode: ComparisonViewMode,
  reportDate: string,
): Promise<ComparisonStatementSet> {
  if (!isValidReportDate(reportDate)) {
    throw new Error(`Invalid reportDate: ${reportDate}`);
  }

  const { tickerInfo } = await resolveHongKongTicker(inputCode);
  const { periodOptions } = await getFinancialPeriodsByStatementKey(
    tickerInfo.stockCode,
  );
  const comparisonContext = resolveComparisonPeriodContext(
    mode,
    reportDate,
    periodOptions,
  );
  const { statementItemsByDate } = await getStatementItemsByReportDates({
    stockCode: tickerInfo.stockCode,
    reportDates: comparisonContext.requiredReportDates,
  });

  return buildComparisonStatementSet({
    mode,
    comparisonContext,
    statementItemsByDate,
  });
}

export async function getHongKongStockComparisonSeries(
  inputCode: string,
  mode: ComparisonViewMode,
  reportDates: string[],
): Promise<ComparisonSeriesStatementSet> {
  const normalizedReportDates = [...new Set(reportDates.map((value) => value.trim()))]
    .filter(Boolean);
  const invalidReportDate = normalizedReportDates.find(
    (reportDate) => !isValidReportDate(reportDate),
  );

  if (invalidReportDate) {
    throw new Error(`Invalid reportDate: ${invalidReportDate}`);
  }

  const { tickerInfo } = await resolveHongKongTicker(inputCode);
  const { periodOptions } = await getFinancialPeriodsByStatementKey(
    tickerInfo.stockCode,
  );
  const comparisonContexts = normalizedReportDates.map((reportDate) =>
    resolveComparisonPeriodContext(mode, reportDate, periodOptions),
  );
  const { statementItemsByDate } = await getStatementItemsByReportDates({
    stockCode: tickerInfo.stockCode,
    reportDates: comparisonContexts.flatMap(
      (comparisonContext) => comparisonContext.requiredReportDates,
    ),
  });

  return buildComparisonSeriesStatementSet({
    mode,
    comparisonContexts,
    statementItemsByDate,
  });
}

export async function getHongKongStockComparisonStatementSeries(
  inputCode: string,
  mode: ComparisonViewMode,
  reportDates: string[],
  statementKey: FinancialStatementKey,
): Promise<ComparisonStatementSeriesData> {
  const normalizedReportDates = [...new Set(reportDates.map((value) => value.trim()))]
    .filter(Boolean);
  const invalidReportDate = normalizedReportDates.find(
    (reportDate) => !isValidReportDate(reportDate),
  );

  if (invalidReportDate) {
    throw new Error(`Invalid reportDate: ${invalidReportDate}`);
  }

  if (!isStatementKey(statementKey)) {
    throw new Error(`Invalid statementKey: ${statementKey}`);
  }

  const { tickerInfo } = await resolveHongKongTicker(inputCode);
  const { periodOptions } = await getFinancialPeriodsByStatementKey(
    tickerInfo.stockCode,
  );
  const comparisonContexts = normalizedReportDates.map((reportDate) =>
    resolveComparisonPeriodContext(mode, reportDate, periodOptions),
  );
  const { statementItemsByDate } = await getStatementItemsByReportDates({
    stockCode: tickerInfo.stockCode,
    reportDates: comparisonContexts.flatMap((comparisonContext) =>
      getRequiredReportDatesForComparisonStatement(
        mode,
        statementKey,
        comparisonContext,
      ),
    ),
    statementKeys: [statementKey],
  });

  return buildComparisonStatementSeriesData({
    mode,
    statementKey,
    comparisonContexts,
    statementItemsByDate,
  });
}

export function buildCommonPeriodOptions(
  periodGroups: Array<FinancialPeriodRow[]>,
): FinancialPeriodOption[] {
  const normalizedGroups = periodGroups.map((group) =>
    group
      .map(normalizeSummaryRecord)
      .filter((record): record is NormalizedSummaryRecord => record !== null),
  );

  const [firstGroup, ...restGroups] = normalizedGroups;
  if (!firstGroup?.length) {
    return [];
  }

  const commonSet = new Set(firstGroup.map((record) => record.reportDate));
  for (const group of restGroups) {
    const currentSet = new Set(group.map((record) => record.reportDate));
    for (const reportDate of [...commonSet]) {
      if (!currentSet.has(reportDate)) {
        commonSet.delete(reportDate);
      }
    }
  }

  const seen = new Set<string>();

  return firstGroup.reduce<FinancialPeriodOption[]>((options, record) => {
    if (!commonSet.has(record.reportDate) || seen.has(record.reportDate)) {
      return options;
    }

    seen.add(record.reportDate);
    const option = toFinancialPeriodOption(record);
    if (!option) {
      return options;
    }

    options.push(option);

    return options;
  }, []);
}

export function buildPeriodOptionsByMode(
  periodOptions: FinancialPeriodOption[],
): FinancialPeriodOptionsByMode {
  return {
    single: periodOptions,
    yoy: periodOptions
      .filter((option) => isYoyComparisonAvailable(option, periodOptions))
      .map((option) => ({
        ...option,
        label: buildYoyPeriodLabel(option),
      })),
    qoq: periodOptions
      .filter((option) => isQoqComparisonAvailable(option, periodOptions))
      .map((option) => ({
        ...option,
        label: buildQoqPeriodLabel(option),
      })),
  };
}

export function buildDefaultReportDates(
  periodOptionsByMode: FinancialPeriodOptionsByMode,
): FinancialDefaultReportDates {
  return {
    single: periodOptionsByMode.single[0]?.reportDate ?? null,
    yoy: periodOptionsByMode.yoy[0]?.reportDate ?? null,
    qoq: periodOptionsByMode.qoq[0]?.reportDate ?? null,
  };
}

export function buildStatementSections(
  statementKey: StatementKey,
  records: FinancialItemRow[],
): StatementSectionsData {
  return buildStatementSectionsFromItems(statementKey, normalizeDetailItems(records));
}

export function isValidReportDate(reportDate: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(reportDate);
}

export function isComparisonViewMode(
  mode: string,
): mode is ComparisonViewMode {
  return mode === "yoy" || mode === "qoq";
}

export function isFinancialStatementKey(
  value: string,
): value is FinancialStatementKey {
  return isStatementKey(value);
}

export function toPeriodLabel(reportDate: string) {
  const [year, month, day] = reportDate.split("-");
  const monthDay = `${month}-${day}`;

  switch (monthDay) {
    case "12-31":
      return `${year}年度`;
    case "09-30":
      return `${year}Q3`;
    case "06-30":
      return `${year}中报`;
    case "03-31":
      return `${year}Q1`;
    default:
      return reportDate;
  }
}

function toFinancialPeriodOption(
  record: NormalizedSummaryRecord,
): FinancialPeriodOption | null {
  const fiscalYearEndMd = resolveFiscalYearEndMd(record);
  if (!fiscalYearEndMd) {
    return null;
  }

  const periodKind = resolvePeriodKind(record, fiscalYearEndMd);
  const periodOrder = PERIOD_KIND_TO_ORDER[periodKind];
  const fiscalYearDisplayYear = resolveFiscalYearDisplayYear(
    record.reportDate,
    fiscalYearEndMd,
  );
  const fiscalYearLabel = `${fiscalYearDisplayYear}财年`;

  return {
    reportDate: record.reportDate,
    label: buildSinglePeriodLabel({
      fiscalYearLabel,
      periodKind,
      reportDate: record.reportDate,
    }),
    reportType: record.reportType,
    startDate: record.startDate,
    fiscalYearEndMd,
    fiscalYearDisplayYear,
    fiscalYearLabel,
    periodKind,
    periodOrder,
  };
}

function buildSinglePeriodLabel(option: Pick<
  FinancialPeriodOption,
  "fiscalYearLabel" | "periodKind" | "reportDate"
>) {
  switch (option.periodKind) {
    case "annual":
      return `${option.fiscalYearLabel}年报`;
    case "q3":
      return `${option.fiscalYearLabel}Q3`;
    case "interim":
      return `${option.fiscalYearLabel}中报`;
    case "q1":
      return `${option.fiscalYearLabel}Q1`;
    default:
      return toPeriodLabel(option.reportDate);
  }
}

function buildYoyPeriodLabel(option: FinancialPeriodOption) {
  return option.fiscalYearLabel;
}

function buildQoqPeriodLabel(option: FinancialPeriodOption) {
  return buildSinglePeriodLabel(option);
}

function resolveFiscalYearEndMd(record: NormalizedSummaryRecord) {
  const normalizedFiscalYearEndMd = normalizeFiscalYearEndMd(
    record.fiscalYearEndMd,
  );
  if (normalizedFiscalYearEndMd) {
    return normalizedFiscalYearEndMd;
  }

  if (record.reportType.includes("年报")) {
    return record.reportDate.slice(5);
  }

  if (!record.startDate) {
    return null;
  }

  return getPreviousDayMonthDay(record.startDate);
}

function normalizeFiscalYearEndMd(value: string | null) {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const shortMatch = trimmed.match(/^(\d{1,2})-(\d{1,2})$/);
  if (shortMatch) {
    return `${shortMatch[1]!.padStart(2, "0")}-${shortMatch[2]!.padStart(2, "0")}`;
  }

  if (isValidReportDate(trimmed)) {
    return trimmed.slice(5);
  }

  const fullMatch = trimmed.match(/^\d{4}-(\d{1,2})-(\d{1,2})$/);
  if (fullMatch) {
    return `${fullMatch[1]!.padStart(2, "0")}-${fullMatch[2]!.padStart(2, "0")}`;
  }

  return null;
}

function getPreviousDayMonthDay(dateString: string) {
  const date = createUtcDate(dateString);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(5, 10);
}

function resolveFiscalYearDisplayYear(
  reportDate: string,
  fiscalYearEndMd: string,
) {
  const reportYear = Number(reportDate.slice(0, 4));
  return reportDate.slice(5) > fiscalYearEndMd ? reportYear + 1 : reportYear;
}

function resolvePeriodKind(
  record: NormalizedSummaryRecord,
  fiscalYearEndMd: string,
): FinancialPeriodKind {
  const reportType = record.reportType.trim();

  if (reportType.includes("年报")) {
    return "annual";
  }

  if (reportType.includes("三季")) {
    return "q3";
  }

  if (reportType.includes("中报") || reportType.includes("半年")) {
    return "interim";
  }

  if (reportType.includes("一季")) {
    return "q1";
  }

  const boundaries = getFiscalYearBoundaryReportDates(
    record.reportDate,
    fiscalYearEndMd,
  );

  if (record.reportDate === boundaries.annual) {
    return "annual";
  }

  if (record.reportDate === boundaries.q3) {
    return "q3";
  }

  if (record.reportDate === boundaries.interim) {
    return "interim";
  }

  return "q1";
}

function getFiscalYearBoundaryReportDates(
  reportDate: string,
  fiscalYearEndMd: string,
) {
  const fiscalYearDisplayYear = resolveFiscalYearDisplayYear(
    reportDate,
    fiscalYearEndMd,
  );
  const fiscalYearEndDate = createUtcDate(
    `${fiscalYearDisplayYear}-${fiscalYearEndMd}`,
  );
  const previousFiscalYearEndDate = new Date(fiscalYearEndDate);
  previousFiscalYearEndDate.setUTCFullYear(
    previousFiscalYearEndDate.getUTCFullYear() - 1,
  );
  const fiscalYearStartDate = addUtcDays(previousFiscalYearEndDate, 1);

  return {
    q1: formatUtcDate(addUtcDays(addUtcMonths(fiscalYearStartDate, 3), -1)),
    interim: formatUtcDate(
      addUtcDays(addUtcMonths(fiscalYearStartDate, 6), -1),
    ),
    q3: formatUtcDate(addUtcDays(addUtcMonths(fiscalYearStartDate, 9), -1)),
    annual: formatUtcDate(fiscalYearEndDate),
  };
}

function createUtcDate(dateString: string) {
  return new Date(`${dateString}T00:00:00Z`);
}

function addUtcMonths(date: Date, months: number) {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

function addUtcDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function formatUtcDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function normalizeHongKongTicker(input: string): HongKongTickerInfo {
  const trimmed = input.trim();

  if (!/^\d{5}$/.test(trimmed)) {
    throw new Error(`Unsupported Hong Kong ticker: ${input}`);
  }

  return {
    displaySymbol: trimmed,
    stockCode: trimmed,
  };
}

async function resolveHongKongTicker(inputCode: string) {
  const tickerInfo = normalizeHongKongTicker(inputCode);
  const stock = await getHongKongStockByCode(tickerInfo.stockCode);

  if (!stock) {
    throw new Error(`Unknown Hong Kong ticker: ${inputCode}`);
  }

  return {
    tickerInfo,
    stock,
  };
}

async function getFinancialPeriodsByStatementKey(stockCode: string) {
  const { data, error } = await getSupabaseServiceRoleClient()
    .from("hk_financial_periods")
    .select(
      "statement_kind,report_date,start_date,fiscal_year,report_type,security_name_snapshot,fetched_at",
    )
    .eq("stock_code", stockCode)
    .in("statement_kind", STATEMENT_KEYS)
    .order("statement_kind", { ascending: true })
    .order("report_date", { ascending: false });

  if (error) {
    throw new Error(`Failed to query hk_financial_periods: ${error.message}`);
  }

  const rows = (data ?? [])
    .map(normalizeFinancialPeriodRow)
    .filter((row): row is FinancialPeriodRow => row !== null);
  const periodGroups = STATEMENT_KEYS.map((statementKey) =>
    rows.filter((row) => row.statementKey === statementKey),
  );

  return {
    periodGroups,
    periodOptions: buildCommonPeriodOptions(periodGroups),
    latestFetchedAt: findLatestFetchedAt(rows.map((row) => row.fetchedAt)),
  };
}

async function getHongKongStockStatementsByReportDateInternal({
  stockCode,
  reportDate,
  allowIncomplete = false,
}: {
  stockCode: string;
  reportDate: string;
  allowIncomplete?: boolean;
}): Promise<{
  statements: PeriodStatementSet;
  latestFetchedAt: string | null;
}> {
  const { statementItemsByDate, latestFetchedAt } =
    await getStatementItemsByReportDates({
      stockCode,
      reportDates: [reportDate],
      allowIncomplete,
    });
  const statementItems = statementItemsByDate[reportDate];

  if (!statementItems || !hasAnyStatementItems(statementItems)) {
    throw new Error(
      `No financial detail records returned for ${stockCode} on ${reportDate}`,
    );
  }

  return {
    statements: buildPeriodStatementSet(statementItems),
    latestFetchedAt,
  };
}

async function getFirstAvailablePeriodStatements({
  stockCode,
  periodOptions,
}: {
  stockCode: string;
  periodOptions: FinancialPeriodOption[];
}): Promise<{
  reportDate: string;
  statements: PeriodStatementSet;
  latestFetchedAt: string | null;
}> {
  let latestMissingDetailError: Error | null = null;

  for (const option of periodOptions) {
    try {
      const result = await getHongKongStockStatementsByReportDateInternal({
        stockCode,
        reportDate: option.reportDate,
        allowIncomplete: true,
      });

      return {
        reportDate: option.reportDate,
        ...result,
      };
    } catch (error) {
      if (!isMissingFinancialDetailError(error)) {
        throw error;
      }

      latestMissingDetailError = error;
    }
  }

  throw (
    latestMissingDetailError ??
    new Error(`No single-period financial data returned for ${stockCode}`)
  );
}

function hasAnyStatementItems(statementItems: StatementItemsSet) {
  return STATEMENT_KEYS.some((statementKey) => statementItems[statementKey].length);
}

function isMissingFinancialDetailError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    error.message.startsWith("No financial detail records returned")
  );
}

async function getHongKongStockStatementByReportDateInternal({
  stockCode,
  reportDate,
  statementKey,
}: {
  stockCode: string;
  reportDate: string;
  statementKey: StatementKey;
}): Promise<{
  statement: StatementSectionsData;
  latestFetchedAt: string | null;
}> {
  const { statementItemsByDate, latestFetchedAt } =
    await getStatementItemsByReportDates({
      stockCode,
      reportDates: [reportDate],
      statementKeys: [statementKey],
    });
  const statementItems = statementItemsByDate[reportDate]?.[statementKey] ?? [];

  if (!statementItems.length) {
    throw new Error(
      `No financial detail records returned for ${stockCode} on ${reportDate}`,
    );
  }

  return {
    statement: buildStatementSectionsFromItems(statementKey, statementItems),
    latestFetchedAt,
  };
}

async function getStatementItemsByReportDates({
  stockCode,
  reportDates,
  statementKeys,
  allowIncomplete = false,
}: {
  stockCode: string;
  reportDates: string[];
  statementKeys?: StatementKey[];
  allowIncomplete?: boolean;
}): Promise<{
  statementItemsByDate: Record<string, StatementItemsSet>;
  latestFetchedAt: string | null;
}> {
  const uniqueReportDates = [...new Set(reportDates)];
  const requestedStatementKeys = statementKeys?.length
    ? [...new Set(statementKeys)]
    : STATEMENT_KEYS;

  if (!uniqueReportDates.length) {
    return {
      statementItemsByDate: {},
      latestFetchedAt: null,
    };
  }

  const { data, error } = await getSupabaseServiceRoleClient()
    .from("hk_financial_statement_snapshots")
    .select("statement_kind,report_date,items,fetched_at")
    .eq("stock_code", stockCode)
    .in("statement_kind", requestedStatementKeys)
    .in("report_date", uniqueReportDates)
    .order("statement_kind", { ascending: true })
    .order("report_date", { ascending: false });

  if (error) {
    throw new Error(
      `Failed to query hk_financial_statement_snapshots: ${error.message}`,
    );
  }

  const snapshots = (data ?? [])
    .map(normalizeFinancialStatementSnapshotRow)
    .filter((row): row is FinancialStatementSnapshotRow => row !== null);
  const rowsByReportDate = new Map<
    string,
    Partial<Record<StatementKey, NormalizedDetailItem[]>>
  >();

  snapshots.forEach((snapshot) => {
    const current = rowsByReportDate.get(snapshot.reportDate) ?? {};
    current[snapshot.statementKey] = normalizeDetailItems(snapshot.items);
    rowsByReportDate.set(snapshot.reportDate, current);
  });

  const statementItemsByDate = uniqueReportDates.reduce<
    Record<string, StatementItemsSet>
  >((allItems, currentReportDate) => {
    const groupedRows = rowsByReportDate.get(currentReportDate) ?? {};

    const statements = STATEMENT_KEYS.reduce<Partial<StatementItemsSet>>(
      (currentStatements, statementKey) => {
        const statementRows = groupedRows[statementKey] ?? [];

        if (
          requestedStatementKeys.includes(statementKey) &&
          !statementRows.length &&
          !allowIncomplete
        ) {
          throw new Error(
            `No financial detail records returned for ${stockCode} on ${currentReportDate}`,
          );
        }

        currentStatements[statementKey] = statementRows;
        return currentStatements;
      },
      {},
    );

    allItems[currentReportDate] = {
      balanceSheet: statements.balanceSheet ?? [],
      incomeStatement: statements.incomeStatement ?? [],
      cashFlowStatement: statements.cashFlowStatement ?? [],
    };

    return allItems;
  }, {});

  return {
    statementItemsByDate,
    latestFetchedAt: findLatestFetchedAt(snapshots.map((row) => row.fetchedAt)),
  };
}

async function getHongKongStockFinancialMetricsInternal({
  stockCode,
  periodOptions,
}: {
  stockCode: string;
  periodOptions: FinancialPeriodOption[];
}): Promise<FinancialMetricsData> {
  const latestAnnualOptions = periodOptions
    .filter((option) => option.periodKind === "annual")
    .slice(0, FINANCIAL_METRIC_REQUESTED_PERIOD_COUNT);
  const metricPeriodOptions = [...latestAnnualOptions].reverse();
  const metricRowsByKey = await getStoredFinancialMetricRows({
    stockCode,
    reportDates: metricPeriodOptions.map((option) => option.reportDate),
  });

  return buildFinancialMetricsData({
    metricPeriodOptions,
    metricRowsByKey,
  });
}

function buildFinancialMetricsData({
  metricPeriodOptions,
  metricRowsByKey,
}: {
  metricPeriodOptions: FinancialPeriodOption[];
  metricRowsByKey: Map<string, StoredFinancialMetricRow>;
}): FinancialMetricsData {
  const definitions = getFinancialMetricDefinitions();
  const columns = metricPeriodOptions.map((option) => ({
    reportDate: option.reportDate,
    label: option.fiscalYearLabel,
  }));
  const metrics: FinancialMetricSeries[] = definitions.map((definition) => ({
    key: definition.key,
    label: definition.label,
    unit: definition.unit,
    fractionDigits: definition.fractionDigits,
    points: metricPeriodOptions.map((option) => {
      const storedMetric = metricRowsByKey.get(
        buildStoredMetricKey(option.reportDate, definition.key),
      );

      return {
        reportDate: option.reportDate,
        label: option.fiscalYearLabel,
        value: storedMetric?.value ?? null,
        missingReasons: getStoredMetricMissingReasons(storedMetric),
      };
    }),
  }));

  return {
    columns,
    metrics,
    requestedPeriodCount: FINANCIAL_METRIC_REQUESTED_PERIOD_COUNT,
  };
}

async function getStoredFinancialMetricRows({
  stockCode,
  reportDates,
}: {
  stockCode: string;
  reportDates: string[];
}) {
  const uniqueReportDates = [...new Set(reportDates)];
  const metricRowsByKey = new Map<string, StoredFinancialMetricRow>();

  if (!uniqueReportDates.length) {
    return metricRowsByKey;
  }

  const { data, error } = await getSupabaseServiceRoleClient()
    .from("hk_financial_metrics")
    .select("report_date,metric_key,value,missing_reasons")
    .eq("stock_code", stockCode)
    .in("report_date", uniqueReportDates);

  if (error) {
    throw new Error(`Failed to query hk_financial_metrics: ${error.message}`);
  }

  (data ?? [])
    .map(normalizeFinancialMetricRow)
    .filter((row): row is StoredFinancialMetricRow => row !== null)
    .forEach((row) => {
      metricRowsByKey.set(buildStoredMetricKey(row.reportDate, row.metricKey), row);
    });

  return metricRowsByKey;
}

function normalizeFinancialMetricRow(
  row: SupabaseFinancialMetricRow,
): StoredFinancialMetricRow | null {
  if (!isValidReportDate(row.report_date) || !isFinancialMetricKey(row.metric_key)) {
    return null;
  }

  return {
    reportDate: row.report_date,
    metricKey: row.metric_key,
    value: parseNumericValue(row.value),
    missingReasons: parseMissingReasons(row.missing_reasons),
  };
}

function buildStoredMetricKey(reportDate: string, metricKey: FinancialMetricKey) {
  return `${reportDate}:${metricKey}`;
}

function getStoredMetricMissingReasons(
  metric: StoredFinancialMetricRow | undefined,
) {
  if (!metric) {
    return [MISSING_DATABASE_METRIC_REASON];
  }

  if (metric.value === null && !metric.missingReasons.length) {
    return [EMPTY_DATABASE_METRIC_REASON];
  }

  return metric.missingReasons;
}

function getFinancialMetricDefinitions(): FinancialMetricDefinition[] {
  return [
    {
      key: "currentRatio",
      label: "流动比率",
      unit: "倍",
      fractionDigits: 2,
    },
    {
      key: "debtAssetRatio",
      label: "资产负债率",
      unit: "%",
      fractionDigits: 2,
    },
    {
      key: "returnOnEquity",
      label: "净资产收益率",
      unit: "%",
      fractionDigits: 2,
    },
    {
      key: "returnOnAssets",
      label: "总资产收益率",
      unit: "%",
      fractionDigits: 2,
    },
    {
      key: "grossMargin",
      label: "毛利率",
      unit: "%",
      fractionDigits: 2,
    },
    {
      key: "netMargin",
      label: "净利率",
      unit: "%",
      fractionDigits: 2,
    },
    {
      key: "operatingCashFlowNet",
      label: "经营业务现金净额",
      unit: "亿",
      fractionDigits: 2,
    },
    {
      key: "investingCashFlowNet",
      label: "投资业务现金净额",
      unit: "亿",
      fractionDigits: 2,
    },
    {
      key: "financingCashFlowNet",
      label: "融资业务现金净额",
      unit: "亿",
      fractionDigits: 2,
    },
  ];
}

function buildPeriodStatementSet(statementItems: StatementItemsSet): PeriodStatementSet {
  return {
    balanceSheet: buildStatementSectionsFromItems(
      "balanceSheet",
      statementItems.balanceSheet,
    ),
    incomeStatement: buildStatementSectionsFromItems(
      "incomeStatement",
      statementItems.incomeStatement,
    ),
    cashFlowStatement: buildStatementSectionsFromItems(
      "cashFlowStatement",
      statementItems.cashFlowStatement,
    ),
  };
}

function buildComparisonStatementSet({
  mode,
  comparisonContext,
  statementItemsByDate,
}: {
  mode: ComparisonViewMode;
  comparisonContext: ComparisonPeriodContext;
  statementItemsByDate: Record<string, StatementItemsSet>;
}): ComparisonStatementSet {
  const currentStatements = statementItemsByDate[comparisonContext.currentReportDate];
  const compareStatements = statementItemsByDate[comparisonContext.compareReportDate];

  if (!currentStatements || !compareStatements) {
    throw new Error("Comparison periods are incomplete.");
  }

  const currentIncomeItems =
    mode === "qoq"
      ? toSingleQuarterItems(
          currentStatements.incomeStatement,
          comparisonContext.currentSubtractReportDate
            ? statementItemsByDate[comparisonContext.currentSubtractReportDate]
                ?.incomeStatement ?? null
            : null,
        )
      : currentStatements.incomeStatement;
  const compareIncomeItems =
    mode === "qoq"
      ? toSingleQuarterItems(
          compareStatements.incomeStatement,
          comparisonContext.compareSubtractReportDate
            ? statementItemsByDate[comparisonContext.compareSubtractReportDate]
                ?.incomeStatement ?? null
            : null,
        )
      : compareStatements.incomeStatement;
  const currentCashFlowItems =
    mode === "qoq"
      ? toSingleQuarterItems(
          currentStatements.cashFlowStatement,
          comparisonContext.currentSubtractReportDate
            ? statementItemsByDate[comparisonContext.currentSubtractReportDate]
                ?.cashFlowStatement ?? null
            : null,
        )
      : currentStatements.cashFlowStatement;
  const compareCashFlowItems =
    mode === "qoq"
      ? toSingleQuarterItems(
          compareStatements.cashFlowStatement,
          comparisonContext.compareSubtractReportDate
            ? statementItemsByDate[comparisonContext.compareSubtractReportDate]
                ?.cashFlowStatement ?? null
            : null,
        )
      : compareStatements.cashFlowStatement;

  return {
    currentLabel: comparisonContext.currentLabel,
    balanceSheet: buildComparisonSections(
      "balanceSheet",
      currentStatements.balanceSheet,
      compareStatements.balanceSheet,
    ),
    incomeStatement: buildComparisonSections(
      "incomeStatement",
      currentIncomeItems,
      compareIncomeItems,
    ),
    cashFlowStatement: buildComparisonSections(
      "cashFlowStatement",
      currentCashFlowItems,
      compareCashFlowItems,
    ),
  };
}

function buildComparisonStatementData({
  mode,
  statementKey,
  comparisonContext,
  statementItemsByDate,
}: {
  mode: ComparisonViewMode;
  statementKey: StatementKey;
  comparisonContext: ComparisonPeriodContext;
  statementItemsByDate: Record<string, StatementItemsSet>;
}) {
  const currentStatements = statementItemsByDate[comparisonContext.currentReportDate];
  const compareStatements = statementItemsByDate[comparisonContext.compareReportDate];

  if (!currentStatements || !compareStatements) {
    throw new Error("Comparison periods are incomplete.");
  }

  const currentItems = getComparisonItemsForStatement({
    mode,
    statementKey,
    statements: currentStatements,
    subtractStatements: comparisonContext.currentSubtractReportDate
      ? statementItemsByDate[comparisonContext.currentSubtractReportDate] ?? null
      : null,
  });
  const compareItems = getComparisonItemsForStatement({
    mode,
    statementKey,
    statements: compareStatements,
    subtractStatements: comparisonContext.compareSubtractReportDate
      ? statementItemsByDate[comparisonContext.compareSubtractReportDate] ?? null
      : null,
  });

  return buildComparisonSections(statementKey, currentItems, compareItems);
}

function buildComparisonStatementSeriesData({
  mode,
  statementKey,
  comparisonContexts,
  statementItemsByDate,
}: {
  mode: ComparisonViewMode;
  statementKey: StatementKey;
  comparisonContexts: ComparisonPeriodContext[];
  statementItemsByDate: Record<string, StatementItemsSet>;
}): ComparisonStatementSeriesData {
  const comparisonSets = comparisonContexts.map((comparisonContext) =>
    buildComparisonStatementData({
      mode,
      statementKey,
      comparisonContext,
      statementItemsByDate,
    }),
  );
  const columns: FinancialComparisonSeriesColumn[] = comparisonContexts.map(
    (comparisonContext) => ({
      reportDate: comparisonContext.currentReportDate,
      label: comparisonContext.currentLabel,
    }),
  );

  return {
    columns,
    sections: buildComparisonSeriesSections(
      comparisonSets.map((comparisonSet) => comparisonSet.sections),
      columns.length,
    ),
  };
}

function buildComparisonSeriesStatementSet({
  mode,
  comparisonContexts,
  statementItemsByDate,
}: {
  mode: ComparisonViewMode;
  comparisonContexts: ComparisonPeriodContext[];
  statementItemsByDate: Record<string, StatementItemsSet>;
}): ComparisonSeriesStatementSet {
  const comparisonSets = comparisonContexts.map((comparisonContext) =>
    buildComparisonStatementSet({
      mode,
      comparisonContext,
      statementItemsByDate,
    }),
  );
  const columns: FinancialComparisonSeriesColumn[] = comparisonContexts.map(
    (comparisonContext) => ({
      reportDate: comparisonContext.currentReportDate,
      label: comparisonContext.currentLabel,
    }),
  );

  return {
    columns,
    balanceSheet: buildComparisonSeriesSections(
      comparisonSets.map((comparisonSet) => comparisonSet.balanceSheet.sections),
      columns.length,
    ),
    incomeStatement: buildComparisonSeriesSections(
      comparisonSets.map((comparisonSet) => comparisonSet.incomeStatement.sections),
      columns.length,
    ),
    cashFlowStatement: buildComparisonSeriesSections(
      comparisonSets.map((comparisonSet) => comparisonSet.cashFlowStatement.sections),
      columns.length,
    ),
  };
}

function buildComparisonSections(
  statementKey: StatementKey,
  currentItems: NormalizedDetailItem[],
  compareItems: NormalizedDetailItem[],
) {
  const currentSections = buildStatementSectionsFromItems(
    statementKey,
    currentItems,
  ).sections;
  const compareSections = buildStatementSectionsFromItems(
    statementKey,
    compareItems,
  ).sections;

  return {
    sections: alignComparisonSections(currentSections, compareSections),
  };
}

function alignComparisonSections(
  currentSections: FinancialSection[],
  compareSections: FinancialSection[],
): FinancialComparisonSection[] {
  const compareSectionsByTitle = new Map(
    compareSections.map((section) => [getSectionKey(section.title), section]),
  );
  const usedCompareSectionKeys = new Set<string>();
  const alignedSections: FinancialComparisonSection[] = [];

  for (const currentSection of currentSections) {
    const sectionKey = getSectionKey(currentSection.title);
    const compareSection = compareSectionsByTitle.get(sectionKey);
    if (compareSection) {
      usedCompareSectionKeys.add(sectionKey);
    }

    alignedSections.push({
      title: currentSection.title,
      items: alignComparisonItems(
        currentSection.items,
        compareSection?.items ?? [],
      ),
    });
  }

  for (const compareSection of compareSections) {
    const sectionKey = getSectionKey(compareSection.title);
    if (usedCompareSectionKeys.has(sectionKey)) {
      continue;
    }

    alignedSections.push({
      title: compareSection.title,
      items: alignComparisonItems([], compareSection.items),
    });
  }

  return alignedSections.filter((section) => section.items.length > 0);
}

function alignComparisonItems(
  currentItems: FinancialItem[],
  compareItems: FinancialItem[],
): FinancialComparisonItem[] {
  const compareItemsByCode = new Map(
    compareItems.map((item) => [item.code, item]),
  );
  const usedCompareCodes = new Set<string>();
  const alignedItems = currentItems.map((currentItem) => {
    const compareItem = compareItemsByCode.get(currentItem.code);
    if (compareItem) {
      usedCompareCodes.add(compareItem.code);
    }

    return createComparisonItem(currentItem, compareItem);
  });

  for (const compareItem of compareItems) {
    if (usedCompareCodes.has(compareItem.code)) {
      continue;
    }

    alignedItems.push(createComparisonItem(undefined, compareItem));
  }

  return alignedItems;
}

function buildComparisonSeriesSections(
  sectionsByColumn: FinancialComparisonSection[][],
  columnCount: number,
): FinancialComparisonSeriesSection[] {
  const sectionIndexByKey = new Map<string, number>();
  const seriesSections: ComparisonSeriesSectionAccumulator[] = [];

  sectionsByColumn.forEach((sections, columnIndex) => {
    sections.forEach((section) => {
      const sectionKey = getSectionKey(section.title);
      let sectionIndex = sectionIndexByKey.get(sectionKey);

      if (sectionIndex === undefined) {
        sectionIndex = seriesSections.length;
        sectionIndexByKey.set(sectionKey, sectionIndex);
        seriesSections.push({
          title: section.title,
          items: [],
          itemIndexByKey: new Map<string, number>(),
        });
      }

      const targetSection = seriesSections[sectionIndex];

      section.items.forEach((item) => {
        const itemKey = item.code || item.label;
        let itemIndex = targetSection.itemIndexByKey.get(itemKey);

        if (itemIndex === undefined) {
          itemIndex = targetSection.items.length;
          targetSection.itemIndexByKey.set(itemKey, itemIndex);
          targetSection.items.push({
            code: item.code,
            label: item.label,
            cells: Array.from({ length: columnCount }, () =>
              createEmptyComparisonSeriesCell(),
            ),
            isTotal: item.isTotal,
          });
        }

        const targetItem = targetSection.items[itemIndex];
        targetItem.code ||= item.code;
        targetItem.label ||= item.label;
        targetItem.isTotal ||= item.isTotal;
        targetItem.cells[columnIndex] = toComparisonSeriesCell(item);
      });
    });
  });

  return seriesSections.map(({ title, items }) => ({
    title,
    items,
  }));
}

function createComparisonItem(
  currentItem?: FinancialItem,
  compareItem?: FinancialItem,
): FinancialComparisonItem {
  const currentValue = currentItem?.value ?? null;
  const compareValue = compareItem?.value ?? null;
  const currentNumber = toNumberOrNull(currentValue);
  const compareNumber = toNumberOrNull(compareValue);
  const deltaValue =
    currentNumber !== null && compareNumber !== null
      ? currentNumber - compareNumber
      : null;
  const deltaPercent =
    deltaValue === null || compareNumber === null || compareNumber === 0
      ? null
      : (deltaValue / compareNumber) * 100;

  return {
    code: currentItem?.code ?? compareItem?.code ?? "",
    label: currentItem?.label ?? compareItem?.label ?? "",
    currentValue,
    compareValue,
    deltaValue,
    deltaPercent,
    isTotal: currentItem?.isTotal ?? compareItem?.isTotal,
  };
}

function createEmptyComparisonSeriesCell(): FinancialComparisonSeriesCell {
  return {
    value: null,
    deltaValue: null,
    deltaPercent: null,
  };
}

function toComparisonSeriesCell(
  item: FinancialComparisonItem,
): FinancialComparisonSeriesCell {
  return {
    value: item.currentValue,
    deltaValue: item.deltaValue,
    deltaPercent: item.deltaPercent,
  };
}

function getComparisonItemsForStatement({
  mode,
  statementKey,
  statements,
  subtractStatements,
}: {
  mode: ComparisonViewMode;
  statementKey: StatementKey;
  statements: StatementItemsSet;
  subtractStatements: StatementItemsSet | null;
}) {
  const statementItems = statements[statementKey];

  if (
    mode !== "qoq" ||
    (statementKey !== "incomeStatement" &&
      statementKey !== "cashFlowStatement")
  ) {
    return statementItems;
  }

  return toSingleQuarterItems(
    statementItems,
    subtractStatements?.[statementKey] ?? null,
  );
}

function toSingleQuarterItems(
  currentItems: NormalizedDetailItem[],
  previousItems: NormalizedDetailItem[] | null,
) {
  if (!previousItems?.length) {
    return currentItems;
  }

  const previousItemsByCode = new Map(
    previousItems.map((item) => [item.code, item]),
  );

  return currentItems.map((item) => {
    const previousItem = previousItemsByCode.get(item.code);

    return {
      ...item,
      value: subtractQuarterlyValue(item.value, previousItem?.value ?? null),
    };
  });
}

function subtractQuarterlyValue(
  currentValue: number | null,
  previousValue: number | null,
) {
  if (currentValue === null) {
    return null;
  }

  if (previousValue === null) {
    return currentValue;
  }

  return currentValue - previousValue;
}

function buildStatementSectionsFromItems(
  statementKey: StatementKey,
  items: NormalizedDetailItem[],
): StatementSectionsData {
  switch (statementKey) {
    case "balanceSheet":
      return createSections(items, getBalanceSheetDefinitions(), {
        fallbackTitle: "其他/汇总",
      });
    case "incomeStatement":
      return createSections(items, getIncomeStatementDefinitions(), {
        fallbackTitle: "其他/汇总",
        shouldHide: (item) => item.code.startsWith("004099"),
      });
    case "cashFlowStatement":
      return createSections(items, getCashFlowDefinitions(), {
        fallbackTitle: "其他/汇总",
        shouldHide: (item) => item.code === "013999",
      });
    default:
      return { sections: [] };
  }
}

function normalizeDetailItems(records: FinancialItemRow[]) {
  return [...records]
    .sort((left, right) => left.displayOrder - right.displayOrder)
    .map(normalizeDetailItem)
    .filter((item): item is NormalizedDetailItem => item !== null);
}

function findFirstStockName(
  periodGroups: Array<FinancialPeriodRow[]>,
) {
  for (const group of periodGroups) {
    for (const record of group) {
      const stockName = record.stockName?.trim() ?? "";

      if (stockName) {
        return stockName;
      }
    }
  }

  return null;
}

function normalizeSummaryRecord(
  record: FinancialPeriodRow,
): NormalizedSummaryRecord | null {
  if (!isValidReportDate(record.reportDate)) {
    return null;
  }

  return {
    reportDate: record.reportDate,
    startDate: record.startDate,
    fiscalYearEndMd: record.fiscalYearEndMd,
    reportType: record.reportType,
    stockName: record.stockName,
  };
}

function normalizeDetailItem(
  record: FinancialItemRow,
): NormalizedDetailItem | null {
  const code = record.code.trim();
  const label = record.label.trim();

  if (!code || !label) {
    return null;
  }

  return {
    code,
    label,
    value: record.amount,
    isTotal: record.isTotal,
  };
}

function normalizeFinancialPeriodRow(
  row: SupabaseFinancialPeriodRow,
): FinancialPeriodRow | null {
  if (!isStatementKey(row.statement_kind) || !isValidReportDate(row.report_date)) {
    return null;
  }

  return {
    statementKey: row.statement_kind,
    reportDate: row.report_date,
    startDate:
      typeof row.start_date === "string" && isValidReportDate(row.start_date)
        ? row.start_date
        : null,
    fiscalYearEndMd: parseOptionalText(row.fiscal_year),
    reportType: parseOptionalText(row.report_type) ?? "",
    stockName: parseOptionalText(row.security_name_snapshot),
    fetchedAt: parseOptionalText(row.fetched_at),
  };
}

function normalizeFinancialStatementSnapshotRow(
  row: SupabaseFinancialStatementSnapshotRow,
): FinancialStatementSnapshotRow | null {
  if (!isStatementKey(row.statement_kind) || !isValidReportDate(row.report_date)) {
    return null;
  }

  const statementKey = row.statement_kind;
  const fetchedAt = parseOptionalText(row.fetched_at);
  const items = Array.isArray(row.items)
    ? row.items
        .map((item) =>
          normalizeFinancialStatementSnapshotItem({
            statementKey,
            reportDate: row.report_date,
            item,
            fetchedAt,
          }),
        )
        .filter((item): item is FinancialItemRow => item !== null)
    : [];

  return {
    statementKey,
    reportDate: row.report_date,
    items,
    fetchedAt,
  };
}

function normalizeFinancialStatementSnapshotItem(options: {
  statementKey: StatementKey;
  reportDate: string;
  item: unknown;
  fetchedAt: string | null;
}): FinancialItemRow | null {
  if (!options.item || typeof options.item !== "object") {
    return null;
  }

  const snapshotItem = options.item as SupabaseFinancialStatementSnapshotItem;
  const code = parseOptionalText(snapshotItem.item_code) ?? "";
  const label = parseOptionalText(snapshotItem.label) ?? "";

  if (!code || !label) {
    return null;
  }

  return {
    statementKey: options.statementKey,
    reportDate: options.reportDate,
    code,
    label,
    amount: parseNumericValue(snapshotItem.amount),
    displayOrder:
      parseIntegerValue(snapshotItem.display_order) ?? Number.MAX_SAFE_INTEGER,
    isTotal:
      typeof snapshotItem.is_total === "boolean"
        ? snapshotItem.is_total
        : isTotalItem(code, label),
    fetchedAt: options.fetchedAt,
  };
}

function isStatementKey(value: string): value is StatementKey {
  return STATEMENT_KEYS.includes(value as StatementKey);
}

function isFinancialMetricKey(value: string): value is FinancialMetricKey {
  return FINANCIAL_METRIC_KEYS.includes(value as FinancialMetricKey);
}

function parseOptionalText(value: unknown) {
  return typeof value === "string" ? value.trim() || null : null;
}

function parseNumericValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function parseMissingReasons(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

function parseIntegerValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
  }

  return null;
}

function findLatestFetchedAt(values: Array<string | null | undefined>) {
  let latestValue: string | null = null;
  let latestTimestamp = Number.NEGATIVE_INFINITY;

  values.forEach((value) => {
    if (!value) {
      return;
    }

    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp) || timestamp <= latestTimestamp) {
      return;
    }

    latestValue = value;
    latestTimestamp = timestamp;
  });

  return latestValue;
}

function createSections(
  items: NormalizedDetailItem[],
  definitions: SectionDefinition[],
  options: {
    fallbackTitle: string;
    shouldHide?: (item: NormalizedDetailItem) => boolean;
  },
): StatementSectionsData {
  const buckets = definitions.map(() => [] as FinancialItem[]);
  const fallbackItems: FinancialItem[] = [];

  for (const item of items) {
    if (options.shouldHide?.(item)) {
      continue;
    }

    const sectionIndex = definitions.findIndex((definition) =>
      definition.match(item),
    );

    if (sectionIndex >= 0) {
      buckets[sectionIndex].push(toFinancialItem(item));
      continue;
    }

    fallbackItems.push(toFinancialItem(item));
  }

  const sections = definitions.reduce<FinancialSection[]>(
    (allSections, definition, index) => {
      const sectionItems = buckets[index];
      if (sectionItems.length) {
        allSections.push({
          title: definition.title,
          items: sectionItems,
        });
      }
      return allSections;
    },
    [],
  );

  if (fallbackItems.length) {
    sections.push({
      title: options.fallbackTitle,
      items: fallbackItems,
    });
  }

  return {
    sections,
  };
}

function getBalanceSheetDefinitions(): SectionDefinition[] {
  return [
    {
      title: "流动资产",
      match: (item) => item.code.startsWith("004002"),
    },
    {
      title: "非流动资产",
      match: (item) => item.code.startsWith("004001"),
    },
    {
      title: "流动负债",
      match: (item) => item.code.startsWith("004011"),
    },
    {
      title: "非流动负债",
      match: (item) => item.code.startsWith("004020"),
    },
    {
      title: "股东权益",
      match: (item) => isBalanceSheetEquityItem(item),
    },
    {
      title: "汇总",
      match: (item) => isTotalItem(item.code, item.label),
    },
  ];
}

function getIncomeStatementDefinitions(): SectionDefinition[] {
  return [
    {
      title: "收入与毛利",
      match: (item) => isGroupedCodeBetween(item.code, "004001", "004007"),
    },
    {
      title: "经营利润",
      match: (item) => isGroupedCodeBetween(item.code, "004010", "004011"),
    },
    {
      title: "税后利润与每股",
      match: (item) => isGroupedCodeBetween(item.code, "004012", "004027"),
    },
    {
      title: "其他全面收益",
      match: (item) => isGroupedCodeBetween(item.code, "004030", "004040"),
    },
  ];
}

function getCashFlowDefinitions(): SectionDefinition[] {
  return [
    {
      title: "经营调整",
      match: (item) => item.code.startsWith("001"),
    },
    {
      title: "经营活动",
      match: (item) =>
        item.code.startsWith("002") || item.code.startsWith("003"),
    },
    {
      title: "投资活动",
      match: (item) => item.code.startsWith("005"),
    },
    {
      title: "融资活动",
      match: (item) => item.code.startsWith("007"),
    },
    {
      title: "现金变动",
      match: (item) =>
        item.code.startsWith("010") || item.code.startsWith("011"),
    },
  ];
}

function isBalanceSheetEquityItem(item: NormalizedDetailItem) {
  const groupCode = getGroupedCode(item.code, 6);
  if (
    groupCode === "004030" ||
    groupCode === "004027" ||
    groupCode === "004028" ||
    groupCode === "004036"
  ) {
    return true;
  }

  return (
    item.label.includes("权益") &&
    groupCode !== "004025" &&
    groupCode !== "004037" &&
    groupCode !== "004039"
  );
}

function isGroupedCodeBetween(code: string, start: string, end: string) {
  const groupCode = getGroupedCode(code, start.length);
  return groupCode >= start && groupCode <= end;
}

function getGroupedCode(code: string, length: number) {
  return code.slice(0, length);
}

function isTotalItem(code: string, label: string) {
  return (
    code.endsWith("999") ||
    TOTAL_LABEL_KEYWORDS.some((keyword) => label.includes(keyword))
  );
}

function toFinancialItem(item: NormalizedDetailItem): FinancialItem {
  return {
    code: item.code,
    label: item.label,
    value: item.value,
    isTotal: item.isTotal,
  };
}

function resolveComparisonPeriodContext(
  mode: ComparisonViewMode,
  reportDate: string,
  periodOptions: FinancialPeriodOption[],
): ComparisonPeriodContext {
  const currentOption = periodOptions.find(
    (option) => option.reportDate === reportDate,
  );

  if (!currentOption) {
    throw new Error(`Report period is unavailable: ${reportDate}`);
  }

  if (mode === "yoy") {
    return resolveYoyComparisonPeriodContext(currentOption, periodOptions);
  }

  return resolveQoqComparisonPeriodContext(currentOption, periodOptions);
}

function getRequiredReportDatesForComparisonStatement(
  mode: ComparisonViewMode,
  statementKey: StatementKey,
  comparisonContext: ComparisonPeriodContext,
) {
  if (mode !== "qoq" || statementKey === "balanceSheet") {
    return [
      comparisonContext.currentReportDate,
      comparisonContext.compareReportDate,
    ];
  }

  return comparisonContext.requiredReportDates;
}

function resolveYoyComparisonPeriodContext(
  currentOption: FinancialPeriodOption,
  periodOptions: FinancialPeriodOption[],
): ComparisonPeriodContext {
  if (currentOption.periodKind !== "annual") {
    throw new Error("YoY comparison only supports annual reports.");
  }

  const compareOption = getPreviousAnnualPeriodOption(currentOption, periodOptions);
  if (!compareOption) {
    throw new Error("上年年报不存在，无法进行同比查看。");
  }

  return {
    currentReportDate: currentOption.reportDate,
    compareReportDate: compareOption.reportDate,
    currentLabel: buildYoyPeriodLabel(currentOption),
    requiredReportDates: [currentOption.reportDate, compareOption.reportDate],
    currentSubtractReportDate: null,
    compareSubtractReportDate: null,
  };
}

function resolveQoqComparisonPeriodContext(
  currentOption: FinancialPeriodOption,
  periodOptions: FinancialPeriodOption[],
): ComparisonPeriodContext {
  const compareOption = getPreviousChronologicalPeriodOption(
    currentOption,
    periodOptions,
  );
  if (!compareOption) {
    throw new Error("当前报告期不支持环比查看。");
  }

  const currentSubtractReportDate = getPreviousSameFiscalYearReportDate(
    currentOption,
    periodOptions,
  );
  const compareSubtractReportDate = getPreviousSameFiscalYearReportDate(
    compareOption,
    periodOptions,
  );
  const requiredReportDates = [
    currentOption.reportDate,
    compareOption.reportDate,
    currentSubtractReportDate,
    compareSubtractReportDate,
  ].filter((value): value is string => Boolean(value));

  return {
    currentReportDate: currentOption.reportDate,
    compareReportDate: compareOption.reportDate,
    currentLabel: buildQoqPeriodLabel(currentOption),
    requiredReportDates,
    currentSubtractReportDate,
    compareSubtractReportDate,
  };
}

function isYoyComparisonAvailable(
  option: FinancialPeriodOption,
  periodOptions: FinancialPeriodOption[],
) {
  return (
    option.periodKind === "annual" &&
    Boolean(getPreviousAnnualPeriodOption(option, periodOptions))
  );
}

function isQoqComparisonAvailable(
  option: FinancialPeriodOption,
  periodOptions: FinancialPeriodOption[],
) {
  return Boolean(getPreviousChronologicalPeriodOption(option, periodOptions));
}

function getPreviousAnnualPeriodOption(
  option: FinancialPeriodOption,
  periodOptions: FinancialPeriodOption[],
) {
  return periodOptions.find(
    (candidate) =>
      candidate.periodKind === "annual" &&
      candidate.fiscalYearEndMd === option.fiscalYearEndMd &&
      candidate.fiscalYearDisplayYear === option.fiscalYearDisplayYear - 1,
  );
}

function getPreviousChronologicalPeriodOption(
  option: FinancialPeriodOption,
  periodOptions: FinancialPeriodOption[],
) {
  const sortedPeriodOptions = getChronologicallySortedPeriodOptions(periodOptions);
  const optionIndex = sortedPeriodOptions.findIndex(
    (candidate) => candidate.reportDate === option.reportDate,
  );

  if (optionIndex <= 0) {
    return null;
  }

  return sortedPeriodOptions[optionIndex - 1] ?? null;
}

function getPreviousSameFiscalYearReportDate(
  option: FinancialPeriodOption,
  periodOptions: FinancialPeriodOption[],
) {
  const sameFiscalYearOptions = periodOptions
    .filter(
      (candidate) =>
        candidate.fiscalYearDisplayYear === option.fiscalYearDisplayYear &&
        candidate.fiscalYearEndMd === option.fiscalYearEndMd,
    )
    .sort((left, right) => left.reportDate.localeCompare(right.reportDate));
  const optionIndex = sameFiscalYearOptions.findIndex(
    (candidate) => candidate.reportDate === option.reportDate,
  );

  if (optionIndex <= 0) {
    return null;
  }

  return sameFiscalYearOptions[optionIndex - 1]?.reportDate ?? null;
}

function getChronologicallySortedPeriodOptions(
  periodOptions: FinancialPeriodOption[],
) {
  return [...periodOptions].sort((left, right) =>
    left.reportDate.localeCompare(right.reportDate),
  );
}

function getSectionKey(title?: string) {
  return title ?? "__untitled__";
}

function toNumberOrNull(value: FinancialValue) {
  return typeof value === "number" ? value : null;
}

function formatTimestamp(input: Date | string) {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return typeof input === "string" ? input : "";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Shanghai",
  }).format(date);
}
