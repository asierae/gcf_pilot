import type { Word } from 'tesseract.js';

type Token = Pick<Word,'bbox'|'text'|'confidence'>;
const centre=(word:Token)=>(word.bbox.x0+word.bbox.x1)/2;
const middle=(word:Token)=>(word.bbox.y0+word.bbox.y1)/2;
const height=(word:Token)=>word.bbox.y1-word.bbox.y0;
const year=/^(?:FY)?(?:19|20)\d{2}$/i;
const yearKey=(word:Token)=>word.text.replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replace(/^FY/i,'');
const amount=/^(?:[−-]?\p{Nd}[\p{Nd}.,٫٬]*|\(\p{Nd}[\p{Nd}.,٫٬]*\)|[-–—])$/u;
const notes=/^(?:notes?|notas?|примечание|附注|إيضاح|thuyết minh)$/iu;

/** Reconstruct independently aligned tables for human review, never for scoring.
 * Keep the original reading if neighbouring columns or labels are unclear. */
export function scanColumns(words:Token[]):string|null {
  if(words.length<5 || words.length>1000) return null;
  const rows:Token[][]=[];
  for(const word of words.filter(w=>w.text.trim()).sort((a,b)=>middle(a)-middle(b))) {
    const row=rows.at(-1);
    if(row && Math.abs(middle(word)-middle(row[0]))<=.45*Math.max(height(word),height(row[0]))) row.push(word);
    else rows.push([word]);
  }
  for(const row of rows) row.sort((a,b)=>centre(a)-centre(b));
  const bands=rows.flatMap((row,i)=>row.filter(w=>year.test(yearKey(w))).length>=2?[i]:[]);
  if(!bands.length || bands.length>4) return null;
  const lines=rows.slice(0,bands[0]).map(row=>row.map(w=>w.text).join(' '));
  for(const [i,start] of bands.entries()) {
    const table=readBand(rows.slice(start,bands[i+1]));
    if(!table) return null;
    lines.push(...table);
  }
  const result=lines.join('\n');
  return result.length<=1600 ? result : null;
}

function readBand([band,...rows]:Token[][]):string[]|null {
  const columns=band.filter(w=>year.test(yearKey(w)));
  const years=columns.map(w=>w.text);
  if(columns.length>6 || new Set(columns.map(yearKey)).size!==columns.length || columns.some(w=>w.confidence<80) ||
      band.slice(-columns.length).some((w,i)=>w!==columns[i])) return null;
  const caption=band.slice(0,-columns.length);
  const note=caption.at(-1);
  if(note && notes.test(note.text)) {
    if(note.confidence<80) return null;
    columns.unshift(note);
    years.unshift(note.text);
    caption.pop();
  }
  const spacing=Math.min(...columns.slice(1).map((w,i)=>centre(w)-centre(columns[i])));
  if(spacing<Math.max(...columns.map(w=>w.bbox.x1-w.bbox.x0))*1.3) return null;
  const lines=[ [caption.map(w=>w.text).join(' '),...years].join(' | ') ];
  let count=0;
  for(const row of rows) {
    const start=row.findIndex(w=>centre(w)>centre(columns[0])-spacing*.4);
    if(start<1 || !row.slice(start).some(w=>amount.test(w.text))) {
      lines.push(row.map(w=>w.text).join(' '));
      continue;
    }
    const cells=columns.map(()=> '');
    const label=row.slice(0,start);
    if(label.some(w=>amount.test(w.text) || w.confidence<65)) return null;
    for(const word of row.slice(start)) {
      const index=columns.findIndex(w=>Math.abs(centre(w)-centre(word))<spacing*.35);
      const valid=index===0 && columns[0]===note ? /^\p{Nd}{1,3}(?:\([a-z]\))?$/iu.test(word.text) : amount.test(word.text);
      if(index<0 || cells[index] || !valid || word.confidence<75) return null;
      cells[index]=word.text;
    }
    lines.push([label.map(w=>w.text).join(' '),...cells.map(v=>v||'[blank]')].join(' | '));
    count++;
  }
  return count ? lines : null;
}
