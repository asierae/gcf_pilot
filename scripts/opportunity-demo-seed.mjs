/*
 * Builds the production demo dataset for Avera Opportunity Intelligence.
 * Emits SQL to stdout; never contains a real client's data.
 *
 * Usage: node scripts/opportunity-demo-seed.mjs > demo.sql
 */
import { build } from 'esbuild';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const bundle = await build({
  stdin: { contents: `
    export { assemble, initialCatalog } from './worker/opportunity-intelligence/analysis';
    export { assembleNarrative } from './worker/opportunity-intelligence/narrative';
    export { scoreOpportunity } from './worker/opportunity-intelligence/scoring';`,
    resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm',
});
const { assemble, assembleNarrative, initialCatalog, scoreOpportunity } =
  await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

const generatedAt = '2026-12-05T09:30:00.000Z';
const day = generatedAt.slice(0, 10);
const orgId = 'demo-climate-bank';
const userId = 'usr-demo-climate-bank';
const assessmentId = 'demo-assessment-2026';
const researchId = 'demo-research-2026';
const tenant = `organization:${orgId}`;
const reviewedAt = '2026-12-05T10:05:00.000Z';

const fields = {
  name: 'Demo Climate Development Bank',
  type: 'Development bank',
  country: 'Kenya',
  website: 'https://demo.averacapitalaccess.com',
  mandate: 'Wholesale development finance for agriculture, water and small and medium enterprises in Kenya, including on-lending through commercial banks and cooperatives.',
  instruments: 'Loans and credit facilities',
  experience: 'Demonstrated experience',
  target: 'Kenya',
  presence: 'Local subsidiary or licensed operation',
  role: 'Financial intermediary',
  capacity: 'Direct demonstrated capacity',
  size: 'USD 10–50m',
  horizon: '3–5 years',
  relationships: 'County governments, agricultural cooperatives and three commercial banks.',
  constraints: 'Treasury approval is required for each new guarantee facility.',
  excluded: ['Sovereign borrowing'],
  mode: 'Focused Opportunity Assessment',
  objective: 'Build a climate finance facility',
  focus: 'Adaptation',
  sectors: ['Agriculture and food systems', 'Water and resilience'],
  idea: 'A facility that lets cooperatives finance irrigation and storage, with a separate coastal resilience window.',
  contribution: 'USD 1–10m',
  preparation: 'Internal team with external specialists',
};

const strategyExcerpt = 'The Board adopted a climate finance strategy in March 2024 allocating 15% of new lending to climate-aligned assets by 2027.\nRisk: Timely county approvals; Impact: medium; Probability: high.\nRisk: First-season yield shortfall; Impact: high; Probability: medium.';
const creditExcerpt = 'The credit policy requires environmental and social screening for every loan above USD 1 million and annual portfolio climate reporting.';
const cookingExcerpt = 'The bank may deploy commercial debt alongside concessional finance for clean cooking and water investments, subject to board approval of each facility.\nRisk: Supplier concentration; Impact: medium; Probability: medium.';
const waterExcerpt = 'Outstanding loans to agriculture and water utilities reached USD 420 million at 31 December 2025.';

const policies = [
  {
    id: 'p-kenya-ndc',
    title: 'Kenya Updated Nationally Determined Contribution (2020–2030)',
    issuer: 'Government of Kenya · UNFCCC registry',
    url: 'https://unfccc.int/NDCREG',
    section: 'Adaptation',
    excerpt: 'Kenya prioritises adaptation in agriculture, water and coastal resilience. To expand irrigated agriculture by 20% by 2030 from the 2024 baseline.',
    effective_from: '2021-01-01', effective_to: '2030-12-31', status: 'adopted',
  },
  {
    id: 'p-kenya-nccap',
    title: 'National Climate Change Action Plan 2023–2027',
    issuer: 'Government of Kenya · Ministry of Environment',
    url: 'https://www.environment.go.ke/',
    section: 'Implementation',
    excerpt: 'The plan calls for expanded private and concessional finance for climate-smart agriculture, water storage and clean cooking.',
    effective_from: '2023-01-01', effective_to: '2027-12-31', status: 'adopted',
  },
];

const portal = 'https://www.adaptation-fund.org';
const gcf = 'https://www.greenclimate.fund';
const ifc = 'https://www.ifc.org';
const oecd = 'https://www.oecd.org';
const criteria = [
  { id: 'af-access', route: 'Adaptation Fund', source: `${portal}/apply-funding/`,
    quote: 'Projects must be submitted by an accredited implementing entity and demonstrate adaptation benefits.',
    question: 'Is the bank an accredited implementing entity or does it have an accredited partner?' },
  { id: 'ppf-access', route: 'Project Preparation Facility', source: `${gcf}/projects/ppf`,
    quote: 'PPF support is available to accredited entities and countries preparing GCF projects.',
    question: 'Which accredited entity will sponsor the preparation request?' },
  { id: 'sap-risk', route: 'Simplified Approval Process', source: `${gcf}/projects/sap`,
    quote: 'SAP proposals must demonstrate a clear adaptation or mitigation rationale.',
    question: 'Does the concept meet the simplified process risk and size conditions?' },
  { id: 'sap-contribution', route: 'Simplified Approval Process', source: `${gcf}/projects/sap`,
    quote: 'The proposal must show how additional finance and institutional capacity will be delivered.',
    question: 'Which co-financing and delivery capacity are documented?' },
  { id: 'ifc-private', route: 'IFC', source: `${ifc}/en/what-we-do`,
    quote: 'IFC invests in private sector projects with commercial sponsors and clear repayment capacity.',
    question: 'Is there a private sponsor and documented repayment capacity?' },
  { id: 'ifc-instrument', route: 'IFC', source: `${ifc}/en/what-we-do`,
    quote: 'IFC offers loans, equity and guarantees aligned with market terms.',
    question: 'Which market instrument fits the proposed structure?' },
  { id: 'blend-rationale', route: 'Blended finance', source: `${oecd}/dac/financing-sustainable-development/blended-finance-principles/`,
    quote: 'Blended finance must mobilise additional commercial capital that would not be invested otherwise.',
    question: 'What additional commercial capital is mobilised?' },
  { id: 'blend-minimum', route: 'Blended finance', source: `${oecd}/dac/financing-sustainable-development/blended-finance-principles/`,
    quote: 'Concessional contributions should be the minimum necessary to make the project viable.',
    question: 'What minimum concessional support is required?' },
  { id: 'blend-viability', route: 'Blended finance', source: `${oecd}/dac/financing-sustainable-development/blended-finance-principles/`,
    quote: 'Projects must demonstrate commercial viability and a credible exit from subsidy.',
    question: 'Is commercial viability established?' },
  { id: 'blend-distortion', route: 'Blended finance', source: `${oecd}/dac/financing-sustainable-development/blended-finance-principles/`,
    quote: 'Blended structures must avoid distorting local markets.',
    question: 'Could the subsidy distort local lending markets?' },
];

const evidence = new Map([
  ['p-kenya-ndc', { verified: true, disputed: false, superseded: false }],
  ['p-kenya-nccap', { verified: true, disputed: false, superseded: false }],
  ['cap-agri', { verified: true, disputed: false, superseded: false }],
  ['cap-credit', { verified: true, disputed: false, superseded: false }],
  ['cap-cooking', { verified: true, disputed: false, superseded: false }],
  ['cap-water', { verified: true, disputed: false, superseded: false }],
]);

function score(rows) {
  return scoreOpportunity(rows, evidence);
}

const irrigationDetail = {
  criterion: 'ppf-access', capability: 'cap-agri',
  excerpt: 'allocating 15% of new lending to climate-aligned assets',
  rationale: 'The strategy records a climate lending allocation that could support a preparation request.',
  change: 'Identify an accredited entity to sponsor project preparation', owner: 'client',
  next: 'Confirm the accredited entity, preparation budget and concept note scope.',
};
const cookingDetail = {
  criterion: 'ifc-instrument', capability: 'cap-cooking',
  excerpt: 'may deploy commercial debt alongside concessional finance',
  rationale: 'The bank documents a willingness to combine commercial and concessional finance for clean cooking.',
  change: 'Define the commercial sponsor, repayment source and minimum concessional layer', owner: 'main_applicant',
  next: 'Document repayment capacity before approaching a blended facility.',
};

const output = {
  generated_at: generatedAt,
  tokens: 0,
  documents_processed: 3,
  document_sources: [
    { id: 'doc-strategy', name: 'Climate_Finance_Strategy_2024.csv', section: 'general' },
    { id: 'doc-credit', name: 'Credit_Policy_Extract_2025.csv', section: 'legal' },
    { id: 'doc-annual', name: 'Loan_Portfolio_2025.csv', section: 'general' },
  ],
  findings: [
    { source_id: 'doc-strategy', category: 'stated_capability', origin: 'organisation_document', excerpt: strategyExcerpt },
    { source_id: 'doc-credit', category: 'stated_capability', origin: 'organisation_document', excerpt: creditExcerpt },
    { source_id: 'doc-credit', category: 'stated_capability', origin: 'organisation_document', excerpt: cookingExcerpt },
    { source_id: 'doc-annual', category: 'sector_exposure', origin: 'organisation_document', excerpt: waterExcerpt },
    { source_id: 'doc-annual', category: 'financial_fact', origin: 'organisation_document', excerpt: 'FY 2025 gross loan portfolio: KES 54,000 million' },
    { source_id: 'doc-credit', category: 'limitation', origin: 'organisation_document', excerpt: 'The policy does not yet define criteria for concessional or guarantee instruments.' },
    { source_id: 'profile', category: 'institutional_profile', origin: 'organisation_profile', excerpt: 'Development bank headquartered in Kenya with 42 branches and a mandate to finance agriculture and water infrastructure.' },
  ],
  questions: [],
  limitations: [
    'Demo dataset: this report was assembled from synthetic documents and figures to demonstrate the product. It is not a client assessment.',
    'No original county plans, audited accounts or signed partner agreements were reviewed.',
  ],
  market: {
    country: 'KE', retrieved_at: generatedAt, gaps: ['No county-level adaptation plan was retrieved for the two pilot counties.'],
    policies,
    priorities: policies.map(p => ({ id: p.id, excerpt: p.excerpt })),
    projects: [{
      id: 'P154784', title: 'Kenya Climate Smart Agriculture Project',
      url: 'https://projects.worldbank.org/en/projects-operations/project-detail/P154784',
      excerpt: 'World Bank-financed project supporting climate-smart agriculture and institutional capacity in Kenya.',
      status: 'Active', approval_date: '2017-09-28',
    }],
  },
  portfolio: {
    capabilities: [
      { id: 'cap-agri', source_id: 'doc-strategy', excerpt: strategyExcerpt },
      { id: 'cap-credit', source_id: 'doc-credit', excerpt: creditExcerpt },
      { id: 'cap-cooking', source_id: 'doc-credit', excerpt: cookingExcerpt },
      { id: 'cap-water', source_id: 'doc-annual', excerpt: waterExcerpt },
    ],
    statements: [
      { id: 's-agri', capability_id: 'cap-agri', priority_id: 'p-kenya-ndc',
        problem: 'Smallholders face falling yields and cannot afford irrigation or storage equipment',
        barrier: 'Limited long-term local currency credit and no first-loss cover for cooperatives',
        climate_rationale: 'Irrigated horticulture and storage reduce drought losses and support adaptation.',
        affected_group: 'Smallholder farmers in arid and semi-arid counties',
        validation_questions: ['Which counties and crops are prioritised in the current county plans?'],
        institutional_relevance: 'The bank already lends to agricultural cooperatives and can act as financial intermediary.',
        evidence_ids: ['doc-strategy'] },
      { id: 's-water', capability_id: 'cap-water', priority_id: 'p-kenya-ndc',
        problem: 'Water utilities defer maintenance after drought, increasing losses',
        barrier: 'Tariff caps limit the debt service capacity of county utilities',
        climate_rationale: 'Reducing non-revenue water improves resilience to drought.',
        affected_group: 'Residents of drought-affected counties',
        validation_questions: ['Do county water utilities have ring-fenced revenue for debt service?'],
        institutional_relevance: 'The bank is an existing lender to water utilities.',
        evidence_ids: ['doc-annual'] },
      { id: 's-cooking', capability_id: 'cap-cooking', priority_id: 'p-kenya-nccap',
        problem: 'Households rely on charcoal because clean cookstoves remain unaffordable',
        barrier: 'Upfront stove cost and weak distributor networks limit adoption',
        climate_rationale: 'Fuel switching reduces deforestation and household air pollution.',
        affected_group: 'Urban and peri-urban households',
        validation_questions: ['Which distributor networks can service the pilot counties?'],
        institutional_relevance: 'The bank can structure a facility combining commercial and concessional finance.',
        evidence_ids: ['doc-credit'] },
      { id: 's-equity', capability_id: 'cap-credit', priority_id: 'p-kenya-nccap',
        problem: 'Municipal equity investment in water utilities',
        barrier: 'The current mandate does not permit direct equity',
        climate_rationale: 'Water resilience investment would remain relevant if the mandate changed.',
        affected_group: 'Residents of drought-affected counties',
        validation_questions: ['Has the mandate been amended to permit equity?'],
        institutional_relevance: 'Recorded as an excluded hypothesis, not a proposed activity.',
        evidence_ids: ['doc-credit'] },
    ],
    concepts: [
      {
        id: 'c-irrigation', statement_id: 's-agri', title: 'Climate-smart irrigation finance facility',
        readiness: 'structured_concept', decision: 'hold', role: 'Financial intermediary',
        sector: 'Agriculture', climate_focus: 'Adaptation', geography: 'Kenya',
        activities: ['On-lend to cooperatives for drip irrigation and storage', 'Blend a first-loss layer for pilot counties', 'Publish annual portfolio climate reporting'],
        beneficiaries: 'Smallholder farmers in up to four arid and semi-arid counties',
        risks: ['Timely county approvals', 'First-season yield shortfall'],
        missing_evidence: ['Dated disbursement and repayment data for cooperative lending'],
        partner_hypotheses: ['County agriculture departments', 'Accredited entity for project preparation'],
        indicators: ['Hectares under efficient irrigation', 'Yield change against the 2024 baseline'],
        finance_hypotheses: [{ instrument: 'Project preparation grant', rationale: 'Preparation support would fund the concept note and feasibility work.' }],
        risk_responses: [{ severity: 'high', mitigation: 'Stage disbursement against county approvals and a verified procurement plan.' }],
        score: score({
          national_market_alignment: { score: 80, rationale: 'The project addresses the irrigation target in the updated NDC.', evidence_ids: ['p-kenya-ndc'] },
          institutional_fit: { score: 75, rationale: 'The strategy records agricultural cooperative lending.', evidence_ids: ['cap-agri'] },
          climate_impact: { score: 72, rationale: 'Irrigation reduces drought losses among exposed smallholders.', evidence_ids: ['p-kenya-ndc'] },
          implementation_feasibility: { score: 60, rationale: 'The bank has branches in the target counties and existing cooperative clients.', evidence_ids: ['cap-agri'] },
          financial_feasibility: { score: null, rationale: '', evidence_ids: [] },
          additionality: { score: 65, rationale: 'No comparable irrigation facility is documented in the pilot counties.', evidence_ids: ['cap-agri'] },
        }),
      },
      {
        id: 'c-water', statement_id: 's-water', title: 'County water resilience window',
        readiness: 'early_concept', decision: 'hold', role: 'Financier or co-financier',
        sector: 'Water', climate_focus: 'Adaptation', geography: 'Kenya',
        activities: ['Refinance non-revenue water reduction', 'Provide a standby facility for drought response'],
        beneficiaries: 'Residents of drought-affected counties',
        risks: ['Tariff review delays'],
        missing_evidence: ['Ring-fenced revenue and debt service records for county utilities'],
        partner_hypotheses: ['County water utilities', 'National water regulator'],
        indicators: ['Non-revenue water reduced', 'Days of supply during drought'],
        finance_hypotheses: [{ instrument: 'Concessional loan', rationale: 'Tariff caps require concessional terms during the pilot.' }],
        risk_responses: [],
        score: score({
          national_market_alignment: { score: 70, rationale: 'The NDC prioritises water resilience.', evidence_ids: ['p-kenya-ndc'] },
          institutional_fit: { score: 68, rationale: 'The bank already lends to water utilities.', evidence_ids: ['cap-water'] },
          climate_impact: null,
          implementation_feasibility: null,
          financial_feasibility: null,
          additionality: null,
        }),
      },
      {
        id: 'c-cooking', statement_id: 's-cooking', title: 'Clean cooking blended finance facility',
        readiness: 'early_concept', decision: 'hold', role: 'Financial intermediary',
        sector: 'Energy', climate_focus: 'Mitigation', geography: 'Kenya',
        activities: ['Finance distributor inventories', 'Offer consumer loans for certified stoves'],
        beneficiaries: 'Urban and peri-urban households',
        risks: ['Supplier concentration'],
        missing_evidence: ['Verified stove supplier financial statements'],
        partner_hypotheses: ['Certified stove distributors', 'Concessional capital provider'],
        indicators: ['Households switching to clean cooking', 'Charcoal displaced'],
        finance_hypotheses: [{ instrument: 'Commercial debt', rationale: 'Distributor inventory can be financed on market terms.' }, { instrument: 'Concessional loan', rationale: 'A concessional layer reduces the upfront consumer cost.' }],
        risk_responses: [{ severity: 'medium', mitigation: 'Require two certified suppliers and performance guarantees.' }],
        score: score({
          national_market_alignment: { score: 74, rationale: 'The national action plan calls for clean cooking finance.', evidence_ids: ['p-kenya-nccap'] },
          institutional_fit: { score: 70, rationale: 'The credit policy records the combination of commercial and concessional finance.', evidence_ids: ['cap-cooking'] },
          climate_impact: { score: 76, rationale: 'Fuel switching reduces emissions from charcoal.', evidence_ids: ['p-kenya-nccap'] },
          implementation_feasibility: { score: null, rationale: '', evidence_ids: [] },
          financial_feasibility: { score: 62, rationale: 'A commercial layer is documented but repayment capacity is untested.', evidence_ids: ['cap-cooking'] },
          additionality: { score: 60, rationale: 'No local blended cooking facility is documented.', evidence_ids: ['cap-cooking'] },
        }),
      },
    ],
    exclusions: [{
      statement_id: 's-equity',
      reason: 'Municipal equity is not permitted under the current mandate.',
      category: 'mandate', evidence_ids: ['doc-credit'],
    }],
    gaps: ['The strategy does not quantify the baseline climate finance portfolio.'],
  },
  funding: {
    checked_at: generatedAt, source: `${portal}; ${gcf}; ${ifc}; ${oecd}`, gaps: [],
    criteria,
    matrix: [
      { concept_id: 'c-irrigation', title: 'Climate-smart irrigation finance facility',
        route: 'Project Preparation Facility', complete_terms: true, fit: 'potential_fit_with_conditions',
        questions: ['Which accredited entity will sponsor the preparation request?'], detail: irrigationDetail },
      { concept_id: 'c-irrigation', title: 'Climate-smart irrigation finance facility',
        route: 'Simplified Approval Process', complete_terms: true, fit: 'potential_fit_with_conditions',
        questions: ['Which co-financing and delivery capacity are documented?'],
        detail: { ...irrigationDetail, criterion: 'sap-contribution', change: 'Document co-financing and delivery capacity', next: 'Confirm the proposed contribution and implementing partner.' } },
      { concept_id: 'c-irrigation', title: 'Climate-smart irrigation finance facility',
        route: 'Adaptation Fund', complete_terms: true, fit: 'insufficient_evidence',
        questions: ['Is the bank an accredited implementing entity or does it have an accredited partner?'] },
      { concept_id: 'c-water', title: 'County water resilience window',
        route: 'Adaptation Fund', complete_terms: true, fit: 'excluded',
        questions: ['Is the bank an accredited implementing entity or does it have an accredited partner?'],
        exclusion: {
          reason: 'The bank is not an accredited implementing entity and no accredited partner is documented.',
          source: `${portal}/apply-funding/`,
          quote: 'Projects must be submitted by an accredited implementing entity and demonstrate adaptation benefits.',
        } },
      { concept_id: 'c-cooking', title: 'Clean cooking blended finance facility',
        route: 'IFC', complete_terms: true, fit: 'potential_fit_with_conditions',
        questions: ['Is there a private sponsor and documented repayment capacity?'], detail: cookingDetail },
      { concept_id: 'c-cooking', title: 'Clean cooking blended finance facility',
        route: 'Blended finance', complete_terms: true, fit: 'potential_fit_with_conditions',
        questions: ['What additional commercial capital is mobilised?', 'Could the subsidy distort local lending markets?'],
        detail: { ...cookingDetail, criterion: 'blend-rationale', owner: 'avera', change: 'Document the minimum concessional layer and commercial sponsor', next: 'Test viability against a commercial-only case.' } },
    ],
  },
  evidence_checks: [
    { id: 'EC1', concept_id: 'c-irrigation', kind: 'policy', subject: 'p-kenya-ndc',
      claim: 'Irrigation is a stated adaptation priority.',
      evidence_ids: ['p-kenya-ndc', 'doc-strategy'], outcome: 'supported',
      reason: 'Sentence selected from the adopted policy and linked to the recorded capability.' },
    { id: 'EC2', concept_id: 'c-irrigation', kind: 'role', subject: 'Financial intermediary',
      claim: 'The bank can intermediate agricultural lending.',
      evidence_ids: ['cap-agri'], outcome: 'supported',
      reason: 'The strategy records existing cooperative lending.' },
    { id: 'EC3', concept_id: 'c-water', kind: 'policy', subject: 'p-kenya-ndc',
      claim: 'Water resilience is a stated adaptation priority.',
      evidence_ids: ['p-kenya-ndc'], outcome: 'supported',
      reason: 'Sentence selected from the adopted policy.' },
    { id: 'EC4', concept_id: 'c-water', kind: 'role', subject: 'Financier or co-financier',
      claim: 'The bank lends to water utilities.',
      evidence_ids: ['cap-water'], outcome: 'supported',
      reason: 'Portfolio statement records water utility lending.' },
    { id: 'EC5', concept_id: 'c-water', kind: 'dimension', subject: 'financial_feasibility',
      claim: 'Tariff caps allow the utility to service concessional debt.',
      evidence_ids: ['cap-water'], outcome: 'insufficient',
      reason: 'No tariff review, cash-flow statement or debt service record was supplied.' },
    { id: 'EC6', concept_id: 'c-cooking', kind: 'policy', subject: 'p-kenya-nccap',
      claim: 'Clean cooking finance is a stated implementation priority.',
      evidence_ids: ['p-kenya-nccap'], outcome: 'supported',
      reason: 'Sentence selected from the adopted action plan.' },
    { id: 'EC7', concept_id: 'c-cooking', kind: 'role', subject: 'Financial intermediary',
      claim: 'The credit policy allows commercial and concessional finance.',
      evidence_ids: ['cap-cooking'], outcome: 'supported',
      reason: 'The policy records the combination of instruments.' },
  ],
};

output.intelligence = assemble(output, fields, initialCatalog, {
  report: 1, taxonomy: 4, prompt: 'demo-fixture', model: 'synthetic-demo',
}, null);

// Deterministic evidence-only narrative assembly: mock the editorial selection so the
// demo report keeps plausible cited sentences without claiming model assistance.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (_url, init) => {
  const request = JSON.parse(init.body);
  const options = JSON.parse(request.messages[1].content);
  const selection = Object.fromEntries(Object.entries(options).map(([key, rows]) => [key, rows.slice(0,3).map((_, index) => index)]));
  return Response.json({ choices: [{ message: { content: JSON.stringify(selection) } }], usage: { total_tokens: 0 } });
};
await assembleNarrative('demo', output, {});
globalThis.fetch = originalFetch;
output.intelligence.narrative_mode = 'evidence_only';

