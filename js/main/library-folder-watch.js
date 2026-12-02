'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.flac', '.wma', '.opus', '.aiff', '.aif', '.amr', '.mid', '.midi']);
const POLL_INTERVAL_MS = 3000;
const STABLE_ROUNDS_REQUIRED = 2;
const MAX_FILE_BYTES = 300 * 1024 * 1024;
const MAX_DEPTH = 12;

function normalizePath(value) {
  const resolved = path.resolve(String(value || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

async function scanFolder(root) {
  const files = [];
  async function walk(directory, depth) {
    if (depth > MAX_DEPTH) return;
    let entries;
    try { entries = await fs.promises.readdir(directory, { withFileTypes: true }); }
    catch (_) { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(fullPath, depth + 1);
      else if (entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        try {
          const stat = await fs.promises.stat(fullPath);
          if (stat.isFile() && stat.size > 0 && stat.size <= MAX_FILE_BYTES) {
            files.push({ path: path.resolve(fullPath), name: entry.name, size: stat.size, mtimeMs: stat.mtimeMs });
          }
        } catch (_) {}
      }
    }
  }
  await walk(root, 0);
  return files;
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function registerLibraryFolderWatch({ ipcMain, app, BrowserWindow }) {
  const { dialog } = require('electron');
  const stateFile = path.join(app.getPath('userData'), 'library-folder-watch.json');
  let folderPath = '';
  let enabled = false;
  let excludedPaths = new Set();
  let excludedHashes = new Set();
  let timer = null;
  let scanning = false;
  let pending = new Map();
  let known = new Map();

  function saveState() {
    try {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify({ folderPath, enabled, excludedPaths: Array.from(excludedPaths), excludedHashes: Array.from(excludedHashes) }, null, 2), 'utf8');
    } catch (error) {
      console.warn('[Sleeve library folder] Could not save watch settings:', error.message);
    }
  }

  function emit(files) {
    if (!files.length) return;
    const payload = { files: files.map(file => ({ path: file.path, name: file.name, size: file.size, lastModified: file.mtimeMs })) };
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('library-folder-watch:new-files', payload);
    }
  }

  async function scanAndEmit() {
    if (!enabled || !folderPath || scanning) return;
    scanning = true;
    try {
      const entries = await scanFolder(folderPath);
      const present = new Set(entries.map(entry => normalizePath(entry.path)));
      const discovered = [];
      for (const entry of entries) {
        const key = normalizePath(entry.path);
        if (excludedPaths.has(key)) {
          pending.delete(key);
          known.set(key, String(entry.size) + ':' + String(entry.mtimeMs));
          continue;
        }
        const signature = String(entry.size) + ':' + String(entry.mtimeMs);
        if (known.get(key) === signature) continue;
        const current = pending.get(key);
        if (!current || current.signature !== signature) {
          pending.set(key, { signature, rounds: 0, entry });
          continue;
        }
        current.rounds += 1;
        current.entry = entry;
        if (current.rounds >= STABLE_ROUNDS_REQUIRED) {
          pending.delete(key);
          known.set(key, signature);
          try {
            const digest = await hashFile(entry.path);
            if (excludedHashes.has(digest)) {
              excludedPaths.add(key);
              saveState();
              continue;
            }
          } catch (_) {
            continue;
          }
          discovered.push(entry);
        }
      }
      for (const key of pending.keys()) if (!present.has(key)) pending.delete(key);
      for (const key of known.keys()) if (!present.has(key)) known.delete(key);
      emit(discovered);
    } catch (error) {
      console.warn('[Sleeve library folder] Scan failed:', error.message);
    } finally {
      scanning = false;
    }
  }

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  async function start(root) {
    stopTimer();
    const realRoot = await fs.promises.realpath(root);
    const stat = await fs.promises.stat(realRoot);
    if (!stat.isDirectory()) throw new Error('Choose a folder, not a file.');
    folderPath = realRoot;
    enabled = true;
    pending = new Map();
    known = new Map();
    saveState();
    void scanAndEmit();
    timer = setInterval(() => { void scanAndEmit(); }, POLL_INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
    return { watching: true, folderPath };
  }

  try {
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (Array.isArray(saved.excludedPaths)) excludedPaths = new Set(saved.excludedPaths.map(normalizePath));
    if (Array.isArray(saved.excludedHashes)) excludedHashes = new Set(saved.excludedHashes.filter(value => typeof value === 'string'));
    if (saved.enabled && typeof saved.folderPath === 'string' && saved.folderPath) {
      void start(saved.folderPath).catch(error => {
        enabled = false;
        console.warn('[Sleeve library folder] Could not resume watch:', error.message);
        saveState();
      });
    } else {
      folderPath = typeof saved.folderPath === 'string' ? saved.folderPath : '';
      enabled = false;
    }
  } catch (_) {}

  ipcMain.handle('library-folder-watch:choose', async () => {
    const focused = BrowserWindow.getFocusedWindow();
    const options = { title: 'Choose the music folder Sleeve should automatically import', defaultPath: folderPath || app.getPath('music'), properties: ['openDirectory'] };
    const result = focused ? await dialog.showOpenDialog(focused, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths?.[0]) return { cancelled: true, watching: enabled, folderPath };
    return start(result.filePaths[0]);
  });

  ipcMain.handle('library-folder-watch:stop', async () => {
    enabled = false;
    stopTimer();
    pending.clear();
    saveState();
    return { watching: false, folderPath };
  });

  ipcMain.handle('library-folder-watch:status', async () => ({ watching: enabled, folderPath }));

  ipcMain.handle('library-folder-watch:exclude', async (_event, rawPath) => {
    if (typeof rawPath !== 'string' || !rawPath.trim() || !folderPath) return { excluded: false };
    const resolved = path.resolve(rawPath);
    if (!isInside(folderPath, resolved)) return { excluded: false };
    excludedPaths.add(normalizePath(resolved));
    pending.delete(normalizePath(resolved));
    try {
      const stat = await fs.promises.stat(resolved);
      if (stat.isFile() && stat.size > 0 && stat.size <= MAX_FILE_BYTES) excludedHashes.add(await hashFile(resolved));
    } catch (_) {}
    saveState();
    return { excluded: true };
  });

  ipcMain.handle('library-folder-watch:read-file', async (_event, rawPath) => {
    if (!enabled || !folderPath || typeof rawPath !== 'string' || !rawPath.trim()) throw new Error('The automatic music folder is not active.');
    const resolved = path.resolve(rawPath);
    if (!isInside(folderPath, resolved) || !AUDIO_EXTENSIONS.has(path.extname(resolved).toLowerCase())) throw new Error('Sleeve blocked a file outside the selected music folder.');
    const realPath = await fs.promises.realpath(resolved);
    if (!isInside(folderPath, realPath)) throw new Error('The file resolves outside the selected music folder.');
    const stat = await fs.promises.stat(realPath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_FILE_BYTES) throw new Error('The audio file is empty or exceeds the 300 MB automatic-import limit.');
    const bytes = await fs.promises.readFile(realPath);
    if (bytes.length !== stat.size) throw new Error('The file changed while Sleeve was reading it.');
    return { path: realPath, name: path.basename(realPath), size: stat.size, lastModified: stat.mtimeMs, bytes: Uint8Array.from(bytes) };
  });

  app.on('before-quit', stopTimer);
  return { stop: stopTimer };
}

module.exports = { registerLibraryFolderWatch };
