import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Flame,
  Plus,
  Search,
  Trash2,
  Utensils,
} from 'lucide-react';
import {
  ActivityLog,
  FoodItem,
  GroceryItem,
  MealLog,
  MealType,
  UserProfile,
  WeightState,
} from '../types';

interface TodayViewProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  profile: UserProfile;
  foods: FoodItem[];
  meals: MealLog[];
  activities: ActivityLog[];
  waterMl: number;
  grocery: GroceryItem[];
  onAddMeal: (meal: Omit<MealLog, 'id' | 'created_at'>) => void;
  onDeleteMeal: (syncId: string) => void;
  onUpdateWater: (date: string, amountMl: number) => void;
  onNavigatePlan: () => void;
  onNavigatePantry: () => void;
}

const MEAL_SECTIONS: { key: MealType; label: string; window: string }[] = [
  { key: 'breakfast', label: 'Breakfast', window: '08:00 – 10:30' },
  { key: 'lunch', label: 'Lunch', window: '13:30 – 16:00' },
  { key: 'snack', label: 'Snack', window: '17:00 – 19:00' },
  { key: 'dinner', label: 'Dinner', window: '20:00 – 22:00' },
];

function getWeekDates(anchorDate: string): { date: string; dayShort: string; dayNum: string }[] {
  const base = new Date(`${anchorDate}T12:00:00`);
  const result: { date: string; dayShort: string; dayNum: string }[] = [];
  for (let i = -3; i <= 3; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const iso = d.toISOString().slice(0, 10);
    result.push({
      date: iso,
      dayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
      dayNum: String(d.getDate()),
    });
  }
  return result;
}

