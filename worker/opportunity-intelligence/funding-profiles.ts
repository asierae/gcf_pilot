import { africa, americas } from './mandates';

// Source fragments are search keys, not evidence. Only a fresh match on the
// specified public page can enter a research snapshot. Topics are soft signals.
type Check = [quote:string, question:string];
interface Profile {
  id:string; route:string; category?:string; operation:string; instrument:string; page:string;
  mode:'finance'|'partner'|'context'|'restricted';
  checks:Check[]; topics?:string[]; countries?:string[];
}
const energy='Energy and efficiency', infrastructure='Cities and infrastructure', water='Water and resilience';
const nature='Nature and ecosystems', agriculture='Agriculture and food systems', finance='Financial systems and SMEs';
const eu='international-partnerships.ec.europa.eu/';
const gcf='www.greenclimate.fund/partners/accredited-entities/';
const regional='Regional development finance', cooperation='International cooperation', grants='Philanthropy';
const un='UN and technical partners', projects='Infrastructure development';

export const additions:(Profile & {category:string})[]=[
  {id:'gateway',route:'EU Global Gateway',category:cooperation,operation:'Investment framework',instrument:'Team Europe partnership',
    mode:'context',topics:[energy,infrastructure],page:eu+'policies/global-gateway_en',checks:[
      ['smart, clean and secure connections in digital, energy and transport','Which country investment priority and live implementing programme cover this sector?'],
      ['the EU, its Member States and their financial and development institutions','Identify the implementing institution and actual facility. The strategy is not a direct application window.']]},
  {id:'efsd',route:'European Fund for Sustainable Development Plus (EFSD+)',category:cooperation,operation:'Intermediated risk sharing',instrument:'Guarantee or blending',
    mode:'partner',topics:[finance,infrastructure],page:eu+'funding-and-technical-assistance/funding-instruments/european-fund-sustainable-development-plus_en',checks:[
      ['The EFSD+ Guarantee is deployed via a range of eligible development finance institutions','Which implementation partner has an active guarantee covering this country and counterparty?'],
      ['Where projects have a public value-added that is not monetarised and that guarantees cannot address, the EU will use EFSD+ blending facilities','What public benefit cannot be monetised or addressed by a guarantee alone?']]},
  {id:'iki',route:'International Climate Initiative (IKI)',category:cooperation,operation:'Competitive calls',instrument:'Grant-dependent structures',
    mode:'finance',topics:[nature,energy],page:'www.international-climate-initiative.com/en/find-funding/',checks:[
      ['IKI Large Grants, IKI Medium Grants, IKI Small Grants','Check the current call, deadline, lead applicant, consortium and co-financing requirements for the selected grant size.'],
      ['With IKI Invest and IKI Strategic Action the IKI also makes use of non-competitive selection procedures','Do not assume targeted selection procedures accept open applications. Which published call applies?']]},
  {id:'ndf',route:'Nordic Development Fund (NDF)',category:cooperation,operation:'Concessional finance',instrument:'Grants, loans or equity',
    mode:'finance',page:'www.ndf.int/what-we-finance/our-financing/flexible-financing.html',checks:[
      ['Our financing is provided on concessionary terms in the form of grants, loans and equity','Which partner, country strategy and concessional instrument apply to this transaction?'],
      ['careful consideration is taken not to distort the market conditions, in particular as concerns private sector projects','How is market distortion avoided and additionality demonstrated?']]},
  {id:'nib',route:'Nordic Investment Bank (NIB)',category:regional,operation:'Project lending',instrument:'Long-term loan',
    mode:'finance',topics:[infrastructure,energy],page:'www.nib.int/financing/lending-products',checks:[
      ['We also finance investments outside of the Nordic-Baltic region','For a non-member borrower, which country arrangements permit lending?'],
      ['The financing aims to strengthen competitiveness, sustainability and resilience of the Nordic-Baltic region','What measurable Nordic-Baltic benefit does the project provide?'],
      ['We normally finance up to 50% of the project cost','Document the remaining funding and any exception to the usual share.'],
      ['Our loan amounts start from EUR 10 million','Compare the loan request, not the total investment, against the published starting amount.'],
      ['Our borrowers can choose between most convertible currencies to match their investment costs','Check availability of the requested currency and any residual currency mismatch.']]},
  {id:'opec',route:'OPEC Fund for International Development',category:cooperation,operation:'Private sector',instrument:'Enterprise or trade finance',
    mode:'finance',topics:[finance,agriculture,energy],page:'opecfund.org/what-we-do/private-sector',checks:[
      ['Operations support commercially-run enterprises and financial institutions','Verify commercial operations, development impact and current partner-country access.'],
      ['The OPEC Fund provides non-sovereign trade finance to support essential imports, facilitate exports and strengthen supply chains','Distinguish trade exposure and tenor from long-term project borrowing.']]},
  {id:'ifad',route:'International Fund for Agricultural Development (IFAD)',category:un,operation:'Rural development partner',instrument:'Programme partnership',
    mode:'partner',topics:[agriculture,water],page:gcf+'ifad',checks:[
      ['Its projects and programmes are carried out in remote and environmentally fragile locations','Confirm the country programme, environmental vulnerability and government counterpart.'],
      ['The IFAD assists vulnerable groups such as smallholder farmers','Which smallholders and rural livelihoods are documented? Verify the specific financing window separately.']]},
  {id:'undp',route:'United Nations Development Programme (UNDP)',category:un,operation:'Technical assistance',instrument:'Climate finance planning',
    mode:'partner',topics:[finance],page:'climatepromise.undp.org/what-we-do/areas-of-work/climate-finance',checks:[
      ['Under the Climate Promise, UNDP helps countries make the most out of existing national finance','Which national climate target and country programme would sponsor the assistance?'],
      ['to set up innovative forms of finance, such as green bonds','Identify the issuer and readiness gaps; advisory support does not fund the bond.']]},
  {id:'unep',route:'United Nations Environment Programme (UNEP)',category:un,operation:'Technical assistance',instrument:'Ecosystem and readiness support',
    mode:'partner',topics:[nature,energy,water],page:gcf+'unep',checks:[
      ['ecosystem-based adaptation in order to reduce human vulnerability','Which ecosystem services and vulnerability baseline support the intervention?'],
      ['developing climate finance readiness and capacity-building','Confirm the country counterpart, work programme and capacity gap.']]},
  {id:'unido',route:'United Nations Industrial Development Organization (UNIDO)',category:un,operation:'Technical assistance',instrument:'Industrial implementation partner',
    mode:'partner',topics:[energy,water,finance],page:'www.thegef.org/partners/gef-agencies',checks:[
      ['industrial energy efficiency, renewable energy services, water management, chemicals management','Identify the industrial baseline, GEF focal area and implementing arrangement.'],
      ['UNIDO also has extensive knowledge of small and medium enterprises (SMEs) in developing and transition economy countries','Which firms and technical barriers are documented? Verify programme access separately.']]},
  {id:'fao',route:'Food and Agriculture Organization (FAO)',category:un,operation:'Technical assistance',instrument:'Agrifood implementation partner',
    mode:'partner',topics:[agriculture,nature],page:'www.fao.org/gcf/en/',checks:[
      ["FAO and the Green Climate Fund ( GCF ) accelerate countries' access to climate finance",'Confirm national ownership and the specific FAO implementation role, not a direct loan.'],
      ['strengthen food security, improve rural livelihoods, restore ecosystems and build sustainable and climate-resilient agrifood systems','What food security, ecosystem and livelihood outcomes can be measured?']]},
  {id:'gggi',route:'Global Green Growth Institute (GGGI)',category:cooperation,operation:'Technical assistance',instrument:'Green growth advisory',
    mode:'partner',topics:[finance],page:'gggi.org/project/global-green-bond-initiative/',checks:[
      ['providing technical assistance to green bond issuers in emerging markets and developing economies','Confirm the active Green Bond Initiative country programme, issuer and green bond framework.'],
      ['crowding in private investors through a dedicated de-risked fund','Separate issuer assistance from any anchor investment. Verify independent fund terms.']]},
  {id:'gif',route:'Global Infrastructure Facility (GIF)',category:projects,operation:'Technical assistance',instrument:'Project preparation',
    mode:'partner',topics:[infrastructure,water,energy],page:'www.globalinfrafacility.org/what-we-do',checks:[
      ['providing funding and advisory technical support to governments and multilateral development banks','Identify the government sponsor and participating technical partner.'],
      ['select, design, structure, and bring to market sustainable, quality bankable infrastructure projects','Which preparation stage, procurement strategy and private participation model need support?']]},
  {id:'pidg',route:'Private Infrastructure Development Group (PIDG)',category:projects,operation:'Infrastructure development',instrument:'Development, debt or credit enhancement',
    mode:'finance',topics:[infrastructure,water,energy],page:'pidg.org/our-solutions/',checks:[
      ['At PIDG, we de-risk projects financially through technical assistance, project development, debt, and credit solutions','Which PIDG vehicle covers the geography and project stage? Avoid double counting EAAIF.'],
      ['Credit enhancement facilities established to mobilise local capital into businesses','Identify local financing constraints and the specific risk to be shared.']]},
  {id:'eaaif',route:'Emerging Africa & Asia Infrastructure Fund (EAAIF)',category:projects,operation:'Infrastructure lending',instrument:'Commercial debt',
    mode:'finance',topics:[infrastructure,water,energy],page:'eaaif.com/what-we-do/',checks:[
      ['infrastructure projects across Africa, the Levant, and South- and Southeast Asia','Verify the specific country mandate and infrastructure sector, not just the region.'],
      ['project and corporate finance loans as well as anchor investments in local currency and benchmark bond issuances','Which borrower, revenue currency, debt service and local financing constraints are documented?'],
      ['tailoring tenors up to 15 to 20 years to match long-term infrastructure assets','Check proposed amortisation against asset life and available local finance. The maximum is not an offer.'],
      ['The projects we support must be commercially sound and deliver significant, measurable and sustainable socio-economic impact, while prioritising health, safety and ESG performance','Verify commercial viability, safeguards and measurable development outcomes.']]},
  {id:'idbi',route:'IDB Invest',category:regional,operation:'Private sector',instrument:'Loans, bonds or guarantees',
    mode:'finance',countries:americas,topics:[finance,infrastructure],page:'idbinvest.org/en/solutions',checks:[
      ['we can structure loans and bonds to expand the pool of funds available for investment in the private sector','Verify the borrowing member country and private obligor separately from sovereign IDB lending.'],
      ['By providing bridge loans, partial credit guarantees and other products, we strengthen companies’ ability to issue debt securities','Which credit enhancement and issuance plan are supported by the balance sheet?']]},
  {id:'cabei',route:'Central American Bank for Economic Integration (CABEI / BCIE)',category:regional,operation:'Regional development',instrument:'Public or private finance',
    mode:'finance',topics:[infrastructure,water],page:gcf+'cabei',checks:[
      ['promoting economic integration and balanced economic and social development in Central America','Document country access and regional integration benefits.'],
      ['CABEI provides financing to both the public and private sectors','Verify the borrower, any sovereign guarantee and the applicable loan or intermediary facility.']]},
  {id:'cdb',route:'Caribbean Development Bank (CDB)',category:regional,operation:'Regional development',instrument:'Borrowing member finance',
    mode:'finance',countries:'AI AG BB BZ VG KY DM GD GY HT JM MS KN LC VC SR BS TT TC'.split(' '),page:'www.caribank.org/countries-and-members/borrowing-members',checks:[
      ['borrowing member countries, are allowed to borrow funds from the Bank','Verify borrowing membership, public authority, debt limits and current country strategy.'],
      ['Anguilla Antigua and Barbuda Barbados Belize British Virgin Islands Cayman Islands Dominica Grenada Guyana Haiti Jamaica Montserrat Saint Kitts and Nevis Saint Lucia Saint Vincent and the Grenadines Suriname The Bahamas Trinidad and Tobago Turks and Caicos Islands','Confirm the listed territory and a specific product for the proposed borrower.']]},
  {id:'boad',route:'West African Development Bank (BOAD)',category:regional,operation:'Regional development',instrument:'Loan, equity or guarantee',
    mode:'finance',countries:'BJ BF CI GW ML NE SN TG'.split(' '),page:gcf+'boad',checks:[
      ['mandate to promote development in West Africa and foster economic integration within the subregion','Verify current WAEMU membership and country operating restrictions.'],
      ['providing funding through equity investments, loans, guarantees','Verify the project vehicle, instrument, repayment source and guarantee conditions.']]},
  {id:'afc',route:'Africa Finance Corporation (AFC)',category:projects,operation:'Principal investment',instrument:'Debt or equity',
    mode:'finance',countries:africa,topics:[energy,infrastructure],page:'www.africafc.org/our-approach/the-solutions-we-deliver/principal-investing',checks:[
      ['Project Development Equity and Loans Equity Quasi-Equity Mezzanine and Subordinated Debt Senior Debt','Document sponsor equity, development stage and the proposed seniority of each tranche.'],
      ['We deploy multiple products in transactions where such solutions accelerate closure, deliver superior returns and optimise the financing structure','What closing constraints, returns and risk allocation justify the structure?']]},
  {id:'africa50',route:'Africa50',category:projects,operation:'Infrastructure investment',instrument:'Equity',
    mode:'finance',countries:africa,topics:[energy,infrastructure],page:'www.africa50.com/our-funds/focus-sectors-criteria/',checks:[
      ['Be predominantly private sector or undertaken under a public private partnership framework (PPP)','Is the sponsor private or operating through a documented PPP?'],
      ['Be mid-to-large scale, generally with a project value over $100 million. Smaller projects may be considered exceptionally on a case-by-case basis','Compare total project value, not the equity request, and verify any size exception.'],
      ['Africa50 only takes strategic minority stakes in projects, principally equity or quasi-equity','Can the proposed ownership and governance accommodate a minority stake?']]},
  {id:'rockefeller',route:'Rockefeller Foundation',category:grants,operation:'Restricted access',instrument:'Grant-dependent structures',
    mode:'restricted',page:'www.rockefellerfoundation.org/our-grants/',checks:[
      ['The Rockefeller Foundation does not accept unsolicited grants proposals','No unsolicited proposals. Verify a documented invitation or specific open programme before considering access.']]},
  {id:'bezos',route:'Bezos Earth Fund',category:grants,operation:'Philanthropic partnership',instrument:'Grant-dependent structures',
    mode:'context',topics:[nature],page:'www.bezosearthfund.org/how-we-work',checks:[
      ['The Bezos Earth Fund deploys grants when and where they can achieve the most good','Verify a named initiative, invitation or open call. Grantmaking does not imply access.'],
      ['the Bezos Earth Fund works closely with our partners in a collaborative role','Identify the programme partner, theory of change and measurable outcomes.']]},
  {id:'cw',route:'ClimateWorks Foundation',category:grants,operation:'Philanthropic partnership',instrument:'Grant-dependent structures',
    mode:'context',topics:[energy,nature],page:'www.climateworks.org/approach/',checks:[
      ['We identify, co-create, and fund bold climate strategies in ways that center people and equity to scale durable, locally led solutions','Which strategy and locally led partner address equity and mitigation?'],
      ['connect global and local efforts; and engage diverse partners','Verify an active grant mechanism and access terms before considering an application.']]},
];

