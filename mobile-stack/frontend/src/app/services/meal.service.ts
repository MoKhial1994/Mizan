import { Injectable } from '@angular/core';
import { DatabaseService } from './database.service';

export interface LocalMeal {
  id: string;
  meal_type: 'breakfast' | 'lunch' | 'snack' | 'dinner';
  food_name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  date: string; // YYYY-MM-DD
}

@Injectable({ providedIn: 'root' })
export class MealService {
  constructor(private readonly dbService: DatabaseService) {}

  async getMealsByDate(date: string): Promise<LocalMeal[]> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      return (store.meals as unknown as LocalMeal[]).filter((m) => m.date === date);
    }

    const res = await db.query('SELECT * FROM meals WHERE date = ? ORDER BY rowid DESC', [date]);
    return (res.values || []) as LocalMeal[];
  }

  async addMeal(input: Omit<LocalMeal, 'id'>): Promise<LocalMeal> {
    await this.dbService.init();
    const meal: LocalMeal = { ...input, id: crypto.randomUUID() };
    const db = this.dbService.getConnection();

    if (!db) {
      const store = await this.dbService.readWebStore();
      store.meals = [meal as unknown as Record<string, unknown>, ...store.meals];
      await this.dbService.writeWebStore(store);
      return meal;
    }

    await db.run(
      `INSERT INTO meals (id, meal_type, food_name, grams, calories, protein, carbs, fat, date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        meal.id,
        meal.meal_type,
        meal.food_name,
        meal.grams,
        meal.calories,
        meal.protein,
        meal.carbs,
        meal.fat,
        meal.date,
      ]
    );
    return meal;
  }

  async updateMeal(meal: LocalMeal): Promise<void> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      store.meals = store.meals.map((m) =>
        m['id'] === meal.id ? (meal as unknown as Record<string, unknown>) : m
      );
      await this.dbService.writeWebStore(store);
      return;
    }

    await db.run(
      `UPDATE meals
       SET meal_type = ?, food_name = ?, grams = ?, calories = ?, protein = ?, carbs = ?, fat = ?, date = ?
       WHERE id = ?`,
      [
        meal.meal_type,
        meal.food_name,
        meal.grams,
        meal.calories,
        meal.protein,
        meal.carbs,
        meal.fat,
        meal.date,
        meal.id,
      ]
    );
  }

  async deleteMeal(id: string): Promise<void> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      store.meals = store.meals.filter((m) => m['id'] !== id);
      await this.dbService.writeWebStore(store);
      return;
    }

    await db.run('DELETE FROM meals WHERE id = ?', [id]);
  }

  async getDailyMacroTotals(date: string): Promise<{
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  }> {
    const list = await this.getMealsByDate(date);
    return list.reduce(
      (acc, m) => ({
        calories: Math.round(acc.calories + Number(m.calories || 0)),
        protein: Math.round(acc.protein + Number(m.protein || 0)),
        carbs: Math.round(acc.carbs + Number(m.carbs || 0)),
        fat: Math.round(acc.fat + Number(m.fat || 0)),
      }),
      { calories: 0, protein: 0, carbs: 0, fat: 0 }
    );
  }
}
