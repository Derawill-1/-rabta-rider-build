// Pure model for map rendering. Coordinates are never rounded here: full precision is preserved.
export type MapPoint = {
  lat: number | null | undefined;
  lng: number | null | undefined;
  label: string;
  color?: string;
  /** 'pickup' draws a "P" marker; 'rider' a small dot for the rider's last known position (never part of a route); 'stop' draws its number; default draws a plain pin. */
  kind?: 'pickup' | 'stop' | 'pin' | 'rider';
  /** Display number for kind 'stop' (1-based). */
  n?: number;
};
export type ValidPoint = MapPoint & { lat: number; lng: number };

export function validPoints(points: MapPoint[]): ValidPoint[] {
  return points.filter(p =>
    typeof p.lat === 'number' && typeof p.lng === 'number' &&
    Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180) as ValidPoint[];
}

/** Stable identity of a point set; the WebView is only rebuilt when this changes. */
export function pointsKey(points: MapPoint[], flags: { selectable: boolean; route: boolean; rtl: boolean; dark: boolean; lang: string }): string {
  return JSON.stringify([validPoints(points).map(p => [p.lat, p.lng, p.label, p.color ?? '', p.kind ?? 'pin', p.n ?? 0]), flags]);
}

/** OSRM expects lng,lat pairs separated by semicolons. Returns null for fewer than two points. */
export function osrmPath(points: { lat: number; lng: number }[]): string | null {
  if (points.length < 2) return null;
  return points.map(p => `${p.lng},${p.lat}`).join(';');
}

/** Straight-line distance in metres (haversine), used as an honest fallback when no road route is available. */
export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
