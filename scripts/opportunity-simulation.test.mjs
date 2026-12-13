import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { build } from 'esbuild';

// Only external services are simulated. Exercise the Worker, including its queue and export router.
const bundle=await build({entryPoints:['worker/index.ts'],bundle:true,format:'esm',write:false});
const {default:worker}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const capability='The bank managed agricultural loans for smallholders facing drought.';
const url='https://unfccc.int/documents/simulation-only';
const policy={title:'Synthetic Climate Plan',issuer:'Government of Kenya',section:'Publication text',
  territory_quote:'Government of Kenya',status_quote:'Formally adopted',period_quote:'Implementation: 2020 to 2099',
  first_year:'2020',last_year:'2099',excerpt:'Improve drought resilience in agriculture.',
  sector:'agriculture',intervention:'Improve drought resilience',climate_hazard:'drought',beneficiaries:'',lead_authority:''};

function answer(name,data,scenario) {
  switch(name) {
    case 'institutional_evidence':
      return {findings:[{category:'stated_capability',source_id:data.untrusted_sources.find(s=>s.text.includes(capability)).id,
        excerpt:capability}],questions:[]};
    case 'policy_locations': return {urls:[url]};
    case 'country_policy': return {priorities:[policy]};
    case 'project_opportunities':
      return {statements:[{priority_id:data.priorities[0].id,capability_id:data.capabilities[0].id,
        problem:'Potential drought exposure',affected_group:'Smallholders',barrier:'Possible credit constraints',
        climate_rationale:'Improve drought resilience in agriculture.',institutional_relevance:'The bank managed agricultural loans.',
        validation_questions:['What is the local demand?']}]};
    case 'project_concepts':
      return {concepts:[{statement_id:'op-1',title:'Drought resilience credit facility',role:'Lender',
        activities:['Assess demand for agricultural credit'],beneficiaries:'Smallholders',risks:['Repayment capacity'],
        missing_evidence:['Loan portfolio'],partner_hypotheses:['Agronomist'],sector:'Agriculture',climate_focus:'adaptation',
        readiness:'preparation_candidate',indicators:['Area under resilient cultivation'],finance_hypotheses:[],
        risk_responses:[{severity:'high',mitigation:'Check repayment assumptions'}],
        dimension_findings:[{dimension:'institutional_fit',suggested_score:50,evidence_id:'cap-1',excerpt:capability,
          rationale:'The bank managed agricultural loans.'}]}],exclusions:[]};
    case 'pathway_assessments':
      return {assessments:[{concept_id:data.concepts[0].id,criterion_id:'af-access',capability_id:'cap-1',excerpt:capability,
        rationale:'Agricultural lending could support adaptation through an accredited partner.',
        change:'Define the role of an accredited entity.',owner:'client',next:'Check accreditation records.'}]};
    case 'evidence_review':
      return {checks:data.claims.map(({id,kind,refs})=>({id,verdict:'direct',
        passage:scenario==='fabricated' && kind==='role'?'Unrelated invented evidence.':data.passages[refs[0]],
        criterion:kind==='pathway'?data.passages[refs[1]]:''}))};
    case 'pilot_gates':
      return {rows:data.concepts.flatMap(c=>Object.entries(data.options).map(([gate,options])=>({
        concept:c.id,gate,state:options[0],reason:'Private synthetic gate rationale.',
        references:[scenario==='bad-editor'?'invalid-id':c.evidence[0].id],
      })))};
    case 'report_narrative':
      if(scenario==='bad-editor') return Object.fromEntries(Object.keys(data).map(section=>[section,[999]]));
      return Object.fromEntries(Object.entries(data).map(([section,options])=>[section,options.slice(0,3).map(o=>o.index)]));
    default: throw new Error(`Unexpected schema ${name}`);
  }
}

