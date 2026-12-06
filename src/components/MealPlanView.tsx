import React, { useMemo, useState } from 'react';
import { Check, Printer, RefreshCw, Utensils } from 'lucide-react';
import {
  BREAKFAST_IMAGE_URL,
  COVER_IMAGE_URL,
  DINNER_IMAGE_URL,
  MEAL_PREP_SCHEDULE,
  SEVEN_DAY_EGYPTIAN_PLAN,
} from '../data/egyptianPlanData';
import { MealLog, PlanMealSlot, UserProfile } from '../types';

interface MealPlanViewProps {
  selectedDate: string;
  profile: UserProfile;
  onLogPlanMeal: (slot: PlanMealSlot, date: string) => void;
  onPrintPlan: () => void;
}

const SWAP_GUIDE = [
  {
    group: 'Lean Protein (~160–220 kcal, ~30–35g P)',
    options: '110g cooked chicken breast ↔ 135g cooked bulti fish ↔ 130g drained tuna + ½ tsp oil ↔ 120g cooked 90% lean beef',
  },
  {
    group: 'Breakfast Protein (~140–160 kcal, ~14–21g P)',
    options: '150g gebna areesh ↔ 2 boiled eggs (110g) ↔ 170g plain Greek yogurt ↔ 130g plain ful + 100g egg whites',
  },
  {
    group: 'Measured Carb (~220–260 kcal, ~45–55g C)',
    options: '1 medium baladi loaf (90g) ↔ 180g cooked white rice ↔ 260g boiled/baked potatoes ↔ 60g dry rolled oats',
  },
  {
    group: 'Measured Fat (~45–90 kcal, 5–10g F)',
    options: '1 level tsp olive oil (5g = 45 kcal) ↔ 15g roasted unsalted peanuts (88 kcal) ↔ 15g raw almonds (87 kcal)',
  },
];

