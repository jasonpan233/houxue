import type { CrawlerEnv } from "../env.js";
import type {
  CommandOptions,
  JobName,
  JobResult,
  JobStats,
  ProgressSnapshot,
  StatementSnapshotCandidateRow,
} from "../types.js";
import { STATEMENT_KINDS } from "../types.js";
import { runWithConcurrency } from "./concurrency.js";
import { EastmoneyClient } from "./eastmoney.js";
import {
  normalizeFinancialStatementSnapshot,
  normalizeFinancialSummaryRecords,
  normalizeHongKongQuoteRecord,
} from "./normalize.js";
import { calculateHongKongFinancialMetrics } from "./financial-metrics.js";
import { CrawlerReporter, type ReporterFields } from "./reporter.js";
import { CrawlerStorage } from "./storage.js";
import { formatError, toIsoTimestamp } from "./utils.js";

const PROGRESS_LOG_INTERVAL = 25;

export interface JobRuntime {
  env: CrawlerEnv;
  fetcher: EastmoneyClient;
  storage: CrawlerStorage;
  reporter: CrawlerReporter;
}

interface StageProgressTracker {
  recordSuccess(currentKey: string, fields?: ReporterFields): void;
  recordFailure(currentKey: string, reason: string, fields?: ReporterFields): void;
  recordSkip(currentKey: string, reason: string, fields?: ReporterFields): void;
  flush(currentKey?: string | null, fields?: ReporterFields): void;
  snapshot(currentKey?: string | null): ProgressSnapshot;
}

interface RuntimeMetricsSnapshot {
  fetchMetrics: ReturnType<EastmoneyClient["getMetrics"]>;
  storageRetryCount: number;
}

export function createJobRuntime(
  env: CrawlerEnv,
  reporter: CrawlerReporter = new CrawlerReporter(),
): JobRuntime {
  return {
    env,
    fetcher: new EastmoneyClient(env, reporter),
    storage: new CrawlerStorage(env, reporter),
    reporter,
  };
}

export async function runStocksCommand(
  runtime: JobRuntime,
  options: CommandOptions,
) {
  return runLoggedJob("hk:stocks", runtime, () => runStocksJob(runtime, options));
}

export async function runQuotesCommand(
  runtime: JobRuntime,
  options: CommandOptions,
) {
  return runLoggedJob("hk:quotes", runtime, () => runQuotesJob(runtime, options));
}

export async function runPeriodsCommand(
  runtime: JobRuntime,
  options: CommandOptions,
) {
  return runLoggedJob("hk:periods", runtime, () => runPeriodsJob(runtime, options));
}

export async function runDetailsCommand(
  runtime: JobRuntime,
  options: CommandOptions,
) {
  return runLoggedJob("hk:details", runtime, () => runDetailsJob(runtime, options));
}

