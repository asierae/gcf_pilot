import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { TranslatePipe, TranslateService } from "@ngx-translate/core";
import { Component, OnDestroy, OnInit } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { DomSanitizer, SafeResourceUrl } from "@angular/platform-browser";
import { ApiService, SharedDriveItem } from "../../../services/api.service";
import { API_BASE_URL } from "../../../config/api.config";
import { BreadcrumbService } from "../../../services/breadcrumb.service";
import { NotificationService } from "../../../services/notification.service";

@Component({
  selector: "app-shared-drive",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: "./shared-drive.component.html",
  styleUrl: "./shared-drive.component.css",
})
export class SharedDriveComponent implements OnInit, OnDestroy {
  items: SharedDriveItem[] = [];
  currentFolderId: string | null = null;
  loading = true;
  busy = false;
  upload: { name: string; current: number; total: number; percent: number | null } | null = null;
  draggingOver = false;
  draggingOverId: string | null = null;
  droppingSection: string | null = null;
  searchQuery = "";
  searchOpen = false;
  focusedItemId: string | null = null;
  viewMode: "grid" | "list" = "grid";
  dialog: "create-folder" | "delete-item" | "rename-item" | null = null;
  folderNameDraft = "";
  /** Fixed extension kept when renaming a file (e.g. ".pdf"). Not editable. */
  renameExtension = "";
  renameDialogItem: SharedDriveItem | null = null;
  dialogItem: SharedDriveItem | null = null;
  preview: { item: SharedDriveItem; url: string } | null = null;
  private readonly objectUrls = new Set<string>();

  /** IDs of items being removed (for animation) */
  removingIds = new Set<string>();
  /** IDs of items being moved out of current folder (for animation) */
  movingOutIds = new Set<string>();
  /** IDs of newly added items (for entrance animation) */
  newItemIds = new Set<string>();
  /** Pending move updates to apply after animation completes */
  private pendingMoveUpdates = new Map<string, SharedDriveItem>();

  constructor(
    private readonly api: ApiService,
    private readonly breadcrumbs: BreadcrumbService,
    private readonly notifications: NotificationService,
    private readonly translate: TranslateService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly sanitizer: DomSanitizer,
  ) {}

  get previewSafeUrl(): SafeResourceUrl | null {
    return this.preview ? this.sanitizer.bypassSecurityTrustResourceUrl(this.preview.url) : null;
  }

  ngOnInit(): void {
    this.breadcrumbs.setContext("Shared files");
    this.viewMode = localStorage.getItem("avera.shared-drive.view") === "list" ? "list" : "grid";
    void this.refresh();
    const openId = this.route.snapshot.queryParamMap.get("open");
    if (openId) {
      void this.openSharedLink(openId);
    }
  }

  setViewMode(mode: "grid" | "list"): void {
    this.viewMode = mode;
    localStorage.setItem("avera.shared-drive.view", mode);
  }

  ngOnDestroy(): void {
    this.breadcrumbs.clearContext();
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
  }

