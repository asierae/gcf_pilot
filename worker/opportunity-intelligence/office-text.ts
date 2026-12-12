import { Unzip, UnzipInflate } from 'fflate';
import { SaxesParser } from 'saxes';
import type { DocumentSection } from './document-text';

// Inflate only recognised XML parts, in small input chunks. Enforce the budget
// on actual output rather than trusting lengths from the archive directory.
function xmlParts(bytes: Uint8Array, wanted: (name: string) => boolean) {
  const parts = new Map<string, string>();
  const seen = new Set<string>();
  let total = 0;
  let entries = 0;
  const archive = new Unzip(file => {
    if (++entries > 1500) throw new Error('Too many archive entries.');
    if (!wanted(file.name)) return;
    if (seen.has(file.name) || seen.size >= 8) throw new Error('Ambiguous archive.');
    seen.add(file.name);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const chunks: string[] = [];
    file.ondata = (error, data, final) => {
      if (error) throw error;
      total += data.length;
      if (total > 4 * 1024 * 1024) throw new Error('Office XML exceeds extraction limit.');
      chunks.push(decoder.decode(data, { stream: !final }));
      if (final) parts.set(file.name, chunks.join(''));
    };
    file.start();
  });
  archive.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 512) archive.push(bytes.subarray(i, i + 512), i + 512 >= bytes.length);
  if (parts.size !== seen.size) throw new Error('Incomplete archive.');
  return parts;
}

function parse(xml: string, open: (tag: string, attrs: Record<string,string>) => void,
  text: (value: string) => void, close: (tag: string) => void) {
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw new Error('Unsupported document type.'); });
  const local = (tag: string) => tag.split(':').pop()!;
  parser.on('opentag', tag => open(local(tag.name), tag.attributes));
  parser.on('closetag', tag => close(local(tag.name)));
  parser.on('text', text);
  parser.on('cdata', text);
  parser.write(xml).close();
}

function wordSections(xml: string) {
  const paragraphs: string[] = [];
  let paragraph = '';
  let reading = false;
  let excluded = 0;
  parse(xml, tag => {
    if (tag === 'del' || tag === 'moveFrom') excluded++;
    if (tag === 't') reading = !excluded;
    if (tag === 'tab' || tag === 'br') paragraph += ' ';
  }, value => { if (reading) paragraph += value; }, tag => {
    if (tag === 'del' || tag === 'moveFrom') excluded--;
    if (tag === 't') reading = false;
    if (tag === 'p') {
      if (paragraph.trim() && paragraphs.length < 16) paragraphs.push(paragraph.trim());
      paragraph = '';
    }
  });
  const sections: DocumentSection[] = [];
  for (let i = 0; i < paragraphs.length; i += 4) sections.push({
    section: `Text paragraphs ${i + 1}–${Math.min(i + 4, paragraphs.length)}`, text: paragraphs.slice(i,i + 4).join('\n'),
  });
  return sections;
}

function sheetExcerpt(xml: string, strings: string[]) {
  const rows: string[] = [];
  let row: string[] = [];
  let type = '', cell = '', address = '', reading = false, formula = false, hidden = false;
  parse(xml, (tag,a) => {
    if (tag === 'row') { row = []; hidden = a.hidden === '1' || a.hidden === 'true'; }
    if (tag === 'c') { type = a.t || 'n'; address = a.r ?? ''; cell = ''; formula = false; }
    if (tag === 'f') formula = true;
    if (tag === 't' || tag === 'v') reading = true;
  }, value => { if (reading) cell += value; }, tag => {
    if (tag === 't' || tag === 'v') reading = false;
    if (tag === 'c' && !formula && !hidden && row.length < 12 && cell.trim() && type !== 'e') {
      const value = type === 's' ? strings[Number(cell)] : cell;
      // Embedded line/column separators are cell content, never extra table coordinates.
      if (value) row.push(`${address}: ${value.slice(0,400).replace(/[\r\n|]/g,' ')}`);
    }
    if (tag === 'row' && row.length && rows.length < 24) rows.push(row.join(' | '));
  });
  return rows.join('\n');
}

export function officeSections(bytes: Uint8Array, filename: string): DocumentSection[] {
  if (/\.docx$/i.test(filename)) {
    const xml = xmlParts(bytes, p => p === 'word/document.xml').get('word/document.xml');
    return xml ? wordSections(xml) : [];
  }
  const parts = xmlParts(bytes, p => ['xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/sharedStrings.xml'].includes(p));
  const sheets: { name: string; id: string }[] = [];
  parse(parts.get('xl/workbook.xml') ?? '', (tag,a) => {
    if (tag === 'sheet' && (!a.state || a.state === 'visible') && sheets.length < 2) sheets.push({ name: a.name, id: a['r:id'] });
  }, () => {}, () => {});
  const paths = new Map<string,string>();
  parse(parts.get('xl/_rels/workbook.xml.rels') ?? '', (tag,a) => {
    if (tag !== 'Relationship' || a.TargetMode === 'External' || !a.Type?.endsWith('/worksheet')) return;
    const path = a.Target?.replace(/^\/?xl\//,'');
    if (/^worksheets\/[\w.-]+\.xml$/.test(path)) paths.set(a.Id, `xl/${path}`);
  }, () => {}, () => {});
  const strings: string[] = [];
  let current = '', reading = false, phonetic = false;
  if (parts.has('xl/sharedStrings.xml')) parse(parts.get('xl/sharedStrings.xml')!, tag => {
    if (tag === 'si') current = '';
    if (tag === 'rPh') phonetic = true;
    if (tag === 't') reading = !phonetic;
  }, value => { if (reading) current += value; }, tag => {
    if (tag === 't') reading = false;
    if (tag === 'rPh') phonetic = false;
    if (tag === 'si') strings.push(current);
  });
  const selected = sheets.map(s => ({ name: s.name, path: paths.get(s.id) }));
  const xml = xmlParts(bytes, path => selected.some(sheet => sheet.path === path));
  return selected.flatMap(s => {
    const data = s.path && xml.get(s.path);
    const text = data && sheetExcerpt(data, strings);
    return text ? [{ section: `Sheet: ${s.name}`, text }] : [];
  });
}
