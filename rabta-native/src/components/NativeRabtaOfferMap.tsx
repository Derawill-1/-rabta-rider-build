import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import type { MapPoint } from '../lib/mapModel';
import { useRabtaPreferences } from '../lib/preferences';

type RouteLine = [number, number][];

type Props = {
  points: MapPoint[];
  height?: number;
  showUserLocation?: boolean;
  selectable?: boolean;
  onSelect?: (latitude: number, longitude: number) => void;
  /** When supplied, use the server-validated route instead of requesting a public route provider from the device. */
  roadLine?: RouteLine | null;
  lineMode?: 'road' | 'straight' | 'none';
};

const KUWAIT_REGION: Region = {
  latitude: 29.3759,
  longitude: 47.9774,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

export default function NativeRabtaOfferMap({
  points,
  height = 190,
  showUserLocation = true,
  selectable = false,
  onSelect,
  roadLine,
  lineMode = 'road',
}: Props) {
  const { language, isRTL, isDark } = useRabtaPreferences();
  const isArabic = language === 'ar';
  const mapRef = useRef<MapView>(null);
  const userLocationRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const hasFittedUserRef = useRef(false);
  const [roadRoute, setRoadRoute] = useState<{ latitude: number; longitude: number }[]>([]);
  const pointKey = JSON.stringify(points.map(point => [
    point.lat, point.lng, point.label, point.color, point.kind, point.n,
  ]));
  const coordinates = useMemo(
    () => points
      .filter(point =>
        typeof point.lat === 'number' && Number.isFinite(point.lat) &&
        typeof point.lng === 'number' && Number.isFinite(point.lng) &&
        point.lat >= -90 && point.lat <= 90 &&
        point.lng >= -180 && point.lng <= 180)
      .map(point => ({
        latitude: point.lat as number,
        longitude: point.lng as number,
        label: point.label,
        color: point.color ?? '#16834a',
        kind: point.kind,
        n: point.n,
      })),
    // pointKey is a stable content key; it prevents map/route resets on parent renders.
    [pointKey],
  );

  useEffect(() => {
    hasFittedUserRef.current = false;
    userLocationRef.current = null;
    setRoadRoute([]);
    // Rider offers pass a server-authorized route (or an explicit fallback mode). Never fetch routing directly from the device.
    if (roadLine !== undefined || coordinates.length < 2) return undefined;
    const controller = new AbortController();
    const path = coordinates.map(point => `${point.longitude},${point.latitude}`).join(';');
    fetch(`https://router.project-osrm.org/route/v1/driving/${path}?overview=full&geometries=geojson`, {
      signal: controller.signal,
    })
      .then(response => {
        if (!response.ok) throw new Error('Road route request failed');
        return response.json();
      })
      .then(data => {
        const geometry = data?.routes?.[0]?.geometry?.coordinates;
        if (!Array.isArray(geometry)) throw new Error('Road route unavailable');
        setRoadRoute(geometry.map(([longitude, latitude]: [number, number]) => ({
          latitude,
          longitude,
        })));
      })
      .catch(() => {
        if (!controller.signal.aborted) setRoadRoute([]);
      });
    return () => controller.abort();
  }, [pointKey, roadLine]);

  const fitMap = () => {
    const visiblePoints = userLocationRef.current && showUserLocation
      ? [...coordinates, userLocationRef.current]
      : coordinates;
    if (visiblePoints.length > 1) {
      mapRef.current?.fitToCoordinates(visiblePoints, {
        edgePadding: { top: 42, right: 42, bottom: 42, left: 42 },
        animated: false,
      });
    } else if (visiblePoints.length === 1) {
      mapRef.current?.animateToRegion({
        latitude: visiblePoints[0].latitude,
        longitude: visiblePoints[0].longitude,
        latitudeDelta: 0.025,
        longitudeDelta: 0.025,
      }, 250);
    }
  };

  const fitFirstUserLocation = (event: { nativeEvent: { coordinate?: { latitude: number; longitude: number } } }) => {
    if (!showUserLocation || hasFittedUserRef.current) return;
    const coordinate = event.nativeEvent.coordinate;
    if (!coordinate || !Number.isFinite(coordinate.latitude) || !Number.isFinite(coordinate.longitude)) return;
    userLocationRef.current = coordinate;
    hasFittedUserRef.current = true;
    const visiblePoints = [...coordinates, coordinate];
    if (visiblePoints.length > 1) {
      mapRef.current?.fitToCoordinates(visiblePoints, {
        edgePadding: { top: 42, right: 42, bottom: 42, left: 42 },
        animated: true,
      });
    }
  };

  if (!coordinates.length) {
    return (
      <View style={[styles.empty, { height }, isDark && styles.emptyDark]}>
        <Text style={[styles.emptyText, isDark && styles.emptyTextDark, { textAlign: isRTL ? 'right' : 'left', writingDirection: isRTL ? 'rtl' : 'ltr' }]}>{isArabic ? 'مواقع الخريطة غير متاحة لهذا العرض.' : 'Map locations are not available for this offer.'}</Text>
      </View>
    );
  }

  return (
    <View style={[styles.frame, { height }]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={coordinates.length ? {
          latitude: coordinates[0].latitude,
          longitude: coordinates[0].longitude,
          latitudeDelta: 0.04,
          longitudeDelta: 0.04,
        } : KUWAIT_REGION}
        onMapReady={fitMap}
        onPress={selectable && onSelect ? event => {
          const { latitude, longitude } = event.nativeEvent.coordinate;
          onSelect(latitude, longitude);
        } : undefined}
        showsUserLocation={showUserLocation}
        showsMyLocationButton={showUserLocation}
        onUserLocationChange={showUserLocation ? fitFirstUserLocation : undefined}
        toolbarEnabled={false}
        loadingEnabled
      >
        {coordinates.map((point, index) => (
          <Marker
            key={String(point.latitude) + ':' + String(point.longitude) + ':' + String(index)}
            coordinate={{ latitude: point.latitude, longitude: point.longitude }}
            title={point.label}
            description={point.kind === 'pickup' ? (isArabic ? 'استلام من المتجر' : 'Vendor pickup') : point.kind === 'stop' ? (isArabic ? 'نقطة التوصيل ' + String(point.n ?? index) : 'Delivery stop ' + String(point.n ?? index)) : undefined}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
          >
            <View style={[styles.marker, point.kind === 'rider' && styles.riderMarker, { backgroundColor: point.color }]}>
              <Text style={styles.markerText}>{point.kind === 'pickup' ? 'P' : point.kind === 'stop' ? String(point.n ?? index) : point.kind === 'rider' ? '•' : ''}</Text>
            </View>
          </Marker>
        ))}
        {(() => {
          const serverLine = roadLine?.map(([latitude, longitude]) => ({ latitude, longitude })) ?? [];
          const straightLine = coordinates.filter(point => point.kind !== 'rider');
          const line = roadLine !== undefined
            ? lineMode === 'road' && serverLine.length > 1 ? serverLine
              : lineMode === 'straight' && straightLine.length > 1 ? straightLine
                : []
            : roadRoute.length > 1 ? roadRoute : coordinates;
          if (line.length < 2) return null;
          const dashed = roadLine !== undefined ? lineMode !== 'road' : roadRoute.length < 2;
          return <Polyline coordinates={line} strokeColor="#2f6f4f" strokeWidth={5} lineDashPattern={dashed ? [8, 6] : undefined} />;
        })()}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  marker: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', shadowColor: '#000000', shadowOpacity: 0.24, shadowRadius: 3, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  riderMarker: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  markerText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  frame: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: 12,
    backgroundColor: '#eef3ef',
  },
  empty: {
    width: '100%',
    borderRadius: 12,
    backgroundColor: '#eef3ef',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  emptyDark: { backgroundColor: '#16211b' },
  emptyText: {
    color: '#59665f',
    textAlign: 'center',
    fontSize: 12,
  },
  emptyTextDark: { color: '#B9C7BE' },
});
