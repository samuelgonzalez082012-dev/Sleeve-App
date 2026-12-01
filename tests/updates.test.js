'use strict';

// The in-app updater.
const test = require('node:test');

// ========== Update service ==========
{
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { ResourceUpdateService, getAllowedResourceType } = require('../js/main/updates');

const files = {
  'css/Main.css': Buffer.from('body { color: white; }\n'),
  'css/Preset-overide.css': Buffer.from('.preset { opacity: 1; }\n')
};
const entries = Object.entries(files).map(([name, bytes]) => ({
  path: name,
  type: 'stylesheet',
  size: bytes.length,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  url: 'https://raw.githubusercontent.com/samuelgonzalez082012-dev/Sleeve-App/main/' + name
}));
const manifest = { schemaVersion: 1, generatedAt: '2026-11-28T20:00:00.000Z', files: entries };

function setup(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sleeve-resource-update-'));
  const userDataPath = path.join(root, 'user-data');
  const appResourcePath = path.join(root, 'app');
  fs.mkdirSync(userDataPath, { recursive: true });
  fs.mkdirSync(path.join(appResourcePath, 'css'), { recursive: true });
  fs.writeFileSync(path.join(appResourcePath, 'css/Main.css'), 'old main css');
  fs.writeFileSync(path.join(appResourcePath, 'css/Preset-overide.css'), 'old preset css');
  const downloads = [];
  const service = new ResourceUpdateService({
    userDataPath,
    appResourcePath,
    fetchManifest: async () => JSON.stringify(manifest),
    fetchResource: async (url) => {
      downloads.push(url);
      const name = new URL(url).pathname.split('/main/')[1];
      return files[name];
    },
    ...overrides
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { service, root, userDataPath, appResourcePath, downloads };
}

test('automatic resource check preference defaults off and persists across service instances', (t) => {
  const { service, userDataPath, appResourcePath } = setup(t);
  assert.deepEqual(service.getPreferences(), { automaticChecks: false });
  assert.deepEqual(service.setAutomaticChecks(true), { automaticChecks: true });

  const restarted = new ResourceUpdateService({ userDataPath, appResourcePath });
  assert.deepEqual(restarted.getPreferences(), { automaticChecks: true });
  assert.deepEqual(restarted.setAutomaticChecks(false), { automaticChecks: false });
  assert.deepEqual(new ResourceUpdateService({ userDataPath, appResourcePath }).getPreferences(), { automaticChecks: false });
});

test('automatic resource check preference rejects non-boolean values', (t) => {
  const { service } = setup(t);
  assert.throws(() => service.setAutomaticChecks('yes'), /must be a boolean/);
  assert.deepEqual(service.getPreferences(), { automaticChecks: false });
});

test('downloads changed allowlisted files and stages them outside the application folder', async (t) => {
  const { service, userDataPath, downloads } = setup(t);
  const result = await service.checkForUpdates();
  assert.equal(result.status, 'staged');
  assert.equal(result.fileCount, 2);
  assert.equal(result.bytes, files['css/Main.css'].length + files['css/Preset-overide.css'].length);
  assert.equal(downloads.length, 2);
  assert.equal(service.getStatus().status, 'staged');

  const pointer = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resource-updates', 'pending.json'), 'utf8'));
  const stageRoot = path.join(userDataPath, 'resource-updates', 'staging', pointer.stageDirectory);
  assert.deepEqual(fs.readFileSync(path.join(stageRoot, 'css/Main.css')), files['css/Main.css']);
  assert.deepEqual(fs.readFileSync(path.join(stageRoot, 'css/Preset-overide.css')), files['css/Preset-overide.css']);
  assert.equal(fs.existsSync(path.join(userDataPath, 'resources', 'css/Main.css')), false);
});

test('repeated checks do not download resources already staged with matching hashes', async (t) => {
  const { service, downloads } = setup(t);
  await service.checkForUpdates();
  const count = downloads.length;
  const result = await service.checkForUpdates();
  assert.equal(result.status, 'staged');
  assert.equal(service.getStatus().status, 'staged');
  assert.equal(downloads.length, count);
});

test('preserves unchanged staged resources when a later check finds another changed file', async (t) => {
  const newerMain = Buffer.from('body { color: black; }\\n');
  const newerManifest = structuredClone(manifest);
  newerManifest.generatedAt = '2026-11-28T21:00:00.000Z';
  const mainEntry = newerManifest.files.find((entry) => entry.path === 'css/Main.css');
  mainEntry.size = newerMain.length;
  mainEntry.sha256 = crypto.createHash('sha256').update(newerMain).digest('hex');

  const downloads = [];
  let currentMain = files['css/Main.css'];
  const { service, userDataPath } = setup(t, {
    fetchResource: async (url) => {
      downloads.push(url);
      return url.endsWith('/Main.css') ? currentMain : files['css/Preset-overide.css'];
    }
  });
  await service.checkForUpdates();
  const firstPointer = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resource-updates', 'pending.json'), 'utf8'));
  const firstStage = path.join(userDataPath, 'resource-updates', 'staging', firstPointer.stageDirectory);

  currentMain = newerMain;
  service.fetchManifest = async () => JSON.stringify(newerManifest);
  const result = await service.checkForUpdates();
  assert.equal(result.status, 'staged');
  assert.equal(result.fileCount, 2);
  assert.equal(downloads.length, 3);
  assert.equal(fs.existsSync(firstStage), false);

  const pointer = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resource-updates', 'pending.json'), 'utf8'));
  const stage = path.join(userDataPath, 'resource-updates', 'staging', pointer.stageDirectory);
  assert.deepEqual(fs.readFileSync(path.join(stage, 'css/Main.css')), newerMain);
  assert.deepEqual(fs.readFileSync(path.join(stage, 'css/Preset-overide.css')), files['css/Preset-overide.css']);
});

test('accepts immutable commit-pinned resource URLs', (t) => {
  const commitSha = 'a'.repeat(40);
  const pinnedManifest = structuredClone(manifest);
  for (const entry of pinnedManifest.files) {
    entry.url = entry.url.replace('/main/', '/' + commitSha + '/');
  }
  const { service } = setup(t, { fetchManifest: async () => JSON.stringify(pinnedManifest) });
  assert.doesNotThrow(() => service._validateManifest(pinnedManifest));
});

test('resource path allowlist accepts only passive files in the approved folders', () => {
  assert.equal(getAllowedResourceType('themes/soft.css'), 'theme');
  assert.equal(getAllowedResourceType('themes/nested/soft.css'), 'theme');
  assert.equal(getAllowedResourceType('presets/soft.json'), 'json');
  assert.equal(getAllowedResourceType('metadata/genres.json'), 'json');
  assert.equal(getAllowedResourceType('icons/favorite.webp'), 'image');
  assert.equal(getAllowedResourceType('assets/fonts/interface.woff2'), 'asset');
  assert.equal(getAllowedResourceType('assets/audio/notification.ogg'), 'asset');
  assert.equal(getAllowedResourceType('assets/docs/readme.txt'), 'asset');
  for (const pathValue of [
    'visualizers/custom.js',
    'themes/../extra.css',
    'presets/unsafe.json.exe',
    'icons/active.svg',
    'assets/run.js',
    'assets/page.html',
    'metadata/../outside.json',
    'themes\\\\outside.css',
    '/themes/absolute.css'
  ]) {
    assert.equal(getAllowedResourceType(pathValue), null, pathValue);
  }
});

test('accepts stylesheet resources with spaces and nested CSS paths', (t) => {
  assert.equal(getAllowedResourceType('Updater Test File.css'), 'stylesheet');
  assert.equal(getAllowedResourceType('styles/nested/Custom Theme.css'), 'stylesheet');
  assert.equal(getAllowedResourceType('themes/Soft Theme.css'), 'theme');
  assert.equal(getAllowedResourceType('assets/Updater Test File.txt'), 'asset');
});

test('downloads and activates a CSS file with spaces in its resource-library path', async (t) => {
  const cssPath = 'Updater Test File.css';
  const cssBytes = Buffer.from('/* updater CSS fixture */\\n.updater-fixture { --loaded: yes; }\\n');
  const entry = {
    path: cssPath,
    type: 'stylesheet',
    size: cssBytes.length,
    sha256: crypto.createHash('sha256').update(cssBytes).digest('hex'),
    url: 'https://raw.githubusercontent.com/samuelgonzalez082012-dev/Sleeve-App/main/resource-library/Updater%20Test%20File.css'
  };
  const expandedManifest = { ...manifest, files: [...manifest.files, entry] };
  const { service, downloads } = setup(t, {
    fetchManifest: async () => JSON.stringify(expandedManifest),
    fetchResource: async (url) => {
      downloads.push(url);
      return url.endsWith('/Updater%20Test%20File.css') ? cssBytes : files[new URL(url).pathname.split('/main/')[1]];
    }
  });

  const staged = await service.checkForUpdates();
  assert.equal(staged.status, 'staged');
  assert.equal(staged.fileCount, 3);
  assert.ok(downloads.some((url) => url.endsWith('/Updater%20Test%20File.css')));
  assert.equal(service.applyPendingUpdates().status, 'applied');
  const activeStylesheets = service.getActiveStylesheetPaths();
  assert.equal(activeStylesheets.length, 3);
  assert.ok(activeStylesheets.some((filePath) => filePath.endsWith(cssPath)));
});

test('stages and activates allowlisted theme, JSON, metadata, and image resources', async (t) => {
  const extra = {
    'themes/soft-theme.css': Buffer.from(':root { --accent: #789; }'),
    'presets/soft-preset.json': Buffer.from('{"name":"Soft","version":1}'),
    'metadata/genres.json': Buffer.from('{"genres":["ambient","jazz"]}'),
    'icons/favorite.webp': Buffer.from([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04])
  };
  const extraEntries = Object.entries(extra).map(([resourcePath, bytes]) => ({
    path: resourcePath,
    type: resourcePath.startsWith('themes/') ? 'theme' : resourcePath.endsWith('.json') ? 'json' : 'image',
    size: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    url: 'https://raw.githubusercontent.com/samuelgonzalez082012-dev/Sleeve-App/main/resource-library/' + resourcePath
  }));
  const expandedManifest = { ...manifest, files: [...manifest.files, ...extraEntries] };
  const { service, userDataPath } = setup(t, {
    fetchManifest: async () => JSON.stringify(expandedManifest),
    fetchResource: async (url) => {
      const resourcePath = new URL(url).pathname.split('/resource-library/')[1];
      if (resourcePath) return extra[resourcePath];
      return files[new URL(url).pathname.split('/main/')[1]];
    }
  });

  const staged = await service.checkForUpdates();
  assert.equal(staged.status, 'staged');
  assert.equal(staged.fileCount, 6);
  assert.equal(staged.bytes, [...Object.values(files), ...Object.values(extra)].reduce((sum, bytes) => sum + bytes.length, 0));

  assert.equal(service.applyPendingUpdates().status, 'applied');
  const activePointer = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resources', 'active.json'), 'utf8'));
  const versionRoot = path.join(userDataPath, 'resources', 'versions', activePointer.versionDirectory);
  for (const [resourcePath, bytes] of Object.entries(extra)) {
    assert.deepEqual(fs.readFileSync(path.join(versionRoot, resourcePath)), bytes);
  }
  const activeStylesheets = service.getActiveStylesheetPaths();
  assert.equal(activeStylesheets.length, 2);
  assert.equal(activeStylesheets.some((filePath) => filePath.endsWith(path.join('themes', 'soft-theme.css'))), false);
  assert.equal(activeStylesheets.some((filePath) => filePath.endsWith('genres.json')), false);
});

test('rejects executable and active-content resource types', async (t) => {
  const badManifest = structuredClone(manifest);
  badManifest.files.push({
    path: 'visualizers/custom.js',
    type: 'script',
    size: 1,
    sha256: 'a'.repeat(64),
    url: 'https://raw.githubusercontent.com/samuelgonzalez082012-dev/Sleeve-App/main/resource-library/visualizers/custom.js'
  });
  const { service } = setup(t, { fetchManifest: async () => JSON.stringify(badManifest) });
  await assert.rejects(service.checkForUpdates(), /invalid or unapproved file entry/i);
});

test('rejects an untrusted resource URL before attempting download', async (t) => {
  const badManifest = structuredClone(manifest);
  badManifest.files[0].url = 'https://example.com/Main.css';
  let attempted = false;
  const { service } = setup(t, {
    fetchManifest: async () => JSON.stringify(badManifest),
    fetchResource: async () => { attempted = true; return Buffer.alloc(0); }
  });
  await assert.rejects(service.checkForUpdates(), /untrusted download URL/i);
  assert.equal(attempted, false);
});

test('rejects a hash mismatch and leaves no pending update pointer', async (t) => {
  const { service, userDataPath } = setup(t, {
    fetchResource: async () => Buffer.from('tampered content')
  });
  await assert.rejects(service.checkForUpdates(), /size did not match|SHA-256 verification failed/i);
  assert.equal(fs.existsSync(path.join(userDataPath, 'resource-updates', 'pending.json')), false);
});

test('rejects path traversal entries', async (t) => {
  const badManifest = structuredClone(manifest);
  badManifest.files[0].path = '../outside.css';
  const { service } = setup(t, { fetchManifest: async () => JSON.stringify(badManifest) });
  await assert.rejects(service.checkForUpdates(), /invalid or unapproved file entry/i);
});

test('applies verified staged resources through an atomic active-version pointer', async (t) => {
  const { service, userDataPath, appResourcePath } = setup(t);
  await service.checkForUpdates();
  const result = service.applyPendingUpdates();
  assert.equal(result.status, 'applied');
  assert.equal(result.fileCount, 2);
  const activePaths = service.getActiveStylesheetPaths();
  assert.equal(activePaths.length, 2);
  assert.deepEqual(fs.readFileSync(activePaths.find((p) => p.endsWith('css/Main.css'))), files['css/Main.css']);
  assert.deepEqual(fs.readFileSync(activePaths.find((p) => p.endsWith('css/Preset-overide.css'))), files['css/Preset-overide.css']);
  assert.equal(fs.existsSync(path.join(userDataPath, 'resource-updates', 'pending.json')), false);
  assert.equal(service.applyPendingUpdates().status, 'none');
  const restartedService = new ResourceUpdateService({ userDataPath, appResourcePath });
  assert.equal(restartedService.getStatus().status, 'active');
  const noChange = await service.checkForUpdates();
  assert.equal(noChange.status, 'up-to-date');
});

test('does not activate a staged file if its bytes have changed after download', async (t) => {
  const { service, userDataPath } = setup(t);
  await service.checkForUpdates();
  const pointer = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resource-updates', 'pending.json'), 'utf8'));
  const staged = path.join(userDataPath, 'resource-updates', 'staging', pointer.stageDirectory, 'css/Main.css');
  fs.writeFileSync(staged, 'tampered after download');
  assert.throws(() => service.applyPendingUpdates(), /failed integrity verification/i);
  assert.equal(service.getActiveStylesheetPaths().length, 0);
});

test('activates a partial update while retaining the other bundled stylesheet as fallback', async (t) => {
  const { service, appResourcePath, downloads } = setup(t);
  fs.writeFileSync(path.join(appResourcePath, 'css/Main.css'), files['css/Main.css']);
  const staged = await service.checkForUpdates();
  assert.equal(staged.status, 'staged');
  assert.equal(staged.fileCount, 1);
  assert.equal(downloads.length, 1);
  const applied = service.applyPendingUpdates();
  assert.equal(applied.status, 'applied');
  const active = service.getActiveStylesheetPaths();
  assert.equal(active.length, 1);
  assert.ok(active[0].endsWith('css/Preset-overide.css'));
});


test('stages the complete HTML, renderer, and stylesheet shell as one version', async (t) => {
  const shellFiles = {
    'css/find-music.css': Buffer.from('.find-music { display: block; }\\n'),
    'css/spotdl-integration.css': Buffer.from('.spotdl { display: block; }\\n'),
    'html/index.html': Buffer.from('<!doctype html><script src="../build/app-renderer.js"></script>'),
    'build/app-renderer.js': Buffer.from('window.__SLEEVE_RENDERER_READY__ = true;')
  };
  const shellEntries = Object.entries(shellFiles).map(([name, bytes]) => ({
    path: name,
    type: name === 'html/index.html' ? 'document' : name === 'build/app-renderer.js' ? 'script' : 'stylesheet',
    size: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    url: 'https://raw.githubusercontent.com/samuelgonzalez082012-dev/Sleeve-App/main/' + name
  }));
  const completeManifest = { ...manifest, files: [...manifest.files, ...shellEntries] };
  const { service } = setup(t, {
    fetchManifest: async () => JSON.stringify(completeManifest),
    fetchResource: async (url) => {
      const name = decodeURIComponent(new URL(url).pathname.split('/main/')[1]);
      return shellFiles[name] || files[name];
    }
  });

  const staged = await service.checkForUpdates();
  assert.equal(staged.status, 'staged');
  assert.equal(staged.fileCount, 6);
  assert.equal(service.applyPendingUpdates().status, 'applied');

  const entryPath = service.getActiveAppEntryPath();
  assert.ok(entryPath);
  assert.deepEqual(fs.readFileSync(entryPath), shellFiles['html/index.html']);
  const active = service.getActiveResourcePaths();
  assert.deepEqual(fs.readFileSync(active.get('build/app-renderer.js')), shellFiles['build/app-renderer.js']);
  assert.equal(service.getActiveStylesheetPaths().length, 4);
});

test('rolls back a newly activated app shell to the previous verified version', async (t) => {
  const shellFiles = {
    'css/find-music.css': Buffer.from('.find-music { display: block; }'),
    'css/spotdl-integration.css': Buffer.from('.spotdl { display: block; }'),
    'html/index.html': Buffer.from('<!doctype html><script src="../build/app-renderer.js"></script>'),
    'build/app-renderer.js': Buffer.from('window.__SLEEVE_RENDERER_READY__ = true;')
  };
  const makeManifest = (htmlBytes) => {
    const entries = Object.entries(shellFiles).map(([name, bytes]) => {
      const content = name === 'html/index.html' ? htmlBytes : bytes;
      return {
        path: name,
        type: name === 'html/index.html' ? 'document' : name === 'build/app-renderer.js' ? 'script' : 'stylesheet',
        size: content.length,
        sha256: crypto.createHash('sha256').update(content).digest('hex'),
        url: 'https://raw.githubusercontent.com/samuelgonzalez082012-dev/Sleeve-App/main/' + name
      };
    });
    return { ...manifest, files: [...manifest.files, ...entries] };
  };
  let htmlBytes = shellFiles['html/index.html'];
  const { service } = setup(t, {
    fetchManifest: async () => JSON.stringify(makeManifest(htmlBytes)),
    fetchResource: async (url) => {
      const name = decodeURIComponent(new URL(url).pathname.split('/main/')[1]);
      return name === 'html/index.html' ? htmlBytes : shellFiles[name] || files[name];
    }
  });
  await service.checkForUpdates();
  service.applyPendingUpdates();
  const firstEntry = service.getActiveAppEntryPath();
  assert.ok(firstEntry);

  htmlBytes = Buffer.from('<!doctype html><title>next version</title><script src="../build/app-renderer.js"></script>');
  await service.checkForUpdates();
  service.applyPendingUpdates();
  assert.notEqual(service.getActiveAppEntryPath(), firstEntry);
  assert.deepEqual(service.rollbackActiveUpdate(), { status: 'rolled-back' });
  assert.ok(service.getActiveAppEntryPath());
  assert.deepEqual(fs.readFileSync(service.getActiveAppEntryPath()), shellFiles['html/index.html']);
});
}

// ========== Update list ==========
{
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getResourceType, isSafeRelativePath } = require('../js/main/updates');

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
    if (target === 'html/index.html' || target === 'build/app-renderer.js') {
      assert.equal(entry.type, target === 'html/index.html' ? 'document' : 'script');
    } else {
      assert.doesNotMatch(target, /\.(js|mjs|cjs|html?|exe|dll|py|ps1|bat|sh|svg)$/i);
    }
  }
});

