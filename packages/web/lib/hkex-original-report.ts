import "server-only";

import type { FinancialPeriodKind } from "@/lib/types";

interface OriginalReportSearchOptions {
  code: string;
  reportDate: string;
  periodKind: FinancialPeriodKind;
  fiscalYear: number | null;
}

interface OriginalReportSearchResult {
  fileUrl: string | null;
  fallbackUrl: string;
}

interface HkexStockSearchResponse {
  stockInfo?: HkexStockSearchItem[];
}

interface HkexStockSearchItem {
  stockId?: number | string;
  code?: string;
  name?: string;
}

interface HkexTitleSearchResponse {
  result?: string | HkexTitleSearchItem[];
}

interface HkexTitleSearchItem {
  FILE_INFO?: string;
  NEWS_ID?: string;
  SHORT_TEXT?: string;
  STOCK_CODE?: string;
  TITLE?: string;
  FILE_TYPE?: string;
  DATE_TIME?: string;
  LONG_TEXT?: string;
  FILE_LINK?: string;
}

interface HkexTitleCategory {
  t1code: string;
  t2Gcode: string;
  t2code: string;
  priority: number;
}

interface HkexSearchLanguage {
  apiCode: string;
  pageCode: string;
  priority: number;
}

interface SearchRange {
  fromDate: Date;
  toDate: Date;
  fromDateQuery: string;
  toDateQuery: string;
  fromDatePageQuery: string;
  toDatePageQuery: string;
}

const HKEX_BASE_URL = "https://www1.hkexnews.hk";
const HKEX_SEARCH_PAGE_URL = `${HKEX_BASE_URL}/search/titlesearch.xhtml`;
const FETCH_TIMEOUT_MS = 8_000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const HKEX_CHINESE_LANGUAGE: HkexSearchLanguage = {
  apiCode: "ZH",
  pageCode: "ZH",
  priority: 1_000,
};

const HKEX_ENGLISH_LANGUAGE: HkexSearchLanguage = {
  apiCode: "E",
  pageCode: "EN",
  priority: 0,
};

const HKEX_SEARCH_LANGUAGES = [
  HKEX_CHINESE_LANGUAGE,
  HKEX_ENGLISH_LANGUAGE,
];

const FINANCIAL_STATEMENTS_T1_CODE = "40000";
const ANNOUNCEMENTS_T1_CODE = "10000";
const RESULTS_T2_GROUP_CODE = "3";

const PRIMARY_CATEGORIES: Record<FinancialPeriodKind, HkexTitleCategory> = {
  annual: {
    t1code: FINANCIAL_STATEMENTS_T1_CODE,
    t2Gcode: "-2",
    t2code: "40100",
    priority: 400,
  },
  interim: {
    t1code: FINANCIAL_STATEMENTS_T1_CODE,
    t2Gcode: "-2",
    t2code: "40200",
    priority: 400,
  },
  q1: {
    t1code: FINANCIAL_STATEMENTS_T1_CODE,
    t2Gcode: "-2",
    t2code: "40300",
    priority: 400,
  },
  q3: {
    t1code: FINANCIAL_STATEMENTS_T1_CODE,
    t2Gcode: "-2",
    t2code: "40300",
    priority: 400,
  },
};

const FALLBACK_CATEGORIES: Record<FinancialPeriodKind, HkexTitleCategory> = {
  annual: {
    t1code: ANNOUNCEMENTS_T1_CODE,
    t2Gcode: RESULTS_T2_GROUP_CODE,
    t2code: "13300",
    priority: 160,
  },
  interim: {
    t1code: ANNOUNCEMENTS_T1_CODE,
    t2Gcode: RESULTS_T2_GROUP_CODE,
    t2code: "13400",
    priority: 160,
  },
  q1: {
    t1code: ANNOUNCEMENTS_T1_CODE,
    t2Gcode: RESULTS_T2_GROUP_CODE,
    t2code: "13600",
    priority: 160,
  },
  q3: {
    t1code: ANNOUNCEMENTS_T1_CODE,
    t2Gcode: RESULTS_T2_GROUP_CODE,
    t2code: "13600",
    priority: 160,
  },
};

