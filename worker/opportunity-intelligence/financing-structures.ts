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
  const qualified = /\b(?:no|not|never|without|cannot|lack\w*|unable|prohibited|plans? to|proposes? to)\b/i.test(cap.excerpt);
  // Compare separate debt providers, not cumulative tranches. Do not infer a loan
  // from an equity mandate, or equity experience from a balance-sheet total.
  if (commercial && debt && equity && !qualified && /\b(?:private equity|equity (?:investment|financing|capital|stake)s?)\b/i.test(cap.excerpt)) {
    const loans = [
      linked('EBRD',['ebrd-country','ebrd-size','ebrd-pricing','ebrd-security']),
      linked('EIB',['eib-0-access','eib-0-cost']),
    ];
    for (const loan of loans) {
      if (!loan) continue;
      const ebrd=loan.pathway_id==='EBRD';
      result.push({kind:'debt_equity',title:`Private equity with a ${ebrd?'market-rate':'project'} loan (${loan.pathway_id})`,
        limitation:'Compare as a standalone alternative. Do not add the loan to another scenario. Participation, amounts, pricing and ownership shares are unknown.',
        components:[
          {...commercial,component:'Risk capital',instrument:'Private equity'},
          {...loan,component:'Repayable capital',instrument:ebrd?'Market-rate loan':'Project loan; pricing unverified'},
        ],
        verification:`Check the borrower, investor rights, equity contribution and stressed debt service. ${ebrd?
          'Verify the country of operation, loan size, pricing and security.':
          'Verify the country mandate, eligible costs, loan threshold and co-financing share.'}`});
    }
  }
  // Both layers must be named by the concept and supported by its documented capability.
  if (commercial && support && (debt || equity) && concessional && statement.barrier?.trim() &&
      /\bconcessional (?:loan|debt|credit|lending|finance|financing|capital|funding)/i.test(cap.excerpt) &&
      !qualified) {
    result.push({kind:'blended',title:'Private capital with a concessional component',
      limitation:'Illustrative structure only. IFC blending principles are not a separate funding commitment. No amounts, subsidy levels or capital providers are confirmed.',
      components:[
        {...commercial,component:'Private investment',instrument:debt?'Commercial debt':'Equity'},
        {...support,component:'Concessional component',instrument:'Concessional finance'},
      ],
      verification:`Test the barrier hypothesis: ${statement.barrier}. Compare a commercial-only case with minimum support, document additionality, ${debt?'repayment capacity':'equity risk'} and an exit from subsidy.`});
  }
  const cover = linked('MIGA',['miga-origin','miga-form','miga-risk','miga-standards']);
  const documentedRisk = concept.risks?.some(risk=>{
    const event=risk.match(/\b(?:expropriation|currency inconvertibility|transfer restrictions|war and civil disturbance)\b/i)?.[0];
    return event && !/\b(?:no|not|without|negligible)\b/i.test(risk) && cap.excerpt.toLowerCase().includes(event.toLowerCase());
  });
  if (commercial && cover && !qualified && (debt || equity) &&
      instruments.some(i=>/^(?:political|non-commercial) risk (?:insurance|cover)$/.test(i)) &&
      /\bcross[- ]border\b/i.test(cap.excerpt) && /\b(?:political|non-commercial) risk (?:insurance|cover)\b/i.test(cap.excerpt) &&
      documentedRisk) {
    result.push({kind:'risk_cover',title:'Private investment with political risk insurance',
      limitation:'Insurance does not add project capital or cover ordinary credit losses. Neither investment nor insurance is confirmed.',
      components:[
        {...commercial,component:'Private investment',instrument:debt?'Commercial debt':'Equity'},
        {...cover,component:'Non-commercial risk cover',instrument:'Political risk insurance'},
      ],
      verification:'Identify the investor, host jurisdiction and cross-border exposure. Verify the insured event, exclusions, premium and residual risk independently of the investment decision.'});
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
