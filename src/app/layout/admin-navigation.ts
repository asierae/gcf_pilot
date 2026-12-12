// Same section hierarchy as the client workspace, with admin-only destinations.
export const adminNavigation = [
  {
    caption: 'WORKSPACE',
    links: [
      { label: 'DASHBOARD', path: '/dashboard/overview', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
      { label: 'ORGANIZATIONS', path: '/admin/organizations', icon: 'M3 21h18M5 21V6l10-3v18m0-12h5v12M9 9h2m-2 4h2m-2 4h2' },
      { label: 'LEADS', path: '/dashboard/leads', icon: 'M3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M19 6v6m-3-3h6' },
      { label: 'PRICING', path: '/pricing', icon: 'M12 3 3 9l9 12 9-12-9-6ZM3 9h18' },
    ],
  },
  {
    caption: 'CAPITAL_ACCESS',
    links: [
      { label: 'READINESS', path: '/readiness', icon: 'M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6m-8 0v6' },
      { label: 'PRESCREENING', path: '/stage1', icon: 'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3' },
      { label: 'ACCREDITATION', path: '/stage2', icon: 'M12 3 4 6v6c0 4 4 8 8 10 4-2 8-6 8-10V6ZM8 12l3 3 5-6' },
    ],
  },
  {
    caption: 'SUBMISSIONS',
    links: [
      { label: 'READINESS_SUBM', path: '/dashboard/readiness', icon: 'M3 5h18v14H3zM3 10h18M8 10v9' },
      { label: 'ACCREDITATION_SUBM', path: '/dashboard/prescreening', icon: 'M4 3h14v9M4 3v18h9M8 8h6m-6 4h4m2 5 3 3 5-6' },
      { label: 'ACCREDITATION_SUBMISSIONS', path: '/dashboard/accreditation', icon: 'M4 4h16v16H4zM8 12l3 3 5-6' },
    ],
  },
  {
    caption: 'INVESTMENT_DEVELOPMENT',
    links: [
      { label: 'EXPERT_REVIEWS', path: '/settings/opportunity-reviews', icon: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6M7 10l2 2 4-4' },
      { label: 'POLICY_SOURCES', path: '/settings/opportunity-sources', icon: 'M3 5q5-2 9 1 4-3 9-1v15q-5-2-9 1-4-3-9-1ZM12 6v15' },
    ],
  },
  {
    caption: 'COLLABORATION',
    links: [
      { label: 'SHARED_DOCUMENTS', path: '/settings/shared-files', icon: 'M3 5h7l2 3h9v12H3ZM3 11h18' },
      { label: 'SEND_EMAIL', path: '/settings/send-email', icon: 'M3 5h18v14H3ZM3 6l9 7 9-7' },
      { label: 'USER_MANAGEMENT', path: '/settings/users', icon: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2' },
    ],
  },
];
