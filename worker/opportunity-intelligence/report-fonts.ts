import bidiFactory from 'bidi-js';
import type { ReportFonts } from '../../src/app/shared/avera-report-pdf';

type Glyph = [number,string];
type Forms = Record<string,{isolated?:string;initial?:string;medial?:string;final?:string}>;
const bidi=bidiFactory();
const hex=(n:number,width:number)=>n.toString(16).padStart(width,'0');
const arabic=/[\u0600-\u06ff]/;

function shape(text:string,forms:Forms) {
  if (!arabic.test(text)) return text;
  const chars=Array.from(text);
  const shaped:string[]=[];
  let joined=false;
  for (let i=0;i<chars.length;i++) {
    const c=chars[i];
    if (/\p{M}/u.test(c)) { shaped.push(c); continue; }
    const ligature=c==='ل'?'آأإا'.indexOf(chars[i+1] ?? ' '):-1;
    if (ligature>=0) {
      shaped.push(String.fromCharCode(0xfef5+2*ligature+Number(joined)));
      joined=false;
      i++;
      continue;
    }
    const variants=forms[c];
    let j=i+1;
    while (j<chars.length && /\p{M}/u.test(chars[j])) j++;
    const forward=!!variants?.initial && !!forms[chars[j]]?.final;
    shaped.push(variants?.[joined?(forward?'medial':'final'):(forward?'initial':'isolated')] ?? c);
    joined=forward;
  }
  const line=shaped.join('');
  return bidi.getReorderedString(line,bidi.getEmbeddingLevels(line));
}

/** Read bundled, licensed glyph outlines only. Never send report text to a font service. */
export async function reportFonts(content:string,load:(pack:string)=>Promise<Uint8Array>):Promise<ReportFonts|undefined> {
  const needed=new Set(content.normalize('NFC').match(/[\u0100-\u024f\u0400-\u052f\u0600-\u06ff\u1e00-\u1eff\u2080-\u2089\u3000-\u303f\u4e00-\u9fff\ufe70-\ufefc\uff01-\uff60]/g));
  if (!needed.size) return undefined;
  const packs=new Set<string>();
  for (const c of needed) packs.add(/[\u4e00-\u9fff]/.test(c)?String(c.charCodeAt(0)>>10):'common');
  const glyphs=new Map<string,Glyph>();
  let forms:Forms={};
  for (const pack of packs) {
    const compressed=new Response(await load(pack)).body!;
    const data=await new Response(compressed.pipeThrough(new DecompressionStream('deflate'))).json() as Record<string,Glyph> & {forms?:Forms};
    if (data.forms) forms=data.forms;
    for (const c of needed) if (data[c]) glyphs.set(c,data[c]);
    if (pack==='common') for (let i=0xfe70;i<=0xfefc;i++) {
      const c=String.fromCharCode(i);
      if (data[c]) glyphs.set(c,data[c]);
    }
  }
  const used=new Map<string,number>();
  return {
    visual:text=>shape(text.normalize('NFC'),forms),
    width:c=>glyphs.has(c)?glyphs.get(c)![0]/1000:undefined,
    encode(c) {
      if (!glyphs.has(c)) return null;
      if (!used.has(c)) used.set(c,used.size);
      const index=used.get(c)!;
      return {font:`U${Math.floor(index/255)}`,code:hex(index%255+1,2)};
    },
    objects(base) {
      const objects:string[]=[];
      const add=(body:string)=>{ objects.push(body); return `${base+objects.length} 0 R`; };
      const stream=(body:string)=>add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      const names:string[]=[];
      const chars=[...used.keys()];
      for (let i=0;i<chars.length;i+=255) {
        const group=chars.slice(i,i+255);
        const widths:number[]=[],procs:string[]=[],mapping:string[]=[],codes:string[]=[];
        group.forEach((c,j)=>{
          const [width,path]=glyphs.get(c)!;
          const name=`/g${j+1}`;
          widths.push(width);
          codes.push(name);
          procs.push(`${name} ${stream(`${width} 0 d0\n${path} f`)}`);
          // Glyphs are in visual order. Extractors apply the RTL reversal to the
          // complete run, including the two letters in each lam-alef ligature.
          const original=/[\ufe70-\ufefc]/.test(c)?Array.from(c.normalize('NFKC')).reverse().join(''):c;
          mapping.push(`<${hex(j+1,2)}> <${Array.from(original,ch=>hex(ch.charCodeAt(0),4)).join('')}>`);
        });
        const blocks:string[]=[];
        for (let j=0;j<mapping.length;j+=100) {
          const block=mapping.slice(j,j+100);
          blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`);
        }
        const map=stream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /AveraUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<01> <FF>\nendcodespacerange\n${blocks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`);
        const ref=add(`<< /Type /Font /Subtype /Type3 /FontBBox [-1500 -800 2500 1800] /FontMatrix [0.001 0 0 0.001 0 0]
/CharProcs << ${procs.join(' ')} >> /Encoding << /Type /Encoding /Differences [1 ${codes.join(' ')}] >>
/FirstChar 1 /LastChar ${group.length} /Widths [${widths.join(' ')}] /Resources << >> /ToUnicode ${map} >>`);
        names.push(`/U${i/255} ${ref}`);
      }
      return {objects,resources:names.join(' ')};
    },
  };
}