export async function runSyncCommand(runtime: JobRuntime, options: CommandOptions) {
  return runLoggedJob("hk:sync", runtime, async () => {
    runtime.reporter.stageStart("hk:sync", "sync", {
      code: options.code ?? "all",
      limit: options.limit ?? "all",
    });

    const stages: Array<{
      name: "stocks" | "quotes" | "periods" | "details";
      run: () => Promise<JobResult>;
    }> = [
      {
        name: "stocks",
        run: () => runStocksJob(runtime, options),
      },
      {
        name: "quotes",
        run: () => runQuotesJob(runtime, options),
      },
      {
        name: "periods",
        run: () => runPeriodsJob(runtime, options),
      },
      {
        name: "details",
        run: () => runDetailsJob(runtime, options),
      },
    ];

    const stageResults: JobResult[] = [];
    for (const [index, stage] of stages.entries()) {
      runtime.reporter.stageStart("hk:sync", stage.name, {
        index: index + 1,
        totalStages: stages.length,
      });

      const result = await stage.run();
      stageResults.push(result);

      runtime.reporter.stageEnd(
        "hk:sync",
        stage.name,
        {
          index: index + 1,
          totalStages: stages.length,
          success: result.stats.success_count,
          failure: result.stats.failure_count,
          skip: result.stats.skip_count,
          fatal: result.fatal || undefined,
          error: result.errorMessage ?? undefined,
        },
        result.failed,
      );

      if (result.fatal) {
        break;
      }
    }

    const stats = createJobStats({
      stage_results: stageResults.map((result) => ({
        job_name: result.jobName,
        failed: result.failed,
        fatal: result.fatal,
        stats: result.stats,
      })),
    });

    for (const result of stageResults) {
      stats.success_count += result.stats.success_count;
      stats.failure_count += result.stats.failure_count;
      stats.skip_count += result.stats.skip_count;
      stats.retried_request_count += result.stats.retried_request_count;
      stats.cooldown_trigger_count += result.stats.cooldown_trigger_count;
      appendRecentFailures(stats, result.stats.recent_failures);
    }

    const fatalResult = stageResults.find((result) => result.fatal);
    const failedResult = stageResults.find((result) => result.failed);
    const result: JobResult = {
      jobName: "hk:sync",
      stats,
      failed: Boolean(failedResult),
      fatal: Boolean(fatalResult),
      errorMessage:
        fatalResult?.errorMessage ??
        failedResult?.errorMessage ??
        stats.recent_failures[0]?.message ??
        null,
    };

    runtime.reporter.stageEnd(
      "hk:sync",
      "sync",
      {
        completedStages: stageResults.length,
        totalStages: stages.length,
        success: result.stats.success_count,
        failure: result.stats.failure_count,
        skip: result.stats.skip_count,
        retries: result.stats.retried_request_count,
        cooldowns: result.stats.cooldown_trigger_count,
        fatal: result.fatal || undefined,
        error: result.errorMessage ?? undefined,
      },
      result.failed || result.stats.failure_count > 0,
    );

    return result;
  });
}

async function runLoggedJob(
  jobName: JobName,
  runtime: JobRuntime,
  execute: () => Promise<JobResult>,
) {
  const runId = await runtime.storage.startRun(jobName);

  try {
    const result = await execute();
    await runtime.storage.finishRun({
      runId,
      status: result.failed ? "failed" : "success",
      stats: result.stats,
      errorMessage: result.errorMessage,
    });
    return result;
  } catch (error) {
    const stats = createJobStats();
    const message = pushFailure(stats, jobName, "fatal", error);
    runtime.reporter.fatal(jobName, message);

    await runtime.storage.finishRun({
      runId,
      status: "failed",
      stats,
      errorMessage: formatError(error),
    });
    throw error;
  }
}

async function runStocksJob(runtime: JobRuntime, options: CommandOptions) {
  const jobName: JobName = "hk:stocks";
  const startMetrics = captureRuntimeMetrics(runtime);
  const stats = createJobStats();
  const fetchedAt = toIsoTimestamp(new Date());
  let lastPageSnapshot: ProgressSnapshot | null = null;

  runtime.reporter.stageStart(jobName, "stocks", {
    code: options.code ?? "all",
  });

  try {
    const stocks = await runtime.fetcher.fetchHongKongStockUniverse({
      codeFilter: options.code,
      logScope: jobName,
      onPage: (page) => {
        lastPageSnapshot = {
          stage: "stocks",
          completed: page.pageNumber,
          total: page.totalPages,
          remaining: Math.max(0, page.totalPages - page.pageNumber),
          successCount: page.collectedCount,
          failureCount: 0,
          skipCount: 0,
          currentKey: `page:${page.pageNumber}`,
        };

        runtime.reporter.progress(jobName, lastPageSnapshot, {
          pageItems: page.pageItemCount,
        });
      },
    });

    if (options.code && stocks.length === 0) {
      const message = pushFailure(
        stats,
        "stocks",
        options.code,
        "Requested stock code was not found",
      );
      runtime.reporter.failure(jobName, {
        target: options.code,
        reason: message,
      });

      const result = finalizeJob(jobName, runtime, stats, startMetrics, {
        errorMessage: `Stock ${options.code} was not found in the Eastmoney universe`,
      });
      logStocksStageEnd(runtime, result, lastPageSnapshot);
      return result;
    }

    if (!options.code && stocks.length === 0) {
      throw new Error("Eastmoney returned an empty Hong Kong stock universe");
    }

    const rows = stocks.map((stock) => ({
      ...stock,
      is_active: true,
      last_seen_at: fetchedAt,
    }));

    await runtime.storage.upsertStocks(rows);
    stats.success_count += rows.length;
    stats.stock_count = rows.length;

    if (!options.code) {
      stats.deactivated_count = await runtime.storage.markMissingStocksInactive(
        rows.map((row) => row.code),
      );
    }

    const result = finalizeJob(jobName, runtime, stats, startMetrics);
    logStocksStageEnd(runtime, result, lastPageSnapshot);
    return result;
  } catch (error) {
    const message = pushFailure(stats, "stocks", options.code ?? "all", error);
    runtime.reporter.failure(jobName, {
      target: options.code ?? "all",
      reason: message,
    });

    const result = finalizeJob(jobName, runtime, stats, startMetrics, {
      fatal: runtime.fetcher.isCoolingDown(),
      errorMessage: message,
    });
    logStocksStageEnd(runtime, result, lastPageSnapshot);
    return result;
  }
}

