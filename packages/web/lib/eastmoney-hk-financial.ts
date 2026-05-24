export const EASTMONEY_HK_FINANCIAL_BASE_URL =
  "https://emweb.securities.eastmoney.com/PC_HKF10/NewFinancialAnalysis";

export const EASTMONEY_HK_DATACENTER_BASE_URL =
  "https://datacenter.eastmoney.com/securities/api/data/v1/get";

export const REPORT_TYPE_TO_RTYPE = {
  annual: "6",
  all: "0",
} as const;

export type EastmoneyReportType = keyof typeof REPORT_TYPE_TO_RTYPE;
export type HongKongStatementKind =
  | "balanceSheet"
  | "incomeStatement"
  | "cashFlowStatement";

export type EastmoneyCellValue = string | number | boolean | null;
export type EastmoneyStatementRecord = Record<string, EastmoneyCellValue>;

export interface HongKongTickerInfo {
  displaySymbol: string;
  eastmoneyCode: string;
}

export interface RowsToObjectsResult {
  headers: string[];
  records: EastmoneyStatementRecord[];
}

export interface EastmoneyFetchOptions extends RequestInit {
  next?: {
    revalidate?: number | false;
    tags?: string[];
  };
}

export interface FetchEastmoneyStatementOptions {
  eastmoneyCode: string;
  reportType: EastmoneyReportType;
  endpointName: string;
  fetchOptions?: EastmoneyFetchOptions;
}

export interface FetchEastmoneyStatementResult {
  requestUrl: string;
  rawTable: unknown[];
}

export interface EastmoneyFinancialSummaryRecord {
  SECUCODE?: string;
  SECURITY_CODE?: string;
  SECURITY_NAME_ABBR?: string;
  REPORT_DATE?: string;
  START_DATE?: string;
  FISCAL_YEAR?: string;
  CURRENCY?: string;
  ACCOUNT_STANDARD?: string;
  REPORT_TYPE?: string;
}

export interface EastmoneyFinancialDetailRecord {
  SECUCODE?: string;
  SECURITY_CODE?: string;
  SECURITY_NAME_ABBR?: string;
  ORG_CODE?: string;
  REPORT_DATE?: string;
  DATE_TYPE_CODE?: string;
  FISCAL_YEAR?: string;
  START_DATE?: string;
  STD_ITEM_CODE?: string;
  STD_ITEM_NAME?: string;
  AMOUNT?: number | null;
  STD_REPORT_DATE?: string;
}

export interface FetchHongKongFinancialSummaryOptions {
  seccode: string;
  statementKind: HongKongStatementKind;
  fetchOptions?: EastmoneyFetchOptions;
}

export interface FetchHongKongFinancialSummaryResult {
  requestUrl: string;
  records: EastmoneyFinancialSummaryRecord[];
}

export interface FetchHongKongFinancialDetailOptions {
  seccode: string;
  reportDate: string;
  statementKind: HongKongStatementKind;
  fetchOptions?: EastmoneyFetchOptions;
}

export interface FetchHongKongFinancialDetailResult {
  requestUrl: string;
  records: EastmoneyFinancialDetailRecord[];
}

interface EastmoneyApiPayload {
  status?: number;
  data?: unknown;
}

interface EastmoneyDatacenterPayload<T> {
  result?: {
    data?: T[];
  };
}

interface EastmoneySummaryEnvelope {
  REPORT_LIST?: EastmoneyFinancialSummaryRecord[];
}

const DATACENTER_SUMMARY_REPORT_NAMES: Record<HongKongStatementKind, string> = {
  balanceSheet: "RPT_CUSTOM_HKF10_APPFN_BALANCE_SUMMARY",
  incomeStatement: "RPT_CUSTOM_HKF10_APPFN_INCOME_SUMMARY",
  cashFlowStatement: "RPT_CUSTOM_HKSK_APPFN_CASHFLOW_SUMMARY",
};