test('shared resource rules recognize CSS as stylesheets and safely support spaces', () => {
  assert.equal(getResourceType('Updater Test File.css'), 'stylesheet');
  assert.equal(getResourceType('html/index.html'), 'document');
  assert.equal(getResourceType('build/app-renderer.js'), 'script');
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
}

// ========== Update settings screen ==========
{
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Settings exposes manual resource update and restart controls', () => {
  const html = read('html/index.html');
  assert.match(html, /id="resourceUpdatesCheckBtn"/);
  assert.match(html, /id="resourceUpdatesRestartBtn"/);
  assert.match(html, /id="resourceUpdatesStatus"[^>]*role="status"/);
  assert.match(html, /Approved theme CSS, passive JSON data, and raster images can be included/);
});

test('renderer wires check, status, and restart actions through the preload bridge', () => {
  const renderer = read('js/renderer/settings.js');
  const preload = read('js/main/preload.js');
  assert.match(renderer, /window\.electronAPI\.checkResourceUpdates\(\)/);
  assert.match(renderer, /window\.electronAPI\.getResourceUpdateStatus\(\)/);
  assert.match(renderer, /window\.electronAPI\.restartToApplyResourceUpdates\(\)/);
  assert.match(renderer, /Restart Sleeve to apply the update/);
  assert.match(preload, /checkResourceUpdates: \(\) => ipcRenderer\.invoke\('resources:check-updates'\)/);
  assert.match(preload, /getResourceUpdateStatus: \(\) => ipcRenderer\.invoke\('resources:update-status'\)/);
  assert.match(preload, /restartToApplyResourceUpdates: \(\) => ipcRenderer\.invoke\('resources:restart-to-apply'\)/);
});

