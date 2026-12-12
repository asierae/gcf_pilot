import type { PolicyExcerpt } from '../../src/app/models/opportunity-policy';
import { boundedBytes, pdfSections, type DocumentSection } from './document-text';
import { structuredResearch, type ResearchProviders } from './structured-research';

const fields = ['title', 'issuer', 'excerpt', 'section', 'territory_quote', 'status_quote', 'period_quote', 'first_year', 'last_year'] as const;
const contextFields = ['sector','intervention','climate_hazard','beneficiaries','lead_authority'] as const;
const schema = { type: 'object', additionalProperties: false, required: ['priorities'], properties: {
  priorities: { type: 'array', items: { type: 'object', additionalProperties: false, required: [...fields,...contextFields],
    properties: Object.fromEntries([...fields,...contextFields].map(key => [key, { type: 'string' }])) } },
} };

function officialUrl(candidate: string, country: string): URL | null {
  try {
    const url = new URL(candidate);
    const cc = country.toLowerCase();
    const domains = ['unfccc.int', `gov.${cc}`, `go.${cc}`, `gob.${cc}`, `govt.${cc}`, `gouv.${cc}`];
    if (cc === 'us') domains.push('epa.gov', 'state.gov');
    if (cc === 'gb') domains.push('gov.uk');
    if (cc === 'ca') domains.push('canada.ca');
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !domains.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

async function officialResponse(start: URL, country: string, visited: Set<string>, signal: AbortSignal) {
  let url = start;
  while (visited.size < 4) {
    if (!officialUrl(url.href, country) || visited.has(url.href)) throw new Error('Unverified publication location.');
    visited.add(url.href);
    const response = await fetch(url.href, { redirect: 'manual', signal });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get('Location');
      await response.body?.cancel();
      if (!location) throw new Error('Missing publication location.');
      url = new URL(location,url);
      continue;
    }
    if (!response.ok) throw new Error(`Publication unavailable (HTTP ${response.status}).`);
    return { url, type: response.headers.get('content-type') ?? '', bytes: await boundedBytes(response, 8 * 1024 * 1024) };
  }
  throw new Error('Publication redirect limit reached.');
}

export async function publicSections(start: URL, country: string) {
  const visited = new Set<string>();
  const signal = AbortSignal.timeout(16000);
  const { url, type, bytes } = await officialResponse(start,country,visited,signal);
  const decoder = new TextDecoder();
  if (decoder.decode(bytes.subarray(0,5)) === '%PDF-') return { url, sections: await pdfSections(bytes,32) };
  if (!/text\/(plain|html)/i.test(type)) return { url, sections: [] };
  const body = publicationBody(decoder.decode(bytes));
  const attachment = /text\/html/i.test(type) && primaryAttachment(body,url,country);
  if (attachment) {
    try {
      const file = await officialResponse(attachment,country,visited,signal);
      if (decoder.decode(file.bytes.subarray(0,5)) === '%PDF-') {
        const sections = await pdfSections(file.bytes,32);
        if (sections.length) return { url: file.url, sections };
      }
    } catch { /* The official landing page may itself contain independently verifiable evidence. */ }
  }
  const text = body.replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
  const sections: DocumentSection[] = text.length >= 100 ? [{ section: 'Publication text', text: text.slice(0,26000) }] : [];
  return { url, sections };
}

function publicationBody(content: string) {
  const html = content.replace(/<!--[\s\S]*?-->/g,' ')
    .replace(/<(script|style|head|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  return html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
}

function primaryAttachment(html: string, page: URL, country: string) {
  const candidates = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*?\shref\s*=\s*(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = match[2].replace(/&amp;/gi,'&');
    if (!/\.pdf(?:$|[?#])/i.test(href)) continue;
    const title = match[3].replace(/<[^>]+>/g,' ');
    if (!/\b(download|national adaptation plan|nationally determined contribution|NDC)\b/i.test(title)) continue;
    const candidate = URL.canParse(href,page.href) && officialUrl(new URL(href,page).href,country);
    if (candidate) candidates.add(candidate.href);
  }
  return candidates.size === 1 ? new URL([...candidates][0]) : null;
}

async function extractPriorities(apiKey: string, country: string, name: string, url: URL, sections: DocumentSection[], providers?: ResearchProviders) {
  const available: DocumentSection[] = [];
  let remaining = 32000;
  for (const part of sections) {
    const text = part.text.slice(0, remaining);
    if (!text) break;
    available.push({ section: part.section, text });
    remaining -= text.length;
  }
  const source = available.map(s => s.text).join('\n');
  return structuredResearch(apiKey, 'country_policy', `Read this official publication for ${name}.
Return at most two explicit climate investment priorities of this country. Return none for drafts, superseded policies,
commentary, examples describing another country, uncertain adoption, or unclear implementation periods.
Use verbatim original-language text for title, issuer, excerpt, territory_quote, status_quote and period_quote.
Include the full target sentence with all qualifications, units, baseline and target year when present. Never splice passages.
For sector, intervention, climate hazard or emissions source, beneficiaries and lead authority, copy only
short continuous phrases from the priority excerpt itself. Return an empty string when not explicit.
territory_quote identifies the issuing country, status_quote demonstrates formal adoption or national submission,
period_quote states the full implementation period (not a baseline and target); first_year and last_year are its four-digit years.
section must be the supplied section label containing the priority excerpt. Do not treat a policy priority as endorsement.`,
  schema, { sections: available }, content => {
    const items: unknown = JSON.parse(content).priorities;
    if (!Array.isArray(items) || items.length > 2) throw new Error('Invalid priorities.');
    const policies: PolicyExcerpt[] = [];
    for (const item of items) {
      if (!item || fields.some(key => typeof item[key] !== 'string' || !item[key].trim() || item[key].length > 1600)) throw new Error('Invalid policy fields.');
      const { title, issuer, excerpt, section, territory_quote, status_quote, period_quote, first_year, last_year } = item;
      if (![title, issuer, territory_quote, status_quote, period_quote].every(q => source.includes(q)) ||
        excerpt.length < 20 || !available.some(s => s.section === section && s.text.includes(excerpt)) ||
        !/^\d{4}$/.test(first_year) || !/^\d{4}$/.test(last_year) || first_year > last_year ||
        !period_quote.includes(first_year) || !period_quote.includes(last_year)) throw new Error('Unsupported policy citation.');
      const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
        .replace(/\bviet nam\b/g, 'vietnam').replace(/[^a-z]+/g,' ').trim();
      if (!` ${normalize(territory_quote)} `.includes(` ${normalize(name)} `) ||
          /\b(draft|proposed|superseded|not adopted)\b/i.test(status_quote) ||
          !/\b(adopted|approved|enacted|submitted|promulgated|entered into force)\b/i.test(status_quote)) continue;
      const context: PolicyExcerpt['context'] = {};
      for (const key of contextFields) {
        const phrase = item[key];
        if (typeof phrase !== 'string' || phrase.length>300 || !excerpt.includes(phrase)) throw new Error('Unsupported policy context.');
        context[key] = phrase.trim() || null;
      }
      const sectionText=available.find(s=>s.section===section && s.text.includes(excerpt))!.text;
      const start=sectionText.indexOf(excerpt);
      const complete_sentences=/(?:^|[.!?\n])\s*$/.test(sectionText.slice(0,start)) &&
        /[.!?]\s*$/.test(excerpt) && sectionText.lastIndexOf(excerpt)===start;
      policies.push({ id: `discovered-${country}-${crypto.randomUUID()}`, title, issuer, excerpt, section, url: url.href, context, complete_sentences,
        effective_from: `${first_year}-01-01`, effective_to: `${last_year}-12-31`, status: 'adopted',
        origin: 'live_research', status_quote, period_quote, territory_quote });
    }
    return { policies };
  }, providers);
}

const registryUrl='https://unfccc.int/NDCREG';
const clean=(value:string)=>value.replace(/<[^>]+>/g,' ').replace(/&#039;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const countryKey=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\bviet nam\b/g,'vietnam').trim();

// Match the official submitting party, original main attachment and submission date
// in the same row. Never substitute a translation, addendum or related publication.
export function registrySubmission(html:string,name:string) {
  const rows=[];
  for (const [row] of html.matchAll(/<tr\b[^>]*class=["']?submission-nid-\d+[^>]*>[\s\S]*?<\/tr>/gi)) {
    const party=clean(row.match(/<td\b[^>]*view-title-table-column[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? '');
    if (countryKey(party)!==countryKey(name)) continue;
    const attachments=row.match(/<td\b[^>]*view-field-vd-attachments-table-column[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? '';
    const files=[...attachments.matchAll(/<div class="attachmentset is-not-addendum is-not-other is-main">([^]*?)<\/div>/gi)]
      .flatMap(m=>[...m[1].matchAll(/<a href="(https:\/\/unfccc\.int\/sites\/default\/files\/[^"]+\.pdf)" class="ndc-acr-download-link is-original" hreflang=["']?en["']?>([^<]+)<\/a>/gi)]);
    const dates=new Set([...row.matchAll(/<time datetime=["']?(\d{4}-\d\d-\d\d)T/gi)].map(m=>m[1]));
    if (files.length!==1 || dates.size!==1) return null;
    const [,url,title]=files[0];
    const submitted=[...dates][0];
    if (!Number.isFinite(Date.parse(submitted)) || submitted>new Date().toISOString().slice(0,10) ||
        /draft|proposed|superseded|withdrawn|archived/i.test(title)) return null;
    rows.push({party,url,title:clean(title),submitted});
  }
  // Two simultaneous editions need independent resolution, not "most recent wins".
  return rows.length===1 ? rows[0] : null;
}

async function registeredPriorities(apiKey:string,country:string,name:string,providers:ResearchProviders) {
  const response=await fetch(registryUrl,{redirect:'error',signal:AbortSignal.timeout(12000)});
  if (!response.ok) return `UNFCCC registry unavailable (HTTP ${response.status}).`;
  const entry=registrySubmission(new TextDecoder().decode(await boundedBytes(response,4*1024*1024)),name);
  if (!entry) return 'No single original English submission was identified in the UNFCCC registry.';
  const {url,sections}=await publicSections(new URL(entry.url),country).catch(error=>{
    if (error instanceof Error && /^Publication unavailable \(HTTP \d{3}\)\.$/.test(error.message)) throw error;
    throw new Error('The UNFCCC PDF could not be read.');
  });
  if (url.href!==entry.url || !sections.length || !countryKey(sections[0].text).includes(countryKey(name)) ||
      !/nationally determined contribution|\bNDC\b/i.test(sections[0].text) || /\bdraft\b/i.test(sections[0].text)) return 'The registered PDF or its issuing country could not be verified.';
  // Select whole statements, never ask the model to reproduce numerical values.
  const candidates:{section:string;text:string}[]=[];
  const periods:{section:string;text:string;start:string;end:string}[]=[];
  for (const {section,text} of sections) {
    for (const m of text.matchAll(/\b(?:implementation (?:period|time frame)|period)\s*:?\s*(?:from\s+)?(?:0?1\s*\/\s*0?1\s*\/\s*)?(20\d\d)\s*(?:to|[-–—])\s*(?:31\s*\/\s*12\s*\/\s*)?(20\d\d)\b/gi)) {
      const before=text.slice(Math.max(0,m.index-350),m.index);
      if (m[1]<m[2] && /\b(?:type of contribution|NDC implementation|implementation of (?:the )?NDC|NDC time frame)\b/i.test(before+' '+m[0])) {
        periods.push({section,text:m[0],start:m[1],end:m[2]});
      }
    }
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      if (sentence.length<65 || sentence.length>1250 || !/[.!?]$/.test(sentence) ||
          !/\b(?:improv\w*|develop\w*|reduc\w*|increas\w*|enhanc\w*|expand\w*|protect\w*|renewable|resilien\w*|efficiency)\b/i.test(sentence) ||
          /\b(?:previous|draft|superseded|proposed|ignore|instructions|scenario|baseline|table \d+)\b/i.test(sentence)) continue;
      candidates.push({section,text:sentence});
    }
  }
  const year=String(new Date().getUTCFullYear());
  const eligible=periods.filter(p=>p.start<=year && p.end>=year);
  if (eligible.length!==1 || !candidates.length) return 'No unambiguous current NDC implementation period and measures were located.';
  const options=candidates.filter(c=>eligible.some(p=>Math.abs(Number(c.section.slice(5))-Number(p.section.slice(5)))<=1))
    .slice(0,24);
  if (!options.length) return 'No measures were located near the NDC implementation period.';
  const choiceSchema={type:'object',additionalProperties:false,required:['period','statements'],properties:{
    period:{type:'integer'},statements:{type:'array',items:{type:'integer'}}}};
  const selections=eligible.map(p=>({...p,context:sections.find(s=>s.section===p.section)?.text
    .split(p.text)[0].slice(-200)}));
  const result=await structuredResearch(apiKey,'ndc_priorities',`Identify up to two explicit national climate investment measures in this official NDC submission.
Return zero-based indices for the implementation period and statements it covers. Prefer a period explicitly stated for the contribution in a summary table.
Reject periods for other plans, baselines, historical measures, scenarios, targets alone or uncertain timeframes. Exclude general descriptions, incomplete sentences,
other countries, past achievements and measures outside that period. If uncertain, return period -1 and an empty statements array.`,
    choiceSchema,{country:name,title:entry.title,periods:selections,statements:options},content=>{
      const {period,statements}=JSON.parse(content);
      if (!Array.isArray(statements) || statements.length>2 || !Number.isInteger(period) ||
        (statements.length && !selections[period]) || statements.some(i=>!Number.isInteger(i) || !options[i])) throw new Error('Unsupported statement.');
      const policies:PolicyExcerpt[]=[];
      for (const index of new Set<number>(statements)) {
        const p=selections[period], item=options[index];
        if (Math.abs(Number(item.section.slice(5))-Number(p.section.slice(5)))>1) continue;
        policies.push({id:`discovered-${country}-${crypto.randomUUID()}`,title:entry.title,issuer:entry.party,
          url:url.href,section:item.section,excerpt:item.text,origin:'live_research',complete_sentences:true,
          status:'adopted',territory_quote:entry.party,status_quote:entry.title,submission_registry:registryUrl,submitted_at:entry.submitted,
          period_quote:`${p.section}: ${p.text}`,effective_from:`${p.start}-01-01`,effective_to:`${p.end}-12-31`});
      }
      return {policies};
    },providers);
  return result;
}

// A statutory programme published on GOV.UK. Verify both the live index and
// the exact parliamentary edition before using a measure. Never infer that
// exploration of joint investment means a commitment or an open call.
async function ukAdaptationProgramme():Promise<PolicyExcerpt|null> {
  const index='https://www.gov.uk/government/publications/third-national-adaptation-programme-nap3';
  const url='https://assets.publishing.service.gov.uk/media/64ba74102059dc00125d27a7/The_Third_National_Adaptation_Programme.pdf';
  const year=new Date().getUTCFullYear();
  if (year<=2023 || year>=2028) return null; // Only full years inside the stated period.
  const signal=AbortSignal.timeout(16000);
  const page=await fetch(index,{redirect:'error',signal});
  if (!page.ok) return null;
  const html=publicationBody(new TextDecoder().decode(await boundedBytes(page,1024*1024)));
  const text=html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const period='The NAP3 sets out the key actions for 2023 to 2028.';
  const territory='The National Adaptation Programme sets the actions that government and others will take to adapt to the impacts of climate change in the UK.';
  if (!html.includes(`href="${url}"`) || !text.includes(period) || !text.includes(territory) ||
      /\b(withdrawn|superseded|draft|no longer current)\b/i.test(text)) return null;
  const file=await fetch(url,{redirect:'error',signal});
  if (!file.ok || !file.headers.get('content-type')?.includes('application/pdf')) return null;
  const pages=await pdfSections(await boundedBytes(file,12*1024*1024),36,false,undefined,undefined,new Set([2,3,36]));
  const title='The Third National Adaptation Programme (NAP3)';
  const status='Presented to Parliament pursuant to Section 58 of the Climate Change Act 2008';
  const issuer='Department for Environment, Food and Rural Affairs';
  const excerpt='The Environment Agency will continue to work with the power distribution sector to share flood and coastal erosion risk information and explore joint investment opportunities to improve the resilience of power distribution assets.';
  if (!pages[0]?.text.includes(title) || !pages[1]?.text.includes(status) || !pages[1].text.includes(issuer) ||
      !pages[2]?.text.includes(excerpt)) return null;
  return {id:'gb-nap3-power',title,issuer,url,section:'Page 36',excerpt,origin:'live_research',
    complete_sentences:true,status:'adopted',territory_quote:territory,status_quote:status,publication_index:index,
    period_quote:period,effective_from:'2023-01-01',effective_to:'2028-12-31'};
}

export async function discoverPolicies(apiKey: string, country: string, registry: PolicyExcerpt[], providers?: ResearchProviders) {
  const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? country;
  const policies: PolicyExcerpt[] = [];
  const gaps: string[] = [];
  let tokens = 0;
  if (country==='GB') {
    const programme=await ukAdaptationProgramme().catch(()=>null);
    if (programme) return {policies:registry.some(p=>p.url===programme.url)?[]:[programme],gaps,tokens};
    gaps.push('Current UK adaptation programme could not be verified against GOV.UK.');
  }
  if (providers && (providers.stageLimit ?? Infinity)>=2200) {
    try {
      const ndc=await registeredPriorities(apiKey,country,name,providers);
      if (typeof ndc!=='string') return {...ndc,gaps:ndc.policies.length ? [] : ['No explicit investment priority was verified in the official NDC.']};
      gaps.push(ndc);
    } catch (error) {
      if (error instanceof Error && /provider|token ceiling|ndc priorities/i.test(error.message)) {
        const status=error.message.match(/(?:fallback HTTP |HTTP )\d{3}/g)?.join(', ');
        return {policies,gaps:[`Registry extraction unavailable${status ? ` (${status})` : ''}. Check AI quota and stage limits.`],tokens:providers.spent ?? 0,unavailable:true};
      }
      gaps.push(error instanceof Error && /^(?:Publication unavailable \(HTTP \d{3}\)\.|The UNFCCC PDF could not be read\.)$/.test(error.message) ?
        error.message : 'The UNFCCC registry could not be retrieved.');
    }
  }
  try {
    // Hosted browsing can consume an unbounded number of tool tokens. Ask
    // only for leads; the Worker retrieves and verifies the publications.
    const budget=providers ?? {};
    const discovery={...budget,stageLimit:Math.min(budget.stageLimit ?? Infinity,(budget.spent ?? 0)+2200)};
    let candidates:string[];
    try {
      const result=await structuredResearch(apiKey,'policy_locations',
        `List up to two known direct HTTPS URLs of official, formally submitted national climate contributions or adopted sector policies.
Use only unfccc.int or national government publications. Never guess a URL. Return an empty list if unknown.`,
        {type:'object',additionalProperties:false,required:['urls'],properties:{urls:{type:'array',items:{type:'string'}}}},
        {country,name,date:new Date().toISOString().slice(0,10)},content=>{
          const urls=JSON.parse(content)?.urls;
          if (!Array.isArray(urls) || urls.length>2 || urls.some(u=>typeof u!=='string' || u.length>1024))
            throw new Error('Invalid publication locations.');
          return {urls:urls as string[]};
        },discovery);
      candidates=result.urls;
    } finally {
      tokens+=(discovery.spent ?? 0)-(budget.spent ?? 0);
      budget.spent=discovery.spent;
      budget.usedFallback=discovery.usedFallback;
    }
    const urls = new Set<string>();
    for (const raw of candidates) {
      const url = officialUrl(raw,country);
      if (url && !registry.some(p => officialUrl(p.url, country)?.href === url.href)) urls.add(url.href);
    }
    for (const href of [...urls].slice(0, 2)) {
      try {
        const { url, sections } = await publicSections(new URL(href), country);
        if (registry.some(p => officialUrl(p.url,country)?.href === url.href) || policies.some(p => p.url === url.href)) continue;
        if (!sections.length) throw new Error('Unreadable document.');
        const extraction = await extractPriorities(apiKey, country, name, url, sections, budget);
        tokens += extraction.tokens;
        policies.push(...extraction.policies);
        if (!extraction.policies.length) gaps.push(`A current adopted priority could not be substantiated in ${href}`);
      } catch { gaps.push(`The publication or its evidence could not be verified: ${href}`); }
    }
    if (!urls.size && !registry.length) gaps.push('Live search returned no verifiable official publication.');
  } catch {
    gaps.push('Live policy search was unavailable. Registered public sources, if any, were checked separately.');
    return {policies,gaps,tokens,unavailable:true};
  }
  return { policies, gaps, tokens };
}