const DATACENTER_SUMMARY_COLUMNS: Record<HongKongStatementKind, string> = {
  balanceSheet:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE,FISCAL_YEAR,CURRENCY,ACCOUNT_STANDARD,REPORT_TYPE",
  incomeStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,START_DATE,REPORT_DATE,FISCAL_YEAR,CURRENCY,ACCOUNT_STANDARD,REPORT_TYPE",
  cashFlowStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,START_DATE,REPORT_DATE,FISCAL_YEAR,CURRENCY,ACCOUNT_STANDARD,REPORT_TYPE",
};

const DATACENTER_DETAIL_REPORT_NAMES: Record<HongKongStatementKind, string> = {
  balanceSheet: "RPT_HKF10_FN_BALANCE_PC",
  incomeStatement: "RPT_HKF10_FN_INCOME_PC",
  cashFlowStatement: "RPT_HKF10_FN_CASHFLOW_PC",
};

const DATACENTER_DETAIL_COLUMNS: Record<HongKongStatementKind, string> = {
  balanceSheet:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,ORG_CODE,REPORT_DATE,DATE_TYPE_CODE,FISCAL_YEAR,STD_ITEM_CODE,STD_ITEM_NAME,AMOUNT,STD_REPORT_DATE",
  incomeStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,ORG_CODE,REPORT_DATE,DATE_TYPE_CODE,FISCAL_YEAR,START_DATE,STD_ITEM_CODE,STD_ITEM_NAME,AMOUNT",
  cashFlowStatement:
    "SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,ORG_CODE,REPORT_DATE,DATE_TYPE_CODE,FISCAL_YEAR,START_DATE,STD_ITEM_CODE,STD_ITEM_NAME,AMOUNT",
};

export function normalizeHongKongTicker(input: string): HongKongTickerInfo {
  const trimmed = input.trim();

  if (!/^\d{5}$/.test(trimmed)) {
    throw new Error(`Unsupported Hong Kong ticker: ${input}`);
  }

  return {
    displaySymbol: trimmed,
    eastmoneyCode: trimmed,
  };
}

export function cleanHeader(header: unknown): string {
  return String(header || "")
    .replace(/\|\d+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeDate(
  value: EastmoneyCellValue | undefined,
): EastmoneyCellValue {
  if (typeof value !== "string") {
    return value ?? null;
  }

  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{2})-(\d{2})-(\d{2})$/);
  if (!match) {
    return trimmed || null;
  }

  const [, year, month, day] = match;
  return `20${year}-${month}-${day}`;
}

export function normalizeCell(
  header: string,
  value: EastmoneyCellValue | undefined,
): EastmoneyCellValue {
  if (value === "--" || value === "" || value === null || value === undefined) {
    return null;
  }

  if (header === "截止日期") {
    return normalizeDate(value);
  }

  return typeof value === "string" ? value.trim() : value;
}

export function rowsToObjects(tableRows: unknown): RowsToObjectsResult {
  if (!Array.isArray(tableRows) || tableRows.length < 2) {
    return {
      headers: [],
      records: [],
    };
  }

  const headerRow = Array.isArray(tableRows[0]) ? tableRows[0] : [];
  const headers = headerRow.map(cleanHeader);
  const records = tableRows.slice(1).map((row) => {
    const record: EastmoneyStatementRecord = {};
    const rowValues = Array.isArray(row) ? row : [];

    headers.forEach((header, index) => {
      record[header] = normalizeCell(
        header,
        rowValues[index] as EastmoneyCellValue | undefined,
      );
    });

    return record;
  });

  return {
    headers,
    records,
  };
}

export function baseHeaders(referer: string): Record<string, string> {
  return {
    accept: "application/json,text/plain,*/*",
    "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
    referer,
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
  };
}

function datacenterHeaders(): Record<string, string> {
  return {
    ...baseHeaders("https://emweb.securities.eastmoney.com/"),
    origin: "https://emweb.securities.eastmoney.com",
  };
}

