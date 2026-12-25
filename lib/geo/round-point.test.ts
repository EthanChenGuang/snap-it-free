import { describe, expect, it } from 'vitest';
import { haversineKm } from './haversine';
import { roundPoint } from './round-point';

describe('roundPoint', () => {
  it('keeps three decimals', () => {
    expect(roundPoint({ lat: 45.4387654, lng: 12.3354321 })).toEqual({ lat: 45.439, lng: 12.335 });
  });

  it('moves a point by less than 80 m anywhere in the supported area', () => {
    for (const lat of [40.7004999, 43.7704999, 45.7004999]) {
      const point = { lat, lng: 12.3354999 };
      expect(haversineKm(point, roundPoint(point))).toBeLessThan(0.08);
    }
  });

  it('leaves a rounded point alone', () => {
    const point = { lat: 45.439, lng: 12.335 };
    expect(roundPoint(point)).toEqual(point);
  });
});
