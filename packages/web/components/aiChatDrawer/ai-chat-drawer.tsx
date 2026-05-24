"use client";

import {
  Brain,
  Bot,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Database,
  Globe2,
  LoaderCircle,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Square,
  Wrench,
  X,
} from "lucide-react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Streamdown } from "streamdown";
import type { AiModelConfig } from "@/lib/ai-config";
import styles from "./ai-chat-drawer.module.css";
import {
  createEmptyAiModelConfig,
  hasCompleteAiModelConfig,
  normalizeAiModelConfig,
} from "@/lib/ai-config";
import {
  normalizeAiToolEvent,
  parseToolUpdatePayload,
  type AiToolEvent,
  type AiToolKind,
  type AiToolStatus,
} from "@/lib/ai-stream-events";
import { cn } from "@/lib/utils";
import {
  AiModelSettingsForm,
  readStoredAiModelConfig,
  saveStoredAiModelConfig,
} from "@/components/ai-model-settings";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import useIsDesktop from "@/hooks/useIsDesktop";

type ChatMessageStatus = "loading" | "done" | "stopped" | "error";
type AiReasoningEffort = "low" | "medium" | "high";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: ChatMessageStatus;
  reasoningText?: string;
  toolEvents?: AiToolEvent[];
}

interface AiChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

type AiChatRunState =
  | { status: "idle" }
  | { status: "loading"; sessionId: string; assistantId: string }
  | { status: "stopped"; sessionId: string; assistantId: string }
  | {
      status: "error";
      sessionId: string;
      assistantId: string;
      errorMessage: string;
    };

interface StoredAiChatSessions {
  activeSessionId: string;
  sessions: AiChatSession[];
}

interface ApiChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface AiChatRequestOptions {
  reasoningEffort: AiReasoningEffort;
}

interface AiChatContextValue {
  openAiChat: () => void;
  askAiQuestion: (question: string) => boolean;
  isAiChatLoading: boolean;
  reasoningEffort: AiReasoningEffort;
  setReasoningEffort: (effort: AiReasoningEffort) => void;
}

const AiChatContext = createContext<AiChatContextValue | null>(null);

const SUGGESTED_PROMPTS = [
  "按行业统计 PB 小于 1 的股票数量",
  "列出市值前 20 里 PB 最低的股票",
];
const AI_CHAT_SESSIONS_STORAGE_KEY = "AI_CHAT_SESSIONS_V1";
const EMPTY_SESSION_TITLE = "新会话";
const EMPTY_CHAT_MESSAGES: ChatMessage[] = [];
const MAX_SESSION_TITLE_LENGTH = 28;

function createMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function createSessionTitle(question: string) {
  const normalizedQuestion = question.replace(/\s+/g, " ").trim();

  if (!normalizedQuestion) {
    return EMPTY_SESSION_TITLE;
  }

  if (normalizedQuestion.length <= MAX_SESSION_TITLE_LENGTH) {
    return normalizedQuestion;
  }

  return `${normalizedQuestion.slice(0, MAX_SESSION_TITLE_LENGTH)}...`;
}

