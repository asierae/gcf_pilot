import type { SubmissionStatus } from './applicant.model';

/**
 * An organization is the entity that fills the forms. Its id is also the R2
 * folder (`organizations/<id>/...`) and the id of the pre-screening applicant
 * record, so files, drafts and submissions all share one identifier.
 */
export interface OrganizationRecord {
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
  /** Last AI risk analysis: score is written to riskScore, summary kept here. */
  aiRiskSummary: string | null;
  aiRiskAnalyzedAt: string | null;
  accreditationStatus: string;
  priorityLevel: string;
  // Avera risk & reputation audit
  auditEnabled: boolean;
  auditGovernance: number | null;
  auditFinancial: number | null;
  auditDelivery: number | null;
  auditClimate: number | null;
  auditTransparency: number | null;
  auditBenchmark: number | null;
  auditConfidence: number | null;
  auditRiskBand: 'low' | 'moderate' | 'elevated' | 'high' | null;
  auditFirm: string;
  auditDate: string | null;
  auditReportUrl: string;
  auditNotes: string;
  auditUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Global research instruction used by the admin AI risk analysis. */
export interface RiskSkill {
  id: string;
  title: string;
  description: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AiRiskAnalysis {
  score: number;
  summary: string;
  analyzedAt: string;
  skillsUsed: string[];
}

export interface FormSubmissionSummary {
  submittedAt: string;
  data: Record<string, unknown>;
}

export interface OrganizationForms {
  organization: OrganizationRecord | null;
  stage1: FormSubmissionSummary | null;
  stage2: FormSubmissionSummary | null;
  readiness: FormSubmissionSummary | null;
  /** Public "Check my profile" assessment, stored as a lead. */
  profile: FormSubmissionSummary | null;
  /** Admin decision on the pre-screening form; gates access to Accreditation. */
  preScreeningStatus: SubmissionStatus;
  /** Last draft save per form, null when there is no draft. */
  drafts: Record<'stage1' | 'readiness', string | null>;
}

export interface OrganizationDraft {
  data: Record<string, unknown>;
  updatedAt: string;
}

/** Summary row returned by the admin accreditation submissions table. */
export interface AccreditationSubmissionSummary {
  id: string;
  organizationId: string;
  submittedAt: string;
  createdAt: string;
  type: "accreditation" | "prescreening";
  organizationName: string;
  acronym: string;
  country: string;
  contactName: string;
  contactEmail: string;
  preScreeningStatus: string;
  accreditationStatus: string;
  /** Pending | Passed | Failed, editable from the admin table. */
  status: string;
  archived?: boolean;
}

export interface AccreditationSubmissionDetail {
  id: string;
  organizationId: string;
  submittedAt: string;
  data: Record<string, unknown>;
  stage1Data: Record<string, unknown>;
}

export interface OrganizationFile {
  url: string;
  publicId: string;
  name: string;
  resourceType: 'image' | 'raw' | 'video';
  size: number;
  uploadedAt: string;
}

export type OrganizationFileGroup =
  | "readiness"
  | "prescreening"
  | "accreditation"
  | "other";

export interface OrganizationFilesBySection {
  section: string;
  label: string;
  group: OrganizationFileGroup;
  order: number;
  files: OrganizationFile[];
}

export type DraftForm = 'stage1' | 'readiness';
