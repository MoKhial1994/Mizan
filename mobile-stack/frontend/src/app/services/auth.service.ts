import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Preferences } from '@capacitor/preferences';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { OfflineSyncService } from './offline-sync.service';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  dailyCalories: number;
  dailyProteinG: number;
  dailyCarbsG: number;
  dailyFatG: number;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

const JWT_PREF_KEY = 'mizan_app_jwt';
const USER_PREF_KEY = 'mizan_auth_user';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly apiBase = environment.apiBaseUrl;

  private readonly userSubject = new BehaviorSubject<AuthUser | null>(null);
  readonly currentUser$ = this.userSubject.asObservable();

  constructor(
    private readonly http: HttpClient,
    private readonly syncService: OfflineSyncService
  ) {
    void this.restoreSession();
  }

  async restoreSession(): Promise<void> {
    const { value: token } = await Preferences.get({ key: JWT_PREF_KEY });
    const { value: userRaw } = await Preferences.get({ key: USER_PREF_KEY });
    if (token) {
      this.syncService.setToken(token);
      if (userRaw) {
        try {
          this.userSubject.next(JSON.parse(userRaw) as AuthUser);
        } catch {
          this.userSubject.next(null);
        }
      }
    }
  }

  async loginWithEmail(email: string, password: string): Promise<AuthResponse> {
    const res = await firstValueFrom(
      this.http.post<AuthResponse>(`${this.apiBase}/auth/login`, { email, password })
    );
    await this.persistSession(res);
    return res;
  }

  async registerWithEmail(payload: {
    email: string;
    password: string;
    name: string;
  }): Promise<AuthResponse> {
    const res = await firstValueFrom(
      this.http.post<AuthResponse>(`${this.apiBase}/auth/register`, payload)
    );
    await this.persistSession(res);
    return res;
  }

  async logout(): Promise<void> {
    await Preferences.remove({ key: JWT_PREF_KEY });
    await Preferences.remove({ key: USER_PREF_KEY });
    this.syncService.setToken(null);
    this.userSubject.next(null);
  }

  private async persistSession(res: AuthResponse): Promise<void> {
    await Preferences.set({ key: JWT_PREF_KEY, value: res.token });
    await Preferences.set({ key: USER_PREF_KEY, value: JSON.stringify(res.user) });
    this.syncService.setToken(res.token);
    this.userSubject.next(res.user);
    await this.syncService.flushQueue();
  }
}
