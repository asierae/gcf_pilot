import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';

const bundle=await build({stdin:{contents:`
  export { createAveraReport } from './src/app/shared/avera-report-pdf';
  export { opportunityPdf } from './src/app/pages/opportunity-intelligence/opportunity-pdf';
  export { reportFonts } from './worker/opportunity-intelligence/report-fonts';
  export { pdfSections } from './worker/opportunity-intelligence/document-text';
  export { researchInstitution } from './worker/opportunity-intelligence/institution';
  export { quantities } from './worker/opportunity-intelligence/quantities';
`,resolveDir:process.cwd()},bundle:true,format:'esm',write:false});
const {createAveraReport,opportunityPdf,reportFonts,pdfSections,researchInstitution,quantities}=
  await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const load=pack=>readFile(`public/report-fonts/${pack}.bin`);

test('wrapped citations link each line to the complete publication, never to non-web schemes', async()=>{
  const report=createAveraReport('Sources','Sources','2026');
  const url=`https://example.org/${'publication-'.repeat(14)}?year=2026&lang=en`;
  report.setCursor(100);
  report.reference(`Official record\n${url}`);
  report.reference('javascript:alert(1)');
  report.reference('file:///private.txt');
  const bytes=report.finish();
  const pdf=new TextDecoder().decode(bytes);
  const links=[...pdf.matchAll(/\/S \/URI \/URI \(([^)]+)\)/g)];
  assert.ok(links.length>=2);
  assert.ok(links.every(link=>link[1]===url));
  assert.match(pdf,/\/F3 9 Tf .*Official record/);
  const sections=await pdfSections(bytes,5);
  assert.ok(sections.length>=2);
});

test('a PDF table preserves page, row and year alignment with a missing middle cell', async()=>{
  const report=createAveraReport('Financial statement','Accounts','2026-12-11');
  report.text(48,680,'Audited financial statements');
  report.text(48,630,'USD million');
  report.text(290,630,'2023');
  report.text(390,630,'2024');
  report.text(48,610,'Revenue');
  report.text(390,610,'4.25');
  report.text(48,590,'Net profit');
  report.text(290,590,'(0.5)');
  report.text(390,590,'1.2');
  const bytes=report.finish();
  const plain=await pdfSections(bytes.slice(),4);
  assert.equal(plain.length,1);
  assert.match(plain[0].text,/Revenue/);
  const [prose,table]=await pdfSections(bytes,4,true);
  assert.match(prose.text,/Audited financial statements/);
  assert.doesNotMatch(prose.text,/Revenue/);
  assert.equal(table.section,'Page 1, table 1');
  const result=await researchInstitution('test',[{...table,id:table.section,origin:'organisation_document'}]);
  const data=quantities({...result,generated_at:'2026-12-11'});
  assert.deepEqual(data.facts.map(f=>[f.metric,f.period,f.value]),[
    ['revenue','2024','4250000'],['net profit','2023','-500000'],['net profit','2024','1200000']]);
  assert.deepEqual(data.facts[0].locations,['Page 1, table 1 · row 2, column 3']);
  assert.ok(data.financialIssues.has(table.section));
});

test('a PDF label split into separate text spans retains aligned years and a single citation',async()=>{
  const report=createAveraReport('Test','Test','2026');
  for (const [x,y,text] of [[48,630,'USD'],[260,630,'2023'],[400,630,'2024'],[48,610,'Total'],[74,610,'debt'],[400,610,'12']]) report.text(x,y,text);
  const sections=await pdfSections(report.finish(),1,true);
  const tables=sections.filter(section=>section.format==='pdf');
  assert.equal(tables.length,1);
  assert.match(tables[0].text,/Total debt\t\t12/);
  assert.ok(sections.filter(s=>!s.format).every(s=>!s.text.includes('debt')));
});

test('ambiguous column positions cannot assign a number to a year',async()=>{
  const report=createAveraReport('Test','Test','2026');
  for (const [x,y,text] of [[48,630,'EUR'],[260,630,'2023'],[400,630,'2024'],[48,610,'Revenue'],[345,610,'12']]) report.text(x,y,text);
  const sections=await pdfSections(report.finish(),1,true);
  assert.equal(sections.length,1);
  assert.match(sections[0].text,/Revenue/);
});

