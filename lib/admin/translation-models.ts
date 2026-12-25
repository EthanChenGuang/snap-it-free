export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
/** Translated every listing until 2026-10-13. */
export const DEFAULT_OPENROUTER_MODEL = 'qwen/qwen3-30b-a3b-instruct-2507';

export function resolveGeminiModel(explicit?: string): string {
  return explicit?.trim() || process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function resolveOpenRouterModel(explicit?: string): string {
  return explicit?.trim() || process.env.OPENROUTER_FALLBACK_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
}