function createEmptyAiChatSession({
  id = createMessageId(),
  title = EMPTY_SESSION_TITLE,
  now = Date.now(),
}: {
  id?: string;
  title?: string;
  now?: number;
} = {}): AiChatSession {
  return {
    id,
    title,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function createDefaultStoredAiChatSessions(): StoredAiChatSessions {
  const session = createEmptyAiChatSession();

  return {
    activeSessionId: session.id,
    sessions: [session],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isChatMessageStatus(value: unknown): value is ChatMessageStatus {
  return (
    value === "loading" ||
    value === "done" ||
    value === "stopped" ||
    value === "error"
  );
}

function normalizeStoredChatMessage(value: unknown): ChatMessage | null {
  if (!isRecord(value)) {
    return null;
  }

  const role = value.role;
  const content = value.content;

  if (
    (role !== "user" && role !== "assistant") ||
    typeof content !== "string"
  ) {
    return null;
  }

  const id =
    typeof value.id === "string" && value.id ? value.id : createMessageId();

  if (role === "user") {
    return {
      id,
      role,
      content,
    };
  }

  let status = isChatMessageStatus(value.status) ? value.status : undefined;
  let nextContent = content;
  const reasoningText =
    typeof value.reasoningText === "string" ? value.reasoningText : "";
  const toolEvents = Array.isArray(value.toolEvents)
    ? value.toolEvents.flatMap((toolEvent) => {
        const normalizedToolEvent = normalizeAiToolEvent(toolEvent);
        return normalizedToolEvent ? [normalizedToolEvent] : [];
      })
    : [];

  if (status === "loading") {
    status = "stopped";
    nextContent = content || "已停止。";
  }

  return {
    id,
    role,
    content: nextContent,
    status,
    ...(reasoningText ? { reasoningText } : {}),
    ...(toolEvents.length ? { toolEvents } : {}),
  };
}

function getFirstUserMessageTitle(messages: ChatMessage[]) {
  const firstQuestion = messages.find(
    (message) => message.role === "user" && message.content.trim(),
  );

  return firstQuestion
    ? createSessionTitle(firstQuestion.content)
    : EMPTY_SESSION_TITLE;
}

function normalizeStoredAiChatSession(
  value: unknown,
  usedIds: Set<string>,
): AiChatSession | null {
  if (!isRecord(value)) {
    return null;
  }

  const messages = Array.isArray(value.messages)
    ? value.messages.flatMap((message) => {
        const normalizedMessage = normalizeStoredChatMessage(message);
        return normalizedMessage ? [normalizedMessage] : [];
      })
    : [];
  const now = Date.now();
  const rawId = typeof value.id === "string" && value.id ? value.id : "";
  const id = rawId && !usedIds.has(rawId) ? rawId : createMessageId();
  const rawTitle =
    typeof value.title === "string" && value.title.trim()
      ? value.title.trim()
      : "";
  const createdAt =
    typeof value.createdAt === "number" && Number.isFinite(value.createdAt)
      ? value.createdAt
      : now;
  const updatedAt =
    typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
      ? value.updatedAt
      : createdAt;

  usedIds.add(id);

  return {
    id,
    title: rawTitle || getFirstUserMessageTitle(messages),
    messages,
    createdAt,
    updatedAt,
  };
}

function readStoredAiChatSessions(): StoredAiChatSessions {
  if (typeof window === "undefined") {
    return createDefaultStoredAiChatSessions();
  }

  const rawValue = window.localStorage.getItem(AI_CHAT_SESSIONS_STORAGE_KEY);

  if (!rawValue) {
    return createDefaultStoredAiChatSessions();
  }

  try {
    const payload = JSON.parse(rawValue) as unknown;
    const payloadSessions = Array.isArray(payload)
      ? payload
      : isRecord(payload) && Array.isArray(payload.sessions)
        ? payload.sessions
        : [];
    const usedIds = new Set<string>();
    const sessions = payloadSessions.flatMap((session) => {
      const normalizedSession = normalizeStoredAiChatSession(session, usedIds);
      return normalizedSession ? [normalizedSession] : [];
    });

    if (!sessions.length) {
      return createDefaultStoredAiChatSessions();
    }

    const storedActiveSessionId =
      isRecord(payload) && typeof payload.activeSessionId === "string"
        ? payload.activeSessionId
        : "";
    const activeSessionId = sessions.some(
      (session) => session.id === storedActiveSessionId,
    )
      ? storedActiveSessionId
      : sessions[0].id;

    return {
      activeSessionId,
      sessions,
    };
  } catch {
    return createDefaultStoredAiChatSessions();
  }
}

function saveStoredAiChatSessions(store: StoredAiChatSessions) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      AI_CHAT_SESSIONS_STORAGE_KEY,
      JSON.stringify(store),
    );
  } catch {
    // Ignore storage quota or privacy-mode failures; the chat still works in memory.
  }
}

function updateSessionMessages(
  sessions: AiChatSession[],
  sessionId: string,
  updateMessages: (messages: ChatMessage[]) => ChatMessage[],
) {
  const now = Date.now();

  return sessions.map((session) =>
    session.id === sessionId
      ? {
          ...session,
          messages: updateMessages(session.messages),
          updatedAt: now,
        }
      : session,
  );
}

function appendMessageReasoning(message: ChatMessage, delta: string) {
  const previousReasoningText = message.reasoningText ?? "";
  const separator =
    previousReasoningText && !previousReasoningText.endsWith("\n") ? "\n" : "";

  return {
    ...message,
    reasoningText: `${previousReasoningText}${separator}${delta}`,
    status: "loading" as const,
  };
}

function upsertMessageToolEvent(
  message: ChatMessage,
  toolEvent: AiToolEvent,
) {
  const toolEvents = message.toolEvents ?? [];
  const existingIndex = toolEvents.findIndex((event) => event.id === toolEvent.id);
  const nextToolEvents =
    existingIndex === -1
      ? [...toolEvents, toolEvent]
      : toolEvents.map((event, index) =>
          index === existingIndex ? { ...event, ...toolEvent } : event,
        );

  return {
    ...message,
    toolEvents: nextToolEvents,
    status: "loading" as const,
  };
}

function sessionHasUserQuestion(session: AiChatSession) {
  return session.messages.some(
    (message) => message.role === "user" && message.content.trim(),
  );
}

function getSessionTitleAfterQuestion(
  session: AiChatSession,
  question: string,
) {
  return sessionHasUserQuestion(session)
    ? session.title
    : createSessionTitle(question);
}

async function readErrorMessage(response: Response) {
  const errorText = await response.text();

  try {
    const payload = JSON.parse(errorText) as { error?: unknown };

    if (typeof payload.error === "string" && payload.error.trim()) {
      return payload.error;
    }
  } catch {
    // Fall through to the plain text fallback below.
  }

  if (errorText.trim()) {
    return errorText;
  }

  return `AI 请求失败：${response.status}`;
}

function toApiMessages(messages: ChatMessage[]): ApiChatMessage[] {
  return messages.flatMap<ApiChatMessage>((message) => {
    if (!message.content.trim() || message.status === "error") {
      return [];
    }

    return [
      {
        role: message.role,
        content: message.content.trim(),
      },
    ];
  });
}

function parseSseBlock(block: string) {
  let event = "message";
  const dataLines: string[] = [];

  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(":")) {
      continue;
    }

    const separatorIndex = rawLine.indexOf(":");
    const field =
      separatorIndex === -1 ? rawLine : rawLine.slice(0, separatorIndex);
    let value =
      separatorIndex === -1 ? "" : rawLine.slice(separatorIndex + 1);

    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    if (field === "event") {
      event = value || "message";
      continue;
    }

    if (field === "data") {
      dataLines.push(value);
    }
  }

  return {
    event,
    data: dataLines.join("\n"),
  };
}

