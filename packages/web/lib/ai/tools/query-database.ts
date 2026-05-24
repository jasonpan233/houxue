import "server-only";

import type {
  FunctionTool,
  ResponseFunctionToolCall,
} from "openai/resources/responses/responses";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-server";

const DEFAULT_QUERY_LIMIT = 100;
const MAX_QUERY_LIMIT = 1000;
const RPC_PAGE_LIMIT = 200;

interface QueryDatabaseArgs {
  sql: string;
  purpose?: string;
  limit?: number;
  offset?: number;
}

interface QueryDatabaseRpcResult {
  rows: unknown[];
  rowCount: number;
  truncated: boolean;
  limit: number;
  offset: number;
  nextOffset: number | null;
  pageSize: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseQueryDatabaseArgs(input: string): QueryDatabaseArgs {
  let parsedValue: unknown;

  try {
    parsedValue = JSON.parse(input);
  } catch {
    throw new Error("query_database 参数必须是 JSON 对象。");
  }

  if (!isRecord(parsedValue) || typeof parsedValue.sql !== "string") {
    throw new Error("query_database 需要 sql 字符串参数。");
  }

  const limit = parsedValue.limit;
  if (
    limit !== undefined &&
    limit !== null &&
    (typeof limit !== "number" ||
      !Number.isFinite(limit) ||
      !Number.isInteger(limit))
  ) {
    throw new Error("query_database.limit 必须是整数。");
  }

  const offset = parsedValue.offset;
  if (
    offset !== undefined &&
    offset !== null &&
    (typeof offset !== "number" ||
      !Number.isFinite(offset) ||
      !Number.isInteger(offset) ||
      offset < 0)
  ) {
    throw new Error("query_database.offset 必须是非负整数。");
  }

  return {
    sql: parsedValue.sql,
    purpose:
      typeof parsedValue.purpose === "string"
        ? parsedValue.purpose.slice(0, 200)
        : undefined,
    limit: typeof limit === "number" ? limit : undefined,
    offset: typeof offset === "number" ? offset : undefined,
  };
}

function normalizeQueryLimit(limit: number | undefined) {
  if (limit === undefined) {
    return DEFAULT_QUERY_LIMIT;
  }

  return Math.min(Math.max(limit, 1), MAX_QUERY_LIMIT);
}

function normalizeQueryOffset(offset: number | undefined) {
  return offset ?? 0;
}

function hasOrderBy(sql: string) {
  return /\border\s+by\b/i.test(sql);
}

function toFiniteNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function toNullableFiniteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeRpcResult(value: unknown): QueryDatabaseRpcResult {
  if (!isRecord(value)) {
    return {
      rows: [],
      rowCount: 0,
      truncated: false,
      limit: 0,
      offset: 0,
      nextOffset: null,
      pageSize: RPC_PAGE_LIMIT,
    };
  }

  const rows = Array.isArray(value.rows) ? value.rows : [];

  return {
    rows,
    rowCount: toFiniteNumber(value.rowCount, rows.length),
    truncated: value.truncated === true,
    limit: toFiniteNumber(value.limit, rows.length),
    offset: toFiniteNumber(value.offset, 0),
    nextOffset: toNullableFiniteNumber(value.nextOffset),
    pageSize: toFiniteNumber(value.pageSize, RPC_PAGE_LIMIT),
  };
}

async function fetchQueryDatabasePage({
  sql,
  limit,
  offset,
}: {
  sql: string;
  limit: number;
  offset: number;
}) {
  const { data, error } = await getSupabaseServiceRoleClient().rpc(
    "run_ai_readonly_sql_query",
    {
      p_sql: sql,
      p_limit: limit,
      p_offset: offset,
    },
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalizeRpcResult(data);
}

async function queryDatabase({ sql, limit, offset }: QueryDatabaseArgs) {
  const totalLimit = normalizeQueryLimit(limit);
  const startOffset = normalizeQueryOffset(offset);
  const sqlHasOrderBy = hasOrderBy(sql);

  if (startOffset > 0 && !sqlHasOrderBy) {
    return {
      ok: false,
      error:
        "query_database.offset 需要 SQL 包含稳定 ORDER BY，否则分页结果可能重复或遗漏。",
    };
  }

  const fetchLimit = sqlHasOrderBy
    ? totalLimit
    : Math.min(totalLimit, RPC_PAGE_LIMIT);
  const rows: unknown[] = [];
  let currentOffset = startOffset;
  let pagesFetched = 0;
  let truncated = false;
  let nextOffset: number | null = null;
  let pageSize = RPC_PAGE_LIMIT;

  try {
    while (rows.length < fetchLimit) {
      const remainingLimit = fetchLimit - rows.length;
      const pageLimit = Math.min(remainingLimit, RPC_PAGE_LIMIT);
      const page = await fetchQueryDatabasePage({
        sql,
        limit: pageLimit,
        offset: currentOffset,
      });

      pagesFetched += 1;
      pageSize = page.pageSize;
      rows.push(...page.rows);
      truncated = page.truncated;
      nextOffset = page.truncated ? page.nextOffset : null;

      if (
        !page.truncated ||
        page.rows.length === 0 ||
        page.nextOffset === null
      ) {
        break;
      }

      currentOffset = page.nextOffset;
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "数据库查询失败。",
    };
  }

  const requiresStableOrderForNextPage = !sqlHasOrderBy && truncated;

  return {
    ok: true,
    result: {
      rows,
      rowCount: rows.length,
      truncated,
      limit: totalLimit,
      offset: startOffset,
      nextOffset: requiresStableOrderForNextPage ? null : nextOffset,
      pageSize,
      pagesFetched,
      ...(requiresStableOrderForNextPage
        ? {
            warning:
              "结果超过本次返回上限；如需继续分页，请在 SQL 中加入稳定 ORDER BY 后用 nextOffset/offset 继续查询。",
          }
        : {}),
    },
  };
}

function createQueryDatabaseTool(): FunctionTool {
  const tool = {
    type: "function",
    name: "query_database",
    description:
      "执行一条只读 PostgreSQL 查询，返回港股数据库中的结构化结果。只能用于估值、财报和股票列表查询。可查表和字段见 system schema，不要查询白名单外表。",
    parameters: {
      type: "object",
      properties: {
        sql: {
          type: "string",
          description:
            "单条 SELECT 或 WITH ... SELECT SQL。PB 使用 hk_stocks.price_to_book；常规股票列表默认过滤 hk_stocks.is_active = true；多表查询使用显式 JOIN。",
        },
        purpose: {
          type: "string",
          description: "这次查询要回答的问题。",
        },
        limit: {
          type: "integer",
          description:
            "本次工具调用总返回行数上限，默认 100，最大 1000。长列表必须在 SQL 内使用稳定 ORDER BY。",
        },
        offset: {
          type: "integer",
          description:
            "分页偏移，默认 0。offset 大于 0 时 SQL 必须包含稳定 ORDER BY。",
        },
      },
      required: ["sql"],
      additionalProperties: false,
    },
    strict: false,
  };

  return tool as unknown as FunctionTool;
}

async function executeQueryDatabaseTool(functionCall: ResponseFunctionToolCall) {
  const args = parseQueryDatabaseArgs(functionCall.arguments);
  return queryDatabase(args);
}

export const queryDatabaseFunctionTool = {
  name: "query_database",
  createTool: createQueryDatabaseTool,
  labels: {
    started: "准备查询数据库",
    running: "正在查询数据库",
    completed: "数据库查询完成",
    failed: "数据库查询失败",
  },
  execute: executeQueryDatabaseTool,
};