async function runQuotesJob(runtime: JobRuntime, options: CommandOptions) {
  const jobName: JobName = "hk:quotes";
  const startMetrics = captureRuntimeMetrics(runtime);
  const stats = createJobStats();
  const fetchedAt = toIsoTimestamp(new Date());
  let progress: StageProgressTracker | null = null;
  let stockCount = 0;

  try {
    const stocks = await runtime.storage.listStocks({
      code: options.code,
      limit: options.limit,
    });

    stockCount = stocks.length;
    stats.stock_count = stocks.length;
    progress = createProgressTracker(
      runtime.reporter,
      jobName,
      "quotes",
      stocks.length,
    );
    const progressTracker = progress;

    runtime.reporter.stageStart(jobName, "quotes", {
      code: options.code ?? "all",
      limit: options.limit ?? "all",
      stockCount: stocks.length,
      total: stocks.length,
    });

    if (stocks.length === 0) {
      if (options.code) {
        const message = pushFailure(
          stats,
          "quotes",
          options.code,
          "Stock is not present in hk_stocks; run crawler:hk:stocks first",
        );
        runtime.reporter.failure(jobName, {
          target: options.code,
          reason: message,
        });

        const result = finalizeJob(jobName, runtime, stats, startMetrics, {
          errorMessage: `Stock ${options.code} is missing from hk_stocks`,
        });
        logQuotesStageEnd(runtime, result, progressTracker.snapshot(), stockCount);
        return result;
      }

      stats.skip_count += 1;
      const result = finalizeJob(jobName, runtime, stats, startMetrics);
      logQuotesStageEnd(runtime, result, progressTracker.snapshot(), stockCount);
      return result;
    }

    await runWithConcurrency(
      stocks,
      runtime.env.concurrency,
      async (stock) => {
        if (runtime.fetcher.isCoolingDown()) {
          return;
        }

        const currentKey = stock.code;

        try {
          const record = await runtime.fetcher.fetchHongKongQuote({
            code: stock.code,
            logScope: jobName,
            target: currentKey,
          });

          if (!record) {
            stats.skip_count += 1;
            progressTracker.recordSkip(
              currentKey,
              "No quote metrics were returned",
            );
            return;
          }

          const normalized = normalizeHongKongQuoteRecord({
            stockCode: stock.code,
            record,
            fetchedAt,
          });

          if (!normalized) {
            const message = pushFailure(
              stats,
              "quotes",
              currentKey,
              "Quote payload did not match the requested stock code",
            );
            progressTracker.recordFailure(currentKey, message);
            return;
          }

          const updatedCount = await runtime.storage.updateStockQuotes([normalized]);
          stats.quote_count = Number(stats.quote_count ?? 0) + 1;
          stats.updated_count = Number(stats.updated_count ?? 0) + updatedCount;

          if (!updatedCount) {
            stats.skip_count += 1;
            progressTracker.recordSkip(
              currentKey,
              "Quote metrics did not update any hk_stocks row",
            );
            return;
          }

          stats.success_count += updatedCount;
          progressTracker.recordSuccess(currentKey, {
            updated: updatedCount,
          });
        } catch (error) {
          const message = pushFailure(stats, "quotes", currentKey, error);
          progressTracker.recordFailure(currentKey, message);
          if (runtime.fetcher.isCoolingDown()) {
            return;
          }
        }
      },
      () => runtime.fetcher.isCoolingDown(),
    );

    progressTracker.flush(runtime.fetcher.isCoolingDown() ? "cooldown" : null);

    const result = finalizeJob(jobName, runtime, stats, startMetrics, {
      fatal: runtime.fetcher.isCoolingDown(),
      errorMessage: runtime.fetcher.isCoolingDown()
        ? "Crawler cooldown triggered while fetching quote metrics"
        : null,
    });
    logQuotesStageEnd(runtime, result, progressTracker.snapshot(), stockCount);
    return result;
  } catch (error) {
    const message = pushFailure(stats, "quotes", options.code ?? "all", error);

    runtime.reporter.failure(jobName, {
      target: options.code ?? "all",
      reason: message,
      ...toProgressFields(progress?.snapshot()),
    });

    const result = finalizeJob(jobName, runtime, stats, startMetrics, {
      fatal: runtime.fetcher.isCoolingDown(),
      errorMessage: message,
    });
    logQuotesStageEnd(runtime, result, progress?.snapshot(), stockCount);
    return result;
  }
}

