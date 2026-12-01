/*
 * The in-app updater (checks, verifies and applies new screen files).
 *
 * - Which files may be updated
 * - Update service
 */
'use strict';

// ========== Which files may be updated ==========

const rules = (() => {

const path = require('node:path');

const APP_SHELL_TYPES = new Map([
  ['html/index.html', 'document'],
  ['build/app-renderer.js', 'script']
]);

const SAFE_RESOURCE_EXTENSIONS = new Set([
  '.css', '.json', '.png', '.jpg', '.jpeg', '.webp',
  '.woff', '.woff2', '.ttf', '.otf',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a',
  '.mp4', '.webm',
  '.txt', '.md', '.csv', '.xml', '.yaml', '.yml'
]);

// Spaces are supported inside names, but not at the beginning/end of a segment;
// trailing dots/spaces are rejected for Windows filesystem compatibility.
function isSafeRelativePath(value) {
  if (typeof value !== 'string' || !value || value.length > 180 ||
      path.isAbsolute(value) || value.startsWith('/') || value.includes('\\')) {
    return false;
  }
  return value.split('/').every((part) =>
    /^[A-Za-z0-9](?:[A-Za-z0-9._ -]*[A-Za-z0-9_-])?$/.test(part)
  );
}

function getResourceType(target) {
  if (APP_SHELL_TYPES.has(target)) return APP_SHELL_TYPES.get(target);
  if (/^themes\/.+\.css$/i.test(target)) return 'theme';
  if (/\.css$/i.test(target)) return 'stylesheet';
  if (/^(presets|metadata)\/.+\.json$/i.test(target)) return 'json';
  if (/^icons\/.+\.(png|jpe?g|webp)$/i.test(target)) return 'image';
  // Executable scripts and HTML are deliberately limited to the two exact
  // application-shell paths above; arbitrary repository JS/HTML is not loadable.
  if (/\.(?:js|mjs|cjs|html?)$/i.test(target)) return null;
  return SAFE_RESOURCE_EXTENSIONS.has(path.posix.extname(target).toLowerCase()) ? 'asset' : null;
}

return { APP_SHELL_TYPES, SAFE_RESOURCE_EXTENSIONS, isSafeRelativePath, getResourceType };
})();

// ========== Update service ==========

const service = (() => {

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { isSafeRelativePath, getResourceType } = rules;

const REPOSITORY = 'samuelgonzalez082012-dev/Sleeve-App';
const MANIFEST_URL = 'https://raw.githubusercontent.com/' + REPOSITORY + '/main/resource-updates/manifest.json';
const ALLOWED_RESOURCES = new Map([
  ['css/Main.css', 'stylesheet'],
  ['css/Preset-overide.css', 'stylesheet'],
  ['css/find-music.css', 'stylesheet'],
  ['css/spotdl-integration.css', 'stylesheet'],
  ['html/index.html', 'document'],
  ['build/app-renderer.js', 'script']
]);
const REQUIRED_STYLESHEETS = new Set([
  'css/Main.css', 'css/Preset-overide.css'
]);
const APP_SHELL_RESOURCES = new Set(ALLOWED_RESOURCES.keys());
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_RESOURCE_BYTES = 8 * 1024 * 1024;
const MAX_RESOURCE_COUNT = 100;
const MAX_TOTAL_RESOURCE_BYTES = 40 * 1024 * 1024;

function getAllowedResourceType(resourcePath) {
  if (ALLOWED_RESOURCES.has(resourcePath)) return ALLOWED_RESOURCES.get(resourcePath);
  if (!isSafeRelativePath(resourcePath)) return null;
  return getResourceType(resourcePath);
}

function getRepositorySourcePath(resourcePath) {
  return ALLOWED_RESOURCES.has(resourcePath) ? resourcePath : 'resource-library/' + resourcePath;
}
const REQUEST_TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 3;

function requestBuffer(rawUrl, maxBytes, redirects = 0) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(rawUrl); } catch { reject(new Error('Invalid update URL.')); return; }
    if (url.protocol !== 'https:' || url.hostname !== 'raw.githubusercontent.com' || url.username || url.password || url.port) {
      reject(new Error('Resource updates must use the trusted HTTPS GitHub raw host.'));
      return;
    }
    const request = https.get(url, { headers: { 'User-Agent': 'Sleeve-Resource-Updater/1', 'Accept': 'application/octet-stream' } }, (response) => {
      const status = response.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = response.headers.location;
        response.resume();
        if (!location || redirects >= MAX_REDIRECTS) {
          reject(new Error('Resource update redirect limit exceeded.'));
          return;
        }
        let next;
        try { next = new URL(location, url); } catch { reject(new Error('Invalid resource update redirect.')); return; }
        if (next.protocol !== 'https:' || next.hostname !== 'raw.githubusercontent.com' || next.username || next.password || next.port) {
          reject(new Error('Resource update redirected to an untrusted host.'));
          return;
        }
        requestBuffer(next.toString(), maxBytes, redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error('Resource server returned HTTP ' + status + '.'));
        return;
      }
      const declaredLength = Number(response.headers['content-length']);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        response.destroy();
        reject(new Error('Resource download exceeds the permitted size.'));
        return;
      }
      const chunks = [];
      let total = 0;
      response.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          response.destroy(new Error('Resource download exceeds the permitted size.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    });
    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error('Resource update request timed out.')));
    request.on('error', reject);
  });
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function ensureSafeDirectory(directory) {
  const resolved = path.resolve(directory);
  const parsed = path.parse(resolved);
  let current = parsed.root;
  for (const part of resolved.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error('Unsafe resource update directory: ' + current);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      fs.mkdirSync(current);
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe resource update directory: ' + current);
    }
  }
  return resolved;
}