const uploads = [
  { id: 'doc-strategy', name: 'Climate_Finance_Strategy_2024.csv', section: 'general',
    content: 'section,statement,effective_date\nstrategy,"The Board adopted a climate finance strategy in March 2024 allocating 15% of new lending to climate-aligned assets by 2027.",2024-03-14\nrisk,"Risk: Timely county approvals; Impact: medium; Probability: high.",2024-03-14\nrisk,"Risk: First-season yield shortfall; Impact: high; Probability: medium.",2024-03-14\n' },
  { id: 'doc-credit', name: 'Credit_Policy_Extract_2025.csv', section: 'legal',
    content: 'policy,statement,version\nscreening,"The credit policy requires environmental and social screening for every loan above USD 1 million and annual portfolio climate reporting.",2025-01-10\ninstruments,"The bank may deploy commercial debt alongside concessional finance for clean cooking and water investments, subject to board approval of each facility.",2025-01-10\nrisk,"Risk: Supplier concentration; Impact: medium; Probability: medium.",2025-01-10\nlimitation,"The policy does not yet define criteria for concessional or guarantee instruments.",2025-01-10\n' },
  { id: 'doc-annual', name: 'Loan_Portfolio_2025.csv', section: 'general',
    content: 'metric,period,value\nloan portfolio,FY 2025,"FY 2025 gross loan portfolio: KES 54,000 million"\nsector exposure,FY 2025,"Outstanding loans to agriculture and water utilities reached USD 420 million at 31 December 2025."\n' },
];

