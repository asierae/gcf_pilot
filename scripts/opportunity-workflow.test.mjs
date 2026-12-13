import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { zipSync, strToU8 } from 'fflate';

const bundle = await build({ stdin: { contents: `
  export * from './worker/opportunity-intelligence/analysis';
  export { researchFunding } from './worker/opportunity-intelligence/funding';
  export { assembleNarrative } from './worker/opportunity-intelligence/narrative';
  export { checkEvidence } from './worker/opportunity-intelligence/evidence-checks';
  export { researchInstitution } from './worker/opportunity-intelligence/institution';
  export { officeSections } from './worker/opportunity-intelligence/office-text';
  export { assessPriorities } from './worker/opportunity-intelligence/market';
  export { assessFunding, shortlist } from './worker/opportunity-intelligence/pathway-analysis';
  export { validateDetails } from './worker/opportunity-intelligence/review-details';
  export { fundingOptions } from './src/app/pages/opportunity-intelligence/funding-options';
  export { committeeBrief } from './src/app/pages/opportunity-intelligence/committee-brief';
  export { opportunityPdf } from './src/app/pages/opportunity-intelligence/opportunity-pdf';`,
  resolveDir:process.cwd() }, bundle:true,write:false,format:'esm' });
const { assemble, assembleNarrative, checkEvidence, researchInstitution, researchFunding, officeSections, screenLandscape, initialCatalog, validCatalog, assessPriorities, confidence, assessFunding, shortlist, validateDetails, opportunityPdf, fundingOptions, committeeBrief } =
  await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);

test('regional bank mandates and sovereign exclusions are applied to distinct operations',()=>{
  assert.ok(validCatalog(initialCatalog));
  assert.ok(initialCatalog.length>=30 && initialCatalog.length<=100);
  for (const [country,excluded,consider] of [['KE','Asian','African'],['VN','African','Asian']]) {
    const landscape = screenLandscape(initialCatalog,country,{excluded:['Sovereign borrowing']});
    assert.equal(landscape.find(r=>r.route===`${excluded} Development Bank`).fit,'not_applicable');
    assert.equal(landscape.find(r=>r.route===`${consider} Development Bank`).fit,'insufficient_evidence');
    const sovereign = landscape.filter(r=>r.filters.operation==='Sovereign borrowing');
    assert.ok(sovereign.length>5 && sovereign.every(r=>r.fit==='excluded_by_user'));
    assert.ok(landscape.filter(r=>['IFC','MIGA'].includes(r.route)).every(r=>r.fit!=='excluded_by_user'));
  }
});

const policy = {id:'p',url:'https://example.invalid/plan',section:'Water',status:'adopted',effective_from:'2020-01-01',effective_to:'2090-12-31'};
const cap = {id:'cap',source_id:'document',excerpt:'Documented flood management operations'};
test('a disputed section with a fragment URL blocks its priority but leaves other sections available',()=>{
  const other={...policy,id:'other',section:'Transport'};
  const dispute={...policy,id:'conflict',status:'disputed',section:' WATER ',url:policy.url+'#page=5'};
  const result=assessPriorities({country:'KE',policies:[policy,dispute,other],gaps:[]});
  assert.deepEqual(result.priorities,[other]);
  assert.match(result.gaps.join(' '),/Conflicting/);
});
const concept = {id:'c',statement_id:'s',title:'Flood resilience',score:{coverage:100,dimensions:[{score:75,evidence_ids:['cap']}]}};
const portfolio = {concepts:[concept],capabilities:[cap],statements:[{id:'s',capability_id:'cap',priority_id:'p'}]};
test('regional membership and excluded instruments override thematic interest',()=>{
  const screen=(country,excluded=[])=>screenLandscape(initialCatalog,country,{excluded,sectors:['Cities and infrastructure']});
  for(const [name,market] of [['IDB Invest','PE'],['(CDB)','JM'],['(BOAD)','SN'],['Africa50','KE'],['(AFC)','GH']]) {
    assert.equal(screen('VN').find(r=>r.route.includes(name)).fit,'not_applicable');
    assert.equal(screen(market).find(r=>r.route.includes(name)).filters.geography,'Matched');
  }
  const excluded=screen('KE',['Equity','Commercial debt','Grant-dependent structures']);
  for(const name of ['Africa50','(EAAIF)','(IKI)','Bezos Earth Fund']) {
    assert.equal(excluded.find(r=>r.route.includes(name)).fit,'excluded_by_user');
  }
});

test('missing or script-only conditions block financing and retain the actual verified excerpts',async t=>{
  const page='https://www.africa50.com/our-funds/focus-sectors-criteria/';
  const scope='Be predominantly private sector or undertaken under a public private partnership framework (PPP)';
  const size='Be mid-to-large scale, generally with a project value over $100 million. Smaller projects may be considered exceptionally on a case-by-case basis';
  const ownership='Africa50 only takes strategic minority stakes in projects, principally equity or quasi-equity';
  let visible=false;
  t.mock.method(globalThis,'fetch',async url=>url===page?
    new Response(`${scope}. ${size}. ${visible?ownership:`<script>${ownership}</script>`}`):new Response(null,{status:503}));
  const incomplete=await researchFunding(portfolio.concepts,'KE');
  const study=incomplete.research.find(s=>s.route==='Africa50');
  assert.deepEqual(study.matches.map(c=>c.quote),[scope,size]);
  assert.equal(study.outstanding.length,1);
  assert.equal(incomplete.matrix.length,0);
  visible=true;
  const complete=await researchFunding(portfolio.concepts,'KE');
  shortlist(complete,portfolio,initialCatalog,'KE',{});
  assert.deepEqual(complete.matrix.map(r=>r.route),['Africa50']);
  assert.equal(complete.criteria[2].source,page);
  assert.equal(complete.matrix[0].fit,'Unknown');
});
test('regional rules apply beyond the demo markets and a country match cannot prove eligibility',()=>{
  assert.ok(initialCatalog.every(r=>r.operation && r.instrument));
  for (const [country,bank,outside] of [['PE','IDB','African Development Bank'],['GH','African Development Bank','Asian Development Bank'],['BD','Asian Development Bank','IDB']]) {
    const landscape=screenLandscape(initialCatalog,country,{});
    for (const suffix of ['',' / sovereign']) {
      const local=landscape.find(r=>r.route===bank+suffix);
      assert.equal(local.filters.geography,'Matched');
      assert.equal(local.fit,'insufficient_evidence');
      assert.equal(landscape.find(r=>r.route===outside+suffix).fit,'not_applicable');
    }
  }
});

