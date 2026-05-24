import "server-only";

import type {
  FunctionTool,
  ResponseFunctionToolCall,
} from "openai/resources/responses/responses";
import { getPublicErrorMessage } from "../errors";
import { queryDatabaseFunctionTool } from "./query-database";
import {
  createWebSearchTool,
  getWebSearchToolUpdate,
  isWebSearchToolEvent,
} from "./web-search";

export type AiProcessToolStatus =
  | "started"
  | "running"
  | "searching"
  | "completed"
  | "failed";

type FunctionToolStatus = Exclude<AiProcessToolStatus, "searching">;

interface RegisteredFunctionTool {
  name: string;
  createTool(): FunctionTool;
  labels: Record<FunctionToolStatus, string>;
  execute(functionCall: ResponseFunctionToolCall): Promise<unknown> | unknown;
}

const FUNCTION_TOOLS: RegisteredFunctionTool[] = [queryDatabaseFunctionTool];

const FUNCTION_TOOL_BY_NAME = new Map(
  FUNCTION_TOOLS.map((tool) => [tool.name, tool]),
);

const UNKNOWN_FUNCTION_TOOL_LABEL_BY_STATUS = {
  started: "准备调用工具",
  running: "正在调用工具",
  completed: "工具调用完成",
  failed: "工具调用失败",
} satisfies Record<FunctionToolStatus, string>;

function serializeToolOutput(value: unknown) {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({
      ok: false,
      error: "工具返回结果无法序列化。",
    });
  }
}

function getFunctionToolName(functionCall: ResponseFunctionToolCall) {
  const toolName = functionCall.name.trim();

  return toolName || "unknown_tool";
}

function getRegisteredFunctionTool(name: string) {
  return FUNCTION_TOOL_BY_NAME.get(name) ?? null;
}

export function createChatTools() {
  const functionTools = FUNCTION_TOOLS.map((registeredTool) => {
    return registeredTool.createTool();
  });

  return [...functionTools, createWebSearchTool()];
}

export function isRegisteredFunctionToolCall(
  functionCall: ResponseFunctionToolCall,
) {
  return Boolean(getRegisteredFunctionTool(getFunctionToolName(functionCall)));
}

export function getFunctionToolUpdate(
  functionCall: ResponseFunctionToolCall,
  status: FunctionToolStatus,
) {
  const toolName = getFunctionToolName(functionCall);
  const registeredTool = getRegisteredFunctionTool(toolName);
  const labels =
    registeredTool?.labels ?? UNKNOWN_FUNCTION_TOOL_LABEL_BY_STATUS;

  return {
    tool: toolName,
    status,
    label: labels[status],
  };
}

export async function executeFunctionCall(
  functionCall: ResponseFunctionToolCall,
) {
  const toolName = getFunctionToolName(functionCall);
  const registeredTool = getRegisteredFunctionTool(toolName);

  if (!registeredTool) {
    return serializeToolOutput({
      ok: false,
      error: `未知工具：${toolName}`,
    });
  }

  try {
    return serializeToolOutput(await registeredTool.execute(functionCall));
  } catch (error) {
    return serializeToolOutput({
      ok: false,
      error: getPublicErrorMessage(error),
    });
  }
}

export { getWebSearchToolUpdate, isWebSearchToolEvent };
