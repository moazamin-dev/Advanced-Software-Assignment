#!/usr/bin/env node
/*
 * One-command local stack: database and Redis, migrations, then the full
 * Compose stack with a health wait. Run `npm run setup` first on a clean clone.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');

if (!fs.existsSync(path.join(root, '.env'))) {
  console.error('.env is missing. Run `npm run setup` first.');
  process.exit(1);
}

function run(args) {
  console.log(`> docker ${args.join(' ')}`);
  const result = spawnSync('docker', args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(['compose', 'up', '-d', '--wait', 'postgres', 'redis']);
run(['compose', '--profile', 'migrate', 'run', '--rm', '--build', 'migrate']);
run(['compose', 'up', '-d', '--build', '--wait']);
console.log(`PayLink is up: http://127.0.0.1:${process.env.API_PORT || 3000}/health`);
