'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');

const REPOSITORY = 'samuelgonzalez082012-dev/Sleeve-App';
const MANIFEST_URL = 'https://raw.githubusercontent.com/' + REPOSITORY + '/main/resource-updates/manifest.json';
const ALLOWED_RESOURCES = new Map([
  ['Main.css', 'stylesheet'],
  ['Preset-overide.css', 'stylesheet']
]);
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_RESOURCE_BYTES = 1024 * 1024;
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
      const bytes = await requestBuffer(MANIFEST_URL, MAX_MANIFEST_BYTES);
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

  getStatus() {
    const pointerBytes = readRegularFile(this.pendingPointerPath);
    if (!pointerBytes) return { ...this.lastStatus };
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

      const pending = this._readPendingManifest();
      const changed = [];
      for (const entry of manifest.files) {
        const pendingEntry = pending && pending.files.find((item) => item.path === entry.path && item.sha256 === entry.sha256);
        if (pendingEntry) continue;

        // Refuse symlinked resource directories so an unexpected junction cannot
        // redirect even read-only baseline checks outside Sleeve's userData area.
        ensureSafeDirectory(this.resourceDataPath);
        const installedPath = path.join(this.resourceDataPath, entry.path);
        const bundledPath = path.join(this.appResourcePath, entry.path);
        const localBytes = readRegularFile(installedPath) || readRegularFile(bundledPath);
        if (localBytes && sha256(localBytes) === entry.sha256) continue;
        changed.push(entry);
      }

      if (!changed.length) {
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
        for (const entry of changed) {
          const bytes = Buffer.from(await this.fetchResource(entry.url));
          if (bytes.length !== entry.size || bytes.length > MAX_RESOURCE_BYTES) {
            throw new Error('Downloaded size did not match the manifest for ' + entry.path + '.');
          }
          const digest = sha256(bytes);
          if (digest !== entry.sha256) {
            throw new Error('SHA-256 verification failed for ' + entry.path + '.');
          }
          const destination = path.join(stagePath, entry.path);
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
      if (movedPrevious) fs.rmSync(backupPath, { force: true });
    } catch (error) {
      if (movedPrevious && !fs.existsSync(this.pendingPointerPath) && fs.existsSync(backupPath)) {
        fs.renameSync(backupPath, this.pendingPointerPath);
      }
      throw error;
    }
  }

  _readPendingManifest() {
    const status = this.getStatus();
    if (status.status !== 'staged') return null;
    const pointer = JSON.parse(fs.readFileSync(this.pendingPointerPath, 'utf8'));
    const stagePath = path.join(this.updateDataPath, 'staging', pointer.stageDirectory);
    const manifestBytes = readRegularFile(path.join(stagePath, 'manifest.json'));
    if (!manifestBytes) return null;
    try { return JSON.parse(manifestBytes.toString('utf8')); } catch { return null; }
  }

  _validateManifest(manifest) {
    if (!manifest || manifest.schemaVersion !== 1 || typeof manifest.generatedAt !== 'string' ||
        !Number.isFinite(Date.parse(manifest.generatedAt)) || !Array.isArray(manifest.files) ||
        manifest.files.length !== ALLOWED_RESOURCES.size) {
      throw new Error('Resource manifest has an unsupported or invalid schema.');
    }
    const seen = new Set();
    for (const entry of manifest.files) {
      if (!entry || typeof entry.path !== 'string' || ALLOWED_RESOURCES.get(entry.path) !== entry.type ||
          seen.has(entry.path) || !Number.isSafeInteger(entry.size) || entry.size < 1 ||
          entry.size > MAX_RESOURCE_BYTES || typeof entry.sha256 !== 'string' ||
          !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
        throw new Error('Resource manifest contains an invalid or unapproved file entry.');
      }
      seen.add(entry.path);
      let url;
      try { url = new URL(entry.url); } catch { throw new Error('Resource manifest contains an invalid download URL.'); }
      const expectedPath = '/' + REPOSITORY + '/main/' + entry.path;
      if (url.protocol !== 'https:' || url.hostname !== 'raw.githubusercontent.com' ||
          url.username || url.password || url.port || url.search || url.hash || url.pathname !== expectedPath) {
        throw new Error('Resource manifest contains an untrusted download URL.');
      }
    }
    if (seen.size !== ALLOWED_RESOURCES.size) throw new Error('Resource manifest is missing an approved resource.');
  }
}

module.exports = { ResourceUpdateService, MANIFEST_URL, ALLOWED_RESOURCES, sha256, requestBuffer };
