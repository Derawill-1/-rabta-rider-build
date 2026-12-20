import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RABTA_COLORS } from './designTokens';

type ThemeMode = 'light' | 'dark';
type Language = 'en' | 'ar';
type Preferences = {
  theme: ThemeMode;
  language: Language;
  isDark: boolean;
  isRTL: boolean;
  setTheme: (value: ThemeMode) => void;
  setLanguage: (value: Language) => void;
  t: (english: string, arabic?: string) => string;
};
const STORAGE_KEY = 'rabta.native.preferences.v1';
const Context = createContext<Preferences | null>(null);
// Latest selected language, readable outside React components (for example in Alert dialogs).
let currentLanguage: Language = 'en';
export function getCurrentLanguage(): Language { return currentLanguage; }

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [language, setLanguageState] = useState<Language>('en');
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (!mounted || !raw) return;
      try {
        const saved = JSON.parse(raw) as { theme?: ThemeMode; language?: Language };
        if (saved.theme === 'light' || saved.theme === 'dark') setThemeState(saved.theme);
        if (saved.language === 'en' || saved.language === 'ar') setLanguageState(saved.language);
      } catch { /* Ignore invalid local preferences and keep safe defaults. */ }
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, []);
  const setTheme = (value: ThemeMode) => {
    setThemeState(value);
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: value, language })).catch(() => undefined);
  };
  const setLanguage = (value: Language) => {
    setLanguageState(value);
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ theme, language: value })).catch(() => undefined);
  };
  currentLanguage = language;
  const value = useMemo<Preferences>(() => ({
    theme, language, isDark: theme === 'dark', isRTL: language === 'ar',
    setTheme, setLanguage,
    t: (english, arabic) => language === 'ar' && arabic ? arabic : english,
  }), [theme, language]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useRabtaPreferences() {
  const value = useContext(Context);
  if (!value) throw new Error('RABTA preferences must be used inside PreferencesProvider.');
  return value;
}

export function AccountPreferences() {
  const { theme, language, isDark, setTheme, setLanguage } = useRabtaPreferences();
  return (
    <View style={[styles.compactPanel, isDark && styles.panelDark]}>
      <Pressable accessibilityRole="button" accessibilityLabel={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onPress={() => setTheme(theme === 'dark' ? 'light' : 'dark')} style={[styles.iconControl,isDark&&styles.iconControlDark]}>
        <Text style={[styles.iconGlyph,isDark&&styles.iconGlyphDark]}>{theme === 'dark' ? '☀' : '☾'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={language === 'en' ? 'Switch language to Arabic' : 'Switch language to English'} onPress={() => setLanguage(language === 'en' ? 'ar' : 'en')} style={[styles.iconControl,isDark&&styles.iconControlDark]}>
        <Text style={[styles.languageGlyph,isDark&&styles.iconGlyphDark]}>{language === 'en' ? 'ع' : 'EN'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  compactPanel: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, padding: 5, marginTop: 8, marginBottom: 4, borderRadius: 12, borderWidth: 1, borderColor: '#E1E7E1', backgroundColor: '#FFFFFF' },
  panelDark: { backgroundColor: '#1B2822', borderColor: '#34483D' },
  iconControl: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0F4F1' },
  iconControlDark: { backgroundColor: '#263B30' },
  iconGlyph: { fontSize: 21, fontWeight: '800', color: RABTA_COLORS.primary },
  iconGlyphDark: { color: '#D6E2DA' },
  languageGlyph: { fontSize: 15, fontWeight: '900', color: RABTA_COLORS.primary },
});
