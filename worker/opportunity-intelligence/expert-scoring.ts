import type { DimensionOverride, ResearchOutput } from '../../src/app/models/opportunity-review';
import { dimensionWeights, opportunityDecision, scoreOpportunity, type DimensionFinding } from './scoring';

export function expertScoring(output: ResearchOutput, entries: unknown) {
  if (!Array.isArray(entries) || entries.length > 30) throw new Error('Invalid dimension corrections.');
  const portfolio = output.portfolio;
  const overrides: DimensionOverride[] = [];
  const unique = new Set<string>();
  for (const edit of entries) {
    if (!edit || typeof edit.dimension !== 'string' || !Object.hasOwn(dimensionWeights, edit.dimension) ||
        typeof edit.reason !== 'string' || !edit.reason.trim() || edit.reason.length > 2000 ||
        typeof edit.evidence_id !== 'string' || (edit.score !== null && ![0,25,50,75,100].includes(edit.score))) {
      throw new Error('Provide a valid score, dimension and reason for every correction.');
    }
    const concept = portfolio?.concepts.find(c => c.id === edit.concept_id);
    const statement = portfolio?.statements.find(s => s.id === concept?.statement_id);
    if (!concept || !statement) throw new Error('Unknown concept.');
    const cited = (statement.capability_id === edit.evidence_id && portfolio?.capabilities.some(c => c.id === edit.evidence_id && c.excerpt)) ||
      (statement.priority_id === edit.evidence_id && output.market?.priorities.some(p => p.id === edit.evidence_id && p.excerpt));
    if (!cited && (edit.score !== null || edit.evidence_id !== '')) throw new Error('Select evidence linked to the concept.');
    if (edit.score!==null && ((edit.dimension==='national_market_alignment' && edit.evidence_id!==statement.priority_id) ||
      (edit.dimension==='institutional_fit' && edit.evidence_id!==statement.capability_id))) {
      throw new Error('Cite the adopted priority for market alignment and the documented capability for institutional fit.');
    }
    const key = `${concept.id}:${edit.dimension}`;
    if (unique.has(key)) throw new Error('Duplicate correction for a dimension.');
    unique.add(key);
    overrides.push({ concept_id: concept.id, dimension: edit.dimension, score: edit.score,
      evidence_id: edit.evidence_id, reason: edit.reason.trim() });
  }
  const concepts = (portfolio?.concepts ?? []).map(concept => {
    const findings: Partial<Record<keyof typeof dimensionWeights, DimensionFinding>> = {};
    for (const d of concept.score.dimensions) {
      const edit = overrides.find(e => e.concept_id === concept.id && e.dimension === d.dimension);
      findings[d.dimension as keyof typeof dimensionWeights] = edit ?
        { score: edit.score, rationale: edit.reason, evidence_ids: edit.evidence_id ? [edit.evidence_id] : [] } : d;
    }
    const ids = Object.values(findings).flatMap(f => f.evidence_ids);
    const score = scoreOpportunity(findings, new Map(ids.map(id => [id, { verified: true, disputed: false, superseded: false }])));
    return { id: concept.id, title: concept.title, score, decision: opportunityDecision(score, { consent: 'pass' }) };
  });
  return { overrides, concepts };
}

export function decodeReview<T extends { scoring: string | null }>(review: T) {
  return { ...review, scoring: review.scoring ? JSON.parse(review.scoring) : { overrides: [], concepts: [] } };
}
