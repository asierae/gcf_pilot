import {
  Component,
  HostListener,
  OnDestroy,
  OnInit,
} from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, RouterLink } from "@angular/router";
import * as XLSX from "xlsx";
import { CountrySelectComponent } from "../../../shared/components/country-select/country-select.component";
import { OptionSelectComponent } from "../../../shared/components/option-select/option-select.component";
import {
  DEFAULT_LEAD_STATUS,
  LeadRecord,
  LEAD_STATUS_OPTIONS,
  LEAD_PRIORITY_OPTIONS,
  LeadPriority,
  LeadStatus,
} from "../../../models/applicant.model";
import { StorageService } from "../../../services/storage.service";
import { ApiService } from "../../../services/api.service";
import { NotificationService } from "../../../services/notification.service";
import { TranslatePipe, TranslateService } from "@ngx-translate/core";
import { ConfirmDialogComponent } from "../../../shared/components/confirm-dialog/confirm-dialog.component";
import { BulkActionBarComponent } from "../../../shared/components/bulk-action-bar/bulk-action-bar.component";
import { ResizableColumnsDirective } from "../../../shared/directives/resizable-columns.directive";

type LeadField = keyof Omit<LeadRecord, "id" | "createdAt" | "updatedAt">;
type LeadSortColumn =
  | "organization"
  | "country"
  | "acronym"
  | "entityType"
  | "website"
  | "contactEmail"
  | "climateSpecialty"
  | "priority"
  | "comments"
  | "status"
  | "createdAt";

@Component({
  selector: "app-leads-import",
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    CountrySelectComponent,
    OptionSelectComponent,
    TranslatePipe,
    BulkActionBarComponent,
    ResizableColumnsDirective,
  ],
  templateUrl: "./leads-import.component.html",
  styleUrls: ["./leads-import.component.css"],
})
export class LeadsImportComponent implements OnInit, OnDestroy {
  fileName = "";
  parseError = "";
  successMessage = "";
  loadError = "";
  loading = false;
  tableLoading = true;
  savingFieldId: string | null = null;
  pendingLeads: LeadRecord[] = [];
  savedLeads: LeadRecord[] = [];
  showArchived = false;
  selectedIds = new Set<string>();
  deleteConfirmOpen = false;
  searchQuery = "";
  statusFilter: string = "all";
  readonly statusOptions = LEAD_STATUS_OPTIONS;
  readonly priorityOptions = LEAD_PRIORITY_OPTIONS;
  private readonly priorityRank: Record<LeadPriority, number> = {
    "very high": 0,
    high: 1,
    medium: 2,
    low: 3,
  };
  readonly pageSize = 20;
  currentPage = 1;
  sortColumn: LeadSortColumn = "priority";
  sortDir: "asc" | "desc" = "asc";
  editingCommentId: string | null = null;

  // Tab state
  activeTab: "import" | "single" = "import";

  // Drawer state
  drawerOpen = false;
  private previousBodyOverflow = "";

  // Single lead form
  addFormData: Partial<LeadRecord> = { status: DEFAULT_LEAD_STATUS, priority: "low" };
  addFormSaving = false;
  addFormError = "";

  // Lead detail editor
  detailOpen = false;
  detailLead: LeadRecord | null = null;
  detailDocumentsText = "";
  detailSaving = false;
  detailError = "";
  private previousDetailOverflow = "";

  readonly detailSections: {
    title: string;
    contactsAfter?: boolean;
    fields: { key: keyof LeadRecord; label: string; wide?: boolean; type?: string }[];
  }[] = [
    {
      title: "Institution",
      contactsAfter: true,
      fields: [
        { key: "organization", label: "Organization", wide: true },
        { key: "acronym", label: "Acronym" },
        { key: "entityType", label: "Entity type" },
        { key: "region", label: "Region" },
        { key: "country", label: "Country" },
        { key: "website", label: "Website", type: "url" },
      ],
    },
    {
      title: "Enquiry",
      fields: [
        { key: "contactName", label: "Contact name" },
        { key: "climateSpecialty", label: "Climate specialty", wide: true },
        { key: "objective", label: "Primary objective", wide: true },
        { key: "financing", label: "Indicative financing need" },
        { key: "timeline", label: "Intended timeline" },
        { key: "operatingHistory", label: "Operating history" },
        { key: "projectStage", label: "Project stage" },
        { key: "projectCountry", label: "Project country" },
        { key: "projectSector", label: "Project sector" },
        { key: "accessType", label: "Access type" },
        { key: "complianceIssues", label: "Compliance declaration", wide: true },
        { key: "engagement", label: "Preferred next step", wide: true },
      ],
    },
    {
      title: "Notes",
      fields: [
        { key: "challenge", label: "Challenge / support requested", wide: true },
        { key: "comments", label: "Internal comments", wide: true },
      ],
    },
  ];

