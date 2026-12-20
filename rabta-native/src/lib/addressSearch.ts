// Pure helpers for Kuwait address search. No React imports: unit tested.
export type Suggestion = { place_id: number; display_name: string; lat: string; lon: string; address?: Record<string, string> };
export type KuwaitAddressResult = { label: string; area: string; street: string; building: string; lat: number; lng: number };

export const MIN_TERM = 3;
export const normalizeTerm = (v: string) => v.trim().replace(/\s+/g, ' ');

/** Search only for a real, new term: long enough and different from the term already answered. */
export function shouldSearch(term: string, lastSearched: string | null): boolean {
  const t = normalizeTerm(term);
  return t.length >= MIN_TERM && t !== lastSearched;
}

/** Maps a Nominatim item to the app result. Coordinates keep full precision; invalid coordinates return null. */
export function toResult(item: Suggestion): KuwaitAddressResult | null {
  const lat = Number(item.lat), lng = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const a = item.address ?? {};
  const area = a.suburb || a.neighbourhood || a.city_district || a.town || a.city || a.village || a.county || '';
  const street = a.road || a.pedestrian || a.residential || '';
  const building = a.house_number || a.building || '';
  const label = item.display_name || [area, street, building].filter(Boolean).join(', ');
  return { label, area, street, building, lat, lng };
}

/** Kuwait bounding box used elsewhere for saved pins; a pin outside it is not trusted. */
export const inKuwait = (lat: number, lng: number) => lat >= 28.4 && lat <= 30.2 && lng >= 46.5 && lng <= 48.7;

/** Keeps only the most recent request's answer. */
export function createLatest() {
  let current = 0;
  return { next: () => ++current, isCurrent: (id: number) => id === current };
}
