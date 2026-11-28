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
const MAX_RESOURCE_COUNT = 100;
const MAX_RESOURCE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_RESOURCE_BYTES = 20 * 1024 * 1024;

function getResourceType(target) {
  if (target === 'Main.css' || target === 'Preset-overide.css') return 'stylesheet';
  if (/^themes\\/[A-Za-z0-9][A-Za-z0-9._-]*\\.css$/i.test(target)) return 'stylesheet';
  if (/^(presets|metadata)\\/[A-Za-z0-9][A-Za-z0-9._-]*\\.json$/i.test(target)) return 'json';
  if (/^icons\\/[A-Za-z0-9][A-Za-z0-9._-]*\\.(png|jpe?g|webp)$/i.test(target)) return 'image';
  return null;
}
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

function assertSafeRelativePath(value, label) {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) ||
      value.includes('\\') || value.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Unsafe ${label} path: ${value}`);
  }
}

if (config.schemaVersion !== 1 || !Array.isArray(config.files) ||
    config.files.length < 2 || config.files.length > MAX_RESOURCE_COUNT) {
  throw new Error('Unsupported or oversized resource updater config.');
}

const seenTargets = new Set();
let totalBytes = 0;
const files = config.files.map((entry) => {
  assertSafeRelativePath(entry.source, 'source');
  assertSafeRelativePath(entry.target, 'target');
  if (seenTargets.has(entry.target)) throw new Error(`Duplicate resource target: ${entry.target}`);
  seenTargets.add(entry.target);
  const expectedType = getResourceType(entry.target);
  const expectedSource = entry.target === 'Main.css' || entry.target === 'Preset-overide.css'
    ? entry.target : 'resource-library/' + entry.target;
  if (!expectedType || entry.type !== expectedType || entry.source !== expectedSource) {
    throw new Error(`Resource type or source is not permitted for ${entry.target}`);
  }

  const sourcePath = path.resolve(root, entry.source);
  if (!sourcePath.startsWith(root + path.sep)) throw new Error(`Source escapes repository: ${entry.source}`);
  const stat = fs.lstatSync(sourcePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Resource source is not a regular file: ${entry.source}`);
  const content = fs.readFileSync(sourcePath);
  if (!content.length || content.length > MAX_RESOURCE_BYTES) throw new Error(`Resource exceeds the per-file limit: ${entry.source}`);
  totalBytes += content.length;
  if (totalBytes > MAX_TOTAL_RESOURCE_BYTES) throw new Error('Resource set exceeds the total size limit.');
  return {
    path: entry.target,
    type: entry.type,
    size: content.length,
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    url: `https://raw.githubusercontent.com/${repository}/${branch}/${entry.source.split('/').map(encodeURIComponent).join('/')}`
  };
});

for (const required of ['Main.css', 'Preset-overide.css']) {
  if (!seenTargets.has(required)) throw new Error(`Required stylesheet is missing: ${required}`);
}

const manifest = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  files
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + String.fromCharCode(10), 'utf8');
console.log(`Generated ${manifestPath} with ${files.length} allowlisted resource(s).`);
