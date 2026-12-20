import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabase';
import { authorizeAccount, type AppRole, type AuthorizationResult } from './src/lib/authorization';
import AuthScreen from './src/screens/AuthScreen';
import RiderDashboard from './src/screens/RiderDashboard';
import VendorDashboard from './src/screens/VendorDashboard';
import AdminDashboard from './src/screens/AdminDashboard';
import { PreferencesProvider, useRabtaPreferences } from './src/lib/preferences';
import { RABTA_COLORS } from './src/lib/designTokens';

const configuredRole = process.env.EXPO_PUBLIC_APP_ROLE;
const role: AppRole = configuredRole === 'vendor' || configuredRole === 'admin' ? configuredRole : 'rider';
const roleLogo = role === 'admin'
  ? require('./assets/rabta-admin-512.png')
  : role === 'vendor'
    ? require('./assets/rabta-vendor-512.png')
    : require('./assets/rabta-rider-512.png');

const roleBackground = role === 'admin' ? '#0E1A2B' : role === 'vendor' ? '#2430A0' : '#00574A';
const roleTitle = role === 'admin' ? 'ADMINISTRATION' : role === 'vendor' ? 'BUSINESS' : 'RIDER';
const roleTagline = role === 'admin'
  ? 'Control. Clarity. Confidence.'
  : role === 'vendor'
    ? 'Your business, moving forward.'
    : 'Every delivery, connected.';

function LaunchAnimation({ onFinished }: { onFinished: () => void }) {
  const { language } = useRabtaPreferences();
  const progress = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    let animation: Animated.CompositeAnimation | undefined;
    let finishTimer: ReturnType<typeof setTimeout> | undefined;

    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (!mounted) return;
      setReduceMotion(enabled);
      if (enabled) {
        finishTimer = setTimeout(() => { if (mounted) onFinished(); }, 0);
        return;
      }

      // Give the role-specific welcome animation time to be seen before entering the workspace.
      animation = Animated.timing(progress, {
        toValue: 1,
        duration: 1000,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      });
      animation.start(({ finished }) => { if (finished && mounted) onFinished(); });
    }).catch(() => {
      if (!mounted) return;
      setReduceMotion(true);
      finishTimer = setTimeout(() => { if (mounted) onFinished(); }, 0);
    });

    return () => {
      mounted = false;
      animation?.stop();
      if (finishTimer) clearTimeout(finishTimer);
    };
  }, [onFinished, progress]);

  const routeWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const riderX = progress.interpolate({ inputRange: [0, 1], outputRange: [-104, 104] });
  const vendorLeft = progress.interpolate({ inputRange: [0, 1], outputRange: [-150, 0] });
  const vendorRight = progress.interpolate({ inputRange: [0, 1], outputRange: [150, 0] });
  const adminRotate = progress.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '0deg'] });
  const adminScale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });

  return (
    <View style={[styles.splash, { backgroundColor: roleBackground }]}>
      <StatusBar hidden />
      <View pointerEvents="none" style={styles.splashBackdropRing} />
      <Animated.View style={[styles.splashIntro, { opacity: progress.interpolate({ inputRange: [0, 0.25], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ scale: progress.interpolate({ inputRange: [0, 0.35], outputRange: [0.82, 1], extrapolate: 'clamp' }) }] }]}>
        <Image source={roleLogo} style={styles.splashLogo} accessibilityLabel="RABTA" />
        <Text style={styles.splashWordmark}>RABTA</Text>
        <View style={styles.splashAccentLine} />
        <Text style={styles.splashPromise}>{language === 'ar' ? 'أعمالك، مترابطة.' : 'BUSINESS, LINKED.'}</Text>
        <Text style={styles.splashRole}>{language === 'ar' ? (role === 'rider' ? 'السائق' : role === 'vendor' ? 'التاجر' : 'المالك') : roleTitle}</Text>
      </Animated.View>

      {!reduceMotion && role === 'rider' && (
        <View style={styles.riderMotion} accessibilityLabel="A route connecting pickup and delivery">
          <View style={styles.routeTrack} />
          <Animated.View style={[styles.routeProgress, { width: routeWidth }]} />
          <View style={[styles.routeNode, styles.routeNodeStart]} />
          <View style={[styles.routeNode, styles.routeNodeEnd]} />
          <Animated.View style={[styles.routeCourier, { transform: [{ translateX: riderX }] }]}>
            <View style={styles.routeCourierCore} />
          </Animated.View>
        </View>
      )}

      {!reduceMotion && role === 'vendor' && (
        <View style={styles.vendorMotion} accessibilityLabel="Order cards moving into a dispatch stack">
          <Animated.View style={[styles.dispatchCard, styles.dispatchCardBack, { transform: [{ translateX: vendorLeft }, { rotate: '-9deg' }] }]}>
            <View style={styles.dispatchCardLine} /><View style={styles.dispatchCardLineShort} />
          </Animated.View>
          <Animated.View style={[styles.dispatchCard, styles.dispatchCardFront, { transform: [{ translateX: vendorRight }, { rotate: '7deg' }] }]}>
            <View style={styles.dispatchPackage}><View style={styles.dispatchPackageSeam} /></View>
            <View style={styles.dispatchCardLine} /><View style={styles.dispatchCardLineShort} />
          </Animated.View>
        </View>
      )}

      {!reduceMotion && role === 'admin' && (
        <View style={styles.adminMotion} accessibilityLabel="Geometric forms aligning into a control mark">
          <Animated.View style={[styles.adminShapeSquare, { transform: [{ rotate: adminRotate }, { scale: adminScale }] }]} />
          <Animated.View style={[styles.adminShapeCircle, { transform: [{ scale: adminScale }] }]} />
          <Animated.View style={[styles.adminShapeDiamond, { transform: [{ rotate: adminRotate }, { scale: adminScale }] }]} />
        </View>
      )}

      <View style={styles.splashFooter}>
        <View style={styles.splashFooterDot} />
        <Text style={[styles.splashFooterText, language === 'ar' && { letterSpacing: 0, fontSize: 9 }]}>{language === 'ar' ? 'أعمالك. سائقك. مترابطون.' : 'YOUR BUSINESS. YOUR RIDER. CONNECTED.'}</Text>
        <View style={styles.splashFooterDot} />
      </View>
    </View>
  );
}

