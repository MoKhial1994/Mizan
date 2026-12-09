import { Injectable } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { BehaviorSubject } from 'rxjs';
import { DatabaseService, LocalUserProfile } from './database.service';

const LOCAL_LOGGED_IN_KEY = 'mizan_local_is_logged_in';
const LOCAL_PIN_KEY = 'mizan_local_pin';

@Injectable({ providedIn: 'root' })
export class LocalAuthService {
  private readonly loggedInSubject = new BehaviorSubject<boolean>(false);
  readonly isLoggedIn$ = this.loggedInSubject.asObservable();

  private readonly profileSubject = new BehaviorSubject<LocalUserProfile | null>(null);
  readonly currentUser$ = this.profileSubject.asObservable();

  constructor(private readonly dbService: DatabaseService) {
    void this.restoreLocalSession();
  }

  async restoreLocalSession(): Promise<boolean> {
    await this.dbService.init();
    const profile = await this.dbService.getUserProfile();
    this.profileSubject.next(profile);

    const { value } = await Preferences.get({ key: LOCAL_LOGGED_IN_KEY });
    const active = value === 'true';
    this.loggedInSubject.next(active);
    return active;
  }

  async unlockLocally(pin?: string): Promise<boolean> {
    const { value: savedPin } = await Preferences.get({ key: LOCAL_PIN_KEY });
    if (savedPin && pin !== savedPin) {
      return false;
    }
    await Preferences.set({ key: LOCAL_LOGGED_IN_KEY, value: 'true' });
    await this.dbService.init();
    this.profileSubject.next(await this.dbService.getUserProfile());
    this.loggedInSubject.next(true);
    return true;
  }

  async setLocalPin(pin: string | null): Promise<void> {
    if (!pin || pin.trim().length === 0) {
      await Preferences.remove({ key: LOCAL_PIN_KEY });
      return;
    }
    await Preferences.set({ key: LOCAL_PIN_KEY, value: pin.trim() });
  }

  async hasLocalPin(): Promise<boolean> {
    const { value } = await Preferences.get({ key: LOCAL_PIN_KEY });
    return Boolean(value && value.length > 0);
  }

  async lockDeviceSession(): Promise<void> {
    await Preferences.set({ key: LOCAL_LOGGED_IN_KEY, value: 'false' });
    this.loggedInSubject.next(false);
  }
}
