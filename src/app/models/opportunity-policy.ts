export interface PolicyExcerpt {
  origin?: 'live_research';
  complete_sentences?: boolean;
  status_quote?: string;
  submission_registry?: string;
  publication_index?: string;
  submitted_at?: string;
  period_quote?: string;
  territory_quote?: string;
  context?: Partial<Record<'sector'|'intervention'|'climate_hazard'|'beneficiaries'|'lead_authority',string|null>>;
  id: string;
  title: string;
  issuer: string;
  url: string;
  section: string;
  excerpt: string;
  effective_from: string;
  effective_to: string;
  status: 'adopted' | 'proposed' | 'superseded' | 'disputed';
}
export type RegistrySource = Omit<PolicyExcerpt, 'id'> & { id?: string; country: string; updated_at?: string };

export interface PolicySearch {
  country: string;
  checked_at: string | null;
  retry_at: number;
  running: boolean;
  unavailable?: boolean;
  trigger?: 'admin' | 'report';
  policies: PolicyExcerpt[];
  gaps: string[];
  tokens: number;
}