function parseSseJsonPayload(data: string) {
  try {
    return JSON.parse(data || "{}") as Record<string, unknown>;
  } catch {
    throw new Error("AI 服务返回了无效的 SSE 数据。");
  }
}

function handleAiChatSseBlock({
  block,
  onDelta,
  onReasoningDelta,
  onToolUpdate,
}: {
  block: string;
  onDelta: (delta: string) => void;
  onReasoningDelta: (delta: string) => void;
  onToolUpdate: (toolEvent: AiToolEvent) => void;
}) {
  const { event, data } = parseSseBlock(block);

  if (event === "done") {
    return true;
  }

  if (event === "delta") {
    const payload = parseSseJsonPayload(data);

    if (typeof payload.text === "string") {
      onDelta(payload.text);
    }

    return false;
  }

  if (event === "reasoning_delta") {
    const payload = parseSseJsonPayload(data);

    if (typeof payload.text === "string") {
      onReasoningDelta(payload.text);
    }

    return false;
  }

  if (event === "tool_update") {
    const toolEvent = parseToolUpdatePayload(data);

    if (toolEvent) {
      onToolUpdate(toolEvent);
    }

    return false;
  }

  if (event === "error") {
    const payload = parseSseJsonPayload(data);
    throw new Error(
      typeof payload.message === "string" && payload.message.trim()
        ? payload.message
        : "AI 问答生成失败。",
    );
  }

  return false;
}

