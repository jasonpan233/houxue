import type {
  HkFinancialMetricPeriodInputRow,
  HkFinancialMetricRow,
  HkFinancialMetricSnapshotInputRow,
  HkFinancialStatementSnapshotItem,
  HkFinancialMetricKey,
  StatementKind,
} from "../types.js";
import { STATEMENT_KINDS } from "../types.js";

type PeriodKind = "annual" | "q1" | "interim" | "q3";
type PeriodOrder = 1 | 2 | 3 | 4;

interface NormalizedSummaryRecord {
  reportDate: string;
  startDate: string | null;
  fiscalYearEndMd: string | null;
  reportType: string;
}

interface FinancialPeriodOption {
  reportDate: string;
  fiscalYearEndMd: string;
  fiscalYearDisplayYear: number;
  fiscalYearLabel: string;
  periodKind: PeriodKind;
  periodOrder: PeriodOrder;
}

interface NormalizedDetailItem {
  code: string;
  label: string;
  value: number | null;
}

type StatementItemsSet = Record<StatementKind, NormalizedDetailItem[]>;

interface StatementItemLookupResult {
  value: number | null;
  isMissing: boolean;
  missingReasons: string[];
}

interface FinancialMetricFieldCandidate {
  code?: string;
  labels?: string[];
  excludeLabels?: string[];
}

interface FinancialMetricCalculationContext {
  currentStatements: StatementItemsSet | null;
  previousStatements: StatementItemsSet | null;
}

interface FinancialMetricDefinition {
  key: HkFinancialMetricKey;
  label: string;
  unit: string;
  fractionDigits: number;
  calculate: (context: FinancialMetricCalculationContext) => {
    value: number | null;
    missingReasons: string[];
  };
}

const PERIOD_KIND_TO_ORDER: Record<PeriodKind, PeriodOrder> = {
  q1: 1,
  interim: 2,
  q3: 3,
  annual: 4,
};

const CASH_FLOW_METRIC_AMOUNT_DIVISOR = 100_000_000;

const CURRENT_ASSETS_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004002999", labels: ["流动资产合计"] },
];
const CURRENT_LIABILITIES_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004011999", labels: ["流动负债合计"] },
];
const TOTAL_ASSETS_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004009999", labels: ["总资产", "资产总计"] },
];
const TOTAL_LIABILITIES_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004025999", labels: ["总负债"] },
];
const SHAREHOLDER_EQUITY_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004030999", labels: ["股东权益"], excludeLabels: ["少数", "非控股"] },
];
const REVENUE_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004001001", labels: ["营业额"] },
  { code: "004001999", labels: ["营运收入", "营业收入"] },
];
const GROSS_PROFIT_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004007999", labels: ["毛利"] },
];
const NET_PROFIT_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004012999", labels: ["除税后溢利", "税后利润"] },
];
const ATTRIBUTABLE_PROFIT_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "004025002", labels: ["股东应占溢利", "股东应占利润"] },
];
const OPERATING_CASH_FLOW_NET_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "003999", labels: ["经营业务现金净额"] },
];
const INVESTING_CASH_FLOW_NET_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "005999", labels: ["投资业务现金净额"] },
];
const FINANCING_CASH_FLOW_NET_CANDIDATES: FinancialMetricFieldCandidate[] = [
  { code: "007999", labels: ["融资业务现金净额"] },
];

export function calculateHongKongFinancialMetrics(options: {
  periods: HkFinancialMetricPeriodInputRow[];
  snapshots: HkFinancialMetricSnapshotInputRow[];
  calculatedAt: string;
}): HkFinancialMetricRow[] {
  const periodGroups = STATEMENT_KINDS.map((statementKind) =>
    options.periods.filter((row) => row.statement_kind === statementKind),
  );
  const periodOptions = buildCommonPeriodOptions(periodGroups);
  const annualOptions = periodOptions
    .filter((option) => option.periodKind === "annual")
    .sort((left, right) => left.reportDate.localeCompare(right.reportDate));
  const { statementItemsByDate, fetchedAtByDate } = buildStatementItemsByDate(
    options.snapshots,
  );
  const definitions = getFinancialMetricDefinitions();

  return annualOptions.flatMap((option) => {
    const previousOption = getPreviousAnnualPeriodOption(option, periodOptions);
    const currentStatements = statementItemsByDate[option.reportDate] ?? null;
    const previousStatements = previousOption
      ? statementItemsByDate[previousOption.reportDate] ?? null
      : null;
    const sourceFetchedAt = findLatestFetchedAt([
      ...(fetchedAtByDate[option.reportDate] ?? []),
      ...(previousOption ? fetchedAtByDate[previousOption.reportDate] ?? [] : []),
    ]);

    return definitions.map((definition) => {
      const result = definition.calculate({
        currentStatements,
        previousStatements,
      });

      return {
        report_date: option.reportDate,
        metric_key: definition.key,
        metric_label: definition.label,
        unit: definition.unit,
        fraction_digits: definition.fractionDigits,
        value: result.value,
        missing_reasons: result.missingReasons,
        source_fetched_at: sourceFetchedAt,
        calculated_at: options.calculatedAt,
      };
    });
  });
}

