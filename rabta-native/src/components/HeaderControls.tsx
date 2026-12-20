import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRabtaPreferences } from '../lib/preferences';
import { RABTA_COLORS, RABTA_RADIUS } from '../lib/designTokens';

type Props = {
  /** Unread notification count; pass undefined to hide the bell. */
  unread?: number;
  onBell?: () => void;
};

/** Compact, accessible M3 control group shared by Rider and Vendor. */
export default function HeaderControls({ unread, onBell }: Props) {
  const { theme, language, setTheme, setLanguage, isRTL } = useRabtaPreferences();
  const dark = theme === 'dark';
  const showBell = unread !== undefined && !!onBell;
  const badge = unread && unread > 0 ? (unread > 99 ? '99+' : String(unread)) : '';
  const colors = dark ? RABTA_COLORS.dark : RABTA_COLORS.light;
  const buttonStyle = [styles.button, { backgroundColor: dark ? colors.surfaceContainer : 'rgba(255,255,255,0.12)', borderColor: dark ? colors.outline : 'rgba(255,255,255,0.28)' }];
  const iconColor = '#FFFFFF';

  return (
    <View style={[styles.group, { flexDirection: isRTL ? 'row-reverse' : 'row', backgroundColor: dark ? colors.surface : 'rgba(8,35,28,0.16)', borderColor: dark ? colors.outline : 'rgba(255,255,255,0.22)' }]}>
      <Pressable accessibilityRole="button"
        accessibilityLabel={language === 'en' ? 'Switch language to Arabic' : 'التبديل إلى الإنجليزية'}
        accessibilityState={{ selected: language === 'ar' }}
        onPress={() => setLanguage(language === 'en' ? 'ar' : 'en')}
        style={({ pressed }) => [buttonStyle, pressed && styles.pressed]}>
        <Text style={[styles.lang, { color: dark ? colors.text : iconColor }]}>{language === 'en' ? 'ع' : 'EN'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button"
        accessibilityLabel={theme === 'dark' ? (language === 'ar' ? 'الوضع الفاتح' : 'Switch to light mode') : (language === 'ar' ? 'الوضع الداكن' : 'Switch to dark mode')}
        accessibilityState={{ selected: dark }}
        onPress={() => setTheme(dark ? 'light' : 'dark')}
        style={({ pressed }) => [buttonStyle, pressed && styles.pressed]}>
        <Text style={[styles.glyph, { color: dark ? colors.text : iconColor }]}>{dark ? '☀' : '◐'}</Text>
      </Pressable>
      {showBell ? (
        <Pressable accessibilityRole="button"
          accessibilityLabel={(language === 'ar' ? 'الإشعارات' : 'Notifications') + (badge ? `, ${badge}` : '')}
          onPress={onBell}
          style={({ pressed }) => [buttonStyle, pressed && styles.pressed]}>
          <Text style={[styles.glyph, { color: dark ? colors.text : iconColor }]}>◉</Text>
          {badge ? <View style={styles.badge}><Text style={styles.badgeText}>{badge}</Text></View> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { alignItems: 'center', gap: 6, padding: 4, borderRadius: RABTA_RADIUS.large, borderWidth: 1 },
  button: { minWidth: 44, minHeight: 44, borderRadius: RABTA_RADIUS.medium, borderWidth: 1, alignItems: 'center', justifyContent: 'center', position: 'relative', paddingHorizontal: 8 },
  glyph: { fontSize: 19, fontWeight: '700' },
  lang: { fontSize: 14, fontWeight: '800' },
  badge: { position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: '#B3261E', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#FFFFFF' },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900', writingDirection: 'ltr' },
  pressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
});