  get visibleItems(): SharedDriveItem[] {
    return this.items
      .filter((item) => item.parentId === this.currentFolderId)
      .sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === "folder" ? -1 : 1);
  }

  get searchResults(): { item: SharedDriveItem; path: string }[] {
    const query = this.searchQuery.trim().toLocaleLowerCase();
    if (!query) return [];
    return this.items
      .filter((item) => item.name.toLocaleLowerCase().includes(query))
      .slice(0, 12)
      .map((item) => ({ item, path: this.pathFor(item) }));
  }

  get breadcrumbsPath(): SharedDriveItem[] {
    const result: SharedDriveItem[] = [];
    let parentId = this.currentFolderId;
    while (parentId) {
      const folder = this.items.find((item) => item.id === parentId && item.type === "folder");
      if (!folder) break;
      result.unshift(folder);
      parentId = folder.parentId;
    }
    return result;
  }

  async refresh(): Promise<void> {
    this.loading = true;
    try {
      this.items = await this.api.getSharedDriveItems();
      if (this.currentFolderId && !this.items.some((i) => i.id === this.currentFolderId && i.type === "folder")) {
        this.currentFolderId = null;
        this.movingOutIds.clear();
      }
    } catch (error) {
      this.notifications.error(this.errorMessage(error));
    } finally {
      this.loading = false;
    }
  }

  openFolder(folder: SharedDriveItem): void {
    this.currentFolderId = folder.id;
    this.searchOpen = false;
    this.focusedItemId = null;
    this.movingOutIds.clear();
  }

  goToRoot(): void {
    this.currentFolderId = null;
    this.searchOpen = false;
    this.focusedItemId = null;
    this.movingOutIds.clear();
  }

  selectSearchResult(item: SharedDriveItem): void {
    this.currentFolderId = item.type === "folder" ? item.parentId : item.parentId;
    this.focusedItemId = item.id;
    this.searchOpen = false;
    if (item.type === "file" && this.isPdf(item)) void this.previewPdf(item);
  }

  pathFor(item: SharedDriveItem): string {
    const names: string[] = [];
    let parentId = item.type === "folder" ? item.parentId : item.parentId;
    while (parentId) {
      const parent = this.items.find((candidate) => candidate.id === parentId && candidate.type === "folder");
      if (!parent) break;
      names.unshift(parent.name);
      parentId = parent.parentId;
    }
    return ["Shared files", ...names].join(" / ");
  }

  createFolder(): void {
    this.folderNameDraft = "";
    this.renameExtension = "";
    this.dialogItem = null;
    this.dialog = "create-folder";
  }

  closeDialog(): void {
    if (this.busy) return;
    this.dialog = null;
    this.dialogItem = null;
    this.renameDialogItem = null;
    this.folderNameDraft = "";
    this.renameExtension = "";
  }

  async saveFolder(): Promise<void> {
    const name = this.folderNameDraft.trim();
    if (!name) return;
    this.busy = true;
    try {
      const newFolder = await this.api.createSharedDriveFolder(name, this.currentFolderId);
      this.newItemIds.add(newFolder.id);
      this.items = [...this.items, newFolder];
      this.dialog = null;
      this.notifications.success("Folder created.");
    } catch (error) {
      this.notifications.error(this.errorMessage(error));
    } finally {
      this.busy = false;
    }
  }

  async onFileInput(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (input.files) await this.uploadFiles(Array.from(input.files));
    input.value = "";
  }

  onDragStart(event: DragEvent, item: SharedDriveItem): void {
    event.dataTransfer?.setData("application/x-avera-shared-drive-item", item.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  }

  onDropZoneDragOver(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    this.draggingOver = true;
  }

  onItemDragOver(event: DragEvent, item: SharedDriveItem): void {
    if (item.type !== "folder") return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    this.draggingOverId = item.id;
  }

  onBreadcrumbDragOver(event: DragEvent, folderId: string | null): void {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    this.droppingSection = folderId;
  }

  onBreadcrumbDragLeave(event: DragEvent, folderId: string | null): void {
    event.preventDefault();
    if (this.droppingSection === folderId) {
      this.droppingSection = null;
    }
  }

  deleteItem(item: SharedDriveItem): void {
    this.dialogItem = item;
    this.dialog = "delete-item";
  }

  renameItem(item: SharedDriveItem): void {
    this.renameDialogItem = item;
    if (item.type === "file") {
      const { base, extension } = this.splitFileName(item.name);
      this.folderNameDraft = base;
      this.renameExtension = extension;
    } else {
      this.folderNameDraft = item.name;
      this.renameExtension = "";
    }
    this.dialog = "rename-item";
  }

  /** Splits a file name into its editable base and its fixed final extension. */
  private splitFileName(name: string): { base: string; extension: string } {
    const dot = name.lastIndexOf(".");
    // No extension, a leading dot (.gitignore) or a trailing dot are all treated as "no extension".
    if (dot <= 0 || dot === name.length - 1) return { base: name, extension: "" };
    return { base: name.slice(0, dot), extension: name.slice(dot) };
  }

  /** True when the rename draft matches the item's current (base) name. */
  get renameUnchanged(): boolean {
    const item = this.renameDialogItem;
    if (!item) return true;
    const base = this.folderNameDraft.trim();
    const originalBase = item.type === "file" ? this.splitFileName(item.name).base : item.name;
    return base === originalBase;
  }

  async saveRename(): Promise<void> {
    const item = this.renameDialogItem;
    const base = this.folderNameDraft.trim();
    if (this.busy || !item || !base || this.renameUnchanged) return;
    const name = item.type === "file" ? `${base}${this.renameExtension}` : base;
    this.busy = true;
    try {
      const updated = await this.api.renameSharedDriveItem(item.id, name);
      this.items = this.items.map((i) => (i.id === item.id ? updated : i));
      this.dialog = null;
      this.renameDialogItem = null;
      this.folderNameDraft = "";
      this.renameExtension = "";
      this.notifications.success(this.translate.instant("SHARED_DRIVE.ITEM_RENAMED"));
    } catch (error) {
      this.notifications.error(this.errorMessage(error));
    } finally {
      this.busy = false;
    }
  }

  async download(item: SharedDriveItem): Promise<void> {
    try {
      const blob = item.isPublic
        ? await this.api.getPublicSharedDriveFile(item.id, true)
        : await this.api.getSharedDriveFile(item.id, true);
      const url = this.trackUrl(URL.createObjectURL(blob));
      const link = document.createElement("a");
      link.href = url;
      link.download = item.name;
      link.click();
    } catch (error) {
      this.notifications.error(this.errorMessage(error));
    }
  }

  async previewPdf(item: SharedDriveItem): Promise<void> {
    try {
      const blob = item.isPublic
        ? await this.api.getPublicSharedDriveFile(item.id)
        : await this.api.getSharedDriveFile(item.id);
      this.preview = { item, url: this.trackUrl(URL.createObjectURL(blob)) };
    } catch (error) {
      this.notifications.error(this.errorMessage(error));
    }
  }

  async copyLink(item: SharedDriveItem): Promise<void> {
    const link = item.isPublic
      ? this.publicUrl(item)
      : `${location.origin}/settings/shared-files?open=${encodeURIComponent(item.id)}`;
    try {
      await navigator.clipboard.writeText(link);
      this.notifications.success(item.isPublic ? "Public link copied." : "Admin-only link copied.");
    } catch {
      this.notifications.error("Could not copy the link. Check clipboard permissions.");
    }
  }

  async togglePublic(item: SharedDriveItem): Promise<void> {
    if (item.type !== "file") return;
    const nextPublic = !item.isPublic;
    this.busy = true;
    try {
      const updated = await this.api.setSharedDriveItemPublic(item.id, nextPublic);
      this.items = this.items.map((i) => (i.id === item.id ? updated : i));
      this.notifications.success(nextPublic ? "File is now public." : "File is private again.");
    } catch (error) {
      this.notifications.error(this.errorMessage(error));
    } finally {
      this.busy = false;
    }
  }

  publicUrl(item: SharedDriveItem): string {
    return `${API_BASE_URL || location.origin}/api/public/shared-drive/${encodeURIComponent(item.id)}`;
  }

  icon(item: SharedDriveItem): string {
    if (item.type === "folder") return "folder";
    const ext = item.name.split(".").pop()?.toLowerCase() ?? "";
    if (ext === "pdf") return "PDF";
    if (["doc", "docx", "odt", "rtf"].includes(ext)) return "DOC";
    if (["xls", "xlsx", "csv", "ods"].includes(ext)) return "XLS";
    if (["ppt", "pptx"].includes(ext)) return "PPT";
    if (["jpg", "jpeg", "png", "gif", "webp", "svg"].includes(ext)) return "IMG";
    if (["zip", "rar", "7z", "gz"].includes(ext)) return "ZIP";
    if (["txt", "md", "json", "xml"].includes(ext)) return "TXT";
    return ext.slice(0, 4).toUpperCase() || "FILE";
  }

  iconClass(item: SharedDriveItem): string {
    if (item.type === "folder") return "folder";
    const icon = this.icon(item).toLowerCase();
    return ["pdf", "doc", "xls", "ppt", "img", "zip", "txt"].includes(icon) ? icon : "generic";
  }

  isPdf(item: SharedDriveItem): boolean {
    return item.type === "file" && (item.contentType === "application/pdf" || item.name.toLowerCase().endsWith(".pdf"));
  }

  formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  formatDate(date: string | null): string {
    return date ? new Date(date).toLocaleString() : "—";
  }

  closePreview(): void {
    this.preview = null;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: null }, queryParamsHandling: "merge", replaceUrl: true });
  }

  private async openSharedLink(id: string): Promise<void> {
    await this.refresh();
    const item = this.items.find((candidate) => candidate.id === id);
    if (item && this.isPdf(item)) await this.previewPdf(item);
    else if (item?.type === "file") await this.download(item);
    else if (item?.type === "folder") this.currentFolderId = item.id;
  }

  private async uploadFiles(files: File[], destinationId = this.currentFolderId): Promise<void> {
    if (this.busy || !files.length) return;
    this.busy = true;
    let failed = 0;
    try {
      for (const [index, file] of files.entries()) {
        this.upload = { name: file.name, current: index + 1, total: files.length, percent: null };
        try {
          const newFile = await this.api.uploadSharedDriveFile(file, destinationId, (percent) => {
            if (this.upload) this.upload.percent = percent;
          });
          this.newItemIds.add(newFile.id);
          this.items = [...this.items, newFile];
        } catch {
          failed += 1;
        }
      }
      this.notifications[failed ? "error" : "success"](
        failed ? `${failed} of ${files.length} file(s) could not be uploaded.` : `${files.length} file(s) uploaded.`,
      );
    } finally {
      this.upload = null;
      this.busy = false;
    }
  }

  private trackUrl(url: string): string {
    this.objectUrls.add(url);
    return url;
  }

  /** Called when a removal/move-out animation completes */
  onAnimationEnd(event: AnimationEvent, itemId: string): void {
    const animationName = event.animationName;
    if (animationName === "item-fade-out" && this.removingIds.has(itemId)) {
      // Remove the item and all its descendants (if folder)
      const idsToRemove = new Set([itemId]);
      let found = true;
      while (found) {
        found = false;
        for (const i of this.items) {
          if (i.parentId && idsToRemove.has(i.parentId) && !idsToRemove.has(i.id)) {
            idsToRemove.add(i.id);
            found = true;
          }
        }
      }
      this.items = this.items.filter((i) => !idsToRemove.has(i.id));
      this.removingIds.delete(itemId);
      // If we deleted the current folder, go back to parent
      if (this.currentFolderId && idsToRemove.has(this.currentFolderId)) {
        const deletedItem = this.items.find(i => i.id === itemId);
        this.currentFolderId = deletedItem?.parentId ?? null;
      }
    } else if (animationName === "item-slide-out-right" && this.movingOutIds.has(itemId)) {
      // Move update was already applied immediately after API success.
      // Just clean up the animation state.
      this.pendingMoveUpdates.delete(itemId);
      this.movingOutIds.delete(itemId);
    } else if (animationName === "item-fade-in" && this.newItemIds.has(itemId)) {
      this.newItemIds.delete(itemId);
    }
  }

  /** Trigger immediate removal animation, then call API */
  async confirmDelete(): Promise<void> {
    const item = this.dialogItem;
    if (!item) return;
    this.busy = true;
    try {
      // Start removal animation immediately
      this.removingIds.add(item.id);
      // Wait for animation to complete (handled in onAnimationEnd)
      // But we still need to call the API
      await this.api.deleteSharedDriveItem(item.id);
      this.dialog = null;
      this.dialogItem = null;
      this.notifications.success("Item deleted.");
    } catch (error) {
      // Revert animation on error
      this.removingIds.delete(item.id);
      this.notifications.error(this.errorMessage(error));
    } finally {
      this.busy = false;
    }
  }

  /** Trigger move animation for drag-drop within current view */
  async onDrop(event: DragEvent, destinationId = this.currentFolderId): Promise<void> {
    event.preventDefault();
    this.draggingOver = false;
    const transfer = event.dataTransfer;
    if (!transfer) return;
    const moveId = transfer.getData("application/x-avera-shared-drive-item");
    if (moveId) {
      const moving = this.items.find((item) => item.id === moveId);
      if (!moving || moving.parentId === destinationId) return;
      try {
        // If moving within current folder view, animate slide out
        const isInCurrentView = this.visibleItems.some((i) => i.id === moveId);
        if (isInCurrentView) {
          this.movingOutIds.add(moveId);
        }
        const updated = await this.api.moveSharedDriveItem(moveId, destinationId);
        // Apply the move update IMMEDIATELY so the item appears in the destination folder
        // without waiting for the animation to complete
        this.items = this.items.map((i) => (i.id === moveId ? updated : i));
        // Clear pending update if it was stored (animation will just be visual)
        this.pendingMoveUpdates.delete(moveId);
        this.notifications.success("Item moved.");
      } catch (error) {
        this.movingOutIds.delete(moveId);
        this.notifications.error(this.errorMessage(error));
      }
      return;
    }
    const files = Array.from(transfer.files);
    if (files.length) await this.uploadFiles(files, destinationId);
  }

  /** Trigger move animation for breadcrumb drop */
  async onBreadcrumbDrop(event: DragEvent, folderId: string | null): Promise<void> {
    event.preventDefault();
    this.droppingSection = null;
    const transfer = event.dataTransfer;
    if (!transfer) return;

    const moveId = transfer.getData("application/x-avera-shared-drive-item");
    if (moveId) {
      const moving = this.items.find((item) => item.id === moveId);
      if (!moving || moving.parentId === folderId) return;
      try {
        // If moving within current folder view, animate slide out
        const isInCurrentView = this.visibleItems.some((i) => i.id === moveId);
        if (isInCurrentView) {
          this.movingOutIds.add(moveId);
        }
        const updated = await this.api.moveSharedDriveItem(moveId, folderId);
        // Apply the move update IMMEDIATELY so the item appears in the destination folder
        // without waiting for the animation to complete
        this.items = this.items.map((i) => (i.id === moveId ? updated : i));
        // Clear pending update if it was stored (animation will just be visual)
        this.pendingMoveUpdates.delete(moveId);
        this.notifications.success("Item moved.");
      } catch (error) {
        this.movingOutIds.delete(moveId);
        this.notifications.error(this.errorMessage(error));
      }
      return;
    }

    const files = Array.from(transfer.files);
    if (files.length) await this.uploadFiles(files, folderId ?? null);
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Something went wrong.";
  }
}
