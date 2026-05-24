import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CrawlerEnv } from "../env.js";
import type {
  HkFinancialMetricPeriodInputRow,
  HkFinancialMetricRow,
  HkFinancialMetricSnapshotInputRow,
  HkFinancialPeriodRow,
  HkFinancialStatementSnapshotItem,
  HkStockLookupRow,
  HkStockQuoteRow,
  HkStockRow,
  JobName,
  JobStats,
  StatementSnapshotCandidateRow,
} from "../types.js";
import type { CrawlerReporter } from "./reporter.js";
import { chunkArray, randomIntInclusive, sleep } from "./utils.js";

const UPSERT_BATCH_SIZE = 500;
const STOCK_PAGE_SIZE = 500;
const SNAPSHOT_CANDIDATE_PAGE_SIZE = 500;
const STORAGE_RETRYABLE_ERROR_PATTERNS = [
  /\b502\b/u,
  /\b503\b/u,
  /\b504\b/u,
  /bad gateway/iu,
  /gateway timeout/iu,
  /service unavailable/iu,
  /fetch failed/iu,
  /network/iu,
  /timeout/iu,
  /timed out/iu,
  /aborterror/iu,
  /aborted/iu,
  /socket hang up/iu,
  /econnreset/iu,
  /etimedout/iu,
  /eai_again/iu,
  /enotfound/iu,
] as const;

export class CrawlerStorage {
  private readonly client: SupabaseClient;
  private readonly retryCount: number;
  private readonly jitterMaxMs: number;
  private readonly reporter?: CrawlerReporter;
  private storageRetryCount = 0;

