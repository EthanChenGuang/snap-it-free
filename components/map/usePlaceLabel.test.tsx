import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { cleanup, jsonResponse, render } from '@/components/test/render';
import { usePlaceLabel } from '@/lib/geo/use-place-label';

const fetchMock = vi.fn(async (_url: string) => jsonResponse(200, { label: 'Venezia' }));

function Label({ lat, lng }: { lat: number; lng: number }) {
  return <p>{usePlaceLabel(lat, lng, 'it', 'fallback').label}</p>;
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(async () => {
  await cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('asks for the place name with a rounded point only', async () => {
  const page = await render(<Label lat={45.4387654} lng={12.3354321} />);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(page.textContent).toBe('Venezia');
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/geo/reverse?lat=45.439&lng=12.335&lang=it']);
});
