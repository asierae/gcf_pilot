// Opt-in smoke test. No production accounts, storage, uploads or credentials in logs.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const key=process.env.GROQ_API_KEY;
if (!key) throw new Error('Configure GROQ_API_KEY in the local Worker environment.');
const bundle=await build({stdin:{resolveDir:process.cwd(),contents:
  ['institution','market','concepts','funding','pathway-analysis','analysis','evidence-checks','narrative','pilot']
    .map(name=>`export * from './worker/opportunity-intelligence/${name}';`).join('\n')},
  platform:'node',bundle:true,format:'esm',write:false});
const api=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const providers={groqModel:process.env.GROQ_MODEL,gemini:process.env.GEMINI_API_KEY ?
  {apiKey:process.env.GEMINI_API_KEY,model:process.env.GEMINI_MODEL}:undefined};
const fields={target:'United Kingdom',type:'Commercial bank',sectors:['Energy']};
// Cache only validated synthetic results, never request headers or provider responses.
const dir=join(tmpdir(),'opencode');
await mkdir(dir,{recursive:true});
const fingerprint=createHash('sha256').update(bundle.outputFiles[0].contents).update(await readFile(new URL(import.meta.url)))
  .update(process.env.GROQ_MODEL??'').update(process.env.GEMINI_MODEL??'').digest('hex').slice(0,16);
const checkpoint=join(dir,`oi-synthetic-${fingerprint}.json`);
const resume=process.argv.includes('--resume');
let state={started:Date.now(),results:{}};
if (resume) {
  const saved=JSON.parse(await readFile(checkpoint,'utf8').catch(error=>{
    if(error.code==='ENOENT') return 'null';
    throw error;
  }));
  if(saved && Date.now()-saved.started<3600000) state=saved;
}
let stage='market';
async function step(name,run) {
  stage=name;
  if(Object.hasOwn(state.results,name)) {
    console.log('Resuming from saved',name);
    return structuredClone(state.results[name]);
  }
  providers.spent=0;
  const result=await run();
  state.results[name]=structuredClone(result);
  const temp=`${checkpoint}.${process.pid}`;
  await writeFile(temp,JSON.stringify(state),{mode:0o600});
  await rename(temp,checkpoint);
  return result;
}
const original=globalThis.fetch;
globalThis.fetch=async (url,options)=>{
  const response=await original(url,options);
  if(options?.method==='POST') console.log(stage,new URL(url).hostname,response.status,
    response.ok?'':(await response.clone().json().catch(()=>null))?.error?.code);
  return response;
};
try {
  const market=await step('market',async()=>{
    const result=await api.marketEvidence(fields.target,[],key,providers);
    if(!result.priorities.length){console.log(result.gaps);throw new Error();}
    return result;
  });
  console.log('Adopted priorities:',market.priorities.length);
  const institution=await step('institution',()=>api.researchInstitution(key,[{id:'sample',origin:'organisation_document',
    text:'Synthetic Infrastructure Bank financed flood protection of power distribution substations in England from 2021 to 2025. The bank managed infrastructure loans to electricity distribution companies.'}],providers));
  console.log('Institution findings:',institution.findings.length);
  const opportunities=await step('opportunities',()=>api.identifyOpportunities(key,market,institution,fields,providers));
  const portfolio=await step('concepts',()=>api.developConcepts(key,market,opportunities,fields,providers));
  console.log('Concepts:',portfolio.concepts.length);
  if(!portfolio.concepts.length) throw new Error();
  const funding=await step('funding',async()=>{
    const result=await api.researchFunding(portfolio.concepts,market.country);
    api.shortlist(result,portfolio,api.initialCatalog,market.country,fields);
    await api.assessFunding(key,result,portfolio,fields,providers);
    if(result.gaps.some(g=>g.startsWith('Deep pathway analysis unavailable'))) throw new Error();
    console.log('Funding criteria:',result.criteria.length,'Detailed pairs:',result.matrix.filter(r=>r.detail).length);
    return result;
  });
  const output=await step('verification',async()=>{
    const report={...institution,portfolio,market,funding,generated_at:new Date().toISOString(),documents_processed:1,limitations:[],report_version:1};
    await api.checkEvidence(key,report,providers);
    if(report.evidence_checks.some(c=>c.outcome==='unchecked')) throw new Error();
    return report;
  });
  const gates=await step('pilot',async()=>{
    const snapshot=await api.predictGates(key,output,providers);
    if(!snapshot) throw new Error('No validated gate snapshot.');
    return snapshot;
  });
  console.log('Independent gate predictions:',gates.rows.length);
  output.intelligence=api.assemble(output,{...fields,name:'Synthetic Infrastructure Bank'},api.initialCatalog,{report:1,taxonomy:0,prompt:'origination-2.13',model:providers.groqModel||'default'},null);
  stage='report';
  await api.assembleNarrative(key,output,providers);
  console.log('Report:',output.intelligence.narrative_mode,'Unchecked:',output.evidence_checks.filter(c=>c.outcome==='unchecked').length);
  if(output.intelligence.narrative_mode!=='model_assisted') process.exitCode=1;
  else await rm(checkpoint,{force:true});
} catch (error) {
  console.error('Incomplete live research:',stage,error.name,error.cause?.code??'');
  if(/^The [a-z ]+ response could not be verified\./.test(error.message)) console.log(error.message);
  if(error.delaySeconds) console.log('Retry after (seconds):',error.delaySeconds);
  process.exitCode=1;
} finally {
  globalThis.fetch=original;
  console.log('Successful fallback:',!!providers.usedFallback,'Last stage tokens:',providers.spent??0);
}
