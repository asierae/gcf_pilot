import { afterNextRender, Component, ElementRef, Injector, OnInit, inject } from '@angular/core';
import { ResearchReportComponent } from './research-report.component';
import { OptionSelectComponent } from '../../shared/components/option-select/option-select.component';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { claimActions, conceptStatuses, dispositions, ExpertDetails, gateOptions, maturityStates, RouteRule } from '../../models/opportunity-workflow';
import { DimensionOverride, PathwayCheck, pathwayEvidence, ResearchEdition } from '../../models/opportunity-review';
import { PathwayFindingsComponent } from './pathway-findings.component';

@Component({
  selector: 'app-expert-review', standalone: true, imports: [FormsModule, ResearchReportComponent, OptionSelectComponent, PathwayFindingsComponent],
  templateUrl: './expert-review.component.html', styleUrls: ['./intake.component.css', './expert-review.component.css'],
})
export class ExpertReviewComponent implements OnInit {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private focusAfterRender(id:string) {
    afterNextRender(()=>{
      const root=this.host.nativeElement;
      const target=root.querySelector<HTMLElement>(`#${CSS.escape(id)}`) ?? root.querySelector<HTMLElement>('h1');
      target?.focus();
    },{injector:this.injector});
  }
  readonly superadmin = inject(AuthService).currentUserValue?.role === 'superadmin';
  readonly external = inject(AuthService).isExpert;
  readonly decisions = this.options(dispositions);
  readonly actions = this.options(claimActions);
  readonly statuses = this.options(conceptStatuses);
  readonly maturity = this.options(maturityStates);
  readonly gates = Object.entries(gateOptions).map(([key,list]) => ({key,options:this.options(list)}));
  readonly designations = this.options(['Primary','Alternative','Conditional']);
  readonly fitActions = this.options(['Confirm','Downgrade','Exclude']);
  readonly fields = ['role','activities','partners','risks','indicators','blockers','reason'] as const;
  readonly summary = ['scope','conditions','risks','next'] as const;
  readonly ruleLists = ['countries','sectors','counterparties','sizes','maturity'] as const;
  details?: ExpertDetails;
  reviewer = '';
  assigning = '';
  reviewers: {value:string; label:string}[] = [];
  chooseReviewer(id:string, current:string|null) {
    this.reviewer = '';
    if (this.assigning === id) { this.assigning = ''; return; }
    this.assigning = '';
    return this.run(async () => {
      const users = await this.api.reviewRequest<{username:string}[]>('reviewers');
      this.reviewers = users.filter(user => user.username !== current)
        .map(({username}) => ({value: username, label: username}));
      this.assigning = id;
      this.focusAfterRender('oi-reviewer');
    });
  }
  question = '';
  audit: { actor: string; created_at: string; action: string; detail: string }[] = [];
  catalog?: {version:number;routes:RouteRule[]};
  options(values: string[]) { return values.map(value => ({ value, label: value.replaceAll('_',' ') })); }
  downloadPdf(_: unknown, id: string, revision: number, review?: {version:number}) {
    return this.run(() => this.api.reportFile(id,true,review?.version));
  }
  editCatalog(save = false) {
    return this.run(async () => {
      const saved = await this.api.catalog(save ? this.catalog : undefined);
      this.catalog = {version:saved.version,routes:saved.routes ?? this.catalog?.routes ?? []};
      if (save) this.message = 'Taxonomy saved for new analyses.';
    });
  }
  addRule() {
    this.catalog?.routes.unshift({route:'',category:'',operation:'',source:'',countries:[],sectors:[],counterparties:[],sizes:[],maturity:[]});
  }
  split(value:string) { return value.split(',').map(v=>v.trim()).filter(Boolean); }
  attachment(id:string, file:{id:string;name:string}) {
    return this.run(async () => {
      const path = `${id}/files/${file.id}`;
      const {url} = await this.api.reviewRequest<{url:string}>(`${path}/link`,{});
      if (!url.startsWith(`/api/admin/opportunity-reviews/${path}?`)) throw new Error('Invalid attachment URL.');
      await this.api.savePrivateFile(url,file.name);
    });
  }
  transition(id:string, action:string, reviewer = '') {
    return this.run(async () => {
      if (action==='question') await this.saveDraft('request_information');
      await this.api.reviewRequest(`${id}/${action}`,{ reviewer,question:this.question });
      this.queue = await this.api.opportunityReviewQueue();
      this.edition = undefined;
      this.details = undefined;
      this.question = this.reviewer = this.assigning = '';
      if (!reviewer) await this.load(id);
      else this.message = `Review assigned to ${reviewer}.`;
    });
  }
  save(action='save') {
    return this.run(async () => {
      await this.saveDraft(action);
      this.message = 'Private review draft saved.';
    });
  }
  acceptUnflagged() {
    this.details?.claims.forEach((claim,i)=>{
      const finding = this.edition?.output.findings[i];
      if (!claim.action && finding?.origin==='organisation_document' && finding.category!=='unverified_capability' &&
          !this.edition?.output.evidence_checks?.some(v=>v.outcome!=='supported' && v.evidence_ids.includes(finding.source_id)) &&
          !this.edition?.output.intelligence?.flags.some(flag=>flag.includes(finding.source_id))) claim.action='Accept';
    });
    return this.save('accept_unflagged_institutional_claims');
  }
  private async saveDraft(action:string) {
    const edition = this.edition;
    if (!edition || !this.details) return;
    const payload = {details:this.details,decision:this.decision,assessment:this.assessment,rationale:this.rationale,
      overrides:this.overrides,pathway_checks:this.checks};
    const saved = await this.api.opportunityRequest<{revision:number}>(`expert/reviews/${edition.id}`,'PATCH',
      {...payload,action,version:edition.reviews[0]?.version ?? 0,revision:edition.draft?.revision ?? 0});
    edition.draft = {revision:saved.revision,payload};
  }
  designation(id:string,route:string) {
    return this.details?.routes.find(r=>r.concept_id===id && r.route===route);
  }
  setFit(route:ExpertDetails['routes'][number], action:string) {
    route.fitAction = action;
    route.designation = action === 'Exclude' ? 'Excluded' : 'Conditional';
  }
  readonly outcomes = ['Met','Not met'].map(value => ({ value, label: value }));
  private readonly api = inject(ApiService);
  queue: Awaited<ReturnType<ApiService['opportunityReviewQueue']>> = [];
  readonly filters = this.external ? ['All','Waiting for client','Validated'] :
    ['All', 'Unassigned', 'My reviews', 'Waiting for client', 'Validated'];
  filter = 'All';
  search = '';
  readonly steps = ['Request', 'Research', 'Evidence', 'Concepts', 'Financing', 'Assessment'];
  step = 'Request';
  get editable() {
    return this.edition?.task?.status === 'in_review' || this.edition?.task?.status === 'validated';
  }
  filtered(filter: string) {
    return this.queue.filter(item => {
      switch (filter) {
        case 'Unassigned': return item.status === 'requested';
        case 'My reviews': return item.mine && item.status !== 'validated';
        case 'Waiting for client': return item.status === 'information_required';
        case 'Validated': return item.status === 'validated';
        default: return true;
      }
    });
  }
  get visibleQueue() {
    const term = this.search.trim().toLowerCase();
    return this.filtered(this.filter).filter(item =>
      `${item.institution} ${item.country} ${item.assessment_id} ${item.status.replaceAll('_',' ')}`.toLowerCase().includes(term));
  }
  get pendingClaims() { return this.details?.claims.filter(c => !c.action).length ?? 0; }
  back() {
    const id=this.edition?.id;
    this.edition = this.details = undefined;
    this.message = this.question = '';
    void this.refreshQueue().then(()=>this.focusAfterRender(`oi-open-${id}`));
  }
  edition?: ResearchEdition;
  assessment = '';
  rationale = '';
  decision = '';
  message = '';
  busy = false;
  overrides: DimensionOverride[] = [];
  checks: PathwayCheck[] = [];
  readonly scores = ['Unknown','0','25','50','75','100'].map(label => ({ label, value: label === 'Unknown' ? '' : label }));

