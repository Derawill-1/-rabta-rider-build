/**
 * Short-lived memory of evidence already uploaded during the CURRENT confirmation attempt, so a retry after a transient NETWORK
 * failure does not force a second photo. It is deliberately narrow:
 *  - keyed by task + order + stage (pickup/delivery); skip and return actions never use or create evidence;
 *  - expires after 10 minutes;
 *  - is forgotten after success and after ANY non-network failure (e.g. outside the geofence, weak GPS, server rejection), because the
 *    stored photo was taken at the wrong place or the server did not accept it, and the rider must photograph again at the right spot.
 */
export type StopAction = 'pickup' | 'skip' | 'deliver' | 'return';
export function evidenceKey(taskId: string, orderId: string, action: StopAction): string | null {
  if (action === 'pickup') return `${taskId}:${orderId}:pickup`;
  if (action === 'deliver') return `${taskId}:${orderId}:delivery`;
  return null;
}
export function isNetworkFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && /network request failed|failed to fetch|timed? ?out|timeout|offline|connection (lost|reset|refused)|no internet/i.test(message);
}
export function createEvidenceMemory(ttlMs = 10 * 60 * 1000, now: () => number = Date.now) {
  const stored = new Map<string, number>();
  return {
    remember(key: string | null) { if (key) stored.set(key, now()); },
    has(key: string | null): boolean {
      if (!key) return false;
      const at = stored.get(key);
      if (at === undefined) return false;
      if (now() - at > ttlMs) { stored.delete(key); return false; }
      return true;
    },
    forget(key: string | null) { if (key) stored.delete(key); },
    clear() { stored.clear(); },
  };
}


/**
 * Remembers a photo that was uploaded but whose evidence record is not confirmed (ambiguous network failure).
 * A retry for the SAME task/order/stage re-sends the record for the SAME storage path (the server treats that as idempotent),
 * so no second upload and no second evidence row. Entries expire before the server's 3-minute capture window closes.
 */
export type PendingUpload = { path: string; capturedAt: string };
export function createPendingUploadMemory(ttlMs = 150_000, now: () => number = Date.now) {
  const items = new Map<string, { value: PendingUpload; at: number }>();
  return {
    remember(key: string | null, value: PendingUpload) { if (key) items.set(key, { value, at: now() }); },
    get(key: string | null): PendingUpload | null {
      if (!key) return null;
      const hit = items.get(key);
      if (!hit) return null;
      if (now() - hit.at > ttlMs) { items.delete(key); return null; }
      return hit.value;
    },
    forget(key: string | null) { if (key) items.delete(key); },
    clear() { items.clear(); },
  };
}
