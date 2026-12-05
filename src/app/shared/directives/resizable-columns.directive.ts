import {
  AfterViewInit,
  DestroyRef,
  Directive,
  ElementRef,
  Input,
  OnDestroy,
  inject,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { TranslateService } from "@ngx-translate/core";

const STORAGE_PREFIX = "avera.table-column-widths.v1:";

interface ResizeSession {
  index: number;
  neighbor: number;
  startX: number;
  total: number;
  handle: HTMLElement;
  pointerId: number;
}

/**
 * Adds draggable resize handles to a table's header cells and remembers the
 * resulting widths in localStorage, per table key and browser.
 *
 * Usage: `<table appResizableColumns="leads">`. The key must be unique per
 * table layout; change it if the number of columns changes.
 */
@Directive({
  selector: "table[appResizableColumns]",
  standalone: true,
})
export class ResizableColumnsDirective implements AfterViewInit, OnDestroy {
  @Input({ required: true }) appResizableColumns = "";
  @Input() minColumnWidth = 56;

  private readonly host = inject<ElementRef<HTMLTableElement>>(ElementRef);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  private colgroup?: HTMLTableColElement;
  private ownsColgroup = false;
  private cols: HTMLTableColElement[] = [];
  private headers: HTMLTableCellElement[] = [];
  private handles: HTMLElement[] = [];
  private defaults: number[] = [];
  private resize?: ResizeSession;
  private frameId?: number;

  ngAfterViewInit(): void {
    this.frameId = requestAnimationFrame(() => this.setup());
  }

  ngOnDestroy(): void {
    if (this.frameId !== undefined) {
      cancelAnimationFrame(this.frameId);
    }
    this.endResize();
    this.handles.forEach((handle) => handle.remove());
    this.headers.forEach((header) => header.classList.remove("col-resizable"));
    if (this.ownsColgroup) {
      this.colgroup?.remove();
    }
    if (this.colgroup) {
      this.host.nativeElement.style.tableLayout = "";
    }
  }

  private setup(): void {
    const table = this.host.nativeElement;
    const headerRow =
      table.tHead?.rows[0] ??
      table.querySelector<HTMLTableRowElement>("thead tr");
    if (!headerRow) {
      return;
    }

    // Skip tables that are hidden or not laid out yet: measuring them would
    // freeze a meaningless default width.
    if (this.host.nativeElement.getBoundingClientRect().width === 0) {
      return;
    }

    this.headers = Array.from(headerRow.cells).filter(
      (cell): cell is HTMLTableCellElement => cell.tagName === "TH",
    );
    if (this.headers.length < 2) {
      return;
    }

    // Measure before applying any stored value so a double-click can restore
    // the column to the layout the table had by default.
    this.defaults = this.headers.map((header) =>
      Math.max(24, Math.round(header.getBoundingClientRect().width)),
    );

    const stored = this.readWidths();
    const widths =
      stored?.length === this.headers.length ? stored : [...this.defaults];
    if (widths.every((width) => width <= 0)) {
      return;
    }

    this.createColumns(widths);
    this.addHandles();
    table.style.tableLayout = "fixed";
    this.applyHandleLabels();
    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.applyHandleLabels());
  }

  private createColumns(widths: number[]): void {
    const table = this.host.nativeElement;
    const existing = table.querySelector<HTMLTableColElement>(":scope > colgroup");
    const colgroup = existing ?? document.createElement("colgroup");

    if (existing) {
      existing.replaceChildren();
    } else {
      table.insertBefore(colgroup, table.firstChild);
      this.ownsColgroup = true;
    }

    this.cols = widths.map((width) => {
      const col = document.createElement("col");
      col.style.width = `${Math.max(1, Math.round(width))}px`;
      colgroup.appendChild(col);
      return col;
    });
    this.colgroup = colgroup;
  }

  private addHandles(): void {
    this.headers.forEach((header, index) => {
      header.classList.add("col-resizable");

      const handle = document.createElement("span");
      handle.className = "col-resizer";
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "vertical");

      handle.addEventListener("pointerdown", (event) =>
        this.startResize(event, index, handle),
      );
      handle.addEventListener("click", (event) => event.stopPropagation());
      handle.addEventListener("dblclick", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.resetColumn(index);
      });

      header.appendChild(handle);
      this.handles.push(handle);
    });
  }

  private applyHandleLabels(): void {
    const column = this.translate.instant("TABLE_TOOLS.RESIZE_COLUMN");
    const hint = this.translate.instant("TABLE_TOOLS.RESIZE_HINT");
    this.handles.forEach((handle, index) => {
      handle.setAttribute("aria-label", `${column} ${index + 1}`);
      handle.title = hint;
    });
  }

  private startResize(
    event: PointerEvent,
    index: number,
    handle: HTMLElement,
  ): void {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();

    const col = this.cols[index];
    const neighbor = this.neighborFor(index);
    if (!col || neighbor === -1) {
      return;
    }
    const startWidth = this.widthOf(col);
    const neighborWidth = this.widthOf(this.cols[neighbor]);
    if (startWidth <= 0 || neighborWidth <= 0) {
      return;
    }

    event.preventDefault();
    this.resize = {
      index,
      neighbor,
      startX: event.clientX,
      total: startWidth + neighborWidth,
      handle,
      pointerId: event.pointerId,
    };
    handle.setPointerCapture(event.pointerId);
    document.body.classList.add("is-resizing-columns");
    handle.addEventListener("pointermove", this.onPointerMove);
    handle.addEventListener("pointerup", this.onPointerUp);
    handle.addEventListener("pointercancel", this.onPointerUp);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.resize || event.pointerId !== this.resize.pointerId) {
      return;
    }
    const { index, neighbor, total, startX } = this.resize;
    const col = this.cols[index];
    const neighborCol = this.cols[neighbor];
    if (!col || !neighborCol) {
      return;
    }

    const dragged = this.widthOf(col);
    const neighborWidth = this.widthOf(neighborCol);
    const delta = event.clientX - startX;
    const bounds = this.resizeBounds(index, neighbor, total);
    const next = Math.min(
      bounds.max,
      Math.max(bounds.min, Math.round(dragged + delta)),
    );

    // Give the space to (or take it from) the adjacent column so the table
    // keeps its width and every drag maps to the pointer movement.
    col.style.width = `${next}px`;
    neighborCol.style.width = `${total - next}px`;
  };

  /**
   * The dragged column can grow until its neighbour reaches its own minimum,
   * and shrink down to its own minimum. Very narrow columns (select boxes,
   * icons) are allowed to keep their initial size instead of jumping to the
   * global minimum on the first drag.
   */
  private resizeBounds(
    index: number,
    neighbor: number,
    total: number,
  ): { min: number; max: number } {
    const ownMin = Math.min(
      this.minColumnWidth,
      Math.max(1, this.defaults[index] ?? this.minColumnWidth),
    );
    const neighborMin = Math.min(
      this.minColumnWidth,
      Math.max(1, this.defaults[neighbor] ?? this.minColumnWidth),
    );
    return { min: ownMin, max: Math.max(ownMin, total - neighborMin) };
  }

  private neighborFor(index: number): number {
    if (this.cols.length < 2) {
      return -1;
    }
    if (index < this.cols.length - 1) {
      return index + 1;
    }
    return index - 1;
  }

  private widthOf(col: HTMLTableColElement | undefined): number {
    if (!col) {
      return 0;
    }
    return Math.round(Number.parseFloat(col.style.width) || 0);
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.resize || event.pointerId !== this.resize.pointerId) {
      return;
    }
    this.endResize();
    this.saveWidths();
  };

  private endResize(): void {
    if (!this.resize) {
      return;
    }
    const { handle, pointerId } = this.resize;
    handle.removeEventListener("pointermove", this.onPointerMove);
    handle.removeEventListener("pointerup", this.onPointerUp);
    handle.removeEventListener("pointercancel", this.onPointerUp);
    if (handle.hasPointerCapture(pointerId)) {
      handle.releasePointerCapture(pointerId);
    }
    this.resize = undefined;
    document.body.classList.remove("is-resizing-columns");
  }

  private resetColumn(index: number): void {
    const col = this.cols[index];
    const fallback = this.defaults[index];
    const neighbor = this.neighborFor(index);
    if (!col || !fallback || neighbor === -1) {
      return;
    }
    const neighborCol = this.cols[neighbor];
    const total = this.widthOf(col) + this.widthOf(neighborCol);
    const bounds = this.resizeBounds(index, neighbor, total);
    const next = Math.min(bounds.max, Math.max(bounds.min, fallback));
    col.style.width = `${next}px`;
    neighborCol.style.width = `${total - next}px`;
    this.saveWidths();
  }

  private get storageKey(): string {
    return `${STORAGE_PREFIX}${this.appResizableColumns}`;
  }

  private readWidths(): number[] | null {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) {
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return null;
      }
      const widths = parsed.filter(
        (value): value is number =>
          typeof value === "number" && Number.isFinite(value) && value > 0,
      );
      return widths.length === parsed.length ? widths : null;
    } catch {
      return null;
    }
  }

  private saveWidths(): void {
    const widths = this.cols.map((col) =>
      Math.round(Number.parseFloat(col.style.width) || this.minColumnWidth),
    );
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(widths));
    } catch {
      // Storage can be unavailable (private mode, quota); resizing still works.
    }
  }
}
