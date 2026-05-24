import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface CrawlerEnv {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  concurrency: number;
  requestTimeoutMs: number;
  supabaseTimeoutMs: number;
  retryCount: number;
  jitterMinMs: number;
  jitterMaxMs: number;
  cooldownMinutes: number;
}

export function getCrawlerEnv(): CrawlerEnv {
  loadLocalEnvFile();

  const supabaseUrl = process.env.SUPABASE_URL?.trim() ?? "";
  const supabaseServiceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";

  if (!supabaseUrl) {
    throw new Error("Missing required environment variable: SUPABASE_URL");
  }

  if (!supabaseServiceRoleKey) {
    throw new Error(
      "Missing required environment variable: SUPABASE_SERVICE_ROLE_KEY",
    );
  }

  const jitterMinMs = readPositiveInteger("CRAWLER_JITTER_MIN_MS", 300);
  const jitterMaxMs = readPositiveInteger("CRAWLER_JITTER_MAX_MS", 800);
  if (jitterMinMs > jitterMaxMs) {
    throw new Error(
      "CRAWLER_JITTER_MIN_MS must be less than or equal to CRAWLER_JITTER_MAX_MS",
    );
  }

  return {
    supabaseUrl,
    supabaseServiceRoleKey,
    concurrency: readPositiveInteger("CRAWLER_CONCURRENCY", 2),
    requestTimeoutMs: readPositiveInteger("CRAWLER_REQUEST_TIMEOUT_MS", 15000),
    supabaseTimeoutMs: readPositiveInteger("CRAWLER_SUPABASE_TIMEOUT_MS", 30000),
    retryCount: readNonNegativeInteger("CRAWLER_RETRY_COUNT", 3),
    jitterMinMs,
    jitterMaxMs,
    cooldownMinutes: readPositiveInteger("CRAWLER_COOLDOWN_MINUTES", 15),
  };
}

function readPositiveInteger(name: string, fallback: number) {
  const value = process.env[name]?.trim();
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }

  return parsed;
}

let localEnvLoaded = false;

function loadLocalEnvFile() {
  if (localEnvLoaded) {
    return;
  }

  localEnvLoaded = true;

  const sourceFile = fileURLToPath(import.meta.url);
  const packageRoot = path.resolve(path.dirname(sourceFile), "..");
  const repoRoot = path.resolve(packageRoot, "..", "..");
  const candidates = [
    path.resolve(packageRoot, ".env"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(repoRoot, ".env"),
  ];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) {
      continue;
    }

    const fileContent = readFileSync(candidate, "utf8");
    for (const [key, value] of Object.entries(parseDotEnv(fileContent))) {
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }

    return;
  }
}

function parseDotEnv(fileContent: string) {
  const parsed: Record<string, string> = {};

  for (const rawLine of fileContent.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const rawValue = line.slice(separatorIndex + 1).trim();
    parsed[key] = stripWrappingQuotes(rawValue);
  }

  return parsed;
}

function stripWrappingQuotes(value: string) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

function readNonNegativeInteger(name: string, fallback: number) {
  const value = process.env[name]?.trim();
  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }

  return parsed;
}
