import { AiChat, type AiChatMessage } from "@/lib/ai";
import { getPublicErrorMessage } from "@/lib/ai/errors";
import type { AiModelConfig } from "@/lib/ai-config";
import {
  hasCompleteAiModelConfig,
  normalizeAiModelConfig,
} from "@/lib/ai-config";

interface AiSummaryRequestBody {
  config: AiModelConfig;
  stockCode: string;
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseRequestBody(value: unknown): AiSummaryRequestBody | null {
  if (!isRecord(value)) {
    return null;
  }

  const { config, stockCode } = value;

  if (
    !isRecord(config) ||
    typeof config.apiKey !== "string" ||
    typeof config.modelName !== "string" ||
    typeof config.baseUrl !== "string" ||
    typeof stockCode !== "string" ||
    !stockCode.trim()
  ) {
    return null;
  }

  return {
    config: {
      apiKey: config.apiKey,
      modelName: config.modelName,
      baseUrl: config.baseUrl,
    },
    stockCode: stockCode.trim(),
  };
}

function createSummaryPrompt(stockCode: string) {
  return [
    `请为港股 ${stockCode} 生成一份面向投资研究的 AI 年报综合分析报告。`,
    "",
    "必须严格按以下流程工作：",
    "1. 先调用 query_database 查询该股票的基础信息、行业、最新估值/市值指标。",
    "2. 再调用 query_database 查询该股票数据库中全部年报报告期。年报口径只使用 hk_financial_periods.report_type 包含“年报”的记录，并明确排除一季报、中报、三季报、季度报告或半年度报告。",
    "3. 基于全部年报报告期，调用 query_database 查询 hk_financial_metrics 中所有可用年报财务指标；如果结果被截断，要继续分页或说明截断。",
    "4. 基于全部年报期做趋势判断，重点覆盖盈利质量、现金流质量、资产负债结构、杠杆水平、关键科目异常和财报疑点。",
    "5. 不要一次性展开所有报表 JSON。请先用年报指标和报告期定位趋势与异常，再对最近年份或异常年份调用 query_database 查询三张报表明细，重点核查收入、利润、经营现金流、投资现金流、融资现金流、现金及现金等价物、应收账款、存货、预付款、商誉/无形资产、短期债务、长期债务、总资产、总负债、净资产等科目。",
    "6. 必须调用 web_search 搜索该公司的近期新闻、公告、监管处罚、重大诉讼、审计意见、做空报告、管理层变化和行业变化等公开信息，并在报告中说明联网信息来源口径。",
    "",
    "输出要求：",
    "- 结构必须包含：核心结论、数据库事实、年报趋势分析、现金流与杠杆、联网信息、财报疑点与风险信号、需要继续核查的问题。",
    "- 财务分析只使用年报数据，不要把一季报、中报、三季报或其他非年报数据纳入趋势判断。",
    "- 明确说明报告期、币种、单位、数据缺失和样本不足情况。",
    "- 把数据库可验证事实、基于财报的推断、联网信息分开表达。",
    "- 不要编造未查询到的数据，不要断言造假，不要给出买入、卖出或收益承诺。",
    "",
    "如果数据库年报记录不足、关键字段为空或联网信息不足，请直接说明限制，并给出下一步核查方向。",
  ].join("\n");
}

export async function POST(request: Request) {
  let parsedBody: AiSummaryRequestBody | null = null;

  try {
    parsedBody = parseRequestBody(await request.json());
  } catch {
    return jsonError("请求体必须是合法 JSON。", 400);
  }

  if (!parsedBody) {
    return jsonError("缺少 AI 总结所需参数。", 400);
  }

  const config = normalizeAiModelConfig(parsedBody.config);

  if (!hasCompleteAiModelConfig(config)) {
    return jsonError("请填写 API_KEY、MODEL_NAME 和 BASE_URL。", 400);
  }

  const prompt = createSummaryPrompt(parsedBody.stockCode);
  const messages: AiChatMessage[] = [
    {
      type: "message",
      role: "user",
      content: prompt,
    },
  ];

  try {
    const responseStream = await new AiChat({
      config,
      options: {
        reasoningEffort: "high",
      },
      signal: request.signal,
    }).sendMessage(messages);

    return new Response(responseStream, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return jsonError(getPublicErrorMessage(error), 502);
  }
}
