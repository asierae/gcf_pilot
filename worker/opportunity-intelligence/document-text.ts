import { financialTable } from './accounting';

export interface DocumentSection { section: string; text: string; format?:'pdf' }
interface Span { str:string; transform:number[]; width:number; height:number }

// Only horizontal text with distinct, aligned year columns. Never fill gaps by shifting cells.
function pageTables(spans:Span[],page:number) {
  const sections:DocumentSection[]=[];
  const used=new Set<Span>();
  const rows:Span[][]=[];
  const y=(s:Span)=>s.transform[5];
  const x=(s:Span)=>s.transform[4];
  const sorted=spans.filter(s=>s.str.trim() && !s.transform[1] && !s.transform[2] && s.width>0).sort((a,b)=>y(b)-y(a));
  for (const span of sorted) {
    const row=rows.at(-1);
    if (row && Math.abs(y(row[0])-y(span))<=2) row.push(span);
    else rows.push([span]);
  }
  // PDF generators often emit one span per word. Join adjacent words only
  // in the label column; never concatenate adjacent numeric cells.
  const parts=new Map<Span,Span[]>();
  for (const row of rows) {
    row.sort((a,b)=>x(a)-x(b));
    let n=1;
    while (n<row.length && n<8) {
      const gap=x(row[n])-x(row[n-1])-row[n-1].width;
      if (gap<0 || gap>8 || !/^[\p{L}\p{M}’' ()]+$/u.test(row[n].str)) break;
      n++;
    }
    if (n>1 && /^[\p{L}\p{M}’' ()]+$/u.test(row[0].str)) {
      const words=row.splice(0,n);
      const last=words[n-1];
      const combined={...words[0],str:words.map(s=>s.str.trim()).join(' '),width:x(last)+last.width-x(words[0])};
      parts.set(combined,words);
      row.unshift(combined);
    }
  }
  for (let i=0;i<rows.length && sections.length<2;i++) {
    let header=rows[i];
    let firstData=i+1;
    // A standalone unit caption directly above a separate year band.
    // Never borrow a caption across intervening rows or from an unrelated column.
    const band=rows[i+1];
    if (header.length===1 && band && y(header[0])-y(band[0])<=28 &&
        band.every(cell=>/^(?:FY ?)?(?:19|20)\d{2}$/i.test(cell.str.trim()))) {
      header=[header[0],...band];
      firstData++;
    }
    const years=header.slice(1);
    if (!years.length || years.length>8 || years.some((s,j)=>!/^(?:FY ?)?(?:19|20)\d{2}$/i.test(s.str.trim()) ||
        x(s)-x(header[j])-header[j].width<12)) continue;
    const lines=[header.map(s=>s.str.trim()).join('\t')];
    if (!financialTable(lines[0],'','pdf')) continue;
    for (let r=firstData;r<rows.length && lines.length<=20;r++) {
      const [label,...values]=rows[r];
      if (Math.abs(x(label)-x(header[0]))>8 || !values.length || y(rows[r-1][0])-y(label)>40) break;
      const cells=years.map(()=> '');
      let valid=true;
      for (const value of values) {
        const matches=years.map((s,k)=>({k,dx:x(s)-x(value),dw:s.width-value.width}))
          .filter(({dx,dw})=>Math.min(Math.abs(dx),Math.abs(dx+dw),Math.abs(dx+dw/2))<=6);
        if (matches.length!==1 || cells[matches[0].k] || /[\t\n]/.test(value.str)) { valid=false; break; }
        cells[matches[0].k]=value.str.trim();
      }
      if (!valid || /[\t\n]/.test(label.str)) break;
      lines.push([label.str.trim(),...cells].join('\t'));
    }
    if (lines.length<2) continue;
    const table=financialTable(lines.join('\n'),'','pdf');
    if (!table?.entries.length) continue;
    const count=table.citation.split('\n').length+firstData-i-1;
    sections.push({section:`Page ${page}, table ${sections.length+1}`,text:table.citation,format:'pdf'});
    for (const row of rows.slice(i,i+count)) for (const span of row) {
      for (const part of parts.get(span) ?? [span]) used.add(part);
    }
    i+=count-1;
  }
  return {sections,used};
}

export async function pdfSections(bytes: Uint8Array, limit: number, accounting=false,scanPages?:number[],complexPages?:number[],selectedPages?:ReadonlySet<number>): Promise<DocumentSection[]> {
  const { getDocument } = await import('unpdf/pdfjs');
  const task = getDocument({ data: bytes, disableFontFace: true,
    useSystemFonts: false, useWorkerFetch: false, maxImageSize: 0 });
  try {
    const pdf = await task.promise;
    const sections: DocumentSection[] = [];
    for (let number = 1; number <= Math.min(limit, pdf.numPages); number++) {
      if (selectedPages && !selectedPages.has(number)) continue;
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const spans=content.items.filter(item=>'str' in item);
      const tables=accounting?pageTables(spans,number):null;
      const text = spans.filter(item=>!tables?.used.has(item)).map(item=>item.str).join(' ').replace(/\s+/g, ' ').trim();
      if (complexPages && pdf.numPages<=limit && /\b(?:19|20)\d{2}\b/.test(text) &&
          /\b(?:assets|liabilities|revenue|income|equity|profit|activos|pasivos|ingresos|bénéfice|выручка|doanh thu)\b|资产|الإيرادات/iu.test(text) &&
          (text.match(/\d[\d,.]*/g)?.length ?? 0)>=4) complexPages.push(number);
      if (scanPages && !tables?.sections.length && text.replace(/[^\p{L}\p{N}]/gu,'').length<24) scanPages.push(number);
      if (text) sections.push({ section: `Page ${number}`, text: text.slice(0, 6500) });
      if (tables) sections.push(...tables.sections);
      page.cleanup();
    }
    return sections;
  } finally { await task.destroy(); }
}

export async function boundedBytes(response: Response, max: number) {
  if (!response.body || Number(response.headers.get('content-length')) > max) throw new Error('Document unavailable or too large.');
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > max) throw new Error('Document exceeds research limit.');
      parts.push(next.value);
    }
  } finally { await reader.cancel(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}
