import { afterEach, expect, it, vi } from 'vitest';
import { fetchReverseGeocodeLabel } from './nominatim';

afterEach(() => vi.unstubAllGlobals());

it('sends OpenStreetMap a rounded point, also when an older page asks with an exact one', async () => {
  const fetchMock = vi.fn(async (_url: URL) => Response.json({ address: { city: 'Venezia' } }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await fetchReverseGeocodeLabel(45.4387654, 12.3354321, 'it')).toBe('Venezia');
  const { searchParams } = fetchMock.mock.calls[0][0];
  expect([searchParams.get('lat'), searchParams.get('lon')]).toEqual(['45.439', '12.335']);
});
