# Automatic Activity Tracking — Architecture, Sync Flow & Testing Guide

## 1. Offline-First Sync Strategy Diagram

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
     ├── Drains buffered sessions + calculates kcal via User Weight
     ├── Writes to Capacitor SQLite (synced = 0, client_sync_id = GUID)
     └── Checks midnight / timezone baseline for today_steps
                 │
         (Network Available?)
        ├── NO  ──▶ Stays queued in local SQLite (offline-first)
        └── YES ──▶ POST /api/activities/sync (batch, idempotent GUID)
                        │
                        ▼
             [.NET 8 + EF Core SQLite/SQL Server]
               ├── Deduplicates by (UserId, ClientSyncId)
               ├── Updates SyncedAt timestamp
               └── MissingSyncMonitorService (IHostedService)
                   sends FCM reminder if user >24h without sync
```

## 2. Edge-Case Handling Matrix

| Edge Case | Mitigation Implemented |
| :--- | :--- |
| **Manual log overlaps auto session** | `AutoActivityService.checkManualOverlap()` detects overlapping timestamps and prompts the user to merge into the auto session or save separately. |
| **Phone reboot mid-session** | `ActivityTrackingService` writes checkpoints to `SharedPreferences`; `BootCompletedReceiver` restarts the foreground service on `BOOT_COMPLETED`, and `getOrInitDailyBaseline` resets hardware baseline cleanly when boot steps reset to 0. |
| **Time zone change** | `step_baselines` stores `timezone_offset_min`; if offset changes on travel, baseline recalculates without wiping accumulated daily steps. |
| **Sensor unavailable (emulator / low-end device)** | `ActivityTrackingService` checks `Sensor.TYPE_STEP_COUNTER == null` and automatically falls back to GPS-only distance (`accuracy <= 20m`) or manual logging. |
| **Battery saver kills service** | `START_STICKY` requests restart; `requestBatteryOptimizationExemption()` prompts `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, and `recoverAfterAppResume()` drains any buffered sessions & step deltas on next app open. |

## 3. Real-Device Testing Checklist (Android Hardware Required)

> Note: Android emulators do **not** include a real `TYPE_STEP_COUNTER` hardware sensor. Verify on a physical Android 10–15 phone.

- [ ] **Permissions & Persistent Notification**: Enable background tracking; verify `ACTIVITY_RECOGNITION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, and `POST_NOTIFICATIONS` prompts appear and `"Tracking your activity..."` notification stays pinned.
- [ ] **Battery Exemption**: Verify system prompt for `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` opens cleanly.
- [ ] **Minimum 3-Minute Threshold**: Walk indoors for 60 seconds and stop; verify **no** session is saved.
- [ ] **Walking Auto-Detection**: Walk continuously for 5 minutes outdoors (screen off / app swiped away); stop for 3 minutes; open app and confirm session is logged with accurate steps, distance (`<= 20m` GPS filter), and calories calculated using profile weight.
- [ ] **Offline Queue & Idempotent Sync**: Enable Airplane Mode, complete a 4-minute walk, verify session shows in SQLite timeline, disable Airplane Mode, and confirm `POST /api/activities/sync` uploads once without duplicates.
- [ ] **Reboot Recovery**: Start a walk, reboot phone, unlock device, and verify `BootCompletedReceiver` restores tracking and daily step baseline handles hardware step reset.
- [ ] **Overlap Merge**: Log a manual walk covering the same time window as an auto session; confirm overlap prompt offers merge vs. keep separate.
