import { AiChat, parseAiChatRequestBody } from "@/lib/ai";
import { getPublicErrorMessage } from "@/lib/ai/errors";
import {
  hasCompleteAiModelConfig,
  normalizeAiModelConfig,
} from "@/lib/ai-config";

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request) {
  let parsedBody: ReturnType<typeof parseAiChatRequestBody> = null;

  try {
    parsedBody = parseAiChatRequestBody(await request.json());
  } catch {
    return jsonError("请求体必须是合法 JSON。", 400);
  }

  if (!parsedBody) {
    return jsonError("缺少 AI 问答所需参数。", 400);
  }

  const config = normalizeAiModelConfig(parsedBody.config);
  if (!hasCompleteAiModelConfig(config)) {
    return jsonError("请填写 API_KEY、MODEL_NAME 和 BASE_URL。", 400);
  }

  try {
    const responseStream = await new AiChat({
      config,
      options: parsedBody.options,
      signal: request.signal,
    }).sendMessage(parsedBody.messages);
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
