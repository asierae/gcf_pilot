import { createAveraReport } from '../src/app/shared/avera-report-pdf';

interface PdfFactor {
  label: string;
  value: number;
  weight: number;
}

export interface RiskReportInput {
  organization: string;
  acronym: string;
  country: string;
  overall: number;
  benchmark: number;
  benchmarkSource: string;
  riskBand: string;
  confidence: number;
  source: string;
  factors: PdfFactor[];
  auditFirm: string;
  auditDate: string | null;
  auditNotes: string;
  /** Present when the audit was produced by the AI risk analysis. */
  aiAnalysis: {
    score: number;
    summary: string;
    analyzedAt: string | null;
  } | null;
  /** AI risk score (higher = riskier), when available. */
  riskScore: number | null;
  generatedAt: string;
}

function hexColor(value: number): string {
  if (value >= 75) return '0.204 0.831 0.600';
  if (value >= 60) return '0.910 0.753 0.416';
  if (value >= 40) return '0.984 0.749 0.235';
  return '0.984 0.443 0.522';
}

/** Risk scale: the higher the score, the more severe the colour. */
function hexColorRisk(value: number): string {
  if (value >= 75) return '0.984 0.443 0.522';
  if (value >= 60) return '0.984 0.749 0.235';
  if (value >= 40) return '0.910 0.753 0.416';
  return '0.204 0.831 0.600';
}

export function buildRiskReportPdf(input: RiskReportInput): Uint8Array {
  const { width, height, rect, text, textRight, line, nextPage, ensureSpace, heading, paragraph, finish,
    NAVY, GOLD, MUTED, setCursor } = createAveraReport('RISK & REPUTATION REPORT', 'EXTERNAL DUE DILIGENCE', input.generatedAt);
  // ── Organization block ────────────────────────────────
  let y = height - 132;
  text(48, y, input.organization || 'Organization', 16, 'F2');
  y -= 18;
  const meta = [
    input.acronym ? `Acronym: ${input.acronym}` : '',
    input.country ? `Country: ${input.country}` : '',
    `Source: ${input.source === 'avera-audit' ? 'Avera Capital Access audit' : 'Avera research (computed from submitted data)'}`,
  ]
    .filter(Boolean)
    .join('    |    ');
  text(48, y, meta, 8, 'F1', MUTED);

  y -= 26;
  line(48, y, width - 48, y);

  // ── Overall score ─────────────────────────────────────
  const riskScore = input.riskScore;
  const headline = riskScore !== null ? riskScore : input.overall;
  const headlineColor = riskScore !== null ? hexColorRisk(riskScore) : hexColor(input.overall);
  y -= 34;
  text(
    48,
    y,
    riskScore !== null
      ? 'OVERALL RISK SCORE (HIGHER = RISKIER)'
      : 'AVERA CAPABILITY INDEX (HIGHER = STRONGER)',
    9,
    'F2',
    MUTED,
  );
  text(48, y - 36, String(headline), 40, 'F2', headlineColor);
  text(110, y - 32, '/ 100', 12, 'F1', MUTED);
  textRight(
    width - 48,
    y - 4,
    `Risk exposure: ${input.riskBand}`,
    10,
    'F2',
    headlineColor,
  );
  if (riskScore !== null) {
    textRight(
      width - 48,
      y - 22,
      `Avera capability index: ${input.overall} / 100 (higher = stronger)`,
      9,
    );
  }
  textRight(
    width - 48,
    y - (riskScore !== null ? 40 : 22),
    `Benchmark (${input.benchmarkSource}): ${input.benchmark}`,
    9,
  );
  textRight(
    width - 48,
    y - (riskScore !== null ? 56 : 38),
    `Evidence confidence: ${input.confidence}`,
    9,
  );

  // ── Factor bars ───────────────────────────────────────
  y -= riskScore !== null ? 106 : 86;
  text(48, y, 'CAPABILITY DRIVERS (HIGHER = STRONGER)', 9, 'F2', MUTED);
  y -= 24;
  const barX = 230;
  const barW = 250;
  for (const factor of input.factors) {
    text(48, y, factor.label, 9, 'F1');
    rect(barX, y - 8, barW, 10, '0.933 0.949 0.965');
    rect(
      barX,
      y - 8,
      Math.max(0, Math.min(barW, (barW * factor.value) / 100)),
      10,
      GOLD,
    );
    text(barX + barW + 12, y, String(factor.value), 9, 'F2');
    textRight(width - 48, y, `${Math.round(factor.weight * 100)}%`, 8, 'F1', MUTED);
    y -= 24;
  }

  setCursor(y);
  const ai = input.aiAnalysis;
  heading('01   Executive assessment');
  if (ai) {
    paragraph(`Overall risk score: ${ai.score}/100 (higher = riskier).` +
      (ai.analyzedAt ? ` Research date: ${ai.analyzedAt.slice(0, 10)}.` : ''));
    paragraph(ai.summary);
  } else {
    paragraph('No AI research analysis is on file. The index reflects available submission data and any published audit overrides.');
  }
  nextPage();
  heading('02   Scope and methodology');
  paragraph('The capability index weighs governance (24%), financial management (24%), delivery (20%), climate alignment (17%) and transparency (15%). Higher scores indicate stronger demonstrated capacity. Evidence confidence measures support for the assessment.');
  if (ai) paragraph('This AI-assisted external desk review examines public information. It does not authenticate original records. Gaps in public evidence require follow-up and are not proof of misconduct.');
  heading('03   Findings and follow-up');
  if (input.auditFirm) paragraph(`Prepared by: ${input.auditFirm}`);
  if (input.auditDate) paragraph(`Assessment date: ${input.auditDate.slice(0, 10)}`);
  paragraph(input.auditNotes && input.auditNotes !== ai?.summary ? input.auditNotes :
    ai ? 'See the executive assessment. No separate detailed findings are on file.' : 'No published audit findings are on file.');

  heading('04   Declaration');
  paragraph('This report was prepared by Avera Capital Access for accreditation screening and risk monitoring. It is an AI-assisted desk review of publicly available information, not a statutory audit, and it does not replace on-site verification or the review of original documents.');
  paragraph('Evidence gaps listed above are requests for further information and must not be read as adverse findings. The assessment reflects information available on the issue date and may change as new evidence is reviewed.');
  y = ensureSpace(96) - 16;
  line(48, y, 250, y);
  y -= 14;
  text(48, y, 'Authorised signature', 8, 'F1', MUTED);
  y -= 14;
  text(48, y, 'Avera Capital Access', 11, 'F2', NAVY);
  if (input.auditDate) {
    y -= 13;
    text(48, y, `Issued ${input.auditDate.slice(0, 10)}`, 8, 'F1', MUTED);
  }

  return finish();
}