function buildStatementItemsByDate(
  snapshots: HkFinancialMetricSnapshotInputRow[],
) {
  const statementItemsByDate: Record<string, StatementItemsSet> = {};
  const fetchedAtByDate: Record<string, string[]> = {};

  for (const snapshot of snapshots) {
    if (!isStatementKind(snapshot.statement_kind) || !isValidReportDate(snapshot.report_date)) {
      continue;
    }

    const statementItems =
      statementItemsByDate[snapshot.report_date] ?? createEmptyStatementItemsSet();
    statementItems[snapshot.statement_kind] = normalizeSnapshotItems(snapshot.items);
    statementItemsByDate[snapshot.report_date] = statementItems;

    const fetchedAt = parseOptionalText(snapshot.fetched_at);
    if (fetchedAt) {
      fetchedAtByDate[snapshot.report_date] ??= [];
      fetchedAtByDate[snapshot.report_date]!.push(fetchedAt);
    }
  }

  return {
    statementItemsByDate,
    fetchedAtByDate,
  };
}

function createEmptyStatementItemsSet(): StatementItemsSet {
  return {
    balanceSheet: [],
    incomeStatement: [],
    cashFlowStatement: [],
  };
}

function normalizeSnapshotItems(items: unknown) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map(normalizeSnapshotItem)
    .filter((item): item is NormalizedDetailItem => item !== null);
}

function normalizeSnapshotItem(item: unknown): NormalizedDetailItem | null {
  if (!item || typeof item !== "object") {
    return null;
  }

  const snapshotItem = item as Partial<HkFinancialStatementSnapshotItem>;
  const code = parseOptionalText(snapshotItem.item_code) ?? "";
  const label = parseOptionalText(snapshotItem.label) ?? "";

  if (!code || !label) {
    return null;
  }

  return {
    code,
    label,
    value: parseNumericValue(snapshotItem.amount),
  };
}

function buildCommonPeriodOptions(
  periodGroups: Array<HkFinancialMetricPeriodInputRow[]>,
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

  return firstGroup.reduce<FinancialPeriodOption[]>((periodOptions, record) => {
    if (!commonSet.has(record.reportDate) || seen.has(record.reportDate)) {
      return periodOptions;
    }

    seen.add(record.reportDate);
    const option = toFinancialPeriodOption(record);
    if (option) {
      periodOptions.push(option);
    }

    return periodOptions;
  }, []);
}

function normalizeSummaryRecord(
  row: HkFinancialMetricPeriodInputRow,
): NormalizedSummaryRecord | null {
  if (!isStatementKind(row.statement_kind) || !isValidReportDate(row.report_date)) {
    return null;
  }

  return {
    reportDate: row.report_date,
    startDate: isValidReportDate(row.start_date ?? "") ? row.start_date : null,
    fiscalYearEndMd: parseOptionalText(row.fiscal_year),
    reportType: parseOptionalText(row.report_type) ?? "",
  };
}

function toFinancialPeriodOption(
  record: NormalizedSummaryRecord,
): FinancialPeriodOption | null {
  const fiscalYearEndMd = resolveFiscalYearEndMd(record);
  if (!fiscalYearEndMd) {
    return null;
  }

  const periodKind = resolvePeriodKind(record, fiscalYearEndMd);
  const fiscalYearDisplayYear = resolveFiscalYearDisplayYear(
    record.reportDate,
    fiscalYearEndMd,
  );

  return {
    reportDate: record.reportDate,
    fiscalYearEndMd,
    fiscalYearDisplayYear,
    fiscalYearLabel: `${fiscalYearDisplayYear}财年`,
    periodKind,
    periodOrder: PERIOD_KIND_TO_ORDER[periodKind],
  };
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
): PeriodKind {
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
    interim: formatUtcDate(addUtcDays(addUtcMonths(fiscalYearStartDate, 6), -1)),
    q3: formatUtcDate(addUtcDays(addUtcMonths(fiscalYearStartDate, 9), -1)),
    annual: formatUtcDate(fiscalYearEndDate),
  };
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

