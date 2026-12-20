/**
 * Single-flight refresh coordination for the Rider dashboard.
 * - At most one cycle runs at a time (no overlapping requests, no stale response racing a newer one).
 * - A request made while a cycle is in flight queues exactly ONE trailing cycle that starts after the request was made,
 *   so a caller that just changed server state (accept, pickup, go online) is never satisfied by data fetched before its change.
 * - Bursts (e.g. five realtime events from accepting a five-stop batch) collapse into a single trailing cycle.
 */
export function createSingleFlight(run: () => Promise<void>, maxCycleMs = 20000, onTimeout?: () => void): () => Promise<void> {
  let inflight: Promise<void> | null = null;
  let trailing: Promise<void> | null = null;
  const start = (): Promise<void> => {
    // Watchdog: a request that never settles (dead mobile network, no fetch timeout) must not block every later refresh. After
    // maxCycleMs the cycle is abandoned; the caller's generation guard (see runRefresh) discards whatever the abandoned cycle returns late.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watchdog = new Promise<void>(resolve => {
      timer = setTimeout(() => {
        // The caller must invalidate any state writes from the abandoned cycle before it can resolve late.
        try { onTimeout?.(); } catch { /* timeout reporting must never strand the scheduler */ }
        resolve();
      }, maxCycleMs);
    });
    const cycle: Promise<void> = Promise.race([run().catch(() => undefined), watchdog]).finally(() => { if (timer) clearTimeout(timer); if (inflight === cycle) inflight = null; });
    inflight = cycle;
    return cycle;
  };
  return () => {
    if (!inflight) return start();
    if (!trailing) {
      trailing = inflight.then(() => { trailing = null; return start(); });
    }
    return trailing;
  };
}

/** Trailing-edge debounce with cancel; used for realtime and push events. */
export function createDebouncer(fn: () => void, waitMs: number): { call: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    call() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; fn(); }, waitMs);
    },
    cancel() { if (timer) { clearTimeout(timer); timer = null; } },
  };
}