export const TodayView: React.FC<TodayViewProps> = ({
  selectedDate,
  onSelectDate,
  profile,
  foods,
  meals,
  activities,
  waterMl,
  grocery,
  onAddMeal,
  onDeleteMeal,
  onUpdateWater,
  onNavigatePlan,
  onNavigatePantry,
}) => {
  const [showLogger, setShowLogger] = useState(false);
  const [mealType, setMealType] = useState<MealType>('lunch');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null);
  const [customName, setCustomName] = useState('');
  const [grams, setGrams] = useState<number>(150);
  const [weightState, setWeightState] = useState<WeightState>('cooked');
  const [customCal, setCustomCal] = useState<number>(200);
  const [customPro, setCustomPro] = useState<number>(20);
  const [customCarb, setCustomCarb] = useState<number>(20);
  const [customFat, setCustomFat] = useState<number>(5);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [notes, setNotes] = useState('');

  const dayMeals = useMemo(() => meals.filter((m) => m.date === selectedDate), [meals, selectedDate]);
  const dayActivities = useMemo(() => activities.filter((a) => a.date === selectedDate), [activities, selectedDate]);

  const totals = useMemo(() => {
    return dayMeals.reduce(
      (acc, m) => ({
        calories: acc.calories + m.calories,
        protein: acc.protein + m.protein_g,
        carbs: acc.carbs + m.carbs_g,
        fat: acc.fat + m.fat_g,
      }),
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );
  }, [dayMeals]);

  const burnedKcal = useMemo(
    () => dayActivities.reduce((sum, a) => sum + a.calories_burned, 0),
    [dayActivities]
  );

  const remainingKcal = Math.round(profile.daily_calories - totals.calories);
  const pctCal = Math.min(100, Math.round((totals.calories / Math.max(1, profile.daily_calories)) * 100));

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (pctCal / 100) * ringCircumference;

  const filteredFoods = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return foods.slice(0, 14);
    return foods.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.name_ar.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        (f.barcode && f.barcode.includes(q))
    );
  }, [foods, searchQuery]);

  const lowStockItems = useMemo(
    () => grocery.filter((g) => g.quantity <= g.low_stock_threshold),
    [grocery]
  );

  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const shiftDay = (delta: number) => {
    const d = new Date(`${selectedDate}T12:00:00`);
    d.setDate(d.getDate() + delta);
    onSelectDate(d.toISOString().slice(0, 10));
  };

  const handleSelectFood = (food: FoodItem) => {
    setSelectedFood(food);
    setCustomName(food.name);
    setGrams(food.grams_default);
    setWeightState(food.weight_state);
  };

  const computedPreview = useMemo(() => {
    if (!selectedFood) {
      return {
        calories: Math.round(customCal),
        protein: Number(customPro.toFixed(1)),
        carbs: Number(customCarb.toFixed(1)),
        fat: Number(customFat.toFixed(1)),
      };
    }
    const factor = Math.max(1, grams) / Math.max(1, selectedFood.grams_default);
    return {
      calories: Math.round(selectedFood.calories * factor),
      protein: Number((selectedFood.protein_g * factor).toFixed(1)),
      carbs: Number((selectedFood.carbs_g * factor).toFixed(1)),
      fat: Number((selectedFood.fat_g * factor).toFixed(1)),
    };
  }, [selectedFood, grams, customCal, customPro, customCarb, customFat]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveMeal = (e: React.FormEvent) => {
    e.preventDefault();
    const foodName = selectedFood ? selectedFood.name : customName.trim();
    if (!foodName) return;
    onAddMeal({
      date: selectedDate,
      meal_type: mealType,
      food_id: selectedFood ? selectedFood.id : null,
      food_name: foodName,
      grams: Math.max(1, Number(grams) || 100),
      weight_state: weightState,
      calories: computedPreview.calories,
      protein_g: computedPreview.protein,
      carbs_g: computedPreview.carbs,
      fat_g: computedPreview.fat,
      photo_data_url: photoDataUrl,
      notes: notes.trim(),
      client_sync_id: crypto.randomUUID(),
    });
    setShowLogger(false);
    setSelectedFood(null);
    setCustomName('');
    setNotes('');
    setPhotoDataUrl(null);
  };

  return (
    <div className="space-y-6">
      {/* Horizontal Date Scroller & Calendar Selector */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          <button
            type="button"
            onClick={() => shiftDay(-1)}
            aria-label="Previous day"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          {weekDates.map((d) => {
            const active = d.date === selectedDate;
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => onSelectDate(d.date)}
                className={`min-h-[44px] px-3 py-1.5 rounded-xl flex flex-col items-center justify-center transition-colors shrink-0 ${
                  active
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className="text-[11px] font-medium">{d.dayShort}</span>
                <span className="text-sm font-mono tabular-nums font-semibold">{d.dayNum}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => shiftDay(1)}
            aria-label="Next day"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => e.target.value && onSelectDate(e.target.value)}
            aria-label="Select calendar date"
            className="min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl text-slate-800"
          />
          <button
            type="button"
            onClick={() => {
              setMealType('lunch');
              setShowLogger(true);
            }}
            className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Log Food
          </button>
        </div>
      </div>

      {/* Main Responsive Grid: Focal Calorie/Macro Summary + Daily Meals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Center 8 Columns: Daily Calorie Ring, Macros, and Meal Timeline */}
        <div className="lg:col-span-8 space-y-6">
          {/* Focal Anchor: Daily Nutrition Summary */}
          <section className="bg-white border border-slate-200 rounded-2xl p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="flex items-center gap-6">
                <div className="relative w-28 h-28 shrink-0">
                  <svg className="w-28 h-28 -rotate-90" viewBox="0 0 112 112">
                    <circle
                      cx="56"
                      cy="56"
                      r={ringRadius}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="10"
                    />
                    <circle
                      cx="56"
                      cy="56"
                      r={ringRadius}
                      fill="none"
                      stroke={remainingKcal < 0 ? '#D97706' : '#0F766E'}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
                      {Math.abs(remainingKcal)}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {remainingKcal >= 0 ? 'kcal left' : 'kcal over'}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-slate-900">Daily Nutrition Target</h2>
                  <p className="text-sm text-slate-600 font-mono tabular-nums">
                    {Math.round(totals.calories)} eaten · {profile.daily_calories} goal · {burnedKcal} burned
                  </p>
                  <p className="text-xs text-slate-500">
                    All food weights note cooked vs raw state for accurate tracking.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onNavigatePlan}
                className="min-h-[44px] px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-xl whitespace-nowrap shrink-0 transition-colors"
              >
                Open 7-Day Egyptian Plan
              </button>
            </div>

            {/* 3 Macro Progress Bars */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-6 border-t border-slate-100">
              {[
                {
                  label: 'Protein',
                  current: totals.protein,
                  target: profile.daily_protein_g,
                  barColor: 'bg-teal-700',
                  note: 'Muscle preservation',
                },
                {
                  label: 'Carbs',
                  current: totals.carbs,
                  target: profile.daily_carbs_g,
                  barColor: 'bg-amber-600',
                  note: 'Rice, potatoes & baladi',
                },
                {
                  label: 'Fat',
                  current: totals.fat,
                  target: profile.daily_fat_g,
                  barColor: 'bg-slate-700',
                  note: 'Measured oils & nuts',
                },
              ].map((macro) => {
                const pct = Math.min(100, Math.round((macro.current / Math.max(1, macro.target)) * 100));
                const rem = Math.max(0, Math.round(macro.target - macro.current));
                return (
                  <div key={macro.label} className="space-y-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-medium text-slate-800">{macro.label}</span>
                      <span className="text-xs font-mono tabular-nums text-slate-600">
                        {Math.round(macro.current)} / {macro.target} g
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${macro.barColor} rounded-full transition-transform duration-200`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{macro.note}</span>
                      <span className="font-mono tabular-nums">{rem}g left</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Daily Meal Sections */}
          <section className="space-y-4">
            {MEAL_SECTIONS.map((section) => {
              const items = dayMeals.filter((m) => m.meal_type === section.key);
              const sectionKcal = items.reduce((s, i) => s + i.calories, 0);
              const sectionProtein = items.reduce((s, i) => s + i.protein_g, 0);

              return (
                <div
                  key={section.key}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
                >
                  <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{section.label}</h3>
                      <p className="text-xs text-slate-500">
                        {section.window} · <span className="font-mono tabular-nums">{Math.round(sectionKcal)} kcal</span> ·{' '}
                        <span className="font-mono tabular-nums">{Math.round(sectionProtein)} g protein</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMealType(section.key);
                        setShowLogger(true);
                      }}
                      className="min-h-[44px] px-3 py-2 text-sm font-medium text-teal-700 hover:bg-teal-50 rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      Add
                    </button>
                  </div>

                  {items.length === 0 ? (
                    <div className="px-5 py-4 text-sm text-slate-500 flex items-center justify-between">
                      <span>No items logged for {section.label.toLowerCase()} yet.</span>
                      <button
                        type="button"
                        onClick={onNavigatePlan}
                        className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap shrink-0"
                      >
                        Pick from 7-day plan
                      </button>
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {items.map((item) => (
                        <li key={item.client_sync_id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0">
                            {item.photo_data_url ? (
                              <img
                                src={item.photo_data_url}
                                alt={item.food_name}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                                <Utensils className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 truncate">{item.food_name}</p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {item.grams}g ({item.weight_state}) · P {item.protein_g}g · C {item.carbs_g}g · F {item.fat_g}g
                              </p>
                              {item.notes && <p className="text-xs text-slate-500 mt-0.5 truncate">{item.notes}</p>}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                              {Math.round(item.calories)} kcal
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteMeal(item.client_sync_id)}
                              aria-label={`Remove ${item.food_name}`}
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </section>
        </div>

        {/* Right 4 Columns: Hydration, Low-Stock Pantry Alert & Guidance */}
        <aside className="lg:col-span-4 space-y-6">
          {/* Hydration Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-teal-700 flex items-center justify-center">
                  <Droplets className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Hydration</h3>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {waterMl} / {profile.daily_water_ml} ml
                  </p>
                </div>
              </div>
              <span className="text-sm font-mono tabular-nums font-semibold text-teal-700">
                {Math.min(100, Math.round((waterMl / Math.max(1, profile.daily_water_ml)) * 100))}%
              </span>
            </div>

            <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-700 rounded-full transition-transform duration-200"
                style={{
                  width: `${Math.min(100, Math.round((waterMl / Math.max(1, profile.daily_water_ml)) * 100))}%`,
                }}
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[250, 500, -250].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => onUpdateWater(selectedDate, Math.max(0, waterMl + delta))}
                  className="min-h-[44px] px-3 py-2 text-xs font-mono tabular-nums font-medium border border-slate-200 rounded-xl hover:bg-slate-50 text-slate-800 transition-colors"
                >
                  {delta > 0 ? `+${delta} ml` : `${delta} ml`}
                </button>
              ))}
            </div>
          </div>

          {/* Activity Burn Summary */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-amber-600 flex items-center justify-center">
                <Flame className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Today&apos;s Movement</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {dayActivities.reduce((s, a) => s + a.duration_min, 0)} min · {dayActivities.reduce((s, a) => s + a.steps, 0)} steps
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Conservative goal: aim for 20–30 min flat walking or post-meal 10-min walks. Avoid overhead shoulder pressing or heavy lower-back loading.
            </p>
          </div>

          {/* Low-Stock Grocery Alert */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className={`w-4 h-4 ${lowStockItems.length > 0 ? 'text-amber-600' : 'text-teal-700'}`} />
                <h3 className="text-base font-semibold text-slate-900">Grocery Stock Watch</h3>
              </div>
              <button
                type="button"
                onClick={onNavigatePantry}
                className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap shrink-0"
              >
                Manage Pantry
              </button>
            </div>
            {lowStockItems.length === 0 ? (
              <p className="text-xs text-slate-600">All staple ingredients are stocked above threshold.</p>
            ) : (
              <ul className="space-y-2 text-xs text-slate-700">
                {lowStockItems.slice(0, 5).map((g) => (
                  <li key={g.client_sync_id} className="flex items-center justify-between py-1 border-b border-slate-100 last:border-b-0">
                    <span className="truncate pr-2">{g.name}</span>
                    <span className="font-mono tabular-nums text-amber-700 shrink-0">
                      {g.quantity} {g.unit} left
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* Meal Logging Modal / Bottom Sheet */}
      {showLogger && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">Log Food Entry</h3>
              <button
                type="button"
                onClick={() => setShowLogger(false)}
                className="min-h-[44px] px-3 text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>

            <form onSubmit={handleSaveMeal} className="p-6 overflow-y-auto space-y-5">
              {/* Meal Type Tabs */}
              <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-xl">
                {MEAL_SECTIONS.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setMealType(s.key)}
                    className={`min-h-[44px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      mealType === s.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {/* Search Egyptian Food Database */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  Search Egyptian Food Database (English, Arabic, or Barcode)
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="e.g., Chicken, Areesh, Baladi, Tuna, فول, رز..."
                    className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {filteredFoods.map((food) => {
                    const isSelected = selectedFood?.id === food.id;
                    return (
                      <button
                        key={food.id}
                        type="button"
                        onClick={() => handleSelectFood(food)}
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors ${
                          isSelected ? 'bg-teal-50' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">{food.name}</p>
                          <p className="text-xs text-slate-500 truncate">
                            {food.name_ar} · {food.portion_label}
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-700 shrink-0">
                          {food.calories} kcal / {food.grams_default}g
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFood(null);
                      setCustomName(searchQuery);
                    }}
                    className="w-full text-left px-4 py-2.5 text-xs font-medium text-teal-700 hover:bg-slate-50"
                  >
                    + Enter custom food manually
                  </button>
                </div>
              </div>

              {/* Portion in Grams & Cooked/Raw State */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Food Name</label>
                  <input
                    type="text"
                    required
                    value={selectedFood ? selectedFood.name : customName}
                    onChange={(e) => {
                      if (selectedFood) setSelectedFood(null);
                      setCustomName(e.target.value);
                    }}
                    placeholder="Food name"
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Portion (grams)</label>
                  <input
                    type="number"
                    min={1}
                    max={3000}
                    value={grams}
                    onChange={(e) => setGrams(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['cooked', 'raw', 'ready'] as WeightState[]).map((state) => (
                  <button
                    key={state}
                    type="button"
                    onClick={() => setWeightState(state)}
                    className={`min-h-[44px] text-xs font-medium rounded-xl border transition-colors capitalize ${
                      weightState === state
                        ? 'border-teal-700 bg-teal-50 text-teal-800'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {state} weight
                  </button>
                ))}
              </div>

              {/* Custom Macro Inputs if manual entry */}
              {!selectedFood && (
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Calories</label>
                    <input
                      type="number"
                      min={0}
                      value={customCal}
                      onChange={(e) => setCustomCal(Number(e.target.value))}
                      className="w-full min-h-[44px] px-2.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Protein (g)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={customPro}
                      onChange={(e) => setCustomPro(Number(e.target.value))}
                      className="w-full min-h-[44px] px-2.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Carbs (g)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={customCarb}
                      onChange={(e) => setCustomCarb(Number(e.target.value))}
                      className="w-full min-h-[44px] px-2.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Fat (g)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={customFat}
                      onChange={(e) => setCustomFat(Number(e.target.value))}
                      className="w-full min-h-[44px] px-2.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </div>
                </div>
              )}

              {/* Live Macro Preview */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between text-xs font-mono tabular-nums text-slate-700">
                <span>Calculated Portion ({grams}g {weightState})</span>
                <span className="font-semibold text-slate-900">
                  {computedPreview.calories} kcal · P {computedPreview.protein}g · C {computedPreview.carbs}g · F {computedPreview.fat}g
                </span>
              </div>

              {/* Optional Photo Attachment & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <label className="min-h-[44px] px-4 py-2 border border-slate-200 rounded-xl flex items-center justify-center gap-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Camera className="w-4 h-4" />
                  {photoDataUrl ? 'Photo Attached (Replace)' : 'Attach Meal Photo (Optional)'}
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Prep notes (e.g., 1 tsp olive oil measured)"
                  className="min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl transition-colors"
              >
                Save to {MEAL_SECTIONS.find((m) => m.key === mealType)?.label}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
