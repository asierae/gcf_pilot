/** AVERA Opportunity Intelligence, methodology 2.0 (§6). Backend only. */
export const methodologyVersion = '2.0';

export const dimensionWeights = {
  national_market_alignment: 20,
  institutional_fit: 20,
  climate_impact: 20,
  implementation_feasibility: 15,
  financial_feasibility: 15,
  additionality: 10,
} as const;

type Dimension = keyof typeof dimensionWeights;
export interface DimensionFinding {
  score: number | null;
  rationale: string;
  evidence_ids: readonly string[];
}

/** Evidence supplied by the assessment's citation validator, never by the model. */
export interface ScoreEvidence {
  disputed: boolean;
  superseded: boolean;
  verified: boolean;
}

export function scoreOpportunity(
  findings: Partial<Record<Dimension, DimensionFinding>>,
  evidence: ReadonlyMap<string, ScoreEvidence>,
) {
  let coverage = 0;
  let weightedSum = 0;
  const dimensions = (Object.keys(dimensionWeights) as Dimension[]).map(dimension => {
    const weight = dimensionWeights[dimension];
    const finding = findings[dimension];
    let score = finding?.score ?? null;
    if (score !== null) {
      if (!Number.isFinite(score) || score < 0 || score > 100) {
        throw new RangeError(`Invalid suggested score for ${dimension}`);
      }
      const supported = finding?.rationale.trim() && finding.evidence_ids.length > 0 &&
        finding.evidence_ids.every(id => {
          const reference = evidence.get(id);
          return reference?.verified && !reference.disputed && !reference.superseded;
        });
      if (supported) {
        coverage += weight;
        weightedSum += weight * score;
      } else {
        score = null;
      }
    }
    return { dimension, weight, score, rationale: finding?.rationale ?? '', evidence_ids: finding?.evidence_ids ?? [] };
  });
  const lower_bound = weightedSum / 100;
  return {
    methodology_version: methodologyVersion, dimensions, coverage, lower_bound,
    upper_bound: lower_bound + (100 - coverage),
    final_score: coverage === 100 ? lower_bound : null,
  };
}

type BasicGate = 'pass' | 'pending' | 'fail';
export interface Gates {
  legal: BasicGate;
  mandate: BasicGate;
  counterparty: BasicGate | 'not_applicable';
  country_ownership: 'confirmed' | 'in_progress' | 'not_initiated' | 'blocked';
  integrity: BasicGate | 'escalate';
  safeguards: BasicGate | 'escalate';
  additionality: BasicGate;
  consent: BasicGate;
}

/** An absent check is pending. Only verified inputs or a reviewer set gate states. */
export function opportunityDecision(score: ReturnType<typeof scoreOpportunity>, gates: Partial<Gates>) {
  const checks = [gates.legal, gates.mandate, gates.counterparty, gates.integrity,
    gates.safeguards, gates.additionality, gates.consent];
  if (gates.integrity === 'fail' || gates.consent === 'fail') return 'stop';
  if (checks.includes('fail') || gates.country_ownership === 'blocked') return 'restructure';
  if (score.final_score === null || checks.includes('escalate')) return 'hold';
  if (checks.some(check => check !== 'pass' && check !== 'not_applicable') ||
    gates.country_ownership !== 'confirmed') return 'advance_with_conditions';
  return 'advance';
}
