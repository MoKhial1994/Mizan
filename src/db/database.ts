import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { EGYPTIAN_FOOD_SEED, WEEKLY_GROCERY_BLUEPRINT } from '../data/egyptianPlanData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'mizan.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase(): void {
  // Non-destructive, additive schema creation only
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      age INTEGER NOT NULL DEFAULT 32,
      gender TEXT NOT NULL DEFAULT 'male',
      height_cm REAL NOT NULL DEFAULT 177,
      start_weight_kg REAL NOT NULL DEFAULT 130,
      current_weight_kg REAL NOT NULL DEFAULT 130,
      target_weight_kg REAL NOT NULL DEFAULT 110,
      activity_level TEXT NOT NULL DEFAULT 'lightly_active',
      medical_conditions TEXT NOT NULL DEFAULT '[]',
      medications TEXT NOT NULL DEFAULT '',
      injury_notes TEXT NOT NULL DEFAULT 'Back and shoulder discomfort — low-impact only',
      daily_calories INTEGER NOT NULL DEFAULT 2200,
      daily_protein_g INTEGER NOT NULL DEFAULT 160,
      daily_carbs_g INTEGER NOT NULL DEFAULT 230,
      daily_fat_g INTEGER NOT NULL DEFAULT 70,
      daily_water_ml INTEGER NOT NULL DEFAULT 3000,
      weekly_activity_min INTEGER NOT NULL DEFAULT 150,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS foods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      portion_label TEXT NOT NULL,
      grams_default REAL NOT NULL,
      weight_state TEXT NOT NULL DEFAULT 'cooked',
      calories REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbs_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      is_egyptian_staple INTEGER NOT NULL DEFAULT 1,
      swap_group TEXT NOT NULL DEFAULT 'general',
      barcode TEXT UNIQUE,
      created_by_user_id INTEGER,
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS meal_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      meal_type TEXT NOT NULL,
      food_id INTEGER,
      food_name TEXT NOT NULL,
      grams REAL NOT NULL,
      weight_state TEXT NOT NULL DEFAULT 'cooked',
      calories REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbs_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      photo_data_url TEXT,
      notes TEXT NOT NULL DEFAULT '',
      client_sync_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, client_sync_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (food_id) REFERENCES foods(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      title TEXT NOT NULL,
      duration_min INTEGER NOT NULL,
      calories_burned REAL NOT NULL,
      distance_km REAL NOT NULL DEFAULT 0,
      steps INTEGER NOT NULL DEFAULT 0,
      impact_level TEXT NOT NULL DEFAULT 'low',
      notes TEXT NOT NULL DEFAULT '',
      client_sync_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, client_sync_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      steps INTEGER NOT NULL DEFAULT 0,
      distance_km REAL NOT NULL DEFAULT 0,
      calories_burned REAL NOT NULL DEFAULT 0,
      avg_pace_min_per_km REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'auto',
      client_sync_id TEXT NOT NULL,
      synced_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, client_sync_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS water_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      amount_ml INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, date),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS weight_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      client_sync_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, client_sync_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS grocery_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      low_stock_threshold REAL NOT NULL DEFAULT 1,
      expiry_date TEXT,
      barcode TEXT,
      notes TEXT NOT NULL DEFAULT '',
      client_sync_id TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, client_sync_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      label TEXT NOT NULL,
      time_hhmm TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      interval_hours INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, type),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Non-destructive additive migration: add google_id column if missing
  const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  if (!userCols.some((c) => c.name === 'google_id')) {
    db.exec('ALTER TABLE users ADD COLUMN google_id TEXT;');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL;');

  // Idempotent seed for Egyptian Food Database
  const insertFood = db.prepare(`
    INSERT OR IGNORE INTO foods (
      name, name_ar, category, portion_label, grams_default, weight_state,
      calories, protein_g, carbs_g, fat_g, is_egyptian_staple, swap_group, barcode
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  for (const f of EGYPTIAN_FOOD_SEED) {
    insertFood.run(
      f.name,
      f.name_ar,
      f.category,
      f.portion_label,
      f.grams_default,
      f.weight_state,
      f.calories,
      f.protein_g,
      f.carbs_g,
      f.fat_g,
      f.swap_group,
      f.barcode
    );
  }
}

export function seedInitialUserWorkspace(userId: number, currentWeightKg: number): void {
  const today = new Date().toISOString().slice(0, 10);

  // Seed initial weight log only if user has none
  const existingWeight = db
    .prepare('SELECT COUNT(*) as cnt FROM weight_logs WHERE user_id = ?')
    .get(userId) as { cnt: number };

  if (existingWeight.cnt === 0) {
    db.prepare(
      'INSERT OR IGNORE INTO weight_logs (user_id, date, weight_kg, notes, client_sync_id) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, today, currentWeightKg, 'Initial baseline weigh-in', `seed-weight-${userId}`);
  }

  // Seed default grocery pantry blueprint if user has none
  const existingGrocery = db
    .prepare('SELECT COUNT(*) as cnt FROM grocery_items WHERE user_id = ?')
    .get(userId) as { cnt: number };

  if (existingGrocery.cnt === 0) {
    const insertGrocery = db.prepare(`
      INSERT OR IGNORE INTO grocery_items (
        user_id, name, category, quantity, unit, low_stock_threshold, expiry_date, barcode, notes, client_sync_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    WEEKLY_GROCERY_BLUEPRINT.forEach((item, idx) => {
      const exp = new Date();
      exp.setDate(exp.getDate() + (item.category === 'Produce' ? 5 : 14));
      insertGrocery.run(
        userId,
        item.name,
        item.category,
        item.quantity,
        item.unit,
        item.low_stock_threshold,
        exp.toISOString().slice(0, 10),
        `622900100${String(idx + 1).padStart(3, '0')}`,
        item.notes,
        `seed-grocery-${userId}-${idx}`
      );
    });
  }

  // Seed default daily routine reminders if user has none
  const existingReminders = db
    .prepare('SELECT COUNT(*) as cnt FROM reminders WHERE user_id = ?')
    .get(userId) as { cnt: number };

  if (existingReminders.cnt === 0) {
    const defaults = [
      { type: 'meal_breakfast', label: 'Breakfast (Areesh / Eggs / Ful)', time: '09:00', interval: 0 },
      { type: 'meal_lunch', label: 'Lunch (Measured Protein & Rice/Potatoes)', time: '14:30', interval: 0 },
      { type: 'meal_snack', label: 'Afternoon Snack (Yogurt & Fruit)', time: '18:00', interval: 0 },
      { type: 'meal_dinner', label: 'Dinner (Light Protein & Salad)', time: '20:30', interval: 0 },
      { type: 'water', label: 'Hydration Check (500 ml)', time: '10:00', interval: 2 },
      { type: 'workout', label: 'Low-Impact Walk / Mobility Session', time: '19:00', interval: 0 },
      { type: 'grocery_restock', label: 'Weekly Egyptian Grocery Restock Review', time: '11:00', interval: 0 },
      { type: 'daily_summary', label: 'Daily Calorie & Macro Summary Check', time: '22:00', interval: 0 },
    ];
    const insertRem = db.prepare(
      'INSERT OR IGNORE INTO reminders (user_id, type, label, time_hhmm, enabled, interval_hours) VALUES (?, ?, ?, ?, 1, ?)'
    );
    for (const r of defaults) {
      insertRem.run(userId, r.type, r.label, r.time, r.interval);
    }
  }
}
