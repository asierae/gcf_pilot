import type { FinancialFact } from '../../src/app/models/opportunity-workflow';

const currencies = new Set(Intl.supportedValuesOf('currency'));
const period = /^(?:FY ?)?(?:19|20)\d{2}$/i;
const labels = new Map<string,string>();
// Only equivalent line items share a key. Never treat total assets as liquidity.
for (const names of [
  ['total assets','activo total','total de activos','activos totales','total actif','total de l’actif','итого активы','总资产','资产总计','إجمالي الأصول','tổng tài sản'],
  ['total liabilities','pasivo total','total de pasivos','pasivos totales','total des dettes et obligations','итого обязательства','负债合计','إجمالي الالتزامات','tổng nợ phải trả'],
  ['total equity','patrimonio neto','capitaux propres','собственный капитал','所有者权益合计','إجمالي حقوق الملكية','vốn chủ sở hữu'],
  ['revenue','ingresos','chiffre d’affaires','выручка','营业收入','الإيرادات','doanh thu'],
  ['net profit','beneficio neto','utilidad neta','bénéfice net','чистая прибыль','净利润','صافي الربح','lợi nhuận ròng'],
  ['loan portfolio','cartera de préstamos','portefeuille de prêts','кредитный портфель','贷款组合','محفظة القروض','danh mục cho vay'],
  ['operating expenses','gastos operativos','charges d’exploitation','операционные расходы','营业费用','مصاريف التشغيل','chi phí hoạt động'],
  ['net income'],['annual revenue'],['operating income'],['net assets'],['assets under management'],
  ['loans outstanding'],['gross loan portfolio'],['annual budget'],['shareholders’ equity'],
  ['cash and cash equivalents','efectivo y equivalentes de efectivo','trésorerie et équivalents de trésorerie','денежные средства и их эквиваленты','现金及现金等价物','النقد وما في حكمه','tiền và các khoản tương đương tiền'],
  ['current assets','activo corriente','activos corrientes','actif circulant','оборотные активы','流动资产','الأصول المتداولة','tài sản ngắn hạn'],
  ['current liabilities','pasivo corriente','pasivos corrientes','passif courant','краткосрочные обязательства','流动负债','الخصوم المتداولة','nợ ngắn hạn'],
  ['interest income','ingresos por intereses','produits d’intérêts','процентные доходы','利息收入','إيرادات الفوائد','thu nhập lãi'],
  ['net interest income','ingresos netos por intereses','marge nette d’intérêts','чистый процентный доход','利息净收入','صافي إيرادات الفوائد','thu nhập lãi thuần'],
  ['operating cash flow','flujo de efectivo operativo','flux de trésorerie d’exploitation'],
  ['total debt','deuda total','dette totale'],['customer deposits','depósitos de clientes','dépôts de la clientèle'],
]) for (const name of names) labels.set(name,names[0]);

const scales = new Map<string,number>();
for (const [power,names] of [
  [3,['thousand','thousands','miles','milliers','тыс.','千','ألف','nghìn']],
  [6,['million','millions','millones','млн','百万','مليون','triệu']],
  [9,['billion','billions','milliards','млрд','十亿','مليار','tỷ']],
] as const) for (const name of names) scales.set(name,power);

function clean(value:string) {
  return value.normalize('NFC').trim().replace(/\s+/g,' ').replaceAll("'","’")
    .replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replaceAll('٫','.').replaceAll('٬',',');
}

// Keep decimal amounts as strings, including for balances above Number.MAX_SAFE_INTEGER.
export function decimal(raw:string, scale=0) {
  const [whole,fraction='']=raw.replaceAll(',','').replace(/^-/,'').split('.');
  const digits=whole+fraction.padEnd(scale,'0');
  const point=whole.length+scale;
  const integer=digits.slice(0,point).replace(/^0+(?=\d)/,'');
  const remainder=digits.slice(point).replace(/0+$/,'');
  const value=integer+(remainder?`.${remainder}`:'');
  return raw.startsWith('-') && value!=='0'?`-${value}`:value;
}

function amount(text:string,scale:number) {
  const negative=/^\(.+\)$/.test(text);
  let raw=negative?text.slice(1,-1).trim():text.replace(/^−/,'-');
  if (negative && raw.startsWith('-')) return null;
  // A single separator followed by three digits can indicate either grouping or precision.
  if (/^-?\d{1,3}(?:[.]\d{3})+,\d{1,2}$/.test(raw)) raw=raw.replaceAll('.','');
  if (/^-?\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/.test(raw)) raw=raw.replaceAll(' ','');
  if (/^-?\d+,\d{1,2}$/.test(raw)) raw=raw.replace(',','.');
  if (raw.length>36 || !/^-?(?:\d+(?:\.\d{1,2})?|\d{1,3}(?:,\d{3}){2,}|\d{1,3}(?:,\d{3})+\.\d{1,2})$/.test(raw)) return null;
  return decimal(negative?`-${raw}`:raw,scale);
}