  /** Options for the email picker in the contact column. */
  private readonly contactOptionsCache = new WeakMap<
    LeadRecord,
    { value: string; label: string }[]
  >();

  contactOptions(lead: LeadRecord): { value: string; label: string }[] {
    const cached = this.contactOptionsCache.get(lead);
    if (cached) return cached;
    const options = (lead.contacts ?? [])
      .filter((contact) => !!contact.email)
      .map((contact) => ({ value: contact.email, label: contact.email }));
    this.contactOptionsCache.set(lead, options);
    return options;
  }

  openLeadDetail(lead: LeadRecord): void {
    this.detailLead = { ...lead, contacts: lead.contacts?.map(contact => ({ ...contact, name: contact.name ?? "" })) ?? [] };
    this.detailDocumentsText = (lead.availableDocuments ?? []).join(", ");
    this.detailError = "";
    this.detailOpen = true;
    this.previousDetailOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }

  closeLeadDetail(): void {
    this.detailOpen = false;
    this.detailLead = null;
    document.body.style.overflow = this.previousDetailOverflow;
  }

  async saveLeadDetail(): Promise<void> {
    const lead = this.detailLead;
    if (!lead?.id) return;

    const contacts = (lead.contacts ?? []).map(c => ({
      email: c.email.trim(),
      name: (c.name ?? "").trim(),
      role: c.role.trim()
    }));
    if (contacts.some(c => !/^[^\s@;]+@[^\s@;]+\.[^\s@;]+$/.test(c.email)) ||
        new Set(contacts.map(c => c.email.toLowerCase())).size !== contacts.length) {
      this.detailError = this.translate.instant("PORTAL_ACTIVITY.INVALID_EMAILS");
      return;
    }
    this.detailSaving = true;
    this.detailError = "";

    const updated: LeadRecord = {
      ...lead,
      contacts,
      contactEmail: contacts.find(c => c.email === lead.contactEmail)?.email ?? contacts[0]?.email ?? "",
      availableDocuments: this.detailDocumentsText
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    };

    const index = this.savedLeads.findIndex((item) => item.id === lead.id);
    try {
      const { id, createdAt, updatedAt, ...payload } = updated;
      const saved = await this.storageService.updateLead(lead.id, payload, updatedAt);
      if (index !== -1) {
        this.savedLeads[index] = saved;
      }
      this.successMessage = `Lead "${updated.organization}" updated.`;
      this.closeLeadDetail();
    } catch {
      this.detailError = "Could not save this lead. Please try again.";
    } finally {
      this.detailSaving = false;
    }
  }

  openDrawer(tab: "import" | "single"): void {
    this.activeTab = tab;
    this.drawerOpen = true;
    this.clearMessages();
    this.previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }

  closeDrawer(): void {
    this.drawerOpen = false;
    document.body.style.overflow = this.previousBodyOverflow;
  }

  @HostListener("document:keydown.escape")
  onEscape(): void {
    if (this.detailOpen) {
      this.closeLeadDetail();
    } else if (this.drawerOpen) {
      this.closeDrawer();
    }
  }

  ngOnDestroy(): void {
    document.body.style.overflow = this.previousBodyOverflow;
    if (this.detailOpen) {
      document.body.style.overflow = this.previousDetailOverflow;
    }
  }

  dismissMessages(): void {
    this.clearMessages();
  }

  cancelPreview(): void {
    this.pendingLeads = [];
    this.fileName = "";
    this.clearMessages();
  }

  resetAddForm(): void {
    this.addFormData = { status: DEFAULT_LEAD_STATUS, priority: "low" };
    this.addFormError = "";
  }

