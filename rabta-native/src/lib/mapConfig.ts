// OpenStreetMap-compatible tile configuration. Defaults to the public OSM tile server for development; PRODUCTION should point
// EXPO_PUBLIC_MAP_TILE_URL at a tile service whose terms allow app traffic (the OSM Foundation server is not for heavy/commercial use),
// and keep the matching attribution text. Literal `process.env.EXPO_PUBLIC_*` access is required for Expo to inline the values.
export const MAP_TILE_URL = process.env.EXPO_PUBLIC_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const MAP_ATTRIBUTION = process.env.EXPO_PUBLIC_MAP_TILE_ATTRIBUTION || '© OpenStreetMap contributors';
/** Origin the WebView document is served from, so tile requests carry a valid Referer (OSM tile policy). */
export const MAP_BASE_URL: string | undefined = process.env.EXPO_PUBLIC_MAP_REFERER || process.env.EXPO_PUBLIC_SUPABASE_URL || undefined;
