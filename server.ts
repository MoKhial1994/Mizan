import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase, seedInitialUserWorkspace } from './src/db/database.ts';

initDatabase();

// Read JWT secret from environment or generate an ephemeral process-scoped secret
const JWT_SECRET = process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0
  ? process.env.JWT_SECRET
  : crypto.randomBytes(32).toString('hex');

const execFileAsync = promisify(execFile);
let apkBuildInProgress = false;
const apkBuildHits = new Map<string, number[]>();

function rateLimitApkBuild(req: AuthedRequest, res: Response, next: NextFunction): void {
  const key = String(req.userId || req.ip || 'unknown');
  const now = Date.now();
  const recent = (apkBuildHits.get(key) || []).filter((ts) => now - ts < 300_000);
  if (recent.length >= 2) {
    res.status(429).json({ error: 'Build rate limit reached. Please wait 5 minutes before triggering another build.' });
    return;
  }
  recent.push(now);
  apkBuildHits.set(key, recent);
  next();
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries: { name: string; data: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const data = entry.data;
    const sum = crc32(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(sum, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(sum, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function collectMobileStackZipEntries(dir: string, zipPrefix: string): { name: string; data: Buffer }[] {
  const skippedNames = new Set([
    'node_modules',
    'build',
    '.gradle',
    'dist',
    'www',
    'keystore.properties',
    'local.properties',
    'google-services.json',
  ]);
  const out: { name: string; data: Buffer }[] = [];
  if (!fs.existsSync(dir)) return out;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skippedNames.has(entry.name) || entry.name.endsWith('.jks') || entry.name.endsWith('.keystore')) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    const relName = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...collectMobileStackZipEntries(fullPath, relName));
    } else if (entry.isFile()) {
      out.push({ name: relName, data: fs.readFileSync(fullPath) });
    }
  }
  return out;
}

interface AuthedRequest extends Request {
  userId?: number;
}

function signToken(userId: number): string {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: '7d' });
}

function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { sub: number | string };
    const userId = Number(decoded.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(401).json({ error: 'Invalid session token' });
      return;
    }
    req.userId = userId;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid' });
  }
}

function formatUserRow(row: Record<string, unknown>) {
  let conditions: string[] = [];
  try {
    conditions = JSON.parse(String(row.medical_conditions || '[]'));
  } catch {
    conditions = [];
  }
  return {
    id: Number(row.id),
    email: String(row.email),
    name: String(row.name),
    age: Number(row.age),
    gender: String(row.gender),
    height_cm: Number(row.height_cm),
    start_weight_kg: Number(row.start_weight_kg),
    current_weight_kg: Number(row.current_weight_kg),
    target_weight_kg: Number(row.target_weight_kg),
    activity_level: String(row.activity_level),
    medical_conditions: conditions,
    medications: String(row.medications || ''),
    injury_notes: String(row.injury_notes || ''),
    daily_calories: Number(row.daily_calories),
    daily_protein_g: Number(row.daily_protein_g),
    daily_carbs_g: Number(row.daily_carbs_g),
    daily_fat_g: Number(row.daily_fat_g),
    daily_water_ml: Number(row.daily_water_ml),
    weekly_activity_min: Number(row.weekly_activity_min),
  };
}

