export type EmptyOffersReason = 'offline' | 'suspended' | 'none';
/** Why the offer list is empty. The server returns [] for offline and suspended riders alike, so the app must say which. */
export function emptyOffersReason(input: { online: boolean; suspendedUntil: string | null; now?: number }): EmptyOffersReason {
  const until = input.suspendedUntil ? Date.parse(input.suspendedUntil) : NaN;
  if (Number.isFinite(until) && until > (input.now ?? Date.now())) return 'suspended';
  if (!input.online) return 'offline';
  return 'none';
}
