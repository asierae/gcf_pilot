import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const bundle = await build({ stdin: { contents: `
  export { expertScoring } from './worker/opportunity-intelligence/expert-scoring';
  export { researchFunding } from './worker/opportunity-intelligence/funding';
  export { verifyCalls } from './worker/opportunity-intelligence/funding-calls';
  export { reviewPathways } from './worker/opportunity-intelligence/pathway-review';
  export { marketEvidence } from './worker/opportunity-intelligence/market';
  export { publicSections } from './worker/opportunity-intelligence/policy-discovery';
  export { structuredResearch, TemporaryResearchError } from './worker/opportunity-intelligence/structured-research';
  import { identifyOpportunities, developConcepts } from './worker/opportunity-intelligence/concepts';
  export async function originateProjects(key, market, institution, preferences) {
    const opportunities = await identifyOpportunities(key, market, institution, preferences);
    return developConcepts(key, market, opportunities, preferences);
  }`, resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm' });
const { marketEvidence, originateProjects, expertScoring, researchFunding, verifyCalls, reviewPathways, publicSections, structuredResearch, TemporaryResearchError } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

test('a specific grant notice requires matching access terms and respects the CET cutoff, changes and withdrawals',async t=>{
  const url='https://www.international-climate-initiative.com/en/find-funding/medium-grants/medium-grants-2026/';
  const text=`The ideas competition (call) opens on 13 October 2026 and closes on 12 January 2027 at 11.59 am (CET).
    Funding will be provided for projects with a budget of between 300,000 and 800,000 euros and a duration of two to three years.
    The projects will be implemented in collaboration with partner organisations in one or two implementing countries.
    civil society organisations, academic institutions and not-for-profit organisations based in Germany that wish to implement innovative projects on climate protection and the conservation of biodiversity in collaboration with local partner organisations in the Global South.
    Green skills for local climate action. Future proof coasts: digital and practical solutions for marine ecosystems`;
  const at=(time,notice=text)=>verifyCalls(new Map([[url,notice]]),time).find(c=>c.title.includes('Medium'));
  const now='2026-12-13T10:00:00Z';
  assert.equal(at('2026-10-12T10:00:00Z').status,'before opening');
  assert.equal(at('2027-01-12T10:58:59Z').status,'within published dates');
  assert.equal(at('2027-01-12T10:59:00Z').status,'past deadline');
  for(const edited of [text+' Call suspended.',text.replace('800,000','900,000'),text.replace('12 January','13 January'),'']) {
    assert.equal(at(now,edited).status,'unverified');
    assert.equal(at(now,edited).deadline,null);
  }
  t.mock.method(globalThis,'fetch',async u=>u===url ? new Response(text.replace('Green skills','<del>Green skills</del>')) : new Response(null,{status:403}));
  const result=await researchFunding([{id:'c',title:'Private concept'}],'KE',new Set(['International Climate Initiative (IKI)']));
  assert.equal(result.calls.length,3);
  assert.ok(result.calls.every(c=>c.status==='unverified'));
  assert.ok(result.calls.find(c=>c.title.includes('Medium')).outstanding.includes('First theme'));
  assert.equal((await researchFunding([{id:'c',title:'Private concept'}],'KE',new Set())).calls,undefined);
});

test('portfolio scan surfaces an active climate project beyond row eight and rejects duplicates and dropped projects',async t=>{
  const records=Array.from({length:10},(_,i)=>({id:`P00000${i}`,countrycode:['KE'],project_name:`Infrastructure ${i}`}));
  const relevant={id:'P117635',countrycode:['KE'],project_name:'Kenya Water Security and Climate Resilience Project',status:'Active'};
  t.mock.method(globalThis,'fetch',async()=>Response.json({projects:[...records,relevant,relevant,
    {...relevant,id:'P123456',status:'Dropped'},{...relevant,id:'P654321',countrycode:'KE'}]}));
  const market=await marketEvidence('Kenya',[]);
  assert.equal(market.projects.length,8);
  assert.equal(market.projects[0].id,relevant.id);
  assert.equal(market.projects.filter(r=>r.title===relevant.project_name).length,1);
});

const policy = { id: 'public-farming', excerpt: 'Support resilient farming.', status: 'adopted',
  effective_from: '2020-01-01', effective_to: '2099-12-31' };
const capability = { source_id: 'selected-file', excerpt: 'Farm lending experience.', category: 'stated_capability', origin: 'organisation_document' };

test('policy retrieval follows official redirects only and ignores script-only responses', async context => {
  const start = new URL('https://unfccc.int/documents/start');
  const links = [];
  let destination = '/documents/final';
  context.mock.method(globalThis,'fetch',async (url,options) => {
    links.push(url);
    assert.equal(options.redirect,'manual');
    return url === start.href ? new Response(null,{status:302,headers:{Location:destination}}) :
      new Response('<html><head><title>Document</title></head><script>noise</script></html>',{headers:{'Content-Type':'text/html'}});
  });
  const page = await publicSections(start,'KE');
  assert.equal(page.url.pathname,'/documents/final');
  assert.deepEqual(page.sections,[]);
  destination = 'https://other.invalid/doc';
  await assert.rejects(publicSections(start,'KE'),/Unverified/);
  assert.deepEqual(links,[start.href,page.url.href,start.href]);
});

test('only explicit UN list membership and verified fund terms exclude Window A', async context => {
  const project = [{id:'project',title:'Private concept'}];
  context.mock.method(globalThis,'fetch',async url => new Response(url.includes('/list-ldcs') ?
    '<ol class="country-list"><li><a href="/profile">Tuvalu</a></li></ol><aside>Kenya</aside>' :
    'dedicated support for non-LDC Small Island Developing States'));
  const excluded = await researchFunding(project,'TV');
  assert.equal(excluded.matrix[0].exclusion.quote,'Tuvalu');
  const unresolved = await researchFunding(project,'KE');
  assert.equal(unresolved.matrix[0].fit,'Unknown');
});

test('a single official PDF link may be followed, without replacing the citation URL when only the landing page is readable', async context => {
  const start = new URL('https://unfccc.int/documents/item');
  const body = 'An official publication describing a national programme, its implementation period and measures for affected communities.';
  const links = [];
  context.mock.method(globalThis,'fetch',async url => {
    links.push(url);
    if (url !== start.href) return new Response('unavailable',{status:503});
    return new Response(`<nav><a href="/other.pdf">Download</a></nav><main>${body}<a href="/files/policy.pdf">National adaptation plan</a></main>`,{headers:{'Content-Type':'text/html'}});
  });
  const page = await publicSections(start,'KE');
  assert.deepEqual(links,[start.href,'https://unfccc.int/files/policy.pdf']);
  assert.equal(page.url.href,start.href);
  assert.ok(page.sections[0].text.includes(body));
});

test('expert screening distinguishes incomplete, failed and met terms per concept and validates citations', () => {
  const terms = ['risk','amount'].map(id => ({id,route:'SAP',question:id}));
  const row = { concept_id:'c1',title:'First',route:'SAP',complete_terms:true };
  const output = { findings:[capability], funding:{criteria:terms,matrix:[row,{...row,concept_id:'c2'}]} };
  const check = { concept_id:'c1',criterion_id:'risk',reason:'Reviewed cited evidence.',outcome:'Met',
    evidence_id:capability.source_id,excerpt:capability.excerpt };
  assert.deepEqual(reviewPathways(output,[check]).matrix[0].pending,['amount']);
  const both = [check,{...check,criterion_id:'amount'}];
  assert.deepEqual(reviewPathways(output,both).matrix.map(r=>r.fit),['Screened criteria met','Further evidence required']);
  assert.equal(reviewPathways(output,[{...check,outcome:'Not met'}]).matrix[0].fit,'Excluded on reviewed evidence');
  assert.throws(()=>reviewPathways(output,[{...check,excerpt:'Invented'}]),/cited passage/);
  assert.throws(()=>reviewPathways(output,[check,check]),/duplicate/);
  delete row.complete_terms;
  assert.equal(reviewPathways(output,both).matrix[0].fit,'Further evidence required');
});

test('live policy discovery verifies the actual official publication before admitting a priority', async context => {
  const url = 'https://unfccc.int/documents/policy-fixture';
  const item = { title: 'Climate Plan', issuer: 'Government of Kenya', section: 'Publication text',
    territory_quote: 'Government of Kenya', status_quote: 'Formally adopted', period_quote: 'Implementation: 2020 to 2099',
    first_year: '2020', last_year: '2099', excerpt: 'Improve drought resilience in agriculture.',
    sector:'agriculture',intervention:'Improve drought resilience',climate_hazard:'drought',beneficiaries:'',lead_authority:'' };
  let fabricated = false;
  const pages = [];
  context.mock.method(globalThis, 'fetch', async (href, init) => {
    if (href.startsWith('https://api.groq.com/')) {
      const request = JSON.parse(init.body);
      assert.equal(request.tools,undefined);
      const content = request.response_format.json_schema.name==='policy_locations' ?
        JSON.stringify({urls:['https://unfccc.int.example.invalid/fake',url]}) :
        JSON.stringify({ priorities: [{ ...item, excerpt: fabricated ? 'A priority absent from this document.' : item.excerpt }] });
      return Response.json({ choices: [{ message: { content } }], usage: { total_tokens: 10 } });
    }
    if (href.startsWith('https://search.worldbank.org/')) return Response.json({ projects: {} });
    pages.push(href);
    return new Response(Object.values(item).join('. '), { headers: { 'Content-Type': 'text/plain' } });
  });
  const found = await marketEvidence('Kenya', [], 'test');
  assert.equal(found.priorities[0].origin, 'live_research');
  assert.equal(found.priorities[0].url, url);
  assert.equal(found.priorities[0].context.climate_hazard,'drought');
  assert.equal(found.priorities[0].context.lead_authority,null);
  assert.equal(found.tokens, 20);
  fabricated = true;
  const rejected = await marketEvidence('Kenya', [], 'test');
  assert.deepEqual(rejected.priorities, []);
  assert.deepEqual(pages, [url, url]);
});

test('only current adopted excerpts and matching country portfolios enter origination', async context => {
  const fetch = context.mock.method(globalThis, 'fetch', async url => {
    assert.equal(new URL(url).searchParams.get('countrycode_exact'), 'VN');
    return Response.json({ projects: {
      P000001: { id: 'P000001', countrycode: ['KE'], project_name: 'Wrong market' },
      P000002: { id: 'P000002', countrycode: ['VN'], project_name: 'Selected market' },
    } });
  });
  const result = await marketEvidence('Viet Nam', [policy, { ...policy, status:'superseded' },
    { ...policy, status:'disputed' }, { ...policy, effective_to:'2021-12-31' }]);
  assert.deepEqual(result.priorities, [policy]);
  assert.deepEqual(result.projects.map(p => p.id), ['P000002']);
  const region = await marketEvidence('Kenya and Vietnam', []);
  assert.equal(region.country, null);
  assert.equal(fetch.mock.callCount(), 1);
});

test('documented capability and policy produce linked opportunities before concepts, with deterministic coverage', async context => {
  const names = [];
  const localCapability = { ...capability, excerpt: 'Sample Bank reports Farm\u2011lending experience.' };
  context.mock.method(globalThis, 'fetch', async (_url, init) => {
    const request = JSON.parse(init.body);
    const name = request.response_format.json_schema.name;
    names.push(name);
    const statement = { problem:'Drought exposure', priority_id: policy.id, capability_id:'cap-1', barrier:'Limited access to credit',
      climate_rationale:'Crops depend on rainfall', affected_group:'Smallholders', institutional_relevance:'Farm lending experience could support credit assessment.',validation_questions:['What is local demand?'] };
    const payload = name === 'project_opportunities' ? { statements: [statement, { ...statement, problem:'Equipment access' }] } : {
      concepts: [{ statement_id:'op-1', title:'Adaptation credit facility', role:names.length===2?'Sample Bank':'Financier', activities:['Assess borrower demand'],
        beneficiaries:'Smallholders', risks:['Repayment capacity'], missing_evidence:['Loan portfolio'], partner_hypotheses:['Agronomist'],
        sector:'Agriculture',climate_focus:'adaptation',readiness:'preparation_candidate',indicators:['Area under resilient cultivation'],
        finance_hypotheses:[],risk_responses:[{severity:'high',mitigation:'Check repayment assumptions'}],
        dimension_findings:[{dimension:'institutional_fit', suggested_score:50, evidence_id:'cap-1',
          excerpt:'Farm-lending experience.', rationale:'The portfolio documents lending experience.'}] }],
      exclusions:[{statement_id:'op-2',category:'capability',reason:'Delivery capability is not documented.'}],
    };
    return Response.json({ choices:[{message:{content:JSON.stringify(payload)}}],usage:{total_tokens:7} });
  });
  const result = await originateProjects('test', { priorities:[policy],projects:[] }, { findings:[localCapability] }, {});
  assert.deepEqual(names,['project_opportunities','project_concepts','project_concepts']);
  assert.equal(result.concepts[0].role,'Financier');
  assert.equal(result.concepts[0].score.coverage,20);
  assert.equal(result.concepts[0].readiness,'early_concept');
  assert.equal(result.concepts[0].budget,null);
  assert.deepEqual(result.exclusions[0].evidence_ids,[policy.id,'cap-1']);
  assert.equal(result.exclusions[0].category,'capability');
  assert.match(result.statements[0].institutional_relevance,/lending/);
  assert.equal(result.concepts[0].score.final_score,null);
  const baseline = { portfolio: result, market: { priorities: [policy] } };
  const edit = { concept_id: 'concept-1', dimension: 'national_market_alignment', score: 75,
    reason: 'Policy identifies this activity.', evidence_id: policy.id };
  const corrected = expertScoring(baseline, [edit]);
  assert.equal(corrected.concepts[0].score.coverage, 40);
  assert.equal(corrected.concepts[0].score.lower_bound, 25);
  assert.equal(result.concepts[0].score.coverage, 20);
  assert.throws(() => expertScoring(baseline, [edit, edit]), /Duplicate/);
  assert.throws(() => expertScoring(baseline, [{...edit, evidence_id:'foreign-policy'}]), /linked/);
  assert.throws(() => expertScoring(baseline, [{...edit, evidence_id:'cap-1'}]), /adopted priority/);
  const unknown = expertScoring(baseline, [{...edit, dimension:'institutional_fit', score:null, evidence_id:''}]);
  assert.equal(unknown.concepts[0].score.coverage, 0);
  assert.equal(result.concepts[0].decision,'hold');
  assert.equal(result.exclusions[0].statement_id,'op-2');
  assert.equal(result.tokens,21);
  const unsupported = await originateProjects('test', { priorities:[policy],projects:[] },
    { findings:[{...localCapability,origin:'user_input'}] }, {});
  assert.deepEqual(unsupported.concepts,[]);
  assert.equal(names.length,3);
});

test('a failed funder source does not suppress independently verified terms', async context => {
  const fetch = context.mock.method(globalThis, 'fetch', async url => {
    if (url.startsWith('https://www.adaptation-fund.org/')) {
      return new Response('Only institutions accredited by the Adaptation Fund may receive funding for adaptation projects');
    }
    return new Response('', { status: 503 });
  });
  assert.deepEqual((await researchFunding([])).matrix, []);
  assert.equal(fetch.mock.callCount(), 0);
  const result = await researchFunding([{id:'c',title:'Private project title'}]);
  const destinations = fetch.mock.calls.map(call=>call.arguments[0]);
  assert.equal(new Set(destinations).size,destinations.length);
  assert.ok(destinations.some(url=>url.includes('www.ifc.org')));
  assert.ok(destinations.every(url=>!url.includes('Private')));
  assert.equal(result.matrix.length, 1);
  assert.equal(result.matrix[0].fit, 'Unknown');
  assert.match(result.criteria[0].source, /adaptation-fund\.org/);
  assert.ok(result.gaps.length);
});

test('bank product text alone cannot replace a missing country condition or imply an offer',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/ibrd')) return new Response('to governments at the national and subnational levels');
    if(url.includes('ida.worldbank.org')) return new Response('supporting low-income countries by providing grants and concessional loans');
    return new Response('',{status:503});
  });
  const result=await researchFunding([{id:'one',title:'Fixture'}]);
  assert.deepEqual(result.matrix.map(r=>[r.route,r.complete_terms,r.fit]),[
    ['World Bank IBRD',false,'Unknown'],['World Bank IDA',true,'Unknown']]);
});

