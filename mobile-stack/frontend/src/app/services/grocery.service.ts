import { Injectable } from '@angular/core';
import { DatabaseService } from './database.service';

export interface LocalGroceryItem {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  low_stock_threshold: number;
  expiry_date: string | null;
}

@Injectable({ providedIn: 'root' })
export class GroceryService {
  constructor(private readonly dbService: DatabaseService) {}

  async getAll(): Promise<LocalGroceryItem[]> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      return store.groceries as unknown as LocalGroceryItem[];
    }
    const res = await db.query('SELECT * FROM groceries ORDER BY name ASC');
    return (res.values || []) as LocalGroceryItem[];
  }

  async upsert(item: Omit<LocalGroceryItem, 'id'> & { id?: string }): Promise<LocalGroceryItem> {
    await this.dbService.init();
    const record: LocalGroceryItem = { ...item, id: item.id || crypto.randomUUID() };
    const db = this.dbService.getConnection();

    if (!db) {
      const store = await this.dbService.readWebStore();
      const rest = store.groceries.filter((g) => g['id'] !== record.id);
      store.groceries = [record as unknown as Record<string, unknown>, ...rest];
      await this.dbService.writeWebStore(store);
      return record;
    }

    await db.run(
      `INSERT OR REPLACE INTO groceries (id, name, category, quantity, unit, low_stock_threshold, expiry_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.name,
        record.category,
        record.quantity,
        record.unit,
        record.low_stock_threshold,
        record.expiry_date,
      ]
    );
    return record;
  }

  async delete(id: string): Promise<void> {
    await this.dbService.init();
    const db = this.dbService.getConnection();
    if (!db) {
      const store = await this.dbService.readWebStore();
      store.groceries = store.groceries.filter((g) => g['id'] !== id);
      await this.dbService.writeWebStore(store);
      return;
    }
    await db.run('DELETE FROM groceries WHERE id = ?', [id]);
  }
}