test('shortlist ranks current in-scope criteria before exclusions and caps distinct pathways, not concepts',()=>{
  const rules=Array.from({length:13},(_,i)=>({...initialCatalog[0],route:`Bank ${i}`,countries:i===12?['KE']:[]}));
  const matrix=rules.flatMap(({route},i)=>['a','b'].map(concept_id=>({concept_id,route,complete_terms:true,exclusion:i===0?{reason:'Restricted'}:null})));
  const funding={checked_at:'2026-12-11',matrix,criteria:rules.map(({route})=>({route})),gaps:[]};
  shortlist(funding,portfolio,rules,'KE',{});
  assert.equal(funding.criteria.length,10);
  assert.equal(funding.matrix.length,20);
  assert.equal(funding.matrix.filter(row=>row.route==='Bank 12').length,2);
  assert.ok(!funding.matrix.some(row=>row.route==='Bank 0'));
});
test('a late-listed instrument can outrank generic matches but never override geography',()=>{
  const rules=[...Array.from({length:10},(_,i)=>({...initialCatalog[0],route:`Bank ${i}`})),
    ...initialCatalog.filter(r=>r.route.includes('(EAAIF)') || r.route==='IDB Invest')];
  const funding={checked_at:'2026-12-11',matrix:rules.map(({route})=>({route,concept_id:'c',complete_terms:true})),criteria:[],gaps:[]};
  shortlist(funding,{concepts:[{id:'c',finance_hypotheses:[{instrument:'Senior loan'}]}]},rules,'KE',{});
  assert.ok(funding.matrix.some(r=>r.route.includes('(EAAIF)')));
  assert.ok(!funding.matrix.some(r=>r.route==='IDB Invest'));
});
test('only dated curated terms with a matching mandate enter the evidence shortlist',()=>{
  const rule = {...initialCatalog[0],route:'Curated programme',source:'https://example.invalid/terms',countries:['KE'],quote:'Pilot criterion',question:'Verify?',validUntil:'2026-12-31'};
  const funding = {checked_at:'2026-12-11',criteria:[],matrix:[]};
  shortlist(funding,portfolio,[rule,{...rule,route:'Expired',validUntil:'2026-01-01'},{...rule,route:'Wrong market',countries:['VN']}],'KE',{});
  assert.deepEqual(funding.matrix.map(r=>r.route),[rule.route]);
  assert.equal(funding.criteria[0].quote,rule.quote);
});
test('conflicting source withheld and confidence responds to provenance independently of score coverage',()=>{
  const result = assessPriorities({policies:[policy,{...policy,id:'p2',status:'disputed'}],gaps:[]});
  assert.equal(result.priorities.length,0);
  assert.match(result.gaps[0],/Conflicting/);
  const output = {portfolio,market:{policies:[policy]},generated_at:'2026-12-11',findings:[{...cap,origin:'organisation_document'}]};
  const original = confidence(output,'c',0);
  assert.ok(confidence(output,'c',4).percent<original.percent);
  output.findings[0].origin='user_input';
  assert.ok(confidence(output,'c',0).percent<original.percent);
  assert.equal(confidence(output,'unknown',0),null);
});

test('only linked, literal evidence supports deeper route assessment',async t=>{
  const row = {route:'Adaptation Fund',concept_id:'c',complete_terms:true};
  const funding = {criteria:[{route:row.route,id:'af-access'}],matrix:[row],gaps:[]};
  const card = {concept_id:'c',criterion_id:'af-access',capability_id:'cap',excerpt:cap.excerpt,
    rationale:'Potential operational alignment',change:'Identify implementing partner',owner:'client',next:'Verify partner mandate'};
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify({assessments:[card]})}}]}));
  await assessFunding('test',funding,portfolio,{},{});
  assert.equal(row.fit,'potential_fit_with_conditions');
  assert.equal(row.detail.excerpt,cap.excerpt);
  card.excerpt='A fabricated source passage';
  const invalid = {...funding,matrix:[{...row,detail:undefined}]};
  await assessFunding('test',invalid,portfolio,{},{});
  assert.equal(invalid.matrix[0].fit,'insufficient_evidence');
  assert.equal(invalid.matrix[0].detail,undefined);
  assert.match(invalid.gaps[0],/unsupported/);
});

test('rejected capability prevents a positive disposition even with a complete score',()=>{
  const details = {claims:[{action:'Reject',note:'Different organisation'}],routes:[],concepts:[
    {id:'c',rank:1,status:'recommended',readiness:'structured_concept',reason:'Review',gates:{
      legal:'pass',mandate:'pass',counterparty:'pass',country_ownership:'confirmed',integrity:'pass',
      safeguards:'pass',additionality:'pass',consent:'pass'}}]};
  assert.throws(()=>validateDetails({portfolio,findings:[cap]},details,{concepts:[{id:'c',score:{final_score:95}}]},'advance','Review'),/capability/);
});

