import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Preferences } from '@capacitor/preferences';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

export interface LocalActivitySession {
  clientSyncId: string;
  type: 'walking' | 'running' | 'cycling' | 'stationary';
  startTime: string;
  endTime: string;
  durationMinutes: number;
  steps: number;
  distanceKm: number;
  caloriesBurned: number;
  avgPaceMinPerKm: number;
  source: 'auto' | 'manual';
  synced: number; // 0 = pending, 1 = synced
}

@Injectable({ providedIn: 'root' })
export class SqliteActivityQueueService {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: SQLiteDBConnection | null = null;
  private initialized = false;

  constructor(private readonly http: HttpClient) {}

  async init(): Promise<void> {
    if (this.initialized) return;
    if (Capacitor.getPlatform() === 'web') {
      this.initialized = true;
      return;
    }

    this.db = await this.sqlite.createConnection('mizan_activity_db', false, 'no-encryption', 1, false);
    await this.db.open();
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS activity_sessions (
        client_sync_id TEXT PRIMARY KEY NOT NULL,
        type TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        steps INTEGER NOT NULL,
        distance_km REAL NOT NULL,
        calories_burned REAL NOT NULL,
        avg_pace_min_per_km REAL NOT NULL,
        source TEXT NOT NULL DEFAULT 'auto',
        synced INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS step_baselines (
        local_date TEXT PRIMARY KEY NOT NULL,
        timezone_offset_min INTEGER NOT NULL,
        hardware_baseline INTEGER NOT NULL,
        last_hardware_steps INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS active_session_checkpoint (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        client_sync_id TEXT NOT NULL,
        type TEXT NOT NULL,
        start_time_ms INTEGER NOT NULL,
        last_movement_ms INTEGER NOT NULL,
        steps INTEGER NOT NULL,
        distance_meters REAL NOT NULL
      );
    `);
    this.initialized = true;
  }

  async saveSession(session: LocalActivitySession): Promise<void> {
    await this.init();
    if (!this.db) {
      const existing = await this.getWebFallbackSessions();
      const filtered = existing.filter((s) => s.clientSyncId !== session.clientSyncId);
      await Preferences.set({
        key: 'mizan_sessions_fallback',
        value: JSON.stringify([session, ...filtered]),
      });
      return;
    }

    await this.db.run(
      `INSERT OR REPLACE INTO activity_sessions (
        client_sync_id, type, start_time, end_time, duration_minutes, steps,
        distance_km, calories_burned, avg_pace_min_per_km, source, synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        session.clientSyncId,
        session.type,
        session.startTime,
        session.endTime,
        session.durationMinutes,
        session.steps,
        session.distanceKm,
        session.caloriesBurned,
        session.avgPaceMinPerKm,
        session.source,
        session.synced,
      ]
    );
  }

  async getTodaySessions(localDateIso: string): Promise<LocalActivitySession[]> {
    await this.init();
    if (!this.db) {
      const all = await this.getWebFallbackSessions();
      return all.filter((s) => s.startTime.startsWith(localDateIso));
    }

    const res = await this.db.query(
      'SELECT * FROM activity_sessions WHERE substr(start_time, 1, 10) = ? ORDER BY start_time DESC',
      [localDateIso]
    );
    return (res.values || []).map((row) => ({
      clientSyncId: row.client_sync_id,
      type: row.type,
      startTime: row.start_time,
      endTime: row.end_time,
      durationMinutes: row.duration_minutes,
      steps: row.steps,
      distanceKm: row.distance_km,
      caloriesBurned: row.calories_burned,
      avgPaceMinPerKm: row.avg_pace_min_per_km,
      source: row.source,
      synced: row.synced,
    }));
  }

  async deleteSession(clientSyncId: string): Promise<void> {
    await this.init();
    if (!this.db) {
      const all = await this.getWebFallbackSessions();
      await Preferences.set({
        key: 'mizan_sessions_fallback',
        value: JSON.stringify(all.filter((s) => s.clientSyncId !== clientSyncId)),
      });
      return;
    }
    await this.db.run('DELETE FROM activity_sessions WHERE client_sync_id = ?', [clientSyncId]);
  }

  async syncPendingSessions(jwtToken: string): Promise<number> {
    await this.init();
    const pending = await this.getPendingSessions();
    if (pending.length === 0) return 0;

    const headers = new HttpHeaders({ Authorization: `Bearer ${jwtToken}` });
    const payload = {
      sessions: pending.map((s) => ({
        clientSyncId: s.clientSyncId,
        type: s.type,
        startTime: s.startTime,
        endTime: s.endTime,
        durationMinutes: s.durationMinutes,
        steps: s.steps,
        distanceKm: s.distanceKm,
        caloriesBurned: s.caloriesBurned,
        avgPaceMinPerKm: s.avgPaceMinPerKm,
        source: s.source,
      })),
    };

    const res = await firstValueFrom(
      this.http.post<{ syncedIds: string[] }>(`${environment.apiBaseUrl}/activities/sync`, payload, { headers })
    );

    for (const id of res.syncedIds || []) {
      await this.markSynced(id);
    }
    return (res.syncedIds || []).length;
  }

  async getOrInitDailyBaseline(
    localDate: string,
    tzOffsetMin: number,
    currentHardwareSteps: number
  ): Promise<number> {
    await this.init();
    if (!this.db) return currentHardwareSteps;

    const existing = await this.db.query(
      'SELECT hardware_baseline, timezone_offset_min, last_hardware_steps FROM step_baselines WHERE local_date = ?',
      [localDate]
    );

    if (existing.values && existing.values.length > 0) {
      const row = existing.values[0];
      // Handle phone reboot (hardware total steps reset to < previous reading)
      if (currentHardwareSteps < row.last_hardware_steps) {
        await this.db.run(
          'UPDATE step_baselines SET hardware_baseline = 0, last_hardware_steps = ? WHERE local_date = ?',
          [currentHardwareSteps, localDate]
        );
        return 0;
      }
      // Handle time zone shift recalculation
      if (row.timezone_offset_min !== tzOffsetMin) {
        await this.db.run(
          'UPDATE step_baselines SET timezone_offset_min = ?, last_hardware_steps = ? WHERE local_date = ?',
          [tzOffsetMin, currentHardwareSteps, localDate]
        );
      } else {
        await this.db.run('UPDATE step_baselines SET last_hardware_steps = ? WHERE local_date = ?', [
          currentHardwareSteps,
          localDate,
        ]);
      }
      return Number(row.hardware_baseline);
    }

    // Midnight or new local day -> set today's baseline to current hardware reading
    await this.db.run(
      'INSERT INTO step_baselines (local_date, timezone_offset_min, hardware_baseline, last_hardware_steps) VALUES (?, ?, ?, ?)',
      [localDate, tzOffsetMin, currentHardwareSteps, currentHardwareSteps]
    );
    return currentHardwareSteps;
  }

  private async getPendingSessions(): Promise<LocalActivitySession[]> {
    if (!this.db) {
      const all = await this.getWebFallbackSessions();
      return all.filter((s) => s.synced === 0);
    }
    const res = await this.db.query('SELECT * FROM activity_sessions WHERE synced = 0');
    return (res.values || []).map((row) => ({
      clientSyncId: row.client_sync_id,
      type: row.type,
      startTime: row.start_time,
      endTime: row.end_time,
      durationMinutes: row.duration_minutes,
      steps: row.steps,
      distanceKm: row.distance_km,
      caloriesBurned: row.calories_burned,
      avgPaceMinPerKm: row.avg_pace_min_per_km,
      source: row.source,
      synced: row.synced,
    }));
  }

  private async markSynced(clientSyncId: string): Promise<void> {
    if (!this.db) {
      const all = await this.getWebFallbackSessions();
      await Preferences.set({
        key: 'mizan_sessions_fallback',
        value: JSON.stringify(all.map((s) => (s.clientSyncId === clientSyncId ? { ...s, synced: 1 } : s))),
      });
      return;
    }
    await this.db.run('UPDATE activity_sessions SET synced = 1 WHERE client_sync_id = ?', [clientSyncId]);
  }

  private async getWebFallbackSessions(): Promise<LocalActivitySession[]> {
    const { value } = await Preferences.get({ key: 'mizan_sessions_fallback' });
    return value ? (JSON.parse(value) as LocalActivitySession[]) : [];
  }
}
