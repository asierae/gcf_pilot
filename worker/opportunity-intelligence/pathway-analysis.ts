import type { ResearchOutput } from '../../src/app/models/opportunity-review';
import type { IntakeValues } from '../../src/app/models/opportunity-intake';
import type { RouteRule } from '../../src/app/models/opportunity-workflow';
import { screenLandscape } from './analysis';
import { officialRoutes } from './funding';
import { profiles } from './funding-profiles';
import { structuredResearch, type ResearchProviders, TemporaryResearchError } from './structured-research';

type Funding = NonNullable<ResearchOutput['funding']>;
type Portfolio = NonNullable<ResearchOutput['portfolio']>;
const fields = ['concept_id','criterion_id','capability_id','excerpt','rationale','change','owner','next'] as const;
const schema = {
  type:'object', additionalProperties:false, required:['assessments'], properties:{
    assessments:{type:'array',items:{type:'object',additionalProperties:false,required:fields,
      properties:Object.fromEntries(fields.map(key=>[key,{type:'string'}]))}},
  },
};

export function shortlist(funding:Funding, portfolio:Portfolio, rules:RouteRule[], country:string|null, preferences:IntakeValues) {
  const landscape = screenLandscape(rules,country,preferences,portfolio.concepts.map(c=>c.readiness).filter(Boolean));
  const byName = new Map(landscape.map(r=>[r.route,r]));
  if(funding.research) funding.research=funding.research.filter(p=>byName.has(p.route));
  if(funding.calls) {
    funding.calls=funding.calls.filter(c=>byName.has(c.route));
    for(const call of funding.calls) if(byName.get(call.route)?.fit==='excluded_by_user') call.status='excluded by user';
  }
  funding.criteria = funding.criteria.filter(c=>byName.has(c.route));
  funding.matrix = funding.matrix.filter(row=>byName.has(row.route));
  for (const row of funding.matrix) {
    const candidate = byName.get(row.route)!;
    if (!row.exclusion && ['excluded_by_user','not_applicable'].includes(candidate.fit)) {
      row.fit = candidate.fit;
      row.exclusion = {reason:candidate.reason,source:candidate.source,quote:'Assessment scope and maintained taxonomy'};
    }
  }
  // Curated excerpts are attributed to the catalogue, never fetched from arbitrary operator URLs.
  const today = funding.checked_at.slice(0,10);
  const custom = rules.filter(rule=>!officialRoutes.has(rule.route) && rule.source && rule.quote && rule.question && rule.validUntil && rule.validUntil>=today &&
    byName.get(rule.route)?.fit==='insufficient_evidence' && !funding.criteria.some(c=>c.route===rule.route));
  for (const rule of custom) {
    funding.criteria.push({id:`catalog-${rules.indexOf(rule)}`,source:rule.source,quote:rule.quote!,question:rule.question!,route:rule.route});
    for (const c of portfolio.concepts) funding.matrix.push({concept_id:c.id,title:c.title,route:rule.route,
      complete_terms:true,fit:'insufficient_evidence',questions:[rule.question!]});
  }
  for (const row of funding.matrix) {
    const rule = rules.find(r=>r.route===row.route);
    const stage = portfolio.concepts.find(c=>c.id===row.concept_id)?.readiness;
    if (!row.exclusion && stage && rule?.maturity.length && !rule.maturity.includes(stage)) {
      row.fit = 'not_applicable';
      row.exclusion = {reason:`The concept's maturity (${stage}) falls outside this route's requirements.`,
        quote:rule.maturity.join(', '),source:rule.source};
    }
  }
  // Rank whole routes after maturity checks, so the same ten are compared
  // across concepts. Matched filters break ties, never establish eligibility.
  const ranks=new Map<string,number>();
  const instrumentFamilies=[/\b(?:debt|loans?|lending)\b/i,/\bequity\b/i,/\bgrants?\b/i,
    /\bguarantees?\b/i,/\bconcessional\b/i,/\binsurance\b/i,/\bbonds?\b/i];
  for (const row of funding.matrix) {
    const matches=Object.values(byName.get(row.route)!.filters).filter(value=>value==='Matched').length;
    const sectors=preferences['sectors'];
    const profile=profiles.get(row.route);
    const relevant=profile?.topics?.some(t=>Array.isArray(sectors) && sectors.includes(t));
    const hypotheses=portfolio.concepts.find(c=>c.id===row.concept_id)?.finance_hypotheses;
    const product=row.purpose ?? byName.get(row.route)!.filters.instrument;
    const instrumentMatch=!row.complementary_only && instrumentFamilies.some(pattern=>
      pattern.test(product) && hypotheses?.some(h=>pattern.test(h.instrument)));
    // Sector affinity is a tie-breaker, not an eligibility rule. Keep room for
    // finance when numerous advisory partners share the same theme.
    const affinity=(relevant?1:0)+(instrumentMatch?1:0)-(profile?.mode==='partner' ? 0.5 : 0);
    const rank=row.exclusion ? 0 : row.complete_terms ? 10+matches+affinity : 1;
    ranks.set(row.route,Math.max(rank,ranks.get(row.route) ?? 0));
  }
  if (ranks.size>10) {
    const selected=new Set([...ranks].sort((a,b)=>b[1]-a[1]).slice(0,10).map(([route])=>route));
    funding.matrix=funding.matrix.filter(row=>selected.has(row.route));
    funding.criteria=funding.criteria.filter(c=>selected.has(c.route));
    funding.gaps.push('Detailed screening is limited to ten pathways. Check the wider landscape for additional candidates.');
  }
}

