import { Component, Input } from '@angular/core';
import type { ExpertReview } from '../../models/opportunity-review';

@Component({
  selector: 'app-pathway-findings',
  standalone: true,
  styles: [`
    .oi-change { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr)); gap:12px; }
    .oi-change p { margin:0; padding:12px; background:#f3f7f8; border-radius:8px; white-space:pre-line; overflow-wrap:anywhere; }
    .oi-change strong { display:block; margin-bottom:6px; }
  `],
  template: `
    @if (details?.changes?.length) {
      <details><summary>Assessment-wide changes · {{ details?.changes?.length }}</summary>
        @for (change of details?.changes; track $index) {
          <h4>{{ change.item }}</h4>
          <div class="oi-change">
            <p><strong>Preliminary</strong>{{ change.before || 'Not specified' }}</p>
            <p><strong>Expert assessment</strong>{{ change.after || 'Removed' }}</p>
          </div>
          <p>Reason: {{ change.reason }}</p>
        }
      </details>
    }
    @for (route of details?.routes; track $index) {
      @if (!conceptId || route.concept_id === conceptId) {
      <details><summary>{{ route.concept_id }} · {{ route.route }} · {{ route.designation }}</summary>
        <p>{{ route.fitAction }} · {{ route.conditions }}</p>
        <p>Verification owner: {{ route.owner }} · External confirmation: {{ route.external ? 'Required' : 'Not requested' }}</p>
      </details>
      }
    }
    @for (row of funding?.matrix; track $index) {
      @if (!conceptId || row.concept_id === conceptId) {
      <details><summary>{{ row.title }} · {{ row.route }} · {{ row.fit }}</summary>
        @if (row.exclusion; as exclusion) {
          <p>{{ exclusion.reason }} <a [href]="exclusion.source">{{ exclusion.quote }}</a></p>
        }
        @for (finding of row.findings; track finding.criterion_id) {
          <p>{{ finding.question }} · {{ finding.outcome }} · {{ finding.reason }}</p>
          <blockquote>{{ finding.excerpt }} · {{ finding.evidence_id }}</blockquote>
        }
        @for (question of row.pending; track question) { <p>{{ question }}</p> }
      </details>
      }
    }
  `,
})
export class PathwayFindingsComponent {
  @Input() conceptId?:string;
  @Input() details?: ExpertReview['scoring']['details'];
  @Input() funding?: ExpertReview['scoring']['funding'];
}
