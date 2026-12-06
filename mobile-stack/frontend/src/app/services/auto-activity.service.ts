import { Injectable, NgZone } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { Preferences } from '@capacitor/preferences';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { LocalActivitySession, SqliteActivityQueueService } from './sqlite-activity-queue.service';

export interface NativeActivityPlugin {
  startForegroundTracking(): Promise<{ started: boolean }>;
  stopForegroundTracking(): Promise<{ stopped: boolean }>;
  requestBatteryOptimizationExemption(): Promise<{ requested: boolean }>;
  drainBufferedSessions(): Promise<{ sessions: BufferedNativeSession[] }>;
  addListener(
    eventName: 'activityUpdate',
    listenerFunc: (data: NativeActivityUpdate) => void
  ): Promise<{ remove: () => void }>;
}

export interface NativeActivityUpdate {
  hardwareSteps: number;
  cadenceSpm: number;
  speedKmh: number;
  detectedType: 'walking' | 'running' | 'cycling' | 'stationary';
  activeSessionSteps: number;
  activeSessionDistanceKm: number;
  activeSessionDurationSec: number;
  isSessionActive: boolean;
}

export interface BufferedNativeSession {
  clientSyncId: string;
  type: 'walking' | 'running' | 'cycling';
  startTimeMs: number;
  endTimeMs: number;
  steps: number;
  distanceKm: number;
}

const ActivityTrackingNative = registerPlugin<NativeActivityPlugin>('ActivityTracking');

interface RollingPoint {
  ts: number;
  stepsDelta: number;
  meters: number;
}

@Injectable({ providedIn: 'root' })
export class AutoActivityService {
  readonly trackingEnabled$ = new BehaviorSubject<boolean>(false);
  readonly activeLive$ = new BehaviorSubject<NativeActivityUpdate | null>(null);
  readonly todaySessions$ = new BehaviorSubject<LocalActivitySession[]>([]);
  readonly todaySteps$ = new BehaviorSubject<number>(0);
  readonly sensorMode$ = new BehaviorSubject<'hardware_plus_gps' | 'gps_only' | 'manual_only'>('hardware_plus_gps');

  private rollingWindow: RollingPoint[] = [];
  private lastGps: { lat: number; lon: number } | null = null;
  private gpsWatchId: string | null = null;
  private activeCheckpoint: {
    clientSyncId: string;
    type: 'walking' | 'running' | 'cycling';
    startTimeMs: number;
    lastMoveMs: number;
    steps: number;
    meters: number;
    committed: boolean;
  } | null = null;

  constructor(
    private readonly sqliteQueue: SqliteActivityQueueService,
    private readonly authService: AuthService,
    private readonly ngZone: NgZone
  ) {
    void this.recoverAfterAppResume();
    window.addEventListener('online', () => void this.syncOfflineQueue());
  }

  /**
   * Called on app launch/resume: drains sessions persisted by Android Foreground Service
   * while Angular WebView was suspended/killed or during battery-saver interruptions.
   */
  async recoverAfterAppResume(): Promise<void> {
    await this.sqliteQueue.init();
    if (Capacitor.isNativePlatform()) {
      try {
        const drained = await ActivityTrackingNative.drainBufferedSessions();
        const weightKg = await this.getUserWeightKg();
        for (const s of drained.sessions || []) {
          const durationMin = Math.max(3, Math.round((s.endTimeMs - s.startTimeMs) / 60_000));
          const kcal = this.computeCalories(s.type, s.distanceKm, s.steps, weightKg);
          const pace = s.distanceKm > 0.05 ? Number((durationMin / s.distanceKm).toFixed(2)) : 0;
          await this.sqliteQueue.saveSession({
            clientSyncId: s.clientSyncId,
            type: s.type,
            startTime: new Date(s.startTimeMs).toISOString(),
            endTime: new Date(s.endTimeMs).toISOString(),
            durationMinutes: durationMin,
            steps: s.steps,
            distanceKm: Number(s.distanceKm.toFixed(2)),
            caloriesBurned: kcal,
            avgPaceMinPerKm: pace,
            source: 'auto',
            synced: 0,
          });
        }
      } catch {
        this.sensorMode$.next('gps_only');
      }
    }

    await this.refreshTodaySessions();
    await this.syncOfflineQueue();
  }