export function labelledAmount(line:string,id:string):FinancialFact|null {
  const match=/^(.+?) ((?:FY ?)?\d{4})\s*[:=]\s*([A-Z]{3}) (.+)$/.exec(clean(line));
  if (!match) return null;
  const [,name,year,currency,raw]=match;
  const metric=labels.get(name.toLowerCase());
  const value=amount(raw,0);
  if (!metric || !period.test(year) || !currencies.has(currency) || value===null) return null;
  return {metric,value,currency,period:year.replace('FY ','FY'),evidence_ids:[id]};
}

function csvCells(line:string,separator:string) {
  const cells:string[]=[];
  let field='',quoted=false;
  for (const ch of line) {
    if (ch==='"') quoted=!quoted;
    if (ch===separator && !quoted) { cells.push(field); field=''; }
    else field+=ch;
  }
  cells.push(field);
  if (quoted || cells.some(c=>c.includes('"') && !/^"[^"]*"$/.test(c.trim()))) return null;
  return cells.map(c=>clean(c.trim().replace(/^"|"$/g,'')));
}

// XLSX samples omit hidden rows and formula results. Keep column addresses even across holes.
function sheetCells(line:string) {
  const cells:string[]=[];
  let number='';
  for (const field of line.split(' | ')) {
    const match=/^([A-L])([1-9]\d*): (.+)$/.exec(field);
    if (!match || (number && match[2]!==number)) return null;
    number=match[2];
    const index=match[1].charCodeAt(0)-65;
    if (index<cells.length) return null;
    cells[index]=clean(match[3]);
  }
  return {cells,number};
}

/** A unit caption can stand alone immediately before an aligned year band. */
export function financialTable(excerpt:string,id:string,format:'csv'|'xlsx'|'pdf') {
  const [header,...lines]=excerpt.split('\n');
  const sample=header.match(/[;,\t]/)?header:lines[0]??'';
  const separator=sample.includes(';')?';':sample.includes('\t')?'\t':',';
  const firstSheet=format==='xlsx'?sheetCells(header):null;
  let columns=format==='xlsx'?firstSheet?.cells:csvCells(header,separator);
  if (!columns?.[0] || columns.length>12) return null;
  let length=header.length;
  let headerRows=1;
  if (!columns.slice(1).some(Boolean) && lines.length) {
    const sheet=format==='xlsx'?sheetCells(lines[0]):null;
    const band=format==='xlsx'?sheet?.cells:csvCells(lines[0],separator);
    if (!band || band.length<2 || band.length>12 ||
        (sheet && Number(sheet.number)!==Number(firstSheet?.number)+1) ||
        (band[0] && !/^(?:metric|year|concepto|año|indicateur|année|年度|год|السنة|năm)$/iu.test(band[0]))) return null;
    columns=[columns[0],...band.slice(1)];
    length+=1+lines.shift()!.length;
    headerRows++;
  }
  if (columns.length<2) return null;
  const caption=columns[0].replace(/^(?:metric|concepto|indicateur|показатель|指标|المؤشر|chỉ tiêu)\s*\((.+)\)$/iu,'$1');
  const reversed=/^(.+?) (?:of |de )?([A-Z]{3})$/.exec(caption);
  const [,currency,scaleName]=reversed ? [caption,reversed[2],reversed[1]] : /^([A-Z]{3})(?: (.+))?$/.exec(caption) ?? [];
  if (!currency || !currencies.has(currency)) return null;
  const scale=scaleName?scales.get(scaleName.toLowerCase()):0;
  // An explicitly labelled notes column is a reference, never a financial amount.
  const firstValue=/^(?:notes?|notas?|примечание|附注|إيضاح|thuyết minh)$/iu.test(columns[1])?2:1;
  const years=Array.from(columns.slice(firstValue),y=>y?.toUpperCase().replace(/^FY /,'FY'));
  const entries:FinancialFact[]=[];
  if (!years.length || scale===undefined || years.some(y=>!y || !period.test(y)) || new Set(years).size!==years.length)
    return {entries,incomplete:true,citation:excerpt.slice(0,length).trimEnd()};
  let incomplete=false;
  for (const [index,line] of lines.entries()) {
    if (!line.trim()) break;
    const sheet=format==='xlsx'?sheetCells(line):null;
    const cells=format==='xlsx'?sheet?.cells:csvCells(line,separator);
    if (!cells?.[0] || cells.length>columns.length || (format==='csv' && cells.length!==columns.length)) {
      incomplete=true;
      break;
    }
    const metric=labels.get(cells[0].toLowerCase());
    if (!metric) { incomplete=true; break; }
    length+=1+line.length;
    if (firstValue===2 && cells[1] && !/^\d{1,3}(?:\.\d{1,3})*(?:[a-z]|\([a-z]\))?$/i.test(cells[1])) {
      incomplete=true;
      continue;
    }
    for (const [i,year] of years.entries()) {
      const column=firstValue+i;
      const value=amount(cells[column] ?? '',scale);
      if (value===null) { incomplete=true; continue; }
      const location=sheet?`${String.fromCharCode(65+column)}${sheet.number}`:`row ${index+headerRows+1}, column ${column+1}`;
      entries.push({metric,value,currency,period:year,evidence_ids:[id],locations:[`${id} · ${location}`]});
    }
  }
  return {entries,incomplete:incomplete || !entries.length,citation:excerpt.slice(0,length).trimEnd()};
}
