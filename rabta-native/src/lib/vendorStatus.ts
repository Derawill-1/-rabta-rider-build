// Vendor-facing explanations of the verification and API lifecycles. Mirrors src/vendorStatus.ts (web).
export type VendorTone = 'success' | 'attention' | 'danger' | 'neutral';

/** Contact verification (WhatsApp + local call). Orders may be created while this runs in parallel. */
export function verificationInfo(profile: { contact_verification_status?: unknown; account_status?: unknown; contact_verification_note?: unknown }) {
  const st = String(profile.contact_verification_status || (profile.account_status === 'verified' ? 'verified' : 'pending'));
  const note = String(profile.contact_verification_note ?? '').trim();
  switch (st) {
    case 'verified': return { status: st, tone: 'success' as VendorTone, label: 'Verified', message: 'RABTA has verified your WhatsApp and phone contact.', needsAction: false, note };
    case 'update_requested': return { status: st, tone: 'attention' as VendorTone, label: 'Update requested', message: 'RABTA needs you to update your business details. Open Account, correct them and save.', needsAction: true, note };
    case 'unreachable': return { status: st, tone: 'danger' as VendorTone, label: 'Contact unreachable', message: 'RABTA could not reach you. Check your WhatsApp and phone number in Account.', needsAction: true, note };
    default: return { status: 'pending', tone: 'attention' as VendorTone, label: 'Verification in progress', message: 'RABTA is checking your WhatsApp and phone contact. You can create delivery requests meanwhile.', needsAction: false, note };
  }
}

/** API integration lifecycle: pending -> active | revoked; active <-> suspended; revoked is permanent. */
export function apiStatusInfo(status: unknown, globalEnabled = true) {
  const st = String(status ?? '');
  const base = (tone: VendorTone, label: string, message: string, canIssueKeys: boolean, canRequestAgain = false) => ({ status: st, tone, label, message, canIssueKeys, canRequestAgain });
  switch (st) {
    case 'active': return globalEnabled
      ? base('success', 'Active', 'Your integration is approved. You can create API keys and save a webhook.', true)
      : base('attention', 'Active (paused by platform)', 'Your integration is approved, but the Platform Owner has disabled API credentials globally for now.', false);
    case 'pending': return base('attention', 'Awaiting approval', 'RABTA is reviewing your API access request. You will be notified of the decision.', false);
    case 'suspended': return base('attention', 'Suspended', 'Your API access is suspended. Existing keys do not work until RABTA reactivates it. Contact RABTA support.', false);
    case 'revoked': return base('danger', 'Revoked', 'Your API access was permanently revoked and cannot be restored. Contact RABTA support if you believe this is a mistake.', false);
    default: return base('neutral', 'Not requested', 'Request API access to connect your online store. Order intake through the API is not yet activated.', false, true);
  }
}
