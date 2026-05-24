import type { CommandOptions, JobName, JobResult, ProgressSnapshot } from "../types.js";

type ReporterLogLevel = "INFO" | "WARN" | "ERROR";
type ReporterFieldValue = string | number | boolean | null | undefined;

export type ReporterFields = Record<string, ReporterFieldValue>;

export class CrawlerReporter {
  constructor(
    private readonly output: Pick<NodeJS.WritableStream, "write"> = process.stderr,
  ) {}

  runStart(
    jobName: JobName,
    options: CommandOptions,
    config: {
      concurrency: number;
      requestTimeoutMs: number;
      supabaseTimeoutMs: number;
      retryCount: number;
    },
  ) {
    this.info(jobName, "run=start", {
      code: options.code ?? "all",
      limit: options.limit ?? "all",
      concurrency: config.concurrency,
      timeoutMs: config.requestTimeoutMs,
      supabaseTimeoutMs: config.supabaseTimeoutMs,
      retryCount: config.retryCount,
    });
  }

  runEnd(result: JobResult) {
    this.log(
      result.failed || result.stats.failure_count > 0 ? "WARN" : "INFO",
      result.jobName,
      "run=end",
      {
        success: result.stats.success_count,
        failure: result.stats.failure_count,
        skip: result.stats.skip_count,
        retries: result.stats.retried_request_count,
        cooldowns: result.stats.cooldown_trigger_count,
        fatal: result.fatal || undefined,
        error: result.errorMessage ?? undefined,
      },
    );
  }

  stageStart(scope: string, stage: string, fields: ReporterFields = {}) {
    this.info(scope, "stage=start", {
      stage,
      ...fields,
    });
  }

  stageEnd(
    scope: string,
    stage: string,
    fields: ReporterFields = {},
    failed = false,
  ) {
    this.log(failed ? "WARN" : "INFO", scope, "stage=end", {
      stage,
      ...fields,
    });
  }

  progress(scope: string, snapshot: ProgressSnapshot, fields: ReporterFields = {}) {
    this.info(scope, "progress", {
      stage: snapshot.stage,
      completed: snapshot.completed,
      total: snapshot.total,
      remaining: snapshot.remaining,
      success: snapshot.successCount,
      failure: snapshot.failureCount,
      skip: snapshot.skipCount,
      current: snapshot.currentKey ?? undefined,
      ...fields,
    });
  }

  retry(scope: string, fields: ReporterFields) {
    this.warn(scope, "retry", fields);
  }

  cooldown(scope: string, fields: ReporterFields) {
    this.warn(scope, "cooldown", fields);
  }

  failure(scope: string, fields: ReporterFields) {
    this.error(scope, "failure", fields);
  }

  skip(scope: string, fields: ReporterFields) {
    this.warn(scope, "skip", fields);
  }

  fatal(scope: string, reason: string, fields: ReporterFields = {}) {
    this.error(scope, "fatal", {
      reason,
      ...fields,
    });
  }

  info(scope: string, event: string, fields: ReporterFields = {}) {
    this.log("INFO", scope, event, fields);
  }

  warn(scope: string, event: string, fields: ReporterFields = {}) {
    this.log("WARN", scope, event, fields);
  }

  error(scope: string, event: string, fields: ReporterFields = {}) {
    this.log("ERROR", scope, event, fields);
  }

  private log(
    level: ReporterLogLevel,
    scope: string,
    event: string,
    fields: ReporterFields = {},
  ) {
    const serializedFields = Object.entries(fields)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `${key}=${formatFieldValue(value)}`)
      .join(" ");

    const parts = [formatTimestamp(new Date()), level, scope, event];
    if (serializedFields) {
      parts.push(serializedFields);
    }

    this.output.write(`${parts.join(" ")}\n`);
  }
}

function formatTimestamp(date: Date) {
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hour = pad(date.getHours());
  const minute = pad(date.getMinutes());
  const second = pad(date.getSeconds());
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatFieldValue(value: ReporterFieldValue) {
  if (value === null) {
    return "null";
  }

  if (typeof value === "string") {
    if (value.length === 0) {
      return '""';
    }

    if (/^[A-Za-z0-9:._/@-]+$/u.test(value)) {
      return value;
    }

    return JSON.stringify(value);
  }

  return String(value);
}
