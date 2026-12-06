import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { FileOpener } from '@capacitor-community/file-opener';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

const JWT_PREF_KEY = 'mizan_app_jwt';
const APK_FILENAME = 'mizan-health-debug.apk';

export type ApkBuildStage =
  | 'idle'
  | 'building'
  | 'saving'
  | 'opening'
  | 'needs_permission'
  | 'done'
  | 'error';

@Injectable({ providedIn: 'root' })
export class ApkInstallerService {
  private cachedApkUri: string | null = null;

  constructor(private readonly http: HttpClient) {}

  async buildAndInstallApk(
    onStage?: (stage: ApkBuildStage, message: string) => void,
    buildApiKey?: string
  ): Promise<void> {
    if (Capacitor.getPlatform() !== 'android') {
      throw new Error('APK installation is only supported on an Android device.');
    }

    const { value: token } = await Preferences.get({ key: JWT_PREF_KEY });
    if (!token) {
      throw new Error('Sign in first so your JWT session can authorize the build request.');
    }

    onStage?.('building', 'Compiling APK on .NET server (this may take 1–3 minutes)...');

    let headers = new HttpHeaders({ Authorization: `Bearer ${token}` });
    if (buildApiKey && buildApiKey.trim().length > 0) {
      headers = headers.set('X-Build-Api-Key', buildApiKey.trim());
    }

    let apkBlob: Blob;
    try {
      apkBlob = await firstValueFrom(
        this.http.post(`${environment.apiBaseUrl}/build/generate-apk`, {}, {
          headers,
          responseType: 'blob',
        })
      );
    } catch (err: unknown) {
      throw new Error(await this.extractErrorMessage(err));
    }

    onStage?.('saving', 'Saving APK to device cache...');
    const base64Data = await this.blobToBase64(apkBlob);
    const writeResult = await Filesystem.writeFile({
      path: APK_FILENAME,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });

    this.cachedApkUri = writeResult.uri;
    await this.openCachedInstaller(onStage);
  }

  /**
   * Re-launches the Android package installer for the already-downloaded APK
   * after the user enables "Install unknown apps" in Android Settings.
   */
  async openCachedInstaller(
    onStage?: (stage: ApkBuildStage, message: string) => void
  ): Promise<void> {
    if (!this.cachedApkUri) {
      throw new Error('No downloaded APK in cache. Tap "Build & Install Latest APK" first.');
    }

    onStage?.('opening', 'Launching Android package installer...');
    try {
      await FileOpener.open({
        filePath: this.cachedApkUri,
        contentType: 'application/vnd.android.package-archive',
        openWithDefault: true,
      });
      onStage?.('done', 'Android installer opened. Tap Install to complete update.');
    } catch (err: unknown) {
      const msg = String((err as { message?: string })?.message ?? err ?? '').toLowerCase();
      if (
        msg.includes('permission') ||
        msg.includes('unknown') ||
        msg.includes('install_packages') ||
        msg.includes('security')
      ) {
        onStage?.(
          'needs_permission',
          'Allow "Install unknown apps" for Mizan Health in Android Settings, then tap Retry Install.'
        );
        return;
      }
      throw new Error('Unable to open Android APK installer. Confirm FileProvider and REQUEST_INSTALL_PACKAGES are set.');
    }
  }

  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read downloaded APK file.'));
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        if (commaIdx === -1) {
          reject(new Error('Invalid APK Base64 encoding.'));
          return;
        }
        resolve(result.slice(commaIdx + 1));
      };
      reader.readAsDataURL(blob);
    });
  }

  private async extractErrorMessage(err: unknown): Promise<string> {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401 || err.status === 403) {
        return 'Not authorized to run server APK builds.';
      }
      if (err.status === 409) {
        return 'A build is already running on the server. Wait a moment and retry.';
      }
      if (err.status === 429) {
        return 'Build rate limit reached. Please wait 5 minutes before triggering another build.';
      }
      if (err.error instanceof Blob) {
        try {
          const text = await err.error.text();
          const parsed = JSON.parse(text) as { error?: string };
          if (parsed?.error) return parsed.error;
        } catch {
          // Ignore non-JSON error body
        }
      }
      return `Server build failed (HTTP ${err.status}).`;
    }
    return err instanceof Error ? err.message : 'APK download failed.';
  }
}
