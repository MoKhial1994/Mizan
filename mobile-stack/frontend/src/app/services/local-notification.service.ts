import { Injectable } from '@angular/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export interface DailyReminderConfig {
  id: number;
  title: string;
  body: string;
  hour: number;
  minute: number;
  enabled: boolean;
}

const DEFAULT_REMINDERS: DailyReminderConfig[] = [
  { id: 101, title: 'Mizan Health', body: 'Log your breakfast (eggs, areesh cheese & baladi bread).', hour: 8, minute: 30, enabled: true },
  { id: 102, title: 'Mizan Health', body: 'Time for a low-impact walk to hit your daily step goal.', hour: 17, minute: 30, enabled: true },
  { id: 103, title: 'Mizan Health', body: 'Check & restock groceries before tomorrow.', hour: 19, minute: 0, enabled: true },
];

@Injectable({ providedIn: 'root' })
export class LocalNotificationService {
  async scheduleDefaultDailyReminders(reminders: DailyReminderConfig[] = DEFAULT_REMINDERS): Promise<boolean> {
    const perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') {
      return false;
    }

    // Cancel existing scheduled IDs before rescheduling cleanly
    await LocalNotifications.cancel({
      notifications: reminders.map((r) => ({ id: r.id })),
    });

    const active = reminders.filter((r) => r.enabled);
    if (active.length === 0) return true;

    await LocalNotifications.schedule({
      notifications: active.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        schedule: {
          on: { hour: r.hour, minute: r.minute },
          repeats: true,
          allowWhileIdle: true,
        },
      })),
    });
    return true;
  }

  async cancelAllReminders(): Promise<void> {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
    }
  }
}