export async function findOriginalHongKongReport(
  options: OriginalReportSearchOptions,
): Promise<OriginalReportSearchResult> {
  const stockId = await resolveHkexStockId(options.code);
  const searchRange = buildSearchRange(options.reportDate);
  const categories = [
    PRIMARY_CATEGORIES[options.periodKind],
    FALLBACK_CATEGORIES[options.periodKind],
  ];
  const fallbackUrl = buildHkexSearchPageUrl({
    category: categories[0],
    language: HKEX_CHINESE_LANGUAGE,
    range: searchRange,
    stockId,
  });

  const candidates = (
    await Promise.all(
      categories.flatMap((category) =>
        HKEX_SEARCH_LANGUAGES.map(async (language) => ({
          category,
          language,
          items: await fetchHkexTitleSearchItems({
            category,
            language,
            range: searchRange,
            stockId,
          }).catch(() => []),
        })),
      ),
    )
  ).flatMap(({ category, items, language }) =>
    items.map((item) => ({
      item,
      score: scoreHkexTitleSearchItem({
        category,
        code: options.code,
        fiscalYear: options.fiscalYear,
        item,
        language,
        periodKind: options.periodKind,
        reportDate: searchRange.fromDate,
      }),
    })),
  );

  const bestCandidate = candidates
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)[0];

  return {
    fileUrl: bestCandidate
      ? toAbsoluteHkexUrl(bestCandidate.item.FILE_LINK ?? "")
      : null,
    fallbackUrl,
  };
}

export function buildOriginalReportFallbackUrl(options: {
  reportDate: string;
  periodKind: FinancialPeriodKind;
}) {
  const searchRange = buildSearchRange(options.reportDate);
  return buildHkexSearchPageUrl({
    category: PRIMARY_CATEGORIES[options.periodKind],
    language: HKEX_CHINESE_LANGUAGE,
    range: searchRange,
    stockId: null,
  });
}

async function resolveHkexStockId(code: string) {
  const url = new URL("/search/prefix.do", HKEX_BASE_URL);
  url.searchParams.set("callback", "callback");
  url.searchParams.set("lang", HKEX_CHINESE_LANGUAGE.apiCode);
  url.searchParams.set("type", "A");
  url.searchParams.set("name", code);
  url.searchParams.set("market", "SEHK");

  const payload = parseJsonp<HkexStockSearchResponse>(
    await fetchHkexText(url, "HKEX stock lookup"),
  );
  const matchedStock = payload.stockInfo?.find(
    (stock) => normalizeStockCode(stock.code) === code,
  );
  const stockId = matchedStock?.stockId;

  if (stockId === undefined || stockId === null || stockId === "") {
    throw new Error(`HKEX stockId was not found for ${code}`);
  }

  return String(stockId);
}

async function fetchHkexTitleSearchItems({
  category,
  language,
  range,
  stockId,
}: {
  category: HkexTitleCategory;
  language: HkexSearchLanguage;
  range: SearchRange;
  stockId: string;
}) {
  const url = new URL("/search/titleSearchServlet.do", HKEX_BASE_URL);
  url.searchParams.set("sortDir", "0");
  url.searchParams.set("sortByOptions", "DateTime");
  url.searchParams.set("category", "0");
  url.searchParams.set("market", "SEHK");
  url.searchParams.set("stockId", stockId);
  url.searchParams.set("documentType", "-1");
  url.searchParams.set("fromDate", range.fromDateQuery);
  url.searchParams.set("toDate", range.toDateQuery);
  url.searchParams.set("title", "");
  url.searchParams.set("searchType", "1");
  url.searchParams.set("t1code", category.t1code);
  url.searchParams.set("t2Gcode", category.t2Gcode);
  url.searchParams.set("t2code", category.t2code);
  url.searchParams.set("rowRange", "20");
  url.searchParams.set("lang", language.apiCode);

  const payload = JSON.parse(
    await fetchHkexText(url, "HKEX title search"),
  ) as HkexTitleSearchResponse;

  if (typeof payload.result === "string") {
    const parsedResult = JSON.parse(payload.result) as unknown;
    return Array.isArray(parsedResult)
      ? (parsedResult as HkexTitleSearchItem[])
      : [];
  }

  return Array.isArray(payload.result) ? payload.result : [];
}

