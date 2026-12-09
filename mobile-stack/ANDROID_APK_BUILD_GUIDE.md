# Mizan Health — Android APK Build, Signing & Deployment Guide

> Note: Building native `.apk` / `.aab` binaries requires a local workstation or CI runner with **Node.js 18/20**, **JDK 17**, **Android SDK (API 34 + Build-Tools 34)**, and **ADB**.

---

## 0. Standalone Offline Pre-Build & Capacitor Checks

### A. Standalone Mode (`frontend/src/environments/environment.prod.ts`)
This APK runs **100% offline** using `@capacitor-community/sqlite`, `@capacitor/preferences`, and `@capacitor/local-notifications` — **no `.NET` backend URL or network configuration is required**:
```ts
export const environment = {
  production: true,
  standaloneOffline: true,
  sqliteDbName: 'mizan_standalone_db',
};
```

### B. Capacitor & Gradle Config Checklist
Verify these before running Gradle:
- `frontend/capacitor.config.ts`:
  - `appId: 'com.mizanhealth.tracker'`
  - `webDir: 'www'` (matches Ionic Angular build output)
- `android/app/build.gradle`:
  - `applicationId "com.mizanhealth.tracker"`
  - `minSdkVersion 24` (`>= 23` required for `TYPE_STEP_COUNTER` hardware step sensor & runtime permissions)
  - `targetSdkVersion 34`
  - `versionCode` incremented (`1`, `2`, `3`...) and `versionName` updated (`"1.0.0"`) for updates
- `android/app/src/main/AndroidManifest.xml`:
  - `ACTIVITY_RECOGNITION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_HEALTH`, `FOREGROUND_SERVICE_LOCATION`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, `POST_NOTIFICATIONS`

---

## 1. Build & Install Debug APK (Fast Testing)

### Enable USB Debugging on Your Phone
1. **Settings -> About phone -> Software information** -> tap **Build number** 7 times.
2. **Settings -> Developer options** -> enable **USB debugging**.
3. Connect phone via USB, tap **Allow USB debugging** on the phone prompt, and verify:
   ```bash
   adb devices
   # Expected output:
   # List of devices attached
   # R58M12345AB    device
   ```

### Build Debug APK
**macOS / Linux:**
```bash
ionic build --prod
npx cap sync android
cd android && ./gradlew assembleDebug
```

**Windows (PowerShell / CMD):**
```powershell
ionic build --prod
npx cap sync android
cd android
.\gradlew.bat assembleDebug
```

### Debug APK Output & Install
- **Output Path:** `android/app/build/outputs/apk/debug/app-debug.apk`
- **Install via USB (`adb`):**
  ```bash
  adb install -r android/app/build/outputs/apk/debug/app-debug.apk
  ```
- **Manual Install (No USB):** Copy `app-debug.apk` to your phone (Drive / Telegram / USB storage), tap the file on the phone, and grant **Install unknown apps** for your file manager/browser when prompted.

---

## 2. Build Signed Release APK (Daily Use / Sharing)

### Step 2.1: Generate Your Release Keystore (Run Once, Back Up Safely)
```bash
keytool -genkey -v \
  -keystore my-release-key.jks \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias my-key-alias
```
Keep `my-release-key.jks` outside git and back it up securely.

### Step 2.2: Configure Signing (Choose Option A or Option B)

**Option A — `android/keystore.properties` (Local Machine, gitignored):**
Copy `android/keystore.properties.example` to `android/keystore.properties`:
```properties
storeFile=../../my-release-key.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=my-key-alias
keyPassword=YOUR_KEY_PASSWORD
```

**Option B — Environment Variables (CI/CD or Terminal Session):**
- **macOS / Linux:**
  ```bash
  export MIZAN_KEYSTORE_PATH="/absolute/path/to/my-release-key.jks"
  export MIZAN_KEYSTORE_PASSWORD="YOUR_STORE_PASSWORD"
  export MIZAN_KEY_ALIAS="my-key-alias"
  export MIZAN_KEY_PASSWORD="YOUR_KEY_PASSWORD"
  ```