test('EBRD private lending requires an unmarked country listing and all the quoted loan checks',async t=>{
  let marker='';
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('loans.html')) return new Response('EBRD loans to private-sector projects usually range between a minimum of &euro;3 million and &euro;250 million. EBRD loans are based on current market rates and are priced competitively. The EBRD usually requires the companies it finances to secure the loan with project assets.');
    if(url.endsWith('where-we-invest.html')) return new Response(`<div class="country-finder__country-list"><ul><li><a href="/home/what-we-do/where-we-invest/kenya.html">Kenya</a>${marker}</li></ul></div>`);
    return new Response('<script>MIGA insures cross-border investments</script>');
  });
  const project=[{id:'one',title:'Fixture'}];
  const verified=await researchFunding(project,'KE');
  assert.deepEqual(verified.matrix.map(row=>row.route),['EBRD']);
  assert.equal(verified.matrix[0].complete_terms,true);
  assert.equal((await researchFunding(project,'VN')).matrix[0].complete_terms,false);
  marker='<span class="status-color orange"></span>';
  assert.equal((await researchFunding(project,'KE')).matrix[0].complete_terms,false);
});

const okSchema = { type:'object', additionalProperties:false, required:['ok'], properties:{ ok:{ type:'string' } } };

test('Gemini fallback is recorded and a depleted Gemini quota stays temporary',async t=>{
  const providers={gemini:{apiKey:'second'}};
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.includes('groq.com')) return Response.json({},{status:429});
    if(url.includes('googleapis.com')) return Response.json({},{status:402});
    throw new Error('Unexpected provider');
  });
  await assert.rejects(
    structuredResearch('first','test_stage','Check.',okSchema,{},JSON.parse,providers),
    error=>error instanceof TemporaryResearchError && error.delaySeconds>=60,
  );
  // A depleted quota must not be mistaken for a successful fallback.
  assert.notEqual(providers.usedFallback,true);
});

