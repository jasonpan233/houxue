import "server-only";

import {
  isCanonicalHongKongStockCode,
  shouldSearchHongKongStocks,
} from "./hk-stock-search";
import { getSupabaseServiceRoleClient } from "./supabase-server";
import type { HongKongStockSearchItem } from "./types";

const SEARCH_CANDIDATE_LIMIT = 50;

interface HkStockSearchRow {
  code: string;
  name: string;
  industry: string | null;
}

interface HkStockDetailRow extends HkStockSearchRow {
  market: string | null;
  market_cap: number | string | null;
  float_market_cap: number | string | null;
  dynamic_pe: number | string | null;
  static_pe: number | string | null;
  ttm_pe: number | string | null;
  price_to_book: number | string | null;
  quote_fetched_at: string | null;
}

interface SearchCandidate {
  item: HongKongStockSearchItem;
  priority: number;
  normalizedName: string;
  nameMatchIndex: number;
}

export async function getHongKongStockByCode(code: string) {
  const normalizedCode = code.trim();
  if (!isCanonicalHongKongStockCode(normalizedCode)) {
    return null;
  }

  const { data, error } = await getSupabaseServiceRoleClient()
    .from("hk_stocks")
    .select(
      "code,name,industry,market,market_cap,float_market_cap,dynamic_pe,static_pe,ttm_pe,price_to_book,quote_fetched_at",
    )
    .eq("code", normalizedCode)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to query hk_stocks by code: ${error.message}`);
  }

  return data ? normalizeStockDetailRow(data) : null;
}

export async function searchHongKongStocks(
  query: string,
  limit = 8,
): Promise<HongKongStockSearchItem[]> {
  const trimmedQuery = query.trim();
  if (!shouldSearchHongKongStocks(trimmedQuery)) {
    return [];
  }

  const isCodeQuery = /^\d+$/.test(trimmedQuery);
  const normalizedQuery = normalizeSearchText(trimmedQuery);
  const stocks = await fetchHongKongStockCandidates({
    query: trimmedQuery,
    isCodeQuery,
  });

  const candidates = stocks.flatMap<SearchCandidate>((item) => {
    const normalizedName = normalizeSearchText(item.name);
    const codePriority = isCodeQuery
      ? getCodeMatchPriority(item.code, trimmedQuery)
      : null;
    const namePriority = getNameMatchPriority(normalizedName, normalizedQuery);
    const priority = Math.min(
      codePriority ?? Number.POSITIVE_INFINITY,
      namePriority ?? Number.POSITIVE_INFINITY,
    );

    if (!Number.isFinite(priority)) {
      return [];
    }

    return [
      {
        item,
        priority,
        normalizedName,
        nameMatchIndex: normalizedName.indexOf(normalizedQuery),
      },
    ];
  });

  candidates.sort((left, right) => {
    if (left.priority !== right.priority) {
      return left.priority - right.priority;
    }

    if (left.priority <= 1) {
      return left.item.code.localeCompare(right.item.code);
    }

    if (left.nameMatchIndex !== right.nameMatchIndex) {
      return left.nameMatchIndex - right.nameMatchIndex;
    }

    if (left.normalizedName.length !== right.normalizedName.length) {
      return left.normalizedName.length - right.normalizedName.length;
    }

    return left.item.code.localeCompare(right.item.code);
  });

  return candidates.slice(0, limit).map(({ item }) => item);
}

async function fetchHongKongStockCandidates(options: {
  query: string;
  isCodeQuery: boolean;
}) {
  const { query, isCodeQuery } = options;
  let request = getSupabaseServiceRoleClient()
    .from("hk_stocks")
    .select("code,name,industry")
    .eq("is_active", true);

  request = isCodeQuery
    ? request.like("code", `${query}%`).order("code", { ascending: true })
    : request
        .ilike("name", buildContainsPattern(query))
        .order("name", { ascending: true });

  const { data, error } = await request.limit(SEARCH_CANDIDATE_LIMIT);
  if (error) {
    throw new Error(`Failed to search hk_stocks: ${error.message}`);
  }

  return (data ?? []).map(normalizeStockRow);
}

function normalizeStockRow(row: HkStockSearchRow): HongKongStockSearchItem {
  return {
    code: row.code,
    name: row.name,
    industry: row.industry,
  };
}

function normalizeStockDetailRow(row: HkStockDetailRow) {
  return {
    ...normalizeStockRow(row),
    market: row.market ?? "HK",
    marketCap: normalizeNumericColumn(row.market_cap),
    floatMarketCap: normalizeNumericColumn(row.float_market_cap),
    dynamicPe: normalizeNumericColumn(row.dynamic_pe),
    staticPe: normalizeNumericColumn(row.static_pe),
    ttmPe: normalizeNumericColumn(row.ttm_pe),
    priceToBook: normalizeNumericColumn(row.price_to_book),
    quoteFetchedAt: row.quote_fetched_at,
  };
}

function normalizeNumericColumn(value: number | string | null) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string" && value.trim()) {
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) ? parsedValue : null;
  }

  return null;
}

function buildContainsPattern(value: string) {
  const escapedValue = value.replace(/[%_]/g, "\\$&");
  return `%${escapedValue}%`;
}

function getCodeMatchPriority(code: string, query: string) {
  if (code === query) {
    return 0;
  }

  if (code.startsWith(query)) {
    return 1;
  }

  return null;
}

function getNameMatchPriority(normalizedName: string, normalizedQuery: string) {
  if (normalizedName === normalizedQuery) {
    return 2;
  }

  if (normalizedName.startsWith(normalizedQuery)) {
    return 3;
  }

  if (normalizedName.includes(normalizedQuery)) {
    return 4;
  }

  return null;
}

function normalizeSearchText(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, "");
}