const uploadRecords = uploads.map(file => ({
  document: { id: file.id, name: file.name, section: file.section, uploaded: '2026-12-04T16:20:00.000Z',
    size: Buffer.byteLength(file.content), assessmentUpload: true },
  signingKey: randomBytes(32).toString('hex'),
}));

const fields2 = { ...fields };
const assessmentSnapshot = { fields: fields2, assigned: [], documents: uploadRecords.map(u => u.document) };
const formInput = { fields: fields2, selected: uploadRecords.map(u => u.document.id), uploads: uploadRecords };

const researchInput = {
  phase: 'report', sources: [], limitations: output.limitations, documents_processed: 3,
  document_sources: output.document_sources, preferences: fields2,
};

const salt = randomBytes(16);
const hash = pbkdf2Sync('12345678', salt, 100000, 32, 'sha256');
const passwordHash = `pbkdf2$100000$${salt.toString('hex')}$${hash.toString('hex')}`;

const sql = value => `'${String(value).replace(/'/g, "''")}'`;
const json = value => sql(JSON.stringify(value));
const now = new Date().toISOString();

const lines = [
  '-- Avera Opportunity Intelligence demo dataset. Synthetic data only.',
  `DELETE FROM opportunity_events WHERE research_id=${sql(researchId)} OR assessment_id=${sql(assessmentId)};`,
  `DELETE FROM opportunity_reviews WHERE research_id=${sql(researchId)};`,
  `DELETE FROM opportunity_tasks WHERE research_id=${sql(researchId)};`,
  `DELETE FROM opportunity_research WHERE id=${sql(researchId)};`,
  `DELETE FROM opportunity_assessments WHERE id=${sql(assessmentId)};`,
  `DELETE FROM users WHERE username=${sql('demo')} OR id=${sql(userId)};`,
  `DELETE FROM organizations WHERE id=${sql(orgId)};`,
  '',
  `INSERT INTO organizations (id,name,acronym,acronym_norm,website,country,entity_type,contact_name,contact_email,created_at,updated_at) VALUES (${[
    sql(orgId), sql('Demo Climate Development Bank'), sql('DCDB'), sql('dcdb'),
    sql('https://demo.averacapitalaccess.com'), sql('Kenya'), sql('Development bank'),
    sql('Demo Account'), sql('demo@averacapitalaccess.com'), sql(now), sql(now),
  ].join(',')});`,
  '',
  `INSERT INTO users (id,username,email,password_hash,role,status,organization_id,organization_name,organization_acronym,created_at,updated_at) VALUES (${[
    sql(userId), sql('demo'), sql('demo@averacapitalaccess.com'), sql(passwordHash), sql('applicant'),
    sql('active'), sql(orgId), sql('Demo Climate Development Bank'), sql('DCDB'), sql(now), sql(now),
  ].join(',')});`,
  '',
  `INSERT INTO opportunity_assessments (id,organisation_id,created_by,organisation_snapshot,form_input,field_origins,revision,consent_at,consent_text_version,created_at,updated_at) VALUES (${[
    sql(assessmentId), sql(tenant), sql(userId), json(assessmentSnapshot), json(formInput),
    json(Object.fromEntries(Object.keys(fields2).map(key => [key, 'user_input']))),
    '1', sql(generatedAt), sql('2.0'), sql(generatedAt), sql(generatedAt),
  ].join(',')});`,
  '',
  `INSERT INTO opportunity_research (id,assessment_id,organisation_id,created_by,revision,status,input,output,error,created_at,started_at,model,prompt_version) VALUES (${[
    sql(researchId), sql(assessmentId), sql(tenant), sql(userId), '1', sql('completed'),
    json(researchInput), json(output), 'NULL', sql(generatedAt), sql(generatedAt),
    sql('synthetic-demo'), sql('demo-1'),
  ].join(',')});`,
  '',
  `INSERT INTO opportunity_tasks (research_id,organisation_id,created_by,reviewer_id,status,scope,attachments,fee,consent_at,question,reply,updated_at) VALUES (${[
    sql(researchId), sql(tenant), sql(userId), 'NULL', sql('requested'),
    json({ concepts: ['c-irrigation', 'c-cooking'], questions: 'Please confirm that the two concepts reflect the bank mandate, that the documented capabilities are current, and whether the proposed roles can be performed without new approvals.' }),
    sql('[]'), 'NULL', sql(reviewedAt), 'NULL', 'NULL', sql(reviewedAt),
  ].join(',')});`,
  '',
  `INSERT INTO opportunity_events (organisation_id,assessment_id,research_id,actor,action,detail,created_at) VALUES (${[
    sql(tenant), sql(assessmentId), 'NULL', sql(userId), sql('assessment_created'), sql('Demo assessment created'), sql(generatedAt),
  ].join(',')});`,
  `INSERT INTO opportunity_events (organisation_id,assessment_id,research_id,actor,action,detail,created_at) VALUES (${[
    sql(tenant), sql(assessmentId), sql(researchId), sql(userId), sql('requested'), sql('Expert validation requested for 2 concepts'), sql(reviewedAt),
  ].join(',')});`,
];

const sqlFile = process.argv[2] ?? 'opportunity-demo.sql';
writeFileSync(sqlFile, lines.join('\n') + '\n');
for (const file of uploads) {
  const target = sqlFile.replace(/[^\\/]+$/, `r2-${file.id}.csv`);
  writeFileSync(target, file.content);
  console.log(`object: opportunity-evidence/${assessmentId}/${file.id} -> ${target}`);
}
console.log(`sql: ${sqlFile}`);
console.log(`concepts: ${output.portfolio.concepts.length}, checks: ${output.evidence_checks.length}, flags: ${output.intelligence.flags.length}, gaps: ${output.intelligence.gaps.length}`);
