import { supabase } from './supabase';

export type Pt = { lat: number; lng: number };
export type Leg = { km: number; minutes: number };
export type Quote = { legs: Leg[]; singles: Leg[] | null; total: number };

const cache = new Map<string, Leg>();

// Same provider and rules as the web Vendor portal (src/lib/routing.ts). Replace both together if the provider changes.
async function route(a: Pt, b: Pt): Promise<Leg> {
  const key = `${a.lat.toFixed(5)},${a.lng.toFixed(5)};${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`);
  if (!res.ok) throw new Error('The route service is not available right now. Please try again.');
  const data = await res.json();
  const r = data?.routes?.[0];
  if (data?.code !== 'Ok' || !r) throw new Error('No road route was found between these locations.');
  const km = r.distance / 1000;
  const out = { km: Number(km.toFixed(2)), minutes: Number(Math.max(r.duration / 60, km * 0.8, 1).toFixed(1)) };
  cache.set(key, out);
  return out;
}

/** Quote from the pickup point through each delivery stop in order. The server re-prices authoritatively on submit. */
export async function quoteDeliveries(pickup: Pt, stops: Pt[], scheduleType: string, windowStart: string | null): Promise<Quote> {
  if (!stops.length) throw new Error('Add a delivery location first.');
  const legs: Leg[] = [];
  for (let i = 0; i < stops.length; i += 1) legs.push(await route(i === 0 ? pickup : stops[i - 1], stops[i]));
  const singles: Leg[] | null = stops.length > 1 ? await Promise.all(stops.map((s) => route(pickup, s))) : null;
  const q = await supabase.rpc('rabta_quote_delivery', {
    p_legs: legs, p_schedule_type: scheduleType, p_window_start: windowStart,
    p_live_traffic_factor: 1, p_singles: singles,
  });
  if (q.error) throw q.error;
  return { legs, singles, total: Number((q.data as { vendor_total?: number } | null)?.vendor_total ?? 0) };
}

export function amountDue(total: number, credit: number): number {
  const applied = Math.min(Math.max(credit, 0), total);
  return Math.max(0, Math.round((total - applied) * 1000) / 1000);
}

export function newIdempotencyKey(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  return g.crypto?.randomUUID ? g.crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
