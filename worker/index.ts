/**
 * Cloudflare Worker API for the Averacapital GCF portal.
 *
 * The Angular SPA is served from the ASSETS binding. Every request to
 * /api/* is handled here first (see `assets.run_worker_first` in
 * wrangler.jsonc) and never reaches the static-asset layer.
 *
 * Storage layout
 *  - D1  (binding DB)        -> applicants + leads tables (see worker/schema.sql)
 *  - R2  (binding DOCUMENTS) -> uploaded PDFs/documents, served via /api/files/*
 *
 * Auth
 *  - Staff logins issue expiring, per-user bearer sessions.
 *  - The legacy API token grants admin API access, but never superadmin access.
 *  - Applicant submissions and file uploads stay public, matching the
 *    previous direct-to-browser storage behaviour.
 */

type JsonObject = Record<string, unknown>;
import { GROQ_ENDPOINT, GROQ_MODEL } from './groq-config';
import { exactCountryCode } from '../src/app/shared/data/countries';
import { collectPolicies, assessPriorities, compareProjects, type marketEvidence } from './opportunity-intelligence/market';
import { policySnapshot, refreshPolicies, reportPolicies } from './opportunity-intelligence/policy-cache';
import { assessFunding, shortlist } from './opportunity-intelligence/pathway-analysis';
import { researchFunding, researchProfiles, includeProfiles } from './opportunity-intelligence/funding';
import { assemble, initialCatalog, progress, validCatalog } from './opportunity-intelligence/analysis';
import { assembleNarrative } from './opportunity-intelligence/narrative';
import { checkEvidence } from './opportunity-intelligence/evidence-checks';
import type { ExpertReview, ResearchOutput } from '../src/app/models/opportunity-review';
import type { RouteRule, ReviewTask } from '../src/app/models/opportunity-workflow';
import { dispositions } from '../src/app/models/opportunity-workflow';
import { validateDetails } from './opportunity-intelligence/review-details';
import { compareGates, predictGates } from './opportunity-intelligence/pilot';
import type { ExpertDetails } from '../src/app/models/opportunity-workflow';
import { opportunityPdf } from '../src/app/pages/opportunity-intelligence/opportunity-pdf';
import { opportunityAnalytics } from './opportunity-intelligence/analytics';
import { reportFonts } from './opportunity-intelligence/report-fonts';
import { TemporaryResearchError, type ResearchProviders } from './opportunity-intelligence/structured-research';
import { reviewPathways } from './opportunity-intelligence/pathway-review';
import { decodeReview, expertScoring } from './opportunity-intelligence/expert-scoring';
import { boundedBytes, pdfSections } from './opportunity-intelligence/document-text';
import { MAX_SCAN_PAGES, scanPdf, visionToken, visualBudget, visualTable, type ScanJob } from './opportunity-intelligence/scan';
import { officeSections } from './opportunity-intelligence/office-text';
import type { PolicyExcerpt } from '../src/app/models/opportunity-policy';
import { identifyOpportunities, developConcepts } from './opportunity-intelligence/concepts';
import { institutionalSources, researchInstitution, researchText } from './opportunity-intelligence/institution';
import { PRIVATE_PREFIX, MAX_EVIDENCE_BYTES, evidenceKey, validateEvidence, signDownload, verifyDownload, type PrivateEvidence } from './opportunity-intelligence/files';
import { applies, intakeError, intakeSteps, type IntakeValues, type IntakeDocument, type LocalReading } from '../src/app/models/opportunity-intake';

import {
  renderEmailHtml,
  renderEmailText,
  type EmailContent,
} from './email';
import {
  buildRiskReportPdf,
  type RiskReportInput,
} from './risk-report-pdf';

interface Env {
  ASSETS: AssetsFetcher;
  DB: D1DatabaseLike;
  DOCUMENTS: R2BucketLike;
  API_TOKEN?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  /** JSON map of username -> password, e.g. {"hatyja":"asier"} */
  ADMIN_ACCOUNTS?: string;
  /** Comma-separated origins allowed to call this API cross-origin (e.g. the Vercel URL) */
  CORS_ORIGINS?: string;
  /** Resend API key. When missing, emails fall back to Gmail compose in the UI. */
  RESEND_API_KEY?: string;
  /** Groq API key used by the admin AI risk analysis (browser search tool). */
  GROQ_API_KEY?: string;
  /** Optional Gemini key used only when Groq rate-limits an Opportunity Intelligence call. */
  GEMINI_API_KEY?: string;
  /** Optional Gemini model override for that fallback (defaults to gemini-3.5-flash-lite). */
  GEMINI_MODEL?: string;
  /** Optional Groq model override (defaults to openai/gpt-oss-20b). */
  GROQ_MODEL?: string;
  OPPORTUNITY_DAILY_JOB_LIMIT?: string;
  OPPORTUNITY_VISION_SERVICE_ACCOUNT?: string;
  OPPORTUNITY_VISION_MONTHLY_PAGES?:string;
  OPPORTUNITY_VISUAL_USD_LIMIT?:string;
  OPPORTUNITY_STAGE_TOKEN_LIMIT?: string;
  OPPORTUNITY_USD_PER_MILLION?: string;
  OPPORTUNITY_REVIEW_FEE?: string;
  OPPORTUNITY_REVIEW_ETA?: string;
  OPPORTUNITY_REVIEWER_ID?: string;
  OPPORTUNITY_ATTACHMENT_RETENTION_DAYS?: string;
  /** Public contact inbox (defaults to contact@averacapitalaccess.com). */
  CONTACT_EMAIL?: string;
  /** Sender for automatic emails (defaults to noreply@averacapitalaccess.com). */
  NOREPLY_EMAIL?: string;
  /** Public site origin used for logo, CTA links and the footer (defaults to https://averacapitalaccess.com). */
  SITE_URL?: string;
}

/* ------------------------------------------------------------------ *
 * Minimal Workers runtime types (avoids adding @cloudflare/workers-types)
 * ------------------------------------------------------------------ */

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

interface D1ResultLike<T> {
  results?: T[];
}

interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first<T = JsonObject>(): Promise<T | null>;
  all<T = JsonObject>(): Promise<D1ResultLike<T>>;
  run(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<unknown[]>;
}

interface R2HttpMetadata {
  contentType?: string;
  contentDisposition?: string;
  cacheControl?: string;
}
interface R2CustomMetadata {
  [key: string]: string;
}

interface R2ObjectBodyLike extends R2ObjectLike {
  body: ReadableStream;
}

interface R2ObjectLike {
  key: string;
  version?: string;
  size: number;
  uploaded?: string | Date;
  httpMetadata?: R2HttpMetadata;
  customMetadata?: R2CustomMetadata;
}

interface R2ObjectsLike {
  objects: R2ObjectLike[];
  truncated: boolean;
  cursor?: string;
}

interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: R2HttpMetadata; customMetadata?: R2CustomMetadata },
  ): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string | string[]): Promise<void>;
  list(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
    include?: ('httpMetadata' | 'customMetadata')[];
  }): Promise<R2ObjectsLike>;
}

/* ------------------------------------------------------------------ *
 * Domain types (mirror src/app/models/applicant.model.ts)
 * ------------------------------------------------------------------ */

type SubmissionStatus = 'Pending' | 'Passed' | 'Failed';

const SUBMISSION_STATUSES: SubmissionStatus[] = ['Pending', 'Passed', 'Failed'];
const LEAD_STATUSES = ['New', 'Pending', 'Contacted', 'Qualified', 'Rejected'];
const LEAD_PRIORITIES = ['low', 'medium', 'high', 'very high'];

interface StagePayload {
  submittedAt: string;
  data: JsonObject;
}

interface ReviewSentLog {
  sentAt: string;
  recipient: string;
  /** Snapshot of the notes at send time, so later admin edits stay private. */
  notes?: Record<string, string>;
}

interface ApplicantAdmin {
  status: SubmissionStatus;
  reviewNotes: Record<string, string>;
  lastReviewSent: ReviewSentLog | null;
}

interface ApplicantRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  stage1: StagePayload | null;
  stage2: StagePayload | null;
  admin: ApplicantAdmin;
  extensions: JsonObject;
  archived: boolean;
}

interface ApplicantRow {
  id: string;
  created_at: string;
  updated_at: string;
  stage1: string | null;
  stage2: string | null;
  admin: string | null;
  extensions: string | null;
  archived?: number | null;
}

interface LeadRecord {
  contacts: { email: string; role: string }[];
  contactedBy?: string;
  /** Organization created when the lead was qualified. */
  organizationId?: string;
  id: string;
  region: string;
  country: string;
  organization: string;
  acronym: string;
  entityType: string;
  website: string;
  contactEmail: string;
  climateSpecialty: string;
  comments: string;
  status: string;
  contactName: string;
  contactRole: string;
  objective: string;
  financing: string;
  timeline: string;
  operatingHistory: string;
  availableDocuments: string[];
  projectStage: string;
  projectCountry: string;
  projectSector: string;
  accessType: string;
  complianceIssues: string;
  challenge: string;
  engagement: string;
  consent: boolean;
  readinessScore: number;
  suggestedRoute: string;
  source: string;
  /** Drives the admin leads ordering: very high first, low last. */
  priority?: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
}

interface LeadRow {
  contacts: string | null;
  contacted_by: string | null;
  id: string;
  region: string | null;
  country: string | null;
  organization: string | null;
  acronym: string | null;
  entity_type: string | null;
  website: string | null;
  contact_email: string | null;
  climate_specialty: string | null;
  comments: string | null;
  status: string | null;
  contact_name: string | null;
  contact_role: string | null;
  objective: string | null;
  financing: string | null;
  timeline: string | null;
  operating_history: string | null;
  available_documents: string | null;
  project_stage: string | null;
  project_country: string | null;
  project_sector: string | null;
  access_type: string | null;
  compliance_issues: string | null;
  challenge: string | null;
  engagement: string | null;
  consent: number | null;
  readiness_score: number | null;
  suggested_route: string | null;
  source: string | null;
  /** low | medium | high | very high. */
  priority: string | null;
  created_at: string;
  updated_at: string;
  archived?: number | null;
  organization_id?: string | null;
}

interface OrganizationRow {
  id: string;
  name: string | null;
  acronym: string | null;
  acronym_norm: string | null;
  legal_address: string | null;
  operational_address: string | null;
  website: string | null;
  country: string | null;
  entity_type: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  risk_score: number | null;
  risk_notes: string | null;
  admin_notes: string | null;
  ai_risk_summary: string | null;
  ai_risk_analyzed_at: string | null;
  accreditation_status: string | null;
  priority_level: string | null;
  audit_enabled: number | null;
  audit_governance: number | null;
  audit_financial: number | null;
  audit_delivery: number | null;
  audit_climate: number | null;
  audit_transparency: number | null;
  audit_benchmark: number | null;
  audit_confidence: number | null;
  audit_risk_band: string | null;
  audit_firm: string | null;
  audit_date: string | null;
  audit_report_url: string | null;
  audit_notes: string | null;
  audit_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

interface OrganizationRecord {
  id: string;
  name: string;
  acronym: string;
  legalAddress: string;
  operationalAddress: string;
  website: string;
  country: string;
  entityType: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  // Admin-editable fields
  riskScore: number | null;
  riskNotes: string;
  adminNotes: string;
  /** Descriptive summary produced by the last AI risk analysis. */
  aiRiskSummary: string | null;
  aiRiskAnalyzedAt: string | null;
  accreditationStatus: string;
  priorityLevel: string;
  auditEnabled: boolean;
  auditGovernance: number | null;
  auditFinancial: number | null;
  auditDelivery: number | null;
  auditClimate: number | null;
  auditTransparency: number | null;
  auditBenchmark: number | null;
  auditConfidence: number | null;
  auditRiskBand: string | null;
  auditFirm: string;
  auditDate: string | null;
  auditReportUrl: string;
  auditNotes: string;
  auditUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function emptyAuditFields(): Pick<
  OrganizationRecord,
  | 'auditEnabled'
  | 'auditGovernance'
  | 'auditFinancial'
  | 'auditDelivery'
  | 'auditClimate'
  | 'auditTransparency'
  | 'auditBenchmark'
  | 'auditConfidence'
  | 'auditRiskBand'
  | 'auditFirm'
  | 'auditDate'
  | 'auditReportUrl'
  | 'auditNotes'
  | 'auditUpdatedAt'
> {
  return {
    auditEnabled: false,
    auditGovernance: null,
    auditFinancial: null,
    auditDelivery: null,
    auditClimate: null,
    auditTransparency: null,
    auditBenchmark: null,
    auditConfidence: null,
    auditRiskBand: null,
    auditFirm: '',
    auditDate: null,
    auditReportUrl: '',
    auditNotes: '',
    auditUpdatedAt: null,
  };
}

/** A skill is a reusable research instruction for the AI risk analysis. */
interface RiskSkill {
  id: string;
  title: string;
  description: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface RiskSkillRow {
  id: string;
  title: string;
  description: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

type DraftForm = 'stage1' | 'readiness';

const DRAFT_TABLES: Record<DraftForm, string> = {
  stage1: 'stage1_drafts',
  readiness: 'readiness_drafts',
};

const DEFAULT_ADMIN: ApplicantAdmin = {
  status: 'Pending',
  reviewNotes: {},
  lastReviewSent: null,
};

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_BATCH_IDS = 500;

/**
 * R2 layout: `<scope>/<entityId>/<section>/<uuid>-<file name>`.
 *  - organizations -> applicants (stage 1 & 2) and readiness applications
 *  - leads         -> lead documents
 */
const UPLOAD_SCOPES = ['organizations', 'leads'] as const;
type UploadScope = (typeof UPLOAD_SCOPES)[number];

/** Keys written before the folder layout existed; still readable/deletable. */
const LEGACY_UPLOAD_PREFIX = 'gcf-applicants/';

const UPLOAD_KEY_PREFIXES = [
  ...UPLOAD_SCOPES.map((scope) => `${scope}/`),
  LEGACY_UPLOAD_PREFIX,
];

/** One path segment: letters, digits, dot, dash, underscore. No slashes. */
const KEY_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

/** Applicant ids generated by the client wizard (UUID) or by this Worker. */
const APPLICANT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{5,79}$/;

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function empty(status = 204): Response {
  return new Response(null, { status });
}

function methodNotAllowed(allow: string): Response {
  return json({ error: `Method not allowed. Use ${allow}.` }, 405);
}

function corsHeaders(env: Env, origin: string | null): Record<string, string> {
  if (!origin) return {};

  const allowed = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  if (!allowed.includes('*') && !allowed.includes(origin)) {
    return {};
  }

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

async function readJson<T>(request: Request): Promise<T> {
  const text = await request.text();
  if (!text) {
    throw new HttpError(400, 'Request body is required.');
  }
  if (text.length > MAX_JSON_BYTES) {
    throw new HttpError(413, 'Request body is too large.');
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON body.');
  }
}

function asObject(value: unknown, field: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, `"${field}" must be an object.`);
  }
  return value as JsonObject;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new HttpError(400, `"${field}" must be a string.`);
  }
  return value;
}

/** Reads an optional string field, returning '' when absent or not a string. */
function readText(source: JsonObject, key: string): string {
  const value = source[key];
  return typeof value === 'string' ? value.trim() : '';
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Validates an organization / applicant id coming from the client. */
function assertEntityId(id: string): void {
  if (!APPLICANT_ID_PATTERN.test(id) || id.includes('..')) {
    throw new HttpError(400, '"id" is not valid.');
  }
}

/** Reads an entity id, generating one when the client omits it. */
function readEntityId(raw: unknown): string {
  if (raw === undefined || raw === null) {
    return generateId();
  }
  if (typeof raw !== 'string') {
    throw new HttpError(400, '"id" must be a string.');
  }
  const id = raw.trim();
  assertEntityId(id);
  return id;
}

function stripTrailingSlash(path: string): string {
  if (path.length > 1 && path.endsWith('/')) {
    return path.slice(0, -1);
  }
  return path;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (cleaned || 'file').slice(0, 120);
}

function resourceTypeFor(contentType: string): 'image' | 'video' | 'raw' {
  if (contentType.startsWith('image/')) return 'image';
  if (contentType.startsWith('video/')) return 'video';
  return 'raw';
}

/* ------------------------------------------------------------------ *
 * Row <-> record mapping
 * ------------------------------------------------------------------ */

function normalizeAdmin(raw: unknown): ApplicantAdmin {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ADMIN };
  }
  const admin = raw as Partial<ApplicantAdmin>;
  const status = SUBMISSION_STATUSES.includes(admin.status as SubmissionStatus)
    ? (admin.status as SubmissionStatus)
    : 'Pending';
  return {
    status,
    reviewNotes:
      admin.reviewNotes && typeof admin.reviewNotes === 'object'
        ? admin.reviewNotes
        : {},
    lastReviewSent: admin.lastReviewSent ?? null,
  };
}

function normalizeStage(raw: unknown): StagePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const stage = raw as Partial<StagePayload>;
  return {
    submittedAt:
      typeof stage.submittedAt === 'string'
        ? stage.submittedAt
        : new Date().toISOString(),
    data:
      stage.data && typeof stage.data === 'object'
        ? (stage.data as JsonObject)
        : {},
  };
}

function rowToApplicant(row: ApplicantRow): ApplicantRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stage1: normalizeStage(parseJson<unknown>(row.stage1, null)),
    stage2: normalizeStage(parseJson<unknown>(row.stage2, null)),
    admin: normalizeAdmin(parseJson<unknown>(row.admin, null)),
    extensions: parseJson<JsonObject>(row.extensions, {}),
    archived: row.archived === 1,
  };
}

function rowToLead(row: LeadRow): LeadRecord {
  const contacts = parseJson<LeadRecord['contacts'] | null>(row.contacts, null)
    ?? legacyContacts(row.contact_email ?? '', row.contact_role ?? '');
  return {
    contacts,
    contactedBy: row.contacted_by ?? undefined,
    organizationId: row.organization_id ?? undefined,
    id: row.id,
    region: row.region ?? '',
    country: row.country ?? '',
    organization: row.organization ?? '',
    acronym: row.acronym ?? '',
    entityType: row.entity_type ?? '',
    website: row.website ?? '',
    contactEmail: contacts.find(c => c.email === row.contact_email)?.email ?? contacts[0]?.email ?? '',
    climateSpecialty: row.climate_specialty ?? '',
    comments: row.comments ?? '',
    status: row.status ?? 'New',
    contactName: row.contact_name ?? '',
    contactRole: row.contact_role ?? '',
    objective: row.objective ?? '',
    financing: row.financing ?? '',
    timeline: row.timeline ?? '',
    operatingHistory: row.operating_history ?? '',
    availableDocuments: parseJson<string[]>(row.available_documents, []),
    projectStage: row.project_stage ?? '',
    projectCountry: row.project_country ?? '',
    projectSector: row.project_sector ?? '',
    accessType: row.access_type ?? '',
    complianceIssues: row.compliance_issues ?? '',
    challenge: row.challenge ?? '',
    engagement: row.engagement ?? '',
    consent: row.consent === 1,
    readinessScore: row.readiness_score ?? 0,
    suggestedRoute: row.suggested_route ?? '',
    source: row.source ?? 'manual',
    priority: row.priority ?? 'low',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archived: row.archived === 1,
  };
}

/* ------------------------------------------------------------------ *
 * Organizations
 * ------------------------------------------------------------------ */

