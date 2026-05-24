export type AiToolKind = string;
export type AiToolStatus =
  | "started"
  | "running"
  | "searching"
  | "completed"
  | "failed";

export interface AiToolEvent {
  id: string;
  tool: AiToolKind;
  status: AiToolStatus;
  label: string;
  output?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isAiToolKind(value: unknown): value is AiToolKind {
  return typeof value === "string" && Boolean(value.trim());
}

function isAiToolStatus(value: unknown): value is AiToolStatus {
  return (
    value === "started" ||
    value === "running" ||
    value === "searching" ||
    value === "completed" ||
    value === "failed"
  );
}

function parseSseJsonPayload(data: string) {
  try {
    return JSON.parse(data || "{}") as Record<string, unknown>;
  } catch {
    throw new Error("AI 服务返回了无效的 SSE 数据。");
  }
}

export function normalizeAiToolEvent(value: unknown): AiToolEvent | null {
  if (!isRecord(value)) {
    return null;
  }

  const { id, tool, status, label } = value;
  const output = typeof value.output === "string" ? value.output : undefined;

  if (
    typeof id !== "string" ||
    !id.trim() ||
    !isAiToolKind(tool) ||
    !isAiToolStatus(status) ||
    typeof label !== "string" ||
    !label.trim()
  ) {
    return null;
  }

  return {
    id: id.trim(),
    tool: tool.trim().slice(0, 80),
    status,
    label: label.trim().slice(0, 80),
    ...(output !== undefined ? { output } : {}),
  };
}

export function parseToolUpdatePayload(data: string): AiToolEvent | null {
  const payload = parseSseJsonPayload(data);
  return normalizeAiToolEvent(payload);
}
