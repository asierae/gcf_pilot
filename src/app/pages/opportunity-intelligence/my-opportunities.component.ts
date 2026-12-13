import { Component, OnInit, inject } from '@angular/core';
import { DatePipe, KeyValuePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { ResearchEdition } from '../../models/opportunity-review';
import { ApiService } from '../../services/api.service';
import { ValidationComponent } from './validation.component';
import { ResearchReportComponent } from './research-report.component';
import { PathwayFindingsComponent } from './pathway-findings.component';
import { FundingOptionsComponent } from './funding-options.component';
import { GcfFormRequests } from './gcf-forms.component';
import { projectDescription } from './project-description';

interface Opportunity {
  id: string;
  assessment_id: string;
  concept_id: string;
  title: string;
  activity: string | null;
  beneficiaries: string | null;
  problem_statement: string | null;
  reviewed_activities: string | null;
  description: string;
  country: string | null;
  generated_at: string | null;
  revision: number;
  current_revision: number;
  expert_version: number | null;
  readiness: string | null;
  decision: string | null;
  coverage: number | null;
  review_status: string | null;
  review_priority: number;
  expert_status: string | null;
  unresolved_evidence: number;
  confidence: number | null;
  final_score: number | null;
  lower_bound: number | null;
  upper_bound: number | null;
}

@Component({
  providers: [GcfFormRequests],
  selector: 'app-my-opportunities',
  standalone: true,
  imports: [DatePipe, KeyValuePipe, RouterLink, TranslatePipe, ResearchReportComponent, PathwayFindingsComponent, ValidationComponent, FundingOptionsComponent],
  templateUrl: './my-opportunities.component.html',
  styleUrls: ['./intake.component.css', './my-opportunities.component.css'],
})
export class MyOpportunitiesComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly params = this.route.queryParamMap.pipe(takeUntilDestroyed());
  private request = 0;
  detail = false;
  downloadPdf(_: unknown, id: string, revision: number, review?: { version: number }) {
    void this.api.reportFile(id,false,review?.version).catch(e => this.error = e.message);
  }
  opportunities: Opportunity[] = [];
  query='';
  repliesOnly=false;
  priorityLabel(item: Opportunity) {
    if (item.expert_version) {
      if (this.detail && this.edition?.reviews.at(0)?.version !== item.expert_version) return '';
      if (item.expert_status === 'excluded' || item.expert_status === 'restructure') return '';
      if (item.expert_status === 'recommended') return 'Expert recommendation';
    } else if (item.decision === 'stop' || item.decision === 'restructure') {
      return '';
    } else if (!item.unresolved_evidence && item.final_score != null) {
      if (item.decision === 'advance') return 'AI suggestion · Advance';
      if (item.decision === 'advance_with_conditions') return 'AI suggestion · Advance with conditions';
    }
    return item.review_priority ? 'Your selection for expert review' : '';
  }
  get priorities() {
    return this.opportunities.filter(item => this.priorityLabel(item));
  }
  get visibleOpportunities() {
    if(this.detail) return this.opportunities;
    const term=this.query.trim().toLowerCase();
    return this.opportunities.filter(item=>(!this.repliesOnly || item.review_status==='information_required') &&
      [item.title,item.description,item.country,item.decision,item.readiness].join(' ').replaceAll('_',' ').toLowerCase().includes(term));
  }
  edition?: ResearchEdition;
  busy = false;
  error = '';

  ngOnInit() { this.params.subscribe(() => void this.load()); }

  async load() {
    const request = ++this.request;
    const params = this.route.snapshot.queryParamMap;
    this.detail = params.has('id') || params.has('concept');
    this.opportunities = [];
    this.edition = undefined;
    this.busy = true;
    this.error = '';
    try {
      const rows = await this.api.opportunityRequest<Omit<Opportunity,'description'>[]>('my-opportunities');
      const items = rows.map(row => ({...row, description:projectDescription(row)}));
      if (request !== this.request) return;
      if (!this.detail) {
        this.opportunities = items;
        return;
      }
      // One research edition can contain multiple concepts.
      const item = items.find(row => row.id === params.get('id') && row.concept_id === params.get('concept'));
      if (!item) {
        this.error = 'This opportunity is unavailable. Check the latest assessment or its report history.';
        return;
      }
      const reports = await this.api.opportunityRequest<ResearchEdition[]>(`assessments/${item.assessment_id}/reports`);
      if (request !== this.request) return;
      const report = reports.find(r => r.id === item.id && r.revision === item.revision);
      if (!report) throw new Error();
      this.edition = report;
      this.opportunities = [item];
    } catch {
      if (request === this.request) this.error = this.detail ? 'This report could not be opened.' : 'Your opportunities could not be loaded.';
    } finally { if (request === this.request) this.busy = false; }
  }
}