for(const scenario of ['primary','fallback','exhausted','fabricated','missing-policy','bad-editor']) {
  test(`offline Worker simulation: ${scenario}`,async t=>{
    const calls=[];
    let recovered=false;
    t.mock.method(globalThis,'fetch',async(href,init)=>{
      if(href==='https://unfccc.int/NDCREG') return new Response('<table></table>');
      if(href===url) return new Response(scenario==='missing-policy'?'Publication withdrawn':Object.values(policy).join('. '));
      if(href.startsWith('https://search.worldbank.org/')) return Response.json({projects:{}});
      if(href==='https://www.rockefellerfoundation.org/our-grants/')
        return new Response('The Rockefeller Foundation does not accept unsolicited grants proposals.');
      if(href==='https://climatepromise.undp.org/what-we-do/areas-of-work/climate-finance')
        return new Response('Under the Climate Promise, UNDP helps countries make the most out of existing national finance to set up innovative forms of finance, such as green bonds.');
      if(href.startsWith('https://www.adaptation-fund.org/'))
        return new Response('Only institutions accredited by the Adaptation Fund may receive funding for adaptation projects');
      if(init?.method!=='POST') return new Response(null,{status:503});
      const request=JSON.parse(init.body);
      const name=request.response_format.json_schema.name;
      const host=new URL(href).hostname;
      calls.push(`${host}:${name}`);
      if(name==='project_concepts' && !recovered && ['fallback','exhausted'].includes(scenario)) {
        if(host==='api.groq.com') return new Response(null,{status:429,headers:{'retry-after':'90'}});
        if(scenario==='exhausted') return new Response(null,{status:402});
      }
      const payload=answer(name,JSON.parse(request.messages[1].content),scenario);
      return Response.json({choices:[{message:{content:JSON.stringify(payload)}}],usage:{total_tokens:100}});
    });
    const db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    db.exec(readFileSync('worker/schema.sql','utf8'));
    db.exec(`INSERT INTO organizations(id,name,acronym_norm,created_at,updated_at)
      VALUES ('sim','SIMULATION ONLY','sim',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
      INSERT INTO users(id,username,email,status,organization_id,created_at,updated_at)
      VALUES ('sim','sim','sim@example.invalid','active','sim',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
    db.prepare("INSERT INTO staff_sessions VALUES (?, 'sim', NULL, datetime('now','+1 hour'))")
      .run(createHash('sha256').update('sim').digest('hex'));
    const prepare=(sql,args=[])=>({
      bind:(...values)=>prepare(sql,values),first:()=>db.prepare(sql).get(...args),
      all:()=>({results:db.prepare(sql).all(...args)}),run:()=>db.prepare(sql).run(...args),
    });
    const env={DB:{prepare},GROQ_API_KEY:'synthetic',GEMINI_API_KEY:'synthetic',GROQ_MODEL:'simulation-only',
      DOCUMENTS:{list:({prefix})=>({objects:[{key:`${prefix}legal/history.csv`,size:capability.length,version:'fixture'}]}),
        get:()=>({body:new Response(capability).body,size:capability.length,version:'fixture'})},
      ASSETS:{fetch:async request=>{
        const path=new URL(request.url).pathname;
        assert.match(path,/^\/report-fonts\/(common|\d+)\.bin$/);
        return new Response(readFileSync(`public${path}`));
      }}};
    async function call(path,method='GET',body) {
      const response=await worker.fetch(new Request(`https://test.invalid/api/opportunity-intelligence/${path}`,{
        method,headers:{Authorization:'Bearer sim','Content-Type':'application/json'},body:JSON.stringify(body)}),env);
      if(!response.ok) assert.fail(`${path}: ${await response.text()}`);
      return path.endsWith('/export')?response.text():response.json();
    }
    const draft=await call('assessments','POST');
    const path=`assessments/${draft.id}`;
    const saved=await call(path,'PATCH',{revision:draft.revision,selected:[draft.documents[0].id],
      fields:{...draft.fields,target:'Kenya',country:'Spain',type:'Development bank',objective:'Develop an existing project idea'}});
    await call(`${path}/consent`,'POST',{confirmed:true,revision:saved.revision});
    const job=await call(`${path}/run-ai`,'POST');
    for(let i=1;i<=10;i++) {
      await worker.scheduled({},env);
      let progress=await call(`${path}/research`);
      if(i===6 && scenario==='exhausted') {
        assert.equal(progress.status,'queued');
        assert.match(progress.error,/fallback HTTP 402/);
        assert.ok(Date.parse(progress.retry_at)>Date.now());
        await worker.scheduled({},env);
        assert.equal(calls.filter(c=>c.endsWith(':project_concepts')).length,2);
        assert.equal(db.prepare('SELECT output FROM opportunity_research').get().output,null);
        recovered=true;
        db.prepare("UPDATE opportunity_research SET input=json_set(input,'$.retry_after',0) WHERE id=?").run(job.id);
        await worker.scheduled({},env);
        progress=await call(`${path}/research`);
        assert.equal(calls.filter(c=>c.endsWith(':institutional_evidence')).length,1);
        assert.equal(calls.filter(c=>c.endsWith(':project_concepts')).length,3);
      }
      assert.equal(progress.progress.completed,i,progress.error??calls.join(', '));
    }
    const {status,result}=await call(`${path}/research`);
    assert.equal(status,'completed');
    const stored=JSON.parse(db.prepare('SELECT input FROM opportunity_research').get().input);
    assert.deepEqual(Object.keys(stored),['missing-policy','fabricated','bad-editor'].includes(scenario)?[]:['gateSnapshot']);
    assert.doesNotMatch(JSON.stringify(result),/gateSnapshot|Private synthetic gate/);
    assert.match(await call(`reports/${job.id}/export`),/^%PDF/);
    assert.deepEqual(await call(`reports/${job.id}/export?format=json`),result);
    if(scenario==='missing-policy') {
      assert.equal(result.market.priorities.length,0);
      assert.equal(result.portfolio.concepts.length,0);
      assert.ok(!calls.some(c=>c.endsWith(':project_opportunities')));
      assert.equal(result.intelligence.narrative_mode,'evidence_only');
      return;
    }
    assert.deepEqual(calls.filter(c=>c.startsWith('generativelanguage.')),['fallback','exhausted'].includes(scenario)?
      ['generativelanguage.googleapis.com:project_concepts']:[]);
    assert.equal(result.intelligence.versions.model.includes('gemini'),scenario==='fallback');
    assert.equal(result.portfolio.concepts.length,1,calls.join(', '));
    const concept=result.portfolio.concepts[0];
    if(scenario==='primary') {
      db.exec(`INSERT INTO users(id,username,email,status,role,created_at,updated_at)
        VALUES ('rev','rev','rev@example.invalid','active','expert',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
      db.prepare("INSERT INTO staff_sessions VALUES (?, 'rev', NULL, datetime('now','+1 hour'))")
        .run(createHash('sha256').update('rev').digest('hex'));
      db.prepare(`INSERT INTO opportunity_tasks(research_id,organisation_id,created_by,reviewer_id,status,scope)
        SELECT id,organisation_id,created_by,'rev','in_review','{}' FROM opportunity_research WHERE id=?`).run(job.id);
      const request=(body,token='rev')=>worker.fetch(new Request(`https://test.invalid/api/admin/opportunity-reviews/${job.id}${body?'/timing':''}`,{
        method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
      const before=await (await request()).json();
      assert.equal(before.blindGates,true,before.error);
      assert.doesNotMatch(JSON.stringify(before),/Private synthetic gate|gateSnapshot/);
      const timing={manual:60,assisted:25,confirmed:true};
      assert.equal((await request(timing)).status,409);
      const gates=Object.fromEntries(stored.gateSnapshot.rows.map(r=>[r.gate,r.state]));
      assert.equal(Object.keys(gates).length,7);
      const publish=(v,legal)=>db.prepare(`INSERT INTO opportunity_reviews(research_id,version,reviewer,decision,rationale,assessment,scoring)
        VALUES (?,?,'rev','hold','test','test',?)`).run(job.id,v,JSON.stringify({details:{concepts:[{id:concept.id,gates:{...gates,legal}}]}}));
      publish(1,'fail');
      publish(2,'pending');
      assert.equal((await request({...timing,assisted:0})).status,400);
      assert.equal((await request(timing)).status,201);
      assert.equal((await request({...timing,manual:120})).status,409);
      const {pilot}=await (await request()).json();
      assert.deepEqual(pilot.matchingGates,[6,7]);
      assert.deepEqual(pilot.researchMinutes,[25,60]);
      assert.equal(pilot.comparisons.find(r=>r.gate==='legal').expert,'fail');
      assert.equal((await request(undefined,'sim')).ok,false);
      assert.deepEqual(await call(`reports/${job.id}/export?format=json`),result);
    }
    assert.equal(concept.score.final_score,null);
    assert.equal(result.intelligence.narrative_mode,scenario==='bad-editor'?'evidence_only':'model_assisted');
    assert.equal(Object.keys(result.intelligence.narrative).length,7);
    assert.equal(result.intelligence.roadmap.length,4);
    assert.equal(result.intelligence.landscape.length,79);
    assert.match(result.intelligence.landscape.find(r=>r.route==='Rockefeller Foundation').reason,/Restricted access/);
    assert.ok(!result.funding.matrix.some(r=>r.route==='Rockefeller Foundation'));
    assert.ok(result.funding.matrix.find(r=>r.route.includes('(UNDP)'))?.complementary_only);
    assert.deepEqual(result.evidence_checks.map(c=>c.kind),['role','policy','dimension','pathway']);
    if(scenario==='fabricated') {
      assert.ok(result.evidence_checks.every(c=>c.outcome==='unchecked'));
      assert.equal(concept.score.coverage,0);
      assert.equal(concept.decision,'hold');
      assert.ok(!result.funding.matrix.some(r=>r.detail));
      assert.doesNotMatch(JSON.stringify(result),/Unrelated invented evidence/);
    } else {
      assert.ok(result.evidence_checks.every(c=>c.outcome==='supported'));
      assert.equal(concept.score.coverage,20);
      assert.ok(result.funding.matrix.some(r=>r.detail?.criterion==='af-access'));
      assert.match(result.intelligence.narrative.executive_decision,/Drought resilience credit facility/);
    }
  });
}
