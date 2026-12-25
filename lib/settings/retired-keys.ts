/** Kept in the browser by earlier versions, used by nothing any more. */
const RETIRED_KEYS: readonly string[] = ['shoumanwu_marketing_optin'];

export function removeRetiredKeys(): void {
  try {
    for (const key of RETIRED_KEYS) localStorage.removeItem(key);
  } catch {
    // Storage blocked: then nothing was stored either.
  }
}
