// Pure helpers for Rider location verification. No React Native imports so they can be unit tested.

export type LocationFailureKind =
  | 'permission_denied'
  | 'services_off'
  | 'mock_location'
  | 'accuracy_unavailable'
  | 'accuracy_poor'
  | 'outside_radius'
  | 'unknown';

export const DEFAULT_MAX_ACCURACY_M = 300;

export type Fix = { latitude: number; longitude: number; accuracy: number | null | undefined; timestamp: number };

/** Returns the fix with the best (smallest positive) accuracy, or null when none has a usable accuracy. */
export function pickBestFix<T extends Pick<Fix, 'accuracy'>>(fixes: T[]): T | null {
  let best: T | null = null;
  for (const fix of fixes) {
    const a = fix.accuracy;
    if (a == null || !Number.isFinite(a) || a <= 0) continue;
    if (!best || a < (best.accuracy as number)) best = fix;
  }
  return best;
}

export function classifyFix(accuracy: number | null | undefined, maxAccuracy: number = DEFAULT_MAX_ACCURACY_M): 'ok' | 'accuracy_unavailable' | 'accuracy_poor' {
  if (accuracy == null || !Number.isFinite(accuracy) || accuracy <= 0) return 'accuracy_unavailable';
  return accuracy > maxAccuracy ? 'accuracy_poor' : 'ok';
}

/** Reads distance/radius details from both current and legacy server messages. */
export function parseGeofenceMessage(message: string): { distanceM: number; radiusM: number } | null {
  const patterns = [
    /Distance:\s*([0-9]+(?:\.[0-9]+)?)\s*m;\s*required radius:\s*([0-9]+(?:\.[0-9]+)?)\s*m/i,
    /You are\s+([0-9]+(?:\.[0-9]+)?)\s*metres?\s+from the stop[.;,]?\s*You must be within\s+([0-9]+(?:\.[0-9]+)?)\s*metres?/i,
    /You are\s+([0-9]+(?:\.[0-9]+)?)\s*meters?\s+from the stop[.;,]?\s*You must be within\s+([0-9]+(?:\.[0-9]+)?)\s*meters?/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(message);
    if (match) return { distanceM: Number(match[1]), radiusM: Number(match[2]) };
  }
  return null;
}

export function kindFromServerMessage(message: string): LocationFailureKind {
  if (parseGeofenceMessage(message)) return 'outside_radius';
  if (/GPS could not be verified/i.test(message)) return 'accuracy_poor';
  return 'unknown';
}

export type FailureDetail = { accuracyM?: number; maxAccuracyM?: number; distanceM?: number; radiusM?: number };

/** Message in English or Arabic. Numbers are plain digits; the screen renders them inside LTR isolates. */
export function describeLocationFailure(kind: LocationFailureKind, d: FailureDetail = {}, lang: 'en' | 'ar' = 'en'): string {
  const rd = (n: number | undefined) => (n == null ? '?' : String(Math.round(n)));
  const maxA = rd(d.maxAccuracyM ?? DEFAULT_MAX_ACCURACY_M);
  if (lang === 'ar') {
    switch (kind) {
      case 'permission_denied': return 'إذن الموقع مطلوب لتأكيد الاستلام أو التسليم. اسمح لتطبيق ربط بالوصول إلى الموقع من إعدادات الهاتف ثم حاول مجدداً.';
      case 'services_off': return 'خدمة الموقع (GPS) متوقفة على الجهاز. شغّلها ثم حاول مجدداً.';
      case 'mock_location': return 'أبلغ الجهاز عن موقع GPS وهمي. استخدم موقعاً حقيقياً أو اطلب مساعدة خدمة العملاء.';
      case 'accuracy_unavailable': return 'تعذر قراءة دقة GPS. انتقل إلى مكان مفتوح وانتظر بضع ثوانٍ ثم حاول مجدداً.';
      case 'accuracy_poor': return `إشارة GPS ضعيفة: الدقة ${rd(d.accuracyM)} م بينما المطلوب ${maxA} م أو أفضل. انتقل إلى مكان مفتوح وحاول مجدداً.`;
      case 'outside_radius': return `أنت على بعد ${rd(d.distanceM)} م من نقطة التوقف، ويجب أن تكون ضمن ${rd(d.radiusM)} م. اقترب وحاول مجدداً أو اطلب مساعدة خدمة العملاء.`;
      default: return 'تعذر التحقق من الموقع. حاول مجدداً أو اطلب مساعدة خدمة العملاء.';
    }
  }
  switch (kind) {
    case 'permission_denied':
      return 'Location permission is required to confirm pickup or delivery. Allow location for RABTA in your phone settings, then try again.';
    case 'services_off':
      return 'Device location (GPS) is turned off. Turn it on, then try again.';
    case 'mock_location':
      return 'The device reported a simulated GPS location. Use a genuine location fix or request Customer Care assistance.';
    case 'accuracy_unavailable':
      return 'GPS accuracy could not be read. Move to an open area, wait a few seconds and try again.';
    case 'accuracy_poor':
      return `GPS signal is too weak: accuracy is ${rd(d.accuracyM)} m but ${maxA} m or better is required. Move to an open area and try again.`;
    case 'outside_radius':
      return `You are ${rd(d.distanceM)} m from the stop; you must be within ${rd(d.radiusM)} m. Move closer and try again, or request Customer Care assistance.`;
    default:
      return 'Location could not be verified. Try again or request Customer Care assistance.';
  }
}

/** Kinds where Customer Care assistance is reasonable; permission/services problems are fixed by the rider. */
export function allowsCustomerCare(kind: LocationFailureKind): boolean {
  return kind !== 'permission_denied' && kind !== 'services_off';
}