  async enableBackgroundTracking(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      await Geolocation.requestPermissions();
      await ActivityTrackingNative.requestBatteryOptimizationExemption();
      await ActivityTrackingNative.startForegroundTracking();
      await ActivityTrackingNative.addListener('activityUpdate', (update) => {
        this.ngZone.run(() => {
          void this.handleNativeSensorTick(update);
        });
      });
    } else {
      // Browser/PWA fallback when native service isn't present
      await this.startForegroundGpsFallback();
    }
    this.trackingEnabled$.next(true);
  }

  async disableBackgroundTracking(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      await ActivityTrackingNative.stopForegroundTracking();
    }
    if (this.gpsWatchId) {
      await Geolocation.clearWatch({ id: this.gpsWatchId });
      this.gpsWatchId = null;
    }
    this.trackingEnabled$.next(false);
  }

  private async handleNativeSensorTick(update: NativeActivityUpdate): Promise<void> {
    const now = new Date();
    const localDate = this.formatLocalDate(now);
    const baseline = await this.sqliteQueue.getOrInitDailyBaseline(
      localDate,
      now.getTimezoneOffset(),
      update.hardwareSteps
    );
    const todaySteps = Math.max(0, update.hardwareSteps - baseline);
    this.todaySteps$.next(todaySteps);
    this.activeLive$.next(update);
  }

  /**
   * GPS-only fallback (used on devices/emulators lacking TYPE_STEP_COUNTER).
   * Strictly filters GPS accuracy > 20m to prevent inflated distance.
   */
  private async startForegroundGpsFallback(): Promise<void> {
    this.sensorMode$.next('gps_only');
    this.gpsWatchId = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
      async (pos) => {
        if (!pos || (pos.coords.accuracy ?? 999) > 20) return; // Reject > 20m accuracy
        const now = Date.now();
        let meters = 0;
        if (this.lastGps) {
          meters = this.haversineMeters(
            this.lastGps.lat,
            this.lastGps.lon,
            pos.coords.latitude,
            pos.coords.longitude
          );
        }
        this.lastGps = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        if (meters < 1.5 || meters > 150) return;

        const estSteps = Math.round(meters / 0.762);
        this.rollingWindow = [
          ...this.rollingWindow.filter((p) => now - p.ts <= 60_000),
          { ts: now, stepsDelta: estSteps, meters },
        ];
        const steps60s = this.rollingWindow.reduce((s, p) => s + p.stepsDelta, 0);
        const meters60s = this.rollingWindow.reduce((s, p) => s + p.meters, 0);
        const speedKmh = (meters60s / 1000) * 60;
        const type = this.classify(steps60s, speedKmh);

        if (type !== 'stationary') {
          if (!this.activeCheckpoint) {
            this.activeCheckpoint = {
              clientSyncId: crypto.randomUUID(),
              type,
              startTimeMs: now,
              lastMoveMs: now,
              steps: estSteps,
              meters,
              committed: false,
            };
          } else {
            this.activeCheckpoint.type = type;
            this.activeCheckpoint.lastMoveMs = now;
            this.activeCheckpoint.steps += estSteps;
            this.activeCheckpoint.meters += meters;
            if (now - this.activeCheckpoint.startTimeMs >= 3 * 60_000) {
              this.activeCheckpoint.committed = true;
            }
          }
        } else if (this.activeCheckpoint && now - this.activeCheckpoint.lastMoveMs >= 2 * 60_000) {
          if (this.activeCheckpoint.committed) {
            await this.commitCheckpointSession();
          }
          this.activeCheckpoint = null;
        }
      }
    );
  }

  private async commitCheckpointSession(): Promise<void> {
    if (!this.activeCheckpoint) return;
    const c = this.activeCheckpoint;
    const weightKg = await this.getUserWeightKg();
    const durationMin = Math.max(3, Math.round((c.lastMoveMs - c.startTimeMs) / 60_000));
    const distanceKm = Number(Math.max(c.meters / 1000, (c.steps * 0.762) / 1000).toFixed(2));
    const calories = this.computeCalories(c.type, distanceKm, c.steps, weightKg);
    const pace = distanceKm > 0.05 ? Number((durationMin / distanceKm).toFixed(2)) : 0;

    await this.sqliteQueue.saveSession({
      clientSyncId: c.clientSyncId,
      type: c.type,
      startTime: new Date(c.startTimeMs).toISOString(),
      endTime: new Date(c.lastMoveMs).toISOString(),
      durationMinutes: durationMin,
      steps: c.steps,
      distanceKm,
      caloriesBurned: calories,
      avgPaceMinPerKm: pace,
      source: 'auto',
      synced: 0,
    });
    await this.refreshTodaySessions();
    await this.syncOfflineQueue();
  }

  async checkManualOverlap(startIso: string, endIso: string): Promise<LocalActivitySession | null> {
    const sessions = await this.sqliteQueue.getTodaySessions(startIso.slice(0, 10));
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    return (
      sessions.find((s) => {
        const sStart = new Date(s.startTime).getTime();
        const sEnd = new Date(s.endTime).getTime();
        return startMs <= sEnd && endMs >= sStart;
      }) || null
    );
  }

  async refreshTodaySessions(): Promise<void> {
    const localDate = this.formatLocalDate(new Date());
    const sessions = await this.sqliteQueue.getTodaySessions(localDate);
    this.todaySessions$.next(sessions);
  }

  async deleteSession(clientSyncId: string): Promise<void> {
    await this.sqliteQueue.deleteSession(clientSyncId);
    await this.refreshTodaySessions();
  }

  async syncOfflineQueue(): Promise<void> {
    if (!navigator.onLine) return;
    const { value: jwt } = await Preferences.get({ key: 'mizan_app_jwt' });
    if (!jwt) return;
    try {
      await this.sqliteQueue.syncPendingSessions(jwt);
      await this.refreshTodaySessions();
    } catch {
      // Retry on next connectivity window
    }
  }

  /**
   * Formula: distance_km * user_weight_kg * 0.5 (walking), * 1.0 (running), * 0.35 (cycling)
   */
  computeCalories(
    type: 'walking' | 'running' | 'cycling' | 'stationary',
    distanceKm: number,
    steps: number,
    weightKg: number
  ): number {
    const km = distanceKm > 0.05 ? distanceKm : (steps * 0.762) / 1000;
    const multiplier = type === 'running' ? 1.0 : type === 'cycling' ? 0.35 : 0.5;
    return Math.round(km * weightKg * multiplier);
  }

  private classify(cadenceSpm: number, speedKmh: number): 'walking' | 'running' | 'cycling' | 'stationary' {
    if (speedKmh >= 15 && speedKmh <= 30 && cadenceSpm < 45) return 'cycling';
    if (cadenceSpm > 120 || (speedKmh >= 7 && speedKmh <= 15)) return 'running';
    if ((cadenceSpm >= 60 && cadenceSpm <= 120) || (speedKmh >= 1.8 && speedKmh < 7)) return 'walking';
    return 'stationary';
  }

  private async getUserWeightKg(): Promise<number> {
    const user = (await firstValueFrom(this.authService.currentUser$)) as { currentWeightKg?: number } | null;
    return user?.currentWeightKg && user.currentWeightKg > 30 ? user.currentWeightKg : 130;
  }

  private formatLocalDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371000;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
}
