import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import NativeRabtaOfferMap from './NativeRabtaOfferMap';
import { MapPoint, validPoints } from '../lib/mapModel';
import { useRabtaPreferences } from '../lib/preferences';
import { supabase } from '../lib/supabase';
import { createRiderRouteClient, routeRequestKey, RiderRouteResult } from '../lib/riderRoute';

// One client for the whole app session: shared in-flight de-duplication and cache (see lib/riderRoute.ts).
const routeClient = createRiderRouteClient(async orderIds => {
  const { data, error } = await supabase.functions.invoke('rider-route', { body: { order_ids: orderIds } });
  if (!error) return data;
  // Non-2xx answers still carry a machine-readable reason; surface it, otherwise treat as a network failure.
  try { return await (error as unknown as { context: Response }).context.json(); } catch { throw error; }
});

type Props = { points: MapPoint[]; orderIds: string[]; height?: number };

/**
 * Rider OFFER map (shown only before acceptance): native Google Maps on Android / Apple Maps on iOS, vendor pickup + customer stops,
 * and a road route obtained from RABTA's own routing service. No coordinates leave the device for routing — only order ids — and the route is
 * requested once per offer, never per GPS update. If routing is unavailable, no route line is drawn.
 */
export default function RiderOfferMap({ points, orderIds, height = 220 }: Props) {
  const { language, isRTL, isDark } = useRabtaPreferences();
  const ar = language === 'ar';
  const [route, setRoute] = useState<RiderRouteResult | 'loading'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [rider, setRider] = useState<{ lat: number; lng: number } | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  const routable = validPoints(points).filter(p => p.kind !== 'rider');
  const hasRoute = routable.length >= 2 && orderIds.length >= 1;
  const idsKey = routeRequestKey(orderIds);
  const idsRef = useRef(orderIds);
  idsRef.current = orderIds;

  // Route: one request per offer (de-duplicated and cached by the client); re-run only when the offer's orders change or on Retry.
  useEffect(() => {
    if (!hasRoute) { setRoute('loading'); return; }
    let cancelled = false;
    setRoute('loading');
    void routeClient.get(idsRef.current).then(result => { if (!cancelled && aliveRef.current) setRoute(result); });
    return () => { cancelled = true; };
  }, [idsKey, hasRoute, attempt]);

  // Rider's last known position, read once without prompting. It is shown as a dot and is never part of the route request.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return;
        const last = await Location.getLastKnownPositionAsync({ maxAge: 120000, requiredAccuracy: 200 });
        if (!cancelled && last) setRider({ lat: last.coords.latitude, lng: last.coords.longitude });
      } catch { /* optional decoration */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const mapPoints = useMemo<MapPoint[]>(
    () => [...points, ...(rider ? [{ lat: rider.lat, lng: rider.lng, label: ar ? 'آخر موقع معروف لك' : 'Your last known location', color: '#1d4ed8', kind: 'rider' as const }] : [])],
    [points, rider, ar],
  );
  const roadLine = route !== 'loading' && route.status === 'ok' ? route.line : null;
  const lineMode: 'road' | 'straight' | 'none' = !hasRoute || route === 'loading' ? 'none' : route.status === 'ok' ? 'road' : 'none';

  const retry = useCallback(() => { routeClient.forget(idsRef.current); setAttempt(n => n + 1); }, []);

  let status = '';
  let canRetry = false;
  if (hasRoute) {
    if (route === 'loading') status = ar ? 'جارٍ حساب مسار الطريق…' : 'Calculating road route…';
    else if (route.status === 'ok') status = ar ? `مسار الطريق · ${route.km.toFixed(1)} كم · نحو ${Math.round(route.minutes)} دقيقة (تقدير)` : `Road route · ${route.km.toFixed(1)} km · about ${Math.round(route.minutes)} min (estimate)`;
    else if (route.reason === 'routing_not_configured') status = ar ? 'خدمة مسار الطريق غير مهيأة حالياً.' : 'Road routing is not configured yet.';
    else if (route.reason === 'network') { status = ar ? 'تعذر الاتصال بخدمة مسار الطريق. تحقق من الاتصال وحاول مجدداً.' : 'Could not reach the road-routing service. Check your connection and retry.'; canRetry = true; }
    else { status = ar ? 'تعذر حساب مسار الطريق. لا يتوفر خط طريق موثوق حالياً.' : 'Road route unavailable. No reliable route line is available.'; canRetry = true; }
  }

  const legend = routable.map((p, i) => ({ key: `${p.kind}-${i}`, badge: p.kind === 'pickup' ? 'P' : String(p.n ?? i), text: p.label, kind: p.kind }));
  const textAlign = isRTL ? 'right' as const : 'left' as const;
  const dir = isRTL ? 'rtl' as const : 'ltr' as const;
  return (
    <View>
      <NativeRabtaOfferMap points={mapPoints} height={height} showUserLocation={false} roadLine={roadLine} lineMode={lineMode} />
      {status ? (
        <View style={[styles.statusRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]} accessibilityLiveRegion="polite">
          <Text style={[styles.status, isDark && styles.statusDark, { textAlign, writingDirection: dir, flex: 1 }]}>{status}</Text>
          {canRetry ? (
            <Pressable accessibilityRole="button" accessibilityLabel={ar ? 'إعادة حساب المسار' : 'Retry route'} onPress={retry} style={styles.retry}>
              <Text style={styles.retryText}>{ar ? 'إعادة المحاولة' : 'Retry'}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {/* Colour is never the only signal: every pin has a letter/number badge and a text line here. */}
      <View style={styles.legend} accessibilityRole="list">
        {legend.map(item => (
          <View key={item.key} style={[styles.legendRow, { flexDirection: isRTL ? 'row-reverse' : 'row' }]} accessible accessibilityLabel={(item.kind === 'pickup' ? (ar ? 'نقطة الاستلام: ' : 'Pickup: ') : (ar ? `توصيل ${item.badge}: ` : `Delivery ${item.badge}: `)) + item.text}>
            <Text style={[styles.badge, item.kind === 'pickup' && styles.badgePickup]}>{item.badge}</Text>
            <Text style={[styles.legendText, isDark && styles.statusDark, { textAlign, writingDirection: dir, flex: 1 }]} numberOfLines={1}>{item.text}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  statusRow: { alignItems: 'center', gap: 8, marginTop: 8 },
  status: { fontSize: 12, color: '#59665f' },
  statusDark: { color: '#B9C7BE' },
  retry: { minHeight: 48, minWidth: 48, paddingHorizontal: 12, borderRadius: 24, borderWidth: 1, borderColor: '#16834a', alignItems: 'center', justifyContent: 'center' },
  retryText: { color: '#16834a', fontWeight: '700', fontSize: 12 },
  legend: { marginTop: 6, gap: 4 },
  legendRow: { alignItems: 'center', gap: 8 },
  badge: { width: 24, height: 24, borderRadius: 12, textAlign: 'center', textAlignVertical: 'center', overflow: 'hidden', backgroundColor: '#e09b24', color: '#fff', fontWeight: '700', fontSize: 12, lineHeight: 24 },
  badgePickup: { borderRadius: 6, backgroundColor: '#16834a' },
  legendText: { fontSize: 12, color: '#1f2a24' },
});
