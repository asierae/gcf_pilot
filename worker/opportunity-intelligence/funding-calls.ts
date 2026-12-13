import type { ResearchOutput } from '../../src/app/models/opportunity-review';

type Call=NonNullable<NonNullable<ResearchOutput['funding']>['calls']>[number];
export const ikiRoute='International Climate Initiative (IKI)';
const programme='https://iki-small-grants.de/funding/';
const page=(size:string)=>`https://www.international-climate-initiative.com/en/find-funding/${size}-grants/${size}-grants-2026/`;
// Each instant is tied to a specific published sentence. CET = UTC+1 at all
// three deadlines. A changed sentence invalidates the date instead of rolling it forward.
const calls:{size:string; start?:string; end:string; dates:string; checks:[string,string,string?][]}[]=[
  {size:'Small',start:'2026-11-15',end:'2027-01-08T22:59:00Z',
    dates:'The call for proposals is open from 15 November 2026 to 8 January 2027 (23:59 CET).',
    checks:[
      ['Applicant and revenue','The international call for proposals addresses local organisations based in ODA-eligible countries with an average annual revenue of between EUR 60,000 and EUR 500,000.',programme],
      ['Eligibility stage','IKI Small Grants conducts an assessment of the eligibility criteria before inviting applicants to complete the project proposal.',programme],
      ['Invitation only','Only organisations that qualified eligible are invited to submit their project proposals with details of the project idea and budget.',programme],
      ['Second stage','Project proposals have to be submitted by 16 March 2027 and must meet the criteria outlined in the Funding Information below.',programme],
      ['Revenue ceiling','the requested funding volume must not exceed the average annual revenue of the implementing organisation over the past three years.',programme],
      ['Geographic restriction','No multi-country projects can be funded.',programme],
      ['Funding and duration','Projects with a funding volume of between EUR 60,000 and EUR 200,000 and a duration of one to two years are eligible for funding.'],
      ['Duration exception','In exceptional cases, durations of up to three years can be acceptable if justified appropriately.',programme],
      ['Start','Projects should be scheduled to start in the second quarter of 2028 or later.'],
      ['Theme','Thematic focus: Nature-based solutions'],
      ['Restriction','Applications from organisations as well as projects proposing private sector solutions are welcome – provided they are non-profit and contribute to the objectives of IKI Small Grants.'],
    ]},
  {size:'Medium',start:'2026-10-13',end:'2027-01-12T10:59:00Z',
    dates:'The ideas competition (call) opens on 13 October 2026 and closes on 12 January 2027 at 11.59 am (CET)',
    checks:[
      ['Lead and partners','civil society organisations, academic institutions and not-for-profit organisations based in Germany that wish to implement innovative projects on climate protection and the conservation of biodiversity in collaboration with local partner organisations in the Global South.'],
      ['Budget and duration','Funding will be provided for projects with a budget of between 300,000 and 800,000 euros and a duration of two to three years.'],
      ['Geography','The projects will be implemented in collaboration with partner organisations in one or two implementing countries.'],
      ['First theme','Green skills for local climate action'],
      ['Second theme','Future proof coasts: digital and practical solutions for marine ecosystems'],
    ]},
  {size:'Large',end:'2027-02-09T13:00:00Z',
    dates:"The deadline for submitting project outlines for this year's ideas competition is 09 February 2027, 2:00pm (CET).",
    checks:[
      ['Applicants','Participation in the ideas competition of the ILG Call is open to both international and German grant recipients as well as contractors in the form of German federal implementing organisations.'],
      ['Outline','To take part, interested implementing organisations are invited to submit a project outline responding to one of the 9 thematic and country priorities listed below.'],
      ['Funding','The funding volume provided by the IKI can range from 7 to 15 million euros per project, depending on the thematic and country priority.'],
    ]},
];
export const callPages=[programme,...calls.map(c=>page(c.size.toLowerCase()))];

export function verifyCalls(pages:Map<string,string>,checked_at:string):Call[] {
  return calls.map(c=>{
    const source=page(c.size.toLowerCase());
    const planned=[{label:'Submission dates',quote:c.dates,source},
      ...c.checks.map(([label,quote,url])=>({label,quote,source:url ?? source}))];
    const evidence=planned.filter(e=>pages.get(e.source)?.includes(e.quote));
    const outstanding=planned.filter(e=>!evidence.includes(e)).map(e=>e.label);
    const sources=[...new Set(planned.map(e=>e.source))];
    if(sources.some(url=>/\b(?:call (?:has been |is )?(?:cancelled|suspended|closed)|deadline (?:has been |is )?extended|applications? (?:are )?closed|no longer accepting)\b/i.test(pages.get(url) ?? '')))
      outstanding.push('Check for a closure, suspension or amendment');
    const deadline=outstanding.length ? null : c.end;
    const status:Call['status']=!deadline ? 'unverified' : Date.parse(checked_at)>=Date.parse(deadline) ? 'past deadline' :
      !c.start ? 'deadline only' : checked_at.slice(0,10)<c.start ? 'before opening' : 'within published dates';
    return {route:ikiRoute,title:`IKI ${c.size} Grants 2026`,checked_at,sources,status,deadline,evidence,outstanding};
  });
}