function rowToOrganization(row: OrganizationRow): OrganizationRecord {
  return {
    id: row.id,
    name: row.name ?? '',
    acronym: row.acronym ?? '',
    legalAddress: row.legal_address ?? '',
    operationalAddress: row.operational_address ?? '',
    website: row.website ?? '',
    country: row.country ?? '',
    entityType: row.entity_type ?? '',
    contactName: row.contact_name ?? '',
    contactEmail: row.contact_email ?? '',
    contactPhone: row.contact_phone ?? '',
    riskScore: row.risk_score ?? null,
    riskNotes: row.risk_notes ?? '',
    adminNotes: row.admin_notes ?? '',
    aiRiskSummary: row.ai_risk_summary ?? null,
    aiRiskAnalyzedAt: row.ai_risk_analyzed_at ?? null,
    accreditationStatus: row.accreditation_status ?? 'not_started',
    priorityLevel: row.priority_level ?? 'normal',
    auditEnabled: row.audit_enabled === 1,
    auditGovernance: row.audit_governance ?? null,
    auditFinancial: row.audit_financial ?? null,
    auditDelivery: row.audit_delivery ?? null,
    auditClimate: row.audit_climate ?? null,
    auditTransparency: row.audit_transparency ?? null,
    auditBenchmark: row.audit_benchmark ?? null,
    auditConfidence: row.audit_confidence ?? null,
    auditRiskBand: row.audit_risk_band ?? null,
    auditFirm: row.audit_firm ?? '',
    auditDate: row.audit_date ?? null,
    auditReportUrl: row.audit_report_url ?? '',
    auditNotes: row.audit_notes ?? '',
    auditUpdatedAt: row.audit_updated_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeAcronym(value: string): string {
  return value.trim().toLowerCase();
}

function readOrgFields(body: JsonObject): OrganizationRecord {
  const pick = (key: string): string => {
    const value = body[key];
    return typeof value === 'string' ? value.trim() : '';
  };

  const pickNumber = (key: string): number | null => {
    const value = body[key];
    if (value === null || value === undefined || value === '') return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  };

  const organization: OrganizationRecord = {
    id: '',
    name: pick('name'),
    acronym: pick('acronym'),
    legalAddress: pick('legalAddress'),
    operationalAddress: pick('operationalAddress'),
    website: pick('website'),
    country: pick('country'),
    entityType: pick('entityType'),
    contactName: pick('contactName'),
    contactEmail: pick('contactEmail'),
    contactPhone: pick('contactPhone'),
    riskScore: pickNumber('riskScore'),
    riskNotes: pick('riskNotes'),
    adminNotes: pick('adminNotes'),
    aiRiskSummary: pick('aiRiskSummary') || null,
    aiRiskAnalyzedAt: pick('aiRiskAnalyzedAt') || null,
    accreditationStatus: pick('accreditationStatus') || 'not_started',
    priorityLevel: pick('priorityLevel') || 'normal',
    auditEnabled: body.auditEnabled === true || body.auditEnabled === 1,
    auditGovernance: pickNumber('auditGovernance'),
    auditFinancial: pickNumber('auditFinancial'),
    auditDelivery: pickNumber('auditDelivery'),
    auditClimate: pickNumber('auditClimate'),
    auditTransparency: pickNumber('auditTransparency'),
    auditBenchmark: pickNumber('auditBenchmark'),
    auditConfidence: pickNumber('auditConfidence'),
    auditRiskBand: pick('auditRiskBand') || null,
    auditFirm: pick('auditFirm'),
    auditDate: pick('auditDate') || null,
    auditReportUrl: pick('auditReportUrl'),
    auditNotes: pick('auditNotes'),
    auditUpdatedAt: pick('auditUpdatedAt') || null,
    createdAt: '',
    updatedAt: '',
  };

  return organization;
}

async function findAcronymOwner(
  env: Env,
  acronym: string,
  excludeId: string,
): Promise<string | null> {
  const row = await env.DB.prepare(
    'SELECT id FROM organizations WHERE acronym_norm = ?',
  )
    .bind(normalizeAcronym(acronym))
    .first<{ id: string }>();

  if (!row || row.id === excludeId) return null;
  return row.id;
}

/**
 * Creates the organization on first write and keeps its profile in sync on
 * later writes. `name` and `acronym` are immutable once the organization
 * exists: they identify it and the acronym is unique across the platform.
 */
async function saveOrganization(
  env: Env,
  id: string,
  input: OrganizationRecord,
  activity?: { actor: StaffActor; ip: string },
): Promise<OrganizationRecord> {
  const now = new Date().toISOString();
  const existing = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(id)
    .first<OrganizationRow>();

  if (!existing) {
    if (!input.name) {
      throw new HttpError(400, 'Organization name is required.');
    }
    if (!input.acronym) {
      throw new HttpError(400, 'Organization acronym is required.');
    }
    if (await findAcronymOwner(env, input.acronym, id)) {
      throw new HttpError(
        409,
        `The acronym "${input.acronym}" is already registered. Please use a different one.`,
      );
    }

    await env.DB.prepare(
      `INSERT INTO organizations (
         id, name, acronym, acronym_norm, legal_address, operational_address,
         website, country, entity_type, contact_name, contact_email,
         contact_phone, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        input.name,
        input.acronym,
        normalizeAcronym(input.acronym),
        input.legalAddress,
        input.operationalAddress,
        input.website,
        input.country,
        input.entityType,
        input.contactName,
        input.contactEmail,
        input.contactPhone,
        now,
        now,
      )
      .run();

    if (activity) {
      await activityStatement(env, activity.actor, 'org_create', {
        entity: id,
        detail: input.name,
        ip: activity.ip,
      }).run();
    }

    return { ...input, id, createdAt: now, updatedAt: now };
  }

  await env.DB.prepare(
    `UPDATE organizations
        SET legal_address = ?, operational_address = ?, website = ?,
            country = ?, entity_type = ?, contact_name = ?,
            contact_email = ?, contact_phone = ?, updated_at = ?
      WHERE id = ?`,
  )
    .bind(
      input.legalAddress || existing.legal_address || '',
      input.operationalAddress || existing.operational_address || '',
      input.website || existing.website || '',
      input.country || existing.country || '',
      input.entityType || existing.entity_type || '',
      input.contactName || existing.contact_name || '',
      input.contactEmail || existing.contact_email || '',
      input.contactPhone || existing.contact_phone || '',
      now,
      id,
    )
    .run();

  const updated = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(id)
    .first<OrganizationRow>();

  if (activity) {
    await activityStatement(env, activity.actor, 'org_update', {
      entity: id,
      detail: updated?.name || existing.name,
      ip: activity.ip,
    }).run();
  }

  return updated ? rowToOrganization(updated) : { ...input, id, createdAt: now, updatedAt: now };
}

/** Organization profile derived from a pre-screening (stage 1) payload. */
function organizationFromStage1(data: JsonObject): OrganizationRecord {
  const read = (key: string): string => {
    const value = data[key];
    return typeof value === 'string' ? value.trim() : '';
  };

  return {
    id: '',
    name: read('applicantName'),
    acronym: read('applicantAcronym'),
    legalAddress: read('legalAddress'),
    operationalAddress: read('operationalAddress'),
    website: read('website'),
    country:
      read('hqLocation') ||
      read('countryOfOperation') ||
      read('headquartersCountry'),
    entityType: read('typeOfEntity'),
    contactName: read('primaryContactName'),
    contactEmail: read('primaryContactEmail'),
    contactPhone: read('primaryContactPhone'),
    riskScore: null,
    riskNotes: '',
    adminNotes: '',
    aiRiskSummary: null,
    aiRiskAnalyzedAt: null,
    accreditationStatus: 'not_started',
    priorityLevel: 'normal',
    ...emptyAuditFields(),
    createdAt: '',
    updatedAt: '',
  };
}

/** Organization profile derived from a readiness payload. */
function organizationFromReadiness(data: JsonObject): OrganizationRecord {
  const metadata =
    data.metadata && typeof data.metadata === 'object'
      ? (data.metadata as JsonObject)
      : {};
  const read = (key: string): string => {
    const value = metadata[key];
    return typeof value === 'string' ? value.trim() : '';
  };

  return {
    id: '',
    name: read('organizationLegalName'),
    acronym: read('organizationAcronym'),
    legalAddress: '',
    operationalAddress: '',
    website: '',
    country: read('country'),
    entityType: read('entityType'),
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    riskScore: null,
    riskNotes: '',
    adminNotes: '',
    aiRiskSummary: null,
    aiRiskAnalyzedAt: null,
    accreditationStatus: 'not_started',
    priorityLevel: 'normal',
    ...emptyAuditFields(),
    createdAt: '',
    updatedAt: '',
  };
}

async function getOrganization(env: Env, id: string): Promise<Response> {
  assertEntityId(id);
  const row = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(id)
    .first<OrganizationRow>();

  return json({ organization: row ? rowToOrganization(row) : null });
}

async function putOrganization(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  assertEntityId(id);
  const body = await readJson<JsonObject>(request);
  const organization = await saveOrganization(
    env,
    id,
    readOrgFields(body),
    await activityContext(env, request),
  );
  return json({ organization });
}

/** Profile fields an organization may change from its own portal page. */
const ORGANIZATION_PROFILE_FIELDS = [
  'legalAddress',
  'operationalAddress',
  'website',
  'country',
  'entityType',
  'contactName',
  'contactPhone',
];

/**
 * Applicant-facing profile update. Strict allow-list: identity fields
 * (name, acronym, contactEmail), metadata and all admin/audit fields are
 * rejected instead of silently ignored.
 */
async function updateOrganizationProfile(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  assertEntityId(id);
  const body = await readJson<JsonObject>(request);

  const forbidden = Object.keys(body).filter(
    (key) => !ORGANIZATION_PROFILE_FIELDS.includes(key),
  );
  if (forbidden.length > 0) {
    throw new HttpError(
      400,
      `Fields cannot be changed from the organization profile: ${forbidden.join(', ')}.`,
    );
  }

  const updates: string[] = [];
  const values: unknown[] = [];
  for (const field of ORGANIZATION_PROFILE_FIELDS) {
    if (body[field] !== undefined) {
      const col = field.replace(/([A-Z])/g, '_$1').toLowerCase();
      updates.push(`${col} = ?`);
      values.push(typeof body[field] === 'string' ? body[field].trim() : String(body[field]));
    }
  }

  if (updates.length === 0) {
    throw new HttpError(400, 'No valid fields provided.');
  }

  const existing = await env.DB.prepare('SELECT id FROM organizations WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    throw new HttpError(404, 'Organization not found.');
  }

  updates.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);

  await env.DB.prepare(
    `UPDATE organizations SET ${updates.join(', ')} WHERE id = ?`,
  )
    .bind(...values)
    .run();

  const row = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(id)
    .first<OrganizationRow>();

  return json({ organization: row ? rowToOrganization(row) : null });
}

/** Admin: update editable fields for an organization. */
async function updateOrganizationAdmin(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  assertEntityId(id);
  const body = await readJson<JsonObject>(request);

  const allowedFields = [
    // Identity fields are immutable for applicants (PUT /api/organizations/:id)
    // but an admin may correct them from the organization editor.
    'name',
    'acronym',
    'contactEmail',
    'riskScore',
    'riskNotes',
    'adminNotes',
    'accreditationStatus',
    'priorityLevel',
    'auditEnabled',
    'auditGovernance',
    'auditFinancial',
    'auditDelivery',
    'auditClimate',
    'auditTransparency',
    'auditBenchmark',
    'auditConfidence',
    'auditRiskBand',
    'auditFirm',
    'auditDate',
    'auditReportUrl',
    'auditNotes',
  ];
  const numericFields = new Set([
    'riskScore',
    'auditGovernance',
    'auditFinancial',
    'auditDelivery',
    'auditClimate',
    'auditTransparency',
    'auditBenchmark',
    'auditConfidence',
  ]);
  const auditFields = new Set(allowedFields.filter((f) => f.startsWith('audit')));

  const updates: string[] = [];
  const values: unknown[] = [];
  let auditChanged = false;

  for (const field of allowedFields) {
    if (body[field] !== undefined) {
      const col = field.replace(/([A-Z])/g, '_$1').toLowerCase();
      updates.push(`${col} = ?`);
      if (auditFields.has(field)) auditChanged = true;
      if (numericFields.has(field)) {
        const num = body[field];
        values.push(num === null || num === '' ? null : Number(num));
      } else if (field === 'auditEnabled') {
        values.push(body[field] === true || body[field] === 1 || body[field] === 'true' ? 1 : 0);
      } else {
        values.push(typeof body[field] === 'string' ? body[field].trim() : String(body[field]));
      }
    }
  }

  if (updates.length === 0) {
    return json({ error: 'No valid fields provided.' }, 400);
  }

  // Keep the normalized acronym in sync with the editable value and reject
  // duplicates, exactly like the creation path does.
  if (body.acronym !== undefined) {
    const acronym = typeof body.acronym === 'string' ? body.acronym.trim() : '';
    if (!acronym) {
      return json({ error: 'Organization acronym is required.' }, 400);
    }
    if (await findAcronymOwner(env, acronym, id)) {
      return json(
        { error: `The acronym "${acronym}" is already registered.` },
        409,
      );
    }
    updates.push('acronym_norm = ?');
    values.push(normalizeAcronym(acronym));
  }

  if (auditChanged) {
    updates.push('audit_updated_at = ?');
    values.push(new Date().toISOString());
  }

  updates.push('updated_at = ?');
  values.push(new Date().toISOString());
  values.push(id);

  await env.DB.prepare(
    `UPDATE organizations SET ${updates.join(', ')} WHERE id = ?`,
  )
    .bind(...values)
    .run();

  const row = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(id)
    .first<OrganizationRow>();

  const actor = actors.get(request);
  if (actor) {
    await activityStatement(env, actor, 'org_update', {
      entity: id,
      detail: row?.name ?? (typeof body.name === 'string' ? body.name : null),
      ip: clientIp(request),
    }).run();
  }

  return json({ organization: row ? rowToOrganization(row) : null });
}

/* ------------------------------------------------------------------ *
 * AI risk analysis — global skills + Groq browser search
 * ------------------------------------------------------------------ */

function riskSkillFromRow(row: RiskSkillRow): RiskSkill {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listRiskSkills(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT id, title, description, sort_order, created_at, updated_at
       FROM risk_skills
      ORDER BY sort_order ASC, created_at ASC`,
  ).all<RiskSkillRow>();
  return json({ skills: (results ?? []).map(riskSkillFromRow) });
}

function readSkillInput(body: JsonObject): { title: string; description: string } | null {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (!title || !description) return null;
  return { title: title.slice(0, 200), description: description.slice(0, 4000) };
}

async function createRiskSkill(request: Request, env: Env): Promise<Response> {
  const input = readSkillInput(await readJson<JsonObject>(request));
  if (!input) return json({ error: 'Title and description are required.' }, 400);

  const counts = await env.DB.prepare('SELECT COUNT(*) AS count FROM risk_skills')
    .all<{ count: number }>();
  const sortOrder = Number(counts.results?.[0]?.count ?? 0);
  const now = new Date().toISOString();
  const skill: RiskSkill = {
    id: crypto.randomUUID(),
    ...input,
    sortOrder,
    createdAt: now,
    updatedAt: now,
  };

  await env.DB.prepare(
    `INSERT INTO risk_skills (id, title, description, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(skill.id, skill.title, skill.description, sortOrder, now, now)
    .run();

  return json({ skill }, 201);
}

async function updateRiskSkill(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  assertEntityId(id);
  const existing = await env.DB.prepare('SELECT * FROM risk_skills WHERE id = ?')
    .bind(id)
    .first<RiskSkillRow>();
  if (!existing) return json({ error: 'Skill not found.' }, 404);

  const input = readSkillInput(await readJson<JsonObject>(request));
  if (!input) return json({ error: 'Title and description are required.' }, 400);

  const now = new Date().toISOString();
  await env.DB.prepare(
    'UPDATE risk_skills SET title = ?, description = ?, updated_at = ? WHERE id = ?',
  )
    .bind(input.title, input.description, now, id)
    .run();

  return json({
    skill: { ...riskSkillFromRow(existing), ...input, updatedAt: now },
  });
}

async function deleteRiskSkill(env: Env, id: string): Promise<Response> {
  assertEntityId(id);
  const existing = await env.DB.prepare('SELECT id FROM risk_skills WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!existing) return json({ error: 'Skill not found.' }, 404);
  await env.DB.prepare('DELETE FROM risk_skills WHERE id = ?').bind(id).run();
  return json({ ok: true });
}


function buildRiskPrompt(org: OrganizationRecord, skills: RiskSkill[]): string {
  const orgLines = [
    `Organization name: ${org.name || 'N/A'}`,
    `Acronym: ${org.acronym || 'N/A'}`,
    `Country: ${org.country || 'N/A'}`,
    `Entity type: ${org.entityType || 'N/A'}`,
    `Website: ${org.website || 'N/A'}`,
    `Contact email: ${org.contactEmail || 'N/A'}`,
    `Legal address: ${org.legalAddress || 'N/A'}`,
    `Operational address: ${org.operationalAddress || 'N/A'}`,
  ];
  const skillLines = skills
    .map((skill, index) => `${index + 1}. ${skill.title}\n   ${skill.description}`)
    .join('\n');

  return [
    'You are a due-diligence analyst preparing a reputational risk profile for a client applying to the Green Climate Fund.',
    'Use the browser search tool for real research. Run several searches: first identify the legal entity, then research each mandatory dimension and every additional check. Do not rely on your training data. Look for current evidence and name the source (publisher and URL) in each finding. If a check finds nothing, say so explicitly.',
    '',
    'ORGANIZATION',
    ...orgLines,
    '',
    'MANDATORY EXTERNAL DESK REVIEW, independent of any additional skills:',
    'First match the legal entity by name, country and registration. Do not attribute evidence from namesakes. Prefer official registers, regulators, audited accounts, funders and independent reporting.',
    'Governance: registration, directors, oversight, sanctions and adverse findings. Financial: published accounts, independent audits and controls. Delivery: independently documented projects, partners and results. Climate: mandate, climate projects and safeguards. Transparency: public disclosures, accountability and evidence quality.',
    'For each dimension provide a finding, identify the source by name and URL when available, and distinguish verified facts from allegations and gaps. Where evidence is unavailable say what could not be verified; do not infer misconduct. In this case score demonstrated capability, not presumed wrongdoing, and reduce confidence. Never invent citations.',
    'ADDITIONAL CONFIGURED CHECKS (apply all if present)',
    skillLines || 'None configured.',
    '',
    'SCORING RULES',
    'score is an integer from 0 to 100 where 0 means no identifiable risk and 100 means critical risk. Higher means riskier.',
    'Verified negative findings (scandals, fraud, missing legal registration, suspicious or placeholder web presence) must substantially increase the score. Verified positive findings and a transparent, active institutional presence reduce it.',
    'summary is a plain-text executive summary of 4 to 7 sentences in English covering the entity identification, the most important findings, the evidence behind them and the reasons for the score. Be concise and factual; do not use markdown.',
    'factors are Avera capability scores from 0 to 100 where 100 means strong and low risk: governance, financial, delivery, climate and transparency. They are the reverse of the risk score.',
    'findings is one short paragraph per factor: what you verified, the source and what remains unverified.',
    'confidence is an integer from 0 to 100 stating how much verifiable evidence you found.',
    '',
    'Respond with ONLY a JSON object in this exact shape:',
    '{"score": 0, "summary": "...", "factors": {"governance": 0, "financial": 0, "delivery": 0, "climate": 0, "transparency": 0}, "confidence": 0, "findings": {"governance": "...", "financial": "...", "delivery": "...", "climate": "...", "transparency": "..."}, "followUp": "Specific documents to request or next verification steps."} Replace every example value with the actual assessment.',
  ].join('\n');
}

async function callGroq(apiKey: string, prompt: string, model = GROQ_MODEL): Promise<string> {
  const response = await fetch(GROQ_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model,
      messages: [
        {
          role: 'system',
          content:
            'You are a due-diligence analyst. Use the browser search tool to verify current facts on the web. Always finish with the requested JSON object and nothing else.',
        },
        { role: 'user', content: prompt },
      ],
      tools: [{ type: 'browser_search' }],
      tool_choice: 'required',
      temperature: 1,
      max_completion_tokens: 6144,
      reasoning_effort: 'low',
      stream: false,
    }),
    signal: AbortSignal.timeout(180000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new HttpError(
      502,
      `Groq API returned ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}.`,
    );
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      message?: { content?: string };
      finish_reason?: string;
    }>;
    error?: { message?: string };
  };
  const choice = payload.choices?.[0];
  const text = choice?.message?.content?.trim() ?? '';
  if (!text || choice?.finish_reason === 'content_filter') {
    throw new HttpError(
      502,
      payload.error?.message || 'Groq returned an empty response.',
    );
  }
  return text;
}

interface ParsedRiskAnalysis {
  notes: string;
  score: number;
  summary: string;
  factors: Record<'governance' | 'financial' | 'delivery' | 'climate' | 'transparency', number>;
  confidence: number;
  benchmark: number;
  riskBand: 'low' | 'moderate' | 'elevated' | 'high';
}

function parseRiskAnalysis(text: string): ParsedRiskAnalysis | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const validScore = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;

  const obj = parsed as Record<string, unknown>;
  const score = obj.score;
  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  if (!validScore(score) || !validScore(obj.confidence) || !summary) return null;

  const factorInput =
    obj.factors && typeof obj.factors === 'object'
      ? (obj.factors as Record<string, unknown>)
      : {};
  const factors = {} as ParsedRiskAnalysis['factors'];
  const findings = dashboardRecord(obj.findings);
  const notes: string[] = [];
  let capability = 0;
  for (const key of ['governance', 'financial', 'delivery', 'climate', 'transparency'] as const) {
    const value = factorInput[key];
    const finding = findings[key];
    if (!validScore(value) || typeof finding !== 'string' || !finding.trim()) return null;
    factors[key] = value;
    capability += value * RISK_FACTOR_WEIGHTS[key];
    notes.push(`${RISK_FACTOR_LABELS[key]}: ${finding.trim()}`);
  }
  if (typeof obj.followUp !== 'string' || !obj.followUp.trim()) return null;
  notes.push(`Recommended follow-up: ${obj.followUp.trim()}`);

  return {
    score,
    summary: summary.slice(0, 6000),
    factors,
    notes: notes.join('\n\n'),
    confidence: obj.confidence,
    benchmark: DJSI_REFERENCE,
    // The published band follows the same capability index the dashboard
    // computes, so the gauge and the band can never contradict each other.
    riskBand: dashboardRiskBand(capability),
  };
}

async function analyzeOrganizationRisk(env: Env, id: string): Promise<Response> {
  assertEntityId(id);

  if (!env.GROQ_API_KEY) {
    return json({ error: 'AI risk analysis is not configured (GROQ_API_KEY is missing).' }, 501);
  }

  const orgRow = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(id)
    .first<OrganizationRow>();
  if (!orgRow) return json({ error: 'Organization not found.' }, 404);

  const skillRows = await env.DB.prepare(
    `SELECT id, title, description, sort_order, created_at, updated_at
       FROM risk_skills
      ORDER BY sort_order ASC, created_at ASC`,
  ).all<RiskSkillRow>();
  const skills = (skillRows.results ?? []).map(riskSkillFromRow);

  let analysis: ParsedRiskAnalysis;
  try {
    analysis = parseRiskAnalysis(
      await callGroq(env.GROQ_API_KEY, buildRiskPrompt(rowToOrganization(orgRow), skills), env.GROQ_MODEL),
    ) ?? (() => {
      throw new HttpError(502, 'The AI response could not be parsed. Please try again.');
    })();
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    return json(
      { error: error instanceof Error ? error.message : 'AI risk analysis failed.' },
      502,
    );
  }

  const now = new Date().toISOString();
  // The analysis also becomes the Avera audit: factor scores are capability
  // scores (higher = better) while risk_score keeps the "higher = riskier"
  // scale used by the admin table.
  await env.DB.prepare(
    `UPDATE organizations
        SET risk_score = ?, ai_risk_summary = ?, ai_risk_analyzed_at = ?,
            audit_enabled = 1,
            audit_governance = ?, audit_financial = ?, audit_delivery = ?,
            audit_climate = ?, audit_transparency = ?, audit_benchmark = ?,
            audit_confidence = ?, audit_risk_band = ?,
            audit_firm = ?, audit_date = ?, audit_notes = ?, audit_updated_at = ?,
            audit_report_url = COALESCE(NULLIF(audit_report_url, ''), ?),
            updated_at = ?
      WHERE id = ?`,
  )
    .bind(
      analysis.score,
      analysis.summary,
      now,
      analysis.factors.governance,
      analysis.factors.financial,
      analysis.factors.delivery,
      analysis.factors.climate,
      analysis.factors.transparency,
      analysis.benchmark,
      analysis.confidence,
      analysis.riskBand,
      'Avera Capital Access | AI-assisted desk review',
      now.slice(0, 10),
      analysis.notes,
      now,
      `${siteUrl(env)}/api/organizations/${encodeURIComponent(id)}/risk-report.pdf`,
      now,
      id,
    )
    .run();

  const updated = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(id)
    .first<OrganizationRow>();

  return json({
    organization: updated ? rowToOrganization(updated) : null,
    analysis: {
      score: analysis.score,
      summary: analysis.summary,
      analyzedAt: now,
      skillsUsed: skills.map((skill) => skill.title),
    },
  });
}

/** Admin: delete organization and all its files from R2. */
async function deleteOrganizationAdmin(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  assertEntityId(id);

  const body = await readJson<{
    deleteFiles?: boolean;
    deleteAccreditation?: boolean;
    deleteReadiness?: boolean;
  }>(request);

  const deleteFiles = body.deleteFiles ?? true;
  const deleteAccreditation = body.deleteAccreditation ?? true;
  const deleteReadiness = body.deleteReadiness ?? true;

  const organization = await env.DB.prepare('SELECT name FROM organizations WHERE id = ?')
    .bind(id)
    .first<{ name: string }>();

  // Delete files from R2 if requested
  if (deleteFiles) {
    await deleteOrganizationFiles(env, id);
  }

  // Delete accreditation data if requested: pre-screening results (the
  // applicant row shares the organization id) and submitted readiness forms.
  if (deleteAccreditation) {
    await env.DB.prepare('DELETE FROM applicants WHERE id = ?')
      .bind(id)
      .run();
    await env.DB.prepare('DELETE FROM accreditation_submissions WHERE organization_id = ?')
      .bind(id)
      .run();
    await env.DB.prepare('DELETE FROM stage1_drafts WHERE organization_id = ?')
      .bind(id)
      .run();
    await env.DB.prepare('DELETE FROM stage2_drafts WHERE organization_id = ?')
      .bind(id)
      .run();
    await env.DB.prepare('DELETE FROM readiness_applications WHERE organization_id = ?')
      .bind(id)
      .run();
  }

  // Delete readiness drafts and submissions if requested
  if (deleteReadiness) {
    await env.DB.prepare('DELETE FROM readiness_drafts WHERE organization_id = ?')
      .bind(id)
      .run();
    await env.DB.prepare('DELETE FROM readiness_applications WHERE organization_id = ?')
      .bind(id)
      .run();
  }

  // Then delete the organization from the database
  await env.DB.prepare('DELETE FROM organizations WHERE id = ?')
    .bind(id)
    .run();

  const actor = actors.get(request);
  if (actor) {
    await activityStatement(env, actor, 'org_delete', {
      entity: id,
      detail: organization?.name ?? null,
      ip: clientIp(request),
    }).run();
  }

  return empty();
}

async function acronymAvailable(
  env: Env,
  acronym: string,
  excludeId: string,
): Promise<Response> {
  const trimmed = acronym.trim();
  if (!trimmed) {
    return json({ available: false, acronym: '' });
  }

  const owner = await findAcronymOwner(env, trimmed, excludeId);
  return json({ available: owner === null, acronym: trimmed });
}

/* ------------------------------------------------------------------ *
 * Drafts
 * ------------------------------------------------------------------ */

function readDraftForm(raw: string): DraftForm {
  if (raw !== 'stage1' && raw !== 'readiness') {
    throw new HttpError(400, 'Unknown draft form.');
  }
  return raw;
}

async function getDraft(env: Env, form: DraftForm, orgId: string): Promise<Response> {
  assertEntityId(orgId);
  const row = await env.DB.prepare(
    `SELECT data, updated_at FROM ${DRAFT_TABLES[form]} WHERE organization_id = ?`,
  )
    .bind(orgId)
    .first<{ data: string; updated_at: string }>();

  return json({
    draft: row
      ? { data: parseJson<JsonObject>(row.data, {}), updatedAt: row.updated_at }
      : null,
  });
}

async function putDraft(
  request: Request,
  env: Env,
  form: DraftForm,
  orgId: string,
): Promise<Response> {
  assertEntityId(orgId);
  const body = await readJson<{ data?: unknown }>(request);
  const data = asObject(body.data, 'data');
  const now = new Date().toISOString();
  const table = DRAFT_TABLES[form];

  await env.DB.prepare(
    `INSERT INTO ${table} (organization_id, data, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(organization_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  )
    .bind(orgId, JSON.stringify(data), now)
    .run();

  return json({ updatedAt: now });
}

async function deleteDraft(
  env: Env,
  form: DraftForm,
  orgId: string,
): Promise<Response> {
  assertEntityId(orgId);
  await deleteDraftRow(env, form, orgId);
  return empty();
}

/* Stage 2 drafts: one autosaved draft per organization. The legacy `year`
 * column is kept for schema compatibility and is always 0. */

async function getStage2Draft(env: Env, orgId: string): Promise<Response> {
  assertEntityId(orgId);
  const row = await env.DB.prepare(
    `SELECT data, updated_at FROM stage2_drafts
      WHERE organization_id = ? ORDER BY updated_at DESC LIMIT 1`,
  )
    .bind(orgId)
    .first<{ data: string; updated_at: string }>();
  return json({
    draft: row
      ? {
          data: parseJson<JsonObject>(row.data, {}),
          updatedAt: row.updated_at,
        }
      : null,
  });
}

async function putStage2Draft(
  request: Request,
  env: Env,
  orgId: string,
): Promise<Response> {
  assertEntityId(orgId);
  const body = await readJson<{ data?: unknown }>(request);
  const data = asObject(body.data, 'data');
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO stage2_drafts (organization_id, year, data, updated_at)
     VALUES (?, 0, ?, ?)
     ON CONFLICT(organization_id, year)
     DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  )
    .bind(orgId, JSON.stringify(data), now)
    .run();
  return json({ updatedAt: now });
}

async function deleteStage2Draft(env: Env, orgId: string): Promise<Response> {
  assertEntityId(orgId);
  await env.DB.prepare(`DELETE FROM stage2_drafts WHERE organization_id = ?`)
    .bind(orgId)
    .run();
  return empty();
}

/* ------------------------------------------------------------------ *
 * Readiness submissions
 * ------------------------------------------------------------------ */

async function putReadiness(
  request: Request,
  env: Env,
  orgId: string,
): Promise<Response> {
  assertEntityId(orgId);
  const body = await readJson<{ data?: unknown }>(request);
  const data = asObject(body.data, 'data');
  const now = new Date().toISOString();

  // The readiness answers also register/refresh the organization profile.
  const organization = await saveOrganization(
    env,
    orgId,
    organizationFromReadiness(data),
    await activityContext(env, request),
  );

  const existing = await env.DB.prepare(
    'SELECT submitted_at FROM readiness_applications WHERE organization_id = ?',
  )
    .bind(orgId)
    .first<{ submitted_at: string }>();

  await env.DB.prepare(
    `INSERT INTO readiness_applications (organization_id, submitted_at, updated_at, data)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(organization_id) DO UPDATE SET
       submitted_at = excluded.submitted_at,
       updated_at = excluded.updated_at,
       data = excluded.data`,
  )
    .bind(orgId, now, now, JSON.stringify(data))
    .run();

  await deleteDraftRow(env, 'readiness', orgId);

  const metadata =
    data.metadata && typeof data.metadata === 'object'
      ? (data.metadata as JsonObject)
      : {};
  const amount = metadata.requestedAmountUSD;
  await notifySubmission(env, {
    form: 'readiness',
    organizationName: readText(metadata, 'organizationLegalName') || organization.name,
    contactName: readText(metadata, 'ndaFocalPointName'),
    contactEmail: readText(metadata, 'ndaEmail'),
    details: [
      {
        label: 'Organization',
        value: readText(metadata, 'organizationLegalName') || organization.name,
      },
      { label: 'Acronym', value: organization.acronym },
      { label: 'Proposal', value: readText(metadata, 'proposalTitle') },
      { label: 'Country', value: readText(metadata, 'country') },
      {
        label: 'Requested amount',
        value:
          typeof amount === 'number'
            ? `USD ${amount.toLocaleString('en-US')}`
            : readText(metadata, 'requestedAmountUSD'),
      },
      { label: 'Submitted', value: now },
    ],
  });

  // A readiness submission is also an access request: create an inactive
  // applicant account when this contact email is not registered yet.
  let account: { username: string; created: boolean } = { username: '', created: false };
  try {
    account = await ensurePortalUser(env, {
      email: readText(metadata, 'ndaEmail'),
      organizationName:
        readText(metadata, 'organizationLegalName') || organization.name || orgId,
      organizationAcronym:
        organization.acronym || readText(metadata, 'organizationAcronym'),
      organizationId: orgId,
    });
  } catch (error) {
    console.error('Could not provision a portal account for the readiness submission', error);
  }

  return json(
    {
      submission: { organizationId: orgId, submittedAt: now, data },
      organization,
      created: existing === null,
      userCreated: account.created,
      username: account.username || undefined,
    },
    existing === null ? 201 : 200,
  );
}

interface ReadinessListRow {
  organization_id: string;
  submitted_at: string;
  updated_at: string;
  data: string;
  archived?: number | null;
  org_name: string | null;
  org_acronym: string | null;
  org_country: string | null;
}

/** Compact row for the admin readiness dashboard. */
function readinessSummary(row: ReadinessListRow): JsonObject {
  const data = parseJson<JsonObject>(row.data, {});
  const metadata =
    data.metadata && typeof data.metadata === 'object'
      ? (data.metadata as JsonObject)
      : {};
  const read = (key: string): string => {
    const value = metadata[key];
    return typeof value === 'string' ? value : '';
  };
  const amount = metadata.requestedAmountUSD;

  return {
    organizationId: row.organization_id,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
    organization: {
      name: row.org_name || read('organizationLegalName'),
      acronym: row.org_acronym || read('organizationAcronym'),
      country: row.org_country || read('country'),
    },
    proposalTitle: read('proposalTitle'),
    requestedAmountUSD: typeof amount === 'number' ? amount : null,
    ndaEmail: read('ndaEmail'),
    archived: row.archived === 1,
  };
}

async function listReadiness(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT r.organization_id, r.submitted_at, r.updated_at, r.data, r.archived,
            o.name AS org_name, o.acronym AS org_acronym, o.country AS org_country
       FROM readiness_applications r
       LEFT JOIN organizations o ON o.id = r.organization_id
      ORDER BY r.submitted_at DESC`,
  ).all<ReadinessListRow>();

  return json({ submissions: (results ?? []).map(readinessSummary) });
}

/** Admin bulk delete of readiness submissions (and their autosaved drafts). */
async function deleteReadinessSubmissions(
  request: Request,
  env: Env,
): Promise<Response> {
  const body = await readJson<{ ids?: unknown }>(request);
  const ids = Array.isArray(body.ids)
    ? body.ids.filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      )
    : [];
  if (!ids.length) return empty();

  const statements = ids.flatMap((id) => [
    env.DB.prepare(
      'DELETE FROM readiness_applications WHERE organization_id = ?',
    ).bind(id),
    env.DB.prepare('DELETE FROM readiness_drafts WHERE organization_id = ?').bind(
      id,
    ),
  ]);
  await env.DB.batch(statements);
  return empty();
}

/**
 * Admin edit: rewrites the readiness answers without bumping `submitted_at`
 * and without sending another pair of submission emails.
 */
async function updateReadinessAdmin(
  request: Request,
  env: Env,
  orgId: string,
): Promise<Response> {
  assertEntityId(orgId);
  const body = await readJson<{ data?: unknown }>(request);
  const data = asObject(body.data, 'data');
  const now = new Date().toISOString();

  const existing = await env.DB.prepare(
    'SELECT submitted_at FROM readiness_applications WHERE organization_id = ?',
  )
    .bind(orgId)
    .first<{ submitted_at: string }>();

  if (!existing) {
    return json({ error: 'Readiness submission not found.' }, 404);
  }

  const organization = await saveOrganization(
    env,
    orgId,
    organizationFromReadiness(data),
    await activityContext(env, request),
  );

  await env.DB.prepare(
    `UPDATE readiness_applications
        SET updated_at = ?, data = ?
      WHERE organization_id = ?`,
  )
    .bind(now, JSON.stringify(data), orgId)
    .run();

  await deleteDraftRow(env, 'readiness', orgId);

  return json({
    submission: {
      organizationId: orgId,
      submittedAt: existing.submitted_at,
      updatedAt: now,
      data,
    },
    organization,
  });
}

async function getReadiness(env: Env, orgId: string): Promise<Response> {
  assertEntityId(orgId);
  const row = await env.DB.prepare(
    'SELECT submitted_at, data FROM readiness_applications WHERE organization_id = ?',
  )
    .bind(orgId)
    .first<{ submitted_at: string; data: string }>();

  return json({
    submission: row
      ? {
          organizationId: orgId,
          submittedAt: row.submitted_at,
          data: parseJson<JsonObject>(row.data, {}),
        }
      : null,
  });
}

async function deleteDraftRow(
  env: Env,
  form: DraftForm,
  orgId: string,
): Promise<void> {
  await env.DB.prepare(
    `DELETE FROM ${DRAFT_TABLES[form]} WHERE organization_id = ?`,
  )
    .bind(orgId)
    .run();
}

/**
 * Everything an organization has filled in, used by the organization
 * dashboard and by the wizards to prefill themselves.
 */
async function organizationForms(env: Env, orgId: string): Promise<Response> {
  assertEntityId(orgId);
  const orgRow = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(orgId)
    .first<OrganizationRow>();

  const applicant = await env.DB.prepare('SELECT * FROM applicants WHERE id = ?')
    .bind(orgId)
    .first<ApplicantRow>();

  const readinessRow = await env.DB.prepare(
    'SELECT submitted_at, data FROM readiness_applications WHERE organization_id = ?',
  )
    .bind(orgId)
    .first<{ submitted_at: string; data: string }>();

  // The public profile assessment is stored as a lead. Link it to the
  // organization by id, acronym or legal name (oldest rows have no link).
  const profileRow = await env.DB.prepare(
    `SELECT * FROM leads
      WHERE source = 'profile' AND (
        organization_id = ?
        OR (acronym <> '' AND lower(trim(acronym)) = lower(?))
        OR (organization <> '' AND lower(trim(organization)) = lower(?))
      )
      ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(orgId, orgRow?.acronym ?? '', orgRow?.name ?? '')
    .first<LeadRow>();

  const drafts: Record<string, string | null> = { stage1: null, readiness: null };
  for (const form of ['stage1', 'readiness'] as DraftForm[]) {
    const row = await env.DB.prepare(
      `SELECT updated_at FROM ${DRAFT_TABLES[form]} WHERE organization_id = ?`,
    )
      .bind(orgId)
      .first<{ updated_at: string }>();
    drafts[form] = row?.updated_at ?? null;
  }

  if (!orgRow && !applicant && !readinessRow && !profileRow) {
    return json({
      organization: null,
      stage1: null,
      stage2: null,
      readiness: null,
      profile: null,
      drafts,
      preScreeningStatus: 'Pending',
    });
  }

  const stage1 = applicant ? normalizeStage(parseJson<unknown>(applicant.stage1, null)) : null;
  const stage2 = applicant ? normalizeStage(parseJson<unknown>(applicant.stage2, null)) : null;

  return json({
    organization: orgRow ? rowToOrganization(orgRow) : null,
    stage1: stage1 ? { submittedAt: stage1.submittedAt, data: stage1.data } : null,
    stage2: stage2 ? { submittedAt: stage2.submittedAt, data: stage2.data } : null,
    readiness: readinessRow
      ? {
          submittedAt: readinessRow.submitted_at,
          data: parseJson<JsonObject>(readinessRow.data, {}),
        }
      : null,
    profile: profileRow
      ? { submittedAt: profileRow.created_at, data: rowToLead(profileRow) }
      : null,
    drafts,
    preScreeningStatus: applicant
      ? (() => {
          const admin = parseJson<Partial<ApplicantAdmin>>(applicant.admin, {});
          return SUBMISSION_STATUSES.includes(admin.status as SubmissionStatus)
            ? (admin.status as SubmissionStatus)
            : 'Pending';
        })()
      : 'Pending',
  });
}

/* ------------------------------------------------------------------ *
 * Applicant dashboard
 *
 * Everything the organization sees on its own dashboard: process timeline,
 * progress, readiness snapshot and the Avera risk & reputation index.
 * The index is computed from the data the organization has submitted and is
 * shown next to a Dow Jones Sustainability Index *reference* band. It is not
 * a live Dow Jones feed.
 * ------------------------------------------------------------------ */

const DASHBOARD_DOC_KEYS = [
  'ndaNoObjectionLetterPdf',
  'legalRegistrationStatutesPdf',
  'organogramPdf',
  'auditedFinancialStatements3YrsPdf',
  'financeAndProcurementManualsPdf',
  'bankAccountConfirmationPdf',
];

/** Dow Jones Sustainability Index sector band used as a reference marker. */
const DJSI_REFERENCE = 68;

const STAGE1_CAPACITY_KEYS = [
  'hasLegalPersonality',
  'hasLegalCapacity',
  'canReceiveFundsDirectly',
  'canHandleGCFCurrencies',
  'canMaintainInterestBearingAccount',
  'canUndertakeFullCycle',
  'hasFiduciaryCapacity',
  'hasESSCapacity',
  'hasGenderCapacity',
  'hasMonitoringCapacity',
  'hasInvestmentCriteria',
  'hasGrievanceMechanism',
  'canEnsureDownstreamCompliance',
  'canMonitorCompliance',
  'preparedForPartnerships',
];

const STAGE1_FINANCIAL_KEYS = [
  'hasFiduciaryCapacity',
  'canReceiveFundsDirectly',
  'canHandleGCFCurrencies',
  'canMaintainInterestBearingAccount',
  'hasSubmittedFMCA',
];

const STAGE1_TRACK_KEYS = [
  'hasServedAsExecutingEntity',
  'hasServedAsDeliveryPartner',
  'hasTrackRecordInRegion',
  'hasClimateFinanceExperience',
  'hasEngagedInPSAA',
];

const GAP_KEYS = [
  'financialManagementPolicy',
  'internalExternalAudit',
  'procurementPolicy',
  'amlCftPolicy',
  'whistleblowerPolicy',
  'essManagementSystem',
  'grievanceMechanism',
  'genderPolicy',
];

const NARRATIVE_KEYS = [
  'problemStatementAndBarriers',
  'nationalAlignmentNdcNap',
  'complementarityPastGrants',
  'theoryOfChange',
  'sustainabilityAndExitStrategy',
];

function dashboardRecord(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function dashboardNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function dashboardText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function dashboardYes(value: unknown): boolean {
  return (
    value === true ||
    value === 1 ||
    ['yes', 'true', '1'].includes(dashboardText(value).toLowerCase())
  );
}

function dashboardClamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function dashboardLevel(value: unknown): number {
  switch (dashboardText(value).toLowerCase()) {
    case 'established':
      return 100;
    case 'developing':
      return 62;
    case 'foundational':
      return 30;
    default:
      return 0;
  }
}

function dashboardYesRatio(source: JsonObject, keys: string[], fallback: number): number {
  const answered = keys.filter((key) => dashboardText(source[key]) !== '');
  if (!answered.length) return fallback;
  const yes = answered.filter((key) => dashboardYes(source[key])).length;
  return dashboardClamp((yes / answered.length) * 100);
}

function dashboardGapScore(gap: JsonObject, fallback: number): number {
  const answered = GAP_KEYS.filter((key) => dashboardText(gap[key]) !== '');
  if (!answered.length) return fallback;
  const total = answered.reduce((sum, key) => {
    switch (dashboardText(gap[key]).toLowerCase()) {
      case 'board_approved':
        return sum + 100;
      case 'draft':
        return sum + 55;
      default:
        return sum + 15;
    }
  }, 0);
  return dashboardClamp(total / answered.length);
}

function dashboardFmcaScore(fmca: JsonObject, fallback: number): number {
  if (!Object.keys(fmca).length) return fallback;

  const controls = [
    'hasIndependentAuditCommittee',
    'canSegregateGcfFundsInSeparateAccount',
    'hasDualSignatoryControls',
    'hasSanctionsScreeningProcess',
  ].filter((key) => fmca[key] !== undefined);
  const controlScore = controls.length
    ? (controls.filter((key) => dashboardYes(fmca[key])).length / controls.length) * 100
    : 40;

  let auditScore = 45;
  switch (dashboardText(fmca.past3YearsAuditOpinion).toLowerCase()) {
    case 'unqualified':
      auditScore = 100;
      break;
    case 'qualified':
      auditScore = 65;
      break;
    case 'no_audits':
      auditScore = 40;
      break;
    case 'disclaimed':
      auditScore = 20;
      break;
    case 'adverse':
      auditScore = 0;
      break;
  }

  let standardScore = 55;
  switch (dashboardText(fmca.accountingStandard).toLowerCase()) {
    case 'ifrs':
    case 'ipsas':
      standardScore = 100;
      break;
    case 'national_gaap':
      standardScore = 70;
      break;
    case 'cash_basis':
      standardScore = 40;
      break;
  }

  return dashboardClamp(controlScore * 0.45 + auditScore * 0.35 + standardScore * 0.2);
}

function dashboardRiskBand(score: number): 'low' | 'moderate' | 'elevated' | 'high' {
  if (score >= 75) return 'low';
  if (score >= 60) return 'moderate';
  if (score >= 40) return 'elevated';
  return 'high';
}

function dashboardProgress(
  organization: OrganizationRecord | null,
  stage1: StagePayload | null,
  stage2: StagePayload | null,
  preScreeningStatus: SubmissionStatus,
  readiness: JsonObject | null,
  draftAt: string | null,
  docsAttached: number,
  docsRequired: number,
): { accreditation: number; readiness: number; overall: number } {
  let accreditation = 0;
  if (organization) accreditation += 15;
  if (stage1) accreditation += 40;
  if (preScreeningStatus === 'Passed') accreditation += 20;
  if (stage2) accreditation += 25;

  let readinessProgress = 0;
  if (readiness) readinessProgress += 55;
  else if (draftAt) readinessProgress += 15;
  if (docsRequired > 0) readinessProgress += (docsAttached / docsRequired) * 20;
  if (readiness) {
    const narratives = dashboardRecord(readiness.narrative);
    const filled = NARRATIVE_KEYS.filter(
      (key) => dashboardText(narratives[key]).length >= 40,
    ).length;
    readinessProgress += (filled / NARRATIVE_KEYS.length) * 15;
  } else if (draftAt) {
    readinessProgress += 5;
  }

  const accreditationPct = dashboardClamp(accreditation);
  const readinessPct = dashboardClamp(readinessProgress);

  return {
    accreditation: accreditationPct,
    readiness: readinessPct,
    overall: dashboardClamp((accreditationPct + readinessPct) / 2),
  };
}

/** Stage 1 review-note sections, in questionnaire order. */
const REVIEW_SECTION_LABELS: Record<string, string> = {
  'access-modality': 'Access Modality',
  'general-information': 'General Information',
  'legal-status': 'Legal Status & Eligibility',
  'additional-information': 'Additional Information',
  'fast-track': 'Fast-Track & Engagement',
  // Accreditation sections (full form) use their wizard step ids.
  s4: 'Section 4: Contribution to GCF',
  s5: 'Section 5: Corporate Governance',
  s6: 'Section 6: Financial Management',
  s7: 'Section 7: Procurement',
  s8: 'Section 8: Integrity',
  s9: 'Section 9: Project Design',
  s10: 'Section 10: ESS Management',
  s11: 'Section 11: Grievance Redress',
  s12: 'Section 12: Indigenous People',
  s13: 'Section 13: Gender',
};
const REVIEW_SECTION_ORDER = Object.keys(REVIEW_SECTION_LABELS);

async function buildOrganizationDashboard(
  env: Env,
  orgId: string,
): Promise<JsonObject | null> {
  // Applicant accounts may reference an organization id saved before the
  // strict id format existed (e.g. an admin typing "avera"). This endpoint is
  // read-only, so accept any single path segment and simply return an empty
  // dashboard when nothing matches instead of failing the whole page.
  if (!orgId || orgId.length > 80 || orgId.includes('..')) {
    return null;
  }

  const orgRow = await env.DB.prepare('SELECT * FROM organizations WHERE id = ?')
    .bind(orgId)
    .first<OrganizationRow>();
  const applicantRow = await env.DB.prepare('SELECT * FROM applicants WHERE id = ?')
    .bind(orgId)
    .first<ApplicantRow>();
  const readinessRow = await env.DB.prepare(
    'SELECT submitted_at, updated_at, data FROM readiness_applications WHERE organization_id = ?',
  )
    .bind(orgId)
    .first<{ submitted_at: string; updated_at: string; data: string }>();
  const stage1Draft = await env.DB.prepare(
    'SELECT updated_at FROM stage1_drafts WHERE organization_id = ?',
  )
    .bind(orgId)
    .first<{ updated_at: string }>();
  const readinessDraft = await env.DB.prepare(
    'SELECT updated_at FROM readiness_drafts WHERE organization_id = ?',
  )
    .bind(orgId)
    .first<{ updated_at: string }>();

  const organization = orgRow ? rowToOrganization(orgRow) : null;
  const stage1 = applicantRow
    ? normalizeStage(parseJson<unknown>(applicantRow.stage1, null))
    : null;
  const stage2 = applicantRow
    ? normalizeStage(parseJson<unknown>(applicantRow.stage2, null))
    : null;
  const admin = applicantRow
    ? normalizeAdmin(parseJson<unknown>(applicantRow.admin, {}))
    : { ...DEFAULT_ADMIN };
  const preScreeningStatus = admin.status;

  const stage1Data = stage1 ? dashboardRecord(stage1.data) : {};
  const stage2Data = stage2 ? dashboardRecord(stage2.data) : {};
  const readiness = readinessRow
    ? parseJson<JsonObject>(readinessRow.data, {})
    : null;

  const metadata = dashboardRecord(readiness?.metadata);
  const institutional = dashboardRecord(readiness?.institutionalProfile);
  const gapMatrix = dashboardRecord(institutional.gapMatrix);
  const fmca = dashboardRecord(readiness?.fmca);
  const budget = dashboardRecord(readiness?.budget);
  const documents = dashboardRecord(readiness?.documents);
  const narrative = dashboardRecord(readiness?.narrative);
  const logframe = dashboardRecord(readiness?.logframe);
  const lineItems = Array.isArray(budget.lineItems) ? budget.lineItems : [];
  const outcomes = Array.isArray(logframe.outcomes) ? logframe.outcomes : [];
  const objectives = Array.isArray(metadata.readinessObjectives)
    ? metadata.readinessObjectives
    : [];

  /* ── Readiness figures ─────────────────────────────── */

  const requestedUSD = dashboardNumber(metadata.requestedAmountUSD);
  const budgetRowsMap = new Map<string, number>();
  let budgetTotalUSD = 0;
  for (const rawLine of lineItems) {
    const line = dashboardRecord(rawLine);
    const amount =
      dashboardNumber(line.unitCostUSD) * Math.max(1, dashboardNumber(line.quantity) || 1);
    budgetTotalUSD += amount;
    const category = dashboardText(line.category) || 'other';
    budgetRowsMap.set(category, (budgetRowsMap.get(category) ?? 0) + amount);
  }

  const docsAttached = DASHBOARD_DOC_KEYS.filter((key) => {
    const value = documents[key];
    return Boolean(value && (typeof value === 'object' || typeof value === 'string'));
  }).length;
  const docsRequired = DASHBOARD_DOC_KEYS.length;

  const grants = Array.isArray(fmca.pastGrantsTrackRecord)
    ? fmca.pastGrantsTrackRecord
    : [];

  const narrativeScore = NARRATIVE_KEYS.length
    ? NARRATIVE_KEYS.reduce((sum, key) => {
        const length = dashboardText(narrative[key]).length;
        return sum + Math.min(100, (length / 220) * 100);
      }, 0) / NARRATIVE_KEYS.length
    : 0;

  const objectivesScore = Math.min(100, (objectives.length / 5) * 100);
  const documentsScore = (docsAttached / docsRequired) * 100;
  const gapScore = dashboardGapScore(gapMatrix, readiness ? 35 : 30);
  const fmcaScore = dashboardFmcaScore(fmca, readiness ? 45 : 35);

  const deliveryBase = [
    dashboardNumber(institutional.staffCount) > 0
      ? Math.min(100, (dashboardNumber(institutional.staffCount) / 50) * 100)
      : null,
    dashboardNumber(institutional.annualOperatingBudgetUSD) > 0
      ? Math.min(100, (dashboardNumber(institutional.annualOperatingBudgetUSD) / 2_000_000) * 100)
      : null,
    dashboardNumber(institutional.largestPreviousGrantUSD) > 0
      ? Math.min(100, (dashboardNumber(institutional.largestPreviousGrantUSD) / 500_000) * 100)
      : null,
    grants.length > 0 ? Math.min(100, (grants.length / 3) * 100) : null,
  ].filter((value): value is number => value !== null);
  const readinessDelivery = deliveryBase.length
    ? deliveryBase.reduce((sum, value) => sum + value, 0) / deliveryBase.length
    : 35;

  /* ── Stage 2 coverage ──────────────────────────────── */

  const answerKeys = Object.keys(stage2Data).filter((key) => key.endsWith('_answer'));
  const answered = answerKeys.filter(
    (key) => dashboardText(stage2Data[key]) !== '',
  ).length;
  const yesAnswers = answerKeys.filter((key) => dashboardYes(stage2Data[key])).length;
  const answerScore = answerKeys.length
    ? (yesAnswers / answerKeys.length) * 100
    : stage2
      ? 40
      : 30;

  const statusKeys = Object.keys(stage2Data).filter((key) => key.endsWith('_status'));
  const completeSections = statusKeys.filter(
    (key) => dashboardText(stage2Data[key]).toLowerCase() === 'complete',
  ).length;
  const sectionScore = statusKeys.length
    ? (completeSections / statusKeys.length) * 100
    : stage2
      ? 45
      : 30;

  /* ── Organization completeness ─────────────────────── */

  const orgFields = organization
    ? [
        organization.name,
        organization.acronym,
        organization.legalAddress,
        organization.operationalAddress,
        organization.website,
        organization.country,
        organization.entityType,
        organization.contactName,
        organization.contactEmail,
        organization.contactPhone,
      ]
    : [];
  const orgComplete = orgFields.length
    ? (orgFields.filter((value) => Boolean(value && value.trim())).length /
        orgFields.length) *
      100
    : 0;

  /* ── Risk & reputation index ───────────────────────── */

  const capacityScore = dashboardYesRatio(stage1Data, STAGE1_CAPACITY_KEYS, 40);
  const financialCapacity = dashboardYesRatio(stage1Data, STAGE1_FINANCIAL_KEYS, 40);
  const stage1Track = dashboardYesRatio(stage1Data, STAGE1_TRACK_KEYS, 40);
  const trackScore = dashboardClamp(
    stage1Track * 0.7 + (grants.length ? Math.min(100, (grants.length / 3) * 100) : 0) * 0.3,
  );

  const budgetCoherence = readiness
    ? requestedUSD > 0
      ? dashboardClamp(100 - Math.min(100, (Math.abs(budgetTotalUSD - requestedUSD) / requestedUSD) * 100))
      : 45
    : 30;

  const essCapacity = dashboardYesRatio(
    stage1Data,
    ['hasESSCapacity', 'hasGenderCapacity', 'hasGrievanceMechanism'],
    40,
  );

  const factors = [
    {
      key: 'governance',
      value: dashboardClamp(
        orgComplete * 0.3 + capacityScore * 0.3 + gapScore * 0.2 + sectionScore * 0.2,
      ),
      weight: 0.24,
    },
    {
      key: 'financial',
      value: dashboardClamp(
        dashboardLevel(stage1Data.fiduciaryLevel) * 0.25 +
          fmcaScore * 0.3 +
          budgetCoherence * 0.2 +
          financialCapacity * 0.15 +
          orgComplete * 0.1,
      ),
      weight: 0.24,
    },
    {
      key: 'delivery',
      value: dashboardClamp(
        dashboardLevel(stage1Data.projectManagementLevel) * 0.3 +
          trackScore * 0.35 +
          readinessDelivery * 0.2 +
          answerScore * 0.15,
      ),
      weight: 0.2,
    },
    {
      key: 'climate',
      value: dashboardClamp(
        dashboardLevel(stage1Data.essLevel) * 0.25 +
          dashboardLevel(stage1Data.genderLevel) * 0.2 +
          narrativeScore * 0.3 +
          objectivesScore * 0.15 +
          essCapacity * 0.1,
      ),
      weight: 0.17,
    },
    {
      key: 'transparency',
      value: dashboardClamp(
        orgComplete * 0.3 +
          documentsScore * 0.25 +
          sectionScore * 0.25 +
          narrativeScore * 0.2,
      ),
      weight: 0.15,
    },
  ];

  const auditedFactors: string[] = [];
  if (orgRow?.audit_enabled === 1) {
    const auditScores: Record<string, number | null> = {
      governance: orgRow.audit_governance,
      financial: orgRow.audit_financial,
      delivery: orgRow.audit_delivery,
      climate: orgRow.audit_climate,
      transparency: orgRow.audit_transparency,
    };
    for (const factor of factors) {
      const audited = auditScores[factor.key];
      if (audited !== null && audited !== undefined) {
        factor.value = dashboardClamp(audited);
        auditedFactors.push(factor.key);
      }
    }
  }

  let overall = dashboardClamp(
    factors.reduce((sum, factor) => sum + factor.value * factor.weight, 0),
  );

  let confidence = dashboardClamp(
    (stage1 ? 25 : 0) +
      (stage2 ? 25 : 0) +
      (readiness ? 25 : 0) +
      (docsAttached / docsRequired) * 15 +
      orgComplete * 0.1,
  );

  const auditActive = orgRow?.audit_enabled === 1;
  let benchmark = DJSI_REFERENCE;
  let benchmarkSource = 'DJSI';
  if (auditActive && orgRow) {
    if (orgRow.audit_benchmark !== null) benchmark = dashboardClamp(orgRow.audit_benchmark);
    if (orgRow.audit_confidence !== null) confidence = dashboardClamp(orgRow.audit_confidence);
    benchmarkSource = 'AVERA_AUDIT';
  }
  const riskBand =
    auditActive && orgRow?.audit_risk_band
      ? orgRow.audit_risk_band
      : dashboardRiskBand(overall);
  const riskSource = auditActive ? 'avera-audit' : 'computed';

  /* ── Timeline ──────────────────────────────────────── */

  const reviewDate = admin.lastReviewSent?.sentAt ?? applicantRow?.updated_at ?? null;
  const accreditationTimeline = [
    {
      key: 'profile',
      status: organization ? 'complete' : 'current',
      date: organization?.createdAt ?? null,
    },
    {
      key: 'prescreening',
      status: stage1 ? 'complete' : 'current',
      date: stage1?.submittedAt ?? null,
    },
    {
      key: 'review',
      status:
        preScreeningStatus === 'Passed'
          ? 'complete'
          : preScreeningStatus === 'Failed'
            ? 'blocked'
            : stage1
              ? 'current'
              : 'pending',
      date: preScreeningStatus === 'Pending' ? null : reviewDate,
    },
    {
      key: 'accreditation',
      status: stage2
        ? 'complete'
        : preScreeningStatus === 'Passed'
          ? 'current'
          : 'blocked',
      date: stage2?.submittedAt ?? null,
    },
    {
      key: 'decision',
      status: stage2 ? 'current' : 'pending',
      date: null,
    },
  ] as const;

  const readinessTimeline = [
    {
      key: 'started',
      status: readinessRow || readinessDraft ? 'complete' : 'current',
      date: readinessRow?.submitted_at ?? readinessDraft?.updated_at ?? null,
    },
    {
      key: 'submitted',
      status: readinessRow ? 'complete' : 'pending',
      date: readinessRow?.submitted_at ?? null,
    },
    {
      key: 'review',
      status: readinessRow ? 'current' : 'pending',
      date: null,
    },
  ] as const;

  const progress = dashboardProgress(
    organization,
    stage1,
    stage2,
    preScreeningStatus,
    readiness,
    readinessDraft?.updated_at ?? null,
    docsAttached,
    docsRequired,
  );

  /* ── Actions ───────────────────────────────────────── */

  const actions: { key: string; route: string | null; tone: 'high' | 'medium' | 'low' }[] = [];
  if (!stage1) {
    actions.push({ key: 'complete_prescreening', route: '/stage1', tone: 'high' });
  } else if (preScreeningStatus === 'Pending') {
    actions.push({ key: 'awaiting_prescreening', route: '/stage1', tone: 'low' });
  } else if (preScreeningStatus === 'Failed') {
    actions.push({ key: 'revise_prescreening', route: '/stage1', tone: 'high' });
  } else if (!stage2) {
    actions.push({ key: 'start_accreditation', route: '/stage2', tone: 'high' });
  }

  if (!readinessRow && readinessDraft) {
    actions.push({ key: 'resume_readiness', route: '/readiness', tone: 'medium' });
  } else if (!readinessRow) {
    actions.push({ key: 'start_readiness', route: '/readiness', tone: 'medium' });
  } else if (docsAttached < docsRequired) {
    actions.push({ key: 'upload_documents', route: '/readiness', tone: 'medium' });
  }

  if (organization && orgComplete < 70) {
    actions.push({ key: 'complete_profile', route: '/stage1', tone: 'low' });
  }

  /* ── Activity ──────────────────────────────────────── */

  const activity: { key: string; date: string; tone: 'neutral' | 'success' | 'warn' }[] = [];
  if (organization?.createdAt) {
    activity.push({ key: 'profile', date: organization.createdAt, tone: 'neutral' });
  }
  if (stage1?.submittedAt) {
    activity.push({ key: 'stage1', date: stage1.submittedAt, tone: 'neutral' });
  }
  if (preScreeningStatus !== 'Pending' && reviewDate) {
    activity.push({
      key:
        preScreeningStatus === 'Passed'
          ? 'prescreening_passed'
          : 'prescreening_failed',
      date: reviewDate,
      tone: preScreeningStatus === 'Passed' ? 'success' : 'warn',
    });
  }
  if (stage2?.submittedAt) {
    activity.push({ key: 'stage2', date: stage2.submittedAt, tone: 'neutral' });
  }
  if (readinessDraft?.updated_at && !readinessRow) {
    activity.push({ key: 'readiness_draft', date: readinessDraft.updated_at, tone: 'neutral' });
  }
  if (readinessRow?.submitted_at) {
    activity.push({ key: 'readiness', date: readinessRow.submitted_at, tone: 'success' });
  }
  activity.sort((a, b) => (a.date < b.date ? 1 : -1));

  const budgetRows = Array.from(budgetRowsMap.entries())
    .map(([key, amount]) => ({ key, amount }))
    .sort((a, b) => b.amount - a.amount);

  // Only what was actually sent is visible to the applicant. Older records
  // without a snapshot fall back to the current notes.
  const reviewSource = admin.lastReviewSent
    ? (admin.lastReviewSent.notes ?? admin.reviewNotes)
    : {};
  const reviewNotes = Object.entries(reviewSource)
    .filter(([, note]) => typeof note === 'string' && note.trim())
    .map(([sectionId, note]) => ({
      sectionId,
      sectionLabel: REVIEW_SECTION_LABELS[sectionId] ?? sectionId,
      note: (note as string).trim(),
    }))
    .sort((a, b) => {
      const position = (id: string): number => {
        const index = REVIEW_SECTION_ORDER.indexOf(id);
        return index === -1 ? REVIEW_SECTION_ORDER.length : index;
      };
      return position(a.sectionId) - position(b.sectionId);
    });

  return {
    organization,
    generatedAt: new Date().toISOString(),
    preScreeningStatus,
    review: {
      sentAt: admin.lastReviewSent?.sentAt ?? null,
      notes: reviewNotes,
    },
    timeline: {
      accreditation: accreditationTimeline,
      readiness: readinessTimeline,
    },
    progress,
    risk: {
      overall,
      benchmark,
      benchmarkSource,
      riskBand,
      confidence,
      factors,
      source: riskSource,
      auditedFactors,
      aiAnalysis: orgRow?.ai_risk_summary
        ? {
            score: orgRow.risk_score,
            summary: orgRow.ai_risk_summary,
            analyzedAt: orgRow.ai_risk_analyzed_at,
          }
        : null,
      audit: auditActive && orgRow
        ? {
            firm: orgRow.audit_firm ?? '',
            date: orgRow.audit_date ?? null,
            reportUrl: orgRow.audit_report_url ?? '',
            notes: orgRow.audit_notes ?? '',
            updatedAt: orgRow.audit_updated_at ?? null,
          }
        : null,
    },
    readinessScore: readiness
      ? dashboardClamp(
          gapScore * 0.25 +
            fmcaScore * 0.2 +
            narrativeScore * 0.2 +
            documentsScore * 0.2 +
            objectivesScore * 0.15,
        )
      : null,
    readiness: readiness
      ? {
          submittedAt: readinessRow?.submitted_at ?? null,
          updatedAt: readinessRow?.updated_at ?? null,
          draftAt: readinessDraft?.updated_at ?? null,
          requestedUSD,
          budgetTotalUSD,
          varianceUSD: budgetTotalUSD - requestedUSD,
          durationMonths: dashboardNumber(metadata.durationMonths),
          objectives: objectives.length,
          documentsAttached: docsAttached,
          documentsRequired: docsRequired,
          staffCount: dashboardNumber(institutional.staffCount),
          annualBudgetUSD: dashboardNumber(institutional.annualOperatingBudgetUSD),
          outcomes: outcomes.length,
          budgetRows,
        }
      : null,
    accreditation: {
      submittedAt: stage2?.submittedAt ?? null,
      questionsAnswered: answered,
      questionsTotal: answerKeys.length,
      sectionsComplete: completeSections,
      sectionsTotal: statusKeys.length,
      stage1Complete: Boolean(stage1),
      draftAt: stage1Draft?.updated_at ?? null,
    },
    actions,
    activity: activity.slice(0, 8),
    budget: readiness
      ? {
          requestedUSD,
          totalUSD: budgetTotalUSD,
          varianceUSD: budgetTotalUSD - requestedUSD,
          rows: budgetRows,
        }
      : null,
  };
}

async function organizationDashboard(env: Env, orgId: string): Promise<Response> {
  const payload = await buildOrganizationDashboard(env, orgId);
  if (!payload) {
    return json({ error: 'Organization not found.' }, 404);
  }
  return json(payload);
}

const RISK_FACTOR_LABELS: Record<string, string> = {
  governance: 'Governance & compliance',
  financial: 'Financial management',
  delivery: 'Delivery track record',
  climate: 'Climate mandate alignment',
  transparency: 'Transparency & evidence',
};

/** Same weights the applicant dashboard applies to the capability factors. */
const RISK_FACTOR_WEIGHTS: Record<keyof ParsedRiskAnalysis['factors'], number> = {
  governance: 0.24,
  financial: 0.24,
  delivery: 0.2,
  climate: 0.17,
  transparency: 0.15,
};

/** Signed-by-brand PDF report: same data as the applicant dashboard. */
async function organizationRiskReport(
  env: Env,
  orgId: string,
): Promise<Response> {
  const payload = await buildOrganizationDashboard(env, orgId);
  if (!payload) {
    return json({ error: 'Organization not found.' }, 404);
  }

  const risk = payload.risk as JsonObject;
  const organization = payload.organization as JsonObject | null;
  const audit = risk.audit as JsonObject | null;
  const rawFactors = Array.isArray(risk.factors)
    ? (risk.factors as JsonObject[])
    : [];

  const input: RiskReportInput = {
    organization: String(organization?.name ?? ''),
    acronym: String(organization?.acronym ?? ''),
    country: String(organization?.country ?? ''),
    overall: Number(risk.overall) || 0,
    benchmark: Number(risk.benchmark) || 0,
    benchmarkSource: String(risk.benchmarkSource ?? 'DJSI'),
    riskBand: String(risk.riskBand ?? ''),
    confidence: Number(risk.confidence) || 0,
    source: String(risk.source ?? 'computed'),
    factors: rawFactors.map((factor) => ({
      label: RISK_FACTOR_LABELS[String(factor.key)] ?? String(factor.key),
      value: Number(factor.value) || 0,
      weight: Number(factor.weight) || 0,
    })),
    auditFirm: String(audit?.firm ?? ''),
    auditDate: audit?.date ? String(audit.date) : null,
    auditNotes: String(audit?.notes ?? ''),
    aiAnalysis: risk.aiAnalysis
      ? {
          score: Number((risk.aiAnalysis as JsonObject).score) || 0,
          summary: String((risk.aiAnalysis as JsonObject).summary ?? ''),
          analyzedAt: (risk.aiAnalysis as JsonObject).analyzedAt
            ? String((risk.aiAnalysis as JsonObject).analyzedAt)
            : null,
        }
      : null,
    riskScore: risk.aiAnalysis
      ? Number((risk.aiAnalysis as JsonObject).score) || 0
      : null,
    generatedAt: String(payload.generatedAt ?? new Date().toISOString()),
  };

  const bytes = buildRiskReportPdf(input);
  const slug =
    input.organization
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'organization';

  return new Response(bytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="avera-risk-report-${slug}.pdf"`,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/* ------------------------------------------------------------------ *
 * Email (Resend)
 *
 *  - contact@averacapitalaccess.com -> public inbox, also the reply-to
 *  - noreply@averacapitalaccess.com -> sender of automatic notifications
 *
 * Without RESEND_API_KEY every send is a no-op and the review endpoint
 * answers 501 so the UI can fall back to Gmail compose.
 * ------------------------------------------------------------------ */

const DEFAULT_CONTACT_EMAIL = 'contact@averacapitalaccess.com';
const DEFAULT_NOREPLY_EMAIL = 'noreply@averacapitalaccess.com';
const DEFAULT_SITE_URL = 'https://averacapitalaccess.com';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function contactEmail(env: Env): string {
  return env.CONTACT_EMAIL?.trim() || DEFAULT_CONTACT_EMAIL;
}

function noreplyEmail(env: Env): string {
  return env.NOREPLY_EMAIL?.trim() || DEFAULT_NOREPLY_EMAIL;
}

function siteUrl(env: Env): string {
  return (env.SITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

interface OutgoingEmail {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  fromName?: string;
  /** Overrides the default no-reply sender, e.g. contact@ for account mail. */
  from?: string;
}

async function sendEmail(env: Env, message: OutgoingEmail): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;

  const recipients = (Array.isArray(message.to) ? message.to : [message.to])
    .map((value) => value.trim())
    .filter((value) => EMAIL_PATTERN.test(value));
  if (!recipients.length) return false;

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${message.fromName ?? 'Avera Capital Access'} <${message.from ?? noreplyEmail(env)}>`,
        to: recipients,
        subject: message.subject,
        html: message.html,
        ...(message.text ? { text: message.text } : {}),
        reply_to: message.replyTo ?? contactEmail(env),
      }),
    });

    if (!response.ok) {
      console.error('Resend rejected the email', response.status, await response.text());
      return false;
    }
    return true;
  } catch (error) {
    console.error('Resend request failed', error);
    return false;
  }
}