- **Windows PowerShell:**
  ```powershell
  $env:MIZAN_KEYSTORE_PATH="C:\keys\my-release-key.jks"
  $env:MIZAN_KEYSTORE_PASSWORD="YOUR_STORE_PASSWORD"
  $env:MIZAN_KEY_ALIAS="my-key-alias"
  $env:MIZAN_KEY_PASSWORD="YOUR_KEY_PASSWORD"
  ```

### Step 2.3: Build Signed Release APK (and Optional AAB)
**macOS / Linux:**
```bash
ionic build --prod
npx cap sync android
cd android && ./gradlew assembleRelease
```

**Windows (PowerShell):**
```powershell
ionic build --prod
npx cap sync android
cd android
.\gradlew.bat assembleRelease
```

- **Release APK Output:** `android/app/build/outputs/apk/release/app-release.apk`
- **Verify Signature:**
  ```bash
  apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
  ```
- **Install Signed Release APK via ADB:**
  ```bash
  adb install -r android/app/build/outputs/apk/release/app-release.apk
  ```
- **Optional Play Store Bundle (`.aab`):**
  ```bash
  cd android && ./gradlew bundleRelease
  # Output: android/app/build/outputs/bundle/release/app-release.aab
  ```

---

## 3. Post-Install Verification Checklist

- [ ] App launches cleanly (no white screen; `www` assets loaded).
- [ ] **Local Device Unlock / PIN**: Unlock directly with `LocalAuthService` (or optional 4-digit local PIN stored in Capacitor Preferences).
- [ ] **Permissions & Battery**: Grant Physical Activity (`ACTIVITY_RECOGNITION`), Location ("Allow all the time"), Notifications (`POST_NOTIFICATIONS`), and Battery Optimization unrestricted access.
- [ ] **Foreground Service**: Persistent `"Tracking your activity..."` notification appears and survives swiping the app out of Recents.
- [ ] **Step Counter & Local SQLite**: Enable Airplane Mode, walk 4+ minutes, confirm steps increment and persist inside `@capacitor-community/sqlite` (`Sync Status: Offline / Local`).
- [ ] **JSON Backup & Restore**: Export `mizan-health-backup-YYYY-MM-DD.json` via Settings and verify Import Data restores cleanly.

---

## 4. Troubleshooting Table

| Error / Symptom | Cause | Fix |
|---|---|---|
| `SDK location not found` | Missing `ANDROID_HOME` or `local.properties` | Create `android/local.properties` with `sdk.dir=/Users/YOU/Library/Android/sdk` (macOS) or `sdk.dir=C:\\Users\\YOU\\AppData\\Local\\Android\\Sdk` (Windows, double backslashes). |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | Debug and release APKs signed with different keys | Uninstall previous build first: `adb uninstall com.mizanhealth.tracker`, then re-run `adb install`. |
| `App not installed` (manual APK install) | Unknown sources disabled, low storage, or lower `versionCode` | Enable **Install unknown apps** for the file manager, free up >200 MB, or increment `versionCode` in `android/app/build.gradle`. |
| Build fails on Java/JDK version (`Unsupported class file major version`) | Gradle running with JDK 8/11/21+ instead of JDK 17 | Install **JDK 17** and set `JAVA_HOME` (or Android Studio -> Settings -> Build Tools -> Gradle -> Gradle JDK = 17). |
| White screen on launch | `www` folder stale/empty or wrong `<base href>` | Run `ionic build --prod && npx cap sync android`, inspect WebView via desktop Chrome at `chrome://inspect/#devices`. |
| SQLite plugin not initialized | `@capacitor-community/sqlite` not synced to Android | Run `npm install @capacitor-community/sqlite && npx cap sync android` and rebuild APK. |
