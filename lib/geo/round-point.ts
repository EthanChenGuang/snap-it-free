/**
 * Three decimals: at most about 70 m away in Italy. What leaves the browser for a place name, and what a new
 * listing stores and shows, is this point and never the exact one.
 */
export function roundPoint({ lat, lng }: { lat: number; lng: number }): { lat: number; lng: number } {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return { lat: round(lat), lng: round(lng) };
}
