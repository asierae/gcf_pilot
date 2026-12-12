import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { build } from 'esbuild';

const bundle = await build({ entryPoints:['worker/opportunity-intelligence/office-text.ts'], bundle:true, write:false, format:'esm' });
const { officeSections } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const zip = parts => zipSync(Object.fromEntries(Object.entries(parts).map(([k,v]) => [k,strToU8(v)])));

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
