import { Component, inject, Input, OnChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { ResearchOutput } from '../../models/opportunity-review';
import type { ReviewTask } from '../../models/opportunity-workflow';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-validation', standalone: true, imports: [FormsModule], styleUrl: './intake.component.css',
  template: `
    <h3>Expert validation</h3>
    <p role="status">{{ message }}</p>
    @if (state?.task; as task) {
      <strong>{{ task.status.replaceAll('_',' ') }}</strong>
      <p>Scope: source claims, institutional fit, financing conditions and readiness. Expected timing: {{ state?.eta }}</p>
      <p>Priorities: {{ task.scope.concepts.join(', ') }} · {{ task.scope.questions }}</p>
      <ol>@for (e of task.timeline; track $index) { <li>{{ e.created_at }} UTC · {{ e.action.replaceAll('_',' ') }}
        @if (e.detail) { <blockquote>{{ e.detail }}</blockquote> }</li> }</ol>
      @if (task.status === 'information_required') {
        <label class="oi-field">Additional information<textarea maxlength="4000" [(ngModel)]="reply"></textarea></label>
        <button [disabled]="busy || !reply.trim()" (click)="send('PATCH',{reply})">Reply to reviewer</button>
      }
      @if (task.expert_version; as version) {
        <div class="oi-actions">
          <button (click)="download()">Download research PDF</button>
          <button class="primary" (click)="download(version)">Download expert assessment v{{ version }} (PDF)</button>
        </div>
      }
    } @else if (state && output.portfolio?.concepts?.length) {
      <details><summary>Submit for expert validation</summary>
        <p>Choose one to three priority concepts. AVERA will review this research edition and the attachments you select. No application is sent to a funder.</p>
        <p role="status">{{ selected.size }} of 3 concepts selected</p>
        @for (c of output.portfolio?.concepts; track c.id) {
          <label class="oi-choice"><input type="checkbox" [checked]="selected.has(c.id)" [disabled]="busy || (!selected.has(c.id) && selected.size >= 3)"
            (change)="selected.has(c.id) ? selected.delete(c.id) : selected.add(c.id); confirmed=false">{{ c.title }}</label>
        }
        <label class="oi-field">Questions for the reviewer (optional)<textarea maxlength="4000" [(ngModel)]="questions" (ngModelChange)="confirmed=false"></textarea></label>
        <label class="oi-field">Up to three additional documents · 25 MB each
          <input #files type="file" multiple accept=".csv,.xlsx,.pdf,.docx" (change)="confirmed=false; fileError=checkFiles(files.files)"></label>
        @if (fileError) { <p role="alert">{{ fileError }}</p> }
        <p>Expected timing: {{ state.eta }}</p>
        <label class="oi-choice"><input type="checkbox" [(ngModel)]="confirmed">I consent to this scope and sharing the selected documents with the assigned AVERA reviewer.
          @if (state.fee) { I accept the fee: {{ state.fee }}. }</label>
        <div class="oi-actions"><button class="primary" [disabled]="busy || !confirmed || !selected.size || !!fileError" (click)="submit(files.files)">Submit for expert validation</button></div>
      </details>
    } @else if (state) {
      <p>Expert validation requires a project concept. Review the evidence gaps before starting a new research revision.</p>
    }
    <div class="oi-actions">
      <button [disabled]="busy" (click)="send()">Refresh validation status</button>
      <button (click)="preview()">Preview printable report</button>
    </div>`,
})
export class ValidationComponent implements OnChanges {
  @Input({ required: true }) id!: string;
  @Input({ required: true }) output!: ResearchOutput;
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
      if (id === this.id) this.state = state;
    } catch (e) { if (id === this.id) this.message = e instanceof Error ? e.message : 'Review unavailable.'; }
    finally { if (id === this.id) this.busy = false; }
  }
}
