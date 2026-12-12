import { narrativeTitles, type NarrativeSection, type ReportNarrative } from '../../src/app/models/opportunity-workflow';
import type { ResearchOutput } from '../../src/app/models/opportunity-review';
import { structuredResearch, type ResearchProviders } from './structured-research';

const sections = Object.keys(narrativeTitles) as NarrativeSection[];
const schema = {
  type:'object',additionalProperties:false,required:sections,
  properties:Object.fromEntries(sections.map(key=>[key,{type:'array',items:{type:'integer'}}])),
};
const prohibited = /(?:\b(?:approved|eligible|endorsed|guaranteed|secured|committed|investment.ready)\b|will (?:fund|finance)|(?:proven|confirmed) unmet need|ignore (?:previous|all)|https?:\/\/)/i;
const words = (value:string) => value.trim().split(/\s+/).length;

/** The editor selects whole, cited sentences. It cannot change a number, transfer a
 * citation, remove a qualification or add a new counterparty to the report. */
export async function assembleNarrative(key:string, output:ResearchOutput, providers:ResearchProviders) {
  const {intelligence:info,market,portfolio,funding} = output;
  if (!info) throw new Error('Missing analysis checkpoint.');
  const concepts = portfolio?.concepts ?? [];
  const candidates: Record<NarrativeSection,string[]> = {
    executive_decision:[], institutional_positioning:[], country_opportunity_landscape:[],
    portfolio_overview:[], funding_landscape_summary:[], financing_strategy:[], limitations:[],
  };
  const lead:ReportNarrative = {
    executive_decision: concepts.length
      ? 'Treat the concepts as hypotheses for verification. Resolve the outstanding evidence gaps before committing resources.'
      : 'Pause concept development. The available evidence does not support a project shortlist.',
    institutional_positioning: 'Distinguish documented experience from the proposed role. Verify the mandate separately.',
    country_opportunity_landscape: market?.priorities.length
      ? 'Policy alignment does not establish government support. Check existing programmes for overlap.'
      : 'No current adopted priority was verified for this assessment. Do not infer unmet demand from missing data.',
    portfolio_overview: concepts.length
      ? 'Test each investment barrier before selecting a delivery structure. An incomplete score cannot support a ranking.'
      : 'Revisit the evidence before proposing activities, partners or financing instruments.',
    funding_landscape_summary: funding?.matrix.length
      ? 'The screening compares published conditions with the proposed concepts. This is not a determination of eligibility.'
      : 'No concept and pathway pair could be assessed against published terms.',
    financing_strategy:'No primary, alternative or blended structure is recommended pending verification of the project and access conditions.',
    limitations:'This report is AI-generated and has not been validated by an AVERA expert. No external party has been contacted. Scores are not probabilities of financing.',
  };
  function add(section:NarrativeSection,text:string,ids:string[]) {
    if (!ids.length || ids.some(id=>!id)) return;
    if (prohibited.test(text)) {
      info!.flags.push(`Narrative withheld for expert review: ${section} [${ids.join(', ')}]`);
      return;
    }
    const sentence = `${text.replace(/\s+/g,' ').trim()} [${[...new Set(ids)].join(', ')}]`;
    if (words(sentence)<=100 && sentence.length<=800 && !candidates[section].includes(sentence)) candidates[section].push(sentence);
  }
  for (const f of output.findings) {
    if (f.origin==='unverified_scan' || f.category==='unverified_capability' || f.category.startsWith('financial_')) continue;
    const origin = f.origin==='organisation_document' ? 'Document' : f.origin==='user_input' ? 'Applicant statement' : 'Organisation profile';
    add('institutional_positioning',`${origin} · ${f.category.replaceAll('_',' ')}: “${f.excerpt}”`,[f.source_id]);
  }
  for (const p of market?.priorities ?? []) {
    if (info.withheld_target_sources?.includes(p.id)) continue;
    const policy = market?.policies.find(item=>item.id===p.id);
    if (policy) add('country_opportunity_landscape',`${policy.title} (${policy.effective_from} to ${policy.effective_to}): “${p.excerpt}”`,[p.id]);
  }
  for (const p of market?.projects ?? []) {
    add('country_opportunity_landscape',`Compare scope and beneficiaries with ${p.title} (recorded status: ${p.status ?? 'unknown'}).`,[p.id]);
  }
  for (const c of concepts) {
    const disputed=output.evidence_checks?.filter(v=>v.concept_id===c.id && v.outcome!=='supported' && (v.kind==='role' || v.kind==='policy'));
    if (disputed?.length) {
      add('executive_decision',`Hold ${c.id} for expert review of ${disputed.map(v=>v.subject.toLowerCase()).join(' and ')}.`,disputed.map(v=>v.id));
      continue;
    }
    const s = portfolio?.statements.find(item=>item.id===c.statement_id);
    const cap = portfolio?.capabilities.find(item=>item.id===s?.capability_id);
    if (!s || !cap || !market?.priorities.some(p=>p.id===s.priority_id) ||
      !output.findings.some(f=>f.origin==='organisation_document' && f.source_id===cap.source_id && f.excerpt===cap.excerpt)) {
      info.flags.push(`Narrative withheld: unresolved source links for ${c.id}`);
      continue;
    }
    const ids = [s.priority_id,cap.source_id];
    const score = c.score.final_score===null ? `range ${c.score.lower_bound}–${c.score.upper_bound}` : `score ${c.score.final_score}/100`;
    add('executive_decision',`${c.title}: ${c.decision.replaceAll('_',' ')}. Proposed role: ${c.role}. Score coverage ${c.score.coverage}%, ${score}.`,ids);
    add('portfolio_overview',`${c.title} · Hypothesis for ${s.affected_group}: ${s.problem}. Barrier to test: ${s.barrier}.`,ids);
    if (s.institutional_relevance) add('institutional_positioning',`Role hypothesis for ${c.title}: ${s.institutional_relevance}`,ids);
    if (s.validation_questions[0]) add('limitations',`${c.title} · ${s.validation_questions[0]}`,ids);
  }
  for (const e of portfolio?.exclusions ?? []) {
    const s = portfolio?.statements.find(item=>item.id===e.statement_id);
    const cap = portfolio?.capabilities.find(item=>item.id===s?.capability_id);
    if (s && cap) add('portfolio_overview',`Excluded hypothesis: ${s.problem}. Reason: ${e.reason}`,[s.priority_id,cap.source_id]);
  }
  for (const row of funding?.matrix ?? []) {
    const terms = funding!.criteria.filter(t=>t.route===row.route && t.id);
    const d = row.detail;
    const cap = portfolio?.capabilities.find(item=>item.id===d?.capability);
    if (d && cap && !row.exclusion && terms.some(t=>t.id===d.criterion) && cap.excerpt.includes(d.excerpt)) {
      add('financing_strategy',`${row.title} · Investigate ${row.route}. Required change: ${d.change}. Next check for ${d.owner.replaceAll('_',' ')}: ${d.next}`,[d.criterion,cap.source_id]);
    }
    if (!row.exclusion && terms.length) add('funding_landscape_summary',`${row.route} · Open condition: ${terms[0].question}`,[terms[0].id!]);
  }
  for (const gap of info.gaps.filter(g=>g.id && g.criticality==='critical').slice(0,5)) {
    add('limitations',`Outstanding check for ${gap.owner}: ${gap.description}`,[gap.id!]);
  }
  const first = info.roadmap[0];
  if (first?.gap_ids?.length) add('executive_decision',`First deliverable for ${first.owner}: ${first.deliverable}.`,[first.gap_ids[0]]);

  // Keep the editorial request small and omit raw uploads, identifiers and private review data.
  const options = Object.fromEntries(sections.map(section=>[section,candidates[section].slice(0,6)
    .map((text,index)=>({index,text:text.replace(/\s+\[[^\]]+\]$/,'')}))]));
  let order:Partial<Record<NarrativeSection,number[]>> = {};
  info.narrative_mode = 'evidence_only';
  if (concepts.length && sections.some(section=>candidates[section].length>1)) {
    try {
      const result = await structuredResearch(key,'report_narrative',
        `Edit a preliminary climate finance report in British English. For each of the seven sections select up to three
whole sentences in reading order using the supplied zero-based indices for that section only. Prefer decision-critical
constraints, documented capability, adopted priorities, duplication checks and concrete next actions. Do not rank
concepts or infer approval. Use an empty array only for empty sections. Do not return prose.`,
        schema,options,content=>{
          const selection = JSON.parse(content);
          if (!selection || Object.keys(selection).length!==sections.length) throw new Error('Invalid narrative.');
          for (const section of sections) {
            const indices = selection[section];
            if (!Array.isArray(indices) || indices.length>3 || (!indices.length && options[section].length) ||
              new Set(indices).size!==indices.length || indices.some(i=>!Number.isInteger(i) || i<0 || i>=options[section].length)) {
              throw new Error('Invalid narrative citation.');
            }
          }
          return {selection};
        },providers);
      order = result.selection;
      info.narrative_mode = 'model_assisted';
    } catch {
      info.flags.push('Narrative editing unavailable or invalid. Evidence-only assembly used; review the summary.');
    }
  }
  for (const section of sections) {
    const indices = order[section] ?? candidates[section].slice(0,3).map((_,i)=>i);
    for (const i of indices) {
      const text = candidates[section][i];
      if (words(lead[section])+words(text)<=250) lead[section] += `\n\n${text}`;
    }
  }
  info.narrative = lead;
}
