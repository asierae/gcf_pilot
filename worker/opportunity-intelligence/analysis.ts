import type { IntakeValues } from '../../src/app/models/opportunity-intake';
import type { ResearchOutput } from '../../src/app/models/opportunity-review';
import type { Confidence, Intelligence, Progress, RouteRule } from '../../src/app/models/opportunity-workflow';
import { gateOptions } from '../../src/app/models/opportunity-workflow';
import { methodologyVersion } from './scoring';
import { financingStructures } from './financing-structures';
import { quantities } from './quantities';
import { mandate } from './mandates';
import { routeTerms } from './funding';
import { additions, profiles } from './funding-profiles';

// Catalogue entries are research candidates, not verified offers or evidence of eligibility.
const groups: Record<string,string[]> = {
  'Climate funds': ['Green Climate Fund','Simplified Approval Process','Project Preparation Facility','Global Environment Facility',
    'Special Climate Change Fund · Window A','Special Climate Change Fund · Window B','Adaptation Fund','Climate Investment Funds','Fund for Responding to Loss and Damage','Regional climate funds'],
  'Development banks': ['World Bank IBRD','World Bank IDA','IFC','MIGA','African Development Bank','Asian Development Bank','IDB','EBRD','EIB','AIIB','Islamic Development Bank','CAF','Regional banks'],
  'Bilateral finance': ['KfW','FMO','British International Investment','Proparco','DEG','US DFC','JICA','AFD','Sida'],
  'Public finance': ['National climate funds','National development banks','Sector ministries','Subnational programmes','Sovereign green bonds'],
  'Private and blended finance': ['Commercial loans','Impact equity','Infrastructure funds','Private equity','Institutional investors','Blended finance','Guarantees and insurance','Philanthropic grants','Catalytic capital'],
};
export const initialCatalog: RouteRule[] = Object.entries(groups).flatMap(([category,names]) => names.flatMap(route => {
  const multi = category === 'Development banks' && !['World Bank IBRD','World Bank IDA','IFC','MIGA'].includes(route);
  const base = {
    route, category, countries: [], sectors: [], counterparties: [], sizes: [], maturity: [], source: '',
    instrument: route.includes('equity') ? 'Equity' : route === 'Commercial loans' ? 'Commercial debt' :
      route === 'Philanthropic grants' || route.endsWith('Window A') ? 'Grant-dependent structures' : route === 'MIGA' ? 'Guarantee' : '',
    operation: route === 'IFC' ? 'Private sector' : route === 'MIGA' ? 'Guarantee' :
      ['World Bank IBRD','World Bank IDA','Sovereign green bonds'].includes(route) ? 'Sovereign borrowing' :
      route === 'Project Preparation Facility' ? 'Technical assistance' : '',
  };
  return multi ? [{...base,operation:'Non-sovereign'}, {...base,route:route+' / sovereign',operation:'Sovereign borrowing'}] : [base];
})).map(rule=>{
  const profile=mandate(rule.route);
  const terms=routeTerms(rule.route);
  return {...rule,source:terms?.source ?? profile.source ?? '',countries:profile.countries?.slice() ?? [],
    instrument:rule.instrument || profile.instrument || terms?.type || '',
    operation:rule.operation || (['FMO','British International Investment','Proparco','DEG','US DFC','Commercial loans','Impact equity','Private equity','Infrastructure funds','Institutional investors'].includes(rule.route)
      ? 'Private sector' : profile.instrument || terms?.type || '')};
});
for(const p of additions) initialCatalog.push({
  route:p.route,category:p.category,source:'https://'+p.page,operation:p.operation,instrument:p.instrument,
  countries:p.countries?.slice() ?? [],sectors:[],counterparties:[],sizes:[],maturity:[],
});

