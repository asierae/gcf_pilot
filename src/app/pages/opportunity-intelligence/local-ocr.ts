import { getDocument } from 'unpdf/pdfjs';
import Tesseract from 'tesseract.js';
import type { LocalReading } from '../../models/opportunity-intake';
import { scanColumns } from './scan-columns';

/** Everything, including worker code and language data, is served from this origin. */
export async function readScans(files:{id:string;pdf:Blob}[],language:string,progress:(value:string)=>void,
  cancelled:()=>boolean):Promise<LocalReading[]> {
  const readings:LocalReading[]=[];
  const root=new URL('/ocr/',location.origin).href;
  let engine:Tesseract.Worker|undefined;
  let attempted=0;
  try {
    for (const {id,pdf} of files) {
      if (attempted>=4 || cancelled()) break;
      const task=getDocument({data:new Uint8Array(await pdf.arrayBuffer()),useWorkerFetch:false,maxImageSize:16_000_000});
      try {
        const doc=await task.promise;
        for (let page=1;page<=Math.min(doc.numPages,4) && attempted<4 && !cancelled();page++) {
          const sheet=await doc.getPage(page);
          const content=await sheet.getTextContent();
          const text=content.items.map(s=>'str' in s?s.str:'').join('');
          if (text.replace(/[^\p{L}\p{N}]/gu,'').length>=24) { sheet.cleanup(); continue; }
          attempted++;
          progress(`Reading page ${page} on this device · ${attempted} of up to 4`);
          engine ??= await Tesseract.createWorker(language,Tesseract.OEM.LSTM_ONLY,{
            workerPath:root+'worker.min.js',corePath:root,workerBlobURL:false,
            langPath:`${root}lang/${language}/4.0.0_best_int`,cacheMethod:'none',
          });
          const bounds=sheet.getViewport({scale:1});
          const viewport=sheet.getViewport({scale:Math.min(3,2400/Math.max(bounds.width,bounds.height))});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);
          canvas.height=Math.ceil(viewport.height);
          try {
            await sheet.render({canvas,viewport}).promise;
            const {data}=await engine.recognize(canvas,{}, {text:true,blocks:true});
            const words=data.blocks?.flatMap(block=>block.paragraphs.flatMap(p=>p.lines.flatMap(line=>line.words))) ?? [];
            const excerpt=scanColumns(words) ?? data.text.trim().slice(0,1600);
            if (excerpt) readings.push({id,page,excerpt});
          } finally {
            canvas.width=canvas.height=0;
            sheet.cleanup();
          }
        }
      } finally { await task.destroy(); }
    }
    return readings;
  } finally { await engine?.terminate(); }
}