  constructor(env: CrawlerEnv, reporter?: CrawlerReporter) {
    this.client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        fetch: createSupabaseFetchWithTimeout(env.supabaseTimeoutMs),
      },
    });
    this.retryCount = env.retryCount;
    this.jitterMaxMs = env.jitterMaxMs;
    this.reporter = reporter;
  }

  getRetryCount() {
    return this.storageRetryCount;
  }

  async startRun(jobName: JobName) {
    const data = await this.withRetry(`crawler_runs:start:${jobName}`, async () => {
      const { data, error } = await this.client
        .from("crawler_runs")
        .insert({
          job_name: jobName,
          status: "running",
          stats_json: {},
        })
        .select("id")
        .single();

      if (error) {
        throw new Error(`Failed to create crawler run: ${error.message}`);
      }

      return data;
    });

    return Number(data.id);
  }

  async finishRun(options: {
    runId: number;
    status: "success" | "failed";
    stats: JobStats;
    errorMessage?: string | null;
  }) {
    await this.withRetry(`crawler_runs:finish:${options.runId}`, async () => {
      const { error } = await this.client
        .from("crawler_runs")
        .update({
          status: options.status,
          finished_at: new Date().toISOString(),
          stats_json: options.stats,
          error_message: options.errorMessage ?? null,
        })
        .eq("id", options.runId);

      if (error) {
        throw new Error(`Failed to finish crawler run ${options.runId}: ${error.message}`);
      }
    });
  }

  async upsertStocks(rows: HkStockRow[]) {
    for (const chunk of chunkArray(rows, UPSERT_BATCH_SIZE)) {
      await this.withRetry(
        `hk_stocks:upsert:${chunk[0]?.code ?? "empty"}:${chunk.length}`,
        async () => {
          const { error } = await this.client.from("hk_stocks").upsert(chunk, {
            onConflict: "code",
          });

          if (error) {
            throw new Error(`Failed to upsert hk_stocks: ${error.message}`);
          }
        },
      );
    }
  }

  async updateStockQuotes(rows: HkStockQuoteRow[]) {
    let updatedCount = 0;

    for (const chunk of chunkArray(rows, UPSERT_BATCH_SIZE)) {
      const data = await this.withRetry(
        `hk_stocks:quotes:${chunk[0]?.code ?? "empty"}:${chunk.length}`,
        async () => {
          const { data, error } = await this.client.rpc(
            "update_hk_stock_quote_metrics",
            {
              p_rows: chunk,
            },
          );

          if (error) {
            throw new Error(`Failed to update hk_stocks quote metrics: ${error.message}`);
          }

          return data;
        },
      );

      updatedCount += typeof data === "number" ? data : 0;
    }

    return updatedCount;
  }

  async markMissingStocksInactive(seenCodes: string[]) {
    const data = await this.withRetry(
      `hk_stocks:mark-missing:${seenCodes.length}`,
      async () => {
        const { data, error } = await this.client.rpc(
          "mark_missing_hk_stocks_inactive",
          {
            p_seen_codes: seenCodes,
          },
        );

        if (error) {
          throw new Error(`Failed to mark inactive stocks: ${error.message}`);
        }

        return data;
      },
    );

    return typeof data === "number" ? data : 0;
  }

  async listStocks(options: { code?: string; limit?: number }) {
    if (options.code) {
      const data = await this.withRetry(`hk_stocks:lookup:${options.code}`, async () => {
        const { data, error } = await this.client
          .from("hk_stocks")
          .select("code,seccode,name")
          .eq("code", options.code);

        if (error) {
          throw new Error(`Failed to look up stock ${options.code}: ${error.message}`);
        }

        return data;
      });

      return (data ?? []) as HkStockLookupRow[];
    }

    const rows: HkStockLookupRow[] = [];
    let offset = 0;

    while (true) {
      const upperBound =
        options.limit === undefined
          ? offset + STOCK_PAGE_SIZE - 1
          : Math.min(offset + STOCK_PAGE_SIZE, options.limit) - 1;

      if (upperBound < offset) {
        break;
      }

      const data = await this.withRetry(
        `hk_stocks:list:${offset}-${upperBound}`,
        async () => {
          const { data, error } = await this.client
            .from("hk_stocks")
            .select("code,seccode,name")
            .eq("is_active", true)
            .order("code", { ascending: true })
            .range(offset, upperBound);

          if (error) {
            throw new Error(`Failed to list active stocks: ${error.message}`);
          }

          return data;
        },
      );

      const page = (data ?? []) as HkStockLookupRow[];
      rows.push(...page);

      if (page.length < upperBound - offset + 1) {
        break;
      }

      offset += page.length;
      if (options.limit !== undefined && rows.length >= options.limit) {
        break;
      }
    }

    return options.limit === undefined ? rows : rows.slice(0, options.limit);
  }

  async upsertFinancialPeriods(rows: HkFinancialPeriodRow[]) {
    for (const chunk of chunkArray(rows, UPSERT_BATCH_SIZE)) {
      await this.withRetry(
        `hk_financial_periods:upsert:${chunk[0]?.stock_code ?? "empty"}:${chunk[0]?.statement_kind ?? "unknown"}:${chunk.length}`,
        async () => {
          const { error } = await this.client.from("hk_financial_periods").upsert(chunk, {
            onConflict: "stock_code,statement_kind,report_date",
          });

          if (error) {
            throw new Error(`Failed to upsert hk_financial_periods: ${error.message}`);
          }
        },
      );
    }
  }

  async listStatementSnapshotCandidates(options: { code?: string; limit?: number }) {
    const rows: Array<{
      stock_code: string;
      statement_kind: string;
      report_date: string;
      priority: number;
      reason: string;
    }> = [];
    let lastCandidate: (typeof rows)[number] | null = null;

    while (true) {
      const remaining =
        options.limit === undefined
          ? SNAPSHOT_CANDIDATE_PAGE_SIZE
          : options.limit - rows.length;
      const pageSize = Math.min(SNAPSHOT_CANDIDATE_PAGE_SIZE, remaining);
      const pageEnd = rows.length + pageSize - 1;

      if (pageSize <= 0) {
        break;
      }

      const data = await this.withRetry(
        `snapshot-candidates:${options.code ?? "all"}:${rows.length}-${pageEnd}`,
        async () => {
          const { data, error } = await this.client.rpc(
            "list_hk_financial_statement_snapshot_candidates",
            {
              p_after_report_date: lastCandidate?.report_date ?? null,
              p_after_statement_kind: lastCandidate?.statement_kind ?? null,
              p_after_stock_code: lastCandidate?.stock_code ?? null,
              p_stock_code: options.code ?? null,
              p_limit: pageSize,
            },
          );

          if (error) {
            throw new Error(`Failed to list statement snapshot candidates: ${error.message}`);
          }

          return data;
        },
      );

      const page = (data ?? []) as typeof rows;
      rows.push(...page);
      lastCandidate = page.at(-1) ?? lastCandidate;

      if (page.length < pageSize) {
        break;
      }

      if (options.limit !== undefined && rows.length >= options.limit) {
        break;
      }
    }

    return rows.map((row) => ({
      stock_code: row.stock_code,
      statement_kind: row.statement_kind as StatementSnapshotCandidateRow["statement_kind"],
      report_date: row.report_date,
      priority: row.priority,
      reason: row.reason,
    }));
  }

  async replaceFinancialStatementSnapshot(options: {
    stockCode: string;
    statementKind: string;
    reportDate: string;
    items: HkFinancialStatementSnapshotItem[];
  }) {
    const data = await this.withRetry(
      `hk_financial_statement_snapshots:${options.stockCode}:${options.statementKind}:${options.reportDate}`,
      async () => {
        const { data, error } = await this.client.rpc(
          "replace_hk_financial_statement_snapshot",
          {
            p_stock_code: options.stockCode,
            p_statement_kind: options.statementKind,
            p_report_date: options.reportDate,
            p_items: options.items,
          },
        );

        if (error) {
          throw new Error(
            `Failed to replace hk_financial_statement_snapshots for ${options.stockCode}:${options.statementKind}:${options.reportDate}: ${error.message}`,
          );
        }

        return data;
      },
    );

    return typeof data === "number" ? data : 0;
  }

  async listFinancialMetricInputs(stockCode: string) {
    const [periods, snapshots] = await Promise.all([
      this.withRetry(`hk_financial_metrics:periods:${stockCode}`, async () => {
        const { data, error } = await this.client
          .from("hk_financial_periods")
          .select("statement_kind,report_date,start_date,fiscal_year,report_type,fetched_at")
          .eq("stock_code", stockCode)
          .order("statement_kind", { ascending: true })
          .order("report_date", { ascending: false });

        if (error) {
          throw new Error(
            `Failed to query hk_financial_periods for metrics: ${error.message}`,
          );
        }

        return data;
      }),
      this.withRetry(`hk_financial_metrics:snapshots:${stockCode}`, async () => {
        const { data, error } = await this.client
          .from("hk_financial_statement_snapshots")
          .select("statement_kind,report_date,items,fetched_at")
          .eq("stock_code", stockCode)
          .order("statement_kind", { ascending: true })
          .order("report_date", { ascending: false });

        if (error) {
          throw new Error(
            `Failed to query hk_financial_statement_snapshots for metrics: ${error.message}`,
          );
        }

        return data;
      }),
    ]);

    return {
      periods: (periods ?? []) as HkFinancialMetricPeriodInputRow[],
      snapshots: (snapshots ?? []) as HkFinancialMetricSnapshotInputRow[],
    };
  }

  async replaceFinancialMetrics(options: {
    stockCode: string;
    rows: HkFinancialMetricRow[];
  }) {
    const data = await this.withRetry(
      `hk_financial_metrics:${options.stockCode}:${options.rows.length}`,
      async () => {
        const { data, error } = await this.client.rpc(
          "replace_hk_financial_metrics",
          {
            p_stock_code: options.stockCode,
            p_rows: options.rows,
          },
        );

        if (error) {
          throw new Error(
            `Failed to replace hk_financial_metrics for ${options.stockCode}: ${error.message}`,
          );
        }

        return data;
      },
    );

    return typeof data === "number" ? data : 0;
  }

  private async withRetry<T>(label: string, operation: () => Promise<T>) {
    const maxAttempts = this.retryCount + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        const normalizedError =
          error instanceof Error ? error : new Error(String(error));

        if (!isRetryableStorageError(normalizedError.message) || attempt >= maxAttempts) {
          throw normalizedError;
        }

        const delayMs = this.getRetryDelay(attempt);
        this.storageRetryCount += 1;
        this.reporter?.retry("supabase", {
          attempt: `${attempt + 1}/${maxAttempts}`,
          delayMs,
          target: label,
          reason: normalizedError.message,
        });
        await sleep(delayMs);
      }
    }

    throw new Error(`Unreachable retry loop for ${label}`);
  }

  private getRetryDelay(attempt: number) {
    const baseDelayMs = 500 * 2 ** (attempt - 1);
    return Math.min(
      30_000,
      baseDelayMs + randomIntInclusive(0, this.jitterMaxMs),
    );
  }
}

function isRetryableStorageError(message: string) {
  return STORAGE_RETRYABLE_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

function createSupabaseFetchWithTimeout(timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const upstreamSignal = init?.signal;
    let timeoutReached = false;

    const timeout = setTimeout(() => {
      timeoutReached = true;
      controller.abort();
    }, timeoutMs);

    const abortFromUpstream = () => {
      controller.abort(upstreamSignal?.reason);
    };

    if (upstreamSignal?.aborted) {
      abortFromUpstream();
    } else {
      upstreamSignal?.addEventListener("abort", abortFromUpstream, { once: true });
    }

    try {
      return await fetch(input, {
        ...init,
        signal: controller.signal,
      });
    } catch (error) {
      if (timeoutReached) {
        throw new Error(`Supabase request timed out after ${timeoutMs}ms`);
      }

      throw error;
    } finally {
      clearTimeout(timeout);
      upstreamSignal?.removeEventListener("abort", abortFromUpstream);
    }
  };
}
