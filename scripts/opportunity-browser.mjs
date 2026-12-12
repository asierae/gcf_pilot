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
  const types = {js:'text/javascript', css:'text/css', json:'application/json', html:'text/html', svg:'image/svg+xml'};
  try {
    for (const id of ['one','two','admin','other']) {
      const context = await browser.newContext({viewport:{width:360,height:800},serviceWorkers:'block'});
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      await page.addInitScript(user=>{
        sessionStorage.setItem('current_user',JSON.stringify({id:user,username:user,organizationId:user,role:user==='other'?'expert':user==='admin'?'admin':'applicant',name:user}));
        sessionStorage.setItem('api_token',user);
      },id);
      await page.route('**/*',async route=>{
        const request=route.request();
        const url=new URL(request.url());
        if (url.origin!==origin) return route.abort();
        if (url.pathname.startsWith('/api/opportunity-intelligence/') || url.pathname.startsWith('/api/admin/opportunity-')) {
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
        await page.getByRole('button',{name:/Opportunity reviews/}).press('Enter');
        await page.locator('.oi-request button:focus').waitFor();
        assert.ok(await open.evaluate(el=>el===document.activeElement));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'360px review queue overflow');
        await context.close();
        continue;
      }
      if (id==='admin') {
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
        await context.close();
        continue;
      }
      await page.goto(`${origin}/opportunity-intelligence`);
      const root=page.locator('app-opportunity-intake');
      const newDraft=root.getByRole('button',{name:'New assessment'});
      await newDraft.waitFor();
      const paths=[`/api/opportunity-intelligence/${assessment}`,`/api/opportunity-intelligence/${assessment}/reports`,signedUrl];
      const responses=await page.evaluate(async urls=>Promise.all(urls.map(async url=>{
        const response=await fetch(url,{headers:{Authorization:`Bearer ${sessionStorage.getItem('api_token')}`}});
        return response.status;
      })),paths);
      assert.deepEqual(responses,id==='one'?[200,200,200]:[404,404,404]);
      if (id==='one') {
        await root.locator('button.oi-row').filter({hasText:'Kenya'}).click();
        await root.getByRole('button',{name:'Download test.csv'}).waitFor();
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
      }
      await audit(page,'app-opportunity-intake');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'360px viewport overflow');
      await context.close();
    }
    assert.deepEqual([...new Set(violations)],[]);
  } finally { await browser.close(); }
}
