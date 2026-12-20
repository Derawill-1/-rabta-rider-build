import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRabtaPreferences } from '../lib/preferences';
import { createLatest, normalizeTerm, shouldSearch, toResult, Suggestion } from '../lib/addressSearch';
import type { KuwaitAddressResult } from '../lib/addressSearch';

export type { KuwaitAddressResult };

type Props = {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onSelect: (result: KuwaitAddressResult) => void;
  language?: 'en' | 'ar';
};

export default function AddressAutocomplete({ label, value, placeholder, onChange, onSelect, language }: Props) {
  const preferences = useRabtaPreferences();
  const activeLanguage = language ?? preferences.language;
  const isRTL = activeLanguage === 'ar';
  const isDark = preferences.isDark;
  const styles = useMemo(() => createStyles(isDark), [isDark]);
  const [query, setQuery] = useState(value ?? '');
  const [results, setResults] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const focused = useRef(false);
  // Programmatic text changes (selection, parent sync) must not trigger a new search.
  const skipSearch = useRef(false);
  const lastSearched = useRef<string | null>(null);
  const cache = useRef(new Map<string, Suggestion[]>());
  const latest = useRef(createLatest());

  // Follow the parent's value only while the user is not typing, so typing is never overwritten.
  useEffect(() => {
    if (focused.current) return;
    const next = value ?? '';
    setQuery(prev => { if (prev !== next) skipSearch.current = true; return next; });
  }, [value]);

  useEffect(() => {
    if (skipSearch.current) { skipSearch.current = false; return; }
    const term = normalizeTerm(query);
    if (term.length < 3) { setResults([]); setSearchError(''); setLoading(false); lastSearched.current = null; return; }
    if (!shouldSearch(term, lastSearched.current)) return;
    const key = activeLanguage + '|' + term.toLowerCase();
    const hit = cache.current.get(key);
    if (hit) { lastSearched.current = term; setResults(hit); setSearchError(''); return; }
    const id = latest.current.next();
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setSearchError('');
      try {
        const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=kw&limit=6&accept-language=' + activeLanguage + '&q=' + encodeURIComponent(term);
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json', 'Accept-Language': activeLanguage, 'User-Agent': 'RABTA-Mobile/1.0' } });
        if (!response.ok) throw new Error(response.status === 429 ? 'Too many searches. Wait a moment and try again.' : 'Address search is temporarily unavailable.');
        const data = await response.json() as Suggestion[];
        // Ignore answers to anything but the latest request (stale responses from fast typing).
        if (!latest.current.isCurrent(id)) return;
        const list = Array.isArray(data) ? data : [];
        cache.current.set(key, list);
        lastSearched.current = term;
        setResults(list);
      } catch (e) {
        if (controller.signal.aborted || !latest.current.isCurrent(id)) return;
        setResults([]);
        setSearchError('Could not load suggestions. Check your internet connection or enter the address manually.');
      } finally {
        if (latest.current.isCurrent(id)) setLoading(false);
      }
    }, 900);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, activeLanguage]);

  const select = (item: Suggestion) => {
    const result = toResult(item);
    if (!result) return;
    skipSearch.current = true;
    lastSearched.current = normalizeTerm(result.label);
    setQuery(result.label);
    setResults([]);
    onChange(result.label);
    // Coordinates come only from the chosen suggestion and are passed on at full precision.
    onSelect(result);
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TextInput value={query} onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; }} onChangeText={v => { setQuery(v); onChange(v); }} placeholder={placeholder ?? label} placeholderTextColor={isDark ? '#7F9087' : '#89938C'} style={[styles.input, isRTL ? styles.rtlInput : styles.ltrInput]} textAlign={isRTL ? 'right' : 'left'} autoCorrect={false}/>
      {loading ? <View style={styles.status}><ActivityIndicator size="small" color={isDark ? '#9CD3B5' : '#173F35'}/><Text style={styles.hint}>Searching Kuwait addresses…</Text></View> : null}
      {searchError ? <Text style={styles.error}>{searchError}</Text> : null}
      {results.length ? <View style={styles.results}>{results.map(item => <Pressable key={String(item.place_id)} onPress={() => select(item)} style={styles.result}><Text style={[styles.resultText, isRTL ? styles.rtlText : styles.ltrText]}>{item.display_name}</Text></Pressable>)}</View> : null}
      {!loading && query.trim().length >= 3 && !results.length && !searchError ? <Text style={styles.hint}>No matching address found. You can still enter the address manually and pin it on the map.</Text> : null}
    </View>
  );
}

const createStyles = (isDark: boolean) => StyleSheet.create({
  wrap: { marginTop: 12 },
  label: { fontSize: 12, fontWeight: '700', color: isDark ? '#B5C2B9' : '#4E5B53', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: isDark ? '#40564A' : '#D8E0D9', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, color: isDark ? '#E3ECE6' : '#202824', backgroundColor: isDark ? '#111D17' : '#FCFDFC', fontSize: 14 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9 },
  hint: { color: isDark ? '#A5B3AA' : '#66716B', fontSize: 11, marginTop: 6 },
  error: { color: isDark ? '#F0A59E' : '#A83228', fontSize: 11, marginTop: 6 },
  results: { borderWidth: 1, borderColor: isDark ? '#40564A' : '#D8E0D9', borderRadius: 10, marginTop: 5, backgroundColor: isDark ? '#1B2822' : '#FFFFFF', overflow: 'hidden' },
  result: { padding: 11, borderBottomWidth: 1, borderBottomColor: isDark ? '#34483D' : '#EEF1ED' },
  resultText: { color: isDark ? '#E3ECE6' : '#202824', fontSize: 12, lineHeight: 18 },
  ltrInput: { writingDirection: 'ltr', textAlign: 'left' },
  rtlInput: { writingDirection: 'rtl', textAlign: 'right' },
  ltrText: { writingDirection: 'ltr', textAlign: 'left' },
  rtlText: { writingDirection: 'rtl', textAlign: 'right' },
});
