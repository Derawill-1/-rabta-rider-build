# Native RABTA application instructions

This folder contains the Expo / React Native source for three distinct native apps: Rider, Vendor and the platform Owner/Super Admin companion app. The approved architecture is **Rider native Android/iOS; Vendor web + native Android/iOS; departmental Admin web-only; Owner/Super Admin native Android/iOS**. The native Admin role is the dedicated owner app, not a general staff Admin app.

For product architecture, backend rules, security, build policy and working style, read the repository-root `CLAUDE.md` and `docs/RABTA_CLAUDE_HANDOFF.md`.

## Current stack (verify against package.json before changes)

- Expo SDK 58.x
- React Native 0.88.x
- React 19.3.x
- React Navigation 7
- Supabase JS 2.x
- Codemagic for cloud native builds

## Important project-specific rules

- Navigation currently uses **React Navigation**. Do not assume Expo Router or create `src/app/` routes.
- The app role is selected through `EXPO_PUBLIC_APP_ROLE`: `rider`, `vendor` or `admin` (where `admin` means Owner/Super Admin). Each role has its own app name, icon and package/bundle ID.
- App identity, bundle/package IDs, icons and plugins are configured in `app.config.ts`.
- Codemagic defines Android workflows and unsigned iOS Simulator workflows for Rider, Vendor and Owner/Super Admin. Treat these as configured workflows only; builds and device validation must be confirmed separately.
- Do not trigger GitHub Actions. Do not start paid Codemagic builds without owner approval.
- Do not create or commit generated `android/` or `ios/` directories unless the project owner explicitly changes the native generation strategy. The checked-in app uses Expo prebuild during the Codemagic workflow.
- Never put Supabase service-role credentials, signing keys, keystores, passwords, Civil ID images or real personal data in source control or client bundles.

## Expo / React Native API changes

Expo releases can introduce breaking changes. Before changing Expo APIs or adding native dependencies:
1. Read the exact Expo version from `package.json`.
2. Consult the matching versioned Expo documentation and package compatibility table.
3. Prefer `npx expo install <package>` for SDK-compatible native dependencies.
4. Run typecheck/lint and Expo diagnostics where available.
5. State clearly whether a native rebuild is required after dependency/config changes.

## Verification

Run the relevant checks before declaring work complete. Report commands actually run and their results. Never claim device validation unless the owner has tested the build on a device.
