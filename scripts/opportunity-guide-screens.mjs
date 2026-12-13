// Capture the built Angular app with synthetic responses only. No live portal or providers.
import { execFileSync } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

async function example() {
  const dir=await mkdtemp(join(tmpdir(),'avera-guide-'));
  const db=new DatabaseSync(':memory:');
  try {
    const file=join(dir,'seed.sql');
    execFileSync(process.execPath,['scripts/opportunity-demo-seed.mjs',file]);
    db.exec(await readFile('worker/schema.sql','utf8'));
    db.exec(await readFile(file,'utf8'));
    const read=sql=>db.prepare(sql).get();
    const {id,assessment_id,output:raw}=read('SELECT * FROM opportunity_research');
    const output=JSON.parse(raw);
    const {fields,selected,uploads}=JSON.parse(read('SELECT form_input FROM opportunity_assessments').form_input);
    const scope=JSON.parse(read('SELECT scope FROM opportunity_tasks').scope);
    for (const row of output.funding.matrix) {
      if (!row.detail) continue;
      output.evidence_checks.push({id:`V${output.evidence_checks.length+1}`,kind:'pathway',concept_id:row.concept_id,
        subject:row.route,outcome:'supported',claim:row.detail.rationale,reason:'Illustrative check',evidence_ids:[row.detail.criterion]});
      row.purpose=row.route==='Project Preparation Facility'?'Preparation support':'Project finance';
      row.complementary_only=['Blended finance','Project Preparation Facility'].includes(row.route);
    }
    return {id,assessment_id,output,scope,draft:{id:assessment_id,fields,selected,origins:{},revision:1,
      documents:uploads.map(f=>f.document),consent_at:null}};
  } finally { db.close(); await rm(dir,{recursive:true,force:true}); }
}

