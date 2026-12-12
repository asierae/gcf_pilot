import type { D1DatabaseLike } from '../index';
import type { PolicyExcerpt, PolicySearch } from '../../src/app/models/opportunity-policy';
import type { ResearchProviders } from './structured-research';
import { assessPriorities, collectPolicies } from './market';

// Only public evidence obtained from the country code is shared across reports.
// Never cache a tenant's inputs, reviewed registry entries or project conclusions.
export async function policySnapshot(db:D1DatabaseLike,country:string):Promise<PolicySearch> {
  const row=await db.prepare(`SELECT checked_at,retry_at,lease_until>unixepoch() AS running,result
    FROM opportunity_policy_search WHERE country=?`).bind(country)
    .first<{checked_at:string|null;retry_at:number;running:number;result:string|null}>();
  const data=row?.result ? JSON.parse(row.result) : {policies:[],gaps:[],tokens:0};
  return {...data,country,checked_at:row?.checked_at ?? null,retry_at:row?.retry_at ?? 0,running:!!row?.running};
}

export async function refreshPolicies(db:D1DatabaseLike,country:string,key:string,providers:ResearchProviders,
  trigger:'admin'|'report'):Promise<PolicySearch|null> {
  const lease=crypto.randomUUID();
  const lock=await db.prepare(`INSERT INTO opportunity_policy_search(country,lease,lease_until)
    VALUES(?,?,unixepoch()+600) ON CONFLICT(country) DO UPDATE SET lease=excluded.lease,lease_until=excluded.lease_until
    WHERE lease_until<=unixepoch() AND
      CASE WHEN ?='admin' THEN coalesce(unixepoch(checked_at),0)+60 ELSE retry_at END<=unixepoch()
    RETURNING country`).bind(country,lease,trigger).first();
  if (!lock) return null;
  const collected=await collectPolicies(country,[],key,providers);
  const found=assessPriorities(collected);
  const gaps=[...collected.gaps];
  if (collected.policies.length && !found.priorities.length) gaps.push('Discovered policies are outside their effective period.');
  const result={policies:found.priorities,gaps,tokens:providers.spent ?? found.tokens,trigger,unavailable:collected.unavailable};
  // Stop reusing at the first expiry. A negative result gets a shorter cooldown.
  const until=Math.min(Math.floor(Date.now()/1000)+(found.priorities.length ? 7*86400 : 6*3600),
    ...found.priorities.map(p=>Date.parse(`${p.effective_to}T00:00:00Z`)/1000+86400));
  const written=await db.prepare(`UPDATE opportunity_policy_search SET result=?,checked_at=?,retry_at=?,lease=NULL,lease_until=0
    WHERE country=? AND lease=? RETURNING country`).bind(JSON.stringify(result),new Date().toISOString(),until,country,lease).first();
  return written ? policySnapshot(db,country) : null;
}

function publication(url:string) {
  try { const parsed=new URL(url); parsed.hash=''; return parsed.href; } catch { return url; }
}

export async function reportPolicies(db:D1DatabaseLike,country:string,key:string,providers:ResearchProviders) {
  let snapshot=await policySnapshot(db,country);
  if (snapshot.retry_at<=Date.now()/1000 && !snapshot.running) {
    snapshot=await refreshPolicies(db,country,key,providers,'report') ?? await policySnapshot(db,country);
  }
  const current=snapshot.retry_at>Date.now()/1000;
  const registry=(await db.prepare(`SELECT id,title,issuer,url,section,excerpt,effective_from,effective_to,status
    FROM opportunity_policy_sources WHERE country=? ORDER BY updated_at DESC,id`).bind(country).all<PolicyExcerpt>()).results ?? [];
  const reviewed=new Set(registry.map(p=>publication(p.url)));
  const live=current ? snapshot.policies.filter(p=>!reviewed.has(publication(p.url))) : [];
  const gaps=current ? snapshot.gaps :
    ['A policy refresh is in progress. No expired search results were used.'];
  let selected=registry.slice(0,20);
  if (registry.length>20) {
    gaps.push('Only the 20 most recent manual policy excerpts were sampled. Older conflicts were checked separately.');
    const disputed=new Set(registry.slice(20).filter(p=>p.status==='superseded' || p.status==='disputed').map(p=>publication(p.url)));
    selected=selected.filter(p=>p.status!=='adopted' || !disputed.has(publication(p.url)));
  }
  return {country,retrieved_at:snapshot.checked_at ?? new Date().toISOString(),policies:[...selected,...live],
    gaps,tokens:providers.spent ?? 0,unavailable:!current || !!snapshot.unavailable};
}
