'use client';

import { Icon } from '@/components/icons/Icon';
import { AuthPromptModal } from '@/components/ugc/AuthPromptModal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { useFavorites } from '@/lib/favorites/useFavorites';
import { useMessages } from '@/lib/i18n/useMessages';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { cn } from '@/lib/utils';
import { motion } from 'motion/react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

const MotionIcon = motion.create(Icon);

type FavoriteButtonProps = {
  listingId: string;
  className?: string;
  size?: 'sm' | 'default';
  tone?: 'default' | 'overlay';
  onUnauthenticated?: () => void;
  /** Called after a successful unfavorite (e.g. favorites page list pruning). */
  onRemoved?: (listingId: string) => void;
};

export function FavoriteButton({
  listingId,
  className,
  size = 'default',
  tone = 'default',
  onUnauthenticated,
  onRemoved,
}: FavoriteButtonProps) {
  const { messages } = useMessages();

  const pathname = usePathname();
  const { isFavorite, toggle, remove, isAuthed } = useFavorites();
  const [authOpen, setAuthOpen] = useState(false);
  const [shouldPop, setShouldPop] = useState(false);
  const [pendingFavorited, setPendingFavorited] = useState<boolean | null>(null);
  const prevFavoritedRef = useRef(false);
  const storeFavorited = isFavorite(listingId);
  const favorited = pendingFavorited ?? storeFavorited;

  useEffect(() => {
    if (pendingFavorited !== null && pendingFavorited === storeFavorited) {
      setPendingFavorited(null);
    }
  }, [pendingFavorited, storeFavorited]);

  useEffect(() => {
    if (favorited && !prevFavoritedRef.current) {
      setShouldPop(true);
    }
    prevFavoritedRef.current = favorited;
  }, [favorited]);

  useEffect(() => {
    if (!shouldPop) return;
    const timer = window.setTimeout(() => setShouldPop(false), 400);
    return () => window.clearTimeout(timer);
  }, [shouldPop]);

  const stopBubble = (event: React.SyntheticEvent) => {
    event.stopPropagation();
  };

  const handleClick = async (event: React.MouseEvent) => {
    event.preventDefault();
    stopBubble(event);

    const managingLocalFavorites = pathname.startsWith('/favorites');

    if (getSupabaseEnv() && !isAuthed && onUnauthenticated) {
      onUnauthenticated();
      return;
    }

    if (managingLocalFavorites) {
      const { result } = await remove(listingId);
      if (result === 'refused') {
        toast(messages.favorites.loadError);
        return;
      }
      onRemoved?.(listingId);
      toast(result === 'kept' ? messages.favorites.notSynced : messages.favorites.removed);
      return;
    }

    const wasFavorited = favorited;
    setPendingFavorited(!wasFavorited);
    const { result } = await toggle(listingId, wasFavorited);
    if (result === 'superseded') return;
    // The store knows best: another tab may have changed it meanwhile.
    setPendingFavorited(null);
    if (result === 'kept') toast(messages.favorites.notSynced);
    if (result === 'refused') toast(messages.favorites.loadError);
  };

  const redirectTo = pathname.startsWith('/favorites') ? '/favorites' : pathname;

  const isOverlay = tone === 'overlay';
  const iconOpsz = isOverlay ? 20 : size === 'sm' ? 20 : 24;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={size === 'sm' ? 'sm' : 'icon'}
        onPointerDown={stopBubble}
        onClick={handleClick}
        aria-label={messages.detail.favorite}
        aria-pressed={favorited}
        className={cn(
          'shrink-0',
          isOverlay &&
            'flex h-10 w-10 touch-manipulation items-center justify-center border-0 bg-transparent p-0 shadow-none hover:bg-transparent',
          className,
        )}
      >
        <MotionIcon
          name="favorite"
          className={cn(
            'leading-none',
            isOverlay ? 'size-5' : size === 'sm' ? 'text-body-lg' : 'text-h3',
            favorited
              ? cn(
                  'text-accent-orange',
                  isOverlay && 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]',
                )
              : isOverlay
                ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]'
                : 'text-on-surface-variant',
          )}
          style={{
            fontVariationSettings: favorited
              ? `'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' ${iconOpsz}`
              : `'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' ${iconOpsz}`,
          }}
          whileTap={{ scale: 0.8 }}
          animate={shouldPop ? { scale: [1, 1.28, 1] } : { scale: 1 }}
          transition={
            shouldPop
              ? { duration: 0.32, ease: [0.16, 1, 0.3, 1] }
              : { type: 'spring', stiffness: 420, damping: 28 }
          }
        />
      </Button>
      {onUnauthenticated === undefined ? (
        <AuthPromptModal
          open={authOpen}
          onOpenChange={setAuthOpen}
          redirectTo={redirectTo}
          modalTitle={messages.auth.favoriteTitle}
        />
      ) : null}
    </>
  );
}
