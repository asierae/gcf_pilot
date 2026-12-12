import type { ResearchOutput } from '../../src/app/models/opportunity-review';
import type { FinancingStructure } from '../../src/app/models/opportunity-workflow';
import type { IntakeValues } from '../../src/app/models/opportunity-intake';

type Concept = NonNullable<ResearchOutput['portfolio']>['concepts'][number];

/** Match complementary roles, never add up funding amounts or infer availability. */
export function financingStructures(output:ResearchOutput, concept:Concept, preferences:IntakeValues):FinancingStructure[] {
  const {funding,portfolio,market} = output;
  const statement = portfolio?.statements.find(s=>s.id===concept.statement_id);
  const cap = portfolio?.capabilities.find(c=>c.id===statement?.capability_id);
  const date = output.generated_at?.slice(0,10);
  const policy = market?.policies.find(p=>p.id===statement?.priority_id);
  if (!funding || !statement || !cap || !date || !policy || policy.status!=='adopted' ||
      !(policy.effective_from<=date && date<=policy.effective_to) || !market?.priorities.some(p=>p.id===statement.priority_id) ||
      !output.findings.some(f=>f.origin==='organisation_document' && f.category==='stated_capability' &&
        f.source_id===cap.source_id && f.excerpt===cap.excerpt) ||
      ['restructure','stop'].includes(concept.decision) || ['restructure','not_viable'].includes(concept.readiness)) return [];

  const linked = (route:string, required:string[]) => {
    const row = funding.matrix.find(r=>r.route===route && r.concept_id===concept.id);
    const d = row?.detail;
    if (!row?.complete_terms || row.exclusion || row.fit!=='potential_fit_with_conditions' || !d ||
        d.capability!==cap.id || !d.excerpt.trim() || !cap.excerpt.includes(d.excerpt)) return null;
    const ids = [...new Set([d.criterion,...required])];
    if (!ids.every(id=>funding.criteria.some(t=>t.route===route && t.id===id && t.quote && t.source))) return null;
    return {pathway_id:route,rationale:d.rationale,evidence_ids:[statement.priority_id,cap.source_id,...ids]};
  };
  const result:FinancingStructure[] = [];
  const excluded = preferences['excluded'] ?? [];
  const instruments = (concept.finance_hypotheses ?? []).map(h=>h.instrument.toLowerCase().trim());
  const commercial = linked('IFC',['ifc-private','ifc-instrument']);
  const support = linked('Blended finance',['blend-rationale','blend-minimum','blend-viability','blend-distortion']);
  const debt = instruments.some(i=>/^(?:commercial|market[ -]rate|private) (?:loan|debt|credit)(?: facility)?s?$/.test(i)) &&
    !excluded.includes('Commercial debt') && /\b(?:commercial|market[ -]rate|private) (?:debt|loan|credit|lending)/i.test(cap.excerpt);
  const equity = instruments.some(i=>/^(?:private |commercial )?equity$/.test(i)) &&
    !excluded.includes('Equity') && /\bequity\b/i.test(cap.excerpt);
  const concessional = instruments.some(i=>/^concessional (?:loan|debt|credit|finance|financing|capital|funding)s?$/.test(i));
  // Both layers must be named by the concept and supported by its documented capability.
  if (commercial && support && (debt || equity) && concessional && statement.barrier?.trim() &&
      /\bconcessional (?:loan|debt|credit|lending|finance|financing|capital|funding)/i.test(cap.excerpt) &&
      !/\b(?:no|not|never|without|cannot|lack\w*|unable|prohibited)\b/i.test(cap.excerpt)) {
    result.push({kind:'blended',title:'Private capital with a concessional component',
      limitation:'Illustrative structure only. IFC blending principles are not a separate funding commitment. No amounts, subsidy levels or capital providers are confirmed.',
      components:[
        {...commercial,component:'Private investment',instrument:debt?'Commercial debt':'Equity'},
        {...support,component:'Concessional component',instrument:'Concessional finance'},
      ],
      verification:`Test the barrier hypothesis: ${statement.barrier}. Compare a commercial-only case with minimum support, document additionality, ${debt?'repayment capacity':'equity risk'} and an exit from subsidy.`});
  }
  const preparation = linked('Project Preparation Facility',['ppf-access']);
  const implementation = linked('Simplified Approval Process',['sap-risk','sap-contribution']);
  if (preparation && implementation && !excluded.includes('Grant-dependent structures')) {
    result.push({kind:'preparation',title:'Project preparation followed by a separate project proposal',
      limitation:'Preparation support is not implementation capital. A subsequent proposal requires its own assessment.',
      components:[
        {...preparation,component:'Preparation',instrument:'Proposal preparation support'},
        {...implementation,component:'Implementation',instrument:'Project finance under the simplified process'},
      ],
      verification:'Verify the accredited entity, concept note, safeguards assessment and requested contribution before deciding whether to prepare a proposal.'});
  }
  return result;
}