export function validCatalog(value: unknown): value is RouteRule[] {
  if (!Array.isArray(value) || !value.length || value.length > 100) return false;
  const seen = new Set<string>();
  return value.every(r => {
    if (!r || ![r.route,r.category,r.operation,r.source].every(v => typeof v === 'string' && v.length <= 300)
      || !r.route.trim() || !r.category.trim() || seen.has(r.route.trim().toLowerCase())
      || (r.source && !/^https:\/\/[^\s]+$/.test(r.source))
      || ![r.instrument,r.quote,r.question,r.validUntil].every(v=>v===undefined || typeof v==='string' && v.length<=1200)
      || ((r.quote || r.question || r.validUntil) && (!r.source || !r.quote?.trim() || !r.question?.trim() ||
          !/^\d{4}-\d\d-\d\d$/.test(r.validUntil) || !Number.isFinite(Date.parse(r.validUntil))))) return false;
    seen.add(r.route.trim().toLowerCase());
    return [r.countries,r.sectors,r.counterparties,r.sizes,r.maturity].every(list => Array.isArray(list) &&
      list.length <= 260 && list.every(v => typeof v === 'string' && v.trim() && v.length <= 120)) &&
      r.countries.every((code: string) => /^[A-Z]{2}$/.test(code));
  });
}

export function screenLandscape(routes: RouteRule[], country: string | null, preferences: IntakeValues, readiness?:string[]) {
  const match = (allowed: string[], value?: string | string[]) => !allowed.length || !value || !value.length ? 'Unknown' :
    (Array.isArray(value) ? value : [value]).some(v => allowed.includes(v)) ? 'Matched' : 'Mismatch';
  return routes.map(rule => {
    const { route, category, source, operation } = rule;
    const exclusions = preferences['excluded'];
    const research=profiles.get(route);
    const excluded = [operation,rule.instrument,research?.instrument,route==='EBRD'?'Commercial debt':''].find(v=>v && Array.isArray(exclusions) && exclusions.includes(v));
    const profile=mandate(route);
    const countries=profile.countries ?? research?.countries;
    const outside = !!country && !!countries && !countries.includes(country);
    const filters:Record<string,string> = {
      geography: outside ? 'Mismatch' : match(rule.countries, country ?? undefined),
      theme: match(rule.sectors, preferences['sectors']), counterparty: match(rule.counterparties, preferences['type']),
      operation: operation || 'Unknown', instrument: route==='EBRD'?'Commercial debt':rule.instrument || 'Unknown',
      size: match(rule.sizes, preferences['size'] === 'Unknown' ? undefined : preferences['size']),
      maturity: match(rule.maturity, readiness), exclusions: excluded ? 'Excluded' : 'No explicit match',
    };
    const misses = Object.entries(filters).filter(([,v]) => v === 'Mismatch').map(([key]) => key);
    return { route, category, source, filters,
      fit: excluded ? 'excluded_by_user' : misses.length ? 'not_applicable' : 'insufficient_evidence',
      reason: excluded ? `Client excluded ${excluded}.` : misses.length ? `Outside ${misses.join(', ')} criteria for ${country ?? 'this market'}.` :
        'No complete set of verified terms and project evidence.',
      action: excluded || misses.length ? 'Do not shortlist this structure.' :
        research?.checks[0][1] ?? profile.check ?? routeTerms(route)?.question ?? 'Verify current mandate, instruments and access terms before shortlisting.' };
  });
}

export function confidence(output: ResearchOutput, id: string, critical: number): Confidence | null {
  const c = output.portfolio?.concepts.find(x => x.id === id);
  if (!c) return null;
  const statement = output.portfolio?.statements.find(s => s.id === c.statement_id);
  const cap = output.portfolio?.capabilities.find(s => s.id === statement?.capability_id);
  const policy = output.market?.policies.find(s => s.id === statement?.priority_id);
  const date = output.generated_at?.slice(0,10);
  if (!statement || !cap || !policy || !date) return null;
  const checked = (kind:'role'|'policy')=>!output.evidence_checks ||
    output.evidence_checks.some(v=>v.concept_id===id && v.kind===kind && v.outcome==='supported');
  const current = checked('policy') && policy.status === 'adopted' && policy.effective_from <= date && date <= policy.effective_to;
  const documented = checked('role') && output.findings.some(f => f.origin === 'organisation_document' && f.source_id === cap.source_id && f.excerpt === cap.excerpt);
  const supported = new Set([...(current ? [policy.id] : []), ...(documented ? [cap.id] : [])]);
  const verified = supported.size + c.score.dimensions.filter(d => d.score !== null && d.evidence_ids.length &&
    d.evidence_ids.every(ref => supported.has(ref))).length;
  const assertions = output.findings.filter(f => f.origin !== 'organisation_document' && f.origin!=='unverified_scan' &&
    !output.findings.some(other => other.origin === 'organisation_document' && other.excerpt === f.excerpt)).length;
  const claims = 2 + c.score.dimensions.length + assertions;
  // v2 calibration: cited material findings 60%, authoritative/current anchors 25%, unresolved blockers 15%.
  const percent = Math.round(60 * verified / claims + (current ? 15 : 0) + (documented ? 10 : 0) + 15 / (1 + critical));
  return { percent, band: percent < 50 ? 'Low' : percent < 75 ? 'Moderate' : percent < 90 ? 'Good' : 'High',
    verified, claims, critical, basis: `${verified}/${claims} supported anchors and dimensions including ${assertions} unmatched assertions; ${critical} critical unknowns. Not a probability.` };
}

