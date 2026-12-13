import { Component, inject, Injectable, Input, OnChanges } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../services/api.service';

type FormState = 'new' | 'draft' | 'submitted';
interface GcfStatus {
  version: number | null;
  forms: {
    screening: FormState | 'passed' | 'failed';
    accreditation: FormState | 'locked';
    readiness: FormState;
  } | null;
}

// Several concepts can render together. Share only concurrent reads on this page.
@Injectable()
export class GcfFormRequests {
  private readonly api = inject(ApiService);
  private readonly pending = new Map<string, Promise<GcfStatus>>();

  load(id: string) {
    const active = this.pending.get(id);
    if (active) return active;
    const request = this.api.opportunityRequest<GcfStatus>(`reports/${id}/gcf-forms`)
      .finally(() => this.pending.delete(id));
    this.pending.set(id, request);
    return request;
  }
}

@Component({
  selector: 'app-gcf-forms', standalone: true, imports: [RouterLink],
  template: `
    @if (status && status.version === version) {
      <section aria-label="GCF forms for your organisation">
        <strong>GCF · Your organisation’s forms</strong>
        <p>AVERA manages the submission of your project proposal to the GCF on your behalf. Your organisation can use the same forms across projects.</p>
        @if (status.forms; as forms) {
          <div>
            <strong>Institutional accreditation</strong>
            <p>Use this route if your organisation wants to become accredited. You can also explore working with an existing accredited entity.</p>
            @if (forms.accreditation === 'submitted') {
              <p>Accreditation submitted.</p>
            } @else if (forms.screening === 'passed') {
              <p>Pre-screening passed.</p>
              <a routerLink="/stage2">{{ forms.accreditation === 'draft' ? 'Continue' : 'Start' }} Accreditation →</a>
            } @else {
              @if (forms.screening === 'failed') {
                <p>Pre-screening was not passed. Check your dashboard for feedback.</p>
              } @else if (forms.screening === 'submitted') {
                <p>Pre-screening submitted · Awaiting review.</p>
              } @else {
                <a routerLink="/stage1">{{ forms.screening === 'draft' ? 'Continue' : 'Start' }} Pre-screening →</a>
              }
              <p>Accreditation unlocks after you pass Pre-screening.</p>
            }
          </div>
          <div>
            <strong>Readiness · Optional</strong>
            <p>Explore support to strengthen institutional capacity. This is separate from accreditation and project preparation funding.</p>
            @if (forms.readiness === 'submitted') { <p>Readiness submitted.</p> }
            @else { <a routerLink="/readiness">{{ forms.readiness === 'draft' ? 'Continue' : 'Start' }} Readiness →</a> }
          </div>
          <a class="dashboard" routerLink="/dashboard/applicant">View organisation dashboard →</a>
        } @else {
          <p>Contact AVERA to link your account to an organisation before starting these forms.</p>
        }
      </section>
    } @else if (failed) {
      <p role="status">Could not verify the current GCF forms for this report. <button (click)="load()">Check again</button></p>
    }
  `,
  styles: `
    section { margin-top:1rem; padding:1rem; border:1px solid #aacdc6; background:#f6fffc; border-radius:10px; }
    div { border-top:1px solid #c7dfda; margin-top:.85rem; padding-top:.85rem; }
    p { margin:.4rem 0; color:#385263; font-size:.93rem; }
    a { display:inline-block; padding:.65rem .9rem; margin-top:.4rem; border-radius:7px; color:white; background:#086446; font-weight:700; text-decoration:none; }
    a:hover { text-decoration:underline; }
    a.dashboard { color:#07568c; background:transparent; padding-inline:0; text-decoration:underline; }
    @media print { :host { display:none; } }
  `,
})
export class GcfFormsComponent implements OnChanges {
  @Input({required:true}) reportId!: string;
  @Input() version: number | null = null;
  private readonly requests = inject(GcfFormRequests);
  status?: GcfStatus;
  failed = false;

  ngOnChanges() { void this.load(); }

  async load() {
    const id = this.reportId;
    this.status = undefined;
    this.failed = false;
    try {
      const state = await this.requests.load(id);
      if (this.reportId === id) this.status = state;
    } catch {
      if (this.reportId === id) this.failed = true;
    }
  }
}
