'use client';

import { createClient } from '@/lib/supabase/client';
import { getSupabaseEnv } from '@/lib/supabase/env';
import {
  FAVORITES_CHANGE_EVENT,
  LISTING_ID,
  addUnsent,
  adoptGuestFavorites,
  confirmUnsent,
  parseUnsentKey,
  readFavoriteIds,
  readUnsent,
  writeFavoriteIds,
} from './storage';

/**
 * The only place that decides what is a favourite of whom.
 *
 * - Without an account, the ids live on the device.
 * - With an account, the server's list lives in memory only. The device keeps just the changes the server has not
 *   confirmed, each marked with its person. Shown = the server's list plus that person's unconfirmed changes.
 * - Signing in turns the ids saved without an account into unconfirmed likes of that person.
 * - `sync` is the one way to the server: first send the unconfirmed changes, then read the list if needed. A change leaves the
 *   device only when the server has confirmed it, so a failure, a reload or a second tab cannot lose it.
 * - A session that cannot be read is neither signed in nor signed out: nothing is moved, deleted or accepted.
 */
export type FavoritesSnapshot = {
  favoriteIds: string[];
  /** It is known whether someone is signed in, or that this cannot be told. */
  hydrated: boolean;
  isAuthed: boolean;
  /** Null for a visitor without an account, undefined while unknown. */
  userId: string | null | undefined;
  /** `error`: the account's list could not be read, so `favoriteIds` is incomplete. */
  status: 'loading' | 'ready' | 'error';
};

/** `kept`: on this device, not in the account yet. `refused`: nothing was changed. `superseded`: a later tap decides. */
export type FavoriteChange = { favorited: boolean; result: 'saved' | 'kept' | 'refused' | 'superseded' };

const SERVER_SNAPSHOT: FavoritesSnapshot = {
  favoriteIds: [],
  hydrated: false,
  isAuthed: false,
  userId: undefined,
  status: 'loading',
};

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_IDS_PER_REQUEST = 100;
/** Renewing an expired session can take long. A tap of a person who is known waits no longer than this. */
const SESSION_WAIT_MS = 300;

// Module singleton: every FavoriteButton shares one session lookup, one list and one auth subscription.
// Per-hook instances flooded the dev server with a request per rendered card (ERR_INSUFFICIENT_RESOURCES).
const listeners = new Set<() => void>();
let snapshot: FavoritesSnapshot = SERVER_SNAPSHOT;
let stop: (() => void) | null = null;
let userId: string | null | undefined;
/** The server's list for `userId`. */
let remoteIds: Set<string> | null = null;
let inFlight: AbortController | null = null;
let lastSync: Promise<void> = Promise.resolve();
let waitingSync: Promise<void> | null = null;
let readAgain = false;
/** Counts the taps per listing, to know the last one. */
const taps = new Map<string, number>();

function publish(status: FavoritesSnapshot['status'] = snapshot.status): void {
  let favoriteIds: string[] = [];
  if (userId === null) favoriteIds = readFavoriteIds();
  else if (userId !== undefined) {
    const ids = new Set(remoteIds);
    for (const [id, liked] of Object.entries(readUnsent(userId))) {
      if (liked) ids.add(id);
      else ids.delete(id);
    }
    favoriteIds = [...ids];
  }
  const next: FavoritesSnapshot = {
    favoriteIds,
    hydrated: userId !== undefined || status === 'error',
    isAuthed: typeof userId === 'string',
    userId,
    status,
  };
  const sameIds = favoriteIds.length === snapshot.favoriteIds.length && favoriteIds.every((id, i) => id === snapshot.favoriteIds[i]);
  if (
    sameIds &&
    next.hydrated === snapshot.hydrated &&
    next.userId === snapshot.userId &&
    next.status === snapshot.status
  ) {
    return;
  }
  snapshot = sameIds ? { ...next, favoriteIds: snapshot.favoriteIds } : next;
  for (const listener of listeners) listener();
}

function setUser(next: string | null): void {
  if (next !== userId) {
    inFlight?.abort();
    userId = next;
    remoteIds = null;
  }
  publish(next === null || remoteIds ? 'ready' : 'loading');
}

