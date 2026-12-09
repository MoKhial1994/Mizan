import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { BackupPayload, DatabaseService } from './database.service';

@Injectable({ providedIn: 'root' })
export class BackupRestoreService {
  constructor(private readonly dbService: DatabaseService) {}

  /**
   * Exports all local SQLite tables (users, meals, activities, goals, groceries)
   * as a JSON file into Android Downloads (or Documents fallback).
   */
  async exportBackupToDownloads(): Promise<{ fileName: string; path: string }> {
    const payload = await this.dbService.exportAllTablesAsJson();
    const json = JSON.stringify(payload, null, 2);
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `mizan-health-backup-${stamp}.json`;

    if (Capacitor.getPlatform() === 'web') {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      return { fileName, path: `Browser Download (${fileName})` };
    }

    await Filesystem.requestPermissions();
    try {
      // Android public Download folder via ExternalStorage
      const res = await Filesystem.writeFile({
        path: `Download/${fileName}`,
        data: json,
        directory: Directory.ExternalStorage,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      return { fileName, path: res.uri };
    } catch {
      // Scoped storage fallback (Android 11+ when ExternalStorage root is restricted)
      const res = await Filesystem.writeFile({
        path: fileName,
        data: json,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      return { fileName, path: res.uri };
    }
  }

  /**
   * Restores a previously exported JSON backup into local SQLite.
   */
  async importBackupJsonString(rawJson: string): Promise<{ importedRows: number }> {
    const parsed = JSON.parse(rawJson) as BackupPayload;
    return this.dbService.importAllTablesFromJson(parsed);
  }
}
