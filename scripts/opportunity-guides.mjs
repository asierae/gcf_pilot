// After `npx ng build`, run `node scripts/opportunity-guides.mjs` with Chrome installed.
import { chromium } from 'playwright-core';
import { readFile, writeFile } from 'node:fs/promises';
import { guideScreens } from './opportunity-guide-screens.mjs';
import { applicant, admin } from './opportunity-guide-content.mjs';

const browser = await chromium.launch({channel:process.env.OI_BROWSER || 'chrome'});
try {
  const images = await guideScreens(browser);
  const logo = await readFile('public/avera-logo.svg','utf8');
  const font = async name => (await readFile(`public/fonts/oi/${name}.woff2`)).toString('base64');
  const styles = `
    @font-face{font-family:DM;src:url(data:font/woff2;base64,${await font('dm-sans')})}
    @font-face{font-family:Display;src:url(data:font/woff2;base64,${await font('dm-serif-display')})}
    @page{size:A4;margin:0}
    *{box-sizing:border-box}
    body{margin:0;color:#142d40;font:15px/1.45 DM,sans-serif;print-color-adjust:exact}
    article{height:296.6mm;position:relative;break-after:page}
    article:last-child{break-after:auto}
    header,footer,.index a,.brand{display:flex;align-items:center;justify-content:space-between}
    header,.hero{background:#091b2b;color:white;padding:0 49px}
    header{height:72px;border-bottom:3px solid #dbb66b;color:#edce8f}
    .brand{gap:9px;color:white;font:22px Display;letter-spacing:3px}
    svg{width:37px}
    .label,footer{font-weight:700;letter-spacing:1.55px;font-size:11.5px;text-transform:uppercase}
    .hero{padding-block:27px}
    .hero .label{color:#edce8f}
    h1,h2{font:42px/1.12 Display;margin:9px 0 12px}
    h2{font-size:33px}
    p{margin:0}
    .hero p{color:#dbe5ed;max-width:620px;font-size:16px}
    main{padding:30px 49px 0}
    main>.label,b,a{color:#08665d}
    a{text-decoration:none}
    .index a{border-bottom:1px solid #dfe7ea;line-height:34px;font-weight:600}
    .index a span:first-child{width:36px;color:#607689;font-size:12px}
    .index a span:last-child{margin-left:auto}
    .action{background:#08665d;color:white;padding:12px 18px;font-weight:700;display:inline-block;border-radius:6px;margin:17px 9px 0 0}
    figure{margin:17px 0 22px}
    img{display:block;width:100%;height:auto;max-height:368px;object-fit:contain;object-position:left;border-radius:7px}
    figcaption{font-size:12px;color:#465f70;margin-top:8px}
    .step{margin:0 0 15px;display:grid;grid-template-columns:31px 1fr;gap:12px}
    .num{background:#08665d;color:white;font-weight:700;font-size:14px;text-align:center;border-radius:50%;line-height:28px;height:28px;width:28px}
    h3{margin:0 0 3px;font-size:16px}
    aside{border-left:4px solid #16766c;padding:14px 17px;background:#edf6f5;margin-top:21px;font-size:14px}
    aside b{display:block;margin-bottom:3px}
    footer{position:absolute;bottom:29px;left:49px;right:49px;padding-top:12px;border-top:1px solid #bdcdd5;color:#456174;font-size:10px}
  `;
  const files=[];
  for(const guide of [applicant,admin]) {
    const page=await browser.newPage();
    const number=n=>String(n).padStart(2,'0');
    const wrap=(content,n)=>`<article id="p${n}"><header><span class="brand">${logo} AVERA</span>
      <span class="label">Opportunity Intelligence</span></header>${content}
      <footer><a href="#p1">Contents</a><span>${guide.title} · December 2026</span><b>${number(n)} / ${number(guide.pages.length+1)}</b></footer></article>`;
    const cover=wrap(`<div class="hero"><span class="label">Avera Capital Access / December 2026</span>
      <h1>${guide.title}</h1><p>${guide.intro}</p></div><main><div class="index">${guide.pages.map(([,,title],i)=>
        `<a href="#p${i+2}"><span>${number(i+2)}</span>${title}<span>→</span></a>`).join('')}</div>
      <aside><b>Using this guide</b>Choose a topic above. Select Contents on any page to return. Screens show the English interface with simulated records and figures. Sign in with your own account to use the portal.</aside>
      ${guide.links.map(([text,path])=>`<a class="action" href="https://averacapitalaccess.com${path}">${text} →</a>`).join('')}</main>`,1);
    const pages=guide.pages.map(([key,label,title,caption,steps,tip],i)=>{
      if(!images.has(key)) throw Error(`Missing capture: ${key}`);
      return wrap(`<main><div class="label">${label}</div><h2>${title}</h2>
        <figure><img alt="${caption}" src="${images.get(key)}"><figcaption>${caption}</figcaption></figure>
        ${steps.map(([heading,body],j)=>`<div class="step"><span class="num">${j+1}</span><div><h3>${heading}</h3><p>${body}</p></div></div>`).join('')}
        <aside><b>${tip[0]}</b>${tip[1]}</aside></main>`,i+2);
    });
    await page.emulateMedia({media:'print'});
    await page.setContent(`<!doctype html><html lang="en"><title>Avera Opportunity Intelligence · ${guide.title}</title><style>${styles}</style><body>${cover}${pages.join('')}</body></html>`);
    await page.evaluate(()=>document.fonts.ready);
    const gaps=await page.locator('article').evaluateAll(nodes=>nodes.map(el=>Math.floor(
      el.querySelector('footer').getBoundingClientRect().top-el.querySelector('main').getBoundingClientRect().bottom)));
    if(Math.min(...gaps)<10) throw Error(`Check page spacing in ${guide.title}: ${gaps}`);
    files.push([`docs/Avera-Opportunity-Intelligence-${guide.file}-EN.pdf`,
      await page.pdf({preferCSSPageSize:true,printBackground:true,outline:true,tagged:true})]);
    console.log(guide.title, gaps.length, 'pages, minimum footer clearance:', Math.min(...gaps));
    await page.close();
  }
  for (const [file,bytes] of files) await writeFile(file,bytes);
} finally { await browser.close(); }
