import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { MealService, LocalMeal } from '../../services/meal.service';
import { DatabaseService, LocalGoals } from '../../services/database.service';

@Component({
  selector: 'app-today',
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Today's Meals</ion-title>
        <ion-note slot="end" class="ion-padding-end">Offline / Local</ion-note>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <ion-card>
        <ion-card-header>
          <ion-card-subtitle>{{ todayDate }}</ion-card-subtitle>
          <ion-card-title>{{ totals.calories }} / {{ goals.daily_calorie_target }} kcal</ion-card-title>
        </ion-card-header>
        <ion-card-content>
          P {{ totals.protein }}g / {{ goals.daily_protein_target }}g ·
          C {{ totals.carbs }}g / {{ goals.daily_carbs_target }}g ·
          F {{ totals.fat }}g / {{ goals.daily_fat_target }}g
        </ion-card-content>
      </ion-card>

      <ion-card>
        <ion-card-header>
          <ion-card-title>Quick Log Meal</ion-card-title>
        </ion-card-header>
        <ion-card-content>
          <ion-item>
            <ion-select label="Meal" [(ngModel)]="mealType">
              <ion-select-option value="breakfast">Breakfast</ion-select-option>
              <ion-select-option value="lunch">Lunch</ion-select-option>
              <ion-select-option value="snack">Snack</ion-select-option>
              <ion-select-option value="dinner">Dinner</ion-select-option>
            </ion-select>
          </ion-item>
          <ion-item>
            <ion-input label="Food" labelPlacement="stacked" [(ngModel)]="foodName" placeholder="e.g. Grilled Chicken Breast"></ion-input>
          </ion-item>
          <ion-item>
            <ion-input label="Calories" labelPlacement="stacked" type="number" [(ngModel)]="calories"></ion-input>
          </ion-item>
          <ion-item>
            <ion-input label="Protein (g)" labelPlacement="stacked" type="number" [(ngModel)]="protein"></ion-input>
          </ion-item>
          <ion-button expand="block" class="ion-margin-top" (click)="logMeal()">
            Save to Local SQLite
          </ion-button>
        </ion-card-content>
      </ion-card>

      <ion-list>
        <ion-list-header>
          <ion-label>Logged Today ({{ meals.length }})</ion-label>
        </ion-list-header>
        <ion-item *ngFor="let m of meals">
          <ion-label>
            <h2>{{ m.food_name }}</h2>
            <p>{{ m.meal_type | titlecase }} · {{ m.calories }} kcal · {{ m.protein }}g P</p>
          </ion-label>
          <ion-button fill="clear" color="danger" slot="end" (click)="removeMeal(m.id)">Delete</ion-button>
        </ion-item>
      </ion-list>
    </ion-content>
  `,
})
export class TodayPage implements OnInit {
  readonly todayDate = new Date().toISOString().slice(0, 10);
  meals: LocalMeal[] = [];
  totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  goals: LocalGoals = {
    id: 1,
    daily_calorie_target: 2200,
    daily_protein_target: 160,
    daily_carbs_target: 230,
    daily_fat_target: 70,
    daily_step_target: 8000,
  };

  mealType: LocalMeal['meal_type'] = 'lunch';
  foodName = '';
  calories = 450;
  protein = 35;

  constructor(
    private readonly mealService: MealService,
    private readonly dbService: DatabaseService
  ) {}

  async ngOnInit(): Promise<void> {
    this.goals = await this.dbService.getGoals();
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.meals = await this.mealService.getMealsByDate(this.todayDate);
    this.totals = await this.mealService.getDailyMacroTotals(this.todayDate);
  }

  async logMeal(): Promise<void> {
    const name = this.foodName.trim();
    if (!name) return;
    await this.mealService.addMeal({
      meal_type: this.mealType,
      food_name: name,
      grams: 150,
      calories: Number(this.calories) || 0,
      protein: Number(this.protein) || 0,
      carbs: 30,
      fat: 10,
      date: this.todayDate,
    });
    this.foodName = '';
    await this.refresh();
  }

  async removeMeal(id: string): Promise<void> {
    await this.mealService.deleteMeal(id);
    await this.refresh();
  }
}
