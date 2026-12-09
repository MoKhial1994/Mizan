import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Preferences } from '@capacitor/preferences';

export interface LocalUserProfile {
  id: number;
  name: string;
  age: number;
  height_cm: number;
  weight_kg: number;
  target_weight_kg: number;
}

export interface LocalGoals {
  id: number;
  daily_calorie_target: number;
  daily_protein_target: number;
  daily_carbs_target: number;
  daily_fat_target: number;
  daily_step_target: number;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  users: LocalUserProfile[];
  meals: Record<string, unknown>[];
  activities: Record<string, unknown>[];
  goals: LocalGoals[];
  groceries: Record<string, unknown>[];
}

const WEB_FALLBACK_KEY = 'mizan_offline_sqlite_fallback';

@Injectable({ providedIn: 'root' })
export class DatabaseService {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private db: SQLiteDBConnection | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.performInit();
    await this.initPromise;
  }

  private async performInit(): Promise<void> {
    if (Capacitor.getPlatform() === 'web') {
      await this.ensureWebFallbackSeeded();
      this.initialized = true;
      return;
    }

    const dbName = 'mizan_standalone_db';
    const ret = await this.sqlite.checkConnectionsConsistency();
    const isConn = (await this.sqlite.isConnection(dbName, false)).result;
    this.db = ret.result && isConn
      ? await this.sqlite.retrieveConnection(dbName, false)
      : await this.sqlite.createConnection(dbName, false, 'no-encryption', 1, false);

    await this.db.open();

    // Strictly non-destructive schema creation (IF NOT EXISTS)
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        age INTEGER NOT NULL DEFAULT 32,
        height_cm REAL NOT NULL DEFAULT 177,
        weight_kg REAL NOT NULL DEFAULT 130,
        target_weight_kg REAL NOT NULL DEFAULT 110
      );

      CREATE TABLE IF NOT EXISTS meals (
        id TEXT PRIMARY KEY NOT NULL,
        meal_type TEXT NOT NULL DEFAULT 'lunch',
        food_name TEXT NOT NULL,
        grams REAL NOT NULL DEFAULT 100,
        calories REAL NOT NULL,
        protein REAL NOT NULL,
        carbs REAL NOT NULL,
        fat REAL NOT NULL,
        date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS activities (
        id TEXT PRIMARY KEY NOT NULL,
        type TEXT NOT NULL,
        steps INTEGER NOT NULL DEFAULT 0,
        distance_km REAL NOT NULL DEFAULT 0,
        calories_burned REAL NOT NULL DEFAULT 0,
        duration_minutes INTEGER NOT NULL DEFAULT 0,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'auto',
        date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS goals (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        daily_calorie_target INTEGER NOT NULL DEFAULT 2200,
        daily_protein_target INTEGER NOT NULL DEFAULT 160,
        daily_carbs_target INTEGER NOT NULL DEFAULT 230,
        daily_fat_target INTEGER NOT NULL DEFAULT 70,
        daily_step_target INTEGER NOT NULL DEFAULT 8000
      );

      CREATE TABLE IF NOT EXISTS groceries (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Pantry',
        quantity REAL NOT NULL DEFAULT 1,
        unit TEXT NOT NULL DEFAULT 'pcs',
        low_stock_threshold REAL NOT NULL DEFAULT 1,
        expiry_date TEXT
      );

      CREATE TABLE IF NOT EXISTS step_baselines (
        local_date TEXT PRIMARY KEY NOT NULL,
        timezone_offset_min INTEGER NOT NULL,
        hardware_baseline INTEGER NOT NULL,
        last_hardware_steps INTEGER NOT NULL
      );
    `);

    // Idempotent initial seed: only insert defaults if empty
    const userCountRes = await this.db.query('SELECT COUNT(*) AS cnt FROM users');
    const userCnt = Number(userCountRes.values?.[0]?.cnt ?? 0);
    if (userCnt === 0) {
      await this.db.run(
        'INSERT INTO users (name, age, height_cm, weight_kg, target_weight_kg) VALUES (?, ?, ?, ?, ?)',
        ['Mohamed', 32, 177, 130, 110]
      );
    }

    const goalCountRes = await this.db.query('SELECT COUNT(*) AS cnt FROM goals');
    const goalCnt = Number(goalCountRes.values?.[0]?.cnt ?? 0);
    if (goalCnt === 0) {
      await this.db.run(
        'INSERT OR IGNORE INTO goals (id, daily_calorie_target, daily_protein_target, daily_carbs_target, daily_fat_target, daily_step_target) VALUES (1, ?, ?, ?, ?, ?)',
        [2200, 160, 230, 70, 8000]
      );
    }

    this.initialized = true;
  }

  getConnection(): SQLiteDBConnection | null {
    return this.db;
  }

  async getUserProfile(): Promise<LocalUserProfile> {
    await this.init();
    if (!this.db) {
      const store = await this.readWebStore();
      return store.users[0];
    }
    const res = await this.db.query('SELECT * FROM users ORDER BY id ASC LIMIT 1');
    return (res.values?.[0] as LocalUserProfile) || {
      id: 1,
      name: 'Mohamed',
      age: 32,
      height_cm: 177,
      weight_kg: 130,
      target_weight_kg: 110,
    };
  }

  async updateUserWeight(weightKg: number): Promise<void> {
    await this.init();
    if (!this.db) {
      const store = await this.readWebStore();
      store.users[0] = { ...store.users[0], weight_kg: weightKg };
      await this.writeWebStore(store);
      return;
    }
    await this.db.run('UPDATE users SET weight_kg = ? WHERE id = (SELECT MIN(id) FROM users)', [weightKg]);
  }

  async getGoals(): Promise<LocalGoals> {
    await this.init();
    if (!this.db) {
      const store = await this.readWebStore();
      return store.goals[0];
    }
    const res = await this.db.query('SELECT * FROM goals WHERE id = 1');
    return (res.values?.[0] as LocalGoals) || {
      id: 1,
      daily_calorie_target: 2200,
      daily_protein_target: 160,
      daily_carbs_target: 230,
      daily_fat_target: 70,
      daily_step_target: 8000,
    };
  }

  async exportAllTablesAsJson(): Promise<BackupPayload> {
    await this.init();
    if (!this.db) {
      return this.readWebStore();
    }
    const [usersRes, mealsRes, activitiesRes, goalsRes, groceriesRes] = await Promise.all([
      this.db.query('SELECT * FROM users'),
      this.db.query('SELECT * FROM meals ORDER BY date DESC'),
      this.db.query('SELECT * FROM activities ORDER BY start_time DESC'),
      this.db.query('SELECT * FROM goals'),
      this.db.query('SELECT * FROM groceries ORDER BY name ASC'),
    ]);

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      users: (usersRes.values || []) as LocalUserProfile[],
      meals: (mealsRes.values || []) as Record<string, unknown>[],
      activities: (activitiesRes.values || []) as Record<string, unknown>[],
      goals: (goalsRes.values || []) as LocalGoals[],
      groceries: (groceriesRes.values || []) as Record<string, unknown>[],
    };
  }

  async importAllTablesFromJson(payload: BackupPayload): Promise<{ importedRows: number }> {
    await this.init();
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.meals) || !Array.isArray(payload.activities)) {
      throw new Error('Invalid Mizan Health backup JSON format.');
    }

    if (!this.db) {
      await this.writeWebStore({
        version: 1,
        exportedAt: payload.exportedAt || new Date().toISOString(),
        users: payload.users?.length ? payload.users : (await this.readWebStore()).users,
        meals: payload.meals,
        activities: payload.activities,
        goals: payload.goals?.length ? payload.goals : (await this.readWebStore()).goals,
        groceries: payload.groceries || [],
      });
      return {
        importedRows: payload.meals.length + payload.activities.length + (payload.groceries?.length || 0),
      };
    }

    let importedRows = 0;
    await this.db.execute('BEGIN TRANSACTION;');
    try {
      for (const u of payload.users || []) {
        await this.db.run(
          'INSERT OR REPLACE INTO users (id, name, age, height_cm, weight_kg, target_weight_kg) VALUES (?, ?, ?, ?, ?, ?)',
          [Number(u.id) || 1, String(u.name || 'Mohamed'), Number(u.age) || 32, Number(u.height_cm) || 177, Number(u.weight_kg) || 130, Number(u.target_weight_kg) || 110]
        );
      }
      for (const g of payload.goals || []) {
        await this.db.run(
          'INSERT OR REPLACE INTO goals (id, daily_calorie_target, daily_protein_target, daily_carbs_target, daily_fat_target, daily_step_target) VALUES (1, ?, ?, ?, ?, ?)',
          [
            Number(g.daily_calorie_target) || 2200,
            Number(g.daily_protein_target) || 160,
            Number(g.daily_carbs_target) || 230,
            Number(g.daily_fat_target) || 70,
            Number(g.daily_step_target) || 8000,
          ]
        );
      }
      for (const m of payload.meals || []) {
        await this.db.run(
          'INSERT OR REPLACE INTO meals (id, meal_type, food_name, grams, calories, protein, carbs, fat, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            String(m['id'] || crypto.randomUUID()),
            String(m['meal_type'] || 'lunch'),
            String(m['food_name'] || 'Meal'),
            Number(m['grams']) || 100,
            Number(m['calories']) || 0,
            Number(m['protein']) || 0,
            Number(m['carbs']) || 0,
            Number(m['fat']) || 0,
            String(m['date'] || new Date().toISOString().slice(0, 10)),
          ]
        );
        importedRows++;
      }
      for (const a of payload.activities || []) {
        await this.db.run(
          'INSERT OR REPLACE INTO activities (id, type, steps, distance_km, calories_burned, duration_minutes, start_time, end_time, source, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            String(a['id'] || crypto.randomUUID()),
            String(a['type'] || 'walking'),
            Math.round(Number(a['steps']) || 0),
            Number(a['distance_km']) || 0,
            Number(a['calories_burned']) || 0,
            Math.round(Number(a['duration_minutes']) || 0),
            String(a['start_time'] || new Date().toISOString()),
            String(a['end_time'] || new Date().toISOString()),
            String(a['source'] || 'auto'),
            String(a['date'] || new Date().toISOString().slice(0, 10)),
          ]
        );
        importedRows++;
      }
      for (const gr of payload.groceries || []) {
        await this.db.run(
          'INSERT OR REPLACE INTO groceries (id, name, category, quantity, unit, low_stock_threshold, expiry_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [
            String(gr['id'] || crypto.randomUUID()),
            String(gr['name'] || 'Item'),
            String(gr['category'] || 'Pantry'),
            Number(gr['quantity']) || 0,
            String(gr['unit'] || 'pcs'),
            Number(gr['low_stock_threshold']) || 1,
            gr['expiry_date'] ? String(gr['expiry_date']) : null,
          ]
        );
        importedRows++;
      }
      await this.db.execute('COMMIT;');
      return { importedRows };
    } catch (err) {
      await this.db.execute('ROLLBACK;');
      throw err;
    }
  }

  // Web preview fallback helpers (when Capacitor runs in desktop browser)
  async readWebStore(): Promise<BackupPayload> {
    await this.ensureWebFallbackSeeded();
    const { value } = await Preferences.get({ key: WEB_FALLBACK_KEY });
    return JSON.parse(value!) as BackupPayload;
  }

  async writeWebStore(store: BackupPayload): Promise<void> {
    await Preferences.set({ key: WEB_FALLBACK_KEY, value: JSON.stringify(store) });
  }

  private async ensureWebFallbackSeeded(): Promise<void> {
    const { value } = await Preferences.get({ key: WEB_FALLBACK_KEY });
    if (value) return;
    const initial: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      users: [{ id: 1, name: 'Mohamed', age: 32, height_cm: 177, weight_kg: 130, target_weight_kg: 110 }],
      meals: [],
      activities: [],
      goals: [
        {
          id: 1,
          daily_calorie_target: 2200,
          daily_protein_target: 160,
          daily_carbs_target: 230,
          daily_fat_target: 70,
          daily_step_target: 8000,
        },
      ],
      groceries: [],
    };
    await Preferences.set({ key: WEB_FALLBACK_KEY, value: JSON.stringify(initial) });
  }
}
