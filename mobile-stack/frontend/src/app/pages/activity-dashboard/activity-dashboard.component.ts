import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule, AlertController } from '@ionic/angular';
import { AutoActivityService, NativeActivityUpdate } from '../../services/auto-activity.service';
import { LocalActivitySession } from '../../services/activity.service';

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
  readonly syncStatus = 'Offline / Local';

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
    return Number(this.sessions.reduce((s, x) => s + x.distance_km, 0).toFixed(2));
  }

  get totalCalories(): number {
    return Math.round(this.sessions.reduce((s, x) => s + x.calories_burned, 0));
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
        { name: 'duration_minutes', type: 'number', value: session.duration_minutes, placeholder: 'Minutes' },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: async (val) => {
            await this.autoActivity.saveManualEdit({
              ...session,
              type: val.type || session.type,
              duration_minutes: Number(val.duration_minutes) || session.duration_minutes,
            });
          },
        },
      ],
    });
    await alert.present();
  }

  async deleteSession(session: LocalActivitySession): Promise<void> {
    await this.autoActivity.deleteSession(session.id);
  }
}
