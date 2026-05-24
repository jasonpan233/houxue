import "server-only";

import type {
  ResponseStreamEvent,
  WebSearchTool,
} from "openai/resources/responses/responses";

type WebSearchToolEventType =
  | "response.web_search_call.in_progress"
  | "response.web_search_call.searching"
  | "response.web_search_call.completed";

type WebSearchToolEvent = Extract<
  ResponseStreamEvent,
  { type: WebSearchToolEventType }
>;

const WEB_SEARCH_TOOL_UPDATE_BY_EVENT_TYPE = {
  "response.web_search_call.in_progress": {
    status: "started",
    label: "准备联网搜索",
  },
  "response.web_search_call.searching": {
    status: "searching",
    label: "正在联网搜索",
  },
  "response.web_search_call.completed": {
    status: "completed",
    label: "联网搜索完成",
  },
} satisfies Record<
  WebSearchToolEventType,
  { status: "started" | "searching" | "completed"; label: string }
>;

export function createWebSearchTool(): WebSearchTool {
  return {
    type: "web_search",
    search_context_size: "medium",
  };
}

export function isWebSearchToolEvent(
  event: ResponseStreamEvent,
): event is WebSearchToolEvent {
  return event.type in WEB_SEARCH_TOOL_UPDATE_BY_EVENT_TYPE;
}

export function getWebSearchToolUpdate(event: WebSearchToolEvent) {
  const update = WEB_SEARCH_TOOL_UPDATE_BY_EVENT_TYPE[event.type];

  return {
    tool: "web_search",
    status: update.status,
    label: update.label,
  };
}
