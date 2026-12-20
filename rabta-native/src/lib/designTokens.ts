/**
 * RABTA native design tokens.
 * Keep these values aligned with src/design-system/tokens.css.
 * Route-line identity: deep teal + saffron, neutral surfaces, semantic status colors.
 */
// Role identity (approved brand): Rider = Link Green, Vendor = Indigo, Owner/Admin = Deep Navy + Amber.
const APP_ROLE = process.env.EXPO_PUBLIC_APP_ROLE;
const ROLE_PALETTE = APP_ROLE === 'vendor'
  ? { primary: '#3949D8', pressed: '#2430A0', onDark: '#8E9BFF' }
  : APP_ROLE === 'admin'
    ? { primary: '#1B2B45', pressed: '#0E1A2B', onDark: '#FFB020' }
    : { primary: '#00826A', pressed: '#00574A', onDark: '#2DD4A8' };

export const RABTA_COLORS = {
  primary: ROLE_PALETTE.primary,
  primaryPressed: ROLE_PALETTE.pressed,
  /** Readable tint of the role colour on dark surfaces. */
  primaryOnDark: ROLE_PALETTE.onDark,
  accent: '#FFB020',
  accentPressed: '#D98C08',
  onAccent: '#352300',
  light: {
    background: '#F8FAF7',
    surface: '#FFFFFF',
    surfaceContainer: '#ECEFEA',
    text: '#14262A',
    muted: '#626B63',
    outline: '#C2C9C0',
  },
  dark: {
    background: '#111A14',
    surface: '#18221B',
    surfaceContainer: '#26342A',
    text: '#E1E5DE',
    muted: '#AAB7AC',
    outline: '#414A42',
  },
  semantic: {
    success: '#23865A',
    warning: '#A86B08',
    error: '#B3261E',
    info: '#2457A6',
  },
  activeTask: {
    background: '#EAF2FF',
    border: '#8DB5F2',
    text: '#174A91',
  },
} as const;

export const RABTA_SPACING = {
  half: 4,
  xs: 8,
  sm: 16,
  md: 24,
  lg: 32,
  xl: 40,
  xxl: 48,
} as const;

export const RABTA_RADIUS = {
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 28,
  full: 9999,
} as const;

export const RABTA_TYPOGRAPHY = {
  latin: 'Roboto',
  arabic: 'Noto Sans Arabic',
  body: 14,
  bodyLarge: 16,
  label: 12,
  title: 18,
  headline: 24,
} as const;
