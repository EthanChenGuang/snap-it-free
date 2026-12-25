import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GEMINI_MODEL, resolveGeminiModel, resolveOpenRouterModel } from './translation-models';

describe('resolveGeminiModel', () => {
  it('defaults to gemini-flash-latest when unset', () => {
    expect(resolveGeminiModel()).toBe(DEFAULT_GEMINI_MODEL);
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-flash-latest');
  });

  it('prefers explicit model override', () => {
    expect(resolveGeminiModel('gemini-3-flash-preview')).toBe('gemini-3-flash-preview');
  });
});

describe('resolveOpenRouterModel', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('defaults to the cheap model, unless the environment names another', () => {
    vi.stubEnv('OPENROUTER_FALLBACK_MODEL', '');
    expect(resolveOpenRouterModel()).toBe('qwen/qwen3-30b-a3b-instruct-2507');
    vi.stubEnv('OPENROUTER_FALLBACK_MODEL', 'other/model');
    expect(resolveOpenRouterModel()).toBe('other/model');
  });
});
