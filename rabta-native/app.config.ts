import type { ExpoConfig } from 'expo/config';

const role = process.env.EXPO_PUBLIC_APP_ROLE || 'rider';

const apps = {
  rider: {
    name: 'RABTA Rider',
    slug: 'rabta-rider',
    package: 'com.rabta.rider',
    icon: './assets/icon-rider.png',
    adaptive: './assets/adaptive-rider.png',
    color: '#00826A',
  },
  vendor: {
    name: 'RABTA Vendor',
    slug: 'rabta-vendor',
    package: 'com.rabta.vendor',
    icon: './assets/icon-vendor.png',
    adaptive: './assets/adaptive-vendor.png',
    color: '#3949D8',
  },
  admin: {
    name: 'RABTA Super Admin',
    slug: 'rabta-admin',
    package: 'com.rabta.admin',
    icon: './assets/icon-admin.png',
    adaptive: './assets/adaptive-admin.png',
    color: '#1B2B45',
  },
} as const;

if (!(role in apps)) throw new Error(`Invalid EXPO_PUBLIC_APP_ROLE: ${role}`);
const app = apps[role as keyof typeof apps];

const config: ExpoConfig = {
  name: app.name,
  slug: app.slug,
  version: '1.0.2',
  runtimeVersion: { policy: 'appVersion' },
  updates: {
    url: 'https://u.expo.dev/ebb9d917-6a2e-4d06-9181-46d025abe0a5',
    enabled: true,
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
  },
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: app.icon,
  ios: {
    bundleIdentifier: app.package,
    supportsTablet: true,
    buildNumber: '2',
  },
  android: {
    package: app.package,
    versionCode: 4,
    adaptiveIcon: {
      foregroundImage: app.adaptive,
      backgroundColor: app.color,
    },
    permissions: [
      'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION',
      ...(role === 'rider' ? ['ACCESS_BACKGROUND_LOCATION', 'ACTIVITY_RECOGNITION', 'RECEIVE_BOOT_COMPLETED', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION'] : []),
      'VIBRATE', 'POST_NOTIFICATIONS',
    ],
    // Firebase config for Android push (FCM). Supplied at build time as a file path (e.g. a Codemagic secure file);
    // when unset the build is unchanged and remote push is simply unavailable.
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
  },
  plugins: [
    ...(role === 'rider' || role === 'vendor' ? [['react-native-maps', { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY }] as [string, any]] : []),
    ['expo-notifications', { color: app.color, ...(role === 'rider' ? { defaultChannel: 'rider-deliveries-v2', sounds: ['./assets/rabta_alert.wav'] } : role === 'vendor' ? { defaultChannel: 'vendor-orders' } : {}) }],
    ['expo-location', {
      locationWhenInUsePermission: 'RABTA uses precise location to verify pickups, customer drop-offs and rider safety.',
      ...(role === 'rider' ? {
        locationAlwaysAndWhenInUsePermission: 'RABTA shares your location with authorized RABTA Admin staff while you are signed in and on duty, including during active deliveries.',
        locationAlwaysPermission: 'RABTA shares your location with authorized RABTA Admin staff while you are signed in and on duty, including during active deliveries.',
        motionUsagePermission: 'RABTA uses Google Activity Recognition to identify walking, cycling and vehicle activity during deliveries.',
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        isIosBackgroundLocationEnabled: true,
      } : {}),
    }],
    ['expo-image-picker', {
      photosPermission: 'RABTA uses your photos to upload rider identity documents and profile photos.',
      cameraPermission: 'RABTA uses your camera to capture rider identity documents and profile photos.',
      microphonePermission: false,
    }],
    ['expo-splash-screen', {
      backgroundColor: app.color,
      image: app.adaptive,
      imageWidth: 200,
    }],
  ],
  extra: {
    portalOrigin: process.env.EXPO_PUBLIC_RABTA_PORTAL_URL || 'https://rabta-test-v2.derawill27.workers.dev',
    eas: {
      projectId: 'ebb9d917-6a2e-4d06-9181-46d025abe0a5',
    },
  },
};

export default config;
