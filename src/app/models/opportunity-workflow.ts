export const stageNames = [
  'Extracting institutional capabilities', 'Researching market and climate priorities',
  'Building the climate rationale', 'Screening existing portfolios and comparable projects',
  'Generating opportunity statements', 'Generating project concepts', 'Screening the funding landscape',
  'Building the concept-to-pathway matrix', 'Detecting evidence gaps', 'Preparing the AI Research Report',
];
export interface Progress { completed: number; counters: Record<string, number | null> }
export interface RouteRule {
  route: string; category: string; operation: string; source: string;
  instrument?: string; quote?: string; question?: string; validUntil?: string;
  countries: string[]; sectors: string[]; counterparties: string[]; sizes: string[]; maturity: string[];
}
export interface LandscapeRow {
  route: string; category: string; source: string; fit: string; reason: string;
  filters: Record<string,string>; action: string;
}
export interface Confidence {
  percent: number; band: string; verified: number; claims: number; critical: number; basis: string;
}
export const narrativeTitles = {
  executive_decision: 'Executive decision',
  institutional_positioning: 'Institutional positioning',
  country_opportunity_landscape: 'Country opportunity landscape',
  portfolio_overview: 'Portfolio overview',
  funding_landscape_summary: 'Funding landscape',
  financing_strategy: 'Financing strategy',
  limitations: 'Limitations',
};
export type NarrativeSection = keyof typeof narrativeTitles;
export type ReportNarrative = Record<NarrativeSection,string>;
export interface FinancingStructure {
  kind:'blended'|'preparation'|'risk_cover'|'debt_equity';
  title:string;
  limitation:string;
  components:{component:string; instrument:string; pathway_id:string; rationale:string; evidence_ids:string[]}[];
  verification:string;
}
export interface FinancialFact {
  metric:string; value:string; currency:string; period:string; evidence_ids:string[];
  locations?:string[];
}
export interface PolicyTarget {
  objective:string; value:string; unit:string; baseline:string; year:string; evidence_ids:string[];
  basis:'relative_change'|'absolute_level';
}
export interface Intelligence {
  financial_facts?:FinancialFact[];
  policy_targets?:PolicyTarget[];
  withheld_target_sources?:string[];
  narrative?: ReportNarrative;
  narrative_mode?: 'evidence_only' | 'model_assisted';
  concept_strategies?: Record<string, {
    recommended_primary:string|null; recommended_alternative:string|null; summary:string;
    structures?:FinancingStructure[];
    checks:{route:string; owner:string; next:string; missing:string[]; evidence_ids:string[]}[];
  }>;
  shortlisted?: string[];
  versions: { methodology: string; model: string; prompt: string; taxonomy: number; report: number };
  confidence: Record<string, Confidence | null>;
  landscape: LandscapeRow[];
  gaps: { id?:string; description: string; criticality: string; owner: string; method: string; unlocks: string; concept: string }[];
  roadmap: { days: string; owner: string; action: string; deliverable: string; gap_ids?:string[] }[];
  flags: string[];
  gates: Record<string,string>;
  strategy: string;
  institution: string;
  usage: { tokens: number; cost_usd: number | null; stages?:Record<string,number> };
}
export interface ReviewTask {
  status: 'requested' | 'assigned' | 'in_review' | 'information_required' | 'validated';
  scope: { concepts: string[]; questions: string };
  consent_at: string; fee: string | null; question?: string; reply?: string;
  attachments: { id: string; name: string }[];
  expert_version?: number | null;
  timeline: { action: string; created_at: string; detail?: string }[];
}
export const dispositions = ['advance','advance_with_conditions','restructure','hold','stop'];
export const claimActions = ['Accept','Modify','Reject','Insufficient evidence','Request client information'];
export const maturityStates = ['idea','early_concept','structured_concept','preparation_candidate','restructure','not_viable'];
export const gateOptions: Record<string,string[]> = {
  legal: ['pending','pass','fail'], mandate: ['pending','pass','fail'],
  counterparty: ['pending','pass','fail','not_applicable'],
  country_ownership: ['not_initiated','in_progress','confirmed','blocked'],
  integrity: ['pending','pass','escalate','fail'], safeguards: ['pending','pass','escalate','fail'],
  additionality: ['pending','pass','fail'], consent: ['pass','pending','fail'],
};
export const conceptStatuses = ['conditional','recommended','restructure','excluded'];
export interface ExpertDetails {
  evidence_notes?:Partial<Record<string,string>>;
  claims: { action: string; note: string; replacement: string }[];
  concepts: { id: string; status: string; readiness: string; role: string; activities: string;
    partners: string; risks: string; indicators: string; blockers: string; reason: string; rank: number;
    gates: Record<string,string> }[];
  routes: { concept_id: string; route: string; fitAction?: string; designation: string; conditions: string; owner: string; external: boolean }[];
  scope: string; conditions: string; risks: string; next: string;
  changes?: { item: string; before: string; after: string; reason: string }[];
}
