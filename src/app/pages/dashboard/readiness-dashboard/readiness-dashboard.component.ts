import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ApiService,
  ReadinessSubmissionSummary,
} from '../../../services/api.service';
import { BreadcrumbService } from '../../../services/breadcrumb.service';
import { NotificationService } from '../../../services/notification.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DatePickerComponent } from '../../../shared/components/date-picker/date-picker.component';
import { BulkActionBarComponent } from '../../../shared/components/bulk-action-bar/bulk-action-bar.component';
import { ResizableColumnsDirective } from '../../../shared/directives/resizable-columns.directive';

type ReadinessSortColumn =
  | 'organization'
  | 'proposal'
  | 'country'
  | 'requested'
  | 'updated'
  | 'submitted';

@Component({
  selector: 'app-readiness-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DatePickerComponent, TranslatePipe, BulkActionBarComponent, ResizableColumnsDirective],
  templateUrl: './readiness-dashboard.component.html',
  styleUrl: './readiness-dashboard.component.css',
})
export class ReadinessDashboardComponent implements OnInit, OnDestroy {
  submissions: ReadinessSubmissionSummary[] = [];
  loading = true;
  loadError = '';
  search = '';
  showArchived = false;
  dateFrom = '';
  dateTo = '';
  selectedIds = new Set<string>();
  sortColumn: ReadinessSortColumn = 'submitted';
  sortDir: 'asc' | 'desc' = 'desc';

  constructor(
    private readonly api: ApiService,
    private readonly breadcrumb: BreadcrumbService,
    private readonly notification: NotificationService,
    private readonly translate: TranslateService,
  ) {}

  ngOnInit(): void {
    this.breadcrumb.setContext('Readiness submissions');
    void this.load();
  }

