'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  getFavoritesSnapshot,
  getServerFavoritesSnapshot,
  refreshFavorites,
  removeFavorite,
  subscribeFavorites,
  toggleFavorite,
} from './store';

export function useFavorites() {
  const { favoriteIds, hydrated, isAuthed, userId, status } = useSyncExternalStore(
    subscribeFavorites,
    getFavoritesSnapshot,
    getServerFavoritesSnapshot,
  );

  const isFavorite = useCallback(
    (id: string) => favoriteIds.includes(id),
    [favoriteIds],
  );

  return {
    favoriteIds,
    hydrated,
    isAuthed,
    userId,
    status,
    isFavorite,
    toggle: toggleFavorite,
    remove: removeFavorite,
    refresh: refreshFavorites,
  };
}
