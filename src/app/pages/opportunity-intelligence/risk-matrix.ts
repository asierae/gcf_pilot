import type { ResearchOutput } from '../../models/opportunity-review';

type Concept = NonNullable<ResearchOutput['portfolio']>['concepts'][number];
const levels = ['low', 'medium', 'high'];
const normalise = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

// Only complete, labelled records in this concept's linked evidence qualify.
// The generated severity is neither a probability nor a documented impact.
export function riskMatrix(report: ResearchOutput, concept: Concept) {
  if (!concept.risks?.length) return null;
  const statement = report.portfolio?.statements?.find(s => s.id === concept.statement_id);
  if (!statement) return null;
  const sources = [
    report.portfolio?.capabilities?.find(c => c.id === statement.capability_id),
    report.market?.priorities?.find(p => p.id === statement.priority_id),
  ];
  const records = sources.flatMap(source => {
    if (!source?.excerpt) return [];
    return source.excerpt.split(/\n|(?<=[.!?])\s+/).flatMap(line => {
      const match = /^risk:\s*([^;|]+?)\s*[;|]\s*impact:\s*(low|medium|high)\s*[;|]\s*(?:probability|likelihood):\s*(low|medium|high)\.?$/.exec(normalise(line));
      return match ? [{ name: match[1], impact: match[2], probability: match[3], source: source.id }] : [];
    });
  });
  const ratings = concept.risks.map((risk, index) => {
    const matches = records.filter(record => record.name === normalise(risk));
    const first = matches[0];
    if (!first || matches.some(r => r.impact !== first.impact || r.probability !== first.probability)) return null;
    return { ...first, id: `R${index + 1}` };
  });
  const count = ratings.filter(Boolean).length;
  if (!count) return null;
  const rows = [...levels].reverse().map(impact => ({
    impact, cells: levels.map(probability => ratings
      .filter(r => r?.impact === impact && r.probability === probability)
      .map(r => r!.id).join(', ')),
  }));
  return { levels, rows, ratings, count };
}
