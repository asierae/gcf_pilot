import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluatePilot } from './opportunity-pilot.mjs';

const sample = {
  id:'P-1', referencedClaims:[12,12], supportedCitations:[19,20], incorrectRoles:[1,21],
  inventedCriticalFacts:[0,8], reproducibleScores:[3,3], matchingGates:[17,20],
  detectedComparables:[4,5], correctGeographicExclusions:[2,2], researchMinutes:[30,60],
};
const run = (...cases) => evaluatePilot({kind:'pilot', cases});

test('§14.3 uses strict role threshold, inclusive minimums and zero tolerance for inventions', () => {
  assert.equal(run(sample).thresholds,'pass');
  assert.equal(run({...sample,incorrectRoles:[1,20]}).thresholds,'fail');
  assert.equal(run({...sample,inventedCriticalFacts:[1,8]}, {id:'P-2'}).thresholds,'fail');
  assert.equal(evaluatePilot({kind:'synthetic',cases:[sample]}).thresholds,'simulation');
});

test('pilot aggregates observations and paired time, including slower assisted research', () => {
  const result=run(sample,{...sample,id:'P-2',supportedCitations:[0,1],researchMinutes:[60,30]});
  assert.equal(result.metrics.supportedCitations.value,1900/21);
  assert.equal(result.metrics.researchMinutes.value,0);
  assert.equal(result.thresholds,'fail');
});

test('missing observations stay pending; duplicate, impossible and unknown fields are rejected', () => {
  assert.equal(run().thresholds,'pending');
  assert.equal(run({...sample,detectedComparables:[0,0]}).metrics.detectedComparables.value,null);
  assert.equal(run(sample,{id:'P-2'}).thresholds,'pending');
  assert.throws(()=>run(sample,sample));
  assert.throws(()=>run({...sample,matchingGates:[9,8]}));
  assert.throws(()=>run({...sample,researchMinutes:[0,50]}));
  assert.throws(()=>run({...sample,rawText:'not allowed'}));
});
