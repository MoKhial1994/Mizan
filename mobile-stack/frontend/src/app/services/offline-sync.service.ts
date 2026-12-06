import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Storage } from '@ionic/storage-angular';
import { LocalNotifications } from '@capacitor/local-notifications';
import { firstValueFrom } from 'rxjs';

export interface SyncMutation {
  id: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'DELETE';
  payload: unknown;
}

@Injectable({ providedIn: 'root' })
export class OfflineSyncService {
  private readonly apiBase = 'https://api.mizanhealth.local/api';
  private readonly queueKey = 'mizan_sync_queue';
  private authToken: string | null = null;

  constructor(private http: HttpClient, private storage: Storage) {
    this.storage.create();
    window.addEventListener('online', () => this.flushQueue());
  }

  setToken(token: string | null): void {
    this.authToken = token;
  }

  async queueMutation(mutation: SyncMutation): Promise<void> {
    const queue = (await this.storage.get(this.queueKey)) || [];
    queue.push(mutation);
    await this.storage.set(this.queueKey, queue);
    if (navigator.onLine && this.authToken) {
      await this.flushQueue();
    }
  }

  async flushQueue(): Promise<void> {
    if (!this.authToken) return;
    const queue: SyncMutation[] = (await this.storage.get(this.queueKey)) || [];
    const remaining: SyncMutation[] = [];
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.authToken}` });

    for (const item of queue) {
      try {
        if (item.method === 'POST') {
          await firstValueFrom(this.http.post(`${this.apiBase}${item.endpoint}`, item.payload, { headers }));
        } else if (item.method === 'PUT') {
          await firstValueFrom(this.http.put(`${this.apiBase}${item.endpoint}`, item.payload, { headers }));
        } else {
          await firstValueFrom(this.http.delete(`${this.apiBase}${item.endpoint}`, { headers }));
        }
      } catch {
        remaining.push(item);
      }
    }
    await this.storage.set(this.queueKey, remaining);
  }

  async scheduleRoutineNotifications(reminders: { id: number; label: string; hour: number; minute: number }[]): Promise<void> {
    await LocalNotifications.requestPermissions();
    await LocalNotifications.schedule({
      notifications: reminders.map((r) => ({
        id: r.id,
        title: 'Mizan Health Routine',
        body: r.label,
        schedule: { on: { hour: r.hour, minute: r.minute }, repeats: true },
      })),
    });
  }
}
