'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'resource-updates', 'config.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'resource-updates', 'manifest.json'), 'utf8'));

const SAFE_EXTENSIONS = new Set([
  '.css', '.json', '.png', '.jpg', '.jpeg', '.webp',
  '.woff', '.woff2', '.ttf', '.otf',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a',
  '.mp4', '.webm',
  '.txt', '.md', '.csv', '.xml', '.yaml', '.yml'
]);

function resourceType(target) {
  if (target === 'Main.css' || target === 'Preset-overide.css') return 'stylesheet';
  if (/^themes\\/.+\\.css$/i.test(target)) return 'theme';
  if (/^(presets|metadata)\\/.+\\.json$/i.test(target)) return 'json';
  if (/^icons\\/.+\\.(png|jpe?g|webp)$/i.test(target)) return 'image';
  return SAFE_EXTENSIONS.has(path.posix.extname(target).toLowerCase()) ? 'asset' : null;
}

function getExpectedEntries() {
  const entries = [...config.files];
  function walk(sourceRoot, relativeDirectory = '') {
    const absoluteDirectory = path.join(root, sourceRoot, relativeDirectory);
    for (const child of fs.readdirSync(absoluteDirectory, { withFileTypes: true })) {
      if (child.name === 'README.md' || child.name.startsWith('.')) continue;
      const relative = relativeDirectory ? relativeDirectory + '/' + child.name : child.name;
      if (child.isSymbolicLink()) throw new Error('Unexpected symlink in resource library');
      if (child.isDirectory()) {
        walk(sourceRoot, relative);
      } else if (child.isFile()) {
        entries.push({
          source: sourceRoot + '/' + relative,
          target: relative,
          type: resourceType(relative)
        });
      }
    }
  }
  for (const directory of config.resourceDirectories || []) walk(directory.source);
  return new Map(entries.map((entry) => [entry.target, entry]));
}

test('resource manifest schema and allowlist are valid', () => {
  assert.equal(config.schemaVersion, 1);
  assert.equal(manifest.schemaVersion, 1);
  assert.ok(Array.isArray(config.files));
  assert.ok(Array.isArray(config.resourceDirectories));
  assert.ok(Array.isArray(manifest.files));
  assert.equal(manifest.files.length, getExpectedEntries().size);
});

test('every manifest entry matches an allowlisted repository file and its SHA-256', () => {
  const expected = getExpectedEntries();
  for (const item of manifest.files) {
    const allowed = expected.get(item.path);
    assert.ok(allowed, `Unexpected manifest path: ${item.path}`);
    assert.equal(item.type, allowed.type);
    if (item.path === 'Main.css' || item.path === 'Preset-overide.css') {
      assert.equal(allowed.source, item.path);
    } else {
      assert.equal(allowed.source, 'resource-library/' + item.path);
    }
    assert.equal(path.isAbsolute(item.path), false);
    assert.ok(!item.path.split('/').includes('..'));

    const sourcePath = path.resolve(root, allowed.source);
    assert.ok(sourcePath.startsWith(root + path.sep));
    const bytes = fs.readFileSync(sourcePath);
    assert.equal(item.size, bytes.length, `Wrong size for ${item.path}`);
    assert.equal(item.sha256, crypto.createHash('sha256').update(bytes).digest('hex'), `Wrong SHA-256 for ${item.path}`);

    const url = new URL(item.url);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.hostname, 'raw.githubusercontent.com');
    assert.equal(url.pathname, '/samuelgonzalez082012-dev/Sleeve-App/main/' +
      allowed.source.split('/').map(encodeURIComponent).join('/'));
    expected.delete(item.path);
  }
  assert.equal(expected.size, 0, 'Every allowlisted file must appear exactly once');
});

test('resource categories are limited to passive files in the documented directories', () => {
  assert.deepEqual(config.resourceDirectories, [
    { source: 'resource-library', target: '' }
  ]);
  for (const [target, entry] of getExpectedEntries()) {
    assert.ok(entry.type, `Unsupported resource file: ${target}`);
    assert.equal(entry.type, resourceType(target));
    assert.doesNotMatch(target, /\.(js|mjs|cjs|html?|exe|dll|py|ps1|bat|sh|svg)$/i);
  }
});
