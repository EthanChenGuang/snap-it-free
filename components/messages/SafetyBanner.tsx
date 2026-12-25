'use client';

import { Icon } from '@/components/icons/Icon';
import { useState } from 'react';
import { useMessages } from '@/lib/i18n/useMessages';

const SESSION_DISMISS_KEY = 'dm_safety_banner_dismissed';

type SafetyBannerProps = {
  conversationId: string;
};

export function SafetyBanner({ conversationId }: SafetyBannerProps) {
  const { messages } = useMessages();

  const dismissKey = `${SESSION_DISMISS_KEY}_${conversationId}`;
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return sessionStorage.getItem(dismissKey) === '1';
  });

  const handleToggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    if (next) {
      sessionStorage.setItem(dismissKey, '1');
    } else {
      sessionStorage.removeItem(dismissKey);
    }
  };

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={handleToggle}
        className="flex w-full items-center gap-space-sm border-b border-outline-variant bg-[#f1f1f0] px-gutter py-space-xs text-left"
        aria-label={messages.safety.expand}
      >
        <Icon name="info" className="text-base text-on-surface-variant" />
        <span className="flex-1 truncate text-label-sm text-on-surface-variant">
          {messages.safety.bannerShort}
        </span>
        <Icon name="expand_more" className="text-base text-on-surface-variant" />
      </button>
    );
  }

  return (
    <div className="border-b border-outline-variant bg-[#f1f1f0] px-gutter py-space-sm">
      <div className="flex items-start gap-space-sm">
        <Icon name="shield" className="mt-0.5 shrink-0 text-base text-on-surface-variant" />
        <p className="flex-1 text-label-sm leading-relaxed text-on-surface-variant">
          {messages.safety.bannerShort}
        </p>
        <button
          type="button"
          onClick={handleToggle}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container"
          aria-label={messages.safety.collapse}
        >
          <Icon name="expand_less" className="text-base" />
        </button>
      </div>
    </div>
  );
}
