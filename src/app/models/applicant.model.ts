export type SubmissionStatus = 'Pending' | 'Passed' | 'Failed';

export const SUBMISSION_STATUSES: SubmissionStatus[] = ['Pending', 'Passed', 'Failed'];

export interface StagePayload {
  submittedAt: string;
  data: Record<string, unknown>;
}

export interface ReviewSentLog {
  sentAt: string;
  recipient: string;
  /** Snapshot of the notes at send time, shown on the applicant dashboard. */
  notes?: Record<string, string>;
}

export interface ApplicantAdmin {
  status: SubmissionStatus;
  reviewNotes: Record<string, string>;
  lastReviewSent: ReviewSentLog | null;
}

/**
 * Applicant document stored in Firestore.
 * Add new top-level fields (e.g. stage3, documents, auditLog) as the app grows.
 */
export interface ApplicantRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  stage1: StagePayload | null;
  stage2: StagePayload | null;
  admin: ApplicantAdmin;
  /** Optional bucket for future structured data without schema migrations */
  extensions?: Record<string, unknown>;
  archived?: boolean;
}

export const DEFAULT_APPLICANT_ADMIN: ApplicantAdmin = {
  status: 'Pending',
  reviewNotes: {},
  lastReviewSent: null
};

export type LeadStatus = 'New' | 'Pending' | 'Contacted' | 'Qualified' | 'Rejected';

export const LEAD_STATUS_OPTIONS: LeadStatus[] = ['New', 'Pending', 'Contacted', 'Qualified', 'Rejected'];

/** Newly captured leads start here and are listed above the rest. */
export const DEFAULT_LEAD_STATUS: LeadStatus = 'New';

export type LeadPriority = 'low' | 'medium' | 'high' | 'very high';

export const LEAD_PRIORITY_OPTIONS: LeadPriority[] = ['low', 'medium', 'high', 'very high'];

export interface LeadRecord {
  contacts?: { email: string; name: string; role: string }[];
  contactedBy?: string;
  /** Organization created when the lead was qualified. */
  organizationId?: string;
  id?: string;
  country: string;
  organization: string;
  acronym: string;
  entityType: string;
  website: string;
  contactEmail: string;
  climateSpecialty: string;
  comments: string;
  status: LeadStatus;
  /** "Check my profile" enquiry fields. */
  contactName?: string;
  contactRole?: string;
  objective?: string;
  financing?: string;
  timeline?: string;
  operatingHistory?: string;
  availableDocuments?: string[];
  projectStage?: string;
  projectCountry?: string;
  projectSector?: string;
  accessType?: string;
  complianceIssues?: string;
  challenge?: string;
  engagement?: string;
  consent?: boolean;
  readinessScore?: number;
  suggestedRoute?: string;
  source?: string;
  priority?: LeadPriority;
  region?: string;
  createdAt?: string;
  updatedAt?: string;
  archived?: boolean;
}
