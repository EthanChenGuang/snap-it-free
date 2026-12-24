import { z } from 'zod';
import { LISTING_ID } from './storage';

const listingId = z.string().regex(LISTING_ID);

export const FavoriteListingIdSchema = z.object({
  listingId,
});

export const MergeFavoritesSchema = z.object({
  /** Who the browser thinks is signed in. Absent on pages opened before this was added. */
  owner: z.string().uuid().optional(),
  listingIds: z.array(listingId).max(500),
});

export type FavoriteListingIdInput = z.infer<typeof FavoriteListingIdSchema>;
export type MergeFavoritesInput = z.infer<typeof MergeFavoritesSchema>;
