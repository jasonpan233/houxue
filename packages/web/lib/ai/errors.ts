import "server-only";

export function getPublicErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return "AI 问答生成失败。";
}
