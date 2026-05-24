import { getCrawlerEnv } from "./env.js";
import {
  createJobRuntime,
  runDetailsCommand,
  runPeriodsCommand,
  runQuotesCommand,
  runStocksCommand,
  runSyncCommand,
} from "./lib/jobs.js";
import { CrawlerReporter } from "./lib/reporter.js";
import type { CommandOptions, JobName, JobResult } from "./types.js";

type CommandName = "stocks" | "quotes" | "periods" | "details" | "sync";
const topLevelCommand = isCommandName(process.argv[2]) ? process.argv[2] : "sync";
const reporter = new CrawlerReporter();

async function main() {
  const parsed = parseCommand(process.argv.slice(2));
  if (parsed.help) {
    printHelp();
    return;
  }

  if (!parsed.command) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const env = getCrawlerEnv();
  const runtime = createJobRuntime(env, reporter);
  const jobName = toJobName(parsed.command);

  reporter.runStart(jobName, parsed.options, {
    concurrency: env.concurrency,
    requestTimeoutMs: env.requestTimeoutMs,
    supabaseTimeoutMs: env.supabaseTimeoutMs,
    retryCount: env.retryCount,
  });

  const result = await executeCommand(parsed.command, parsed.options, runtime);
  reporter.runEnd(result);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.failed ? 1 : 0;
}

async function executeCommand(
  command: CommandName,
  options: CommandOptions,
  runtime: ReturnType<typeof createJobRuntime>,
) {
  switch (command) {
    case "stocks":
      return runStocksCommand(runtime, options);
    case "quotes":
      return runQuotesCommand(runtime, options);
    case "periods":
      return runPeriodsCommand(runtime, options);
    case "details":
      return runDetailsCommand(runtime, options);
    case "sync":
      return runSyncCommand(runtime, options);
    default:
      throw new Error(`Unsupported command: ${command satisfies never}`);
  }
}

function parseCommand(argumentsList: string[]) {
  const [firstArgument, ...rest] = argumentsList;
  const help = firstArgument === "--help" || firstArgument === "-h";
  const command = isCommandName(firstArgument) ? firstArgument : undefined;
  const args = command ? rest : [];

  const options: CommandOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];

    if (token === "--") {
      continue;
    }

    if (token === "--help" || token === "-h") {
      return { command, options, help: true };
    }

    if (token === "--code") {
      options.code = args[index + 1]?.trim();
      index += 1;
      continue;
    }

    if (token.startsWith("--code=")) {
      options.code = token.slice("--code=".length).trim();
      continue;
    }

    if (token === "--limit") {
      options.limit = parseLimit(args[index + 1]);
      index += 1;
      continue;
    }

    if (token.startsWith("--limit=")) {
      options.limit = parseLimit(token.slice("--limit=".length));
      continue;
    }

    throw new Error(`Unknown argument: ${token}`);
  }

  return { command, options, help };
}

function isCommandName(value: string | undefined): value is CommandName {
  return (
    value === "stocks" ||
    value === "quotes" ||
    value === "periods" ||
    value === "details" ||
    value === "sync"
  );
}

function parseLimit(value: string | undefined) {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("--limit must be a positive integer");
  }

  return parsed;
}

function toJobName(command: CommandName): JobName {
  return `hk:${command}`;
}

function printHelp() {
  process.stdout.write(
    [
      "Usage: tsx src/cli.ts <stocks|quotes|periods|details|sync> [options]",
      "",
      "Options:",
      "  --code <00000>   Restrict the crawl to one Hong Kong stock code",
      "  --limit <number> Limit stock count for quotes/periods or candidate count for details",
      "  --help           Show this help message",
      "",
      "Required environment variables:",
      "  SUPABASE_URL",
      "  SUPABASE_SERVICE_ROLE_KEY",
      "",
      "Optional environment variables:",
      "  CRAWLER_CONCURRENCY=2",
      "  CRAWLER_REQUEST_TIMEOUT_MS=15000",
      "  CRAWLER_SUPABASE_TIMEOUT_MS=30000",
      "  CRAWLER_RETRY_COUNT=3",
      "  CRAWLER_JITTER_MIN_MS=300",
      "  CRAWLER_JITTER_MAX_MS=800",
      "  CRAWLER_COOLDOWN_MINUTES=15",
      "",
    ].join("\n"),
  );
}

void main().catch((error) => {
  const errorMessage = error instanceof Error ? error.message : String(error);
  reporter.fatal(toJobName(topLevelCommand), errorMessage);

  const result: JobResult = {
    jobName: `hk:${topLevelCommand}` as JobResult["jobName"],
    stats: {
      success_count: 0,
      failure_count: 1,
      skip_count: 0,
      retried_request_count: 0,
      cooldown_trigger_count: 0,
      recent_failures: [
        {
          scope: "cli",
          key: "fatal",
          message: errorMessage,
        },
      ],
    },
    failed: true,
    fatal: true,
    errorMessage,
  };

  process.stderr.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = 1;
});
