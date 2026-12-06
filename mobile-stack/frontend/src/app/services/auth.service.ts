import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Preferences } from '@capacitor/preferences';
import { GoogleSignIn } from '@capacitor-community/google-signin';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { OfflineSyncService } from './offline-sync.service';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  googleId?: string | null;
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
  private initializedGoogle = false;

  private readonly userSubject = new BehaviorSubject<AuthUser | null>(null);
  readonly currentUser$ = this.userSubject.asObservable();

  constructor(
    private readonly http: HttpClient,
    private readonly syncService: OfflineSyncService
  ) {
    void this.restoreSession();
  }

  private async ensureGoogleInitialized(): Promise<void> {
    if (this.initializedGoogle) return;
    await GoogleSignIn.initialize({
      clientId: environment.googleWebClientId,
      scopes: ['openid', 'email', 'profile'],
    });
    this.initializedGoogle = true;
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

  /**
   * Native Capacitor Google Sign-In (never uses signInWithPopup).
   * Returns a verified backend session using the Google ID Token (JWT starting with "ey").
   */
  async signInWithGoogle(): Promise<AuthResponse> {
    try {
      await this.ensureGoogleInitialized();

      const googleUser = await GoogleSignIn.signIn();
      const idToken = googleUser?.idToken;

      if (!idToken || !idToken.startsWith('ey')) {
        throw new Error(
          'Google Sign-In did not return a valid ID token. Verify serverClientId uses your Web Client ID.'
        );
      }

      // Send ONLY the ID token; backend extracts email + sub strictly from verified token claims
      const res = await firstValueFrom(
        this.http.post<AuthResponse>(`${this.apiBase}/auth/google-login`, { idToken })
      );

      await this.persistSession(res);
      return res;
    } catch (err: unknown) {
      throw new Error(this.mapGoogleAuthError(err));
    }
  }

  async logout(): Promise<void> {
    try {
      await GoogleSignIn.signOut();
    } catch {
      // Ignore if signed in via email/password
    }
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

  private mapGoogleAuthError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) {
        return 'Network error while reaching Mizan Health server. Check your internet connection.';
      }
      if (err.status === 429) {
        return 'Too many sign-in attempts. Please wait one minute and try again.';
      }
      return err.error?.error || 'Server rejected Google Sign-In verification.';
    }

    const code = String((err as { code?: string | number })?.code ?? '');
    const msg = String((err as { message?: string })?.message ?? err ?? '');
    const lower = msg.toLowerCase();

    // Android Google Sign-In status codes: 12501 = cancelled, 12500 = config/SHA-1 error, 7 = network
    if (code === '12501' || lower.includes('cancel')) {
      return 'Google Sign-In was cancelled.';
    }
    if (lower.includes('play services') || code === '12502') {
      return 'Google Play Services is unavailable or outdated on this device.';
    }
    if (code === '7' || lower.includes('network')) {
      return 'Network failure during Google Sign-In. Please check Wi-Fi or mobile data.';
    }
    if (code === '10' || code === '12500') {
      return 'Google OAuth configuration error. Confirm Android SHA-1 fingerprint and Web Client ID.';
    }
    return msg || 'Google Sign-In failed.';
  }
}
