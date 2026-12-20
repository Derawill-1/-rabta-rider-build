import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useRabtaPreferences } from '../lib/preferences';
import { MapPoint, osrmPath, pointsKey, validPoints } from '../lib/mapModel';
import { MAP_ATTRIBUTION, MAP_BASE_URL, MAP_TILE_URL } from '../lib/mapConfig';

export type { MapPoint };
type Props = {
  points: MapPoint[];
  selectable?: boolean;
  onSelect?: (lat: number, lng: number) => void;
  height?: number;
  /** Draw a road route through the points in the given order (falls back to a dashed straight line). */
  route?: boolean;
  /**
   * Rider offer map: road geometry supplied by RABTA's own routing service (never fetched from inside the WebView).
   * Changing it updates the line in place without reloading the map. `lineMode` 'straight' draws a dashed straight line and says so.
   */
  roadLine?: [number, number][] | null;
  lineMode?: 'road' | 'straight' | 'none';
};
/** If the page has not reported ready within this time (offline, blocked CDN) the map is replaced by a retry message. */
const READY_TIMEOUT_MS = 12000;

const KUWAIT_CENTER: [number, number] = [29.3759, 47.9774];

export default function RabtaMap({ points, selectable = false, onSelect, height = 220, route = false, roadLine = null, lineMode = 'none' }: Props) {
  const { language, isRTL, isDark } = useRabtaPreferences();
  const webRef = useRef<WebView<object>>(null);
  const readyRef = useRef(false);
  const [nonce, setNonce] = useState(0);
  const [failed, setFailed] = useState(false);
  const valid = validPoints(points);
  // The WebView is rebuilt only when the real content changes, not on every parent render.
  const ownSelection = useRef<{ lat: number; lng: number } | null>(null);
  const lastKey = useRef('');
  let key = pointsKey(points, { selectable, route, rtl: isRTL, dark: isDark, lang: language }) + '#' + nonce;
  // When the point is the one the user just tapped, keep the current map (no reload, no view reset).
  if (selectable && lastKey.current && ownSelection.current && valid.length === 1 &&
      valid[0].lat === ownSelection.current.lat && valid[0].lng === ownSelection.current.lng) key = lastKey.current;
  else lastKey.current = key;
  const html = useMemo(() => {
    const pts = validPoints(points).map(p => ({ lat: p.lat, lng: p.lng, label: p.label, color: p.color || '#16834a', kind: p.kind || 'pin', n: p.n || 0 }));
    const initial = pts.length ? [pts[0].lat, pts[0].lng] : KUWAIT_CENTER;
    const path = route ? osrmPath(pts) : null;
    const selectedLabel = language === 'ar' ? 'الموقع المحدد' : 'Selected location';
    const tilesFail = language === 'ar' ? 'تعذر تحميل صور الخريطة؛ تظهر المواقع فقط.' : 'Map tiles could not load; showing locations only.';
    const straightNote = language === 'ar' ? 'مسار الطريق غير متاح؛ يظهر خط مباشر تقريبي.' : 'Road route unavailable; showing an approximate straight line.';
    const routeFail = language === 'ar' ? 'تعذر تحميل مسار الطريق؛ يظهر خط مباشر.' : 'Road route unavailable; showing a straight line.';
    return `<!doctype html><html dir="${isRTL ? 'rtl' : 'ltr'}"><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>
html,body,#map{height:100%;margin:0;background:${isDark ? '#16211b' : '#eef3ef'}}
.leaflet-control-attribution{font-size:9px}
.leaflet-popup-content{direction:${isRTL ? 'rtl' : 'ltr'};text-align:${isRTL ? 'right' : 'left'}}
.pin{display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;border:2px solid #fff;color:#fff;font:700 13px system-ui;box-shadow:0 1px 4px rgba(0,0,0,.45)}
.pin.pickup{border-radius:8px}
.pin.rider{width:18px;height:18px;font-size:10px}
#note{position:absolute;bottom:4px;left:4px;right:4px;z-index:999;font:11px system-ui;background:rgba(255,255,255,.9);color:#333;padding:3px 6px;border-radius:6px;display:none}
</style></head><body><div id="map"></div><div id="note"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
const map=L.map('map',{zoomControl:true}).setView(${JSON.stringify(initial)},${pts.length ? 16 : 11});
let tileOk=0,tileBad=0;
const tiles=L.tileLayer(${JSON.stringify(MAP_TILE_URL)},{maxZoom:19,attribution:${JSON.stringify(MAP_ATTRIBUTION)}}).addTo(map);
tiles.on('tileload',()=>{tileOk++;});
tiles.on('tileerror',()=>{tileBad++;if(tileOk===0&&tileBad>=4){const n=document.getElementById('note');n.textContent=${JSON.stringify(tilesFail)};n.style.display='block';}});
const pts=${JSON.stringify(pts)};
function icon(p){const t=p.kind==='pickup'?'P':(p.kind==='stop'?String(p.n):(p.kind==='rider'?'●':''));
  return L.divIcon({className:'',html:'<div class="pin '+(p.kind==='pickup'?'pickup':'')+(p.kind==='rider'?' rider':'')+'" style="background:'+p.color+'">'+t+'</div>',iconSize:[28,28],iconAnchor:[14,14],popupAnchor:[0,-14]});}
const bounds=[];
pts.forEach(p=>{if(!${selectable})L.marker([p.lat,p.lng],{icon:p.kind==='pin'?undefined:icon(p),title:p.label,alt:p.label,keyboard:true}).addTo(map).bindPopup(p.label);bounds.push([p.lat,p.lng]);});
function fit(b){ if(b.length>1) map.fitBounds(b,{padding:[34,34]}); else if(b.length===1) map.setView(b[0],16); }
fit(bounds);
let drawn=null;
window.__setRoute=function(line,mode){
  if(drawn){map.removeLayer(drawn);drawn=null;}
  const n=document.getElementById('note');
  if(mode==='road'&&line&&line.length>1){drawn=L.polyline(line,{color:'#2f6f4f',weight:5,opacity:.9}).addTo(map);n.style.display='none';
    const all=L.latLngBounds(line);bounds.forEach(function(q){all.extend(q);});if(all.isValid())map.fitBounds(all,{padding:[34,34]});}
  else if(mode==='straight'){drawn=L.polyline(bounds.filter(function(_,i){return !pts[i]||pts[i].kind!=='rider';}),{color:'#2f6f4f',weight:4,opacity:.8,dashArray:'6 8'}).addTo(map);n.textContent=${JSON.stringify(straightNote)};n.style.display='block';}
  else{n.style.display='none';}
};
window.ReactNativeWebView.postMessage(JSON.stringify({type:'ready'}));
${path ? `
const straight=L.polyline(bounds,{color:'#2f6f4f',weight:4,opacity:.8,dashArray:'6 8'});
fetch('https://router.project-osrm.org/route/v1/driving/${path}?overview=full&geometries=geojson').then(r=>r.json()).then(d=>{
  if(!d.routes||!d.routes[0])throw new Error('no route');
  const line=L.geoJSON(d.routes[0].geometry,{style:{color:'#2f6f4f',weight:5,opacity:.9}}).addTo(map);
  fit(bounds.concat(line.getBounds().isValid()?[line.getBounds().getSouthWest(),line.getBounds().getNorthEast()]:[]));
}).catch(()=>{straight.addTo(map);const n=document.getElementById('note');n.textContent=${JSON.stringify(routeFail)};n.style.display='block';});
` : ''}
${selectable ? `
let sel=${pts.length ? `L.marker([${pts[0].lat},${pts[0].lng}],{draggable:true}).addTo(map)` : 'null'};
function report(ll){window.ReactNativeWebView.postMessage(JSON.stringify({type:'select',lat:ll.lat,lng:ll.lng}));}
if(sel)sel.on('dragend',()=>report(sel.getLatLng()));
map.on('click',e=>{const ll=e.latlng;if(sel){sel.setLatLng(ll);}else{sel=L.marker(ll,{draggable:true}).addTo(map);sel.on('dragend',()=>report(sel.getLatLng()));}
  sel.bindPopup(${JSON.stringify(selectedLabel)}).openPopup();report(ll);});
` : ''}
</script></body></html>`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // Reset readiness whenever the document is rebuilt; fail visibly if it never becomes ready.
  useEffect(() => {
    readyRef.current = false;
    setFailed(false);
    const timer = setTimeout(() => { if (!readyRef.current) setFailed(true); }, READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [key]);
  const pushRoute = useCallback(() => {
    if (!readyRef.current) return;
    webRef.current?.injectJavaScript('window.__setRoute&&window.__setRoute(' + JSON.stringify(roadLine ?? null) + ',' + JSON.stringify(lineMode) + ');true;');
  }, [roadLine, lineMode]);
  // Apply a new route (or fallback state) to the live map without reloading it.
  useEffect(() => { pushRoute(); }, [pushRoute]);
  if (!valid.length && !selectable) {
    return <View style={[styles.empty, { height, direction: isRTL ? 'rtl' : 'ltr' }, isDark && styles.emptyDark]}><Text style={[styles.emptyText, { writingDirection: isRTL ? 'rtl' : 'ltr', textAlign: isRTL ? 'right' : 'left' }, isDark && styles.emptyTextDark]}>{language === 'ar' ? 'لم يتم تحديد موقع الخريطة لهذا التوصيل بعد.' : "Map location hasn't been provided for this delivery yet."}</Text></View>;
  }
  if (failed) {
    return (
      <View style={[styles.empty, { height, direction: isRTL ? 'rtl' : 'ltr' }, isDark && styles.emptyDark]}>
        <Text style={[styles.emptyText, { writingDirection: isRTL ? 'rtl' : 'ltr' }, isDark && styles.emptyTextDark]}>{language === 'ar' ? 'تعذر تحميل الخريطة. تحقق من الاتصال ثم أعد المحاولة.' : 'The map could not load. Check your connection and try again.'}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={language === 'ar' ? 'إعادة تحميل الخريطة' : 'Reload map'} onPress={() => { setFailed(false); setNonce(n => n + 1); }} style={styles.retry}>
          <Text style={styles.retryText}>{language === 'ar' ? 'إعادة المحاولة' : 'Retry'}</Text>
        </Pressable>
      </View>
    );
  }
  return <View style={[styles.frame, { height }, isDark && styles.emptyDark]}><WebView<object> ref={webRef} key={key} originWhitelist={['*']} source={MAP_BASE_URL ? { html, baseUrl: MAP_BASE_URL } : { html }} javaScriptEnabled domStorageEnabled scrollEnabled={false} nestedScrollEnabled setSupportMultipleWindows={false} onError={() => setFailed(true)} onHttpError={() => undefined} onMessage={(e: WebViewMessageEvent) => { try { const d = JSON.parse(e.nativeEvent.data); if (d.type === 'ready') { readyRef.current = true; setFailed(false); pushRoute(); } else if (d.type === 'select' && Number.isFinite(d.lat) && Number.isFinite(d.lng)) { ownSelection.current = { lat: d.lat, lng: d.lng }; onSelect?.(d.lat, d.lng); } } catch { /* ignore malformed map messages */ } }} /></View>;
}
const styles = StyleSheet.create({
  frame: { width: '100%', overflow: 'hidden', borderRadius: 12, backgroundColor: '#eef3ef' },
  empty: { width: '100%', borderRadius: 12, backgroundColor: '#eef3ef', alignItems: 'center', justifyContent: 'center', padding: 16 },
  emptyDark: { backgroundColor: '#16211b' },
  emptyText: { color: '#59665f', textAlign: 'center', fontSize: 12 },
  emptyTextDark: { color: '#B9C7BE' },
  retry: { marginTop: 12, minHeight: 48, minWidth: 120, paddingHorizontal: 20, borderRadius: 24, backgroundColor: '#16834a', alignItems: 'center', justifyContent: 'center' },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
