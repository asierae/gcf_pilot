import { Component, OnInit, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ResearchEdition } from '../../models/opportunity-review';
import { ApiService } from '../../services/api.service';
import { ValidationComponent } from './validation.component';
import { ResearchReportComponent } from './research-report.component';
import { PathwayFindingsComponent } from './pathway-findings.component';

interface Opportunity {
  id: string;
  assessment_id: string;
  concept_id: string;
  title: string;
  country: string | null;
  generated_at: string | null;
  revision: number;
  current_revision: number;
  expert_version: number | null;
  readiness: string | null;
  decision: string | null;
  coverage: number | null;
  review_status: string | null;
  confidence: number | null;
  final_score: number | null;
  lower_bound: number | null;
  upper_bound: number | null;
}

@Component({
  selector: 'app-my-opportunities',
  standalone: true,
  imports: [DatePipe, RouterLink, TranslatePipe, ResearchReportComponent, PathwayFindingsComponent, ValidationComponent],
  templateUrl: './my-opportunities.component.html',
  styleUrls: ['./intake.component.css', './my-opportunities.component.css'],
})
export class MyOpportunitiesComponent implements OnInit {
  private readonly api = inject(ApiService);
  downloadPdf(_: unknown, id: string, revision: number, review?: { version: number }) {
    void this.api.reportFile(id,false,review?.version).catch(e => this.error = e.message);
  }
  opportunities: Opportunity[] = [];
  selected?: Opportunity;
  edition?: ResearchEdition;
  busy = false;
  error = '';

  ngOnInit() { void this.load(); }

  async load() {
    this.busy = true;
    this.error = '';
    try {
      this.opportunities = await this.api.opportunityRequest<Opportunity[]>('my-opportunities');
    } catch {
      this.error = 'Your opportunities could not be loaded.';
    } finally { this.busy = false; }
  }

  async open(item: Opportunity) {
    this.error = '';
    this.busy = true;
    try {
      const reports = await this.api.opportunityRequest<ResearchEdition[]>(`assessments/${item.assessment_id}/reports`);
      const report = reports.find(r => r.id === item.id && r.revision === item.revision);
      if (!report) throw new Error();
      this.edition = report;
      this.selected = item;
    } catch {
      this.error = 'This report could not be opened. Refresh your opportunities and try again.';
    } finally { this.busy = false; }
  }
}
