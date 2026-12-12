import { boundedBytes } from './document-text';
import { exactCountryCode } from '../../src/app/shared/data/countries';
import { mandate } from './mandates';

const source = 'https://www.greenclimate.fund/access-funding/simplified-approval-process';
const adaptationFund = 'https://www.adaptation-fund.org/apply-funding/';
const sccf = 'https://www.thegef.org/what-we-do/topics/special-climate-change-fund-sccf';
const ldcList = 'https://www.un.org/ohrlls/content/list-ldcs';
const ifc = 'https://www.ifc.org/en/what-we-do/products-and-services/how-to-apply-for-financing';
const blending = 'https://www.ifc.org/en/what-we-do/sector-expertise/blended-finance/how-blended-finance-works';
const miga = 'https://www.miga.org/frequently-asked-questions';
const ebrd = 'https://www.ebrd.com/home/what-we-do/products-and-services/ebrd-project-financing/loans.html';
const ebrdMarkets = 'https://www.ebrd.com/home/what-we-do/where-we-invest.html';

function terms(route:string, type:string, source:string, checks:[string,string,string][]) {
  return checks.map(([id,quote,question])=>({id,source,route,type,quote,question}));
}
const requirements = [
  { id: 'sap-risk', source, route: 'Simplified Approval Process', type: 'Project finance',
    quote: 'Are the environmental and social risks and impacts minimal?',
    question: 'Does a documented safeguards assessment demonstrate minimal risks and impacts?' },
  { id: 'sap-contribution', source, route: 'Simplified Approval Process', type: 'Project finance',
    quote: 'requires a GCF contribution of up to USD 25 million',
    question: 'What GCF contribution does the financing plan require?' },
  { id: 'ppf-access', source, route: 'Project Preparation Facility', type: 'Preparation support',
    quote: 'may seek PPF financial resources to prepare a SAP funding proposal, based on a high potential concept note',
    question: 'Which accredited entity and concept note would support a preparation request?' },
  { id: 'af-access', source: adaptationFund, route: 'Adaptation Fund', type: 'Project finance',
    quote: 'Only institutions accredited by the Adaptation Fund may receive funding for adaptation projects',
    question: 'Which Adaptation Fund accredited entity can document an implementation role?' },
  { id: 'sccf-a-country', source: sccf, route: 'Special Climate Change Fund · Window A', type: 'Adaptation grant',
    quote: 'dedicated support for non-LDC Small Island Developing States',
    question: 'Is the beneficiary country a non-LDC Small Island Developing State with a documented adaptation priority?' },
  { id: 'sccf-b-scale', source: sccf, route: 'Special Climate Change Fund · Window B', type: 'Adaptation technology and innovation',
    quote: 'SCCF Window B helps countries and partners develop, demonstrate, and expand adaptation solutions with potential for wider use and scale',
    question: 'What evidence supports innovation and wider use of the adaptation solution?' },
  ...terms('IFC','Private investment',ifc,[
    ['ifc-country','Be located in a developing country that is a member of IFC','Can the project location and current IFC member-country status be documented?'],
    ['ifc-private','Be in the private sector','What records establish the private-sector structure of the project?'],
    ['ifc-technical','Be technically sound','Which independent feasibility study supports the design?'],
    ['ifc-return','Have good prospects of being profitable','What evidence supports projected profitability under downside scenarios?'],
    ['ifc-local','Benefit the local economy','How would the project benefit the local economy, and how would this be measured?'],
    ['ifc-standards','Be environmentally and socially sound, satisfying our environmental and social standards as well as those of the host country','Which assessment addresses both IFC and host-country environmental and social standards?'],
    ['ifc-intermediary','IFC does not lend directly to micro, small, and medium enterprises or individual entrepreneurs','Does the structure avoid direct IFC lending to individual entrepreneurs and MSMEs, using a documented intermediary where necessary?'],
    ['ifc-instrument','Type of IFC financing (loan, equity, quasi-equity, a combination of financial products, etc.) and amount','Which instrument, amount and sources of capital are supported by the proposed financing plan?'],
  ]),
  ...terms('MIGA','Non-commercial risk cover',miga,[
    ['miga-origin','MIGA insures cross-border investments','Can the investor and host jurisdictions, membership and cross-border capital flows be documented, or does an exception require confirmation?'],
    ['miga-form','Forms of eligible investments include equity interests, shareholder and non-shareholder loans, loan guarantees','What form of investment and investor exposure would the proposed cover protect?'],
    ['miga-risk','MIGA provides insurance against non-commercial risks only','Which specific non-commercial risk is documented separately from credit or insolvency risk?'],
    ['miga-standards',"Projects must support the host country's development goals, comply with MIGA's Policy on Social and Environmental Sustainability and anti-corruption and fraud standards, and also be financially viable",'What records support host-country development alignment, sustainability, integrity and financial viability?'],
  ]),
  ...terms('EBRD','Private-sector loan',ebrd,[
    ['ebrd-size','EBRD loans to private-sector projects usually range between a minimum of €3 million and €250 million','How does the proposed private-sector loan amount in euros compare with the usual range, independently of total project cost?'],
    ['ebrd-pricing','EBRD loans are based on current market rates and are priced competitively','Can cash flows service market-priced debt under stressed conditions?'],
    ['ebrd-security','The EBRD usually requires the companies it finances to secure the loan with project assets','What security could the borrower document, and what exceptions require verification?'],
  ]),
  ...terms('Blended finance','IFC blending principles',blending,[
    ['blend-rationale','blending concessional public with private finance, specifically, the link to market failures','What documented market failure prevents a purely commercial structure?'],
    ['blend-minimum','with concessionality not greater than necessary','What comparison establishes the minimum concessional support needed to mobilise private capital?'],
    ['blend-viability','Impact achieved by each operation should aim to be sustainable and contribute towards commercial viability','What transition plan would sustain commercial viability without ongoing subsidy?'],
    ['blend-distortion','minimizes the risk of market distortion or crowding out private finance','What evidence rules out displacement of private finance or undue market distortion?'],
  ]),
  ...terms('World Bank IBRD','Sovereign borrowing',mandate('World Bank IBRD').source!,[
    ['ibrd-borrower','to governments at the national and subnational levels','Which public entity is authorised to borrow and service the debt?'],
    ['ibrd-country','In addition to middle-income countries, IBRD lends to creditworthy poorer countries that are also eligible for IDA support','What is the current country lending classification and borrowing capacity?'],
  ]),
  ...terms('World Bank IDA','Sovereign borrowing',mandate('World Bank IDA').source!,[
    ['ida-window','supporting low-income countries by providing grants and concessional loans','Confirm the current country allocation, borrower and grant or credit terms.'],
  ]),
  ...terms('Climate Investment Funds','Concessional finance',mandate('Climate Investment Funds').source!,[
    ['cif-access','working exclusively through six AAA-rated multilateral development banks','Which participating MDB and approved country investment plan would cover the activity?'],
    ['cif-terms','CIF provides highly concessional funding, including grants, and emphasizes co-financing','What co-financing and concessionality justification are documented?'],
  ]),
  ...['Asian Development Bank','Asian Development Bank / sovereign'].flatMap((route,i)=>terms(route,
    i?'Sovereign loan':'Non-sovereign finance',mandate(route).source!,[
      [`adb-${i}-country`,'ADB supports projects in developing member countries that create economic and development impact',
        'Is the country currently open for operations, and what measurable development impact is expected?'],
      [`adb-${i}-channel`,'delivered through both public and private sector operations',i?
        'Which public borrower has authority and debt headroom?':'Which enterprise or non-sovereign borrower can demonstrate repayment capacity?'],
    ])),
  ...['EIB','EIB / sovereign'].flatMap((route,i)=>terms(route,i?'Public loan':'Private loan',mandate(route).source!,[
    [`eib-${i}-access`,'We lend to the public and private sectors',i?'Which public borrower and geographic mandate apply?':'What company or intermediary can document access to a current facility?'],
    [`eib-${i}-cost`,'We typically cover up to 50% of a project’s total cost with loans starting at €25 million and even lower amounts in some cases','What loan size and co-finance are supported, and does an exception require confirmation?'],
  ])),
];
export function routeTerms(route:string) { return requirements.find(item=>item.route===route); }
export const officialRoutes = new Set(requirements.map(item=>item.route));

