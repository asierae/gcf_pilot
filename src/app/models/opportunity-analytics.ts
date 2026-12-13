export interface InstitutionCount {
  name: string;
  primary: number;
  alternative: number;
  partner: number;
  total: number;
}

export interface InstitutionRanking {
  projects: number;
  withRecommendations: number;
  institutions: InstitutionCount[];
}

export interface OpportunityAnalytics {
  analyses: number;
  users: number;
  requestingUsers: number;
  requests: number;
  focus: Record<'adaptation' | 'mitigation' | 'cross-cutting' | 'unknown', number>;
  ai: InstitutionRanking;
  expert: InstitutionRanking;
}
