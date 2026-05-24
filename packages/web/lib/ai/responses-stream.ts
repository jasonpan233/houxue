import "server-only";

import type { ResponseStream } from "openai/lib/responses/ResponseStream";
import type {
  Response as OpenAIResponse,
  ResponseFunctionToolCall,
  ResponseInputItem,
} from "openai/resources/responses/responses";
import { getPublicErrorMessage } from "./errors";
import {
  executeFunctionCall,
  getFunctionToolUpdate,
  getWebSearchToolUpdate,
  isWebSearchToolEvent,
  isRegisteredFunctionToolCall,
  type AiProcessToolStatus,
} from "./tools/registry";

// 限制 AI 与工具交互的最大轮次，防止无限循环调用
const MAX_RESPONSE_TOOL_ROUNDS = 20;

interface AiProcessToolUpdate {
  id: string;
  tool: string;
  status: AiProcessToolStatus;
  label: string;
  output?: string;
}

type OpenAIResponseStream = ResponseStream<unknown>;
type OpenAIResponseOutputItem = OpenAIResponse["output"][number];
type CarryOverOutputItem = Extract<
  OpenAIResponseOutputItem,
  { type: "function_call" | "message" | "reasoning" | "web_search_call" }
>;
type FunctionToolStatus = Exclude<AiProcessToolStatus, "searching">;

type SseEventPayload = {
  delta: { text: string };
  done: Record<string, never>;
  error: { message: string };
  reasoning_delta: { text: string };
  tool_update: AiProcessToolUpdate;
};

const sseTextEncoder = new TextEncoder();

function encodeSseEvent<Event extends keyof SseEventPayload>(
  event: Event,
  data: SseEventPayload[Event],
) {
  return sseTextEncoder.encode(
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
  );
}

function iteratorToStream(iterator: AsyncGenerator<Uint8Array>) {
  let canceled = false;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const value of iterator) {
          if (canceled) {
            return;
          }

          controller.enqueue(value);
        }

        if (!canceled) {
          controller.close();
        }
      } catch (error) {
        if (!canceled) {
          controller.error(error);
        }
      }
    },
    async cancel() {
      canceled = true;
      await iterator.return(undefined);
    },
  });
}

function getFunctionToolEventId(functionCall: ResponseFunctionToolCall) {
  return functionCall.id || functionCall.call_id;
}

function isFunctionCall(
  item: OpenAIResponseOutputItem,
): item is ResponseFunctionToolCall {
  return item.type === "function_call";
}

function isToolOutputOk(output: string) {
  try {
    const payload = JSON.parse(output) as unknown;

    if (!payload || typeof payload !== "object") {
      return true;
    }

    if ("ok" in payload) {
      return (payload as { ok?: unknown }).ok !== false;
    }
  } catch {
    return true;
  }

  return true;
}

