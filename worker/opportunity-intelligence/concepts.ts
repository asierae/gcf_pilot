import { dimensionWeights, opportunityDecision, scoreOpportunity, type DimensionFinding } from './scoring';
import { structuredResearch, type ResearchProviders } from './structured-research';
import type { marketEvidence } from './market';
import type { researchInstitution } from './institution';
import { maturityStates } from '../../src/app/models/opportunity-workflow';

type Market = Awaited<ReturnType<typeof marketEvidence>>;
type Institution = Awaited<ReturnType<typeof researchInstitution>>;
const string = { type: 'string' };
const strings = { type: 'array', items: string };
function object(properties: Record<string, object>) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
}
const statementSchema = object({ statements: { type: 'array', items: object({
  problem: string, affected_group: string, barrier: string, climate_rationale: string,
  priority_id: string, capability_id: string, institutional_relevance:string, validation_questions: strings,
}) } });
const exclusionReasons = ['capability','mandate','duplication','size','climate_rationale','user_exclusion','evidence'];
const conceptSchema = object({
  concepts: { type: 'array', items: object({ statement_id: string, title: string, role: string, activities: strings,
    beneficiaries: string, risks: strings, partner_hypotheses: strings, missing_evidence: strings,
    sector:string, climate_focus:{type:'string',enum:['adaptation','mitigation','cross-cutting']},
    finance_hypotheses:{type:'array',items:object({instrument:string,rationale:string})},
    indicators:strings, readiness:{type:'string',enum:maturityStates},
    risk_responses:{type:'array',items:object({severity:{type:'string',enum:['low','medium','high']},mitigation:string})},
    dimension_findings: { type: 'array', items: object({
      dimension: { type: 'string', enum: Object.keys(dimensionWeights) },
      suggested_score: { type: 'integer',enum:[0,25,50,75,100] }, rationale: string,
      evidence_id: string, excerpt: string,
    }) } }) },
  exclusions: { type: 'array', items: object({ statement_id: string, reason: string, category:{type:'string',enum:exclusionReasons} }) },
});

function rows(value: unknown, limit: number): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > limit || value.some(x => !x || typeof x !== 'object' || Array.isArray(x))) {
    throw new Error('Invalid research list.');
  }
  return value;
}

function plain(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function containsWords(source: string, quote: string) {
  const haystack = plain(source).split(' ');
  const needle = plain(quote).split(' ');
  if (!needle[0] || needle.length < 3) return false;
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1000 ||
      /\d|guaranteed|funder approved|government.supported|investment.ready|certified|approval probability|(?:is|are|already|confirmed|has been) (?:eligible|endorsed|approved|guaranteed)|(?:confirmed|proven) unmet need|will (?:fund|finance)|funding (?:secured|committed)|https?:\/\//i.test(value)) {
    throw new Error('Unsupported or invalid narrative.');
  }
  return value.trim();
}

function list(value: unknown) {
  if (!Array.isArray(value) || value.length > 8) throw new Error('Invalid detail list.');
  return value.map(text);
}

function reference(value: unknown, ids: string[]) {
  if (typeof value !== 'string' || !ids.includes(value)) throw new Error('Unrecognised reference.');
  return value;
}