test('a separate unit caption applies only to its adjacent year band and readable tables bypass OCR',async()=>{
  const report=createAveraReport('Test','Test','2026');
  for (const [x,y,text] of [[48,650,'EUR thousands'],[260,630,'2023'],[400,630,'2024'],
    [48,610,'Revenue'],[260,610,'12'],[400,610,'15'],[48,580,'USD million'],[48,560,'Forecast only'],
    [260,540,'2025'],[400,540,'2026'],[48,520,'Revenue'],[260,520,'90'],[400,520,'100']]) report.text(x,y,text);
  const pages=[];
  const sections=await pdfSections(report.finish(),4,true,pages);
  assert.deepEqual(pages,[]);
  const tables=sections.filter(s=>s.format==='pdf');
  assert.equal(tables.length,1);
  const result=await researchInstitution('test',[{...tables[0],id:'table',origin:'organisation_document'}]);
  assert.deepEqual(quantities({...result,generated_at:'2026-12-12'}).facts.map(f=>[f.currency,f.period,f.value]),
    [['EUR','2023','12000'],['EUR','2024','15000']]);
});

test('embedded outlines and Unicode maps round-trip Russian, Chinese and Arabic report excerpts',async()=>{
  const excerpt='Выручка 总资产 الإيرادات';
  const fonts=await reportFonts(excerpt,load);
  const output={findings:[{category:'financial_fact',origin:'organisation_document',source_id:'demo',excerpt}],questions:[]};
  const bytes=opportunityPdf(output,2,undefined,fonts);
  assert.match(new TextDecoder().decode(bytes),/\/Subtype \/Type3/);
  const text=(await pdfSections(bytes,10)).map(p=>p.text).join(' ');
  assert.match(text,/Выручка/);
  assert.match(text,/总资产/);
  assert.match(text,/الإيرادات/);
});

test('risk matrix only plots complete non-conflicting linked evidence, with original risk IDs',async()=>{
  const concept={id:'C',statement_id:'S',title:'Pilot',risks:['Delays','Flooding','Default','Imports'],
    risk_responses:[{severity:'high',mitigation:'Check suppliers'}],
    score:{coverage:0,final_score:null,lower_bound:0,upper_bound:100,dimensions:[]}};
  const portfolio={concepts:[concept],statements:[{id:'S',capability_id:'A',priority_id:'P'}],
    capabilities:[{id:'A',excerpt:'Risk: Delays; Impact: high. Risk: Flooding; Impact: high; Probability: low. Risk: Default; Impact: high; Probability: low.'},
      {id:'B',excerpt:'Risk: Imports; Impact: high; Probability: high.'}]};
  const output={findings:[],questions:[],portfolio,market:{priorities:[{id:'P',excerpt:'Risk: Default; Impact: high; Probability: medium.'}],policies:[],projects:[],gaps:[]}};
  const render=async()=> (await pdfSections(opportunityPdf(output,1),10)).map(p=>p.text).join(' ');
  const text=await render();
  assert.match(text,/1 of 4 risks/);
  assert.match(text,/R2 \/ Impact: high \/ Probability: low \/ Source: A/);
  for(const id of ['R1','R3','R4']) assert.ok(text.includes(`${id} / Insufficient evidence to plot`));
  portfolio.capabilities[0].excerpt='No probabilities reported.';
  output.market.priorities=[];
  assert.doesNotMatch(await render(),/Documented impact and probability/);
});

test('WinAnsi-only reports require no extra assets and long Chinese runs wrap',async()=>{
  assert.equal(await reportFonts('EUR € · España',()=>assert.fail()),undefined);
  const fonts=await reportFonts('资',load);
  const report=createAveraReport('Test','Test','2026','',fonts);
  report.paragraph('资'.repeat(125));
  const sections=await pdfSections(report.finish(),2);
  assert.equal(sections[0].text.match(/资/g)?.length,125);
  assert.doesNotMatch(sections[0].text,/资{51}/);
});
