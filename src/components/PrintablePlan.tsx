import React from 'react';
import {
  COVER_IMAGE_URL,
  MEAL_PREP_SCHEDULE,
  SEVEN_DAY_EGYPTIAN_PLAN,
  WEEKLY_GROCERY_BLUEPRINT,
} from '../data/egyptianPlanData';
import { UserProfile } from '../types';

interface PrintablePlanProps {
  profile: UserProfile;
}

export const PrintablePlan: React.FC<PrintablePlanProps> = ({ profile }) => {
  return (
    <div className="hidden print:block bg-white text-slate-900 p-8 space-y-8">
      {/* Cover Header */}
      <div className="border-b border-slate-300 pb-6 space-y-4">
        <img
          src={COVER_IMAGE_URL}
          alt="Personalized 7-Day Egyptian Fat-Loss Plan"
          referrerPolicy="no-referrer"
          className="w-full h-56 object-cover rounded-xl"
        />
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-teal-700">Mizan Health · Personalized Nutrition Blueprint</p>
            <h1 className="text-2xl font-bold text-slate-900">
              7-Day Egyptian Fat-Loss &amp; Muscle-Preservation Plan
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Profile: {profile.age} yrs · {profile.height_cm} cm · Start {profile.start_weight_kg} kg → Goal{' '}
              {profile.target_weight_kg} kg
            </p>
          </div>
          <div className="text-right font-mono tabular-nums text-xs">
            <p className="font-bold text-base">{profile.daily_calories} kcal/day</p>
            <p>
              P {profile.daily_protein_g}g · C {profile.daily_carbs_g}g · F {profile.daily_fat_g}g
            </p>
          </div>
        </div>
      </div>

      {/* 7 Days */}
      <div className="space-y-6">
        {SEVEN_DAY_EGYPTIAN_PLAN.map((day) => {
          const dayTotals = day.meals.reduce(
            (acc, m) => {
              m.items.forEach((i) => {
                acc.cal += i.calories;
                acc.p += i.protein_g;
                acc.c += i.carbs_g;
                acc.f += i.fat_g;
              });
              return acc;
            },
            { cal: 0, p: 0, c: 0, f: 0 }
          );
          return (
            <div key={day.dayNumber} className="border border-slate-300 rounded-xl p-4 space-y-3 break-inside-avoid">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <h2 className="text-base font-bold">{day.dayName}</h2>
                  <p className="text-xs text-slate-600">{day.focus}</p>
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold">
                  {Math.round(dayTotals.cal)} kcal · P {Math.round(dayTotals.p)}g · C {Math.round(dayTotals.c)}g · F{' '}
                  {Math.round(dayTotals.f)}g
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {day.meals.map((meal) => (
                  <div key={meal.meal_type} className="space-y-1">
                    <p className="text-xs font-bold capitalize text-teal-800">
                      {meal.meal_type}: {meal.title}
                    </p>
                    <ul className="text-[11px] text-slate-700 space-y-0.5">
                      {meal.items.map((item, idx) => (
                        <li key={idx} className="flex justify-between gap-2">
                          <span>{item.foodName}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            {item.grams}g ({item.weightState}) · {item.calories} kcal
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Weekly Grocery List & Meal-Prep */}
      <div className="print-break space-y-4">
        <h2 className="text-lg font-bold">Weekly Egyptian Grocery Shopping List</h2>
        <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-xs">
          {WEEKLY_GROCERY_BLUEPRINT.map((g) => (
            <div key={g.name} className="flex justify-between py-1 border-b border-slate-200">
              <span>{g.name}</span>
              <span className="font-mono tabular-nums">
                {g.quantity} {g.unit}
              </span>
            </div>
          ))}
        </div>

        <h2 className="text-lg font-bold pt-4">Batch Meal-Prep Schedule</h2>
        <div className="space-y-2 text-xs">
          {MEAL_PREP_SCHEDULE.map((m) => (
            <div key={m.day}>
              <p className="font-bold">{m.day}</p>
              <ul className="list-disc list-inside text-slate-700">
                {m.tasks.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="text-[10px] text-slate-500 pt-4 border-t border-slate-200">
          Medical Disclaimer: Calorie and macronutrient figures are practical estimates (~10–15% natural variation). Consult your physician regarding diabetes, hypertension, kidney function, fatty liver, medications, or back/shoulder pain before beginning new exercise or nutrition changes.
        </p>
      </div>
    </div>
  );
};
