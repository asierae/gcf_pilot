import { Component, EventEmitter, inject, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ResearchOutput } from '../../models/opportunity-review';
import type { ReviewTask } from '../../models/opportunity-workflow';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-validation', standalone: true, imports: [FormsModule], styleUrl: './intake.component.css',
  template: `
    <h3>Expert validation</h3>
    <div role="status">@if (busy || message) { <p class="oi-note">{{ busy ? 'Updating review status…' : message }}</p> }</div>
    @if (state?.task; as task) {
      <strong>{{ statusLabels[task.status] }}</strong>
      @if (task.status === 'information_required') {
        <p>Your review is paused. Answer the question below so the reviewer can continue.</p>
        <blockquote class="oi-question">{{ task.question }}</blockquote>
        <label class="oi-field">Your reply<textarea maxlength="4000" [disabled]="busy" [(ngModel)]="reply"></textarea></label>
        <div class="oi-actions"><button class="primary" [disabled]="busy || !reply.trim()" (click)="send('PATCH',{reply})">Reply to reviewer</button>
          <span>{{ reply.length }} / 4,000 characters</span></div>
      } @else if (task.status !== 'validated') {
        <p>No action needed now. Check back here for questions or the expert assessment.</p>
        <p>Expected timing: {{ state?.eta }}</p>
      }
      @if (task.expert_version; as version) {
        <p>Use expert assessment v{{ version }} for the latest recommendations. The research PDF contains the original AI analysis.</p>
        <div class="oi-actions">
          <button class="primary" (click)="download(version)">Download expert assessment v{{ version }} (PDF)</button>
          <button (click)="download()">Download research PDF</button>
        </div>
      }
      <div class="oi-note">
        <strong>Projects you selected for expert review</strong>
        <ul>@for (id of task.scope.concepts; track id) { <li>{{ titles.get(id) || id }}</li> }</ul>
      </div>
      <details><summary>Review request and messages</summary>
        @if (task.scope.questions) { <p>Your questions: {{ task.scope.questions }}</p> }
        @if (task.attachments.length) {
          <p>Additional documents shared with the reviewer:</p>
          <ul>@for (file of task.attachments; track file.id) { <li>{{ file.name }}</li> }</ul>
        }
        @if (task.fee) { <p>Accepted fee: {{ task.fee }}</p> }
        <ol>@for (e of task.timeline; track $index) { <li>{{ e.created_at }} UTC · {{ e.action === 'in_review' && e.detail ? 'Your reply' : statusLabels[e.action] || e.action.replaceAll('_',' ') }}
          @if (e.detail) { <blockquote class="oi-question">{{ e.detail }}</blockquote> }</li> }</ol>
      </details>
    } @else if (state && output.portfolio?.concepts?.length) {
      <details><summary>Request an expert review (optional)</summary>
        <p>An AVERA reviewer checks your evidence, proposed role, financing conditions and project readiness. This does not submit a funding application.</p>
        <p>Send one request for this report. Choose up to three projects to prioritise. The reviewer will see the full report and any extra documents you attach here.</p>
        <p>Expected timing: {{ state.eta }}</p>
        @if (state.fee) { <p><strong>Review fee: {{ state.fee }}</strong></p> }
        <p role="status">{{ selected.size }} selected · {{ selected.size ? 'Maximum three projects' : 'Choose at least one project' }}</p>
        @for (c of output.portfolio?.concepts; track c.id) {
          <label class="oi-choice"><input type="checkbox" [checked]="selected.has(c.id)" [disabled]="busy || (!selected.has(c.id) && selected.size >= 3)"
            (change)="selected.has(c.id) ? selected.delete(c.id) : selected.add(c.id); confirmed=false">{{ c.title }}</label>
        }
        <label class="oi-field">Questions for the reviewer (optional)<textarea maxlength="4000" [disabled]="busy" [(ngModel)]="questions" (ngModelChange)="confirmed=false"></textarea></label>
        <label class="oi-field">Additional documents (optional) · Up to three PDF, DOCX, XLSX or CSV files, 25 MB each
          <input #files type="file" multiple [disabled]="busy" accept=".csv,.xlsx,.pdf,.docx" (change)="confirmed=false; fileError=checkFiles(files.files)"></label>
        @if (fileError) { <p role="alert">{{ fileError }}</p> }
        <label class="oi-choice"><input type="checkbox" [disabled]="busy" [(ngModel)]="confirmed">I consent to this scope and sharing the selected documents with the assigned AVERA reviewer.
          @if (state.fee) { I accept the fee: {{ state.fee }}. }</label>
        <div class="oi-actions"><button class="primary" [disabled]="busy || !confirmed || !selected.size || !!fileError" (click)="submit(files.files)">Submit for expert validation</button></div>
      </details>
    } @else if (state) {
      <p>Expert validation requires a project concept. Review the evidence gaps before starting a new research revision.</p>
    }
    <div class="oi-actions">
      <button [disabled]="busy" (click)="send()">Refresh validation status</button>
      <button (click)="preview()">Preview AI research PDF</button>
    </div>`,
})
export class ValidationComponent implements OnChanges {
  @Input({ required: true }) id!: string;
  @Input({ required: true }) output!: ResearchOutput;
  @Output() reviewChanged=new EventEmitter<ReviewTask>();
  readonly statusLabels:Record<string,string>={
    requested:'Review requested',assigned:'Reviewer assigned',in_review:'Review in progress',
    information_required:'Reply needed',validated:'Expert assessment ready',
  };
  titles=new Map<string,string>();
  private readonly api = inject(ApiService);
  state?: { task: ReviewTask | null; fee: string | null; eta: string };
  selected = new Set<string>();
  questions = '';
  reply = '';
  message = '';
  confirmed = false;
  busy = false;
  fileError='';
  checkFiles(files: FileList | null) {
    if(!files) return '';
    if(files.length>3) return 'Choose no more than three files.';
    const invalid=Array.from(files).find(f=>!f.size || f.size>25*1024*1024 || !/\.(csv|xlsx|pdf|docx)$/i.test(f.name));
    return invalid ? `Check ${invalid.name}. Select a non-empty PDF, DOCX, XLSX or CSV up to 25 MB.` : '';
  }
  ngOnChanges() {
    this.titles=new Map(this.output.portfolio?.concepts.map(c=>[c.id,c.title]));
    this.state = undefined;
    this.fileError='';
    this.selected.clear();
    this.confirmed = false;
    this.reply = this.questions = '';
    void this.send();
  }
  preview() {
    void this.api.reportFile(this.id,false,undefined,'pdf',true).catch(e => this.message = e.message);
  }
  download(version?:number) {
    void this.api.reportFile(this.id,false,version).catch(e => this.message = e.message);
  }
  submit(files: FileList | null) {
    const form = new FormData();
    for (const id of this.selected) form.append('concepts',id);
    for (const file of Array.from(files ?? [])) form.append('files',file);
    form.set('questions',this.questions);
    form.set('confirmed',String(this.confirmed));
    form.set('fee',this.state?.fee ?? '');
    void this.send('POST',form);
  }
  async send(method = 'GET', body?: object) {
    const id = this.id;
    this.message = '';
    this.busy = true;
    try {
      const state = await this.api.opportunityRequest<typeof this.state>(`reports/${id}/validation`,method,body);
      if (id !== this.id) return;
      if(this.state?.fee!==state?.fee) this.confirmed=false;
      this.state=state;
      if(state?.task) {
        this.reviewChanged.emit(state.task);
        if(method==='PATCH') {
          this.reply='';
          this.message='Reply sent. The reviewer can now continue.';
        } else if(method==='POST') this.message='Review request sent. You can follow its progress here.';
      }
    } catch (e) { if (id === this.id) this.message = e instanceof Error ? e.message : 'Review unavailable.'; }
    finally { if (id === this.id) this.busy = false; }
  }
}
