// Keep the wording and qualifications recorded in the report.
export function projectDescription(project: {
  title: string; activities?: string[]; activity?: string | null; beneficiaries?: string | null;
  problem_statement?: string | null; reviewed_activities?: string | null;
}) {
  const clean = (text?: string | null) => {
    const value = text?.trim().replace(/\s+/g, ' ') ?? '';
    return /^(unknown|not recorded|not established|n\/a|none)$/i.test(value) ||
      value.toLowerCase() === project.title.trim().toLowerCase() ? '' : value;
  };
  const expert = clean(project.reviewed_activities?.trim().split('\n')[0]);
  if (expert) return `Reviewed activity: ${expert}`;
  const action = clean(project.activity ?? project.activities?.[0]);
  const group = clean(project.beneficiaries);
  if (action) {
    return `Proposed activity: ${action}` + (group && !action.toLowerCase().includes(group.toLowerCase())
      ? ` · Intended beneficiaries: ${group}` : '');
  }
  const need = clean(project.problem_statement);
  return need ? `Problem to address: ${need}` : group ? `Intended beneficiaries: ${group}` : '';
}
