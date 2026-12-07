import { Injectable } from "@angular/core";
import {
  ApplicantRecord,
  LeadRecord,
  SubmissionStatus,
} from "../models/applicant.model";
export type {
  ApplicantRecord,
  LeadRecord,
  SubmissionStatus,
} from "../models/applicant.model";
export { SUBMISSION_STATUSES } from "../models/applicant.model";
import { ApiService } from "./api.service";

export interface FormSubmission {
  id: string;
  date: string;
  data: Record<string, unknown>;
  archived?: boolean;
}

const STAGE1_FIELD_KEYS = [
  "organizationType",
  "nominationLetterAttached",
  "consultationMethod",
  "noConsultation",
  "ndaEngagementDescription",
  "consultationCountry",
  "consultationContactPerson",
  "consultationMode",
  "consultationDates",
  "ndaInstitution",
  "ndaContactPerson",
  "ndaContactInfo",
  "consultationSummary",
  "applicantName",
  "applicantAcronym",
  "legalAddress",
  "registeredAddress",
  "operationalAddress",
  "website",
  "primarySalutation",
  "primaryContactName",
  "primaryContactTitle",
  "primaryContactEmail",
  "primaryContactPhone",
  "secondarySalutation",
  "secondaryContactName",
  "secondaryContactTitle",
  "secondaryContactEmail",
  "secondaryContactPhone",
  "scopeOfOperations",
  "scopeOfOperationsOther",
  "typeOfEntity",
  "typeOfEntityOther",
  "groupedOrganization",
  "groupDetails",
  "areaOfOperation",
  "countryOfOperation",
  "hqLocation",
  "headquartersCountry",
  "incorporationCountry",
  "hasLegalPersonality",
  "hasLegalCapacity",
  "canReceiveFundsDirectly",
  "canHandleGCFCurrencies",
  "canMaintainInterestBearingAccount",
  "canUndertakeFullCycle",
  "fullCycleDescription",
  "hasFiduciaryCapacity",
  "hasESSCapacity",
  "hasGenderCapacity",
  "hasMonitoringCapacity",
  "hasInvestmentCriteria",
  "investmentCriteria",
  "businessMandate",
  "hasClimateFinanceExperience",
  "climateFinanceOverview",
  "hasTrackRecordInRegion",
  "trackRecordOverview",
  "financingInstruments",
  "instrumentExperience",
  "climatePriorities",
  "strategicAreas",
  "crossCutting",
  "otherCrossCutting",
  "fiduciaryLevel",
  "projectManagementLevel",
  "essLevel",
  "hasGrievanceMechanism",
  "grievanceMechanismLevel",
  "genderLevel",
  "monitoringLevel",
  "canEnsureDownstreamCompliance",
  "canMonitorCompliance",
  "riskCategory",
  "highRiskExperience",
  "hasESMS",
  "esmsDescription",
  "fastTrack",
  "fastTrackInstitutions",
  "fastTrackCredentials",
  "afdbCurrent",
  "afdbOperations",
  "accreditedByGEF",
  "accreditedByAF",
  "accreditedByEUDGINTPA",
  "fastTrackComplianceDetails",
  "hasReceivedReadinessSupport",
  "hasServedAsExecutingEntity",
  "executingEntityDetails",
  "hasServedAsDeliveryPartner",
  "hasEngagedInPSAA",
  "preparedForPartnerships",
  "nominationLetterFiles",
  "consultationSummaryFiles",
  "contactEvidenceFiles",
  "legalSupportingDocumentsFiles",
  "legalOpinionFiles",
  "ownershipFiles",
  "trackRecordEvidenceFiles",
  "fastTrackDocumentsFiles",
  "fastTrackAccreditationFiles",
];

@Injectable({
  providedIn: "root",
})
export class StorageService {
  constructor(private apiService: ApiService) {}

  async saveStage1Submission(
    data: Record<string, unknown>,
    id?: string,
  ): Promise<void> {
    await this.apiService.createApplicantStage1(data, id);
  }

  async getStage1Submissions(): Promise<FormSubmission[]> {
    const { submissions } = await this.loadDashboardData();
    return submissions;
  }

  async loadDashboardData(): Promise<{
    submissions: FormSubmission[];
    statusById: Record<string, SubmissionStatus>;
  }> {
    const applicants = await this.apiService.getAllApplicants();
    const submissions: FormSubmission[] = [];
    const statusById: Record<string, SubmissionStatus> = {};

    for (const applicant of applicants) {
      const submission = this.toStage1Submission(applicant);
      if (submission) {
        submissions.push(submission);
        statusById[applicant.id] = applicant.admin.status;
      }
    }

    return { submissions, statusById };
  }

