'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'resource-updates', 'config.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'resource-updates', 'manifest.json'), 'utf8'));

test('resource manifest schema and allowlist are valid', () => {
  assert.equal(config.schemaVersion, 1);
  assert.equal(manifest.schemaVersion, 1);
  assert.ok(Array.isArray(config.files));
  assert.ok(Array.isArray(manifest.files));
  assert.equal(manifest.files.length, config.files.length);
});

test('every manifest entry matches an allowlisted repository file and its SHA-256', () => {
  const expected = new Map(config.files.map((entry) => [entry.target, entry]));
  for (const item of manifest.files) {
    const allowed = expected.get(item.path);
    assert.ok(allowed, `Unexpected manifest path: ${item.path}`);
    assert.equal(item.type, allowed.type);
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
  const types = new Map(config.files.map((entry) => [entry.target, entry.type]));
  for (const [target, type] of types) {
    if (target.startsWith('themes/')) assert.equal(type, 'stylesheet');
    if (target.startsWith('presets/') || target.startsWith('metadata/')) assert.equal(type, 'json');
    if (target.startsWith('icons/')) assert.equal(type, 'image');
    assert.doesNotMatch(target, /\\.(js|mjs|cjs|html?|exe|dll|py|svg)$/i);
  }
});
