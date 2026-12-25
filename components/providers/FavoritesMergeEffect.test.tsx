import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { ONBOARDING_RESUME_STORAGE_KEY } from '@/lib/paywall/onboarding-flow';
import { FavoritesMergeEffect } from './FavoritesMergeEffect';

const auth = vi.hoisted(() => ({ emit: (() => {}) as (event: string, session: unknown) => void }));
const releaseOtherPersonsDevice = vi.hoisted(() => vi.fn());
vi.mock('@/lib/pwa/usePushSubscribe', () => ({ releaseOtherPersonsDevice }));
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

it('looks for a device of somebody else once per person, not on every event', async () => {
  await render(<FavoritesMergeEffect />);
  auth.emit('INITIAL_SESSION', null);
  expect(releaseOtherPersonsDevice).not.toHaveBeenCalled();
  auth.emit('SIGNED_IN', { user: { id: 'a' } });
  auth.emit('SIGNED_IN', { user: { id: 'a' } });
  expect(releaseOtherPersonsDevice).toHaveBeenCalledTimes(1);
  auth.emit('SIGNED_OUT', null);
  auth.emit('SIGNED_IN', { user: { id: 'b' } });
  expect(releaseOtherPersonsDevice).toHaveBeenCalledTimes(2);
});
