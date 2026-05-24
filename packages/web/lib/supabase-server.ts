import "server-only";

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { cache } from "react";
import { createClient } from "@supabase/supabase-js";

function getRequiredEnv(name: "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY") {
  const value = process.env[name]?.trim();
  if (value) {
    return value;
  }

  const fallbackValue = getLocalFallbackEnv()[name];
  if (fallbackValue) {
    return fallbackValue;
  }

  throw new Error(`Missing required environment variable: ${name}`);
}

export const getSupabaseServiceRoleClient = cache(() =>
  createClient(
    getRequiredEnv("SUPABASE_URL"),
    getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  ),
);

const getLocalFallbackEnv = cache(() => {
  for (const envPath of getLocalEnvFallbackPaths()) {
    if (!existsSync(envPath)) {
      continue;
    }

    const fileText = readFileSync(envPath, "utf8");
    const parsed = parseDotEnv(fileText);
    if (parsed.SUPABASE_URL && parsed.SUPABASE_SERVICE_ROLE_KEY) {
      return parsed;
    }
  }

  return {};
});

function getLocalEnvFallbackPaths() {
  return [
    path.resolve(/* turbopackIgnore: true */ process.cwd(), "..", "..", ".env"),
  ];
}

function parseDotEnv(fileText: string) {
  const parsed: Partial<
    Record<"SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY", string>
  > = {};

  for (const line of fileText.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine || trimmedLine.startsWith("#")) {
      continue;
    }

    const matched = trimmedLine.match(
      /^(SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY)=(.*)$/,
    );
    if (!matched) {
      continue;
    }

    const [, key, rawValue] = matched as [
      string,
      "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY",
      string,
    ];
    parsed[key] = rawValue.trim().replace(/^['"]|['"]$/g, "");
  }

  return parsed;
}