  ngOnDestroy(): void {
    this.breadcrumb.clearContext();
  }

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = '';
    try {
      this.submissions = await this.api.getReadinessSubmissions();
    } catch (error) {
      this.loadError =
        error instanceof Error
          ? error.message
          : 'Could not load readiness submissions.';
    } finally {
      this.loading = false;
    }
  }

  get archivedCount(): number {
    return this.submissions.filter((submission) => submission.archived).length;
  }

  get visibleIds(): string[] {
    return this.filteredSubmissions.map((submission) => submission.organizationId);
  }

  get allSelected(): boolean {
    return this.visibleIds.length > 0 && this.visibleIds.every((id) => this.selectedIds.has(id));
  }

  get someSelected(): boolean {
    return this.visibleIds.some((id) => this.selectedIds.has(id));
  }

  toggleSelection(id: string, checked: boolean): void {
    if (checked) this.selectedIds.add(id);
    else this.selectedIds.delete(id);
  }

  toggleSelectAll(checked: boolean): void {
    for (const id of this.visibleIds) {
      if (checked) this.selectedIds.add(id);
      else this.selectedIds.delete(id);
    }
  }

  clearSelection(): void {
    this.selectedIds.clear();
  }

  toggleArchivedView(): void {
    this.showArchived = !this.showArchived;
    this.selectedIds.clear();
  }

  async setArchive(archived: boolean): Promise<void> {
    const ids = [...this.selectedIds];
    if (!ids.length) return;
    try {
      await this.api.setArchived('readiness', ids, archived);
      this.selectedIds.clear();
      await this.load();
    } catch (error) {
      this.notification.error(
        error instanceof Error
          ? error.message
          : 'Could not update the archive state.',
      );
    }
  }

  async deleteSelected(): Promise<void> {
    const ids = [...this.selectedIds];
    if (!ids.length) return;
    if (!window.confirm(this.translate.instant('ARCHIVE.CONFIRM_DELETE'))) return;
    try {
      await this.api.deleteReadinessSubmissions(ids);
      this.selectedIds.clear();
      await this.load();
    } catch (error) {
      this.notification.error(
        error instanceof Error
          ? error.message
          : 'Could not delete the readiness submissions.',
      );
    }
  }

  get filteredSubmissions(): ReadinessSubmissionSummary[] {
    if (this.hasInvalidDateRange) return [];
    const query = this.search.trim().toLowerCase();
    const archived = this.submissions.filter(
      (submission) => Boolean(submission.archived) === this.showArchived,
    );
    const inRange = archived.filter((submission) =>
      this.matchesDateRange(submission.submittedAt),
    );
    const filtered = query
      ? inRange.filter((submission) =>
          [
            submission.organization?.name,
            submission.organization?.acronym,
            submission.organization?.country,
            submission.proposalTitle,
            submission.ndaEmail,
            submission.organizationId,
          ]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(query)),
        )
      : inRange;
    return [...filtered].sort((a, b) => {
      const primary = this.compareSubmissions(a, b);
      if (primary !== 0) return primary;
      return a.organizationId.localeCompare(b.organizationId);
    });
  }

  sortBy(column: ReadinessSortColumn): void {
    if (this.sortColumn === column) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      this.sortDir = 'asc';
    }
  }

  sortArrow(column: ReadinessSortColumn): string {
    if (this.sortColumn !== column) return '↕';
    return this.sortDir === 'asc' ? '↑' : '↓';
  }

  private compareSubmissions(
    a: ReadinessSubmissionSummary,
    b: ReadinessSubmissionSummary,
  ): number {
    const direction = this.sortDir === 'asc' ? 1 : -1;
    switch (this.sortColumn) {
      case 'organization':
        return this.compareText(a.organization?.name, b.organization?.name) * direction;
      case 'proposal':
        return this.compareText(a.proposalTitle, b.proposalTitle) * direction;
      case 'country':
        return this.compareText(a.organization?.country, b.organization?.country) * direction;
      case 'requested': {
        const left = a.requestedAmountUSD;
        const right = b.requestedAmountUSD;
        if (left === null || left === undefined) {
          return right === null || right === undefined ? 0 : 1;
        }
        if (right === null || right === undefined) return -1;
        return (left - right) * direction;
      }
      case 'updated':
        return (this.timestamp(a.updatedAt) - this.timestamp(b.updatedAt)) * direction;
      default:
        return (this.timestamp(a.submittedAt) - this.timestamp(b.submittedAt)) * direction;
    }
  }

  private timestamp(value?: string): number {
    if (!value) return 0;
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? 0 : time;
  }

  /** Alphabetical comparison that keeps empty values at the end. */
  private compareText(a: string | null | undefined, b: string | null | undefined): number {
    const left = (a ?? '').toLowerCase();
    const right = (b ?? '').toLowerCase();
    if (!left) return right ? 1 : 0;
    if (!right) return -1;
    return left.localeCompare(right);
  }

  get hasInvalidDateRange(): boolean {
    return Boolean(this.dateFrom && this.dateTo && this.dateFrom > this.dateTo);
  }

  get hasActiveFilters(): boolean {
    return Boolean(this.search.trim() || this.dateFrom || this.dateTo);
  }

  onDateFromChange(value: string): void {
    this.dateFrom = value;
  }

  onDateToChange(value: string): void {
    this.dateTo = value;
  }

  clearDateFilter(): void {
    this.dateFrom = '';
    this.dateTo = '';
  }

  clearFilters(): void {
    this.search = '';
    this.clearDateFilter();
  }

  private matchesDateRange(iso: string): boolean {
    if (!this.dateFrom && !this.dateTo) return true;
    const submitted = new Date(iso);
    if (Number.isNaN(submitted.getTime())) return false;
    if (this.dateFrom && submitted < this.parseDateStart(this.dateFrom)) {
      return false;
    }
    if (this.dateTo && submitted > this.parseDateEnd(this.dateTo)) {
      return false;
    }
    return true;
  }

  private parseDateStart(dateStr: string): Date {
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day, 0, 0, 0, 0);
  }

  private parseDateEnd(dateStr: string): Date {
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day, 23, 59, 59, 999);
  }

  formatDate(iso: string): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  formatAmount(value: number | null): string {
    if (value === null || Number.isNaN(value)) return '—';
    return `USD ${value.toLocaleString('en-US')}`;
  }
}