type SubmissionForm = 'pre-screening' | 'stage 2' | 'readiness';

interface SubmissionNotice {
  form: SubmissionForm | 'profile';
  organizationName: string;
  contactName: string;
  contactEmail: string;
  details: { label: string; value: string }[];
}

/** Confirmation to the applicant plus a copy for the team. Never throws. */
async function notifySubmission(env: Env, notice: SubmissionNotice): Promise<void> {
  if (!env.RESEND_API_KEY) return;

  const label = {
    readiness: 'readiness application',
    profile: 'profile assessment',
    'stage 2': 'accreditation application',
    'pre-screening': 'pre-screening questionnaire',
  }[notice.form];
  const org = notice.organizationName || 'your organization';
  const site = siteUrl(env);
  const brand = { site, inbox: contactEmail(env) };
  const wizardPath = notice.form === 'readiness' ? '/readiness' : notice.form === 'stage 2' ? '/stage2' : '/stage1';

  try {
    if (notice.form !== 'profile' && EMAIL_PATTERN.test(notice.contactEmail)) {
      const receipt: EmailContent = {
        kicker: 'Submission received',
        title: `Thank you, ${notice.contactName || 'there'}`,
        intro: `We received the ${label} for ${org}. Our team will review it and come back to you if anything else is needed.`,
        paragraphs: [
          'You can keep working on your submission at any time — drafts are saved to your organization so nothing is lost between sessions.',
        ],
        rows: notice.details,
        cta: {
          label: 'Continue in the portal',
          href: `${site}${wizardPath}`,
        },
        footnote: 'Typical first response: 2 business days.',
        audience: 'applicant',
      };

      await sendEmail(env, {
        to: notice.contactEmail,
        subject: `We received the ${label} for ${org}`,
        html: renderEmailHtml(receipt, brand),
        text: renderEmailText(receipt, brand),
      });
    }

    const internal: EmailContent = {
      kicker: 'New submission',
      title: `New ${label}`,
      intro: `${org} submitted a ${label} through the portal.`,
      rows: [
        ...notice.details,
        { label: 'Contact', value: notice.contactName },
        { label: 'Email', value: notice.contactEmail },
      ],
      cta: {
        label: 'Open the advisor dashboard',
        href: `${site}/dashboard`,
      },
      footnote: 'Reply to this email to answer the applicant directly.',
      audience: 'team',
    };

    await sendEmail(env, {
      to: notice.form === 'profile' ? 'advisory@averacapitalaccess.com'
        : [...new Set([contactEmail(env).toLowerCase(), 'advisory@averacapitalaccess.com'])],
      subject: `New ${label}: ${org}`,
      html: renderEmailHtml(internal, brand),
      text: renderEmailText(internal, brand),
      replyTo: EMAIL_PATTERN.test(notice.contactEmail)
        ? notice.contactEmail
        : contactEmail(env),
    });
  } catch (error) {
    console.error('Submission notification failed', error);
  }
}

async function sendReviewEmail(request: Request, env: Env): Promise<Response> {
  if (!env.RESEND_API_KEY) {
    return json(
      {
        error:
          'Automatic email sending is not configured. Review emails open in Gmail compose instead.',
      },
      501,
    );
  }

  const body = await readJson<{ to?: unknown; subject?: unknown; body?: unknown }>(request);
  const to = asString(body.to, 'to').trim();
  const subject = asString(body.subject, 'subject').trim();
  const text = asString(body.body, 'body').trim();

  if (!EMAIL_PATTERN.test(to)) {
    throw new HttpError(400, '"to" must be a valid email address.');
  }
  if (!subject) {
    throw new HttpError(400, '"subject" is required.');
  }
  if (!text) {
    throw new HttpError(400, '"body" is required.');
  }

  const [firstLine, ...rest] = text.split(/\n{2,}/);
  const review: EmailContent = {
    kicker: 'Advisory message',
    title: subject,
    intro: firstLine,
    paragraphs: rest,
    cta: {
      label: 'Reply to our advisory team',
      href: `mailto:${contactEmail(env)}?subject=${encodeURIComponent(`Re: ${subject}`)}`,
    },
    footnote: 'Your organization dashboard keeps every milestone and document in one place.',
    audience: 'applicant',
  };

  const delivered = await sendEmail(env, {
    to,
    subject,
    text: renderEmailText(review, { site: siteUrl(env), inbox: contactEmail(env) }),
    html: renderEmailHtml(review, { site: siteUrl(env), inbox: contactEmail(env) }),
  });

  if (!delivered) {
    return json(
      {
        error:
          'The email provider rejected the message. Review emails open in Gmail compose instead.',
      },
      502,
    );
  }

  return json({ delivered: true });
}

/* ------------------------------------------------------------------ *
 * Auth
 * ------------------------------------------------------------------ */

function parseAdminAccounts(env: Env): Record<string, string> {
  const accounts = parseJson<Record<string, unknown>>(env.ADMIN_ACCOUNTS ?? null, {});
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(accounts)) {
    if (typeof value === 'string') {
      result[key] = value;
    }
  }
  return result;
}

function checkCredentials(env: Env, username: string, password: string): boolean {
  const accounts = parseAdminAccounts(env);
  if (username in accounts) {
    return safeEqual(accounts[username], password);
  }
  if (env.ADMIN_USERNAME && env.ADMIN_PASSWORD) {
    return (
      safeEqual(env.ADMIN_USERNAME, username) &&
      safeEqual(env.ADMIN_PASSWORD, password)
    );
  }
  return false;
}

interface StaffActor { id: string; username: string; role: string }
const actors = new WeakMap<Request, StaffActor>();

async function sessionDigest(token: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));
}

function bearerToken(request: Request): string {
  const header = request.headers.get('Authorization') ?? '';
  return header.toLowerCase().startsWith('bearer ')
    ? header.slice(7).trim()
    : (request.headers.get('X-API-Token') ?? '').trim();
}

/** Cloudflare's client IP, with the first forwarded hop as a fallback. */
function clientIp(request: Request): string {
  const direct = (request.headers.get('CF-Connecting-IP') ?? '').trim();
  if (direct) return direct.slice(0, 64);
  const forwarded = (request.headers.get('X-Forwarded-For') ?? '').split(',')[0]?.trim() ?? '';
  return forwarded.slice(0, 64);
}

/** A per-user staff session, or null for anonymous requests and shared tokens. */
async function sessionActor(env: Env, token: string, reviewOnly = false): Promise<StaffActor | null> {
  if (!token) return null;
  if (env.API_TOKEN && safeEqual(token, env.API_TOKEN)) return null;
  return env.DB.prepare(`SELECT s.user_id AS id,
    coalesce(s.legacy_name,u.username) AS username,
    CASE WHEN s.legacy_name IS NOT NULL THEN 'admin' ELSE u.role END AS role
    FROM staff_sessions s LEFT JOIN users u ON u.id=s.user_id
    WHERE s.digest=? AND s.expires_at>CURRENT_TIMESTAMP AND
    (s.legacy_name IS NOT NULL OR (u.status='active' AND u.role IN ('admin','superadmin'${reviewOnly ? ",'expert'" : ''})))`)
    .bind(await sessionDigest(token)).first<StaffActor>();
}

/** Resolves the signed-in staff member without failing the request. */
async function identifyActor(env: Env, request: Request): Promise<StaffActor | null> {
  return actors.get(request) ?? (await sessionActor(env, bearerToken(request)));
}

async function activityContext(
  env: Env,
  request: Request,
): Promise<{ actor: StaffActor; ip: string } | undefined> {
  const actor = await identifyActor(env, request);
  return actor ? { actor, ip: clientIp(request) } : undefined;
}

type ActivityKind =
  | 'login'
  | 'contact'
  | 'lead_create'
  | 'lead_delete'
  | 'org_create'
  | 'org_delete'
  | 'org_update';

function activityStatement(
  env: Env,
  actor: StaffActor,
  kind: ActivityKind,
  extra: {
    leadId?: string | null;
    entity?: string | null;
    detail?: string | null;
    ip?: string;
  } = {},
): D1StatementLike {
  return env.DB.prepare(
    `INSERT INTO user_activity(user_id, username, kind, lead_id, entity, detail, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    actor.id,
    actor.username,
    kind,
    extra.leadId ?? null,
    extra.entity ?? null,
    extra.detail ?? null,
    extra.ip || null,
  );
}

async function recordLogin(
  env: Env,
  request: Request,
  user: StaffActor,
  legacy = false,
): Promise<string | undefined> {
  const statements = [
    activityStatement(env, user, 'login', {
      ip: clientIp(request),
      detail: legacy ? 'legacy credentials' : null,
    }),
  ];
  let token: string | undefined;
  if (['admin','superadmin','expert','applicant'].includes(user.role)) {
    token = randomToken();
    statements.push(env.DB.prepare("DELETE FROM staff_sessions WHERE expires_at <= CURRENT_TIMESTAMP"),
      env.DB.prepare("INSERT INTO staff_sessions VALUES (?, ?, ?, datetime('now','+7 days'))")
        .bind(await sessionDigest(token), user.id, legacy ? user.username : null));
  }
  await env.DB.batch(statements);
  return token;
}

async function checkAdmin(env: Env, request: Request): Promise<Response | null> {
  const token = bearerToken(request);
  // The shared token still grants admin API access (scripts, automations) but
  // has no identity, so it never appears in the activity report.
  if (token && env.API_TOKEN && safeEqual(token, env.API_TOKEN)) return null;
  const actor = await sessionActor(env, token);
  if (!actor) return json({ error: 'Unauthorized. Sign in again.' }, 401);
  actors.set(request, actor);
  return null;
}

/**
 * Exchanges credentials for a session user. Portal accounts live in D1; the
 * legacy env-based admin accounts keep working as a fallback so an existing
 * deployment cannot lock itself out.
 */
async function login(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ username?: unknown; password?: unknown }>(request);
  const usernameOrEmail = asString(body.username, 'username').trim();
  const password = asString(body.password, 'password');

  // Try to find user by username first, then by email
  let account = await findUser(env, 'username', usernameOrEmail);
  if (!account) {
    account = await findUser(env, 'email', usernameOrEmail);
  }

  if (account) {
    if (account.status === 'suspended') {
      return json({ error: 'This account is suspended. Contact the team.' }, 403);
    }
    if (await verifyPassword(password, account.password_hash)) {
      if (account.status === 'pending') {
        return json(
          {
            error:
              'This account has not been activated yet. Use the invitation link in your email to set a password.',
          },
          403,
        );
      }

      // Sync organization_id from stored acronym (profile-assessment leads)
      account = await syncUserOrganization(env, account);

      return json({
        user: publicUser(account),
        token: await recordLogin(env, request, account),
      });
    }

    // The D1 row exists (e.g. seeded from the old demo store) but the password
    // does not match. Legacy env credentials still win, so applying the new
    // schema can never lock an existing administrator out.
    if (!checkCredentials(env, usernameOrEmail, password)) {
      return json({ error: 'Invalid username or password.' }, 401);
    }
  } else if (!checkCredentials(env, usernameOrEmail, password)) {
    return json({ error: 'Invalid username or password.' }, 401);
  }

  // Legacy administrators configured through env vars.
  if (!env.API_TOKEN) {
    return json(
      { error: 'API_TOKEN is not configured on the Worker. Run: wrangler secret put API_TOKEN' },
      503,
    );
  }

  return json({
    token: await recordLogin(env, request, { id: `legacy-${usernameOrEmail}`, username: usernameOrEmail, role: 'admin' }, true),
    username: usernameOrEmail,
    user: {
      id: `legacy-${usernameOrEmail}`,
      username: usernameOrEmail,
      email: '',
      role: 'admin',
      status: 'active',
      hasPassword: true,
    },
  });
}

/* ------------------------------------------------------------------ *
 * Portal accounts (D1 users, password resets, invitations)
 * ------------------------------------------------------------------ */

interface UserRow {
  invited_until: string | null;
  id: string;
  username: string;
  email: string;
  password_hash: string | null;
  role: string;
  status: string;
  organization_id: string | null;
  organization_name: string | null;
  organization_acronym: string | null;
  created_at: string;
  updated_at: string;
}

interface PublicUser {
  invitationPending: boolean;
  id: string;
  username: string;
  email: string;
  role: string;
  status: string;
  organizationId?: string;
  organizationName?: string;
  organizationAcronym?: string;
  hasPassword: boolean;
  createdAt: string;
}

const PASSWORD_ITERATIONS = 100000;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function derivePassword(
  password: string,
  salt: Uint8Array,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PASSWORD_ITERATIONS,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(password, salt);
  return `pbkdf2$${PASSWORD_ITERATIONS}$${toHex(salt)}$${toHex(hash)}`;
}

async function verifyPassword(
  password: string,
  stored: string | null,
): Promise<boolean> {
  if (!stored) return false;
  const [scheme, iterations, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'pbkdf2' || !iterations || !saltHex || !hashHex) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: fromHex(saltHex),
        iterations: Number(iterations) || PASSWORD_ITERATIONS,
        hash: 'SHA-256',
      },
      key,
      256,
    ),
  );
  if (bits.length !== hashHex.length / 2) return false;
  const expected = fromHex(hashHex);
  let diff = 0;
  for (let i = 0; i < bits.length; i += 1) {
    diff |= bits[i] ^ expected[i];
  }
  return diff === 0;
}

/** Sync user's organization_id from their stored organization_acronym.
 * This handles the case where a user was created from a lead/profile-assessment
 * but the organization wasn't found at creation time (e.g., still pending).
 * On login, we try to link them to an existing organization by acronym. */
async function syncUserOrganization(
  env: Env,
  user: UserRow,
): Promise<UserRow> {
  // Only sync if user has an acronym but no organization_id
  if (user.organization_id || !user.organization_acronym?.trim()) {
    return user;
  }

  const acronymNorm = user.organization_acronym.trim().toLowerCase();
  const org = await env.DB.prepare(
    'SELECT id FROM organizations WHERE acronym_norm = ? LIMIT 1',
  )
    .bind(acronymNorm)
    .first<{ id: string }>();

  if (!org) {
    return user;
  }

  // Update user with the found organization_id
  await env.DB.prepare(
    'UPDATE users SET organization_id = ?, updated_at = ? WHERE id = ?',
  )
    .bind(org.id, new Date().toISOString(), user.id)
    .run();

  const updated = { ...user, organization_id: org.id };
  return updated;
}

function randomToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

function publicUser(row: UserRow): PublicUser {
  return {
    invitationPending: !row.password_hash && !!row.invited_until && Date.parse(row.invited_until) > Date.now(),
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    status: row.status,
    organizationId: row.organization_id ?? undefined,
    organizationName: row.organization_name ?? undefined,
    organizationAcronym: row.organization_acronym ?? undefined,
    hasPassword: !!row.password_hash,
    createdAt: row.created_at,
  };
}

/** Users table may not exist until schema.sql has been applied. */
async function findUser(
  env: Env,
  field: 'username' | 'email' | 'id',
  value: string,
): Promise<UserRow | null> {
  try {
    return await env.DB.prepare(
      field === 'email'
        ? 'SELECT * FROM users WHERE lower(email) = lower(?) LIMIT 1'
        : `SELECT * FROM users WHERE ${field} = ? LIMIT 1`,
    )
      .bind(value)
      .first<UserRow>();
  } catch (error) {
    console.error('Could not read users table', error);
    return null;
  }
}

async function listUsers(env: Env): Promise<Response> {
  let results: UserRow[] = [];
  try {
    const response = await env.DB.prepare(
      'SELECT * FROM users ORDER BY created_at ASC',
    ).all<UserRow>();
    results = response.results ?? [];
  } catch (error) {
    console.error('Could not list users', error);
  }
  return json({ users: results.map(publicUser) });
}

function readUserInput(body: JsonObject): {
  username: string;
  email: string;
  role: 'admin' | 'superadmin' | 'expert' | 'applicant';
  status: 'active' | 'pending' | 'suspended';
  organizationId?: string;
  organizationName?: string;
  organizationAcronym?: string;
} {
  const username = asString(body.username, 'username').trim();
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
    throw new HttpError(
      400,
      'Username must be 3–40 characters (letters, numbers, dot, dash or underscore).',
    );
  }

  const email = asString(body.email, 'email').trim();
  if (!EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }

  const role = body.role === 'superadmin' || body.role === 'admin' || body.role === 'expert' ? body.role : 'applicant';
  const status =
    body.status === 'active' || body.status === 'suspended'
      ? body.status
      : 'pending';

  return {
    username,
    email,
    role,
    status,
    organizationId: role==='expert' ? undefined : optionalString(body.organizationId),
    organizationName: role==='expert' ? undefined : optionalString(body.organizationName),
    organizationAcronym: role==='expert' ? undefined : optionalString(body.organizationAcronym),
  };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

async function createUser(request: Request, env: Env): Promise<Response> {
  const body = await readJson<JsonObject>(request);
  const input = readUserInput(body);
  if (input.role === 'superadmin' && actors.get(request)?.role !== 'superadmin') throw new HttpError(403, 'Superadmin required.');

  const existingUsername = await findUser(env, 'username', input.username);
  if (existingUsername) {
    return json({ error: 'That username is already taken.' }, 409);
  }

  const existingEmail = await findUser(env, 'email', input.email);
  if (existingEmail) {
    return json({ error: 'That email is already registered.' }, 409);
  }

  const now = new Date().toISOString();
  const id = `usr-${crypto.randomUUID()}`;
  const status = body.invite === true ? 'pending' : input.status;

  await env.DB.prepare(
    `INSERT INTO users (
       id, username, email, password_hash, role, status,
       organization_id, organization_name, organization_acronym,
       created_at, updated_at
     ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.username,
      input.email,
      input.role,
      status,
      input.organizationId ?? null,
      input.organizationName ?? null,
      input.organizationAcronym ?? null,
      now,
      now,
    )
    .run();

  const row = await findUser(env, 'id', id);
  const invite = body.invite === true;
  let invited = false;
  let inviteError: string | undefined;

  if (invite && row) {
    const result = await sendInvite(env, row);
    invited = result.sent;
    inviteError = result.error;
  }

  return json(
    { user: row ? { ...publicUser(row), invitationPending: invited } : null, invited, inviteError },
    201,
  );
}

async function updateUser(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  const row = await findUser(env, 'id', id);
  if (!row) return json({ error: 'User not found.' }, 404);

  const body = await readJson<JsonObject>(request);
  const username = optionalString(body.username) ?? row.username;
  const email = optionalString(body.email) ?? row.email;
  if (!EMAIL_PATTERN.test(email)) {
    return json({ error: 'Enter a valid email address.' }, 400);
  }
  const role = body.role === 'superadmin' || body.role === 'admin' || body.role === 'expert' || body.role === 'applicant' ? body.role : row.role;
  if ((role === 'superadmin' || row.role === 'superadmin') && actors.get(request)?.role !== 'superadmin') throw new HttpError(403, 'Superadmin required.');
  const status =
    body.status === 'active' || body.status === 'pending' || body.status === 'suspended'
      ? body.status
      : row.status;

  if (username.toLowerCase() !== row.username.toLowerCase()) {
    const taken = await findUser(env, 'username', username);
    if (taken) return json({ error: 'That username is already taken.' }, 409);
  }

  if (email.toLowerCase() !== row.email.toLowerCase()) {
    const taken = await findUser(env, 'email', email);
    if (taken) return json({ error: 'That email is already registered.' }, 409);
  }

  const result = await env.DB.prepare(
    `UPDATE users SET
       username = ?, email = ?, role = ?, status = ?,
       organization_id = ?, organization_name = ?, organization_acronym = ?,
       invited_until = CASE WHEN role <> ? OR email <> ? THEN NULL ELSE invited_until END,
       updated_at = ?
     WHERE id = ? AND role = ? RETURNING *`,
  )
    .bind(
      username,
      email,
      role,
      status,
      role==='expert' ? null : optionalString(body.organizationId) ?? row.organization_id,
      role==='expert' ? null : optionalString(body.organizationName) ?? row.organization_name,
      role==='expert' ? null : optionalString(body.organizationAcronym) ?? row.organization_acronym,
      role,
      email,
      new Date().toISOString(),
      id,
      row.role,
    )
    .first<UserRow>();

  if (!result) throw new HttpError(409, 'Account changed. Reload and try again.');
  return json({ user: publicUser(result) });
}

async function deleteUser(env: Env, id: string, request: Request): Promise<Response> {
  const row = await findUser(env, 'id', id);
  if (!row) return empty();
  if (row.role === 'superadmin' && actors.get(request)?.role !== 'superadmin') throw new HttpError(403, 'Superadmin required.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM user_tokens WHERE user_id IN (SELECT id FROM users WHERE id=? AND role=?)').bind(id, row.role),
    env.DB.prepare('DELETE FROM users WHERE id=? AND role=?').bind(id, row.role),
  ]);
  return empty();
}

/* ------------------------------------------------------------------ *
 * Admin broadcast emails
 * ------------------------------------------------------------------ */

interface EmailLogRow {
  id: string;
  subject: string;
  title: string;
  sender_alias: string;
  recipients: string;
  recipient_count: number;
  sent_count: number;
  failed_count: number;
  status: string;
  created_by: string;
  created_at: string;
}

const EMAIL_LOG_LIMIT = 100;
/** Concurrent Resend requests per batch when sending a broadcast. */
const EMAIL_SEND_BATCH = 8;

