import type { ExpertReview, ResearchOutput } from '../../src/app/models/opportunity-review';
import type { InstitutionCount, InstitutionRanking, OpportunityAnalytics } from '../../src/app/models/opportunity-analytics';
import { fundingOptions } from '../../src/app/pages/opportunity-intelligence/funding-options';
import { initialCatalog } from './analysis';
import type { D1DatabaseLike } from '../index';

// Only named providers and programmes, never instrument categories or free-form tenant data.
const aliases = new Map([
  ['Green Climate Fund','Green Climate Fund (GCF)'], ['GCF','Green Climate Fund (GCF)'],
  ['Simplified Approval Process','Green Climate Fund (GCF)'], ['Project Preparation Facility','Green Climate Fund (GCF)'],
  ['World Bank IBRD','World Bank (IBRD / IDA)'], ['World Bank IDA','World Bank (IBRD / IDA)'],
  ['Special Climate Change Fund · Window A','Special Climate Change Fund'],
  ['Special Climate Change Fund · Window B','Special Climate Change Fund'],
]);
const named = new Set(initialCatalog.filter(rule =>
  !['Public finance','Private and blended finance'].includes(rule.category) &&
  !['Regional banks','Regional climate funds'].includes(rule.route)).map(rule=>rule.route));

export class InstitutionCounter {
  private readonly rows = new Map<string, InstitutionCount>();
  private projects = 0;
  private withRecommendations = 0;

  add(output: ResearchOutput, review?: Pick<ExpertReview,'version'|'scoring'>) {
    for (const concept of output.portfolio?.concepts ?? []) {
      this.projects++;
      const seen = new Set<string>();
      // Cards are ordered primary → alternative → complementary: retain the strongest role.
      for (const group of fundingOptions(output,concept.id,review).groups) {
        if (group.key === 'pending') continue;
        for (const card of group.cards) {
          const route = card.route.replace(/ \/ sovereign$/, '');
          const name = aliases.get(route) ?? (named.has(route) ? route : null);
          if (!name || seen.has(name)) continue;
          seen.add(name);
          const row = this.rows.get(name) ?? {name,primary:0,alternative:0,partner:0,total:0};
          row[group.key]++;
          row.total++;
          this.rows.set(name,row);
        }
      }
      if (seen.size) this.withRecommendations++;
    }
  }

  result(): InstitutionRanking {
    return {projects:this.projects,withRecommendations:this.withRecommendations,
      institutions:[...this.rows.values()].sort((a,b)=>b.total-a.total || b.primary-a.primary || a.name.localeCompare(b.name))};
  }
}

export async function opportunityAnalytics(db: D1DatabaseLike, days: number): Promise<OpportunityAnalytics> {
  const since = days ? new Date(Date.now()-days*86400000).toISOString().slice(0,19).replace('T',' ') : '';
  const eligible = `r.status='completed' AND r.created_at>=? AND r.model!='synthetic-demo'`;
  const counts = await db.prepare(`SELECT COUNT(*) AS analyses, COUNT(DISTINCT r.created_by) AS users,
    COUNT(t.research_id) AS requests,COUNT(DISTINCT t.created_by) AS requestingUsers
    FROM opportunity_research r LEFT JOIN opportunity_tasks t ON t.research_id=r.id
      AND t.created_by=r.created_by AND t.organisation_id=r.organisation_id WHERE ${eligible}`)
    .bind(since).first<Pick<OpportunityAnalytics,'analyses'|'requests'|'users'|'requestingUsers'>>();
  if (!counts) throw new Error('Analytics unavailable.');
  const ai = new InstitutionCounter(), expert = new InstitutionCounter();
  const focus = {adaptation:0,mitigation:0,'cross-cutting':0,unknown:0};
  // Page by id and project only the fields used by the report cards. No documents,
  // reviewer drafts, applicant names or report narratives are returned to the browser.
  const pageSize = 20;
  let cursor = '';
  while (true) {
    const page = await db.prepare(`SELECT r.id,
      json_object('portfolio',json_extract(r.output,'$.portfolio'),
        'funding',json_extract(r.output,'$.funding'),
        'evidence_checks',json_extract(r.output,'$.evidence_checks'),
        'intelligence',json_object('landscape',json_extract(r.output,'$.intelligence.landscape'))) AS snapshot,
      v.version,v.scoring
      FROM opportunity_research r
      LEFT JOIN opportunity_reviews v ON v.research_id=r.id AND v.version=(
        SELECT MAX(version) FROM opportunity_reviews WHERE research_id=r.id)
      WHERE ${eligible} AND r.id>? AND NOT EXISTS (
        SELECT 1 FROM opportunity_research newer WHERE newer.assessment_id=r.assessment_id
        AND newer.revision>r.revision AND newer.status='completed' AND newer.model!='synthetic-demo'
        AND newer.created_at>=?)
      ORDER BY r.id LIMIT ?`).bind(since,cursor,since,pageSize)
      .all<{id:string;snapshot:string;version:number|null;scoring:string|null}>();
    const records = page.results ?? [];
    for (const row of records) {
      const output: ResearchOutput = JSON.parse(row.snapshot);
      ai.add(output);
      if (row.version && row.scoring) {
        expert.add(output,{version:row.version,scoring:JSON.parse(row.scoring)});
      }
      for (const concept of output.portfolio?.concepts ?? []) {
        const key = concept.climate_focus;
        focus[key==='adaptation' || key==='mitigation' || key==='cross-cutting' ? key : 'unknown']++;
      }
      cursor = row.id;
    }
    if (records.length < pageSize) break;
  }
  return {...counts,focus,ai:ai.result(),expert:expert.result()};
}