  async submitAddForm(): Promise<void> {
    const org = (this.addFormData.organization ?? "").trim();
    if (!org) {
      this.addFormError = "Organization name is required.";
      return;
    }

    this.addFormSaving = true;
    this.addFormError = "";

    try {
      const lead: Omit<LeadRecord, "id" | "createdAt" | "updatedAt"> = {
        organization: org,
        acronym: (this.addFormData.acronym ?? "").trim(),
        region: (this.addFormData.region ?? "").trim(),
        country: (this.addFormData.country ?? "").trim(),
        entityType: (this.addFormData.entityType ?? "").trim(),
        website: (this.addFormData.website ?? "").trim(),
        contactEmail: (this.addFormData.contactEmail ?? "").trim(),
        climateSpecialty: (this.addFormData.climateSpecialty ?? "").trim(),
        comments: (this.addFormData.comments ?? "").trim(),
        status: (this.addFormData.status as LeadStatus) ?? DEFAULT_LEAD_STATUS,
        priority: this.normalizePriority(this.addFormData.priority ?? ""),
      };

      const [created] = await this.storageService.saveLeads([lead]);
      this.savedLeads = [created, ...this.savedLeads];
      this.currentPage = 1;
      this.closeDrawer();
      this.resetAddForm();
      this.successMessage = `Lead "${org}" added successfully.`;
    } catch {
      this.addFormError = "Could not save lead to the server. Please try again.";
    } finally {
      this.addFormSaving = false;
    }
  }

  constructor(
    private storageService: StorageService,
    private api: ApiService,
    private notification: NotificationService,
    private translate: TranslateService,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    void this.loadSavedLeads().then(() => this.openLeadFromQuery());
  }

  /** Deep link from the organization Forms tab. */
  private openLeadFromQuery(): void {
    const id = this.route.snapshot.queryParamMap.get("lead");
    if (!id) return;
    const lead = this.savedLeads.find((item) => item.id === id);
    if (lead) this.openLeadDetail(lead);
  }

  async loadSavedLeads(): Promise<void> {
    this.tableLoading = true;
    this.loadError = "";

    try {
      this.savedLeads = await this.storageService.getLeads();
      this.selectedIds = new Set(
        [...this.selectedIds].filter((id) =>
          this.savedLeads.some((lead) => lead.id === id),
        ),
      );
      this.clampCurrentPage();
    } catch {
      this.loadError = "Could not load leads from the server.";
    } finally {
      this.tableLoading = false;
    }
  }

  async onFileChange(event: Event): Promise<void> {
    this.clearMessages();

    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.fileName = file.name;

    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];

      if (!sheet) {
        throw new Error("No worksheet found in the selected file.");
      }

      const rows = XLSX.utils.sheet_to_json<any[]>(sheet, {
        header: 1,
        defval: "",
      });

      if (rows.length < 2) {
        throw new Error(
          "The Excel file must include a header row and at least one data row.",
        );
      }

      const headerRow = (rows[0] as any[]).map((value: unknown) =>
        this.normalizeHeader(value),
      );
      const leadRows = rows.slice(1) as any[];
      const importedLeads: LeadRecord[] = leadRows
        .map((row) => this.parseRow(headerRow, row))
        .filter((lead): lead is LeadRecord => lead !== null);

      if (!importedLeads.length) {
        throw new Error("No valid rows were found in the file.");
      }