const REASONING_SUMMARY_LEAK_PATTERN =
  /```|\bselect\b|\bwith\b|\bfrom\b|\bwhere\b|\border\s+by\b|\blimit\b|sql|query_database|hk_stocks|price_to_book|字段|表：|参数/i;

function sanitizeReasoningSummary(text: string) {
  const trimmedText = text.trim();

  if (!trimmedText) {
    return null;
  }

  if (REASONING_SUMMARY_LEAK_PATTERN.test(trimmedText)) {
    return "我正在判断问题所需的数据来源，并准备使用合适的工具查询。";
  }

  return trimmedText;
}

function encodeFunctionToolUpdate(
  functionCall: ResponseFunctionToolCall,
  status: FunctionToolStatus,
  output?: string,
) {
  const update = getFunctionToolUpdate(functionCall, status);

  return encodeSseEvent("tool_update", {
    id: getFunctionToolEventId(functionCall),
    tool: update.tool,
    status: update.status,
    label: update.label,
    ...(output !== undefined ? { output } : {}),
  });
}

function encodeWebSearchToolUpdate(
  event: Parameters<typeof getWebSearchToolUpdate>[0],
) {
  const update = getWebSearchToolUpdate(event);

  return encodeSseEvent("tool_update", {
    id: event.item_id,
    tool: update.tool,
    status: update.status,
    label: update.label,
  });
}

function ensureCompletedResponse(response: OpenAIResponse | null): OpenAIResponse {
  if (!response) {
    throw new Error("AI 服务没有返回完整响应。");
  }

  if (response.error) {
    throw new Error(response.error.message || "AI 问答生成失败。");
  }

  if (response.status === "failed") {
    throw new Error("AI 问答生成失败。");
  }

  if (response.status === "incomplete") {
    throw new Error("AI 问答输出不完整，请缩短问题或稍后重试。");
  }

  return response;
}

function getNextRoundOutputItems(output: OpenAIResponse["output"]) {
  const items: CarryOverOutputItem[] = [];
  let hasFunctionCall = false;

  for (const item of output) {
    switch (item.type) {
      case "function_call":
        hasFunctionCall = true;
        items.push(item);
        break;
      case "message":
      case "reasoning":
      case "web_search_call":
        items.push(item);
        break;
    }
  }

  return { hasFunctionCall, items };
}

async function* createResponsesSseIterator({
  createResponseStream,
  input,
  signal,
}: {
  createResponseStream: () => OpenAIResponseStream;
  input: ResponseInputItem[];
  signal: AbortSignal;
}) {
  let currentStream: OpenAIResponseStream | null = null;

  try {
    for (let round = 0; round < MAX_RESPONSE_TOOL_ROUNDS; round += 1) {
      currentStream = createResponseStream();
      let hasRoundTextDelta = false;
      let completedResponse: OpenAIResponse | null = null;
      let reasoningSummaryText = "";

      for await (const event of currentStream) {
        if (event.type === "response.output_text.delta") {
          hasRoundTextDelta = true;
          yield encodeSseEvent("delta", { text: event.delta });
          continue;
        }

        if (event.type === "response.reasoning_summary_text.delta") {
          reasoningSummaryText += event.delta;
          continue;
        }

        if (isWebSearchToolEvent(event)) {
          yield encodeWebSearchToolUpdate(event);
          continue;
        }

        if (
          event.type === "response.output_item.added" &&
          isFunctionCall(event.item) &&
          isRegisteredFunctionToolCall(event.item)
        ) {
          yield encodeFunctionToolUpdate(event.item, "started");
          continue;
        }

        if (event.type === "response.completed") {
          completedResponse = event.response;
          continue;
        }

        if (event.type === "response.failed") {
          throw new Error(event.response.error?.message || "AI 问答生成失败。");
        }

        if (event.type === "response.incomplete") {
          throw new Error("AI 问答输出不完整，请缩短问题或稍后重试。");
        }

        if (event.type === "error") {
          throw new Error(event.message || "AI 问答生成失败。");
        }
      }

      currentStream = null;
      const response = ensureCompletedResponse(completedResponse);
      const safeReasoningSummary = sanitizeReasoningSummary(reasoningSummaryText);

      if (safeReasoningSummary) {
        yield encodeSseEvent("reasoning_delta", {
          text: safeReasoningSummary,
        });
      }

      const nextRoundOutput = getNextRoundOutputItems(response.output);

      if (!nextRoundOutput.hasFunctionCall) {
        // 少数供应商可能没有发送 delta，但最终响应中仍有完整文本。
        if (!hasRoundTextDelta && response.output_text) {
          yield encodeSseEvent("delta", { text: response.output_text });
        }

        yield encodeSseEvent("done", {});
        return;
      }

      for (const outputItem of nextRoundOutput.items) {
        input.push(outputItem);

        if (outputItem.type !== "function_call") {
          continue;
        }

        yield encodeFunctionToolUpdate(outputItem, "running");
        const functionOutput = await executeFunctionCall(outputItem);
        const functionOutputOk = isToolOutputOk(functionOutput);
        yield encodeFunctionToolUpdate(
          outputItem,
          functionOutputOk ? "completed" : "failed",
          functionOutput,
        );
        input.push({
          type: "function_call_output",
          call_id: outputItem.call_id,
          output: functionOutput,
          status: "completed",
        });
      }
    }

    yield encodeSseEvent("error", {
      message: "AI 问答需要的工具调用轮次过多，请缩小问题范围后重试。",
    });
  } catch (error) {
    if (signal.aborted) {
      return;
    }

    yield encodeSseEvent("error", { message: getPublicErrorMessage(error) });
  } finally {
    currentStream?.controller.abort();
    currentStream = null;
  }
}

export function createResponsesReadableStream({
  createResponseStream,
  input,
  signal,
}: {
  createResponseStream: () => OpenAIResponseStream;
  input: ResponseInputItem[];
  signal: AbortSignal;
}) {
  return iteratorToStream(
    createResponsesSseIterator({
      createResponseStream,
      input,
      signal,
    }),
  );
}
