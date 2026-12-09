# Automatic Activity Tracking — Standalone Local SQLite Architecture & Testing Guide

## 1. Offline-First Local Storage Diagram (Zero Backend Required)

```
[Hardware Step Sensor + GPS (accuracy <= 20m)]
                 │  (Android START_STICKY Foreground Service)
                 ▼
      [Rolling 60s Window Classifier]
   ┌─────────────┴───────────────────────────────────────────┐
   │ Walking: 60-120 spm, <7 km/h                            │
   │ Running: >120 spm, 7-15 km/h                            │
   │ Cycling: 15-30 km/h, low step variance                  │
   │ Stationary: no movement > 5 min                         │
   └─────────────┬───────────────────────────────────────────┘
                 │
   Continuous move > 3 min ──▶ Checkpoint saved in SharedPreferences
   Idle / stopped  > 2 min ──▶ Finalize session + buffer locally
                 │
                 ▼
   [Capacitor App Resume / Active Bridge]
     ├── Drains buffered sessions + calculates kcal via SQLite User Weight
     ├── Writes directly to Capacitor SQLite (`activities` table)
     ├── Updates `step_baselines` for midnight / timezone rollover
     └── Local Notifications (`@capacitor/local-notifications`) remind user
         to log breakfast, walk, or restock groceries (100% on-device)
```

## 2. Edge-Case Handling Matrix

| Edge Case | Mitigation Implemented |
| :--- | :--- |
| **Manual log overlaps auto session** | `AutoActivityService.checkManualOverlap()` queries local SQLite and prompts the user to merge into the auto session or save separately. |
| **Phone reboot mid-session** | `ActivityTrackingService` writes checkpoints to `SharedPreferences`; `BootCompletedReceiver` restarts the foreground service on `BOOT_COMPLETED`, and `ActivityService.getOrInitDailyBaseline()` resets hardware baseline cleanly when boot steps reset to 0. |
| **Time zone change** | `step_baselines` stores `timezone_offset_min`; if offset changes on travel, baseline recalculates without wiping accumulated daily steps. |
| **Sensor unavailable (emulator / low-end device)** | `ActivityTrackingService` checks `Sensor.TYPE_STEP_COUNTER == null` and automatically falls back to GPS-only distance (`accuracy <= 20m`) or manual logging. |
| **Battery saver kills service** | `START_STICKY` requests restart; `requestBatteryOptimizationExemption()` prompts `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, and `recoverAfterAppResume()` drains any buffered sessions & step deltas on next app open. |
| **Phone migration / device backup** | `BackupRestoreService` exports all SQLite tables (`users`, `meals`, `activities`, `goals`, `groceries`, `step_baselines`) to `mizan-health-backup-YYYY-MM-DD.json` via `@capacitor/filesystem` and restores transactionally. |

## 3. Real-Device Testing Checklist (Android Hardware Required)

> Note: Android emulators do **not** include a real `TYPE_STEP_COUNTER` hardware sensor. Verify on a physical Android 10–15 phone.

- [ ] **Permissions & Persistent Notification**: Enable background tracking; verify `ACTIVITY_RECOGNITION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, and `POST_NOTIFICATIONS` prompts appear and `"Tracking your activity..."` notification stays pinned.
- [ ] **Battery Exemption**: Verify system prompt for `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` opens cleanly.
- [ ] **Minimum 3-Minute Threshold**: Walk indoors for 60 seconds and stop; verify **no** session is saved.
- [ ] **Walking Auto-Detection**: Walk continuously for 5 minutes outdoors (screen off / app swiped away); stop for 3 minutes; open app and confirm session is logged in local SQLite (`Sync Status: Offline / Local`) with accurate steps, distance (`<= 20m` GPS filter), and calories calculated using profile weight.
- [ ] **Airplane Mode Independence**: Enable Airplane Mode indefinitely, log meals/groceries/activities, force-close and reopen app, and confirm all records persist in `@capacitor-community/sqlite`.
- [ ] **Reboot Recovery**: Start a walk, reboot phone, unlock device, and verify `BootCompletedReceiver` restores tracking and daily step baseline handles hardware step reset.
- [ ] **JSON Backup & Restore**: Export JSON backup via Settings (`Backup Data`) and restore via `Import Data`.
