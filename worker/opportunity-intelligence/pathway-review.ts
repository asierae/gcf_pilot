import { pathwayEvidence, type PathwayCheck, type ResearchOutput } from '../../src/app/models/opportunity-review';

export function reviewPathways(output: ResearchOutput, input: unknown) {
  if (!Array.isArray(input) || input.length > 160) throw new Error('Invalid pathway checks.');
  const funding = output.funding;
  const checks: PathwayCheck[] = [];
  for (const item of input) {
    if (!item || !['Met', 'Not met'].includes(item.outcome) || typeof item.reason !== 'string' ||
        !item.reason.trim() || item.reason.length > 2000) throw new Error('Explain every pathway finding.');
    const criterion = funding?.criteria.find(c => (c.id ?? c.quote) === item.criterion_id);
    const row = funding?.matrix.find(r => r.concept_id === item.concept_id && r.route === criterion?.route);
    if (!criterion || !row || row.exclusion || checks.some(c => c.concept_id === row.concept_id && c.criterion_id === item.criterion_id)) {
      throw new Error('Unknown, excluded or duplicate pathway check.');
    }
    const source = pathwayEvidence(output, row.concept_id).find(s => s.id === item.evidence_id && s.excerpt === item.excerpt);
    if (!source || !source.excerpt.trim()) throw new Error('Select a cited passage from this assessment.');
    checks.push({ concept_id: row.concept_id, criterion_id: criterion.id ?? criterion.quote, outcome: item.outcome,
      evidence_id: source.id, excerpt: source.excerpt, reason: item.reason.trim() });
  }
  const matrix = (funding?.matrix ?? []).map(row => {
    const terms = funding!.criteria.filter(c => c.route === row.route);
    const pending: string[] = [];
    const findings: (PathwayCheck & { question: string })[] = [];
    for (const term of terms) {
      const check = checks.find(c => c.concept_id === row.concept_id && c.criterion_id === (term.id ?? term.quote));
      if (!check) pending.push(term.question);
      else findings.push({ ...check, question: term.question });
    }
    if (!row.complete_terms) pending.push('Verify the complete set of published screening criteria.');
    let fit = 'Further evidence required';
    if (row.exclusion || findings.some(f => f.outcome === 'Not met')) fit = 'Excluded on reviewed evidence';
    else if (!pending.length && terms.length) fit = 'Screened criteria met';
    return { concept_id: row.concept_id, title: row.title, route: row.route, fit, pending, findings, exclusion: row.exclusion ?? null };
  });
  return { checks, matrix };
}