test('a Groq rate limit is completed by Gemini when a key is configured', async context => {
  const calls = [];
  context.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    if (url === 'https://api.groq.com/openai/v1/chat/completions') {
      return Response.json({ error: { code:'rate_limit_exceeded', message:'Rate limit reached on tokens per day (TPD): Limit 200000, Used 199000, Requested 1281. Please try again in 6m.' } },
        { status:429, headers:{ 'retry-after':'600' } });
    }
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer gemini-key');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'gemini-test');
    assert.equal(body.response_format.json_schema.name, 'test_stage');
    assert.equal(body.response_format.json_schema.schema.properties.ok.type, 'string');
    assert.equal(body.messages.length, 2);
    return Response.json({ choices:[{ message:{ content:'{"ok":"yes"}' } }], usage:{ total_tokens:9 } });
  });
  const result = await structuredResearch('groq-key','test_stage','Return the field.',okSchema,{ q:1 },
    content => ({ value: JSON.parse(content).ok }), { gemini:{ apiKey:'gemini-key', model:'gemini-test' } });
  assert.equal(result.value, 'yes');
  assert.equal(result.tokens, 9);
  assert.deepEqual(calls, ['https://api.groq.com/openai/v1/chat/completions',
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions']);
});

test('without a Gemini key a rate-limited request is rescheduled with the provider window', async context => {
  context.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code:'rate_limit_exceeded',
    message:'Rate limit reached on tokens per day (TPD): Limit 200000, Used 199000, Requested 1281. Please try again in 6m.' } },
  { status:429, headers:{ 'retry-after':'600' } }));
  await assert.rejects(
    structuredResearch('groq-key','test_stage','Return the field.',okSchema,{ q:1 }, content => ({ value: JSON.parse(content).ok })),
    error => error instanceof TemporaryResearchError && error.delaySeconds === 600 &&
      /on tokens per day \(TPD\): Limit 200000/.test(error.message)
  );
});

