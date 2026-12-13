// Discovery pointers and due-diligence questions, never substitute for a
// retrieved criterion. Country lists screen the ordinary domestic window only.
export const africa='DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW'.split(' ');
const asiaPacific='AF AM AZ BD BT BN KH CN CK FJ GE HK IN ID KZ KI KR KG LA MY MV MH FM MN MM NR NP NU PK PW PG PH WS SG SB LK TW TJ TH TL TO TM TV UZ VU VN'.split(' ');
export const americas='AR BS BB BZ BO BR CL CO CR DO EC SV GT GY HT HN JM MX NI PA PY PE SR TT UY VE'.split(' ');

type Pointer = [source:string, instrument:string, check:string, countries?:string[]];
const directory:Record<string,Pointer>={
  'Green Climate Fund':['www.greenclimate.fund/access-funding','Climate finance','Check the accredited entity or project-specific access route and national no-objection process.'],
  'Global Environment Facility':['www.thegef.org/who-we-are/funding','Environmental grant','Identify the focal area, implementing agency, focal point and current allocation.'],
  'Climate Investment Funds':['www.cif.org/how-we-work','Concessional finance','Confirm a participating MDB, country investment plan and programme window.'],
  'Fund for Responding to Loss and Damage':['www.frld.org/','Loss and damage support','Check the active access window and documented economic or non-economic losses.'],
  'World Bank IBRD':['www.worldbank.org/en/who-we-are/ibrd','Sovereign loan','Verify country borrowing status, government sponsorship and debt capacity.'],
  'World Bank IDA':['ida.worldbank.org/en/about','Concessional credit or grant','Check current IDA classification, national allocation and financing terms.'],
  'African Development Bank':['www.afdb.org/en/countries','Development loan','Confirm regional membership and current country strategy.',africa],
  'Asian Development Bank':['www.adb.org/where-we-work','Development loan','Confirm current developing member operations and partnership strategy.',asiaPacific],
  IDB:['www.iadb.org/en/who-we-are/how-we-are-organized/borrowing-member-countries','Development loan','Confirm borrower country and distinguish IDB Invest from sovereign IDB operations.',americas],
  EBRD:['www.ebrd.com/home/what-we-do/where-we-invest.html','Commercial debt','Verify current investment status, transition impact and repayment capacity.'],
  EIB:['www.eib.org/en/products/loans/index','Project loan','Check direct versus intermediary lending, co-finance and the relevant EIB Global mandate.'],
  AIIB:['www.aiib.org/en/about-aiib/index.html','Infrastructure loan','Document infrastructure benefits, membership and any required regional linkage.'],
  'Islamic Development Bank':['www.isdb.org/isdb-member-countries','Islamic financing','Check membership, transaction structure and Sharia compliance.'],
  CAF:['www.caf.com/','Development loan','Check the country programme and borrower or shareholder requirements.'],
  KfW:['www.kfw-entwicklungsbank.de/','Development cooperation','Confirm bilateral programming and the executing agency.'],
  FMO:['www.fmo.nl/','Private debt or equity','Check target market, sector, sponsor and development impact.'],
  'British International Investment':['www.bii.co.uk/','Private debt or equity','Verify investment geography, additionality and commercial viability.'],
  Proparco:['www.proparco.fr/en','Private debt or equity','Check private sponsor, operating history and development outcomes.'],
  DEG:['www.deginvest.de/','Private debt or equity','Verify the private enterprise, local development impact and risk-sharing terms.'],
  'US DFC':['www.dfc.gov/','Debt, equity or insurance','Check country restrictions and the product-specific development mandate.'],
  JICA:['www.jica.go.jp/english/','Development cooperation','Check the cooperation programme and the government or private investment channel.'],
  AFD:['www.afd.fr/en','Development finance','Confirm the country strategy, borrower mandate and available cooperation window.'],
  Sida:['www.sida.se/en','Grant or guarantee','Check the current cooperation strategy, partner requirements and call dates.'],
};

const local:Record<string,[string,string]>={
  'Regional climate funds':['Regional climate finance','Identify the regional fund, current call and eligible territories.'],
  'Regional banks':['Regional loan','Verify membership, borrower class and current country strategy.'],
  'National climate funds':['Domestic climate finance','Obtain the national fund rules, current allocation and implementing authority.'],
  'National development banks':['Domestic loan','Verify the lending licence, credit policy and on-lending restrictions.'],
  'Sector ministries':['Public budget','Verify the appropriation, budget cycle and procurement authority.'],
  'Subnational programmes':['Local public finance','Check delegated powers, co-finance and local borrowing limits.'],
  'Sovereign green bonds':['Green bond','Check the sovereign issuance framework and eligible expenditure register.'],
  'Commercial loans':['Commercial debt','Document cash flows, collateral and indicative lender terms.'],
  'Impact equity':['Equity','Confirm impact metrics, return expectations and exit options.'],
  'Infrastructure funds':['Project capital','Check asset class, operating stage and concession term.'],
  'Private equity':['Equity','Verify ownership, governance rights and exit strategy.'],
  'Institutional investors':['Long-term capital','Check credit quality, currency, tenor and minimum investment size.'],
  'Guarantees and insurance':['Guarantee','Identify the covered exposure, residual risk and guarantor.'],
  'Philanthropic grants':['Grant-dependent structures','Check the foundation mandate and grant restrictions.'],
  'Catalytic capital':['Risk-bearing capital','Document the market failure, concessionality and mobilisation rationale.'],
};

export function mandate(route:string) {
  const [name,window]=route.split(' / ');
  const entry=directory[name];
  if (!entry) return {instrument:local[name]?.[0],check:local[name]?.[1]};
  const [source,instrument,check,countries]=entry;
  return {source:`https://${source}`,countries,instrument:window && name==='EBRD'?'Public sector loan':instrument,
    check:check+(window?' Verify sovereign authority and debt sustainability.':'')};
}