async function fetchHkexText(url: URL, label: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: {
        accept: "application/json,text/plain,*/*",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
        referer: "https://www.hkexnews.hk/",
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`${label} returned HTTP ${response.status}`);
    }

    return response.text();
  } finally {
    clearTimeout(timeout);
  }
}

function scoreHkexTitleSearchItem({
  category,
  code,
  fiscalYear,
  item,
  language,
  periodKind,
  reportDate,
}: {
  category: HkexTitleCategory;
  code: string;
  fiscalYear: number | null;
  item: HkexTitleSearchItem;
  language: HkexSearchLanguage;
  periodKind: FinancialPeriodKind;
  reportDate: Date;
}) {
  const fileUrl = toAbsoluteHkexUrl(item.FILE_LINK ?? "");
  if (!fileUrl || item.FILE_TYPE?.toUpperCase() !== "PDF") {
    return -1_000;
  }

  let score = category.priority + 500 + language.priority;
  const stockCodes = extractStockCodes(item.STOCK_CODE ?? "");
  if (stockCodes.includes(code)) {
    score += 350;
  } else {
    score -= 700;
  }

  const title = normalizeText(item.TITLE ?? "");
  const headline = normalizeText(item.LONG_TEXT ?? item.SHORT_TEXT ?? "");
  const combinedText = `${title} ${headline}`.toUpperCase();
  const fiscalYearText = fiscalYear ? String(fiscalYear) : "";

  if (fiscalYearText && combinedText.includes(fiscalYearText)) {
    score += 220;
  }

  const periodKeywordScore = scorePeriodKeywordMatch(periodKind, combinedText);
  score += periodKeywordScore;

  if (
    (combinedText.includes("ESG") ||
      combinedText.includes("環境、社會及管治")) &&
    periodKeywordScore === 0
  ) {
    score -= 120;
  }

  const releaseDate = parseHkexReleaseDate(item.DATE_TIME ?? "");
  if (releaseDate) {
    const dayDistance = Math.abs(
      Math.round((releaseDate.getTime() - reportDate.getTime()) / ONE_DAY_MS),
    );
    score += Math.max(0, 180 - Math.min(dayDistance, 180));
  }

  return score;
}

function scorePeriodKeywordMatch(
  periodKind: FinancialPeriodKind,
  combinedText: string,
) {
  switch (periodKind) {
    case "annual":
      return combinedText.includes("ANNUAL REPORT") ||
        combinedText.includes("FINAL RESULTS") ||
        combinedText.includes("年報") ||
        combinedText.includes("全年業績") ||
        combinedText.includes("年度業績") ||
        combinedText.includes("末期業績")
        ? 180
        : 0;
    case "interim":
      return combinedText.includes("INTERIM") ||
        combinedText.includes("HALF-YEAR") ||
        combinedText.includes("中期報告") ||
        combinedText.includes("半年度報告") ||
        combinedText.includes("中期業績") ||
        combinedText.includes("半年度業績")
        ? 180
        : 0;
    case "q1":
    case "q3":
      return combinedText.includes("QUARTERLY") ||
        combinedText.includes("QUARTER") ||
        combinedText.includes("季度報告") ||
        combinedText.includes("季度業績") ||
        combinedText.includes("第一季度") ||
        combinedText.includes("第三季度")
        ? 180
        : 0;
  }
}

