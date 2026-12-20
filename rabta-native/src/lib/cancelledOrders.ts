// Mirror of src/cancelledOrders.ts (web). Keep both in sync; covered by tests/unit/contactVerification.test.mjs.
// rabta_admin_create_replacement_order) enforces the same rules; this only decides what the screen offers.
export type CaseStatus = 'open' | 'reviewing' | 'resolved';
export type CancelledRow = {
  order_id: string; case_status: string; replacement_order_id?: string | null; refund_amount?: number | string | null;
  charge_amount?: number | string | null; service_fee?: number | string | null; reason?: string | null;
};

export const CASE_STATUSES: CaseStatus[] = ['open', 'reviewing', 'resolved'];

/** Returns an error message, or null when the case update is allowed. Resolving always needs an explanatory note. */
export function validateCaseUpdate(status: string, note: string): string | null {
  if (!CASE_STATUSES.includes(status as CaseStatus)) return 'Choose a case status.';
  if (status === 'resolved' && note.trim().length < 5) return 'Write a resolution note (at least 5 characters) before resolving.';
  return null;
}

/** A replacement is a NEW order; it is offered once per cancelled order and only to staff who can manage cases. */
export function canCreateReplacement(row: CancelledRow, canManage: boolean): boolean {
  return canManage && !row.replacement_order_id;
}

export const money = (v: unknown): string => {
  const n = Number(v);
  return v == null || v === '' || !Number.isFinite(n) ? '—' : n.toFixed(3);
};
