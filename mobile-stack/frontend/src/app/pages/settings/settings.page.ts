import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { ApkBuildStage, ApkInstallerService } from '../../services/apk-installer.service';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule],
  templateUrl: './settings.page.html',
})
export class SettingsPage {
  buildKeyInput = '';
  stage: ApkBuildStage = 'idle';
  statusMessage = '';
  errorMessage: string | null = null;

  constructor(private readonly apkInstaller: ApkInstallerService) {}

  get isBusy(): boolean {
    return this.stage === 'building' || this.stage === 'saving' || this.stage === 'opening';
  }

  async onBuildAndInstall(): Promise<void> {
    this.errorMessage = null;
    try {
      await this.apkInstaller.buildAndInstallApk(
        (stage, message) => {
          this.stage = stage;
          this.statusMessage = message;
        },
        this.buildKeyInput
      );
    } catch (err: unknown) {
      this.stage = 'error';
      this.errorMessage = err instanceof Error ? err.message : 'APK build or install failed.';
    }
  }

  async onRetryInstall(): Promise<void> {
    this.errorMessage = null;
    try {
      await this.apkInstaller.openCachedInstaller((stage, message) => {
        this.stage = stage;
        this.statusMessage = message;
      });
    } catch (err: unknown) {
      this.stage = 'error';
      this.errorMessage = err instanceof Error ? err.message : 'Unable to launch package installer.';
    }
  }
}
