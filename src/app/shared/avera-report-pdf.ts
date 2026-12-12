/** Shared A4 report layout and PDF writer. Standard Helvetica uses WinAnsi encoding. */
const CHAR_WIDTHS: Record<string, number> = {
  ' ': 0.278, ',': 0.278, '.': 0.278, ':': 0.278, ';': 0.278, '!': 0.278,
  'i': 0.278, 'j': 0.278, 'l': 0.278, 't': 0.278, 'f': 0.278, 'I': 0.278,
  "'": 0.191, '"': 0.333, '(': 0.333, ')': 0.333, '-': 0.333, '/': 0.278,
  'a': 0.556, 'b': 0.556, 'c': 0.5, 'd': 0.556, 'e': 0.556, 'g': 0.556,
  'h': 0.556, 'k': 0.5, 'm': 0.833, 'n': 0.556, 'o': 0.556, 'p': 0.556,
  'q': 0.556, 'r': 0.333, 's': 0.5, 'u': 0.556, 'v': 0.5, 'w': 0.722,
  'x': 0.5, 'y': 0.5, 'z': 0.5,
  'A': 0.667, 'B': 0.667, 'C': 0.722, 'D': 0.722, 'E': 0.667, 'F': 0.611,
  'G': 0.778, 'H': 0.722, 'J': 0.5, 'K': 0.667, 'L': 0.556, 'M': 0.833,
  'N': 0.722, 'O': 0.778, 'P': 0.667, 'Q': 0.778, 'R': 0.722, 'S': 0.667,
  'T': 0.611, 'U': 0.722, 'V': 0.667, 'W': 0.944, 'X': 0.667, 'Y': 0.667,
  'Z': 0.611,
  '0': 0.556, '1': 0.556, '2': 0.556, '3': 0.556, '4': 0.556, '5': 0.556,
  '6': 0.556, '7': 0.556, '8': 0.556, '9': 0.556,
  '&': 0.667, '%': 0.889, '#': 0.556, '+': 0.584, '=': 0.584, '?': 0.556,
};

export interface ReportFonts {
  visual(value:string):string;
  width(c:string):number|undefined;
  encode(c:string):{font:string;code:string}|null;
  objects(base:number):{objects:string[];resources:string};
}

function measure(value: string, size: number, bold: boolean, fonts?:ReportFonts): number {
  const factor = bold ? 1.06 : 1;
  return (
    Array.from(fonts?.visual(value) ?? value).reduce(
      (sum, char) => sum + (fonts?.width(char) ?? CHAR_WIDTHS[char] ?? 0.556),
      0,
    ) *
    size *
    factor
  );
}

const encoder = new TextEncoder();
const NAVY = '0.039 0.094 0.141';
const GOLD = '0.910 0.753 0.416';
const INK = '0.118 0.153 0.208';
const MUTED = '0.396 0.455 0.549';
const LINE = '0.878 0.902 0.929';

function escapeText(value: string): string {
  return value
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2026]/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF€]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/€/g, '\\200')
    .replace(/[\xA0-\xFF]/g, c => '\\' + c.charCodeAt(0).toString(8));
}