      this.pendingLeads = importedLeads;
      this.closeDrawer();
      window.setTimeout(() => {
        const panel = document.querySelector(".preview-panel");
        if (panel) {
          const top =
            panel.getBoundingClientRect().top + window.scrollY - 96;
          window.scrollTo({ top, behavior: "smooth" });
        }
      }, 80);
    } catch (error) {
      this.parseError =
        error instanceof Error
          ? error.message
          : "Unable to parse the selected Excel file.";
      this.pendingLeads = [];
    }
  }

  updatePendingField(index: number, field: LeadField, value: string): void {
    if (!this.pendingLeads[index]) {
      return;
    }

    this.pendingLeads[index] = {
      ...this.pendingLeads[index],
      [field]: this.normalizeFieldValue(field, value),
    };
  }

  async saveLeads(): Promise<void> {
    this.clearMessages();

    if (!this.pendingLeads.length) {
      this.parseError = "Please choose an Excel file before saving.";
      return;
    }

    const existingKeys = new Set(
      this.savedLeads.map((lead) => this.leadKey(lead)),
    );
    const newLeads = this.pendingLeads.filter(
      (lead) => !existingKeys.has(this.leadKey(lead)),
    );
    const skippedCount = this.pendingLeads.length - newLeads.length;

    if (!newLeads.length) {
      this.successMessage = `All ${skippedCount} row${skippedCount === 1 ? "" : "s"} already exist and were ignored.`;
      this.pendingLeads = [];
      this.fileName = "";
      return;
    }

    this.loading = true;

    try {
      const created = await this.storageService.saveLeads(newLeads);
      this.savedLeads = [...created, ...this.savedLeads];
      this.currentPage = 1;

      const addedCount = created.length;
      if (skippedCount > 0) {
        this.successMessage = `${addedCount} row${addedCount === 1 ? "" : "s"} added. ${skippedCount} duplicate${skippedCount === 1 ? "" : "s"} ignored.`;
      } else {
        this.successMessage = `${addedCount} row${addedCount === 1 ? "" : "s"} added successfully.`;
      }

      this.pendingLeads = [];
      this.fileName = "";
    } catch {
      this.parseError = "Could not save leads to the server. Please try again.";
    } finally {
      this.loading = false;
    }
  }

  async updateSavedField(
    lead: LeadRecord,
    field: LeadField,
    value: string,
  ): Promise<void> {
    if (!lead.id) {
      return;
    }

    const normalizedValue = this.normalizeFieldValue(field, value);
    const previous = lead[field];
    const updatedLead: LeadRecord = {
      ...lead,
      [field]: normalizedValue,
    };

    const index = this.savedLeads.findIndex((item) => item.id === lead.id);
    if (index === -1) {
      return;
    }

    this.savedLeads[index] = updatedLead;
    this.savingFieldId = lead.id;

    try {
      const { id, createdAt, updatedAt, ...payload } = updatedLead;
      const saved = await this.storageService.updateLead(lead.id, payload, updatedAt);
      if (this.savedLeads[index] === updatedLead) this.savedLeads[index] = saved;
    } catch {
      if (this.savedLeads[index] === updatedLead) this.savedLeads[index] = { ...lead, [field]: previous };
      this.parseError = "Could not update the row on the server.";
    } finally {
      this.savingFieldId = null;
    }
  }

  onSearchInput(event: Event): void {
    this.searchQuery = (event.target as HTMLInputElement).value;
    this.currentPage = 1;
  }

  /** Turns the compact comments input into a textarea while it is edited. */
  startEditComment(lead: LeadRecord): void {
    if (!lead.id) return;
    const id = lead.id;
    this.editingCommentId = id;
    setTimeout(() => {
      const el = document.querySelector<HTMLTextAreaElement>(
        `textarea[data-comment-id="${id}"]`,
      );
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 0);
  }

  finishEditComment(): void {
    this.editingCommentId = null;
  }

  clearSearch(): void {
    this.searchQuery = "";
    this.statusFilter = "all";
    this.currentPage = 1;
  }

  onStatusFilterChange(event: Event): void {
    this.statusFilter = (event.target as HTMLSelectElement).value;
    this.currentPage = 1;
  }

  prevPage(): void {
    this.goToPage(this.currentPage - 1);
  }

  nextPage(): void {
    this.goToPage(this.currentPage + 1);
  }

  goToPage(page: number): void {
    this.currentPage = Math.min(Math.max(1, page), this.totalPages);
  }

  get filteredLeads(): LeadRecord[] {
    const query = this.searchQuery.trim().toLowerCase();
    const visible = this.savedLeads.filter(
      (lead) => Boolean(lead.archived) === this.showArchived,
    );
    const byStatus =
      this.statusFilter === "all"
        ? visible
        : visible.filter(
            (lead) =>
              (lead.status || "New").toLowerCase() ===
              this.statusFilter.toLowerCase(),
          );
    const leads = query
      ? byStatus.filter((lead) => this.getSearchableText(lead).includes(query))
      : byStatus;

    // New leads always sit on top; the rest keep the current sort order.
    return [...leads].sort((a, b) => {
      const byStatusGroup =
        (a.status === "New" ? 0 : 1) - (b.status === "New" ? 0 : 1);
      if (byStatusGroup !== 0) return byStatusGroup;
      const primary = this.compareLeads(a, b);
      if (primary !== 0) return primary;
      return this.compareTimestamps(b.createdAt, a.createdAt);
    });
  }

  sortBy(column: LeadSortColumn): void {
    if (this.sortColumn === column) {
      this.sortDir = this.sortDir === "asc" ? "desc" : "asc";
    } else {
      this.sortColumn = column;
      this.sortDir = "asc";
    }
    this.currentPage = 1;
  }

  sortArrow(column: LeadSortColumn): string {
    if (this.sortColumn !== column) return "↕";
    return this.sortDir === "asc" ? "↑" : "↓";
  }

  formatCreatedAt(value?: string): string {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  private compareLeads(a: LeadRecord, b: LeadRecord): number {
    const direction = this.sortDir === "asc" ? 1 : -1;
    if (this.sortColumn === "priority") {
      return (
        (this.priorityRank[a.priority ?? "low"] -
          this.priorityRank[b.priority ?? "low"]) *
        direction
      );
    }
    if (this.sortColumn === "createdAt") {
      return this.compareTimestamps(a.createdAt, b.createdAt) * direction;
    }
    const left = String(a[this.sortColumn] ?? "").toLowerCase();
    const right = String(b[this.sortColumn] ?? "").toLowerCase();
    return left.localeCompare(right) * direction;
  }

  private compareTimestamps(a?: string, b?: string): number {
    const left = a ? new Date(a).getTime() : 0;
    const right = b ? new Date(b).getTime() : 0;
    return left - right;
  }

  get paginatedLeads(): LeadRecord[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredLeads.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredLeads.length / this.pageSize));
  }

  get pageStart(): number {
    if (!this.filteredLeads.length) {
      return 0;
    }
    return (this.currentPage - 1) * this.pageSize + 1;
  }

  get pageEnd(): number {
    return Math.min(
      this.currentPage * this.pageSize,
      this.filteredLeads.length,
    );
  }

  get hasSearch(): boolean {
    return Boolean(this.searchQuery.trim());
  }

  getStatusClass(status: LeadStatus): string {
    return `status-select status-${status.toLowerCase()}`;
  }

  getPriorityClass(priority: LeadPriority): string {
    return `priority-select priority-${priority.toLowerCase().replace(/\s+/g, "-")}`;
  }

  /** Adds a scheme only when missing so the link stays a safe http(s) URL. */
  websiteHref(value: string): string {
    const raw = (value ?? "").trim();
    if (!raw) {
      return "";
    }
    return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  }

  get visibleIds(): string[] {
    return this.paginatedLeads.flatMap((lead) => (lead.id ? [lead.id] : []));
  }

  get selectedCount(): number {
    return this.selectedIds.size;
  }

  get archivedCount(): number {
    return this.savedLeads.filter((lead) => lead.archived).length;
  }

  clearSelection(): void {
    this.selectedIds.clear();
  }

  toggleArchivedView(): void {
    this.showArchived = !this.showArchived;
    this.selectedIds.clear();
    this.currentPage = 1;
  }

  async setArchive(archived: boolean, id?: string): Promise<void> {
    const ids = id ? [id] : [...this.selectedIds];
    if (!ids.length) return;
    try {
      await this.api.setArchived("lead", ids, archived);
      this.selectedIds.clear();
      await this.loadSavedLeads();
    } catch (error) {
      this.notification.error(
        error instanceof Error
          ? error.message
          : "Could not update the archive state.",
      );
    }
  }

  get allSelected(): boolean {
    const visible = this.visibleIds;
    return (
      visible.length > 0 && visible.every((id) => this.selectedIds.has(id))
    );
  }

  get someSelected(): boolean {
    const visible = this.visibleIds;
    const selectedVisible = visible.filter((id) => this.selectedIds.has(id));
    return (
      selectedVisible.length > 0 && selectedVisible.length < visible.length
    );
  }

  isSelected(leadId: string | undefined): boolean {
    return Boolean(leadId && this.selectedIds.has(leadId));
  }

  toggleSelection(leadId: string | undefined, event: Event): void {
    if (!leadId) {
      return;
    }

    const checked = (event.target as HTMLInputElement).checked;
    if (checked) {
      this.selectedIds.add(leadId);
    } else {
      this.selectedIds.delete(leadId);
    }
    this.selectedIds = new Set(this.selectedIds);
  }

  toggleSelectAll(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    for (const id of this.visibleIds) {
      if (checked) {
        this.selectedIds.add(id);
      } else {
        this.selectedIds.delete(id);
      }
    }
    this.selectedIds = new Set(this.selectedIds);
  }

  openDeleteConfirm(): void {
    if (!this.selectedIds.size) {
      return;
    }

    this.deleteConfirmOpen = true;
  }

  cancelDeleteConfirm(): void {
    this.deleteConfirmOpen = false;
  }

  get deleteConfirmMessage(): string {
    const count = this.selectedIds.size;
    return `You are about to delete ${count} lead${count === 1 ? "" : "s"}. This action cannot be undone.`;
  }

  async confirmDelete(): Promise<void> {
    if (!this.selectedIds.size) {
      this.deleteConfirmOpen = false;
      return;
    }

    const count = this.selectedIds.size;
    this.loading = true;
    this.clearMessages();

    try {
      await this.storageService.deleteLeads([...this.selectedIds]);
      this.selectedIds = new Set();
      this.deleteConfirmOpen = false;
      await this.loadSavedLeads();
      this.successMessage = `${count} lead${count === 1 ? "" : "s"} deleted.`;
    } catch {
      this.parseError = "Could not delete leads from the server.";
    } finally {
      this.loading = false;
    }
  }

  private normalizeHeader(value: unknown): string {
    return String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/\s*\/\s*/g, "/")
      .replace(/\s+/g, " ");
  }

  private parseRow(
    headerRow: string[],
    row: (string | number)[],
  ): LeadRecord | null {
    const normalizedRow = headerRow.reduce<Record<string, string>>(
      (acc, header, index) => {
        acc[header] = String(row[index] ?? "").trim();
        return acc;
      },
      {},
    );

    const anyCellHasValue = Object.values(normalizedRow).some(
      (value) => value.length > 0,
    );
    if (!anyCellHasValue) {
      return null;
    }

    const statusValue =
      normalizedRow["status"] ||
      normalizedRow["lead status"] ||
      normalizedRow["estado"];

    const contactEmails = (normalizedRow["contact email"] || normalizedRow["email"] || "")
      .split(";").map(email => email.trim()).filter(Boolean);
    const contactNames = (normalizedRow["contact name"] || normalizedRow["name"] || "")
      .split(";").map(name => name.trim());
    const contacts = contactEmails.map((email, idx) => ({
      email,
      name: contactNames[idx] ?? "",
      role: ""
    }));
    return {
      contacts,
      region:
        normalizedRow["region"] ||
        normalizedRow["region/area"] ||
        normalizedRow["area"] ||
        "",
      country: normalizedRow["country"] || "",
      organization:
        normalizedRow["organization"] ||
        normalizedRow["organization name"] ||
        normalizedRow["entity"] ||
        "",
      acronym: normalizedRow["acronym"] || "",
      entityType:
        normalizedRow["entity type"] || normalizedRow["type of entity"] || "",
      website: normalizedRow["website"] || "",
      contactEmail: contacts[0]?.email ?? "",
      climateSpecialty:
        normalizedRow["climate specialty/profile"] ||
        normalizedRow["climate specialty"] ||
        normalizedRow["climate specialty profile"] ||
        "",
      comments: normalizedRow["comments"] || normalizedRow["comment"] || "",
      status: this.normalizeStatus(statusValue),
      priority: this.normalizePriority(
        normalizedRow["priority"] || normalizedRow["prioridad"] || "",
      ),
    };
  }

  private normalizeStatus(value: string): LeadStatus {
    const statusOption = this.statusOptions.find(
      (status) => status.toLowerCase() === String(value).trim().toLowerCase(),
    );
    return statusOption ?? DEFAULT_LEAD_STATUS;
  }

  private normalizePriority(value: string): LeadPriority {
    const normalized = String(value).trim().toLowerCase();
    // Imported files may still carry the old top-level label.
    if (normalized === "critical") return "very high";
    const priorityOption = this.priorityOptions.find(
      (priority) => priority.toLowerCase() === normalized,
    );
    return priorityOption ?? "low";
  }

  private normalizeFieldValue(field: LeadField, value: string): LeadRecord[LeadField] {
    if (field === "status") {
      return this.normalizeStatus(value);
    }
    if (field === "priority") {
      return this.normalizePriority(value);
    }
    return value;
  }

  private leadKey(lead: LeadRecord): string {
    const email = lead.contactEmail.trim().toLowerCase();
    if (email) {
      return `email:${email}`;
    }

    return [lead.organization, lead.country, lead.acronym, lead.region!]
      .map((value) => value.trim().toLowerCase())
      .join("|");
  }

  private getSearchableText(lead: LeadRecord): string {
    return [
      lead.region,
      lead.country,
      lead.organization,
      lead.acronym,
      lead.entityType,
      lead.website,
      lead.contactEmail,
      ...(lead.contacts ?? []).map(contact => contact.email),
      lead.climateSpecialty,
      lead.comments,
      lead.status,
      lead.priority,
    ]
      .join(" ")
      .toLowerCase();
  }

  private clampCurrentPage(): void {
    if (this.currentPage > this.totalPages) {
      this.currentPage = this.totalPages;
    }
    if (this.currentPage < 1) {
      this.currentPage = 1;
    }
  }

  private clearMessages(): void {
    this.parseError = "";
    this.successMessage = "";
  }
}