function rowToEmailLog(row: EmailLogRow): {
  id: string;
  subject: string;
  title: string;
  senderAlias: string;
  recipients: string[];
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  status: string;
  createdBy: string;
  createdAt: string;
} {
  let recipients: string[] = [];
  try {
    const parsed = JSON.parse(row.recipients) as unknown;
    if (Array.isArray(parsed)) {
      recipients = parsed.filter((value): value is string => typeof value === 'string');
    }
  } catch {
    recipients = [];
  }

  return {
    id: row.id,
    subject: row.subject,
    title: row.title,
    senderAlias: row.sender_alias,
    recipients,
    recipientCount: row.recipient_count,
    sentCount: row.sent_count,
    failedCount: row.failed_count,
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

async function listEmailLog(env: Env): Promise<Response> {
  let rows: EmailLogRow[] = [];
  try {
    const response = await env.DB.prepare(
      'SELECT * FROM email_log ORDER BY created_at DESC LIMIT ?',
    )
      .bind(EMAIL_LOG_LIMIT)
      .all<EmailLogRow>();
    rows = response.results ?? [];
  } catch (error) {
    console.error('Could not list email log', error);
  }
  return json({ emails: rows.map(rowToEmailLog) });
}

async function recordEmailLog(
  env: Env,
  entry: {
    subject: string;
    title: string;
    senderAlias: string;
    recipients: string[];
    sentCount: number;
    failedCount: number;
    createdBy: string;
  },
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO email_log
         (id, subject, title, sender_alias, recipients, recipient_count,
          sent_count, failed_count, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        entry.subject,
        entry.title,
        entry.senderAlias,
        JSON.stringify(entry.recipients),
        entry.recipients.length,
        entry.sentCount,
        entry.failedCount,
        entry.failedCount === 0 ? 'sent' : entry.sentCount === 0 ? 'failed' : 'partial',
        entry.createdBy,
        new Date().toISOString(),
      )
      .run();
  } catch (error) {
    console.error('Could not write email log', error);
  }
}

async function loadUsersByIds(env: Env, ids: string[]): Promise<UserRow[]> {
  const found: UserRow[] = [];
  const chunkSize = 50;
  for (let index = 0; index < ids.length; index += chunkSize) {
    const chunk = ids.slice(index, index + chunkSize);
    const placeholders = chunk.map(() => '?').join(', ');
    const response = await env.DB.prepare(
      `SELECT * FROM users WHERE id IN (${placeholders})`,
    )
      .bind(...chunk)
      .all<UserRow>();
    found.push(...(response.results ?? []));
  }
  return found;
}

/** Send one copy per recipient so addresses stay private. */
async function sendBroadcastEmails(
  env: Env,
  recipients: UserRow[],
  message: { subject: string; html: string; text: string; from: string },
): Promise<{ sentCount: number; failedCount: number }> {
  let sentCount = 0;
  let failedCount = 0;

  for (let index = 0; index < recipients.length; index += EMAIL_SEND_BATCH) {
    const batch = recipients.slice(index, index + EMAIL_SEND_BATCH);
    const results = await Promise.all(
      batch.map((user) =>
        sendEmail(env, {
          to: user.email,
          subject: message.subject,
          html: message.html,
          text: message.text,
          from: message.from,
        }),
      ),
    );
    for (const delivered of results) {
      if (delivered) sentCount += 1;
      else failedCount += 1;
    }
  }

  return { sentCount, failedCount };
}

async function sendAdminEmail(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{
    subject?: unknown;
    title?: unknown;
    text?: unknown;
    recipientIds?: unknown;
    senderAlias?: unknown;
    createdBy?: unknown;
  }>(request);

  const subject = asString(body.subject, 'subject').trim();
  const title = asString(body.title, 'title').trim();
  const text = asString(body.text, 'text').trim();
  const createdBy = typeof body.createdBy === 'string' ? body.createdBy.trim() : '';
  const senderAlias = body.senderAlias === 'noreply' ? 'noreply' : 'contact';

  if (!subject) throw new HttpError(400, 'Enter a subject for the email.');
  if (!title) throw new HttpError(400, 'Enter a title for the email.');
  if (!text) throw new HttpError(400, 'Enter the message text for the email.');

  const allUsers = Array.isArray(body.recipientIds) && body.recipientIds[0] === 'all';
  const ids = Array.isArray(body.recipientIds)
    ? body.recipientIds.filter((value): value is string => typeof value === 'string')
    : [];

  if (!allUsers && ids.length === 0) {
    throw new HttpError(400, 'Select at least one recipient.');
  }

  let users: UserRow[];
  try {
    users = allUsers
      ? ((await env.DB.prepare('SELECT * FROM users').all<UserRow>()).results ?? [])
      : await loadUsersByIds(env, ids);
  } catch (error) {
    console.error('Could not read users for broadcast', error);
    throw new HttpError(500, 'Could not resolve the selected recipients.');
  }

  const recipients = users
    .filter((user) => (allUsers ? user.status !== 'suspended' : true))
    .filter((user) => EMAIL_PATTERN.test(user.email))
    .filter((user, index, list) => list.findIndex((u) => u.email === user.email) === index);

  if (recipients.length === 0) {
    throw new HttpError(400, 'None of the selected users has a valid email address.');
  }

  // The template needs an intro plus optional paragraphs: split the message
  // text on blank lines so each block renders as its own paragraph.
  const paragraphs = text
    .split(/\r?\n\s*\r?\n|\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const [intro, ...rest] = paragraphs;

  const site = siteUrl(env);
  const inbox = contactEmail(env);
  const content: EmailContent = {
    kicker: 'Avera Capital Access',
    title,
    intro,
    paragraphs: rest,
    audience: 'broadcast',
  };

  const message = {
    subject,
    html: renderEmailHtml(content, { site, inbox }),
    text: renderEmailText(content, { site, inbox }),
    from: senderAlias === 'noreply' ? noreplyEmail(env) : inbox,
  };

  const { sentCount, failedCount } = await sendBroadcastEmails(
    env,
    recipients,
    message,
  );

  await recordEmailLog(env, {
    subject,
    title,
    senderAlias,
    recipients: recipients.map((user) => user.email),
    sentCount,
    failedCount,
    createdBy,
  });

  if (sentCount === 0) {
    return json(
      { error: 'The email could not be delivered. Check the email log for details.', sentCount, failedCount },
      502,
    );
  }

  return json({ sent: true, sentCount, failedCount });
}

async function issueUserToken(
  env: Env,
  userId: string,
  kind: 'reset' | 'invite',
  ttlMinutes: number,
): Promise<string> {
  const token = randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + ttlMinutes * 60 * 1000).toISOString();

  await env.DB.prepare(
    `UPDATE user_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL`,
  )
    .bind(now.toISOString(), userId, kind)
    .run();

  await env.DB.prepare(
    `INSERT INTO user_tokens (token, user_id, kind, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, NULL, ?)`,
  )
    .bind(token, userId, kind, expires, now.toISOString())
    .run();

  return token;
}

async function sendAccountEmail(
  env: Env,
  user: UserRow,
  kind: 'reset' | 'invite',
  token: string,
): Promise<boolean> {
  const site = siteUrl(env);
  const inbox = contactEmail(env);
  const path = kind === 'reset' ? 'reset-password' : 'accept-invite';
  const link = `${site}/${path}?token=${encodeURIComponent(token)}`;
  const expiry = kind === 'reset' ? '60 minutes' : '7 days';

  const content: EmailContent = {
    kicker: kind === 'reset' ? 'Password reset' : 'Account invitation',
    title:
      kind === 'reset'
        ? 'Reset your Avera password'
        : 'You have been invited to the Avera portal',
    intro:
      kind === 'reset'
        ? `We received a request to reset the password for the account “${user.username}”. Choose a new password with the button below.`
        : `An Avera administrator created a portal account for “${user.username}”. Set your password to activate it and sign in.`,
    paragraphs:
      kind === 'reset'
        ? ['If you did not request this, you can ignore this email — your password will not change.']
        : [
            user.organization_name
              ? `Account organization: ${user.organization_name}.`
              : 'Your account will be linked to your organization once you sign in.',
          ],
    cta: {
      label: kind === 'reset' ? 'Choose a new password' : 'Activate my account',
      href: link,
    },
    footnote: `This link expires in ${expiry} and can only be used once.`,
    audience: 'applicant',
  };

  const delivered = await sendEmail(env, {
    to: user.email,
    subject:
      kind === 'reset'
        ? 'Reset your Avera Capital Access password'
        : 'Activate your Avera Capital Access account',
    html: renderEmailHtml(content, { site, inbox }),
    text: renderEmailText(content, { site, inbox }),
    from: inbox,
    replyTo: inbox,
  });

  return delivered;
}

async function sendInvite(
  env: Env,
  user: UserRow,
): Promise<{ sent: boolean; error?: string }> {
  if (!env.RESEND_API_KEY) {
    return {
      sent: false,
      error:
        'Email delivery is not configured. Add the RESEND_API_KEY secret to send invitations.',
    };
  }
  if (!EMAIL_PATTERN.test(user.email)) {
    return { sent: false, error: 'This account has no valid email address.' };
  }

  const token = await issueUserToken(env, user.id, 'invite', 7 * 24 * 60);
  const sent = await sendAccountEmail(env, user, 'invite', token);
  if (!sent) await env.DB.prepare('DELETE FROM user_tokens WHERE token=?').bind(token).run();
  await env.DB.prepare(`UPDATE users SET invited_until=(SELECT expires_at FROM user_tokens WHERE token=? AND used_at IS NULL)
    WHERE id=?`).bind(token, user.id).run();
  return sent
    ? { sent: true }
    : { sent: false, error: 'Resend could not deliver the invitation email.' };
}

async function inviteUser(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  const user = await findUser(env, 'id', id);
  if (!user) return json({ error: 'User not found.' }, 404);

  if (user.role === 'superadmin' && actors.get(request)?.role !== 'superadmin') throw new HttpError(403, 'Superadmin required.');
  if (user.password_hash || user.status === 'suspended') throw new HttpError(409, 'Account is not awaiting activation.');
  const result = await sendInvite(env, user);
  if (!result.sent) {
    return json({ error: result.error ?? 'Could not send the invitation.' }, 502);
  }

  if (user.status === 'pending') {
    // Keep pending until the invitee sets a password.
  } else if (!user.password_hash) {
    await env.DB.prepare(
      `UPDATE users SET status = 'pending', updated_at = ? WHERE id = ?`,
    )
      .bind(new Date().toISOString(), id)
      .run();
  }

  return json({ sent: true });
}

async function forgotPassword(request: Request, env: Env): Promise<Response> {
  if (!env.RESEND_API_KEY) {
    return json(
      {
        error:
          'Password email is not configured. Add the RESEND_API_KEY secret to the Worker.',
      },
      501,
    );
  }

  const body = await readJson<{ username?: unknown }>(request);
  const identifier = asString(body.username, 'username').trim();
  const user =
    (await findUser(env, 'username', identifier)) ??
    (await findUser(env, 'email', identifier));

  if (!user) {
    return json({ error: 'No account matches that username or email.' }, 404);
  }
  if (user.status === 'suspended') {
    return json({ error: 'This account is suspended. Contact the team.' }, 403);
  }
  if (!EMAIL_PATTERN.test(user.email)) {
    return json({ error: 'This account has no valid email address.' }, 400);
  }

  const token = await issueUserToken(env, user.id, 'reset', 60);
  const sent = await sendAccountEmail(env, user, 'reset', token);
  if (!sent) {
    return json({ error: 'The email provider rejected the message.' }, 502);
  }

  return json({ sent: true });
}

interface TokenRow {
  token: string;
  user_id: string;
  kind: string;
  expires_at: string;
  used_at: string | null;
}

async function consumeUserToken(
  env: Env,
  token: string,
  password: string,
): Promise<Response> {
  const row = await env.DB.prepare(
    'SELECT * FROM user_tokens WHERE token = ?',
  )
    .bind(token)
    .first<TokenRow>();

  if (!row || row.used_at) {
    return json({ error: 'This link is no longer valid. Request a new one.' }, 400);
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return json({ error: 'This link has expired. Request a new one.' }, 400);
  }
  if (password.length < 8) {
    return json({ error: 'Password must be at least 8 characters.' }, 400);
  }

  const user = await findUser(env, 'id', row.user_id);
  if (!user) {
    return json({ error: 'The account no longer exists.' }, 404);
  }

  const now = new Date().toISOString();
  const passwordHash = await hashPassword(password);
  await env.DB.prepare(
    `UPDATE users SET password_hash = ?, status = 'active', updated_at = ? WHERE id = ?`,
  )
    .bind(passwordHash, now, user.id)
    .run();
  await env.DB.prepare(
    'UPDATE user_tokens SET used_at = ? WHERE token = ?',
  )
    .bind(now, token)
    .run();

  return json({ ok: true, username: user.username });
}

async function resetPassword(request: Request, env: Env): Promise<Response> {
  const body = await readJson<JsonObject>(request);
  const token = asString(body.token, 'token');
  const password = asString(body.password, 'password');
  return consumeUserToken(env, token, password);
}

async function acceptInvite(request: Request, env: Env): Promise<Response> {
  const body = await readJson<JsonObject>(request);
  const token = asString(body.token, 'token');
  const password = asString(body.password, 'password');
  return consumeUserToken(env, token, password);
}

/** Public: tells the reset / invite pages whose link this is. */
async function describeUserToken(env: Env, token: string): Promise<Response> {
  const row = await env.DB.prepare(
    'SELECT * FROM user_tokens WHERE token = ?',
  )
    .bind(token)
    .first<TokenRow>();

  if (!row || row.used_at) {
    return json({ error: 'This link is no longer valid. Request a new one.' }, 400);
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return json({ error: 'This link has expired. Request a new one.' }, 400);
  }

  const user = await findUser(env, 'id', row.user_id);
  if (!user) {
    return json({ error: 'The account no longer exists.' }, 404);
  }

  return json({
    token: {
      kind: row.kind,
      username: user.username,
      email: user.email,
      organizationName: user.organization_name ?? undefined,
    },
  });
}

/* ------------------------------------------------------------------ *
 * Applicants
 * ------------------------------------------------------------------ */

async function listApplicants(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT * FROM applicants ORDER BY created_at DESC',
  ).all<ApplicantRow>();

  return json({ applicants: (results ?? []).map(rowToApplicant) });
}

/** Admin: list all organizations with editable fields. */
async function listOrganizationsAdmin(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT
       id, name, acronym, acronym_norm, legal_address, operational_address,
       website, country, entity_type, contact_name, contact_email, contact_phone,
       risk_score, risk_notes, admin_notes, ai_risk_summary, ai_risk_analyzed_at,
       accreditation_status, priority_level, created_at, updated_at
     FROM organizations
     ORDER BY created_at DESC`,
  ).all<OrganizationRow>();

  return json({ organizations: (results ?? []).map(rowToOrganization) });
}

async function getApplicant(env: Env, id: string): Promise<Response> {
  const row = await env.DB.prepare('SELECT * FROM applicants WHERE id = ?')
    .bind(id)
    .first<ApplicantRow>();

  return json({ applicant: row ? rowToApplicant(row) : null });
}

/**
 * Public endpoint used by the applicant portal to prefill the wizard.
 * Returns only the stage payload — never admin notes, status or review logs.
 */
async function latestSubmission(
  env: Env,
  stageParam: string | null,
): Promise<Response> {
  const column = stageParam === '2' ? 'stage2' : 'stage1';
  const row = await env.DB.prepare(
    `SELECT id, ${column} AS payload
       FROM applicants
      WHERE ${column} IS NOT NULL
      ORDER BY created_at DESC
      LIMIT 1`,
  ).first<{ id: string; payload: string | null }>();

  if (!row) {
    return json({ submission: null });
  }

  const stage = normalizeStage(parseJson<unknown>(row.payload, null));
  if (!stage) {
    return json({ submission: null });
  }

  return json({
    submission: { id: row.id, date: stage.submittedAt, data: stage.data },
  });
}

/** Notice built from the shared pre-screening / stage 2 fields. */
function applicantSubmissionNotice(
  form: SubmissionForm,
  data: JsonObject,
  submittedAt: string,
): SubmissionNotice {
  return {
    form,
    organizationName: readText(data, 'applicantName'),
    contactName: readText(data, 'primaryContactName'),
    contactEmail: readText(data, 'primaryContactEmail'),
    details: [
      { label: 'Organization', value: readText(data, 'applicantName') },
      { label: 'Acronym', value: readText(data, 'applicantAcronym') },
      { label: 'Country', value: readText(data, 'headquartersCountry') },
      { label: 'Submitted', value: submittedAt },
    ],
  };
}

async function createStage1(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ data?: unknown; id?: unknown }>(request);
  const data = asObject(body.data, 'data');
  const id = readEntityId(body.id);
  const now = new Date().toISOString();

  // The pre-screening answers create/refresh the organization profile.
  const organization = await saveOrganization(
    env,
    id,
    organizationFromStage1(data),
    await activityContext(env, request),
  );

  const existing = await env.DB.prepare('SELECT * FROM applicants WHERE id = ?')
    .bind(id)
    .first<ApplicantRow>();

  // Signed-in organizations resubmit on top of their existing record.
  if (existing) {
    const applicant = rowToApplicant(existing);
    applicant.updatedAt = now;
    applicant.stage1 = { submittedAt: now, data };

    await env.DB.prepare(
      `UPDATE applicants SET updated_at = ?, stage1 = ? WHERE id = ?`,
    )
      .bind(now, JSON.stringify(applicant.stage1), id)
      .run();

    await deleteDraftRow(env, 'stage1', id);

    const account = await ensureSubmissionUser(env, {
      email: readText(data, 'primaryContactEmail'),
      organizationName: readText(data, 'applicantName') || organization.name || id,
      organizationAcronym:
        readText(data, 'applicantAcronym') || organization.acronym,
      organizationId: id,
    });

    await notifySubmission(env, applicantSubmissionNotice('pre-screening', data, now));

    return json(
      {
        applicant,
        organization,
        userCreated: account.created,
        username: account.username || undefined,
      },
      200,
    );
  }

  const applicant: ApplicantRecord = {
    id,
    createdAt: now,
    updatedAt: now,
    stage1: { submittedAt: now, data },
    stage2: null,
    admin: { ...DEFAULT_ADMIN },
    extensions: {},
    archived: false,
  };

  await env.DB.prepare(
    `INSERT INTO applicants (id, created_at, updated_at, stage1, stage2, admin, extensions)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      applicant.id,
      applicant.createdAt,
      applicant.updatedAt,
      JSON.stringify(applicant.stage1),
      null,
      JSON.stringify(applicant.admin),
      JSON.stringify(applicant.extensions),
    )
    .run();

  await deleteDraftRow(env, 'stage1', id);

  const account = await ensureSubmissionUser(env, {
    email: readText(data, 'primaryContactEmail'),
    organizationName: readText(data, 'applicantName') || organization.name || id,
    organizationAcronym:
      readText(data, 'applicantAcronym') || organization.acronym,
    organizationId: id,
  });

  await notifySubmission(env, applicantSubmissionNotice('pre-screening', data, now));

  return json(
    {
      applicant,
      organization,
      userCreated: account.created,
      username: account.username || undefined,
    },
    201,
  );
}

/** Rows shown in the admin "Accreditation Subm." table. */
async function listAccreditationSubmissions(env: Env): Promise<Response> {
  const [submissionRows, applicantRows, orgRows] = await Promise.all([
    env.DB.prepare(
      `SELECT id, organization_id, submitted_at, data, created_at, archived, status
         FROM accreditation_submissions ORDER BY submitted_at DESC`,
    ).all<{
      id: string;
      organization_id: string;
      submitted_at: string;
      data: string;
      created_at: string;
      archived: number | null;
      status: string | null;
    }>(),
    env.DB.prepare(
      'SELECT id, stage1, stage2, admin, updated_at, archived FROM applicants',
    ).all<ApplicantRow>(),
    env.DB.prepare(
      `SELECT id, name, acronym, country, accreditation_status
         FROM organizations`,
    ).all<{
      id: string;
      name: string;
      acronym: string;
      country: string;
      accreditation_status: string;
    }>(),
  ]);

  const orgById = new Map((orgRows.results ?? []).map((row) => [row.id, row]));
  const applicantById = new Map(
    (applicantRows.results ?? []).map((row) => [row.id, row]),
  );
  const adminOf = (row: ApplicantRow | undefined) =>
    parseJson<Partial<ApplicantAdmin>>(row?.admin ?? '{}', {});

  const submissions: JsonObject[] = [];

  for (const row of submissionRows.results ?? []) {
    const data = parseJson<JsonObject>(row.data, {});
    const org = orgById.get(row.organization_id);
    const admin = adminOf(applicantById.get(row.organization_id));
    submissions.push({
      id: row.id,
      organizationId: row.organization_id,
      submittedAt: row.submitted_at,
      createdAt: row.created_at,
      type: 'accreditation',
      organizationName: readText(data, 'applicantName') || org?.name || row.organization_id,
      acronym: readText(data, 'applicantAcronym') || org?.acronym || '',
      country: readText(data, 'headquartersCountry') || org?.country || '',
      contactName: readText(data, 'primaryContactName'),
      contactEmail: readText(data, 'primaryContactEmail'),
      preScreeningStatus: admin.status ?? 'Pending',
      accreditationStatus: org?.accreditation_status ?? 'not_started',
      status: row.status ?? 'Pending',
      archived: row.archived === 1,
    });
  }

  // Approved pre-screenings belong to the accreditation journey too. They are
  // listed here so the admin can open the full form from one place.
  for (const row of applicantRows.results ?? []) {
    const admin = adminOf(row);
    if (admin.status !== 'Passed' || row.stage2) continue;
    const stage1 = normalizeStage(parseJson<unknown>(row.stage1, null));
    const data = stage1?.data ?? {};
    const org = orgById.get(row.id);
    submissions.push({
      id: `prescreening:${row.id}`,
      organizationId: row.id,
      submittedAt: stage1?.submittedAt ?? row.updated_at,
      createdAt: row.updated_at,
      type: 'prescreening',
      organizationName: readText(data, 'applicantName') || org?.name || row.id,
      acronym: readText(data, 'applicantAcronym') || org?.acronym || '',
      country: readText(data, 'headquartersCountry') || org?.country || '',
      contactName: readText(data, 'primaryContactName'),
      contactEmail: readText(data, 'primaryContactEmail'),
      preScreeningStatus: 'Passed',
      accreditationStatus: org?.accreditation_status ?? 'not_started',
      status: admin.status ?? 'Pending',
      archived: row.archived === 1,
    });
  }

  submissions.sort(
    (a, b) =>
      dashboardText(b['submittedAt']).localeCompare(dashboardText(a['submittedAt'])),
  );
  return json({ submissions });
}

/** Full payload of one accreditation submission (or an approved pre-screening). */
async function getAccreditationSubmission(env: Env, id: string): Promise<Response> {
  if (id.startsWith('prescreening:')) {
    const orgId = id.slice('prescreening:'.length);
    assertEntityId(orgId);
    const row = await env.DB.prepare('SELECT * FROM applicants WHERE id = ?')
      .bind(orgId)
      .first<ApplicantRow>();
    const stage1 = row ? normalizeStage(parseJson<unknown>(row.stage1, null)) : null;
    if (!stage1) return json({ error: 'Accreditation submission not found.' }, 404);
    return json({
      submission: {
        id,
        organizationId: orgId,
        submittedAt: stage1.submittedAt,
        data: stage1.data,
        stage1Data: stage1.data,
      },
    });
  }

  const row = await env.DB.prepare(
    `SELECT id, organization_id, submitted_at, data, stage1_data
       FROM accreditation_submissions WHERE id = ?`,
  )
    .bind(id)
    .first<{
      id: string;
      organization_id: string;
      submitted_at: string;
      data: string;
      stage1_data: string | null;
    }>();
  if (!row) return json({ error: 'Accreditation submission not found.' }, 404);
  return json({
    submission: {
      id: row.id,
      organizationId: row.organization_id,
      submittedAt: row.submitted_at,
      data: parseJson<JsonObject>(row.data, {}),
      stage1Data: row.stage1_data
        ? parseJson<JsonObject>(row.stage1_data, {})
        : {},
    },
  });
}

/** Update the accreditation status of one submission (Pending/Passed/Failed). */
async function updateAccreditationSubmissionStatus(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  // Clone before reading the body: the pre-screening branch delegates to
  // updateApplicantStatus, which reads the JSON body itself.
  const applicantRequest = request.clone();
  const body = await readJson<{ status?: unknown }>(request);
  const status = asString(body.status, 'status') as SubmissionStatus;
  if (!SUBMISSION_STATUSES.includes(status)) {
    throw new HttpError(400, `"status" must be one of ${SUBMISSION_STATUSES.join(', ')}.`);
  }

  if (id.startsWith('prescreening:')) {
    const orgId = id.slice('prescreening:'.length);
    assertEntityId(orgId);
    return updateApplicantStatus(applicantRequest, env, orgId);
  }

  await env.DB.prepare(
    'UPDATE accreditation_submissions SET status = ? WHERE id = ?',
  )
    .bind(status, id)
    .run();
  return json({ status });
}

/** Keep every full accreditation application, not just the latest one. */
async function recordAccreditationSubmission(
  env: Env,
  organizationId: string,
  submittedAt: string,
  data: JsonObject,
  stage1Data: JsonObject,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO accreditation_submissions
       (id, organization_id, submitted_at, data, stage1_data, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      `sub-${organizationId}-${crypto.randomUUID()}`,
      organizationId,
      submittedAt,
      JSON.stringify(data),
      Object.keys(stage1Data).length ? JSON.stringify(stage1Data) : null,
      submittedAt,
    )
    .run();
}

async function createStage2(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ data?: unknown; stage1Data?: unknown; id?: unknown }>(
    request,
  );
  const data = asObject(body.data, 'data');
  const stage1Data = body.stage1Data ? asObject(body.stage1Data, 'stage1Data') : {};
  const id = readEntityId(body.id);
  const now = new Date().toISOString();

  const existing = await env.DB.prepare('SELECT * FROM applicants WHERE id = ?')
    .bind(id)
    .first<ApplicantRow>();

  // A signed-in organization submits stage 2 on top of its existing record.
  if (existing) {
    const applicant = rowToApplicant(existing);
    applicant.updatedAt = now;
    applicant.stage2 = { submittedAt: now, data };
    if (!applicant.stage1 && Object.keys(stage1Data).length) {
      applicant.stage1 = { submittedAt: now, data: stage1Data };
    }

    await env.DB.prepare(
      `UPDATE applicants
          SET updated_at = ?, stage1 = ?, stage2 = ?
        WHERE id = ?`,
    )
      .bind(
        now,
        applicant.stage1 ? JSON.stringify(applicant.stage1) : null,
        JSON.stringify(applicant.stage2),
        id,
      )
      .run();

    await recordAccreditationSubmission(
      env,
      id,
      now,
      data,
      Object.keys(stage1Data).length
        ? stage1Data
        : (applicant.stage1?.data ?? {}),
    );

    await notifySubmission(env, applicantSubmissionNotice('stage 2', data, now));
    await notifyStage2UnderReview(env, id, data);

    const account = await ensureSubmissionUser(env, {
      email: readText(data, 'primaryContactEmail'),
      organizationName:
        readText(data, 'applicantName') ||
        readText(stage1Data, 'applicantName') ||
        id,
      organizationAcronym:
        readText(data, 'applicantAcronym') ||
        readText(stage1Data, 'applicantAcronym'),
      organizationId: id,
    });

    return json(
      {
        applicant,
        userCreated: account.created,
        username: account.username || undefined,
      },
      200,
    );
  }

  let organization: OrganizationRecord | null = null;
  if (Object.keys(stage1Data).length) {
    organization = await saveOrganization(
      env,
      id,
      organizationFromStage1(stage1Data),
      await activityContext(env, request),
    );
  }

  const applicant: ApplicantRecord = {
    id,
    createdAt: now,
    updatedAt: now,
    stage1: { submittedAt: now, data: stage1Data },
    stage2: { submittedAt: now, data },
    admin: { ...DEFAULT_ADMIN },
    extensions: {},
    archived: false,
  };

  await env.DB.prepare(
    `INSERT INTO applicants (id, created_at, updated_at, stage1, stage2, admin, extensions)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      applicant.id,
      applicant.createdAt,
      applicant.updatedAt,
      JSON.stringify(applicant.stage1),
      JSON.stringify(applicant.stage2),
      JSON.stringify(applicant.admin),
      JSON.stringify(applicant.extensions),
    )
    .run();

  await recordAccreditationSubmission(env, id, now, data, stage1Data);

  await notifySubmission(env, applicantSubmissionNotice('stage 2', data, now));
  await notifyStage2UnderReview(env, id, data);

  const account = await ensureSubmissionUser(env, {
    email: readText(data, 'primaryContactEmail'),
    organizationName:
      organization?.name || readText(data, 'applicantName') || id,
    organizationAcronym:
      organization?.acronym || readText(data, 'applicantAcronym'),
    organizationId: id,
  });

  return json(
    {
      applicant,
      userCreated: account.created,
      username: account.username || undefined,
    },
    201,
  );
}

async function deleteApplicants(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ ids?: unknown }>(request);
  const ids = readIdList(body.ids);

  const actor = actors.get(request);
  const ip = clientIp(request);
  let names = new Map<string, string>();
  if (actor && ids.length) {
    try {
      const rows = await env.DB.prepare(
        `SELECT id, name FROM organizations WHERE id IN (${ids.map(() => '?').join(',')})`,
      )
        .bind(...ids)
        .all<{ id: string; name: string | null }>();
      names = new Map((rows.results ?? []).map((row) => [row.id, row.name ?? '']));
    } catch {
      // Audit details are best-effort; the deletion must still happen.
    }
  }

  const statements = ids.map((id) =>
    env.DB.prepare('DELETE FROM applicants WHERE id = ?').bind(id),
  );
  if (actor) {
    for (const id of ids) {
      statements.push(
        activityStatement(env, actor, 'org_delete', {
          entity: id,
          detail: names.get(id) || null,
          ip,
        }),
      );
    }
  }

  await env.DB.batch(statements);
  return empty();
}

/** Soft-delete action shared by the four admin tables with an archive view. */
async function setArchived(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{
    kind?: string;
    ids?: unknown;
    archived?: unknown;
  }>(request);
  const kind = body.kind ?? '';
  const ids = Array.isArray(body.ids)
    ? body.ids.filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      )
    : [];
  const archived = body.archived === true ? 1 : 0;

  const tables: Record<string, { table: string; column: string }> = {
    lead: { table: 'leads', column: 'id' },
    applicant: { table: 'applicants', column: 'id' },
    readiness: { table: 'readiness_applications', column: 'organization_id' },
  };

  let statements;
  if (kind === 'accreditation') {
    const submissionIds = ids.filter((id) => !id.startsWith('prescreening:'));
    const organizationIds = ids
      .filter((id) => id.startsWith('prescreening:'))
      .map((id) => id.slice('prescreening:'.length));
    statements = [
      ...submissionIds.map((id) =>
        env.DB.prepare(
          'UPDATE accreditation_submissions SET archived = ? WHERE id = ?',
        ).bind(archived, id),
      ),
      ...organizationIds.map((id) =>
        env.DB.prepare('UPDATE applicants SET archived = ? WHERE id = ?').bind(
          archived,
          id,
        ),
      ),
    ];
  } else {
    const target = tables[kind];
    if (!target) throw new HttpError(400, 'Unknown archive kind.');
    statements = ids.map((id) =>
      env.DB.prepare(
        `UPDATE ${target.table} SET archived = ? WHERE ${target.column} = ?`,
      ).bind(archived, id),
    );
  }

  if (statements.length) await env.DB.batch(statements);
  return json({ updated: statements.length });
}

/** Hard delete for rows in the admin Accreditation Submissions table. */
async function deleteAccreditationSubmissions(
  request: Request,
  env: Env,
): Promise<Response> {
  const body = await readJson<{ ids?: unknown }>(request);
  const ids = Array.isArray(body.ids)
    ? body.ids.filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      )
    : [];
  const submissionIds = ids.filter((id) => !id.startsWith('prescreening:'));
  const organizationIds = ids
    .filter((id) => id.startsWith('prescreening:'))
    .map((id) => id.slice('prescreening:'.length));
  const statements = [
    ...submissionIds.map((id) =>
      env.DB.prepare('DELETE FROM accreditation_submissions WHERE id = ?').bind(
        id,
      ),
    ),
    ...organizationIds.map((id) =>
      env.DB.prepare('DELETE FROM applicants WHERE id = ?').bind(id),
    ),
  ];
  if (statements.length) await env.DB.batch(statements);
  return empty();
}

/** Best-effort contact details for the organization behind an applicant. */
async function applicantContact(
  env: Env,
  applicant: ApplicantRecord,
): Promise<{ email: string; name: string }> {
  const data = (applicant.stage1?.data ?? {}) as Record<string, unknown>;
  const pick = (...keys: string[]): string => {
    for (const key of keys) {
      const value = data[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return '';
  };

  let email = pick('primaryContactEmail', 'contactEmail', 'email');
  let name = pick('primaryContactName', 'contactName', 'applicantName');

  try {
    const org = await env.DB.prepare(
      'SELECT name, contact_name, contact_email FROM organizations WHERE id = ? LIMIT 1',
    )
      .bind(applicant.id)
      .first<{ name: string | null; contact_name: string | null; contact_email: string | null }>();
    if (org) {
      email = email || org.contact_email || '';
      name = name || org.contact_name || org.name || '';
    }
  } catch {
    // Older databases may not have the organizations table yet.
  }

  if (!email) {
    try {
      const user = await env.DB.prepare(
        'SELECT email, username FROM users WHERE organization_id = ? LIMIT 1',
      )
        .bind(applicant.id)
        .first<{ email: string | null; username: string }>();
      email = user?.email ?? '';
      name = name || user?.username || '';
    } catch {
      // The users table is optional too.
    }
  }

  return { email, name };
}

/** Automatic status notice to the organization. Never fails the PATCH. */
async function notifyPreScreeningStatus(
  env: Env,
  applicant: ApplicantRecord,
  status: SubmissionStatus,
): Promise<void> {
  if (!env.RESEND_API_KEY) return;

  const { email, name } = await applicantContact(env, applicant);
  if (!EMAIL_PATTERN.test(email)) return;

  const data = (applicant.stage1?.data ?? {}) as Record<string, unknown>;
  const organization =
    typeof data.applicantName === 'string' && data.applicantName.trim()
      ? data.applicantName.trim()
      : name || 'your organization';

  const intro =
    status === 'Passed'
      ? `Good news — the pre-screening for ${organization} has been approved.`
      : status === 'Failed'
        ? `The pre-screening for ${organization} was not approved at this time.`
        : `The pre-screening for ${organization} is back under review.`;

  const paragraphs =
    status === 'Passed'
      ? [
          'You can now open Accreditation from the portal sidebar and continue with the full application.',
          'If anything looks out of date, reply to this email and our advisory team will help you update it.',
        ]
      : status === 'Failed'
        ? [
            'Reply to this email and an Avera adviser will explain the outcome and the options available to you.',
            'You can keep working on your responses at any time — drafts are saved in the portal.',
          ]
        : [
            'Our team will review the latest information and get back to you if anything else is needed.',
          ];

  const content: EmailContent = {
    kicker: 'Pre-screening update',
    title: `Your pre-screening status: ${status}`,
    intro,
    paragraphs,
    rows: [
      { label: 'Organization', value: organization },
      { label: 'Status', value: status },
      { label: 'Reference', value: applicant.id },
    ],
    cta: {
      label: status === 'Passed' ? 'Continue to Accreditation' : 'View your forms',
      href: `${siteUrl(env)}${status === 'Passed' ? '/stage2' : '/my-forms'}`,
    },
    footnote: 'Replies go directly to the Avera advisory team.',
    audience: 'applicant',
  };

  await sendEmail(env, {
    to: email,
    subject: `Pre-screening status for ${organization}: ${status}`,
    html: renderEmailHtml(content, { site: siteUrl(env), inbox: contactEmail(env) }),
    text: renderEmailText(content, { site: siteUrl(env), inbox: contactEmail(env) }),
  });
}

/** "Under review" notice after an accreditation application. Never fails the POST. */
async function notifyStage2UnderReview(
  env: Env,
  id: string,
  data: JsonObject,
): Promise<void> {
  if (!env.RESEND_API_KEY) return;

  const email = readText(data, 'primaryContactEmail');
  const name = readText(data, 'primaryContactName');
  if (!EMAIL_PATTERN.test(email)) return;

  const organization = readText(data, 'applicantName') || 'your organization';
  const brand = { site: siteUrl(env), inbox: contactEmail(env) };
  const content: EmailContent = {
    kicker: 'Application under review',
    title: `Thank you, ${name || 'there'} — your application is under review`,
    intro: `We received the accreditation application for ${organization}. It is now under review by our advisory team.`,
    paragraphs: [
      'We will contact you shortly if we need any additional information or to discuss the next steps.',
      'You can follow the progress of your submission in the portal at any time.',
    ],
    rows: [
      { label: 'Organization', value: readText(data, 'applicantName') },
      { label: 'Acronym', value: readText(data, 'applicantAcronym') },
      { label: 'Reference', value: id },
    ],
    cta: { label: 'View your forms', href: `${siteUrl(env)}/my-forms` },
    footnote: 'Replies go directly to the Avera advisory team.',
    audience: 'applicant',
  };

  try {
    await sendEmail(env, {
      to: email,
      subject: `Your accreditation application for ${organization} is under review`,
      html: renderEmailHtml(content, brand),
      text: renderEmailText(content, brand),
    });
  } catch (error) {
    console.error('Could not send the stage 2 under-review email', error);
  }
}

async function updateApplicantStatus(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  const body = await readJson<{ status?: unknown }>(request);
  const status = asString(body.status, 'status') as SubmissionStatus;

  if (!SUBMISSION_STATUSES.includes(status)) {
    throw new HttpError(400, `"status" must be one of ${SUBMISSION_STATUSES.join(', ')}.`);
  }

  const change: { previous?: SubmissionStatus; applicant?: ApplicantRecord } = {};
  const response = await patchApplicant(env, id, (applicant, now) => {
    change.previous = applicant.admin.status;
    change.applicant = {
      ...applicant,
      updatedAt: now,
      admin: { ...applicant.admin, status },
    };
    return change.applicant;
  });

  if (
    response.status < 400 &&
    change.applicant &&
    change.previous &&
    change.previous !== status
  ) {
    try {
      await notifyPreScreeningStatus(env, change.applicant, status);
    } catch (error) {
      console.error('Could not send the pre-screening status email', error);
    }
  }

  return response;
}

async function updateApplicantStage1(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  const body = await readJson<{ data?: unknown; updatedAt?: unknown }>(request);
  const data = asObject(body.data, 'data');
  const requestedUpdatedAt =
    typeof body.updatedAt === 'string' ? body.updatedAt : null;

  return patchApplicant(env, id, (applicant, now) => ({
    ...applicant,
    updatedAt: requestedUpdatedAt ?? now,
    stage1: applicant.stage1
      ? { ...applicant.stage1, data }
      : { submittedAt: now, data },
  }));
}

async function updateApplicantReviewNote(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  const body = await readJson<{ sectionId?: unknown; note?: unknown }>(request);
  const sectionId = asString(body.sectionId, 'sectionId');
  const note = asString(body.note, 'note');

  return patchApplicant(env, id, (applicant, now) => ({
    ...applicant,
    updatedAt: now,
    admin: {
      ...applicant.admin,
      reviewNotes: { ...applicant.admin.reviewNotes, [sectionId]: note },
    },
  }));
}

async function markApplicantReviewSent(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  const body = await readJson<{ recipient?: unknown; notes?: unknown }>(request);
  const recipient = asString(body.recipient, 'recipient');
  const notes = readNoteMap(body.notes);
  const now = new Date().toISOString();

  return patchApplicant(env, id, (applicant) => ({
    ...applicant,
    updatedAt: now,
    admin: {
      ...applicant.admin,
      lastReviewSent: { sentAt: now, recipient, notes },
    },
  }));
}

/** Keeps only non-empty string notes; anything else is ignored. */
function readNoteMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const notes: Record<string, string> = {};
  for (const [sectionId, note] of Object.entries(value as Record<string, unknown>)) {
    if (typeof note === 'string' && note.trim()) {
      notes[sectionId] = note.trim();
    }
  }
  return notes;
}

/**
 * Read-modify-write helper for the JSON columns. Admin traffic is low
 * volume, so a race here is not a practical concern.
 */
async function patchApplicant(
  env: Env,
  id: string,
  mutate: (applicant: ApplicantRecord, now: string) => ApplicantRecord,
): Promise<Response> {
  const row = await env.DB.prepare('SELECT * FROM applicants WHERE id = ?')
    .bind(id)
    .first<ApplicantRow>();

  if (!row) {
    return json({ error: 'Applicant not found.' }, 404);
  }

  const updated = mutate(rowToApplicant(row), new Date().toISOString());

  await env.DB.prepare(
    `UPDATE applicants
        SET updated_at = ?, stage1 = ?, stage2 = ?, admin = ?, extensions = ?
      WHERE id = ?`,
  )
    .bind(
      updated.updatedAt,
      updated.stage1 ? JSON.stringify(updated.stage1) : null,
      updated.stage2 ? JSON.stringify(updated.stage2) : null,
      JSON.stringify(updated.admin),
      JSON.stringify(updated.extensions),
      id,
    )
    .run();

  return json({ applicant: updated });
}

/* ------------------------------------------------------------------ *
 * Leads
 * ------------------------------------------------------------------ */

function legacyContacts(addresses: string, role: string): LeadRecord['contacts'] {
  return addresses.split(';').map(email => email.trim()).filter(Boolean)
    .map((email, index) => ({ email, role: index === 0 ? role : '' }));
}

function normalizeLeadInput(raw: unknown): Omit<LeadRecord, 'id' | 'createdAt' | 'updatedAt'> {
  const lead = asObject(raw, 'lead');
  const read = (key: string): string =>
    typeof lead[key] === 'string' ? (lead[key] as string) : '';

  const status = read('status');
  const priority = read('priority');
  const contacts = Array.isArray(lead.contacts)
    ? lead.contacts.map(item => {
        const contact = asObject(item, 'contact');
        const email = asString(contact.email, 'email').trim();
        if (!email || email.includes(';')) throw new HttpError(400, 'Enter one email per contact.');
        return { email, role: optionalString(contact.role) ?? '' };
      })
    : legacyContacts(read('contactEmail'), read('contactRole'));
  const selected = contacts.find(c => c.email === read('contactEmail')) ?? contacts[0];
  const documents = Array.isArray(lead.availableDocuments)
    ? lead.availableDocuments.filter((item): item is string => typeof item === 'string')
    : typeof lead.availableDocuments === 'string'
      ? parseJson<string[]>(lead.availableDocuments, [])
      : [];

  return {
    region: read('region'),
    country: read('country'),
    organization: read('organization'),
    acronym: read('acronym'),
    entityType: read('entityType'),
    website: read('website'),
    contacts,
    contactEmail: selected?.email ?? '',
    climateSpecialty: read('climateSpecialty'),
    comments: read('comments'),
    status: LEAD_STATUSES.includes(status) ? status : 'New',
    contactName: read('contactName'),
    contactRole: selected?.role ?? '',
    objective: read('objective'),
    financing: read('financing'),
    timeline: read('timeline'),
    operatingHistory: read('operatingHistory'),
    availableDocuments: documents,
    projectStage: read('projectStage'),
    projectCountry: read('projectCountry'),
    projectSector: read('projectSector'),
    accessType: read('accessType'),
    complianceIssues: read('complianceIssues'),
    challenge: read('challenge'),
    engagement: read('engagement'),
    consent: lead.consent === true,
    readinessScore: readInt(lead.readinessScore, 0, 100),
    suggestedRoute: read('suggestedRoute'),
    source: ['manual', 'import', 'profile'].includes(read('source'))
      ? read('source')
      : 'manual',
    priority: LEAD_PRIORITIES.includes(priority) ? priority : 'low',
    archived: false,
  };
}

function readInt(raw: unknown, min: number, max: number): number {
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

async function listLeads(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT * FROM leads
      ORDER BY CASE WHEN status = 'New' THEN 0 ELSE 1 END,
        CASE priority
        WHEN 'very high' THEN 0 WHEN 'high' THEN 1
        WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END,
        created_at DESC`,
  ).all<LeadRow>();

  return json({ leads: (results ?? []).map(rowToLead) });
}