async function publicPage(url: string) {
  try {
    const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10000) });
    if (!response.ok || (response.url && new URL(response.url).origin!==new URL(url).origin)) return '';
    return new TextDecoder().decode(await boundedBytes(response, 2 * 1024 * 1024))
      .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ');
  } catch { return ''; }
}

export async function researchFunding(concepts: { id: string; title: string }[], country?: string | null) {
  const checked_at = new Date().toISOString();
  const criteria: typeof requirements = [];
  const gaps: string[] = [];
  let listedCountry: string | undefined;
  let ebrdCountry: string | undefined;
  if (concepts.length) {
    const urls = [...new Set(requirements.map(item => item.source))];
    if (country) urls.push(ldcList,ebrdMarkets);
    const checks = await Promise.all(urls.map(async source => {
      const html = await publicPage(source);
      if (source===ebrdMarkets) {
        const list = html.match(/<div\b[^>]*class="country-finder__country-list"[^>]*>([\s\S]*?)<\/ul>/i);
        for (const match of (list?.[1] ?? '').matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
          const name = match[1].match(/<a\b[^>]*href="[^"]*\/where-we-invest\/[^"]+"[^>]*>([^<]+)<\/a>/i)?.[1].trim();
          // A status marker may indicate a prospective, restricted or legacy market.
          if (name && !match[1].includes('status-color') && exactCountryCode(name)===country) ebrdCountry=name;
        }
      }
      if (source === ldcList) {
        const list = html.match(/<(ol|ul)\b[^>]*class=["'][^"']*\bcountry-list\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i);
        for (const match of (list?.[2] ?? '').matchAll(/<li\b[^>]*>\s*<a\b[^>]*>([^<>]+)<\/a>/gi)) {
          if (exactCountryCode(match[1].trim()) === country) listedCountry = match[1].trim();
        }
        if (!list) gaps.push('UN least developed country list unavailable or unreadable; geographic status unverified.');
      }
      return { source, text: html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&#39;|&apos;/gi,"'").replace(/&euro;|&#8364;/gi,'€').replace(/\s+/g, ' ') };
    }));
    for (const criterion of requirements) {
      const page = checks.find(result => result.source === criterion.source);
      if (page?.text.includes(criterion.quote)) criteria.push(criterion);
      else gaps.push(`${criterion.route}: published criterion requires re-verification. ${criterion.question}`);
    }
    if (criteria.some(c=>c.route==='EBRD')) {
      if (ebrdCountry) criteria.push({id:'ebrd-country',route:'EBRD',source:ebrdMarkets,type:'Private-sector loan',
        quote:ebrdCountry,question:'Does the current country strategy cover this project location and operation?'});
      else gaps.push('EBRD: current investment status for the target market could not be verified. Check the country strategy before further screening.');
    }
  } else gaps.push('No supported concept to screen for financing.');
  return { checked_at, source, criteria, gaps, matrix: concepts.flatMap(concept =>
    [...new Set(criteria.map(c => c.route))].map(route => {
      const terms = criteria.filter(c => c.route === route);
      const exclusion = listedCountry && terms.some(c => c.id === 'sccf-a-country') ?
        { criterion_id: 'sccf-a-country', quote: listedCountry, source: ldcList,
          reason: 'The target country is listed by the UN as a least developed country; Window A targets non-LDC small island developing states.' } : null;
      return { concept_id: concept.id, title: concept.title, route, fit: exclusion ? 'Excluded for target country' : 'Unknown',
        purpose:terms[0].type, complementary_only:['MIGA','Blended finance','Project Preparation Facility'].includes(route),
        exclusion, complete_terms: terms.length === requirements.filter(c => c.route === route).length + (route==='EBRD'?1:0),
        questions: terms.map(c => c.question) };
    })) };
}
