'use client';

import { ChevronRight, ExternalLink } from 'lucide-react';
import { useState, useTransition } from 'react';
import type {
  ComparisonStatementSeriesData,
  FinancialMetricsData,
  FinancialPeriodOption,
  FinancialPeriodOptionsByMode,
  FinancialStatementKey,
  FinancialViewMode,
  PeriodStatementSet,
  StatementSectionsData,
} from '@/lib/types';
import { AiSummary } from "@/components/stock/ai-summary";
import { ComparisonFinancialStatement } from '@/components/stock/comparison-financial-statements';
import { FinancialMetrics } from '@/components/stock/financial-metrics';
import {
  FinancialStatementView,
  type StatementTabValue,
} from '@/components/stock/financial-statements';
import { PeriodSelector } from '@/components/stock/period-selector';
import { Button } from '@/components/ui/button';
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const PERIOD_PAGE_SIZE = 8;

type StockDetailActiveSection = "metrics" | "aiSummary" | StatementTabValue;
type ComparisonViewMode = Exclude<FinancialViewMode, 'single'>;

const ACTIVE_SECTION_OPTIONS: Array<{
  value: StockDetailActiveSection;
  label: string;
}> = [
  {
    value: "metrics",
    label: "财务指标",
  },
  {
    value: "aiSummary",
    label: "AI总结",
  },
  {
    value: "balance",
    label: "资产负债表",
  },
  {
    value: "income",
    label: "利润表",
  },
  {
    value: "cashflow",
    label: "现金流量表",
  },
];

const FINANCIAL_MODE_OPTIONS: Array<{
  value: FinancialViewMode;
  label: string;
  emptyMessage: string;
}> = [
  {
    value: 'yoy',
    label: '年报',
    emptyMessage: '当前没有可同比的年报期。',
  },
  {
    value: 'qoq',
    label: '季报',
    emptyMessage: '当前没有可计算环比的季度期。',
  },
  {
    value: 'single',
    label: '单期查看',
    emptyMessage: '当前没有可查看的财报期。',
  },
];

const FINANCIAL_MODE_FALLBACK_ORDER: FinancialViewMode[] = [
  'yoy',
  'qoq',
  'single',
];

const SECTION_TO_STATEMENT_KEY: Record<StatementTabValue, FinancialStatementKey> =
  {
    balance: 'balanceSheet',
    income: 'incomeStatement',
    cashflow: 'cashFlowStatement',
  };

interface StockDetailClientProps {
  stockCode: string;
  periodOptionsByMode: FinancialPeriodOptionsByMode;
  financialMetrics: FinancialMetricsData;
  initialReportDate: string;
  initialStatements: PeriodStatementSet;
}

function createSingleRequestKey(
  statementKey: FinancialStatementKey,
  reportDate: string,
) {
  return `single:${statementKey}:${reportDate}`;
}

function createComparisonSeriesRequestKey(
  mode: ComparisonViewMode,
  statementKey: FinancialStatementKey,
  reportDates: string[],
) {
  return `${mode}:${statementKey}:${reportDates.join('|')}`;
}

function createOriginalReportHref(
  stockCode: string,
  option: FinancialPeriodOption,
) {
  const params = new URLSearchParams({
    code: stockCode,
    reportDate: option.reportDate,
    periodKind: option.periodKind,
    fiscalYear: String(option.fiscalYearDisplayYear),
  });

  return `/api/stock/original-report?${params.toString()}`;
}

function isReportSection(
  section: StockDetailActiveSection,
): section is StatementTabValue {
  return (
    section === "balance" || section === "income" || section === "cashflow"
  );
}

function isComparisonMode(
  mode: FinancialViewMode,
): mode is ComparisonViewMode {
  return mode === 'yoy' || mode === 'qoq';
}

function isStatementSectionsData(value: unknown): value is StatementSectionsData {
  return (
    typeof value === 'object' &&
    value !== null &&
    'sections' in value &&
    Array.isArray((value as StatementSectionsData).sections)
  );
}

function isComparisonStatementSeriesData(
  value: unknown,
): value is ComparisonStatementSeriesData {
  return (
    typeof value === 'object' &&
    value !== null &&
    'columns' in value &&
    Array.isArray((value as ComparisonStatementSeriesData).columns) &&
    'sections' in value &&
    Array.isArray((value as ComparisonStatementSeriesData).sections)
  );
}