/** Only verified current criteria may reach the model. A thematic match never clears a condition. */
export async function assessFunding(key:string, funding:Funding, portfolio:Portfolio, preferences:IntakeValues, providers:ResearchProviders) {
  const excluded = preferences['excluded'] ?? [];
  for (const row of funding.matrix) {
    const grant = funding.criteria.find(c=>c.route===row.route && c.id==='sccf-a-country');
    if (grant && excluded.includes('Grant-dependent structures') && !row.exclusion) {
      row.exclusion = {reason:'Client excluded grant-dependent structures.',quote:grant.quote,source:grant.source ?? funding.source};
      row.fit = 'excluded_by_user';
    } else if (row.fit!=='excluded_by_user') row.fit = row.exclusion ? 'not_applicable' : 'insufficient_evidence';
  }
  const candidates = funding.matrix.filter(row=>!row.exclusion && row.complete_terms);
  if (!candidates.length) return 0;
  const criteria = funding.criteria.filter(c=>candidates.some(r=>r.route===c.route));
  const concepts = portfolio.concepts.map(c=>({id:c.id,title:c.title,role:c.role,activities:c.activities,
    instruments:c.finance_hypotheses?.map(h=>h.instrument),routes:candidates.filter(r=>r.concept_id===c.id).map(r=>r.route),
    capability_id:portfolio.statements.find(s=>s.id===c.statement_id)?.capability_id}));
  try {
    const result = await structuredResearch(key,'pathway_assessments',
      `Select up to five distinct concept and pathway pairs for deeper investigation, or none.
Return only one assessment per concept and route, even when several criteria match. Use the single best criterion.
The excerpt field must reproduce the linked capability, not a financing criterion. Keep dates in the verbatim excerpt.
For rationale, change and next: no digits, URLs, names or words containing approv, eligib, guarantee, endorse, contact, commitment, confirmed or secured.
Only use supplied verified criteria for the concept's listed routes. Respect excluded instruments.
Where justified by documentary evidence and proposed instruments, assess both parts of a complementary
structure separately: IFC private capital and blending principles, or preparation support and the simplified
process. Never present complementary partners, risk cover, technical assistance or preparation as investment capital.
Do not assume that a programme is open. Do not force any pairing.
Cite a criterion_id and the concept's capability_id. Copy an exact
continuous excerpt from that capability showing a relevant activity. Explain a possible fit as a hypothesis,
a required change and a lawful internal next verification action. Owner must be client, avera or local_expert.
Never imply eligibility, approval, guaranteed support, government interest or contact. No figures or names in narrative fields.`,
      schema,{concepts,criteria:criteria.map(({id,route,quote})=>({id,route,quote})),
        complementary_only:[...new Set(candidates.filter(r=>r.complementary_only).map(r=>r.route))],
        excluded,capabilities:portfolio.capabilities}, content=>{
        const rows = JSON.parse(content).assessments;
        if (!Array.isArray(rows) || rows.length>5) throw new Error('Invalid pathway analysis.');
        const seen = new Set<string>();
        return { cards:rows.map((card:Record<typeof fields[number],string>)=>{
          if (!fields.every(k=>typeof card?.[k]==='string' && card[k].trim() && card[k].length<=700)) throw new Error('Invalid pathway detail.');
          const criterion = criteria.find(c=>c.id===card.criterion_id);
          const concept = concepts.find(c=>c.id===card.concept_id && c.capability_id===card.capability_id);
          const capability = portfolio.capabilities.find(c=>c.id===concept?.capability_id);
          const row = candidates.find(r=>r.concept_id===concept?.id && r.route===criterion?.route);
          const pair = JSON.stringify([row?.concept_id,row?.route]);
          if (!row || !criterion || !capability || seen.has(pair) || card.excerpt.trim().length<12 || !capability.excerpt.includes(card.excerpt))
            throw new Error('Invalid pathway citation.');
          if (!['client','avera','local_expert'].includes(card.owner) ||
            [card.rationale,card.change,card.next].some(s=>/\d|approv|eligib|guarantee|endorse|contact|commitment|confirmed|secured|will finance/i.test(s))) {
            throw new Error('Unsupported or invalid narrative.');
          }
          seen.add(pair);
          return {row,detail:{criterion:card.criterion_id,capability:card.capability_id,excerpt:card.excerpt,
            rationale:card.rationale,change:card.change,owner:card.owner,next:card.next}};
        }) };
      },providers);
    for (const {row,detail} of result.cards) {
      row.detail = detail;
      row.fit = 'potential_fit_with_conditions';
    }
    return result.tokens;
  } catch (e) {
    if (e instanceof TemporaryResearchError) throw e;
    funding.gaps.push('Deep pathway analysis unavailable or unsupported. Verify each criterion independently.');
    return providers.spent ?? 0;
  }
}