export function assemble(output: ResearchOutput, preferences: IntakeValues, routes: RouteRule[],
  versions: Omit<Intelligence['versions'],'methodology'>, cost: number | null): Intelligence {
  const { portfolio, market, funding } = output;
  const gaps: Intelligence['gaps'] = [];
  const roadmap: Intelligence['roadmap'] = [
    { days:'1–15',owner:'Client',action:'Collect dated records for mandate, experience and authority',deliverable:'Evidence register with source documents',gap_ids:[] },
    { days:'15–30',owner:'Local expert',action:'Check policy applicability, overlap and country ownership',deliverable:'Market and overlap assessment',gap_ids:[] },
    { days:'30–60',owner:'Technical specialist',action:'Test feasibility, safeguards and implementation assumptions',deliverable:'Feasibility and risk note',gap_ids:[] },
    { days:'60–90',owner:'AVERA',action:'Reassess unresolved gates and compare documented financing options',deliverable:'Preparation decision and outstanding conditions',gap_ids:[] },
  ];
  function gap(description: string, owner: string, method: string, unlocks: string, criticality = 'high', concept = 'All', block?:number) {
    const id = `G${gaps.length+1}`;
    gaps.push({ id, description, owner, method, unlocks, criticality, concept });
    const phase = block ?? (owner==='Client' ? 0 : owner==='Local expert' ? 1 : owner==='Technical specialist' ? 2 : 3);
    roadmap[phase].gap_ids!.push(id);
  }
  for (const q of [...output.questions,...output.limitations ?? []]) gap(q,'Client','Provide supporting records','Institutional verification');
  for (const q of market?.gaps ?? []) gap(q,'Local expert','Check primary publications and existing programmes','Market rationale');
  for (const q of portfolio?.gaps ?? []) gap(q,'AVERA','Validate citations and applicability','Concept generation','critical','All',0);
  const {facts,targets,financialIssues,policyIssues}=quantities(output);
  for (const id of financialIssues) gap(`Unclear or conflicting financial figures [${id}]`,'Client',
    'Reconcile the metric, amount, ISO currency and reporting period with the original statement','Financial evidence','medium');
  for (const id of policyIssues) gap(`Quantitative policy target withheld [${id}]`,'Local expert',
    'Verify the objective, unit, baseline and target year in the adopted text','Policy measurement','medium');
  const questioned = output.evidence_checks?.filter(v=>v.outcome!=='supported') ?? [];
  for (const v of questioned) gap(`[${v.id}] ${v.subject.replaceAll('_',' ')}: ${v.reason}`,'AVERA',
    `Review the original passages: ${v.evidence_ids.join(', ') || 'missing citation'}`,
    v.kind==='pathway'?'Financing fit':'Concept validation',v.kind==='pathway'?'high':'critical',v.concept_id,v.kind==='pathway'?3:1);
  for (const f of output.findings.filter(f=>f.category==='unverified_capability')) {
    gap(`Check qualifications or limitations in ${f.source_id}`,'Client','Supply evidence of completed activities','Institutional verification');
  }
  for (const s of portfolio?.statements ?? []) {
    const concept = portfolio?.concepts.find(c=>c.statement_id===s.id);
    if (concept) for (const q of s.validation_questions) gap(q,'Local expert','Check the investment barrier against comparable programmes','Opportunity validation','high',concept.id);
  }
  for (const q of funding?.gaps ?? []) gap(q,'AVERA','Check published terms','Route screening','medium');
  const gates = Object.fromEntries(Object.entries(gateOptions).map(([k,v]) => [k,v[0]]));
  const values: Intelligence['confidence'] = {};
  for (const c of portfolio?.concepts ?? []) {
    for (const d of c.score.dimensions.filter(d => d.score === null)) {
      if (questioned.some(v=>v.concept_id===c.id && v.kind==='dimension' && v.subject===d.dimension)) continue;
      gap(`Unverified ${d.dimension.replaceAll('_',' ')}`,'Technical specialist','Document assumptions with primary evidence','Score completion','high',c.id);
    }
    for (const q of c.missing_evidence) gap(q,'Client','Provide dated supporting evidence','Concept validation','critical',c.id);
    for (const [k,v] of Object.entries(gates)) if (v !== 'pass') {
      const owner = ['legal','country_ownership'].includes(k) ? 'Local expert' : ['safeguards','additionality'].includes(k) ? 'Technical specialist' : 'AVERA';
      gap(`${k.replaceAll('_',' ')}: ${v.replaceAll('_',' ')}`,owner,
        'Review original records and record gate outcome','Structure decision',k === 'country_ownership' ? 'high' : 'critical',c.id,k==='mandate'?0:undefined);
    }
    values[c.id] = confidence(output,c.id,gaps.filter(g => g.criticality === 'critical' && (g.concept === c.id || g.concept === 'All')).length);
  }
  for (const row of funding?.matrix ?? []) if (!row.exclusion) {
    for (const q of row.questions) gap(q,'AVERA',`Review the ${row.route} criteria`,'Financing fit','high',row.concept_id);
    if (row.detail) gap(row.detail.change, row.detail.owner==='client' ? 'Client' : row.detail.owner==='local_expert' ? 'Local expert' : 'AVERA',
      row.detail.next,`Conditional fit: ${row.route}`,'high',row.concept_id,3);
  }
  const structures = new Map((portfolio?.concepts ?? []).map(c=>[c.id,financingStructures(output,c,preferences)]));
  for (const [id,items] of structures) for (const item of items) {
    gap(item.verification,'AVERA','Compare the cited terms and obtain a documented financing plan',item.title,'high',id,3);
  }
  for (const block of roadmap) {
    const items = gaps.filter(g=>block.gap_ids!.includes(g.id!));
    const priority = items.find(g=>g.criticality==='critical') ?? items[0];
    if (priority) block.action += `. First check [${priority.id}] ${priority.concept==='All'?'':priority.concept+': '}${priority.description}`;
  }
  if (!portfolio?.concepts.length) {
    roadmap[2].action = 'Revisit the link between documented capability and an adopted policy before designing a concept.';
    roadmap[2].deliverable = 'Evidence sufficiency assessment';
    roadmap[3].action = 'Decide whether the evidence supports reopening concept development. Defer route selection.';
    roadmap[3].deliverable = 'Documented decision to reopen or pause';
  }
  const flags = [...(output.limitations ?? []), ...market?.gaps ?? [],
    ...[...financialIssues].map(id=>`Check financial figures before use: ${id}`),
    ...[...policyIssues].map(id=>`Check target and baseline before use: ${id}`),
    ...questioned.map(v=>`[${v.id}] ${v.concept_id} / ${v.subject}: ${v.outcome} · ${v.evidence_ids.join(', ')}`),
    ...output.findings.filter(f=>f.category==='unverified_capability').map(f=>`Capability withheld pending review: ${f.source_id}`),
    ...output.findings.filter(f => f.origin !== 'organisation_document' && f.origin!=='unverified_scan' &&
      !output.findings.some(other=>other.origin==='organisation_document' && other.excerpt===f.excerpt)).map(f => `Unmatched assertion: ${f.source_id}`)];
  const landscape = portfolio?.concepts.length ? screenLandscape(routes, market?.country ?? null, preferences,portfolio.concepts.map(c=>c.readiness)) : [];
  for (const candidate of landscape) {
    const rows = funding?.matrix.filter(r=>r.route===candidate.route) ?? [];
    const source = funding?.criteria.find(c=>c.route===candidate.route)?.source;
    if (source) candidate.source = source;
    const study=funding?.research?.find(r=>r.route===candidate.route);
    if(study) {
      candidate.source=study.source;
      candidate.filters['source checks']=`${study.matches.length}/${study.expected} passages verified`;
      if(candidate.fit==='insufficient_evidence') {
        candidate.action=study.outstanding[0] ?? study.matches[0]?.question ?? candidate.action;
        if(study.outstanding.length) candidate.reason='Published passages missing or changed. Access remains unverified.';
        else if(study.mode==='restricted') candidate.reason='Restricted access. Excluded from unsolicited applications.';
        else if(study.mode==='context') candidate.reason='Institutional context only. No specific financing window verified.';
        else candidate.reason='Published passages verified. Project-specific fit has not been assessed.';
      }
    }
    if (rows.length && rows.every(r=>r.exclusion)) {
      candidate.fit = rows[0].fit;
      candidate.reason = rows[0].exclusion!.reason;
      candidate.action = 'Do not shortlist this structure.';
    } else if (rows.some(r=>r.detail)) {
      candidate.fit = 'potential_fit_with_conditions';
      candidate.reason = 'A concept has a documented link to a screening criterion. Other conditions remain open.';
      candidate.action = 'Check the concept-specific evidence and unresolved conditions.';
    } else if (rows.some(r=>r.complete_terms)) {
      candidate.reason = 'Published screening criteria retrieved. Project-specific fit is unverified.';
      candidate.action = 'Compare each condition with the project records.';
    }
    if(study?.mode==='partner') candidate.reason+=' Complementary role only; do not treat as implementation capital.';
  }
  const shortlisted = [...new Set(funding?.matrix.filter(r=>!r.exclusion && r.complete_terms).map(r=>r.route))];
  const concept_strategies:NonNullable<Intelligence['concept_strategies']> = {};
  for (const c of portfolio?.concepts ?? []) {
    const rows = funding?.matrix.filter(row=>row.concept_id===c.id && !row.exclusion) ?? [];
    const checks = rows.map(row=>{
      const terms = funding!.criteria.filter(term=>term.route===row.route && term.id);
      return {route:row.route, owner:row.detail?.owner ?? 'avera',
        next:row.detail?.next ?? 'Verify the current route requirements against the proposed structure.',
        missing:[...row.questions,...(row.complete_terms ? [] : ['Check the full set of applicable published terms.'])],
        evidence_ids:[...terms.map(t=>t.id!),...(row.detail ? [row.detail.capability] : [])]};
    });
    const conditional = rows.filter(r=>r.detail).map(r=>r.route);
    concept_strategies[c.id] = {recommended_primary:null,recommended_alternative:null,checks,structures:structures.get(c.id),
      summary:!rows.length ? 'No route remains for investigation under the current scope and available criteria.' :
        conditional.length ? `Investigate ${conditional.join('; ')} subject to the checks below. No primary or alternative route is established.` :
        'The current evidence does not establish a primary or alternative route. Verify access conditions before proposing a financing structure.'};
  }
  const investigations = funding?.matrix.filter(r=>r.detail).map(r=>`${r.concept_id}: investigate ${r.route} with ${r.detail!.owner} — ${r.detail!.next}`) ?? [];
  return {
    versions: { ...versions, methodology: methodologyVersion }, confidence: values, gaps, gates, flags,
    institution: String(preferences['name'] ?? ''), usage: { tokens: (output as ResearchOutput & { tokens?: number }).tokens ?? 0, cost_usd: cost },
    landscape, shortlisted, concept_strategies, financial_facts:facts,policy_targets:targets,
    withheld_target_sources:[...policyIssues],
    strategy: ['No primary, alternative or blended structure can be recommended until project and route conditions have been verified.',...investigations].join(' '),
    roadmap,
  };
}

export function progress(data: Partial<ResearchOutput>, completed: number): Progress {
  const { market, portfolio, funding, intelligence } = data;
  return { completed, counters: {
    'Documents processed': data.documents_processed ?? null,
    'Sources identified': market ? (data.document_sources?.length ?? 0) + market.policies.length + market.projects.length : null,
    'Claims extracted': data.findings?.length ?? null, 'Opportunity statements': portfolio?.statements.length ?? null,
    'Concepts generated': portfolio?.concepts?.length ?? null,
    'Pathways screened': funding ? new Set([...funding.matrix.map(r => r.route), ...intelligence?.landscape.map(r => r.route) ?? []]).size : null,
    'Priority pathways': funding ? new Set(funding.matrix.filter(r => r.fit === 'priority_pathway').map(r => r.route)).size : null,
    'Evidence gaps': intelligence?.gaps.length ?? null,
  } };
}