function createInitialVisibleCounts(
  periodOptionsByMode: FinancialPeriodOptionsByMode,
) {
  return {
    single: Math.min(PERIOD_PAGE_SIZE, periodOptionsByMode.single.length),
    yoy: Math.min(PERIOD_PAGE_SIZE, periodOptionsByMode.yoy.length),
    qoq: Math.min(PERIOD_PAGE_SIZE, periodOptionsByMode.qoq.length),
  };
}

function createInitialSingleCache(
  initialReportDate: string,
  initialStatements: PeriodStatementSet,
): Record<string, StatementSectionsData> {
  const cache: Record<string, StatementSectionsData> = {};

  if (initialStatements.balanceSheet.sections.length) {
    cache[createSingleRequestKey('balanceSheet', initialReportDate)] =
      initialStatements.balanceSheet;
  }

  if (initialStatements.incomeStatement.sections.length) {
    cache[createSingleRequestKey('incomeStatement', initialReportDate)] =
      initialStatements.incomeStatement;
  }

  if (initialStatements.cashFlowStatement.sections.length) {
    cache[createSingleRequestKey('cashFlowStatement', initialReportDate)] =
      initialStatements.cashFlowStatement;
  }

  return cache;
}

function getDefaultFinancialMode(
  periodOptionsByMode: FinancialPeriodOptionsByMode,
) {
  return (
    FINANCIAL_MODE_FALLBACK_ORDER.find(
      (mode) => periodOptionsByMode[mode].length > 0,
    ) ?? 'single'
  );
}

function getFinancialModeConfig(mode: FinancialViewMode) {
  return (
    FINANCIAL_MODE_OPTIONS.find((option) => option.value === mode) ??
    FINANCIAL_MODE_OPTIONS[0]
  );
}

function getFinancialDataRequestErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    if (error.message.startsWith('No financial detail records returned')) {
      return '当前期间这张财报暂无可用数据，可能尚未同步或上游暂未提供明细。';
    }

    return error.message;
  }

  return fallback;
}

function getBestAvailableComparisonSeriesData(
  mode: ComparisonViewMode,
  statementKey: FinancialStatementKey,
  reportDates: string[],
  cache: Record<string, ComparisonStatementSeriesData>,
) {
  for (let length = reportDates.length; length > 0; length -= 1) {
    const cachedData =
      cache[
        createComparisonSeriesRequestKey(
          mode,
          statementKey,
          reportDates.slice(0, length),
        )
      ] ?? null;

    if (cachedData) {
      return cachedData;
    }
  }

  return null;
}

