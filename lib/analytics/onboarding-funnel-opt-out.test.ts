// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FUNNEL_OPT_OUT_STORAGE_KEY, readFunnelOptOut, writeFunnelOptOut } from './onboarding-funnel-opt-out';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('onboarding counting opt-out', () => {
  it('stores one key when switched off and deletes it when switched on again', () => {
    expect(readFunnelOptOut()).toBe(false);
    expect(localStorage).toHaveLength(0);
    expect(writeFunnelOptOut(true)).toBe(true);
    expect(localStorage).toHaveLength(1);
    expect(localStorage.getItem(FUNNEL_OPT_OUT_STORAGE_KEY)).toBe('1');
    expect(readFunnelOptOut()).toBe(true);
    expect(writeFunnelOptOut(false)).toBe(true);
    expect(localStorage).toHaveLength(0);
    expect(readFunnelOptOut()).toBe(false);
  });

  it('reports null, not "counting is allowed", when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(readFunnelOptOut()).toBeNull();
  });

  it('reports a failed save', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(writeFunnelOptOut(true)).toBe(false);
  });

  it('reports a save that silently did not stick', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {});
    expect(writeFunnelOptOut(true)).toBe(false);
  });
});
