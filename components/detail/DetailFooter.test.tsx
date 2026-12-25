import { afterEach, expect, it } from 'vitest';
import { byText, cleanup, render } from '@/components/test/render';
import { getMessages } from '@/messages';
import { DetailFooter } from './DetailFooter';

afterEach(cleanup);

it.each(['en', 'it', 'zh'] as const)('Contact opens an email to support (%s)', async (language) => {
  const page = await render(<DetailFooter />, language);
  const link = byText(page, 'a', getMessages(language).detail.footerContact);
  expect(link?.getAttribute('href')).toBe('mailto:support@laoxiang.app');
});
