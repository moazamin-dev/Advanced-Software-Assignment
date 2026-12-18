#!/usr/bin/env node
/*
 * Creates .env from .env.example for a clean clone, generating the secrets the
 * application refuses to start without. Existing .env files are never touched.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const envPath = path.join(root, '.env');
const examplePath = path.join(root, '.env.example');

if (fs.existsSync(envPath)) {
  console.log('.env already exists - leaving it untouched.');
  process.exit(0);
}

const secret = (bytes) => crypto.randomBytes(bytes).toString('base64url');
const generated = {
  DB_PASSWORD: secret(18),
  JWT_ACCESS_SECRET: secret(36),
  JWT_REFRESH_SECRET: secret(36),
  BILLER_CALLBACK_HMAC_SECRET: secret(36),
};

let content = fs
  .readFileSync(examplePath, 'utf8')
  .replace(/^\uFEFF/, '')
  .replace(/\r\n/g, '\n');

for (const [key, value] of Object.entries(generated)) {
  content = content.replace(new RegExp(`^(${key}=)CHANGE_ME`, 'm'), `$1${value}`);
}

const unresolved = content
  .split('\n')
  .filter((line) => /^[A-Z0-9_]+=CHANGE_ME/.test(line))
  .map((line) => line.split('=')[0]);

if (unresolved.length > 0) {
  console.error(`Could not generate values for: ${unresolved.join(', ')}`);
  process.exit(1);
}

fs.writeFileSync(envPath, content, 'utf8');
console.log('Created .env with generated database, JWT and callback secrets.');
console.log('Next: npm run stack:up');