// Retain the identifiers of previously published catalogue entries. A mandate
// description is not interchangeable with borrower-specific product terms.
const existing:Profile[]=[
  {id:'bii',route:'British International Investment',operation:'Private sector',instrument:'Patient capital',mode:'finance',page:'www.bii.co.uk/en/partner-with-us/',checks:[
    ['Our flexible capital solutions span the full range of equity, debt and funds','Verify investment size, instrument, time horizon and expected development impact.'],
    ['We partner with businesses across Africa and Asia to add value beyond capital','Check the current country list, business integrity and ESG requirements.']]},
  {id:'deg',route:'DEG',operation:'Private sector',instrument:'Historical mandate only (2019)',mode:'context',page:'www.kfw.de/About-KfW/Reporting-Portal/Annual-Report/Archiv/2019/DEG/',checks:[
    ['Within KfW Group, DEG (Deutsche Investitions- und Entwicklungsgesellschaft) is responsible for working with private enterprises that invest in developing countries and emerging economies','Historical KfW profile (2019) only. Obtain current DEG country, product and sponsor terms before screening.']]},
  {id:'ebrd-public',route:'EBRD / sovereign',operation:'Sovereign borrowing',instrument:'Public-sector loan process',mode:'context',page:'www.ebrd.com/home/what-we-do/products-and-services/ebrd-project-financing.html',checks:[
    ['Disbursement Handbook for Public-Sector Loans','Verify the specific sovereign programme, current country mandate and borrowing authority.'],
    ['The client repays the loan to the EBRD in accordance with an agreed schedule','Document the proposed debt service schedule and government approvals separately.']]},
  {id:'gcf',route:'Green Climate Fund',operation:'Climate finance',instrument:'Project access',mode:'finance',page:'www.greenclimate.fund/access-funding',checks:[
    ['GCF approved organisations that design and implement GCF financed projects in partnership with countries','Verify an accredited entity, scope, national ownership and no-objection process.'],
    ['A pathway for institutions that are not GCF-accredited to propose and implement a single, specific project','Check current PSAA access and project-specific assessment requirements.']]},
  {id:'gef',route:'Global Environment Facility',operation:'Environmental programme',instrument:'Grant-dependent structures',mode:'finance',topics:[nature,water],page:'www.thegef.org/who-we-are/funding',checks:[
    ['made available to developing countries and countries with economies in transition','Verify country allocation, focal area and environmental convention.'],
    ['The Council-approved funds are transferred through 18 GEF Agencies','Identify the GEF Agency, executing institution and focal point.']]},
  {id:'frld',route:'Fund for Responding to Loss and Damage',operation:'Loss and damage',instrument:'Intermediary fund',mode:'context',page:'www.worldbank.org/en/programs/funding-for-loss-and-damage',checks:[
    ['assisting developing countries that are particularly vulnerable to the adverse effects of climate change','Document the specific losses and verify the current Board-approved access window.'],
    ['The role of the World Bank will be to host the Fund secretariat, and to provide trustee services for the Fund','Do not treat the trustee as the authority approving individual applications.']]},
  {id:'kfw',route:'KfW',operation:'Development cooperation',instrument:'Climate finance',mode:'context',page:gcf+'kfw',checks:[
    ['The climate finance activities of KfW include a range of financial instruments, including grants, loans, equity and guarantees','Verify the bilateral agreement, executing entity and instrument.'],
    ['improving water supply, securing food provision, increasing energy efficiency, employing renewable energies','Check the investment component against current country programming.']]},
  {id:'fmo',route:'FMO',operation:'Private sector',instrument:'Debt or equity',mode:'finance',topics:[finance],page:'www.fmo.nl/products-and-services',checks:[
    ['We offer direct medium and long-term loans at both fixed and variable interest rates and with a repayment grace period where needed','Verify the obligor, pricing basis, tenor and need for a grace period.'],
    ['We arrange syndicated loans to raise larger financing amounts for our clients','Document the funding gap and prospective syndicate; assess equity separately.']]},
  {id:'proparco',route:'Proparco',operation:'Private sector',instrument:'Equity',mode:'finance',topics:[finance],page:'www.proparco.fr/en/customised-investment-solutions-sustainable-impact',checks:[
    ['Proparco invests directly in the equity of companies that are of major importance to local economies','Verify local impact, shareholder rights and exit strategy for direct equity.'],
    ['Proparco invests in general or sector-specific impact investment funds','If indirect, identify the impact fund, mandate and investees.']]},
  {id:'dfc',route:'US DFC',operation:'Private sector',instrument:'Development finance',mode:'finance',page:'www.dfc.gov/what-we-offer/work-with-us/eligibility-checklist',checks:[
    ['DFC supports commercially viable and highly developmental projects in countries most in need of investment','Verify current country restrictions, commercial viability and additional development benefits.'],
    ['a recent, proven record of success in the same or a closely related business as evidenced by financial statements','Obtain management track record and recent financial statements.'],
    ['DFC requires that all the projects it supports respect the environment, worker rights, human rights, and local communities','Check labour protections, community engagement and environmental controls.'],
    ['DFC complements, rather than competes, with private sector lenders and supports projects that have been unable to obtain sufficient support from private lenders','Document financing sought from private lenders and the remaining shortfall.']]},
  {id:'jica',route:'JICA',operation:'Private sector',instrument:'Private Sector Investment Finance',mode:'finance',page:'www.jica.go.jp/english/activities/schemes/finance_co/index.html',checks:[
    ['provides loans, credit guarantees, bond subscriptions and equity finance to private enterprises, financial institutions undertaking projects in developing countries','Verify PSIF counterparty, country and requested product.'],
    ['pursues both financial returns and social and environmental positive outcomes','Check projected returns and independently measurable development outcomes.']]},
  {id:'sida',route:'Sida',operation:'Development cooperation',instrument:'Programme partnership',mode:'context',page:'www.sida.se/en/for-partners',checks:[
    ['As a Sida partner you have an important role in implementing development cooperation','Identify the cooperation strategy and accountable implementing partner.'],
    ['Here you find our current calls for proposals','Obtain the actual call, eligibility rules, budget and closing date.']]},
  {id:'afd',route:'AFD',operation:'Development finance',instrument:'Development cooperation',mode:'finance',page:'www.afd.fr/en/our-financing-solutions',checks:[
    ['support public, private and civil society stakeholders in the implementation of projects with high social and environmental impacts','Verify the sponsor, country strategy and measurable impacts.'],
    ['Our guarantees secure financing to facilitate sustainable investment','Confirm which instrument covers the investment and whether an intermediary is required.']]},
];
const regionalProfiles:[string,string,string,Check,Check][]=[
  ['afdb','African Development Bank',gcf+'afdb',
    ['promoting investment of public and private capital in projects and programmes','Which country strategy and borrower window apply?'],
    ['sustainable transport, renewable energy and energy efficiency, and sustainable land-use systems','Verify sector evidence and country programme alignment.']],
  ['idb','IDB',gcf+'idb',
    ['fostering regional integration and trade in developing countries in the Latin American and Caribbean region','Confirm the borrowing member country and identify the correct IDB Group entity.'],
    ['clean energy, health-care sectors, agricultural development and natural resources management','Check current sector priorities independently of the historical portfolio.']],
  ['caf','CAF',gcf+'caf',
    ['CAF focuses on the promotion of sustainable development and green economies','Verify current country access and green investment criteria.'],
    ['It offers a wide variety of financial products and services, including loans, equity and guarantees','Establish borrower authority and product terms.']],
  ['aiib','AIIB','www.aiib.org/en/about-aiib/index.html',
    ['our investments in infrastructure and other productive sectors seek to foster sustainable economic development','Identify the infrastructure asset and regional economic benefits.'],
    ['Financing Infrastructure for Tomorrow in Asia and beyond','Confirm member status and any required cross-border linkage.']],
  ['isdb','Islamic Development Bank','www.isdb.org/what-we-do',
    ['We build collaborative partnerships between communities and nations, across our 57 member nations','Verify membership and active country programming.'],
    ['We bring together the public and private sectors as well as with civil societies and the development sector through Public Private Partnerships','Verify Sharia structure, ownership and any public obligations.']],
];
for(const [id,name,page,first,second] of regionalProfiles) {
  for(const sovereign of [false,true]) existing.push({
    id:id+(sovereign?'-public':'-private'),route:name+(sovereign?' / sovereign':''),page,
    operation:sovereign?'Sovereign borrowing':'Non-sovereign',instrument:'Regional mandate',mode:'context',checks:[first,second],
  });
}
export const profiles=new Map([...additions,...existing].map(p=>[p.route,p]));
