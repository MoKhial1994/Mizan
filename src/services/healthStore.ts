import {
  EGYPTIAN_FOOD_SEED,
  WEEKLY_GROCERY_BLUEPRINT,
} from '../data/egyptianPlanData';
import {
  ActivityLog,
  ActivitySession,
  FoodItem,
  GroceryItem,
  MealLog,
  Reminder,
  SyncQueueItem,
  UserProfile,
  WeightLog,
} from '../types';

const CACHE_KEY = 'mizan_offline_workspace_v1';
const QUEUE_KEY = 'mizan_offline_sync_queue_v1';

export interface LocalWorkspace {
  profile: UserProfile;
  foods: FoodItem[];
  meals: MealLog[];
  activities: ActivityLog[];
  activitySessions: ActivitySession[];
  waterLogs: Record<string, number>;
  weights: WeightLog[];
  grocery: GroceryItem[];
  reminders: Reminder[];
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createDefaultWorkspace(): LocalWorkspace {
  const today = todayISO();
  const foods: FoodItem[] = EGYPTIAN_FOOD_SEED.map((f, idx) => ({
    id: idx + 1,
    name: f.name,
    name_ar: f.name_ar,
    category: f.category,
    portion_label: f.portion_label,
    grams_default: f.grams_default,
    weight_state: f.weight_state,
    calories: f.calories,
    protein_g: f.protein_g,
    carbs_g: f.carbs_g,
    fat_g: f.fat_g,
    is_egyptian_staple: 1,
    swap_group: f.swap_group,
    barcode: f.barcode,
  }));

  const grocery: GroceryItem[] = WEEKLY_GROCERY_BLUEPRINT.map((g, idx) => {
    const exp = new Date();
    exp.setDate(exp.getDate() + (g.category === 'Produce' ? 5 : 14));
    return {
      id: idx + 1,
      name: g.name,
      category: g.category,
      quantity: g.quantity,
      unit: g.unit,
      low_stock_threshold: g.low_stock_threshold,
      expiry_date: exp.toISOString().slice(0, 10),
      barcode: `622900100${String(idx + 1).padStart(3, '0')}`,
      notes: g.notes,
      client_sync_id: `local-grocery-${idx + 1}`,
      updated_at: new Date().toISOString(),
    };
  });

  const reminders: Reminder[] = [
    { id: 1, type: 'meal_breakfast', label: 'Breakfast (Areesh / Eggs / Ful)', time_hhmm: '09:00', enabled: true, interval_hours: 0 },
    { id: 2, type: 'meal_lunch', label: 'Lunch (Measured Protein & Rice/Potatoes)', time_hhmm: '14:30', enabled: true, interval_hours: 0 },
    { id: 3, type: 'meal_snack', label: 'Afternoon Snack (Yogurt & Fruit)', time_hhmm: '18:00', enabled: true, interval_hours: 0 },
    { id: 4, type: 'meal_dinner', label: 'Dinner (Light Protein & Salad)', time_hhmm: '20:30', enabled: true, interval_hours: 0 },
    { id: 5, type: 'water', label: 'Hydration Check (500 ml)', time_hhmm: '10:00', enabled: true, interval_hours: 2 },
    { id: 6, type: 'workout', label: 'Low-Impact Walk / Mobility Session', time_hhmm: '19:00', enabled: true, interval_hours: 0 },
    { id: 7, type: 'grocery_restock', label: 'Weekly Egyptian Grocery Restock Review', time_hhmm: '11:00', enabled: true, interval_hours: 0 },
    { id: 8, type: 'daily_summary', label: 'Daily Calorie & Macro Summary Check', time_hhmm: '22:00', enabled: true, interval_hours: 0 },
  ];

  return {
    profile: {
      id: 0,
      email: '',
      name: 'Personal Fat-Loss Plan',
      age: 32,
      gender: 'male',
      height_cm: 177,
      start_weight_kg: 130,
      current_weight_kg: 130,
      target_weight_kg: 110,
      activity_level: 'lightly_active',
      medical_conditions: [],
      medications: '',
      injury_notes: 'Back and shoulder discomfort — low-impact walking & leg/core work prioritized',
      daily_calories: 2200,
      daily_protein_g: 160,
      daily_carbs_g: 230,
      daily_fat_g: 70,
      daily_water_ml: 3000,
      weekly_activity_min: 150,
    },
    foods,
    meals: [],
    activities: [],
    activitySessions: [],
    waterLogs: { [today]: 1000 },
    weights: [
      {
        id: 1,
        date: today,
        weight_kg: 130,
        notes: 'Starting baseline',
        client_sync_id: 'local-weight-baseline',
        created_at: new Date().toISOString(),
      },
    ],
    grocery,
    reminders,
  };
}

export function loadCachedWorkspace(): LocalWorkspace {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return createDefaultWorkspace();
    const parsed = JSON.parse(raw) as Partial<LocalWorkspace>;
    const def = createDefaultWorkspace();
    return {
      profile: parsed.profile ? { ...def.profile, ...parsed.profile } : def.profile,
      foods: Array.isArray(parsed.foods) && parsed.foods.length > 0 ? parsed.foods : def.foods,
      meals: Array.isArray(parsed.meals) ? parsed.meals : [],
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      activitySessions: Array.isArray(parsed.activitySessions) ? parsed.activitySessions : [],
      waterLogs: parsed.waterLogs && typeof parsed.waterLogs === 'object' ? parsed.waterLogs : def.waterLogs,
      weights: Array.isArray(parsed.weights) && parsed.weights.length > 0 ? parsed.weights : def.weights,
      grocery: Array.isArray(parsed.grocery) && parsed.grocery.length > 0 ? parsed.grocery : def.grocery,
      reminders: Array.isArray(parsed.reminders) && parsed.reminders.length > 0 ? parsed.reminders : def.reminders,
    };
  } catch {
    return createDefaultWorkspace();
  }
}

