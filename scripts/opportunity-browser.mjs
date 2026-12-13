import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Use the lifecycle test's Worker, SQLite and object store, never a deployed API.
export async function inspectPortal(worker, env, assessment, signedUrl) {
  const browser = await chromium.launch({channel:process.env.OI_BROWSER || 'chrome'});
  const origin = 'https://portal.invalid';
  const violations=[];
  async function audit(page,selector) {
    if (!process.env.OI_AXE_PATH) return;
    if (!await page.evaluate(()=>!!window.axe)) await page.addScriptTag({path:process.env.OI_AXE_PATH});
    const issues=await page.evaluate(async root=>{
      const results=await window.axe.run(document.querySelector(root),{
        runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']},
      });
      return results.violations.flatMap(v=>v.nodes.map(n=>`${v.id}: ${n.target} ${n.failureSummary}`));
    },selector);
    violations.push(...issues.map(issue=>`${selector} ${issue}`));
  }
  const types = {js:'text/javascript', css:'text/css', json:'application/json', html:'text/html', svg:'image/svg+xml',woff2:'font/woff2'};
  async function capture(page,name) {
    if(process.env.OI_SCREEN_DIR) {
      await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(()=>Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished)));
      await page.screenshot({path:`${process.env.OI_SCREEN_DIR}/${name}.png`});
    }
  }
  try {
    for (const id of ['one','two','admin','other']) {
      const context = await browser.newContext({viewport:{width:360,height:800},serviceWorkers:'block'});
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      await page.addInitScript(user=>{
        sessionStorage.setItem('current_user',JSON.stringify({id:user,username:user,organizationId:user,role:user==='other'?'expert':user==='admin'?'admin':'applicant',name:user}));
        sessionStorage.setItem('api_token',user==='admin' && ['/settings/opportunity-reviews','/dashboard/overview'].includes(location.pathname)?'reviewer-token':user);
      },id);
      await page.route('**/*',async route=>{
        const request=route.request();
        const url=new URL(request.url());
        if (url.origin!==origin) return route.abort();
        if (url.pathname.startsWith('/api/opportunity-intelligence/') || url.pathname.startsWith('/api/admin/opportunity-')
          || url.pathname==='/api/organizations/one/dashboard' || url.pathname==='/api/admin/stats') {
          const response=await worker.fetch(new Request(url,{method:request.method(),headers:request.headers(),
            body:request.postDataBuffer() ?? undefined}),env);
          return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
        }
        if (url.pathname.startsWith('/api/')) return route.fulfill({json:[]});
        const path=request.isNavigationRequest()?'/index.html':url.pathname;
        const body=await readFile(`dist/nuriberry-app/browser${path}`).catch(()=>null);
        if (!body) return route.fulfill({status:404});
        return route.fulfill({body,contentType:types[path.split('.').at(-1)] ?? 'application/octet-stream'});
      });
      if (id==='other') {
        for(const target of ['/settings/users','/opportunity-intelligence','/stage1']) {
          await page.goto(origin+target);
          await page.waitForURL(origin+'/settings/opportunity-reviews');
          await page.locator('app-expert-review .oi-request').waitFor();
          assert.equal(await page.locator('app-expert-review .oi-request').count(),1);
          assert.equal(await page.getByText('Funding taxonomy').count(),0);
          assert.equal(await page.getByText('Assign to me →').count(),0);
        }
        const open=page.getByRole('button',{name:/Open review/});
        await audit(page,'app-expert-review');
        await open.press('Enter');
        await page.locator('#oi-review-heading:focus').waitFor();
        await page.getByRole('button',{name:'Research',exact:true}).click();
        await page.getByRole('heading',{name:'Investment committee brief'}).waitFor();
        await audit(page,'app-expert-review');
        await page.locator('.oi-brief').first().scrollIntoViewIfNeeded();
        await capture(page,'committee');
        await page.emulateMedia({media:'print'});
        assert.ok(await page.locator('.oi-print-title').isVisible());
        assert.ok(await page.locator('.oi-brief').first().isVisible());
        assert.ok(!await page.locator('#oi-review-heading').isVisible());
        await page.emulateMedia({media:'screen'});
        await page.getByRole('button',{name:/Opportunity reviews/}).press('Enter');
        await page.locator('.oi-request button:focus').waitFor();
        assert.ok(await open.evaluate(el=>el===document.activeElement));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'360px review queue overflow');
        await context.close();
        continue;
      }
      if (id==='admin') {
        await page.goto(`${origin}/dashboard/overview`);
        const summary=page.locator('app-opportunity-summary');
        await summary.locator('.oi-metrics').waitFor();
        await audit(page,'app-opportunity-summary');
        await page.locator('.ov-views button').filter({hasText:'Opportunity Intelligence Analytics'}).click();
        const analytics=page.locator('app-opportunity-analytics');
        await analytics.getByText('Green Climate Fund (GCF)').waitFor();
        assert.equal(await analytics.locator('li').count(),3);
        assert.ok(await analytics.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'360px analytics overflow');
        await audit(page,'app-opportunity-analytics');
        await analytics.getByRole('button',{name:'Published expert reviews'}).click();
        await analytics.locator('.oa-empty').waitFor();
        await analytics.getByRole('button',{name:'Last 30 days'}).click();
        await analytics.getByRole('button',{name:'AI research'}).click();
        await analytics.getByText('Green Climate Fund (GCF)').waitFor();
        await page.locator('.ov-views button').first().click();
        await summary.locator('a[href*="filter=Unassigned"]').click();
        await page.locator('app-expert-review button[aria-pressed=true]').filter({hasText:'Unassigned'}).waitFor();
        await page.goto(`${origin}/settings/opportunity-sources`);
        const registry=page.locator('app-policy-registry');
        await registry.getByRole('combobox',{name:'Target country'}).click();
        await registry.locator('.cs-search').fill('Ghana');
        await registry.getByRole('option',{name:'Ghana'}).click();
        await registry.getByText('No search recorded for Ghana yet.').waitFor();
        const refresh = /\/api\/admin\/opportunity-policy-search\?/;
        const pending = Promise.withResolvers();
        await page.route(refresh, async route=>{
          await pending.promise;
          await route.fallback();
        }, {times:1});
        await registry.getByRole('button',{name:'Refresh policies'}).click();
        const activity=registry.locator('app-research-activity');
        try {
          await activity.getByRole('status').waitFor();
          assert.match(await activity.innerText(),/Policy research in progress/);
          await page.emulateMedia({reducedMotion:'reduce'});
          assert.equal(await activity.evaluate(el=>el.getAnimations({subtree:true}).length),0);
        } finally { pending.resolve(); }
        await registry.getByText(/Administrator refresh/).waitFor();
        assert.equal(await activity.count(),0);
        await audit(page,'app-policy-registry');
        const add=registry.getByRole('button',{name:/Add manual source/});
        await add.press('Enter');
        await registry.getByRole('dialog').waitFor();
        await audit(page,'app-policy-registry dialog');
        await page.keyboard.press('Escape');
        assert.ok(await add.evaluate(el=>el===document.activeElement));
        await registry.getByRole('button',{name:'View saved results'}).click();
        await registry.getByText(/Administrator refresh/).waitFor();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'360px registry overflow');
        await page.goto(`${origin}/settings/opportunity-reviews`);
        const review=page.locator('app-expert-review');
        await review.getByText('Funding taxonomy',{exact:true}).click();
        await review.getByRole('button',{name:'Load current rules'}).click();
        const filter=review.getByRole('searchbox',{name:'Search funding rules'});
        await filter.fill('Africa50');
        await review.getByText('1 of 79 pathways',{exact:true}).waitFor();
        await review.locator('summary').filter({hasText:'Africa50'}).click();
        await review.getByLabel('Route',{exact:true}).fill('Renamed pathway');
        await review.getByRole('button',{name:'Remove from next version'}).click();
        await review.getByRole('button',{name:'Clear search'}).click();
        await review.getByText('78 of 78 pathways',{exact:true}).waitFor();
        assert.equal(await review.locator('summary').filter({hasText:'Renamed pathway'}).count(),0);
        await context.close();
        continue;
      }
      await page.goto(`${origin}/opportunity-intelligence`);
      const root=page.locator('app-opportunity-intake');
      const newDraft=root.getByRole('button',{name:'New assessment'});
      await newDraft.waitFor();
      const menu=page.locator('#portal-navigation');
      assert.equal(await menu.isVisible(),false);
      await page.getByRole('button',{name:'Expand sidebar'}).click();
      await menu.waitFor({state:'visible'});
      await page.getByRole('button',{name:'Collapse sidebar'}).click();
      await menu.waitFor({state:'hidden'});
      const paths=[`/api/opportunity-intelligence/${assessment}`,`/api/opportunity-intelligence/${assessment}/reports`,signedUrl];
      const responses=await page.evaluate(async urls=>Promise.all(urls.map(async url=>{
        const response=await fetch(url,{headers:{Authorization:`Bearer ${sessionStorage.getItem('api_token')}`}});
        return response.status;
      })),paths);
      assert.deepEqual(responses,id==='one'?[200,200,200]:[404,404,404]);
      if (id==='one') {
        await root.locator('button.oi-row').filter({hasText:'Kenya'}).click();
        await root.getByRole('button',{name:'Download test.csv'}).waitFor();
        await capture(page,'intake-mobile');
        await page.setViewportSize({width:1440,height:940});
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.evaluate(()=>document.querySelector('.sidebar').getBoundingClientRect());
        await capture(page,'intake-desktop');
        assert.ok(await root.evaluate(el=>el.clientWidth>900));
        await page.setViewportSize({width:360,height:800});
      } else {
        await root.getByText('Start your first assessment').waitFor();
        assert.equal(await root.locator('button.oi-row').count(),0);
        assert.doesNotMatch(await root.innerText(),/Kenya|test\.csv|Research PDF/);
        await newDraft.click();
        await root.getByRole('button',{name:'Save and continue'}).click();
        const combo=root.locator('#oi-type');
        await root.locator('#oi-type[aria-invalid=true]:focus').waitFor();
        assert.equal(await combo.getAttribute('aria-describedby'),'oi-error');
        await combo.press('Enter');
        const search=root.locator('.os-search');
        await search.press('ArrowDown');
        await root.locator('.os-search[aria-activedescendant$="-1"]').waitFor();
        const option=await search.getAttribute('aria-activedescendant');
        assert.equal(await root.locator(`#${option}`).innerText(),'Development bank');
        await search.press('Enter');
        await root.locator('#oi-type:focus:not([aria-invalid])').waitFor();
        assert.equal(await combo.getAttribute('aria-invalid'),null);
        assert.equal(await combo.evaluate(el=>getComputedStyle(el).outlineWidth),'2px');
        await root.locator('#oi-country').press('Enter');
        await root.locator('.cs-search').press('Escape');
        await root.locator('#oi-country:focus').waitFor();
        await audit(page,'app-opportunity-intake');
        await root.locator('#oi-country').click();
        await root.locator('.cs-search').fill('Ghana');
        await root.getByRole('option',{name:'Ghana'}).click();
        const next=root.getByRole('button',{name:'Save and continue'});
        await next.click();
        await root.locator('#oi-step-title:focus').filter({hasText:'Market and role'}).waitFor();
        await root.locator('#oi-target').click();
        await root.locator('.cs-search').fill('Ghana');
        await root.getByRole('option',{name:'Ghana'}).click();
        await next.click();
        await root.locator('#oi-step-title:focus').filter({hasText:'Opportunity scope'}).waitFor();
        await root.getByRole('radio',{name:/Focused Opportunity Assessment/}).check();
        await root.locator('#oi-objective').click();
        await root.getByRole('option',{name:'Develop an existing project idea'}).click();
        await next.click();
        await root.locator('#oi-idea:focus[aria-invalid=true]').waitFor();
        await root.locator('#oi-idea').fill('Synthetic water project');
        await next.click();
        await root.locator('#oi-step-title:focus').filter({hasText:'Confirm evidence'}).waitFor();
        await root.getByText(/No documents selected/).waitFor();
        assert.ok(await root.getByRole('button',{name:'Confirm evidence',exact:true}).last().isDisabled());
        assert.ok(await root.locator('.oi-steps [aria-current]').evaluate(el=>{
          const box=el.getBoundingClientRect();
          return box.left>=0 && box.right<=innerWidth;
        }));
        await capture(page,'confirmation');
        await root.getByRole('button',{name:'Edit Market and role'}).click();
        await root.locator('#oi-step-title:focus').filter({hasText:'Market and role'}).waitFor();
        assert.match(await root.locator('#oi-target').innerText(),/Ghana/);
      }
      await audit(page,'app-opportunity-intake');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'360px viewport overflow');
      if(id==='one') {
        await page.goto(`${origin}/dashboard/applicant`);
        const summary=page.locator('app-opportunity-summary');
        await summary.locator('.oi-metrics').waitFor();
        await audit(page,'app-opportunity-summary');
        assert.ok(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'360px opportunity dashboard overflow');
        await summary.locator('a[href="/my/opportunities"]').click();
        const cards=page.locator('app-my-opportunities');
        await cards.locator('.oi-open').first().waitFor();
        const priority=cards.locator('.oi-priorities a').first();
        assert.match(await priority.innerText(),/Reviewed activity: Pilot solar pumps on selected farms/);
        assert.doesNotMatch(await priority.innerText(),/Upgrade water pumps/);
        assert.match(await priority.innerText(),/Your selection for expert review\s*· Expert: conditional/);
        assert.equal(await priority.getAttribute('href'),await cards.locator('.oi-open').first().getAttribute('href'));
        assert.ok(await cards.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'360px priority list overflow');
        await cards.getByRole('searchbox',{name:'Search opportunities'}).fill('nonexistent project');
        await cards.getByRole('button',{name:'Clear filters'}).click();
        await cards.locator('.oi-open').first().waitFor();
        await audit(page,'app-my-opportunities');
        await capture(page,'my-opportunities');
        await priority.click();
        const panel=cards.locator('app-research-report app-funding-options');
        await panel.getByText('Recommended Funding Institutions').waitFor();
        await panel.getByText(/Excluded institutions and routes/).click();
        assert.match(await panel.innerText(),/Route B/);
        assert.equal(await panel.locator('article').count(),0,'disputed role cannot produce a funding recommendation');
        await audit(page,'app-research-report app-funding-options');
        const validation=cards.locator('app-validation');
        await page.route('**/api/opportunity-intelligence/reports/*/validation',async route=>{
          const req=route.request();
          const answered=req.method()==='PATCH';
          if(answered) assert.equal(req.postDataJSON().reply,'Project sponsor');
          await route.fulfill({json:{task:{status:answered?'in_review':'information_required',
            question:'What role did you play?',scope:{concepts:['c1']},attachments:[],timeline:[]}}});
        });
        await validation.getByRole('button',{name:'Refresh validation status'}).click();
        await validation.getByText('What role did you play?').waitFor();
        const reply=validation.getByRole('button',{name:'Reply to reviewer'});
        assert.ok(await reply.isDisabled());
        await validation.getByLabel('Your reply').fill('Project sponsor');
        await audit(page,'app-validation');
        await reply.click();
        await validation.getByText(/Reply sent/).waitFor();
        assert.equal(await validation.getByLabel('Your reply').count(),0);
        assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'360px funding panel overflow');
        const research=cards.locator('app-research-report');
        for(const [tab,title] of [['Opportunity','Delivery plan'],['Evidence gaps','Checks by priority'],['Research log','Project claim verification']]) {
          await research.getByRole('button',{name:tab,exact:true}).click();
          await research.getByText(title,{exact:false}).first().waitFor();
          assert.ok(await research.evaluate(el=>el.scrollWidth<=el.clientWidth+1),`${tab} overflow`);
          await audit(page,'app-research-report');
        }
        await research.getByText(/V1 · c1 · Institutional role/).click();
        assert.match(await research.innerText(),/Manual verification required/);
        // A separate read-only response exercises the positive case without changing the saved edition.
        let showGcf=false;
        await page.route('**/api/opportunity-intelligence/assessments/*/reports',async route=>{
          const response=await worker.fetch(new Request(route.request().url(),{headers:route.request().headers()}),env);
          const reports=await response.json();
          const output=reports[0].output;
          output.funding.criteria=[{id:'term',route:'IFC',quote:'Published test requirement',source:'https://www.ifc.org/en/what-we-do/products-and-services/how-to-apply-for-financing'}];
          output.funding.matrix=[{concept_id:'c1',route:'IFC',fit:'potential_fit_with_conditions',complete_terms:true,purpose:'Private investment',
            questions:['Verify the borrower'],detail:{criterion:'term',rationale:'Documented project activity',owner:'client',next:'Check access'}}];
          output.evidence_checks=[{concept_id:'c1',kind:'pathway',subject:'IFC',outcome:'supported',evidence_ids:['term']}];
          if(showGcf) {
            const name='Simplified Approval Process';
            output.funding.criteria[0].route=name;
            output.funding.criteria[0].source='https://www.greenclimate.fund/access-funding';
            output.funding.matrix[0].route=output.evidence_checks[0].subject=name;
          }
          reports[0].reviews=[];
          return route.fulfill({json:reports});
        });
        await page.reload();
        await panel.getByRole('link',{name:/How to apply/}).waitFor();
        await panel.getByText('Conditions and checks').click();
        assert.match(await panel.innerText(),/Published test requirement/);
        assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'360px funding card overflow');
        await audit(page,'app-research-report app-funding-options');
        assert.equal(await panel.locator('app-gcf-forms').count(),0);
        showGcf=true;
        await page.route('**/api/opportunity-intelligence/my-opportunities',async route=>{
          const response=await worker.fetch(new Request(route.request().url(),{headers:route.request().headers()}),env);
          return route.fulfill({json:(await response.json()).map(row=>({...row,expert_version:null}))});
        });
        let forms={screening:'new',accreditation:'locked',readiness:'draft'};
        await page.route('**/api/opportunity-intelligence/reports/*/gcf-forms',route=>route.fulfill({json:{version:null,forms}}));
        await page.reload();
        const gcf=panel.locator('app-gcf-forms');
        assert.equal(await gcf.getByRole('link',{name:/Start Pre-screening/}).getAttribute('href'),'/stage1');
        assert.equal(await gcf.getByRole('link',{name:/Continue Readiness/}).getAttribute('href'),'/readiness');
        assert.equal(await gcf.locator('a[href="/stage2"]').count(),0);
        await audit(page,'app-gcf-forms');
        assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'360px GCF links overflow');
        forms={screening:'passed',accreditation:'draft',readiness:'submitted'};
        await page.reload();
        assert.equal(await gcf.getByRole('link',{name:/Continue Accreditation/}).getAttribute('href'),'/stage2');
        assert.equal(await gcf.locator('a[href="/stage1"],a[href="/readiness"]').count(),0);
      }
      await context.close();
    }
    assert.deepEqual([...new Set(violations)],[]);
  } finally { await browser.close(); }
}