test('restart IPC is restricted to the primary window and requires staged updates', () => {
  const main = read('js/main/app.js');
  assert.match(main, /ipcMain\.handle\('resources:restart-to-apply'/);
  assert.match(main, /resources:restart-to-apply'[\s\S]*?assertPrimaryWindowSender\(event\)/);
  assert.match(main, /resources:restart-to-apply'[\s\S]*?status\.status !== 'staged'/);
  assert.match(main, /resources:restart-to-apply'[\s\S]*?app\.relaunch\(\)[\s\S]*?app\.exit\(0\)/);
});

test('Settings exposes an opt-in automatic update check toggle and schedule', () => {
  const html = read('html/index.html');
  const renderer = read('js/renderer/settings.js');
  const preload = read('js/main/preload.js');
  const main = read('js/main/app.js');
  assert.match(html, /id="resourceUpdatesAutoCheckToggle"/);
  assert.match(html, /checks when it starts and every 24 hours/);
  assert.match(renderer, /getResourceAutoCheckPreferences\(\)/);
  assert.match(renderer, /setResourceAutoChecks\(requestedValue\)/);
  assert.match(preload, /getResourceAutoCheckPreferences: \(\) => ipcRenderer\.invoke\('resources:auto-check-preferences'\)/);
  assert.match(preload, /setResourceAutoChecks: \(enabled\) => ipcRenderer\.invoke\('resources:set-auto-checks', enabled\)/);
  assert.match(main, /setInterval\(runAutomaticResourceCheck, 24 \* 60 \* 60 \* 1000\)/);
  assert.match(main, /setTimeout\(\(\) => \{[\s\S]*?runAutomaticResourceCheck\(\)/);
  assert.match(main, /automaticChecks/);
});
}
