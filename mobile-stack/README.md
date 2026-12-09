# Mizan Health — 100% Standalone Offline Android App (Ionic Angular + Capacitor SQLite)

This directory contains the standalone, offline-first Android APK source built with **Ionic Angular + Capacitor** and backed entirely by on-device **SQLite** (`@capacitor-community/sqlite`), requiring **no external .NET backend** or internet connection.

## Standalone Architecture Overview
- **Mobile Frontend**: Angular 18 + Ionic 8 + Capacitor 6 (zero `HttpClient` calls, zero server JWTs)
- **Local Database**: `@capacitor-community/sqlite` (`mizan_standalone_db`) with persistent tables for `users`, `meals`, `activities`, `goals`, `groceries`, and `step_baselines`
  > Note: `@capacitor-community/sqlite` already includes the native SQLite connector APIs (`CapacitorSQLite` / `SQLiteConnection`); no separate `@capacitor-community/sqlite-connector` package exists on npm.
- **Local Device Auth**: `LocalAuthService` using `@capacitor/preferences` (`mizan_local_is_logged_in` + optional 4-digit local PIN)
- **Activity Tracking**: Native Android `ActivityTrackingService.kt` & `ActivityTrackingPlugin.kt` (`Sensor.TYPE_STEP_COUNTER` + `accuracy <= 20m` GPS) + `@capacitor/geolocation` writing straight into local SQLite
- **Local Reminders**: `@capacitor/local-notifications` (`LocalNotificationService`) for on-device daily reminders (`"Log your breakfast"`, `"Time for a walk"`, `"Restock groceries"`)
- **Backup & Restore**: `@capacitor/filesystem` (`BackupRestoreService`) exports/imports all SQLite tables as a portable JSON file (`mizan-health-backup-YYYY-MM-DD.json`)

## Directory Layout
```
mobile-stack/
├── README.md
├── ANDROID_APK_BUILD_GUIDE.md
├── AUTO_ACTIVITY_ARCHITECTURE.md
├── PLAY_STORE_PUBLISHING_GUIDE.md
├── android/
│   ├── build.gradle
│   ├── settings.gradle
│   ├── variables.gradle
│   └── app/
│       ├── build.gradle
│       └── src/main/
│           ├── AndroidManifest.xml
│           └── java/com/mizanhealth/tracker/
│               ├── ActivityTrackingService.kt
│               ├── ActivityTrackingPlugin.kt
│               └── BootCompletedReceiver.kt
└── frontend/
    ├── package.json
    ├── capacitor.config.ts
    └── src/
        ├── environments/
        │   ├── environment.ts
        │   └── environment.prod.ts
        └── app/
            ├── pages/
            │   ├── login/
            │   ├── activity-dashboard/
            │   └── settings/
            └── services/
                ├── database.service.ts
                ├── meal.service.ts
                ├── activity.service.ts
                ├── grocery.service.ts
                ├── local-auth.service.ts
                ├── local-notification.service.ts
                ├── backup-restore.service.ts
                └── auto-activity.service.ts
```

## Build Standalone Offline APK
```bash
cd mobile-stack/frontend
npm install
ionic build --prod
npx cap sync android
cd ../android
./gradlew assembleDebug
```

- **Debug APK Output**: `mobile-stack/android/app/build/outputs/apk/debug/app-debug.apk`
- **Install via USB**: `adb install -r mobile-stack/android/app/build/outputs/apk/debug/app-debug.apk`
