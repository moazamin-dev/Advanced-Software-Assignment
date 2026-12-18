#!/usr/bin/env node
/**
 * Domain coverage gate. Global repo coverage includes bootstrap/DI/migration glue;
 * NFR-6 targets domain logic, so this reports statements/lines for the domain
 * folders and exits non-zero if either is below the configured threshold.
 */
const fs = require('fs');
const path = require('path');

const file = path.join(process.cwd(), 'coverage', 'coverage-final.json');
if (!fs.existsSync(file)) {
  console.error('coverage/coverage-final.json is missing. Run jest --coverage first.');
  process.exit(1);
}
const coverage = JSON.parse(fs.readFileSync(file, 'utf8'));
const domain = /(?:src[\\/]common[\\/]money|src[\\/]modules[\\/](?:payments|billing|fraud|notifications|reconciliation)|src[\\/]biller-integration)[\\/]/;

function pct(covered, total) {
  return total === 0 ? 100 : (100 * covered) / total;
}

const totals = { statements: [0, 0], lines: [0, 0], files: 0 };
for (const [filename, data] of Object.entries(coverage)) {
  const normalized = filename.replace(/\\/g, '/');
  if (!domain.test(normalized)) continue;
  totals.files += 1;
  for (const value of Object.values(data.s || {})) {
    totals.statements[1] += 1;
    if (value > 0) totals.statements[0] += 1;
  }
  // The JSON reporter does not emit `l`; derive line hits from statementMap.
  const lineHits = new Map();
  for (const [id, location] of Object.entries(data.statementMap || {})) {
    const line = location && location.start ? location.start.line : undefined;
    if (!line) continue;
    const hits = Number(data.s?.[id] ?? 0);
    lineHits.set(line, Math.max(lineHits.get(line) ?? 0, hits));
  }
  for (const hits of lineHits.values()) {
    totals.lines[1] += 1;
    if (hits > 0) totals.lines[0] += 1;
  }
}
const statements = pct(...totals.statements);
const lines = pct(...totals.lines);
const threshold = Number(process.env.DOMAIN_COVERAGE_THRESHOLD || 70);
console.log(`Domain coverage (${totals.files} files): statements ${statements.toFixed(2)}%, lines ${lines.toFixed(2)}%, threshold ${threshold}%`);
if (statements < threshold || lines < threshold) process.exit(1);
