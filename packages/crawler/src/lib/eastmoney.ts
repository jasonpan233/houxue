import type { CrawlerEnv } from "../env.js";
import type {
  EastmoneyFinancialDetailRecord,
  EastmoneyFinancialSummaryRecord,
  EastmoneyHongKongQuotePayload,
  EastmoneyHongKongStockListPayload,
  HongKongStockListItem,
  JobName,
  StatementKind,
  StockListPageResult,
} from "../types.js";
import {
  normalizeEastmoneyDateTime,
  normalizeHongKongStockListRecord,
} from "./normalize.js";
import type { CrawlerReporter } from "./reporter.js";
import { CrawlerCooldownError, RequestThrottle } from "./throttle.js";
import { randomIntInclusive, sleep } from "./utils.js";

const EASTMONEY_HK_LIST_URLS = [
  "https://55.push2delay.eastmoney.com/api/qt/clist/get",
  "https://55.push2.eastmoney.com/api/qt/clist/get",
] as const;
const EASTMONEY_HK_LIST_PAGE_SIZE = 100;
const EASTMONEY_HK_LIST_FIELDS = "f12,f14,f100";
const EASTMONEY_HK_LIST_FS = "m:116+t:3,m:116+t:4";
const EASTMONEY_HK_LIST_TOKEN = "bd1d9ddb04089700cf9c27f6f7426281";
const EASTMONEY_HK_QUOTE_URLS = [
  "https://55.push2delay.eastmoney.com/api/qt/stock/get",
  "https://55.push2.eastmoney.com/api/qt/stock/get",
  "https://push2.eastmoney.com/api/qt/stock/get",
  "http://push2.eastmoney.com/api/qt/stock/get",
] as const;
const EASTMONEY_HK_QUOTE_MARKET_PREFIX = "116";
const EASTMONEY_HK_QUOTE_FIELDS = "f57,f58,f116,f117,f162,f163,f164,f167";

const EASTMONEY_HK_DATACENTER_BASE_URL =
  "https://datacenter.eastmoney.com/securities/api/data/v1/get";

const DATACENTER_SUMMARY_REPORT_NAMES: Record<StatementKind, string> = {
  balanceSheet: "RPT_CUSTOM_HKF10_APPFN_BALANCE_SUMMARY",
  incomeStatement: "RPT_CUSTOM_HKF10_APPFN_INCOME_SUMMARY",
  cashFlowStatement: "RPT_CUSTOM_HKSK_APPFN_CASHFLOW_SUMMARY",
};

const DATACENTER_SUMMARY_COLUMNS: Record<StatementKind, string> = {
  balanceSheet:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE,FISCAL_YEAR,CURRENCY,ACCOUNT_STANDARD,REPORT_TYPE",
  incomeStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,START_DATE,REPORT_DATE,FISCAL_YEAR,CURRENCY,ACCOUNT_STANDARD,REPORT_TYPE",
  cashFlowStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,START_DATE,REPORT_DATE,FISCAL_YEAR,CURRENCY,ACCOUNT_STANDARD,REPORT_TYPE",
};

const DATACENTER_DETAIL_REPORT_NAMES: Record<StatementKind, string> = {
  balanceSheet: "RPT_HKF10_FN_BALANCE_PC",
  incomeStatement: "RPT_HKF10_FN_INCOME_PC",
  cashFlowStatement: "RPT_HKF10_FN_CASHFLOW_PC",
};

const DATACENTER_DETAIL_COLUMNS: Record<StatementKind, string> = {
  balanceSheet:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,ORG_CODE,REPORT_DATE,DATE_TYPE_CODE,FISCAL_YEAR,STD_ITEM_CODE,STD_ITEM_NAME,AMOUNT,STD_REPORT_DATE",
  incomeStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,ORG_CODE,REPORT_DATE,DATE_TYPE_CODE,FISCAL_YEAR,START_DATE,STD_ITEM_CODE,STD_ITEM_NAME,AMOUNT",
  cashFlowStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,ORG_CODE,REPORT_DATE,DATE_TYPE_CODE,FISCAL_YEAR,START_DATE,STD_ITEM_CODE,STD_ITEM_NAME,AMOUNT",
};

interface EastmoneySummaryEnvelope {
  REPORT_LIST?: EastmoneyFinancialSummaryRecord[];
}

interface EastmoneyDatacenterPayload<T> {
  success?: boolean;
  message?: string;
  code?: number | string;
  result?:
    | {
        data?: T[];
      }
    | null;
}

interface FetchLogContext {
  scope: JobName;
  target: string;
}

