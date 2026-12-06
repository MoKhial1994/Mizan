import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule, AlertController } from '@ionic/angular';
import { AutoActivityService, NativeActivityUpdate } from '../../services/auto-activity.service';
import { LocalActivitySession } from '../../services/sqlite-activity-queue.service';

@Component({
  selector: 'app-activity-dashboard',
  standalone: true,
  imports: [CommonModule, IonicModule],
  templateUrl: './activity-dashboard.component.html',
})
export class ActivityDashboardComponent implements OnInit {
  trackingEnabled = false;
  liveUpdate: NativeActivityUpdate | null = null;
  sessions: LocalActivitySession[] = [];
  todaySteps = 0;

  constructor(
    public readonly autoActivity: AutoActivityService,
    private readonly alertCtrl: AlertController
  ) {}

  ngOnInit(): void {
    this.autoActivity.trackingEnabled$.subscribe((on) => (this.trackingEnabled = on));
    this.autoActivity.activeLive$.subscribe((u) => (this.liveUpdate = u));
    this.autoActivity.todaySessions$.subscribe((list) => (this.sessions = list));
    this.autoActivity.todaySteps$.subscribe((steps) => (this.todaySteps = steps));
  }

  get totalDistanceKm(): number {
    return Number(this.sessions.reduce((s, x) => s + x.distanceKm, 0).toFixed(2));
  }

  get totalCalories(): number {
    return Math.round(this.sessions.reduce((s, x) => s + x.caloriesBurned, 0));
  }

  async toggleBackgroundTracking(): Promise<void> {
    if (this.trackingEnabled) {
      await this.autoActivity.disableBackgroundTracking();
    } else {
      await this.autoActivity.enableBackgroundTracking();
    }
  }

  async editSession(session: LocalActivitySession): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Edit Detected Activity',
      inputs: [
        { name: 'type', type: 'text', value: session.type, placeholder: 'walking | running | cycling' },
        { name: 'durationMinutes', type: 'number', value: session.durationMinutes, placeholder: 'Minutes' },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: async (val) => {
            session.type = val.type || session.type;
            session.durationMinutes = Number(val.durationMinutes) || session.durationMinutes;
            session.synced = 0;
            await this.autoActivity.syncOfflineQueue();
          },
        },
      ],
    });
    await alert.present();
  }

  async deleteSession(session: LocalActivitySession): Promise<void> {
    await this.autoActivity.deleteSession(session.clientSyncId);
  }
}
