/**
 * Single authoritative Online/Offline control.
 * One confirmed state, one guarded operation. The confirmed state only ever changes to what the SERVER returned.
 * - Rapid taps while a request is in flight are ignored (no second write).
 * - Going online first requires the device prerequisites (permissions + GPS switched on); going offline never does.
 * - Any failure restores the previously confirmed state and returns a retryable error.
 */
export type AvailabilityPending = null | 'going_online' | 'going_offline';
export type ToggleOutcome =
  | { ok: true; online: boolean }
  | { ok: false; reason: 'busy' | 'precheck_failed' | 'save_failed'; message?: string; online: boolean };

export type AvailabilityToggleDeps = {
  /** Writes the requested state and returns the state the server confirmed. */
  save(goOnline: boolean): Promise<boolean>;
  /** Device prerequisites for going online (approval/shift are enforced server-side by the RPC). Return a message to refuse. */
  precheck?(): Promise<string | null>;
  onPending(pending: AvailabilityPending): void;
  onConfirmed(online: boolean): void;
  now?: () => number;
  onTiming?(info: { goOnline: boolean; ms: number; ok: boolean }): void;
};

export function createAvailabilityToggle(initialOnline: boolean, deps: AvailabilityToggleDeps) {
  let confirmed = initialOnline;
  let inFlight = false;
  const now = deps.now ?? Date.now;
  return {
    /** Adopt a state observed from the server (refresh / app restart). Never overrides an in-flight request's result. */
    sync(online: boolean) { if (!inFlight) { confirmed = online; } },
    get confirmed() { return confirmed; },
    get busy() { return inFlight; },
    async toggle(): Promise<ToggleOutcome> {
      if (inFlight) return { ok: false, reason: 'busy', online: confirmed };
      inFlight = true; // synchronous: a second tap in the same frame cannot pass this line
      const goOnline = !confirmed;
      const started = now();
      deps.onPending(goOnline ? 'going_online' : 'going_offline');
      try {
        if (goOnline && deps.precheck) {
          const refusal = await deps.precheck();
          if (refusal) { deps.onTiming?.({ goOnline, ms: now() - started, ok: false }); return { ok: false, reason: 'precheck_failed', message: refusal, online: confirmed }; }
        }
        const serverOnline = await deps.save(goOnline);
        confirmed = serverOnline;
        deps.onConfirmed(serverOnline);
        deps.onTiming?.({ goOnline, ms: now() - started, ok: true });
        return { ok: true, online: serverOnline };
      } catch (e) {
        deps.onTiming?.({ goOnline, ms: now() - started, ok: false });
        return { ok: false, reason: 'save_failed', message: e instanceof Error ? e.message : String(e), online: confirmed };
      } finally {
        inFlight = false;
        deps.onPending(null);
      }
    },
  };
}

export function toggleLabel(pending: AvailabilityPending, online: boolean, lang: 'en' | 'ar'): string {
  if (pending === 'going_online') return lang === 'ar' ? 'جارٍ الاتصال…' : 'Connecting…';
  if (pending === 'going_offline') return lang === 'ar' ? 'جارٍ التحول إلى غير متصل…' : 'Going offline…';
  if (online) return lang === 'ar' ? 'التحول إلى غير متصل' : 'Go Offline';
  return lang === 'ar' ? 'اتصل الآن' : 'Go Online';
}