test('PDF export identifies the edition, limitations, roadmap and evidence register',()=>{
  const bytes = opportunityPdf({findings:[],intelligence:{versions:{methodology:'2.0',taxonomy:4,prompt:'fixture'},
    landscape:[],strategy:'No route supported',gaps:[],roadmap:[],flags:[]}},7);
  const text = new TextDecoder().decode(bytes);
  for (const label of ['Research r7','Evidence gap register','90-day preparation roadmap','15   Limitations']) assert.ok(text.includes(label),label);
});

function narrativeFixture() {
  const priority = {...policy,title:'Water plan',excerpt:'Improve flood management in exposed settlements.'};
  const output = {
    findings:[{...cap,category:'stated_capability',origin:'organisation_document'}],questions:[],
    market:{country:'KE',policies:[priority],priorities:[priority],projects:[],gaps:[]},
    portfolio:{...portfolio,gaps:[],exclusions:[],
      statements:[{...portfolio.statements[0],problem:'Flood exposure',affected_group:'Residents',
        barrier:'Limited credit',validation_questions:['What prevents local investment?']}],
      concepts:[{...concept,decision:'hold',readiness:'early_concept',role:'Financial intermediary',
        missing_evidence:['Dated lending policy'],score:{dimensions:[],coverage:60,final_score:null,lower_bound:40,upper_bound:80}}]},
    funding:{criteria:[{id:'term',route:'Adaptation Fund',question:'Which access conditions apply?',quote:'Access conditions'}],
      matrix:[{title:concept.title,concept_id:'c',route:'Adaptation Fund',questions:['Which access conditions apply?'],
        complete_terms:true,detail:{criterion:'term',capability:'cap',excerpt:cap.excerpt,change:'Define a delivery structure',
          owner:'client',next:'Verify the mandate'}}],gaps:[]},
  };
  output.intelligence=assemble(output,{},initialCatalog,{report:3,taxonomy:2,prompt:'fixture',model:'test'},null);
  return output;
}

test('seven cited sections, concept-specific strategy and roadmap survive PDF export without inventing a final score',async t=>{
  const output=narrativeFixture();
  const providers={};
  t.mock.method(globalThis,'fetch',async (_url,init)=>{
    const request=JSON.parse(init.body);
    const options=JSON.parse(request.messages[1].content);
    const selection=Object.fromEntries(Object.entries(options).map(([k,rows])=>[k,rows.length?[0]:[]]));
    return Response.json({choices:[{message:{content:JSON.stringify(selection)}}],usage:{total_tokens:67}});
  });
  await assembleNarrative('test',output,providers);
  const {narrative,narrative_mode,roadmap,gaps,concept_strategies}=output.intelligence;
  assert.equal(providers.spent,67);
  assert.equal(narrative_mode,'model_assisted');
  assert.equal(Object.keys(narrative).length,7);
  assert.ok(Object.values(narrative).every(text=>text.split(/\s+/).length<=250));
  assert.match(narrative.executive_decision,/coverage 60%, range 40–80.*\[p, document\]/);
  assert.match(narrative.financing_strategy,/\[term, document\]/);
  assert.match(narrative.limitations,/AI-generated.*not been validated/);
  assert.equal(concept_strategies.c.recommended_primary,null);
  assert.deepEqual(concept_strategies.c.checks[0].evidence_ids,['term','cap']);
  assert.deepEqual(roadmap.flatMap(r=>r.gap_ids).sort(),gaps.map(g=>g.id).sort());
  assert.match(roadmap[0].action,/Dated lending policy/);
  const pdf=new TextDecoder().decode(opportunityPdf(output,3));
  assert.match(pdf,/Limited credit/);
  assert.match(pdf,/Dated lending policy/);
  assert.match(pdf,/Investment committee brief/);
  assert.match(pdf,/Recommended Funding Institutions/);
  assert.match(pdf,/Concept \/ critical gaps/);
  assert.doesNotMatch(pdf,/undefined%|NaN%/);
});

test('editor cannot inject invented text or citations; invalid responses use a flagged evidence-only summary',async t=>{
  const output=narrativeFixture();
  output.findings.push({origin:'user_input',category:'stated_capability',source_id:'role',excerpt:'Funding guaranteed by a third party.'});
  const request=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{
    content:JSON.stringify({executive_decision:'Invented 999 million [foreign]'})}}]}));
  await assembleNarrative('test',output,{});
  assert.equal(request.mock.callCount(),2);
  assert.equal(output.intelligence.narrative_mode,'evidence_only');
  assert.doesNotMatch(JSON.stringify(output.intelligence.narrative),/999|foreign|Funding guaranteed/);
  assert.match(output.intelligence.flags.join(' '),/withheld.*role.*editing unavailable/);
});

test('route maturity applies per concept, even when another concept meets the mandate',()=>{
  const route={...initialCatalog[0],route:'Curated programme',maturity:['structured_concept'],source:'https://example.invalid/terms',
    quote:'Terms',question:'Evidence?',validUntil:'2028-01-01'};
  const funding={checked_at:'2026-12-11',criteria:[],matrix:[]};
  shortlist(funding,{concepts:[{id:'a',readiness:'early_concept'},{id:'b',readiness:'structured_concept'}]},[route],'KE',{});
  assert.equal(funding.matrix[0].fit,'not_applicable');
  assert.equal(funding.matrix[1].fit,'insufficient_evidence');
});