async function runPeriodsJob(runtime: JobRuntime, options: CommandOptions) {
  const jobName: JobName = "hk:periods";
  const startMetrics = captureRuntimeMetrics(runtime);
  const stats = createJobStats();
  let progress: StageProgressTracker | null = null;
  let stockCount = 0;

  try {
    const stocks = await runtime.storage.listStocks({
      code: options.code,
      limit: options.limit,
    });

    stockCount = stocks.length;
    stats.stock_count = stocks.length;
    const totalTasks = stocks.length * STATEMENT_KINDS.length;
    progress = createProgressTracker(runtime.reporter, jobName, "periods", totalTasks);
    const progressTracker = progress;

    runtime.reporter.stageStart(jobName, "periods", {
      code: options.code ?? "all",
      limit: options.limit ?? "all",
      stockCount: stocks.length,
      total: totalTasks,
    });

    if (stocks.length === 0) {
      if (options.code) {
        const message = pushFailure(
          stats,
          "periods",
          options.code,
          "Stock is not present in hk_stocks; run crawler:hk:stocks first",
        );
        runtime.reporter.failure(jobName, {
          target: options.code,
          reason: message,
        });

        const result = finalizeJob(jobName, runtime, stats, startMetrics, {
          errorMessage: `Stock ${options.code} is missing from hk_stocks`,
        });
        logPeriodsStageEnd(runtime, result, progressTracker.snapshot(), stockCount);
        return result;
      }

      stats.skip_count += 1;
      const result = finalizeJob(jobName, runtime, stats, startMetrics);
      logPeriodsStageEnd(runtime, result, progressTracker.snapshot(), stockCount);
      return result;
    }

    const fetchedAt = toIsoTimestamp(new Date());

    await runWithConcurrency(
      stocks,
      runtime.env.concurrency,
      async (stock) => {
        if (runtime.fetcher.isCoolingDown()) {
          return;
        }

        for (const statementKind of STATEMENT_KINDS) {
          if (runtime.fetcher.isCoolingDown()) {
            return;
          }

          const currentKey = `${stock.code}:${statementKind}`;

          try {
            const records = await runtime.fetcher.fetchHongKongFinancialSummary({
              seccode: stock.seccode,
              statementKind,
              logScope: jobName,
              target: currentKey,
            });

            if (records.length === 0) {
              stats.skip_count += 1;
              progressTracker.recordSkip(
                currentKey,
                "No financial summary records were returned",
              );
              continue;
            }

            const normalized = normalizeFinancialSummaryRecords({
              stockCode: stock.code,
              statementKind,
              records,
              fetchedAt,
            });

            if (normalized.length === 0) {
              const message = pushFailure(
                stats,
                "periods",
                currentKey,
                "No usable summary rows were returned",
              );
              progressTracker.recordFailure(currentKey, message);
              continue;
            }

            await runtime.storage.upsertFinancialPeriods(normalized);
            stats.success_count += normalized.length;
            stats.statement_success_count =
              Number(stats.statement_success_count ?? 0) + 1;
            progressTracker.recordSuccess(currentKey);
          } catch (error) {
            const message = pushFailure(stats, "periods", currentKey, error);
            progressTracker.recordFailure(currentKey, message);
            if (runtime.fetcher.isCoolingDown()) {
              return;
            }
          }
        }
      },
      () => runtime.fetcher.isCoolingDown(),
    );

    progressTracker.flush(runtime.fetcher.isCoolingDown() ? "cooldown" : null);

    const result = finalizeJob(jobName, runtime, stats, startMetrics, {
      fatal: runtime.fetcher.isCoolingDown(),
      errorMessage: runtime.fetcher.isCoolingDown()
        ? "Crawler cooldown triggered while fetching financial periods"
        : null,
    });
    logPeriodsStageEnd(runtime, result, progressTracker.snapshot(), stockCount);
    return result;
  } catch (error) {
    const message = pushFailure(stats, "periods", options.code ?? "all", error);

    runtime.reporter.failure(jobName, {
      target: options.code ?? "all",
      reason: message,
      ...toProgressFields(progress?.snapshot()),
    });

    const result = finalizeJob(jobName, runtime, stats, startMetrics, {
      fatal: runtime.fetcher.isCoolingDown(),
      errorMessage: message,
    });
    logPeriodsStageEnd(runtime, result, progress?.snapshot(), stockCount);
    return result;
  }
}