/** Reads who is signed in. When that fails, whoever was known before stays. */
async function resolveUser(): Promise<boolean> {
  try {
    const { data, error } = await createClient().auth.getSession();
    if (error) return false;
    setUser(data.session?.user.id ?? null);
    return true;
  } catch {
    return false;
  }
}

/** The parsed answer. Fails after the time limit, and at once when someone else signs in. */
async function request<T>(input: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  inFlight = controller;
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    if (!response.ok) throw new Error(`favorites ${response.status}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Sends one kind of change. `owner` lets the server refuse a request that arrives with another person's session. */
async function send(owner: string, ids: string[], liked: boolean): Promise<void> {
  const gone = new Set<string>();
  if (liked) {
    const answer = await request<{ gone?: string[] }>('/api/favorites/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner, listingIds: ids }),
    });
    for (const id of answer.gone ?? []) gone.add(id);
  } else {
    await request(`/api/favorites?listingId=${encodeURIComponent(ids[0])}&owner=${encodeURIComponent(owner)}`, { method: 'DELETE' });
  }
  for (const id of ids) {
    if (userId === owner && remoteIds) remoteIds[liked && !gone.has(id) ? 'add' : 'delete'](id);
    confirmUnsent(owner, id, liked);
  }
}

async function sendUnsent(owner: string): Promise<void> {
  const changes = Object.entries(readUnsent(owner));
  // The server could never accept these.
  for (const [id, liked] of changes) if (!LISTING_ID.test(id)) confirmUnsent(owner, id, liked);
  const ids = (liked: boolean) => changes.filter(([id, value]) => value === liked && LISTING_ID.test(id)).map(([id]) => id);

  const likes = ids(true);
  for (let i = 0; i < likes.length; i += MAX_IDS_PER_REQUEST) await send(owner, likes.slice(i, i + MAX_IDS_PER_REQUEST), true);
  for (const id of ids(false)) await send(owner, [id], false);
}

async function readRemote(owner: string): Promise<void> {
  const data = await request<{ userId?: string; listingIds?: string[] }>('/api/favorites');
  // The session may have changed on the way.
  if (userId !== owner || (data.userId ?? owner) !== owner) return;
  remoteIds = new Set(data.listingIds ?? []);
}

async function syncOnce(): Promise<void> {
  const read = readAgain;
  readAgain = false;
  if (!(await resolveUser()) && userId === undefined) return publish('error');
  if (typeof userId !== 'string') return publish('ready');
  const owner = userId;
  try {
    adoptGuestFavorites(owner);
  } catch {
    // The device is full. They stay the guest's until there is room.
  }
  try {
    await sendUnsent(owner);
  } catch {
    // Kept on the device; sent again with the next sync.
  }
  // Pages without hearts only send.
  if (listeners.size === 0 || userId !== owner) return publish();
  if (read || !remoteIds) {
    try {
      await readRemote(owner);
    } catch {
      // Shown as an error below, unless an earlier list is there.
    }
  }
  if (userId === owner) publish(remoteIds ? 'ready' : 'error');
}

/** One sync at a time, also across tabs. Without the lock it still works: sending twice changes nothing. */
async function lockedSync(): Promise<void> {
  if (!navigator.locks) return syncOnce();
  let entered = false;
  try {
    await navigator.locks.request('shoumanwu-favorites', { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }, () => {
      entered = true;
      return syncOnce();
    });
  } catch (error) {
    if (entered) throw error;
    await syncOnce();
  }
}

/** Sends, and reads the list unless it is known and `read` is false. Calls made while one is waiting to start share it. */
function sync(read = true): Promise<void> {
  readAgain ||= read;
  waitingSync ??= lastSync = lastSync.then(async () => {
    waitingSync = null;
    await lockedSync().catch(() => publish(remoteIds ? 'ready' : 'error'));
  });
  return waitingSync;
}

/** Keeps the device and the account in step on every page, also on those without hearts. */
export function startFavorites(): void {
  if (stop || typeof window === 'undefined') return;

  const onLocalChange = () => publish();
  const onStorage = (event: StorageEvent) => {
    const change = parseUnsentKey(event.key);
    if (!change) return onLocalChange();
    if (change.userId !== userId) return;
    // Another tab's change: made (a new value) or confirmed (none any more).
    if (event.newValue === null && remoteIds) remoteIds[event.oldValue === '1' ? 'add' : 'delete'](change.listingId);
    publish();
  };
  const onOnline = () => void sync();
  window.addEventListener(FAVORITES_CHANGE_EVENT, onLocalChange);
  window.addEventListener('storage', onStorage);
  window.addEventListener('online', onOnline);
  let unsubscribe = () => {};
  stop = () => {
    unsubscribe();
    window.removeEventListener(FAVORITES_CHANGE_EVENT, onLocalChange);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('online', onOnline);
  };

  if (!getSupabaseEnv()) return setUser(null);

  const { data } = createClient().auth.onAuthStateChange((event, session) => {
    // The first event has a null session also when the session could not be renewed; `sync` can tell the difference.
    if (event === 'INITIAL_SESSION') return;
    const next = session?.user.id ?? null;
    const changed = next !== userId;
    setUser(next);
    if (next !== null && (changed || event === 'SIGNED_IN')) void sync();
  });
  unsubscribe = () => data.subscription.unsubscribe();
  void sync();
}

export function subscribeFavorites(onStoreChange: () => void): () => void {
  const first = listeners.size === 0;
  listeners.add(onStoreChange);
  if (!stop) startFavorites();
  else if (first && typeof userId === 'string' && !remoteIds) void sync();
  return () => {
    listeners.delete(onStoreChange);
  };
}

export const refreshFavorites = (): Promise<void> => (getSupabaseEnv() ? sync() : Promise.resolve());

export function getFavoritesSnapshot(): FavoritesSnapshot {
  return snapshot;
}

export function getServerFavoritesSnapshot(): FavoritesSnapshot {
  return SERVER_SNAPSHOT;
}

async function setFavorite(id: string, liked: boolean): Promise<FavoriteChange> {
  startFavorites();
  const tap = (taps.get(id) ?? 0) + 1;
  taps.set(id, tap);
  const superseded = () => taps.get(id) !== tap;
  const refused: FavoriteChange = { favorited: !liked, result: 'refused' };

  if (getSupabaseEnv()) {
    const resolved = resolveUser();
    await (userId === undefined ? resolved : Promise.race([resolved, new Promise((resolve) => setTimeout(resolve, SESSION_WAIT_MS))]));
  }
  if (superseded()) return { favorited: liked, result: 'superseded' };
  if (userId === undefined) return refused;
  if (userId === null) {
    try {
      const others = readFavoriteIds().filter((item) => item !== id);
      writeFavoriteIds(liked ? [...others, id] : others);
      return { favorited: liked, result: 'saved' };
    } catch {
      return refused;
    }
  }

  const owner = userId;
  try {
    addUnsent(owner, id, liked);
  } catch {
    // The device is full: only the account can keep it.
    return (await sendNow(owner, id, liked)) ? { favorited: liked, result: 'saved' } : refused;
  }
  publish();
  await sync(false);
  if (superseded()) return { favorited: liked, result: 'superseded' };
  if (id in readUnsent(owner)) return { favorited: liked, result: 'kept' };
  // The listing no longer exists.
  if (liked && userId === owner && remoteIds && !remoteIds.has(id)) return refused;
  return { favorited: liked, result: 'saved' };
}

/** In turn with the syncs. Returns whether the server confirmed it. */
function sendNow(owner: string, id: string, liked: boolean): Promise<boolean> {
  const sent = lastSync.then(async () => {
    try {
      await send(owner, [id], liked);
      confirmUnsent(owner, id, !liked);
      publish();
      return !liked || !remoteIds || remoteIds.has(id);
    } catch {
      return false;
    }
  });
  lastSync = sent.then(() => {});
  return sent;
}

export function toggleFavorite(id: string, currentlyFavorited: boolean): Promise<FavoriteChange> {
  return setFavorite(id, !currentlyFavorited);
}

export function removeFavorite(id: string): Promise<FavoriteChange> {
  return setFavorite(id, false);
}

/** @internal Test-only reset for module state between unit tests. */
export function __resetFavoritesStoreForTests(): void {
  stop?.();
  stop = null;
  snapshot = SERVER_SNAPSHOT;
  userId = undefined;
  remoteIds = null;
  lastSync = Promise.resolve();
  waitingSync = null;
  readAgain = false;
  taps.clear();
  listeners.clear();
}