interface StockUniversePageProgress {
  pageNumber: number;
  totalPages: number;
  collectedCount: number;
  pageItemCount: number;
}

class EastmoneyRequestError extends Error {
  readonly retryable: boolean;
  readonly throttleSignal: boolean;

  constructor(
    message: string,
    options: {
      retryable: boolean;
      throttleSignal?: boolean;
    },
  ) {
    super(message);
    this.name = "EastmoneyRequestError";
    this.retryable = options.retryable;
    this.throttleSignal = options.throttleSignal ?? false;
  }
}

export class EastmoneyClient {
  private readonly throttle: RequestThrottle;
  private readonly requestTimeoutMs: number;
  private readonly retryCount: number;
  private readonly jitterMaxMs: number;
  private readonly reporter: CrawlerReporter;

  constructor(env: CrawlerEnv, reporter: CrawlerReporter) {
    this.throttle = new RequestThrottle({
      concurrency: env.concurrency,
      jitterMinMs: env.jitterMinMs,
      jitterMaxMs: env.jitterMaxMs,
      cooldownMinutes: env.cooldownMinutes,
    });
    this.requestTimeoutMs = env.requestTimeoutMs;
    this.retryCount = env.retryCount;
    this.jitterMaxMs = env.jitterMaxMs;
    this.reporter = reporter;
  }

  getMetrics() {
    return this.throttle.getMetrics();
  }

  isCoolingDown() {
    return this.throttle.isCoolingDown();
  }