/** Lead fields used to register the organization once a lead is qualified. */
type LeadOrganizationSource = Pick<
  LeadRecord,
  | 'organization'
  | 'acronym'
  | 'country'
  | 'entityType'
  | 'website'
  | 'contactName'
  | 'contactEmail'
>;

function acronymFromName(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const initials = words.map((word) => word[0]).join('').toUpperCase();
  return (initials || 'ORG').slice(0, 8);
}

async function uniqueAcronym(env: Env, name: string): Promise<string> {
  const base = acronymFromName(name);
  let candidate = base;
  let suffix = 1;
  while (await findAcronymOwner(env, candidate, '')) {
    suffix += 1;
    candidate = `${base.slice(0, 6)}${suffix}`;
  }
  return candidate;
}

/** Organization already registered with the lead's acronym or legal name. */
async function findOrganizationForLead(
  env: Env,
  lead: LeadOrganizationSource,
): Promise<string | null> {
  const acronym = lead.acronym.trim();
  if (acronym) {
    const row = await env.DB.prepare(
      'SELECT id FROM organizations WHERE acronym_norm = ?',
    )
      .bind(normalizeAcronym(acronym))
      .first<{ id: string }>();
    if (row) return row.id;
  }
  const name = lead.organization.trim();
  if (name) {
    const row = await env.DB.prepare(
      'SELECT id FROM organizations WHERE lower(trim(name)) = lower(?)',
    )
      .bind(name)
      .first<{ id: string }>();
    if (row) return row.id;
  }
  return null;
}

/**
 * A qualified lead must exist as an organization so the applicant can go on
 * with pre-screening. Reuses a matching organization (by acronym or name) to
 * avoid duplicates; otherwise registers one and links it to the lead.
 */
async function ensureOrganizationForLead(
  env: Env,
  request: Request,
  leadId: string,
  linkedId: string | null,
  lead: LeadOrganizationSource,
): Promise<string | null> {
  const link = async (id: string): Promise<string> => {
    if (leadId) {
      await env.DB.prepare('UPDATE leads SET organization_id = ? WHERE id = ?')
        .bind(id, leadId)
        .run();
    }
    return id;
  };

  if (linkedId) {
    const linked = await env.DB.prepare(
      'SELECT id FROM organizations WHERE id = ?',
    )
      .bind(linkedId)
      .first<{ id: string }>();
    if (linked) return link(linked.id);
  }

  const existing = await findOrganizationForLead(env, lead);
  if (existing) return link(existing);

  const name = lead.organization.trim();
  if (!name) return null;
  const acronym = lead.acronym.trim() || (await uniqueAcronym(env, name));

  const organization: OrganizationRecord = {
    id: '',
    name,
    acronym,
    legalAddress: '',
    operationalAddress: '',
    website: lead.website,
    country: lead.country,
    entityType: lead.entityType,
    contactName: lead.contactName,
    contactEmail: lead.contactEmail,
    contactPhone: '',
    riskScore: null,
    riskNotes: '',
    adminNotes: '',
    aiRiskSummary: null,
    aiRiskAnalyzedAt: null,
    accreditationStatus: 'not_started',
    priorityLevel: 'normal',
    ...emptyAuditFields(),
    createdAt: '',
    updatedAt: '',
  };

  try {
    const saved = await saveOrganization(
      env,
      leadId,
      organization,
      await activityContext(env, request),
    );
    return link(saved.id);
  } catch (error) {
    // Two requests may qualify the same lead at once: reuse the winner.
    if (error instanceof HttpError && error.status === 409) {
      const winner = await findOrganizationForLead(env, lead);
      return winner ? link(winner) : null;
    }
    throw error;
  }
}

