import { Injectable } from '@angular/core';
import { DatabaseService } from './database.service';

export interface LocalActivitySession {
  id: string;
  type: 'walking' | 'running' | 'cycling' | 'stationary';
  steps: number;
  distance_km: number;
  calories_burned: number;
  duration_minutes: number;
  start_time: string;
  end_time: string;
  source: 'auto' | 'manual';
  date: string; // YYYY-MM-DD
}

@Injectable({ providedIn: 'root' })
export class ActivityService {
  constructor(private readonly dbService: DatabaseService) {}

  async saveSession(session: LocalActivitySession): Promise<void> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      const filtered = store.activities.filter((a) => a['id'] !== session.id);
      store.activities = [session as unknown as Record<string, unknown>, ...filtered];
      await this.dbService.writeWebStore(store);
      return;
    }

    await db.run(
      `INSERT OR REPLACE INTO activities (
        id, type, steps, distance_km, calories_burned,
        duration_minutes, start_time, end_time, source, date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        session.id,
        session.type,
        session.steps,
        session.distance_km,
        session.calories_burned,
        session.duration_minutes,
        session.start_time,
        session.end_time,
        session.source,
        session.date,
      ]
    );
  }

  async getSessionsByDate(localDateIso: string): Promise<LocalActivitySession[]> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      return (store.activities as unknown as LocalActivitySession[]).filter(
        (a) => a.date === localDateIso
      );
    }

    const res = await db.query(
      'SELECT * FROM activities WHERE date = ? ORDER BY start_time DESC',
      [localDateIso]
    );
    return (res.values || []) as LocalActivitySession[];
  }

  async deleteSession(id: string): Promise<void> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      store.activities = store.activities.filter((a) => a['id'] !== id);
      await this.dbService.writeWebStore(store);
      return;
    }

    await db.run('DELETE FROM activities WHERE id = ?', [id]);
  }

  async getOrInitDailyBaseline(
    localDate: string,
    tzOffsetMin: number,
    currentHardwareSteps: number
  ): Promise<number> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) return currentHardwareSteps;

    const existing = await db.query(
      'SELECT hardware_baseline, timezone_offset_min, last_hardware_steps FROM step_baselines WHERE local_date = ?',
      [localDate]
    );

    if (existing.values && existing.values.length > 0) {
      const row = existing.values[0];
      if (currentHardwareSteps < Number(row.last_hardware_steps)) {
        await db.run(
          'UPDATE step_baselines SET hardware_baseline = 0, last_hardware_steps = ? WHERE local_date = ?',
          [currentHardwareSteps, localDate]
        );
        return 0;
      }
      await db.run(
        'UPDATE step_baselines SET timezone_offset_min = ?, last_hardware_steps = ? WHERE local_date = ?',
        [tzOffsetMin, currentHardwareSteps, localDate]
      );
      return Number(row.hardware_baseline);
    }

    await db.run(
      'INSERT INTO step_baselines (local_date, timezone_offset_min, hardware_baseline, last_hardware_steps) VALUES (?, ?, ?, ?)',
      [localDate, tzOffsetMin, currentHardwareSteps, currentHardwareSteps]
    );
    return currentHardwareSteps;
  }
}
