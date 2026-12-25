'use client';

import { useEffect, useState } from 'react';
import { LONG_TOAST_MS, toast } from '@/components/ui/toaster';
import { useMessages } from '@/lib/i18n/useMessages';
import { isMarketingChoiceEnabled, readMarketingChoice, saveMarketingChoice } from '@/lib/marketing/choice';
import { marketingConsentParts } from '@/lib/marketing/consent-text';

/**
 * The optional question about marketing emails for the signed-in person. Offered only when it is certain that this
 * person has not agreed yet: an unticked box must never look like, or cause, a withdrawal.
 */
export function useMarketingChoice(userId: string | undefined) {
  const { messages, language } = useMessages();
  // Both name their person, so that nothing carries over when the account changes.
  const [offeredTo, setOfferedTo] = useState<string>();
  const [tickedBy, setTickedBy] = useState<string>();

  useEffect(() => {
    setOfferedTo(undefined);
    setTickedBy(undefined);
    if (!userId || !isMarketingChoiceEnabled()) return;
    let cancelled = false;
    void readMarketingChoice(userId).then((stored) => {
      if (!cancelled && stored === 'no') setOfferedTo(userId);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const offered = userId !== undefined && offeredTo === userId;
  const ticked = offered && tickedBy === userId;

  /** Records a tick in the background. The next step is on screen by the time a failure is known. */
  const submit = () => {
    if (!ticked) return;
    void saveMarketingChoice(userId, { granted: true, language, source: 'onboarding' }).then((result) => {
      if (result === 'stored') return;
      const text = result === 'limited' ? messages.settings.marketing.limited : messages.onboarding.account.choiceNotSaved;
      toast(text, 'marketing-choice-error', LONG_TOAST_MS);
    });
  };

  return { offered, ticked, setTicked: (next: boolean) => setTickedBy(next ? userId : undefined), submit };
}

export function MarketingChoiceBox({ ticked, onChange }: { ticked: boolean; onChange: (ticked: boolean) => void }) {
  const { language } = useMessages();
  const [ask, rest] = marketingConsentParts(language);
  return (
    <label
      className="mt-space-xs flex cursor-pointer items-start gap-space-sm rounded-2xl border-2 border-[#1A1A2E]/20 bg-white/60 p-3"
      data-testid="marketing-choice"
    >
      <input
        type="checkbox"
        className="h-6 w-6 shrink-0 accent-[#00A6A6]"
        checked={ticked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0 text-pretty text-[14px] leading-[1.45] text-[#1A1A2E]">
        {ask} <span className="mt-0.5 block text-[13px] text-[#4A4A5E]">{rest}</span>
      </span>
    </label>
  );
}
