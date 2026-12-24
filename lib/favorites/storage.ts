/** Ids saved without an account. Never holds a copy of an account's list. */
export const FAVORITES_STORAGE_KEY = 'shoumanwu_favorites';

/**
 * Changes of signed-in people that the server has not confirmed, one key per change: `<prefix><user>:<listing>`,
 * '1' for a like and '0' for a removal. Separate keys, so that two tabs never overwrite each other's changes.
 */
const UNSENT_PREFIX = 'shoumanwu_favorites_unsent:';

export const FAVORITES_CHANGE_EVENT = 'shoumanwu-favorites-change';

function parseFavoriteIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function readFavoriteIds(): string[] {
  if (typeof window === 'undefined') return [];
  return parseFavoriteIds(localStorage.getItem(FAVORITES_STORAGE_KEY));
}

export function writeFavoriteIds(ids: string[]): string[] {
  if (typeof window === 'undefined') return ids;
  localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  window.dispatchEvent(new CustomEvent(FAVORITES_CHANGE_EVENT, { detail: ids }));
  return ids;
}

export function toggleFavoriteId(id: string): string[] {
  const set = new Set(readFavoriteIds());
  if (set.has(id)) {
    set.delete(id);
  } else {
    set.add(id);
  }
  return writeFavoriteIds([...set]);
}

/** Drop IDs that Supabase/RLS no longer returns (expired or invalid). */
export function pruneFavoriteIds(validIds: string[]): string[] {
  const valid = new Set(validIds);
  const next = readFavoriteIds().filter((id) => valid.has(id));
  return writeFavoriteIds(next);
}

/** Only drop requested IDs absent from the fetch response — never wipe on empty/error fetch (G-02-8). */
export function pruneMissingFavoriteIds(requestedIds: string[], returnedIds: string[]): string[] {
  if (requestedIds.length === 0) return readFavoriteIds();
  const returned = new Set(returnedIds);
  const missing = new Set(requestedIds.filter((id) => !returned.has(id)));
  if (missing.size === 0) return readFavoriteIds();
  const next = readFavoriteIds().filter((id) => !missing.has(id));
  return writeFavoriteIds(next);
}

/** Everything Postgres takes as an id. The browser and the server use the same check, so that neither refuses the other's. */
export const LISTING_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Listing id to `true` for a like, `false` for a removal. */
export type UnsentChanges = Record<string, boolean>;

export function parseUnsentKey(key: string | null): { userId: string; listingId: string } | null {
  if (!key?.startsWith(UNSENT_PREFIX)) return null;
  const [userId, listingId] = key.slice(UNSENT_PREFIX.length).split(':');
  return { userId, listingId };
}

export function readUnsent(userId: string): UnsentChanges {
  const changes: UnsentChanges = {};
  for (const key of Object.keys(localStorage)) {
    const change = parseUnsentKey(key);
    if (change?.userId === userId) changes[change.listingId] = localStorage.getItem(key) === '1';
  }
  return changes;
}

/** Replaces an earlier unsent change of the same listing. */
export function addUnsent(userId: string, listingId: string, liked: boolean): void {
  localStorage.setItem(`${UNSENT_PREFIX}${userId}:${listingId}`, liked ? '1' : '0');
}

/** Forgets a change the server has confirmed, unless the person has changed their mind meanwhile. */
export function confirmUnsent(userId: string, listingId: string, liked: boolean): void {
  const key = `${UNSENT_PREFIX}${userId}:${listingId}`;
  if (localStorage.getItem(key) === (liked ? '1' : '0')) localStorage.removeItem(key);
}

/** The ids saved without an account become unsent likes of the person who signed in: all, or none when the device is full. */
export function adoptGuestFavorites(userId: string): void {
  const ids = readFavoriteIds();
  if (ids.length === 0) return;
  try {
    for (const id of ids) addUnsent(userId, id, true);
  } catch (error) {
    for (const id of ids) confirmUnsent(userId, id, true);
    throw error;
  }
  writeFavoriteIds([]);
}

/** Everything about favourites on this device, of everyone. Only for a reset the person asked for. */
export function clearFavoritesOnDevice(): void {
  for (const key of Object.keys(localStorage)) {
    if (key === FAVORITES_STORAGE_KEY || key.startsWith(UNSENT_PREFIX)) localStorage.removeItem(key);
  }
}
