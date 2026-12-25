import { createBrowserClient } from '@supabase/ssr';
import { requireSupabaseEnv } from './env';

const LOGOUT_LIMIT_MS = 5000;

/** A logout request that fails still ends the session in this browser; one that is never answered would not. */
const fetchWithLogoutLimit: typeof fetch = async (input, init) => {
  if (!String(input instanceof Request ? input.url : input).includes('/auth/v1/logout')) return fetch(input, init);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LOGOUT_LIMIT_MS);
  try {
    return await fetch(input, { ...init, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
};

export function createClient() {
  const { url, anonKey } = requireSupabaseEnv();
  return createBrowserClient(url, anonKey, { global: { fetch: fetchWithLogoutLimit } });
}
