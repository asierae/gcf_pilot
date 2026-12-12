import { exactCountryCode } from '../../src/app/shared/data/countries';

import type { PolicyExcerpt } from '../../src/app/models/opportunity-policy';
import { discoverPolicies } from './policy-discovery';
import type { ResearchProviders } from './structured-research';

interface PublicProject {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  status: string | null;
  approval_date: string | null;
}

export async function collectPolicies(target: string, registry: PolicyExcerpt[], apiKey?: string, providers?: ResearchProviders) {
  const country = exactCountryCode(target);
  const retrieved_at = new Date().toISOString();
  const discovered = country && apiKey ? await discoverPolicies(apiKey, country, registry, providers) : { policies: [], gaps: [], tokens: 0 };
  const policies = [...registry, ...discovered.policies];
  return { country, retrieved_at, policies, gaps: discovered.gaps, tokens: discovered.tokens,
    unavailable:'unavailable' in discovered && discovered.unavailable===true };
}

export function assessPriorities(input: Awaited<ReturnType<typeof collectPolicies>>) {
  const { policies } = input;
  const today = new Date().toISOString().slice(0,10);
  // Fragment links and typographic variations of the same section must not bypass a dispute.
  const section=(value:string)=>value?.trim().toLowerCase().replace(/\s+/g,' ');
  const conflict = (p: PolicyExcerpt) => policies.some(q => q.id !== p.id && q.url?.split('#')[0] === p.url?.split('#')[0] &&
    section(q.section) === section(p.section) && ['disputed','superseded'].includes(q.status));
  const priorities = policies.filter(p => p.status === 'adopted' && p.effective_from <= today && today <= p.effective_to && !conflict(p));
  const gaps = [...input.gaps];
  if (policies.some(p => p.status === 'adopted' && conflict(p))) gaps.push('Conflicting or superseded policy evidence withheld pending expert review.');
  if (!priorities.length) gaps.push('A current adopted national or sector priority with a dated excerpt is required.');
  return { ...input, gaps, priorities };
}

export async function compareProjects(input: ReturnType<typeof assessPriorities>) {
  const { country } = input;
  const gaps = [...input.gaps];
  const projects: PublicProject[] = [];
  if (!country) {
    gaps.push('The target does not resolve to a single country. Identify the applicable national portfolios.');
  } else {
    // Neither client text nor institution identity goes to the public source.
    const url = new URL('https://search.worldbank.org/api/v2/projects');
    url.search = new URLSearchParams({ format: 'json', countrycode_exact: country, qterm: 'climate',
      rows: '8', fl: 'id,project_name,countrycode,boardapprovaldate,status,project_abstract' }).toString();
    try {
      const response = await fetch(url.toString(), { redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error();
      const payload = await response.json() as { projects?: Record<string, {
        id?: string; project_name?: string; countrycode?: string[]; status?: string;
        boardapprovaldate?: string; project_abstract?: { 'cdata!'?: string };
      }> };
      for (const record of Object.values(payload.projects ?? {}).slice(0, 8)) {
        const { id, project_name: title, project_abstract: abstract } = record;
        if (!id || !/^P\d{6}$/.test(id) || !title || !record.countrycode?.includes(country)) continue;
        projects.push({ id, title, url: `https://projects.worldbank.org/en/projects-operations/project-detail/${id}`,
          excerpt: (abstract?.['cdata!'] ?? '').slice(0, 1500), status: record.status ?? null,
          approval_date: record.boardapprovaldate?.slice(0, 10) ?? null });
      }
      if (!projects.length) gaps.push('No comparable record was retrieved in this portfolio search. An unmet need is not established.');
    } catch { gaps.push('The World Bank portfolio could not be retrieved. Duplication remains unassessed.'); }
  }
  return { ...input, gaps, projects };
}

export async function marketEvidence(target: string, registry: PolicyExcerpt[], apiKey?: string, providers?: ResearchProviders) {
  return compareProjects(assessPriorities(await collectPolicies(target,registry,apiKey,providers)));
}
