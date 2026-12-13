import type { ResearchOutput } from '../../models/opportunity-review';
import { fundingOptions } from './funding-options';

// Keep snapshot order. A score interval is not a ranking or a probability.
export function committeeBrief(output:ResearchOutput) {
  const info=output.intelligence;
  return (output.portfolio?.concepts ?? []).map(concept=>{
    const phases=info?.roadmap ?? [];
    const phaseIndex=(id?:string)=>{
      const index=phases.findIndex(s=>id && s.gap_ids?.includes(id));
      return index<0 ? phases.length : index;
    };
    const priority:Record<string,number>={critical:0,high:1,medium:2,low:3};
    const gaps=(info?.gaps.filter(g=>g.concept===concept.id || g.concept==='All') ?? [])
      .sort((a,b)=>(priority[a.criticality] ?? 4)-(priority[b.criticality] ?? 4) ||
        phaseIndex(a.id)-phaseIndex(b.id) || Number(a.concept==='All')-Number(b.concept==='All'));
    const critical=gaps.filter(g=>g.criticality==='critical');
    const next=gaps[0];
    const timeline=phases.map(step=>({...step,related:gaps.filter(g=>g.id && step.gap_ids?.includes(g.id))}))
      .filter(step=>step.related.length);
    const confidence=info?.confidence?.[concept.id];
    const score=concept.score;
    const interval=score.lower_bound!=null && score.upper_bound!=null ? `${score.lower_bound}–${score.upper_bound} range` : 'Unknown';
    const first=fundingOptions(output,concept.id).groups.find(g=>g.key==='primary');
    return {
      id:concept.id,title:concept.title,decision:concept.decision?.replaceAll('_',' ') || 'Unknown',
      readiness:concept.readiness?.replaceAll('_',' ') || 'Unknown',
      score:score.final_score==null ? interval : `${score.final_score}/100`,
      coverage:score.coverage==null?'Unknown':`${score.coverage}%`,
      confidence:confidence ? `${confidence.percent}% ${confidence.band}` : 'Unknown',
      route:first?.cards.map(c=>c.route).join('; ') || 'Not established',
      priorityRoutes:first?.cards.map(c=>c.route) ?? [],
      critical:info?.gaps ? String(critical.length) : 'Unknown',
      gaps,timeline,next,days:next && phases[phaseIndex(next.id)]?.days,
    };
  });
}
