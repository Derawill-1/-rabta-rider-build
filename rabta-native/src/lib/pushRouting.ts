// Pure helpers for Rider push notifications (no React Native imports: unit tested).
export type PushData = { type: 'new_delivery'; outboxId: string; orderId: string; batchId: string | null; orderCount: number };

/** Validates the data payload of a notification. Anything unexpected returns null and is ignored. */
export function parsePushData(raw: unknown): PushData | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (d.type !== 'new_delivery') return null;
  const str = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);
  const outboxId = str(d.outbox_id), orderId = str(d.order_id);
  if (!outboxId || !orderId) return null;
  const count = Number(d.order_count);
  return { type: 'new_delivery', outboxId, orderId, batchId: d.batch_id == null ? null : str(d.batch_id), orderCount: Number.isFinite(count) && count >= 1 ? Math.min(Math.floor(count), 500) : 1 };
}

/** What the Rider app does on a tap or foreground arrival. A rider with an active task stays on it. */
export function routeForPush(data: PushData | null, hasActiveTask: boolean): { tab: 'available' | 'active' | null; refresh: boolean } {
  if (!data) return { tab: null, refresh: false };
  return { tab: hasActiveTask ? 'active' : 'available', refresh: true };
}

/** A notification response is handled once, even if the hook delivers it again after a re-render. */
export function createHandledTracker(limit = 50) {
  const seen: string[] = [];
  return {
    firstTime(id: string): boolean {
      if (seen.includes(id)) return false;
      seen.push(id); if (seen.length > limit) seen.shift();
      return true;
    },
  };
}

export const REGISTRATION_RETRY_MS = [0, 5000, 30000];
export function platformFor(os: string): 'android' | 'ios' | null { return os === 'android' ? 'android' : os === 'ios' ? 'ios' : null; }