function AppContent() {
  const [splashDone, setSplashDone] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [startupSecurityReady, setStartupSecurityReady] = useState(false);
  const [checking, setChecking] = useState(false);
  const [authorization, setAuthorization] = useState<AuthorizationResult | null>(null);

  const resolveSession = useCallback(async (next: Session | null) => {
    setSession(next);
    setAuthorization(null);
    if (!next) {
      setChecking(false);
      setSessionReady(true);
      setStartupSecurityReady(true);
      return;
    }

    setChecking(true);
    setSessionReady(true);
    try {
      const result = await authorizeAccount(role);
      setAuthorization(result);
    } catch (error) {
      setAuthorization({ allowed: false, message: error instanceof Error ? error.message : 'Unable to verify this account.' });
    } finally {
      setChecking(false);
      setStartupSecurityReady(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      void resolveSession(data.session);
    }).catch(() => {
      if (!active) return;
      setSession(null);
      setSessionReady(true);
      setStartupSecurityReady(true);
      setChecking(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      // Defer Supabase calls until the auth event callback releases its internal lock.
      void Promise.resolve().then(() => {
        if (active) void resolveSession(next);
      });
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [resolveSession]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const onAuthenticated = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await resolveSession(data.session);
  }, [resolveSession]);

  if (!splashDone) {
    return <LaunchAnimation onFinished={() => setSplashDone(true)} />;
  }

  // Keep the completed launch animation visible while session authorization finishes.
  // Do not show a second spinner or "loading workspace" message after the animation.
  if (!startupSecurityReady || !sessionReady || checking) {
    return (
      <SafeAreaView style={styles.loading}>
        <StatusBar hidden />
        <Image source={roleLogo} style={styles.loadingLogo} resizeMode="contain" />
      </SafeAreaView>
    );
  }

  if (!session) {
    return <><StatusBar style="dark" /><AuthScreen role={role} onAuthenticated={onAuthenticated} /></>;
  }

  if (!authorization?.allowed) {
    return (
      <SafeAreaView style={styles.denied}>
        <StatusBar style="dark" />
        <Image source={roleLogo} style={styles.deniedLogo} resizeMode="contain" />
        <Text style={styles.deniedTitle}>Access could not be verified</Text>
        <Text style={styles.deniedCopy}>{authorization?.message ?? 'Please try signing in again.'}</Text>
        <Pressable style={styles.signOutButton} onPress={() => void signOut()}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.app}>
      <StatusBar style="light" backgroundColor={RABTA_COLORS.primary} translucent={false} />
      {role === 'admin' ? (
        <AdminDashboard permissions={authorization.permissions ?? []} onSignOut={signOut} />
      ) : role === 'vendor' ? (
        <VendorDashboard onSignOut={signOut} />
      ) : (
        <SafeAreaView style={styles.riderSafeArea} edges={['top']}>
          <RiderDashboard canAcceptTasks={authorization.canAcceptTasks === true} onSignOut={signOut} />
        </SafeAreaView>
      )}
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><PreferencesProvider><AppContent /></PreferencesProvider></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  riderSetupScreen: { flex: 1, backgroundColor: '#F4F7F3', justifyContent: 'center', padding: 22 },
  riderSetupCard: { backgroundColor: '#FFFFFF', borderRadius: 22, padding: 24, borderWidth: 1, borderColor: '#DCE6DF' },
  riderSetupLogo: { width: 62, height: 62, alignSelf: 'center', marginBottom: 14 },
  riderSetupEyebrow: { color: '#16834A', fontSize: 10, fontWeight: '900', letterSpacing: 1.7, textAlign: 'center' },
  riderSetupTitle: { color: '#142A20', fontSize: 22, lineHeight: 29, fontWeight: '900', textAlign: 'center', marginTop: 12 },
  riderSetupCopy: { color: '#52665A', fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 12, marginBottom: 16 },
  riderSetupError: { color: '#B42318', fontSize: 12, lineHeight: 18, marginBottom: 12 },
  riderSetupButton: { backgroundColor: '#087C56', borderRadius: 12, minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  riderSetupButtonDisabled: { opacity: 0.55 },
  riderSetupButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  riderSetupSecondary: { alignItems: 'center', paddingVertical: 12 },
  riderSetupSecondaryText: { color: '#087C56', fontSize: 13, fontWeight: '800' },
  riderSetupFootnote: { color: '#78877D', fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 6 },
  app: { flex: 1, backgroundColor: '#F4F6F3' },
  riderSafeArea: { flex: 1, backgroundColor: RABTA_COLORS.primary },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#071F1A', overflow: 'hidden' },
  splashBackdropRing: { position: 'absolute', width: 330, height: 330, borderRadius: 165, borderWidth: 1, borderColor: 'rgba(95,211,200,0.10)' },
  splashIntro: { alignItems: 'center', justifyContent: 'center', marginBottom: 52 },
  splashEyebrow: { color: '#9CCDB5', fontSize: 10, fontWeight: '800', letterSpacing: 4, marginBottom: 17 },
  splashLogo: { width: 96, height: 96, borderRadius: 26, marginBottom: 20 },
  splashRole: { color: '#FFB020', fontSize: 11, fontWeight: '800', letterSpacing: 3, marginTop: 14 },
  splashWordmark: { color: '#F4F8F4', fontSize: 54, fontWeight: '900', letterSpacing: 9, marginLeft: 9 },
  splashAccentLine: { width: 54, height: 3, borderRadius: 3, backgroundColor: '#F5A524', marginTop: 19, marginBottom: 17 },
  splashPromise: { color: '#C4D8CC', fontSize: 9, fontWeight: '700', letterSpacing: 2.2, textAlign: 'center' },
  riderMotion: { position: 'absolute', top: '61%', width: 220, height: 34, justifyContent: 'center' },
  routeTrack: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(95,211,200,0.22)' },
  routeProgress: { position: 'absolute', left: 0, height: 2, backgroundColor: '#5FD3C8' },
  routeNode: { position: 'absolute', width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: '#F5A524', backgroundColor: '#071F1A' },
  routeNodeStart: { left: 0 }, routeNodeEnd: { right: 0 },
  routeCourier: { position: 'absolute', left: '50%', width: 18, height: 18, marginLeft: -9, borderRadius: 9, backgroundColor: '#5FD3C8', alignItems: 'center', justifyContent: 'center' },
  routeCourierCore: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#071F1A' },
  vendorMotion: { position: 'absolute', top: '57%', width: 190, height: 112, alignItems: 'center', justifyContent: 'center' },
  dispatchCard: { position: 'absolute', width: 112, height: 82, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(95,211,200,0.48)', backgroundColor: '#103C34', padding: 13 },
  dispatchCardBack: { top: 0, left: 5 }, dispatchCardFront: { top: 18, right: 5, backgroundColor: '#155047' },
  dispatchCardLine: { height: 4, width: 53, borderRadius: 2, backgroundColor: '#9CCDB5', marginTop: 8 },
  dispatchCardLineShort: { height: 4, width: 34, borderRadius: 2, backgroundColor: 'rgba(245,165,36,0.85)', marginTop: 6 },
  dispatchPackage: { width: 22, height: 22, borderWidth: 1.5, borderColor: '#F5A524', borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  dispatchPackageSeam: { height: 18, width: 1, backgroundColor: '#F5A524' },
  adminMotion: { position: 'absolute', top: '57%', width: 130, height: 130, alignItems: 'center', justifyContent: 'center' },
  adminShapeSquare: { position: 'absolute', width: 92, height: 92, borderRadius: 20, borderWidth: 1.5, borderColor: 'rgba(95,211,200,0.7)' },
  adminShapeCircle: { position: 'absolute', width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: '#F5A524' },
  adminShapeDiamond: { position: 'absolute', width: 36, height: 36, borderWidth: 2, borderColor: '#9CCDB5', backgroundColor: 'rgba(95,211,200,0.12)' },
  splashFooter: { position: 'absolute', bottom: 62, flexDirection: 'row', alignItems: 'center', gap: 10 },
  splashFooterDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#F5A524' },
  splashFooterText: { color: '#9AB9A8', fontSize: 8, fontWeight: '700', letterSpacing: 1.8 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F8F6', gap: 18 },
  loadingLogo: { width: 78, height: 78 },
  loadingText: { color: '#66716B', fontSize: 13 },
  denied: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F8F6', padding: 28 },
  deniedLogo: { width: 92, height: 92, marginBottom: 20 },
  deniedTitle: { color: '#202824', fontSize: 21, fontWeight: '800', textAlign: 'center' },
  deniedCopy: { color: '#66716B', fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 10 },
  signOutButton: { backgroundColor: RABTA_COLORS.primary, borderRadius: 12, paddingHorizontal: 28, paddingVertical: 14, marginTop: 24 },
  signOutText: { color: '#FFFFFF', fontWeight: '800' },
});