export function createAveraReport(title: string, continuation: string, generatedAt: string, footer = '', fonts?:ReportFonts) {
  const textWidth=(value:string,size:number,bold:boolean)=>measure(value,size,bold,fonts);
  const width = 595;
  const height = 842;
  let commands: string[] = [];
  const links = new Map<number,string[]>();

  const rect = (
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
  ): void => {
    commands.push(
      `${color} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`,
    );
  };

  const text = (
    x: number,
    y: number,
    value: string,
    size = 10,
    font: 'F1' | 'F2' | 'F3' = 'F1',
    color = INK,
  ): void => {
    if (fonts && /[^\x00-\xff]/.test(value)) {
      const runs:{name:string;data:string}[]=[];
      for (const c of fonts.visual(value)) {
        const glyph=fonts.encode(c);
        const name=glyph?.font ?? font;
        if (runs.at(-1)?.name!==name) runs.push({name,data:''});
        runs[runs.length-1].data+=glyph?.code ?? c;
      }
      const body=runs.map(({name,data})=>`/${name} ${size} Tf ${name===font?`(${escapeText(data)})`:`<${data}>`} Tj`).join(' ');
      commands.push(`BT ${color} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm ${body} ET`);
      return;
    }
    commands.push(
      `BT ${color} rg /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapeText(value)}) Tj ET`,
    );
  };

  /** Right-align to the page margin instead of letting text overflow. */
  const textRight = (
    xRight: number,
    y: number,
    value: string,
    size = 10,
    font: 'F1' | 'F2' = 'F1',
    color = INK,
  ): void => {
    text(
      xRight - textWidth(value, size, font === 'F2'),
      y,
      value,
      size,
      font,
      color,
    );
  };

  const line = (x1: number, y1: number, x2: number, y2: number): void => {
    commands.push(
      `${LINE} RG 0.7 w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`,
    );
  };

  /**
   * Avera mark (hexagon + "A") drawn as PDF vectors. Geometry and colour match
   * `public/avera-logo.svg`, so no image decoder or extra PDF object is needed.
   */
  const logo = (x: number, yBottom: number, size: number): void => {
    const scale = size / 40;
    const px = (sx: number): number => x + sx * scale;
    const py = (sy: number): number => yBottom + (40 - sy) * scale;
    const stroke = (
      points: [number, number][],
      strokeWidth: number,
      closed = false,
      round = false,
    ): void => {
      const [first, ...rest] = points;
      const cap = round ? 1 : 0;
      commands.push(
        `${GOLD} RG ${cap} J ${cap} j ${(strokeWidth * scale).toFixed(2)} w ${px(first[0]).toFixed(2)} ${py(first[1]).toFixed(2)} m`,
      );
      for (const [sx, sy] of rest) {
        commands.push(`${px(sx).toFixed(2)} ${py(sy).toFixed(2)} l`);
      }
      commands.push(closed ? 'h S' : 'S');
    };
    commands.push('q');
    stroke(
      [
        [20, 3.5],
        [34.5, 12],
        [34.5, 28],
        [20, 36.5],
        [5.5, 28],
        [5.5, 12],
      ],
      1.4,
      true,
    );
    stroke([[20, 11], [20, 29]], 1.5, false, true);
    stroke([[12, 24], [20, 11], [28, 24]], 1.5, false, true);
    commands.push('Q');
  };

  // ── Header ────────────────────────────────────────────
  rect(0, height - 96, width, 96, NAVY);
  rect(0, height - 99, width, 3, GOLD);
  logo(48, height - 56, 38);
  text(100, height - 46, 'AVERA', 22, 'F2', '1 1 1');
  text(100, height - 66, 'CAPITAL ACCESS', 10, 'F1', GOLD);
  textRight(
    width - 48,
    height - 48,
    title,
    11,
    'F2',
    '1 1 1',
  );
  textRight(
    width - 48,
    height - 66,
    'Issued by Avera Capital Access',
    8,
    'F1',
    GOLD,
  );

  let y = height - 132;
  const pages = [commands];
  let runningTitle = '';
  const nextPage = () => {
    commands = [];
    pages.push(commands);
    rect(0, height - 65, width, 65, NAVY);
    logo(48, height - 48, 30);
    text(92, height - 38, `AVERA  /  ${continuation}`, 12, 'F2', '1 1 1');
    y = height - 104;
    if (runningTitle) {
      rect(0, height - 68, width, 3, GOLD);
      text(48, y + 9, runningTitle, 10, 'F2', MUTED);
      line(48, y, width - 48, y);
      y -= 24;
    }
  };
  const ensureSpace = (amount: number) => {
    if (y - amount < 70) nextPage();
    return y;
  };
  const heading = (label: string) => {
    ensureSpace(65);
    y -= 10;
    rect(48, y - 2, 3, 12, GOLD);
    text(58, y, label, 11, 'F2', NAVY);
    y -= 22;
  };
  const wrapRows = (value: string, maxWidth: number) => {
    const rows: string[] = [];
    for (const block of value.trim().split(/\n+/)) {
      let row = '';
      for (let word of block.trim().split(/\s+/)) {
        if (row && textWidth(`${row} ${word}`, 10, false) > maxWidth) {
          rows.push(row);
          row = '';
        }
        if (textWidth(word, 10, false) > maxWidth) {
          let part='';
          for (const char of word) {
            if (part && textWidth(part+char,10,false)>maxWidth) {
              rows.push(part);
              part='';
            }
            part+=char;
          }
          word=part;
        }
        row = row ? `${row} ${word}` : word;
      }
      if (row) rows.push(row);
    }
    return rows;
  };
  const paragraph = (value: string) => {
    for (const block of value.trim().split(/\n+/)) {
      for (const row of wrapRows(block, width - 100)) {
        ensureSpace(15);
        text(48, y, row, 10);
        y -= 15;
      }
      y -= 7;
    }
  };

  // Keep the printable address and the clickable area together, even across pages.
  const reference = (value:string) => {
    const blue = '0.02 0.30 0.62';
    const slate = '0.23 0.32 0.40';
    for (const part of value.split(/(https?:\/\/[^\s<>"\]]+)/gi)) {
      if (!part.trim()) continue;
      let uri = '';
      if (/^https?:\/\//i.test(part)) {
        try {
          const target = new URL(part);
          if (!target.username && !target.password) uri = target.href;
        } catch { /* Leave malformed references as plain text. */ }
      }
      for (const row of wrapRows(uri || part, 477)) {
        ensureSpace(14);
        rect(48,y-4,2,14,LINE);
        text(59,y,row,9,uri ? 'F1' : 'F3',uri ? blue : slate);
        if (uri) {
          const w = textWidth(row,9,false);
          rect(59,y-1.6,w,.5,blue);
          const annotations = links.get(pages.length) ?? [];
          annotations.push(`<< /Type /Annot /Subtype /Link /Rect [59 ${y-3} ${(59+w).toFixed(2)} ${y+9}] /Border [0 0 0] /A << /S /URI /URI (${escapeText(uri)}) >> >>`);
          links.set(pages.length,annotations);
        }
        y -= 14;
      }
    }
    y -= 7;
  };

  function finish(decorate?: (pageNumber:number)=>void) {
    const kids = pages.map((_, i) => `${5 + 2 * i} 0 R`);
    const objects: string[] = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    ];
    pages.forEach((page, i) => {
      commands = page;
      decorate?.(i+1);
      line(48, 49, width - 48, 49);
      text(48, 32, `Avera Capital Access  |  Issued ${generatedAt.slice(0, 10)}${footer}`, 8, 'F1', MUTED);
      textRight(width - 48, 32, `${i + 1} / ${pages.length}`, 8, 'F2', MUTED);
    });
    const embedded=fonts?.objects(objects.length+2*pages.length);
    pages.forEach((page,i)=>{
      const content = page.join('\n');
      const annotations = links.get(i+1);
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >> ${embedded?.resources ?? ''} >> >> ${annotations ? `/Annots [${annotations.join(' ')}]` : ''} /Contents ${6 + 2 * i} 0 R >>`,
        `<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream`,
      );
    });
    if (embedded) objects.push(...embedded.objects);

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [];
    objects.forEach((body, index) => {
      // Streams, strings and embedded outlines are all ASCII.
      offsets.push(pdf.length);
      pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    });

    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets) {
      pdf += `${offset.toString().padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    return encoder.encode(pdf);
  }

  return { width, height, rect, text, textRight, line, nextPage, ensureSpace, heading, paragraph, reference, finish,
    NAVY, GOLD, MUTED, wrapRows, setCursor(position: number) { y = position; },
    setRunningTitle(value: string) { runningTitle = value; }, pageNumber: () => pages.length };
}
