# RABTA Android APK Build

Free GitHub Actions build runner for the RABTA Android applications.

## Current release workflow

Use **Actions → RABTA Android APKs → Run workflow** and select branch:

`release/rabta-native-all-apps-2026-12-31`

The workflow builds three signed standalone APKs in parallel:
- Rider — `com.rabta.rider`
- Vendor — `com.rabta.vendor`
- Owner/Super Admin — `com.rabta.admin`

It validates the Development Supabase URL before building, uses Android signing credentials already configured in this repository, verifies each APK package ID and signature, and uploads a checksum/build-info file with each artifact.

## Required repository configuration

**Variables**
- `EXPO_PUBLIC_SUPABASE_URL` — must be the RABTA Development URL.

**Secrets**
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` — public client/anon key only; never a service-role key.
- `GOOGLE_MAPS_API_KEY` — required for Rider and Vendor builds.
- `GOOGLE_SERVICES_JSON_BASE64` — Rider Firebase configuration for `com.rabta.rider`.
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_PASSWORD`
- `ANDROID_KEY_ALIAS`

No production Supabase credentials are used. The workflow is manual-dispatch only and is restricted to the release branch.

The older Rider-only workflow is retained for historical builds; use the three-app workflow for current release candidates.