  setScore(edit: DimensionOverride, value: string) {
    edit.score = value === '' ? null : Number(value);
  }

  passageOptions(edition: ResearchEdition, id: string) {
    return pathwayEvidence(edition.output, id).map((s, i) => ({ value: String(i), label: `${s.id} · ${s.excerpt}` }));
  }

  pathwayCheck(id: string, criterion: string) {
    return this.checks.find(c => c.concept_id === id && c.criterion_id === criterion);
  }
  addCheck(concept_id: string, criterion_id: string) {
    this.checks.push({ concept_id, criterion_id, outcome: 'Met', reason: '', evidence_id: '', excerpt: '' });
  }
  clearCheck(check: PathwayCheck) { this.checks = this.checks.filter(c => c !== check); }
  selectPassage(check: PathwayCheck, index: string) {
    const source = this.edition && index !== '' && pathwayEvidence(this.edition.output, check.concept_id)[Number(index)];
    check.evidence_id = source ? source.id : '';
    check.excerpt = source ? source.excerpt : '';
  }
  passageIndex(check: PathwayCheck) {
    const index = this.edition ? pathwayEvidence(this.edition.output, check.concept_id)
      .findIndex(s => s.id === check.evidence_id && s.excerpt === check.excerpt) : -1;
    return index < 0 ? '' : String(index);
  }

