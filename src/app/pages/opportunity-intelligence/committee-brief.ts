import type { ResearchOutput } from '../../models/opportunity-review';

// Keep snapshot order. A score interval is not a ranking or a probability.
export function committeeBrief(output:ResearchOutput) {
  const info=output.intelligence;
  return (output.portfolio?.concepts ?? []).map(concept=>{
    const gaps=info?.gaps.filter(g=>g.concept===concept.id || g.concept==='All') ?? [];
    const critical=gaps.filter(g=>g.criticality==='critical');
    const next=critical[0] ?? gaps.find(g=>g.criticality==='high') ?? gaps[0];
    const confidence=info?.confidence?.[concept.id];
    const score=concept.score;
    const interval=score.lower_bound!=null && score.upper_bound!=null ? `${score.lower_bound}–${score.upper_bound} range` : 'Unknown';
    const strategy=info?.concept_strategies?.[concept.id];
    return {
      id:concept.id,title:concept.title,decision:concept.decision?.replaceAll('_',' ') || 'Unknown',
      readiness:concept.readiness?.replaceAll('_',' ') || 'Unknown',
      score:score.final_score==null ? interval : `${score.final_score}/100`,
      coverage:score.coverage==null?'Unknown':`${score.coverage}%`,
      confidence:confidence ? `${confidence.percent}% ${confidence.band}` : 'Unknown',
      route:strategy?.recommended_primary || 'Not established',
      critical:info?.gaps ? String(critical.length) : 'Unknown',
      next, days:next?.id ? info?.roadmap.find(s=>s.gap_ids?.includes(next.id!))?.days : undefined,
    };
  });
}
