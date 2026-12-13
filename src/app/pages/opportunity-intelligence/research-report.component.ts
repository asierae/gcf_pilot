import { Component, Input, OnChanges } from '@angular/core';
import { DatePipe, KeyValuePipe, NgTemplateOutlet } from '@angular/common';
import type { ResearchOutput } from '../../models/opportunity-review';
import { narrativeTitles, type FinancingStructure, type NarrativeSection } from '../../models/opportunity-workflow';
import { riskMatrix } from './risk-matrix';
import { committeeBrief } from './committee-brief';
import { FundingOptionsComponent } from './funding-options.component';
import { projectDescription } from './project-description';

@Component({
  selector: 'app-research-report',
  standalone: true,
  imports: [DatePipe, KeyValuePipe, NgTemplateOutlet, FundingOptionsComponent],
  templateUrl: './research-report.component.html',
  styleUrls: ['./intake.component.css', './research-report.component.css'],
})
export class ResearchReportComponent implements OnChanges {
  @Input({ required: true }) result!: ResearchOutput;
  @Input() conceptId?: string;
  @Input() applicantReportId?: string;
  active = 0;
  readonly projectDescription = projectDescription;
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
  studies = new Map<string,NonNullable<NonNullable<ResearchOutput['funding']>['research']>[number]>();
  completeStudies = 0;
  routeQuery = '';
  routeFilter='All';
  readonly routeFilters=['All','Shortlisted','Pending checks','Complementary','Excluded'];
  get visibleRoutes() {
    const info=this.result.intelligence;
    const query=this.routeQuery.trim().toLowerCase();
    return info?.landscape.filter(row=>{
      const study=this.studies.get(row.route);
      if(query && ![row.route,row.category,row.source,study?.purpose,row.filters['instrument']].join(' ').toLowerCase().includes(query)) return false;
      switch(this.routeFilter) {
        case 'Shortlisted': return info.shortlisted?.includes(row.route);
        case 'Pending checks': return study && study.outstanding.length>0;
        case 'Complementary': return study?.mode==='partner';
        case 'Excluded': return study?.mode==='restricted' || ['excluded_by_user','not_applicable','Excluded for target country'].includes(row.fit);
        default: return true;
      }
    }) ?? [];
  }
  brief: ReturnType<typeof committeeBrief> = [];
  byConcept = new Map<string,ReturnType<typeof committeeBrief>[number]>();
  documents = new Map<string,string>();
  readonly structureLabels: Record<FinancingStructure['kind'],string> = {
    blended:'Blended finance hypothesis', preparation:'Preparation sequence',
    risk_cover:'Risk cover hypothesis', debt_equity:'Debt and equity alternative',
  };
  sections: { title: string; count: number | undefined }[] = [];

  ngOnChanges() {
    const info = this.result.intelligence;
    this.brief = committeeBrief(this.result);
    this.byConcept=new Map(this.brief.map(row=>[row.id,row]));
    this.documents=new Map(this.result.document_sources?.map(d=>[d.id,`${d.name} · ${d.section}`]));
    this.phaseGaps = info?.roadmap.map(step => {
      const ids = new Set(step.gap_ids);
      return info.gaps.filter(gap => gap.id && ids.has(gap.id));
    }) ?? [];
    this.views = {};
    const issues = this.result.evidence_checks?.filter(v=>v.outcome!=='supported') ?? [];
    this.issues = issues.length;
    this.disputed = new Set(issues.filter(v=>v.kind==='role' || v.kind==='policy').map(v=>v.concept_id));
    const { findings, market, portfolio, funding } = this.result;
    this.routeQuery='';
    this.routeFilter='All';
    this.studies=new Map(funding?.research?.map(study=>[study.route,study]));
    this.completeStudies=funding?.research?.filter(s=>s.matches.length===s.expected).length ?? 0;
    this.evidenceLinks.clear();
    for (const policy of market?.policies ?? []) this.evidenceLinks.set(policy.id,policy.url);
    for (const term of funding?.criteria ?? []) {
      if (term.id && term.source) this.evidenceLinks.set(term.id,term.source);
    }
    this.matrices = new Map(portfolio?.concepts.map(c => [c.id, riskMatrix(this.result, c)]));
    this.screened = new Set([...(this.result.intelligence?.landscape ?? []),...(funding?.matrix ?? [])].map(r=>r.route)).size;
    this.priority = new Set(this.brief.flatMap(row=>row.priorityRoutes)).size;
    this.active = this.conceptId && portfolio ? 2 : 0;
    this.sections = [
      { title: 'Institutional findings', count: findings?.length ?? 0 },
      { title: 'Market policies', count: market?.policies.length },
      { title: 'Project concepts', count: portfolio?.concepts.length },
      { title: 'Financing checks', count: funding?.matrix.length },
    ];
  }
}
