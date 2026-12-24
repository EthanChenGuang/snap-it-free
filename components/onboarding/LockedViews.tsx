'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { ListingPhoto } from '@/components/listings/ListingPhoto';
import { PaywallDialog } from '@/components/onboarding/PaywallDialog';
import { SymbolIcon } from '@/components/onboarding/SymbolIcon';
import { useLockedFeedTeaser } from '@/components/onboarding/useLockedFeedTeaser';
import { Button } from '@/components/ui/button';
import { useAuthSession } from '@/lib/auth/useAuthSession';
import { useMessages } from '@/lib/i18n/useMessages';
import { checkoutReturnNotice, parseCheckoutParam, urlWithoutCheckoutParam } from '@/lib/paywall/checkout-return';
import { hasPendingCheckout } from '@/lib/paywall/pending-checkout';
import { checkRestore } from '@/lib/paywall/purchase';
import { cn } from '@/lib/utils';

function LockedCard({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  const { messages } = useMessages();
  const copy = messages.locked;
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [checkoutReturned, setCheckoutReturned] = useState(false);

  // Back from Stripe but still locked: the webhook has not landed yet.
  useEffect(() => {
    const notice = checkoutReturnNotice('locked', parseCheckoutParam(window.location.search));
    setCheckoutReturned(notice === 'pending');
    if (notice === 'pending') {
      window.history.replaceState(window.history.state, '', urlWithoutCheckoutParam(window.location.href));
    }
    // Back from a Google sign-in started on the paywall: reopen it so checkout continues.
    if (hasPendingCheckout(window.sessionStorage, 'locked')) setPaywallOpen(true);
  }, []);

  return (
    <section
      className="rounded-lg border border-outline-variant bg-surface-container-lowest p-space-lg"
      data-testid="locked-card"
    >
      <SymbolIcon name="lock" className="text-[32px] text-on-surface" />
      <h1 className="mt-space-md text-h3 text-on-surface">{title}</h1>
      <p className="mt-space-sm text-body-md text-on-surface-variant" data-testid="locked-count">
        {body}
      </p>
      {checkoutReturned && (
        <p
          role="status"
          data-testid="checkout-pending"
          className="mt-space-md rounded-lg border border-outline-variant p-space-md text-body-md text-on-surface"
        >
          {copy.checkoutPending}
        </p>
      )}
      <Button
        type="button"
        className="mt-space-lg h-12 w-full"
        onClick={() => setPaywallOpen(true)}
        data-testid="locked-see-plans"
      >
        {copy.seePlans}
      </Button>
      <AccountPrompt />
      {children}
      {paywallOpen && <PaywallDialog onClose={() => setPaywallOpen(false)} />}
    </section>
  );
}

/**
 * "Already subscribed?" Guests get a sign-in link; a signed-in user re-checks the subscription instead,
 * since signing in again cannot help them. Nothing renders until the session is known, so neither flashes.
 */
function AccountPrompt() {
  const { messages } = useMessages();
  const copy = messages.locked;
  const { user, loading } = useAuthSession();
  const [checking, setChecking] = useState(false);
  const [nothingActive, setNothingActive] = useState(false);

  if (loading) return null;

  const refreshStatus = async () => {
    setChecking(true);
    setNothingActive(false);
    const outcome = await checkRestore();
    if (outcome === 'reload') {
      window.location.reload();
      return;
    }
    setNothingActive(true);
    setChecking(false);
  };

  return (
    <>
      <p className="mt-space-md text-center text-label-sm text-on-surface-variant" data-testid="locked-account-prompt">
        {copy.signInHint}{' '}
        {user ? (
          <button
            type="button"
            className="text-on-surface underline underline-offset-2 disabled:opacity-60"
            disabled={checking}
            onClick={() => void refreshStatus()}
            data-testid="locked-refresh-status"
          >
            {copy.refreshStatus}
          </button>
        ) : (
          <Link href="/settings" className="text-on-surface underline underline-offset-2">
            {copy.signIn}
          </Link>
        )}
      </p>
      {nothingActive && (
        <p role="status" className="mt-space-xs text-center text-label-sm text-on-surface-variant">
          {copy.refreshNothing}
        </p>
      )}
    </>
  );
}

/** Home for a non-subscriber: real count and blurred real photos, never the listing payload. */
export function LockedFeed({ count, photos }: { count: number | null; photos: string[] }) {
  const { messages } = useMessages();
  const copy = messages.locked;
  const reduceMotion = useReducedMotion();
  const fallback = useMemo(() => ({ count, photoUrls: photos }), [count, photos]);
  const { teaser, filtered } = useLockedFeedTeaser(fallback);
  // An unknown count (failed read) must not read as "no listings match".
  const countCopy = filtered && teaser.count !== null ? copy.bodyFiltered(teaser.count) : copy.body(teaser.count ?? 0);

  return (
    <main className="feed-home relative flex h-full min-h-0 flex-col overflow-hidden" data-testid="locked-feed">
      <div
        className={cn(
          'pointer-events-none grid select-none grid-cols-2 gap-x-space-md gap-y-space-lg px-gutter pt-space-xs sm:grid-cols-3 lg:grid-cols-4',
          reduceMotion ? 'transition-opacity duration-150' : 'transition-opacity duration-[240ms]',
        )}
        aria-hidden
        data-testid="locked-photos"
      >
        {teaser.photoUrls.map((photoUrl) => (
          <div key={photoUrl} className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-surface-container-high">
            <div className="absolute inset-0 scale-110 blur-[14px]">
              <ListingPhoto src={photoUrl} alt="" variant="thumbnail" sizes="200px" priority />
            </div>
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 bottom-0 top-0 flex items-end justify-center bg-gradient-to-t from-background via-background/90 to-background/10 px-gutter pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">
        <div className="w-full max-w-[440px]">
          <LockedCard title={copy.title} body={countCopy} />
        </div>
      </div>
      <span className="sr-only">{copy.previewLabel}</span>
    </main>
  );
}

export function LockedPanel({ variant }: { variant: 'detail' | 'favorites' }) {
  const { messages } = useMessages();
  const copy = messages.locked;
  const title = variant === 'detail' ? copy.detailTitle : copy.favoritesTitle;
  const body = variant === 'detail' ? copy.detailBody : copy.favoritesBody;

  return (
    <main className="flex h-full min-h-0 items-center justify-center overflow-y-auto px-gutter py-space-xl" data-testid={`locked-${variant}`}>
      <div className="w-full max-w-[440px]">
        <LockedCard title={title} body={body}>
          <Link
            href="/"
            className="mt-space-sm block text-center text-label-md text-on-surface-variant underline-offset-2 hover:underline"
          >
            {copy.backHome}
          </Link>
        </LockedCard>
      </div>
    </main>
  );
}