  correction(concept: string, dimension: string) {
    return this.overrides.find(edit => edit.concept_id === concept && edit.dimension === dimension);
  }
  addCorrection(concept_id: string, dimension: string, score: number | null) {
    this.overrides.push({ concept_id, dimension, score, reason: '', evidence_id: '' });
  }
  removeCorrection(edit: DimensionOverride) {
    this.overrides = this.overrides.filter(item => item !== edit);
  }
  evidenceOptions(statementId: string, dimension:string) {
    const output = this.edition?.output;
    const statement = output?.portfolio?.statements.find(item => item.id === statementId);
    if (!statement) return [];
    const sources = [...(output?.portfolio?.capabilities ?? []).filter(item => dimension!=='national_market_alignment' && item.id === statement.capability_id),
      ...(output?.market?.priorities ?? []).filter(item => dimension!=='institutional_fit' && item.id === statement.priority_id)];
    return [{ value: '', label: 'No supporting evidence' }, ...sources.map(s => ({ value: s.id, label: `${s.id} · ${s.excerpt}` }))];
  }

  ngOnInit() { void this.refreshQueue(); }
  refreshQueue() {
    this.assigning = this.reviewer = '';
    return this.run(async () => { this.queue = await this.api.opportunityReviewQueue(); });
  }
  open(id: string) {
    return this.run(async () => {
      await this.load(id);
      this.focusAfterRender('oi-review-heading');
    });
  }
  private async load(id:string) {
      const [edition,audit] = await Promise.all([this.api.opportunityEdition(id),this.api.reviewRequest<typeof this.audit>(`${id}/audit`)]);
      this.edition = edition;
      this.step = 'Request';
      this.audit = audit;
      this.question = '';
      this.details = structuredClone(edition.reviews[0]?.scoring.details ?? {
        claims: edition.output.findings.map(()=>({action:'',note:'',replacement:''})),
        concepts: (edition.output.portfolio?.concepts ?? []).map((c,i)=>({
          id:c.id, rank:i+1,status:'conditional',readiness:c.readiness || 'early_concept',role:c.role ?? '',
          activities:c.activities.join('\n'),partners:c.partner_hypotheses.join('\n'),risks:c.risks.join('\n'),
          indicators:c.indicators?.join('\n') ?? '',blockers:c.missing_evidence.join('\n'),reason:'',
          gates:Object.fromEntries(Object.entries(gateOptions).map(([key,options])=>[key,options[0]])),
        })), routes:[],scope:'',conditions:'',risks:'',next:'',
      });
      this.assessment = this.edition.reviews[0]?.assessment ?? '';
      this.decision = this.edition.reviews[0]?.decision ?? '';
      this.overrides = (this.edition.reviews[0]?.scoring.overrides ?? []).map(edit => ({ ...edit }));
      this.checks = (this.edition.reviews[0]?.scoring.funding?.checks ?? []).map(check => ({ ...check }));
      this.rationale = '';
      if (edition.draft) {
        const draft = edition.draft.payload;
        this.details = draft.details;
        this.assessment = draft.assessment;
        this.decision = draft.decision;
        this.rationale = draft.rationale;
        this.overrides = draft.overrides;
        this.checks = draft.pathway_checks;
      }
      if (this.details) this.details.evidence_notes ??= {};
      for (const row of edition.output.funding?.matrix ?? []) {
        const excluded = !!row.exclusion || ['excluded_by_user','not_applicable'].includes(row.fit);
        const saved = this.designation(row.concept_id,row.route);
        if (!saved) this.details?.routes.push({concept_id:row.concept_id,route:row.route,
          fitAction:excluded ? 'Exclude' : '',designation:excluded ? 'Excluded' : 'Conditional',
          conditions:row.exclusion?.reason ?? '',owner:'',external:!excluded});
        else if (excluded) this.setFit(saved,'Exclude');
      }
  }
  publish() {
    const edition = this.edition;
    const details = this.details;
    if (!edition || !details) return;
    return this.run(async () => {
      await this.api.publishOpportunityReview(edition.id, { details, draftRevision:edition.draft?.revision ?? 0, version: edition.reviews[0]?.version ?? 0,
        assessment: this.assessment, decision: this.decision, rationale: this.rationale, overrides: this.overrides, pathway_checks: this.checks });
      await this.load(edition.id);
      this.queue = await this.api.opportunityReviewQueue();
      this.rationale = '';
      this.message = 'Assessment published to the applicant.';
    });
  }
  private async run(action: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.message = '';
    try { await action(); }
    catch (error) { this.message = error instanceof Error ? error.message : 'Review unavailable.'; }
    finally { this.busy = false; }
  }
}
