import type { ExpertReview, ResearchOutput, ReviewScore } from '../../models/opportunity-review';
import type { Confidence, NarrativeSection } from '../../models/opportunity-workflow';
import { createAveraReport, type ReportFonts } from '../../shared/avera-report-pdf';
import { riskMatrix } from './risk-matrix';

const label = (value?: string) => value?.replaceAll('_', ' ') || 'Unknown';

/** Render only the selected snapshot, including its original evidence when reviewed. */
export function opportunityPdf(output: ResearchOutput, revision: number, review?: ExpertReview, fonts?:ReportFonts) {
  const { market, portfolio, funding, intelligence: info } = output;
  const { heading, paragraph, nextPage, finish, ensureSpace, text, setCursor, MUTED,
    rect, wrapRows, width, NAVY, GOLD } = createAveraReport(
    review ? 'EXPERT ASSESSMENT' : 'AI RESEARCH REPORT', 'OPPORTUNITY INTELLIGENCE',
    review?.published_at ?? output.generated_at ?? 'Unknown',
    `  |  Confidential  |  Research r${revision}  |  ${review ? 'Expert v'+review.version : 'AI preliminary'}  |  Methodology ${info?.versions.methodology ?? 'unknown'}`+
      (info ? `  |  Taxonomy ${info.versions.taxonomy}  |  ${info.versions.prompt}` : ''),fonts);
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
    ensureSpace(confidence ? 80 : 60);
    if (result.final_score == null) {
      meter(`Range: ${result.lower_bound}-${result.upper_bound}  |  No final ranking`, result.upper_bound, GOLD, result.lower_bound);
    } else {
      meter(`Opportunity score: ${result.final_score}/100`, result.final_score, GOLD);
    }
    meter(`Score coverage: ${result.coverage}%`, result.coverage, '0.22 0.46 0.68');
    if (confidence) meter(`Evidence confidence: ${confidence.percent}% / ${confidence.band}`, confidence.percent, '0.05 0.46 0.41');
    for (const d of result.dimensions) {
      paragraph(`${label(d.dimension)} (${d.weight}%): ${d.score ?? 'Unknown'}  ${d.rationale}` +
        (d.evidence_ids?.length ? ` [${d.evidence_ids.join(', ')}]` : ''));
    }
  };
  const exclusion = (item?: { reason: string; quote: string; source: string } | null) => {
    if (item) paragraph(`Excluded: ${item.reason}\n"${item.quote}"\n${item.source}`);
  };

  const y = ensureSpace(60);
  text(48, y, 'Opportunity Intelligence', 16, 'F2');
  text(48, y - 18, `Research revision ${revision}` + (review ? `  |  Expert version ${review.version}` : ''), 9, 'F1', MUTED);
  setCursor(y - 42);
  paragraph(`Market: ${market?.country ?? 'Unknown'}  |  Research date: ${output.generated_at ?? 'Unknown'}`);
  const disclaimer = review
    ? "This Expert-Validated AVERA Assessment reflects AVERA's professional review of the available evidence and stated assumptions on the date shown. It is not an approval, eligibility determination or commitment by any funder, government authority or implementing institution. Conditions listed must be verified before commitment of funds."
    : 'This AI Research Report is preliminary and has not been validated by an AVERA expert. It does not establish funder eligibility, government support, financing approval, investment return or guaranteed climate impact. No external party has been contacted and no submission has been made on your behalf.';
  paragraph(disclaimer);
  if (info) paragraph(`${info.institution} | Methodology ${info.versions.methodology} | Taxonomy v${info.versions.taxonomy} | Prompt ${info.versions.prompt}`);
  paragraph('This assessment does not establish unmet need. Score coverage is not evidence confidence.');
  if (review) {
    const details = review.scoring.details;
    heading('01   Expert executive summary');
    paragraph(`${review.reviewer}  |  ${review.published_at}  |  Decision: ${label(review.decision)}`);
    paragraph(review.assessment);
    paragraph(`Reason: ${review.rationale}`);
    heading('02   Scope of review');
    paragraph(details?.scope || 'Scope not recorded in this version.');
    heading('03   Changes from preliminary research');
    for (const change of details?.changes ?? []) paragraph(`${change.item}: ${change.before} -> ${change.after}\nReason: ${change.reason}`);
    heading('04   Institutional positioning');
    for (const c of details?.concepts ?? []) paragraph(`${c.id} / ${c.role}\nBlockers: ${c.blockers || 'Not recorded'}`);
    heading('05   Expert concept dispositions');
    for (const c of details?.concepts ?? []) {
      paragraph(`Review order ${c.rank}: ${c.id} / ${c.status} / ${label(c.readiness)}\n${c.reason}`);
      paragraph(`Activities: ${c.activities}\nPartners: ${c.partners}\nRisks: ${c.risks}\nIndicators: ${c.indicators}`);
      paragraph(Object.entries(c.gates).map(([k,v])=>`${label(k)}: ${label(v)}`).join(' | '));
    }
    for (const c of review.scoring.concepts) {
      heading(`Reviewed concept: ${c.id}`);
      paragraph(`${c.title}  |  Decision: ${label(c.decision)}`);
      score(c.score);
    }
    for (const edit of review.scoring.overrides) {
      paragraph(`Correction: ${edit.concept_id} / ${label(edit.dimension)}: ${edit.score ?? 'Unknown'} - ${edit.reason} [${edit.evidence_id || 'No citation'}]`);
    }
    heading('06   Reviewed financing strategy');
    if (!details?.routes.some(r => ['Primary','Alternative'].includes(r.designation))) paragraph('No primary or alternative route confirmed.');
    for (const r of details?.routes ?? []) paragraph(`${r.concept_id} / ${r.route}: ${r.fitAction ? r.fitAction+' - ' : ''}${r.designation} | ${r.owner} | External confirmation: ${r.external ? 'Required' : 'Not requested'}\n${r.conditions}`);
    for (const row of review.scoring.funding?.matrix ?? []) {
      paragraph(`${row.concept_id} / ${row.route}  |  Reviewed fit: ${row.fit}`);
      exclusion(row.exclusion);
      for (const f of row.findings) paragraph(`${f.question} ${f.outcome}: ${f.reason}\n"${f.excerpt}" [${f.evidence_id}]`);
      list('Pending', row.pending);
    }
    heading('07   Conditions to proceed');
    paragraph(details?.conditions || 'Not recorded');
    heading('08   Residual risks and uncertainties');
    paragraph(details?.risks || 'Not recorded');
    heading('09   Next engagement');
    paragraph(details?.next || 'Not recorded');
    heading('10   Evidence appendix');
    for (const [id,note] of Object.entries(details?.evidence_notes ?? {})) paragraph(`[${id}] Expert review: ${note}`);
    details?.claims.forEach((claim,i) => paragraph(`[${output.findings[i]?.source_id}] ${output.findings[i]?.excerpt}\n${claim.action}: ${claim.replacement} ${claim.note}`));
    heading('11   Limitations');
    paragraph(disclaimer);
    nextPage();
  }
  heading('01   Preliminary AI research / Executive decision');
  paragraph('AI-generated, not expert validated. No final ranking when dimensions are missing.');
  if (info?.narrative) narrative('executive_decision');
  else {
    for (const c of portfolio?.concepts ?? []) paragraph(`${c.title}: ${label(c.decision)} / ${c.role}`);
    paragraph(info?.strategy ?? 'No verified financing strategy recorded.');
  }
  paragraph(info?.roadmap[0]?.action ?? 'Check source evidence before advancing.');
  heading('02   Institutional positioning');
  narrative('institutional_positioning');
  if (output.scan) {
    const source=output.scan.provider==='local'?'On-device OCR (applicant supplied)':output.scan.provider==='gemini'?'Gemini visual review':'Google Cloud Vision';
    paragraph(`${source}: ${output.scan.transcribed_pages} of ${output.scan.requested_pages} pages transcribed. Check the original pages. Transcripts are excluded from automated conclusions and scores.`);
  }
  if (info?.financial_facts?.length) {
    paragraph('Reported financial figures / Original currency, full units. These amounts do not establish available project funding.');
    for (const f of info.financial_facts) {
      paragraph(`${label(f.metric)} / ${f.period}: ${f.currency} ${f.value} [${f.evidence_ids.join(', ')}]`);
      list('Table reference',f.locations);
    }
  }
  paragraph(`Documents processed: ${output.documents_processed ?? 'Unknown'}  |  Findings: ${output.findings?.length ?? 0}  |  Concepts: ${portfolio?.concepts?.length ?? 0}`);
  for (const doc of output.document_sources ?? []) paragraph(`${doc.name} / ${doc.section} [${doc.id}]`);
  for (const f of output.findings ?? []) paragraph(`${label(f.category)} / ${label(f.origin)} [${f.source_id}]\n"${f.excerpt}"`);
  list('Verification', output.questions);
  list('Limitation', output.limitations);
  if (market) {
    heading('03   Country opportunity landscape');
    narrative('country_opportunity_landscape');
    if (info?.policy_targets?.length) {
      paragraph('Quantified policy targets / These are policy objectives, not expected project outcomes.');
      for (const t of info.policy_targets) paragraph(`${t.objective} ${t.basis==='relative_change'?'by':'to'} ${t.value} ${t.unit} by ${t.year} / Baseline: ${t.baseline} [${t.evidence_ids.join(', ')}]`);
    }
    paragraph(`Public sources checked: ${market.retrieved_at}`);
    for (const p of market.policies ?? []) {
      paragraph(`${p.title} [${p.id}]\n${p.issuer} / ${p.section} / ${p.status} / ${p.effective_from} - ${p.effective_to}\n"${p.excerpt}"\n${p.url}`);
      if (p.submission_registry) paragraph(`UNFCCC submission: ${p.submitted_at} / ${p.submission_registry}`);
      list('Policy evidence', [p.status_quote, p.period_quote, p.territory_quote].filter((v): v is string => !!v));
      for (const [field,value] of Object.entries(p.context ?? {})) if (value) paragraph(`${label(field)}: ${value}`);
    }
    for (const p of market.projects ?? []) paragraph(`Comparator: ${p.title} [${p.id}] / ${p.status ?? 'Unknown'} / ${p.approval_date ?? 'Unknown'}\n"${p.excerpt}"\n${p.url}`);
    list('Market gap', market.gaps);
  }
  if (portfolio) {
    heading('04   Opportunity longlist');
    narrative('portfolio_overview');
    for (const c of portfolio.capabilities ?? []) paragraph(`${c.id} [${c.source_id}]: ${c.excerpt}`);
    for (const s of portfolio.statements ?? []) {
      paragraph(`${s.id} / ${s.capability_id} / Policy: ${s.priority_id}\nHypothesis: ${s.problem}\nAffected group: ${s.affected_group}\nBarrier: ${s.barrier}\nClimate rationale: ${s.climate_rationale}`);
      if (s.institutional_relevance) paragraph(`Institutional role hypothesis: ${s.institutional_relevance}`);
      list('Validate', s.validation_questions);
    }
    heading('05   Project shortlist');
    if (!portfolio.concepts.length) paragraph('Insufficient evidence for a shortlist.');
    for (const c of portfolio.concepts) {
      const confidence = info?.confidence[c.id];
      paragraph(`${c.title} / ${label(c.readiness)} / Score: ${c.score.final_score ?? 'Incomplete'} / Coverage ${c.score.coverage}% / Confidence: ${confidence ? confidence.percent+'% '+confidence.band : 'Unknown'}`);
      if (confidence) paragraph(confidence.basis);
    }
    heading('06   Excluded opportunities');
    if (!portfolio.exclusions?.length) paragraph('No individual exclusions recorded.');
    for (const e of portfolio.exclusions ?? []) paragraph(`Excluded: ${e.statement_id}${e.category ? ' / '+label(e.category) : ''} - ${e.reason}`);
    list('Portfolio gap', portfolio.gaps);
    for (const c of portfolio.concepts ?? []) {
      heading(`07   Project concept / ${c.id}`);
      if (output.evidence_checks?.some(v=>v.concept_id===c.id && v.outcome!=='supported' && (v.kind==='role' || v.kind==='policy'))) {
        paragraph('The proposed role or policy link requires expert review. See the claim checks in section 14.');
      }
      paragraph(`${c.title}\nOpportunity: ${c.statement_id}  |  Readiness: ${label(c.readiness)}  |  Preliminary decision: ${label(c.decision)}`);
      paragraph(`Role: ${c.role}  |  Beneficiaries: ${c.beneficiaries}`);
      if (c.sector) paragraph(`${c.sector} / ${c.climate_focus} / ${c.geography}`);
      list('Proposed indicator',c.indicators);
      for (const f of c.finance_hypotheses ?? []) paragraph(`Financing hypothesis: ${f.instrument} / ${f.rationale}`);
      list('Activity', c.activities);
      list('Partner hypothesis', c.partner_hypotheses);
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
      list('Missing evidence', c.missing_evidence);
      score(c.score, info?.confidence?.[c.id]);
    }
  }
  if (funding) {
    heading('08   Funding landscape');
    narrative('funding_landscape_summary');
    for (const r of info?.landscape ?? []) paragraph(`${r.route} / ${label(r.fit)}: ${r.reason} ${r.action} ${r.source}`);
    heading('09   Concept-to-pathway matrix');
    for (const row of funding.matrix) paragraph(`${row.concept_id} / ${row.route}: ${row.fit}`);
    heading('10   Pathway evidence and conditions');
    paragraph(`Criteria checked: ${funding.checked_at}`);
    for (const c of funding.criteria ?? []) paragraph(`${c.id ? '['+c.id+'] ' : ''}${c.route}: "${c.quote}"\n${c.source ?? funding.source}`);
    for (const row of funding.matrix ?? []) {
      paragraph(`${row.concept_id} / ${row.route}  |  Fit: ${row.fit ?? 'Unknown'}`);
      if (row.purpose) paragraph(`${row.purpose}${row.complementary_only ? ' / Complementary only' : ''}${row.complete_terms ? '' : ' / Published checks incomplete'}`);
      const d = row.detail;
      if (d) paragraph(`${d.rationale}\nRequired change: ${d.change}\n${d.owner}: ${d.next}\n[${d.capability} / ${d.criterion}] ${d.excerpt}`);
      exclusion(row.exclusion);
      list('Open question', row.questions);
    }
    list('Funding gap', funding.gaps);
  }
  if (info) {
    heading('11   Financing strategy');
    if (info.narrative) narrative('financing_strategy');
    else paragraph(info.strategy);
    for (const [id,strategy] of Object.entries(info.concept_strategies ?? {})) {
      paragraph(`${id}: ${strategy.summary}`);
      for (const structure of strategy.structures ?? []) {
        heading(`Hypothesis: ${structure.title}`);
        const [left, right] = structure.components;
        if (left && right && structure.components.length === 2) {
          const top = ensureSpace(48);
          for (const [x, part] of [[48, left], [317, right]] as const) {
            rect(x, top - 14, 230, 28, NAVY);
            text(x + 10, top - 3, part.component, 10, 'F2', '1 1 1');
          }
          text(290, top - 4, structure.kind === 'blended' ? '+' : '->', 13, 'F2', NAVY);
          setCursor(top - 32);
        }
        for (const part of structure.components) paragraph(`${part.component}: ${part.instrument} / ${part.pathway_id}\n${part.rationale} [${part.evidence_ids.join(', ')}]`);
        paragraph(`Verify before proceeding: ${structure.verification}`);
        paragraph(structure.limitation);
      }
      for (const check of strategy.checks) paragraph(`${check.route} / ${label(check.owner)}: ${check.next} [${check.evidence_ids.join(', ') || 'Unknown'}]`);
    }
    heading('12   Evidence gap register');
    for (const g of info.gaps) {
      const top = ensureSpace(56);
      const color = g.criticality === 'critical' ? '0.72 0.18 0.15' : g.criticality === 'high' ? GOLD :
        g.criticality === 'medium' ? '0.22 0.46 0.68' : MUTED;
      rect(48, top - 2, 9, 9, color);
      text(63, top, `${g.criticality.toUpperCase()}  /  ${g.id ?? ''}  ${g.concept}`, 9, 'F2', NAVY);
      setCursor(top - 16);
      paragraph(`${g.description}\n${g.owner}: ${g.method} -> ${g.unlocks}`);
    }
    const phases = info.roadmap.map(r => {
      const rows = [
        ...wrapRows(r.action, width - 132).map(value => ({ value, color: NAVY })),
        ...wrapRows(`Deliverable: ${r.deliverable}`, width - 132).map(value => ({ value, color: '0.05 0.38 0.35' })),
        ...(r.gap_ids?.length ? wrapRows(`Evidence register: ${r.gap_ids.join(', ')}`, width - 132)
          .map(value => ({ value, color: MUTED })) : []),
      ];
      return { title: `Days ${r.days}  /  ${r.owner}`, rows, height: 36 + rows.length * 15 };
    });
    ensureSpace(32 + (phases[0]?.height ?? 0));
    heading('13   90-day preparation roadmap');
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
    heading('14   Research log');
    for (const check of output.evidence_checks ?? []) {
      paragraph(`[${check.id}] ${check.concept_id} / ${label(check.subject)}: ${check.outcome}\nInterpretation tested: ${check.claim}\n${check.reason}`+
        (check.passage ? `\n"${check.passage}"` : '')+(check.criterion ? `\nPublished condition: "${check.criterion}"` : '')+
        `\nSources: ${check.evidence_ids.join(', ') || 'Unavailable'}`);
    }
    paragraph(`Sources and claims: sections 02-04 and 10. ${market?.policies.length ?? 0} policies, ${market?.projects.length ?? 0} comparators checked.`);
    list('Review flag',info.flags);
  }
  heading('15   Limitations');
  narrative('limitations');
  paragraph('This AI Research Report is preliminary and has not been validated by an AVERA expert. It does not establish funder eligibility, government support, financing approval, investment return or guaranteed climate impact. No external party has been contacted and no submission has been made on your behalf.');
  return finish();
}
