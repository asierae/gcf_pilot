import type { ResearchOutput } from '../../src/app/models/opportunity-review';
import type { FinancialFact, PolicyTarget } from '../../src/app/models/opportunity-workflow';
import { decimal, financialTable, labelledAmount } from './accounting';

// Keep decimal amounts as strings, including for balances above Number.MAX_SAFE_INTEGER.
const scales:Record<string,number> = {thousand:3,million:6,billion:9};
const currencies = new Set(Intl.supportedValuesOf('currency'));
const metric = '(?:total assets|total liabilities|total equity|shareholders’ equity|net assets|net income|net profit|annual revenue|revenue|operating income|operating expenses|gross loan portfolio|loan portfolio|assets under management|loans outstanding|annual budget)';
const year = '(?:19|20)\\d{2}';
const amount = '(-?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?)';
const money = new RegExp(`^(?:(?:in |for )?((?:FY ?)?${year})[:,]? )?(${metric})(?: (?:in |for |as of |at )?((?:FY ?)?${year}))?`+
  `(?: *[:=] *| (?:were |was |stood at |amounted to |totalled )?)([A-Z]{3}) ${amount}(?: (thousand|million|billion))?(?: (?:in|for|as of|at) ((?:FY ?)?${year}))?$`,'i');
// Accept only self-contained rows: no header inference or implicit thousands multiplier.
const row = new RegExp(`^(${metric})([,;]) *((?:FY ?)?${year})\\2 *([A-Z]{3})\\2 *(-?\\d+(?:\\.\\d{1,2})?)$`,'i');

function parseMoney(text:string, id:string):FinancialFact|null {
  const match=money.exec(text.replace(row,'$1 $3: $4 $5'));
  if (!match) return labelledAmount(text,id);
  const [,before,name,middle,currency,raw,scale,after]=match;
  const periods=[before,middle,after].filter(Boolean);
  if (periods.length!==1 || !currencies.has(currency)) return null;
  return {metric:name.toLowerCase(),value:decimal(raw,scales[scale?.toLowerCase()]),currency,
    period:periods[0].toUpperCase().replace(/^FY /,'FY'),evidence_ids:[id]};
}

const objective = '(?:the (?:country|government) (?:will|aims to|commits to) |to |target: )?((?:reduce|cut|increase|raise|expand|restore) [\\p{L}2₂ -]{2,100}?)';
const number = '(\\d+(?:\\.\\d{1,2})?)';
const baseline = `(?:compared (?:to|with)|relative to|against|from|below) (?:the )?(${year}(?: levels| baseline)?)`;
const relative = new RegExp(`^${objective} by ${number} *(?:%|per cent|percent) (?:by (${year}) ${baseline}|${baseline} by (${year}))$`,'iu');
const unitPattern = '(%|hectares|ha|MW|GW|GWh|MtCO2e|tCO2e|households|people)';
const validUnit = new RegExp(`^${unitPattern}$`);
const level = new RegExp(`^${objective} from ${number} *${unitPattern} in (${year}) to ${number} *${unitPattern} by (${year})$`,'iu');

function parseTarget(text:string,id:string):PolicyTarget|null {
  if (/\b(?:not|except|unless|conditional|proposed|draft|could|may|up to|at least|approximately|about)\b/i.test(text)) return null;
  const change=relative.exec(text);
  if (change) {
    const [,objective,value,end,base,first,last]=change;
    const baseline=base ?? first;
    const year=end ?? last;
    if (baseline.slice(0,4)>=year || (/^(reduce|cut)/i.test(objective) && Number(value)>100)) return null;
    return {objective,value,unit:'%',baseline,year,basis:'relative_change',evidence_ids:[id]};
  }
  const absolute=level.exec(text);
  if (!absolute) return null;
  const [,objective,start,initialUnit,baseYear,value,unit,year]=absolute;
  if (unit!==initialUnit || !validUnit.test(unit) || baseYear>=year ||
      (unit==='%' && Math.max(Number(start),Number(value))>100)) return null;
  if (/^(reduce|cut)/i.test(objective) ? Number(value)>=Number(start) : Number(value)<=Number(start)) return null;
  return {objective,value,unit,baseline:`${start} ${unit} in ${baseYear}`,year,basis:'absolute_level',evidence_ids:[id]};
}

function sentences(text:string) {
  return text.split(/(?<=[.!?])\s+|\n+/).map(s=>s.trim().replace(/\.$/,'').replace(/\s+/g,' ')).filter(Boolean);
}

export function quantities(output:ResearchOutput) {
  const facts=new Map<string,FinancialFact>();
  const conflicts=new Set<string>();
  const targets=new Map<string,PolicyTarget>();
  const targetConflicts=new Set<string>();
  const financialIssues=new Set<string>();
  const policyIssues=new Set<string>();
  const date=output.generated_at?.slice(0,10);
  for (const f of output.findings) {
    if (f.origin!=='organisation_document') continue;
    const format=f.category==='financial_table_csv'?'csv':f.category==='financial_table_xlsx'?'xlsx':
      f.category==='financial_table_pdf'?'pdf':null;
    if (!format && f.category!=='financial_fact') continue;
    const table=format?financialTable(f.excerpt,f.source_id,format):null;
    if (format && (!table || table.incomplete || f.incomplete_table)) financialIssues.add(f.source_id);
    const entries=format?table?.entries ?? []:sentences(f.excerpt).map(line=>parseMoney(line,f.source_id));
    for (const fact of entries) {
      if (!fact || !date || fact.period.slice(-4)>date.slice(0,4)) { financialIssues.add(f.source_id); continue; }
      const key=`${fact.metric}:${fact.period}:${fact.currency}`;
      const prior=facts.get(key);
      if (!prior) facts.set(key,fact);
      else {
        if (!prior.evidence_ids.includes(f.source_id)) prior.evidence_ids.push(f.source_id);
        if (fact.locations) prior.locations=[...new Set([...(prior.locations ?? []),...fact.locations])];
        if (prior.value!==fact.value) conflicts.add(key);
      }
    }
  }
  for (const key of conflicts) {
    for (const id of facts.get(key)!.evidence_ids) financialIssues.add(id);
    facts.delete(key);
  }
  for (const p of output.market?.priorities ?? []) {
    const policy=output.market?.policies.find(item=>item.id===p.id && item.excerpt===p.excerpt);
    if (!date || !policy || policy.status!=='adopted' || !(policy.effective_from<=date && date<=policy.effective_to)) continue;
    for (const line of sentences(p.excerpt)) {
      const target=policy.origin==='live_research' && !policy.complete_sentences ? null : parseTarget(line,p.id);
      if (!target || target.year<policy.effective_from.slice(0,4) || target.year>policy.effective_to.slice(0,4)) {
        if (/\d\s*(?:%|per cent|percent)|\b(?:target|reduce|increase|expand|cut|raise|restore)\b.*\d/i.test(line)) policyIssues.add(p.id);
        continue;
      }
      const key=`${target.objective.toLowerCase()}:${target.basis}:${target.unit}:${target.year}`;
      const prior=targets.get(key);
      if (!prior) targets.set(key,target);
      else {
        if (!prior.evidence_ids.includes(p.id)) prior.evidence_ids.push(p.id);
        if (decimal(prior.value)!==decimal(target.value) || prior.baseline!==target.baseline) targetConflicts.add(key);
      }
    }
  }
  for (const key of targetConflicts) {
    for (const id of targets.get(key)!.evidence_ids) policyIssues.add(id);
    targets.delete(key);
  }
  return {facts:[...facts.values()],targets:[...targets.values()],financialIssues,policyIssues};
}