function pairedFixture() {
  const output=narrativeFixture();
  output.generated_at='2026-12-11T00:00:00Z';
  const excerpt='The institution manages commercial debt and concessional finance for resilient water projects.';
  output.findings[0].excerpt=excerpt;
  output.portfolio.capabilities=[{...cap,excerpt}];
  output.portfolio.concepts[0].finance_hypotheses=[{instrument:'Commercial debt'},{instrument:'Concessional finance'}];
  const terms=[
    ['IFC',['ifc-private','ifc-instrument']],
    ['Blended finance',['blend-rationale','blend-minimum','blend-viability','blend-distortion']],
    ['Project Preparation Facility',['ppf-access']],
    ['Simplified Approval Process',['sap-risk','sap-contribution']],
  ];
  output.funding.criteria=terms.flatMap(([route,ids])=>ids.map(id=>({route,id,source:'https://example.invalid/terms',quote:'Published term',question:'Verify?'})));
  output.funding.matrix=terms.map(([route,[criterion]])=>({route,title:'Water project',concept_id:'c',complete_terms:true,
    fit:'potential_fit_with_conditions',questions:['Verify?'],detail:{criterion,capability:'cap',excerpt,rationale:'Review this activity',
      change:'Document counterparties',owner:'client',next:'Check the records'}}));
  return output;
}

test('the project brief selects a relevant critical action and limits phases to project and shared gaps',()=>{
  const output=narrativeFixture();
  const info=output.intelligence;
  info.gaps=[{id:'G1',concept:'other',criticality:'critical'},{id:'G2',concept:'All',criticality:'high'},
    {id:'G3',concept:'c',criticality:'critical'},{id:'G4',concept:'c',criticality:'critical'}];
  info.roadmap=[{days:'1–15',gap_ids:['G1']},{days:'15–30',gap_ids:['G4','G1']},{days:'30–60',gap_ids:['G2','G3']}];
  const [row]=committeeBrief(output);
  assert.equal(row.next.id,'G4');
  assert.equal(row.days,'15–30');
  assert.deepEqual(row.timeline.map(step=>step.related.map(g=>g.id)),[['G4'],['G3','G2']]);
  assert.deepEqual(info.gaps.map(g=>g.id),['G1','G2','G3','G4']);
});

test('funding cards isolate concepts, rank investigation by matching filters and protect complementary roles',()=>{
  const output=pairedFixture();
  const rows=output.funding.matrix;
  const cap=output.funding.criteria.find(t=>t.id==='sap-contribution');
  cap.quote='requires a GCF contribution of up to USD 25 million';
  output.intelligence.landscape=[{route:'IFC',filters:{geography:'Matched'}}];
  output.evidence_checks=rows.map(r=>({kind:'pathway',subject:r.route,concept_id:'c',outcome:'supported',evidence_ids:[r.detail.criterion]}));
  rows.push({...rows[0],concept_id:'other',route:'Other institution'});
  const grouped=()=>fundingOptions(output,'c').groups.map(g=>[g.key,g.cards.map(c=>c.route)]);
  assert.deepEqual(grouped(),[['primary',['IFC']],['alternative',['Simplified Approval Process']],
    ['partner',['Blended finance','Project Preparation Facility']]]);
  assert.deepEqual(fundingOptions(output,'c').groups[1].cards[0].limits,[cap.quote]);
  output.intelligence.landscape=[];
  assert.deepEqual(grouped()[0],['primary',['IFC','Simplified Approval Process']]);
  output.evidence_checks[0].outcome='insufficient';
  assert.equal(fundingOptions(output,'c').pending[0][0],'IFC');
  rows[3].exclusion={reason:'Outside scope'};
  assert.equal(fundingOptions(output,'c').hasCapital,false);
  assert.deepEqual(fundingOptions(output,'c').rejected,[[rows[3].route,'Outside scope']]);
});

test('expert cards use the published designation and preserve reviewed exclusions instead of inheriting AI priorities',()=>{
  const output=pairedFixture();
  const review={version:2,scoring:{details:{concepts:[{id:'c',status:'recommended'}],next:'Check full terms',
    routes:[{concept_id:'c',route:'IFC',designation:'Excluded',conditions:'No sponsor'},
      {concept_id:'c',route:'Simplified Approval Process',designation:'Alternative',conditions:'Check scope'}]},
    funding:{matrix:[{concept_id:'c',route:'Simplified Approval Process',fit:'Screened criteria met',findings:[],pending:[]}]}}};
  const options=fundingOptions(output,'c',review);
  assert.deepEqual(options.groups.map(g=>g.key),['alternative']);
  assert.deepEqual(options.rejected,[['IFC','No sponsor']]);
  assert.equal(options.groups[0].cards[0].next,'Check full terms');
  assert.equal(fundingOptions(output,'c').hasCapital,false);
});

test('two complementary routes are linked only within one concept and preparation is not project capital',()=>{
  const output=pairedFixture();
  const analyse=excluded=>assemble(output,{excluded},initialCatalog,{report:3,taxonomy:2,prompt:'fixture',model:'test'},null);
  output.intelligence=analyse([]);
  const strategy=output.intelligence.concept_strategies.c;
  assert.equal(strategy.recommended_primary,null);
  assert.deepEqual(strategy.structures.map(s=>s.kind),['blended','preparation']);
  assert.deepEqual(strategy.structures[0].components.map(c=>c.instrument),['Commercial debt','Concessional finance']);
  assert.ok(strategy.structures[0].components[1].evidence_ids.includes('blend-minimum'));
  const pdf=new TextDecoder().decode(opportunityPdf(output,3));
  assert.match(pdf,/Private capital with a concessional component/);
  assert.match(pdf,/Preparation support is not implementation capital/);
  assert.deepEqual(analyse(['Commercial debt','Grant-dependent structures']).concept_strategies.c.structures,[]);
  output.funding.matrix[1].concept_id='another';
  output.funding.matrix[3].complete_terms=false;
  assert.deepEqual(analyse([]).concept_strategies.c.structures,[]);
});