async function runDetailsJob(runtime: JobRuntime, options: CommandOptions) {
  const jobName: JobName = "hk:details";
  const startMetrics = captureRuntimeMetrics(runtime);
  const stats = createJobStats();
  const fetchedAt = toIsoTimestamp(new Date());
  let progress: StageProgressTracker | null = null;
  let stockGroupCount = 0;

  try {
    const candidates = await runtime.storage.listStatementSnapshotCandidates({
      code: options.code,
      limit: options.limit,
    });

    stats.candidate_count = candidates.length;
    const groups = groupCandidatesByStock(candidates);
    stockGroupCount = groups.length;
    stats.stock_group_count = groups.length;
    progress = createProgressTracker(
      runtime.reporter,
      jobName,
      "details",
      candidates.length,
    );
    const progressTracker = progress;

    runtime.reporter.stageStart(jobName, "details", {
      code: options.code ?? "all",
      limit: options.limit ?? "all",
      candidateCount: candidates.length,
      stockGroupCount: groups.length,
      total: candidates.length,
    });

    if (candidates.length === 0) {
      stats.skip_count += 1;
      const result = finalizeJob(jobName, runtime, stats, startMetrics);
      logDetailsStageEnd(runtime, result, progressTracker.snapshot(), stockGroupCount);
      return result;
    }

    await runWithConcurrency(
      groups,
      runtime.env.concurrency,
      async (group) => {
        if (runtime.fetcher.isCoolingDown()) {
          return;
        }

        let successfulSnapshotCount = 0;

        for (const candidate of group) {
          if (runtime.fetcher.isCoolingDown()) {
            break;
          }

          const currentKey =
            `${candidate.stock_code}:${candidate.statement_kind}:${candidate.report_date}`;

          try {
            const records = await runtime.fetcher.fetchHongKongFinancialDetail({
              seccode: `${candidate.stock_code}.HK`,
              reportDate: candidate.report_date,
              statementKind: candidate.statement_kind,
              logScope: jobName,
              target: currentKey,
            });

            if (records.length === 0) {
              stats.skip_count += 1;
              progressTracker.recordSkip(
                currentKey,
                "No financial statement detail records were returned",
              );
              continue;
            }

            const snapshot = normalizeFinancialStatementSnapshot({
              stockCode: candidate.stock_code,
              statementKind: candidate.statement_kind,
              reportDate: candidate.report_date,
              records,
              fetchedAt,
            });

            if (!snapshot) {
              const message = pushFailure(
                stats,
                "details",
                currentKey,
                "No usable statement snapshot items were returned",
              );
              progressTracker.recordFailure(currentKey, message);
              continue;
            }

            const insertedCount =
              await runtime.storage.replaceFinancialStatementSnapshot({
                stockCode: snapshot.stock_code,
                statementKind: snapshot.statement_kind,
                reportDate: snapshot.report_date,
                items: snapshot.items,
              });

            if (!insertedCount) {
              const message = pushFailure(
                stats,
                "details",
                currentKey,
                "The statement snapshot RPC returned an empty item count",
              );
              progressTracker.recordFailure(currentKey, message);
              continue;
            }

            stats.success_count += 1;
            successfulSnapshotCount += 1;
            stats.item_count = Number(stats.item_count ?? 0) + insertedCount;
            progressTracker.recordSuccess(currentKey, {
              items: insertedCount,
            });
          } catch (error) {
            const message = pushFailure(stats, "details", currentKey, error);
            progressTracker.recordFailure(currentKey, message);
            if (runtime.fetcher.isCoolingDown()) {
              break;
            }
          }
        }

        if (successfulSnapshotCount > 0) {
          const stockCode = group[0]?.stock_code;
          if (!stockCode) {
            return;
          }

          const metricsKey = `${stockCode}:metrics`;
          try {
            const metricsResult = await refreshFinancialMetricsForStock(
              runtime,
              stockCode,
            );
            stats.financial_metric_stock_count =
              Number(stats.financial_metric_stock_count ?? 0) + 1;
            stats.financial_metric_row_count =
              Number(stats.financial_metric_row_count ?? 0) +
              metricsResult.replacedCount;
            runtime.reporter.info(jobName, "financial_metrics=replace", {
              target: metricsKey,
              snapshots: successfulSnapshotCount,
              calculatedRows: metricsResult.calculatedCount,
              replacedRows: metricsResult.replacedCount,
            });
          } catch (error) {
            const message = pushFailure(stats, "financial_metrics", metricsKey, error);
            runtime.reporter.failure(jobName, {
              target: metricsKey,
              reason: message,
              ...toProgressFields(progressTracker.snapshot(metricsKey)),
            });
          }
        }
      },
      () => runtime.fetcher.isCoolingDown(),
    );

    progressTracker.flush(runtime.fetcher.isCoolingDown() ? "cooldown" : null);

    const result = finalizeJob(jobName, runtime, stats, startMetrics, {
      fatal: runtime.fetcher.isCoolingDown(),
      errorMessage: runtime.fetcher.isCoolingDown()
        ? "Crawler cooldown triggered while fetching financial details"
        : null,
    });
    logDetailsStageEnd(runtime, result, progressTracker.snapshot(), stockGroupCount);
    return result;
  } catch (error) {
    const message = pushFailure(stats, "details", options.code ?? "all", error);

    runtime.reporter.failure(jobName, {
      target: options.code ?? "all",
      reason: message,
      ...toProgressFields(progress?.snapshot()),
    });

    const result = finalizeJob(jobName, runtime, stats, startMetrics, {
      fatal: runtime.fetcher.isCoolingDown(),
      errorMessage: message,
    });
    logDetailsStageEnd(runtime, result, progress?.snapshot(), stockGroupCount);
    return result;
  }
}

