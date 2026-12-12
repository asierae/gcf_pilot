import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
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
  imports: [FormsModule, CountrySelectComponent, OptionSelectComponent, DatePipe],
  templateUrl: './policy-registry.component.html',
  styleUrl: './intake.component.css',
})
export class PolicyRegistryComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly statuses = ['adopted','proposed','superseded','disputed'].map(value => ({ value, label: value }));
  sources: RegistrySource[] = [];
  source = blankSource();
  busy = false;
  message = '';
  country = '';
  search?: PolicySearch;
  searching = false;
  searchMessage = '';

  async checkCountry(country: string, force = false) {
    if (this.searching) return;
    this.country = country;
    this.searchMessage = '';
    this.search = undefined;
    if (!country) return;
    this.searching = true;
    try {
      this.search = await this.api.policySearch(country, force);
      if (this.search.unavailable) this.searchMessage = 'Search unavailable. See the latest attempt below.';
      else if (force) this.searchMessage = this.search.policies.length ?
        'Search complete. Review the cited passages below.' : 'Search complete. No current priority was verified.';
    } catch (error) {
      this.searchMessage = error instanceof Error ? error.message : 'Policy search unavailable.';
    } finally { this.searching = false; }
  }

  ngOnInit() { void this.refresh(); }
  edit(source?: RegistrySource) {
    this.source = source ? { ...source, country:countryLabel(source.country) } : blankSource();
    this.message = '';
  }
  async refresh(save = false) {
    if (this.busy) return;
    this.busy = true;
    try {
      const id = save ? (await this.api.savePolicySource(this.source)).id : this.source.id;
      this.sources = await this.api.policySources();
      this.edit(this.sources.find(item => item.id === id));
      if (save) this.message = 'Source saved.';
    } catch (error) {
      this.message = error instanceof Error ? error.message : 'Registry unavailable.';
    } finally { this.busy = false; }
  }
}
