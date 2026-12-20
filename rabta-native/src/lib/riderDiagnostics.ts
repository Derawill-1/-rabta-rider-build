/**
 * Safe, in-memory pickup/delivery timing diagnostics and a tiny TTL cache.
 * Records ONLY stage names and durations (ms) plus GPS accuracy/age. No identifiers, coordinates, names or tokens ever enter here.
 */
export type StageName = 'gps' | 'settings' | 'camera' | 'upload' | 'record' | 'regps' | 'verify' | 'refresh';

export type StageTimer = {
  /** Run `fn`, add its elapsed time to `stage` (repeat calls accumulate), and re-throw any error after recording. */
  time<T>(stage: StageName, fn: () => Promise<T>): Promise<T>;
  note(key: string, value: number | string | null | undefined): void;
  snapshot(): { stages: Partial<Record<StageName, number>>; notes: Record<string, number | string>; totalMs: number };
  /** One short line a rider or tester can read out: "GPS 1.8s · camera 4.2s · total 12.0s". */
  summary(): string;
};

const LABEL: Record<StageName, string> = { gps: 'GPS', settings: 'settings', camera: 'camera', upload: 'upload', record: 'evidence', regps: 'GPS recheck', verify: 'server check', refresh: 'refresh' };

export function createStageTimer(now: () => number = Date.now): StageTimer {
  const started = now();
  const stages: Partial<Record<StageName, number>> = {};
  const notes: Record<string, number | string> = {};
  return {
    async time(stage, fn) {
      const t0 = now();
      try { return await fn(); } finally { stages[stage] = (stages[stage] ?? 0) + (now() - t0); }
    },
    note(key, value) { if (value != null && value !== '') notes[key] = value; },
    snapshot() { return { stages: { ...stages }, notes: { ...notes }, totalMs: now() - started }; },
    summary() {
      const secs = (ms: number) => (ms / 1000).toFixed(1) + 's';
      const parts = (Object.keys(LABEL) as StageName[]).filter(k => stages[k] != null).map(k => `${LABEL[k]} ${secs(stages[k] as number)}`);
      if (typeof notes.gpsAccuracyM === 'number') parts.push(`accuracy ${Math.round(notes.gpsAccuracyM)} m`);
      parts.push(`total ${secs(now() - started)}`);
      return parts.join(' · ');
    },
  };
}

export type TtlCache<T> = { get(): T | undefined; set(value: T): void; clear(): void };

export function createTtlCache<T>(ttlMs: number, now: () => number = Date.now): TtlCache<T> {
  let value: T | undefined; let at = 0; let has = false;
  return {
    get() { return has && now() - at < ttlMs ? value : undefined; },
    set(v) { value = v; at = now(); has = true; },
    clear() { value = undefined; has = false; },
  };
}
