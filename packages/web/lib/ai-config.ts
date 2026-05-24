export interface AiModelConfig {
  apiKey: string;
  modelName: string;
  baseUrl: string;
}

export function createEmptyAiModelConfig(): AiModelConfig {
  return {
    apiKey: "",
    modelName: "",
    baseUrl: "",
  };
}

export function normalizeAiModelConfig(config: AiModelConfig): AiModelConfig {
  return {
    apiKey: config.apiKey.trim(),
    modelName: config.modelName.trim(),
    baseUrl: config.baseUrl.trim(),
  };
}

export function normalizeAiBaseUrl(baseUrl: string) {
  return baseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(?:chat\/completions|responses)$/i, "");
}

export function hasCompleteAiModelConfig(config: AiModelConfig) {
  return Boolean(
    config.apiKey.trim() && config.modelName.trim() && config.baseUrl.trim(),
  );
}
