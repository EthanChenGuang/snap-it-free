import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, click, render } from '@/components/test/render';
import { getMessages } from '@/messages';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), toggle: vi.fn(), remove: vi.fn(), pathname: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }));
vi.mock('@/components/ui/toaster', () => ({ toast: mocks.toast }));
vi.mock('@/components/ugc/AuthPromptModal', () => ({ AuthPromptModal: () => null }));
vi.mock('@/lib/favorites/useFavorites', () => ({
  useFavorites: () => ({ isFavorite: () => mocks.pathname === '/favorites', isAuthed: true, toggle: mocks.toggle, remove: mocks.remove }),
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
  vi.clearAllMocks();
});
afterEach(cleanup);

it.each([
  ['saved', true, 'true', []],
  ['kept', true, 'true', [[copy.notSynced]]],
  ['refused', false, 'false', [[copy.loadError]]],
])('a like that is %s says so', async (result, favorited, pressed, toasts) => {
  mocks.toggle.mockResolvedValue({ favorited, result });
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
