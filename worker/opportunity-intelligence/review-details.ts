import { claimActions, conceptStatuses, gateOptions, maturityStates, type ExpertDetails } from '../../src/app/models/opportunity-workflow';
import type { ResearchOutput } from '../../src/app/models/opportunity-review';
import { opportunityDecision, type Gates } from './scoring';
import type { expertScoring } from './expert-scoring';

function text(value: unknown, required = false) {
  if (typeof value !== 'string' || value.length > 4000 || (required && !value.trim())) throw new Error('Complete the review and explain material changes.');
  return value.trim();
}

export function validateDetails(output: ResearchOutput, data: ExpertDetails, scoring: ReturnType<typeof expertScoring>,
  decision: string, reason: string): ExpertDetails {
  if (!data || !Array.isArray(data.claims) || data.claims.length !== output.findings.length ||
    !Array.isArray(data.concepts) || data.concepts.length !== scoring.concepts.length ||
    !Array.isArray(data.routes) || data.routes.length > 100) throw new Error('Review every claim and concept.');
  const changes: NonNullable<ExpertDetails['changes']> = [];
  function change(item: string, before: string, after: string, why: string) {
    if (before !== after) changes.push({ item, before, after, reason: text(why,true) });
  }
  const evidence_notes:Record<string,string> = {};
  for (const check of output.evidence_checks ?? []) {
    if (check.outcome==='supported') continue;
    const note = data.evidence_notes?.[check.id];
    if (typeof note!=='string' || !note.trim()) throw new Error(`Explain the evidence decision for ${check.id} before publication.`);
    evidence_notes[check.id]=text(note,true);
    change(`${check.id} / ${check.concept_id} / ${check.subject}`,check.outcome,'Reviewed by expert',note);
  }
  const claims = data.claims.map((claim,i) => {
    if (!claim || !claimActions.includes(claim.action) || claim.action === 'Request client information') throw new Error('Resolve outstanding information requests before publication.');
    const note = text(claim.note,claim.action !== 'Accept' || output.findings[i].origin==='unverified_scan');
    const replacement = claim.action === 'Modify' ? text(claim.replacement,true) : '';
    if (claim.action !== 'Accept') change(`Claim ${i+1}`,output.findings[i].excerpt, replacement || claim.action,note);
    return { action: claim.action, note, replacement };
  });
  const ranks = new Set<number>();
  const concepts = scoring.concepts.map(result => {
    const original = output.portfolio!.concepts.find(c => c.id === result.id)!;
    const item = data.concepts.find(c => c?.id === result.id);
    if (!item || !conceptStatuses.includes(item.status) || !maturityStates.includes(item.readiness) ||
      !Number.isInteger(item.rank) || item.rank < 1 || item.rank > data.concepts.length || ranks.has(item.rank)) throw new Error('Use a unique review order and valid disposition per concept.');
    ranks.add(item.rank);
    const gates: Record<string,string> = {};
    for (const [key,options] of Object.entries(gateOptions)) {
      if (!options.includes(item.gates?.[key])) throw new Error('Invalid gate outcome.');
      gates[key] = item.gates[key];
      change(`${result.id} / ${key}`,options[0],gates[key],item.reason);
    }
    const statement = output.portfolio!.statements.find(s => s.id === original.statement_id);
    const capability = output.portfolio!.capabilities.find(c => c.id === statement?.capability_id);
    const unsupported = !capability || !output.findings.some((f,i) => f.origin==='organisation_document' &&
      f.source_id===capability.source_id && f.excerpt===capability.excerpt && claims[i].action==='Accept');
    if (unsupported && item.status !== 'excluded' && item.status !== 'restructure') throw new Error('A concept without its original capability requires exclusion or restructuring.');
    result.decision = opportunityDecision(result.score,gates as unknown as Gates);
    if (unsupported) result.decision = 'restructure';
    if (['restructure','stop'].includes(result.decision) && !['restructure','excluded'].includes(item.status)) throw new Error('A failed gate requires exclusion or restructuring.');
    if (item.status === 'recommended' && result.decision !== 'advance') throw new Error('Resolve all gates and dimensions before recommendation.');
    const fields = { readiness: original.readiness ?? 'early_concept', role: original.role ?? '', activities: original.activities.join('\n'),
      partners: original.partner_hypotheses.join('\n'), risks: original.risks.join('\n'), indicators: original.indicators?.join('\n') ?? '', blockers: original.missing_evidence.join('\n') };
    for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
      const next = text(item[key]);
      change(`${result.id} / ${key}`,fields[key],next,item.reason);
      fields[key] = next;
    }
    change(`${result.id} / disposition`,original.decision,item.status,item.reason);
    change(`${result.id} / order`,String(output.portfolio!.concepts.indexOf(original)+1),String(item.rank),item.reason);
    return { ...fields, gates, id: result.id, status: item.status, rank: item.rank, reason: text(item.reason,true) };
  }).sort((a,b) => a.rank-b.rank);
  if (decision === 'advance' && !concepts.some(c => c.status === 'recommended')) throw new Error('Advance requires a fully supported recommendation.');
  if (decision === 'advance_with_conditions' && !concepts.some(c => ['recommended','conditional'].includes(c.status))) throw new Error('No viable concept remains.');
  const used = new Set<string>();
  const matrix = output.funding?.matrix ?? [];
  if (data.routes.length !== matrix.length) throw new Error('Review the fit and designation of every financing pathway.');
  const routes = data.routes.map(r => {
    const original = matrix.find(m => m.concept_id === r?.concept_id && m.route === r.route);
    if (!original || !['Primary','Alternative','Conditional','Excluded'].includes(r.designation) ||
      !r.fitAction || !['Confirm','Downgrade','Exclude'].includes(r.fitAction) ||
      (r.fitAction === 'Exclude') !== (r.designation === 'Excluded') ||
      (r.fitAction === 'Downgrade' && r.designation !== 'Conditional') ||
      (original.complementary_only && ['Primary','Alternative'].includes(r.designation)) ||
      ((original.exclusion || ['excluded_by_user','not_applicable'].includes(original.fit)) && r.designation !== 'Excluded') ||
      typeof r.external !== 'boolean') throw new Error('Check pathway fit and designation. Existing exclusions must be retained.');
    const key = `${r.concept_id}:${r.route}`;
    const slot = `${r.concept_id}:${r.designation}`;
    if (used.has(key) || used.has(slot)) throw new Error('Duplicate route or primary/alternative designation.');
    used.add(key);
    if (['Primary','Alternative'].includes(r.designation)) used.add(slot);
    change(key,original.fit,`${r.fitAction} · ${r.designation}`,r.conditions);
    return { concept_id: r.concept_id, route: r.route, fitAction: r.fitAction, designation: r.designation, conditions: text(r.conditions,true), owner: text(r.owner,true), external: r.external };
  });
  for (const edit of scoring.overrides) {
    const original = output.portfolio!.concepts.find(c => c.id === edit.concept_id)?.score.dimensions.find(d => d.dimension === edit.dimension);
    change(`${edit.concept_id} / ${edit.dimension}`,String(original?.score ?? 'Unknown'),String(edit.score ?? 'Unknown'),edit.reason);
  }
  change('Overall decision','Preliminary',decision,reason);
  return { claims, concepts, routes, changes, evidence_notes, scope: text(data.scope,true), conditions: text(data.conditions,true),
    risks: text(data.risks,true), next: text(data.next,true) };
}
