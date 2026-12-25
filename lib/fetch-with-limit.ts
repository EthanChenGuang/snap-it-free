const LIMIT_MS = 10_000;

/** Null when no answer came: no connection, or not within the limit. The server may have done the work all the same. */
export async function fetchWithLimit(url: string, init: RequestInit = {}): Promise<Response | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LIMIT_MS);
  try {
    return await fetch(url, { ...init, signal: abort.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
