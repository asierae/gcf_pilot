export interface DimensionOverride {
  concept_id: string;
  dimension: string;
  score: number | null;
  evidence_id: string;
  reason: string;
}

export interface ReviewScore {
  coverage: number;
  lower_bound: number;
  upper_bound: number;
  final_score: number | null;
  dimensions: { dimension: string; weight: number; score: number | null; evidence_ids: readonly string[]; rationale: string }[];
}

export interface EvidenceCheck {
  id:string;
  concept_id:string;
  kind:'role'|'policy'|'dimension'|'pathway';
  subject:string;
  claim:string;
  evidence_ids:string[];
  outcome:'supported'|'insufficient'|'contradicted'|'unchecked';
  reason:string;
  passage?:string;
  criterion?:string;
}

export interface ResearchOutput {
  evidence_checks?: EvidenceCheck[];
  tokens?: number;
  intelligence?: import('./opportunity-workflow').Intelligence;
  generated_at?: string;
  documents_processed?: number;
  document_sources?: { id: string; name: string; section: string }[];
  findings: { source_id: string; category: string; origin: string; excerpt: string; incomplete_table?:boolean; ocr_confidence?:number|null }[];
  scan?: {consent_at:string; requested_pages:number; transcribed_pages:number; provider?:'local'|'gemini'; estimated_usd?:number|null};
  limitations?: string[];
  questions: string[];
  funding?: {
    checked_at: string; source: string; gaps: string[];
    calls?: {route:string; title:string; checked_at:string; deadline:string|null;
      status:'unverified'|'past deadline'|'before opening'|'within published dates'|'deadline only'|'excluded by user';
      sources:string[]; evidence:{label:string;quote:string;source:string}[]; outstanding:string[]}[];
    research?: {route:string; source:string; purpose:string; mode:'finance'|'partner'|'context'|'restricted';
      checked_at:string; expected:number; matches:{id:string;quote:string;question:string;source?:string}[]; outstanding:string[]}[];
    criteria: { id?: string; route: string; source?: string; quote: string; question: string }[];
    matrix: { concept_id: string; title: string; route: string; complete_terms?: boolean; fit: string; questions: string[];
      purpose?:string; complementary_only?:boolean;
      detail?: { criterion: string; capability: string; excerpt: string; rationale: string; change: string; owner: string; next: string };
      exclusion?: { reason: string; source: string; quote: string } | null }[];
  };
  portfolio?: {
    gaps: string[];
    concepts: { id: string; title: string; statement_id: string; score: ReviewScore; readiness: string;
      sector?:string; climate_focus?:string; geography?:string|null; indicators?:string[]; problem_statement?:string;
      finance_hypotheses?:{instrument:string;rationale:string}[]; risk_responses?:{severity:string;mitigation:string}[];
      role: string; activities: string[]; beneficiaries: string; risks: string[]; missing_evidence: string[];
      partner_hypotheses: string[]; decision: string }[];
    statements: { id: string; capability_id: string; priority_id: string; problem: string; barrier: string;
      climate_rationale: string; affected_group: string; validation_questions: string[];
      institutional_relevance?:string; evidence_ids?:string[] }[];
    capabilities: { id: string; source_id: string; excerpt: string }[];
    exclusions: { statement_id: string; reason: string; category?:string; evidence_ids?:string[] }[];
  };
  market?: {
    country: string | null; retrieved_at: string; gaps: string[];
    priorities: { id: string; excerpt: string }[];
    policies: import('./opportunity-policy').PolicyExcerpt[];
    projects: { id: string; title: string; url: string; excerpt: string; status: string | null; approval_date: string | null }[];
  };
}

export interface PathwayCheck {
  concept_id: string;
  criterion_id: string;
  outcome: 'Met' | 'Not met';
  evidence_id: string;
  excerpt: string;
  reason: string;
}

/** Only citations in the immutable research edition may support a finding. */
export function pathwayEvidence(output: ResearchOutput, conceptId: string) {
  const portfolio = output.portfolio;
  const concept = portfolio?.concepts.find(c => c.id === conceptId);
  const statement = portfolio?.statements.find(s => s.id === concept?.statement_id);
  return [
    ...(output.findings ?? []).filter(f => f.origin === 'organisation_document').map(f => ({ id: f.source_id, excerpt: f.excerpt })),
    ...(portfolio?.capabilities ?? []).filter(c => c.id === statement?.capability_id),
    ...(output.market?.priorities ?? []).filter(p => p.id === statement?.priority_id),
  ];
}

export interface ExpertReview {
  version: number;
  reviewer: string;
  published_at: string;
  decision: string;
  rationale: string;
  assessment: string;
  scoring: {
    details?: import('./opportunity-workflow').ExpertDetails;
    funding?: { checks: PathwayCheck[]; matrix: { title: string; concept_id: string; route: string; fit: string; pending: string[];
      exclusion?: { reason: string; source: string; quote: string } | null;
      findings: (PathwayCheck & { question: string })[] }[] };
    overrides: DimensionOverride[];
    concepts: { id: string; title: string; score: ReviewScore; decision: string }[];
  };
}

export interface GatePrediction {
  concept:string; gate:string; state:string; reason:string; references:string[];
}
export interface GateSnapshot {
  model:string; version:string; created_at:string; rows:GatePrediction[];
}
export interface PilotComparison {
  snapshot?:GateSnapshot;
  comparisons:(GatePrediction & {expert:string})[];
  matchingGates?:[number,number];
  researchMinutes?:[number,number];
}
export interface ResearchEdition {
  blindGates?:boolean;
  pilot?:PilotComparison;
  draft?: { revision: number; payload: ReviewDraft } | null;
  task?: import('./opportunity-workflow').ReviewTask;
  id: string;
  revision: number;
  output: ResearchOutput;
  reviews: ExpertReview[];
}

export interface ReviewDraft {
  details: import('./opportunity-workflow').ExpertDetails;
  assessment: string; decision: string; rationale: string;
  overrides: DimensionOverride[]; pathway_checks: PathwayCheck[];
}