export const MealPlanView: React.FC<MealPlanViewProps> = ({
  selectedDate,
  profile,
  onLogPlanMeal,
  onPrintPlan,
}) => {
  const [selectedDayNum, setSelectedDayNum] = useState(1);
  const [loggedFeedback, setLoggedFeedback] = useState<string | null>(null);

  const activeDay = useMemo(
    () => SEVEN_DAY_EGYPTIAN_PLAN.find((d) => d.dayNumber === selectedDayNum) || SEVEN_DAY_EGYPTIAN_PLAN[0],
    [selectedDayNum]
  );

  const dayTotals = useMemo(() => {
    return activeDay.meals.reduce(
      (acc, meal) => {
        for (const item of meal.items) {
          acc.calories += item.calories;
          acc.protein += item.protein_g;
          acc.carbs += item.carbs_g;
          acc.fat += item.fat_g;
        }
        return acc;
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );
  }, [activeDay]);

  const handleLogMeal = (slot: PlanMealSlot) => {
    onLogPlanMeal(slot, selectedDate);
    setLoggedFeedback(`${slot.title} logged to ${selectedDate}`);
    setTimeout(() => setLoggedFeedback(null), 2600);
  };

  return (
    <div className="space-y-8">
      {/* Editorial Hero Cover + PDF Export CTA */}
      <section className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-900">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 relative min-h-[240px] lg:min-h-[320px]">
            <img
              src={COVER_IMAGE_URL}
              alt="Balanced Egyptian grilled chicken, rice, baladi bread, and fresh salad"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent flex flex-col justify-end p-6">
              <p className="text-xs font-medium text-teal-300">
                7-Day Egyptian Fat-Loss Plan · {profile.daily_calories} kcal Target
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1 text-balance">
                Practical Egyptian Meals with Exact Cooked &amp; Raw Gram Weights
              </h2>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <h3 className="text-base font-semibold text-slate-900">
                2,200 kcal Plan Review for Your Profile
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                At <span className="font-mono tabular-nums font-medium">{profile.age} yrs · {profile.height_cm} cm · {profile.current_weight_kg} kg</span>,
                estimated maintenance is <span className="font-mono tabular-nums">3,000–3,200 kcal/day</span>. A{' '}
                <span className="font-mono tabular-nums font-medium">2,200 kcal</span> target creates a steady{' '}
                <span className="font-mono tabular-nums">800–1,000 kcal</span> deficit (~0.75–1.0 kg/week), while{' '}
                <span className="font-mono tabular-nums font-medium">{profile.daily_protein_g}g protein</span> protects lean muscle.
              </p>
              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1">
                <p className="font-medium text-slate-800">Cooked vs Raw Portion Rule:</p>
                <p className="font-mono tabular-nums">135g raw chicken breast ≈ 100g cooked</p>
                <p className="font-mono tabular-nums">35g dry Egyptian rice ≈ 100g cooked</p>
                <p className="font-mono tabular-nums">1 level tsp oil = 5g = 45 kcal (measure strictly)</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onPrintPlan}
                className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-xl flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <Printer className="w-4 h-4" />
                Print / Save PDF Plan
              </button>
              <span className="text-xs text-slate-500">
                Includes cover photo, 7-day tables &amp; grocery checklist
              </span>
            </div>
          </div>
        </div>
      </section>

      {loggedFeedback && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
          <Check className="w-4 h-4 text-teal-700 shrink-0" />
          <span>{loggedFeedback}</span>
        </div>
      )}

      {/* Day 1-7 Segmented Selector */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
          {SEVEN_DAY_EGYPTIAN_PLAN.map((day) => {
            const active = day.dayNumber === selectedDayNum;
            return (
              <button
                key={day.dayNumber}
                type="button"
                onClick={() => setSelectedDayNum(day.dayNumber)}
                className={`min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Day {day.dayNumber}
              </button>
            );
          })}
        </div>

        <div className="text-sm font-mono tabular-nums text-slate-700">
          <span className="font-semibold text-slate-900">{Math.round(dayTotals.calories)} kcal</span> ·{' '}
          P {Math.round(dayTotals.protein)}g · C {Math.round(dayTotals.carbs)}g · F {Math.round(dayTotals.fat)}g
        </div>
      </div>

      {/* Active Day Meals Grid */}
      <div className="space-y-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{activeDay.dayName}</h3>
          <p className="text-sm text-slate-600">{activeDay.focus}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {activeDay.meals.map((slot) => {
            const mealCals = slot.items.reduce((s, i) => s + i.calories, 0);
            const mealP = slot.items.reduce((s, i) => s + i.protein_g, 0);
            const mealC = slot.items.reduce((s, i) => s + i.carbs_g, 0);
            const mealF = slot.items.reduce((s, i) => s + i.fat_g, 0);
            const cardImage =
              slot.meal_type === 'breakfast'
                ? BREAKFAST_IMAGE_URL
                : slot.meal_type === 'lunch' || slot.meal_type === 'dinner'
                ? DINNER_IMAGE_URL
                : null;

            return (
              <div key={slot.meal_type} className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
                {cardImage && slot.meal_type === 'breakfast' && (
                  <div className="h-36 w-full overflow-hidden border-b border-slate-100">
                    <img
                      src={cardImage}
                      alt={slot.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                {cardImage && slot.meal_type === 'lunch' && (
                  <div className="h-36 w-full overflow-hidden border-b border-slate-100">
                    <img
                      src={cardImage}
                      alt={slot.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-teal-700 capitalize">{slot.meal_type}</p>
                        <h4 className="text-base font-semibold text-slate-900">{slot.title}</h4>
                      </div>
                      <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                        {Math.round(mealCals)} kcal
                      </span>
                    </div>

                    <p className="text-xs text-slate-600">{slot.prepNote}</p>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 text-left">
                            <th className="py-1.5 font-medium">Ingredient</th>
                            <th className="py-1.5 font-medium text-right">Portion</th>
                            <th className="py-1.5 font-medium text-right">kcal</th>
                            <th className="py-1.5 font-medium text-right">P / C / F</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {slot.items.map((item, idx) => (
                            <tr key={idx}>
                              <td className="py-2 pr-2 text-slate-800">
                                <span>{item.foodName}</span>
                                {item.swapTip && (
                                  <span className="block text-[11px] text-slate-500">{item.swapTip}</span>
                                )}
                              </td>
                              <td className="py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                {item.grams}g ({item.weightState})
                              </td>
                              <td className="py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                {item.calories}
                              </td>
                              <td className="py-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                {item.protein_g}/{item.carbs_g}/{item.fat_g}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      Total: P {mealP.toFixed(0)}g · C {mealC.toFixed(0)}g · F {mealF.toFixed(0)}g
                    </span>
                    <button
                      type="button"
                      onClick={() => handleLogMeal(slot)}
                      className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Utensils className="w-3.5 h-3.5" />
                      Log to {selectedDate}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Affordable Egyptian Substitutions & Meal-Prep Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-teal-700" />
            <h3 className="text-base font-semibold text-slate-900">Affordable Egyptian Swap Guide</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {SWAP_GUIDE.map((row) => (
              <div key={row.group} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <p className="text-xs font-semibold text-slate-800">{row.group}</p>
                <p className="text-xs text-slate-600 leading-relaxed">{row.options}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900">Weekly Meal-Prep Schedule</h3>
          <div className="space-y-4">
            {MEAL_PREP_SCHEDULE.map((block) => (
              <div key={block.day} className="space-y-1.5">
                <p className="text-xs font-semibold text-teal-700">{block.day}</p>
                <ul className="space-y-1 text-xs text-slate-600 list-disc list-inside">
                  {block.tasks.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 pt-3 border-t border-slate-100">
            Medical disclaimer: Nutrition estimates have ~10–15% natural food variance. Consult your physician if you manage diabetes, hypertension, kidney disease, fatty liver, or take prescription medications before making major dietary changes.
          </p>
        </section>
      </div>
    </div>
  );
};