test('debt and equity alternatives never stack lenders or use a balance-sheet heading as investment experience',()=>{
  const output=pairedFixture();
  const c=output.portfolio.concepts[0];
  c.finance_hypotheses=[{instrument:'Commercial debt'},{instrument:'Equity'}];
  const base=output.funding.matrix[0];
  output.funding.matrix=[base];
  for (const [route,ids] of [['EIB',['eib-0-access','eib-0-cost']],['EBRD',['ebrd-country','ebrd-size','ebrd-pricing','ebrd-security']]]) {
    output.funding.matrix.push({...base,route,detail:{...base.detail,criterion:ids[1]}});
    for (const id of ids) output.funding.criteria.push({route,id,source:'https://example.invalid/terms',quote:'Loan term',question:'Verify?'});
  }
  function structures(excerpt,excluded=[]) {
    output.findings[0].excerpt=output.portfolio.capabilities[0].excerpt=excerpt;
    for(const row of output.funding.matrix) row.detail.excerpt=excerpt;
    return assemble(output,{excluded},initialCatalog,{report:3},null).concept_strategies.c.structures;
  }
  const activity='The institution manages commercial loans and private equity investments.';
  assert.deepEqual(structures(activity).map(s=>s.components.map(p=>p.pathway_id)),[['IFC','EBRD'],['IFC','EIB']]);
  for (const exclusion of ['Commercial debt','Equity']) assert.deepEqual(structures(activity,[exclusion]),[]);
  assert.deepEqual(structures('The institution reports commercial debt and total equity.'),[]);
  output.funding.criteria=output.funding.criteria.filter(t=>t.id!=='ebrd-country');
  assert.deepEqual(structures(activity).map(s=>s.components[1].pathway_id),['EIB']);
});

test('political risk cover requires a matching documented exposure and independent investment and insurance terms',()=>{
  const output=pairedFixture();
  const c=output.portfolio.concepts[0];
  const excerpt='The institution manages cross-border commercial loans with political risk insurance against expropriation.';
  output.findings[0].excerpt=output.portfolio.capabilities[0].excerpt=excerpt;
  c.finance_hypotheses=[{instrument:'Commercial debt'},{instrument:'Political risk insurance'}];
  c.risks=['Expropriation'];
  const base=output.funding.matrix[0];
  base.detail.excerpt=excerpt;
  output.funding.matrix=[base,{...base,route:'MIGA',detail:{...base.detail,criterion:'miga-risk'}}];
  for(const id of ['miga-origin','miga-form','miga-risk','miga-standards'])
    output.funding.criteria.push({id,route:'MIGA',quote:'Published term',source:'https://example.invalid/insurance',question:'Verify?'});
  const analyse=(excluded=[])=>assemble(output,{excluded},initialCatalog,{report:3},null);
  output.intelligence=analyse();
  const [structure]=output.intelligence.concept_strategies.c.structures;
  assert.equal(structure.kind,'risk_cover');
  assert.ok(structure.components[1].evidence_ids.includes('miga-origin'));
  assert.match(new TextDecoder().decode(opportunityPdf(output,3)),/Insurance does not add project capital/);
  assert.deepEqual(analyse(['Commercial debt']).concept_strategies.c.structures,[]);
  for(const risk of ['Credit losses','No expropriation','Currency inconvertibility']) {
    c.risks=[risk];
    assert.deepEqual(analyse().concept_strategies.c.structures,[]);
  }
  c.risks=['Expropriation'];
  output.funding.criteria.pop();
  assert.deepEqual(analyse().concept_strategies.c.structures,[]);
});

test('missing, excluded or assertion-only evidence cannot support a combination',()=>{
  for(const change of [
    o=>o.findings[0].origin='user_input',
    o=>o.market.priorities=[],
    o=>o.generated_at='2091-02-01T00:00:00Z',
    o=>o.funding.criteria=o.funding.criteria.filter(t=>!['blend-minimum','sap-risk'].includes(t.id)),
    o=>o.funding.matrix.forEach(r=>r.exclusion={reason:'Outside mandate'}),
    o=>o.funding.matrix.forEach(r=>r.detail.excerpt='Unsupported claim'),
  ]) {
    const output=pairedFixture();
    change(output);
    const info=assemble(output,{},initialCatalog,{},null);
    assert.deepEqual(info.concept_strategies.c.structures,[]);
  }
});

test('a curated excerpt cannot replace missing official IFC terms or bypass an excluded loan',()=>{
  const rule={...initialCatalog.find(r=>r.route==='IFC'),source:'https://example.invalid/terms',quote:'Draft',question:'Verify?',validUntil:'2029-01-01'};
  const funding={checked_at:'2026-12-11',criteria:[],matrix:[]};
  shortlist(funding,portfolio,[rule],'KE',{});
  assert.equal(funding.matrix.length,0);
  const landscape=screenLandscape(initialCatalog,'KE',{excluded:['Commercial debt']});
  assert.equal(landscape.find(r=>r.route==='EBRD').fit,'excluded_by_user');
  assert.notEqual(landscape.find(r=>r.route==='EBRD / sovereign').fit,'excluded_by_user');
});

test('a cropped citation cannot turn an intention or negated activity into a documented capability',async t=>{
  const sources=['We do not manage farm loans.','We plan to manage farm loans.','We manage farm loans. We do not build roads.']
    .map((text,i)=>({text,id:`doc-${i}`,origin:'organisation_document'}));
  const findings=sources.map(s=>({source_id:s.id,category:'stated_capability',excerpt:'manage farm loans.'}));
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify({findings,questions:[]})}}]}));
  const result=await researchInstitution('test',sources);
  assert.deepEqual(result.findings.map(f=>f.category),['unverified_capability','unverified_capability','stated_capability']);
  assert.equal(result.findings[0].excerpt,'We do not manage farm loans.');
  assert.equal(result.findings[2].excerpt,'We manage farm loans.');
});

