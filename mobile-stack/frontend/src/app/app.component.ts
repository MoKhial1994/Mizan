import { Component, OnInit } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { DatabaseService } from './services/database.service';
import { AutoActivityService } from './services/auto-activity.service';
import { LocalNotificationService } from './services/local-notification.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [IonicModule],
  template: `<ion-app><ion-router-outlet></ion-router-outlet></ion-app>`,
})
export class AppComponent implements OnInit {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly autoActivity: AutoActivityService,
    private readonly localNotifications: LocalNotificationService
  ) {}

  async ngOnInit(): Promise<void> {
    await this.dbService.init();
    await this.autoActivity.recoverAfterAppResume();
    try {
      await this.localNotifications.scheduleDefaultDailyReminders();
    } catch {
      // Permission optional on first launch
    }
  }
}
