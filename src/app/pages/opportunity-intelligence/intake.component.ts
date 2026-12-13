import { Component, ElementRef, inject, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { DatePipe, DecimalPipe, KeyValuePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CountrySelectComponent } from '../../shared/components/country-select/country-select.component';
import { OptionSelectComponent } from '../../shared/components/option-select/option-select.component';
import { COUNTRY_NAMES } from '../../shared/data/countries';
import { ResearchReportComponent } from './research-report.component';
import { ResearchActivityComponent } from './research-activity.component';
import { PathwayFindingsComponent } from './pathway-findings.component';
import { FundingOptionsComponent } from './funding-options.component';
import { GcfFormRequests } from './gcf-forms.component';
import { projectDescription } from './project-description';
import { ApiService } from '../../services/api.service';
import { ValidationComponent } from './validation.component';
import { stageNames, Progress, ReviewTask } from '../../models/opportunity-workflow';
import type { ResearchOutput } from '../../models/opportunity-review';
import { applies, intakeError, intakeSteps, IntakeDocument, IntakeDraft, IntakeField, LocalReading } from '../../models/opportunity-intake';

interface Prefill {
  assigned: boolean;
  inbox: { status:string; assessment_id:string; revision:number; id:string; updated_at:string; expert_version:number|null; institution:string|null; market:string|null }[];
  drafts: { id: string; updated_at: string; target: string | null; institution: string | null;
    mode: string | null; status: InstitutionalResearch['status'] | ReviewTask['status'] | 'draft' | 'ready' }[];
}
interface InstitutionalResearch {
  progress?: Progress;
  id: string;
  retry_at?: string | null;
  phase?: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  error?: string;
  result?: ResearchOutput;
}

@Component({
  providers: [GcfFormRequests],
  selector: 'app-opportunity-intake',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe, KeyValuePipe, ValidationComponent, RouterLink, PathwayFindingsComponent, FundingOptionsComponent, CountrySelectComponent, OptionSelectComponent, ResearchReportComponent, ResearchActivityComponent],
  templateUrl: './intake.component.html',
  styleUrls: ['./intake.component.css', './assessment-workspace.css'],
})
export class IntakeComponent implements OnInit, OnDestroy {
  readonly stages = stageNames;
  readonly outputs = ['Research progress','AI research report','Preview and export','Expert validation'];
  outputStep = 0;
  preview?: SafeResourceUrl;
  private previewUrl?: string;
  private readonly sanitizer = inject(DomSanitizer);
  private clearPreview() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = this.preview = undefined;
  }
  async showOutput(index: number) {
    this.outputStep = index;
    this.revealStep();
    this.clearPreview();
    const id = this.research?.id;
    if (index !== 2 || !id) return;
    await this.perform(async () => {
      const pdf = await this.api.researchPreview(id);
      if (this.destroyed || this.research?.id !== id || this.outputStep !== 2) return;
      this.previewUrl = URL.createObjectURL(pdf);
      this.preview = this.sanitizer.bypassSecurityTrustResourceUrl(this.previewUrl);
    });
  }
  downloadPdf(_: ResearchOutput, id: string, revision: number, review?: { version: number }, format = 'pdf') {
    this.downloadEdition(id,review?.version,format);
  }
  downloadEdition(id:string,version?:number,format='pdf') {
    void this.api.reportFile(id,false,version,format).catch(e => this.message = e.message);
  }
  private readonly api = inject(ApiService);
  readonly steps = ['Institution and evidence', 'Market and role', 'Opportunity scope', 'Confirm evidence'];
  readonly fields = intakeSteps;
  readonly options = Object.fromEntries(intakeSteps.flat().map(f =>
    [f.key, (f.options ?? []).map(value => ({ value, label: value }))]));
  readonly statuses = { draft: 'Draft', ready: 'Ready to start', queued: 'Queued', running: 'In progress', completed: 'Report ready', failed: 'Failed',
    requested: 'Expert requested', assigned: 'Reviewer assigned', in_review: 'In review', information_required: 'Reply needed', validated: 'Expert report ready' };
  readonly actions:Record<keyof typeof this.statuses,string>={
    draft:'Continue assessment',ready:'Start research',queued:'Check progress',running:'Check progress',
    completed:'View results',failed:'See recovery steps',requested:'View request',assigned:'View request',
    in_review:'View review status',information_required:'Answer reviewer',validated:'Read assessment',
  };
  query = '';
  region = false;
  private otherTarget='';
  switchTarget() {
    const previous=String(this.draft?.fields['target'] ?? '');
    this.region=!this.region;
    this.edit('target',this.otherTarget);
    this.otherTarget=previous;
    requestAnimationFrame(()=>document.getElementById('oi-target')?.focus());
  }
  invalidKey = '';
  dirty = false;

  get assessments() {
    const query = this.query.trim().toLowerCase();
    return this.prefill?.drafts.filter(row => [row.target, row.institution, row.mode, this.statuses[row.status]]
      .some(value => value?.toLowerCase().includes(query))) ?? [];
  }

  backToList() {
    if (!this.dirty || window.confirm('Leave without saving your changes?')) void this.load();
  }

  goTo(index: number) {
    this.localReadings=[];
    this.scanStatus='';
    this.step = index;
    this.invalidKey = '';
    this.message = '';
    this.revealStep();
  }
  private revealStep(focus=true) {
    requestAnimationFrame(()=>{
      if(this.destroyed) return;
      const current=document.querySelector<HTMLElement>('app-opportunity-intake .oi-steps [aria-current]');
      if(focus) {
        document.getElementById('oi-step-title')?.focus({preventScroll:true});
        window.scrollTo({top:0});
      }
      if(current && current.parentElement && current.parentElement.scrollWidth>current.parentElement.clientWidth) {
        const nav=current.parentElement;
        nav.scrollLeft+=current.getBoundingClientRect().left-nav.getBoundingClientRect().left-(nav.clientWidth-current.offsetWidth)/2;
      }
    });
  }
  get requiredFields() {
    const values=this.draft?.fields ?? {};
    return (this.fields[this.step] ?? []).filter(f=>applies(f,values) &&
      (f.required || (f.key==='idea' && values['mode']==='Focused Opportunity Assessment')));
  }
  get completedFields() {
    const values=this.draft?.fields ?? {};
    return this.requiredFields.filter(f=>!intakeError(f,values[f.key],values,true)).length;
  }
  readonly groups:Record<string,string>={
    mandate:'Experience and capabilities',size:'Project scale and timing',relationships:'Partnerships and constraints',
    sectors:'Research priorities',contribution:'Resources for preparation',
  };
  readonly hints:Record<string,string>={
    country:'Where is your institution based? You will choose the project location in the next step.',
    target:'Choose one country for automatic checks of national policies and comparable projects.',
    size:'Estimate the total cost of the project, not the amount you want to borrow. Choose Unknown if you are unsure.',
    contribution:'Estimate what your institution could contribute. This is not a commitment.',
    focus:'Adaptation reduces climate risks. Mitigation reduces emissions. Cross-cutting projects address both.',
    mandate:'Describe a completed project, your role and the results. Select a document below that supports this experience.',
    relationships:'Name the parties and describe what you have done together. Distinguish discussions from signed agreements.',
    constraints:'Include any limits on where you can operate, borrow or invest.',
    excluded:'Select only routes you want to rule out. Leave blank to keep all routes in scope.',
    sectors:'Choose any that apply, or leave blank for a broader search.',
    idea:'Describe the problem, location, people affected and any work already completed.',
  };
  readonly applies = applies;
  readonly projectDescription = projectDescription;
  displayValue(value?:string|string[]) {
    return (Array.isArray(value) ? value.join(', ') : value) || 'Not specified';
  }
  prefill?: Prefill;
  draft?: IntakeDraft;
  step = 0;
  busy = false;
  confirmed = false;
  localReadings:LocalReading[]=[];
  scanStatus='';
  scanLanguage='English';
  readonly languages:Record<string,string>={English:'eng',Español:'spa',Français:'fra','العربية':'ara','Русский':'rus','简体中文':'chi_sim','Tiếng Việt':'vie'};
  readonly scanLanguages=Object.keys(this.languages).map(label=>({label,value:label}));
  get sampledDocuments() {
    const draft=this.draft;
    if (!draft) return [];
    return [...new Set(draft.selected)].map(id=>draft.documents.find(d=>d.id===id))
      .filter((d):d is IntakeDocument=>!!d && /\.(pdf|docx|xlsx|csv)$/i.test(d.name)).slice(0,4);
  }
  get localPdfs() {
    return this.sampledDocuments.filter(d=>d.assessmentUpload && /\.pdf$/i.test(d.name) && d.size<=8*1024*1024);
  }
  get readableSampleCount() {
    return this.sampledDocuments.filter(doc=>doc.size<=8*1024*1024 || /\.csv$/i.test(doc.name)).length;
  }

  async localScan() {
    const draft=this.draft;
    if (!draft || draft.consent_at) return;
    await this.perform(async()=>{
      this.localReadings=[];
      this.scanStatus='Loading the local reader…';
      this.confirmed=false;
      draft.scanConsent=draft.visualConsent=false;
      try {
        const {readScans}=await import('./local-ocr');
        const files=[];
        for (const doc of this.localPdfs) files.push({id:doc.id,pdf:await this.api.downloadOpportunityEvidence(draft.id,doc.id)});
        this.localReadings=await readScans(files,this.languages[this.scanLanguage],status=>this.scanStatus=status,()=>this.destroyed);
        this.scanStatus=this.localReadings.length?'Check each page before confirming. Remove any inaccurate transcripts.':
          'No readable scans found. Searchable pages are handled automatically.';
      } catch {
        this.scanStatus='Local reading failed. Try a smaller, unlocked PDF or supply a searchable copy.';
      }
    });
  }
  message = '';
  research: InstitutionalResearch | null = null;
  statusUnavailable = false;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private readonly host=inject(ElementRef<HTMLElement>);
  private headerObserver?:ResizeObserver;

  ngOnDestroy() {
    this.clearPreview();
    this.destroyed = true;
    this.headerObserver?.disconnect();
    clearTimeout(this.refreshTimer);
  }

  ngOnInit() {
    const header=document.querySelector<HTMLElement>('.layout-header');
    if(header) {
      this.headerObserver=new ResizeObserver(()=>{
        this.host.nativeElement.style.setProperty('--oi-header-height',`${header.offsetHeight}px`);
      });
      this.headerObserver.observe(header);
    }
    void this.load();
  }

  editions: import('../../models/opportunity-review').ResearchEdition[] = [];
  latestReportId?: string;

  async openNotice(assessment:string,id:string) {
    await this.open(assessment);
    if (this.draft?.id !== assessment) return;
    if (this.research?.id === id) {
      await this.showOutput(3);
      if(this.prefill?.inbox.find(item=>item.id===id)?.status==='information_required') return;
    }
    await this.loadReports(id);
    this.editions = this.editions.filter(item=>item.id===id);
  }

  async loadReports(focusId?:string) {
    const id = this.draft?.id;
    if (!id) return;
    await this.perform(async () => {
      const reports = await this.api.opportunityRequest<typeof this.editions>(`assessments/${id}/reports`);
      if (this.draft?.id === id) {
        this.latestReportId = reports[0]?.id;
        this.editions = reports;
        if (!reports.length) this.message = 'No reports have been published for this assessment.';
        else requestAnimationFrame(()=>{
          const title=document.getElementById(`oi-history-${focusId ?? reports[0].id}`);
          if(!title) return;
          title.closest('details')?.setAttribute('open','');
          title.focus({preventScroll:true});
          title.scrollIntoView({block:'center'});
        });
      }
    });
  }

  exportPdf() {
    if (this.research?.result && this.draft) this.downloadPdf(this.research.result, this.research.id, this.draft.revision);
  }

  exportResearch() {
    if (!this.research?.result || !this.draft) return;
    this.downloadPdf(this.research.result,this.research.id,this.draft.revision,undefined,'json');
  }

  async load() {
    this.clearPreview();
    await this.perform(async () => {
      this.prefill = await this.api.opportunityRequest<Prefill>('prefill');
      this.draft = undefined;
      this.research = null;
      clearTimeout(this.refreshTimer);
    });
  }

  async open(id?: string) {
    this.statusUnavailable = false;
    this.outputStep = 0;
    this.editions = [];
    await this.perform(async () => {
      this.draft = id ? await this.api.opportunityRequest<IntakeDraft>(`assessments/${id}`) :
        await this.api.opportunityRequest<IntakeDraft>('assessments', 'POST');
      this.confirmed = !!this.draft.consent_at;
      this.dirty = false;
      const target = String(this.draft.fields['target'] ?? '');
      this.otherTarget='';
      this.region = !!target && !COUNTRY_NAMES.includes(target);
      this.goTo(this.confirmed ? 3 : 0);
      this.research = null;
      if (this.confirmed) {
        const status=this.prefill?.drafts.find(item=>item.id===id)?.status;
        await this.refreshResearch(!!status && ['requested','assigned','in_review','information_required','validated'].includes(status));
      }
    });
  }

  edit(key: string, value: string | string[]) {
    if (!this.draft) return;
    this.dirty = true;
    if(this.message==='Draft saved.') this.message='';
    if (this.invalidKey === key) { this.invalidKey = ''; this.message = ''; }
    this.draft.fields[key] = value;
    this.draft.origins[key] = 'user_input';
    this.confirmed = false;
  }

  toggle(field: IntakeField, option: string, checked: boolean) {
    const values = this.draft?.fields[field.key];
    this.edit(field.key, this.selection(Array.isArray(values) ? values : [], option, checked));
  }

  selection(values: string[], option: string, checked: boolean) {
    return checked ? [...new Set([...values, option])] : values.filter(value => value !== option);
  }

  async save(advance = false) {
    const draft = this.draft;
    if (!draft) return;
    const invalid = (this.fields[this.step] ?? []).find(field => applies(field, draft.fields) &&
      intakeError(field, draft.fields[field.key], draft.fields, advance));
    if (invalid) {
      this.invalidKey = invalid.key;
      this.message = `Please check: ${invalid.label}.`;
      requestAnimationFrame(() => {
        if (this.invalidKey === invalid.key) document.getElementById(`oi-${invalid.key}`)?.focus();
      });
      return;
    }
    await this.perform(async () => {
      this.draft = await this.api.opportunityRequest<IntakeDraft>(`assessments/${draft.id}`, 'PATCH',
        { revision: draft.revision, fields: draft.fields, selected: draft.selected });
      this.confirmed = false;
      this.research = null;
      this.statusUnavailable = false;
      this.outputStep = 0;
      this.clearPreview();
      this.dirty = false;
      if (advance) this.goTo(this.step + 1);
      this.message = 'Draft saved.';
    });
  }

  async consent() {
    const draft = this.draft;
    if (!draft || !this.confirmed) return;
    await this.perform(async () => {
      this.draft = await this.api.opportunityRequest<IntakeDraft>(`assessments/${draft.id}/consent`, 'POST',
        { confirmed: true, revision: draft.revision,scanConsent:draft.scanAvailable && draft.scanConsent===true,
          visualConsent:draft.visualAvailable && draft.visualConsent===true,localReadings:this.localReadings });
      this.localReadings=[];
      this.scanStatus='';
      this.message = 'Consent saved. Select “Start opportunity research” to begin.';
      this.revealStep();
    });
  }

  async startResearch() {
    const draft = this.draft;
    if (!draft?.consent_at) return;
    await this.perform(async () => {
      this.research = await this.api.opportunityRequest<InstitutionalResearch>(`assessments/${draft.id}/run-ai`, 'POST');
      await this.refreshResearch();
    });
  }

  async refreshResearch(preferReview=false) {
    clearTimeout(this.refreshTimer);
    const draft = this.draft;
    if (!draft?.consent_at || this.destroyed) return;
    try {
      const state = await this.api.opportunityRequest<InstitutionalResearch | null>(`assessments/${draft.id}/research`);
      if (this.destroyed || draft !== this.draft || !draft.consent_at) return;
      if (state?.result && !this.research?.result) {
        this.outputStep = preferReview ? 3 : 1;
        this.revealStep(false);
      }
      this.statusUnavailable = false;
      this.research = state;
      if (state?.status === 'queued' || state?.status === 'running') {
        this.refreshTimer = setTimeout(() => void this.refreshResearch(), 5000);
      }
    } catch {
      if (this.destroyed || draft !== this.draft) return;
      this.statusUnavailable = true;
      this.message = 'Research status could not be loaded. Refresh the status to try again.';
    }
  }

  async upload(input: HTMLInputElement) {
    const draft = this.draft;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!draft || !files.length) return;
    await this.perform(async () => {
      for (const file of files) {
        if (!file.size || file.size > 25 * 1024 * 1024 || !/\.(pdf|docx|xlsx|csv)$/i.test(file.name)) {
          throw new Error(`Cannot upload ${file.name}. Choose a non-empty PDF, DOCX, XLSX or CSV up to 25 MB.`);
        }
        const result = await this.api.uploadOpportunityEvidence<{ document: IntakeDocument; revision: number }>(
          draft.id, draft.revision, file);
        draft.documents.push(result.document);
        draft.revision = result.revision;
        draft.consent_at = null;
        draft.scanConsent=false;
        this.confirmed = false;
      }
      this.message = 'Upload complete. Select the documents you authorise for research.';
    });
  }

  async download(doc: IntakeDocument) {
    const draft = this.draft;
    if (!draft) return;
    await this.perform(async () => {
      const blob = await this.api.downloadOpportunityEvidence(draft.id, doc.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  async remove(doc: IntakeDocument) {
    const draft = this.draft;
    if (!draft || !window.confirm(`Permanently remove ${doc.name} from this assessment?`)) return;
    await this.perform(async () => {
      const { revision } = await this.api.opportunityRequest<{ revision: number }>(
        `assessments/${draft.id}/files/${doc.id}`, 'DELETE', { revision: draft.revision });
      draft.documents = draft.documents.filter(item => item.id !== doc.id);
      draft.selected = draft.selected.filter(id => id !== doc.id);
      draft.revision = revision;
      draft.consent_at = null;
      draft.scanConsent=false;
      this.confirmed = false;
      this.message = 'Assessment file removed.';
    });
  }

  private async perform(action: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.message = '';
    try { await action(); } catch (error) {
      this.message = error instanceof Error ? error.message : 'The assessment could not be loaded.';
    } finally { this.busy = false; }
  }
}
