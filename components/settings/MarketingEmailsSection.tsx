'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { perPerson, type Person } from '@/components/settings/per-person';
import { SettingsGroupCard, SettingsSectionTitle, SettingsToggle } from '@/components/settings/SettingsUi';
import { Button } from '@/components/ui/button';
import { useMessages } from '@/lib/i18n/useMessages';
import {
  isMarketingChoiceEnabled,
  readMarketingChoice,
  saveMarketingChoice,
  type StoredMarketingChoice,
} from '@/lib/marketing/choice';
import { MARKETING_CONSENT_TEXT, marketingConsentParts } from '@/lib/marketing/consent-text';

export const MarketingEmailsSection = perPerson(function MarketingEmailsSection({ person: { user } }: { person: Person }) {
  const { messages, language } = useMessages();
  const copy = messages.settings.marketing;
  const userId = isMarketingChoiceEnabled() ? user?.id : undefined;

  /** Null while it is being read. */
  const [stored, setStored] = useState<StoredMarketingChoice | null>(null);
  /** What the person just chose, until the server has answered. */
  const [saving, setSaving] = useState<boolean | null>(null);
  const [error, setError] = useState<'saveError' | 'limited' | null>(null);

  const onScreen = useRef(false);
  const read = useCallback(async () => {
    if (!userId) return;
    setStored(null);
    const choice = await readMarketingChoice(userId);
    if (onScreen.current) setStored(choice);
  }, [userId]);

  useEffect(() => {
    onScreen.current = true;
    void read();
    return () => {
      onScreen.current = false;
    };
  }, [read]);

  if (!userId || stored === 'unavailable') return null;

  const change = async (granted: boolean) => {
    setSaving(granted);
    setError(null);
    const result = await saveMarketingChoice(userId, { granted, language, source: 'settings' });
    if (!onScreen.current) return;
    if (result === 'stored') setStored(granted ? 'yes' : 'no');
    else if (result === 'limited') setError('limited');
    // A preview records nothing by design, but a withdrawal that did not happen is never passed over.
    else if (result === 'failed' || !granted) setError('saveError');
    setSaving(null);
  };

  const [ask, rest] = marketingConsentParts(language);
  const unreadable = stored === 'unknown';
  const errorText = unreadable ? copy.loadError : error && copy[error];

  return (
    <section className="mb-6">
      <SettingsSectionTitle>{copy.sectionTitle}</SettingsSectionTitle>
      <SettingsGroupCard>
        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-body-md font-medium text-on-surface">{ask}</p>
            <p className="mt-1 text-label-sm text-secondary">{rest}</p>
            {errorText && (
              <p role="alert" className="mt-1 text-label-sm text-error">
                {errorText}
              </p>
            )}
          </div>
          {unreadable ? (
            <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={() => void read()}>
              {messages.favorites.retry}
            </Button>
          ) : (
            <SettingsToggle
              checked={saving ?? stored === 'yes'}
              disabled={stored === null || saving !== null}
              onChange={(granted) => void change(granted)}
              ariaLabel={MARKETING_CONSENT_TEXT[language]}
            />
          )}
        </div>
      </SettingsGroupCard>
    </section>
  );
});
