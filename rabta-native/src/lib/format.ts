// Date/number formatting shared by the native apps. Arabic keeps Latin digits so references, phones and dates read consistently.
export type Lang = 'en' | 'ar';
const locale = (lang: Lang) => (lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB');

function toDate(value: unknown): Date | null {
  if (value == null || value === '') return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "05 Dec 2026, 11:42" in Kuwait time. Returns '' for missing/invalid values. */
export function formatDateTime(value: unknown, lang: Lang = 'en'): string {
  const d = toDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat(locale(lang), { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}

export function formatDate(value: unknown, lang: Lang = 'en'): string {
  const d = toDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat(locale(lang), { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}
