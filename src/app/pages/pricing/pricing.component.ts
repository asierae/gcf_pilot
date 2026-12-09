import { Component, OnDestroy, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BreadcrumbService } from '../../services/breadcrumb.service';

type PricingTab = 'pathways' | 'accreditation' | 'compare';

@Component({
  selector: 'app-pricing',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './pricing.component.html',
  styleUrl: './pricing.component.css',
})
export class PricingComponent implements OnInit, OnDestroy {
  constructor(private breadcrumbService: BreadcrumbService) {}

  ngOnInit(): void {
    this.breadcrumbService.setContext('Plans & Pricing');
  }

  ngOnDestroy(): void {
    this.breadcrumbService.clearContext();
  }

  readonly tabs: { id: PricingTab; label: string }[] = [
    { id: 'pathways', label: 'Service pathways' },
    { id: 'accreditation', label: 'Accreditation packages' },
    { id: 'compare', label: 'Compare services' },
  ];

  activeTab: PricingTab = 'pathways';

  selectTab(tab: PricingTab): void {
    this.activeTab = tab;
  }

  /** Arrow/Home/End navigation for the tablist, mirroring ARIA authoring practices. */
  onTabKeydown(event: KeyboardEvent, index: number): void {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? this.tabs.length - 1
          : (index +
              (event.key === 'ArrowRight' ? 1 : -1) +
              this.tabs.length) %
            this.tabs.length;

    this.activeTab = this.tabs[next].id;
    const tablist = (event.currentTarget as HTMLElement).parentElement;
    tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
}
