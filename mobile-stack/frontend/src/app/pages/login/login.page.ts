import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule],
  templateUrl: './login.page.html',
})
export class LoginPage {
  mode: 'login' | 'register' = 'login';
  name = '';
  email = '';
  password = '';
  loading = false;
  errorMessage: string | null = null;

  constructor(
    private readonly authService: AuthService,
    private readonly router: Router
  ) {}

  async submitEmailAuth(): Promise<void> {
    this.errorMessage = null;
    this.loading = true;
    try {
      if (this.mode === 'register') {
        await this.authService.registerWithEmail({
          email: this.email.trim(),
          password: this.password,
          name: this.name.trim() || 'Mizan User',
        });
      } else {
        await this.authService.loginWithEmail(this.email.trim(), this.password);
      }
      await this.router.navigateByUrl('/tabs/today', { replaceUrl: true });
    } catch (err: unknown) {
      this.errorMessage = err instanceof Error ? err.message : 'Authentication failed.';
    } finally {
      this.loading = false;
    }
  }

  async onGoogleSignIn(): Promise<void> {
    this.errorMessage = null;
    this.loading = true;
    try {
      await this.authService.signInWithGoogle();
      await this.router.navigateByUrl('/tabs/today', { replaceUrl: true });
    } catch (err: unknown) {
      this.errorMessage = err instanceof Error ? err.message : 'Google Sign-In failed.';
    } finally {
      this.loading = false;
    }
  }
}