export function saveCachedWorkspace(ws: LocalWorkspace): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(ws));
  } catch {
    // Storage quota exceeded — ignore gracefully
  }
}

export function loadSyncQueue(): SyncQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as SyncQueueItem[]) : [];
  } catch {
    return [];
  }
}

export function saveSyncQueue(queue: SyncQueueItem[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage quota error
  }
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  token: string | null = null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function flushSyncQueue(token: string): Promise<number> {
  const queue = loadSyncQueue();
  if (queue.length === 0) return 0;

  const remaining: SyncQueueItem[] = [];
  let syncedCount = 0;

  for (const item of queue) {
    try {
      if (item.entity === 'meal') {
        await apiRequest('/api/meals', { method: 'POST', body: JSON.stringify(item.payload) }, token);
      } else if (item.entity === 'meal_delete') {
        await apiRequest(`/api/meals/${encodeURIComponent(String(item.payload.client_sync_id))}`, { method: 'DELETE' }, token);
      } else if (item.entity === 'activity') {
        await apiRequest('/api/activities', { method: 'POST', body: JSON.stringify(item.payload) }, token);
      } else if (item.entity === 'activity_delete') {
        await apiRequest(`/api/activities/${encodeURIComponent(String(item.payload.client_sync_id))}`, { method: 'DELETE' }, token);
      } else if (item.entity === 'water') {
        await apiRequest('/api/water', { method: 'PUT', body: JSON.stringify(item.payload) }, token);
      } else if (item.entity === 'weight') {
        await apiRequest('/api/weights', { method: 'POST', body: JSON.stringify(item.payload) }, token);
      } else if (item.entity === 'grocery_upsert') {
        await apiRequest('/api/grocery', { method: 'POST', body: JSON.stringify(item.payload) }, token);
      } else if (item.entity === 'grocery_delete') {
        await apiRequest(`/api/grocery/${encodeURIComponent(String(item.payload.client_sync_id))}`, { method: 'DELETE' }, token);
      } else if (item.entity === 'activity_session_sync') {
        await apiRequest('/api/activities/sync', { method: 'POST', body: JSON.stringify({ sessions: [item.payload] }) }, token);
      } else if (item.entity === 'activity_session_delete') {
        await apiRequest(`/api/activities/sessions/${encodeURIComponent(String(item.payload.client_sync_id))}`, { method: 'DELETE' }, token);
      }
      syncedCount += 1;
    } catch {
      remaining.push(item);
    }
  }

  saveSyncQueue(remaining);
  return syncedCount;
}