export function normalizeEastmoneyDateTime(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

export async function fetchEastmoneyStatement({
  eastmoneyCode,
  reportType,
  endpointName,
  fetchOptions = {},
}: FetchEastmoneyStatementOptions): Promise<FetchEastmoneyStatementResult> {
  const url = new URL(`${EASTMONEY_HK_FINANCIAL_BASE_URL}/${endpointName}`);
  url.searchParams.set("code", eastmoneyCode);
  url.searchParams.set("startdate", "");
  url.searchParams.set("ctype", "4");
  url.searchParams.set("rtype", REPORT_TYPE_TO_RTYPE[reportType]);

  const referer = `https://emweb.securities.eastmoney.com/PC_HKF10/pages/home/index.html?code=${eastmoneyCode}&type=web&color=w#/newfinancialanalysis`;
  const headers = new Headers(baseHeaders(referer));

  if (fetchOptions.headers) {
    const extraHeaders = new Headers(fetchOptions.headers);
    extraHeaders.forEach((value, key) => {
      headers.set(key, value);
    });
  }

  const response = await fetch(url, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    throw new Error(
      `Eastmoney request failed for ${eastmoneyCode}: HTTP ${response.status}`,
    );
  }

  const payload = (await response.json()) as EastmoneyApiPayload;
  if (payload?.status !== 1 || !Array.isArray(payload?.data)) {
    throw new Error(
      `Eastmoney returned an unexpected payload for ${eastmoneyCode}: ${JSON.stringify(payload)}`,
    );
  }

  return {
    requestUrl: url.toString(),
    rawTable: payload.data,
  };
}

async function fetchEastmoneyDatacenter<T>({
  searchParams,
  fetchOptions = {},
}: {
  searchParams: Record<string, string>;
  fetchOptions?: EastmoneyFetchOptions;
}): Promise<{
  requestUrl: string;
  records: T[];
}> {
  const url = new URL(EASTMONEY_HK_DATACENTER_BASE_URL);
  Object.entries(searchParams).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });

  const headers = new Headers(datacenterHeaders());
  if (fetchOptions.headers) {
    const extraHeaders = new Headers(fetchOptions.headers);
    extraHeaders.forEach((value, key) => {
      headers.set(key, value);
    });
  }

  const response = await fetch(url, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    throw new Error(
      `Eastmoney datacenter request failed: HTTP ${response.status}`,
    );
  }

  const payload = (await response.json()) as EastmoneyDatacenterPayload<T>;
  const records = payload?.result?.data;
  if (!Array.isArray(records)) {
    throw new Error(
      `Eastmoney datacenter returned an unexpected payload: ${JSON.stringify(payload)}`,
    );
  }

  return {
    requestUrl: url.toString(),
    records,
  };
}

export async function fetchHongKongFinancialSummary({
  seccode,
  statementKind,
  fetchOptions = {},
}: FetchHongKongFinancialSummaryOptions): Promise<FetchHongKongFinancialSummaryResult> {
  const result = await fetchEastmoneyDatacenter<EastmoneySummaryEnvelope>({
    searchParams: {
      reportName: DATACENTER_SUMMARY_REPORT_NAMES[statementKind],
      columns: DATACENTER_SUMMARY_COLUMNS[statementKind],
      quoteColumns: "",
      filter: `(SECUCODE="${seccode}")`,
      source: "F10",
      client: "PC",
    },
    fetchOptions,
  });

  const reportList = result.records[0]?.REPORT_LIST;
  if (!Array.isArray(reportList)) {
    throw new Error(
      `Eastmoney datacenter summary returned an unexpected payload for ${seccode}`,
    );
  }

  return {
    requestUrl: result.requestUrl,
    records: reportList,
  };
}

export async function fetchHongKongFinancialDetail({
  seccode,
  reportDate,
  statementKind,
  fetchOptions = {},
}: FetchHongKongFinancialDetailOptions): Promise<FetchHongKongFinancialDetailResult> {
  const result = await fetchEastmoneyDatacenter<EastmoneyFinancialDetailRecord>({
    searchParams: {
      reportName: DATACENTER_DETAIL_REPORT_NAMES[statementKind],
      columns: DATACENTER_DETAIL_COLUMNS[statementKind],
      quoteColumns: "",
      filter: `(SECUCODE="${seccode}")(REPORT_DATE in ('${reportDate}'))`,
      pageNumber: "1",
      pageSize: "5000",
      sortTypes: "-1,1",
      sortColumns: "REPORT_DATE,STD_ITEM_CODE",
      source: "F10",
      client: "PC",
    },
    fetchOptions,
  });

  return {
    requestUrl: result.requestUrl,
    records: result.records,
  };
}
