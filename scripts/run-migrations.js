#!/usr/bin/env node
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const mode = process.argv[2] === 'prod' ? 'prod' : 'dev';
const cwd = process.cwd();

const candidates = mode === 'prod'
  ? ['dist/database/data-source.js']
  : ['src/database/data-source.ts', 'dist/database/data-source.js'];

const found = candidates.find((p) => fs.existsSync(path.join(cwd, p)));
if (!found) {
  console.log(`[migrate:${mode}] no data source found (${candidates.join(', ')}); skipping (database module not installed yet)`);
  process.exit(0);
}

const isTs = found.endsWith('.ts');
const cmd = isTs ? 'npx' : 'node';
const args = isTs
  ? ['typeorm-ts-node-commonjs', '-d', found, 'migration:run']
  : ['node_modules/typeorm/cli.js', '-d', found, 'migration:run'];

console.log(`[migrate:${mode}] running migrations using ${found}`);
const res = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
if (res.error) {
  console.error(res.error.message);
  process.exit(1);
}
process.exit(res.status ?? 1);
