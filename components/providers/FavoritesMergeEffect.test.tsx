import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { ONBOARDING_RESUME_STORAGE_KEY } from '@/lib/paywall/onboarding-flow';
import { FavoritesMergeEffect } from './FavoritesMergeEffect';

const auth = vi.hoisted(() => ({ emit: (() => {}) as (event: string, session: unknown) => void }));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => ({}) }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: (callback: typeof auth.emit) => {
        auth.emit = callback;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
  }),
}));
afterEach(cleanup);

it('signing out deletes the onboarding answers; being signed out from the start does not', async () => {
  await render(<FavoritesMergeEffect />);
  localStorage.setItem(ONBOARDING_RESUME_STORAGE_KEY, 'answers');
  auth.emit('INITIAL_SESSION', null);
  expect(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)).toBe('answers');
  auth.emit('SIGNED_OUT', null);
  expect(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)).toBeNull();
});
