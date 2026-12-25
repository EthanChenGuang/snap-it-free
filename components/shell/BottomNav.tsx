'use client';

import type { IconName } from '@/lib/icons/names';
import { Icon } from '@/components/icons/Icon';
import { useFeedScrollOptional } from '@/components/shell/FeedScrollContext';
import { AuthPromptModal } from '@/components/ugc/AuthPromptModal';
import { useAuthSession } from '@/lib/auth/useAuthSession';
import { useMessages } from '@/lib/i18n/useMessages';
import { cn } from '@/lib/utils';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useState } from 'react';

const ICON_STYLE_OUTLINE = "'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 24";
const ICON_STYLE_ACTIVE = "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24";

// The badge pulls in the Supabase SDK. Loading it via next/dynamic keeps that out of
// app/layout.js, which the dev server truncates once it grows past a few megabytes.
const UnreadMatchBadge = dynamic(
  () => import('./UnreadMatchBadge').then((mod) => mod.UnreadMatchBadge),
  { ssr: false },
);

type NavItem = {
  href: string;
  icon: IconName;
  label: string;
  showBadge?: boolean;
  authGate?: boolean;
};

function isNavActive(pathname: string, href: string): boolean {
  if (href === '/') {
    return pathname === '/';
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function BottomNav() {
  const pathname = usePathname();
  const { messages } = useMessages();
  const { user, loading } = useAuthSession();
  const [authOpen, setAuthOpen] = useState(false);
  const [authRedirectTarget, setAuthRedirectTarget] = useState('/post');
  const [authGateTitle, setAuthGateTitle] = useState<string | undefined>(undefined);
  const feedScroll = useFeedScrollOptional();
  const navHidden = pathname === '/' && (feedScroll?.headerHidden ?? false);

  if (pathname === '/select-location') {
    return null;
  }

  const navItems: NavItem[] = [
    { href: '/', icon: 'home', label: messages.nav.home },
    { href: '/post', icon: 'add_a_photo', label: messages.nav.post, authGate: true },
    { href: '/favorites', icon: 'favorite', label: messages.nav.favorites, authGate: true },
    { href: '/settings', icon: 'settings', label: messages.nav.settings, showBadge: true },
  ];

  const handleNavClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    item: NavItem,
  ) => {
    if (!item.authGate || loading || user) {
      return;
    }
    event.preventDefault();
    setAuthRedirectTarget(item.href);
    setAuthGateTitle(
      item.href === '/favorites' ? messages.auth.favoritesNavTitle : messages.auth.modalTitle,
    );
    setAuthOpen(true);
  };

  return (
    <>
      <nav className={cn('feed-glass-nav-shell', navHidden && 'is-hidden')}>
        <div className="feed-glass-bottom-nav">
          {navItems.map((item) => {
            const isActive = isNavActive(pathname, item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={(event) => handleNavClick(event, item)}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={cn('feed-glass-nav-item', isActive && 'feed-glass-nav-item-active')}
              >
                <span className="relative">
                  <Icon
                    name={item.icon}
                    className="feed-header-icon"
                    style={{
                      fontVariationSettings: isActive ? ICON_STYLE_ACTIVE : ICON_STYLE_OUTLINE,
                    }}
                  />
                  {item.showBadge && (
                    <Suspense fallback={null}>
                      <UnreadMatchBadge />
                    </Suspense>
                  )}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
      <AuthPromptModal
        open={authOpen}
        onOpenChange={setAuthOpen}
        redirectTo={authRedirectTarget}
        modalTitle={authGateTitle ?? messages.auth.modalTitle}
      />
    </>
  );
}