function verificationFixture() {
  const output=pairedFixture();
  output.portfolio.statements[0].climate_rationale='Reduce flood exposure';
  output.portfolio.concepts[0].score.dimensions=[
    {dimension:'institutional_fit',score:75,rationale:'Documented lending activity',evidence_ids:['cap']},
    {dimension:'national_market_alignment',score:50,rationale:'Flood management is a policy priority',evidence_ids:['p']},
    {dimension:'financial_feasibility',score:100,rationale:'The policy proves debt service capacity',evidence_ids:['p']},
  ];
  return output;
}
test('a positive model verdict cannot introduce a monetary value or prove solvency from a policy',async t=>{
  const output=verificationFixture();
  output.portfolio.concepts[0].role='Manager of USD 500 million';
  reviewer(t,()=>({}));
  await checkEvidence('test',output,{});
  assert.equal(output.evidence_checks.find(c=>c.kind==='role').outcome,'insufficient');
  assert.equal(output.evidence_checks.find(c=>c.subject==='financial_feasibility').outcome,'insufficient');
  assert.equal(output.portfolio.concepts[0].decision,'hold');
  assert.ok(output.funding.matrix.every(row=>!row.detail));
});

test('evidence cannot change the currency, multiplier or sign, or drop conditions on a funding term',async t=>{
  reviewer(t,c=>c.subject==='IFC'?{criterion:'Published term'}:{});
  for(const [amount,expected] of [['USD 5 million','supported'],['EUR 5 million','insufficient'],['USD 5 billion','insufficient'],['USD -5 million','insufficient']]) {
    const output=verificationFixture();
    const excerpt='The institution manages commercial debt of USD 5 million.';
    output.findings[0].excerpt=output.portfolio.capabilities[0].excerpt=excerpt;
    output.portfolio.concepts[0].role=`Manager of ${amount}`;
    output.funding.matrix[0].detail.excerpt=excerpt;
    output.funding.criteria[0].quote='Published term subject to approval by the board.';
    await checkEvidence('test',output,{});
    assert.equal(output.evidence_checks.find(c=>c.kind==='role').outcome,expected);
    assert.equal(output.evidence_checks.find(c=>c.subject==='IFC').outcome,'insufficient');
    assert.equal(output.funding.matrix[0].detail,undefined);
  }
});

test('activity delivered by a partner is not an applicant capability',async t=>{
  const source={id:'doc',origin:'organisation_document',text:'Our partner managed the solar credit facility.'};
  const findings=[{source_id:'doc',category:'stated_capability',excerpt:'managed the solar credit facility.'}];
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify({findings,questions:[]})}}]}));
  assert.equal((await researchInstitution('test',[source])).findings[0].category,'unverified_capability');
});

function reviewer(t,override) {
  return t.mock.method(globalThis,'fetch',async (_url,init)=>{
    const request=JSON.parse(init.body);
    const {claims,passages}=JSON.parse(request.messages[1].content);
    const checks=claims.map(claim=>({id:claim.id,verdict:'direct',passage:passages[claim.refs[0]],
      criterion:passages[claim.refs[1]] ?? '',...override(claim)})).reverse();
    return Response.json({choices:[{message:{content:JSON.stringify({checks})}}],usage:{total_tokens:81}});
  });
}

test('semantic review withholds overreach and contradicted fit, recomputes coverage and blocks only the affected pairing',async t=>{
  const output=verificationFixture();
  const providers={};
  reviewer(t,c=>c.subject==='financial_feasibility'?{verdict:'overstatement',passage:''}:
    c.subject==='IFC'?{verdict:'contradiction',criterion:''}:{});
  await checkEvidence('test',output,providers);
  const score=output.portfolio.concepts[0].score;
  assert.equal(providers.spent,81);
  assert.equal(score.coverage,40);
  assert.equal(score.lower_bound,25);
  assert.equal(score.upper_bound,85);
  assert.equal(score.final_score,null);
  assert.equal(score.dimensions.find(d=>d.dimension==='financial_feasibility').score,null);
  assert.equal(output.funding.matrix[0].fit,'insufficient_evidence');
  assert.equal(output.funding.matrix[0].detail,undefined);
  output.intelligence=assemble(output,{},initialCatalog,{report:1},null);
  assert.deepEqual(output.intelligence.concept_strategies.c.structures.map(s=>s.kind),['preparation']);
  assert.ok(output.intelligence.flags.some(f=>f.includes('contradicted')));
  const pdf=new TextDecoder().decode(opportunityPdf(output,1));
  assert.match(pdf,/interpretation exceeds/);
  assert.match(pdf,/Published condition/);
});

test('role mismatch holds the concept, reduces confidence and removes related pathway details from narrative',async t=>{
  const output=verificationFixture();
  reviewer(t,c=>c.kind==='role'?{verdict:'different_scope',passage:''}:{});
  await checkEvidence('test',output,{});
  assert.equal(output.portfolio.concepts[0].decision,'hold');
  assert.equal(output.portfolio.concepts[0].score.dimensions.find(d=>d.dimension==='institutional_fit').score,null);
  assert.ok(output.funding.matrix.every(r=>!r.detail));
  const confidenceWithIssue=confidence(output,'c',1);
  assert.ok(confidenceWithIssue.percent<confidence({...output,evidence_checks:undefined},'c',1).percent);
  output.intelligence=assemble(output,{},initialCatalog,{report:1},null);
  await assembleNarrative('test',output,{stageLimit:1});
  assert.match(output.intelligence.narrative.executive_decision,/Hold c/);
  assert.doesNotMatch(output.intelligence.narrative.executive_decision,/Financial intermediary/);
});