export function StockDetailClient({
  stockCode,
  periodOptionsByMode,
  financialMetrics,
  initialReportDate,
  initialStatements,
}: StockDetailClientProps) {
  const [activeSection, setActiveSection] =
    useState<StockDetailActiveSection>('metrics');
  const [financialMode, setFinancialMode] = useState<FinancialViewMode>(() =>
    getDefaultFinancialMode(periodOptionsByMode),
  );
  const [selectedReportDate, setSelectedReportDate] = useState(initialReportDate);
  const [visibleCounts, setVisibleCounts] = useState(() =>
    createInitialVisibleCounts(periodOptionsByMode),
  );
  const [singleCache, setSingleCache] = useState<
    Record<string, StatementSectionsData>
  >(() => createInitialSingleCache(initialReportDate, initialStatements));
  const [comparisonCache, setComparisonCache] = useState<
    Record<string, ComparisonStatementSeriesData>
  >({});
  const [loadingKeys, setLoadingKeys] = useState<Record<string, boolean>>({});
  const [errorMessages, setErrorMessages] = useState<Record<string, string>>({});
  const [, startTransition] = useTransition();

  const currentStatementKey = isReportSection(activeSection)
    ? SECTION_TO_STATEMENT_KEY[activeSection]
    : null;
  const currentPeriodOptions = currentStatementKey
    ? periodOptionsByMode[financialMode]
    : [];
  const visibleCount = currentStatementKey
    ? Math.min(visibleCounts[financialMode], currentPeriodOptions.length)
    : 0;
  const visiblePeriodOptions = currentPeriodOptions.slice(0, visibleCount);
  const visibleReportDates = visiblePeriodOptions.map((option) => option.reportDate);
  const hasMorePeriods = visibleCount < currentPeriodOptions.length;
  const selectedPeriodOption = currentPeriodOptions.find(
    (option) => option.reportDate === selectedReportDate,
  );
  const originalReportHref = selectedPeriodOption
    ? createOriginalReportHref(stockCode, selectedPeriodOption)
    : '';
  const currentRequestKey = !currentStatementKey
    ? ''
    : financialMode === 'single'
      ? selectedReportDate
        ? createSingleRequestKey(currentStatementKey, selectedReportDate)
        : ''
      : visibleReportDates.length
        ? createComparisonSeriesRequestKey(
            financialMode,
            currentStatementKey,
            visibleReportDates,
          )
        : '';
  const selectedSingleData =
    currentStatementKey && selectedReportDate
      ? singleCache[
          createSingleRequestKey(currentStatementKey, selectedReportDate)
        ] ?? null
      : null;
  const exactComparisonData =
    currentStatementKey && isComparisonMode(financialMode) && currentRequestKey
      ? comparisonCache[currentRequestKey] ?? null
      : null;
  const selectedComparisonData =
    currentStatementKey && isComparisonMode(financialMode)
      ? getBestAvailableComparisonSeriesData(
          financialMode,
          currentStatementKey,
          visibleReportDates,
          comparisonCache,
        )
      : null;
  const selectedData = !currentStatementKey
    ? financialMetrics
    : financialMode === 'single'
      ? selectedSingleData
      : selectedComparisonData;
  const hasPeriods = !currentStatementKey
    ? financialMetrics.columns.length > 0
    : financialMode === 'single'
      ? currentPeriodOptions.length > 0 && Boolean(selectedReportDate)
      : visibleReportDates.length > 0;
  const isCurrentBatchLoading = Boolean(
    currentRequestKey && loadingKeys[currentRequestKey],
  );
  const currentBatchErrorMessage =
    currentStatementKey &&
    isComparisonMode(financialMode) &&
    currentRequestKey &&
    !exactComparisonData
      ? errorMessages[currentRequestKey] ?? ''
      : '';
  const shouldShowLoadingState =
    Boolean(currentStatementKey) &&
    hasPeriods &&
    !selectedData &&
    isCurrentBatchLoading;
  const shouldShowInlineComparisonLoading =
    currentStatementKey &&
    isComparisonMode(financialMode) &&
    Boolean(selectedComparisonData) &&
    !exactComparisonData &&
    isCurrentBatchLoading;
  const shouldShowInlineComparisonError =
    currentStatementKey &&
    isComparisonMode(financialMode) &&
    Boolean(selectedComparisonData) &&
    Boolean(currentBatchErrorMessage);
  const errorMessage =
    currentStatementKey && currentRequestKey && !selectedData
      ? errorMessages[currentRequestKey] ?? ''
      : '';
  const financialModeConfig = getFinancialModeConfig(financialMode);

  const clearError = (requestKey: string) => {
    if (!requestKey) {
      return;
    }

    setErrorMessages((current) => {
      if (!current[requestKey]) {
        return current;
      }

      const next = { ...current };
      delete next[requestKey];
      return next;
    });
  };

  const loadSingleData = (
    statementKey: FinancialStatementKey,
    reportDate: string,
  ) => {
    if (!reportDate) {
      return;
    }

    const requestKey = createSingleRequestKey(statementKey, reportDate);
    if (singleCache[requestKey] || loadingKeys[requestKey]) {
      clearError(requestKey);
      return;
    }

    clearError(requestKey);
    setLoadingKeys((current) => ({
      ...current,
      [requestKey]: true,
    }));

    startTransition(async () => {
      try {
        const response = await fetch(
          `/api/stock/financials?code=${encodeURIComponent(
            stockCode,
          )}&reportDate=${encodeURIComponent(
            reportDate,
          )}&statementKey=${encodeURIComponent(statementKey)}`,
        );
        const payload = (await response.json()) as
          | StatementSectionsData
          | { error?: string };

        if (!response.ok || !isStatementSectionsData(payload)) {
          throw new Error(
            'error' in payload && payload.error
              ? payload.error
              : '暂时无法获取该期间的财报数据。',
          );
        }

        setSingleCache((current) => {
          if (current[requestKey]) {
            return current;
          }

          return {
            ...current,
            [requestKey]: payload,
          };
        });
      } catch (error) {
        setErrorMessages((current) => ({
          ...current,
          [requestKey]: getFinancialDataRequestErrorMessage(
            error,
            '暂时无法获取该期间的财报数据。',
          ),
        }));
      } finally {
        setLoadingKeys((current) => {
          if (!current[requestKey]) {
            return current;
          }

          const next = { ...current };
          delete next[requestKey];
          return next;
        });
      }
    });
  };

  const loadComparisonSeriesData = (
    mode: ComparisonViewMode,
    statementKey: FinancialStatementKey,
    reportDates: string[],
  ) => {
    if (!reportDates.length) {
      return;
    }

    const requestKey = createComparisonSeriesRequestKey(
      mode,
      statementKey,
      reportDates,
    );
    if (comparisonCache[requestKey] || loadingKeys[requestKey]) {
      clearError(requestKey);
      return;
    }

    clearError(requestKey);
    setLoadingKeys((current) => ({
      ...current,
      [requestKey]: true,
    }));

    startTransition(async () => {
      try {
        const response = await fetch(
          `/api/stock/financial-comparison-series?code=${encodeURIComponent(
            stockCode,
          )}&mode=${encodeURIComponent(
            mode,
          )}&statementKey=${encodeURIComponent(
            statementKey,
          )}&reportDates=${encodeURIComponent(reportDates.join(','))}`,
        );
        const payload = (await response.json()) as
          | ComparisonStatementSeriesData
          | { error?: string };

        if (!response.ok || !isComparisonStatementSeriesData(payload)) {
          throw new Error(
            'error' in payload && payload.error
              ? payload.error
              : '暂时无法获取该批次的对比财报。',
          );
        }

        setComparisonCache((current) => {
          if (current[requestKey]) {
            return current;
          }

          return {
            ...current,
            [requestKey]: payload,
          };
        });
      } catch (error) {
        setErrorMessages((current) => ({
          ...current,
          [requestKey]: getFinancialDataRequestErrorMessage(
            error,
            '暂时无法获取该批次的对比财报。',
          ),
        }));
      } finally {
        setLoadingKeys((current) => {
          if (!current[requestKey]) {
            return current;
          }

          const next = { ...current };
          delete next[requestKey];
          return next;
        });
      }
    });
  };

  const loadFinancialData = (
    mode: FinancialViewMode,
    statementKey: FinancialStatementKey,
  ) => {
    if (mode === 'single') {
      if (selectedReportDate) {
        loadSingleData(statementKey, selectedReportDate);
      }
      return;
    }

    const reportDates = periodOptionsByMode[mode]
      .slice(0, visibleCounts[mode])
      .map((option) => option.reportDate);
    loadComparisonSeriesData(mode, statementKey, reportDates);
  };

  const handleActiveSectionChange = (nextSection: string) => {
    const section = nextSection as StockDetailActiveSection;
    setActiveSection(section);

    if (!isReportSection(section)) {
      return;
    }

    const statementKey = SECTION_TO_STATEMENT_KEY[section];
    const nextFinancialMode = periodOptionsByMode[financialMode].length
      ? financialMode
      : getDefaultFinancialMode(periodOptionsByMode);

    if (nextFinancialMode !== financialMode) {
      setFinancialMode(nextFinancialMode);
    }

    loadFinancialData(nextFinancialMode, statementKey);
  };

  const handleFinancialModeChange = (nextMode: string) => {
    const mode = nextMode as FinancialViewMode;
    setFinancialMode(mode);

    if (!currentStatementKey) {
      return;
    }

    loadFinancialData(mode, currentStatementKey);
  };

  const handleReportDateChange = (reportDate: string) => {
    setSelectedReportDate(reportDate);

    if (!currentStatementKey) {
      return;
    }

    loadSingleData(currentStatementKey, reportDate);
  };

  const handleLoadMorePeriods = () => {
    if (!currentStatementKey || !isComparisonMode(financialMode)) {
      return;
    }

    const nextVisibleCount = Math.min(
      visibleCounts[financialMode] + PERIOD_PAGE_SIZE,
      currentPeriodOptions.length,
    );

    if (nextVisibleCount === visibleCount) {
      return;
    }

    const nextReportDates = currentPeriodOptions
      .slice(0, nextVisibleCount)
      .map((option) => option.reportDate);

    setVisibleCounts((current) => ({
      ...current,
      [financialMode]: nextVisibleCount,
    }));
    loadComparisonSeriesData(
      financialMode,
      currentStatementKey,
      nextReportDates,
    );
  };

  const handleRetry = () => {
    if (!currentStatementKey) {
      return;
    }

    if (financialMode === 'single') {
      if (selectedReportDate) {
        loadSingleData(currentStatementKey, selectedReportDate);
      }
      return;
    }

    loadComparisonSeriesData(
      financialMode,
      currentStatementKey,
      visibleReportDates,
    );
  };

  const renderStatementContent = (section: StatementTabValue) => {
    if (!currentStatementKey || activeSection !== section) {
      return null;
    }

    return (
      <>
        {financialMode === "single" && selectedSingleData ? (
          <FinancialStatementView
            statementKey={currentStatementKey}
            data={selectedSingleData}
          />
        ) : null}

        {isComparisonMode(financialMode) && selectedComparisonData ? (
          <ComparisonFinancialStatement
            data={selectedComparisonData}
            lastColumnHeaderAction={
              hasMorePeriods ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleLoadMorePeriods}
                  disabled={isCurrentBatchLoading}
                  className="h-auto px-0 text-xs font-medium whitespace-nowrap text-sky-400 hover:bg-transparent hover:text-sky-300"
                >
                  更多
                  <ChevronRight data-icon="inline-end" />
                </Button>
              ) : null
            }
          />
        ) : null}

        {!hasPeriods ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
            {financialModeConfig.emptyMessage}
          </div>
        ) : null}

        {shouldShowLoadingState ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
            {financialMode === "single"
              ? `正在加载 ${selectedPeriodOption?.label ?? selectedReportDate} 的财报...`
              : `正在加载前 ${visiblePeriodOptions.length} 期的${financialModeConfig.label}财报...`}
          </div>
        ) : null}

        {!selectedData && errorMessage ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-4 text-center">
            <p className="text-sm text-muted-foreground">{errorMessage}</p>
            <Button variant="outline" size="sm" onClick={handleRetry}>
              重试
            </Button>
          </div>
        ) : null}
      </>
    );
  };

  return (
    <Card>
      <CardContent className="space-y-6 pt-6">
        <Tabs
          value={activeSection}
          onValueChange={handleActiveSectionChange}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-5" variant="line">
            {ACTIVE_SECTION_OPTIONS.map((option) => (
              <TabsTrigger key={option.value} value={option.value}>
                {option.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {currentStatementKey ? (
            <div className="flex flex-col gap-4">
              <ButtonGroup
                aria-label="财报视图模式"
                className="grid w-full grid-cols-3 sm:flex sm:w-fit sm:min-w-96"
              >
                {FINANCIAL_MODE_OPTIONS.map((option) => {
                  const isSelected = financialMode === option.value;

                  return (
                    <Button
                      key={option.value}
                      type="button"
                      variant="outline"
                      aria-pressed={isSelected}
                      onClick={() => handleFinancialModeChange(option.value)}
                      className={
                        isSelected
                          ? "bg-muted text-foreground shadow-xs hover:bg-muted"
                          : "bg-background text-muted-foreground hover:text-foreground"
                      }
                    >
                      {option.label}
                    </Button>
                  );
                })}
              </ButtonGroup>

              {financialMode === "single" ? (
                <PeriodSelector
                  value={selectedReportDate}
                  onValueChange={handleReportDateChange}
                  periodOptions={visiblePeriodOptions}
                  onLoadMore={() =>
                    setVisibleCounts((current) => ({
                      ...current,
                      single: Math.min(
                        current.single + PERIOD_PAGE_SIZE,
                        periodOptionsByMode.single.length,
                      ),
                    }))
                  }
                  hasMorePeriods={hasMorePeriods}
                  emptyMessage={financialModeConfig.emptyMessage}
                  headerAction={
                    selectedPeriodOption ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                      >
                        <a
                          href={originalReportHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`查看 ${selectedPeriodOption.label} 原始报表`}
                        >
                          <ExternalLink data-icon="inline-start" />
                          原始报表
                        </a>
                      </Button>
                    ) : null
                  }
                />
              ) : currentPeriodOptions.length ? (
                <div className="flex flex-col gap-3">
                  {shouldShowInlineComparisonLoading ? (
                    <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
                      正在追加更多历史期，请稍候...
                    </p>
                  ) : null}

                  {shouldShowInlineComparisonError ? (
                    <div className="flex flex-col gap-3 rounded-lg border border-dashed px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-muted-foreground">
                        {currentBatchErrorMessage}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleRetry}
                        className="w-full sm:w-auto"
                      >
                        重试当前批次
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="border-t border-border/60 pt-6">
            <TabsContent value="metrics" className="mt-0">
              <FinancialMetrics data={financialMetrics} />
            </TabsContent>

            <TabsContent
              value="aiSummary"
              forceMount
              className="mt-0 data-[state=inactive]:hidden"
            >
              <AiSummary stockCode={stockCode} />
            </TabsContent>

            <TabsContent value="balance" className="mt-0">
              {renderStatementContent("balance")}
            </TabsContent>

            <TabsContent value="income" className="mt-0">
              {renderStatementContent("income")}
            </TabsContent>

            <TabsContent value="cashflow" className="mt-0">
              {renderStatementContent("cashflow")}
            </TabsContent>
          </div>
        </Tabs>
      </CardContent>
    </Card>
  );
}