function buildSearchRange(reportDate: string): SearchRange {
  const fromDate = parseIsoDate(reportDate);
  const today = stripTime(new Date());
  const upperBound = addMonths(fromDate, 12);
  const toDate = upperBound > today ? today : upperBound;

  return {
    fromDate,
    toDate,
    fromDateQuery: formatCompactDate(fromDate),
    toDateQuery: formatCompactDate(toDate),
    fromDatePageQuery: formatDashedDate(fromDate),
    toDatePageQuery: formatDashedDate(toDate),
  };
}

function buildHkexSearchPageUrl({
  category,
  language,
  range,
  stockId,
}: {
  category: HkexTitleCategory;
  language: HkexSearchLanguage;
  range: SearchRange;
  stockId: string | null;
}) {
  const url = new URL(HKEX_SEARCH_PAGE_URL);
  url.searchParams.set("lang", language.pageCode);
  url.searchParams.set("market", "SEHK");
  url.searchParams.set("category", "0");
  if (stockId) {
    url.searchParams.set("stockId", stockId);
  }
  url.searchParams.set("documentType", "-1");
  url.searchParams.set("from", range.fromDateQuery);
  url.searchParams.set("to", range.toDateQuery);
  url.searchParams.set("searchType", "1");
  url.searchParams.set("t1code", category.t1code);
  url.searchParams.set("t2Gcode", category.t2Gcode);
  url.searchParams.set("t2code", category.t2code);
  url.searchParams.set("startDate", range.fromDatePageQuery);
  url.searchParams.set("endDate", range.toDatePageQuery);
  return url.toString();
}

function parseJsonp<T>(rawText: string) {
  const trimmedText = rawText.trim();
  const match = /^callback\(([\s\S]*)\);?$/.exec(trimmedText);
  if (!match?.[1]) {
    throw new Error("Unexpected HKEX JSONP response");
  }

  return JSON.parse(match[1]) as T;
}

function toAbsoluteHkexUrl(value: string) {
  if (!value) {
    return null;
  }

  const url = new URL(value, HKEX_BASE_URL);
  if (
    url.hostname !== "www1.hkexnews.hk" ||
    !url.pathname.toLowerCase().endsWith(".pdf")
  ) {
    return null;
  }

  return url.toString();
}

function extractStockCodes(value: string) {
  return normalizeText(value)
    .split(/\D+/)
    .map((code) => code.trim())
    .filter((code) => /^\d{5}$/.test(code));
}

function normalizeText(value: string) {
  return value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, decimal: string) =>
      String.fromCharCode(Number.parseInt(decimal, 10)),
    )
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeStockCode(value: string | undefined) {
  const code = value?.trim() ?? "";
  return /^\d{1,5}$/.test(code) ? code.padStart(5, "0") : code;
}

function parseIsoDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function parseHkexReleaseDate(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?$/.exec(
    value.trim(),
  );

  if (!match) {
    return null;
  }

  const [, day, month, year, hour = "0", minute = "0"] = match;
  return new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
    ),
  );
}

function addMonths(date: Date, months: number) {
  const nextDate = new Date(date.getTime());
  nextDate.setUTCMonth(nextDate.getUTCMonth() + months);
  return nextDate;
}

function stripTime(date: Date) {
  return new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );
}

function formatCompactDate(date: Date) {
  return `${date.getUTCFullYear()}${padDatePart(
    date.getUTCMonth() + 1,
  )}${padDatePart(date.getUTCDate())}`;
}

function formatDashedDate(date: Date) {
  return `${date.getUTCFullYear()}-${padDatePart(
    date.getUTCMonth() + 1,
  )}-${padDatePart(date.getUTCDate())}`;
}

function padDatePart(value: number) {
  return String(value).padStart(2, "0");
}