test('an unavailable fallback keeps the Groq retry window instead of failing the job', async context => {
  const calls = [];
  context.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    return url.includes('generativelanguage.googleapis.com')
      ? Response.json({ error:{ code:402, message:'Your prepayment credits are depleted.', status:'RESOURCE_EXHAUSTED' } }, { status:402 })
      : Response.json({ error:{ code:'rate_limit_exceeded', message:'Rate limit reached on tokens per day (TPD): Limit 200000, Used 199000, Requested 1281. Please try again in 6m.' } },
        { status:429, headers:{ 'retry-after':'600' } });
  });
  await assert.rejects(
    structuredResearch('groq-key','test_stage','Return the field.',okSchema,{ q:1 }, content => ({ value: JSON.parse(content).ok }),
      { gemini:{ apiKey:'gemini-key', model:'gemini-test' } }),
    error => error instanceof TemporaryResearchError && error.delaySeconds === 600 &&
      /on tokens per day \(TPD\): Limit 200000/.test(error.message) && /fallback HTTP 402/.test(error.message)
  );
  assert.equal(calls.length, 2);
});

test('the Groq model can be overridden server-side without changing the request schema', async context => {
  let body;
  context.mock.method(globalThis, 'fetch', async (url, init) => {
    body = JSON.parse(init.body);
    return Response.json({ choices:[{ message:{ content:'{"ok":"yes"}' } }], usage:{ total_tokens:3 } });
  });
  const result = await structuredResearch('groq-key','test_stage','Return the field.',okSchema,{ q:1 },
    content => ({ value: JSON.parse(content).ok }), { groqModel:'openai/gpt-oss-120b' });
  assert.equal(body.model, 'openai/gpt-oss-120b');
  assert.equal(body.response_format.json_schema.name, 'test_stage');
  assert.equal(result.value, 'yes');
});

test('a rejected fallback configuration fails fast instead of rescheduling the job', async context => {
  let calls = 0;
  context.mock.method(globalThis, 'fetch', async url => {
    calls++;
    if (url.includes('generativelanguage.googleapis.com')) {
      return Response.json({ error:{ code:400, message:'response_format is not supported', status:'INVALID_ARGUMENT' } }, { status:400 });
    }
    return Response.json({ error:{ code:'rate_limit_exceeded', message:'Rate limit reached on tokens per day (TPD): Limit 200000, Used 199000, Requested 1281. Please try again in 6m.' } },
      { status:429, headers:{ 'retry-after':'600' } });
  });
  await assert.rejects(
    structuredResearch('groq-key','test_stage','Return the field.',okSchema,{ q:1 }, content => ({ value: JSON.parse(content).ok }),
      { gemini:{ apiKey:'gemini-key', model:'gemini-test' } }),
    error => !(error instanceof TemporaryResearchError) && /fallback provider rejected the request \(HTTP 400\)/.test(error.message)
  );
  assert.equal(calls, 2);
});
