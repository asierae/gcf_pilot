import { Component, inject, Input, OnChanges } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';

const reviewFilters = {
  total: 'All', unassigned: 'Unassigned', active: 'Active',
  waiting: 'Waiting for client', validated: 'Validated',
};
const applicantMetrics = ['assessments','running','projects','pending','replies','validated'];

@Component({
  selector: 'app-opportunity-summary', standalone: true, imports: [RouterLink, TranslatePipe],
  template: `
    <section aria-labelledby="oi-summary-title">
      <header>
        <h2 id="oi-summary-title">{{ 'NAV.AI_PROJECT_IDEA_TOOL' | translate }}</h2>
        @if (admin) {
          <a [routerLink]="queue">{{ 'NAV.EXPERT_REVIEWS' | translate }} →</a>
        } @else {
          <a routerLink="/opportunity-intelligence">{{ 'OI_SUMMARY.open' | translate }} →</a>
        }
      </header>
      @if (admin) {
        <p>{{ (superadmin ? 'OI_SUMMARY.global' : 'OI_SUMMARY.scoped') | translate }}</p>
      }
      @if (failed) {
        <p role="status">{{ 'OI_SUMMARY.error' | translate }}
          <button type="button" (click)="load()">{{ 'DASHBOARD.RETRY' | translate }}</button>
        </p>
      } @else if (counts) {
        <div class="oi-metrics">
          @for (key of keys; track key) {
            <a [routerLink]="admin ? queue : key === 'projects' ? '/my/opportunities' : '/opportunity-intelligence'"
               [queryParams]="admin ? {filter: filters[key]} : null"
               [class.oi-attention]="counts[key] > 0 && (key === 'unassigned' || key === 'replies')">
              <span>{{ ('OI_SUMMARY.' + key) | translate }}</span>
              <strong>{{ counts[key] }}</strong>
            </a>
          }
        </div>
      } @else { <p role="status">{{ 'DASHBOARD.REFRESHING' | translate }}</p> }
    </section>
  `,
  styles: `
    :host { display:block; margin-bottom:1.25rem; position:relative; }
    section { padding:1rem; border:1px solid var(--app-line); border-radius:var(--app-radius); background:var(--app-surface-strong); }
    header { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:.6rem; }
    h2 { font-size:1.05rem; margin:0; color:var(--app-text-strong); }
    p { margin:.5rem 0 0; color:var(--app-muted); font-size:.88rem; }
    a,button { color:var(--app-accent); font-weight:600; font-size:.88rem; }
    button { border:0; background:none; cursor:pointer; text-decoration:underline; }
    .oi-metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,135px),1fr)); gap:.55rem; margin-top:.85rem; }
    .oi-metrics a { display:flex; flex-direction:column; justify-content:space-between; gap:.5rem; border-radius:10px; padding:.75rem; border:1px solid var(--app-line); text-decoration:none; color:var(--app-text); overflow-wrap:anywhere; }
    .oi-metrics strong { font-size:1.4rem; color:var(--app-text-strong); }
    .oi-metrics a:hover,.oi-metrics a:focus-visible,.oi-metrics .oi-attention { border-color:var(--app-accent); }
    .oi-attention strong { color:var(--app-accent); }
    @media(max-width:600px) { .oi-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  `,
})
export class OpportunitySummaryComponent implements OnChanges {
  @Input() admin = false;
  @Input() refresh = 0;
  private readonly api = inject(ApiService);
  readonly superadmin = inject(AuthService).currentUserValue?.role === 'superadmin';
  readonly queue = '/settings/opportunity-reviews';
  readonly filters: Record<string,string> = reviewFilters;
  keys: string[] = [];
  counts?: Record<string,number>;
  failed = false;
  private request = 0;

  ngOnChanges() { void this.load(); }

  async load() {
    const request = ++this.request;
    this.keys = this.admin ? Object.keys(reviewFilters) : applicantMetrics;
    this.failed = false;
    this.counts = undefined;
    try {
      const counts = this.admin ? await this.api.reviewRequest<Record<string,number>>('dashboard')
        : await this.api.opportunityRequest<Record<string,number>>('dashboard');
      if (request !== this.request) return;
      if (this.keys.every(key => Number.isInteger(counts[key]))) this.counts = counts;
      else this.failed = true;
    } catch {
      if (request === this.request) this.failed = true;
    }
  }
}