test('a mismatched second source fails verification even if the institutional passage is real',async t=>{
  const output=verificationFixture();
  const calls=reviewer(t,c=>c.kind==='pathway'?{criterion:'Invented funding condition'}:{});
  await checkEvidence('test',output,{});
  assert.equal(calls.mock.callCount(),2);
  assert.ok(output.evidence_checks.every(v=>v.outcome==='unchecked'));
  assert.equal(output.portfolio.concepts[0].score.coverage,0);
  assert.equal(output.portfolio.concepts[0].score.upper_bound,100);
  assert.ok(output.funding.matrix.every(r=>r.fit==='insufficient_evidence'));
  assert.doesNotMatch(JSON.stringify(output),/Invented funding condition/);
});

function measuredReport(records,excerpt='Improve water access.') {
  const output=narrativeFixture();
  output.generated_at='2026-12-11T00:00:00Z';
  output.market.policies[0].excerpt=excerpt;
  output.findings.push(...records.map((text,i)=>({category:'financial_fact',origin:'organisation_document',source_id:`d${i}`,excerpt:text})));
  output.intelligence=assemble(output,{},initialCatalog,{report:3},null);
  return output;
}

test('financial figures preserve exact units, periods, zero and source IDs without combining currencies',()=>{
  const output=measuredReport(['Total assets in 2024 were USD 12.35 million.','2024: Total assets USD 12,350,000.',
    'FY2024 Revenue: EUR 0.','Net income was KES -0.75 million in 2024.','Total assets 2024: KES 9007199254740993.25.']);
  assert.deepEqual(output.intelligence.financial_facts.map(f=>[f.metric,f.period,f.currency,f.value,f.evidence_ids]),[
    ['total assets','2024','USD','12350000',['d0','d1']],['revenue','FY2024','EUR','0',['d2']],
    ['net income','2024','KES','-750000',['d3']],['total assets','2024','KES','9007199254740993.25',['d4']]]);
  assert.match(new TextDecoder().decode(opportunityPdf(output,3)),/USD 12350000 \[d0, d1\]/);
});

test('conflicting, projected, ambiguous and applicant-only figures are withheld',()=>{
  const output=measuredReport(['Revenue 2024: USD 25 million.','Revenue 2024: USD 30 million.',
    'Revenue 2025: USD 3,5 million.','Revenue 2029: EUR 1 million.','Budget 2025: ABC 20.',
    'Revenue 2024: KES 5 or USD 2.','Projected revenue 2026: USD 7 million.']);
  output.findings.push({category:'financial_fact',origin:'user_input',source_id:'self',excerpt:'Net assets 2024: USD 50.'});
  const info=assemble(output,{},initialCatalog,{report:3},null);
  assert.deepEqual(info.financial_facts,[]);
  assert.equal(info.gaps.filter(g=>g.description.includes('financial figures')).length,7);
});

test('policy changes and target levels retain their own baseline, source and deadline without affecting scores',()=>{
  const output=measuredReport([],'Reduce greenhouse gas emissions by 32% by 2030 compared with 2010 levels. Increase forest cover from 12% in 2020 to 20% by 2035.');
  const targets=output.intelligence.policy_targets;
  assert.deepEqual(targets.map(t=>[t.basis,t.value,t.unit,t.baseline,t.year,t.evidence_ids]),[
    ['relative_change','32','%','2010 levels','2030',['p']],['absolute_level','20','%','12 % in 2020','2035',['p']]]);
  assert.equal(output.portfolio.concepts[0].score.final_score,null);
  assert.match(new TextDecoder().decode(opportunityPdf(output,3)),/Baseline: 2010 levels/);
});

test('incomplete or inconsistent policy numbers are not promoted to targets or narrative',async()=>{
  const output=measuredReport([],'Reduce emissions by 30% by 2030. Increase capacity from 10 MW in 2020 to 25 GW by 2030. Reduce emissions by 10% relative to 2040 by 2030.');
  assert.deepEqual(output.intelligence.policy_targets,[]);
  assert.ok(output.intelligence.gaps.some(g=>g.description.includes('target withheld')));
  await assembleNarrative('test',output,{stageLimit:1});
  assert.doesNotMatch(output.intelligence.narrative.country_opportunity_landscape,/30%/);
  const valid=measuredReport([],'Reduce emissions by 30% relative to 2010 by 2030.');
  assert.equal(valid.intelligence.policy_targets.length,1);
  valid.market.priorities=[];
  assert.deepEqual(assemble(valid,{},initialCatalog,{report:3},null).policy_targets,[]);
});

test('CSV rows must carry their own metric, period, currency and unambiguous amount',async t=>{
  const text='Metric,Year,Currency,Amount\nRevenue,2024,USD,4500.50\nNet income,2024,USD,2,500';
  const findings=text.split('\n').slice(1).map(excerpt=>({category:'financial_fact',source_id:'csv',excerpt}));
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify({findings,questions:[]})}}]}));
  const result=await researchInstitution('test',[{id:'csv',origin:'organisation_document',text}]);
  const info=assemble({...result,generated_at:'2026-12-11T00:00:00Z'},{},initialCatalog,{report:3},null);
  assert.deepEqual(info.financial_facts,[{metric:'revenue',period:'2024',currency:'USD',value:'4500.5',evidence_ids:['csv']}]);
  assert.ok(info.flags.some(f=>f.includes('csv')));
});

test('incompatible targets and cropped live passages require review',()=>{
  const output=measuredReport([],'Reduce emissions by 30% by 2030 against 2010 levels.');
  const p={...output.market.policies[0],id:'p2',excerpt:'Reduce emissions by 40% by 2030 against 2010 levels.'};
  output.market.policies.push(p);
  output.market.priorities.push(p);
  const info=assemble(output,{},initialCatalog,{report:3},null);
  assert.deepEqual(info.policy_targets,[]);
  assert.deepEqual(info.withheld_target_sources,['p','p2']);
  output.market.priorities=[p];
  p.origin='live_research';
  p.complete_sentences=false;
  assert.deepEqual(assemble(output,{},initialCatalog,{report:3},null).policy_targets,[]);
});

