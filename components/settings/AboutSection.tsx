'use client';

import { Icon } from '@/components/icons/Icon';
import { SettingsChevron, SettingsRowCard } from '@/components/settings/SettingsUi';
import type { IconName } from '@/lib/icons/names';
import { useMessages } from '@/lib/i18n/useMessages';

const SUPPORT_EMAIL = 'support@laoxiang.app';

export function AboutSection() {
  const { messages } = useMessages();
  const rows: { href: string; icon: IconName; label: string; detail?: string }[] = [
    { href: `mailto:${SUPPORT_EMAIL}`, icon: 'mail', label: messages.privacy.contactTitle, detail: SUPPORT_EMAIL },
    { href: '/privacy', icon: 'shield', label: messages.privacy.title },
    { href: '/terms', icon: 'description', label: messages.terms.title },
  ];

  return (
    <section className="mb-6">
      {rows.map(({ href, icon, label, detail }) => (
        <SettingsRowCard key={href} href={href}>
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Icon name={icon} className="text-label-md text-on-surface-variant" aria-hidden />
            <span className="text-body-md text-on-surface">{label}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {detail && <span className="text-label-sm text-on-surface-variant">{detail}</span>}
            <SettingsChevron />
          </div>
        </SettingsRowCard>
      ))}
    </section>
  );
}
