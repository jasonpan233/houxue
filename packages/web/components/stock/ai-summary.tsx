'use client';

import { LoaderCircle, Play, Settings, Sparkles, Square } from 'lucide-react';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Streamdown } from 'streamdown';
import type { AiModelConfig } from '@/lib/ai-config';
import {
  createEmptyAiModelConfig,
  hasCompleteAiModelConfig,
  normalizeAiModelConfig,
} from '@/lib/ai-config';
import { parseToolUpdatePayload } from '@/lib/ai-stream-events';
import {
  AiModelSettingsForm,
  readStoredAiModelConfig,
  saveStoredAiModelConfig,
} from '@/components/ai-model-settings';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import useIsDesktop from '@/hooks/useIsDesktop';

type SummaryStatus = 'idle' | 'loading' | 'done' | 'stopped' | 'error';

interface AiSummaryProps {
  stockCode: string;
}

async function readErrorMessage(response: Response) {
  const errorText = await response.text();

  try {
    const payload = JSON.parse(errorText) as { error?: unknown };

    if (typeof payload.error === 'string' && payload.error.trim()) {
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

function parseSseBlock(block: string) {
  let event = 'message';
  const dataLines: string[] = [];

  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(':')) {
      continue;
    }

    const separatorIndex = rawLine.indexOf(':');
    const field =
      separatorIndex === -1 ? rawLine : rawLine.slice(0, separatorIndex);
    let value =
      separatorIndex === -1 ? '' : rawLine.slice(separatorIndex + 1);

    if (value.startsWith(' ')) {
      value = value.slice(1);
    }

    if (field === 'event') {
      event = value || 'message';
      continue;
    }

    if (field === 'data') {
      dataLines.push(value);
    }
  }

  return {
    event,
    data: dataLines.join('\n'),
  };
}

function parseSseJsonPayload(data: string) {
  try {
    return JSON.parse(data || '{}') as Record<string, unknown>;
  } catch {
    throw new Error('AI 服务返回了无效的 SSE 数据。');
  }
}

function handleAiSummarySseBlock({
  block,
  onDelta,
  onProcessMessage,
}: {
  block: string;
  onDelta: (delta: string) => void;
  onProcessMessage: (message: string) => void;
}) {
  const { event, data } = parseSseBlock(block);

  if (event === 'done') {
    return true;
  }

  if (event === 'delta') {
    const payload = parseSseJsonPayload(data);

    if (typeof payload.text === 'string') {
      onDelta(payload.text);
    }

    return false;
  }

  if (event === 'reasoning_delta') {
    const payload = parseSseJsonPayload(data);

    if (typeof payload.text === 'string' && payload.text.trim()) {
      onProcessMessage(payload.text.trim());
    }

    return false;
  }

  if (event === 'tool_update') {
    const toolEvent = parseToolUpdatePayload(data);

    if (toolEvent) {
      onProcessMessage(toolEvent.label);
    }

    return false;
  }

  if (event === 'error') {
    const payload = parseSseJsonPayload(data);
    throw new Error(
      typeof payload.message === 'string' && payload.message.trim()
        ? payload.message
        : 'AI 总结生成失败。',
    );
  }

  return false;
}

async function streamAiSummary({
  config,
  stockCode,
  signal,
  onDelta,
  onProcessMessage,
}: {
  config: AiModelConfig;
  stockCode: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
  onProcessMessage: (message: string) => void;
}) {
  const response = await fetch('/api/stock/ai-summary', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      config,
      stockCode,
    }),
    signal,
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  if (!response.body) {
    throw new Error('AI 服务没有返回可读取的流。');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedDone = false;

  while (!receivedDone) {
    const { done, value } = await reader.read();

    if (done) {
      buffer += decoder.decode();

      if (buffer.trim()) {
        receivedDone = handleAiSummarySseBlock({
          block: buffer,
          onDelta,
          onProcessMessage,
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
      receivedDone = handleAiSummarySseBlock({
        block,
        onDelta,
        onProcessMessage,
      });
    }
  }
}

export function AiSummary({ stockCode }: AiSummaryProps) {
  const isDesktop = useIsDesktop();
  const abortControllerRef = useRef<AbortController | null>(null);
  const configRef = useRef<AiModelConfig>(createEmptyAiModelConfig());
  const [config, setConfig] = useState<AiModelConfig>(() =>
    createEmptyAiModelConfig(),
  );
  const [draftConfig, setDraftConfig] = useState<AiModelConfig>(() =>
    createEmptyAiModelConfig(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shouldGenerateAfterSave, setShouldGenerateAfterSave] = useState(false);
  const [formError, setFormError] = useState('');
  const [summary, setSummary] = useState('');
  const [processMessage, setProcessMessage] = useState('');
  const [status, setStatus] = useState<SummaryStatus>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const isGenerating = status === 'loading';
  const isConfigured = hasCompleteAiModelConfig(config);
  const loadingMessage =
    processMessage || '正在查询年报、联网搜索并整理分析...';
  const streamdownControls = {
    code: true,
    table: {
      copy: true,
      download: true,
      fullscreen: false,
    },
  } as const;

  const generateSummary = useCallback(
    async (nextConfig = configRef.current) => {
      const normalizedConfig = normalizeAiModelConfig(nextConfig);

      if (!hasCompleteAiModelConfig(normalizedConfig)) {
        setDraftConfig(nextConfig);
        setFormError('');
        setShouldGenerateAfterSave(true);
        setSettingsOpen(true);
        return;
      }

      abortControllerRef.current?.abort();

      const abortController = new AbortController();
      abortControllerRef.current = abortController;
      setStatus('loading');
      setErrorMessage('');
      setSummary('');
      setProcessMessage('准备查询数据库和联网信息...');

      try {
        await streamAiSummary({
          config: normalizedConfig,
          stockCode,
          signal: abortController.signal,
          onDelta: (delta) => {
            setSummary((current) => `${current}${delta}`);
          },
          onProcessMessage: setProcessMessage,
        });

        setStatus('done');
        setProcessMessage('');
      } catch (error) {
        if (abortController.signal.aborted) {
          return;
        }

        setStatus('error');
        setProcessMessage('');
        setErrorMessage(
          error instanceof Error ? error.message : 'AI 总结生成失败。',
        );
      } finally {
        if (abortControllerRef.current === abortController) {
          abortControllerRef.current = null;
        }
      }
    },
    [stockCode],
  );

  useEffect(() => {
    const storedConfig = readStoredAiModelConfig();

    setConfig(storedConfig);
    configRef.current = storedConfig;
    setDraftConfig(storedConfig);
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleOpenSettings = () => {
    setDraftConfig(config);
    setFormError('');
    setShouldGenerateAfterSave(false);
    setSettingsOpen(true);
  };

  const handleSettingsOpenChange = (open: boolean) => {
    setSettingsOpen(open);

    if (!open) {
      setFormError('');
      setShouldGenerateAfterSave(false);
    }
  };

  const handleStartOrStop = () => {
    if (isGenerating) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setErrorMessage('');
      setProcessMessage('');
      setStatus('stopped');
      return;
    }

    void generateSummary();
  };

  const handleSettingsSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const nextConfig = normalizeAiModelConfig(draftConfig);

    if (!hasCompleteAiModelConfig(nextConfig)) {
      setFormError('请填写 API_KEY、MODEL_NAME 和 BASE_URL。');
      return;
    }

    const shouldStart = shouldGenerateAfterSave;

    saveStoredAiModelConfig(nextConfig);
    configRef.current = nextConfig;
    setConfig(nextConfig);
    setDraftConfig(nextConfig);
    setFormError('');
    setSettingsOpen(false);
    setShouldGenerateAfterSave(false);

    if (shouldStart) {
      void generateSummary(nextConfig);
    }
  };

  const settingsForm = (
    <AiModelSettingsForm
      draftConfig={draftConfig}
      formError={formError}
      submitLabel={shouldGenerateAfterSave ? '保存并开始' : '保存'}
      onDraftConfigChange={setDraftConfig}
      onSubmit={handleSettingsSubmit}
      onCancel={() => handleSettingsOpenChange(false)}
    />
  );

  const settingsLayer = isDesktop ? (
    <Dialog open={settingsOpen} onOpenChange={handleSettingsOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>AI 总结设置</DialogTitle>
          <DialogDescription>
            配置会保存在当前浏览器的 localStorage 中。
          </DialogDescription>
        </DialogHeader>
        {settingsForm}
      </DialogContent>
    </Dialog>
  ) : (
    <Drawer open={settingsOpen} onOpenChange={handleSettingsOpenChange}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>AI 总结设置</DrawerTitle>
          <DrawerDescription>
            配置会保存在当前浏览器的 localStorage 中。
          </DrawerDescription>
        </DrawerHeader>
        <div className="px-4 pb-4">{settingsForm}</div>
      </DrawerContent>
    </Drawer>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/40">
            <Sparkles className="size-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">AI 总结</h3>
            <p className="truncate text-xs text-muted-foreground">
              {isConfigured
                ? `${config.modelName} · ${config.baseUrl}`
                : '需要先填写模型配置'}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleOpenSettings}
          >
            <Settings data-icon="inline-start" />
            设置
          </Button>
          <Button
            type="button"
            size="sm"
            variant={isGenerating ? 'destructive' : 'default'}
            onClick={handleStartOrStop}
          >
            {isGenerating ? (
              <Square data-icon="inline-start" />
            ) : (
              <Play data-icon="inline-start" />
            )}
            {isGenerating ? '结束' : '开始分析'}
          </Button>
        </div>
      </div>

      {!isConfigured ? (
        <div className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-md border border-dashed px-4 py-8 text-center">
          <p className="text-sm text-muted-foreground">
            填写 API_KEY、MODEL_NAME 和 BASE_URL 后即可生成总结。
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleOpenSettings}
          >
            <Settings data-icon="inline-start" />
            打开设置
          </Button>
        </div>
      ) : (
        <div className="min-h-64 rounded-md border bg-background p-4">
          {isGenerating && !summary ? (
            <div className="flex min-h-52 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              <span>{loadingMessage}</span>
            </div>
          ) : null}

          {isGenerating && summary ? (
            <div className="mb-4 flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              <span>{loadingMessage}</span>
            </div>
          ) : null}

          {!isGenerating && !summary && status !== 'error' ? (
            <div className="flex min-h-52 items-center justify-center text-sm text-muted-foreground">
              {status === 'stopped' ? '已结束，未生成内容。' : '尚未生成总结。'}
            </div>
          ) : null}

          {summary ? (
            <Streamdown
              animated
              className="flex flex-col gap-4 text-sm leading-7"
              controls={streamdownControls}
              isAnimating={isGenerating}
            >
              {summary}
            </Streamdown>
          ) : null}

          {status === 'stopped' && summary ? (
            <p className="mt-4 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
              已结束，当前内容已保留。
            </p>
          ) : null}

          {status === 'error' ? (
            <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-6 text-center">
              <p className="max-w-xl text-sm text-muted-foreground">
                {errorMessage}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void generateSummary()}
              >
                重试
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {settingsLayer}
    </div>
  );
}
