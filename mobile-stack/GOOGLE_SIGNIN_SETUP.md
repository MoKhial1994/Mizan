# Google Sign-In Setup Guide (Angular + Capacitor Android + .NET 8)

## 1. Install Native Capacitor Plugin
```bash
npm install @capacitor-community/google-signin @capacitor/preferences
npx cap sync android
```

---

## 2. Generate Debug & Release SHA-1 Fingerprints (`keytool`)

> Never skip the **release** SHA-1 fingerprint — otherwise Google Sign-In works in debug builds and fails with error `10` / `12500` in Play Store or release APKs.

### Debug Keystore SHA-1 (Linux / macOS)
```bash
keytool -list -v \
  -keystore ~/.android/debug.keystore \
  -alias androiddebugkey \
  -storepass android \
  -keypass android
```

### Debug Keystore SHA-1 (Windows PowerShell)
```powershell
keytool -list -v `
  -keystore "$env:USERPROFILE\.android\debug.keystore" `
  -alias androiddebugkey `
  -storepass android `
  -keypass android
```

### Release Keystore SHA-1
```bash
keytool -list -v \
  -keystore android/app/mizan-release-key.keystore \
  -alias mizan-release
```
*(If using Google Play App Signing, also copy the **App signing key certificate SHA-1** from Play Console -> Setup -> App signing.)*

---

## 3. Google Cloud Console Setup (Step-by-Step)

1. Open **Google Cloud Console** -> **APIs & Services** -> **OAuth consent screen**:
   - Choose **External** (or Internal for workspace).
   - App name: `Mizan Health`, User support email & developer contact email.
   - Scopes: add `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`.
   - Add test users if publishing status is *Testing*.

2. Create **Web Application OAuth Client ID** (used as `serverClientId` and backend `ValidAudience`):
   - Go to **Credentials** -> **Create Credentials** -> **OAuth client ID**.
   - Application type: **Web application**.
   - Name: `Mizan Health Web/Backend Client`.
   - Copy the generated **Client ID** (e.g., `123456-abc.apps.googleusercontent.com`).
   - Put this Web Client ID in:
     - `mobile-stack/backend/appsettings.json` -> `"Google:WebClientId"`
     - `mobile-stack/frontend/src/environments/environment.ts` -> `googleWebClientId`
     - `mobile-stack/frontend/capacitor.config.ts` -> `plugins.GoogleAuth.serverClientId`

3. Create **Android OAuth Client ID (Debug)**:
   - **Create Credentials** -> **OAuth client ID** -> **Android**.
   - Package name: `com.mizanhealth.tracker` (must match `applicationId` in `android/app/build.gradle`).
   - Paste **Debug SHA-1** from `keytool`.

4. Create **Android OAuth Client ID (Release)**:
   - **Create Credentials** -> **OAuth client ID** -> **Android**.
   - Package name: `com.mizanhealth.tracker`.
   - Paste **Release SHA-1** (and Play Console App Signing SHA-1 if applicable).

5. If using Firebase (`google-services.json`):
   - Register Android app `com.mizanhealth.tracker` in Firebase Console.
   - Add both Debug and Release SHA-1 fingerprints under **Project Settings -> Your Apps**.
   - Download `google-services.json` and place it in `android/app/google-services.json`.

---

## 4. Android Native Configuration Snippets

### `android/app/src/main/res/values/strings.xml`
```xml
<resources>
    <string name="app_name">Mizan Health</string>
    <string name="server_client_id">YOUR_WEB_CLIENT_ID.apps.googleusercontent.com</string>
</resources>
```

### `android/app/build.gradle`
```gradle
android {
    defaultConfig {
        applicationId "com.mizanhealth.tracker"
        minSdkVersion 24
        targetSdkVersion 34
        versionCode 1
        versionName "1.0.0"
    }
}

dependencies {
    implementation "com.google.android.gms:play-services-auth:21.2.0"
}
```
*(If using `google-services.json`, also apply `id 'com.google.gms.google-services'` at the bottom of `android/app/build.gradle`.)*

---

## 5. Testing Checklist

- [ ] **Debug Build**: Run `ionic cap run android`, tap **Sign in with Google**, verify `idToken` starts with `ey`, backend returns app JWT, and `Users.GoogleId` is populated.
- [ ] **Release Build**: Build signed release APK/AAB (`./gradlew assembleRelease`), install on physical device, verify Google Sign-In succeeds (confirms release SHA-1 is registered).
- [ ] **Existing Email Linking**: Sign in with a Google account whose email already exists via email/password; verify existing user row is matched and `GoogleId` is linked without creating duplicate users.
- [ ] **Access Token Rejection**: POST `{ "idToken": "ya29.fake-access-token" }` to `/api/auth/google-login`; confirm HTTP `401 Unauthorized`.
- [ ] **Audience Mismatch**: Send a valid Google ID token issued for a different `aud`; confirm HTTP `401 Unauthorized`.
- [ ] **Expired / Stale Token (> 1 hour)**: Send an ID token with `iat` older than 1 hour; confirm HTTP `401 Unauthorized`.
- [ ] **User Cancel & Offline**: Cancel account picker (status `12501`) and toggle airplane mode (status `7`); confirm clean user-facing error message without crash.
- [ ] **Rate Limit**: Send 11 rapid requests to `/api/auth/google-login` within 1 minute; confirm the 11th returns HTTP `429 Too Many Requests`.