export async function identifyOpportunities(key: string, market: Market, institution: Institution, preferences: object, providers?: ResearchProviders) {
  const capabilities = institution.findings.filter(f =>
    f.category === 'stated_capability' && f.origin === 'organisation_document')
    .map((f, i) => ({ id: `cap-${i + 1}`, source_id: f.source_id, excerpt: f.excerpt }));
  const gaps: string[] = [];
  if (!market.priorities.length) gaps.push('Supply an applicable, adopted policy excerpt for the target geography.');
  if (!capabilities.length) gaps.push('Supply documented institutional experience supporting a delivery or financing role.');
  if (gaps.length) return { statements: [], capabilities, gaps, tokens: 0 };

  const opportunity = await structuredResearch(key, 'project_opportunities',
    `Identify investment problems, not solutions or funders. Return up to ten statements, or none.
Each must link an adopted priority to a documented capability and explain the climate problem, affected group
and investment barrier as a hypothesis. Explain why the cited capability is relevant without assuming permission
or technical delivery capacity. Include at least one question that could invalidate the hypothesis. Respect scope and constraints.
Existing projects are comparators, not evidence of unmet need. Use British English without digits in narrative fields.
Keep the list proportionate to the available evidence. A single supported problem is sufficient.`,
    statementSchema, { priorities: market.priorities, capabilities, comparators: market.projects, preferences }, content => {
      const statements = rows(JSON.parse(content).statements, 10).map((s, i) => {
        const priority_id = reference(s.priority_id,market.priorities.map(p=>p.id));
        const capability_id = reference(s.capability_id,capabilities.map(c=>c.id));
        const validation_questions = list(s.validation_questions);
        if (!validation_questions.length || validation_questions.some(q=>!q.endsWith('?'))) throw new Error('Invalid verification question.');
        return { id:`op-${i+1}`, problem:text(s.problem), affected_group:text(s.affected_group), barrier:text(s.barrier),
          climate_rationale:text(s.climate_rationale), institutional_relevance:text(s.institutional_relevance),
          priority_id, capability_id, evidence_ids:[priority_id,capability_id], validation_questions };
      });
      return { statements };
    }, providers);
  if (!opportunity.statements.length) gaps.push('The evidence did not support an investment problem linking institutional capability and market priorities.');
  return { ...opportunity, capabilities, gaps };
}