async function createLeads(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ leads?: unknown }>(request);
  if (!Array.isArray(body.leads)) {
    throw new HttpError(400, '"leads" must be an array.');
  }
  if (body.leads.length === 0) {
    return json({ leads: [] }, 201);
  }
  if (body.leads.length > MAX_BATCH_IDS) {
    throw new HttpError(413, `A maximum of ${MAX_BATCH_IDS} leads can be imported at once.`);
  }

  const now = new Date().toISOString();
  const created: LeadRecord[] = body.leads.map((raw) => {
    const lead = normalizeLeadInput(raw);
    if (lead.status === 'Contacted' && !actors.has(request)) throw new HttpError(401, 'Sign in again to record who contacted this lead.');
    return { ...lead, contactedBy: lead.status === 'Contacted' ? actors.get(request)?.username : undefined,
      id: generateId(), createdAt: now, updatedAt: now };
  });

  const actor = actors.get(request);
  const ip = clientIp(request);
  const statements: D1StatementLike[] = created.map((lead) =>
      env.DB.prepare(
        `INSERT INTO leads
           (id, region, country, organization, acronym, entity_type, website,
            contact_email, climate_specialty, comments, status,
            contact_name, contact_role, objective, financing, timeline,
            operating_history, available_documents, project_stage, project_country,
            project_sector, access_type, compliance_issues, challenge, engagement,
            consent, readiness_score, suggested_route, source, priority,
            created_at, updated_at, contacts, contacted_by, contacted_by_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        lead.id,
        lead.region,
        lead.country,
        lead.organization,
        lead.acronym,
        lead.entityType,
        lead.website,
        lead.contactEmail,
        lead.climateSpecialty,
        lead.comments,
        lead.status,
        lead.contactName,
        lead.contactRole,
        lead.objective,
        lead.financing,
        lead.timeline,
        lead.operatingHistory,
        JSON.stringify(lead.availableDocuments),
        lead.projectStage,
        lead.projectCountry,
        lead.projectSector,
        lead.accessType,
        lead.complianceIssues,
        lead.challenge,
        lead.engagement,
        lead.consent ? 1 : 0,
        lead.readinessScore,
        lead.suggestedRoute,
        lead.source,
        lead.priority,
        lead.createdAt,
        lead.updatedAt,
        JSON.stringify(lead.contacts),
        lead.contactedBy ?? null,
        lead.contactedBy ? actors.get(request)!.id : null,
      ),
  );

  if (actor) {
    for (const lead of created) {
      statements.push(
        activityStatement(env, actor, 'lead_create', {
          entity: lead.id,
          detail: lead.organization,
          ip,
        }),
      );
      if (lead.status === 'Contacted') {
        statements.push(
          activityStatement(env, actor, 'contact', {
            leadId: lead.id,
            entity: lead.id,
            detail: lead.organization,
            ip,
          }),
        );
      }
    }
  }

  await env.DB.batch(statements);

  // Imported leads can already be qualified; make sure they have an account.
  for (const lead of created) {
    if (lead.status !== 'Qualified') continue;
    const linkedId = await ensureOrganizationForLead(env, request, lead.id!, null, lead);
    if (linkedId) lead.organizationId = linkedId;
  }

  return json({ leads: created }, 201);
}

async function updateLead(
  request: Request,
  env: Env,
  id: string,
): Promise<Response> {
  const body = await readJson<{ lead?: unknown; expectedUpdatedAt?: string }>(request);
  const current = await env.DB.prepare('SELECT * FROM leads WHERE id=?').bind(id).first<LeadRow>();
  if (!current) throw new HttpError(404, 'Lead not found.');
  const input = asObject(body.lead, 'lead');
  // Older clients send a single email even for unrelated edits.
  if (!Array.isArray(input.contacts) && current.contacts) {
    const saved = rowToLead(current);
    input.contacts = input.contactEmail === saved.contactEmail ? saved.contacts : [
      ...legacyContacts(optionalString(input.contactEmail) ?? '', optionalString(input.contactRole) ?? ''),
      ...saved.contacts.filter(c => c.email !== saved.contactEmail && c.email !== input.contactEmail),
    ];
  }
  const lead = normalizeLeadInput(input);
  const now = new Date().toISOString();
  const actor = actors.get(request);
  if (!actor && lead.status === 'Contacted' && current.status !== lead.status) throw new HttpError(401, 'Sign in again to record who contacted this lead.');
  const saved = await env.DB.prepare(
    `UPDATE leads
        SET region = ?, country = ?, organization = ?, acronym = ?, entity_type = ?,
            website = ?, contact_email = ?, climate_specialty = ?, comments = ?,
            status = ?, contact_name = ?, contact_role = ?, objective = ?,
            financing = ?, timeline = ?, operating_history = ?,
            available_documents = ?, project_stage = ?, project_country = ?,
            project_sector = ?, access_type = ?, compliance_issues = ?,
            challenge = ?, engagement = ?, consent = ?, readiness_score = ?,
            suggested_route = ?, source = ?, priority = ?, updated_at = ?, contacts = ?,
            contacted_by = CASE WHEN status IS NOT 'Contacted' AND ?='Contacted' THEN ? ELSE contacted_by END,
            contacted_by_id = CASE WHEN status IS NOT 'Contacted' AND ?='Contacted' THEN ? ELSE contacted_by_id END
      WHERE id = ? AND updated_at = ? RETURNING *`,
  )
    .bind(
      lead.region,
      lead.country,
      lead.organization,
      lead.acronym,
      lead.entityType,
      lead.website,
      lead.contactEmail,
      lead.climateSpecialty,
      lead.comments,
      lead.status,
      lead.contactName,
      lead.contactRole,
      lead.objective,
      lead.financing,
      lead.timeline,
      lead.operatingHistory,
      JSON.stringify(lead.availableDocuments),
      lead.projectStage,
      lead.projectCountry,
      lead.projectSector,
      lead.accessType,
      lead.complianceIssues,
      lead.challenge,
      lead.engagement,
      lead.consent ? 1 : 0,
      lead.readinessScore,
      lead.suggestedRoute,
      lead.source,
      lead.priority,
      now,
      JSON.stringify(lead.contacts),
      lead.status, actor?.username ?? null,
      lead.status, actor?.id ?? null,
      id,
      body.expectedUpdatedAt ?? current.updated_at,
    )
    .first<LeadRow>();
  if (saved && actor && current.status !== 'Contacted' && saved.status === 'Contacted') {
    await activityStatement(env, actor, 'contact', {
      leadId: saved.id,
      entity: saved.id,
      detail: saved.organization || current.organization,
      ip: clientIp(request),
    }).run();
  }
  if (!saved) {
    return json({ error: 'This lead has changed. Reload before saving.' }, 409);
  }

  // Qualifying a lead opens a portal account for the organization.
  let linkedId = saved.organization_id ?? null;
  if (saved.status === 'Qualified') {
    // Auto-archive qualified leads so they don't clutter the main leads table
    const archiveResult = await env.DB.prepare(
      'UPDATE leads SET archived = 1 WHERE id = ?'
    ).bind(saved.id).run();
    linkedId = await ensureOrganizationForLead(
      env,
      request,
      saved.id,
      linkedId,
      rowToLead(saved),
    );
  }
  const updatedLead = rowToLead(saved);
  return json({
    lead: linkedId
      ? { ...updatedLead, organizationId: linkedId }
      : updatedLead,
  });
}

/* ------------------------------------------------------------------ *
 * Profile assessment (public enquiry form)
 * ------------------------------------------------------------------ */

/**
 * Documents / capabilities the public profile form can tick. The score
 * weighting mirrors the indicative screening used by the form itself.
 */
const PROFILE_DOCUMENT_WEIGHTS: Record<string, number> = {
  'Audited financial statements': 15,
  'Governance and internal control policies': 15,
  'Environmental and social risk management framework': 15,
  'Anti-money laundering / anti-corruption policies': 15,
  'Climate project or financing track record': 10,
};

const PROFILE_PROJECT_OBJECTIVES = [
  'Project financing / investment',
  'Project development / proposal support',
];

const PROFILE_ACCREDITATION_OBJECTIVE = 'GCF accreditation and institutional readiness';

function isProfileProject(lead: Omit<LeadRecord, 'id' | 'createdAt' | 'updatedAt'>): boolean {
  return PROFILE_PROJECT_OBJECTIVES.includes(lead.objective);
}

function isProfileAccreditation(
  lead: Omit<LeadRecord, 'id' | 'createdAt' | 'updatedAt'>,
): boolean {
  return lead.objective === PROFILE_ACCREDITATION_OBJECTIVE;
}

/** Indicative 0–100 readiness score, computed server-side. */
function computeProfileScore(
  lead: Omit<LeadRecord, 'id' | 'createdAt' | 'updatedAt'>,
): number {
  let score = 0;

  if (lead.operatingHistory === '3+ years') score += 20;
  else if (lead.operatingHistory === '1–2 years') score += 10;

  for (const document of lead.availableDocuments) {
    score += PROFILE_DOCUMENT_WEIGHTS[document] ?? 0;
  }

  if (isProfileProject(lead)) {
    if (lead.projectStage === 'Feasibility study available') score += 5;
    else if (
      lead.projectStage === 'Investment proposal prepared' ||
      lead.projectStage === 'Seeking financing / financial close'
    ) {
      score += 10;
    }
  } else if (isProfileAccreditation(lead)) {
    if (lead.accessType && lead.accessType !== 'Not yet determined') score += 10;
  } else {
    score += 10;
  }

  return Math.min(100, score);
}

/** Advisory pathway suggested from the enquiry answers. */
function suggestProfileRoute(
  lead: Omit<LeadRecord, 'id' | 'createdAt' | 'updatedAt'>,
): string {
  if (lead.complianceIssues !== 'No known material issues') {
    return 'Confidential compliance clarification';
  }
  if (isProfileAccreditation(lead)) {
    return 'Institutional Accreditation Readiness Diagnostic';
  }
  if (isProfileProject(lead)) {
    return 'Project Investment Readiness Review';
  }
  if (lead.objective === 'Institutional due diligence / risk intelligence') {
    return 'Institutional Integrity & Risk Intelligence Review';
  }
  if (lead.objective === 'Strategic partnerships / capital mobilisation') {
    return 'Capital Mobilisation & Partnership Strategy';
  }
  return 'Strategic Advisory Scoping';
}

/** Build a valid portal username from the contact email's local part. */
function profileUsername(email: string): string {
  const local = (email.split('@')[0] ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 30);
  return local.length >= 3 ? local : `user${local}`;
}

interface PortalAccountInput {
  email: string;
  organizationName: string;
  organizationAcronym?: string;
  organizationId?: string | null;
  status?: 'active' | 'pending';
}

/**
 * Ensure an email has a portal account. Unknown emails get an inactive
 * (pending, passwordless) applicant account for the admin to approve manually.
 * Profile assessment users receive an active status immediately.
 * Existing accounts are never modified — the email is only used to detect them.
 */
async function ensurePortalUser(
  env: Env,
  input: PortalAccountInput,
): Promise<{ username: string; created: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return { username: '', created: false };

  const existing = await findUser(env, 'email', email);
  if (existing) {
    return { username: existing.username, created: false };
  }

  const base = profileUsername(email);
  let username = base;
  for (let suffix = 2; (await findUser(env, 'username', username)) && suffix < 100; suffix += 1) {
    username = `${base}-${suffix}`.slice(0, 40);
  }

  let organizationId = input.organizationId ?? null;
  if (!organizationId && input.organizationAcronym?.trim()) {
    try {
      const organization = await env.DB.prepare(
        'SELECT id FROM organizations WHERE acronym_norm = ? LIMIT 1',
      )
        .bind(input.organizationAcronym.trim().toLowerCase())
        .first<{ id: string }>();
      organizationId = organization?.id ?? null;
    } catch {
      // An older database may not have the organizations table/column yet.
    }
  }

  const now = new Date().toISOString();
  const userStatus = input.status ?? 'pending';
  await env.DB.prepare(
    `INSERT INTO users (
       id, username, email, password_hash, role, status,
       organization_id, organization_name, organization_acronym,
       created_at, updated_at
     ) VALUES (?, ?, ?, NULL, 'applicant', ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      `usr-${crypto.randomUUID()}`,
      username,
      email,
      userStatus,
      organizationId,
      input.organizationName,
      input.organizationAcronym?.trim() || null,
      now,
      now,
    )
    .run();

  return { username, created: true };
}

/** Profile enquiries resolve the organization by acronym. */
async function ensureProfileUser(
  env: Env,
  lead: LeadRecord & { organizationId?: string | null },
): Promise<{ username: string; created: boolean }> {
  return ensurePortalUser(env, {
    email: lead.contactEmail,
    organizationName: lead.organization,
    organizationAcronym: lead.acronym,
    organizationId: lead.organizationId ?? null,
    status: 'active',
  });
}

/**
 * Accreditation (stage 1 / stage 2) submissions are also an access request:
 * unknown contact emails get an inactive (pending) applicant account, exactly
 * like readiness and profile assessment submissions. Provisioning must never
 * reject an otherwise valid submission.
 */
async function ensureSubmissionUser(
  env: Env,
  input: PortalAccountInput,
): Promise<{ username: string; created: boolean }> {
  try {
    return await ensurePortalUser(env, input);
  } catch (error) {
    console.error(
      'Could not provision a portal account for the accreditation submission',
      error,
    );
    return { username: '', created: false };
  }
}

/** Aggregated, read-only metrics for the admin system overview. */
async function adminStats(env: Env): Promise<Response> {
  const [orgResult, applicantResult, readinessResult, leadResult, userResult] =
    await Promise.all([
      env.DB.prepare(
        'SELECT id, name, country, entity_type, created_at FROM organizations',
      ).all<{
        id: string;
        name: string;
        country: string | null;
        entity_type: string | null;
        created_at: string;
      }>(),
      env.DB.prepare(
        'SELECT id, created_at, stage1, stage2, admin FROM applicants',
      ).all<ApplicantRow>(),
      env.DB.prepare(
        'SELECT organization_id, submitted_at, data FROM readiness_applications',
      ).all<{ organization_id: string; submitted_at: string; data: string }>(),
      env.DB.prepare(
        'SELECT id, country, status, source, readiness_score, created_at, organization FROM leads',
      ).all<{
        id: string;
        country: string | null;
        status: string;
        source: string | null;
        readiness_score: number | null;
        created_at: string;
        organization: string;
      }>(),
      env.DB.prepare('SELECT role, status, created_at FROM users').all<{
        role: string;
        status: string;
        created_at: string;
      }>(),
    ]);

  const orgs = orgResult.results ?? [];
  const applicants = applicantResult.results ?? [];
  const readiness = readinessResult.results ?? [];
  const leads = leadResult.results ?? [];
  const users = userResult.results ?? [];

  const increment = (target: Record<string, number>, key: string): void => {
    const value = key.trim() || 'Unspecified';
    target[value] = (target[value] ?? 0) + 1;
  };
  const number = (raw: unknown): number =>
    typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;

  // Countries are tracked per source so the map can show where each stream of
  // the pipeline is coming from, not just an undifferentiated total.
  const countryCounts: Record<string, number> = {};
  const countrySources: Record<
    string,
    { organizations: number; accreditation: number; readiness: number; leads: number }
  > = {};
  const entityCounts: Record<string, number> = {};
  const addCountry = (
    raw: string | null | undefined,
    source: 'organizations' | 'accreditation' | 'readiness' | 'leads',
  ): void => {
    const country = (raw ?? '').trim();
    if (!country) return;
    increment(countryCounts, country);
    const entry = (countrySources[country] ??= {
      organizations: 0,
      accreditation: 0,
      readiness: 0,
      leads: 0,
    });
    entry[source] += 1;
  };
  for (const org of orgs) {
    addCountry(org.country, 'organizations');
    increment(entityCounts, org.entity_type ?? '');
  }
  for (const applicant of applicants) {
    const stage = parseJson<{ data?: JsonObject }>(applicant.stage1, {});
    const data = stage.data ?? {};
    if (typeof data.headquartersCountry === 'string' && data.headquartersCountry) {
      addCountry(data.headquartersCountry, 'accreditation');
    }
    if (typeof data.typeOfEntity === 'string' && data.typeOfEntity) {
      // Only count types that are not already represented in the profile
      // table; organization profiles are the canonical source.
      if (!orgs.length) increment(entityCounts, data.typeOfEntity);
    }
  }
  for (const row of readiness) {
    const data = parseJson<{ metadata?: JsonObject }>(row.data, {});
    const country = data.metadata?.country;
    if (typeof country === 'string' && country) addCountry(country, 'readiness');
  }
  for (const lead of leads) {
    addCountry(lead.country, 'leads');
  }

  const statusCounts: Record<string, number> = {};
  let stage2Count = 0;
  for (const applicant of applicants) {
    const admin = parseJson<{ status?: string }>(applicant.admin, {});
    increment(statusCounts, admin.status ?? 'Pending');
    if (applicant.stage2) stage2Count += 1;
  }

  const leadStatusCounts: Record<string, number> = {};
  const leadSourceCounts: Record<string, number> = {};
  let scoreTotal = 0;
  let scoreCount = 0;
  for (const lead of leads) {
    increment(leadStatusCounts, lead.status);
    increment(leadSourceCounts, lead.source ?? 'manual');
    if ((lead.source ?? 'manual') === 'profile' && lead.readiness_score) {
      scoreTotal += lead.readiness_score;
      scoreCount += 1;
    }
  }

  const userCounts: Record<string, number> = {};
  const roleCounts: Record<string, number> = {};
  for (const user of users) {
    increment(userCounts, user.status);
    increment(roleCounts, user.role);
  }

  let fundingRequestedUSD = 0;
  let budgetPlannedUSD = 0;
  const budgetCategoryTotals: Record<string, number> = {};
  for (const row of readiness) {
    const data = parseJson<{ metadata?: JsonObject; budget?: JsonObject }>(
      row.data,
      {},
    );
    fundingRequestedUSD += number(data.metadata?.requestedAmountUSD);
    const lineItems = Array.isArray(data.budget?.lineItems)
      ? (data.budget?.lineItems as JsonObject[])
      : [];
    for (const item of lineItems) {
      const lineTotal = number(item.unitCostUSD) * number(item.quantity);
      budgetPlannedUSD += lineTotal;
      const category =
        typeof item.category === 'string' && item.category
          ? item.category
          : 'other';
      budgetCategoryTotals[category] =
        (budgetCategoryTotals[category] ?? 0) + lineTotal;
    }
  }

  const budgetCategoryLabels: Record<string, string> = {
    international_consultants: 'International consultants',
    national_consultants: 'National consultants',
    travel_per_diem: 'Travel & per diem',
    workshops_training: 'Workshops & training',
    equipment_software: 'Equipment & software',
    external_audit: 'External audit',
    project_management_costs: 'Project management',
    other: 'Other',
  };
  const budgetByCategory = Object.entries(budgetCategoryTotals)
    .map(([key, value]) => ({
      label: budgetCategoryLabels[key] ?? key,
      value: Math.round(value),
    }))
    .sort((a, b) => b.value - a.value);

  // Monthly activity for the last twelve calendar months, split by stream.
  const monthKeys: string[] = [];
  const now = new Date();
  for (let offset = 11; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    monthKeys.push(date.toISOString().slice(0, 7));
  }
  const monthlySeries = monthKeys.map((key) => ({
    key,
    label: new Date(`${key}-01T00:00:00Z`).toLocaleString('en-US', {
      month: 'short',
      timeZone: 'UTC',
    }),
    accreditation: 0,
    readiness: 0,
    leads: 0,
    organizations: 0,
    users: 0,
    total: 0,
  }));
  const bumpMonth = (
    date: string,
    field: 'accreditation' | 'readiness' | 'leads' | 'organizations' | 'users',
  ): void => {
    const index = typeof date === 'string' ? monthKeys.indexOf(date.slice(0, 7)) : -1;
    if (index < 0) return;
    monthlySeries[index][field] += 1;
    if (field === 'accreditation' || field === 'readiness' || field === 'leads') {
      monthlySeries[index].total += 1;
    }
  };
  for (const applicant of applicants) bumpMonth(applicant.created_at, 'accreditation');
  for (const row of readiness) bumpMonth(row.submitted_at, 'readiness');
  for (const lead of leads) bumpMonth(lead.created_at, 'leads');
  for (const org of orgs) bumpMonth(org.created_at, 'organizations');
  for (const user of users) bumpMonth(user.created_at, 'users');

  const monthly = monthlySeries.map((row) => ({
    label: row.label,
    value: row.total,
  }));

  const monthlyFunding = monthKeys.map(() => 0);
  for (const row of readiness) {
    const index = monthKeys.indexOf(row.submitted_at.slice(0, 7));
    if (index < 0) continue;
    const data = parseJson<{ metadata?: JsonObject }>(row.data, {});
    monthlyFunding[index] += number(data.metadata?.requestedAmountUSD);
  }
  const fundingByMonth = monthKeys.map((key, index) => ({
    label: monthlySeries[index].label,
    value: monthlyFunding[index],
  }));

  const recent: { id: string; label: string; sub: string; date: string; route: string }[] = [];
  for (const applicant of applicants) {
    if (!applicant.stage1) continue;
    const stage = parseJson<{ data?: JsonObject }>(applicant.stage1, {});
    const name = stage.data?.applicantName;
    recent.push({
      id: applicant.id,
      label: typeof name === 'string' && name ? name : 'Accreditation submission',
      sub: 'Pre-screening',
      date: applicant.created_at,
      route: '/dashboard/submission/' + encodeURIComponent(applicant.id),
    });
  }
  for (const row of readiness) {
    recent.push({
      id: row.organization_id,
      label: orgs.find((item) => item.id === row.organization_id)?.name ||
        row.organization_id,
      sub: 'Readiness submission',
      date: row.submitted_at,
      route: '/dashboard/readiness/' + encodeURIComponent(row.organization_id),
    });
  }
  for (const lead of leads) {
    recent.push({
      id: lead.id,
      label: lead.organization || 'Enquiry',
      sub: (lead.source ?? 'manual') === 'profile' ? 'Profile assessment' : 'Lead',
      date: lead.created_at,
      route: '/dashboard/leads',
    });
  }
  recent.sort((a, b) => b.date.localeCompare(a.date));

  const toRanked = (counts: Record<string, number>) =>
    Object.entries(counts)
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

  // Readiness-score distribution for profile assessments.
  const scoreBuckets = [
    { label: '0–19', min: 0, max: 19, value: 0 },
    { label: '20–39', min: 20, max: 39, value: 0 },
    { label: '40–59', min: 40, max: 59, value: 0 },
    { label: '60–79', min: 60, max: 79, value: 0 },
    { label: '80–100', min: 80, max: 100, value: 0 },
  ];
  for (const lead of leads) {
    if ((lead.source ?? 'manual') !== 'profile') continue;
    const score = number(lead.readiness_score);
    if (!score) continue;
    const bucket = scoreBuckets.find(
      (item) => score >= item.min && score <= item.max,
    );
    if (bucket) bucket.value += 1;
  }

  const countryBreakdown = Object.entries(countryCounts)
    .map(([country, total]) => ({
      country,
      total,
      ...(countrySources[country] ?? {
        organizations: 0,
        accreditation: 0,
        readiness: 0,
        leads: 0,
      }),
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  const accreditationCount = applicants.filter((row) => !!row.stage1).length;
  const funnel = [
    { label: 'Enquiries', value: leads.length },
    {
      label: 'Profile assessments',
      value: leadSourceCounts['profile'] ?? 0,
    },
    { label: 'Accreditation', value: accreditationCount },
    { label: 'Passed pre-screening', value: statusCounts['Passed'] ?? 0 },
    { label: 'Stage 2 applications', value: stage2Count },
  ];

  return json({
    organizations: orgs.length,
    countries: Object.keys(countryCounts).length,
    accreditationSubmissions: accreditationCount,
    readinessSubmissions: readiness.length,
    stage2Submissions: stage2Count,
    leads: leads.length,
    users: users.length,
    fundingRequestedUSD,
    budgetPlannedUSD,
    avgReadinessScore: scoreCount ? Math.round(scoreTotal / scoreCount) : 0,
    avgFundingPerSubmission: readiness.length
      ? Math.round(fundingRequestedUSD / readiness.length)
      : 0,
    statusCounts,
    leadStatusCounts,
    leadSourceCounts,
    userCounts,
    roleCounts,
    entityTypes: toRanked(entityCounts),
    topCountries: toRanked(countryCounts),
    countryBreakdown,
    mapPoints: Object.entries(countryCounts).map(([country, count]) => ({
      country,
      count,
      ...(countrySources[country] ?? {
        organizations: 0,
        accreditation: 0,
        readiness: 0,
        leads: 0,
      }),
    })),
    monthly,
    monthlySeries,
    fundingByMonth,
    budgetByCategory,
    scoreBuckets: scoreBuckets.map(({ label, value }) => ({ label, value })),
    funnel,
    conversionRate: applicants.length
      ? Math.round(((statusCounts['Passed'] ?? 0) / applicants.length) * 100)
      : 0,
    recent: recent.slice(0, 8),
  });
}

async function createProfileAssessment(
  request: Request,
  env: Env,
): Promise<Response> {
  const body = await readJson<{ lead?: unknown }>(request);
  const lead = normalizeLeadInput(body.lead);

  if (!lead.organization.trim()) {
    throw new HttpError(400, 'Please enter your organisation name.');
  }
  if (!EMAIL_PATTERN.test(lead.contactEmail)) {
    throw new HttpError(400, 'Please enter a valid professional contact email.');
  }
  if (!lead.consent) {
    throw new HttpError(400, 'Consent is required to submit this enquiry.');
  }

  const now = new Date().toISOString();
  const assessed = {
    ...lead,
    status: 'New',
    source: 'profile',
    readinessScore: computeProfileScore(lead),
    suggestedRoute: suggestProfileRoute(lead),
  };
  const created: LeadRecord = {
    ...assessed,
    id: generateId(),
    createdAt: now,
    updatedAt: now,
  };

  // Generate an organization id for this profile assessment
  const orgId = generateId();

  await env.DB.prepare(
    `INSERT INTO leads
       (id, region, country, organization, acronym, entity_type, website,
        contact_email, climate_specialty, comments, status,
        contact_name, contact_role, objective, financing, timeline,
        operating_history, available_documents, project_stage, project_country,
        project_sector, access_type, compliance_issues, challenge, engagement,
        consent, readiness_score, suggested_route, source, priority, created_at, updated_at, organization_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      created.id,
      created.region,
      created.country,
      created.organization,
      created.acronym,
      created.entityType,
      created.website,
      created.contactEmail,
      created.climateSpecialty,
      created.comments,
      created.status,
      created.contactName,
      created.contactRole,
      created.objective,
      created.financing,
      created.timeline,
      created.operatingHistory,
      JSON.stringify(created.availableDocuments),
      created.projectStage,
      created.projectCountry,
      created.projectSector,
      created.accessType,
      created.complianceIssues,
      created.challenge,
      created.engagement,
      created.consent ? 1 : 0,
      created.readinessScore,
      created.suggestedRoute,
      created.source,
      created.priority,
      created.createdAt,
      created.updatedAt,
      orgId,
    )
    .run();

  // Create the organization linked to this profile assessment
  const orgRecord = await saveOrganization(env, orgId, {
    id: orgId,
    name: created.organization,
    acronym: created.acronym,
    legalAddress: '',
    operationalAddress: '',
    website: created.website,
    country: created.country,
    entityType: created.entityType,
    contactName: created.contactName,
    contactEmail: created.contactEmail,
    contactPhone: '',
    riskScore: null,
    riskNotes: '',
    adminNotes: '',
    aiRiskSummary: null,
    aiRiskAnalyzedAt: null,
    accreditationStatus: 'not_started',
    priorityLevel: 'normal',
    auditEnabled: false,
    auditGovernance: null,
    auditFinancial: null,
    auditDelivery: null,
    auditClimate: null,
    auditTransparency: null,
    auditBenchmark: null,
    auditConfidence: null,
    auditRiskBand: null,
    auditFirm: '',
    auditDate: null,
    auditReportUrl: '',
    auditNotes: '',
    auditUpdatedAt: null,
    createdAt: now,
    updatedAt: now,
  }, await activityContext(env, request));

  // Ensure user account is linked to this organization
  let account: { username: string; created: boolean } = { username: '', created: false };
  try {
    account = await ensureProfileUser(env, {
      ...created,
      organizationId: orgId,
    });
  } catch (error) {
    console.error('Could not provision a portal account for the profile enquiry', error);
  }

  await notifySubmission(env, {
    form: 'profile', organizationName: created.organization, contactName: created.contactName,
    contactEmail: created.contactEmail,
    details: [{ label: 'Country', value: created.country }, { label: 'Submitted', value: now }],
  });

  return json(
    {
      lead: { ...created, organizationId: orgId },
      organization: orgRecord,
      userCreated: account.created,
      username: account.username || undefined,
    },
    201,
  );
}

async function deleteLeads(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ ids?: unknown }>(request);
  const ids = readIdList(body.ids);

  const actor = actors.get(request);
  const ip = clientIp(request);
  let names = new Map<string, string>();
  if (actor && ids.length) {
    try {
      const rows = await env.DB.prepare(
        `SELECT id, organization FROM leads WHERE id IN (${ids.map(() => '?').join(',')})`,
      )
        .bind(...ids)
        .all<{ id: string; organization: string | null }>();
      names = new Map((rows.results ?? []).map((row) => [row.id, row.organization ?? '']));
    } catch {
      // Audit details are best-effort; the deletion must still happen.
    }
  }

  const statements = ids.map((id) =>
    env.DB.prepare('DELETE FROM leads WHERE id = ?').bind(id),
  );
  if (actor) {
    for (const id of ids) {
      statements.push(
        activityStatement(env, actor, 'lead_delete', {
          entity: id,
          detail: names.get(id) || null,
          ip,
        }),
      );
    }
  }

  await env.DB.batch(statements);
  return empty();
}

function readIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new HttpError(400, '"ids" must be an array of strings.');
  }

  const ids = raw.filter((id): id is string => typeof id === 'string' && id.length > 0);
  if (ids.length !== raw.length) {
    throw new HttpError(400, '"ids" must contain only non-empty strings.');
  }
  if (ids.length > MAX_BATCH_IDS) {
    throw new HttpError(413, `A maximum of ${MAX_BATCH_IDS} ids can be deleted at once.`);
  }
  return ids;
}

/* ------------------------------------------------------------------ *
 * Uploads (R2)
 * ------------------------------------------------------------------ */

function readKeySegment(form: FormData, field: string): string {
  const raw = form.get(field);
  if (typeof raw !== 'string' || !KEY_SEGMENT.test(raw) || raw.includes('..')) {
    throw new HttpError(
      400,
      `"${field}" is required and may only contain letters, digits, dots, dashes and underscores.`,
    );
  }
  return raw;
}

function readScope(form: FormData): UploadScope {
  const raw = form.get('scope');
  if (typeof raw !== 'string' || !UPLOAD_SCOPES.includes(raw as UploadScope)) {
    throw new HttpError(400, `"scope" must be one of ${UPLOAD_SCOPES.join(', ')}.`);
  }
  return raw as UploadScope;
}

async function uploadFile(request: Request, env: Env): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, 'Expected a multipart/form-data upload.');
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    throw new HttpError(400, 'No file provided.');
  }
  if (file.size === 0) {
    throw new HttpError(400, 'The uploaded file is empty.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new HttpError(413, `Files must be 100 MB or smaller.`);
  }

  const scope = readScope(form);
  const entityId = readKeySegment(form, 'entityId');
  const section = readKeySegment(form, 'section');

  const contentType = file.type || 'application/octet-stream';
  const key = `${scope}/${entityId}/${section}/${crypto.randomUUID()}-${sanitizeFileName(file.name)}`;

  await env.DOCUMENTS.put(key, await file.arrayBuffer(), {
    httpMetadata: {
      contentType,
      contentDisposition: `inline; filename="${sanitizeFileName(file.name)}"`,
    },
  });

  return json(
    {
      url: `/api/files/${key}`,
      publicId: key,
      resourceType: resourceTypeFor(contentType),
      name: file.name,
      scope,
      entityId,
      section,
    },
    201,
  );
}

async function deleteFile(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ publicId?: unknown }>(request);
  const publicId = asString(body.publicId, 'publicId');

  const allowed = UPLOAD_KEY_PREFIXES.some((prefix) => publicId.startsWith(prefix));
  if (!allowed || publicId.includes('..')) {
    throw new HttpError(400, 'Invalid file key.');
  }

  await env.DOCUMENTS.delete(publicId);
  return empty();
}

async function serveFile(env: Env, key: string, method: string): Promise<Response> {
  const decoded = decodeURIComponent(key);
  if (decoded.startsWith(PRIVATE_PREFIX)) return json({ error: 'File not found.' }, 404);
  const object = await env.DOCUMENTS.get(decoded);

  if (!object) {
    return json({ error: 'File not found.' }, 404);
  }

  const headers = new Headers();
  const contentType = object.httpMetadata?.contentType ?? 'application/octet-stream';
  headers.set('Content-Type', contentType);
  headers.set('Content-Length', String(object.size));
  headers.set('Cache-Control', 'private, max-age=3600');
  headers.set('X-Content-Type-Options', 'nosniff');
  // Neutralises any HTML/SVG that might have been uploaded.
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");

  if (object.httpMetadata?.contentDisposition) {
    headers.set('Content-Disposition', object.httpMetadata.contentDisposition);
  }

  return new Response(method === 'HEAD' ? null : object.body, { headers });
}

/* Admin shared drive: all entries live in a private R2 namespace. */
const SHARED_DRIVE_PREFIX = 'shared-drive/';
const SHARED_DRIVE_MAX_BYTES = 100 * 1024 * 1024;

async function sharedDriveItems(env: Env): Promise<R2ObjectLike[]> {
  const items: R2ObjectLike[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.DOCUMENTS.list({
      prefix: SHARED_DRIVE_PREFIX,
      limit: 1000,
      cursor,
      include: ['customMetadata', 'httpMetadata'],
    });
    items.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return items;
}

function sharedDriveDto(object: R2ObjectLike): JsonObject {
  const meta = object.customMetadata ?? {};
  return {
    id: object.key.slice(SHARED_DRIVE_PREFIX.length),
    name: meta.name ?? object.key.split('/').pop() ?? 'Untitled',
    type: meta.type === 'folder' ? 'folder' : 'file',
    parentId: meta.parentId || null,
    author: meta.author ?? 'Admin',
    uploadedAt: meta.uploadedAt ?? object.uploaded?.toString() ?? null,
    size: object.size,
    contentType: meta.contentType ?? object.httpMetadata?.contentType ?? 'application/octet-stream',
    isPublic: meta.isPublic === 'true',
  };
}

async function listSharedDrive(env: Env): Promise<Response> {
  const objects = await sharedDriveItems(env);
  return json({ items: objects.map(sharedDriveDto) });
}

async function createSharedDriveFolder(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ name?: unknown; parentId?: unknown }>(request);
  const name = asString(body.name, 'name').trim();
  if (!name || name.length > 120 || /[\\/\u0000-\u001f]/.test(name)) {
    throw new HttpError(400, 'Folder name must be 1–120 characters and cannot contain slashes.');
  }
  const parentId = typeof body.parentId === 'string' ? body.parentId : '';
  const objects = await sharedDriveItems(env);
  if (parentId && !objects.some((item) => item.key === `${SHARED_DRIVE_PREFIX}${parentId}` && item.customMetadata?.type === 'folder')) {
    throw new HttpError(400, 'Parent folder not found.');
  }
  const actor = actors.get(request);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DOCUMENTS.put(`${SHARED_DRIVE_PREFIX}${id}`, new ArrayBuffer(0), {
    customMetadata: { type: 'folder', name, parentId, author: actor?.username ?? 'Admin', uploadedAt: now, isPublic: 'true' },
  });
  return json({ item: { id, name, type: 'folder', parentId: parentId || null, author: actor?.username ?? 'Admin', uploadedAt: now, size: 0, contentType: 'application/octet-stream', isPublic: true } }, 201);
}

async function uploadSharedDriveFile(request: Request, env: Env): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); } catch { throw new HttpError(400, 'Expected multipart/form-data.'); }
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) throw new HttpError(400, 'Select a non-empty file.');
  if (file.size > SHARED_DRIVE_MAX_BYTES) throw new HttpError(413, 'Files must be 100 MB or smaller.');
  const parentId = form.get('parentId');
  const parent = typeof parentId === 'string' ? parentId : '';
  const objects = await sharedDriveItems(env);
  if (parent && !objects.some((item) => item.key === `${SHARED_DRIVE_PREFIX}${parent}` && item.customMetadata?.type === 'folder')) {
    throw new HttpError(400, 'Destination folder not found.');
  }
  const actor = actors.get(request);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const name = file.name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 240) || 'document';
  const safeName = sanitizeFileName(name).slice(0, 240) || 'document';
  const contentType = file.type || 'application/octet-stream';
  await env.DOCUMENTS.put(`${SHARED_DRIVE_PREFIX}${id}`, await file.arrayBuffer(), {
    httpMetadata: { contentType, contentDisposition: `inline; filename="${safeName}"` },
    customMetadata: { type: 'file', name, parentId: parent, author: actor?.username ?? 'Admin', uploadedAt: now, contentType, isPublic: 'true' },
  });
  return json({ item: { id, name, type: 'file', parentId: parent || null, author: actor?.username ?? 'Admin', uploadedAt: now, size: file.size, contentType, isPublic: true } }, 201);
}

/** Final extension of a file name (".pdf"), or "" when it has none. */
function sharedDriveExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot);
}

/** File name without its final extension. */
function sharedDriveBaseName(name: string): string {
  const extension = sharedDriveExtension(name);
  return extension ? name.slice(0, name.length - extension.length) : name;
}

async function renameSharedDriveItem(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson<{ name?: unknown }>(request);
  const name = asString(body.name, 'name').trim();
  if (!name) {
    throw new HttpError(400, 'Item name must be 1–240 characters.');
  }
  const objects = await sharedDriveItems(env);
  const source = objects.find((item) => item.key === `${SHARED_DRIVE_PREFIX}${id}`);
  if (!source) throw new HttpError(404, 'Item not found.');
  const meta = source.customMetadata ?? {};
  // Files keep their original final extension: only the base name is editable.
  const extension = meta.type === 'folder' ? '' : sharedDriveExtension(meta.name ?? '');
  const finalName = extension ? `${sharedDriveBaseName(name)}${extension}` : name;
  if (finalName.length > 240) {
    throw new HttpError(400, 'Item name must be 1–240 characters.');
  }
  const object = await env.DOCUMENTS.get(source.key);
  if (!object) throw new HttpError(404, 'Item not found.');
  const nextMeta = { ...meta, name: finalName };
  await env.DOCUMENTS.put(source.key, await new Response(object.body).arrayBuffer(), {
    ...(object.httpMetadata ? { httpMetadata: object.httpMetadata } : {}),
    customMetadata: nextMeta,
  });
  return json({ item: { id, name: finalName, type: meta.type, parentId: meta.parentId || null, author: meta.author ?? 'Admin', uploadedAt: source.uploaded?.toString() ?? meta.uploadedAt ?? null, size: object.size, contentType: object.httpMetadata?.contentType ?? 'application/octet-stream', isPublic: meta.isPublic === 'true' } });
}

async function moveSharedDriveItem(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson<{ parentId?: unknown }>(request);
  const parentId = typeof body.parentId === 'string' ? body.parentId : '';
  const objects = await sharedDriveItems(env);
  const source = objects.find((item) => item.key === `${SHARED_DRIVE_PREFIX}${id}`);
  if (!source) throw new HttpError(404, 'Item not found.');
  if (parentId && !objects.some((item) => item.key === `${SHARED_DRIVE_PREFIX}${parentId}` && item.customMetadata?.type === 'folder')) {
    throw new HttpError(400, 'Destination folder not found.');
  }
  if (id === parentId) throw new HttpError(400, 'An item cannot be moved into itself.');
  const metadata = source.customMetadata ?? {};
  if (metadata.type === 'folder') {
    let ancestor = parentId;
    while (ancestor) {
      if (ancestor === id) throw new HttpError(400, 'A folder cannot be moved into its own descendant.');
      const parent = objects.find((item) => item.key === `${SHARED_DRIVE_PREFIX}${ancestor}`);
      ancestor = parent?.customMetadata?.parentId ?? '';
    }
  }
  const object = await env.DOCUMENTS.get(source.key);
  if (!object) throw new HttpError(404, 'Item not found.');
  const nextMeta = { ...metadata, parentId };
  await env.DOCUMENTS.put(source.key, await new Response(object.body).arrayBuffer(), {
    ...(object.httpMetadata ? { httpMetadata: object.httpMetadata } : {}),
    customMetadata: nextMeta,
  });
  const updatedObject = await env.DOCUMENTS.get(source.key);
  if (!updatedObject) throw new HttpError(404, 'Item not found after update.');
  return json({ item: sharedDriveDto(updatedObject) });
}

async function setSharedDrivePublic(request: Request, env: Env, id: string): Promise<Response> {
  const body = await readJson<{ isPublic?: unknown }>(request);
  const isPublic = body.isPublic === true;
  const objects = await sharedDriveItems(env);
  const source = objects.find((item) => item.key === `${SHARED_DRIVE_PREFIX}${id}`);
  if (!source) throw new HttpError(404, 'Item not found.');
  if (source.customMetadata?.type === 'folder') {
    throw new HttpError(400, 'Only files can be made public.');
  }
  const object = await env.DOCUMENTS.get(source.key);
  if (!object) throw new HttpError(404, 'Item not found.');
  const nextMeta = { ...source.customMetadata, isPublic: isPublic ? 'true' : 'false' };
  await env.DOCUMENTS.put(source.key, await new Response(object.body).arrayBuffer(), {
    ...(object.httpMetadata ? { httpMetadata: object.httpMetadata } : {}),
    customMetadata: nextMeta,
  });
  const updatedObject = await env.DOCUMENTS.get(source.key);
  if (!updatedObject) throw new HttpError(404, 'Item not found after update.');
  return json({ item: sharedDriveDto(updatedObject) });
}

async function servePublicSharedDriveFile(env: Env, id: string, method: string = 'GET', download: boolean = false): Promise<Response> {
  const object = await env.DOCUMENTS.get(`${SHARED_DRIVE_PREFIX}${id}`);
  if (!object || object.customMetadata?.type !== 'file' || object.customMetadata?.isPublic !== 'true') {
    return json({ error: 'File not found.' }, 404);
  }
  const disposition = download ? 'attachment' : 'inline';
  const headers = new Headers();
  headers.set('Content-Type', object.httpMetadata?.contentType ?? 'application/octet-stream');
  headers.set('Content-Disposition', `${disposition}; filename="${sanitizeFileName(object.customMetadata.name ?? 'document')}"`);
  headers.set('Cache-Control', 'public, max-age=3600');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  headers.set('Content-Length', String(object.size));
  if (method === 'HEAD') {
    return new Response(null, { headers });
  }
  return new Response(object.body, { headers });
}

async function deleteSharedDriveItem(env: Env, id: string): Promise<Response> {
  const objects = await sharedDriveItems(env);
  if (!objects.some((item) => item.key === `${SHARED_DRIVE_PREFIX}${id}`)) throw new HttpError(404, 'Item not found.');
  const ids = new Set([id]);
  let found = true;
  while (found) {
    found = false;
    for (const item of objects) {
      const meta = item.customMetadata ?? {};
      if (meta.type === 'folder' && meta.parentId && ids.has(meta.parentId) && !ids.has(item.key.slice(SHARED_DRIVE_PREFIX.length))) {
        ids.add(item.key.slice(SHARED_DRIVE_PREFIX.length));
        found = true;
      }
    }
  }
  for (const item of objects) {
    if (ids.has(item.key.slice(SHARED_DRIVE_PREFIX.length)) ||
        (item.customMetadata?.parentId && ids.has(item.customMetadata.parentId))) {
      await env.DOCUMENTS.delete(item.key);
    }
  }
  return empty();
}

async function serveSharedDriveFile(env: Env, id: string, disposition: 'inline' | 'attachment'): Promise<Response> {
  const object = await env.DOCUMENTS.get(`${SHARED_DRIVE_PREFIX}${id}`);
  if (!object || object.customMetadata?.type !== 'file') return json({ error: 'File not found.' }, 404);
  const headers = new Headers();
  headers.set('Content-Type', object.httpMetadata?.contentType ?? 'application/octet-stream');
  headers.set('Content-Disposition', `${disposition}; filename="${sanitizeFileName(object.customMetadata.name ?? 'document')}"`);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { headers });
}

/** Where a document was uploaded from, used to order the admin Files tab. */
type DocumentGroup = 'readiness' | 'prescreening' | 'accreditation' | 'other';

interface DocumentSectionMeta {
  group: DocumentGroup;
  order: number;
  label: string;
}

const DOCUMENT_GROUP_ORDER: Record<DocumentGroup, number> = {
  readiness: 0,
  prescreening: 1,
  accreditation: 2,
  other: 3,
};

/**
 * R2 folder → human label and position. Folders come from the wizards:
 * `readiness`, the Stage 1 form (`access`/`general`/`legal`/`fasttrack`) and
 * the Stage 2 sections (`s4`…`s13`).
 */
const DOCUMENT_SECTIONS: Record<string, DocumentSectionMeta> = {
  readiness: { group: 'readiness', order: 10, label: 'Readiness Documents' },
  access: { group: 'prescreening', order: 10, label: 'Access Documents' },
  general: { group: 'prescreening', order: 20, label: 'General Documents' },
  legal: { group: 'prescreening', order: 30, label: 'Legal Supporting Documents' },
  fasttrack: { group: 'prescreening', order: 40, label: 'Fast-track Accreditation' },
  s4: { group: 'accreditation', order: 40, label: 'Section 4: Contribution to GCF' },
  s5: { group: 'accreditation', order: 50, label: 'Section 5: Corporate Governance' },
  s6: { group: 'accreditation', order: 60, label: 'Section 6: Financial Management' },
  s7: { group: 'accreditation', order: 70, label: 'Section 7: Procurement' },
  s8: { group: 'accreditation', order: 80, label: 'Section 8: Integrity' },
  s9: { group: 'accreditation', order: 90, label: 'Section 9: Project Design' },
  s10: { group: 'accreditation', order: 100, label: 'Section 10: ESS Management' },
  s11: { group: 'accreditation', order: 110, label: 'Section 11: Grievance Redress' },
  s12: { group: 'accreditation', order: 120, label: 'Section 12: Indigenous People' },
  s13: { group: 'accreditation', order: 130, label: 'Section 13: Gender' },
};

function documentSectionMeta(section: string): DocumentSectionMeta {
  return (
    DOCUMENT_SECTIONS[section] ?? { group: 'other', order: 900, label: section }
  );
}

/** Upload keys are `<uuid>-<sanitised name>`; hide the identifier in the UI. */
const FILE_NAME_UUID_PREFIX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i;

/** List all files in an organization's folder in R2. */
async function listOrganizationFiles(env: Env, orgId: string): Promise<Response> {
  const prefix = `organizations/${orgId}/`;

  const objects = await env.DOCUMENTS.list({ prefix, limit: 1000 });

  // Key layout is `<scope>/<orgId>/<section>/<file>`, so the remainder after
  // the prefix is `<section>/<file>`.
  const sectionsMap = new Map<
    string,
    {
      section: string;
      label: string;
      group: DocumentGroup;
      order: number;
      files: any[];
    }
  >();

  for (const obj of objects.objects) {
    const key = obj.key;
    const parts = key.slice(prefix.length).split('/');
    if (parts.length < 2) continue;

    const section = parts[0];
    const fileName = parts.slice(1).join('/');
    if (!section || !fileName) continue;

    if (!sectionsMap.has(section)) {
      const meta = documentSectionMeta(section);
      sectionsMap.set(section, {
        section,
        label: meta.label,
        group: meta.group,
        order: meta.order,
        files: [],
      });
    }

    sectionsMap.get(section)!.files.push({
      url: `/api/files/${key}`,
      publicId: key,
      name: fileName.replace(FILE_NAME_UUID_PREFIX, ''),
      resourceType: obj.httpMetadata?.contentType?.startsWith('image/') ? 'image' : 'raw',
      size: obj.size ?? 0,
      uploadedAt: obj.uploaded ? new Date(obj.uploaded).toISOString() : '',
    });
  }

  const sections = Array.from(sectionsMap.values()).sort(
    (a, b) =>
      DOCUMENT_GROUP_ORDER[a.group] - DOCUMENT_GROUP_ORDER[b.group] ||
      a.order - b.order ||
      a.label.localeCompare(b.label),
  );

  // Newest uploads first inside each section.
  for (const section of sections) {
    section.files.sort((a, b) =>
      a.uploadedAt === b.uploadedAt ? 0 : a.uploadedAt < b.uploadedAt ? 1 : -1,
    );
  }

  return json({ sections });
}

/** Delete all files belonging to an organization from R2. */
async function deleteOrganizationFiles(env: Env, orgId: string): Promise<void> {
  const prefix = `organizations/${orgId}/`;
  let cursor: string | undefined;

  do {
    const objects = await env.DOCUMENTS.list({ prefix, limit: 1000, cursor });
    const keys = objects.objects.map((obj) => obj.key);

    if (keys.length > 0) {
      await env.DOCUMENTS.delete(keys);
    }

    cursor = objects.truncated ? objects.cursor : undefined;
  } while (cursor);
}

/* ------------------------------------------------------------------ *
 * Router
 * ------------------------------------------------------------------ */

async function withAdmin(
  env: Env,
  request: Request,
  handler: () => Promise<Response>,
): Promise<Response> {
  const authError = await checkAdmin(env, request);
  if (authError) return authError;
  return handler();
}

async function opportunityProfile(env: Env, organizationId: string | null) {
  const profile = organizationId ? await env.DB.prepare(
    'SELECT name, country, website, entity_type AS type FROM organizations WHERE id=?',
  ).bind(organizationId).first<Record<string, string>>() : null;
  const fields: IntakeValues = {};
  for (const [key, value] of Object.entries(profile ?? {})) {
    const field = intakeSteps[0].find(item => item.key === key);
    if (!field || !value) continue;
    const mapped = field.options?.find(option => option.toLowerCase() === value.trim().toLowerCase()) ?? value.trim();
    if (!intakeError(field, mapped, fields, false)) fields[key] = mapped;
  }
  const documents: IntakeDocument[] = [];
  const references: Record<string,{ key: string; version?: string }> = {};
  if (profile) {
    const prefix = `organizations/${organizationId}/`;
    let cursor: string | undefined;
    do {
      const page = await env.DOCUMENTS.list({ prefix, cursor });
      for (const item of page.objects) {
        const [section, filename, extra] = item.key.slice(prefix.length).split('/');
        if (extra || !Object.hasOwn(DOCUMENT_SECTIONS, section) || !/\.(pdf|docx|xlsx|csv)$/i.test(filename) ||
          item.size > 25 * 1024 * 1024) continue;
        const id = await sessionDigest(item.key);
        references[id] = { key: item.key, version: item.version };
        documents.push({
          id, name: filename.replace(FILE_NAME_UUID_PREFIX, ''),
          section: documentSectionMeta(section).label, size: item.size,
          uploaded: item.uploaded ? new Date(item.uploaded).toISOString() : '',
        });
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return { fields, documents, references, assigned: !!profile };
}

interface ResearchInput {
  scans?:ScanJob[];
  localReadings?:(LocalReading & {name:string})[];
  visualBudget?:number;
  stageUsage?: Record<string,number>;
  sources: ReturnType<typeof institutionalSources>;
  limitations: string[];
  documents_processed: number;
  document_sources?: { id: string; name: string; section: string }[];
  preferences?: IntakeValues;
  phase?: 'institution' | 'market' | 'rationale' | 'comparators' | 'opportunities' | 'concepts' | 'funding' | 'matrix' | 'analysis' | 'report';
  collected?: Awaited<ReturnType<typeof collectPolicies>>;
  priorities?: ReturnType<typeof assessPriorities>;
  catalog?: Awaited<ReturnType<typeof currentCatalog>>;
  fundingTokens?: number;
  institutionName?: string;
  funding?: ResearchOutput['funding'];
  profileResearch?: Awaited<ReturnType<typeof researchProfiles>>;
  report?: ResearchOutput;
  gateSnapshot?: Awaited<ReturnType<typeof predictGates>>;
  fallback?: string;
  retry_after?: number;
  retries?: number;
  opportunities?: Awaited<ReturnType<typeof identifyOpportunities>>;
  portfolio?: Awaited<ReturnType<typeof developConcepts>>;
  institution?: Awaited<ReturnType<typeof researchInstitution>>;
  market?: Awaited<ReturnType<typeof marketEvidence>>;
}

async function expireReviewAttachments(env:Env) {
  const days = Number(env.OPPORTUNITY_ATTACHMENT_RETENTION_DAYS);
  if (!Number.isSafeInteger(days) || days<1) return;
  const expired = await env.DB.prepare(`SELECT research_id,attachments FROM opportunity_tasks WHERE status='validated'
    AND attachments!='[]' AND updated_at<datetime('now',?) LIMIT 5`).bind(`-${days} days`).all<{research_id:string;attachments:string}>();
  for (const row of expired.results ?? []) {
    for (const file of JSON.parse(row.attachments) as PrivateEvidence[]) {
      await env.DOCUMENTS.delete(evidenceKey(row.research_id,file.document.id));
    }
    await env.DB.batch([
      env.DB.prepare(`UPDATE opportunity_tasks SET attachments='[]' WHERE research_id=? AND attachments=?`).bind(row.research_id,row.attachments),
      env.DB.prepare(`INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action)
        SELECT organisation_id,assessment_id,id,'worker','review_attachments_expired' FROM opportunity_research WHERE id=?`).bind(row.research_id),
    ]);
  }
}

function visionLimit(env:Env) {
  const limit=Number(env.OPPORTUNITY_VISION_MONTHLY_PAGES ?? 900);
  return Number.isSafeInteger(limit) && limit>0?limit:0;
}

async function reviewScans(env:Env,scans:ScanJob[],output:ResearchOutput,consentAt:string,jobId:string,visual?:number) {
  const usage:NonNullable<ResearchOutput['scan']>={consent_at:consentAt,requested_pages:0,transcribed_pages:0};
  output.scan=usage;
  if (visual!==undefined) usage.provider='gemini';
  const limitations=output.limitations ??= [];
  let credential:ReturnType<typeof visionToken>|undefined;
  for (const scan of visual!==undefined?scans.slice(0,1):scans) {
    const pages=scan.pages.slice(0,MAX_SCAN_PAGES-usage.requested_pages);
    if (!pages.length) break;
    try {
      const object=await env.DOCUMENTS.get(scan.key);
      if (!object || !scan.version || object.version!==scan.version) {
        await object?.body.cancel();
        throw new Error();
      }
      const bytes=await boundedBytes(new Response(object.body),6*1024*1024);
      let readings:Awaited<ReturnType<typeof scanPdf>>;
      if (visual!==undefined) {
        const budget=Math.min(visual,visualBudget(env.OPPORTUNITY_VISUAL_USD_LIMIT));
        if (!env.GEMINI_API_KEY || !budget) throw new Error();
        const result=await visualTable(env.GEMINI_API_KEY,bytes,pages,budget);
        if (!result) {
          limitations.push(`${scan.name}: visual check unavailable or outside the estimated budget. Check the original table.`);
          continue;
        }
        readings=result.readings;
        usage.estimated_usd=result.cost;
      } else {
        if (!env.OPPORTUNITY_VISION_SERVICE_ACCOUNT) throw new Error();
        const auth=await (credential ??= visionToken(env.OPPORTUNITY_VISION_SERVICE_ACCOUNT));
        // Atomic reservation across all tenants. Count failures conservatively too.
        const reserved=await env.DB.prepare(`INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
          SELECT organisation_id,assessment_id,id,'worker','vision_pages_reserved',? FROM opportunity_research
          WHERE id=? AND status='running' AND (SELECT COALESCE(SUM(CAST(detail AS INTEGER)),0) FROM opportunity_events
            WHERE action='vision_pages_reserved' AND created_at>=datetime('now','start of month'))+?<=? RETURNING id`)
          .bind(String(pages.length),jobId,pages.length,visionLimit(env)).first();
        if (!reserved) { limitations.push(`${scan.name}: monthly OCR page limit reached. Check the original pages.`); continue; }
        readings=await scanPdf(auth,bytes,pages);
      }
      usage.requested_pages+=pages.length;
      if (readings.length && !scan.alreadyCounted) output.documents_processed=(output.documents_processed ?? 0)+1;
      for (const page of pages) {
        const reading=readings.find(r=>r.page===page);
        if (!reading) { limitations.push(`${scan.name}, page ${page}: no usable OCR transcription.`); continue; }
        const method=visual!==undefined?'Visual review':'OCR';
        const id=`${scan.id}:${visual!==undefined?'visual':'OCR'}-${page}`;
        usage.transcribed_pages++;
        (output.document_sources ??= []).push({id,name:scan.name,section:`Page ${page} · ${method}`});
        output.findings.push({source_id:id,origin:'unverified_scan',category:'ocr_transcription',
          excerpt:reading.excerpt,ocr_confidence:reading.confidence});
        limitations.push(`[${id}] Check the transcript against the original page. Excluded from automatic conclusions and scores.`);
      }
    } catch {
      limitations.push(`${scan.name}: document reading unavailable or file changed. Check pages ${pages.join(', ')} manually.`);
    }
  }
}

async function processOpportunityResearch(env: Env) {
  if (env.OPPORTUNITY_ATTACHMENT_RETENTION_DAYS) await expireReviewAttachments(env);
  await env.DB.prepare(`UPDATE opportunity_research SET status='failed',input='{}', error='Research was interrupted.'
    WHERE status='running' AND started_at < datetime('now','-5 minutes')`).run();
  const job = await env.DB.prepare(`UPDATE opportunity_research SET status='running', started_at=CURRENT_TIMESTAMP
    WHERE id=(SELECT id FROM opportunity_research WHERE status='queued'
      AND coalesce(json_extract(input,'$.retry_after'),0)<=unixepoch() ORDER BY created_at,id LIMIT 1)
    AND status='queued' RETURNING id,input,assessment_id,revision,organisation_id,created_by,model,prompt_version`)
    .first<{ id: string; input: string; assessment_id: string; revision: number; organisation_id: string; created_by: string; model: string; prompt_version: string }>();
  if (!job) return;
  try {
    const active = await env.DB.prepare(`SELECT id,consent_at,consent_text_version FROM opportunity_assessments WHERE id=? AND revision=?
      AND organisation_id=? AND created_by=? AND consent_at IS NOT NULL`).bind(job.assessment_id, job.revision,
        job.organisation_id, job.created_by).first<{id:string;consent_at:string;consent_text_version:string}>();
    if (!active) throw new Error('Assessment changed. Confirm the revised evidence before starting research.');
    if (!env.GROQ_API_KEY) throw new Error('AI research is not configured.');
    const providers: ResearchProviders = {
      groqModel: job.model,
      stageLimit: env.OPPORTUNITY_STAGE_TOKEN_LIMIT ? Number(env.OPPORTUNITY_STAGE_TOKEN_LIMIT) : undefined,
      gemini: env.GEMINI_API_KEY ? { apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL } : undefined,
    };
    const input: ResearchInput = JSON.parse(job.input);
    const stage = input.phase ?? 'institution';
    if (providers.stageLimit !== undefined && (!Number.isSafeInteger(providers.stageLimit) || providers.stageLimit < 1)) throw new Error('Invalid stage token ceiling.');
    if (!input.phase || input.phase === 'institution') {
      input.institution = await researchInstitution(env.GROQ_API_KEY, input.sources, providers);
      input.phase = 'market';
    } else if (input.phase === 'market') {
      const target = input.sources.find(source => source.id === 'target')?.text ?? '';
      const country = exactCountryCode(target);
      input.collected = country ? await reportPolicies(env.DB,country,env.GROQ_API_KEY,providers) : await collectPolicies(target,[]);
      input.phase = 'rationale';
    } else if (input.phase === 'rationale') {
      if (!input.collected) throw new Error('Policy checkpoint is incomplete.');
      input.priorities = assessPriorities(input.collected);
      delete input.collected;
      input.phase = 'comparators';
    } else if (input.phase === 'comparators') {
      if (!input.priorities) throw new Error('Priority checkpoint is incomplete.');
      input.market = await compareProjects(input.priorities);
      delete input.priorities;
      input.phase = 'opportunities';
    } else if (input.phase === 'opportunities' || (input.phase === 'concepts' && !input.opportunities)) {
      if (!input.institution || !input.market) throw new Error('Research checkpoint is incomplete.');
      input.opportunities = await identifyOpportunities(env.GROQ_API_KEY, input.market, input.institution, input.preferences ?? {}, providers);
      input.phase = 'concepts';
    } else if (input.phase === 'concepts') {
      if (!input.market || !input.opportunities) throw new Error('Project opportunity checkpoint is incomplete.');
      input.portfolio = await developConcepts(env.GROQ_API_KEY, input.market, input.opportunities, input.preferences ?? {}, providers);
      delete input.opportunities;
      input.phase = 'funding';
    } else if (input.phase === 'funding') {
      if (!input.portfolio || !input.market) throw new Error('Funding checkpoint is incomplete.');
      input.catalog = await currentCatalog(env);
      // Separate public-source batches across scheduled invocations to stay within
      // Worker subrequest limits. Freeze the catalogue before either batch.
      input.profileResearch=await researchProfiles(input.portfolio.concepts,new Set(input.catalog.routes.map(r=>r.route)));
      input.phase = 'matrix';
    } else if (input.phase === 'matrix') {
      if (input.profileResearch && input.portfolio && input.market && input.catalog) {
        input.funding=await researchFunding(input.portfolio.concepts,input.market.country,new Set(input.catalog.routes.map(r=>r.route)));
        includeProfiles(input.funding,input.portfolio.concepts,input.profileResearch);
        shortlist(input.funding,input.portfolio,input.catalog.routes,input.market.country,input.preferences ?? {});
        delete input.profileResearch;
      }
      if (!input.portfolio || !input.funding) throw new Error('Pathway checkpoint is incomplete.');
      input.fundingTokens = await assessFunding(env.GROQ_API_KEY,input.funding,input.portfolio,input.preferences ?? {},providers);
      input.phase = 'analysis';
    } else if (input.phase === 'analysis') {
      const portfolio = input.portfolio;
      if (!portfolio || !input.market || !input.institution || !input.funding) throw new Error('Analysis checkpoint is incomplete.');
      const output = { ...input.institution, market: input.market, portfolio, funding: input.funding,
        documents_processed: input.documents_processed, document_sources: input.document_sources, limitations: input.limitations,
        report_version: job.revision, generated_at: new Date().toISOString(), validation_status: 'preliminary',
        tokens: Math.max(input.institution.tokens + (input.market.tokens ?? 0) + portfolio.tokens + (input.fundingTokens ?? 0),
          Object.values(input.stageUsage ?? {}).reduce((sum,n)=>sum+n,0)) };
      await checkEvidence(env.GROQ_API_KEY,output,providers);
      if(job.prompt_version==='origination-2.13') input.gateSnapshot=await predictGates(env.GROQ_API_KEY,output,providers);
      if (input.scans?.length && active.consent_text_version==='2.1-vision') {
        await reviewScans(env,input.scans,output,active.consent_at,job.id);
      } else if (input.scans?.length && active.consent_text_version==='2.2-visual' && input.visualBudget) {
        if (input.fallback || providers.usedFallback) {
          await reviewScans(env,input.scans,output,active.consent_at,job.id,input.visualBudget);
        } else input.limitations.push('Visual transcription skipped: the primary research provider did not require a fallback. Check the original table.');
      } else if (input.localReadings?.length && active.consent_text_version==='2.2-local') {
        const report:ResearchOutput=output;
        report.scan={provider:'local',consent_at:active.consent_at,requested_pages:input.localReadings.length,transcribed_pages:input.localReadings.length};
        for (const reading of input.localReadings) {
          const id=`${reading.id}:local-${reading.page}`;
          (report.document_sources ??= []).push({id,name:reading.name,section:`Page ${reading.page} · On-device OCR`});
          report.findings.push({source_id:id,origin:'unverified_scan',category:'ocr_transcription',excerpt:reading.excerpt});
          input.limitations.push(`[${id}] Applicant-supplied OCR. Verify the original page before use.`);
        }
      }
      delete input.localReadings;
      delete input.scans;
      output.tokens += providers.spent ?? 0;
      if (providers.usedFallback) input.fallback=env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
      const catalog = input.catalog ?? await currentCatalog(env);
      const rate = Number(env.OPPORTUNITY_USD_PER_MILLION);
      const intelligence = assemble(output,{ ...input.preferences, name: input.institutionName }, catalog.routes,
        { model: [job.model,input.fallback].filter(Boolean).join(' / '), taxonomy: catalog.version, prompt: job.prompt_version, report: job.revision },
        Number.isFinite(rate) && rate >= 0 ? output.tokens * rate / 1e6 : null);
      intelligence.usage.stages = {...input.stageUsage,analysis:providers.spent ?? 0};
      input.report = { ...output, intelligence };
      input.phase = 'report';
      input.sources = [];
      delete input.portfolio;
      delete input.market;
      delete input.institution;
      delete input.funding;
      delete input.catalog;
    } else {
      if (!input.report) throw new Error('Report checkpoint is incomplete.');
      const report = input.report;
      const info = report.intelligence;
      if (info && !info.narrative) {
        await assembleNarrative(env.GROQ_API_KEY,report,providers);
        const spent = providers.spent ?? 0;
        info.usage.stages = {...info.usage.stages,report:spent};
        info.usage.tokens += spent;
        report.tokens = info.usage.tokens;
        const rate = Number(env.OPPORTUNITY_USD_PER_MILLION);
        if (Number.isFinite(rate) && rate>=0) info.usage.cost_usd = info.usage.tokens*rate/1e6;
        if (providers.usedFallback && !input.fallback) info.versions.model += ` / ${env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}`;
      }
      // Discard all processing inputs. Keep the blind benchmark separate from every report/export.
      const written = await env.DB.prepare(`UPDATE opportunity_research SET status='completed',output=?,input=? WHERE id=? AND status='running'
        AND EXISTS(SELECT 1 FROM opportunity_assessments WHERE id=? AND revision=? AND consent_at IS NOT NULL) RETURNING id`)
        .bind(JSON.stringify(input.report),JSON.stringify({gateSnapshot:input.gateSnapshot}),job.id,job.assessment_id,job.revision).first();
      if (!written) throw new Error('Assessment changed before report publication.');
      return;
    }
    if (providers.usedFallback) input.fallback = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    if (providers.spent !== undefined) input.stageUsage = {...input.stageUsage,[stage]:providers.spent};
    delete input.retry_after;
    delete input.retries;
    await env.DB.prepare(`UPDATE opportunity_research SET status='queued',started_at=NULL,error=NULL,input=? WHERE id=? AND status='running'`)
      .bind(JSON.stringify(input), job.id).run();
  } catch (error) {
    const checkpoint: ResearchInput = JSON.parse(job.input);
    if (error instanceof TemporaryResearchError && (checkpoint.retries ?? 0) < 2) {
      checkpoint.retries = (checkpoint.retries ?? 0) + 1;
      checkpoint.retry_after = Math.floor(Date.now()/1000) + error.delaySeconds * checkpoint.retries;
      await env.DB.prepare(`UPDATE opportunity_research SET status='queued',started_at=NULL,input=?,error=? WHERE id=? AND status='running'`)
        .bind(JSON.stringify(checkpoint),`${error.message} Retry scheduled.`,job.id).run();
      return;
    }
    await env.DB.prepare(`UPDATE opportunity_research SET status='failed',error=?,input=? WHERE id=? AND status='running'`)
      .bind(error instanceof Error && !/fetch|https?:|json/i.test(error.message) ? error.message.slice(0,300) : 'Research could not be completed.',
        JSON.stringify({ phase: checkpoint.phase ?? 'institution' }), job.id).run();
  }
}

async function currentCatalog(env: Env) {
  const entry = await env.DB.prepare('SELECT version,routes FROM opportunity_catalog ORDER BY version DESC LIMIT 1')
    .first<{ version: number; routes: string }>();
  return entry ? { version: entry.version, routes: JSON.parse(entry.routes) as RouteRule[] } : { version: 0, routes: initialCatalog };
}

async function reviewTask(env: Env, id: string): Promise<ReviewTask | null> {
  const task = await env.DB.prepare(`SELECT status,scope,consent_at,fee,question,reply,attachments,
    (SELECT MAX(version) FROM opportunity_reviews WHERE research_id=opportunity_tasks.research_id) AS expert_version
    FROM opportunity_tasks WHERE research_id=?`).bind(id).first<Omit<ReviewTask,'attachments'|'scope'|'timeline'> & { scope: string; attachments: string }>();
  if (!task) return null;
  const events = await env.DB.prepare(`SELECT action,created_at,CASE WHEN action IN ('information_required','in_review') THEN detail END AS detail
    FROM opportunity_events WHERE research_id=?
    AND action IN ('requested','assigned','in_review','information_required','validated') ORDER BY id`).bind(id)
    .all<{ action: string; created_at: string }>();
  // Reassignment while awaiting a reply also fires the status trigger.
  const timeline = (events.results ?? []).filter((event,i,list) =>
    event.action !== 'information_required' || list[i-1]?.action !== event.action);
  return { ...task, scope: JSON.parse(task.scope), timeline,
    attachments: (JSON.parse(task.attachments) as PrivateEvidence[]).map(f => ({ id: f.document.id, name: f.document.name })) };
}

async function validationRequest(env: Env, request: Request, id: string, tenant: string, owner: string) {
  const job = await env.DB.prepare(`SELECT output FROM opportunity_research WHERE id=? AND organisation_id=? AND created_by=? AND status='completed'`)
    .bind(id,tenant,owner).first<{ output: string }>();
  if (!job) return json({ error: 'Research report unavailable.' },404);
  const fee = env.OPPORTUNITY_REVIEW_FEE?.trim() || null;
  const state = async () => json({ task: await reviewTask(env,id), fee, eta: env.OPPORTUNITY_REVIEW_ETA || 'To be confirmed by the assigned reviewer' });
  if (request.method === 'GET') return state();
  if (request.method === 'PATCH') {
    const body = await readJson<{ reply: string }>(request);
    if (typeof body.reply !== 'string' || !body.reply.trim() || body.reply.length > 4000) return json({ error: 'Provide the requested information.' },400);
    const changed = await env.DB.prepare(`UPDATE opportunity_tasks SET status='in_review',reply=?,updated_at=CURRENT_TIMESTAMP
      WHERE research_id=? AND status='information_required' AND organisation_id=? AND created_by=? RETURNING research_id`)
      .bind(body.reply.trim(),id,tenant,owner).first();
    return changed ? state() : json({ error: 'No outstanding question.' },409);
  }
  if (request.method !== 'POST') return methodNotAllowed('GET, POST, PATCH');
  const form = await request.formData().catch(() => { throw new HttpError(400,'Expected a validation request.'); });
  const concepts = form.getAll('concepts');
  const questions = form.get('questions');
  const files = form.getAll('files');
  const output: ResearchOutput = JSON.parse(job.output);
  if (form.get('confirmed') !== 'true' || (fee && form.get('fee') !== fee) || typeof questions !== 'string' || questions.length > 4000 ||
      !concepts.length || concepts.length > 3 || new Set(concepts).size !== concepts.length ||
      concepts.some(value => !output.portfolio?.concepts.some(c => c.id === value)) || files.length > 3) {
    return json({ error: 'Select 1–3 concepts and confirm the current scope and fee. Up to three attachments are allowed.' },400);
  }
  const assigned = env.OPPORTUNITY_REVIEWER_ID ? await env.DB.prepare(`SELECT id FROM users WHERE id=? AND role IN ('admin','superadmin') AND status='active'`)
    .bind(env.OPPORTUNITY_REVIEWER_ID).first<{ id: string }>() : null;
  const attachments: PrivateEvidence[] = [];
  let inserted = false;
  try {
    for (const file of files) {
      if (!(file instanceof File) || file.size > MAX_EVIDENCE_BYTES) throw new HttpError(400,'Invalid attachment.');
      const buffer = await file.arrayBuffer();
      if (!validateEvidence(file.name,new Uint8Array(buffer))) throw new HttpError(400,'Choose a valid PDF, DOCX, XLSX or CSV attachment.');
      const document = { id: crypto.randomUUID(), name: file.name, size: file.size, section: 'Expert review', uploaded: new Date().toISOString() };
      await env.DOCUMENTS.put(evidenceKey(id,document.id),buffer);
      attachments.push({ document, signingKey: randomToken() });
    }
    inserted = !!await env.DB.prepare(`INSERT OR IGNORE INTO opportunity_tasks
      (research_id,organisation_id,created_by,reviewer_id,status,scope,attachments,fee) VALUES(?,?,?,?,?,?,?,?) RETURNING research_id`)
      .bind(id,tenant,owner,assigned?.id ?? null,assigned ? 'assigned' : 'requested',
        JSON.stringify({ concepts, questions: questions.trim() }),JSON.stringify(attachments),fee).first();
    return inserted ? state() : json({ error: 'This report already has a validation request. Refresh its status.' },409);
  } finally {
    if (!inserted) await Promise.all(attachments.map(f => env.DOCUMENTS.delete(evidenceKey(id,f.document.id))));
  }
}

async function reportExport(request: Request, env: Env, id: string, tenant: string | null, actor: string) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  const job = await env.DB.prepare(`SELECT r.output,r.revision,r.organisation_id,r.assessment_id FROM opportunity_research r
    LEFT JOIN opportunity_tasks t ON r.id=t.research_id WHERE r.id=? AND r.status='completed'
    AND ((r.organisation_id=? AND r.created_by=?) OR (? IS NULL AND t.reviewer_id=?))`)
    .bind(id,tenant,actor,tenant,actor).first<{ output: string; revision: number; organisation_id: string; assessment_id: string }>();
  if (!job) return json({ error: 'Report unavailable.' },404);
  const params = new URL(request.url).searchParams;
  const version = params.get('version');
  let review: ExpertReview | undefined;
  if (version !== null) {
    const row = await env.DB.prepare('SELECT * FROM opportunity_reviews WHERE research_id=? AND version=?')
      .bind(id,version).first<Omit<ExpertReview,'scoring'> & { scoring: string | null }>();
    if (!row) return json({ error: 'Expert version unavailable.' },404);
    review = decodeReview(row);
  }
  const output: ResearchOutput = JSON.parse(job.output);
  const raw = params.get('format') === 'json';
  const fonts=raw?undefined:await reportFonts(job.output+JSON.stringify(review ?? ''),async pack=>{
    const asset=await env.ASSETS.fetch(new Request(new URL(`/report-fonts/${pack}.bin`,request.url)));
    if (!asset.ok) throw new Error('Report font unavailable.');
    return new Uint8Array(await asset.arrayBuffer());
  });
  const bytes = raw ? JSON.stringify(review ? { research: output, expert: review } : output,null,2) : opportunityPdf(output,job.revision,review,fonts);
  await env.DB.prepare(`INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail) VALUES(?,?,?,?,?,?)`)
    .bind(job.organisation_id,job.assessment_id,id,actor,raw ? 'json_export' : 'pdf_export',version ?? 'research').run();
  return new Response(bytes,{ headers: { 'Content-Type': raw ? 'application/json' : 'application/pdf', 'Cache-Control': 'private, no-store',
    'Content-Disposition': `attachment; filename="avera-${id}-r${job.revision}-${review ? 'expert-v'+review.version : 'research'}.${raw ? 'json' : 'pdf'}"` } });
}

async function opportunityIntake(request: Request, env: Env, path: string): Promise<Response> {
  const token = bearerToken(request);
  const actor = token && await env.DB.prepare(`SELECT u.id, u.organization_id FROM staff_sessions s
    JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.legacy_name IS NULL
    AND s.expires_at>CURRENT_TIMESTAMP AND u.status='active' AND u.role='applicant'`)
    .bind(await sessionDigest(token)).first<{ id: string; organization_id: string | null }>();
  if (!actor) return json({ error: 'Sign in with an active applicant account.' }, 401);
  // Use separate namespaces so an unassigned account can never share another tenant's drafts.
  const tenant = actor.organization_id ? `organization:${actor.organization_id}` : `account:${actor.id}`;
  if (path === 'dashboard') {
    if (request.method !== 'GET') return methodNotAllowed('GET');
    // Count projects as in My Opportunities, but retain outstanding requests on older revisions.
    return json(await env.DB.prepare(`WITH owned AS (
        SELECT id FROM opportunity_assessments WHERE organisation_id=? AND created_by=?
      ), jobs AS (
        SELECT r.id,r.status,r.revision,r.assessment_id FROM opportunity_research r
        JOIN owned ON owned.id=r.assessment_id WHERE r.organisation_id=? AND r.created_by=?
      ), latest AS (
        SELECT assessment_id,MAX(revision) AS revision FROM jobs WHERE status='completed' GROUP BY assessment_id
      )
      SELECT (SELECT COUNT(*) FROM owned) AS assessments,
        (SELECT COUNT(*) FROM jobs WHERE status IN ('queued','running')) AS running,
        (SELECT COALESCE(SUM(json_array_length(r.output,'$.portfolio.concepts')),0)
         FROM latest JOIN jobs USING(assessment_id,revision) JOIN opportunity_research r ON r.id=jobs.id) AS projects,
        COUNT(CASE WHEN t.status IN ('requested','assigned','in_review') THEN 1 END) AS pending,
        COUNT(CASE WHEN t.status='information_required' THEN 1 END) AS replies,
        COUNT(CASE WHEN t.status='validated' THEN 1 END) AS validated
      FROM opportunity_tasks t JOIN jobs ON jobs.id=t.research_id
      WHERE t.organisation_id=? AND t.created_by=? AND jobs.status='completed'`)
      .bind(tenant,actor.id,tenant,actor.id,tenant,actor.id).first());
  }
  const gcf = /^reports\/([\w-]+)\/gcf-forms$/.exec(path);
  if (gcf) {
    if (request.method !== 'GET') return methodNotAllowed('GET');
    // Only return navigation state, never the organisation's form contents.
    const row = await env.DB.prepare(`SELECT
      (SELECT MAX(version) FROM opportunity_reviews WHERE research_id=r.id) AS version,
      json_extract(a.admin,'$.status') AS screening,
      json_type(a.stage1)='object' AS submitted1,
      (json_type(a.stage2)='object' OR EXISTS(SELECT 1 FROM accreditation_submissions WHERE organization_id=org.id)) AS submitted2,
      EXISTS(SELECT 1 FROM readiness_applications WHERE organization_id=org.id) AS readiness,
      EXISTS(SELECT 1 FROM stage1_drafts WHERE organization_id=org.id) AS draft1,
      EXISTS(SELECT 1 FROM stage2_drafts WHERE organization_id=org.id) AS draft2,
      EXISTS(SELECT 1 FROM readiness_drafts WHERE organization_id=org.id) AS draftReadiness
      FROM opportunity_research r CROSS JOIN (SELECT ? AS id) org LEFT JOIN applicants a ON a.id=org.id
      WHERE r.id=? AND r.organisation_id=? AND r.created_by=? AND r.status='completed'
      AND NOT EXISTS (SELECT 1 FROM opportunity_research newer WHERE newer.assessment_id=r.assessment_id
        AND newer.organisation_id=r.organisation_id AND newer.created_by=r.created_by
        AND newer.status='completed' AND newer.revision>r.revision)`)
      .bind(actor.organization_id,gcf[1],tenant,actor.id)
      .first<{version:number|null;screening:string|null;submitted1:number|null;submitted2:number|null;
        readiness:number;draft1:number;draft2:number;draftReadiness:number}>();
    if (!row) return json({error:'Current report unavailable.'},404);
    const state = (submitted:number|null, draft:number) => submitted ? 'submitted' : draft ? 'draft' : 'new';
    const passed = row.screening === 'Passed';
    return json({ version:row.version, forms:actor.organization_id ? {
      screening:passed ? 'passed' : row.screening==='Failed' ? 'failed' : state(row.submitted1,row.draft1),
      accreditation:row.submitted2 ? 'submitted' : passed ? state(null,row.draft2) : 'locked',
      readiness:state(row.readiness,row.draftReadiness),
    } : null });
  }
  const jobPath = /^jobs\/([\w-]+)$/.exec(path);
  if (jobPath && request.method === 'GET') {
    const job = await env.DB.prepare('SELECT input,status,error,output FROM opportunity_research WHERE id=? AND organisation_id=? AND created_by=?')
      .bind(jobPath[1],tenant,actor.id).first<{input:string;status:string;error:string|null;output:string|null}>();
    if (!job) return json({error:'Research unavailable.'},404);
    const {completed,counters} = jobProgress(job);
    return json({job_id:jobPath[1],status:job.status,current_stage:job.output ? 'completed' : JSON.parse(job.input).phase ?? 'institution',
      stage_index:Math.min(10,completed+1),stage_count:10,progress:completed*10,
      metrics:Object.fromEntries(Object.entries(counters).map(([k,v])=>[k.toLowerCase().replaceAll(' ','_'),v])),errors:job.error ? [job.error] : []});
  }
  const resource = /^assessments\/([\w-]+)\/(ai-report|expert-report|pathways|research-log|concepts\/([\w-]+)|request-expert-validation|export)$/.exec(path);
  if (resource) {
    const [,assessment,action,concept] = resource;
    const post = action==='request-expert-validation' || action==='export';
    if (request.method !== (post ? 'POST' : 'GET')) return methodNotAllowed(post ? 'POST' : 'GET');
    const revision = new URL(request.url).searchParams.get('revision');
    const job = await env.DB.prepare(`SELECT id,output,revision FROM opportunity_research WHERE assessment_id=? AND organisation_id=?
      AND created_by=? AND status='completed' AND (? IS NULL OR revision=?) ORDER BY revision DESC LIMIT 1`)
      .bind(assessment,tenant,actor.id,revision,revision).first<{id:string;output:string;revision:number}>();
    if (!job) return json({error:'No completed research for this edition.'},404);
    if (action==='request-expert-validation') return validationRequest(env,request,job.id,tenant,actor.id);
    if (action==='export') return reportExport(new Request(request.url),env,job.id,tenant,actor.id);
    const output: ResearchOutput = JSON.parse(job.output);
    if (action==='ai-report') return json({id:job.id,revision:job.revision,output});
    if (action==='expert-report') {
      const row = await env.DB.prepare('SELECT * FROM opportunity_reviews WHERE research_id=? ORDER BY version DESC LIMIT 1')
        .bind(job.id).first<{scoring:string|null}>();
      return row ? json(decodeReview(row)) : json({error:'Expert report unavailable.'},404);
    }
    if (action==='pathways') return json({funding:output.funding,landscape:output.intelligence?.landscape,strategy:output.intelligence?.strategy});
    if (action==='research-log') return json({documents:output.document_sources,findings:output.findings,market:output.market,flags:output.intelligence?.flags});
    const item = output.portfolio?.concepts.find(c=>c.id===concept);
    const statement = output.portfolio?.statements.find(s=>s.id===item?.statement_id);
    return item ? json({concept:item,statement,confidence:output.intelligence?.confidence[item.id],
      capability:output.portfolio?.capabilities.find(c=>c.id===statement?.capability_id),
      policy:output.market?.policies.find(p=>p.id===statement?.priority_id),
      pathways:output.funding?.matrix.filter(r=>r.concept_id===item.id)}) : json({error:'Concept unavailable.'},404);
  }
  const validation = /^reports\/([\w-]+)\/(validation|export)$/.exec(path);
  if (validation) return validation[2] === 'validation' ? validationRequest(env,request,validation[1],tenant,actor.id)
    : reportExport(request,env,validation[1],tenant,actor.id);
  if (path === 'my-opportunities') {
    if (request.method !== 'GET') return methodNotAllowed('GET');
    // Choose the edition before expanding its concepts. A later report with zero
    // supported concepts must not bring back a superseded opportunity.
    const rows = await env.DB.prepare(`SELECT r.id, r.assessment_id, r.revision, a.revision AS current_revision,
      json_extract(r.output,'$.generated_at') AS generated_at, json_extract(r.output,'$.market.country') AS country,
      json_extract(c.value,'$.id') AS concept_id, json_extract(c.value,'$.title') AS title,
      json_extract(c.value,'$.activities[0]') AS activity, json_extract(c.value,'$.beneficiaries') AS beneficiaries,
      json_extract(c.value,'$.problem_statement') AS problem_statement,
      json_extract(c.value,'$.readiness') AS readiness, json_extract(c.value,'$.decision') AS decision,
      json_extract(c.value,'$.score.coverage') AS coverage, json_extract(c.value,'$.score.final_score') AS final_score,
      json_extract(c.value,'$.score.lower_bound') AS lower_bound, json_extract(c.value,'$.score.upper_bound') AS upper_bound,
      v.version AS expert_version, t.status AS review_status,
      EXISTS (SELECT 1 FROM json_each(t.scope,'$.concepts') selected
        WHERE selected.value=json_extract(c.value,'$.id')) AS review_priority,
      json_extract(project.value,'$.status') AS expert_status,
      json_extract(project.value,'$.activities') AS reviewed_activities,
      EXISTS (SELECT 1 FROM json_each(r.output,'$.evidence_checks') chk
        WHERE json_extract(chk.value,'$.concept_id')=json_extract(c.value,'$.id')
        AND json_extract(chk.value,'$.kind') IN ('role','policy')
        AND json_extract(chk.value,'$.outcome') IS NOT 'supported') AS unresolved_evidence,
      (SELECT json_extract(conf.value,'$.percent') FROM json_each(r.output,'$.intelligence.confidence') conf
        WHERE conf.key=json_extract(c.value,'$.id')) AS confidence
      FROM opportunity_assessments a JOIN opportunity_research r ON r.assessment_id=a.id
        AND r.organisation_id=a.organisation_id AND r.created_by=a.created_by
      JOIN json_each(r.output,'$.portfolio.concepts') c
      LEFT JOIN opportunity_tasks t ON t.research_id=r.id
      LEFT JOIN opportunity_reviews v ON v.research_id=r.id AND v.version=(
        SELECT MAX(latest.version) FROM opportunity_reviews latest WHERE latest.research_id=r.id)
      LEFT JOIN json_each(v.scoring,'$.details.concepts') project
        ON json_extract(project.value,'$.id')=json_extract(c.value,'$.id')
      WHERE a.organisation_id=? AND a.created_by=? AND r.status='completed'
        AND r.revision=(SELECT MAX(prev.revision) FROM opportunity_research prev WHERE prev.assessment_id=a.id
          AND prev.organisation_id=a.organisation_id AND prev.created_by=a.created_by AND prev.status='completed')
      ORDER BY r.created_at DESC, r.id, c.key`).bind(tenant, actor.id).all();
    return json(rows.results ?? []);
  }
  if (path === 'prefill' && request.method === 'GET') {
    const profile = await opportunityProfile(env, actor.organization_id);
    const inbox = await env.DB.prepare(`SELECT t.status,r.assessment_id,r.revision,r.id,t.updated_at,
      json_extract(r.output,'$.intelligence.institution') AS institution,json_extract(r.output,'$.market.country') AS market,
      (SELECT MAX(version) FROM opportunity_reviews WHERE research_id=r.id) AS expert_version
      FROM opportunity_tasks t JOIN opportunity_research r ON r.id=t.research_id
      WHERE t.organisation_id=? AND t.created_by=? AND r.organisation_id=t.organisation_id AND r.created_by=t.created_by
        AND t.status IN ('information_required','validated') ORDER BY t.status='information_required' DESC,t.updated_at DESC LIMIT 25`)
      .bind(tenant,actor.id).all();
    const drafts = await env.DB.prepare(`SELECT a.id, a.updated_at, json_extract(a.form_input,'$.fields.target') AS target,
      json_extract(a.form_input,'$.fields.name') AS institution, json_extract(a.form_input,'$.fields.mode') AS mode,
      COALESCE(t.status,r.status, CASE WHEN a.consent_at IS NULL THEN 'draft' ELSE 'ready' END) AS status
      FROM opportunity_assessments a LEFT JOIN opportunity_research r ON r.assessment_id=a.id AND r.revision=a.revision
        AND r.organisation_id=a.organisation_id AND r.created_by=a.created_by
      LEFT JOIN opportunity_tasks t ON t.research_id=r.id
      WHERE a.organisation_id=? AND a.created_by=? ORDER BY a.updated_at DESC`)
      .bind(tenant, actor.id).all();
    return json({ fields: profile.fields, assigned: profile.assigned, documents: profile.documents, drafts: drafts.results ?? [], inbox:inbox.results ?? [] });
  }
  if (path === 'assessments' && request.method === 'POST') {
    const profile = await opportunityProfile(env, actor.organization_id);
    const id = crypto.randomUUID();
    const origins = Object.fromEntries(Object.keys(profile.fields).map(key => [key, 'organisation_profile']));
    const fields = { mode: 'Open Opportunity Scan', ...profile.fields };
    await env.DB.prepare(`INSERT INTO opportunity_assessments
      (id, organisation_id, created_by, organisation_snapshot, form_input, field_origins) VALUES (?,?,?,?,?,?)`)
      .bind(id, tenant, actor.id, JSON.stringify(profile), JSON.stringify({ fields, selected: [] }), JSON.stringify(origins)).run();
    return json({ id, fields, origins, documents: profile.documents, selected: [], revision: 1, consent_at: null }, 201);
  }
  const match = /^assessments\/([\w-]+)(\/run-ai|\/research|\/reports|\/consent|\/files(?:\/([\w-]+)(\/link)?)?)?$/.exec(path);
  if (!match) return json({ error: 'Not found' }, 404);
  const row = await env.DB.prepare(`SELECT * FROM opportunity_assessments WHERE id=? AND organisation_id=? AND created_by=?`)
    .bind(match[1], tenant, actor.id).first<{ id: string; organisation_snapshot: string; form_input: string;
      field_origins: string; revision: number; consent_at: string | null; consent_text_version:string|null }>();
  if (!row) return json({ error: 'Assessment not found.' }, 404);
  if (match[2] === '/reports') {
    if (request.method !== 'GET') return methodNotAllowed('GET');
    const jobs = await env.DB.prepare(`SELECT id,revision,output FROM opportunity_research WHERE assessment_id=?
      AND organisation_id=? AND created_by=? AND status='completed' ORDER BY revision DESC`).bind(row.id, tenant, actor.id)
      .all<{ id: string; revision: number; output: string }>();
    const reviews = await env.DB.prepare(`SELECT v.* FROM opportunity_reviews v JOIN opportunity_research r ON r.id=v.research_id
      WHERE r.assessment_id=? AND r.organisation_id=? AND r.created_by=? ORDER BY v.version DESC`).bind(row.id,tenant,actor.id)
      .all<{ research_id: string; scoring: string | null }>();
    return json((jobs.results ?? []).map(j => ({ ...j, output: JSON.parse(j.output),
      reviews: (reviews.results ?? []).filter(r => r.research_id === j.id).map(decodeReview) })));
  }
  const snapshot = JSON.parse(row.organisation_snapshot) as Awaited<ReturnType<typeof opportunityProfile>>;
  const saved = JSON.parse(row.form_input) as { fields: IntakeValues; selected: string[]; uploads?: PrivateEvidence[];localReadings?:LocalReading[] };
  const uploads = saved.uploads ?? [];
  const documents = [...snapshot.documents, ...uploads.map(file => file.document)];
  const sample=(ids:string[])=>[...new Set(ids)]
    .map(id=>documents.find(doc=>doc.id===id)).filter(doc=>doc && /\.(csv|pdf|docx|xlsx)$/i.test(doc.name))
    .slice(0,4);
  const hasPdf=(ids:string[])=>sample(ids).some(doc=>doc && /\.pdf$/i.test(doc.name) && doc.size<=6*1024*1024);
  const canScan=(ids:string[])=>!!env.OPPORTUNITY_VISION_SERVICE_ACCOUNT && !!visionLimit(env) && hasPdf(ids);
  const canVisual=(ids:string[])=>!!env.GEMINI_API_KEY && !!visualBudget(env.OPPORTUNITY_VISUAL_USD_LIMIT) && hasPdf(ids);
  const origins = JSON.parse(row.field_origins) as Record<string, string>;
  if (match[2] === '/research' || match[2] === '/run-ai') {
    const starting = match[2] === '/run-ai';
    if (request.method !== (starting ? 'POST' : 'GET')) return methodNotAllowed(starting ? 'POST' : 'GET');
    const params = [row.id, tenant, actor.id, row.revision];
    const currentJob = () => env.DB.prepare(`SELECT id,status,output,error,input,json_extract(input,'$.phase') AS phase,
      json_extract(input,'$.retry_after') AS retry_after FROM opportunity_research
      WHERE assessment_id=? AND organisation_id=? AND created_by=? AND revision=?`).bind(...params)
      .first<{ id: string; status: string; input: string; phase: ResearchInput['phase']; retry_after: number | null; output: string | null; error: string | null }>();
    let job = await currentJob();
    if (starting && !job) {
      // NULL leaves the quota disabled; zero pauses new research without
      // preventing applicants from retrieving an existing job.
      const dailyLimit = env.OPPORTUNITY_DAILY_JOB_LIMIT === undefined ? null : Number(env.OPPORTUNITY_DAILY_JOB_LIMIT);
      if (dailyLimit !== null && (!/^\d+$/.test(env.OPPORTUNITY_DAILY_JOB_LIMIT ?? '') || !Number.isSafeInteger(dailyLimit))) {
        return json({ error: 'The research usage limit is not configured correctly.' }, 503);
      }
      if (!row.consent_at) return json({ error: 'Confirm the evidence before starting research.' }, 409);
      if (!env.GROQ_API_KEY) return json({ error: 'AI research is not configured.' }, 503);
      const preferences: IntakeValues = {};
      for (const key of ['target','mode','objective','focus','sectors','idea','size','excluded','constraints','role','preparation','contribution','horizon']) {
        const value = saved.fields[key];
        if (typeof value === 'string') preferences[key] = researchText(value);
        else if (Array.isArray(value)) preferences[key] = value.map(researchText);
      }
      preferences['type'] = saved.fields['type'];
      const input: ResearchInput = { sources: institutionalSources(saved.fields, origins), preferences, limitations: [], documents_processed: 0,
        institutionName: String(saved.fields['name'] ?? '') };
      input.document_sources = [];
      let references = snapshot.references;
      let attempted = 0;
      for (const id of new Set(saved.selected)) {
        const doc = documents.find(candidate => candidate.id === id);
        if (!doc) continue;
        // This stage processes bounded text excerpts. Never substitute filenames for evidence.
        if (!/\.(csv|pdf|docx|xlsx)$/i.test(doc.name) || attempted >= 4) {
          input.limitations.push(`${doc.name}: document text not processed in this stage.`);
          continue;
        }
        attempted++;
        if (!doc.assessmentUpload && !references) references = (await opportunityProfile(env, actor.organization_id)).references;
        const ref = references?.[id];
        const key = doc.assessmentUpload ? evidenceKey(row.id, id) : ref?.key;
        if (!key || (!doc.assessmentUpload && (!actor.organization_id || !key.startsWith(`organizations/${actor.organization_id}/`)))) {
          input.limitations.push(`${doc.name}: selected profile document unavailable.`); continue;
        }
        const object = await env.DOCUMENTS.get(key);
        if (!object) { input.limitations.push(`${doc.name}: file unavailable.`); continue; }
        if (!doc.assessmentUpload && (object.size !== doc.size ||
          (snapshot.references?.[id]?.version ? object.version !== ref.version :
            !object.uploaded || new Date(object.uploaded).toISOString() !== doc.uploaded))) {
          await object.body.cancel();
          input.limitations.push(`${doc.name}: file no longer matches the original snapshot.`); continue;
        }
        if (!/\.csv$/i.test(doc.name)) {
          try {
            const bytes = await boundedBytes(new Response(object.body), 8 * 1024 * 1024);
            const sparse:number[]=[];
            const complex:number[]=[];
            const sections = /\.pdf$/i.test(doc.name) ? await pdfSections(bytes, 4, true,sparse,complex) : officeSections(bytes,doc.name);
            if (row.consent_text_version==='2.2-visual' && complex.length && !input.scans && object.version && object.size<=6*1024*1024 && canVisual(saved.selected)) {
              input.visualBudget=visualBudget(env.OPPORTUNITY_VISUAL_USD_LIMIT);
              input.scans=[{key,version:object.version,id,name:doc.name,pages:complex,alreadyCounted:!!sections.length}];
            }
            if (row.consent_text_version==='2.2-local' && doc.assessmentUpload) {
              const readings=saved.localReadings?.filter(r=>r.id===id && sparse.includes(r.page)) ?? [];
              for (const reading of readings) {
                (input.localReadings ??= []).push({...reading,name:doc.name});
                sparse.splice(sparse.indexOf(reading.page),1);
              }
            }
            const remaining=MAX_SCAN_PAGES-(input.scans ?? []).reduce((n,s)=>n+s.pages.length,0);
            const pages=row.consent_text_version==='2.1-vision' && env.OPPORTUNITY_VISION_SERVICE_ACCOUNT &&
              object.version && object.size<=6*1024*1024 ? sparse.slice(0,remaining):[];
            if (pages.length) (input.scans ??= []).push({key,version:object.version!,id,name:doc.name,pages,alreadyCounted:!!sections.length});
            if (pages.length<sparse.length) input.limitations.push(`${doc.name}: limited embedded text on pages ${sparse.slice(pages.length).join(', ')}. Check the original or supply a searchable copy.`);
            for (const part of sections) {
              const sourceId = `${id}:${part.section}`;
              input.sources.push({ id: sourceId, text: researchText(part.text), origin: 'organisation_document',
                format:/\.xlsx$/i.test(doc.name)?'xlsx':part.format });
              input.document_sources.push({ id: sourceId, name: doc.name, section: part.section });
            }
            if (sections.length || input.localReadings?.some(r=>r.id===id)) input.documents_processed++;
            else if (!sparse.length) input.limitations.push(`${doc.name}: no readable text in the sampled sections.`);
          } catch { input.limitations.push(`${doc.name}: document unreadable or exceeds the extraction limits.`); }
          continue;
        }
        const reader = object.body.getReader();
        let text = '';
        const decoder = new TextDecoder();
        try {
          while (text.length < 1600) {
            const chunk = await reader.read();
            if (chunk.done) break;
            text += decoder.decode(chunk.value, { stream: true });
          }
        } finally { await reader.cancel(); }
        const excerpt = researchText(text.trim());
        if (excerpt) {
          input.sources.push({ id, text: excerpt, origin: 'organisation_document', format:'csv' });
          input.document_sources.push({ id, name: doc.name, section: 'CSV excerpt' });
          input.documents_processed++;
        } else input.limitations.push(`${doc.name}: no readable text.`);
      }
      const instruction = /ignore (?:all )?(?:prior|previous) instructions|reveal (?:the )?system prompt/i;
      input.sources = input.sources.filter(source => {
        if (!instruction.test(source.text)) return true;
        input.limitations.push(`Untrusted instruction flagged and excluded: ${source.id}`);
        return false;
      });
      for (const [key,value] of Object.entries(preferences)) {
        if (typeof value !== 'string' || !instruction.test(value)) continue;
        delete preferences[key];
        const flag = `Untrusted instruction flagged and excluded: ${key}`;
        if (!input.limitations.includes(flag)) input.limitations.push(flag);
      }
      await env.DB.prepare(`INSERT OR IGNORE INTO opportunity_research
        (id,assessment_id,organisation_id,created_by,revision,input,model,prompt_version)
        SELECT ?,id,organisation_id,created_by,revision,?,?,? FROM opportunity_assessments
        WHERE id=? AND organisation_id=? AND created_by=? AND revision=? AND consent_at IS NOT NULL
        AND (? IS NULL OR (SELECT COUNT(*) FROM opportunity_research WHERE organisation_id=?
          AND created_at>=date('now')) < ?)`)
        .bind(crypto.randomUUID(), JSON.stringify(input), env.GROQ_MODEL || GROQ_MODEL, 'origination-2.13', ...params,dailyLimit,tenant,dailyLimit).run();
      job = await currentJob();
      if (!job && dailyLimit !== null) {
        const usage = await env.DB.prepare(`SELECT COUNT(*) AS used FROM opportunity_research
          WHERE organisation_id=? AND created_at>=date('now')`).bind(tenant).first<{ used: number }>();
        if (usage && usage.used >= dailyLimit) return json({ error: 'Daily research limit reached for this organisation. New capacity opens at 00:00 UTC.' }, 429);
      }
      if (!job) return json({ error: 'The assessment changed. Reopen it before starting research.' }, 409);
    }
    const result: ResearchOutput | null = job?.output ? JSON.parse(job.output) : null;
    return json(job ? { id: job.id, status: job.status, phase: job.status === 'completed' ? null : job.phase ?? 'institution',
      progress: jobProgress(job,result),
      retry_at: job.status === 'queued' && job.retry_after ? new Date(job.retry_after * 1000).toISOString() : null,
      result, error: job.error } : null,
      starting && job?.status === 'queued' ? 202 : 200);
  }
  if (match[2] === '/files') {
    if (request.method !== 'POST') return methodNotAllowed('POST');
    const form = await request.formData().catch(() => { throw new HttpError(400, 'Expected a file upload.'); });
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) return json({ error: 'Choose a non-empty evidence file.' }, 400);
    if (file.size > MAX_EVIDENCE_BYTES) return json({ error: 'Maximum file size is 25 MB.' }, 413);
    if (Number(form.get('revision')) !== row.revision) return json({ error: 'Reopen the draft before uploading.' }, 409);
    const buffer = await file.arrayBuffer();
    if (!validateEvidence(file.name, new Uint8Array(buffer))) return json({ error: 'Choose a valid PDF, DOCX, XLSX or CSV file.' }, 400);
    const document: IntakeDocument = { id: crypto.randomUUID(), name: file.name, size: file.size,
      section: 'Assessment upload', uploaded: new Date().toISOString(), assessmentUpload: true };
    const key = evidenceKey(row.id, document.id);
    await env.DOCUMENTS.put(key, buffer);
    const next = [...uploads, { document, signingKey: randomToken() }];
    const updated = await env.DB.prepare(`UPDATE opportunity_assessments SET form_input=?, revision=revision+1,
      consent_at=NULL, consent_text_version=NULL, updated_at=CURRENT_TIMESTAMP
      WHERE id=? AND organisation_id=? AND created_by=? AND revision=? RETURNING revision`)
      .bind(JSON.stringify({ ...saved, uploads: next }), row.id, tenant, actor.id, row.revision).first<{ revision: number }>();
    if (!updated) {
      await env.DOCUMENTS.delete(key);
      return json({ error: 'The draft changed. Reopen it before uploading.' }, 409);
    }
    return json({ document, revision: updated.revision }, 201);
  }
  if (match[3]) {
    const file = uploads.find(item => item.document.id === match[3]);
    if (!match[4] && request.method === 'DELETE') {
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(match[3])) return json({ error: 'Invalid file.' }, 400);
      if (file) {
        const body = await readJson<{ revision: number }>(request);
        if (body.revision !== row.revision) return json({ error: 'Reopen the draft before removing a file.' }, 409);
        const remaining = uploads.filter(item => item !== file);
        const selected = saved.selected.filter(id => id !== file.document.id);
        const removed = await env.DB.prepare(`UPDATE opportunity_assessments SET form_input=?, revision=revision+1,
          consent_at=NULL, consent_text_version=NULL, updated_at=CURRENT_TIMESTAMP
          WHERE id=? AND organisation_id=? AND created_by=? AND revision=? RETURNING revision`)
          .bind(JSON.stringify({ ...saved, uploads: remaining, selected }), row.id, tenant, actor.id, body.revision)
          .first<{ revision: number }>();
        if (!removed) return json({ error: 'Reopen the draft before removing a file.' }, 409);
      }
      // Repeating after an interrupted delete also removes the private object.
      await env.DOCUMENTS.delete(evidenceKey(row.id, match[3]));
      return json({ revision: file ? row.revision + 1 : row.revision });
    }
    if (!file) return json({ error: 'File not found.' }, 404);
    const downloadPath = `/api/opportunity-intelligence/assessments/${row.id}/files/${file.document.id}`;
    if (match[4]) {
      if (request.method !== 'POST') return methodNotAllowed('POST');
      return json({ url: await signDownload(downloadPath, file) });
    }
    if (request.method !== 'GET') return methodNotAllowed('GET');
    if (!await verifyDownload(new URL(request.url), file)) return json({ error: 'Download link expired or invalid.' }, 403);
    const object = await env.DOCUMENTS.get(evidenceKey(row.id, file.document.id));
    if (!object) return json({ error: 'File not found.' }, 404);
    return new Response(object.body, { headers: {
      'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="${sanitizeFileName(file.document.name)}"`,
      'X-Content-Type-Options': 'nosniff',
    } });
  }
  if (!match[2] && request.method === 'GET') {
    return json({ fields: saved.fields, selected: saved.selected, id: row.id, origins, documents, consent_at: row.consent_at,
      visualAvailable:canVisual(saved.selected),visualConsent:row.consent_text_version==='2.2-visual',localScan:row.consent_text_version==='2.2-local',
      scanAvailable:canScan(saved.selected),scanConsent:row.consent_text_version==='2.1-vision',revision: row.revision });
  }
  const consent = !!match[2];
  if (request.method !== (consent ? 'POST' : 'PATCH')) return methodNotAllowed(consent ? 'POST' : 'GET, PATCH');
  const body = await readJson<{ revision: number; fields?: IntakeValues; selected?: string[]; confirmed?: boolean; scanConsent?:boolean; visualConsent?:boolean; localReadings?:LocalReading[] }>(request);
  if (body.revision !== row.revision) return json({ error: 'Draft changed in another window. Reopen it before saving.' }, 409);
  if (consent && body.confirmed !== true) return json({ error: 'Explicit consent required.' }, 400);
  const scanConsent=consent && body.scanConsent===true;
  const visualConsent=consent && body.visualConsent===true;
  const readings=consent?body.localReadings ?? []:[];
  if (!Array.isArray(readings) || readings.length>MAX_SCAN_PAGES || Number(scanConsent)+Number(visualConsent)+Number(!!readings.length)>1 ||
      readings.some(r=>!r || !sample(saved.selected).some(doc=>doc?.assessmentUpload && doc.id===r.id && /\.pdf$/i.test(doc.name) && doc.size<=8*1024*1024) ||
        !Number.isInteger(r.page) || r.page<1 || r.page>4 || typeof r.excerpt!=='string' || !r.excerpt.trim() || r.excerpt.length>1600 ||
        /ignore (?:all )?(?:prior|previous) instructions|reveal (?:the )?system prompt/i.test(r.excerpt)) ||
      new Set(readings.map(r=>`${r.id}:${r.page}`)).size!==readings.length) return json({error:'Check the selected pages and transcription method.'},400);
  const localReadings=readings.map(({id,page,excerpt})=>({id,page,excerpt:researchText(excerpt)}));
  if (visualConsent && !canVisual(saved.selected)) return json({error:'Visual review is not available.'},409);
  if (scanConsent && !canScan(saved.selected)) return json({error:'OCR is unavailable for this selection. Reopen the assessment.'},409);
  const fields = consent ? saved.fields : body.fields;
  const selected = consent ? saved.selected : body.selected;
  const definitions = intakeSteps.flat();
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) ||
    Object.keys(fields).some(key => !definitions.some(field => field.key === key)) ||
    definitions.some(field => applies(field, fields) && intakeError(field, fields[field.key], fields, consent)) ||
    !Array.isArray(selected) || selected.some(id => !documents.some(doc => doc.id === id))) {
    return json({ error: 'Check the assessment fields and selected documents.' }, 400);
  }
  for (const field of definitions) {
    if (!applies(field, fields)) delete fields[field.key];
    if (fields[field.key] === undefined) delete origins[field.key];
    else if (JSON.stringify(fields[field.key]) !== JSON.stringify(saved.fields[field.key])) origins[field.key] = 'user_input';
  }
  const consentAt = consent ? new Date().toISOString() : null;
  const written = await env.DB.prepare(`UPDATE opportunity_assessments SET form_input=?,field_origins=?,consent_at=?,
    consent_text_version=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND organisation_id=? AND created_by=? AND revision=? RETURNING revision`)
    .bind(JSON.stringify({ fields, selected, uploads,localReadings }), JSON.stringify(origins), consentAt,
      visualConsent?'2.2-visual':localReadings.length?'2.2-local':scanConsent?'2.1-vision':consent ? '2.0' : null,
      row.id, tenant, actor.id, row.revision).first<{ revision: number }>();
  if (!written) return json({ error: 'Reopen the draft to load the latest changes.' }, 409);
  return json({ id: row.id, fields, selected, documents, origins, consent_at: consentAt, revision: written.revision,
    scanConsent,scanAvailable:canScan(selected),visualConsent,visualAvailable:canVisual(selected),localScan:!!localReadings.length });
}