async function refreshFinancialMetricsForStock(
  runtime: JobRuntime,
  stockCode: string,
) {
  const inputs = await runtime.storage.listFinancialMetricInputs(stockCode);
  const rows = calculateHongKongFinancialMetrics({
    periods: inputs.periods,
    snapshots: inputs.snapshots,
    calculatedAt: toIsoTimestamp(new Date()),
  });
  const replacedCount = await runtime.storage.replaceFinancialMetrics({
    stockCode,
    rows,
  });

  return {
    calculatedCount: rows.length,
    replacedCount,
  };
}

function groupCandidatesByStock(candidates: StatementSnapshotCandidateRow[]) {
  const grouped = new Map<string, StatementSnapshotCandidateRow[]>();

  for (const candidate of candidates) {
    const existing = grouped.get(candidate.stock_code);
    if (existing) {
      existing.push(candidate);
      continue;
    }

    grouped.set(candidate.stock_code, [candidate]);
  }

  return Array.from(grouped.values());
}

function createJobStats(extra: Record<string, unknown> = {}): JobStats {
  return {
    success_count: 0,
    failure_count: 0,
    skip_count: 0,
    retried_request_count: 0,
    cooldown_trigger_count: 0,
    recent_failures: [],
    ...extra,
  };
}

function pushFailure(
  stats: JobStats,
  scope: string,
  key: string,
  error: unknown,
) {
  const message = formatError(error);
  stats.failure_count += 1;
  if (stats.recent_failures.length < 10) {
    stats.recent_failures.push({
      scope,
      key,
      message,
    });
  }

  return message;
}