async function streamAiChat({
  config,
  messages,
  options,
  signal,
  onDelta,
  onReasoningDelta,
  onToolUpdate,
}: {
  config: AiModelConfig;
  messages: ApiChatMessage[];
  options: AiChatRequestOptions;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
  onReasoningDelta: (delta: string) => void;
  onToolUpdate: (toolEvent: AiToolEvent) => void;
}) {
  const response = await fetch("/api/ai/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      config,
      messages,
      options,
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  if (!response.body) {
    throw new Error("AI 服务没有返回可读取的流。");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedDone = false;

  while (!receivedDone) {
    const { done, value } = await reader.read();

    if (done) {
      buffer += decoder.decode();

      if (buffer.trim()) {
        receivedDone = handleAiChatSseBlock({
          block: buffer,
          onDelta,
          onReasoningDelta,
          onToolUpdate,
        });
      }

      break;
    }

    buffer += decoder.decode(value, { stream: true });

    while (!receivedDone) {
      const separatorMatch = buffer.match(/\r?\n\r?\n/);

      if (!separatorMatch || separatorMatch.index === undefined) {
        break;
      }

      const block = buffer.slice(0, separatorMatch.index);
      buffer = buffer.slice(separatorMatch.index + separatorMatch[0].length);
      receivedDone = handleAiChatSseBlock({
        block,
        onDelta,
        onReasoningDelta,
        onToolUpdate,
      });
    }
  }
}

function renderToolIcon(tool: AiToolKind, className: string) {
  if (tool === "query_database") {
    return <Database className={className} />;
  }

  if (tool === "web_search") {
    return <Globe2 className={className} />;
  }

  return <Wrench className={className} />;
}

function renderToolStatusIcon({
  status,
  className,
}: {
  status: AiToolStatus;
  className: string;
}) {
  if (status === "completed") {
    return <CheckCircle2 className={className} />;
  }

  if (status === "failed") {
    return <CircleAlert className={className} />;
  }

  return <LoaderCircle className={className} />;
}

function getToolStatusClassName(status: AiToolStatus) {
  if (status === "completed") {
    return "text-emerald-600 dark:text-emerald-400";
  }

  if (status === "failed") {
    return "text-destructive";
  }

  return "text-primary";
}

function formatToolOutput(output: string) {
  try {
    const formattedOutput = JSON.stringify(JSON.parse(output), null, 2);
    return formattedOutput ?? output;
  } catch {
    return output;
  }
}

function ToolEventRow({ toolEvent }: { toolEvent: AiToolEvent }) {
  const output = toolEvent.output;
  const hasOutput = output !== undefined;
  const isActive =
    toolEvent.status === "started" ||
    toolEvent.status === "running" ||
    toolEvent.status === "searching";
  const defaultOutputExpanded = toolEvent.status === "failed" && hasOutput;
  const [outputToggled, setOutputToggled] = useState(false);
  const outputExpanded =
    hasOutput && (outputToggled ? !defaultOutputExpanded : defaultOutputExpanded);
  const formattedOutput = hasOutput ? formatToolOutput(output) : "";

  return (
    <div className="space-y-1.5">
      <div className="flex min-w-0 items-center gap-2">
        {renderToolIcon(toolEvent.tool, "size-3.5 shrink-0")}
        {renderToolStatusIcon({
          status: toolEvent.status,
          className: cn(
            "size-3.5 shrink-0",
            isActive && "animate-spin",
            getToolStatusClassName(toolEvent.status),
          ),
        })}
        <span className="min-w-0 flex-1 truncate">{toolEvent.label}</span>
        {hasOutput ? (
          <button
            type="button"
            className="ml-auto flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-expanded={outputExpanded}
            onClick={() => setOutputToggled((current) => !current)}
          >
            <span>输出</span>
            <ChevronDown
              className={cn(
                "size-3 shrink-0 transition-transform",
                outputExpanded && "rotate-180",
              )}
            />
          </button>
        ) : null}
      </div>

      {hasOutput && outputExpanded ? (
        <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-[11px] leading-5 whitespace-pre-wrap break-words text-foreground">
          <code>{formattedOutput}</code>
        </pre>
      ) : null}
    </div>
  );
}

function MessageProcessPanel({ message }: { message: ChatMessage }) {
  const reasoningText = message.reasoningText?.trim() ?? "";
  const toolEvents = message.toolEvents ?? [];
  const hasProcess = Boolean(reasoningText || toolEvents.length);
  const [expanded, setExpanded] = useState(message.status === "loading");

  if (!hasProcess) {
    return null;
  }

  return (
    <div className="mb-3 border-b pb-3 text-xs text-muted-foreground">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left font-medium text-foreground"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        <Brain className="size-3.5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate">思考与工具</span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            expanded && "rotate-180",
          )}
        />
      </button>

      {expanded ? (
        <div className="mt-2 space-y-2">
          {reasoningText ? (
            <p className="border-l border-primary/30 pl-2 whitespace-pre-wrap">
              {reasoningText}
            </p>
          ) : null}

          {toolEvents.length ? (
            <div className="space-y-1.5">
              {toolEvents.map((toolEvent) => (
                <ToolEventRow key={toolEvent.id} toolEvent={toolEvent} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";
  const isLoading = message.status === "loading" && !message.content;
  const streamdownControls = {
    code: true,
    table: {
      copy: true,
      download: true,
      fullscreen: false,
    },
  } as const;

  return (
    <div className={cn("flex", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[88%] rounded-lg px-3 py-2 text-sm leading-7 select-text",
          isUser
            ? "bg-primary text-primary-foreground"
            : "border bg-background text-foreground",
          message.status === "error" &&
            "border-destructive/30 bg-destructive/10",
        )}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <>
            <MessageProcessPanel message={message} />
            {isLoading ? (
              <div className="flex items-center gap-2 text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" />
                ...
              </div>
            ) : (
              <Streamdown
                animated={message.status === "loading"}
                className="flex flex-col gap-3 leading-7 select-text [&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline"
                controls={streamdownControls}
                isAnimating={message.status === "loading"}
              >
                {message.content}
              </Streamdown>
            )}
          </>
        )}

        {message.status === "stopped" ? (
          <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">
            已停止，当前内容已保留。
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function useAiChat() {
  const context = useContext(AiChatContext);

  if (!context) {
    throw new Error("useAiChat must be used within AiChatProvider.");
  }

  return context;
}

export function AiChatComposer({
  value,
  onValueChange,
  disabled,
  onSubmit,
  isLoading = false,
  onStop,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  disabled: boolean;
  onSubmit: () => void;
  isLoading?: boolean;
  onStop?: () => void;
  className?: string;
}) {
  const { reasoningEffort, setReasoningEffort } = useAiChat();
  const canSubmit = Boolean(value.trim()) && !disabled && !isLoading;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (canSubmit) {
      onSubmit();
    }
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    event.preventDefault();

    if (canSubmit) {
      onSubmit();
    }
  };

  return (
    <form className={cn("w-full", className)} onSubmit={handleSubmit}>
      <div
        className={cn(
          styles.composerGlow,
          "relative isolate w-full rounded-lg p-px",
          "bg-[conic-gradient(from_var(--ai-chat-composer-border-angle),oklch(0.68_0.2_28),oklch(0.74_0.16_160),oklch(0.66_0.2_254),oklch(0.72_0.19_332),oklch(0.68_0.2_28))]",
          "before:pointer-events-none before:absolute before:-inset-1 before:-z-10 before:rounded-[inherit] before:[background:inherit] before:opacity-[0.28] before:blur-2xl before:content-['']",
          "data-[disabled=true]:bg-input data-[disabled=true]:before:opacity-0",
        )}
        data-disabled={disabled ? "true" : undefined}
      >
        <InputGroup
          data-disabled={disabled ? "true" : undefined}
          className="relative z-10 rounded-[calc(var(--radius)-1px)] border-transparent bg-background shadow-xs dark:bg-background"
        >
          <InputGroupTextarea
            value={value}
            onChange={(event) => onValueChange(event.target.value)}
            onKeyDown={handleTextareaKeyDown}
            placeholder="问 AI：按行业统计 PB 小于 1 的股票数量"
            disabled={disabled}
            className="max-h-36 min-h-20"
          />
          <InputGroupAddon
            align="block-end"
            className="cursor-default flex-wrap justify-between gap-2 border-t pt-2"
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <div
                className="flex h-7 shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground data-[disabled=true]:opacity-50"
                data-disabled={disabled ? "true" : undefined}
              >
                <Brain className="size-3.5" />
                <span>思考强度</span>
              </div>
              <Select
                value={reasoningEffort}
                disabled={disabled}
                onValueChange={(nextEffort) =>
                  setReasoningEffort(nextEffort as AiReasoningEffort)
                }
              >
                <SelectTrigger
                  size="sm"
                  className="h-7 w-[5.75rem] text-xs"
                  aria-label="思考程度"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="low">low</SelectItem>
                    <SelectItem value="medium">medium</SelectItem>
                    <SelectItem value="high">high</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="ml-auto flex shrink-0 items-center">
              {isLoading && onStop ? (
                <InputGroupButton
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={onStop}
                >
                  <Square data-icon="inline-start" />
                </InputGroupButton>
              ) : (
                <InputGroupButton type="submit" size="sm" disabled={!canSubmit}>
                  <Send data-icon="inline-start" />
                </InputGroupButton>
              )}
            </div>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </form>
  );
}

export function AiChatProvider({ children }: { children: ReactNode }) {
  const isDesktop = useIsDesktop();
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const configRef = useRef<AiModelConfig>(createEmptyAiModelConfig());
  const lastFailedRequestRef = useRef<{
    sessionId: string;
    assistantId: string;
    messages: ApiChatMessage[];
    options: AiChatRequestOptions;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pendingQuestionAfterSave, setPendingQuestionAfterSave] = useState<{
    question: string;
    sessionId: string;
  } | null>(null);
  const [config, setConfig] = useState<AiModelConfig>(() =>
    createEmptyAiModelConfig(),
  );
  const [draftConfig, setDraftConfig] = useState<AiModelConfig>(() =>
    createEmptyAiModelConfig(),
  );
  const [formError, setFormError] = useState("");
  const [storedSessionsReady, setStoredSessionsReady] = useState(false);
  const [sessions, setSessions] = useState<AiChatSession[]>(() => {
    const session = createEmptyAiChatSession();
    return [session];
  });
  const [activeSessionId, setActiveSessionId] = useState(() => sessions[0].id);
  const [input, setInput] = useState("");
  const [reasoningEffort, setReasoningEffort] =
    useState<AiReasoningEffort>("medium");
  const [runState, setRunState] = useState<AiChatRunState>({
    status: "idle",
  });
  const isConfigured = hasCompleteAiModelConfig(config);
  const isLoading = runState.status === "loading";
  const activeSession = useMemo(
    () =>
      sessions.find((session) => session.id === activeSessionId) ?? sessions[0],
    [activeSessionId, sessions],
  );
  const messages = activeSession?.messages ?? EMPTY_CHAT_MESSAGES;
  const activeRunState =
    runState.status !== "idle" && runState.sessionId === activeSession?.id
      ? runState
      : null;
  const activeStatus = activeRunState?.status ?? "idle";
  const activeErrorMessage =
    activeRunState?.status === "error" ? activeRunState.errorMessage : "";
  const isOnlyEmptySession =
    sessions.length === 1 && sessions[0].messages.length === 0;
  const isDeleteSessionDisabled = isOnlyEmptySession;

  const syncStoredConfig = useCallback(() => {
    const storedConfig = readStoredAiModelConfig();

    setConfig(storedConfig);
    configRef.current = storedConfig;
    setDraftConfig(storedConfig);
  }, []);

  useEffect(() => {
    syncStoredConfig();
  }, [syncStoredConfig]);

  useEffect(() => {
    const storedSessions = readStoredAiChatSessions();

    setSessions(storedSessions.sessions);
    setActiveSessionId(storedSessions.activeSessionId);
    setStoredSessionsReady(true);
  }, []);

  useEffect(() => {
    if (!storedSessionsReady) {
      return;
    }

    saveStoredAiChatSessions({
      activeSessionId: activeSession?.id ?? activeSessionId,
      sessions,
    });
  }, [activeSession?.id, activeSessionId, sessions, storedSessionsReady]);

  useEffect(() => {
    if (!activeSession && sessions[0]) {
      setActiveSessionId(sessions[0].id);
    }
  }, [activeSession, sessions]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const getRequestOptions = useCallback(
    (): AiChatRequestOptions => ({
      reasoningEffort,
    }),
    [reasoningEffort],
  );

  const runChatRequest = useCallback(
    async (
      sessionId: string,
      requestMessages: ApiChatMessage[],
      assistantId: string,
      options: AiChatRequestOptions,
    ) => {
      const normalizedConfig = normalizeAiModelConfig(configRef.current);

      if (!hasCompleteAiModelConfig(normalizedConfig)) {
        setDraftConfig(configRef.current);
        setFormError("");
        setSettingsOpen(true);
        return;
      }

      abortControllerRef.current?.abort();

      const abortController = new AbortController();
      abortControllerRef.current = abortController;
      lastFailedRequestRef.current = {
        sessionId,
        assistantId,
        messages: requestMessages,
        options,
      };
      setRunState({ status: "loading", sessionId, assistantId });
      setSessions((current) =>
        updateSessionMessages(current, sessionId, (currentMessages) =>
          currentMessages.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: "",
                  reasoningText: "",
                  toolEvents: [],
                  status: "loading",
                }
              : message,
          ),
        ),
      );

      try {
        await streamAiChat({
          config: normalizedConfig,
          messages: requestMessages,
          options,
          signal: abortController.signal,
          onDelta: (delta) => {
            setSessions((current) =>
              updateSessionMessages(current, sessionId, (currentMessages) =>
                currentMessages.map((message) =>
                  message.id === assistantId
                    ? {
                        ...message,
                        content: `${message.content}${delta}`,
                        status: "loading",
                      }
                    : message,
                ),
              ),
            );
          },
          onReasoningDelta: (delta) => {
            setSessions((current) =>
              updateSessionMessages(current, sessionId, (currentMessages) =>
                currentMessages.map((message) =>
                  message.id === assistantId
                    ? appendMessageReasoning(message, delta)
                    : message,
                ),
              ),
            );
          },
          onToolUpdate: (toolEvent) => {
            setSessions((current) =>
              updateSessionMessages(current, sessionId, (currentMessages) =>
                currentMessages.map((message) =>
                  message.id === assistantId
                    ? upsertMessageToolEvent(message, toolEvent)
                    : message,
                ),
              ),
            );
          },
        });

        setSessions((current) =>
          updateSessionMessages(current, sessionId, (currentMessages) =>
            currentMessages.map((message) =>
              message.id === assistantId
                ? { ...message, status: "done" }
                : message,
            ),
          ),
        );
        lastFailedRequestRef.current = null;
        setRunState((current) =>
          current.status === "loading" && current.assistantId === assistantId
            ? { status: "idle" }
            : current,
        );
      } catch (error) {
        if (abortController.signal.aborted) {
          return;
        }

        const nextErrorMessage =
          error instanceof Error ? error.message : "AI 问答生成失败。";

        setRunState({
          status: "error",
          sessionId,
          assistantId,
          errorMessage: nextErrorMessage,
        });
        setSessions((current) =>
          updateSessionMessages(current, sessionId, (currentMessages) =>
            currentMessages.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    content: nextErrorMessage,
                    status: "error",
                  }
                : message,
            ),
          ),
        );
      } finally {
        if (abortControllerRef.current === abortController) {
          abortControllerRef.current = null;
        }
      }
    },
    [],
  );

  const startQuestion = useCallback(
    (
      question: string,
      configOverride?: AiModelConfig,
      targetSessionId = activeSession?.id,
    ) => {
      const trimmedQuestion = question.trim();
      const nextConfig = configOverride ?? configRef.current;
      const normalizedConfig = normalizeAiModelConfig(nextConfig);
      const sessionId = targetSessionId ?? createMessageId();
      const existingSession = sessions.find(
        (session) => session.id === sessionId,
      );
      const existingMessages = existingSession?.messages ?? [];

      if (!trimmedQuestion || isLoading) {
        return false;
      }

      setActiveSessionId(sessionId);

      if (!hasCompleteAiModelConfig(normalizedConfig)) {
        const now = Date.now();

        setSessions((current) =>
          current.some((session) => session.id === sessionId)
            ? current
            : [
                ...current,
                createEmptyAiChatSession({
                  id: sessionId,
                  title: createSessionTitle(trimmedQuestion),
                  now,
                }),
              ],
        );
        setDraftConfig(nextConfig);
        setFormError("");
        setPendingQuestionAfterSave({
          question: trimmedQuestion,
          sessionId,
        });
        setSettingsOpen(true);
        return true;
      }

      const userMessage: ChatMessage = {
        id: createMessageId(),
        role: "user",
        content: trimmedQuestion,
      };
      const assistantId = createMessageId();
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        status: "loading",
      };
      const requestMessages = toApiMessages([...existingMessages, userMessage]);
      const requestOptions = getRequestOptions();
      const now = Date.now();

      setInput("");
      setSessions((current) => {
        let sessionExists = false;
        const nextSessions = current.map((session) => {
          if (session.id !== sessionId) {
            return session;
          }

          sessionExists = true;

          return {
            ...session,
            title: getSessionTitleAfterQuestion(session, trimmedQuestion),
            messages: [...session.messages, userMessage, assistantMessage],
            updatedAt: now,
          };
        });

        if (sessionExists) {
          return nextSessions;
        }

        return [
          ...nextSessions,
          {
            id: sessionId,
            title: createSessionTitle(trimmedQuestion),
            messages: [userMessage, assistantMessage],
            createdAt: now,
            updatedAt: now,
          },
        ];
      });
      void runChatRequest(
        sessionId,
        requestMessages,
        assistantId,
        requestOptions,
      );
      return true;
    },
    [activeSession?.id, getRequestOptions, isLoading, runChatRequest, sessions],
  );

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);

    if (nextOpen) {
      syncStoredConfig();
    }
  };

  const openAiChat = useCallback(() => {
    setOpen(true);
    syncStoredConfig();
  }, [syncStoredConfig]);

  const askAiQuestion = useCallback(
    (question: string) => {
      const trimmedQuestion = question.trim();

      if (!trimmedQuestion || isLoading) {
        return false;
      }

      const sessionId = createMessageId();

      setOpen(true);
      syncStoredConfig();
      startQuestion(trimmedQuestion, undefined, sessionId);
      return true;
    },
    [isLoading, startQuestion, syncStoredConfig],
  );

  const handleCreateSession = () => {
    const nextSession = createEmptyAiChatSession();

    setSessions((current) => [...current, nextSession]);
    setActiveSessionId(nextSession.id);
    setInput("");
  };

  const handleDeleteSession = (deletedSessionId: string) => {
    if (isDeleteSessionDisabled) {
      return;
    }

    const deletedIndex = sessions.findIndex(
      (session) => session.id === deletedSessionId,
    );

    if (deletedIndex === -1) {
      return;
    }

    const remainingSessions = sessions.filter(
      (session) => session.id !== deletedSessionId,
    );
    const nextSessions = remainingSessions.length
      ? remainingSessions
      : [createEmptyAiChatSession()];
    const fallbackIndex = Math.min(deletedIndex, nextSessions.length - 1);
    const shouldMoveActiveSession =
      activeSessionId === deletedSessionId ||
      !nextSessions.some((session) => session.id === activeSessionId);
    const nextActiveSessionId = shouldMoveActiveSession
      ? nextSessions[fallbackIndex].id
      : activeSessionId;

    if (
      runState.status === "loading" &&
      runState.sessionId === deletedSessionId
    ) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }

    setSessions(nextSessions);
    setActiveSessionId(nextActiveSessionId);

    if (shouldMoveActiveSession) {
      setInput("");
    }

    if (lastFailedRequestRef.current?.sessionId === deletedSessionId) {
      lastFailedRequestRef.current = null;
    }

    setRunState((current) =>
      current.status !== "idle" && current.sessionId === deletedSessionId
        ? { status: "idle" }
        : current,
    );
  };

  const handleOpenSettings = () => {
    setDraftConfig(configRef.current);
    setFormError("");
    setPendingQuestionAfterSave(null);
    setSettingsOpen(true);
  };

  const handleSettingsOpenChange = (nextOpen: boolean) => {
    setSettingsOpen(nextOpen);

    if (!nextOpen) {
      setFormError("");
      setPendingQuestionAfterSave(null);
    }
  };

  const handleSettingsSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const nextConfig = normalizeAiModelConfig(draftConfig);

    if (!hasCompleteAiModelConfig(nextConfig)) {
      setFormError("请填写 API_KEY、MODEL_NAME 和 BASE_URL。");
      return;
    }

    const pendingQuestion = pendingQuestionAfterSave;

    saveStoredAiModelConfig(nextConfig);
    configRef.current = nextConfig;
    setConfig(nextConfig);
    setDraftConfig(nextConfig);
    setFormError("");
    setPendingQuestionAfterSave(null);
    setSettingsOpen(false);

    if (pendingQuestion) {
      startQuestion(
        pendingQuestion.question,
        nextConfig,
        pendingQuestion.sessionId,
      );
    }
  };

  const handleStop = () => {
    if (
      runState.status !== "loading" ||
      runState.sessionId !== activeSession?.id
    ) {
      return;
    }

    const { assistantId, sessionId } = runState;

    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    lastFailedRequestRef.current = null;
    setRunState({ status: "stopped", sessionId, assistantId });
    setSessions((current) =>
      updateSessionMessages(current, sessionId, (currentMessages) =>
        currentMessages.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                content: message.content || "已停止。",
                status: "stopped",
              }
            : message,
        ),
      ),
    );
  };

  const handleRetry = () => {
    const failedRequest = lastFailedRequestRef.current;

    if (
      !failedRequest ||
      failedRequest.sessionId !== activeSession?.id ||
      isLoading
    ) {
      return;
    }

    void runChatRequest(
      failedRequest.sessionId,
      failedRequest.messages,
      failedRequest.assistantId,
      failedRequest.options,
    );
  };

  const contextValue = useMemo(
    () => ({
      openAiChat,
      askAiQuestion,
      isAiChatLoading: isLoading,
      reasoningEffort,
      setReasoningEffort,
    }),
    [
      askAiQuestion,
      isLoading,
      openAiChat,
      reasoningEffort,
    ],
  );

  const settingsForm = (
    <AiModelSettingsForm
      draftConfig={draftConfig}
      formError={formError}
      submitLabel={pendingQuestionAfterSave ? "保存并发送" : "保存"}
      onDraftConfigChange={setDraftConfig}
      onSubmit={handleSettingsSubmit}
      onCancel={() => handleSettingsOpenChange(false)}
    />
  );

  const chatContent = (
    <>
      <DrawerHeader className="border-b">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/40">
              <Bot className="size-4" />
            </span>
            <div className="min-w-0 text-left">
              <DrawerTitle>AI 问答</DrawerTitle>
              <p className="truncate text-xs text-muted-foreground">
                {isConfigured
                  ? `${config.modelName} · ${config.baseUrl}`
                  : "需要先填写模型配置"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="AI 问答设置"
              onClick={handleOpenSettings}
            >
              <Settings />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="关闭 AI 问答"
              onClick={() => handleOpenChange(false)}
            >
              <X />
            </Button>
          </div>
        </div>
        <div className="mt-3 flex min-w-0 items-center gap-2">
          <Tabs
            value={activeSession?.id ?? ""}
            onValueChange={setActiveSessionId}
            className="min-w-0 flex-1 overflow-hidden"
          >
            <TabsList
              className="h-8 max-w-full justify-start gap-1 overflow-hidden p-0"
              aria-label="AI 会话标签"
            >
              {sessions.map((session) => (
                <div key={session.id} className="relative w-40 flex-none">
                  <TabsTrigger
                    value={session.id}
                    className="h-8 w-full flex-none justify-start rounded-md border bg-muted/40 px-2 pr-8 text-left data-active:bg-background"
                    title={session.title}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {session.title}
                    </span>
                  </TabsTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="absolute top-1/2 right-1 -translate-y-1/2 opacity-70 hover:opacity-100"
                    aria-label={`删除 AI 会话：${session.title}`}
                    disabled={isDeleteSessionDisabled}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleDeleteSession(session.id);
                    }}
                  >
                    <X />
                  </Button>
                </div>
              ))}
            </TabsList>
          </Tabs>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="新建 AI 会话"
            onClick={handleCreateSession}
          >
            <Plus />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="查看全部 AI 会话"
              >
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuGroup>
                {sessions.map((session) => (
                  <DropdownMenuItem
                    key={session.id}
                    aria-current={
                      session.id === activeSession?.id ? "true" : undefined
                    }
                    className={cn(
                      "min-w-0",
                      session.id === activeSession?.id &&
                        "bg-accent text-accent-foreground",
                    )}
                    onSelect={() => setActiveSessionId(session.id)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {session.title}
                    </span>
                    {session.id === activeSession?.id ? (
                      <span className="text-xs text-muted-foreground">
                        当前
                      </span>
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <DrawerDescription className="sr-only">
          港股估值和财报数据问答
        </DrawerDescription>
      </DrawerHeader>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 select-text">
          {messages.length ? (
            <div className="flex flex-col gap-3">
              {messages.map((message) => (
                <MessageBubble key={message.id} message={message} />
              ))}
              <div ref={messagesEndRef} />
            </div>
          ) : (
            <div className="flex h-full min-h-72 flex-col justify-center gap-4 text-center">
              <div className="mx-auto flex size-10 items-center justify-center rounded-lg border bg-muted/40">
                <Sparkles className="size-5" />
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <Button
                    key={prompt}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isLoading}
                    onClick={() => startQuestion(prompt)}
                  >
                    {prompt}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>

        {activeStatus === "error" ? (
          <div className="border-t px-4 py-3">
            <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2">
              <p className="min-w-0 flex-1 truncate text-sm text-destructive">
                {activeErrorMessage}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRetry}
              >
                <RefreshCw data-icon="inline-start" />
                重试
              </Button>
            </div>
          </div>
        ) : null}

        <AiChatComposer
          value={input}
          onValueChange={setInput}
          disabled={isLoading}
          onSubmit={() => startQuestion(input)}
          isLoading={activeStatus === "loading"}
          onStop={handleStop}
          className="border-t p-3"
        />
      </div>
    </>
  );

  const settingsLayer = isDesktop ? (
    <Dialog open={settingsOpen} onOpenChange={handleSettingsOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>AI 问答设置</DialogTitle>
          <DialogDescription>
            配置会保存在当前浏览器的 localStorage 中。
          </DialogDescription>
        </DialogHeader>
        {settingsForm}
      </DialogContent>
    </Dialog>
  ) : (
    <Drawer
      open={settingsOpen}
      onOpenChange={handleSettingsOpenChange}
      handleOnly
    >
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>AI 问答设置</DrawerTitle>
          <DrawerDescription>
            配置会保存在当前浏览器的 localStorage 中。
          </DrawerDescription>
        </DrawerHeader>
        <div className="px-4 pb-4 select-text">{settingsForm}</div>
      </DrawerContent>
    </Drawer>
  );

  return (
    <AiChatContext.Provider value={contextValue}>
      {children}
      <Drawer
        open={open}
        onOpenChange={handleOpenChange}
        direction={isDesktop ? "right" : "bottom"}
        dismissible={!isDesktop}
        handleOnly
      >
        {isDesktop ? (
          <DrawerContent
            className="h-full max-h-none bg-transparent shadow-none"
            style={{ width: "100vw", maxWidth: "none", borderLeftWidth: 0 }}
          >
            <ResizablePanelGroup
              orientation="horizontal"
              className="h-full w-full"
            >
              <ResizablePanel
                id="ai-chat-drawer-spacer"
                minSize="0px"
                className="min-w-0"
              >
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  className="h-full w-[calc(100%-1.5rem)] cursor-default bg-transparent"
                  onClick={() => handleOpenChange(false)}
                />
              </ResizablePanel>
              <ResizableHandle
                withHandle
                aria-label="调整 AI 问答宽度"
                className="z-10 w-4 cursor-col-resize bg-transparent after:w-5 hover:bg-border/50 focus-visible:bg-border/50"
              />
              <ResizablePanel
                id="ai-chat-drawer-panel"
                defaultSize="40rem"
                minSize="28rem"
                maxSize="88vw"
                groupResizeBehavior="preserve-pixel-size"
                className="min-w-0"
              >
                <div className="flex h-full min-w-0 flex-col rounded-l-xl border-l bg-popover text-popover-foreground shadow-xl">
                  {chatContent}
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </DrawerContent>
        ) : (
          <DrawerContent className="h-[88vh] max-h-[88vh]">
            {chatContent}
          </DrawerContent>
        )}
      </Drawer>

      {settingsLayer}
    </AiChatContext.Provider>
  );
}

export function AiChatDrawer() {
  const { openAiChat } = useAiChat();

  return (
    <Button type="button" variant="ghost" size="sm" onClick={openAiChat}>
      <Sparkles data-icon="inline-start" />
      AI
    </Button>
  );
}