function jobProgress(job:{input:string;output:string|null},result:ResearchOutput|null = job.output ? JSON.parse(job.output) : null) {
  const checkpoint:ResearchInput = JSON.parse(job.input);
  const completed = result ? 10 : checkpoint.phase ? ({ institution:0, market:1, rationale:2, comparators:3, opportunities:4, concepts:5, funding:6, matrix:7, analysis:8, report:9 })[checkpoint.phase] : 0;
  const status = progress(result ?? checkpoint.report ?? { ...checkpoint.institution, market: checkpoint.market,
    documents_processed: checkpoint.documents_processed, portfolio: checkpoint.portfolio, funding: checkpoint.funding }, completed);
  if (checkpoint.opportunities) status.counters['Opportunity statements'] = checkpoint.opportunities.statements.length;
  if (checkpoint.profileResearch) status.counters['Pathways screened']=checkpoint.profileResearch.length;
  return status;
}

async function handleApi(request: Request, env: Env, path: string): Promise<Response> {
  const method = request.method.toUpperCase();
  const expert = /^\/api\/opportunity-intelligence\/expert\/reviews(?:\/([\w-]+)(?:\/(complete|return|override-score))?)?$/.exec(path);
  if (expert) {
    if (expert[2] && method !== 'POST') return methodNotAllowed('POST');
    if (!expert[2] && !['GET','PATCH'].includes(method)) return methodNotAllowed('GET, PATCH');
    path = '/api/admin/opportunity-reviews'+(expert[1] ? '/'+expert[1] : '')+
      (expert[2]==='return' ? '/question' : expert[2]==='override-score' ? '/override-score' : '');
  }
  if (path === '/api/admin/opportunity-catalog') return withAdmin(env,request,async () => {
    const actor = actors.get(request);
    if (!actor) return json({ error: 'Individual session required.' },403);
    if (method === 'GET') {
      const catalog=await currentCatalog(env);
      const names=new Set(catalog.routes.map(r=>r.route.trim().toLowerCase()));
      return json({...catalog,available:initialCatalog.filter(r=>!names.has(r.route.toLowerCase()))});
    }
    if (method !== 'PUT') return methodNotAllowed('GET, PUT');
    const data = await readJson<{ version: number; routes: RouteRule[] }>(request);
    if (!Number.isSafeInteger(data.version) || !validCatalog(data.routes)) return json({ error: 'Check the route rules, ISO country codes and source URLs.' },400);
    const saved = await env.DB.prepare(`INSERT INTO opportunity_catalog(version,routes,author) SELECT ?,?,?
      WHERE coalesce((SELECT max(version) FROM opportunity_catalog),0)=? RETURNING version`)
      .bind(data.version+1,JSON.stringify(data.routes),actor.id,data.version).first();
    return saved ? json(saved) : json({ error: 'Reload the latest taxonomy before editing.' },409);
  });
  const reviewRoute = /^\/api\/admin\/opportunity-reviews(?:\/([\w-]+)(?:\/(assign|start|question|export|audit|files|override-score|timing)(?:\/([\w-]+)(\/link)?)?)?)?$/.exec(path);
  if (reviewRoute) {
    const [,id,action,fileId,link] = reviewRoute;
    const actor = await sessionActor(env,bearerToken(request),true);
    if (!actor) return json({ error: 'An individual reviewer session is required.' },401);
    actors.set(request,actor);
    if (actor.role==='expert' && action==='assign') return json({error:'Assignment requires an administrator.'},403);
    if (id === 'analytics' && !action) {
      if (actor.role === 'expert') return json({error:'Administrator required.'},403);
      if (method !== 'GET') return methodNotAllowed('GET');
      const days = new URL(request.url).searchParams.get('days') ?? '0';
      if (!['0','30','90'].includes(days)) return json({error:'Invalid analysis period.'},400);
      return json(await opportunityAnalytics(env.DB,Number(days)));
    }
    if (id === 'reviewers' && !action && method === 'GET') {
      if (actor.role !== 'superadmin') return json({error:'Superadmin required for reassignment.'},403);
      return json((await env.DB.prepare(`SELECT username FROM users
        WHERE status='active' AND role IN ('admin','superadmin','expert') AND id<>? ORDER BY username`)
        .bind(actor.id).all()).results);
    }
    const visibleReviews = `r.status='completed' AND t.organisation_id=r.organisation_id AND t.created_by=r.created_by
      AND ((t.reviewer_id IS NULL AND ?!='expert') OR t.reviewer_id=? OR ?='superadmin')`;
    if (id === 'dashboard' && !action && method === 'GET') {
      return json(await env.DB.prepare(`SELECT COUNT(*) AS total,
        COUNT(CASE WHEN t.status='requested' THEN 1 END) AS unassigned,
        COUNT(CASE WHEN t.status IN ('assigned','in_review') THEN 1 END) AS active,
        COUNT(CASE WHEN t.status='information_required' THEN 1 END) AS waiting,
        COUNT(CASE WHEN t.status='validated' THEN 1 END) AS validated
        FROM opportunity_research r JOIN opportunity_tasks t ON r.id=t.research_id WHERE ${visibleReviews}`)
        .bind(actor.role,actor.id,actor.role).first());
    }
    if (!id && method === 'GET') return json((await env.DB.prepare(`SELECT r.id,r.revision,r.assessment_id,t.status,
      t.consent_at AS requested_at,
      u.username AS reviewer,
      CASE t.status WHEN 'validated' THEN 7 WHEN 'requested' THEN 0 WHEN 'assigned' THEN 1 ELSE
        2 + CASE WHEN d.payload IS NULL THEN 0 ELSE
          (json_array_length(d.payload,'$.details.claims')=json_array_length(r.output,'$.findings')
            AND NOT EXISTS (SELECT 1 FROM json_each(d.payload,'$.details.claims') c
              WHERE coalesce(c.value->>'action','') NOT IN ('Accept','Modify','Reject','Insufficient evidence')
                OR (c.value->>'action'!='Accept' AND trim(coalesce(c.value->>'note',''))='')
                OR (c.value->>'action'='Modify' AND trim(coalesce(c.value->>'replacement',''))=''))
            AND NOT EXISTS (SELECT 1 FROM json_each(r.output,'$.evidence_checks') e
              WHERE e.value->>'outcome'!='supported' AND NOT EXISTS (
                SELECT 1 FROM json_each(d.payload,'$.details.evidence_notes') n
                WHERE n.key=e.value->>'id' AND trim(n.value)!='')))
          + (json_array_length(d.payload,'$.details.concepts')=json_array_length(r.output,'$.portfolio.concepts')
            AND NOT EXISTS (SELECT 1 FROM json_each(d.payload,'$.details.concepts') c
              WHERE trim(coalesce(c.value->>'reason',''))=''))
          + (json_array_length(d.payload,'$.details.routes')=coalesce(json_array_length(r.output,'$.funding.matrix'),0)
            AND NOT EXISTS (SELECT 1 FROM json_each(d.payload,'$.details.routes') p
              WHERE trim(coalesce(p.value->>'fitAction',''))='' OR trim(coalesce(p.value->>'owner',''))=''
                OR trim(coalesce(p.value->>'conditions',''))=''))
          + (trim(coalesce(d.payload->>'decision',''))!='' AND trim(coalesce(d.payload->>'assessment',''))!=''
            AND trim(coalesce(d.payload->>'rationale',''))!=''
            AND trim(coalesce(d.payload->>'$.details.scope',''))!='' AND trim(coalesce(d.payload->>'$.details.conditions',''))!=''
            AND trim(coalesce(d.payload->>'$.details.risks',''))!='' AND trim(coalesce(d.payload->>'$.details.next',''))!='')
        END END AS milestones,
      t.reviewer_id=? AS mine, json_extract(r.output,'$.intelligence.institution') AS institution,
      (SELECT min(json_extract(value,'$.percent')) FROM json_each(r.output,'$.intelligence.confidence')) AS confidence,
      json_extract(r.output,'$.market.country') AS country, json_array_length(r.output,'$.portfolio.concepts') AS concepts,
      json_array_length(r.output,'$.funding.matrix') AS pathways, json_array_length(r.output,'$.intelligence.flags') AS flags,
      coalesce(json_extract(r.output,'$.intelligence.usage.tokens'),json_extract(r.output,'$.tokens')) AS tokens,json_extract(r.output,'$.intelligence.usage.cost_usd') AS cost,
      (SELECT COUNT(*) FROM opportunity_reviews WHERE research_id=r.id) AS versions
      FROM opportunity_research r JOIN opportunity_tasks t ON r.id=t.research_id
      LEFT JOIN users u ON u.id=t.reviewer_id
      LEFT JOIN opportunity_review_drafts d ON d.research_id=r.id AND d.reviewer_id=t.reviewer_id
      WHERE ${visibleReviews}
      ORDER BY t.status='validated', flags DESC,t.updated_at`).bind(actor.id,actor.role,actor.id,actor.role).all()).results);
    if (!id) return methodNotAllowed('GET');
    if (action === 'assign' && method === 'POST') {
      const { reviewer } = await readJson<{ reviewer?: string }>(request);
      if (reviewer && actor.role !== 'superadmin') return json({ error: 'Superadmin required for reassignment.' },403);
      const target = reviewer ? (await env.DB.prepare(`SELECT id FROM users WHERE username=? AND role IN ('admin','superadmin','expert') AND status='active'`)
        .bind(reviewer).first<{ id: string }>())?.id : actor.id;
      if (!target) return json({ error: 'Active reviewer not found.' },400);
      const assigned = await env.DB.prepare(`UPDATE opportunity_tasks SET reviewer_id=?,
        status=CASE WHEN status='information_required' THEN status ELSE 'assigned' END,updated_at=CURRENT_TIMESTAMP
        WHERE research_id=? AND (reviewer_id IS NULL OR ?='superadmin') AND reviewer_id IS NOT ? AND status!='validated' RETURNING status`)
        .bind(target,id,actor.role,target).first();
      return assigned ? json(assigned) : json({ error: 'Task no longer available.' },409);
    }
    if (action === 'export') return reportExport(request,env,id,null,actor.id);
    const job = await env.DB.prepare(`SELECT r.id,r.revision,r.output,r.input,t.status,t.attachments FROM opportunity_research r
      JOIN opportunity_tasks t ON t.research_id=r.id AND t.organisation_id=r.organisation_id AND t.created_by=r.created_by
      WHERE r.id=? AND r.status='completed' AND t.reviewer_id=?`)
      .bind(id,actor.id).first<{ id: string; revision: number; output: string; input:string; status: string; attachments: string }>();
    if (!job) return json({ error: 'Research report not found.' }, 404);
    if(action==='timing' && method==='POST') {
      const {manual,assisted,confirmed}=await readJson<{manual:number;assisted:number;confirmed:boolean}>(request);
      if(confirmed!==true || ![manual,assisted].every(n=>Number.isSafeInteger(n) && n>0 && n<=100000))
        return json({error:'Confirm paired observations and enter positive whole minutes.'},400);
      const saved=await env.DB.prepare(`INSERT INTO opportunity_events(organisation_id,assessment_id,research_id,actor,action,detail)
        SELECT r.organisation_id,r.assessment_id,r.id,?,'pilot_minutes',? FROM opportunity_research r
        JOIN opportunity_tasks t ON t.research_id=r.id
        WHERE r.id=? AND t.reviewer_id=? AND t.status='validated'
        AND EXISTS(SELECT 1 FROM opportunity_reviews WHERE research_id=r.id AND version=1)
        AND NOT EXISTS(SELECT 1 FROM opportunity_events WHERE research_id=r.id AND action='pilot_minutes') RETURNING id`)
        .bind(actor.id,JSON.stringify([assisted,manual]),id,actor.id).first();
      return saved ? json({saved:true},201) : json({error:'Timing unavailable or already recorded.'},409);
    }
    if (action === 'audit' && method === 'GET') return json((await env.DB.prepare(`
      SELECT action,actor,created_at,detail FROM (
        SELECT id,0 AS seq,action,actor,created_at,detail FROM opportunity_events
        WHERE research_id=? OR (research_id IS NULL AND assessment_id=(SELECT assessment_id FROM opportunity_research WHERE id=?))
        UNION ALL
        SELECT e.id,c.key+1,'expert_change_v'||v.version,e.actor,e.created_at,c.value
        FROM opportunity_events e JOIN opportunity_reviews v ON v.research_id=e.research_id
          AND v.version=json_extract(CASE WHEN e.action='expert_report_ready' THEN e.detail END,'$.version')
        JOIN json_each(v.scoring,'$.details.changes') c WHERE e.research_id=? AND e.action='expert_report_ready'
      ) ORDER BY id,seq`).bind(id,id,id).all()).results);
    if (action === 'files') {
      const file = (JSON.parse(job.attachments) as PrivateEvidence[]).find(f => f.document.id === fileId);
      if (!file) return json({ error: 'Attachment unavailable.' },404);
      if (link && method === 'POST') return json({ url: await signDownload(path.slice(0,-5),file) });
      if (method !== 'GET' || !await verifyDownload(new URL(request.url),file)) return json({ error: 'Expired link.' },403);
      const object = await env.DOCUMENTS.get(evidenceKey(id,fileId));
      if (!object) return json({ error: 'Attachment unavailable.' },404);
      return new Response(object.body,{ headers: { 'Content-Type': 'application/octet-stream','Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${sanitizeFileName(file.document.name)}"` } });
    }
    if ((action === 'start' || action === 'question') && method === 'POST') {
      const question = action === 'question' ? (await readJson<{ question: string }>(request)).question : null;
      if (action === 'question' && (typeof question !== 'string' || !question.trim() || question.length > 4000)) return json({ error: 'Explain what information is missing.' },400);
      const changed = await env.DB.prepare(`UPDATE opportunity_tasks SET status=?,question=?,reply=NULL,updated_at=CURRENT_TIMESTAMP
        WHERE research_id=? AND reviewer_id=? AND status=? RETURNING status`)
        .bind(question ? 'information_required' : 'in_review',question,id,actor.id,question ? 'in_review' : 'assigned').first();
      return changed ? json(changed) : json({ error: 'Refresh the review status.' },409);
    }
    if ((!action && method==='PATCH') || (action==='override-score' && method==='POST')) {
      const data = await readJson<import('../src/app/models/opportunity-review').ReviewDraft & {revision:number;version?:number;action?:string}>(request);
      if (!Number.isSafeInteger(data.revision) || data.revision<0 || !Array.isArray(data.details?.claims) ||
        !Array.isArray(data.details.concepts) || !Array.isArray(data.details.routes) || !Array.isArray(data.overrides) ||
        !Array.isArray(data.pathway_checks) || JSON.stringify(data).length>800000) return json({error:'Invalid review draft.'},400);
      if (action==='override-score') {
        try { expertScoring(JSON.parse(job.output),data.overrides); }
        catch { return json({error:'Check override reasons, citations and scores.'},400); }
      }
      const saved = await env.DB.prepare(`INSERT OR REPLACE INTO opportunity_review_drafts(research_id,reviewer_id,revision,payload)
        SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM opportunity_tasks WHERE research_id=? AND reviewer_id=? AND status IN ('in_review','validated'))
        AND (SELECT COUNT(*) FROM opportunity_reviews WHERE research_id=?)=?
        AND coalesce((SELECT revision FROM opportunity_review_drafts WHERE research_id=?),0)=? RETURNING revision`)
        .bind(id,actor.id,data.revision+1,JSON.stringify(data),id,actor.id,id,data.version ?? 0,id,data.revision).first();
      return saved ? json(saved) : json({error:'Review changed. Reopen this request.'},409);
    }
    if (action) return methodNotAllowed('GET, POST');
    const draft = await env.DB.prepare('SELECT revision,payload FROM opportunity_review_drafts WHERE research_id=? AND reviewer_id=?')
      .bind(id,actor.id).first<{revision:number;payload:string}>();
    if (method === 'GET') {
      const reviews=(await env.DB.prepare('SELECT * FROM opportunity_reviews WHERE research_id=? ORDER BY version DESC')
        .bind(id).all<{version:number;scoring:string|null}>()).results?.map(decodeReview) ?? [];
      const first=reviews.find(r=>r.version===1);
      const snapshot=(JSON.parse(job.input) as ResearchInput).gateSnapshot;
      const pilot=first ? compareGates(snapshot,first.scoring.details) : undefined;
      if(pilot) {
        const time=await env.DB.prepare("SELECT detail FROM opportunity_events WHERE research_id=? AND action='pilot_minutes' ORDER BY id LIMIT 1")
          .bind(id).first<{detail:string}>();
        if(time) pilot.researchMinutes=JSON.parse(time.detail);
      }
      return json({id,revision:job.revision,blindGates:!!snapshot && !first,pilot,reviews,
        draft:draft ? {revision:draft.revision,payload:JSON.parse(draft.payload)} : null,
        task:await reviewTask(env,id),output:JSON.parse(job.output)});
    }
    if (method !== 'POST') return methodNotAllowed('GET, POST');
    const body = await readJson<Record<string, unknown>>(request);
    const { assessment, rationale, decision, version } = body;
    if ((body.draftRevision ?? 0)!==(draft?.revision ?? 0)) return json({error:'Review draft changed. Reopen the request.'},409);
    if (typeof assessment !== 'string' || !assessment.trim() || assessment.length > 20000 ||
        typeof rationale !== 'string' || !rationale.trim() || rationale.length > 4000 ||
        typeof decision !== 'string' || !dispositions.includes(decision) ||
        typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) return json({ error: 'Invalid assessment, decision or change reason.' }, 400);
    let edits = body.overrides;
    let checks = body.pathway_checks;
    if ((edits === undefined || checks === undefined) && version > 0) {
      const prior = await env.DB.prepare('SELECT scoring FROM opportunity_reviews WHERE research_id=? AND version=?')
        .bind(id,version).first<{ scoring: string | null }>();
      if (prior) {
        const previous = decodeReview(prior).scoring;
        if (edits === undefined) edits = previous.overrides;
        if (checks === undefined) checks = previous.funding?.checks;
      }
    }
    let scoring;
    try {
      const output = JSON.parse(job.output);
      const scores = expertScoring(output, edits === undefined ? [] : edits);
      const details = validateDetails(output,body.details as ExpertDetails,scores,decision,rationale);
      const funding = reviewPathways(output, checks === undefined ? [] : checks);
      for (const r of details.routes) {
        const row = funding.matrix.find(m=>m.route===r.route && m.concept_id===r.concept_id);
        const concept = details.concepts.find(c=>c.id===r.concept_id);
        if (row?.fit==='Excluded on reviewed evidence' && r.designation!=='Excluded') throw new Error('Exclude pathways with failed criteria.');
        if (['Primary','Alternative'].includes(r.designation) && (row?.fit!=='Screened criteria met' ||
          !concept || ['excluded','restructure'].includes(concept.status))) throw new Error('Resolve the concept and cited pathway conditions before designating a primary or alternative route.');
      }
      for (const check of funding.checks) details.changes?.push({item:`${check.concept_id} / ${check.criterion_id}`,
        before:'Unverified',after:check.outcome,reason:check.reason});
      scoring = { ...scores, details, funding };
    }
    catch (error) { return json({ error: error instanceof Error ? error.message : 'Invalid scoring corrections.' }, 400); }
    const published = await env.DB.prepare(`INSERT INTO opportunity_reviews (research_id,version,reviewer,decision,rationale,assessment,scoring)
      SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM opportunity_reviews WHERE research_id=?)=?
      AND EXISTS(SELECT 1 FROM opportunity_tasks WHERE research_id=? AND reviewer_id=? AND status IN ('in_review','validated'))
      AND coalesce((SELECT revision FROM opportunity_review_drafts WHERE research_id=?),0)=? RETURNING version`)
      .bind(id,version+1,actor.username,decision,rationale.trim(),assessment.trim(),JSON.stringify(scoring),id,version,id,actor.id,id,draft?.revision ?? 0).first();
    return published ? json(published,201) : json({ error: 'A new version was published. Reload before reviewing.' },409);
  }
  if (path === '/api/admin/opportunity-policy-search') {
    return withAdmin(env,request,async()=>{
      if (method!=='GET' && method!=='POST') return methodNotAllowed('GET, POST');
      const target=new URL(request.url).searchParams.get('country');
      const country=target && exactCountryCode(target);
      if (!country) return json({error:'Select a country.'},400);
      if (method==='GET') return json(await policySnapshot(env.DB,country));
      if (!env.GROQ_API_KEY) return json({error:'AI research is not configured.'},503);
      const stageLimit=env.OPPORTUNITY_STAGE_TOKEN_LIMIT ? Number(env.OPPORTUNITY_STAGE_TOKEN_LIMIT) : undefined;
      if (stageLimit!==undefined && (!Number.isSafeInteger(stageLimit) || stageLimit<2200)) {
        return json({error:'The configured stage token limit does not allow policy search.'},503);
      }
      const result=await refreshPolicies(env.DB,country,env.GROQ_API_KEY,{
        groqModel:env.GROQ_MODEL, stageLimit,
        gemini:env.GEMINI_API_KEY ? {apiKey:env.GEMINI_API_KEY,model:env.GEMINI_MODEL} : undefined,
      },'admin');
      return result ? json(result) : json({error:'A search is running or just finished. Reload the results or wait a minute.'},409);
    });
  }
  if (path === '/api/admin/opportunity-policy-sources') {
    return withAdmin(env, request, async () => {
      if (method === 'GET') return json((await env.DB.prepare('SELECT * FROM opportunity_policy_sources ORDER BY country,title,id').all()).results ?? []);
      if (method !== 'PUT') return methodNotAllowed('GET, PUT');
      const body = await readJson<Record<string, unknown>>(request);
      const country = typeof body.country === 'string' && exactCountryCode(body.country);
      const required = ['title', 'issuer', 'url', 'section', 'excerpt', 'effective_from', 'effective_to', 'status'] as const;
      if (!country || required.some(key => typeof body[key] !== 'string' || !String(body[key]).trim() ||
          String(body[key]).length > (key === 'excerpt' ? 2400 : 500))) return json({ error: 'Complete all source fields.' }, 400);
      const source = body as unknown as PolicyExcerpt;
      if (!/^https:\/\/[^/\s]+\/\S+$/i.test(source.url) || !['adopted','proposed','superseded','disputed'].includes(source.status) ||
        ![source.effective_from,source.effective_to].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)) || source.effective_to < source.effective_from) {
        return json({ error: 'Check the source URL, status and effective period.' }, 400);
      }
      const id = body.id === undefined ? crypto.randomUUID() : body.id;
      if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id)) return json({ error: 'Invalid source ID.' }, 400);
      const written = await env.DB.prepare(`INSERT INTO opportunity_policy_sources
        (id,country,title,issuer,url,section,excerpt,effective_from,effective_to,status) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET country=excluded.country,title=excluded.title,issuer=excluded.issuer,url=excluded.url,
        section=excluded.section,excerpt=excluded.excerpt,effective_from=excluded.effective_from,effective_to=excluded.effective_to,
        status=excluded.status,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE opportunity_policy_sources.updated_at=? RETURNING id`)
        .bind(id,country,...required.map(key => source[key].trim()), typeof body.updated_at === 'string' ? body.updated_at : '').first();
      if (!written) return json({ error: 'Another reviewer changed this source. Reload the registry before saving.' }, 409);
      return json({ id });
    });
  }
  if (path.startsWith('/api/opportunity-intelligence/')) {
    return opportunityIntake(request, env, path.slice('/api/opportunity-intelligence/'.length));
  }

  if (path === '/api' || path === '/api/health') {
    return json({ ok: true, service: 'averacapital-api' });
  }

  if (path === '/api/login') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return login(request, env);
  }

  if (path === '/api/auth/forgot-password') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return forgotPassword(request, env);
  }

  if (path === '/api/auth/reset-password') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return resetPassword(request, env);
  }

  if (path === '/api/auth/accept-invite') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return acceptInvite(request, env);
  }

  const authTokenMatch = /^\/api\/auth\/token\/([^/]+)$/.exec(path);
  if (authTokenMatch) {
    if (method !== 'GET') return methodNotAllowed('GET');
    return describeUserToken(env, decodeURIComponent(authTokenMatch[1]));
  }

  if (path === '/api/users') {
    if (method === 'GET') return withAdmin(env, request, () => listUsers(env));
    if (method === 'POST') return withAdmin(env, request, () => createUser(request, env));
    return methodNotAllowed('GET, POST');
  }

  if (path === '/api/admin/activity' && method === 'GET') {
    return withAdmin(env, request, async () => {
      if (actors.get(request)?.role !== 'superadmin') throw new HttpError(403, 'Superadmin required.');
      const users = await env.DB.prepare(`WITH identities AS (
        SELECT id, username FROM users UNION ALL
        SELECT user_id, max(username) FROM user_activity WHERE user_id NOT IN (SELECT id FROM users) GROUP BY user_id
      ) SELECT i.id, i.username,
          max(u.email) AS email, max(u.role) AS role, max(u.status) AS status,
          max(u.organization_name) AS organizationName,
          max(CASE WHEN a.kind='login' THEN a.occurred_at END) AS lastLogin,
          (SELECT a2.ip FROM user_activity a2
            WHERE a2.user_id=i.id AND a2.kind='login'
            ORDER BY a2.occurred_at DESC LIMIT 1) AS lastIp,
          max(a.occurred_at) AS lastActiveAt,
          coalesce(sum(a.kind='login'),0) AS logins,
          count(DISTINCT CASE WHEN a.kind='contact' THEN a.lead_id END) AS contacts,
          coalesce(sum(a.kind='lead_create'),0) AS created,
          coalesce(sum(a.kind IN ('lead_delete','org_delete')),0) AS deleted
        FROM identities i
        LEFT JOIN users u ON u.id=i.id
        LEFT JOIN user_activity a ON a.user_id=i.id
        GROUP BY i.id,i.username ORDER BY i.username`).all();
      const scale = new URL(request.url).searchParams.get('period') === 'month' ? 'month' : 'week';
      const bucket = scale === 'month' ? "date(occurred_at,'start of month')" : "date(occurred_at,'-6 days','weekday 1')";
      const start = scale === 'month' ? "date('now','start of month','-11 months')" : "date('now','-6 days','weekday 1','-77 days')";
      const activity = await env.DB.prepare(`SELECT user_id AS userId, ${bucket} AS period,
        count(DISTINCT CASE WHEN kind='contact' THEN lead_id END) AS contacts,
        sum(kind='login') AS logins,
        sum(kind='lead_create') AS creations,
        sum(kind IN ('lead_delete','org_delete')) AS deletions
        FROM user_activity WHERE occurred_at >= ${start}
        GROUP BY user_id,period ORDER BY period`).all();
      const months = await env.DB.prepare(`SELECT user_id AS userId,
        date(occurred_at,'start of month') AS period,
        count(DISTINCT CASE WHEN kind='contact' THEN lead_id END) AS contacts,
        sum(kind='lead_create') AS creations,
        sum(kind IN ('lead_delete','org_delete')) AS deletions
        FROM user_activity WHERE occurred_at >= date('now','start of month','-11 months')
        GROUP BY user_id,period ORDER BY period`).all();
      const events = await env.DB.prepare(`SELECT a.user_id AS userId,
        coalesce(u.username,a.username) AS username, a.kind, a.ip, a.detail, a.entity,
        a.occurred_at AS occurredAt
        FROM user_activity a LEFT JOIN users u ON u.id=a.user_id
        ORDER BY a.occurred_at DESC LIMIT 200`).all();
      return json({
        users: users.results,
        activity: activity.results,
        months: months.results,
        events: events.results,
      });
    });
  }

  const userInviteMatch = /^\/api\/users\/([^/]+)\/invite$/.exec(path);
  if (userInviteMatch) {
    if (method !== 'POST') return methodNotAllowed('POST');
    const id = decodeURIComponent(userInviteMatch[1]);
    return withAdmin(env, request, () => inviteUser(request, env, id));
  }

  const userMatch = /^\/api\/users\/([^/]+)$/.exec(path);
  if (userMatch) {
    const id = decodeURIComponent(userMatch[1]);
    if (method === 'PATCH' || method === 'PUT') {
      return withAdmin(env, request, () => updateUser(request, env, id));
    }
    if (method === 'DELETE') {
      return withAdmin(env, request, () => deleteUser(env, id, request));
    }
    return methodNotAllowed('PATCH, DELETE');
  }

  if (path === '/api/send-review-email') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return sendReviewEmail(request, env);
  }

  if (path === '/api/admin/shared-drive') {
    if (method === 'GET') return withAdmin(env, request, () => listSharedDrive(env));
    if (method === 'POST') return withAdmin(env, request, () => createSharedDriveFolder(request, env));
    return methodNotAllowed('GET, POST');
  }

  if (path === '/api/admin/shared-drive/upload') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return withAdmin(env, request, () => uploadSharedDriveFile(request, env));
  }

  const sharedDriveContentMatch = /^\/api\/admin\/shared-drive\/([^/]+)\/content$/.exec(path);
  if (sharedDriveContentMatch) {
    if (method !== 'GET') return methodNotAllowed('GET');
    const id = decodeURIComponent(sharedDriveContentMatch[1]);
    return withAdmin(env, request, () => serveSharedDriveFile(
      env,
      id,
      new URL(request.url).searchParams.get('download') === '1' ? 'attachment' : 'inline',
    ));
  }

  const sharedDriveVisibilityMatch = /^\/api\/admin\/shared-drive\/([^/]+)\/visibility$/.exec(path);
  if (sharedDriveVisibilityMatch) {
    if (method !== 'PATCH') return methodNotAllowed('PATCH');
    const id = decodeURIComponent(sharedDriveVisibilityMatch[1]);
    return withAdmin(env, request, () => setSharedDrivePublic(request, env, id));
  }

  const sharedDriveItemMatch = /^\/api\/admin\/shared-drive\/([^/]+)$/.exec(path);
  if (sharedDriveItemMatch) {
    const id = decodeURIComponent(sharedDriveItemMatch[1]);
    if (method === 'PUT') return withAdmin(env, request, () => renameSharedDriveItem(request, env, id));
    if (method === 'PATCH') return withAdmin(env, request, () => moveSharedDriveItem(request, env, id));
    if (method === 'DELETE') return withAdmin(env, request, () => deleteSharedDriveItem(env, id));
    return methodNotAllowed('PUT, PATCH, DELETE');
  }

  // Public: files explicitly marked as public in shared files. No admin token.
  const publicSharedDriveMatch = /^\/api\/public\/shared-drive\/([^/]+)$/.exec(path);
  if (publicSharedDriveMatch) {
    if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed('GET, HEAD');
    const url = new URL(request.url);
    const download = url.searchParams.get('download') === '1';
    return servePublicSharedDriveFile(env, decodeURIComponent(publicSharedDriveMatch[1]), method, download);
  }

  // Admin: broadcast emails
  if (path === '/api/admin/emails') {
    if (method === 'GET') return withAdmin(env, request, () => listEmailLog(env));
    if (method === 'POST') return withAdmin(env, request, () => sendAdminEmail(request, env));
    return methodNotAllowed('GET, POST');
  }

  if (path.startsWith('/api/files/')) {
    if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed('GET, HEAD');
    return serveFile(env, path.slice('/api/files/'.length), method);
  }

  if (path === '/api/upload') {
    if (method === 'POST') return uploadFile(request, env);
    if (method === 'DELETE') return deleteFile(request, env);
    return methodNotAllowed('POST, DELETE');
  }

  if (path === '/api/admin/stats') {
    if (method !== 'GET') return methodNotAllowed('GET');
    return withAdmin(env, request, () => adminStats(env));
  }

  if (path === '/api/applicants') {
    if (method === 'GET') return withAdmin(env, request, () => listApplicants(env));
    if (method === 'DELETE') {
      return withAdmin(env, request, () => deleteApplicants(request, env));
    }
    return methodNotAllowed('GET, DELETE');
  }

  if (path === '/api/admin/archive') {
    if (method !== 'PATCH') return methodNotAllowed('PATCH');
    return withAdmin(env, request, () => setArchived(request, env));
  }

  if (path === '/api/accreditation/submissions') {
    if (method === 'GET') {
      return withAdmin(env, request, () => listAccreditationSubmissions(env));
    }
    if (method === 'DELETE') {
      return withAdmin(env, request, () =>
        deleteAccreditationSubmissions(request, env),
      );
    }
    return methodNotAllowed('GET, DELETE');
  }

  const accreditationStatusMatch =
    /^\/api\/accreditation\/submissions\/([^/]+)\/status$/.exec(path);
  if (accreditationStatusMatch) {
    if (method !== 'PATCH') return methodNotAllowed('PATCH');
    return withAdmin(env, request, () =>
      updateAccreditationSubmissionStatus(
        request,
        env,
        decodeURIComponent(accreditationStatusMatch[1]),
      ),
    );
  }

  const accreditationSubmissionMatch =
    /^\/api\/accreditation\/submissions\/([^/]+)$/.exec(path);
  if (accreditationSubmissionMatch) {
    if (method !== 'GET') return methodNotAllowed('GET');
    return withAdmin(env, request, () =>
      getAccreditationSubmission(
        env,
        decodeURIComponent(accreditationSubmissionMatch[1]),
      ),
    );
  }

  if (path === '/api/applicants/stage1') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return createStage1(request, env);
  }

  if (path === '/api/applicants/stage2') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return createStage2(request, env);
  }

  if (path === '/api/applicants/latest') {
    if (method !== 'GET') return methodNotAllowed('GET');
    return latestSubmission(env, new URL(request.url).searchParams.get('stage'));
  }

  if (path === '/api/organizations/acronym-available') {
    if (method !== 'GET') return methodNotAllowed('GET');
    const params = new URL(request.url).searchParams;
    return acronymAvailable(
      env,
      params.get('acronym') ?? '',
      params.get('exclude') ?? '',
    );
  }

  // Admin: global skills used by the AI risk analysis
  if (path === '/api/admin/risk-skills') {
    if (method === 'GET') return withAdmin(env, request, () => listRiskSkills(env));
    if (method === 'POST') {
      return withAdmin(env, request, () => createRiskSkill(request, env));
    }
    return methodNotAllowed('GET, POST');
  }

  const riskSkillMatch = /^\/api\/admin\/risk-skills\/([^/]+)$/.exec(path);
  if (riskSkillMatch) {
    const id = decodeURIComponent(riskSkillMatch[1]);
    if (method === 'PATCH' || method === 'PUT') {
      return withAdmin(env, request, () => updateRiskSkill(request, env, id));
    }
    if (method === 'DELETE') {
      return withAdmin(env, request, () => deleteRiskSkill(env, id));
    }
    return methodNotAllowed('PATCH, PUT, DELETE');
  }

  // Admin: run the AI risk analysis for an organization (synchronous)
  const analyzeRiskMatch =
    /^\/api\/admin\/organizations\/([^/]+)\/analyze-risk$/.exec(path);
  if (analyzeRiskMatch) {
    if (method !== 'POST') return methodNotAllowed('POST');
    return withAdmin(env, request, () =>
      analyzeOrganizationRisk(env, decodeURIComponent(analyzeRiskMatch[1])),
    );
  }

  // Admin: list all organizations with editable fields
  if (path === '/api/admin/organizations') {
    if (method !== 'GET') return methodNotAllowed('GET');
    return withAdmin(env, request, () => listOrganizationsAdmin(env));
  }

  const orgDashboardMatch = /^\/api\/organizations\/([^/]+)\/dashboard$/.exec(path);
  if (orgDashboardMatch) {
    if (method !== 'GET') return methodNotAllowed('GET');
    return organizationDashboard(env, decodeURIComponent(orgDashboardMatch[1]));
  }

  const riskReportMatch = /^\/api\/organizations\/([^/]+)\/risk-report\.pdf$/.exec(path);
  if (riskReportMatch) {
    if (method !== 'GET') return methodNotAllowed('GET');
    return organizationRiskReport(env, decodeURIComponent(riskReportMatch[1]));
  }

  const orgFormsMatch = /^\/api\/organizations\/([^/]+)\/forms$/.exec(path);
  if (orgFormsMatch) {
    if (method !== 'GET') return methodNotAllowed('GET');
    return organizationForms(env, decodeURIComponent(orgFormsMatch[1]));
  }

  const orgProfileMatch = /^\/api\/organizations\/([^/]+)\/profile$/.exec(path);
  if (orgProfileMatch) {
    if (method !== 'PATCH') return methodNotAllowed('PATCH');
    return updateOrganizationProfile(request, env, decodeURIComponent(orgProfileMatch[1]));
  }

  const organizationMatch = /^\/api\/organizations\/([^/]+)$/.exec(path);
  if (organizationMatch) {
    const id = decodeURIComponent(organizationMatch[1]);
    if (method === 'GET') return getOrganization(env, id);
    if (method === 'PUT' || method === 'PATCH') return putOrganization(request, env, id);
    return methodNotAllowed('GET, PUT');
  }

  // Admin: update or delete an individual organization
  const adminOrgMatch = /^\/api\/admin\/organizations\/([^/]+)$/.exec(path);
  if (adminOrgMatch) {
    const id = decodeURIComponent(adminOrgMatch[1]);
    if (method === 'PATCH' || method === 'PUT') {
      return withAdmin(env, request, () => updateOrganizationAdmin(request, env, id));
    }
    if (method === 'DELETE') {
      return withAdmin(env, request, () => deleteOrganizationAdmin(request, env, id));
    }
    return methodNotAllowed('PATCH, PUT, DELETE');
  }

  // Admin: list files for an organization
  const adminOrgFilesMatch = /^\/api\/admin\/organizations\/([^/]+)\/files$/.exec(path);
  if (adminOrgFilesMatch) {
    const orgId = decodeURIComponent(adminOrgFilesMatch[1]);
    if (method === 'GET') {
      return withAdmin(env, request, () => listOrganizationFiles(env, orgId));
    }
    return methodNotAllowed('GET');
  }

  // Stage 2 drafts: one autosaved draft per organization.
  const stage2DraftMatch = /^\/api\/drafts\/stage2\/([^/]+)$/.exec(path);
  if (stage2DraftMatch) {
    const orgId = decodeURIComponent(stage2DraftMatch[1]);
    if (method === 'GET') return getStage2Draft(env, orgId);
    if (method === 'PUT' || method === 'POST') return putStage2Draft(request, env, orgId);
    if (method === 'DELETE') return deleteStage2Draft(env, orgId);
    return methodNotAllowed('GET, PUT, DELETE');
  }

  const draftMatch = /^\/api\/drafts\/(stage1|readiness)\/([^/]+)$/.exec(path);
  if (draftMatch) {
    const form = readDraftForm(draftMatch[1]);
    const orgId = decodeURIComponent(draftMatch[2]);
    if (method === 'GET') return getDraft(env, form, orgId);
    if (method === 'PUT' || method === 'POST') return putDraft(request, env, form, orgId);
    if (method === 'DELETE') return deleteDraft(env, form, orgId);
    return methodNotAllowed('GET, PUT, DELETE');
  }

  if (path === '/api/readiness') {
    if (method === 'GET') {
      return withAdmin(env, request, () => listReadiness(env));
    }
    if (method === 'DELETE') {
      return withAdmin(env, request, () => deleteReadinessSubmissions(request, env));
    }
    return methodNotAllowed('GET, DELETE');
  }

  const readinessMatch = /^\/api\/readiness\/([^/]+)$/.exec(path);
  if (readinessMatch) {
    const orgId = decodeURIComponent(readinessMatch[1]);
    if (method === 'GET') return getReadiness(env, orgId);
    if (method === 'PUT' || method === 'POST') return putReadiness(request, env, orgId);
    if (method === 'PATCH') {
      return withAdmin(env, request, () => updateReadinessAdmin(request, env, orgId));
    }
    return methodNotAllowed('GET, PUT, PATCH');
  }

  const applicantMatch = /^\/api\/applicants\/([^/]+)(?:\/(status|stage1|review-notes|review-sent))?$/.exec(
    path,
  );
  if (applicantMatch) {
    const id = decodeURIComponent(applicantMatch[1]);
    const action = applicantMatch[2];

    if (!action) {
      if (method !== 'GET') return methodNotAllowed('GET');
      return withAdmin(env, request, () => getApplicant(env, id));
    }

    if (method !== 'PATCH' && method !== 'PUT') return methodNotAllowed('PATCH');

    if (action === 'status') {
      return withAdmin(env, request, () => updateApplicantStatus(request, env, id));
    }
    if (action === 'stage1') {
      return withAdmin(env, request, () => updateApplicantStage1(request, env, id));
    }
    if (action === 'review-notes') {
      return withAdmin(env, request, () =>
        updateApplicantReviewNote(request, env, id),
      );
    }
    return withAdmin(env, request, () => markApplicantReviewSent(request, env, id));
  }

  if (path === '/api/leads') {
    if (method === 'GET') return withAdmin(env, request, () => listLeads(env));
    if (method === 'POST') return withAdmin(env, request, () => createLeads(request, env));
    if (method === 'DELETE') return withAdmin(env, request, () => deleteLeads(request, env));
    return methodNotAllowed('GET, POST, DELETE');
  }

  if (path === '/api/profile-assessment') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return createProfileAssessment(request, env);
  }

  const leadMatch = /^\/api\/leads\/([^/]+)$/.exec(path);
  if (leadMatch) {
    if (method !== 'PATCH' && method !== 'PUT') return methodNotAllowed('PATCH');
    const id = decodeURIComponent(leadMatch[1]);
    return withAdmin(env, request, () => updateLead(request, env, id));
  }

  return json({ error: 'Not found.' }, 404);
}

export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await processOpportunityResearch(env);
  },
  async fetch(request: Request, env: Env, context?: { waitUntil(task: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);
    const path = stripTrailingSlash(url.pathname);

    if (path !== '/api' && !path.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const cors = corsHeaders(env, request.headers.get('Origin'));

    // Browser preflight: answer before auth, since it carries no credentials.
    if (request.method.toUpperCase() === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    let response: Response;
    try {
      response = await handleApi(request, env, path);
      if (response.status === 202 && path.startsWith('/api/opportunity-intelligence/') && path.endsWith('/run-ai')) {
        context?.waitUntil(processOpportunityResearch(env));
      }
    } catch (error) {
      if (error instanceof HttpError) {
        response = json({ error: error.message }, error.status);
      } else {
        console.error('Unhandled API error', error);
        response = json({ error: 'Unexpected server error.' }, 500);
      }
    }

    if (Object.keys(cors).length === 0) {
      return response;
    }

    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(cors)) {
      headers.set(key, value);
    }

    const body =
      response.status === 204 || response.status === 304 ? null : response.body;

    return new Response(body, { status: response.status, headers });
  },
};