function appendRecentFailures(stats: JobStats, failures: JobStats["recent_failures"]) {
  for (const failure of failures) {
    if (stats.recent_failures.length >= 10) {
      return;
    }

    stats.recent_failures.push(failure);
  }
}

function finalizeJob(
  jobName: JobName,
  runtime: JobRuntime,
  stats: JobStats,
  startMetrics: RuntimeMetricsSnapshot,
  options: {
    fatal?: boolean;
    errorMessage?: string | null;
  } = {},
): JobResult {
  const endMetrics = captureRuntimeMetrics(runtime);
  stats.retried_request_count +=
    endMetrics.fetchMetrics.retryCount - startMetrics.fetchMetrics.retryCount;
  stats.retried_request_count +=
    endMetrics.storageRetryCount - startMetrics.storageRetryCount;
  stats.cooldown_trigger_count +=
    endMetrics.fetchMetrics.cooldownTriggerCount -
    startMetrics.fetchMetrics.cooldownTriggerCount;

  return buildJobResult(jobName, stats, {
    fatal: options.fatal ?? false,
    errorMessage: options.errorMessage ?? null,
  });
}

function buildJobResult(
  jobName: JobName,
  stats: JobStats,
  options: {
    fatal?: boolean;
    errorMessage?: string | null;
  } = {},
): JobResult {
  const fatal = options.fatal ?? false;
  const failed = fatal || stats.failure_count > 0;

  return {
    jobName,
    stats,
    failed,
    fatal,
    errorMessage:
      options.errorMessage ??
      (failed ? stats.recent_failures[0]?.message ?? "Job failed" : null),
  };
}

function createProgressTracker(
  reporter: CrawlerReporter,
  scope: JobName,
  stage: string,
  total: number,
): StageProgressTracker {
  let completed = 0;
  let successCount = 0;
  let failureCount = 0;
  let skipCount = 0;
  let lastLoggedCompleted = 0;

  const snapshot = (currentKey: string | null = null): ProgressSnapshot => ({
    stage,
    completed,
    total,
    remaining: Math.max(0, total - completed),
    successCount,
    failureCount,
    skipCount,
    currentKey,
  });

  const shouldLogProgress = (nextSnapshot: ProgressSnapshot) =>
    nextSnapshot.completed === 1 ||
    nextSnapshot.completed === nextSnapshot.total ||
    nextSnapshot.completed - lastLoggedCompleted >= PROGRESS_LOG_INTERVAL;

  return {
    recordSuccess(currentKey, fields = {}) {
      completed += 1;
      successCount += 1;

      const nextSnapshot = snapshot(currentKey);
      if (!shouldLogProgress(nextSnapshot)) {
        return;
      }

      reporter.progress(scope, nextSnapshot, fields);
      lastLoggedCompleted = nextSnapshot.completed;
    },

    recordFailure(currentKey, reason, fields = {}) {
      completed += 1;
      failureCount += 1;

      const nextSnapshot = snapshot(currentKey);
      reporter.failure(scope, {
        target: currentKey,
        reason,
        ...toProgressFields(nextSnapshot),
        ...fields,
      });

      if (!shouldLogProgress(nextSnapshot)) {
        return;
      }

      reporter.progress(scope, nextSnapshot, fields);
      lastLoggedCompleted = nextSnapshot.completed;
    },

    recordSkip(currentKey, reason, fields = {}) {
      completed += 1;
      skipCount += 1;

      const nextSnapshot = snapshot(currentKey);
      reporter.skip(scope, {
        target: currentKey,
        reason,
        ...toProgressFields(nextSnapshot),
        ...fields,
      });

      if (!shouldLogProgress(nextSnapshot)) {
        return;
      }

      reporter.progress(scope, nextSnapshot, fields);
      lastLoggedCompleted = nextSnapshot.completed;
    },

    flush(currentKey = null, fields = {}) {
      if (total === 0) {
        return;
      }

      const nextSnapshot = snapshot(currentKey);
      if (
        nextSnapshot.completed === lastLoggedCompleted &&
        Object.keys(fields).length === 0
      ) {
        return;
      }

      reporter.progress(scope, nextSnapshot, fields);
      lastLoggedCompleted = nextSnapshot.completed;
    },

    snapshot,
  };
}