  async fetchHongKongQuote(options: {
    code: string;
    logScope: JobName;
    target: string;
  }) {
    const errors: string[] = [];

    for (const baseUrl of EASTMONEY_HK_QUOTE_URLS) {
      const url = new URL(baseUrl);
      url.searchParams.set("fltt", "2");
      url.searchParams.set("invt", "2");
      url.searchParams.set(
        "secid",
        `${EASTMONEY_HK_QUOTE_MARKET_PREFIX}.${options.code}`,
      );
      url.searchParams.set("fields", EASTMONEY_HK_QUOTE_FIELDS);

      try {
        const payload = await this.fetchJson<EastmoneyHongKongQuotePayload>({
          label: `quote:${options.code}:${url.host}`,
          logContext: {
            scope: options.logScope,
            target: options.target,
          },
          url,
          headers: {
            accept: "application/json,text/plain,*/*",
            "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
            referer: "https://quote.eastmoney.com/",
            "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
          },
        });

        return payload.data ?? null;
      } catch (error) {
        if (error instanceof CrawlerCooldownError) {
          throw error;
        }

        errors.push(
          `${url.host}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    throw new Error(
      `Eastmoney quote ${options.code} failed across all endpoints: ${errors.join("; ")}`,
    );
  }

  async fetchHongKongStockUniverse(options: {
    codeFilter?: string;
    logScope: JobName;
    onPage?: (progress: StockUniversePageProgress) => void;
  }) {
    const firstPage = await this.fetchHongKongStockListPage(1, {
      scope: options.logScope,
      target: "page:1",
    });
    const stocks = new Map<string, HongKongStockListItem>();
    firstPage.items.forEach((item) => {
      stocks.set(item.code, item);
    });

    const totalPages = Math.max(
      1,
      Math.ceil(firstPage.total / EASTMONEY_HK_LIST_PAGE_SIZE),
    );

    options.onPage?.({
      pageNumber: 1,
      totalPages,
      collectedCount: stocks.size,
      pageItemCount: firstPage.items.length,
    });

    if (options.codeFilter && stocks.has(options.codeFilter)) {
      return [stocks.get(options.codeFilter)!];
    }

    for (let pageNumber = 2; pageNumber <= totalPages; pageNumber += 1) {
      const page = await this.fetchHongKongStockListPage(pageNumber, {
        scope: options.logScope,
        target: `page:${pageNumber}`,
      });
      page.items.forEach((item) => {
        if (!stocks.has(item.code)) {
          stocks.set(item.code, item);
        }
      });

      options.onPage?.({
        pageNumber,
        totalPages,
        collectedCount: stocks.size,
        pageItemCount: page.items.length,
      });

      if (options.codeFilter && stocks.has(options.codeFilter)) {
        break;
      }
    }

    if (options.codeFilter) {
      const matched = stocks.get(options.codeFilter);
      return matched ? [matched] : [];
    }

    return Array.from(stocks.values());
  }

  async fetchHongKongFinancialSummary(options: {
    seccode: string;
    statementKind: StatementKind;
    logScope: JobName;
    target: string;
  }) {
    const payload = await this.fetchDatacenter<EastmoneySummaryEnvelope>({
      label: `summary:${options.seccode}:${options.statementKind}`,
      logContext: {
        scope: options.logScope,
        target: options.target,
      },
      searchParams: {
        reportName: DATACENTER_SUMMARY_REPORT_NAMES[options.statementKind],
        columns: DATACENTER_SUMMARY_COLUMNS[options.statementKind],
        quoteColumns: "",
        filter: `(SECUCODE="${options.seccode}")`,
        source: "F10",
        client: "PC",
      },
    });

    if (payload.length === 0) {
      return [];
    }

    const reportList = payload[0]?.REPORT_LIST;
    if (!Array.isArray(reportList)) {
      throw new Error(
        `Unexpected summary payload for ${options.seccode}:${options.statementKind}`,
      );
    }

    return reportList;
  }

  async fetchHongKongFinancialDetail(options: {
    seccode: string;
    reportDate: string;
    statementKind: StatementKind;
    logScope: JobName;
    target: string;
  }) {
    const payload = await this.fetchDatacenter<EastmoneyFinancialDetailRecord>({
      label: `detail:${options.seccode}:${options.statementKind}:${options.reportDate}`,
      logContext: {
        scope: options.logScope,
        target: options.target,
      },
      searchParams: {
        reportName: DATACENTER_DETAIL_REPORT_NAMES[options.statementKind],
        columns: DATACENTER_DETAIL_COLUMNS[options.statementKind],
        quoteColumns: "",
        filter: `(SECUCODE="${options.seccode}")(REPORT_DATE in ('${options.reportDate}'))`,
        pageNumber: "1",
        pageSize: "5000",
        sortTypes: "-1,1",
        sortColumns: "REPORT_DATE,STD_ITEM_CODE",
        source: "F10",
        client: "PC",
      },
    });

    return payload.filter(
      (record) =>
        normalizeEastmoneyDateTime(record.REPORT_DATE) === options.reportDate,
    );
  }

  private async fetchHongKongStockListPage(
    pageNumber: number,
    logContext: FetchLogContext,
  ): Promise<StockListPageResult> {
    const errors: string[] = [];

    for (const baseUrl of EASTMONEY_HK_LIST_URLS) {
      const url = new URL(baseUrl);
      url.searchParams.set("pn", String(pageNumber));
      url.searchParams.set("pz", String(EASTMONEY_HK_LIST_PAGE_SIZE));
      url.searchParams.set("po", "1");
      url.searchParams.set("np", "1");
      url.searchParams.set("ut", EASTMONEY_HK_LIST_TOKEN);
      url.searchParams.set("fltt", "2");
      url.searchParams.set("invt", "2");
      url.searchParams.set("fid", "f3");
      url.searchParams.set("fs", EASTMONEY_HK_LIST_FS);
      url.searchParams.set("fields", EASTMONEY_HK_LIST_FIELDS);

      try {
        const payload =
          await this.fetchJson<EastmoneyHongKongStockListPayload>({
            label: `stock-list:page:${pageNumber}:${url.host}`,
            logContext,
            url,
            headers: {
              accept: "application/json,text/plain,*/*",
              "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
              referer: "https://quote.eastmoney.com/hk/hklist.html",
              "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
            },
          });

        const total = payload.data?.total;
        const diff = payload.data?.diff;
        if (typeof total !== "number" || !Array.isArray(diff)) {
          throw new Error(`Unexpected stock list payload for page ${pageNumber}`);
        }

        return {
          total,
          items: diff
            .map(normalizeHongKongStockListRecord)
            .filter((item): item is HongKongStockListItem => item !== null),
        };
      } catch (error) {
        if (error instanceof CrawlerCooldownError) {
          throw error;
        }

        errors.push(`${url.host}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    throw new Error(
      `Eastmoney stock list page ${pageNumber} failed across all endpoints: ${errors.join("; ")}`,
    );
  }

  private async fetchDatacenter<T>(options: {
    label: string;
    logContext: FetchLogContext;
    searchParams: Record<string, string>;
  }) {
    const url = new URL(EASTMONEY_HK_DATACENTER_BASE_URL);
    Object.entries(options.searchParams).forEach(([key, value]) => {
      url.searchParams.set(key, value);
    });

    const payload = await this.fetchJson<EastmoneyDatacenterPayload<T>>({
      label: options.label,
      logContext: options.logContext,
      url,
      headers: {
        accept: "application/json,text/plain,*/*",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
        referer: "https://emweb.securities.eastmoney.com/",
        origin: "https://emweb.securities.eastmoney.com",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      },
    });

    if (payload.result == null) {
      return [];
    }

    const records = payload.result.data;
    if (!Array.isArray(records)) {
      throw new Error(`Unexpected datacenter payload for ${options.label}`);
    }

    return records;
  }

  private async fetchJson<T>(options: {
    label: string;
    logContext: FetchLogContext;
    url: URL;
    headers: Record<string, string>;
  }) {
    const maxAttempts = this.retryCount + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (this.throttle.isCoolingDown()) {
        throw this.throttle.createCooldownError();
      }

      try {
        const payload = await this.throttle.withPermit(async () => {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);

          try {
            const response = await fetch(options.url, {
              headers: options.headers,
              signal: controller.signal,
            });
            const rawText = await response.text();

            if (!response.ok) {
              throw new EastmoneyRequestError(
                `${options.label} returned HTTP ${response.status}`,
                {
                  retryable:
                    response.status === 403 ||
                    response.status === 429 ||
                    response.status >= 500,
                  throttleSignal:
                    response.status === 403 || response.status === 429,
                },
              );
            }

            if (looksLikeAntiBotResponse(response.headers.get("content-type"), rawText)) {
              throw new EastmoneyRequestError(
                `${options.label} returned a possible anti-bot page`,
                {
                  retryable: true,
                  throttleSignal: true,
                },
              );
            }

            try {
              return JSON.parse(rawText) as T;
            } catch (error) {
              throw new EastmoneyRequestError(
                `${options.label} returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
                {
                  retryable: false,
                },
              );
            }
          } catch (error) {
            if (error instanceof EastmoneyRequestError) {
              throw error;
            }

            if (error instanceof DOMException && error.name === "AbortError") {
              throw new EastmoneyRequestError(
                `${options.label} timed out after ${this.requestTimeoutMs}ms`,
                {
                  retryable: true,
                },
              );
            }

            const message = error instanceof Error ? error.message : String(error);
            const throttleSignal = looksLikeConnectionReset(message);
            throw new EastmoneyRequestError(
              `${options.label} request failed: ${message}`,
              {
                retryable: true,
                throttleSignal,
              },
            );
          } finally {
            clearTimeout(timeout);
          }
        });

        this.throttle.recordSuccess();
        return payload;
      } catch (error) {
        if (error instanceof CrawlerCooldownError) {
          throw error;
        }

        const normalizedError =
          error instanceof EastmoneyRequestError
            ? error
            : new EastmoneyRequestError(
                `${options.label} failed: ${error instanceof Error ? error.message : String(error)}`,
                {
                  retryable: false,
                },
              );

        const cooldownTriggered = this.throttle.recordFailure(
          normalizedError.throttleSignal,
        );
        if (cooldownTriggered) {
          const cooldownError = this.throttle.createCooldownError(
            normalizedError.message,
          );
          this.reporter.cooldown(options.logContext.scope, {
            target: options.logContext.target,
            remaining: this.throttle.getCooldownRemainingSeconds(),
            reason: normalizedError.message,
          });
          throw cooldownError;
        }

        if (!normalizedError.retryable || attempt >= maxAttempts) {
          throw normalizedError;
        }

        const delayMs = this.getRetryDelay(attempt);
        this.reporter.retry(options.logContext.scope, {
          attempt: `${attempt + 1}/${maxAttempts}`,
          delayMs,
          target: options.logContext.target,
          reason: normalizedError.message,
        });
        this.throttle.recordRetry();
        await sleep(delayMs);
      }
    }

    throw new Error(`Unreachable retry loop for ${options.label}`);
  }

  private getRetryDelay(attempt: number) {
    const baseDelayMs = 500 * 2 ** (attempt - 1);
    return Math.min(
      30_000,
      baseDelayMs + randomIntInclusive(0, this.jitterMaxMs),
    );
  }
}

function looksLikeAntiBotResponse(
  contentType: string | null,
  rawText: string,
) {
  const normalizedText = rawText.trim().toLowerCase();
  if (normalizedText.startsWith("<!doctype html") || normalizedText.startsWith("<html")) {
    return true;
  }

  if (contentType && !contentType.toLowerCase().includes("json")) {
    return normalizedText.includes("access denied") || normalizedText.includes("<html");
  }

  return false;
}

function looksLikeConnectionReset(message: string) {
  const normalizedMessage = message.toLowerCase();
  return (
    normalizedMessage.includes("econnreset") ||
    normalizedMessage.includes("econnrefused") ||
    normalizedMessage.includes("socket hang up")
  );
}
