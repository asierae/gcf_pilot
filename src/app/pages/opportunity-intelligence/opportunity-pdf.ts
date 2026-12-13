import type { ExpertReview, ResearchOutput, ReviewScore } from '../../models/opportunity-review';
import type { Confidence, NarrativeSection } from '../../models/opportunity-workflow';
import { createAveraReport, type ReportFonts } from '../../shared/avera-report-pdf';
import { riskMatrix } from './risk-matrix';
import { committeeBrief } from './committee-brief';
import { fundingOptions } from './funding-options';

const label = (value?: string) => value?.replaceAll('_', ' ') || 'Unknown';
const expertGuide: Record<string,string> = {
  '01':'Expert decision','05':'Expert dispositions','06':'Reviewed financing','10':'Evidence appendix',
};
const researchGuide: Record<string,string> = {
  '01':'Research summary','02':'Institutional evidence','03':'Country landscape','05':'Project shortlist','07':'Project profiles','08':'Funding landscape','09':'Pathway matrix',
  '11':'Financing strategy','12':'Evidence gaps','13':'90-day roadmap','14':'Research log','15':'Limitations',
};

/** Render only the selected snapshot, including its original evidence when reviewed. */
export function opportunityPdf(output: ResearchOutput, revision: number, review?: ExpertReview, fonts?:ReportFonts) {
  const { market, portfolio, funding, intelligence: info } = output;
  const { paragraph: body, reference, nextPage, finish, ensureSpace, text, textRight, setCursor, setRunningTitle, pageNumber, MUTED,
    rect, wrapRows, width, NAVY, GOLD } = createAveraReport(
    review ? 'EXPERT ASSESSMENT' : 'AI RESEARCH REPORT', 'OPPORTUNITY INTELLIGENCE',
    review?.published_at ?? output.generated_at ?? 'Unknown',
    `  |  Confidential  |  Research r${revision}  |  ${review ? 'Expert v'+review.version : 'AI preliminary'}`,fonts);
  const teal = '0.04 0.41 0.40';
  const pale = '0.93 0.96 0.97';
  const white = '1 1 1';
  const paragraph = (value:string) => {
    for (const line of value.split('\n')) {
      const citation = line.match(/\s+(\[[^\]]+\])\.?$/);
      if (citation) {
        const main = line.slice(0,citation.index);
        ensureSpace(Math.min(140,wrapRows(main,495).length*15+36));
        body(main);
        reference(`${citation[1].includes(',') ? 'Sources' : 'Source'}: ${citation[1]}`);
      } else if (/https?:\/\//i.test(line)) reference(line);
      else body(line);
    }
  };
  let part = review ? 'EXPERT REVIEW' : 'PRELIMINARY RESEARCH';
  const contents = new Map<string,number>();
  const heading = (title: string, newPage = false) => {
    const rows = wrapRows(title.replaceAll('   ', ' '), 310);
    if (rows.length === 1) rows[0] = title;
    const height = 22 + rows.length * 18;
    setRunningTitle('');
    if (newPage) nextPage();
    const top = ensureSpace(height + 92);
    const section = title.slice(0,2);
    const entry = (part === 'EXPERT REVIEW' ? expertGuide : researchGuide)[section];
    if (entry && !contents.has(entry)) contents.set(entry,pageNumber());
    rect(48, top - height + 8, 499, height, NAVY);
    rect(48, top - height + 8, 4, height, GOLD);
    rows.forEach((row,i) => text(64, top - 17 - i*18, row, 14, 'F2', white));
    setCursor(top - height - 15);
    setRunningTitle(`${part}    /    ${rows[0]}    /    Continued`);
  };
  const subhead = (value:string) => {
    const rows = wrapRows(value, 400);
    ensureSpace(64 + rows.length * 15);
    for (const row of rows) {
      const top = ensureSpace(16);
      rect(48,top-5,499,17,pale);
      text(55,top,row,10,'F2',teal);
      setCursor(top-16);
    }
    setCursor(ensureSpace(0)-7);
  };
  const institutions=(conceptId:string,expert?:ExpertReview)=>{
    const options=fundingOptions(output,conceptId,expert);
    subhead('Recommended Funding Institutions');
    paragraph(options.note);
    if(!options.hasCapital) paragraph('No primary or alternative capital provider established for this project.');
    for(const group of options.groups) {
      for(const card of group.cards) {
        ensureSpace(146);
        subhead(`${group.label} / ${card.name}`);
        paragraph(`${card.fit} | ${card.instrument}`);
        if(card.instruments) paragraph(card.instruments);
        if(!expert && card.matched.length) paragraph(`Matching filters: ${card.matched.join(', ')}`);
        paragraph(`Why it fits: ${card.why}`);
        paragraph(`Published financing terms: ${card.limits.join('\n') || 'No verified amount for this route.'}`);
        paragraph(`Conditions: ${card.conditions}${card.external ? ' External confirmation required.' : ''}`);
        if(card.criterion) reference(`Published criterion: "${card.criterion}"`);
        if(card.evidence?.length) reference(`Evidence: ${card.evidence.join(', ')}`);
        paragraph(`Next step / ${card.owner}: ${card.next}`);
        if(card.checked) paragraph(`Source checked: ${card.checked.slice(0,10)}. Recheck before applying.`);
        for(const link of card.links) reference(`${link.label}: ${link.url}`);
        if(card.website) reference(`Official website: ${card.website}`);
      }
    }
    if(options.pending.length) paragraph(`Further verification required: ${options.pending.map(([route])=>route).join('; ')}.`);
    const exclusions=options.rejected.filter(([route])=>funding?.matrix.some(r=>r.concept_id===conceptId && r.route===route));
    if(exclusions.length) {
      subhead(options.labels.excluded);
      for(const [route,reason] of exclusions) paragraph(`${route}: ${reason}`);
    }
    if(options.rejected.length>exclusions.length) paragraph('See Funding landscape in the preliminary report for wider exclusions.');
  };
  // Keep each row together when possible. Repeat the column labels on page breaks.
  const table = (headers:string[], widths:number[], data:string[][]) => {
    let first = true;
    for (const [index, row] of data.entries()) {
      const cells = row.map((value,i) => wrapRows(value || 'Unknown',widths[i]-16));
      const lines = Math.max(1,...cells.map(cell=>cell.length));
      for (let offset=0;offset<lines;offset+=36) {
        const height = 12 + Math.min(lines-offset,36)*14;
        const before = ensureSpace(0);
        let top = ensureSpace(height + (first ? 24 : 0));
        if (first || top !== before) {
          rect(48,top-12,499,22,teal);
          let x = 56;
          headers.forEach((name,i)=>{ text(x,top-4,name,9,'F2',white); x+=widths[i]; });
          top -= 22;
          first = false;
        }
        rect(48,top+10-height,499,height,index%2 ? '0.98 0.98 0.99' : pale);
        let x = 56;
        cells.forEach((cell,i)=>{
          cell.slice(offset,offset+36).forEach((value,j)=>text(x,top-5-j*14,value,9,i ? 'F1':'F2',NAVY));
          x+=widths[i];
        });
        setCursor(top-height);
      }
    }
    if (data.length) setCursor(ensureSpace(0)-14);
  };
  const distribution = (title:string, values:string[]) => {
    if (!values.length) return;
    const counts = new Map<string,number>();
    for (const value of values) counts.set(value,(counts.get(value) ?? 0)+1);
    ensureSpace(48+counts.size*19);
    subhead(`${title}  /  ${values.length} total`);
    for (const [name,n] of counts) {
      const top = ensureSpace(19);
      text(48,top,label(name),9,'F2',NAVY);
      rect(218,top,290,7,pale);
      rect(218,top,290*n/values.length,7,teal);
      textRight(545,top,String(n),10,'F2',NAVY);
      setCursor(top-19);
    }
  };
  const list = (name: string, values?: string[]) => {
    for (const value of values ?? []) paragraph(`${name}: ${value}`);
  };
  const narrative = (section:NarrativeSection) => {
    for (const part of info?.narrative?.[section]?.split('\n\n') ?? []) paragraph(part);
  };
  const meter = (caption:string, end:number, color:string, start=0) => {
    const top = ensureSpace(20);
    text(48, top, caption, 10, 'F2', NAVY);
    rect(307, top, 240, 6, '0.89 0.92 0.95');
    if (end > start) rect(307 + start * 2.4, top, (end - start) * 2.4, 6, color);
    setCursor(top - 20);
  };
  const score = (result: ReviewScore, confidence?: Confidence | null) => {
    // Keep a short scoring profile on one page, including its citations.
    const profileHeight = result.dimensions.reduce((h,d) =>
      h + 20 + (d.rationale ? wrapRows(d.rationale,495).length*15 + 7 : 0) +
      (d.evidence_ids?.length ? wrapRows(`Sources: [${d.evidence_ids.join(', ')}]`,477).length*14 + 7 : 0),confidence ? 83 : 63);
    ensureSpace(profileHeight <= 640 ? profileHeight : 144);
    subhead('Scoring profile  /  0 - 100');
    if (result.final_score == null && (result.lower_bound == null || result.upper_bound == null)) {
      paragraph('Opportunity score and range unavailable.');
    } else if (result.final_score == null) {
      meter(`Range: ${result.lower_bound}-${result.upper_bound}  |  No final ranking`, result.upper_bound, GOLD, result.lower_bound);
    } else {
      meter(`Opportunity score: ${result.final_score}/100`, result.final_score, GOLD);
    }
    if(result.coverage==null) paragraph('Score coverage: Unknown');
    else meter(`Score coverage: ${result.coverage}%`, result.coverage, '0.22 0.46 0.68');
    if (confidence) meter(`Evidence confidence: ${confidence.percent}% / ${confidence.band}`, confidence.percent, '0.05 0.46 0.41');
    for (const d of result.dimensions) {
      ensureSpace(d.rationale || d.evidence_ids?.length ? 64 : 20);
      meter(`${label(d.dimension)}${d.weight==null?'':` (${d.weight}%)`}: ${d.score ?? 'Unknown'}`, d.score ?? 0, teal);
      if (d.rationale || d.evidence_ids?.length) paragraph((d.rationale || '') +
        (d.evidence_ids?.length ? ` [${d.evidence_ids.join(', ')}]` : ''));
    }
  };
  const exclusion = (item?: { reason: string; quote: string; source: string } | null) => {
    if (item) {
      paragraph(`Excluded: ${item.reason}`);
      reference(`"${item.quote}"\n${item.source}`);
    }
  };

  const y = ensureSpace(60);
  text(48,y,'OPPORTUNITY INTELLIGENCE    /    '+part,10,'F2',teal);
  setCursor(y-32);
  for (const row of wrapRows(info?.institution || 'Opportunity Intelligence',200)) {
    const top = ensureSpace(28);
    text(48,top,row,21,'F2',NAVY);
    setCursor(top-28);
  }
  setCursor(ensureSpace(0)-4);
  paragraph(`Market: ${market?.country ?? 'Unknown'}  |  Research date: ${output.generated_at?.slice(0,10) ?? 'Unknown'}  |  Research r${revision}${review ? `  |  Expert v${review.version}` : ''}`);
  const concepts = review ? review.scoring.concepts : portfolio?.concepts ?? [];
  const metrics = [['DOCUMENTS',output.documents_processed],['FINDINGS',output.findings?.length],
    ['CONCEPTS',concepts.length],['PATHWAY CHECKS',review ? review.scoring.funding?.matrix.length : funding?.matrix?.length]];
  const baseline = ensureSpace(80);
  metrics.forEach(([name,count],i)=>{
    const x = 48+i*126;
    rect(x,baseline-47,121,55,pale);
    rect(x,baseline+6,121,2,teal);
    text(x+10,baseline-10,String(name),8,'F2',teal);
    text(x+10,baseline-35,String(count ?? 'Unknown'),16,'F2',NAVY);
  });
  setCursor(baseline-72);
  if (review) subhead(`Expert decision: ${label(review.decision)}  /  AVERA reviewer: ${review.reviewer}`);
  else if (info) reference(`Preliminary AI research  /  Not expert validated  /  Methodology ${info.versions.methodology}`);
  if (concepts.length) {
    subhead('Concept comparison  /  Opportunity score or possible range');
    for (const c of concepts) {
      const rows = wrapRows(c.title,405);
      ensureSpace(rows.length*14+38);
      for (const row of rows) {
        const top = ensureSpace(14);
        text(48,top,row,10,'F2',NAVY);
        setCursor(top-14);
      }
      const s = c.score;
      if(s.final_score==null && (s.lower_bound==null || s.upper_bound==null)) {
        paragraph(`${label(c.decision)} / Score unavailable`);
        continue;
      }
      meter(`${label(c.decision)}  /  ${s.final_score ?? `${s.lower_bound} - ${s.upper_bound}`}`,
        s.final_score ?? s.upper_bound,s.final_score == null ? GOLD : teal,s.final_score == null ? s.lower_bound : 0);
    }
    paragraph('Gold bands show the range of possible scores when evidence is missing. Compare final scores only (teal bars, out of 100). Neither measure predicts funding approval.');
  }
  if (info?.versions.model === 'synthetic-demo') subhead('Demo dataset  /  Synthetic evidence, not a client assessment');
  const disclaimer = review
    ? "This Expert-Validated AVERA Assessment reflects AVERA's professional review of the available evidence and stated assumptions on the date shown. It is not an approval, eligibility determination or commitment by any funder, government authority or implementing institution. Conditions listed must be verified before commitment of funds."
    : 'This AI Research Report is preliminary and has not been validated by an AVERA expert. It does not establish funder eligibility, government support, financing approval, investment return or guaranteed climate impact. No external party has been contacted and no submission has been made on your behalf.';
  paragraph(disclaimer);
  paragraph('This assessment does not establish unmet need.');
  const indexTop = ensureSpace(166);
  const indexPage = pageNumber();
  subhead('Report guide  /  Page');
  if (review) {
    const details = review.scoring.details;
    heading('01   Expert executive summary',true);
    paragraph(`${review.reviewer}  |  ${review.published_at}  |  Decision: ${label(review.decision)}`);
    if (details?.concepts?.length) {
      subhead('Investment committee brief / Expert review order');
      table(['Concept','Disposition','Readiness','Outstanding issues'],[144,105,104,146],
        [...details.concepts].sort((a,b)=>a.rank-b.rank).map(c=>[
          `${c.rank}. ${concepts.find(item=>item.id===c.id)?.title || c.id}`,label(c.status),label(c.readiness),c.blockers || 'Not recorded']));
    }
    if (details?.conditions) { subhead('Conditions for proceeding'); paragraph(details.conditions); }
    if (details?.next) { subhead('Next action'); paragraph(details.next); }
    subhead('Expert assessment and rationale');
    paragraph(review.assessment);
    paragraph(`Reason: ${review.rationale}`);
    heading('02   Scope of review');
    paragraph(details?.scope || 'Scope not recorded in this version.');
    heading('03   Changes from preliminary research');
    if (details?.changes?.length) {
      table(['Item','Preliminary','Expert review','Reason'],[92,121,121,165],
        details.changes.map(change=>[change.item,change.before,change.after,change.reason]));
    } else paragraph('No material changes recorded in this version.');
    heading('04   Institutional positioning');
    for (const c of details?.concepts ?? []) paragraph(`${c.id} / ${c.role}\nBlockers: ${c.blockers || 'Not recorded'}`);
    heading('05   Expert concept dispositions');
    for (const c of [...(details?.concepts ?? [])].sort((a,b)=>a.rank-b.rank)) {
      const project=review.scoring.concepts.find(item=>item.id===c.id);
      subhead(`${c.rank}. ${project?.title || c.id} / ${c.id}`);
      paragraph(`Disposition: ${label(c.status)} | Readiness: ${label(c.readiness)}\n${c.reason}`);
      if(project) paragraph(`Project decision: ${label(project.decision)}`);
      institutions(c.id,review);
      subhead(`Delivery and review checks / ${c.id}`);
      paragraph(`Activities: ${c.activities}\nPartners: ${c.partners}\nRisks: ${c.risks}\nIndicators: ${c.indicators}`);
      table(['Review gate','Expert finding'],[245,254],Object.entries(c.gates).map(([k,v])=>[label(k),label(v)]));
      if(project) score(project.score);
    }
    for (const c of review.scoring.concepts) {
      if(details?.concepts.some(d=>d.id===c.id)) continue;
      heading(`Reviewed concept: ${c.id}`);
      paragraph(`${c.title}  |  Decision: ${label(c.decision)}`);
      score(c.score);
    }
    for (const edit of review.scoring.overrides) {
      paragraph(`Correction: ${edit.concept_id} / ${label(edit.dimension)}: ${edit.score ?? 'Unknown'} - ${edit.reason} [${edit.evidence_id || 'No citation'}]`);
    }
    heading('06   Reviewed financing strategy',true);
    distribution('Reviewed pathway designations',details?.routes.map(r=>r.designation) ?? []);
    if (!details?.routes.some(r => ['Primary','Alternative'].includes(r.designation))) paragraph('No primary or alternative route confirmed.');
    for (const r of details?.routes ?? []) paragraph(`${r.concept_id} / ${r.route}: ${r.fitAction ? r.fitAction+' - ' : ''}${r.designation} | ${r.owner} | External confirmation: ${r.external ? 'Required' : 'Not requested'}\n${r.conditions}`);
    for (const row of review.scoring.funding?.matrix ?? []) {
      paragraph(`${row.concept_id} / ${row.route}  |  Reviewed fit: ${row.fit}`);
      exclusion(row.exclusion);
      for (const f of row.findings) {
        paragraph(`${f.question} ${f.outcome}: ${f.reason}`);
        reference(`[${f.evidence_id}] "${f.excerpt}"`);
      }
      list('Pending', row.pending);
    }
    heading('07   Conditions to proceed');
    paragraph(details?.conditions || 'Not recorded');
    heading('08   Residual risks and uncertainties');
    paragraph(details?.risks || 'Not recorded');
    heading('09   Next engagement');
    paragraph(details?.next || 'Not recorded');
    heading('10   Evidence appendix',true);
    distribution('Claim decisions',details?.claims.map(c=>c.action) ?? []);
    for (const [id,note] of Object.entries(details?.evidence_notes ?? {})) paragraph(`[${id}] Expert review: ${note}`);
    details?.claims.forEach((claim,i) => {
      const finding = output.findings[i];
      if (finding) reference(`[${finding.source_id}] ${finding.excerpt}`);
      paragraph(`${claim.action}: ${claim.replacement} ${claim.note}`);
    });
    heading('11   Limitations');
    paragraph(disclaimer);
    part = 'PRELIMINARY RESEARCH';
  }
  heading('01   Preliminary AI research / Executive decision',true);
  if (review) paragraph('The following pages reproduce the original research. Use the expert decision above if the two assessments differ.');
  const brief=committeeBrief(output);
  if (brief.length) {
    subhead('Investment committee brief / Preliminary research');
    paragraph('Decide which checks to commission before committing capital. Ranges are not rankings or funding probabilities.');
    table(['Concept / decision','Score','Coverage','Confidence','Readiness'],[157,78,65,91,108],
      brief.map(r=>[`${r.id}: ${r.title} / ${r.decision}`,r.score,r.coverage,r.confidence,r.readiness]));
    table(['Concept / critical gaps','Investigate first','Owner / timing','Next check'],[114,105,98,182],
      brief.map(r=>[`${r.id} / ${r.critical}`,r.route,`${r.next?.owner || 'Unknown'}${r.days?' / Days '+r.days:''}`,
        r.next ? `${r.next.description} ${r.next.id?'['+r.next.id+']':''} / ${r.next.method}` : 'No check recorded. Verify the source documents.']));
  }
  subhead('What the evidence supports');
  if (info?.narrative) narrative('executive_decision');
  else {
    for (const c of portfolio?.concepts ?? []) paragraph(`${c.title}: ${label(c.decision)} / ${c.role}`);
    paragraph(info?.strategy ?? 'No verified financing strategy recorded.');
  }
  const first = info?.roadmap[0];
  subhead(first ? `First portfolio action  /  ${first.owner}  /  Days ${first.days}` : 'First portfolio action');
  paragraph(first?.action ?? 'Check source evidence before advancing.');
  if (first?.deliverable) paragraph(`Expected output: ${first.deliverable}`);
  subhead('How to read the assessment');
  table(['Measure','Question it answers'],[138,361],[
    ['Score coverage','What share of the weighted assessment could be scored? Unknown is not zero.'],
    ['Evidence confidence','How well do the cited records support the claims? This is separate from the opportunity score.'],
    ['Readiness','How far has the project progressed towards implementation?'],
    ['Pathway fit','Which financing options merit further checks? A potential fit does not confirm eligibility.'],
  ]);
  distribution('Evidence checks',output.evidence_checks?.map(c=>c.outcome) ?? []);
  heading('02   Institutional positioning');
  narrative('institutional_positioning');
  if (output.scan) {
    const source=output.scan.provider==='local'?'On-device OCR (applicant supplied)':output.scan.provider==='gemini'?'Gemini visual review':'Google Cloud Vision';
    paragraph(`${source}: ${output.scan.transcribed_pages} of ${output.scan.requested_pages} pages transcribed. Check the original pages. Transcripts are excluded from automated conclusions and scores.`);
  }
    if (info?.financial_facts?.length) {
    subhead('Reported financial figures');
    paragraph('Original currency, full units. These amounts do not establish available project funding.');
    for (const f of info.financial_facts) {
      reference(`${label(f.metric)} / ${f.period}: ${f.currency} ${f.value} [${f.evidence_ids.join(', ')}]`);
      for (const location of f.locations ?? []) reference(`Table reference: ${location}`);
    }
  }
  paragraph(`Documents processed: ${output.documents_processed ?? 'Unknown'}  |  Findings: ${output.findings?.length ?? 0}  |  Concepts: ${portfolio?.concepts?.length ?? 0}`);
  if (output.document_sources?.length) subhead('Documents used  /  Match bracketed IDs to the original records');
  for (const doc of output.document_sources ?? []) reference(`[${doc.id}] ${doc.name} / ${doc.section}`);
  for (const f of output.findings ?? []) {
    ensureSpace(64);
    paragraph(`${label(f.category)} / ${label(f.origin)}`);
    reference(`[${f.source_id}] "${f.excerpt}"`);
  }
  list('Verification', output.questions);
  list('Limitation', output.limitations);
  if (market) {
    heading('03   Country opportunity landscape',true);
    narrative('country_opportunity_landscape');
    if (info?.policy_targets?.length) {
      paragraph('Quantified policy targets / These are policy objectives, not expected project outcomes.');
      for (const t of info.policy_targets) paragraph(`${t.objective} ${t.basis==='relative_change'?'by':'to'} ${t.value} ${t.unit} by ${t.year} / Baseline: ${t.baseline} [${t.evidence_ids.join(', ')}]`);
    }
    paragraph(`Public sources checked: ${market.retrieved_at?.slice(0,10) ?? 'Unknown'}`);
    for (const p of market.policies ?? []) {
      subhead(p.title);
      reference(`[${p.id}] ${p.issuer} / ${p.section} / ${p.status} / ${p.effective_from} - ${p.effective_to}\n"${p.excerpt}"\n${p.url}`);
      if (p.submission_registry) reference(`UNFCCC submission: ${p.submitted_at}\n${p.submission_registry}`);
      if (p.publication_index) reference(`Government publication and programme period:\n${p.publication_index}`);
      for (const quote of [p.status_quote, p.period_quote, p.territory_quote]) if (quote) reference(`Policy evidence: ${quote}`);
      for (const [field,value] of Object.entries(p.context ?? {})) if (value) paragraph(`${label(field)}: ${value}`);
    }
    subhead(`Comparable projects / ${market.projects?.length ?? 0} records`);
    paragraph('These records help check overlap. They do not establish unmet demand or interest in this project.');
    for (const p of market.projects ?? []) {
      subhead(`Comparable project: ${p.title}`);
      reference(`[${p.id}] Status: ${p.status || 'Unknown'} / Approval date: ${p.approval_date || 'Unknown'}\n${p.excerpt ? '"'+p.excerpt+'"\n' : ''}${p.url}`);
    }
    list('Market gap', market.gaps);
  }
  if (portfolio) {
    heading('04   Opportunity longlist',true);
    narrative('portfolio_overview');
    for (const c of portfolio.capabilities ?? []) reference(`${c.id} [${c.source_id}]: ${c.excerpt}`);
    for (const s of portfolio.statements ?? []) {
      subhead(`${s.id} / Capability: ${s.capability_id} / Policy: ${s.priority_id}`);
      paragraph(`Problem to validate: ${s.problem || 'Not recorded'}\nAffected group: ${s.affected_group || 'Not recorded'}\nPotential barrier: ${s.barrier || 'Not recorded'}\nClimate rationale: ${s.climate_rationale || 'Not recorded'}`);
      if (s.institutional_relevance) paragraph(`Institutional role hypothesis: ${s.institutional_relevance}`);
      list('Validate', s.validation_questions);
    }
    heading('05   Project shortlist');
    if (!portfolio.concepts.length) paragraph('Insufficient evidence for a shortlist.');
    table(['Project','Readiness','Score','Coverage','Confidence'],[165,102,65,68,99],portfolio.concepts.map(c=>{
      const confidence = info?.confidence?.[c.id];
      return [c.title,label(c.readiness),String(c.score.final_score ?? 'Incomplete'),c.score.coverage==null?'Unknown':`${c.score.coverage}%`,confidence ? `${confidence.percent}% ${confidence.band}` : 'Unknown'];
    }));
    for (const c of portfolio.concepts) {
      const confidence = info?.confidence[c.id];
      if (confidence) paragraph(`${c.id}: ${confidence.basis}`);
    }
    heading('06   Excluded opportunities');
    if (!portfolio.exclusions?.length) paragraph('No individual exclusions recorded.');
    for (const e of portfolio.exclusions ?? []) paragraph(`Excluded: ${e.statement_id}${e.category ? ' / '+label(e.category) : ''} - ${e.reason}`);
    list('Portfolio gap', portfolio.gaps);
    for (const c of portfolio.concepts ?? []) {
      heading(`07   Project concept / ${c.id}`,true);
      subhead(c.title);
      if (output.evidence_checks?.some(v=>v.concept_id===c.id && v.outcome!=='supported' && (v.kind==='role' || v.kind==='policy'))) {
        paragraph('The proposed role or policy link requires expert review. See the claim checks in section 14.');
      }
      paragraph(`Opportunity: ${c.statement_id}  |  Readiness: ${label(c.readiness)}  |  Preliminary decision: ${label(c.decision)}`);
      const summary=brief.find(item=>item.id===c.id);
      if(summary?.next) {
        const gap=summary.next;
        paragraph(`Next check / ${gap.owner}${summary.days ? ' / Days '+summary.days : ''}: ${gap.description}\nHow to verify: ${gap.method}`);
      }
      institutions(c.id);
      subhead('Project rationale and delivery');
      const statement=portfolio.statements?.find(s=>s.id===c.statement_id);
      if(statement?.problem) paragraph(`Problem to validate: ${statement.problem}`);
      if(statement?.climate_rationale) paragraph(`Climate rationale: ${statement.climate_rationale} [${statement.priority_id}]`);
      if(statement?.barrier) paragraph(`Potential barrier: ${statement.barrier}`);
      paragraph(`Proposed role: ${c.role || 'Not established'}  |  Beneficiaries: ${c.beneficiaries || 'Not established'}`);
      if (c.sector) paragraph(`${c.sector} / ${label(c.climate_focus)} / ${c.geography || 'Location to verify'}`);
      list('Proposed indicator',c.indicators);
      for (const f of c.finance_hypotheses ?? []) paragraph(`Financing hypothesis: ${f.instrument} / ${f.rationale}`);
      list('Activity', c.activities);
      list('Partner hypothesis', c.partner_hypotheses);
      if (c.risks?.length) subhead('Risks and mitigations');
      const matrix = riskMatrix(output, c);
      if (matrix) {
        const top = ensureSpace(166);
        text(48, top, `Documented impact and probability  /  ${matrix.count} of ${c.risks.length} risks`, 10, 'F2', NAVY);
        text(48, top - 18, 'Impact', 9, 'F2', MUTED);
        text(132, top - 18, 'Probability', 9, 'F2', MUTED);
        matrix.levels.forEach((level,j) => text(132 + j * 140, top - 34, level, 10, 'F2', NAVY));
        matrix.rows.forEach((row,i) => {
          const y = top - 54 - i * 22;
          text(48, y, row.impact, 10, 'F2', NAVY);
          row.cells.forEach((ids,j) => {
            const x = 132 + j * 140;
            rect(x - 4, y - 6, 136, 20, ids ? '0.99 0.93 0.78' : '0.93 0.95 0.97');
            text(x, y, ids || '-', 8, 'F2', NAVY);
          });
        });
        setCursor(top - 120);
      }
      c.risks?.forEach((risk,i) => {
        const response = c.risk_responses?.[i];
        ensureSpace(matrix ? 70 : 48);
        if (matrix) {
          const rating = matrix.ratings[i];
          paragraph(rating ? `${rating.id} / Impact: ${rating.impact} / Probability: ${rating.probability} / Source: ${rating.source}`
            : `R${i + 1} / Insufficient evidence to plot`);
        }
        paragraph(`Risk (${response?.severity ?? 'unknown'} severity): ${risk}` +
          (response ? `\nMitigation: ${response.mitigation}` : ''));
      });
      if(c.missing_evidence?.length || summary?.timeline.length) subhead('Evidence and preparation');
      list('Missing evidence', c.missing_evidence);
      if(summary?.timeline.length) table(['Days','Owner','Deliverable','Checks in section 12'],[64,112,215,108],
        summary.timeline.map(s=>[s.days,s.owner,s.deliverable,s.related.map(g=>g.id).join(', ')]));
      score(c.score, info?.confidence?.[c.id]);
    }
  }
  if (funding) {
    heading('08   Funding landscape',true);
    distribution('Preliminary pathway fit',funding.matrix.map(r=>r.fit));
    narrative('funding_landscape_summary');
    if(funding.calls?.length) {
      subhead('Specific calls for proposals');
      paragraph('Snapshot only. Check for amendments and confirm applicant rules before use. Dates do not establish eligibility or availability.');
      for(const call of funding.calls) {
        subhead(`${call.title} / ${call.status}`);
        paragraph(`Checked ${call.checked_at.slice(0,10)}${call.deadline ? ' / Deadline '+call.deadline.slice(0,16).replace('T',' ')+' UTC' : ''}`);
        list('Verification pending',call.outstanding);
        for(const [index,url] of call.sources.entries()) {
          reference(`[${index+1}] ${url}`);
          for(const item of call.evidence.filter(e=>e.source===url)) paragraph(`${item.label} [${index+1}]: "${item.quote}"`);
        }
      }
    }
    const studies=new Map(funding.research?.map(item=>[item.route,item]));
    if(studies.size) {
      const verified=[...studies.values()].filter(s=>s.matches.length===s.expected).length;
      subhead(`Source checks / ${verified} of ${studies.size} routes matched all requested passages`);
      paragraph('A match confirms the published wording, not an open call, available capital or eligibility. Complementary partners are not sources of project capital for the role shown.');
    }
    // Keep source links with their routes, but print identical screening rationale only once.
    const groups = new Map<string,{fit:string; reason:string; action:string; routes:string[]}>();
    for (const r of info?.landscape ?? []) {
      const key = JSON.stringify([r.fit,r.reason,r.action]);
      const group = groups.get(key) ?? {fit:r.fit,reason:r.reason,action:r.action,routes:[]};
      const study=studies.get(r.route);
      const checks=study?` / ${study.matches.length} of ${study.expected} passages / ${study.purpose}`:'';
      group.routes.push(r.route + checks + (r.source ? `\n${r.source}` : ''));
      groups.set(key,group);
    }
    for (const {fit,reason,action,routes} of groups.values()) {
      subhead(`${label(fit)}  /  ${routes.length} ${routes.length===1 ? 'route' : 'routes'}`);
      paragraph(`${reason} ${action}`);
      const unlinked = routes.filter(route=>!route.includes('\n'));
      if (unlinked.length) paragraph(unlinked.join('  |  '));
      for (const route of routes) if (route.includes('\n')) reference(route);
    }
    heading('09   Concept-to-pathway matrix');
    table(['Concept','Financing pathway','Preliminary fit'],[100,257,142],funding.matrix.map(r=>[r.concept_id,r.route,label(r.fit)]));
    heading('10   Pathway evidence and conditions',ensureSpace(0)<440);
    paragraph(`Criteria checked: ${funding.checked_at?.slice(0,10) ?? 'Unknown'}`);
    for (const c of funding.criteria ?? []) {
      ensureSpace(65);
      paragraph(c.route);
      reference(`${c.id ? '['+c.id+'] ' : ''}"${c.quote}"\n${c.source ?? funding.source}`);
    }
    for (const row of funding.matrix ?? []) {
      subhead(`${row.concept_id} / ${row.route}  |  Fit: ${label(row.fit)}`);
      if (row.purpose) paragraph(`${row.purpose}${row.complementary_only ? ' / Complementary only' : ''}${row.complete_terms ? '' : ' / Published checks incomplete'}`);
      const d = row.detail;
      if (d) {
        paragraph(`${d.rationale}\nRequired change: ${d.change}\n${d.owner}: ${d.next}`);
        reference(`[${d.capability} / ${d.criterion}] ${d.excerpt}`);
      }
      exclusion(row.exclusion);
      list('Open question', row.questions);
    }
    list('Funding gap', funding.gaps);
  }
  if (info) {
    heading('11   Financing strategy',ensureSpace(0)<500);
    if (info.narrative) narrative('financing_strategy');
    else paragraph(info.strategy);
    for (const [id,strategy] of Object.entries(info.concept_strategies ?? {})) {
      subhead(portfolio?.concepts.find(c=>c.id===id)?.title || id);
      paragraph(`${id}: ${strategy.summary}`);
      paragraph(`Primary route: ${strategy.recommended_primary || 'Not established'}  |  Alternative: ${strategy.recommended_alternative || 'Not established'}`);
      for (const structure of strategy.structures ?? []) {
        subhead(`Hypothesis: ${structure.title}`);
        const [left, right] = structure.components;
        if (left && right && structure.components.length === 2) {
          const top = ensureSpace(48);
          for (const [x, part] of [[48, left], [317, right]] as const) {
            rect(x, top - 14, 230, 28, NAVY);
            text(x + 10, top - 3, part.component, 10, 'F2', '1 1 1');
          }
          text(290, top - 4, structure.kind === 'preparation' ? '->' : '+', 13, 'F2', NAVY);
          setCursor(top - 32);
        }
        for (const part of structure.components) paragraph(`${part.component}: ${part.instrument} / ${part.pathway_id}\n${part.rationale} [${part.evidence_ids.join(', ')}]`);
        paragraph(`Verify before proceeding: ${structure.verification}`);
        paragraph(structure.limitation);
      }
      for (const check of strategy.checks) paragraph(`${check.route} / ${label(check.owner)}: ${check.next} [${check.evidence_ids.join(', ') || 'Unknown'}]`);
    }
    heading('12   Evidence gap register',ensureSpace(0)<500);
    distribution('Gaps by priority',info.gaps.map(g=>g.criticality));
    table(['ID / Priority','Concept / Evidence needed','Owner / Action / Unlocks'],[80,222,197],
      info.gaps.map(g=>[`${g.id ?? ''}\n${g.criticality.toUpperCase()}`,`${g.concept}\n${g.description}`,`${g.owner}: ${g.method}\n${g.unlocks}`]));
    const phases = info.roadmap.map(r => {
      const rows = [
        ...wrapRows(r.action, width - 132).map(value => ({ value, color: NAVY })),
        ...wrapRows(`Deliverable: ${r.deliverable}`, width - 132).map(value => ({ value, color: '0.05 0.38 0.35' })),
        ...(r.gap_ids?.length ? wrapRows(`Evidence register: ${r.gap_ids.join(', ')}`, width - 132)
          .map(value => ({ value, color: MUTED })) : []),
      ];
      return { title: `Days ${r.days}  /  ${r.owner}`, rows, height: 36 + rows.length * 15 };
    });
    heading('13   90-day preparation roadmap',phases.length>0);
    phases.forEach((phase, index) => {
      const top = ensureSpace(phase.height);
      rect(48, top - 7, 20, 20, NAVY);
      text(55, top - 1, String(index + 1), 10, 'F2', GOLD);
      text(80, top, phase.title, 11, 'F2', NAVY);
      setCursor(top - 20);
      for (const row of phase.rows) {
        const baseline = ensureSpace(15);
        rect(57, baseline - 3, 2, 15, GOLD);
        text(80, baseline, row.value, 10, 'F1', row.color);
        setCursor(baseline - 15);
      }
      setCursor(ensureSpace(0) - 16);
    });
    heading('14   Research log',!!output.evidence_checks?.length);
    reference(`Methodology ${info.versions.methodology} | Taxonomy v${info.versions.taxonomy} | Prompt ${info.versions.prompt}`);
    for (const check of output.evidence_checks ?? []) {
      subhead(`[${check.id}] ${check.concept_id} / ${label(check.subject)}: ${check.outcome}`);
      paragraph(`Interpretation tested: ${check.claim}\n${check.reason}`);
      reference([check.passage && `"${check.passage}"`,check.criterion && `Published condition: "${check.criterion}"`,
        `Sources: ${check.evidence_ids.join(', ') || 'Unavailable'}`].filter(Boolean).join('\n'));
    }
    paragraph(`Sources and claims: sections 02-04 and 10. ${market?.policies.length ?? 0} policies, ${market?.projects.length ?? 0} comparators checked.`);
    list('Review flag',info.flags);
  }
  heading('15   Limitations');
  narrative('limitations');
  paragraph('This AI Research Report is preliminary and has not been validated by an AVERA expert. It does not establish funder eligibility, government support, financing approval, investment return or guaranteed climate impact. No external party has been contacted and no submission has been made on your behalf.');
  return finish(page=>{
    if (info) {
      const v = info.versions;
      const versions = `Methodology ${v.methodology}  |  Report ${v.report}  |  Taxonomy ${v.taxonomy}  |  Model ${v.model}  |  Prompt version ${v.prompt}`;
      wrapRows(versions,670).slice(0,2).forEach((row,i)=>text(48,20-i*9,row,7,'F1',MUTED));
    }
    if (page !== indexPage) return;
    [...contents].forEach(([name,number],i)=>{
      const x = 48 + i%2 * 256;
      const top = indexTop - 25 - Math.floor(i/2)*17;
      text(x,top,name,9,'F1',NAVY);
      textRight(x+236,top,String(number),9,'F2',teal);
      rect(x,top-5,240,.5,pale);
    });
  });
}
