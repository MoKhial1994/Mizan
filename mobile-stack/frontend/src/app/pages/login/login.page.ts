import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { LocalAuthService } from '../../services/local-auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule],
  templateUrl: './login.page.html',
})
export class LoginPage implements OnInit {
  pin = '';
  pinRequired = false;
  errorMessage: string | null = null;

  constructor(
    private readonly localAuth: LocalAuthService,
    private readonly router: Router
  ) {}

  async ngOnInit(): Promise<void> {
    this.pinRequired = await this.localAuth.hasLocalPin();
    const alreadyUnlocked = await this.localAuth.restoreLocalSession();
    if (alreadyUnlocked && !this.pinRequired) {
      await this.router.navigateByUrl('/tabs/today', { replaceUrl: true });
    }
  }

  async unlockDeviceApp(): Promise<void> {
    this.errorMessage = null;
    const ok = await this.localAuth.unlockLocally(this.pinRequired ? this.pin : undefined);
    if (!ok) {
      this.errorMessage = 'Incorrect device PIN.';
      return;
    }
    await this.router.navigateByUrl('/tabs/today', { replaceUrl: true });
  }
}
