import { Component, EventEmitter, Input, Output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Sticky bar with the bulk actions for the currently selected table rows.
 *
 * It stays pinned to the bottom of the viewport while the table scrolls, so the
 * archive/restore and delete actions remain reachable without scrolling back to
 * the toolbar. The host page owns the selection and performs the actual calls.
 */
@Component({
  selector: 'app-bulk-action-bar',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './bulk-action-bar.component.html',
  styleUrl: './bulk-action-bar.component.css',
})
export class BulkActionBarComponent {
  /** Number of selected rows. The bar hides itself when it is zero. */
  @Input() count = 0;

  /** True while the archived rows are being shown, which turns Archive into Restore. */
  @Input() archivedView = false;

  /** Disables the actions while a request is in flight. */
  @Input() busy = false;

  /** Readiness submissions can be archived but not deleted. */
  @Input() showDelete = true;

  /**
   * Hides the built-in archive/delete pair so a page can project its own
   * actions (e.g. user management's activate/pending/block/delete buttons).
   */
  @Input() showArchiveDelete = true;

  @Output() toggleArchive = new EventEmitter<void>();
  @Output() remove = new EventEmitter<void>();
  @Output() clear = new EventEmitter<void>();
}
