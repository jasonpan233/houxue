import "server-only";

import type { AiModelConfig } from "@/lib/ai-config";

// 限制历史消息的最大保留数量，避免请求过大
const MAX_HISTORY_MESSAGES = 16;

// AI 对话角色类型："user"（用户） 或 "assistant"（AI 助手）
type AiChatRole = "user" | "assistant";
// AI 推理强度等级（用于支持思考过程的模型，如 o1, o3-mini 等）
type AiReasoningEffort = "low" | "medium" | "high";

// AI 对话消息接口定义
export interface AiChatMessage {
  type: "message";
  role: AiChatRole; // 消息发送者的角色
  content: string;  // 消息的具体内容
}

// AI 对话请求的可选项配置
export interface AiChatRequestOptions {
  reasoningEffort: AiReasoningEffort; // 推理强度设置
}

// AI 对话完整的请求体结构
export interface AiChatRequestBody {
  config: AiModelConfig; // AI 模型的配置信息（API Key, Base URL, 模型名称等）
  messages: AiChatMessage[]; // 历史对话消息数组
  options: AiChatRequestOptions; // 请求的额外选项参数
}

// 类型守卫：判断一个值是否为普通的 JavaScript 对象（Record）
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// 类型守卫：判断一个值是否为有效的推理强度等级
function isAiReasoningEffort(value: unknown): value is AiReasoningEffort {
  return value === "low" || value === "medium" || value === "high";
}

// 解析和验证请求选项参数
function parseRequestOptions(value: unknown): AiChatRequestOptions | null {
  // 如果未提供选项，则返回默认中等推理强度
  if (value === undefined) {
    return {
      reasoningEffort: "medium",
    };
  }

  // 必须是一个对象
  if (!isRecord(value)) {
    return null;
  }

  // 解析 reasoningEffort，未设置或旧版 null 值时默认中等推理强度
  const reasoningEffort = value.reasoningEffort;
  if (reasoningEffort === undefined || reasoningEffort === null) {
    return {
      reasoningEffort: "medium",
    };
  }

  // 验证推理强度是否合法
  if (!isAiReasoningEffort(reasoningEffort)) {
    return null;
  }

  return {
    reasoningEffort,
  };
}

// 核心功能：解析并验证整个 AI 对话的请求体数据
// 过滤无效数据，处理超长文本，提取出安全可用的结构化数据
export function parseAiChatRequestBody(
  value: unknown,
): AiChatRequestBody | null {
  // 顶层必须是一个对象
  if (!isRecord(value)) {
    return null;
  }

  const { config, messages, options } = value;
  
  // 验证 AI 模型配置和消息数组的基本类型是否正确
  if (
    !isRecord(config) ||
    typeof config.apiKey !== "string" ||
    typeof config.modelName !== "string" ||
    typeof config.baseUrl !== "string" ||
    !Array.isArray(messages)
  ) {
    return null;
  }

  // 清洗并规范化历史消息数组
  const normalizedMessages = messages.flatMap<AiChatMessage>((message) => {
    // 单条消息必须是对象
    if (!isRecord(message)) {
      return [];
    }

    const { role, content } = message;
    
    // 验证角色是否合法，内容是否为非空字符串
    if (
      (role !== "user" && role !== "assistant") ||
      typeof content !== "string" ||
      !content.trim()
    ) {
      return [];
    }

    // 返回规范化后的消息：去除前后空格，并截断过长的文本（限制为 6000 字符以内）
    return [
      {
        type: "message",
        role,
        content: content.trim().slice(0, 6000),
      },
    ];
  });

  // 如果有效消息为空，则视为无效请求
  if (!normalizedMessages.length) {
    return null;
  }

  // 解析选项参数
  const normalizedOptions = parseRequestOptions(options);
  if (!normalizedOptions) {
    return null;
  }

  // 组装最终验证通过且清洗完毕的请求体
  return {
    config: {
      apiKey: config.apiKey,
      modelName: config.modelName,
      baseUrl: config.baseUrl,
    },
    // 仅保留最近的 MAX_HISTORY_MESSAGES 条消息，防止请求 payload 过大导致 token 超出限制
    messages: normalizedMessages.slice(-MAX_HISTORY_MESSAGES),
    options: normalizedOptions,
  };
}
