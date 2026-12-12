import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Brief §14.3. Each pair is [observations meeting the definition, observations reviewed].
// The unit is an observation, not an assessment. Never average case percentages.
const targets = {
  referencedClaims: 100,
  supportedCitations: 95,
  incorrectRoles: 5,
  inventedCriticalFacts: 0,
  reproducibleScores: 100,
  matchingGates: 85,
  detectedComparables: 80,
  correctGeographicExclusions: 100,
  researchMinutes: 50,
};

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function evaluatePilot(data) {
  if (!record(data) || !['synthetic', 'pilot'].includes(data.kind) || !Array.isArray(data.cases)) {
    throw new Error('Expected kind (pilot or synthetic) and an array of cases.');
  }
  const ids = new Set();
  for (const [index, item] of data.cases.entries()) {
    if (!record(item) || !/^P-[0-9]{1,10}$/.test(item.id) || typeof item.id !== 'string' || ids.has(item.id) ||
        Object.keys(item).some(key => key !== 'id' && !Object.hasOwn(targets, key))) {
      throw new Error(`Invalid or duplicate case at position ${index + 1}. Use unique P- numbers and known fields.`);
    }
    ids.add(item.id);
  }
  const metrics = {};
  for (const [name, target] of Object.entries(targets)) {
    const time = name === 'researchMinutes';
    const count = name === 'inventedCriticalFacts';
    const strict = name === 'incorrectRoles';
    let observed = 0, total = 0, missing = 0, applicable = 0;
    for (const item of data.cases) {
      const pair = item[name];
      if (pair == null) { missing++; continue; }
      if (!Array.isArray(pair) || pair.length !== 2 ||
          !pair.every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1e9) ||
          (!time && pair[0] > pair[1]) || (time && (!pair[1] || !pair[0]))) {
        throw new Error(`${item.id}: invalid ${name} pair.`);
      }
      if (pair[1]) applicable++;
      observed += pair[0];
      total += pair[1];
    }
    const numerator = time ? total - observed : observed;
    const value = !total ? null : count ? observed : 100 * numerator / total;
    // Test the raw counts before rounding (e.g. exactly 5% incorrect roles fails).
    const meets = count ? observed === 0 : strict ? 100 * numerator < target * total : 100 * numerator >= target * total;
    const status = !total ? 'pending' : count && observed ? 'fail' : missing ? 'pending' : meets ? 'pass' : 'fail';
    metrics[name] = {observed, total, applicable, missing, value, unit:count ? 'facts' : '%',
      threshold:`${count ? '=' : strict ? '<' : '>='}${target}`, status};
  }
  const states = Object.values(metrics).map(m => m.status);
  const outcome = states.includes('fail') ? 'fail' : states.includes('pending') ? 'pending' : 'pass';
  return {kind:data.kind, cases:ids.size, thresholds:data.kind === 'pilot' ? outcome : 'simulation', metrics};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (!process.argv[2]) throw new Error('Supply a local JSON file with anonymised pilot observations.');
    const result = evaluatePilot(JSON.parse(readFileSync(process.argv[2], 'utf8')));
    console.log(JSON.stringify(result, null, 2));
    if (result.thresholds === 'fail') process.exitCode = 1;
    if (result.thresholds === 'pending') process.exitCode = 2;
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid pilot JSON.' : error.message);
    process.exitCode = 3;
  }
}