function getFinancialMetricDefinitions(): FinancialMetricDefinition[] {
  return [
    {
      key: "currentRatio",
      label: "流动比率",
      unit: "倍",
      fractionDigits: 2,
      calculate: calculateCurrentRatio,
    },
    {
      key: "debtAssetRatio",
      label: "资产负债率",
      unit: "%",
      fractionDigits: 2,
      calculate: calculateDebtAssetRatio,
    },
    {
      key: "returnOnEquity",
      label: "净资产收益率",
      unit: "%",
      fractionDigits: 2,
      calculate: calculateReturnOnEquity,
    },
    {
      key: "returnOnAssets",
      label: "总资产收益率",
      unit: "%",
      fractionDigits: 2,
      calculate: calculateReturnOnAssets,
    },
    {
      key: "grossMargin",
      label: "毛利率",
      unit: "%",
      fractionDigits: 2,
      calculate: calculateGrossMargin,
    },
    {
      key: "netMargin",
      label: "净利率",
      unit: "%",
      fractionDigits: 2,
      calculate: calculateNetMargin,
    },
    {
      key: "operatingCashFlowNet",
      label: "经营业务现金净额",
      unit: "亿",
      fractionDigits: 2,
      calculate: calculateOperatingCashFlowNet,
    },
    {
      key: "investingCashFlowNet",
      label: "投资业务现金净额",
      unit: "亿",
      fractionDigits: 2,
      calculate: calculateInvestingCashFlowNet,
    },
    {
      key: "financingCashFlowNet",
      label: "融资业务现金净额",
      unit: "亿",
      fractionDigits: 2,
      calculate: calculateFinancingCashFlowNet,
    },
  ];
}

function calculateCurrentRatio(context: FinancialMetricCalculationContext) {
  const currentAssets = readCurrentBalanceSheetValue(
    context,
    "流动资产合计",
    CURRENT_ASSETS_CANDIDATES,
  );
  const currentLiabilities = readCurrentBalanceSheetValue(
    context,
    "流动负债合计",
    CURRENT_LIABILITIES_CANDIDATES,
  );

  return divideMetricValue({
    numerator: currentAssets,
    denominator: currentLiabilities,
    denominatorLabel: "流动负债合计",
  });
}

function calculateDebtAssetRatio(context: FinancialMetricCalculationContext) {
  const totalLiabilities = readCurrentBalanceSheetValue(
    context,
    "总负债",
    TOTAL_LIABILITIES_CANDIDATES,
  );
  const totalAssets = readCurrentBalanceSheetValue(
    context,
    "总资产",
    TOTAL_ASSETS_CANDIDATES,
  );

  return divideMetricValue({
    numerator: totalLiabilities,
    denominator: totalAssets,
    denominatorLabel: "总资产",
    multiplier: 100,
  });
}

function calculateReturnOnEquity(context: FinancialMetricCalculationContext) {
  const attributableProfit = readCurrentIncomeStatementValue(
    context,
    "股东应占溢利",
    ATTRIBUTABLE_PROFIT_CANDIDATES,
  );
  const currentEquity = readCurrentBalanceSheetValue(
    context,
    "本年股东权益",
    SHAREHOLDER_EQUITY_CANDIDATES,
  );
  const previousEquity = readPreviousBalanceSheetValue(
    context,
    "上年股东权益",
    SHAREHOLDER_EQUITY_CANDIDATES,
  );

  return divideMetricValue({
    numerator: attributableProfit,
    denominator: averageMetricValue(currentEquity, previousEquity),
    denominatorLabel: "平均股东权益",
    multiplier: 100,
  });
}

function calculateReturnOnAssets(context: FinancialMetricCalculationContext) {
  const netProfit = readCurrentIncomeStatementValue(
    context,
    "除税后溢利",
    NET_PROFIT_CANDIDATES,
  );
  const currentTotalAssets = readCurrentBalanceSheetValue(
    context,
    "本年总资产",
    TOTAL_ASSETS_CANDIDATES,
  );
  const previousTotalAssets = readPreviousBalanceSheetValue(
    context,
    "上年总资产",
    TOTAL_ASSETS_CANDIDATES,
  );

  return divideMetricValue({
    numerator: netProfit,
    denominator: averageMetricValue(currentTotalAssets, previousTotalAssets),
    denominatorLabel: "平均总资产",
    multiplier: 100,
  });
}

