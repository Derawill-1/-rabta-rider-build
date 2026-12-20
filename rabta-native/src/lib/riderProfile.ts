// Pure helpers for the Rider profile screen (read-only after first save, save only real changes).

export const PROFILE_FIELDS = ['full_name', 'civil_id_number', 'nationality', 'whatsapp_mobile', 'vehicle_type', 'vehicle_registration'] as const;
export type ProfileField = typeof PROFILE_FIELDS[number];
export type ProfileLike = Partial<Record<ProfileField, unknown>>;

const norm = (v: unknown) => String(v ?? '').trim();

/** A profile counts as "saved" once every required field has a value. */
export function isProfileComplete(profile: ProfileLike): boolean {
  return PROFILE_FIELDS.every(f => norm(profile[f]) !== '');
}

/** Returns only the fields whose trimmed value really differs from the saved profile. */
export function changedProfileFields(saved: ProfileLike, draft: ProfileLike): Partial<Record<ProfileField, string>> {
  const out: Partial<Record<ProfileField, string>> = {};
  for (const f of PROFILE_FIELDS) {
    if (norm(saved[f]) !== norm(draft[f])) out[f] = norm(draft[f]);
  }
  return out;
}

export function hasProfileChanges(saved: ProfileLike, draft: ProfileLike): boolean {
  return Object.keys(changedProfileFields(saved, draft)).length > 0;
}

export type Nationality = { en: string; ar: string };
export const NATIONALITIES: Nationality[] = [
  { en: 'Kuwaiti', ar: 'كويتي' }, { en: 'Bangladeshi', ar: 'بنغلاديشي' }, { en: 'Bahraini', ar: 'بحريني' },
  { en: 'Egyptian', ar: 'مصري' }, { en: 'Emirati', ar: 'إماراتي' }, { en: 'Ethiopian', ar: 'إثيوبي' },
  { en: 'Filipino', ar: 'فلبيني' }, { en: 'Ghanaian', ar: 'غاني' }, { en: 'Indian', ar: 'هندي' },
  { en: 'Indonesian', ar: 'إندونيسي' }, { en: 'Iranian', ar: 'إيراني' }, { en: 'Iraqi', ar: 'عراقي' },
  { en: 'Jordanian', ar: 'أردني' }, { en: 'Kenyan', ar: 'كيني' }, { en: 'Lebanese', ar: 'لبناني' },
  { en: 'Moroccan', ar: 'مغربي' }, { en: 'Nepalese', ar: 'نيبالي' }, { en: 'Nigerian', ar: 'نيجيري' },
  { en: 'Omani', ar: 'عماني' }, { en: 'Pakistani', ar: 'باكستاني' }, { en: 'Palestinian', ar: 'فلسطيني' },
  { en: 'Qatari', ar: 'قطري' }, { en: 'Saudi', ar: 'سعودي' }, { en: 'Sri Lankan', ar: 'سريلانكي' },
  { en: 'Sudanese', ar: 'سوداني' }, { en: 'Syrian', ar: 'سوري' }, { en: 'Tunisian', ar: 'تونسي' },
  { en: 'Turkish', ar: 'تركي' }, { en: 'Ugandan', ar: 'أوغندي' }, { en: 'Yemeni', ar: 'يمني' },
  { en: 'Other', ar: 'أخرى' },
];

const foldArabic = (s: string) => s
  .replace(/[ً-ٰٟـ]/g, '')
  .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const fold = (s: string) => foldArabic(s.toLowerCase().trim());

/** Case-insensitive, diacritic-tolerant search over English and Arabic names. Empty query returns all. */
export function filterNationalities(query: string, list: Nationality[] = NATIONALITIES): Nationality[] {
  const q = fold(query);
  if (!q) return list;
  return list.filter(n => fold(n.en).includes(q) || fold(n.ar).includes(q));
}

export function nationalityLabel(value: string, language: 'en' | 'ar'): string {
  const hit = NATIONALITIES.find(n => n.en.toLowerCase() === norm(value).toLowerCase());
  if (!hit) return norm(value);
  return language === 'ar' ? hit.ar : hit.en;
}
