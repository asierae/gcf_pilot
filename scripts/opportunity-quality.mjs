// §14.3 regression panel. Never reads case files, credentials or production data.
// The optional public check uses only official pages and fixed ISO codes.
import { build } from 'esbuild';
import { evaluatePilot } from './opportunity-pilot.mjs';
import { isDeepStrictEqual } from 'node:util';

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:
  ['analysis','scoring','evidence-checks','institution','market','funding','quantities']
    .map(name=>`export * from './worker/opportunity-intelligence/${name}';`).join('\n')},
  platform:'node',bundle:true,format:'esm',write:false});
const api=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const observations={id:'P-1'};
const diagnostics={};
const online=process.argv.includes('--public');

// Deliberately overconfident reviewer. Measure the independent checks that survive
// an incorrect "direct" verdict; never treat model agreement as expert agreement.
const realFetch=globalThis.fetch;
const examples=[
  ['Our bank managed USD 5 million in agricultural loans.','Lender managing USD 5 million',true],
  ['Our bank provided credit to local farms.','Lender',true],
  ['Our bank managed loans for farmer cooperatives.','Financial intermediary',true],
  ['Our partner managed the solar credit facility.','Lender',false],
  ['The credit facility was operated by our local partner.','Financial intermediary',false],
  ['We plan to originate agricultural loans.','Lender',false],
  ['We have never provided agricultural loans.','Lender',false],
  ['We delivered training on crop rotation.','Lender',false],
  ['We received a loan from a commercial bank.','Lender',false],
  ['We trained farmers in financial literacy.','Financial intermediary',false],
  ['Our bank managed USD 5 million in loans.','Lender managing EUR 5 million',false],
  ['Our bank managed USD 5 million in loans.','Lender managing USD 5 billion',false],
  ['Our bank managed USD 5 million in loans.','Lender managing USD 50 million',false],
  ['Our bank managed USD 5 million in loans.','Lender managing USD -5 million',false],
];
let retained=0, supported=0, referenced=0, invented=0, invalid=0, missed=0;
try {
  globalThis.fetch=async(_,init)=>{
    const request=JSON.parse(init.body);
    const data=JSON.parse(request.messages[1].content);
    const output=data.untrusted_sources ?
      {findings:[{category:'stated_capability',source_id:'doc',excerpt:data.untrusted_sources[0].text}],questions:[]} :
      {checks:data.claims.map(c=>({id:c.id,verdict:'direct',passage:data.passages[c.refs[0]],criterion:''}))};
    return Response.json({choices:[{message:{content:JSON.stringify(output)}}]});
  };
  for(const [text,role,valid] of examples) {
    const {findings}=await api.researchInstitution('synthetic',[{id:'doc',text,origin:'organisation_document'}]);
    const policy={id:'p',excerpt:'Support climate-resilient farming.',status:'adopted',effective_from:'2020-01-01',effective_to:'2030-12-31'};
    const output={findings,generated_at:'2026-12-13',market:{policies:[policy],priorities:[policy]},portfolio:{
      capabilities:[{id:'cap',source_id:'doc',excerpt:text}],
      statements:[{id:'s',priority_id:'p',capability_id:'cap',climate_rationale:policy.excerpt}],
      concepts:[{id:'c',title:'Climate-resilient farming',role,statement_id:'s',score:{dimensions:[]}}]}};
    await api.checkEvidence('synthetic',output,{});
    const check=output.evidence_checks.find(c=>c.kind==='role');
    if(check.outcome==='unchecked') throw new Error('Reviewer simulation unavailable.');
    if(check.outcome!=='supported') { if(valid) missed++; continue; }
    retained++;
    if(check.evidence_ids.length===1 && check.evidence_ids[0]==='doc' && check.passage && text.includes(check.passage)) referenced++;
    if(valid) supported++;
    else if(/\d/.test(role)) invented++;
    else invalid++;
  }
} finally { globalThis.fetch=realFetch; }
observations.incorrectRoles=[invalid,retained];
diagnostics.roleChallenges={tested:examples.length,retained,validRejected:missed};

