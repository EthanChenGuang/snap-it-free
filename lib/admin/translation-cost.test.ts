import { describe, expect, it, vi } from 'vitest';
import {
  buildCostSummary,
  computeTranslationCostUsd,
  estimateListingCost,
  formatTokenCount,
  formatUsd,
} from './translation-cost';

describe('translation-cost', () => {
  it('formats USD and token counts', () => {
    expect(formatUsd(12.45)).toBe('$12.45');
    expect(formatTokenCount(1_200_000)).toBe('1.2M');
    expect(formatTokenCount(320)).toBe('320');
  });

  it('computes listing cost from attempts', () => {
    const cost = estimateListingCost({
      title: 'Cabina doccia con Jacuzzi vintage',
      attempts: 2,
      provider: 'gemini',
    });
    expect(cost.inputTokens).toBeGreaterThan(100);
    expect(cost.outputTokens).toBe(130);
    expect(cost.costUsd).toBeGreaterThan(0);
    expect(cost.modelLabel).toContain('Gemini');
  });

  it('builds monthly summary with provider split', () => {
    const summary = buildCostSummary({
      translatedThisMonth: 100,
      translatedLastMonth: 80,
      translationsToday: 5,
      primaryProvider: 'gemini',
    });
    expect(summary.monthTotalUsd).toBeGreaterThan(0);
    expect(summary.providers).toHaveLength(2);
    expect(summary.providers[0].percent + summary.providers[1].percent).toBe(100);
    expect(summary.monthOverMonthDeltaPercent).not.toBeNull();
  });

  it('keeps month total >= today when today API calls exceed scraped-this-month count', () => {
    const summary = buildCostSummary({
      translatedThisMonth: 222,
      translatedLastMonth: 180,
      translationsToday: 302,
      primaryProvider: 'openrouter',
    });
    expect(summary.translatedThisMonth).toBe(302);
    expect(summary.monthTotalUsd).toBeGreaterThanOrEqual(summary.todayUsd);
    expect(summary.todayUsd).toBeCloseTo(summary.monthTotalUsd, 10);
  });

  it('uses the price of the model that ran', () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T23:00:00Z'), toFake: ['Date'] });
    expect(computeTranslationCostUsd('qwen/qwen3-30b-a3b-instruct-2507', 1_000_000, 1_000_000)).toEqual({ costUsd: 0.4, priceKnown: true });
    expect(computeTranslationCostUsd('gemini-3.8-flash', 1_000_000, 1_000_000)).toEqual({ costUsd: 4.5, priceKnown: true });
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
    expect(computeTranslationCostUsd('gemini-3.8-flash', 1_000_000, 1_000_000)).toEqual({ costUsd: 9, priceKnown: true });
    vi.useRealTimers();
  });

  it('never shows a low number as known for a model without a price', () => {
    const unknown = computeTranslationCostUsd('someone/new-model', 320, 130);
    expect(unknown.priceKnown).toBe(false);
    expect(unknown.costUsd).toBeGreaterThan(computeTranslationCostUsd('gemini-3.8-flash', 320, 130).costUsd);
    expect(computeTranslationCostUsd('gemini-3.8-flash', 0, 0).priceKnown).toBe(false);
    const estimate = { title: 'Sedia', attempts: 1, provider: 'openrouter' as const };
    expect(estimateListingCost({ ...estimate, openRouterModel: 'someone/new-model' }).modelLabel).toBe('OpenRouter new-model (price unknown)');
    expect(estimateListingCost({ ...estimate, openRouterModel: 'qwen/qwen3-30b-a3b-instruct-2507' }).modelLabel).not.toContain('unknown');
  });
});
