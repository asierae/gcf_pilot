import assert from 'node:assert/strict';
import test from 'node:test';
import { dimensionWeights, opportunityDecision, scoreOpportunity } from '../worker/opportunity-intelligence/scoring.ts';

const evidence = new Map([['excerpt', { verified: true, disputed: false, superseded: false }]]);
const finding = { score: 75, rationale: 'Directly supported by the excerpt.', evidence_ids: ['excerpt'] };
const findings = Object.fromEntries(Object.keys(dimensionWeights).map(key => [key, finding]));
const gates = {
  legal: 'pass', mandate: 'pass', counterparty: 'pass', country_ownership: 'confirmed',
  integrity: 'pass', safeguards: 'pass', additionality: 'pass', consent: 'pass',
};

test('all dimensions documented, all gates passed', () => {
  const result = scoreOpportunity(findings, evidence);
  assert.equal(result.coverage, 100);
  assert.equal(result.final_score, 75);
  assert.equal(opportunityDecision(result, gates), 'advance');
  assert.deepEqual(result, scoreOpportunity(findings, evidence));
});

test('missing financial feasibility leaves a 15-point range', () => {
  const result = scoreOpportunity({ ...findings, financial_feasibility: undefined }, evidence);
  assert.equal(result.coverage, 85);
  assert.equal(result.lower_bound, 63.75);
  assert.equal(result.upper_bound, 78.75);
  assert.equal(result.final_score, null);
});

test('documented zero is known; unverified, superseded and disputed references are not', () => {
  assert.equal(scoreOpportunity({ additionality: { ...finding, score: 0 } }, evidence).coverage, 10);
  for (const flags of [{ verified: false }, { superseded: true }, { disputed: true }]) {
    const refs = new Map([['excerpt', { ...evidence.get('excerpt'), ...flags }]]);
    assert.equal(scoreOpportunity(findings, refs).coverage, 0);
  }
  assert.equal(scoreOpportunity(findings, new Map()).final_score, null);
});

test('legal failure overrides score; missing ownership is conditional', () => {
  const result = scoreOpportunity(findings, evidence);
  assert.equal(opportunityDecision(result, { ...gates, legal: 'fail' }), 'restructure');
  assert.equal(opportunityDecision(result, { ...gates, country_ownership: 'not_initiated' }), 'advance_with_conditions');
  assert.equal(opportunityDecision(result, {}), 'advance_with_conditions');
});