async function tableReport(text,format='csv') {
  const result=await researchInstitution('test',[{id:'doc',format,origin:'organisation_document',text}]);
  const output={...result,generated_at:'2026-12-11T00:00:00Z'};
  output.intelligence=assemble(output,{},initialCatalog,{report:3},null);
  return output;
}

test('multi-year CSV statements preserve accounting negatives, years, scales and exact references',async()=>{
  const output=await tableReport('Concepto (EUR miles);2024;2025\r\nActivos totales;1.234,50;2 100,25\r\nBeneficio neto;(2,50);0');
  assert.deepEqual(output.intelligence.financial_facts.map(f=>[f.metric,f.value,f.period]),[
    ['total assets','1234500','2024'],['total assets','2100250','2025'],['net profit','-2500','2024'],['net profit','0','2025']]);
  assert.match(new TextDecoder().decode(opportunityPdf(output,3)),/row 3, column 2/);
  assert.equal(output.tokens,0);
});

test('compound headers preserve row positions and never move a value across a missing period',async()=>{
  const csv=await tableReport('EUR miles\nAño;2024;2025\nPasivos corrientes;(4,25);8\nEfectivo y equivalentes de efectivo;2;3');
  assert.deepEqual(csv.intelligence.financial_facts.map(f=>f.value),['-4250','8000','2000','3000']);
  assert.deepEqual(csv.intelligence.financial_facts[0].locations,['doc · row 3, column 2']);
  const excel=await tableReport('A1: USD million\nB2: 2024 | C2: 2025\nA3: Net interest income | C3: 0.25','xlsx');
  assert.deepEqual(excel.intelligence.financial_facts.map(f=>[f.period,f.value,f.locations]),[['2025','250000',['doc · C3']]]);
  const invalid=await tableReport('A1: USD million\nB2: 2024 | D2: 2025\nA3: Revenue | C3: 12','xlsx');
  assert.deepEqual(invalid.intelligence.financial_facts,[]);
});

test('notes are never amounts and reversed unit captions retain original column references',async()=>{
  const csv=await tableReport('millones de EUR;Nota;2025;2024\nIngresos;12(a);4,25;(3)\nActivo total;forecast;12;13');
  assert.deepEqual(csv.intelligence.financial_facts.map(f=>[f.currency,f.value,f.locations]),[
    ['EUR','4250000',['doc · row 2, column 3']],['EUR','-3000000',['doc · row 2, column 4']]]);
  const sheet=await tableReport('A1: Thousands of USD\nB2: Notes | C2: FY 2025 | D2: FY 2024\nA3: Revenue | B3: 16 | D3: 0.25','xlsx');
  assert.deepEqual(sheet.intelligence.financial_facts.map(f=>[f.period,f.value,f.locations]),[['FY2024','250',['doc · D3']]]);
  const ambiguous=await tableReport('USD;Note;2025;2024\nRevenue;9;123');
  assert.deepEqual(ambiguous.intelligence.financial_facts,[]);
});

test('seven languages share equivalent accounting labels without translation of source excerpts',async()=>{
  for (const [label,value] of [['Revenue','12.5'],['Ingresos','12,5'],["Chiffre d’affaires",'12,5'],['Выручка','12,5'],
    ['营业收入','12.5'],['الإيرادات','١٢٫٥'],['Doanh thu','12,5']]) {
    const text=`USD;2025\n${label};${value}`;
    const output=await tableReport(text);
    assert.equal(output.findings[0].excerpt,text);
    assert.equal(output.intelligence.financial_facts[0].metric,'revenue');
    assert.equal(output.intelligence.financial_facts[0].value,'12.5');
  }
});

test('XLSX real column addresses prevent skipped formulas and hidden rows shifting reported periods',async()=>{
  const file=zipSync({
    'xl/workbook.xml':strToU8('<sheets><sheet name="Accounts" r:id="r1"/></sheets>'),
    'xl/_rels/workbook.xml.rels':strToU8('<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml" Type="a/worksheet"/></Relationships>'),
    'xl/worksheets/sheet1.xml':strToU8(`<rows>
      <row><c r="A1" t="inlineStr"><is><t>USD million</t></is></c><c r="B1"><v>2023</v></c><c r="C1"><v>2024</v></c></row>
      <row hidden="1"><c r="A2"><v>Revenue</v></c><c r="B2"><v>55</v></c></row>
      <row><c r="A3" t="inlineStr"><is><t>Revenue</t></is></c><c r="B3"><f>SUM()</f><v>999</v></c><c r="C3"><v>7.5</v></c></row>
    </rows>`),
  });
  const [section]=officeSections(file,'selected.xlsx');
  const output=await tableReport(section.text,'xlsx');
  assert.deepEqual(output.intelligence.financial_facts,[{metric:'revenue',period:'2024',currency:'USD',value:'7500000',evidence_ids:['doc'],locations:['doc · C3']}]);
  assert.ok(output.intelligence.flags.some(f=>f.includes('financial figures')));
});

test('ambiguous precision, duplicate headers, projections and unrelated trailing text are not financial facts',async()=>{
  for (const text of ['USD;2024;2024\nRevenue;1;2','USD;2024;2025 forecast\nRevenue;1;2','USD;2024\nRevenue;1,234',
    'USD;2024\nRevenue;=A1','USD;2024\nRevenue;10;20','USD millions;2024\nRevenue;-']) {
    const report=await tableReport(text);
    assert.deepEqual(report.intelligence.financial_facts,[]);
    assert.ok(report.intelligence.flags.some(f=>f.includes('financial figures')));
  }
  const report=await tableReport('USD,2024\nRevenue,"1,234.50"\nOther unrelated text');
  assert.equal(report.intelligence.financial_facts[0].value,'1234.5');
  assert.doesNotMatch(JSON.stringify(report),/unrelated text/);
});
