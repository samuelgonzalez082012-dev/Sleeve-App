/**
 * The preload script runs before `html/index.html` is loaded
 * in the renderer. It has access to web APIs as well as
 * Electron's renderer process modules and some polyfilled
 * Node.js functions.
 *
 * https://www.electronjs.org/docs/latest/tutorial/sandbox
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  // Resource updates expose a narrow check/status API; no arbitrary paths or URLs reach the renderer.
  listRepositoryFiles: () => ipcRenderer.invoke('resources:repository-files'),
  inspectRepositoryFile: (relativePath) => ipcRenderer.invoke('resources:inspect-repository-file', relativePath),
  downloadRepositoryFile: (relativePath) => ipcRenderer.invoke('resources:download-repository-file', relativePath),
  checkResourceUpdates: () => ipcRenderer.invoke('resources:check-updates'),
  getResourceUpdateStatus: () => ipcRenderer.invoke('resources:update-status'),
  consumeAppliedResourceChangelog: () => ipcRenderer.invoke('resources:consume-applied-changelog'),
  onResourceUpdateAvailable: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('resources:update-available', listener);
    return () => ipcRenderer.removeListener('resources:update-available', listener);
  },
  getResourceAutoCheckPreferences: () => ipcRenderer.invoke('resources:auto-check-preferences'),
  setResourceAutoChecks: (enabled) => ipcRenderer.invoke('resources:set-auto-checks', enabled),
  restartToApplyResourceUpdates: () => ipcRenderer.invoke('resources:restart-to-apply'),
  // Local network features expose narrow host/discovery/pairing operations only.
  localNetworkGetHostStatus: () => ipcRenderer.invoke('network:host-status'),
  localNetworkStartHost: () => ipcRenderer.invoke('network:host-start'),
  localNetworkStopHost: () => ipcRenderer.invoke('network:host-stop'),
  localNetworkDiscover: (timeoutMs) => ipcRenderer.invoke('network:discover', timeoutMs),
  localNetworkPair: (payload) => ipcRenderer.invoke('network:pair', payload),
  localNetworkRevokeDevice: (deviceId) => ipcRenderer.invoke('network:device-revoke', deviceId),
  localNetworkSyncLibrary: (snapshot) => ipcRenderer.invoke('network:library-sync', snapshot),
  localNetworkGetPairedServers: () => ipcRenderer.invoke('network:paired-servers'),
  localNetworkGetRemoteLibrary: (payload) => ipcRenderer.invoke('network:remote-library', payload),
  localNetworkGetRemotePlaylistTracks: (payload) => ipcRenderer.invoke('network:remote-playlist-tracks', payload),
  localNetworkGetRemoteStreamUrl: (payload) => ipcRenderer.invoke('network:remote-stream-url', payload),
  getMediaFileUrl: (filePath) =>
  ipcRenderer.invoke('media:file-url', filePath),
  splitStems: (filePath) => ipcRenderer.invoke('stems:split', filePath),
  onStemsProgress: (callback) => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('stems:progress', listener)
    return () => ipcRenderer.removeListener('stems:progress', listener)
  },
  checkStemEngine: () => ipcRenderer.invoke('stems:check-engine'),
  convertToMp3: (filePath) => ipcRenderer.invoke('stems:convert-to-mp3', filePath),
  findExistingStems: (filePath) => ipcRenderer.invoke('stems:find-existing', filePath),
findExistingStemsForSource: (filePath) =>
  ipcRenderer.invoke('stems:find-existing-for-source', filePath),
verifyStems: (stems) => ipcRenderer.invoke('stems:verify', stems),
  showItemInFolder: (path) => ipcRenderer.invoke('shell:show-in-folder', path),
  libraryFolderWatchChoose: () => ipcRenderer.invoke('library-folder-watch:choose'),
  libraryFolderWatchStop: () => ipcRenderer.invoke('library-folder-watch:stop'),
  libraryFolderWatchStatus: () => ipcRenderer.invoke('library-folder-watch:status'),
  libraryFolderWatchExcludePath: (filePath) => ipcRenderer.invoke('library-folder-watch:exclude', filePath),
  libraryFolderWatchReadFile: (filePath) => ipcRenderer.invoke('library-folder-watch:read-file', filePath),
  libraryFolderWatchOnNewFiles: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('library-folder-watch:new-files', listener);
    return () => ipcRenderer.removeListener('library-folder-watch:new-files', listener);
  },
  checkSpotdl: () => ipcRenderer.invoke('spotdl:check'),
  startSpotdlDownload: (url, options) => ipcRenderer.invoke('spotdl:start', url, options || {}),
  enhanceSpotdlDownload: () => ipcRenderer.invoke('spotdl:enhance'),
  cancelSpotdlDownload: () => ipcRenderer.invoke('spotdl:cancel'),
  openSpotdlFolder: () => ipcRenderer.invoke('spotdl:open-folder'),
  checkAiRestoration: () => ipcRenderer.invoke('ai-restoration:check'),
  setupAiRestoration: () => ipcRenderer.invoke('ai-restoration:setup-sonicmaster'),
  installAiRestorationDependencies: () => ipcRenderer.invoke('ai-restoration:install-dependencies'),
  restoreAiAudioFile: () => ipcRenderer.invoke('ai-restoration:restore-file'),
  onAiRestorationProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('ai-restoration:progress', listener);
    return () => ipcRenderer.removeListener('ai-restoration:progress', listener);
  },
  onSpotdlProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('spotdl:progress', listener);
    return () => ipcRenderer.removeListener('spotdl:progress', listener);
  },
    getPathForFile: (file) => webUtils.getPathForFile(file),
  // Find Music exposes catalog discovery only; it does not expose arbitrary filesystem or downloader APIs.
  findMusicParseLink: (url) => ipcRenderer.invoke('find-music:parse-link', url),
  findMusicSearchRecordings: (payload) => ipcRenderer.invoke('find-music:search-recordings', payload),
  findMusicDiscoverByTaste: (payload) => ipcRenderer.invoke('find-music:discover-by-taste', payload),
  findMusicTasteRecommendations: (payload) => ipcRenderer.invoke('find-music:taste-recommendations', payload),
  findMusicSearchArtistCatalog: (payload) => ipcRenderer.invoke('find-music:search-artist-catalog', payload),
  findMusicGetArtistDiscography: (payload) => ipcRenderer.invoke('find-music:get-artist-discography', payload),
  findMusicGetArtistProfile: (payload) => ipcRenderer.invoke('find-music:get-artist-profile', payload),
  findMusicOpenUrl: (url) => ipcRenderer.invoke('find-music:open-url', url),
  // Folder watching is opt-in. Only paths reported from the selected folder can be read for import.
  findMusicWatchSelectFolder: () => ipcRenderer.invoke('find-music:watch-select-folder'),
  findMusicWatchStop: () => ipcRenderer.invoke('find-music:watch-stop'),
  findMusicReadImportFile: (filePath) => ipcRenderer.invoke('find-music:read-import-file', filePath),
  // Direct Internet Archive downloads and official store browsing stay inside Sleeve.
  findMusicSearchOpenAudio: (payload) => ipcRenderer.invoke('find-music:search-open-audio', payload),
  findMusicDownloadOpenAudio: (payload) => ipcRenderer.invoke('find-music:download-open-audio', payload),
  findMusicReadDownloadedFile: (filePath) => ipcRenderer.invoke('find-music:read-downloaded-file', filePath),
  findMusicResolvePublicLink: (payload) => ipcRenderer.invoke('find-music:resolve-public-link', payload),
  findMusicGetPublicAlbumTracks: (collectionId) => ipcRenderer.invoke('find-music:get-public-album-tracks', collectionId),
  // Local FFmpeg conversion operates only on user-selected local media files; it does not fetch YouTube streams.
  findMusicConvertStatus: () => ipcRenderer.invoke('find-music:convert-status'),
  findMusicConvertPickSource: () => ipcRenderer.invoke('find-music:convert-pick-source'),
  findMusicConvertPickFfmpeg: () => ipcRenderer.invoke('find-music:convert-pick-ffmpeg'),
  findMusicConvertRun: (payload) => ipcRenderer.invoke('find-music:convert-run', payload),
  findMusicConvertCancel: (jobId) => ipcRenderer.invoke('find-music:convert-cancel', jobId),
  findMusicConvertReadOutput: (outputToken) => ipcRenderer.invoke('find-music:convert-read-output', outputToken),
  findMusicConvertRevealOutput: (outputToken) => ipcRenderer.invoke('find-music:convert-reveal-output', outputToken),
  findMusicConvertOnProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('find-music:convert-progress', listener);
    return () => ipcRenderer.removeListener('find-music:convert-progress', listener);
  },
  findMusicResolveDownloadOpenAudio: (payload) => ipcRenderer.invoke('find-music:resolve-download-open-audio', payload),
  findMusicDownloadOpenAudioCollection: (payload) => ipcRenderer.invoke('find-music:download-open-audio-collection', payload),
  findMusicCancelOpenAudioCollection: (requestId) => ipcRenderer.invoke('find-music:cancel-open-audio-collection', requestId),
  findMusicOnOpenAudioCollectionProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('find-music:open-audio-collection-progress', listener);
    return () => ipcRenderer.removeListener('find-music:open-audio-collection-progress', listener);
  },
  findMusicOnNewFiles: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('find-music:watch:new-files', listener);
    return () => ipcRenderer.removeListener('find-music:watch:new-files', listener);
  },
})

window.addEventListener('DOMContentLoaded', () => {
  // Load only stylesheet file URLs validated by the main process. Bundled CSS remains
  // in place as the fallback if no active user-managed resource version is available.
  ipcRenderer.invoke('resources:active-stylesheets').then((urls) => {
    if (!Array.isArray(urls) || !document.head) return;
    for (const href of urls) {
      if (typeof href !== 'string' || !href.startsWith('file:///')) continue;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.dataset.sleeveManagedResource = 'true';
      document.head.appendChild(link);
    }
  }).catch((error) => {
    console.warn('[Sleeve resources] Using bundled stylesheets:', error && error.message ? error.message : error);
  });
  const replaceText = (selector, text) => {
    const element = document.getElementById(selector)
    if (element) element.innerText = text
  }
  for (const type of ['chrome', 'node', 'electron']) {
    replaceText(`${type}-version`, process.versions[type])
  }
})