function calculateGrossMargin(context: FinancialMetricCalculationContext) {
  const grossProfit = readCurrentIncomeStatementValue(
    context,
    "毛利",
    GROSS_PROFIT_CANDIDATES,
  );
  const revenue = readCurrentIncomeStatementValue(
    context,
    "营业额或营运收入",
    REVENUE_CANDIDATES,
  );

  return divideMetricValue({
    numerator: grossProfit,
    denominator: revenue,
    denominatorLabel: "营业额或营运收入",
    multiplier: 100,
  });
}

function calculateNetMargin(context: FinancialMetricCalculationContext) {
  const attributableProfit = readCurrentIncomeStatementValue(
    context,
    "股东应占溢利",
    ATTRIBUTABLE_PROFIT_CANDIDATES,
  );
  const revenue = readCurrentIncomeStatementValue(
    context,
    "营业额或营运收入",
    REVENUE_CANDIDATES,
  );

  return divideMetricValue({
    numerator: attributableProfit,
    denominator: revenue,
    denominatorLabel: "营业额或营运收入",
    multiplier: 100,
  });
}

function calculateOperatingCashFlowNet(
  context: FinancialMetricCalculationContext,
) {
  return calculateCashFlowNetMetric(
    context,
    "经营业务现金净额",
    OPERATING_CASH_FLOW_NET_CANDIDATES,
  );
}

function calculateInvestingCashFlowNet(
  context: FinancialMetricCalculationContext,
) {
  return calculateCashFlowNetMetric(
    context,
    "投资业务现金净额",
    INVESTING_CASH_FLOW_NET_CANDIDATES,
  );
}

function calculateFinancingCashFlowNet(
  context: FinancialMetricCalculationContext,
) {
  return calculateCashFlowNetMetric(
    context,
    "融资业务现金净额",
    FINANCING_CASH_FLOW_NET_CANDIDATES,
  );
}

function calculateCashFlowNetMetric(
  context: FinancialMetricCalculationContext,
  fieldLabel: string,
  candidates: FinancialMetricFieldCandidate[],
) {
  const cashFlowNet = readCurrentCashFlowStatementValue(
    context,
    fieldLabel,
    candidates,
  );
  const missingReasons = toMissingReasons(cashFlowNet, fieldLabel);

  if (missingReasons.length) {
    return {
      value: null,
      missingReasons,
    };
  }

  return {
    value: (cashFlowNet.value ?? 0) / CASH_FLOW_METRIC_AMOUNT_DIVISOR,
    missingReasons: [],
  };
}

function readCurrentBalanceSheetValue(
  context: FinancialMetricCalculationContext,
  fieldLabel: string,
  candidates: FinancialMetricFieldCandidate[],
) {
  return readStatementItemValue(
    context.currentStatements?.balanceSheet ?? [],
    fieldLabel,
    candidates,
  );
}

function readPreviousBalanceSheetValue(
  context: FinancialMetricCalculationContext,
  fieldLabel: string,
  candidates: FinancialMetricFieldCandidate[],
) {
  return readStatementItemValue(
    context.previousStatements?.balanceSheet ?? [],
    fieldLabel,
    candidates,
  );
}

function readCurrentIncomeStatementValue(
  context: FinancialMetricCalculationContext,
  fieldLabel: string,
  candidates: FinancialMetricFieldCandidate[],
) {
  return readStatementItemValue(
    context.currentStatements?.incomeStatement ?? [],
    fieldLabel,
    candidates,
  );
}

function readCurrentCashFlowStatementValue(
  context: FinancialMetricCalculationContext,
  fieldLabel: string,
  candidates: FinancialMetricFieldCandidate[],
) {
  return readStatementItemValue(
    context.currentStatements?.cashFlowStatement ?? [],
    fieldLabel,
    candidates,
  );
}

function readStatementItemValue(
  items: NormalizedDetailItem[],
  fieldLabel: string,
  candidates: FinancialMetricFieldCandidate[],
): StatementItemLookupResult {
  const item =
    findStatementItemByCode(items, candidates) ??
    findStatementItemByExactLabel(items, candidates) ??
    findStatementItemByPartialLabel(items, candidates);

  if (!item || item.value === null) {
    return {
      value: null,
      isMissing: true,
      missingReasons: [`缺少${fieldLabel}`],
    };
  }

  return {
    value: item.value,
    isMissing: false,
    missingReasons: [],
  };
}

