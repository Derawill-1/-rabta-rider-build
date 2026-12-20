import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { supabase } from './supabase';

export const RIDER_LOCATION_TASK = 'rabta-rider-background-location-v1';

// Serialize start/stop transitions: foreground resume, permission flows and delivery actions
// can all request tracking at once. Without this queue, concurrent hasStarted checks can
// both start the same native task, or a stop can race an in-flight start.
let locationLifecycleQueue: Promise<void> = Promise.resolve();
function withLocationLifecycle<T>(operation: () => Promise<T>): Promise<T> {
  const next = locationLifecycleQueue.then(operation, operation);
  locationLifecycleQueue = next.then(() => undefined, () => undefined);
  return next;
}

type LocationTaskPayload = { locations?: Location.LocationObject[] };

if (!TaskManager.isTaskDefined(RIDER_LOCATION_TASK)) {
  TaskManager.defineTask(RIDER_LOCATION_TASK, async ({ data, error }) => {
    if (error) {
      console.warn('RABTA background location task:', error.message);
      return;
    }
    const locations = (data as LocationTaskPayload | undefined)?.locations ?? [];
    const fix = locations[locations.length - 1];
    if (!fix) return;
    const { error: saveError } = await supabase.rpc('rider_record_tracking_status', {
      p_lat: fix.coords.latitude,
      p_lng: fix.coords.longitude,
      p_accuracy_m: fix.coords.accuracy ?? null,
      p_activity_type: null,
      p_activity_confidence: null,
      p_source: 'background',
      p_tracking_enabled: true,
    });
    if (saveError) console.warn('RABTA background location upload:', saveError.message);
  });
}

export type RiderTrackingPermissions = {
  notifications: boolean;
  foregroundLocation: boolean;
  backgroundLocation: boolean;
  motionActivity: boolean;
  locationServices: boolean;
  ready: boolean;
};

export async function getRiderTrackingPermissions(): Promise<RiderTrackingPermissions> {
  const [notifications, foreground, background, motion, locationServices] = await Promise.all([
    import('expo-notifications').then(module => module.getPermissionsAsync()),
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
    Location.getMotionActivityPermissionsAsync(),
    Location.hasServicesEnabledAsync(),
  ]);
  const notificationGranted = notifications.granted || notifications.status === 'granted';
  const ready = notificationGranted && foreground.granted && background.granted && motion.granted && locationServices;
  return {
    notifications: notificationGranted,
    foregroundLocation: foreground.granted,
    backgroundLocation: background.granted,
    motionActivity: motion.granted,
    locationServices,
    ready,
  };
}

export async function requestRiderLocationAndActivity(): Promise<{ ok: boolean; reason?: string }> {
  try {
    const foreground = await Location.requestForegroundPermissionsAsync();
    if (!foreground.granted) return { ok: false, reason: 'Allow precise location while using RABTA.' };

    const background = await Location.requestBackgroundPermissionsAsync();
    if (!background.granted) return { ok: false, reason: 'Allow location all the time so RABTA can monitor active deliveries when the app is in the background.' };

    const motion = await Location.requestMotionActivityPermissionsAsync();
    if (!motion.granted) return { ok: false, reason: 'Allow physical activity recognition so RABTA can monitor walking, cycling and vehicle activity.' };

    const services = await Location.hasServicesEnabledAsync();
    if (!services) return { ok: false, reason: 'Turn on Location Services on your phone.' };

    // The Rider screen starts tracking only after notification permission is also granted.
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'Could not enable rider tracking.' };
  }
}

export async function startRiderBackgroundLocation(permissions?: RiderTrackingPermissions): Promise<void> {
  return withLocationLifecycle(async () => {
    const currentPermissions = permissions ?? await getRiderTrackingPermissions();
    if (!currentPermissions.ready) {
      throw new Error('Notifications, location and activity permissions must all be enabled before Rider tracking starts.');
    }
    const available = await TaskManager.isAvailableAsync();
    if (!available) throw new Error('Background tracking is unavailable in this app build. Install the latest RABTA Rider build.');
    if (await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK)) return;

    await Location.startLocationUpdatesAsync(RIDER_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 30000,
      distanceInterval: 25,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      ...(Platform.OS === 'android' ? {
        foregroundService: {
          notificationTitle: 'RABTA Rider is on duty',
          notificationBody: 'Location is shared with RABTA for delivery safety and dispatch.',
          notificationColor: '#00826A',
          killServiceOnDestroy: false,
        },
      } : {}),
    });
  });
}

export async function stopRiderBackgroundLocation(): Promise<void> {
  return withLocationLifecycle(async () => {
    try {
      if (await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK)) {
        await Location.stopLocationUpdatesAsync(RIDER_LOCATION_TASK);
      }
      await supabase.rpc('rider_record_tracking_status', {
        p_lat: null,
        p_lng: null,
        p_accuracy_m: null,
        p_activity_type: 'unknown',
        p_activity_confidence: null,
        p_source: 'foreground',
        p_tracking_enabled: false,
      });
    } catch {
      // Best-effort cleanup on sign-out.
    }
  });
}

// Motion subscriptions are process-wide native resources. Permission setup, app resume and
// delivery actions can all request one concurrently; share the in-flight start and the
// resulting subscription rather than opening duplicate native watchers.
let motionSubscription: Location.LocationSubscription | null = null;
let motionStartPromise: Promise<Location.LocationSubscription> | null = null;

export async function watchRiderMotionActivity(): Promise<Location.LocationSubscription> {
  if (motionSubscription) return motionSubscription;
  if (motionStartPromise) return motionStartPromise;
  const start = Location.watchMotionActivityAsync(async activity => {
    const detected = Object.entries(activity.activities)
      .filter(([, state]) => state.detected)
      .sort((a, b) => b[1].confidence - a[1].confidence)[0];
    const activityType = detected?.[0] ?? 'unknown';
    const rawConfidence = detected?.[1]?.confidence;
    const confidence = rawConfidence == null ? null : rawConfidence >= 2 ? 'high' : rawConfidence >= 1 ? 'medium' : 'low';
    const { error } = await supabase.rpc('rider_record_tracking_status', {
      p_lat: null,
      p_lng: null,
      p_accuracy_m: null,
      p_activity_type: activityType,
      p_activity_confidence: confidence,
      p_source: 'foreground',
      p_tracking_enabled: true,
    });
    if (error) console.warn('RABTA activity update:', error.message);
  }, error => console.warn('RABTA motion activity:', error));
  motionStartPromise = start.then(nativeSubscription => {
    // Expose an idempotent wrapper so every existing caller can safely request cleanup.
    const sharedSubscription: Location.LocationSubscription = {
      remove() {
        if (motionSubscription === sharedSubscription) motionSubscription = null;
        nativeSubscription.remove();
      },
    };
    motionSubscription = sharedSubscription;
    return sharedSubscription;
  }).finally(() => {
    motionStartPromise = null;
  });
  return motionStartPromise;
}
