import { Component, inject, OnInit } from '@angular/core';
import { PercentPipe } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { ApiService } from '../../../services/api.service';
import type { OpportunityAnalytics } from '../../../models/opportunity-analytics';

@Component({
  selector:'app-opportunity-analytics', standalone:true, imports:[TranslatePipe,PercentPipe],
  templateUrl:'./opportunity-analytics.component.html', styleUrl:'./opportunity-analytics.component.css',
})
export class OpportunityAnalyticsComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly periods = [30,90,0];
  readonly sources = ['ai','expert'] as const;
  readonly roles = ['primary','alternative','partner'] as const;
  readonly focus = ['adaptation','mitigation','cross-cutting','unknown'] as const;
  days = 0;
  source: 'ai' | 'expert' = 'ai';
  data?: OpportunityAnalytics;
  busy = false;
  expanded = false;

  ngOnInit() { void this.load(); }

  async load(days = this.days) {
    if (this.busy) return;
    this.busy = true;
    this.days = days;
    this.expanded = false;
    try {
      this.data = await this.api.reviewRequest<OpportunityAnalytics>(`analytics?days=${days}`);
    } catch {
      this.data = undefined;
    } finally { this.busy = false; }
  }
}
