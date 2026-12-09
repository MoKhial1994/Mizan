import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { BackupRestoreService } from '../../services/backup-restore.service';
import { LocalNotificationService } from '../../services/local-notification.service';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [CommonModule, IonicModule],
  templateUrl: './settings.page.html',
})
export class SettingsPage {
  readonly syncStatus = 'Offline / Local';
  statusMessage: string | null = null;
  errorMessage: string | null = null;
  busy = false;

  constructor(
    private readonly backupService: BackupRestoreService,
    private readonly notifications: LocalNotificationService
  ) {}

  async onScheduleDailyReminders(): Promise<void> {
    this.errorMessage = null;
    const granted = await this.notifications.scheduleDefaultDailyReminders();
    this.statusMessage = granted
      ? 'Daily local reminders scheduled (breakfast, afternoon walk, grocery restock).'
      : 'Notification permission was not granted on this device.';
  }

  async onBackupData(): Promise<void> {
    this.errorMessage = null;
    this.busy = true;
    try {
      const result = await this.backupService.exportBackupToDownloads();
      this.statusMessage = `Backup saved: ${result.path}`;
    } catch (err: unknown) {
      this.errorMessage = err instanceof Error ? err.message : 'Failed to export backup JSON.';
    } finally {
      this.busy = false;
    }
  }

  async onImportFileSelected(event: Event): Promise<void> {
    this.errorMessage = null;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.busy = true;
    try {
      const rawJson = await file.text();
      const { importedRows } = await this.backupService.importBackupJsonString(rawJson);
      this.statusMessage = `Restored ${importedRows} local record(s) into SQLite.`;
    } catch (err: unknown) {
      this.errorMessage = err instanceof Error ? err.message : 'Invalid backup JSON file.';
    } finally {
      input.value = '';
      this.busy = false;
    }
  }
}