export async function developConcepts(key: string, market: Market, opportunity: Awaited<ReturnType<typeof identifyOpportunities>>, preferences: object, providers?: ResearchProviders) {
  const { capabilities, gaps } = opportunity;
  if (!opportunity.statements.length) return { ...opportunity, concepts: [], exclusions: [] };

  const portfolio = await structuredResearch(key, 'project_concepts',
    `Convert supported investment problems to at most five preliminary project concepts, independently of any funder.
For each supplied statement return exactly one concept or one exclusion with a specific reason. Respect constraints.
Restrict the institution's role to documented capabilities. The role field is a function, never an entity name.
Use a functional description such as "Lender for infrastructure upgrades" only if supported. Put other delivery roles in partner hypotheses.
Describe activities, groups, risks and missing evidence without digits or identifiers in the narrative. Use IDs only in reference fields.
Use one to three activities and risks per concept. Limit each other list to four items. Do not invent missing information to fill a list.
Suggest qualitative indicators without targets. Give a severity and mitigation for each risk in the same order.
Financing instruments are hypotheses only. Respect exclusions. If unclear return no instruments.
List complementary instruments separately using precise labels such as commercial debt, equity, concessional finance or political risk insurance
only when the cited capability supports them and the stated barrier warrants that structure.
Default to early_concept unless the supplied evidence supports another readiness state.
Never give budgets, total scores, decisions or funding routes. Keep rationales and lists brief.
For each scoring dimension supported by the linked priority or capability excerpt only, return its ID, a supporting excerpt
copied character-for-character from the cited text (never paraphrase, elide with ellipses or combine sentences),
a rationale and suggested_score: 0 documented non-alignment, 25 limited, 50 partial, 75 strong, 100 direct support.
evidence_id must be the statement's priority_id for policy alignment dimensions or its capability_id for institutional
dimensions; excerpt must be a continuous passage from that record's excerpt field, never from the statement itself.
Return each dimension at most once. Omit unsupported dimensions entirely. Never infer feasibility from policy alignment.`,
    conceptSchema, { statements: opportunity.statements, capabilities, priorities: market.priorities, preferences }, content => {
      const parsed = JSON.parse(content);
      const ids = opportunity.statements.map(s => s.id);
      const seen = new Set<string>();
      const take = (value: unknown) => {
        const id = reference(value, ids);
        if (seen.has(id)) throw new Error('Duplicate statement.');
        seen.add(id);
        return id;
      };
      const concepts = rows(parsed.concepts, 5).map((c, i) => {
        const statement_id = take(c.statement_id);
        const statement = opportunity.statements.find(s => s.id === statement_id)!;
        const policy = market.priorities.find(p => p.id === statement.priority_id)!;
        const capability = capabilities.find(item => item.id === statement.capability_id)!;
        const evidence = new Map([policy, capability].map(item => [item.id, item.excerpt]));
        const dimensions: Partial<Record<keyof typeof dimensionWeights, DimensionFinding>> = {};
        for (const finding of rows(c.dimension_findings, 6)) {
          const dimension = reference(finding.dimension, Object.keys(dimensionWeights)) as keyof typeof dimensionWeights;
          const evidenceId = reference(finding.evidence_id, [...evidence.keys()]);
          if ((dimension==='national_market_alignment' && evidenceId!==policy.id) ||
              (dimension==='institutional_fit' && evidenceId!==capability.id)) throw new Error('Unrecognised reference.');
          if (dimensions[dimension]) throw new Error('Repeated dimension.');
          if (typeof finding.suggested_score !== 'number' || ![0,25,50,75,100].includes(finding.suggested_score)) {
            throw new Error('Unsupported score value.');
          }
          if (typeof finding.excerpt !== 'string' || finding.excerpt.trim().length < 12) throw new Error('Invalid evidence excerpt.');
          if (!containsWords(evidence.get(evidenceId) ?? '', finding.excerpt)) {
            throw new Error(`Excerpt not present in the cited source (${evidenceId}).`);
          }
          dimensions[dimension] = { score: finding.suggested_score, evidence_ids: [evidenceId], rationale: text(finding.rationale) };
        }
        const score = scoreOpportunity(dimensions, new Map([...evidence.keys()].map(id =>
          [id, { verified: true, disputed: false, superseded: false }])));
        const risks = list(c.risks);
        const responses = rows(c.risk_responses,8).map(r=>({severity:reference(r.severity,['low','medium','high']),mitigation:text(r.mitigation)}));
        if (responses.length!==risks.length) throw new Error('Review risk responses.');
        const finance = rows(c.finance_hypotheses,4).map(f=>({instrument:text(f.instrument),rationale:text(f.rationale),status:'hypothesis'}));
        const readiness = reference(c.readiness,maturityStates);
        const missing = list(c.missing_evidence);
        const role=text(c.role);
        const asName=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
        if (!asName(role) || /^(?:the )?(?:applicant|institution|organisation|organization|bank|client)$/i.test(role) ||
            (asName(capability.excerpt).startsWith(`${asName(role)} `) &&
              /\b(?:bank|fund|agency|ministry|authority|company|association|corporation|ltd|plc)$/i.test(role)))
          throw new Error('Missing institutional function.');
        return { id: `concept-${i + 1}`, statement_id, title: text(c.title), role,
          problem_statement:statement.problem,climate_rationale:statement.climate_rationale,
          priority_ids:[policy.id],capability_ids:[capability.id],
          sector:text(c.sector),climate_focus:reference(c.climate_focus,['adaptation','mitigation','cross-cutting']),
          geography:market.country ?? null, evidence_ids:[policy.id,capability.id], indicators:list(c.indicators),
          budget:null,beneficiary_count:null,impact_target:null,finance_hypotheses:finance,risk_responses:responses,
          activities: list(c.activities), beneficiaries: text(c.beneficiaries), risks,
          partner_hypotheses: list(c.partner_hypotheses), missing_evidence: [...missing,'Verify budget, beneficiary counts and impact targets against primary records.'],
          readiness: readiness==='preparation_candidate' && (score.final_score===null || missing.length) ? 'early_concept' : readiness,
          score, decision: readiness==='not_viable' ? 'stop' : readiness==='restructure' ? 'restructure' : opportunityDecision(score, { consent: 'pass' }) };
      });
      const exclusions = rows(parsed.exclusions, 10).map(e => {
        const statement_id = take(e.statement_id);
        const s = opportunity.statements.find(item=>item.id===statement_id)!;
        return { statement_id,reason:text(e.reason),category:reference(e.category,exclusionReasons),
          evidence_ids:[s.priority_id,s.capability_id] };
      });
      if (seen.size !== ids.length) throw new Error('Missing disposition.');
      return { concepts, exclusions };
    }, providers);
  return { statements: opportunity.statements, ...portfolio, capabilities, gaps, tokens: opportunity.tokens + portfolio.tokens };
}
