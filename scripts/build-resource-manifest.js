#!/usr/bin/env node
'use strict';

// Generates the public resource manifest from the allowlisted source files.
// Run with: npm run build:resource-manifest
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const configPath = path.join(root, 'resource-updates', 'config.json');
const manifestPath = path.join(root, 'resource-updates', 'manifest.json');
const repository = 'samuelgonzalez082012-dev/Sleeve-App';
const branch = process.env.SLEEVE_RESOURCE_BRANCH || 'main';
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

function assertSafeRelativePath(value, label) {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) ||
      value.includes('\\') || value.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Unsafe ${label} path: ${value}`);
  }
}

if (config.schemaVersion !== 1 || !Array.isArray(config.files)) {
  throw new Error('Unsupported resource updater config schema.');
}

const seenTargets = new Set();
const files = config.files.map((entry) => {
  assertSafeRelativePath(entry.source, 'source');
  assertSafeRelativePath(entry.target, 'target');
  if (seenTargets.has(entry.target)) throw new Error(`Duplicate resource target: ${entry.target}`);
  seenTargets.add(entry.target);
  if (entry.type !== 'stylesheet' || path.extname(entry.source).toLowerCase() !== '.css' ||
      path.extname(entry.target).toLowerCase() !== '.css') {
    throw new Error(`Resource type is not permitted for ${entry.source}`);
  }

  const sourcePath = path.resolve(root, entry.source);
  if (!sourcePath.startsWith(root + path.sep)) throw new Error(`Source escapes repository: ${entry.source}`);
  const stat = fs.statSync(sourcePath);
  if (!stat.isFile()) throw new Error(`Resource source is not a file: ${entry.source}`);
  const content = fs.readFileSync(sourcePath);
  return {
    path: entry.target,
    type: entry.type,
    size: content.length,
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    url: `https://raw.githubusercontent.com/${repository}/${branch}/${entry.source.split('/').map(encodeURIComponent).join('/')}`
  };
});

const manifest = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  files
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + String.fromCharCode(10), 'utf8');
console.log(`Generated ${manifestPath} with ${files.length} allowlisted resource(s).`);