function toProgressFields(snapshot?: ProgressSnapshot | null): ReporterFields {
  if (!snapshot) {
    return {};
  }

  return {
    completed: snapshot.completed,
    total: snapshot.total,
    remaining: snapshot.remaining,
    success: snapshot.successCount,
    failure: snapshot.failureCount,
    skip: snapshot.skipCount,
  };
}

function toStageEndProgressFields(snapshot?: ProgressSnapshot | null): ReporterFields {
  if (!snapshot) {
    return {};
  }

  return {
    completed: snapshot.completed,
    total: snapshot.total,
    remaining: snapshot.remaining,
    taskSuccess: snapshot.successCount,
    taskFailure: snapshot.failureCount,
    taskSkip: snapshot.skipCount,
  };
}

function captureRuntimeMetrics(runtime: JobRuntime): RuntimeMetricsSnapshot {
  return {
    fetchMetrics: runtime.fetcher.getMetrics(),
    storageRetryCount: runtime.storage.getRetryCount(),
  };
}

function asNumber(value: unknown) {
  return typeof value === "number" ? value : undefined;
}

function logStocksStageEnd(
  runtime: JobRuntime,
  result: JobResult,
  pageSnapshot: ProgressSnapshot | null,
) {
  runtime.reporter.stageEnd(
    "hk:stocks",
    "stocks",
    {
      pages: pageSnapshot?.completed,
      totalPages: pageSnapshot?.total,
      stocks: asNumber(result.stats.stock_count),
      deactivated: asNumber(result.stats.deactivated_count),
      success: result.stats.success_count,
      failure: result.stats.failure_count,
      skip: result.stats.skip_count,
      retries: result.stats.retried_request_count,
      cooldowns: result.stats.cooldown_trigger_count,
      fatal: result.fatal || undefined,
      error: result.errorMessage ?? undefined,
    },
    result.failed,
  );
}

function logQuotesStageEnd(
  runtime: JobRuntime,
  result: JobResult,
  snapshot: ProgressSnapshot | null | undefined,
  stockCount: number,
) {
  runtime.reporter.stageEnd(
    "hk:quotes",
    "quotes",
    {
      stockCount,
      quotes: asNumber(result.stats.quote_count),
      updated: asNumber(result.stats.updated_count),
      success: result.stats.success_count,
      failure: result.stats.failure_count,
      skip: result.stats.skip_count,
      retries: result.stats.retried_request_count,
      cooldowns: result.stats.cooldown_trigger_count,
      fatal: result.fatal || undefined,
      error: result.errorMessage ?? undefined,
      ...toStageEndProgressFields(snapshot),
    },
    result.failed,
  );
}

function logPeriodsStageEnd(
  runtime: JobRuntime,
  result: JobResult,
  snapshot: ProgressSnapshot | null | undefined,
  stockCount: number,
) {
  runtime.reporter.stageEnd(
    "hk:periods",
    "periods",
    {
      stockCount,
      rows: result.stats.success_count,
      failure: result.stats.failure_count,
      statementSuccessCount: asNumber(result.stats.statement_success_count),
      skip: result.stats.skip_count,
      retries: result.stats.retried_request_count,
      cooldowns: result.stats.cooldown_trigger_count,
      fatal: result.fatal || undefined,
      error: result.errorMessage ?? undefined,
      ...toStageEndProgressFields(snapshot),
    },
    result.failed,
  );
}

function logDetailsStageEnd(
  runtime: JobRuntime,
  result: JobResult,
  snapshot: ProgressSnapshot | null | undefined,
  stockGroupCount: number,
) {
  runtime.reporter.stageEnd(
    "hk:details",
    "details",
    {
      stockGroupCount,
      candidateCount: asNumber(result.stats.candidate_count),
      snapshots: result.stats.success_count,
      failure: result.stats.failure_count,
      items: asNumber(result.stats.item_count),
      skip: result.stats.skip_count,
      retries: result.stats.retried_request_count,
      cooldowns: result.stats.cooldown_trigger_count,
      fatal: result.fatal || undefined,
      error: result.errorMessage ?? undefined,
      ...toStageEndProgressFields(snapshot),
    },
    result.failed,
  );
}
