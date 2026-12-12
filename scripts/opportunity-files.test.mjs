import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { MAX_EVIDENCE_BYTES, validateEvidence, signDownload, verifyDownload } from '../worker/opportunity-intelligence/files.ts';

test('accepts a workbook, rejects mismatched office extensions and truncated archives', () => {
  const { utils, write } = XLSX.default;
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([['Sector', 'Evidence']]), 'Mandate');
  const bytes = new Uint8Array(write(book, { type: 'buffer', bookType: 'xlsx' }));
  assert.equal(validateEvidence('mandate.xlsx', bytes), true);
  assert.equal(validateEvidence('mandate.docx', bytes), false);
  assert.equal(validateEvidence('truncated.xlsx', bytes.slice(0, 40)), false);
});

test('enforces the 25 MB limit including its boundary', () => {
  const bytes = new Uint8Array(MAX_EVIDENCE_BYTES + 1).fill(65);
  assert.equal(validateEvidence('portfolio.csv', bytes), false);
  assert.equal(validateEvidence('portfolio.csv', bytes.subarray(0, MAX_EVIDENCE_BYTES)), true);
  assert.equal(validateEvidence('empty.csv', bytes.subarray(0, 0)), false);
});

test('download grant binds the exact path and expiry', async context => {
  const now = Date.now();
  context.mock.method(Date, 'now', () => now);
  const file = { signingKey: crypto.randomUUID() };
  const url = new URL(await signDownload('/assessments/example/files/document', file), 'https://test.invalid');
  assert.equal(await verifyDownload(url, file), true);
  const changed = new URL(url);
  changed.pathname += '2';
  assert.equal(await verifyDownload(changed, file), false);
  Date.now.mock.mockImplementation(() => now + 120000);
  assert.equal(await verifyDownload(url, file), false);
});