export async function guideScreens(browser) {
  const {id,assessment_id,output,scope,draft}=await example();
  const images=new Map();
  const origin='https://guide.invalid';
  const institution=draft.fields.name, country=draft.fields.target;
  const task={scope,attachments:[],timeline:[],consent_at:'2026-12-05 10:05:00',status:'in_review'};
  const request={id,assessment_id,institution,country,revision:1,requested_at:task.consent_at,
    status:'in_review',reviewer:'Demo reviewer',mine:1,milestones:2,concepts:3,pathways:6,flags:5,confidence:62,versions:0};
  const projects=output.portfolio.concepts.map(c=>({id,assessment_id,concept_id:c.id,title:c.title,country,
    generated_at:output.generated_at,revision:1,current_revision:1,readiness:c.readiness,decision:c.decision,
    activity:c.activities[0],beneficiaries:c.beneficiaries,review_priority:+scope.concepts.includes(c.id),
    review_status:'in_review',expert_version:null,confidence:output.intelligence.confidence[c.id]?.percent??null,...c.score}));
  const ranking={projects:40,withRecommendations:35,institutions:[
    ['Green Climate Fund (GCF)',15,6,3],['IFC',10,7,0],['EBRD',5,4,0],['MIGA',0,0,6],
  ].map(([name,primary,alternative,partner])=>({name,primary,alternative,partner,total:primary+alternative+partner}))};
  let reviewTask=null, research=null;
  const api=path=>{
    if(path.endsWith('/opportunity-reviews/analytics')) return {analyses:24,users:16,requestingUsers:6,requests:8,
      focus:{adaptation:18,mitigation:14,'cross-cutting':8,unknown:0},ai:ranking};
    if(path.endsWith('/opportunity-reviews/dashboard')) return {total:8,unassigned:2,active:3,waiting:1,validated:2};
    if(path.endsWith('/opportunity-intelligence/dashboard')) return {assessments:2,running:1,projects:3,pending:0,replies:1,validated:0};
    if(path.endsWith('/opportunity-reviews')) return [{...request,id:'sample',institution:'Example Water Fund',country:'Ghana',
      status:'requested',reviewer:null,mine:0,milestones:0},request];
    if(path.endsWith('/reviewers')) return [{username:'Demo reviewer'}];
    if(path.endsWith('/opportunity-reviews/'+id)) return {id,revision:1,output,task,reviews:[],blindGates:true};
    if(path.endsWith('/prefill')) return {assigned:true,inbox:[],drafts:[{id:assessment_id,institution,target:country,mode:draft.fields.mode,status:'draft',updated_at:output.generated_at}]};
    if(path.endsWith('/assessments/'+assessment_id)) return draft;
    if(path.endsWith('/consent')) return {...draft,consent_at:task.consent_at};
    if(path.endsWith('/research') || path.endsWith('/run-ai')) return research;
    if(path.endsWith('/my-opportunities')) return projects;
    if(path.endsWith('/reports')) return [{id,revision:1,output,reviews:[]}];
    if(path.endsWith('/validation')) return {task:reviewTask,eta:'To be confirmed by the assigned reviewer',fee:null};
    if(path.endsWith('/gcf-forms')) return {version:null,forms:{screening:'new',readiness:'draft',accreditation:'locked'}};
    if(path.endsWith('/opportunity-catalog')) return {version:4,routes:output.intelligence.landscape.slice(0,4).map(r=>({
      route:r.route,category:r.category,source:r.source,countries:[],sectors:[],counterparties:[],sizes:[],maturity:[]})),available:[]};
    return [];
  };
  for(const role of ['applicant','superadmin']) {
    const page=await browser.newPage({viewport:{width:1290,height:1550},deviceScaleFactor:1.5,serviceWorkers:'block',reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    await page.addInitScript(role=>{
      sessionStorage.setItem('current_user',JSON.stringify({role,id:'sample',username:'sample',name:'Demo',organizationId:'sample'}));
      sessionStorage.setItem('api_token','offline');
    },role);
    await page.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.origin!==origin) return route.abort();
      if(url.pathname.startsWith('/api/')) {
        if(url.pathname.endsWith('/sample/dashboard') || url.pathname.endsWith('/admin/stats')) return route.fulfill({status:503,json:{}});
        return route.fulfill({json:api(url.pathname)});
      }
      const path=req.isNavigationRequest()?'/index.html':url.pathname;
      const body=await readFile('dist/nuriberry-app/browser'+path).catch(()=>null);
      if(!body) return route.fulfill({status:404});
      return route.fulfill({body,contentType:({js:'text/javascript',css:'text/css',json:'application/json',html:'text/html',woff2:'font/woff2',svg:'image/svg+xml'})[path.split('.').at(-1)]});
    });
    const go=path=>page.goto(origin+path);
    const button=name=>page.getByRole('button',{name,exact:true});
    async function shot(key,target,height=470,offset=0) {
      const loc=typeof target==='string'?page.locator(target).first():target;
      await loc.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      await loc.evaluate((el,offset)=>{
        el.scrollIntoView({block:'start',behavior:'instant'});
        window.scrollBy(0,offset-155);
      },offset);
      await page.evaluate(()=>Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished)));
      const b=await loc.boundingBox();
      const clip={x:b.x,y:b.y+offset,width:b.width,height:Math.min(height,b.height-offset)};
      const jpg=await page.screenshot({clip,type:'jpeg',quality:92,animations:'disabled'});
      images.set(key,'data:image/jpeg;base64,'+jpg.toString('base64'));
    }
    if(role==='applicant') {
      await go('/dashboard/applicant');
      await page.locator('.oi-metrics').waitFor();
      await shot('home','app-opportunity-summary');
      await go('/opportunity-intelligence');
      const intake=page.locator('app-opportunity-intake');
      await intake.locator('button.oi-row').waitFor();
      await shot('list',intake,570);
      await intake.locator('button.oi-row').click();
      await page.locator('#oi-type').waitFor();
      await shot('institution',intake.locator('.oi-layout section'),500);
      await shot('files',intake.locator('fieldset'),560,await intake.locator('.oi-upload').evaluate(el=>el.getBoundingClientRect().top-el.closest('fieldset').getBoundingClientRect().top-135));
      for(const [key,title] of [['market','Market and role'],['scope','Opportunity scope'],['confirm','Confirm evidence']]) {
        await button('Save and continue').click();
        await page.locator('#oi-step-title').filter({hasText:title}).waitFor();
        if(key!=='confirm') await shot(key,intake.locator('.oi-layout section'),495);
      }
      await intake.locator('.oi-consent input').check();
      await shot('confirm',intake.locator('section').first(),500,await intake.locator('.oi-consent').evaluate(el=>el.getBoundingClientRect().top-el.closest('section').getBoundingClientRect().top-360));
      await intake.locator('footer').getByText('Confirm evidence').click();
      research={status:'running',id,progress:{completed:3,counters:{}}};
      await button('Start opportunity research').click();
      await intake.locator('app-research-activity').waitFor();
      await shot('progress',intake.locator('section').first(),500);
      research={id,status:'completed',result:output,progress:{completed:10,counters:{}}};
      await button('Refresh research status').click();
      await intake.locator('.oi-project-links').waitFor();
      await shot('results',intake.locator('section').first(),560);
      await go('/my/opportunities');
      await shot('priority','.oi-priorities',570);
      await shot('scores','.oi-cards section',525);
      await page.locator('.oi-priorities a').first().click();
      const validation=page.locator('app-validation');
      await validation.locator('summary').first().click();
      await validation.getByRole('checkbox').first().check();
      await shot('validation',validation,550);
      await shot('funding','.oi-funders',565);
      await shot('gcf','app-gcf-forms section',565);
      await page.getByRole('button',{name:'Evidence gaps',exact:true}).click();
      await shot('gaps',page.locator('app-research-report details[open]').first(),540);
      reviewTask={...task,status:'information_required',question:'Which policy authorises lending to farming cooperatives? Please identify the section and date.'};
      await button('Refresh validation status').click();
      await validation.getByLabel('Your reply').fill('See the 2025 credit policy, section 4. It covers cooperative loans but not guarantees.');
      await shot('reply',validation,530);
    } else {
      await go('/dashboard/overview');
      await page.locator('.oi-metrics').waitFor();
      await shot('overview','app-opportunity-summary');
      await page.locator('.ov-views button').nth(1).click();
      await page.locator('.oa-track').first().waitFor();
      const chart=page.locator('app-opportunity-analytics');
      await shot('chart',chart,await chart.evaluate(el=>el.querySelector('ol').getBoundingClientRect().bottom-el.getBoundingClientRect().top+8));
      await shot('conversion','.oa-stats');
      await go('/settings/opportunity-sources');
      await shot('policy','app-policy-registry',550);
      await page.getByRole('button',{name:/Add manual source/}).click();
      await shot('manual','dialog[open]',540);
      await go('/settings/opportunity-reviews');
      const review=page.locator('app-expert-review');
      await review.locator('.oi-request').first().waitFor();
      await shot('queue',review,570);
      await review.getByRole('button',{name:'Assign to another reviewer'}).first().click();
      await shot('assign',review.locator('.oi-request').first(),520);
      await review.getByText('Funding taxonomy',{exact:true}).click();
      await button('Load current rules').click();
      await review.getByRole('searchbox',{name:'Search funding rules'}).waitFor();
      await shot('taxonomy',review.locator('details[open]').first(),500);
      await review.getByRole('button',{name:/Open review/}).click();
      const nav=review.getByRole('navigation',{name:'Review sections'});
      await nav.waitFor();
      await review.getByText('Evidence and narrative checks').click();
      await shot('request',review,560);
      for(const key of ['Research','Evidence','Concepts','Financing','Assessment']) {
        await nav.getByRole('button',{name:new RegExp('^'+key)}).click();
        const heading={Evidence:'Evidence checks',Concepts:'Concept decisions',Financing:'Pathway decisions'}[key];
        if(heading) await review.getByRole('heading',{name:heading,exact:true}).locator('..').locator('summary').first().click();
        if(key==='Research') await shot('research',review.locator('.oi-brief').first(),560);
        else if(key==='Assessment') await shot('assessment',review.locator('form div:not([hidden])').filter({has:page.getByText('Expert assessment',{exact:true})}).first(),550);
        else await shot(key.toLowerCase(),review.locator('section').first(),565);
      }
    }
    await page.close();
  }
  return images;
}
