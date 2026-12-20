// Mirror of src/orderStatus.ts (web). Keep both in sync; behaviour is covered by tests/unit/orderStatus.test.mjs.
export type Tone = 'success' | 'attention' | 'neutral' | 'danger';

/** Normalises cancelled / canceled / CANCELLED to one spelling. */
export function normStatus(s: unknown): string {
  const v = String(s ?? '').trim().toLowerCase().replace(/\s+/g, '_');
  return v === 'canceled' ? 'cancelled' : v;
}

const ACTIVE = ['confirmed', 'assigned', 'picked_up', 'in_transit'];

export type BulkStatus =
  | 'pending' | 'in_progress' | 'partially_delivered' | 'delivered' | 'partially_cancelled' | 'cancelled';

/** Aggregate status of a bulk batch derived from its children. Cancelled children are reported separately. */
export function bulkAggregate(children: { status?: unknown }[]): BulkStatus {
  const st = children.map((c) => normStatus(c.status));
  if (!st.length) return 'pending';
  const cancelled = st.filter((s) => s === 'cancelled').length;
  if (cancelled === st.length) return 'cancelled';
  const live = st.filter((s) => s !== 'cancelled');
  const delivered = live.filter((s) => s === 'delivered' || s === 'returned').length;
  if (cancelled > 0) return delivered === live.length ? 'partially_cancelled' : 'partially_cancelled';
  if (delivered === live.length) return 'delivered';
  if (delivered > 0) return 'partially_delivered';
  if (live.some((s) => ACTIVE.includes(s))) return 'in_progress';
  return 'pending';
}

export const BULK_LABEL: Record<BulkStatus, string> = {
  pending: 'Pending', in_progress: 'In progress', partially_delivered: 'Partially delivered',
  delivered: 'Delivered', partially_cancelled: 'Partially cancelled', cancelled: 'Cancelled',
};
export const BULK_TONE: Record<BulkStatus, Tone> = {
  pending: 'attention', in_progress: 'attention', partially_delivered: 'attention',
  delivered: 'success', partially_cancelled: 'neutral', cancelled: 'neutral',
};

/** Pay now is only valid for a live order whose payment has not been submitted or settled. */
export function canPayOrder(o: { status?: unknown; payment_status?: unknown; rabta_service_fee?: unknown }): boolean {
  const ps = String(o.payment_status ?? 'unpaid');
  return normStatus(o.status) !== 'cancelled' && !!o.rabta_service_fee && (ps === 'unpaid' || ps === '');
}

/** Cancel is only valid before pickup and never twice. */
export function canCancelOrder(o: { status?: unknown }): boolean {
  return ['pending', 'confirmed', 'assigned'].includes(normStatus(o.status));
}

/** Search text for an order: matches RABTA number, vendor reference, customer and partial fragments. */
export function orderMatches(o: Record<string, unknown>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [o.order_number, o.vendor_order_number, o.customer_name, o.customer_mobile]
    .some((v) => String(v ?? '').toLowerCase().includes(q));
}
