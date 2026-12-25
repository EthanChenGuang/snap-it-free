import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { OverlayShell } from '@/components/onboarding/OverlayShell';
import { LONG_TOAST_MS, Toaster, toast } from './toaster';

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
  vi.useRealTimers();
  await cleanup();
});
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const layer = (element: Element) => Number(/(?:^|\s)z-\[(\d+)\]/.exec(element.className)![1]);

it('lies above the introduction', async () => {
  const page = await render(
    <>
      <OverlayShell labelledBy="x" testId="overlay">{null}</OverlayShell>
      <Toaster />
    </>,
  );
  expect(layer(page.querySelector('ol')!)).toBeGreaterThan(layer(page.querySelector('[data-testid="overlay"]')!));
});

it('keeps a short message for 2.5 s and an important one for 6 s', async () => {
  const page = await render(<Toaster />);
  await act(async () => {
    toast('short', 'short');
    toast('important', 'important', LONG_TOAST_MS);
  });
  const shown = () => ['short', 'important'].filter((id) => page.querySelector(`[data-testid="${id}"]`));
  await wait(2400);
  expect(shown()).toEqual(['short', 'important']);
  await wait(200);
  expect(shown()).toEqual(['important']);
  await wait(3300);
  expect(shown()).toEqual(['important']);
  await wait(200);
  expect(shown()).toEqual([]);
});
