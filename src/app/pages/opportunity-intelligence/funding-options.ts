import type { ExpertReview, ResearchOutput } from '../../models/opportunity-review';

const names:Record<string,string>={
  IFC:'IFC · International Finance Corporation', MIGA:'MIGA · Multilateral Investment Guarantee Agency',
  EBRD:'EBRD · European Bank for Reconstruction and Development',
  'Simplified Approval Process':'Green Climate Fund · Simplified Approval Process',
  'Project Preparation Facility':'Green Climate Fund · Project Preparation Facility',
};
const labels={
  primary:'Primary funding options', alternative:'Alternative funding options',
  partner:'Complementary funding and support', pending:'Further verification required', excluded:'Excluded institutions and routes',
};
type Group=keyof typeof labels;
const excluded=(fit?:string)=>['excluded','excluded_by_user','not_applicable','Excluded for target country','Excluded on reviewed evidence'].includes(fit ?? '');
function safeLink(source?:string) {
  try {
    const url=new URL(source ?? '');
    return url.protocol==='https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

// Derive both report formats from this edition only. Portfolio shortlisting is
// not evidence for a specific concept. Never assign expert designations by rank.
export function fundingOptions(output:ResearchOutput,id:string,review?:Pick<ExpertReview,'version'|'scoring'>) {
  const funding=output.funding;
  const concept=output.portfolio?.concepts.find(c=>c.id===id);
  const details=review?.scoring.details;
  const disposition=details?.concepts.find(c=>c.id===id);
  const held=review ? ['excluded','restructure'].includes(disposition?.status ?? '') :
    ['stop','restructure'].includes(concept?.decision ?? '') || output.evidence_checks?.some(e=>
      e.concept_id===id && ['role','policy'].includes(e.kind) && e.outcome!=='supported');
  const rows=(funding?.matrix ?? []).filter(r=>r.concept_id===id);
  const rejected=new Map<string,string>();
  const pending=new Map<string,string>();
  const cards=rows.flatMap(row=>{
    const {route,detail}=row;
    const landscape=output.intelligence?.landscape?.find(l=>l.route===route);
    const study=funding?.research?.find(s=>s.route===route);
    const decision=details?.routes.find(d=>d.concept_id===id && d.route===route);
    const reviewed=review?.scoring.funding?.matrix.find(d=>d.concept_id===id && d.route===route);
    const reason=decision?.conditions || row.exclusion?.reason || reviewed?.exclusion?.reason || landscape?.reason;
    if(row.exclusion || excluded(row.fit) || excluded(landscape?.fit) || reviewed?.exclusion || excluded(reviewed?.fit) ||
       decision?.designation==='Excluded' || study?.mode==='restricted') {
      rejected.set(route,reason || 'Excluded from this assessment.');
      return [];
    }
    const partner=row.complementary_only || study?.mode==='partner' || ['Project Preparation Facility','Blended finance','MIGA'].includes(route);
    const checks=output.evidence_checks?.filter(e=>e.concept_id===id && e.kind==='pathway' && e.subject===route);
    const linked=detail && row.complete_terms && checks?.length && checks.every(e=>e.outcome==='supported') &&
      funding?.criteria.some(t=>t.route===route && t.id===detail.criterion);
    const confirmed=decision && ['Primary','Alternative'].includes(decision.designation) && reviewed?.fit==='Screened criteria met';
    const legacy=!review && !held && !checks?.length && detail && row.complete_terms && row.fit==='potential_fit_with_conditions'
      && funding?.criteria.some(t=>t.route===route && t.id===detail.criterion);
    if(held || study?.mode==='context' || (review ? !confirmed && !(partner && decision?.fitAction==='Confirm') : !linked && !legacy)) {
      pending.set(route,decision?.conditions || (held ? 'Resolve concept restrictions before approaching funders.' :
        reviewed?.pending[0] || row.questions[0] || 'Verify project-specific fit.'));
      return [];
    }
    const terms=funding?.criteria.filter(t=>t.route===route) ?? [];
    const criterion=terms.find(t=>t.id===detail?.criterion) ?? terms[0];
    const instrument=row.purpose || study?.purpose || landscape?.filters?.['instrument'] || 'Not established';
    const matched=Object.entries(landscape?.filters ?? {}).filter(([,v])=>v==='Matched').map(([key])=>key);
    const source=safeLink(criterion?.source || study?.source || landscape?.source);
    const links=new Map<string,string>();
    if(source) {
      const url=new URL(source);
      links.set(source,/\/(?:how-to-apply-for-financing|apply-funding)\/?$/.test(url.pathname) ? 'How to apply' : 'Funding requirements');
    }
    // Keep the entire published sentence, including exceptions and co-financing limits.
    const limits=terms.filter(t=>/^(sap-contribution|ebrd-size|eib-\d+-cost|nib-[34])$/.test(t.id ?? '') && /\d/.test(t.quote))
      .map(t=>{const url=safeLink(t.source); if(url && !links.has(url)) links.set(url,'Published terms'); return t.quote;});
    for(const call of funding?.calls ?? []) {
      if(call.route!==route || call.status!=='within published dates' || call.outstanding.length) continue;
      const term=call.evidence.find(e=>['Funding and duration','Budget and duration'].includes(e.label));
      if(!term) continue;
      limits.push(`${call.title} · ${call.deadline?.slice(0,16).replace('T',' ')} UTC cut-off at time of research: ${term.quote}`);
      const url=safeLink(term.source);
      if(url) links.set(url,call.title+' · Call notice');
    }
    const group:Group=legacy ? 'pending' : partner ? 'partner' : decision?.designation==='Alternative' ? 'alternative' : 'primary';
    return [{route,name:names[route] ?? route,group:group as Group,matched,instrument,limits,
      fit:legacy ? `Unverified project fit${partner ? ' · Complementary only' : ''}` : review ? reviewed?.fit || 'Reviewed' : 'Potential fit with conditions',
      why:(review ? reviewed?.findings.map(f=>f.reason).filter(Boolean).join(' ') || decision?.conditions : detail?.rationale) || 'Rationale not recorded.',
      criterion:criterion?.quote, instruments:terms.find(t=>t.id==='ifc-instrument')?.quote,
      evidence:review ? reviewed?.findings.map(f=>f.evidence_id) : checks?.flatMap(e=>e.evidence_ids),
      conditions:review ? [decision?.conditions,...(reviewed?.pending ?? [])].filter(Boolean).join(' ') :
        [...new Set([detail?.change,...row.questions].filter(Boolean))].join(' '),
      owner:(decision?.owner || detail?.owner || 'Not assigned').replaceAll('_',' '),
      next:review ? details?.next || 'Review outstanding conditions.' : detail?.next,
      external:decision?.external,links:Array.from(links,([url,label])=>({url,label})),
      website:source ? new URL(source).origin : '',checked:study?.checked_at || funding?.checked_at,
    }];
  });
  if(!review) {
    // Prioritise investigation only. Preserve ties rather than using catalogue order.
    const best=Math.max(...cards.filter(c=>c.group==='primary').map(c=>c.matched.length));
    for(const card of cards) if(card.group==='primary' && card.matched.length<best) card.group='alternative';
  }
  if(!review) for(const entry of output.intelligence?.landscape ?? []) {
    if(excluded(entry.fit) && !rejected.has(entry.route)) rejected.set(entry.route,entry.reason);
  }
  const groups=(['primary','alternative','partner','pending'] as const).map(key=>({key,
    label:!review && (key==='primary' || key==='alternative') ? `${labels[key]} to investigate` : labels[key],
    cards:cards.filter(c=>c.group===key)})).filter(g=>g.cards.length);
  return {groups,pending:[...pending],rejected:[...rejected],labels,
    hasCapital:groups.some(g=>g.key==='primary' || g.key==='alternative'),
    note:review ? `Expert assessment v${review.version} · Designations reflect the published review, not funding approval.` :
      'Preliminary AI research · Investigate options with the most matching filters first. Ties share priority. Eligibility and funding are not confirmed.'};
}
