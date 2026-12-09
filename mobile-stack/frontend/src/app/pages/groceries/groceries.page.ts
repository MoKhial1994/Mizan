import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { GroceryService, LocalGroceryItem } from '../../services/grocery.service';

@Component({
  selector: 'app-groceries',
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Pantry &amp; Groceries</ion-title>
        <ion-note slot="end" class="ion-padding-end">Offline / Local</ion-note>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <ion-card>
        <ion-card-header>
          <ion-card-title>Add Pantry Item</ion-card-title>
        </ion-card-header>
        <ion-card-content>
          <ion-item>
            <ion-input label="Item" labelPlacement="stacked" [(ngModel)]="itemName" placeholder="e.g. Areesh Cheese"></ion-input>
          </ion-item>
          <ion-item>
            <ion-input label="Quantity" labelPlacement="stacked" type="number" [(ngModel)]="quantity"></ion-input>
          </ion-item>
          <ion-item>
            <ion-input label="Unit" labelPlacement="stacked" [(ngModel)]="unit" placeholder="kg / pcs / g"></ion-input>
          </ion-item>
          <ion-button expand="block" class="ion-margin-top" (click)="addItem()">
            Save to Pantry SQLite
          </ion-button>
        </ion-card-content>
      </ion-card>

      <ion-list>
        <ion-list-header>
          <ion-label>Local Inventory ({{ items.length }})</ion-label>
        </ion-list-header>
        <ion-item *ngFor="let g of items">
          <ion-label>
            <h2>{{ g.name }}</h2>
            <p>{{ g.quantity }} {{ g.unit }} · {{ g.category }}</p>
          </ion-label>
          <ion-button fill="clear" color="danger" slot="end" (click)="removeItem(g.id)">Delete</ion-button>
        </ion-item>
      </ion-list>
    </ion-content>
  `,
})
export class GroceriesPage implements OnInit {
  items: LocalGroceryItem[] = [];
  itemName = '';
  quantity = 1;
  unit = 'kg';

  constructor(private readonly groceryService: GroceryService) {}

  async ngOnInit(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.items = await this.groceryService.getAll();
  }

  async addItem(): Promise<void> {
    const name = this.itemName.trim();
    if (!name) return;
    await this.groceryService.upsert({
      name,
      category: 'Pantry',
      quantity: Number(this.quantity) || 1,
      unit: this.unit.trim() || 'pcs',
      low_stock_threshold: 1,
      expiry_date: null,
    });
    this.itemName = '';
    await this.refresh();
  }

  async removeItem(id: string): Promise<void> {
    await this.groceryService.delete(id);
    await this.refresh();
  }
}
