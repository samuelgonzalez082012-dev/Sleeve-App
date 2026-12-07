/*
 * Sleeve's transactional GitHub updater.
 *
 * The remote Git tree is the source of truth. The managed update pipeline only
 * accepts allowlisted application files; the separate repository browser is read-only.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const vm = require('node:vm');

const REPOSITORY = 'samuelgonzalez082012-dev/Sleeve-App';
const BRANCH = 'main';
const API_ROOT = 'https://api.github.com/repos/' + REPOSITORY;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_REPOSITORY_FILE_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES = 48 * 1024 * 1024;
const MAX_FILES = 500;
const TIMEOUT_MS = 20000;
const RENDERER_FILES = [
  'helpers.js', 'startup.js', 'library.js', 'settings.js', 'tracks.js',
  'playlists.js', 'views.js', 'find-music.js', 'addons.js', 'theme-studio.js'
].map((name) => 'js/renderer/' + name);
const MAIN_MODULES = new Set(['network.js', 'downloads.js', 'find-music.js', 'preload.js']);
const APP_SHELL_RESOURCES = new Set([
  'html/index.html',
  'css/Main.css',
  'css/Preset-overide.css',
  'css/find-music.css',
  'css/spotdl-integration.css',
  'css/theme-studio.css'
]);

function isSafeRelativePath(value) {
  if (typeof value !== 'string' || !value || value.length > 240 ||
      value.startsWith('/') || value.includes('\\') || path.posix.isAbsolute(value)) return false;
  return value.split('/').every((part) => {
    if (!part || part === '.' || part === '..' ||
        !/^[A-Za-z0-9](?:[A-Za-z0-9._ -]*[A-Za-z0-9_-])?$/.test(part)) return false;
    return !/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i.test(part);
  });
}

function getResourceType(resourcePath) {
  if (!isSafeRelativePath(resourcePath)) return null;
  if (resourcePath === 'html/index.html') return 'document';
  if (/^css\/.+\.css$/i.test(resourcePath)) return 'stylesheet';
  if (/^js\/renderer\/[A-Za-z0-9._-]+\.js$/i.test(resourcePath)) return 'renderer-script';
  if (/^js\/main\/(?:network|downloads|find-music|preload)\.js$/i.test(resourcePath)) return 'main-script';
  if (/^resource-library\/.+\.css$/i.test(resourcePath)) return 'theme';
  if (/^resource-library\/.+\.json$/i.test(resourcePath)) return 'json';
  if (/^resource-library\/.+\.(?:png|jpe?g|webp)$/i.test(resourcePath)) return 'image';
  if (/^resource-library\/.+\.(?:woff2?|ttf|otf|mp3|wav|ogg|flac|m4a|mp4|webm|txt|md|csv|xml|ya?ml)$/i.test(resourcePath)) return 'asset';
  if (resourcePath === 'build/app-renderer.js') return 'generated-renderer';
  return null;
}

function getAllowedResourceType(resourcePath) {
  return getResourceType(resourcePath);
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function gitBlobSha(bytes) {
  return crypto.createHash('sha1')
    .update(Buffer.from('blob ' + bytes.length + '\0'))
    .update(bytes)
    .digest('hex');
}

function ensureSafeDirectory(directory) {
  const resolved = path.resolve(directory);
  const parsed = path.parse(resolved);
  let current = parsed.root;
  for (const part of resolved.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe updater directory: ' + current);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      fs.mkdirSync(current);
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe updater directory: ' + current);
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

function readContainedFile(root, relativePath) {
  if (!isSafeRelativePath(relativePath)) return null;
  let current = path.resolve(root);
  try {
    const rootStat = fs.lstatSync(current);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const parts = relativePath.split('/');
  for (const part of parts.slice(0, -1)) {
    current = path.join(current, part);
    try {
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  const target = path.join(current, parts[parts.length - 1]);
  try {
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    return fs.readFileSync(target);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function readAppResourceFile(root, relativePath) {
  if (!isSafeRelativePath(relativePath)) return null;
  const resolvedRoot = path.resolve(root);
  let rootStat;
  try { rootStat = fs.lstatSync(resolvedRoot); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (rootStat.isSymbolicLink()) return null;
  if (rootStat.isDirectory()) return readContainedFile(resolvedRoot, relativePath);
  // In packaged Electron builds app.getAppPath() commonly resolves to app.asar.
  // Electron's fs patch exposes archive members as virtual paths below that file.
  if (rootStat.isFile() && /\.asar$/i.test(resolvedRoot)) {
    return readRegularFile(path.join(resolvedRoot, relativePath));
  }
  return null;
}

function requestBuffer(rawUrl, maxBytes, redirects = 0) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(rawUrl); } catch { reject(new Error('Invalid updater URL.')); return; }
    if (url.protocol !== 'https:' ||
        !['api.github.com', 'raw.githubusercontent.com'].includes(url.hostname) ||
        url.username || url.password || url.port) {
      reject(new Error('Updater requests must use official GitHub HTTPS endpoints.'));
      return;
    }
    const request = https.get(url, {
      headers: {
        'User-Agent': 'Sleeve-Updater/2',
        'Accept': url.hostname === 'api.github.com' ? 'application/vnd.github+json' : 'application/octet-stream',
        'X-GitHub-Api-Version': '2022-11-28'
      }
    }, (response) => {
      const status = response.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = response.headers.location;
        response.resume();
        if (!location || redirects >= 3) return reject(new Error('GitHub redirect limit exceeded.'));
        let next;
        try { next = new URL(location, url); } catch { return reject(new Error('Invalid GitHub redirect.')); }
        if (next.protocol !== 'https:' || next.hostname !== url.hostname) {
          return reject(new Error('GitHub redirected the updater to an untrusted host.'));
        }
        requestBuffer(next.href, maxBytes, redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        return reject(new Error('GitHub returned HTTP ' + status + '.'));
      }
      const declared = Number(response.headers['content-length']);
      if (Number.isFinite(declared) && declared > maxBytes) {
        response.destroy();
        return reject(new Error('Updater response exceeds the permitted size.'));
      }
      const chunks = [];
      let total = 0;
      response.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          response.destroy(new Error('Updater response exceeds the permitted size.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', reject);
    });
    request.setTimeout(TIMEOUT_MS, () => request.destroy(new Error('GitHub request timed out.')));
    request.on('error', reject);
  });
}

function atomicWrite(filePath, bytes) {
  ensureSafeDirectory(path.dirname(filePath));
  const temporary = filePath + '.' + crypto.randomUUID() + '.tmp';
  const backup = filePath + '.' + crypto.randomUUID() + '.bak';
  let movedPrevious = false;
  fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
  try {
    if (fs.existsSync(filePath)) {
      const stat = fs.lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Updater pointer is unsafe.');
      fs.renameSync(filePath, backup);
      movedPrevious = true;
    }
    fs.renameSync(temporary, filePath);
    if (movedPrevious) { try { fs.rmSync(backup, { force: true }); } catch (_) {} }
  } catch (error) {
    if (movedPrevious && !fs.existsSync(filePath) && fs.existsSync(backup)) {
      try { fs.renameSync(backup, filePath); } catch (_) {}
    }
    try { fs.rmSync(temporary, { force: true }); } catch (_) {}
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
    this.fetchTree = options.fetchTree || (async () => {
      const commitBytes = await requestBuffer(API_ROOT + '/commits/' + BRANCH, 1024 * 1024);
      const commit = JSON.parse(commitBytes.toString('utf8'));
      if (!commit || !/^[a-f0-9]{40}$/i.test(commit.sha || '') ||
          !commit.commit || !commit.commit.tree || !/^[a-f0-9]{40}$/i.test(commit.commit.tree.sha || '')) {
        throw new Error('GitHub returned an invalid repository commit.');
      }
      const treeBytes = await requestBuffer(API_ROOT + '/git/trees/' + commit.commit.tree.sha + '?recursive=1', 8 * 1024 * 1024);
      const tree = JSON.parse(treeBytes.toString('utf8'));
      if (!Array.isArray(tree.tree) || tree.truncated) throw new Error('GitHub repository tree is incomplete; refusing to update.');
      return { commit: commit.sha, message: String(commit.commit.message || '').slice(0, 20000), entries: tree.tree };
    });
    this.fetchResource = options.fetchResource || (async (url) => requestBuffer(url, MAX_REPOSITORY_FILE_BYTES));
    this.inFlight = null;
    this.lastStatus = { status: 'idle', fileCount: 0, bytes: 0 };
  }

  get resourceDataPath() { return path.join(this.userDataPath, 'resources'); }
  get updateDataPath() { return path.join(this.userDataPath, 'resource-updates'); }
  get pendingPointerPath() { return path.join(this.updateDataPath, 'pending.json'); }
  get preferencesPath() { return path.join(this.updateDataPath, 'preferences.json'); }
  get activePointerPath() { return path.join(this.resourceDataPath, 'active.json'); }
  get previousPointerPath() { return path.join(this.resourceDataPath, 'previous.json'); }

  getPreferences() {
    const bytes = readRegularFile(this.preferencesPath);
    if (!bytes) return { automaticChecks: false };
    try {
      const parsed = JSON.parse(bytes.toString('utf8'));
      return { automaticChecks: parsed.schemaVersion === 1 && parsed.automaticChecks === true };
    } catch { return { automaticChecks: false }; }
  }

  setAutomaticChecks(enabled) {
    if (typeof enabled !== 'boolean') throw new TypeError('Automatic update preference must be a boolean.');
    ensureSafeDirectory(this.updateDataPath);
    atomicWrite(this.preferencesPath, Buffer.from(JSON.stringify({ schemaVersion: 1, automaticChecks: enabled })));
    return this.getPreferences();
  }

  getStatus() {
    const pending = this._readPointer(this.pendingPointerPath, 'pending');
    if (pending) return {
      status: 'staged', generatedAt: pending.generatedAt, changelog: pending.changelog || '',
      fileCount: pending.changed.length + pending.deleted.length,
      bytes: pending.bytes
    };
    const active = this._readPointer(this.activePointerPath, 'active');
    if (active) return { status: 'active', generatedAt: active.generatedAt, fileCount: active.files.length };
    return { ...this.lastStatus };
  }

  // Read-only repository browser. This deliberately does not feed files into the
  // managed update/staging/activation pipeline.
  async listRepositoryFiles() {
    const snapshot = await this.fetchTree();
    if (!snapshot || !/^[a-f0-9]{40}$/i.test(snapshot.commit || '') || !Array.isArray(snapshot.entries)) {
      throw new Error('GitHub returned an invalid repository tree.');
    }
    const files = snapshot.entries.filter((item) => item && item.type === 'blob').map((item) => {
      if (typeof item.path !== 'string' || !/^[a-f0-9]{40}$/i.test(item.sha || '') ||
          !Number.isSafeInteger(item.size) || item.size < 0) {
        throw new Error('GitHub returned invalid file metadata.');
      }
      return {
        path: item.path, size: item.size, blobSha: item.sha.toLowerCase(), mode: item.mode,
        objectType: item.mode === '120000' ? 'symlink' : 'file',
        downloadable: true, updateSupported: !!getResourceType(item.path)
      };
    }).sort((a, b) => a.path.localeCompare(b.path));
    return { commit: snapshot.commit, fileCount: files.length, files };
  }

  async _getRepositoryFile(relativePath) {
    if (typeof relativePath !== 'string' || !relativePath || relativePath.length > 4096 ||
        relativePath.split('/').some((part) => !part || part === '.' || part === '..' || part.includes('\\') || /[\x00-\x1f]/.test(part))) {
      throw new TypeError('Choose a valid repository file path.');
    }
    const snapshot = await this.fetchTree();
    if (!snapshot || !/^[a-f0-9]{40}$/i.test(snapshot.commit || '') || !Array.isArray(snapshot.entries)) {
      throw new Error('GitHub returned an invalid repository tree.');
    }
    const item = snapshot.entries.find((entry) => entry && entry.type === 'blob' && entry.path === relativePath);
    if (!item || !/^[a-f0-9]{40}$/i.test(item.sha || '') || !Number.isSafeInteger(item.size) ||
        item.size < 0 || item.size > MAX_REPOSITORY_FILE_BYTES) {
      throw new Error('The selected file is unavailable or exceeds GitHub\'s 100 MB file limit.');
    }
    const url = 'https://raw.githubusercontent.com/' + REPOSITORY + '/' + snapshot.commit + '/' +
      relativePath.split('/').map(encodeURIComponent).join('/');
    const bytes = Buffer.from(await this.fetchResource(url));
    if (bytes.length !== item.size || gitBlobSha(bytes) !== item.sha.toLowerCase()) {
      throw new Error('Repository file integrity verification failed: ' + relativePath);
    }
    return { path: item.path, size: item.size, blobSha: item.sha.toLowerCase(), mode: item.mode,
      objectType: item.mode === '120000' ? 'symlink' : 'file', commit: snapshot.commit, bytes };
  }

  async inspectRepositoryFile(relativePath) {
    const file = await this._getRepositoryFile(relativePath);
    let preview = null;
    let isText = false;
    let previewTruncated = false;
    if (file.bytes.length <= 1024 * 1024) {
      try {
        const decoder = new TextDecoder('utf-8', { fatal: true });
        const decoded = decoder.decode(file.bytes);
        previewTruncated = decoded.length > 64000;
        preview = previewTruncated ? decoded.slice(0, 64000) : decoded;
        isText = true;
      } catch (_) {}
    }
    return { path: file.path, size: file.size, blobSha: file.blobSha, mode: file.mode,
      objectType: file.objectType, commit: file.commit, isText, preview, previewTruncated };
  }

  async downloadRepositoryFile(relativePath) {
    const file = await this._getRepositoryFile(relativePath);
    return { path: file.path, size: file.size, bytes: file.bytes };
  }

  async checkForUpdates() {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this._checkForUpdates();
    try { return await this.inFlight; } finally { this.inFlight = null; }
  }

  async _checkForUpdates() {
    try {
      const snapshot = await this.fetchTree();
      if (!snapshot || !/^[a-f0-9]{40}$/i.test(snapshot.commit || '') || !Array.isArray(snapshot.entries)) {
        throw new Error('GitHub returned an invalid repository tree.');
      }
      const remote = [];
      const foldedPaths = new Set();
      let totalRemoteBytes = 0;
      for (const item of snapshot.entries) {
        if (!item || item.type !== 'blob' || !getResourceType(item.path) || item.path === 'build/app-renderer.js') continue;
        if (item.mode !== '100644' && item.mode !== '100755') throw new Error('Repository update contains a non-regular file: ' + item.path);
        if (!/^[a-f0-9]{40}$/i.test(item.sha || '') || !Number.isSafeInteger(item.size) ||
            item.size < 1 || item.size > MAX_FILE_BYTES) {
          throw new Error('Repository contains an invalid or oversized update file: ' + item.path);
        }
        const folded = item.path.toLowerCase();
        if (foldedPaths.has(folded)) throw new Error('Repository contains case-colliding update paths.');
        foldedPaths.add(folded);
        totalRemoteBytes += item.size;
        if (totalRemoteBytes > MAX_TOTAL_BYTES || remote.length >= MAX_FILES) {
          throw new Error('Repository update exceeds Sleeve safety limits.');
        }
        remote.push({
          path: item.path, type: getResourceType(item.path),
          size: item.size, blobSha: item.sha.toLowerCase()
        });
      }
      if (!remote.some((item) => item.path === 'html/index.html') ||
          !remote.some((item) => item.path === 'css/Main.css') ||
          !remote.some((item) => item.path === 'css/Preset-overide.css') ||
          !RENDERER_FILES.every((file) => remote.some((item) => item.path === file))) {
        throw new Error('GitHub repository is missing required Sleeve application files.');
      }

      const active = this._readPointer(this.activePointerPath, 'active');
      const previousFiles = active ? active.files : [];
      const previousByPath = new Map(previousFiles.map((item) => [item.path, item]));
      const remoteByPath = new Map(remote.map((item) => [item.path, item]));
      const changed = [];
      const bundled = [];
      for (const item of remote) {
        const installed = previousByPath.get(item.path);
        if (installed && installed.blobSha === item.blobSha && active) {
          const activeRoot = path.join(this.resourceDataPath, 'versions', active.versionDirectory);
          const installedBytes = readContainedFile(activeRoot, item.path);
          if (installedBytes && installedBytes.length === item.size && gitBlobSha(installedBytes) === item.blobSha) continue;
        }
        // On first launch after the required bootstrap build, compare against the
        // packaged files too. Matching files are copied into the managed version
        // locally instead of being needlessly downloaded.
        if (!active) {
          const bundledBytes = readAppResourceFile(this.appResourcePath, item.path);
          if (bundledBytes && bundledBytes.length === item.size && gitBlobSha(bundledBytes) === item.blobSha) {
            bundled.push({ ...item, sha256: sha256(bundledBytes) });
            continue;
          }
        }
        changed.push(item);
      }
      const deleted = previousFiles.filter((item) => item.path !== 'build/app-renderer.js' &&
        !remoteByPath.has(item.path) && getResourceType(item.path)).map((item) => item.path);

      const pending = this._readPointer(this.pendingPointerPath, 'pending');
      const pendingRoot = pending ? path.join(this.updateDataPath, 'staging', pending.stageDirectory) : null;
      const pendingByPath = new Map();
      if (pending) {
        for (const item of pending.changed) pendingByPath.set(item.path, item);
      }
      for (const item of changed) {
        const stagedItem = pendingByPath.get(item.path);
        if (stagedItem && stagedItem.blobSha === item.blobSha) {
          const stagedBytes = readContainedFile(pendingRoot, item.path);
          if (stagedBytes && stagedBytes.length === item.size && gitBlobSha(stagedBytes) === item.blobSha) continue;
        }
      }
      const finalChanged = [...changed];
      if (!finalChanged.length && !deleted.length) {
        if (pending) {
          try { fs.rmSync(pendingRoot, { recursive: true, force: true }); } catch (_) {}
          try { fs.rmSync(this.pendingPointerPath, { force: true }); } catch (_) {}
        }
        this.lastStatus = { status: 'up-to-date', fileCount: 0, bytes: 0, commit: snapshot.commit };
        return { ...this.lastStatus };
      }

      const stageDirectory = 'stage-' + crypto.randomUUID();
      const stagePath = path.join(ensureSafeDirectory(path.join(this.updateDataPath, 'staging')), stageDirectory);
      fs.mkdirSync(stagePath);
      let bytesDownloaded = 0;
      const staged = [];
      try {
        // Preserve a staged file if it is still the exact file requested by this tree.
        for (const item of finalChanged) {
          const stagedItem = pendingByPath.get(item.path);
          let bytes = null;
          if (stagedItem && stagedItem.blobSha === item.blobSha && pendingRoot) {
            bytes = readContainedFile(pendingRoot, item.path);
            if (bytes && gitBlobSha(bytes) !== item.blobSha) bytes = null;
          }
          if (!bytes) {
            const url = 'https://raw.githubusercontent.com/' + REPOSITORY + '/' + snapshot.commit + '/' +
              item.path.split('/').map(encodeURIComponent).join('/');
            bytes = Buffer.from(await this.fetchResource(url));
          }
          if (bytes.length !== item.size || bytes.length > MAX_FILE_BYTES || gitBlobSha(bytes) !== item.blobSha) {
            throw new Error('Git object verification failed for ' + item.path + '.');
          }
          const record = { ...item, sha256: sha256(bytes) };
          const destination = path.join(stagePath, item.path);
          ensureSafeDirectory(path.dirname(destination));
          fs.writeFileSync(destination, bytes, { flag: 'wx', mode: 0o600 });
          bytesDownloaded += bytes.length;
          staged.push(record);
        }
        const pointer = {
          schemaVersion: 2, stageDirectory, commit: snapshot.commit,
          generatedAt: new Date().toISOString(), changelog: String(snapshot.message || 'Sleeve application files have been updated.').slice(0, 20000), files: remote,
          changed: staged, bundled, deleted, bytes: bytesDownloaded
        };
        atomicWrite(this.pendingPointerPath, Buffer.from(JSON.stringify(pointer, null, 2) + '\n'));
      } catch (error) {
        fs.rmSync(stagePath, { recursive: true, force: true });
        throw error;
      }
      if (pendingRoot) { try { fs.rmSync(pendingRoot, { recursive: true, force: true }); } catch (_) {} }
      this.lastStatus = {
        status: 'staged', fileCount: changed.length + deleted.length,
        bytes: bytesDownloaded, commit: snapshot.commit, generatedAt: new Date().toISOString()
      };
      return { ...this.lastStatus };
    } catch (error) {
      this.lastStatus = { status: 'error', fileCount: 0, bytes: 0, message: error.message || 'Updater failed.' };
      throw error;
    }
  }

  _readPointer(pointerPath, kind) {
    const bytes = readRegularFile(pointerPath);
    if (!bytes) return null;
    let pointer;
    try { pointer = JSON.parse(bytes.toString('utf8')); } catch { return null; }
    if (!pointer || pointer.schemaVersion !== 2 || !Array.isArray(pointer.files) ||
        pointer.files.length > MAX_FILES + (kind === 'active' ? 1 : 0)) return null;
    if (kind === 'pending' && (!Array.isArray(pointer.changed) || !Array.isArray(pointer.deleted) ||
        !Array.isArray(pointer.bundled) || !/^stage-[a-f0-9-]{36}$/.test(pointer.stageDirectory || '') ||
        !/^[a-f0-9]{40}$/i.test(pointer.commit || ''))) return null;
    if (kind === 'active' && !/^version-[a-f0-9-]{36}$/.test(pointer.versionDirectory || '')) return null;
    const seen = new Set();
    for (const item of pointer.files) {
      if (!item || !getResourceType(item.path) || item.type !== getResourceType(item.path) || seen.has(item.path) ||
          !/^[a-f0-9]{40}$/i.test(item.blobSha || '') ||
          !Number.isSafeInteger(item.size) || item.size < 1 || item.size > MAX_FILE_BYTES ||
          (kind === 'active' && !/^[a-f0-9]{64}$/i.test(item.sha256 || ''))) return null;
      seen.add(item.path);
    }
    if (kind === 'pending') {
      const prepared = new Set();
      for (const item of [...pointer.changed, ...pointer.bundled]) {
        const remoteItem = item && pointer.files.find((entry) => entry.path === item.path);
        if (!item || !remoteItem || item.type !== remoteItem.type || item.size !== remoteItem.size ||
            item.blobSha !== remoteItem.blobSha || prepared.has(item.path) ||
            !/^[a-f0-9]{64}$/i.test(item.sha256 || '')) return null;
        prepared.add(item.path);
      }
      if (pointer.deleted.some((item) => typeof item !== 'string' || !getResourceType(item) ||
          item === 'build/app-renderer.js' || seen.has(item))) return null;
    }
    return pointer;
  }

  applyPendingUpdates() {
    const pending = this._readPointer(this.pendingPointerPath, 'pending');
    if (!pending) return { status: 'none' };
    const stagePath = path.join(this.updateDataPath, 'staging', pending.stageDirectory);
    const stageStat = fs.lstatSync(stagePath);
    if (!stageStat.isDirectory() || stageStat.isSymbolicLink()) throw new Error('Staging directory is unsafe.');

    const versionRoot = ensureSafeDirectory(path.join(this.resourceDataPath, 'versions'));
    const versionDirectory = 'version-' + crypto.randomUUID();
    const versionPath = path.join(versionRoot, versionDirectory);
    fs.mkdirSync(versionPath);
    let committed = false;
    try {
      let previous = this._readPointer(this.activePointerPath, 'active');
      let previousRoot = previous ? path.join(versionRoot, previous.versionDirectory) : null;
      let previousHealthy = !!previous;
      const pendingChangedPaths = new Set(pending.changed.map((item) => item.path));
      const pendingDeletedPaths = new Set(pending.deleted);
      if (previous) {
        let stat = null;
        try { stat = fs.lstatSync(previousRoot); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('Active version directory is unsafe.');
        if (!stat) { previousHealthy = false; previous = null; previousRoot = null; }
        else {
          for (const item of this._readPointer(this.activePointerPath, 'active').files) {
            const bytes = readContainedFile(previousRoot, item.path);
            if (!bytes || bytes.length !== item.size || sha256(bytes) !== item.sha256) {
              previousHealthy = false;
              // The renderer bundle is always regenerated from the version's
              // checked-in source files, so a missing bundle is recoverable.
              if (item.path === 'build/app-renderer.js' || pendingChangedPaths.has(item.path) ||
                  pendingDeletedPaths.has(item.path)) continue;
              throw new Error('Active version failed integrity verification: ' + item.path);
            }
            const destination = path.join(versionPath, item.path);
            ensureSafeDirectory(path.dirname(destination));
            fs.writeFileSync(destination, bytes, { flag: 'wx', mode: 0o600 });
          }
        }
      }
      const removed = new Set(pending.deleted);
      for (const item of pending.bundled) {
        const bytes = readContainedFile(this.appResourcePath, item.path);
        if (!bytes || bytes.length !== item.size || sha256(bytes) !== item.sha256 ||
            gitBlobSha(bytes) !== item.blobSha) {
          throw new Error('Packaged baseline file failed integrity verification: ' + item.path);
        }
        const destination = path.join(versionPath, item.path);
        ensureSafeDirectory(path.dirname(destination));
        fs.writeFileSync(destination, bytes, { flag: 'w', mode: 0o600 });
        removed.delete(item.path);
      }
      for (const item of pending.changed) {
        const bytes = readContainedFile(stagePath, item.path);
        if (!bytes || bytes.length !== item.size || sha256(bytes) !== item.sha256 ||
            gitBlobSha(bytes) !== item.blobSha) {
          throw new Error('Staged file failed integrity verification: ' + item.path);
        }
        const destination = path.join(versionPath, item.path);
        ensureSafeDirectory(path.dirname(destination));
        fs.writeFileSync(destination, bytes, { flag: 'w', mode: 0o600 });
        removed.delete(item.path);
      }
      // A new authoritative tree is the only source of deletion decisions.
      for (const item of pending.files) {
        if (removed.has(item.path)) throw new Error('Updater deletion conflicts with the remote tree.');
      }
      // Remove obsolete managed files from this new immutable version. User data is never scanned or deleted.
      for (const relative of pending.deleted) {
        if (!getResourceType(relative)) continue;
        const target = path.join(versionPath, relative);
        try {
          const stat = fs.lstatSync(target);
          if (stat.isFile() && !stat.isSymbolicLink()) fs.rmSync(target);
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      const rendererParts = ["'use strict';\n"];
      for (const relative of RENDERER_FILES) {
        const source = path.join(versionPath, relative);
        const bytes = readRegularFile(source);
        if (!bytes) throw new Error('Required renderer source is missing: ' + relative);
        rendererParts.push('\n/* ===== BEGIN ' + relative + ' ===== */\n');
        rendererParts.push(bytes.toString('utf8'));
        rendererParts.push('\n/* ===== END ' + relative + ' ===== */\n');
      }
      rendererParts.push('\n;window.__SLEEVE_RENDERER_READY__ = true;\n');
      const bundle = Buffer.from(rendererParts.join(''));
      // Parse every downloaded executable module before making it active.
      for (const moduleName of MAIN_MODULES) {
        const modulePath = path.join(versionPath, 'js', 'main', moduleName);
        const moduleBytes = readRegularFile(modulePath);
        if (moduleBytes) new vm.Script(moduleBytes.toString('utf8'), { filename: modulePath });
      }
      new vm.Script(bundle.toString('utf8'), { filename: 'build/app-renderer.js' });
      const bundlePath = path.join(versionPath, 'build', 'app-renderer.js');
      ensureSafeDirectory(path.dirname(bundlePath));
      fs.writeFileSync(bundlePath, bundle, { flag: 'w', mode: 0o600 });

      const activePointer = {
        schemaVersion: 2, versionDirectory, commit: pending.commit,
        generatedAt: pending.generatedAt,
        files: pending.files.map((item) => ({
          ...item,
          sha256: item.sha256 || pending.bundled.find((base) => base.path === item.path)?.sha256 ||
            (previous && previous.files.find((old) => old.path === item.path && old.blobSha === item.blobSha)?.sha256)
        })).map((item) => {
          if (!item.sha256) {
            const data = readRegularFile(path.join(versionPath, item.path));
            if (!data) throw new Error('Missing activated file: ' + item.path);
            item.sha256 = sha256(data);
          }
          return item;
        }).concat([{
          path: 'build/app-renderer.js', type: 'generated-renderer',
          size: bundle.length, sha256: sha256(bundle), blobSha: gitBlobSha(bundle)
        }])
      };
      if (previous && previousHealthy) atomicWrite(this.previousPointerPath, Buffer.from(JSON.stringify(previous, null, 2) + '\n'));
      else fs.rmSync(this.previousPointerPath, { force: true });
      atomicWrite(this.activePointerPath, Buffer.from(JSON.stringify(activePointer, null, 2) + '\n'));
      committed = true;
      try { fs.rmSync(stagePath, { recursive: true, force: true }); } catch (_) {}
      try { fs.rmSync(this.pendingPointerPath, { force: true }); } catch (_) {}
      this.lastStatus = {
        status: 'applied', fileCount: pending.changed.length + pending.deleted.length,
        bytes: pending.bytes || 0, generatedAt: pending.generatedAt,
        changelog: pending.changelog || 'Sleeve application files were updated.'
      };
      atomicWrite(path.join(this.updateDataPath, 'applied-changelog.json'), Buffer.from(JSON.stringify({
        schemaVersion: 1, generatedAt: pending.generatedAt, commit: pending.commit,
        changelog: this.lastStatus.changelog, fileCount: this.lastStatus.fileCount
      }, null, 2) + '\\n'));
      return { ...this.lastStatus };
    } catch (error) {
      if (!committed) fs.rmSync(versionPath, { recursive: true, force: true });
      throw error;
    }
  }

  consumeAppliedChangelog() {
    const filePath = path.join(this.updateDataPath, 'applied-changelog.json');
    const bytes = readRegularFile(filePath);
    if (!bytes) return null;
    let value;
    try { value = JSON.parse(bytes.toString('utf8')); } catch { value = null; }
    fs.rmSync(filePath, { force: true });
    if (!value || value.schemaVersion !== 1 || typeof value.changelog !== 'string') return null;
    return { generatedAt: value.generatedAt, commit: value.commit, changelog: value.changelog, fileCount: value.fileCount };
  }

  rollbackActiveUpdate() {
    const previous = this._readPointer(this.previousPointerPath, 'active');
    if (previous) {
      atomicWrite(this.activePointerPath, Buffer.from(JSON.stringify(previous, null, 2) + '\n'));
      fs.rmSync(this.previousPointerPath, { force: true });
      return { status: 'rolled-back' };
    }
    fs.rmSync(this.activePointerPath, { force: true });
    return { status: 'bundled-fallback' };
  }

  getActiveResourcePaths() {
    const pointer = this._readPointer(this.activePointerPath, 'active');
    if (!pointer) return new Map();
    const root = path.join(this.resourceDataPath, 'versions', pointer.versionDirectory);
    let stat;
    try { stat = fs.lstatSync(root); }
    catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
    if (!stat.isDirectory() || stat.isSymbolicLink()) return new Map();
    const result = new Map();
    for (const item of pointer.files) {
      const fullPath = path.join(root, item.path);
      const bytes = readContainedFile(root, item.path);
      if (bytes && bytes.length === item.size && sha256(bytes) === item.sha256) result.set(item.path, fullPath);
    }
    return result;
  }

  getActiveAppEntryPath() {
    return this.getActiveResourcePaths().get('html/index.html') || null;
  }

  getActiveMainModulePath(fileName) {
    if (!MAIN_MODULES.has(fileName)) return null;
    return this.getActiveResourcePaths().get('js/main/' + fileName) || null;
  }

  getActiveStylesheetPaths() {
    return Array.from(this.getActiveResourcePaths().entries())
      .filter(([resourcePath]) => getResourceType(resourcePath) === 'stylesheet' ||
        getResourceType(resourcePath) === 'theme')
      .map(([, fullPath]) => fullPath);
  }
}

module.exports = {
  ResourceUpdateService, getResourceType, getAllowedResourceType,
  isSafeRelativePath, sha256, gitBlobSha, requestBuffer,
  MAIN_MODULES, RENDERER_FILES
};
