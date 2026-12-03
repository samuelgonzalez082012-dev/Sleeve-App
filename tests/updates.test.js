'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { ResourceUpdateService, gitBlobSha, getResourceType, RENDERER_FILES } = require('../js/main/updates');

function blob(pathname, bytes) {
  return { path: pathname, type: 'blob', mode: '100644', size: bytes.length, sha: gitBlobSha(bytes) };
}
function fixture(t, content = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sleeve-updater-'));
  const userDataPath = path.join(root, 'userdata');
  const appResourcePath = path.join(root, 'app');
  fs.mkdirSync(userDataPath, { recursive: true });
  const files = {
    'html/index.html': Buffer.from('<!doctype html><script src="../build/app-renderer.js"></script>'),
    'css/Main.css': Buffer.from('body{}'),
    'css/Preset-overide.css': Buffer.from(':root{}'),
    'css/theme-studio.css': Buffer.from('.theme-studio-modal{}'),
    'js/renderer/helpers.js': Buffer.from("'use strict';\n"),
    'js/renderer/startup.js': Buffer.from('window.startup = true;'),
    'js/renderer/library.js': Buffer.from('window.library = true;'),
    'js/renderer/settings.js': Buffer.from('window.settings = true;'),
    'js/renderer/tracks.js': Buffer.from('window.tracks = true;'),
    'js/renderer/playlists.js': Buffer.from('window.playlists = true;'),
    'js/renderer/views.js': Buffer.from('window.views = true; window.statisticsPage = true;'),
    'js/renderer/find-music.js': Buffer.from('window.findMusic = true;'),
    'js/renderer/addons.js': Buffer.from('window.addons = true;'),
    'js/renderer/theme-studio.js': Buffer.from('window.themeStudio = true;'),
    'js/main/network.js': Buffer.from('module.exports = { value: 1 };'),
    'js/main/downloads.js': Buffer.from('module.exports = {};'),
    'js/main/find-music.js': Buffer.from('module.exports = {};'),
    'js/main/preload.js': Buffer.from('/* preload */')
  };
  Object.assign(files, content);
  const snapshot = () => ({
    commit: crypto.createHash('sha1').update(Object.values(files).map((b) => gitBlobSha(b)).join('')).digest('hex'),
    entries: Object.entries(files).map(([name, bytes]) => blob(name, bytes))
  });
  const downloads = [];
  const service = new ResourceUpdateService({
    userDataPath, appResourcePath,
    fetchTree: async () => snapshot(),
    fetchResource: async (url) => {
      downloads.push(url);
      const name = decodeURIComponent(new URL(url).pathname.split('/').slice(4).join('/'));
      const item = Object.entries(files).find(([key]) => key === name);
      if (!item) throw new Error('Missing fixture ' + name);
      return item[1];
    }
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { service, files, downloads, userDataPath, appResourcePath, snapshot };
}

test('repository browser lists, inspects and downloads files outside the updater allowlist', async (t) => {
  const extra = {
    'js/main/app.js': Buffer.from('module.exports = "bootstrap";'),
    'js/main/updates.js': Buffer.from('module.exports = "updater";'),
    'package.json': Buffer.from('{"name":"sleeve"}'),
    'assets/example.bin': Buffer.from([0, 1, 2, 255])
  };
  const { service, files } = fixture(t, extra);
  const listing = await service.listRepositoryFiles();
  assert.equal(listing.fileCount, Object.keys(files).length);
  assert.ok(listing.files.some((item) => item.path === 'js/main/app.js' && !item.updateSupported));
  assert.ok(listing.files.some((item) => item.path === 'js/main/updates.js' && !item.updateSupported));
  assert.ok(listing.files.some((item) => item.path === 'assets/example.bin' && item.downloadable));

  const inspected = await service.inspectRepositoryFile('js/main/app.js');
  assert.equal(inspected.isText, true);
  assert.equal(inspected.preview, 'module.exports = "bootstrap";');
  const binary = await service.inspectRepositoryFile('assets/example.bin');
  assert.equal(binary.isText, false);
  const downloaded = await service.downloadRepositoryFile('assets/example.bin');
  assert.deepEqual(downloaded.bytes, extra['assets/example.bin']);
  await assert.rejects(service.inspectRepositoryFile('../outside.txt'), /valid repository file path/);
});

test('automatic check preferences persist', (t) => {
  const { service, userDataPath, appResourcePath } = fixture(t);
  assert.deepEqual(service.getPreferences(), { automaticChecks: false });
  service.setAutomaticChecks(true);
  assert.deepEqual(new ResourceUpdateService({ userDataPath, appResourcePath }).getPreferences(), { automaticChecks: true });
  assert.throws(() => service.setAutomaticChecks('yes'), /boolean/);
});

test('compares GitHub tree, downloads only approved new files and verifies Git blob hashes', async (t) => {
  const { service, downloads, files, userDataPath } = fixture(t);
  const result = await service.checkForUpdates();
  assert.equal(result.status, 'staged');
  assert.equal(result.fileCount, Object.keys(files).length);
  assert.equal(downloads.length, Object.keys(files).length);
  const pointer = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resource-updates', 'pending.json'), 'utf8'));
  const stage = path.join(userDataPath, 'resource-updates', 'staging', pointer.stageDirectory);
  assert.deepEqual(fs.readFileSync(path.join(stage, 'css/Main.css')), files['css/Main.css']);
});

test('activates renderer bundle and external Electron modules from a writable version directory', async (t) => {
  const { service, files } = fixture(t);
  await service.checkForUpdates();
  assert.equal(service.applyPendingUpdates().status, 'applied');
  const entry = service.getActiveAppEntryPath();
  assert.ok(entry && fs.existsSync(entry));
  const active = service.getActiveResourcePaths();
  assert.ok(fs.existsSync(active.get('build/app-renderer.js')));
  const rendererBundle = fs.readFileSync(active.get('build/app-renderer.js'), 'utf8');
  assert.ok(rendererBundle.includes('window.__SLEEVE_RENDERER_READY__'));
  assert.ok(rendererBundle.includes('window.themeStudio = true;'), 'managed renderer bundle must include Theme Studio source');
  assert.ok(RENDERER_FILES.includes('js/renderer/theme-studio.js'), 'Theme Studio must be a required managed renderer source');
  assert.ok(rendererBundle.includes('window.statisticsPage = true;'), 'managed views.js source must include Statistics page logic');
  assert.ok(RENDERER_FILES.includes('js/renderer/views.js'), 'Statistics page logic must ship inside the updater-managed views.js source');
  assert.ok(!RENDERER_FILES.includes('js/renderer/statistics.js'), 'Statistics must not require a new updater-managed file');
  assert.ok(service.getActiveMainModulePath('network.js').endsWith(path.join('js','main','network.js')));
  assert.deepEqual(fs.readFileSync(active.get('css/Main.css')), files['css/Main.css']);
  assert.deepEqual(fs.readFileSync(active.get('css/theme-studio.css')), files['css/theme-studio.css']);
});

test('re-downloads an active file if its local bytes no longer match the recorded Git object', async (t) => {
  const { service, downloads, userDataPath, files } = fixture(t);
  await service.checkForUpdates();
  service.applyPendingUpdates();
  const active = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resources', 'active.json'), 'utf8'));
  const activeFile = path.join(userDataPath, 'resources', 'versions', active.versionDirectory, 'css/Main.css');
  fs.writeFileSync(activeFile, 'tampered local copy');
  const before = downloads.length;
  const result = await service.checkForUpdates();
  assert.equal(result.status, 'staged');
  assert.equal(result.fileCount, 1);
  assert.equal(downloads.length, before + 1);
  service.applyPendingUpdates();
  assert.deepEqual(fs.readFileSync(service.getActiveResourcePaths().get('css/Main.css')), files['css/Main.css']);
});

test('detects repository deletions only for previously managed files and preserves unrelated user files', async (t) => {
  const { service, files, userDataPath } = fixture(t);
  await service.checkForUpdates();
  service.applyPendingUpdates();
  const userFile = path.join(userDataPath, 'resources', 'my-own-file.txt');
  fs.writeFileSync(userFile, 'keep');
  const active = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resources', 'active.json'), 'utf8'));
  fs.rmSync(path.join(userDataPath, 'resources', 'versions', active.versionDirectory, 'js/main/downloads.js'));
  delete files['js/main/downloads.js'];
  const next = await service.checkForUpdates();
  assert.equal(next.status, 'staged');
  const pending = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resource-updates', 'pending.json'), 'utf8'));
  assert.deepEqual(pending.deleted, ['js/main/downloads.js']);
  service.applyPendingUpdates();
  assert.equal(service.getActiveMainModulePath('downloads.js'), null);
  assert.equal(fs.readFileSync(userFile, 'utf8'), 'keep');
});

test('compares the first scan with packaged files and downloads only the differences', async (t) => {
  const { service, files, downloads, appResourcePath, userDataPath } = fixture(t);
  for (const [name, bytes] of Object.entries(files)) {
    const destination = path.join(appResourcePath, name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, bytes);
  }
  const noChange = await service.checkForUpdates();
  assert.equal(noChange.status, 'up-to-date');
  assert.equal(downloads.length, 0);

  files['css/Main.css'] = Buffer.from('body{color:blue}');
  const changed = await service.checkForUpdates();
  assert.equal(changed.status, 'staged');
  assert.equal(changed.fileCount, 1);
  assert.equal(downloads.length, 1);
  const pending = JSON.parse(fs.readFileSync(path.join(userDataPath, 'resource-updates', 'pending.json'), 'utf8'));
  assert.equal(pending.bundled.length, Object.keys(files).length - 1);
  service.applyPendingUpdates();
  assert.deepEqual(fs.readFileSync(service.getActiveResourcePaths().get('css/Main.css')), files['css/Main.css']);
});

test('downloads only changed files on subsequent scans', async (t) => {
  const { service, files, downloads } = fixture(t);
  await service.checkForUpdates();
  service.applyPendingUpdates();
  const before = downloads.length;
  files['css/Main.css'] = Buffer.from('body{color:red}');
  const result = await service.checkForUpdates();
  assert.equal(result.status, 'staged');
  assert.equal(downloads.length, before + 1);
  assert.equal(result.fileCount, 1);
});

test('rolls back to the previous known-good version', async (t) => {
  const { service, files } = fixture(t);
  await service.checkForUpdates();
  service.applyPendingUpdates();
  const first = service.getActiveAppEntryPath();
  files['html/index.html'] = Buffer.from('<!doctype html><title>next</title>');
  await service.checkForUpdates();
  service.applyPendingUpdates();
  assert.notEqual(service.getActiveAppEntryPath(), first);
  assert.deepEqual(service.rollbackActiveUpdate(), { status: 'rolled-back' });
  assert.equal(fs.readFileSync(service.getActiveAppEntryPath(), 'utf8'), '<!doctype html><script src="../build/app-renderer.js"></script>');
});

test('rejects unsupported executable paths and incomplete repository trees', async (t) => {
  assert.equal(getResourceType('js/main/app.js'), null);
  assert.equal(getResourceType('js/renderer/helpers.js'), 'renderer-script');
  assert.equal(getResourceType('../outside.js'), null);
  assert.equal(getResourceType('js/main/app.js'), null);
  assert.equal(getResourceType('js/main/updates.js'), null);
  assert.equal(getResourceType('CON.css'), null);
  const { service } = fixture(t);
  service.fetchTree = async () => ({ commit: 'a'.repeat(40), entries: [] });
  await assert.rejects(service.checkForUpdates(), /missing required Sleeve application files/);
});
