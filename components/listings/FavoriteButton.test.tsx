import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, click, render } from '@/components/test/render';
import { getMessages } from '@/messages';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), toggle: vi.fn(), remove: vi.fn(), pathname: '/', stored: false }));
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }));
vi.mock('@/components/ui/toaster', () => ({ toast: mocks.toast }));
vi.mock('@/components/ugc/AuthPromptModal', () => ({ AuthPromptModal: () => null }));
vi.mock('@/lib/favorites/useFavorites', () => ({
  useFavorites: () => ({ isFavorite: () => mocks.pathname === '/favorites' || mocks.stored, isAuthed: true, toggle: mocks.toggle, remove: mocks.remove }),
}));

import { FavoriteButton } from './FavoriteButton';

const copy = getMessages('en').favorites;
const onRemoved = vi.fn();
const tap = async () => {
  const container = await render(<FavoriteButton listingId="x" onRemoved={onRemoved} />);
  const button = container.querySelector('button')!;
  await click(button);
  await act(async () => {});
  return button.getAttribute('aria-pressed');
};

beforeEach(() => {
  mocks.pathname = '/';
  mocks.stored = false;
  vi.clearAllMocks();
});
afterEach(cleanup);

it.each([
  ['saved', true, 'true', []],
  ['kept', true, 'true', [[copy.notSynced]]],
  ['refused', false, 'false', [[copy.loadError]]],
])('a like that is %s says so', async (result, favorited, pressed, toasts) => {
  mocks.toggle.mockImplementation(async () => {
    mocks.stored = favorited;
    return { favorited, result };
  });
  expect(await tap()).toBe(pressed);
  expect(mocks.toast.mock.calls).toEqual(toasts);
});

it.each([
  ['saved', copy.removed, 1],
  ['kept', copy.notSynced, 1],
  ['refused', copy.loadError, 0],
])('a removal on the favourites page that is %s says so', async (result, message, removed) => {
  mocks.pathname = '/favorites';
  mocks.remove.mockResolvedValue({ favorited: result === 'refused', result });
  await tap();
  expect(mocks.toast.mock.calls).toEqual([[message]]);
  expect(onRemoved).toHaveBeenCalledTimes(removed);
});

it('shows what the store says once the like is done, not what was tapped', async () => {
  // Another tab took the like back before the answer came.
  mocks.toggle.mockResolvedValue({ favorited: true, result: 'saved' });
  expect(await tap()).toBe('false');
});

it('leaves the heart and the message to a later tap', async () => {
  const done: ((change: unknown) => void)[] = [];
  mocks.toggle.mockImplementation(() => new Promise((resolve) => done.push(resolve)));
  mocks.stored = true;
  const container = await render(<FavoriteButton listingId="x" />);
  const button = container.querySelector('button')!;
  await click(button); // off
  await click(button); // on
  await click(button); // off, and not in the store yet
  await act(async () => done[0]({ favorited: false, result: 'superseded' }));
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(mocks.toast).not.toHaveBeenCalled();
});