function readRegularFile(filePath) {
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    return fs.readFileSync(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

class ResourceUpdateService {
  constructor(options = {}) {
    if (!options.userDataPath || !options.appResourcePath) {
      throw new TypeError('userDataPath and appResourcePath are required.');
    }
    this.userDataPath = path.resolve(options.userDataPath);
    this.appResourcePath = path.resolve(options.appResourcePath);
    this.fetchManifest = options.fetchManifest || (async () => {
      // The manifest is mutable at /main; bypass raw-CDN caches on every check.
      const bytes = await requestBuffer(MANIFEST_URL + '?cacheBust=' + Date.now(), MAX_MANIFEST_BYTES);
      return bytes.toString('utf8');
    });
    this.fetchResource = options.fetchResource || (async (url) => requestBuffer(url, MAX_RESOURCE_BYTES));
    this.inFlight = null;
    this.lastStatus = { status: 'idle', fileCount: 0, bytes: 0 };
  }

  get resourceDataPath() {
    return path.join(this.userDataPath, 'resources');
  }

  get updateDataPath() {
    return path.join(this.userDataPath, 'resource-updates');
  }

  get pendingPointerPath() {
    return path.join(this.updateDataPath, 'pending.json');
  }

  get preferencesPath() {
    return path.join(this.updateDataPath, 'preferences.json');
  }

  getPreferences() {
    const bytes = readRegularFile(this.preferencesPath);
    if (!bytes) return { automaticChecks: false };
    try {
      const parsed = JSON.parse(bytes.toString('utf8'));
      return { automaticChecks: parsed && parsed.schemaVersion === 1 && parsed.automaticChecks === true };
    } catch {
      return { automaticChecks: false };
    }
  }

  setAutomaticChecks(enabled) {
    if (typeof enabled !== 'boolean') throw new TypeError('Automatic update preference must be a boolean.');
    ensureSafeDirectory(this.updateDataPath);
    const temporaryPath = path.join(this.updateDataPath, 'preferences-' + crypto.randomUUID() + '.tmp');
    const backupPath = path.join(this.updateDataPath, 'preferences-' + crypto.randomUUID() + '.bak');
    const payload = JSON.stringify({ schemaVersion: 1, automaticChecks: enabled });
    let movedPrevious = false;
    try {
      fs.writeFileSync(temporaryPath, payload, { flag: 'wx', mode: 0o600 });
      if (fs.existsSync(this.preferencesPath)) {
        const stat = fs.lstatSync(this.preferencesPath);
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Automatic update preferences file is unsafe.');
        fs.renameSync(this.preferencesPath, backupPath);
        movedPrevious = true;
      }
      fs.renameSync(temporaryPath, this.preferencesPath);
      if (movedPrevious) fs.rmSync(backupPath, { force: true });
    } catch (error) {
      try { fs.rmSync(temporaryPath, { force: true }); } catch (_) {}
      if (movedPrevious && !fs.existsSync(this.preferencesPath) && fs.existsSync(backupPath)) {
        try { fs.renameSync(backupPath, this.preferencesPath); } catch (_) {}
      }
      throw error;
    }
    return this.getPreferences();
  }

  getStatus() {
    const pointerBytes = readRegularFile(this.pendingPointerPath);
    if (!pointerBytes) {
      if (this.lastStatus.status === 'applied') return { ...this.lastStatus };
      const active = this._readValidatedPointer(this.activePointerPath, 'active');
      if (active) {
        return {
          status: 'active',
          generatedAt: active.generatedAt,
          fileCount: active.files.length
        };
      }
      return { ...this.lastStatus };
    }
    let pointer;
    try { pointer = JSON.parse(pointerBytes.toString('utf8')); } catch { return { status: 'error', message: 'Pending resource update metadata is invalid.' }; }
    if (pointer.schemaVersion !== 1 || typeof pointer.stageDirectory !== 'string' ||
        !/^stage-[a-f0-9-]{36}$/.test(pointer.stageDirectory) ||
        !Array.isArray(pointer.files) || !Number.isSafeInteger(pointer.bytes)) {
      return { status: 'error', message: 'Pending resource update metadata is invalid.' };
    }
    return {
      status: 'staged',
      generatedAt: pointer.generatedAt,
      fileCount: pointer.files.length,
      bytes: pointer.bytes
    };
  }

  async checkForUpdates() {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this._checkForUpdates();
    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  async _checkForUpdates() {
    let manifestText;
    try {
      manifestText = await this.fetchManifest();
      if (typeof manifestText !== 'string' || Buffer.byteLength(manifestText, 'utf8') > MAX_MANIFEST_BYTES) {
        throw new Error('Resource manifest exceeds the permitted size.');
      }
      const manifest = JSON.parse(manifestText);
      this._validateManifest(manifest);

      const pendingPointer = this._readValidatedPointer(this.pendingPointerPath, 'pending');
      const pending = pendingPointer ? this._readPendingManifest() : null;
      const pendingStagePath = pendingPointer
        ? path.join(this.updateDataPath, 'staging', pendingPointer.stageDirectory)
        : null;
      if (pendingPointer) {
        ensureSafeDirectory(this.updateDataPath);
        ensureSafeDirectory(path.join(this.updateDataPath, 'staging'));
        const pendingStageStat = fs.lstatSync(pendingStagePath);
        if (!pendingStageStat.isDirectory() || pendingStageStat.isSymbolicLink()) {
          throw new Error('Previously staged resource directory is unsafe.');
        }
      }
      const activeByPath = this.getActiveResourcePaths();
      const changed = [];
      const carryForward = [];
      for (const entry of manifest.files) {
        const pendingEntry = pending && pending.files.find((item) => item.path === entry.path && item.sha256 === entry.sha256);
        if (pendingEntry) {
          carryForward.push(entry);
          continue;
        }

        // Refuse symlinked resource directories so an unexpected junction cannot
        // redirect even read-only baseline checks outside Sleeve's userData area.
        ensureSafeDirectory(this.resourceDataPath);
        const installedPath = path.join(this.resourceDataPath, entry.path);
        ensureSafeDirectory(path.dirname(installedPath));
        const bundledPath = path.join(this.appResourcePath, entry.path);
        const localBytes = readRegularFile(installedPath) || (activeByPath.has(entry.path) && readRegularFile(activeByPath.get(entry.path))) || readRegularFile(bundledPath);
        if (localBytes && sha256(localBytes) === entry.sha256) continue;
        changed.push(entry);
      }

      // A page update is one coherent shell: stage every shell member together,
      // even when some hashes are unchanged, so relative HTML references resolve
      // from the same immutable version directory after restart.
      if (changed.some((entry) => APP_SHELL_RESOURCES.has(entry.path))) {
        for (const entry of manifest.files) {
          if (APP_SHELL_RESOURCES.has(entry.path) &&
              !changed.some((item) => item.path === entry.path) &&
              !carryForward.some((item) => item.path === entry.path)) {
            changed.push(entry);
          }
        }
      }

      if (!changed.length) {
        if (pendingPointer && carryForward.length) {
          this.lastStatus = this.getStatus();
          return { ...this.lastStatus };
        }
        if (pendingPointer) {
          try { fs.rmSync(pendingStagePath, { recursive: true, force: true }); } catch (_) {}
          try { fs.rmSync(this.pendingPointerPath, { force: true }); } catch (_) {}
        }
        this.lastStatus = { status: 'up-to-date', fileCount: 0, bytes: 0, generatedAt: manifest.generatedAt };
        return { ...this.lastStatus };
      }

      const updateRoot = ensureSafeDirectory(this.updateDataPath);
      const stagingRoot = ensureSafeDirectory(path.join(updateRoot, 'staging'));
      const stageDirectory = 'stage-' + crypto.randomUUID();
      const stagePath = path.join(stagingRoot, stageDirectory);
      fs.mkdirSync(stagePath);

      let totalBytes = 0;
      const stagedFiles = [];
      try {
        // Carry forward still-current files from the previous staged version so
        // checking again cannot silently discard an update the user has not applied.
        for (const entry of carryForward) {
          const pendingFilePath = path.join(pendingStagePath, entry.path);
          ensureSafeDirectory(path.dirname(pendingFilePath));
          const bytes = readRegularFile(pendingFilePath);
          if (!bytes || bytes.length !== entry.size || sha256(bytes) !== entry.sha256) {
            throw new Error('A previously staged resource failed integrity verification: ' + entry.path + '.');
          }
          const destination = path.join(stagePath, entry.path);
          ensureSafeDirectory(path.dirname(destination));
          fs.writeFileSync(destination, bytes, { flag: 'wx', mode: 0o600 });
          totalBytes += bytes.length;
          stagedFiles.push({ path: entry.path, type: entry.type, size: bytes.length, sha256: entry.sha256 });
        }
        for (const entry of changed) {
          const bytes = Buffer.from(await this.fetchResource(entry.url));
          if (bytes.length !== entry.size || bytes.length > MAX_RESOURCE_BYTES) {
            throw new Error('Downloaded size did not match the manifest for ' + entry.path +
              ' (expected ' + entry.size + ' bytes, received ' + bytes.length + ').');
          }
          const digest = sha256(bytes);
          if (digest !== entry.sha256) {
            throw new Error('SHA-256 verification failed for ' + entry.path + '.');
          }
          const destination = path.join(stagePath, entry.path);
          ensureSafeDirectory(path.dirname(destination));
          fs.writeFileSync(destination, bytes, { flag: 'wx', mode: 0o600 });
          totalBytes += bytes.length;
          stagedFiles.push({ path: entry.path, type: entry.type, size: bytes.length, sha256: digest });
        }
        fs.writeFileSync(path.join(stagePath, 'manifest.json'), JSON.stringify({
          schemaVersion: 1,
          generatedAt: manifest.generatedAt,
          files: stagedFiles
        }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });

        const pointer = {
          schemaVersion: 1,
          stageDirectory,
          generatedAt: manifest.generatedAt,
          files: stagedFiles,
          bytes: totalBytes
        };
        const pointerTemp = path.join(updateRoot, 'pending-' + crypto.randomUUID() + '.tmp');
        fs.writeFileSync(pointerTemp, JSON.stringify(pointer, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
        this._publishPendingPointer(updateRoot, pointerTemp);
        if (pendingPointer && pendingStagePath && pendingStagePath !== stagePath) {
          try { fs.rmSync(pendingStagePath, { recursive: true, force: true }); } catch (_) {}
        }
      } catch (error) {
        fs.rmSync(stagePath, { recursive: true, force: true });
        throw error;
      }

      this.lastStatus = { status: 'staged', fileCount: stagedFiles.length, bytes: totalBytes, generatedAt: manifest.generatedAt };
      return { ...this.lastStatus };
    } catch (error) {
      this.lastStatus = { status: 'error', fileCount: 0, bytes: 0, message: error.message || 'Resource update failed.' };
      throw error;
    }
  }

  _publishPendingPointer(updateRoot, pointerTemp) {
    const backupPath = path.join(updateRoot, 'pending-' + crypto.randomUUID() + '.bak');
    let movedPrevious = false;
    try {
      if (fs.existsSync(this.pendingPointerPath)) {
        fs.renameSync(this.pendingPointerPath, backupPath);
        movedPrevious = true;
      }
      fs.renameSync(pointerTemp, this.pendingPointerPath);
      if (movedPrevious) { try { fs.rmSync(backupPath, { force: true }); } catch (_) {} }
    } catch (error) {
      if (movedPrevious && !fs.existsSync(this.pendingPointerPath) && fs.existsSync(backupPath)) {
        fs.renameSync(backupPath, this.pendingPointerPath);
      }
      throw error;
    }
  }


  get activePointerPath() {
    return path.join(this.resourceDataPath, 'active.json');
  }

  get previousPointerPath() {
    return path.join(this.resourceDataPath, 'previous.json');
  }

  getActiveAppEntryPath() {
    const active = this.getActiveResourcePaths();
    if (!Array.from(APP_SHELL_RESOURCES).every((resourcePath) => active.has(resourcePath))) return null;
    return active.get('html/index.html') || null;
  }

  rollbackActiveUpdate() {
    const previous = this._readValidatedPointer(this.previousPointerPath, 'active');
    if (previous) {
      const temporary = path.join(this.resourceDataPath, 'rollback-' + crypto.randomUUID() + '.tmp');
      fs.writeFileSync(temporary, JSON.stringify(previous, null, 2) + '\\n', { flag: 'wx', mode: 0o600 });
      this._publishPointer(this.activePointerPath, temporary, this.resourceDataPath);
      fs.rmSync(this.previousPointerPath, { force: true });
      return { status: 'rolled-back' };
    }
    fs.rmSync(this.activePointerPath, { force: true });
    return { status: 'bundled-fallback' };
  }

  _readValidatedPointer(pointerPath, kind) {
    const bytes = readRegularFile(pointerPath);
    if (!bytes) return null;
    let pointer;
    try { pointer = JSON.parse(bytes.toString('utf8')); } catch { return null; }
    const directoryKey = kind === 'pending' ? 'stageDirectory' : 'versionDirectory';
    const expectedPrefix = kind === 'pending' ? 'stage-' : 'version-';
    if (!pointer || pointer.schemaVersion !== 1 ||
        typeof pointer[directoryKey] !== 'string' ||
        !(new RegExp('^' + expectedPrefix + '[a-f0-9-]{36}$')).test(pointer[directoryKey]) ||
        !Array.isArray(pointer.files) || !pointer.files.length || pointer.files.length > MAX_RESOURCE_COUNT) return null;
    const seen = new Set();
    let totalBytes = 0;
    for (const item of pointer.files) {
      if (!item || getAllowedResourceType(item.path) !== item.type || seen.has(item.path) ||
          !Number.isSafeInteger(item.size) || item.size < 1 || item.size > MAX_RESOURCE_BYTES ||
          typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(item.sha256)) return null;
      totalBytes += item.size;
      if (totalBytes > MAX_TOTAL_RESOURCE_BYTES) return null;
      seen.add(item.path);
    }
    return pointer;
  }

  applyPendingUpdates() {
    const pending = this._readValidatedPointer(this.pendingPointerPath, 'pending');
    if (!pending) return { status: 'none' };

    const updateRoot = ensureSafeDirectory(this.updateDataPath);
    const stagingRoot = ensureSafeDirectory(path.join(updateRoot, 'staging'));
    const stagePath = path.join(stagingRoot, pending.stageDirectory);
    const stageStat = fs.lstatSync(stagePath);
    if (!stageStat.isDirectory() || stageStat.isSymbolicLink()) throw new Error('Staged resource directory is unsafe.');

    const versionRoot = ensureSafeDirectory(path.join(this.resourceDataPath, 'versions'));
    const versionDirectory = 'version-' + crypto.randomUUID();
    const versionPath = path.join(versionRoot, versionDirectory);
    fs.mkdirSync(versionPath);
    let committed = false;

    try {
      // Carry forward the previous active resources so partial feed updates are safe.
      const previous = this._readValidatedPointer(this.activePointerPath, 'active');
      if (previous) {
        const previousRoot = path.join(versionRoot, previous.versionDirectory);
        const previousStat = fs.lstatSync(previousRoot);
        if (!previousStat.isDirectory() || previousStat.isSymbolicLink()) throw new Error('Active resource directory is unsafe.');
        for (const item of previous.files) {
          const previousFilePath = path.join(previousRoot, item.path);
          ensureSafeDirectory(path.dirname(previousFilePath));
          const bytes = readRegularFile(previousFilePath);
          if (!bytes || bytes.length !== item.size || sha256(bytes) !== item.sha256) {
            throw new Error('An active resource failed integrity verification: ' + item.path);
          }
          const destination = path.join(versionPath, item.path);
          ensureSafeDirectory(path.dirname(destination));
          fs.writeFileSync(destination, bytes, { flag: 'wx', mode: 0o600 });
        }
      }

      const merged = new Map(previous ? previous.files.map((item) => [item.path, item]) : []);
      for (const item of pending.files) {
        const stagedFilePath = path.join(stagePath, item.path);
        ensureSafeDirectory(path.dirname(stagedFilePath));
        const bytes = readRegularFile(stagedFilePath);
        if (!bytes || bytes.length !== item.size || sha256(bytes) !== item.sha256) {
          throw new Error('A staged resource failed integrity verification: ' + item.path);
        }
        const destination = path.join(versionPath, item.path);
        ensureSafeDirectory(path.dirname(destination));
        fs.writeFileSync(destination, bytes, { flag: 'w', mode: 0o600 });
        merged.set(item.path, item);
      }

      const activePointer = {
        schemaVersion: 1,
        versionDirectory,
        generatedAt: pending.generatedAt,
        files: Array.from(merged.values())
      };
      // Keep the last known-good pointer until the newly loaded page proves
      // it can start. The version directory itself is retained for rollback.
      if (previous) {
        const previousTemp = path.join(this.resourceDataPath, 'previous-' + crypto.randomUUID() + '.tmp');
        fs.writeFileSync(previousTemp, JSON.stringify(previous, null, 2) + '\\n', { flag: 'wx', mode: 0o600 });
        this._publishPointer(this.previousPointerPath, previousTemp, this.resourceDataPath);
      } else {
        fs.rmSync(this.previousPointerPath, { force: true });
      }
      const pointerTemp = path.join(this.resourceDataPath, 'active-' + crypto.randomUUID() + '.tmp');
      fs.writeFileSync(pointerTemp, JSON.stringify(activePointer, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      this._publishPointer(this.activePointerPath, pointerTemp, this.resourceDataPath);
      committed = true;

      // Cleanup must never roll back a committed active pointer.
      try { fs.rmSync(stagePath, { recursive: true, force: true }); } catch (_) {}
      try { fs.rmSync(this.pendingPointerPath, { force: true }); } catch (_) {}
      this.lastStatus = { status: 'applied', fileCount: pending.files.length, bytes: pending.bytes || 0, generatedAt: pending.generatedAt };
      return { ...this.lastStatus };
    } catch (error) {
      if (!committed) fs.rmSync(versionPath, { recursive: true, force: true });
      throw error;
    }
  }

  _publishPointer(destination, temporary, parentDirectory) {
    const backup = path.join(parentDirectory, 'pointer-' + crypto.randomUUID() + '.bak');
    let moved = false;
    try {
      if (fs.existsSync(destination)) {
        fs.renameSync(destination, backup);
        moved = true;
      }
      fs.renameSync(temporary, destination);
      if (moved) { try { fs.rmSync(backup, { force: true }); } catch (_) {} }
    } catch (error) {
      if (moved && !fs.existsSync(destination) && fs.existsSync(backup)) fs.renameSync(backup, destination);
      throw error;
    }
  }

  getActiveResourcePaths() {
    const pointer = this._readValidatedPointer(this.activePointerPath, 'active');
    if (!pointer) return new Map();
    const versionRoot = ensureSafeDirectory(path.join(this.resourceDataPath, 'versions'));
    const versionPath = path.join(versionRoot, pointer.versionDirectory);
    let stat;
    try { stat = fs.lstatSync(versionPath); }
    catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
    if (!stat.isDirectory() || stat.isSymbolicLink()) return new Map();

    const paths = new Map();
    for (const item of pointer.files) {
      const filePath = path.join(versionPath, item.path);
      ensureSafeDirectory(path.dirname(filePath));
      const bytes = readRegularFile(filePath);
      if (bytes && bytes.length === item.size && sha256(bytes) === item.sha256) paths.set(item.path, filePath);
    }
    return paths;
  }

  getActiveStylesheetPaths() {
    return Array.from(this.getActiveResourcePaths().entries())
      .filter(([resourcePath]) => getAllowedResourceType(resourcePath) === 'stylesheet')
      .map(([, filePath]) => filePath);
  }

  _readPendingManifest() {
    const pointer = this._readValidatedPointer(this.pendingPointerPath, 'pending');
    if (!pointer) return null;
    const stagePath = path.join(this.updateDataPath, 'staging', pointer.stageDirectory);
    const manifestBytes = readRegularFile(path.join(stagePath, 'manifest.json'));
    if (!manifestBytes) return null;
    try { return JSON.parse(manifestBytes.toString('utf8')); } catch { return null; }
  }

  _validateManifest(manifest) {
    if (!manifest || manifest.schemaVersion !== 1 || typeof manifest.generatedAt !== 'string' ||
        !Number.isFinite(Date.parse(manifest.generatedAt)) || !Array.isArray(manifest.files) ||
        manifest.files.length < REQUIRED_STYLESHEETS.size || manifest.files.length > MAX_RESOURCE_COUNT) {
      throw new Error('Resource manifest has an unsupported or invalid schema.');
    }
    const seen = new Set();
    let totalBytes = 0;
    for (const entry of manifest.files) {
      const allowedType = entry && getAllowedResourceType(entry.path);
      if (!entry || typeof entry.path !== 'string' || !allowedType || allowedType !== entry.type ||
          seen.has(entry.path) || !Number.isSafeInteger(entry.size) || entry.size < 1 ||
          entry.size > MAX_RESOURCE_BYTES || typeof entry.sha256 !== 'string' ||
          !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
        throw new Error('Resource manifest contains an invalid or unapproved file entry.');
      }
      totalBytes += entry.size;
      if (totalBytes > MAX_TOTAL_RESOURCE_BYTES) throw new Error('Resource manifest exceeds the total download limit.');
      seen.add(entry.path);
      let url;
      try { url = new URL(entry.url); } catch { throw new Error('Resource manifest contains an invalid download URL.'); }
      const sourcePath = getRepositorySourcePath(entry.path).split('/').map(encodeURIComponent).join('/');
      const expectedMainPath = '/' + REPOSITORY + '/main/' + sourcePath;
      const expectedCommitPath = url.pathname.match(/^\/samuelgonzalez082012-dev\/Sleeve-App\/([a-f0-9]{40})\//);
      const isTrustedPath = url.pathname === expectedMainPath ||
        (expectedCommitPath && url.pathname === '/' + REPOSITORY + '/' + expectedCommitPath[1] + '/' + sourcePath);
      if (url.protocol !== 'https:' || url.hostname !== 'raw.githubusercontent.com' ||
          url.username || url.password || url.port || url.search || url.hash || !isTrustedPath) {
        throw new Error('Resource manifest contains an untrusted download URL.');
      }
    }
    for (const requiredPath of REQUIRED_STYLESHEETS) {
      if (!seen.has(requiredPath)) throw new Error('Resource manifest is missing a required bundled stylesheet.');
    }
  }
}

return { ResourceUpdateService, MANIFEST_URL, ALLOWED_RESOURCES, REQUIRED_STYLESHEETS, APP_SHELL_RESOURCES, getAllowedResourceType, getRepositorySourcePath, sha256, requestBuffer };
})();

module.exports = { ...rules, ...service };
