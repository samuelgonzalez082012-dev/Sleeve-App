'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getResourceType, isSafeRelativePath } = require('../services/resource-resource-rules');

const root = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'resource-updates', 'config.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'resource-updates', 'manifest.json'), 'utf8'));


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
          type: getResourceType(relative)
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
    assert.equal(allowed.source, config.files.find((entry) => entry.target === item.path)?.source ||
      'resource-library/' + item.path);
    assert.equal(isSafeRelativePath(item.path), true);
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
    assert.equal(entry.type, getResourceType(target));
    if (target === 'index.html' || target === 'app-renderer.js') {
      assert.equal(entry.type, target === 'index.html' ? 'document' : 'script');
    } else {
      assert.doesNotMatch(target, /\.(js|mjs|cjs|html?|exe|dll|py|ps1|bat|sh|svg)$/i);
    }
  }
});

test('shared resource rules recognize CSS as stylesheets and safely support spaces', () => {
  assert.equal(getResourceType('Updater Test File.css'), 'stylesheet');
  assert.equal(getResourceType('index.html'), 'document');
  assert.equal(getResourceType('app-renderer.js'), 'script');
  assert.equal(getResourceType('unapproved.js'), null);
  assert.equal(getResourceType('unapproved.html'), null);
  assert.equal(getResourceType('styles/nested/Custom Theme.css'), 'stylesheet');
  assert.equal(getResourceType('themes/Soft Theme.css'), 'theme');
  assert.equal(isSafeRelativePath('Updater Test File.css'), true);
  assert.equal(isSafeRelativePath('styles/nested/Custom Theme.css'), true);
  for (const unsafePath of [
    '../outside.css',
    'styles/../outside.css',
    'styles\\\\outside.css',
    '/absolute.css',
    'styles/trailing-space .css ',
    'styles/trailing-dot.css.'
  ]) {
    assert.equal(isSafeRelativePath(unsafePath), false, unsafePath);
  }
});