function isValidDateString(d: unknown): d is string {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, database: 'sqlite' });
  });

  // --- Auth Routes ---
  app.post('/api/auth/register', (req, res) => {
    const { email, password, name, age, height_cm, current_weight_kg, target_weight_kg } = req.body ?? {};
    if (typeof email !== 'string' || !email.includes('@') || typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Valid email and password (min 6 characters) are required' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const startWeight = Number(current_weight_kg) > 30 ? Number(current_weight_kg) : 130;
    const targetWeight = Number(target_weight_kg) > 30 ? Number(target_weight_kg) : 110;
    const userAge = Number(age) >= 16 && Number(age) <= 100 ? Math.round(Number(age)) : 32;
    const height = Number(height_cm) >= 100 && Number(height_cm) <= 240 ? Number(height_cm) : 177;
    const cleanName = typeof name === 'string' && name.trim().length > 0 ? name.trim().slice(0, 80) : 'Personal Plan';

    const result = db
      .prepare(`
        INSERT INTO users (
          email, password_hash, name, age, height_cm,
          start_weight_kg, current_weight_kg, target_weight_kg
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(cleanEmail, passwordHash, cleanName, userAge, height, startWeight, startWeight, targetWeight);

    const userId = Number(result.lastInsertRowid);
    seedInitialUserWorkspace(userId, startWeight);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const token = signToken(userId);
    res.status(201).json({ token, user: formatUserRow(userRow) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as Record<string, unknown> | undefined;
    if (!row || !String(row.password_hash || '') || !bcrypt.compareSync(password, String(row.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    const token = signToken(Number(row.id));
    res.json({ token, user: formatUserRow(row) });
  });

  app.get('/api/profile', authenticate, (req: AuthedRequest, res) => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json(formatUserRow(row));
  });

  app.put('/api/profile', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown> | undefined;
    if (!current) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 80) : String(current.name);
    const age = Number.isFinite(Number(b.age)) ? Math.min(100, Math.max(16, Math.round(Number(b.age)))) : Number(current.age);
    const height_cm = Number.isFinite(Number(b.height_cm)) ? Math.min(240, Math.max(100, Number(b.height_cm))) : Number(current.height_cm);
    const current_weight_kg = Number.isFinite(Number(b.current_weight_kg)) ? Math.min(350, Math.max(30, Number(b.current_weight_kg))) : Number(current.current_weight_kg);
    const target_weight_kg = Number.isFinite(Number(b.target_weight_kg)) ? Math.min(350, Math.max(30, Number(b.target_weight_kg))) : Number(current.target_weight_kg);
    const activity_level = typeof b.activity_level === 'string' ? b.activity_level : String(current.activity_level);
    const medical_conditions = Array.isArray(b.medical_conditions) ? JSON.stringify(b.medical_conditions.slice(0, 12)) : String(current.medical_conditions);
    const medications = typeof b.medications === 'string' ? b.medications.slice(0, 300) : String(current.medications);
    const injury_notes = typeof b.injury_notes === 'string' ? b.injury_notes.slice(0, 300) : String(current.injury_notes);
    const daily_calories = Number.isFinite(Number(b.daily_calories)) ? Math.min(6000, Math.max(1200, Math.round(Number(b.daily_calories)))) : Number(current.daily_calories);
    const daily_protein_g = Number.isFinite(Number(b.daily_protein_g)) ? Math.min(400, Math.max(40, Math.round(Number(b.daily_protein_g)))) : Number(current.daily_protein_g);
    const daily_carbs_g = Number.isFinite(Number(b.daily_carbs_g)) ? Math.min(700, Math.max(20, Math.round(Number(b.daily_carbs_g)))) : Number(current.daily_carbs_g);
    const daily_fat_g = Number.isFinite(Number(b.daily_fat_g)) ? Math.min(250, Math.max(20, Math.round(Number(b.daily_fat_g)))) : Number(current.daily_fat_g);
    const daily_water_ml = Number.isFinite(Number(b.daily_water_ml)) ? Math.min(8000, Math.max(1000, Math.round(Number(b.daily_water_ml)))) : Number(current.daily_water_ml);
    const weekly_activity_min = Number.isFinite(Number(b.weekly_activity_min)) ? Math.min(1500, Math.max(30, Math.round(Number(b.weekly_activity_min)))) : Number(current.weekly_activity_min);

    db.prepare(`
      UPDATE users SET
        name = ?, age = ?, height_cm = ?, current_weight_kg = ?, target_weight_kg = ?,
        activity_level = ?, medical_conditions = ?, medications = ?, injury_notes = ?,
        daily_calories = ?, daily_protein_g = ?, daily_carbs_g = ?, daily_fat_g = ?,
        daily_water_ml = ?, weekly_activity_min = ?
      WHERE id = ?
    `).run(
      name, age, height_cm, current_weight_kg, target_weight_kg,
      activity_level, medical_conditions, medications, injury_notes,
      daily_calories, daily_protein_g, daily_carbs_g, daily_fat_g,
      daily_water_ml, weekly_activity_min, req.userId!
    );

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId!) as Record<string, unknown>;
    res.json(formatUserRow(updated));
  });

  // --- Food Database ---
  app.get('/api/foods', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    let sql = 'SELECT * FROM foods WHERE 1=1';
    const params: (string | number)[] = [];
    if (q) {
      sql += ' AND (name LIKE ? OR name_ar LIKE ? OR barcode = ?)';
      params.push(`%${q}%`, `%${q}%`, q);
    }
    if (category && category !== 'All') {
      sql += ' AND category = ?';
      params.push(category);
    }
    sql += ' ORDER BY is_egyptian_staple DESC, name ASC';
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  });

  app.post('/api/foods', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (typeof b.name !== 'string' || !b.name.trim()) {
      res.status(400).json({ error: 'Food name is required' });
      return;
    }
    const grams = Math.max(1, Number(b.grams_default) || 100);
    const result = db.prepare(`
      INSERT INTO foods (
        name, name_ar, category, portion_label, grams_default, weight_state,
        calories, protein_g, carbs_g, fat_g, is_egyptian_staple, swap_group, barcode, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      b.name.trim().slice(0, 120),
      typeof b.name_ar === 'string' ? b.name_ar.trim().slice(0, 120) : '',
      typeof b.category === 'string' ? b.category : 'Custom',
      typeof b.portion_label === 'string' && b.portion_label.trim() ? b.portion_label.trim() : `${grams} g`,
      grams,
      b.weight_state === 'raw' || b.weight_state === 'ready' ? b.weight_state : 'cooked',
      Math.max(0, Number(b.calories) || 0),
      Math.max(0, Number(b.protein_g) || 0),
      Math.max(0, Number(b.carbs_g) || 0),
      Math.max(0, Number(b.fat_g) || 0),
      typeof b.swap_group === 'string' ? b.swap_group : 'custom',
      typeof b.barcode === 'string' && b.barcode.trim() ? b.barcode.trim() : null,
      req.userId!
    );
    const created = db.prepare('SELECT * FROM foods WHERE id = ?').get(Number(result.lastInsertRowid));
    res.status(201).json(created);
  });

  // --- Full Workspace Bootstrap (for fast sync & offline cache hydration) ---
  app.get('/api/workspace', authenticate, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const meals = db.prepare('SELECT * FROM meal_logs WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 400').all(userId);
    const activities = db.prepare('SELECT * FROM activity_logs WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 300').all(userId);
    const activitySessions = db.prepare('SELECT * FROM activity_sessions WHERE user_id = ? ORDER BY start_time DESC LIMIT 300').all(userId);
    const waterLogs = db.prepare('SELECT date, amount_ml FROM water_logs WHERE user_id = ? ORDER BY date DESC LIMIT 90').all(userId);
    const weights = db.prepare('SELECT * FROM weight_logs WHERE user_id = ? ORDER BY date ASC, id ASC LIMIT 200').all(userId);
    const grocery = db.prepare('SELECT * FROM grocery_items WHERE user_id = ? ORDER BY category ASC, name ASC').all(userId);
    const reminders = db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY time_hhmm ASC').all(userId).map((r: Record<string, unknown>) => ({
      ...r,
      enabled: Boolean(r.enabled),
    }));

    res.json({
      user: formatUserRow(user),
      meals,
      activities,
      activitySessions,
      waterLogs,
      weights,
      grocery,
      reminders,
    });
  });

  // --- Meals ---
  app.post('/api/meals', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (!isValidDateString(b.date) || typeof b.food_name !== 'string' || !b.food_name.trim()) {
      res.status(400).json({ error: 'Valid date and food_name are required' });
      return;
    }
    const syncId = typeof b.client_sync_id === 'string' && b.client_sync_id ? b.client_sync_id : crypto.randomUUID();
    const mealType = ['breakfast', 'lunch', 'dinner', 'snack'].includes(b.meal_type) ? b.meal_type : 'lunch';
    const weightState = ['cooked', 'raw', 'ready'].includes(b.weight_state) ? b.weight_state : 'cooked';
    const photo = typeof b.photo_data_url === 'string' && b.photo_data_url.startsWith('data:image/')
      ? b.photo_data_url.slice(0, 1500000)
      : null;

    db.prepare(`
      INSERT INTO meal_logs (
        user_id, date, meal_type, food_id, food_name, grams, weight_state,
        calories, protein_g, carbs_g, fat_g, photo_data_url, notes, client_sync_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, client_sync_id) DO UPDATE SET
        grams = excluded.grams,
        calories = excluded.calories,
        protein_g = excluded.protein_g,
        carbs_g = excluded.carbs_g,
        fat_g = excluded.fat_g,
        notes = excluded.notes
    `).run(
      req.userId!,
      b.date,
      mealType,
      b.food_id ? Number(b.food_id) : null,
      b.food_name.trim().slice(0, 160),
      Math.max(1, Number(b.grams) || 100),
      weightState,
      Math.max(0, Number(b.calories) || 0),
      Math.max(0, Number(b.protein_g) || 0),
      Math.max(0, Number(b.carbs_g) || 0),
      Math.max(0, Number(b.fat_g) || 0),
      photo,
      typeof b.notes === 'string' ? b.notes.slice(0, 300) : '',
      syncId
    );

    const row = db
      .prepare('SELECT * FROM meal_logs WHERE user_id = ? AND client_sync_id = ?')
      .get(req.userId!, syncId);
    res.status(201).json(row);
  });

  app.delete('/api/meals/:syncId', authenticate, (req: AuthedRequest, res) => {
    const info = db
      .prepare('DELETE FROM meal_logs WHERE user_id = ? AND (client_sync_id = ? OR id = ?)')
      .run(req.userId!, req.params.syncId, Number(req.params.syncId) || -1);
    res.json({ deleted: info.changes > 0 });
  });

  // --- Activities ---
  app.post('/api/activities', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (!isValidDateString(b.date) || typeof b.title !== 'string' || !b.title.trim()) {
      res.status(400).json({ error: 'Valid date and title are required' });
      return;
    }
    const syncId = typeof b.client_sync_id === 'string' && b.client_sync_id ? b.client_sync_id : crypto.randomUUID();
    const impact = b.impact_level === 'moderate' ? 'moderate' : 'low';

    db.prepare(`
      INSERT INTO activity_logs (
        user_id, date, activity_type, title, duration_min, calories_burned,
        distance_km, steps, impact_level, notes, client_sync_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, client_sync_id) DO UPDATE SET
        duration_min = excluded.duration_min,
        calories_burned = excluded.calories_burned,
        distance_km = excluded.distance_km,
        steps = excluded.steps
    `).run(
      req.userId!,
      b.date,
      typeof b.activity_type === 'string' ? b.activity_type : 'walking',
      b.title.trim().slice(0, 140),
      Math.max(1, Math.round(Number(b.duration_min) || 15)),
      Math.max(0, Math.round(Number(b.calories_burned) || 0)),
      Math.max(0, Number(b.distance_km) || 0),
      Math.max(0, Math.round(Number(b.steps) || 0)),
      impact,
      typeof b.notes === 'string' ? b.notes.slice(0, 300) : '',
      syncId
    );

    const row = db
      .prepare('SELECT * FROM activity_logs WHERE user_id = ? AND client_sync_id = ?')
      .get(req.userId!, syncId);
    res.status(201).json(row);
  });

  app.delete('/api/activities/:syncId', authenticate, (req: AuthedRequest, res) => {
    const info = db
      .prepare('DELETE FROM activity_logs WHERE user_id = ? AND (client_sync_id = ? OR id = ?)')
      .run(req.userId!, req.params.syncId, Number(req.params.syncId) || -1);
    res.json({ deleted: info.changes > 0 });
  });

  // --- Auto-Tracked Activity Sessions (Batch Sync & Today Summary) ---
  app.post('/api/activities/sync', authenticate, (req: AuthedRequest, res) => {
    const rawSessions = Array.isArray(req.body?.sessions) ? req.body.sessions : Array.isArray(req.body) ? req.body : [];
    if (!Array.isArray(rawSessions)) {
      res.status(400).json({ error: 'sessions array is required' });
      return;
    }

    const upsertStmt = db.prepare(`
      INSERT INTO activity_sessions (
        user_id, type, start_time, end_time, duration_minutes, steps,
        distance_km, calories_burned, avg_pace_min_per_km, source, client_sync_id, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, client_sync_id) DO UPDATE SET
        type = excluded.type,
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        duration_minutes = excluded.duration_minutes,
        steps = excluded.steps,
        distance_km = excluded.distance_km,
        calories_burned = excluded.calories_burned,
        avg_pace_min_per_km = excluded.avg_pace_min_per_km,
        synced_at = datetime('now')
    `);

    const syncedIds: string[] = [];
    for (const s of rawSessions.slice(0, 100)) {
      if (!s || typeof s.start_time !== 'string' || typeof s.end_time !== 'string') continue;
      const syncId = typeof s.client_sync_id === 'string' && s.client_sync_id ? s.client_sync_id.slice(0, 80) : crypto.randomUUID();
      const type = ['walking', 'running', 'cycling', 'stationary'].includes(s.type) ? s.type : 'walking';
      const source = s.source === 'manual' ? 'manual' : 'auto';
      const durationMin = Math.max(1, Math.round(Number(s.duration_minutes) || 3));
      const steps = Math.max(0, Math.round(Number(s.steps) || 0));
      const distanceKm = Math.max(0, Number(Number(s.distance_km || 0).toFixed(3)));
      const calories = Math.max(0, Number(Number(s.calories_burned || 0).toFixed(1)));
      const pace = Math.max(0, Number(Number(s.avg_pace_min_per_km || 0).toFixed(2)));

      upsertStmt.run(
        req.userId!,
        type,
        s.start_time.slice(0, 40),
        s.end_time.slice(0, 40),
        durationMin,
        steps,
        distanceKm,
        calories,
        pace,
        source,
        syncId
      );
      syncedIds.push(syncId);
    }

    const sessions = db
      .prepare('SELECT * FROM activity_sessions WHERE user_id = ? ORDER BY start_time DESC LIMIT 100')
      .all(req.userId!);
    res.json({ syncedCount: syncedIds.length, syncedIds, sessions });
  });

  app.get('/api/activities/today', authenticate, (req: AuthedRequest, res) => {
    const date = isValidDateString(req.query.date) ? req.query.date : new Date().toISOString().slice(0, 10);
    const autoSessions = db
      .prepare('SELECT * FROM activity_sessions WHERE user_id = ? AND substr(start_time, 1, 10) = ? ORDER BY start_time DESC')
      .all(req.userId!, date) as Record<string, unknown>[];
    const manualLogs = db
      .prepare('SELECT * FROM activity_logs WHERE user_id = ? AND date = ? ORDER BY id DESC')
      .all(req.userId!, date) as Record<string, unknown>[];

    const totalSteps = autoSessions.reduce((s, r) => s + Number(r.steps || 0), 0) +
      manualLogs.reduce((s, r) => s + Number(r.steps || 0), 0);
    const totalDistanceKm = Number(
      (
        autoSessions.reduce((s, r) => s + Number(r.distance_km || 0), 0) +
        manualLogs.reduce((s, r) => s + Number(r.distance_km || 0), 0)
      ).toFixed(2)
    );
    const totalCalories = Math.round(
      autoSessions.reduce((s, r) => s + Number(r.calories_burned || 0), 0) +
        manualLogs.reduce((s, r) => s + Number(r.calories_burned || 0), 0)
    );
    const totalMinutes =
      autoSessions.reduce((s, r) => s + Number(r.duration_minutes || 0), 0) +
      manualLogs.reduce((s, r) => s + Number(r.duration_min || 0), 0);

    res.json({
      date,
      totalSteps,
      totalDistanceKm,
      totalCalories,
      totalMinutes,
      autoSessions,
      manualLogs,
    });
  });

  app.put('/api/activities/sessions/:syncId', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const type = ['walking', 'running', 'cycling', 'stationary'].includes(b.type) ? b.type : 'walking';
    const info = db
      .prepare(`
        UPDATE activity_sessions
        SET type = ?, duration_minutes = ?, steps = ?, distance_km = ?, calories_burned = ?, synced_at = datetime('now')
        WHERE user_id = ? AND (client_sync_id = ? OR id = ?)
      `)
      .run(
        type,
        Math.max(1, Math.round(Number(b.duration_minutes) || 3)),
        Math.max(0, Math.round(Number(b.steps) || 0)),
        Math.max(0, Number(b.distance_km) || 0),
        Math.max(0, Number(b.calories_burned) || 0),
        req.userId!,
        req.params.syncId,
        Number(req.params.syncId) || -1
      );
    res.json({ updated: info.changes > 0 });
  });

  app.delete('/api/activities/sessions/:syncId', authenticate, (req: AuthedRequest, res) => {
    const info = db
      .prepare('DELETE FROM activity_sessions WHERE user_id = ? AND (client_sync_id = ? OR id = ?)')
      .run(req.userId!, req.params.syncId, Number(req.params.syncId) || -1);
    res.json({ deleted: info.changes > 0 });
  });

  // --- Water ---
  app.put('/api/water', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (!isValidDateString(b.date)) {
      res.status(400).json({ error: 'Valid YYYY-MM-DD date required' });
      return;
    }
    const amount = Math.max(0, Math.min(12000, Math.round(Number(b.amount_ml) || 0)));
    db.prepare(`
      INSERT INTO water_logs (user_id, date, amount_ml, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, date) DO UPDATE SET
        amount_ml = excluded.amount_ml,
        updated_at = datetime('now')
    `).run(req.userId!, b.date, amount);
    res.json({ date: b.date, amount_ml: amount });
  });

  // --- Weight Logs ---
  app.post('/api/weights', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (!isValidDateString(b.date) || !Number.isFinite(Number(b.weight_kg))) {
      res.status(400).json({ error: 'Valid date and weight_kg required' });
      return;
    }
    const weightKg = Math.min(350, Math.max(30, Number(b.weight_kg)));
    const syncId = typeof b.client_sync_id === 'string' && b.client_sync_id ? b.client_sync_id : crypto.randomUUID();

    db.prepare(`
      INSERT INTO weight_logs (user_id, date, weight_kg, notes, client_sync_id)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, client_sync_id) DO UPDATE SET
        weight_kg = excluded.weight_kg,
        notes = excluded.notes
    `).run(req.userId!, b.date, weightKg, typeof b.notes === 'string' ? b.notes.slice(0, 200) : '', syncId);

    // Keep user's current_weight_kg synced with the latest weigh-in
    db.prepare('UPDATE users SET current_weight_kg = ? WHERE id = ?').run(weightKg, req.userId!);
    const row = db
      .prepare('SELECT * FROM weight_logs WHERE user_id = ? AND client_sync_id = ?')
      .get(req.userId!, syncId);
    res.status(201).json(row);
  });

  // --- Grocery Inventory ---
  app.post('/api/grocery', authenticate, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (typeof b.name !== 'string' || !b.name.trim()) {
      res.status(400).json({ error: 'Item name is required' });
      return;
    }
    const syncId = typeof b.client_sync_id === 'string' && b.client_sync_id ? b.client_sync_id : crypto.randomUUID();

    db.prepare(`
      INSERT INTO grocery_items (
        user_id, name, category, quantity, unit, low_stock_threshold, expiry_date, barcode, notes, client_sync_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, client_sync_id) DO UPDATE SET
        name = excluded.name,
        category = excluded.category,
        quantity = excluded.quantity,
        unit = excluded.unit,
        low_stock_threshold = excluded.low_stock_threshold,
        expiry_date = excluded.expiry_date,
        barcode = excluded.barcode,
        notes = excluded.notes,
        updated_at = datetime('now')
    `).run(
      req.userId!,
      b.name.trim().slice(0, 120),
      typeof b.category === 'string' ? b.category : 'Pantry',
      Math.max(0, Number(b.quantity) ?? 1),
      typeof b.unit === 'string' && b.unit.trim() ? b.unit.trim().slice(0, 20) : 'pcs',
      Math.max(0, Number(b.low_stock_threshold) ?? 1),
      isValidDateString(b.expiry_date) ? b.expiry_date : null,
      typeof b.barcode === 'string' && b.barcode.trim() ? b.barcode.trim().slice(0, 40) : null,
      typeof b.notes === 'string' ? b.notes.slice(0, 240) : '',
      syncId
    );

    const row = db
      .prepare('SELECT * FROM grocery_items WHERE user_id = ? AND client_sync_id = ?')
      .get(req.userId!, syncId);
    res.status(201).json(row);
  });

  app.delete('/api/grocery/:syncId', authenticate, (req: AuthedRequest, res) => {
    const info = db
      .prepare('DELETE FROM grocery_items WHERE user_id = ? AND (client_sync_id = ? OR id = ?)')
      .run(req.userId!, req.params.syncId, Number(req.params.syncId) || -1);
    res.json({ deleted: info.changes > 0 });
  });

  // --- Reminders ---
  app.put('/api/reminders', authenticate, (req: AuthedRequest, res) => {
    const list = Array.isArray(req.body?.reminders) ? req.body.reminders : [];
    const stmt = db.prepare(`
      UPDATE reminders SET label = ?, time_hhmm = ?, enabled = ?, interval_hours = ?, updated_at = datetime('now')
      WHERE user_id = ? AND type = ?
    `);
    for (const r of list) {
      if (typeof r.type === 'string' && typeof r.time_hhmm === 'string') {
        stmt.run(
          String(r.label || r.type).slice(0, 120),
          r.time_hhmm.slice(0, 5),
          r.enabled ? 1 : 0,
          Math.max(0, Math.min(24, Number(r.interval_hours) || 0)),
          req.userId!,
          r.type
        );
      }
    }
    const updated = db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY time_hhmm ASC').all(req.userId!).map((r: Record<string, unknown>) => ({
      ...r,
      enabled: Boolean(r.enabled),
    }));
    res.json(updated);
  });

  // --- Android APK Build & Export Kit ---
  app.get('/api/build/export-kit', (_req, res) => {
    const mobileStackDir = path.resolve(process.cwd(), 'mobile-stack');
    const entries = collectMobileStackZipEntries(mobileStackDir, 'mizan-health-mobile-stack');
    entries.push(
      {
        name: 'mizan-health-mobile-stack/build-apk.sh',
        data: Buffer.from(
          '#!/usr/bin/env bash\nset -e\ncd "$(dirname "$0")/frontend"\nnpm install\nnpm run build:prod\nif [ ! -f "../android/gradlew" ]; then npx cap add android || true; fi\nnpx cap sync android\ncd ../android\nchmod +x gradlew\n./gradlew assembleDebug\necho "APK ready at android/app/build/outputs/apk/debug/app-debug.apk"\n',
          'utf8'
        ),
      },
      {
        name: 'mizan-health-mobile-stack/build-apk.bat',
        data: Buffer.from(
          '@echo off\r\ncd /d "%~dp0frontend"\r\ncall npm install\r\ncall npm run build:prod\r\nif not exist "..\\android\\gradlew.bat" call npx cap add android\r\ncall npx cap sync android\r\ncd /d "%~dp0android"\r\ncall gradlew.bat assembleDebug\r\necho APK ready at android\\app\\build\\outputs\\apk\\debug\\app-debug.apk\r\n',
          'utf8'
        ),
      }
    );
    const zip = createZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="mizan-health-android-kit.zip"');
    res.send(zip);
  });

  app.get('/api/build/apk-status', (_req, res) => {
    const prebuiltCandidates = [
      path.resolve(process.cwd(), 'mobile-stack/android/app/build/outputs/apk/debug/app-debug.apk'),
      path.resolve(process.cwd(), 'public/downloads/mizan-health-debug.apk'),
    ];
    const existingApk = prebuiltCandidates.find((p) => {
      if (!fs.existsSync(p)) return false;
      const stat = fs.statSync(p);
      return stat.size > 100_000;
    });
    if (!existingApk) {
      res.json({ available: false, sizeBytes: 0 });
      return;
    }
    const stat = fs.statSync(existingApk);
    res.json({ available: true, sizeBytes: stat.size, fileName: 'mizan-health-debug.apk' });
  });

  app.get('/api/build/download-apk', (_req, res) => {
    const prebuiltCandidates = [
      path.resolve(process.cwd(), 'mobile-stack/android/app/build/outputs/apk/debug/app-debug.apk'),
      path.resolve(process.cwd(), 'public/downloads/mizan-health-debug.apk'),
    ];
    const existingApk = prebuiltCandidates.find((p) => {
      if (!fs.existsSync(p)) return false;
      return fs.statSync(p).size > 100_000;
    });
    if (!existingApk) {
      res.status(404).json({
        error: 'Compiled APK not built yet on this host. Click Rebuild & Download APK or download the APK Kit (.zip).',
      });
      return;
    }
    const stat = fs.statSync(existingApk);
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', 'attachment; filename="mizan-health-debug.apk"');
    fs.createReadStream(existingApk).pipe(res);
  });

  app.post('/api/build/generate-apk', rateLimitApkBuild, async (_req, res) => {

    if (apkBuildInProgress) {
      res.status(409).json({ error: 'An APK build is already running on the server. Please wait.' });
      return;
    }

    const androidRoot = path.resolve(
      process.env.ANDROID_PROJECT_PATH || path.resolve(process.cwd(), 'mobile-stack/android')
    );
    const isWin = process.platform === 'win32';
    const wrapperPath = path.join(androidRoot, isWin ? 'gradlew.bat' : 'gradlew');

    const detectedSdk =
      process.env.ANDROID_HOME ||
      process.env.ANDROID_SDK_ROOT ||
      (fs.existsSync('/opt/android-sdk/platforms') ? '/opt/android-sdk' : '');
    const detectedJavaHome =
      process.env.JAVA_HOME ||
      (fs.existsSync('/usr/lib/jvm/java-17-openjdk-amd64/bin/java') ? '/usr/lib/jvm/java-17-openjdk-amd64' : '');

    let hasJavaAndSdk = Boolean(detectedSdk);
    if (hasJavaAndSdk) {
      try {
        const javaBin = detectedJavaHome ? path.join(detectedJavaHome, 'bin', 'java') : 'java';
        await execFileAsync(javaBin, ['-version'], { timeout: 5000 });
      } catch {
        hasJavaAndSdk = false;
      }
    }

    if (!fs.existsSync(wrapperPath) || !hasJavaAndSdk) {
      res.status(422).json({
        error:
          'Android SDK / JDK 17 is not installed on this cloud host. Download the APK Build Kit (.zip) to compile on your PC.',
        code: 'ANDROID_TOOLCHAIN_MISSING',
        kitDownloadUrl: '/api/build/export-kit',
      });
      return;
    }

    apkBuildInProgress = true;
    try {
      const buildEnv: NodeJS.ProcessEnv = {
        ...process.env,
        ANDROID_HOME: detectedSdk,
        ANDROID_SDK_ROOT: detectedSdk,
        ...(detectedJavaHome ? { JAVA_HOME: detectedJavaHome } : {}),
      };
      await execFileAsync(wrapperPath, ['assembleDebug', '--no-daemon'], {
        cwd: androidRoot,
        env: buildEnv,
        timeout: 300_000,
      });

      const apkPath = path.resolve(androidRoot, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
      if (!apkPath.startsWith(androidRoot + path.sep) || !fs.existsSync(apkPath)) {
        res.status(404).json({ error: 'Build completed but app-debug.apk was not found.' });
        return;
      }

      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', 'attachment; filename="mizan-health-debug.apk"');
      fs.createReadStream(apkPath).pipe(res);
    } catch {
      res.status(500).json({ error: 'APK compilation failed on the server.' });
    } finally {
      apkBuildInProgress = false;
    }
  });

  // --- Vite / Static Serving ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patchedCode = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in AI Studio proxy */'
          )
          .replace('throw new SendBeforeConnectError("send was called before connect");', 'return;')
          .replace('throw new SendBeforeConnectError("invoke was called before connect");', 'return;');
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(patchedCode);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Mizan Health server listening on http://localhost:${port}`);
  });
}

startServer();
