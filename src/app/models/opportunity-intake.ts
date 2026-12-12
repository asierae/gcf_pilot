// Canonical field and option names are also used in the versioned research input.
export interface IntakeField {
  key: string;
  label: string;
  kind?: 'long' | 'url' | 'multi' | 'radio';
  options?: string[];
  required?: boolean;
  financial?: boolean;
}

export const financialTypes = ['Commercial bank', 'Development bank', 'Investment fund'];
export const intakeSteps: IntakeField[][] = [
  [
    { key: 'name', label: 'Legal institution name', required: true },
    { key: 'type', label: 'Institution type', required: true, options: [...financialTypes, 'Public institution or ministry', 'Project developer', 'NGO or technical organisation', 'Consultancy or advisory firm', 'Other'] },
    { key: 'country', label: 'Headquarters country', required: true },
    { key: 'website', label: 'Website', kind: 'url' },
    { key: 'mandate', label: 'Mandate and demonstrated experience', kind: 'long' },
    { key: 'instruments', label: 'Instruments currently managed', financial: true, options: ['Not yet confirmed', 'Loans and credit facilities', 'Equity', 'Guarantees', 'Grants', 'Multiple instruments'] },
    { key: 'experience', label: 'Cross-border financing experience', financial: true, options: ['Unknown', 'No documented experience', 'Limited experience', 'Demonstrated experience'] },
  ], [
    { key: 'target', label: 'Target country or region', required: true },
    { key: 'presence', label: 'Current presence in the market', options: ['Not yet confirmed', 'No presence', 'Previous projects', 'Local representative', 'Local subsidiary or licensed operation', 'Established local partners'] },
    { key: 'role', label: 'Preferred institutional role', options: ['Not sure — recommend a role', 'Project sponsor or developer', 'Financier or co-financier', 'Financial intermediary', 'Executing or implementing entity', 'Technical service provider', 'Consortium member'] },
    { key: 'capacity', label: 'Cross-border operating capacity', options: ['Not yet assessed', 'No demonstrated capacity', 'Capacity through local partners', 'Direct demonstrated capacity'] },
    { key: 'size', label: 'Indicative project size', options: ['Unknown', 'Below USD 10m', 'USD 10–50m', 'USD 50–250m', 'Above USD 250m'] },
    { key: 'horizon', label: 'Planning horizon', options: ['Not yet determined', '1–2 years', '3–5 years', '5–10 years'] },
    { key: 'relationships', label: 'Existing government, financial or implementation relationships', kind: 'long' },
    { key: 'constraints', label: 'Legal, geographic or operational constraints', kind: 'long' },
    { key: 'excluded', label: 'Funding routes to exclude', kind: 'multi', options: ['Sovereign borrowing', 'Commercial debt', 'Equity', 'Grant-dependent structures', 'Routes requiring government guarantees'] },
  ], [
    { key: 'mode', label: 'Assessment mode', kind: 'radio', required: true, options: ['Open Opportunity Scan', 'Focused Opportunity Assessment'] },
    { key: 'objective', label: 'Primary objective', required: true, options: ['Identify the strongest project opportunity', 'Develop an existing project idea', 'Build a climate finance facility', 'Find a project for a specific sector', 'Compare adaptation and mitigation opportunities'] },
    { key: 'focus', label: 'Climate focus', options: ['Open to evidence-based recommendations', 'Adaptation', 'Mitigation', 'Cross-cutting'] },
    { key: 'sectors', label: 'Sectors to investigate', kind: 'multi', options: ['Agriculture and food systems', 'Energy and efficiency', 'Water and resilience', 'Cities and infrastructure', 'Nature and ecosystems', 'Financial systems and SMEs'] },
    { key: 'idea', label: 'Existing idea, geography, beneficiaries or constraints', kind: 'long' },
    { key: 'contribution', label: 'Indicative own contribution', options: ['Unknown', 'No contribution confirmed', 'Up to USD 1m', 'USD 1–10m', 'Above USD 10m'] },
    { key: 'preparation', label: 'Project preparation capacity', options: ['Not assessed', 'Limited internal capacity', 'Internal team with external specialists', 'Experienced project preparation team'] },
  ],
];

export type IntakeValues = Partial<Record<string, string | string[]>>;
export interface LocalReading { id:string; page:number; excerpt:string }
export interface IntakeDraft {
  localScan?:boolean;
  visualAvailable?:boolean;
  visualConsent?:boolean;
  scanAvailable?:boolean;
  scanConsent?:boolean;
  id: string;
  revision: number;
  fields: IntakeValues;
  origins: Record<string, string>;
  consent_at: string | null;
  documents: IntakeDocument[];
  selected: string[];
}

export interface IntakeDocument {
  assessmentUpload?: boolean;
  id: string;
  name: string;
  section: string;
  uploaded: string;
  size: number;
}

export function applies(field: IntakeField, fields: IntakeValues): boolean {
  return !field.financial || financialTypes.includes(String(fields['type']));
}

export function intakeError(field: IntakeField, value: unknown, fields: IntakeValues, complete: boolean): boolean {
  if (field.kind === 'multi') {
    return value !== undefined && (!Array.isArray(value) || value.length !== new Set(value).size ||
      value.some(item => !field.options?.includes(item)));
  }
  if (value === undefined || value === '') {
    return complete && (field.required === true || (field.key === 'idea' && fields['mode'] === 'Focused Opportunity Assessment'));
  }
  if (typeof value !== 'string' || value.length > 8000 || !value.trim()) return true;
  if (field.kind === 'url') {
    try { return !['https:', 'http:'].includes(new URL(value).protocol); } catch { return true; }
  }
  return !!field.options && !field.options.includes(value);
}
