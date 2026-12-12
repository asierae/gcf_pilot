import { Component, Input, OnChanges } from '@angular/core';
import { DatePipe, KeyValuePipe, NgTemplateOutlet } from '@angular/common';
import type { ResearchOutput } from '../../models/opportunity-review';
import { narrativeTitles, type FinancingStructure, type NarrativeSection } from '../../models/opportunity-workflow';
import { riskMatrix } from './risk-matrix';
import { committeeBrief } from './committee-brief';

@Component({
  selector: 'app-research-report',
  standalone: true,
  imports: [DatePipe, KeyValuePipe, NgTemplateOutlet],
  templateUrl: './research-report.component.html',
  styleUrls: ['./intake.component.css', './research-report.component.css'],
})
export class ResearchReportComponent implements OnChanges {
  @Input({ required: true }) result!: ResearchOutput;
  @Input() conceptId?: string;
  active = 0;
  readonly narrativeSections = (Object.keys(narrativeTitles) as NarrativeSection[]).map(key=>({key,title:narrativeTitles[key]}));
  readonly tabs = ['Decision','Opportunity','Funding pathways','Evidence gaps','Research log'];
  views: Record<string,number> = {};
  screened = 0;
  priority = 0;
  issues = 0;
  phaseGaps: NonNullable<ResearchOutput['intelligence']>['gaps'][] = [];
  matrices = new Map<string, ReturnType<typeof riskMatrix>>();
  disputed = new Set<string>();
  evidenceLinks = new Map<string,string>();
  brief: ReturnType<typeof committeeBrief> = [];
  readonly structureLabels: Record<FinancingStructure['kind'],string> = {
    blended:'Blended finance hypothesis', preparation:'Preparation sequence',
    risk_cover:'Risk cover hypothesis', debt_equity:'Debt and equity alternative',
  };
  sections: { title: string; count: number | undefined }[] = [];

  ngOnChanges() {
    const info = this.result.intelligence;
    this.brief = committeeBrief(this.result);
    this.phaseGaps = info?.roadmap.map(step => {
      const ids = new Set(step.gap_ids);
      return info.gaps.filter(gap => gap.id && ids.has(gap.id));
    }) ?? [];
    this.views = {};
    const issues = this.result.evidence_checks?.filter(v=>v.outcome!=='supported') ?? [];
    this.issues = issues.length;
    this.disputed = new Set(issues.filter(v=>v.kind==='role' || v.kind==='policy').map(v=>v.concept_id));
    const { findings, market, portfolio, funding } = this.result;
    this.evidenceLinks.clear();
    for (const policy of market?.policies ?? []) this.evidenceLinks.set(policy.id,policy.url);
    for (const term of funding?.criteria ?? []) {
      if (term.id && term.source) this.evidenceLinks.set(term.id,term.source);
    }
    this.matrices = new Map(portfolio?.concepts.map(c => [c.id, riskMatrix(this.result, c)]));
    this.screened = new Set([...(this.result.intelligence?.landscape ?? []),...(funding?.matrix ?? [])].map(r=>r.route)).size;
    this.priority = new Set(funding?.matrix.filter(r=>r.fit==='priority_pathway').map(r=>r.route)).size;
    this.active = this.conceptId && portfolio ? 2 : 0;
    this.sections = [
      { title: 'Institutional findings', count: findings?.length ?? 0 },
      { title: 'Market policies', count: market?.policies.length },
      { title: 'Project concepts', count: portfolio?.concepts.length },
      { title: 'Financing checks', count: funding?.matrix.length },
    ];
  }
}
