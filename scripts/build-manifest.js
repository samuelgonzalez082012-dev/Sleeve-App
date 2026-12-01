#!/usr/bin/env node
'use strict';

// Generates the public manifest from the complete application shell and every
// supported passive resource found recursively under resource-library.
// Run with: npm run build:resource-manifest
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isSafeRelativePath, getResourceType } = require('../js/main/updates');

const root = path.resolve(__dirname, '..');
const configPath = path.join(root, 'resource-updates', 'config.json');
const manifestPath = path.join(root, 'resource-updates', 'manifest.json');
const repository = 'samuelgonzalez082012-dev/Sleeve-App';
const resourceRef = process.env.SLEEVE_RESOURCE_REF || process.env.SLEEVE_RESOURCE_BRANCH || 'main';
if (resourceRef !== 'main' && !/^[a-f0-9]{40}$/.test(resourceRef)) {
  throw new Error('Resource URLs must use main or a full Git commit SHA.');
}
const MAX_RESOURCE_COUNT = 100;
const MAX_RESOURCE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_RESOURCE_BYTES = 40 * 1024 * 1024;


const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const EXPECTED_DIRECTORIES = [{ source: 'resource-library', target: '' }];

function assertSafeRelativePath(value, label) {
  if (!isSafeRelativePath(value)) {
    throw new Error(`Unsafe ${label} path: ${value}`);
  }
}

if (config.schemaVersion !== 1 || !Array.isArray(config.files) ||
    config.files.length !== 6 || !Array.isArray(config.resourceDirectories) ||
    JSON.stringify(config.resourceDirectories) !== JSON.stringify(EXPECTED_DIRECTORIES)) {
  throw new Error('Unsupported or oversized resource updater config.');
}

const discoveredEntries = [];
function walkResourceDirectory(sourceDirectory, targetDirectory) {
  const children = fs.readdirSync(sourceDirectory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const child of children) {
    if (child.name === 'README.md' || child.name.startsWith('.')) continue;
    const source = sourceDirectory === path.join(root, 'resource-library')
      ? 'resource-library/' + child.name
      : path.relative(root, path.join(sourceDirectory, child.name)).split(path.sep).join('/');
    const target = targetDirectory ? targetDirectory + '/' + child.name : child.name;
    const absolute = path.join(sourceDirectory, child.name);
    if (child.isSymbolicLink()) throw new Error('Symbolic links are not permitted in resource-library: ' + source);
    if (child.isDirectory()) {
      walkResourceDirectory(absolute, target);
      continue;
    }
    if (!child.isFile()) throw new Error('Only regular files are permitted in resource-library: ' + source);
    const type = getResourceType(target);
    if (!type) throw new Error('Unsupported or unsafe resource file: ' + source);
    discoveredEntries.push({ source, target, type });
  }
}

for (const directory of config.resourceDirectories) {
  const sourceDirectory = path.resolve(root, directory.source);
  if (!sourceDirectory.startsWith(root + path.sep)) throw new Error('Resource directory escapes repository.');
  const directoryStat = fs.lstatSync(sourceDirectory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
    throw new Error('Resource source directory is unsafe: ' + directory.source);
  }
  walkResourceDirectory(sourceDirectory, directory.target);
}

const allEntries = [...config.files, ...discoveredEntries];
if (allEntries.length > MAX_RESOURCE_COUNT) throw new Error('Too many resources are configured.');
const seenTargets = new Set();
let totalBytes = 0;
const files = allEntries.map((entry) => {
  assertSafeRelativePath(entry.source, 'source');
  if (entry.target) assertSafeRelativePath(entry.target, 'target');
  if (seenTargets.has(entry.target)) throw new Error(`Duplicate resource target: ${entry.target}`);
  seenTargets.add(entry.target);
  const expectedType = getResourceType(entry.target);
  const configured = config.files.find((item) => item.target === entry.target);
  const expectedSource = configured ? configured.source : 'resource-library/' + entry.target;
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
    url: `https://raw.githubusercontent.com/${repository}/${resourceRef}/${entry.source.split('/').map(encodeURIComponent).join('/')}`
  };
});

for (const required of ['css/Main.css', 'css/Preset-overide.css', 'css/find-music.css', 'css/spotdl-integration.css', 'html/index.html', 'build/app-renderer.js']) {
  if (!seenTargets.has(required)) throw new Error(`Required application-shell resource is missing: ${required}`);
}

const manifest = { schemaVersion: 1, generatedAt: new Date().toISOString(), files };
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + String.fromCharCode(10), 'utf8');
console.log(`Generated ${manifestPath} with ${files.length} discovered resource(s).`);
