import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { build } from 'esbuild';

const bundle = await build({ entryPoints:['worker/opportunity-intelligence/office-text.ts'], bundle:true, write:false, format:'esm' });
const { officeSections } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const zip = parts => zipSync(Object.fromEntries(Object.entries(parts).map(([k,v]) => [k,strToU8(v)])));

test('local OCR keeps the missing year blank and rejects uncertain or overlapping cell assignments',async()=>{
  const module=await build({entryPoints:['src/app/pages/opportunity-intelligence/scan-columns.ts'],bundle:true,write:false,format:'esm'});
  const {scanColumns}=await import(`data:text/javascript;base64,${Buffer.from(module.outputFiles[0].contents).toString('base64')}`);
  const word=(text,x,y,confidence=96)=>({text,confidence,bbox:{x0:x,x1:x+40,y0:y,y1:y+16}});
  const header=[word('USD',0,0),word('2023',140,1),word('2024',240,0),word('Revenue',0,40)];
  assert.equal(scanColumns([...header,word('(250)',240,40)]),'USD | 2023 | 2024\nRevenue | [blank] | (250)');
  assert.equal(scanColumns([...header,word('123',190,40)]),null);
  assert.equal(scanColumns([...header,word('123',240,40,45)]),null);
  assert.equal(scanColumns([...header,word('12',238,40),word('3',245,40)]),null);
  const statements=[word('USD',0,0),word('Note',100,0),word('2025',200,0),word('2024',300,0),
    word('Revenue',0,40),word('7(a)',100,40),word('(250)',300,40),
    word('EUR',0,100),word('٢٠٢٣',150,100),word('٢٠٢٤',265,100),
    word('Assets',0,140),word('١٢٫٥',150,140),word('٠',265,140)];
  assert.equal(scanColumns(statements),'USD | Note | 2025 | 2024\nRevenue | 7(a) | [blank] | (250)\nEUR | ٢٠٢٣ | ٢٠٢٤\nAssets | ١٢٫٥ | ٠');
  assert.equal(scanColumns([...statements,word('12',200,140)]),null);
  assert.equal(scanColumns([word('USD',0,0),word('2025',140,0),word('FY2025',240,0),word('Revenue',0,40),word('1',240,40)]),null);
});

test('Word excerpts preserve text runs and exclude tracked deletions and unrelated parts', () => {
  const file = zip({ 'word/document.xml':'<w:document><w:p><w:t>Farm &amp; </w:t><w:t>credit</w:t><w:moveFrom><w:t>old</w:t></w:moveFrom></w:p></w:document>',
    'word/comments.xml':'<t>private comment</t>' });
  assert.deepEqual(officeSections(file,'selected.docx'), [{ section:'Text paragraphs 1–1', text:'Farm & credit' }]);
  assert.throws(() => officeSections(zip({'word/document.xml':'<!DOCTYPE foo><foo/>'}),'invalid.docx'));
});

test('Excel resolves named worksheet and string relationships, ignoring hidden sheets and formula results', () => {
  const file = zip({
    'xl/workbook.xml':'<sheets><sheet name="Hidden" state="hidden" r:id="r1"/><sheet name="Loan book" r:id="r2"/></sheets>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r2" Target="/xl/worksheets/sheet7.xml" Type="a/worksheet"/></Relationships>',
    'xl/sharedStrings.xml':'<sst><si><t>Farm lending</t></si></sst>',
    'xl/worksheets/sheet7.xml':'<rows><row><c r="A1" t="s"><v>0</v></c><c r="B1"><f>SUM()</f><v>999</v></c><c r="C1"><v>10</v></c></row></rows>',
  });
  assert.deepEqual(officeSections(file,'book.xlsx'), [{ section:'Sheet: Loan book', text:'A1: Farm lending | C1: 10' }]);
});