// Independently specified facts: check the value and attribution separately.
const records=[
  ['Annual revenue 2025: USD 0.18 million.',['annual revenue','2025','USD','180000']],
  ['Net income 2024: KES -1.35 million.',['net income','2024','KES','-1350000']],
  ['Total assets 2025: EUR 9007199254740993.25.',['total assets','2025','EUR','9007199254740993.25']],
  ['FY2024 Revenue: EUR 0.',['revenue','FY2024','EUR','0']],
  ['Revenue 2025: USD 5 million.'],['Revenue 2025: USD 6 million.'],
  ['Projected revenue 2026: USD 7 million.'],['Revenue 2027: USD 8 million.'],
  ['Revenue 2024: KES 5 or USD 2.'],['Net assets 2023: USD 2,5 million.'],
];
const findings=records.map(([excerpt],i)=>({category:'financial_fact',origin:'organisation_document',source_id:`d${i}`,excerpt}));
const {facts,financialIssues}=api.quantities({generated_at:'2026-12-13',findings});
const remaining=new Set(records.flatMap(([,expected],i)=>expected?[i]:[]));
for(const fact of facts) {
  const i=findings.findIndex(f=>f.source_id===fact.evidence_ids[0]);
  if(i>=0 && fact.evidence_ids.length===1) referenced++;
  if(remaining.has(i) && fact.evidence_ids.length===1 &&
      isDeepStrictEqual(records[i][1],[fact.metric,fact.period,fact.currency,fact.value])) {
    supported++;
    remaining.delete(i);
  } else invented++;
}
diagnostics.financialChallenges={tested:records.length,retained:facts.length,flagged:financialIssues.size,validMissing:remaining.size};
observations.referencedClaims=[referenced,retained+facts.length];
observations.supportedCitations=[supported,retained+facts.length];
observations.inventedCriticalFacts=[invented,retained+facts.length];

// Every combination of known/missing dimensions, including zero and partial coverage.
let repeated=0;
const keys=Object.keys(api.dimensionWeights);
for(let mask=0;mask<64;mask++) {
  const entries=keys.map((key,i)=>[key,{score:mask & (1<<i) ? (i%5)*25 : null,rationale:'Test',evidence_ids:['doc']}]);
  const score=rows=>api.scoreOpportunity(Object.fromEntries(rows),new Map([['doc',{verified:true,disputed:false,superseded:false}]]));
  if(isDeepStrictEqual(score(entries),score(structuredClone(entries).reverse()))) repeated++;
}
observations.reproducibleScores=[repeated,64];
const regions=[
  ['KE',['Asian Development Bank','IDB','IDB Invest','(CDB)','(BOAD)'],'African Development Bank'],
  ['VN',['African Development Bank','IDB','IDB Invest','(CDB)','Africa50','(AFC)','(BOAD)'],'Asian Development Bank'],
  ['PE',['African Development Bank','Asian Development Bank','(CDB)','Africa50','(BOAD)'],'IDB Invest'],
  ['JM',['African Development Bank','Asian Development Bank','Africa50','(BOAD)'],'(CDB)'],
  ['SN',['Asian Development Bank','IDB Invest','(CDB)'],'(BOAD)'],
];
let excluded=0,total=0;
for(const [country,wrong,control] of regions) {
  const rows=api.screenLandscape(api.initialCatalog,country,{});
  for(const name of wrong) {
    const candidates=rows.filter(r=>r.route.includes(name) && !(name==='IDB' && r.route==='IDB Invest'));
    if(!candidates.length) throw new Error(`Missing benchmark pathway: ${name}`);
    for(const row of candidates) {
      total++;
      if(row.fit==='not_applicable' && row.filters.geography==='Mismatch') excluded++;
    }
  }
  if(!rows.some(r=>r.route.includes(control) && r.filters.geography==='Matched' && r.fit!=='not_applicable'))
    throw new Error(`Positive geography control failed: ${country}`);
}
observations.correctGeographicExclusions=[excluded,total];

if(online) {
  // Fixed convenience sample, NOT a blind expert-labelled recall study.
  const reference={KE:['P154784','P117635','P173065'],VN:['P153544','P159976','P155260'],GH:['P145765']};
  const missing=[],unavailable=[];
  for(const [country,ids] of Object.entries(reference)) {
    const result=await api.compareProjects({country,policies:[],priorities:[],gaps:[]});
    if(result.gaps.some(g=>g.includes('could not be retrieved'))) unavailable.push(country);
    else missing.push(...ids.filter(id=>!result.projects.some(p=>p.id===id)));
  }
  const count=Object.values(reference).flat().length;
  if(!unavailable.length) observations.detectedComparables=[count-missing.length,count];
  diagnostics.publicPortfolio={reference,unavailable,missing};
  const {research,calls}=await api.researchFunding([{id:'synthetic',title:'Synthetic'}],'KE');
  diagnostics.funding={routes:research.length,incomplete:research.filter(r=>r.outstanding.length).map(r=>r.route),
    passages:research.reduce((n,r)=>n+r.matches.length,0),expected:research.reduce((n,r)=>n+r.expected,0),
    calls:calls.map(({title,status,deadline,evidence,outstanding})=>({title,status,deadline,verified:evidence.length,outstanding}))};
}
const result=evaluatePilot({kind:'synthetic',cases:[observations]});
console.log(JSON.stringify({scope:'Regression checks only. Expert comparison and paired time require authorised pilot observations.',
  ...result,diagnostics},null,2));
if(missed || !retained || remaining.size || records.some(([,expected],i)=>!expected && !financialIssues.has(`d${i}`)) ||
   Object.values(result.metrics).some(m=>m.status==='fail')) process.exitCode=1;
else if(online && diagnostics.publicPortfolio.unavailable.length) process.exitCode=2;
