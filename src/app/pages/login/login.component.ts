import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink, ActivatedRoute } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { ApiService } from '../../services/api.service';
import { NotificationService } from '../../services/notification.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent implements OnInit {
  loginForm: FormGroup;
  recoveryForm: FormGroup;

  mode: 'login' | 'forgot' = 'login';
  submitting = false;
  recoverySubmitting = false;
  recoverySent = false;
  recoveryError = '';

  constructor(
    private fb: FormBuilder,
    private authService: AuthService,
    private apiService: ApiService,
    private router: Router,
    private route: ActivatedRoute,
    private notificationService: NotificationService
  ) {
    this.loginForm = this.fb.group({
      username: ['', Validators.required],
      password: ['', Validators.required]
    });

    this.recoveryForm = this.fb.group({
      username: ['', Validators.required]
    });
  }

  ngOnInit(): void {
    if (this.authService.isLoggedIn) {
      this.redirectUser();
    }

    // Check if session expired
    this.route.queryParams.subscribe(params => {
      if (params['expired'] === 'true') {
        this.notificationService.warning('Your session has expired. Please sign in again.');
      }
    });
  }

  async onSubmit(): Promise<void> {
    if (!this.loginForm.valid) {
      this.notificationService.warning('Please enter username and password');
      return;
    }

    if (this.submitting) {
      return;
    }

    this.submitting = true;

    try {
      const { username, password } = this.loginForm.value;
      const result = await this.authService.login(username, password);

      if (result.ok) {
        this.notificationService.success('Login successful');
        this.redirectUser();
      } else {
        this.notificationService.error(
          result.message ?? 'Invalid username or password'
        );
      }
    } finally {
      this.submitting = false;
    }
  }

  showForgotPassword(): void {
    const username = this.loginForm.get('username')?.value;
    this.recoveryForm.patchValue({ username: username ?? '' });
    this.recoverySent = false;
    this.recoveryError = '';
    this.mode = 'forgot';
  }

  showLogin(): void {
    this.recoverySent = false;
    this.recoveryError = '';
    this.mode = 'login';
  }

  async onRequestReset(): Promise<void> {
    if (!this.recoveryForm.valid || this.recoverySubmitting) {
      return;
    }

    this.recoverySubmitting = true;
    this.recoverySent = false;
    this.recoveryError = '';

    try {
      await this.apiService.forgotPassword(this.recoveryForm.value.username);
      this.recoverySent = true;
    } catch (error) {
      this.recoveryError =
        error instanceof Error
          ? error.message
          : 'Could not send the reset email. Please try again.';
    } finally {
      this.recoverySubmitting = false;
    }
  }

  private redirectUser(): void {
    void this.router.navigate([this.authService.isExpert ? '/settings/opportunity-reviews' :
      this.authService.isAdmin ? '/dashboard/overview' : '/dashboard/applicant']);
  }
}
