'use client';

import { Icon } from '@/components/icons/Icon';
import { useMessages } from '@/lib/i18n/useMessages';

export function HiddenReviewBanner() {
  const { messages } = useMessages();

  return (
    <div className="flex items-start gap-space-md rounded border border-outline-variant bg-error-container/30 p-space-md">
      <Icon name="visibility_off" className="shrink-0 text-error" />
      <div>
        <p className="text-label-md font-semibold text-on-surface">
          {messages.manage.hiddenBannerTitle}
        </p>
        <p className="mt-space-xs text-label-sm text-on-surface-variant">
          {messages.manage.hiddenBannerBody}
        </p>
      </div>
    </div>
  );
}
