import "server-only"; // 确保此文件仅在服务端环境中运行，防止敏感逻辑泄漏到客户端

import OpenAI from "openai";
import type { AiModelConfig } from "@/lib/ai-config";
import { normalizeAiBaseUrl } from "@/lib/ai-config";
import type { AiChatMessage, AiChatRequestOptions } from "./chat-request";
import { getChatSystemPrompt } from "./prompts/prompt";
import { createResponsesReadableStream } from "./responses-stream";
import { createChatTools } from "./tools/registry";

// 初始化 AI 聊天类所需参数的接口
export interface AiChatParams {
  config: AiModelConfig; // AI 模型配置，包含 API 密钥、基础 URL 和模型名称等
  options: AiChatRequestOptions; // 聊天请求选项，包含推理强度
  signal: AbortSignal; // 用于控制取消请求的 AbortSignal 对象
}

// 核心的 AI 聊天交互类，负责管理 OpenAI 客户端并处理流式对话
export class AiChat {
  private readonly client: OpenAI; // OpenAI 客户端实例
  private readonly config: AiModelConfig; // 当前使用的模型配置
  private readonly signal: AbortSignal; // 控制请求取消的信号量
  private readonly tools: ReturnType<typeof createChatTools>; // 提供给 AI 模型调用的工具集合
  private readonly reasoning: {
    effort: AiChatRequestOptions["reasoningEffort"];
    summary: "auto";
  }; // 控制模型推理投入程度的配置

  constructor({ config, options, signal }: AiChatParams) {
    this.config = config;
    this.signal = signal;

    // 初始化 OpenAI 客户端，使用规范化后的 baseURL 和提供的 API 密钥
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: normalizeAiBaseUrl(config.baseUrl),
    });

    // 创建供 AI 调用的工具函数，默认包含联网搜索
    this.tools = createChatTools();

    // 默认开启推理，并按请求选项控制推理强度
    this.reasoning = { effort: options.reasoningEffort, summary: "auto" };
  }

  // 发送消息并返回一个可读字节流 (ReadableStream)
  async sendMessage(
    messages: AiChatMessage[],
  ): Promise<ReadableStream<Uint8Array>> {
    // 封装并返回一个自定义处理逻辑的可读流，它可以处理工具调用等复杂的中间过程
    return createResponsesReadableStream({
      createResponseStream: () => this.createResponseStream(messages),
      input: messages,
      signal: this.signal,
    });
  }

  // 私有方法：调用 OpenAI SDK 创建流式响应
  private createResponseStream(
    input: AiChatMessage[],
  ) {
    return this.client.responses.stream(
      {
        model: this.config.modelName, // 使用的模型名称
        temperature: 0.2, // 控制输出的随机性，0.2 偏向保守和确定性
        parallel_tool_calls: false, // 禁用并行工具调用
        instructions: getChatSystemPrompt(), // 设置系统提示词 (System Prompt)
        input, // 对话历史和当前输入消息
        tools: this.tools, // 提供给模型的工具列表
        tool_choice: "auto", // 让模型自动决定是否调用工具
        store: false, // 是否让模型供应商存储本次交互记录 (这里设为不存储)
        include: ["reasoning.encrypted_content" as const],
        reasoning: this.reasoning,
      },
      { signal: this.signal }, // 传入取消信号
    );
  }
}
