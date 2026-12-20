// Client for the server-side Rider route service (edge function `rider-route`).
// Privacy: only order ids are sent — never coordinates and never the rider's position. Credentials live on the server.
// Efficiency: identical requests share one in-flight promise; successful routes are remembered for the session; "unavailable"
// answers are remembered briefly so a failing provider is not hammered by re-renders or GPS updates.
export type RouteLine = [number, number][];
export type RiderRouteResult =
  | { status: 'ok'; line: RouteLine; km: number; minutes: number }
  | { status: 'unavailable'; reason: 'routing_not_configured' | 'not_eligible' | 'no_route' | 'network' | 'error' };

export type RouteFetcher = (orderIds: string[]) => Promise<unknown>;
const OK_TTL_MS = 30 * 60 * 1000;
const FAIL_TTL_MS = 60 * 1000;

export function routeRequestKey(orderIds: string[]): string { return orderIds.join('>'); } // ORDER MATTERS: stop sequence changes the route

export function normaliseRouteResponse(data: unknown): RiderRouteResult {
  const d = data as { status?: string; line?: unknown; km?: unknown; minutes?: unknown; reason?: string } | null;
  if (d?.status === 'ok' && Array.isArray(d.line) && d.line.length > 1 && typeof d.km === 'number' && typeof d.minutes === 'number'
      && d.line.every(p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))) {
    return { status: 'ok', line: d.line as RouteLine, km: d.km, minutes: d.minutes };
  }
  const reason = d?.reason;
  return { status: 'unavailable', reason: reason === 'routing_not_configured' || reason === 'not_eligible' || reason === 'no_route' ? reason : 'error' };
}

export function createRiderRouteClient(fetcher: RouteFetcher, now: () => number = Date.now) {
  const done = new Map<string, { at: number; result: RiderRouteResult }>();
  const inflight = new Map<string, Promise<RiderRouteResult>>();
  return {
    get(orderIds: string[]): Promise<RiderRouteResult> {
      const key = routeRequestKey(orderIds);
      const hit = done.get(key);
      if (hit && now() - hit.at < (hit.result.status === 'ok' ? OK_TTL_MS : FAIL_TTL_MS)) return Promise.resolve(hit.result);
      const running = inflight.get(key);
      if (running) return running;
      const p = fetcher(orderIds)
        .then(normaliseRouteResponse, (): RiderRouteResult => ({ status: 'unavailable', reason: 'network' }))
        .then(result => { done.set(key, { at: now(), result }); return result; })
        .finally(() => { inflight.delete(key); });
      inflight.set(key, p);
      return p;
    },
    forget(orderIds: string[]) { done.delete(routeRequestKey(orderIds)); },
    clear() { done.clear(); },
  };
}
