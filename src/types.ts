export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type WeightState = 'cooked' | 'raw' | 'ready';

export interface UserProfile {
  id: number;
  email: string;
  name: string;
  age: number;
  gender: 'male' | 'female';
  height_cm: number;
  start_weight_kg: number;
  current_weight_kg: number;
  target_weight_kg: number;
  activity_level: string;
  medical_conditions: string[];
  medications: string;
  injury_notes: string;
  daily_calories: number;
  daily_protein_g: number;
  daily_carbs_g: number;
  daily_fat_g: number;
  daily_water_ml: number;
  weekly_activity_min: number;
}

export interface FoodItem {
  id: number;
  name: string;
  name_ar: string;
  category: string;
  portion_label: string;
  grams_default: number;
  weight_state: WeightState;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  is_egyptian_staple: number;
  swap_group: string;
  barcode: string | null;
}

export interface MealLog {
  id: number;
  date: string;
  meal_type: MealType;
  food_id: number | null;
  food_name: string;
  grams: number;
  weight_state: WeightState;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  photo_data_url: string | null;
  notes: string;
  client_sync_id: string;
  created_at: string;
}

export interface ActivityLog {
  id: number;
  date: string;
  activity_type: string;
  title: string;
  duration_min: number;
  calories_burned: number;
  distance_km: number;
  steps: number;
  impact_level: 'low' | 'moderate';
  notes: string;
  client_sync_id: string;
  created_at: string;
}

export type DetectedActivityType = 'walking' | 'running' | 'cycling' | 'stationary';

export interface ActivitySession {
  id: number;
  type: DetectedActivityType;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  steps: number;
  distance_km: number;
  calories_burned: number;
  avg_pace_min_per_km: number;
  source: 'auto' | 'manual';
  client_sync_id: string;
  synced_at: string | null;
}

export interface WeightLog {
  id: number;
  date: string;
  weight_kg: number;
  notes: string;
  client_sync_id: string;
  created_at: string;
}

export interface GroceryItem {
  id: number;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  low_stock_threshold: number;
  expiry_date: string | null;
  barcode: string | null;
  notes: string;
  client_sync_id: string;
  updated_at: string;
}

export interface Reminder {
  id: number;
  type:
    | 'meal_breakfast'
    | 'meal_lunch'
    | 'meal_dinner'
    | 'meal_snack'
    | 'water'
    | 'workout'
    | 'grocery_restock'
    | 'daily_summary';
  label: string;
  time_hhmm: string;
  enabled: boolean;
  interval_hours: number;
}

export interface PlanIngredient {
  foodName: string;
  grams: number;
  weightState: WeightState;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  swapTip?: string;
}

export interface PlanMealSlot {
  meal_type: MealType;
  title: string;
  prepNote: string;
  items: PlanIngredient[];
}

export interface PlanDay {
  dayNumber: number;
  dayName: string;
  focus: string;
  meals: PlanMealSlot[];
}

export interface SyncQueueItem {
  id: string;
  entity:
    | 'meal'
    | 'activity'
    | 'water'
    | 'weight'
    | 'grocery_upsert'
    | 'grocery_delete'
    | 'meal_delete'
    | 'activity_delete'
    | 'activity_session_sync'
    | 'activity_session_delete';
  payload: Record<string, unknown>;
  createdAt: string;
}