  async getLatestStage1Submission(): Promise<FormSubmission | null> {
    return this.apiService.getLatestSubmission(1);
  }

  async getStage1SubmissionById(id: string): Promise<FormSubmission | null> {
    const applicant = await this.apiService.getApplicantById(id);
    if (!applicant) {
      return null;
    }

    return this.toStage1Submission(applicant);
  }

  async getSubmissionStatus(submissionId: string): Promise<SubmissionStatus> {
    const applicant = await this.apiService.getApplicantById(submissionId);
    return applicant?.admin.status ?? "Pending";
  }

  async setSubmissionStatus(
    submissionId: string,
    status: SubmissionStatus,
  ): Promise<void> {
    await this.apiService.updateApplicantStatus(submissionId, status);
  }

  async updateStage1Data(
    id: string,
    data: Record<string, unknown>,
  ): Promise<string> {
    const now = new Date().toISOString();
    await this.apiService.updateApplicantStage1Data(id, data, now);
    return now;
  }

  async deleteStage1Submissions(ids: string[]): Promise<void> {
    await this.apiService.deleteApplicants(ids);
  }

  async saveStage2Submission(
    data: Record<string, unknown>,
    id?: string,
  ): Promise<void> {
    const stage1Data = this.extractStage1Data(data);
    await this.apiService.createApplicantStage2(data, stage1Data, id);
  }

  async getStage2Submissions(): Promise<FormSubmission[]> {
    const applicants = await this.apiService.getAllApplicants();
    return applicants
      .map((applicant) => this.toStage2Submission(applicant))
      .filter(
        (submission): submission is FormSubmission => submission !== null,
      );
  }

  async getLatestStage2Submission(): Promise<FormSubmission | null> {
    return this.apiService.getLatestSubmission(2);
  }

  extractStage1Data(data: Record<string, unknown>): Record<string, unknown> {
    const stage1Data: Record<string, unknown> = {};
    for (const key of STAGE1_FIELD_KEYS) {
      if (key in data) {
        stage1Data[key] = data[key];
      }
    }
    return stage1Data;
  }

  async getSubmissionReviewNotes(
    submissionId: string,
  ): Promise<Record<string, string>> {
    const applicant = await this.apiService.getApplicantById(submissionId);
    return applicant?.admin.reviewNotes ?? {};
  }

  async saveSubmissionReviewNote(
    submissionId: string,
    sectionId: string,
    note: string,
  ): Promise<void> {
    await this.apiService.updateApplicantReviewNote(
      submissionId,
      sectionId,
      note,
    );
  }

  async getLastReviewSentAt(submissionId: string): Promise<string | null> {
    const applicant = await this.apiService.getApplicantById(submissionId);
    return applicant?.admin.lastReviewSent?.sentAt ?? null;
  }

  async markReviewSent(
    submissionId: string,
    recipient: string,
    notes: Record<string, string>,
  ): Promise<void> {
    await this.apiService.markApplicantReviewSent(submissionId, recipient, notes);
  }

  async getApplicantRecord(id: string): Promise<ApplicantRecord | null> {
    return this.apiService.getApplicantById(id);
  }

  async getLatestApplicantData(): Promise<Record<string, unknown>> {
    const stage2 = await this.getLatestStage2Submission();
    if (stage2?.data) {
      return stage2.data;
    }

    const stage1 = await this.getLatestStage1Submission();
    return stage1?.data ?? {};
  }

  async getLeads(): Promise<LeadRecord[]> {
    return this.apiService.getAllLeads();
  }

  async saveLeads(
    leads: Omit<LeadRecord, "id" | "createdAt" | "updatedAt">[],
  ): Promise<LeadRecord[]> {
    return this.apiService.createLeads(leads);
  }

  async updateLead(
    id: string,
    lead: Omit<LeadRecord, "id" | "createdAt" | "updatedAt">,
    expectedUpdatedAt?: string,
  ): Promise<LeadRecord> {
    return this.apiService.updateLead(id, lead, expectedUpdatedAt);
  }

  async deleteLeads(ids: string[]): Promise<void> {
    await this.apiService.deleteLeads(ids);
  }

  private toStage1Submission(
    applicant: ApplicantRecord,
  ): FormSubmission | null {
    if (!applicant.stage1) {
      return null;
    }

    return {
      id: applicant.id,
      date: applicant.stage1.submittedAt,
      data: applicant.stage1.data,
      archived: applicant.archived ?? false,
    };
  }

  private toStage2Submission(
    applicant: ApplicantRecord,
  ): FormSubmission | null {
    if (!applicant.stage2) {
      return null;
    }

    return {
      id: applicant.id,
      date: applicant.stage2.submittedAt,
      data: applicant.stage2.data,
    };
  }
}
