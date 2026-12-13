import { Component, ElementRef, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { ResearchActivityComponent } from './research-activity.component';
import { FormsModule, NgForm } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../services/api.service';
import { PolicySearch, RegistrySource } from '../../models/opportunity-policy';
import { countryLabel } from '../../shared/data/countries';
import { CountrySelectComponent } from '../../shared/components/country-select/country-select.component';
import { OptionSelectComponent } from '../../shared/components/option-select/option-select.component';

function blankSource(): RegistrySource {
  return { country: '', title: '', issuer: '', url: '', section: '', excerpt: '',
    status: 'proposed', effective_from: '', effective_to: '' };
}

@Component({
  selector: 'app-policy-registry',
  standalone: true,
  imports: [FormsModule, CountrySelectComponent, OptionSelectComponent, DatePipe, ResearchActivityComponent],
  templateUrl: './policy-registry.component.html',
  styleUrls: ['./intake.component.css', './policy-registry.component.css'],
})
export class PolicyRegistryComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  @ViewChild('drawer') drawer!: ElementRef<HTMLDialogElement>;
  @ViewChild('editor') editor!: NgForm;
  readonly statuses = ['adopted','proposed','superseded','disputed'].map(value => ({ value, label: value }));
  sources: RegistrySource[] = [];
  sourceQuery='';
  get visibleSources() {
    const term=this.sourceQuery.trim().toLowerCase();
    return this.sources.filter(s=>[s.country,s.title,s.section,s.issuer,s.status].join(' ').toLowerCase().includes(term));
  }
  source = blankSource();
  busy = false;
  message = '';
  country = '';
  search?: PolicySearch;
  searching = false;
  refreshing = false;
  private destroyed = false;
  private poll?: ReturnType<typeof setTimeout>;
  searchMessage = '';

  async checkCountry(country: string, force = false, polling = false) {
    if (this.searching) return;
    clearTimeout(this.poll);
    this.country = country;
    this.searchMessage = '';
    if (!polling) this.search = undefined;
    if (!country) return;
    this.searching = true;
    this.refreshing = force;
    try {
      this.search = await this.api.policySearch(country, force);
      if (this.search.running && !this.destroyed) {
        this.poll = setTimeout(() => void this.checkCountry(country, false, true), 5000);
      } else if (this.search.unavailable) this.searchMessage = 'Search unavailable. See the latest attempt below.';
      else if (force || polling) this.searchMessage = this.search.policies.length ?
        'Search complete. Review the cited passages below.' : 'Search complete. No current priority was verified.';
    } catch (error) {
      this.search = undefined;
      this.searchMessage = error instanceof Error ? error.message : 'Policy search unavailable.';
    } finally { this.searching = this.refreshing = false; }
  }

  ngOnInit() { void this.refresh(); }
  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.poll);
  }
  edit(source?: RegistrySource) {
    this.source = source ? { ...source, country:countryLabel(source.country) } : { ...blankSource(), country: this.country };
    this.editor.resetForm(this.source);
    this.message = '';
    this.drawer.nativeElement.showModal();
    this.drawer.nativeElement.scrollTop = 0;
  }
  async refresh(save = false) {
    if (this.busy) return;
    this.busy = true;
    try {
      this.message = '';
      if (save) {
        await this.api.savePolicySource(this.source);
        this.drawer.nativeElement.close();
        this.message = 'Source saved.';
      }
      this.sources = await this.api.policySources();
    } catch (error) {
      this.message = error instanceof Error ? error.message : 'Registry unavailable.';
    } finally { this.busy = false; }
  }
}