function findStatementItemByCode(
  items: NormalizedDetailItem[],
  candidates: FinancialMetricFieldCandidate[],
) {
  let nullableItem: NormalizedDetailItem | null = null;

  for (const candidate of candidates) {
    if (!candidate.code) {
      continue;
    }

    const item = items.find(
      (currentItem) =>
        currentItem.code === candidate.code &&
        !isExcludedMetricLabel(currentItem.label, candidate),
    );

    if (item) {
      if (item.value !== null) {
        return item;
      }

      nullableItem ??= item;
    }
  }

  return nullableItem;
}

function findStatementItemByExactLabel(
  items: NormalizedDetailItem[],
  candidates: FinancialMetricFieldCandidate[],
) {
  let nullableItem: NormalizedDetailItem | null = null;

  for (const candidate of candidates) {
    for (const label of candidate.labels ?? []) {
      const item = items.find(
        (currentItem) =>
          currentItem.label === label &&
          !isExcludedMetricLabel(currentItem.label, candidate),
      );

      if (item) {
        if (item.value !== null) {
          return item;
        }

        nullableItem ??= item;
      }
    }
  }

  return nullableItem;
}

function findStatementItemByPartialLabel(
  items: NormalizedDetailItem[],
  candidates: FinancialMetricFieldCandidate[],
) {
  let nullableItem: NormalizedDetailItem | null = null;

  for (const candidate of candidates) {
    for (const label of candidate.labels ?? []) {
      const item = items.find(
        (currentItem) =>
          currentItem.label.includes(label) &&
          !isExcludedMetricLabel(currentItem.label, candidate),
      );

      if (item) {
        if (item.value !== null) {
          return item;
        }

        nullableItem ??= item;
      }
    }
  }

  return nullableItem;
}

function isExcludedMetricLabel(
  label: string,
  candidate: FinancialMetricFieldCandidate,
) {
  return candidate.excludeLabels?.some((keyword) => label.includes(keyword)) ?? false;
}

function toMissingReasons(
  item: StatementItemLookupResult,
  fieldLabel: string,
) {
  if (!item.isMissing) {
    return [];
  }

  return item.missingReasons.length ? item.missingReasons : [`缺少${fieldLabel}`];
}

function averageMetricValue(
  currentValue: StatementItemLookupResult,
  previousValue: StatementItemLookupResult,
): StatementItemLookupResult {
  if (currentValue.isMissing || previousValue.isMissing) {
    return {
      value: null,
      isMissing: true,
      missingReasons: [
        ...toMissingReasons(currentValue, "本年数值"),
        ...toMissingReasons(previousValue, "上年数值"),
      ],
    };
  }

  return {
    value: ((currentValue.value ?? 0) + (previousValue.value ?? 0)) / 2,
    isMissing: false,
    missingReasons: [],
  };
}

function divideMetricValue({
  numerator,
  denominator,
  denominatorLabel,
  multiplier = 1,
}: {
  numerator: StatementItemLookupResult;
  denominator: StatementItemLookupResult;
  denominatorLabel: string;
  multiplier?: number;
}) {
  const missingReasons = [
    ...toMissingReasons(numerator, "分子"),
    ...toMissingReasons(denominator, denominatorLabel),
  ];

  if (missingReasons.length) {
    return {
      value: null,
      missingReasons,
    };
  }

  if (denominator.value === 0) {
    return {
      value: null,
      missingReasons: [`${denominatorLabel}为 0，分母为 0`],
    };
  }

  return {
    value: ((numerator.value ?? 0) / (denominator.value ?? 1)) * multiplier,
    missingReasons: [],
  };
}

function isStatementKind(value: string): value is StatementKind {
  return STATEMENT_KINDS.includes(value as StatementKind);
}

function isValidReportDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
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

function getPreviousDayMonthDay(dateString: string) {
  const date = createUtcDate(dateString);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(5, 10);
}

function findLatestFetchedAt(values: Array<string | null | undefined>) {
  let latestValue: string | null = null;
  let latestTimestamp = Number.NEGATIVE_INFINITY;

  for (const value of values) {
    if (!value) {
      continue;
    }

    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp) && timestamp > latestTimestamp) {
      latestTimestamp = timestamp;
      latestValue = value;
    }
  }

  return latestValue;
}
