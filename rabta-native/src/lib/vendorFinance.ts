// Pure Vendor finance helpers (wallet, payments, refunds, returns). No React imports: unit tested.
export type Row = Record<string, any>;
export type LedgerKind = 'order' | 'credit' | 'payment' | 'charge' | 'wallet';
export type LedgerFilter = 'all' | LedgerKind | 'manual_order' | 'api_order' | 'cancellation_refund' | 'historical_topup';

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const round3 = (n: number) => Math.round(n * 1000) / 1000;
export const money = (v: unknown) => num(v).toFixed(3) + ' KWD';

/** Payment record status as shown to the vendor. Only 'confirmed' means RABTA has verified the transfer. */
export function paymentStatusLabel(status: unknown): { label: string; tone: 'success' | 'attention' | 'danger' | 'neutral' } {
  switch (String(status ?? '')) {
    case 'confirmed': return { label: 'Confirmed by RABTA', tone: 'success' };
    case 'pending_review': return { label: 'Awaiting RABTA confirmation', tone: 'attention' };
    case 'rejected': return { label: 'Rejected', tone: 'danger' };
    case 'expired': return { label: 'Expired before confirmation', tone: 'danger' };
    default: return { label: String(status ?? 'Unknown').replace(/_/g, ' '), tone: 'neutral' };
  }
}

/** Per-order money summary built from wallet history and outstanding cancellation charges. */
export function orderMoney(order: Row, walletHistory: Row[], charges: Row[]) {
  const id = String(order.id);
  const refundCredit = round3(walletHistory
    .filter(x => String(x.order_id ?? '') === id && String(x.transaction_type) === 'cancellation_credit')
    .reduce((a, x) => a + num(x.amount), 0));
  const cancellationCharge = round3(charges.filter(x => String(x.order_id ?? '') === id).reduce((a, x) => a + num(x.amount), 0));
  return { fee: num(order.rabta_service_fee), creditApplied: num(order.credit_applied), refundCredit, cancellationCharge };
}

/** Text for the order card about returns/refunds. Null when nothing needs saying. */
export function returnRefundNote(order: Row, m: ReturnType<typeof orderMoney>): string | null {
  const st = String(order.status ?? '').toLowerCase().replace('canceled', 'cancelled');
  if (st === 'returned') return 'Returned to you after a failed or refused delivery.';
  if (st === 'cancelled') {
    const parts: string[] = [];
    if (m.refundCredit > 0) parts.push(`Refund credit ${money(m.refundCredit)} added to your wallet.`);
    else if (m.creditApplied > 0 || order.payment_status === 'paid') parts.push('Any refund is credited to your wallet after review.');
    if (m.cancellationCharge > 0) parts.push(`Cancellation charge ${money(m.cancellationCharge)}.`);
    return parts.length ? parts.join(' ') : null;
  }
  return null;
}

export type LedgerItem = { id: string; date: string | null; kind: LedgerKind; title: string; amount: number; signed: number; status?: string; details: Row };

/** One chronological ledger. `signed` is positive for money in (credits) and negative for money out (charges, payments). */
export function buildLedger(input: { orders: Row[]; walletHistory: Row[]; payments: Row[]; charges: Row[]; vendorRef: (o: Row) => string }): LedgerItem[] {
  const items: LedgerItem[] = [];
  for (const o of input.orders) {
    const m = orderMoney(o, input.walletHistory, input.charges);
    items.push({ id: 'o:' + o.id, date: o.created_at ?? null, kind: 'order', title: 'Order ' + input.vendorRef(o) + ' · ' + o.order_number,
      amount: m.fee, signed: -m.fee, status: String(o.payment_status ?? 'unpaid'),
      details: { status: o.status, payment_status: o.payment_status, service_fee: o.rabta_service_fee, credit_applied: o.credit_applied, paid_at: o.paid_at, source_channel: o.source_channel, api_integration_vendor_user_id: o.api_integration_vendor_user_id, external_order_reference: o.external_order_reference, cancellation_charge: m.cancellationCharge || undefined, refund_credit: m.refundCredit || undefined } });
  }
  for (const x of input.walletHistory) {
    const credit = String(x.direction ?? '') === 'credit' || String(x.transaction_type) === 'cancellation_credit';
    const amt = num(x.amount);
    items.push({ id: 'w:' + x.id, date: x.created_at ?? null, kind: String(x.transaction_type) === 'cancellation_credit' ? 'credit' : 'wallet',
      title: String(x.description ?? x.transaction_type ?? 'Wallet activity'), amount: amt, signed: credit ? amt : -amt, details: x });
  }
  for (const x of input.payments) {
    items.push({ id: 'p:' + x.id, date: x.submitted_at ?? null, kind: 'payment', title: 'Manual payment reference',
      amount: num(x.amount), signed: -num(x.amount), status: String(x.status ?? ''), details: x });
  }
  for (const x of input.charges) {
    items.push({ id: 'c:' + x.id, date: x.created_at ?? null, kind: 'charge', title: 'Cancellation charge', amount: num(x.amount), signed: -num(x.amount), details: x });
  }
  return items.sort((a, b) => new Date(String(b.date ?? 0)).getTime() - new Date(String(a.date ?? 0)).getTime());
}

export const LEDGER_FILTERS: { key: LedgerFilter; label: string }[] = [
  { key: 'all', label: 'All activity' },
  { key: 'order', label: 'Orders' },
  { key: 'manual_order', label: 'Manual orders' },
  { key: 'api_order', label: 'API orders' },
  { key: 'cancellation_refund', label: 'Cancellations & refunds' },
  { key: 'payment', label: 'Payments' },
  { key: 'historical_topup', label: 'Historical top-ups' },
];
export const filterLedger = (items: LedgerItem[], key: LedgerFilter) => {
  if (key === 'all') return items;
  if (key === 'manual_order' || key === 'api_order') return items.filter(i => {
    if (i.kind !== 'order') return false;
    const source = String(i.details.source_channel ?? '').toLowerCase();
    const isApi = source === 'api' || source === 'vendor_api' ||
      Boolean(i.details.api_integration_vendor_user_id) || Boolean(i.details.external_order_reference);
    return key === 'api_order' ? isApi : !isApi;
  });
  if (key === 'cancellation_refund') return items.filter(i =>
    i.kind === 'credit' || i.kind === 'charge' ||
    /cancel|refund|return/.test(String(i.details.transaction_type ?? '').toLowerCase()) ||
    Number(i.details.cancellation_charge ?? 0) > 0 || Number(i.details.refund_credit ?? 0) > 0
  );
  if (key === 'historical_topup') return items.filter(i =>
    /top.?up/.test(String(i.details.transaction_type ?? i.details.entry_type ?? '').toLowerCase())
  );
  return items.filter(i => i.kind === key);
};

/** Hide internal fields from the expanded detail list. */
const HIDDEN = new Set(['id', 'vendor_user_id', 'order_id', 'created_by', 'idempotency_key', 'metadata']);
export function visibleDetails(details: Row, max = 12): [string, string][] {
  return Object.entries(details)
    .filter(([k, v]) => !HIDDEN.has(k) && v != null && v !== '')
    .slice(0, max)
    .map(([k, v]) => [k.replace(/_/g, ' '), typeof v === 'object' ? JSON.stringify(v) : String(v)]);
}
