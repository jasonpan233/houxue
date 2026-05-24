"use client";

import type { FormEvent } from "react";
import type { AiModelConfig } from "@/lib/ai-config";
import { createEmptyAiModelConfig } from "@/lib/ai-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const LOCAL_STORAGE_KEYS = {
  apiKey: "API_KEY",
  modelName: "MODEL_NAME",
  baseUrl: "BASE_URL",
} as const;

export function readStoredAiModelConfig() {
  if (typeof window === "undefined") {
    return createEmptyAiModelConfig();
  }

  return {
    apiKey: window.localStorage.getItem(LOCAL_STORAGE_KEYS.apiKey) ?? "",
    modelName: window.localStorage.getItem(LOCAL_STORAGE_KEYS.modelName) ?? "",
    baseUrl: window.localStorage.getItem(LOCAL_STORAGE_KEYS.baseUrl) ?? "",
  };
}

export function saveStoredAiModelConfig(config: AiModelConfig) {
  window.localStorage.setItem(LOCAL_STORAGE_KEYS.apiKey, config.apiKey);
  window.localStorage.setItem(LOCAL_STORAGE_KEYS.modelName, config.modelName);
  window.localStorage.setItem(LOCAL_STORAGE_KEYS.baseUrl, config.baseUrl);
}

export function AiModelSettingsForm({
  draftConfig,
  formError,
  submitLabel,
  onDraftConfigChange,
  onSubmit,
  onCancel,
}: {
  draftConfig: AiModelConfig;
  formError: string;
  submitLabel: string;
  onDraftConfigChange: (config: AiModelConfig) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit}>
      <label className="grid gap-1.5 text-sm font-medium">
        API_KEY
        <Input
          type="password"
          value={draftConfig.apiKey}
          onChange={(event) =>
            onDraftConfigChange({
              ...draftConfig,
              apiKey: event.target.value,
            })
          }
          placeholder="sk-..."
          autoComplete="off"
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        MODEL_NAME
        <Input
          value={draftConfig.modelName}
          onChange={(event) =>
            onDraftConfigChange({
              ...draftConfig,
              modelName: event.target.value,
            })
          }
          placeholder="gpt-4o-mini"
          autoComplete="off"
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        BASE_URL
        <Input
          value={draftConfig.baseUrl}
          onChange={(event) =>
            onDraftConfigChange({
              ...draftConfig,
              baseUrl: event.target.value,
            })
          }
          placeholder="https://api.openai.com/v1"
          autoComplete="off"
        />
      </label>

      {formError ? (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {formError}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>
          取消
        </Button>
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}
