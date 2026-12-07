/*
 * The music library and the main screen elements.
 *
 * - Saving to IndexedDB
 * - Stem splitting overlays
 * - FLAC (WASM) engine
 * - Screen elements
 * - Paired Sleeve libraries
 * - Now playing / mini player window
 */

  let playlists = []; // { id, name, type:'music'|'video', trackIds: [] }
  let nextPlaylistId = 1;

  let localNetworkSyncTimer = null;
  function scheduleLocalNetworkLibrarySync(){
    if (!window.electronAPI?.localNetworkSyncLibrary) return;
    clearTimeout(localNetworkSyncTimer);
    localNetworkSyncTimer = setTimeout(() => {
      const snapshot = {
        tracks: playlist.map(track => ({
          id: track.id, sourcePath: track.sourcePath || '',
          title: track.title, artist: track.artist, album: track.album,
          year: track.year, genre: track.genre, duration: track.duration,
          trackNum: track.trackNum, kind: track.kind
        })),
        playlists: playlists.map(item => ({
          id: item.id, name: item.name, type: item.type,
          trackIds: Array.isArray(item.trackIds) ? item.trackIds.slice() : []
        }))
      };
      window.electronAPI.localNetworkSyncLibrary(snapshot).catch(error => {
        console.warn('Sleeve: local network library sync failed', error);
      });
    }, 450);
  }
  // { type:'home' } | { type:'playlist', id } | { type:'artists' } |
  // { type:'artistAlbums', artist } | { type:'album', artist, album }
  let currentView = { type: 'home' };

  // Pagination state
  let currentPage = 1;
  const ITEMS_PER_PAGE = 60;
  let totalPages = 1;
  let paginationInitialized = false;
  let paginationViewKey = '';

  // Store references for delayed initialization
  let paginationControls = null;
  // Setup pagination after everything else is initialized
  function initPagination(){
    if (paginationInitialized) return;
    paginationInitialized = true;
    
    paginationControls = document.getElementById('paginationControls');
    
    window.updatePaginationControls = function(totalItems){
      if (!paginationControls) return;
      if (totalItems === 0) {
        paginationControls.style.display = 'none';
        paginationControls.innerHTML = '';
        currentPage = 1;
        totalPages = 1;
        return;
      }
      totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE);
      currentPage = Math.min(currentPage, totalPages);
      if (totalPages <= 1) {
        paginationControls.style.display = 'none';
        paginationControls.innerHTML = '';
        currentPage = 1;
        return;
      }
      paginationControls.style.display = 'flex';
      paginationControls.innerHTML = '';

      const prevBtn = document.createElement('button');
      prevBtn.className = 'pagination-btn';
      prevBtn.textContent = '← Previous';
      prevBtn.disabled = currentPage === 1;
      prevBtn.addEventListener('click', () => window.goToPage(currentPage - 1));
      paginationControls.appendChild(prevBtn);

      const pageNumbers = document.createElement('div');
      pageNumbers.className = 'pagination-pages';
      const maxVisiblePages = 5;
      let startPage = Math.max(1, currentPage - Math.floor(maxVisiblePages / 2));
      let endPage = Math.min(totalPages, startPage + maxVisiblePages - 1);
      if (endPage - startPage + 1 < maxVisiblePages) {
        startPage = Math.max(1, endPage - maxVisiblePages + 1);
      }

      for (let page = startPage; page <= endPage; page++) {
        const pageBtn = document.createElement('button');
        pageBtn.className = 'pagination-btn pagination-page-btn';
        if (page === currentPage) {
          pageBtn.classList.add('active');
          pageBtn.setAttribute('aria-current', 'page');
        }
        pageBtn.textContent = String(page);
        pageBtn.addEventListener('click', () => window.goToPage(page));
        pageNumbers.appendChild(pageBtn);
      }
      paginationControls.appendChild(pageNumbers);

      const nextBtn = document.createElement('button');
      nextBtn.className = 'pagination-btn';
      nextBtn.textContent = 'Next →';
      nextBtn.disabled = currentPage === totalPages;
      nextBtn.addEventListener('click', () => window.goToPage(currentPage + 1));
      paginationControls.appendChild(nextBtn);

      const info = document.createElement('div');
      info.className = 'pagination-info';
      info.textContent = `Page ${currentPage} of ${totalPages}`;
      paginationControls.appendChild(info);
    };
    
    window.goToPage = function(pageNum){
      if (pageNum < 1 || pageNum > totalPages) return;
      currentPage = pageNum;
      const main = document.querySelector('.main');
      if (main) main.scrollTo({ top: 0, behavior: 'smooth' });
      scheduleRender(searchInput.value);
    };
  }

  // Slices an array down to just the current page's worth of items,
  // updating totalPages/currentPage bookkeeping as it goes. This runs
  // BEFORE any cards are built, so a huge library only ever produces
  // ITEMS_PER_PAGE real DOM nodes per render — not the whole thing
  // hidden behind display:none, which did nothing for actual lag.
  function pageItems(arr){
    if (!arr || !arr.length){
      totalPages = 1;
      currentPage = 1;
      return arr || [];
    }
    totalPages = Math.max(1, Math.ceil(arr.length / ITEMS_PER_PAGE));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return arr.slice(start, start + ITEMS_PER_PAGE);
  }
  
  // The player script is loaded after the pagination container exists.
  initPagination();

  const albumThumbs = new Map(); // albumKey(artist,album) -> { blob, url }
  function albumKey(artist, album){ return artist + '\u241F' + album; }
  const artistThumbs = new Map(); // artistName -> { blob, url }

  window.__sleevePlayerApi = {
    getPlaylists: () => playlists.map(pl => ({ id: pl.id, name: pl.name, trackCount: pl.trackIds.length })),
    getActivePlaylistId: () => (currentView.type === 'playlist' ? currentView.id : null),
    getTasteProfile: () => window.SleeveTasteAnalysis ? window.SleeveTasteAnalysis.analyze(playlist) : null,
    getLibraryArtistNames: () => Array.from(new Set(playlist.filter(track => track && track.kind !== 'video').map(track => String(track.artist || '').trim()).filter(Boolean))),
    activatePlaylist: (playlistId, autoplay = true) => {
      const pl = playlists.find(p => p.id === playlistId);
      if (!pl) return false;
      currentView = { type: 'playlist', id: pl.id };
      // A playlist has its own explicit order. Reset the playback queue to that
      // order whenever the playlist is opened so an old global queue cannot
      // make tracks play in library/import order.
      queueIds = pl.trackIds.slice();
      activeQueueIds = queueIds.slice();
      if (shuffleEnabled) shuffleArray(queueIds);
      scheduleRender(searchInput.value);
      if (pl.trackIds.length > 0) {
        const firstTrackIndex = playlist.findIndex(t => t.id === pl.trackIds[0]);
        if (firstTrackIndex !== -1) playTrackAt(firstTrackIndex, autoplay);
      }
      return true;
    },
    getArtists: () => getArtists().map(a => ({ name: a.name, trackCount: a.tracks.length })),
    getAlbumsForArtist: (artistName) => getAlbumsForArtist(artistName).map(al => ({ name: al.name, trackCount: al.tracks.length })),
    getAlbumTracks: (artistName, albumName) => {
      const tracks = playlist.filter(t => t.kind !== 'video'
        && (t.artist || 'Unknown Artist') === artistName
        && canonicalAlbumName(t.album) === canonicalAlbumName(albumName));
      const sorted = tracks.sort((a, b) => getAlbumDiscNumber(a) - getAlbumDiscNumber(b) || (settings.albumTrackOrder
        ? (a.trackNum || Number.MAX_SAFE_INTEGER) - (b.trackNum || Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title)
        : playlist.indexOf(a) - playlist.indexOf(b)));
      return sorted.map(t => ({ id: t.id, title: t.title, trackNum: t.trackNum || null, discNum: getAlbumDiscNumber(t) }));
    },
    playAlbumTrack: (artistName, albumName, trackId, autoplay = true) => {
      currentView = { type: 'album', artist: artistName, album: albumName };
      scheduleRender(searchInput.value);
      const idx = playlist.findIndex(t => t.id === trackId);
      if (idx === -1) return false;
      playTrackAt(idx, autoplay);
      return true;
    }
  };

  // ---------- Persistence (IndexedDB) ----------
  const DB_NAME = 'sleeveDB';
  const STORE = 'tracks';
  let dbPromise = null;

  const PLAYLIST_STORE = 'playlists';
  const ALBUM_ART_STORE = 'albumArt';
  const ARTIST_ART_STORE = 'artistArt';
  const STEM_PRESET_STORE = 'stemPresets';

  function openDB(){
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB){ reject(new Error('no indexedDB')); return; }
      const req = indexedDB.open(DB_NAME, 5);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(PLAYLIST_STORE)) db.createObjectStore(PLAYLIST_STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(ALBUM_ART_STORE)) db.createObjectStore(ALBUM_ART_STORE, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(ARTIST_ART_STORE)) db.createObjectStore(ARTIST_ART_STORE, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(STEM_PRESET_STORE)) db.createObjectStore(STEM_PRESET_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch(err => { console.warn('Sleeve: storage unavailable', err); return null; });
    return dbPromise;
  }

  const pendingTrackWrites = new Map();
  let trackWriteTimer = null;
  let trackWriteFlushPromise = null;

  function queueTrackWrite(track){
    pendingTrackWrites.set(track.id, { id: track.id, title: track.title, kind: track.kind, file: track.file, thumb: track.thumb || null, thumbKind: track.thumbKind || null, lyrics: track.lyrics || null, artist: track.artist || null, album: track.album || null, year: track.year || null, genre: track.genre || null, trackNum: track.trackNum || null, discNum: track.discNum || null, duration: track.duration || null, manualMetadata: track.manualMetadata || {}, metadataScanVersion: track.metadataScanVersion || 0, playCount: track.playCount || 0, lastPlayedAt: track.lastPlayedAt || null, playHistory: Array.isArray(track.playHistory) ? track.playHistory.slice(-500) : [], addedAt: track.addedAt || Date.now(), sourcePath: track.sourcePath || track.file?.webkitRelativePath || track.file?.path || track.file?.name || '', stems: track.stems || null, stemMix: track.stemMix ? stemPresetCore.normalizeVolumes(track.stemMix) : null });
    if (!trackWriteTimer) trackWriteTimer = setTimeout(flushTrackWrites, 100);
  }

  async function flushTrackWrites(){
    trackWriteTimer = null;
    if (trackWriteFlushPromise || pendingTrackWrites.size === 0) return trackWriteFlushPromise;
    trackWriteFlushPromise = (async () => {
      const db = await openDB();
      if (!db) return;
      const batch = Array.from(pendingTrackWrites.values());
      pendingTrackWrites.clear();
      try{
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        batch.forEach(rec => store.put(rec));
      }catch(err){ console.warn('Sleeve: could not save track batch', err); }
      finally{
        trackWriteFlushPromise = null;
        if (pendingTrackWrites.size && !trackWriteTimer) trackWriteTimer = setTimeout(flushTrackWrites, 100);
      }
    })();
    return trackWriteFlushPromise;
  }

  async function dbPut(track){ queueTrackWrite(track); scheduleLocalNetworkLibrarySync(); }

  async function dbGetAllStemPresets(){
    const db = await openDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const request = db.transaction(STEM_PRESET_STORE, 'readonly').objectStore(STEM_PRESET_STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
      } catch (error) { resolve([]); }
    });
  }

  async function dbPutStemPreset(preset){
    const db = await openDB();
    if (!db) throw new Error('Library storage is unavailable.');
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STEM_PRESET_STORE, 'readwrite');
        tx.objectStore(STEM_PRESET_STORE).put(preset);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Could not save preset.'));
        tx.onabort = () => reject(tx.error || new Error('Preset save was cancelled.'));
      } catch (error) { reject(error); }
    });
  }

  async function dbDeleteStemPreset(id){
    const db = await openDB();
    if (!db) throw new Error('Library storage is unavailable.');
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STEM_PRESET_STORE, 'readwrite');
        tx.objectStore(STEM_PRESET_STORE).delete(id);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Could not delete preset.'));
        tx.onabort = () => reject(tx.error || new Error('Preset deletion was cancelled.'));
      } catch (error) { reject(error); }
    });
  }

  async function dbGetAll(){
    const db = await openDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try{
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      }catch(err){ resolve([]); }
    });
  }

  async function dbClear(){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
    }catch(err){ console.warn('Sleeve: could not clear storage', err); }
    scheduleLocalNetworkLibrarySync();
  }

  async function dbClearAlbumThumbs(){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(ALBUM_ART_STORE, 'readwrite');
      tx.objectStore(ALBUM_ART_STORE).clear();
    }catch(err){ console.warn('Sleeve: could not clear album thumbnails', err); }
  }

  async function dbClearArtistThumbs(){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(ARTIST_ART_STORE, 'readwrite');
      tx.objectStore(ARTIST_ART_STORE).clear();
    }catch(err){ console.warn('Sleeve: could not clear artist thumbnails', err); }
  }

  async function dbDeleteTrack(id){
    const db = await openDB();
    if (!db) return false;
    return new Promise((resolve, reject) => {
      try{
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => { scheduleLocalNetworkLibrarySync(); resolve(true); };
        tx.onerror = () => reject(tx.error || new Error('Could not delete track from the library.'));
        tx.onabort = () => reject(tx.error || new Error('Track deletion was cancelled.'));
      }catch(err){ reject(err); }
    }).catch(err => { console.warn('Sleeve: could not delete track', err); throw err; });
  }

  async function dbPutPlaylist(pl){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(PLAYLIST_STORE, 'readwrite');
      tx.objectStore(PLAYLIST_STORE).put({
        id: pl.id, name: pl.name, type: pl.type || 'music',
        trackIds: pl.trackIds, thumb: pl.thumb || null,
        isSmart: !!pl.isSmart, smartRules: pl.smartRules || null
      });
    }catch(err){ console.warn('Sleeve: could not save playlist', err); }
    scheduleLocalNetworkLibrarySync();
  }

  async function dbGetAllPlaylists(){
    const db = await openDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try{
        const tx = db.transaction(PLAYLIST_STORE, 'readonly');
        const req = tx.objectStore(PLAYLIST_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      }catch(err){ resolve([]); }
    });
  }

  async function dbDeletePlaylist(id){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(PLAYLIST_STORE, 'readwrite');
      tx.objectStore(PLAYLIST_STORE).delete(id);
    }catch(err){ console.warn('Sleeve: could not delete playlist', err); }
    scheduleLocalNetworkLibrarySync();
  }

  async function dbPutAlbumThumb(key, blob, kind){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(ALBUM_ART_STORE, 'readwrite');
      tx.objectStore(ALBUM_ART_STORE).put({ key, thumb: blob, kind: kind || 'image' });
    }catch(err){ console.warn('Sleeve: could not save album thumbnail', err); }
  }
  let stemUnsubscribe = null

  // File types Demucs/our embedded Python can split directly. Anything
  // else (FLAC, OGG, M4A, video containers, etc.) gets offered a
  // convert-to-MP3 step first. Adjust this list if more formats turn out
  // to work fine as-is.
  const DIRECTLY_SPLITTABLE_EXTENSIONS = new Set(['mp3', 'wav'])

  function getFileExtension(filePath) {
    if (!filePath) return ''
    const clean = String(filePath).split(/[?#]/)[0]
    const dot = clean.lastIndexOf('.')
    return dot === -1 ? '' : clean.slice(dot + 1).toLowerCase()
  }

  function isDirectlySplittable(filePath) {
    return DIRECTLY_SPLITTABLE_EXTENSIONS.has(getFileExtension(filePath))
  }

function openStemOverlay(track) {
  document.getElementById('stemOverlay').classList.add('open')
  document.getElementById('stemProgress').hidden = true
  document.getElementById('stemConfirm').hidden = false
  document.getElementById('stemConfirm').onclick = () => runStemSplit(track)
  document.getElementById('stemCancel').onclick = closeStemOverlay
}

function closeStemOverlay() {
  document.getElementById('stemOverlay').classList.remove('open')
  if (stemUnsubscribe) { stemUnsubscribe(); stemUnsubscribe = null }
}

function openConvertOverlay(track) {
  document.getElementById('convertOverlay').classList.add('open')
  document.getElementById('convertOverlayMessage').textContent =
    'This file cannot be split into stems because of its file type. Do you want to convert this file to MP3?'
  document.getElementById('convertProgress').hidden = true
  document.getElementById('convertConfirm').hidden = false
  document.getElementById('convertConfirm').onclick = () => runConvertAndSplit(track)
  document.getElementById('convertCancel').onclick = closeConvertOverlay
}

function closeConvertOverlay() {
  document.getElementById('convertOverlay').classList.remove('open')
}

async function runConvertAndSplit(track) {
  // Stop whatever's currently playing (media/wasm/stems) first. Without
  // this, converting+splitting a FLAC that's already playing leaves the
  // original wasm playback running underneath the new stems, and since
  // currentEngine switches to 'stems' right after, the play/pause button
  // can no longer reach that orphaned original playback at all.
  stopEverything();

  document.getElementById('convertConfirm').hidden = true
  document.getElementById('convertProgress').hidden = false
  document.getElementById('convertProgressLabel').textContent = 'Converting…'

  let mp3Path
  try {
    mp3Path = await window.electronAPI.convertToMp3(track.sourcePath)
  } catch (err) {
    document.getElementById('convertProgressLabel').textContent = `Conversion failed: ${err.message}`
    return
  }

  closeConvertOverlay()

  // Go straight into the split — no second confirmation click needed —
  // reusing the same stem-overlay panel to show splitting progress.
  document.getElementById('stemOverlay').classList.add('open')
  document.getElementById('stemConfirm').hidden = true
  document.getElementById('stemProgress').hidden = false
  document.getElementById('stemCancel').onclick = closeStemOverlay

    try {
    const existingStems =
      await window.electronAPI.findExistingStems(mp3Path)

    if (existingStems) {
      track.stems = existingStems
      dbPut(track)

      closeStemOverlay()

      createStemMixerUI()
      await loadStemTrack(track)

      const mixer = document.getElementById('stemMixer')
      if (mixer) {
        mixer.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest'
        })
      }

      await playStems()
      return
    }
  } catch (err) {
    console.warn('[STEMS] Could not check cached stems:', err)
  }

  runStemSplit(track, mp3Path)
}

async function runStemSplit(track, sourcePathOverride) {
  // Stop whatever's currently playing (media/wasm/stems) so the original
  // recording can't keep running out of sync with the split while demucs
  // works — the track restarts fresh in stem mode once splitting is done.
  stopEverything()

  document.getElementById('stemConfirm').hidden = true
  document.getElementById('stemProgress').hidden = false

  stemUnsubscribe = window.electronAPI.onStemsProgress((payload) => {
    const label = document.getElementById('stemProgressLabel')
    const bar = document.getElementById('stemProgressBar')
    if (payload.status === 'starting') label.textContent = 'Starting…'
    if (payload.status === 'processing') {
      label.textContent = `Splitting… ${payload.percent}%`
      bar.style.width = `${payload.percent}%`
    }
    if (payload.status === 'done') label.textContent = 'Finishing up…'
  })

  try {
  const filePath = window.electronAPI.getPathForFile(track?.file) || sourcePathOverride || track.sourcePath;

console.log('[STEMS DEBUG] REAL PATH:', filePath);

const stems = await window.electronAPI.splitStems(filePath);
track.stems = stems
dbPut(track)

closeStemOverlay()

createStemMixerUI()

await loadStemTrack(track)

const mixer = document.getElementById('stemMixer')
if (mixer) {
  mixer.scrollIntoView({
    behavior: 'smooth',
    block: 'nearest'
  })
}

await playStems()
  } catch (err) {
    document.getElementById('stemProgressLabel').textContent = `Something went wrong: ${err.message}`
  }
}

document.getElementById('stemTrigger').addEventListener('click', () => {
  const track = currentIndex >= 0 ? playlist[currentIndex] : null;

  console.log('[STEMS DEBUG] track:', track);
console.log('[STEMS DEBUG] sourcePath:', track?.sourcePath);
console.log('[STEMS DEBUG] file:', track?.file);
console.log('[STEMS DEBUG] file.name:', track?.file?.name);
console.log('[STEMS DEBUG] file.path:', track?.file?.path);
console.log('[STEMS DEBUG] file.webkitRelativePath:', track?.file?.webkitRelativePath);


  if (!track) return;

  if (!isDirectlySplittable(track.sourcePath)) {
    openConvertOverlay(track);
    return;
  }

  openStemOverlay(track);
});

  async function dbGetAllAlbumThumbs(){
    const db = await openDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try{
        const tx = db.transaction(ALBUM_ART_STORE, 'readonly');
        const req = tx.objectStore(ALBUM_ART_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      }catch(err){ resolve([]); }
    });
  }

  async function dbDeleteAlbumThumb(key){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(ALBUM_ART_STORE, 'readwrite');
      tx.objectStore(ALBUM_ART_STORE).delete(key);
    }catch(err){ console.warn('Sleeve: could not delete album thumbnail', err); }
  }

  async function dbPutArtistThumb(key, blob){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(ARTIST_ART_STORE, 'readwrite');
      tx.objectStore(ARTIST_ART_STORE).put({ key, thumb: blob });
    }catch(err){ console.warn('Sleeve: could not save artist thumbnail', err); }
  }

  async function dbGetAllArtistThumbs(){
    const db = await openDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try{
        const tx = db.transaction(ARTIST_ART_STORE, 'readonly');
        const req = tx.objectStore(ARTIST_ART_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      }catch(err){ resolve([]); }
    });
  }

  async function dbDeleteArtistThumb(key){
    const db = await openDB();
    if (!db) return;
    try{
      const tx = db.transaction(ARTIST_ART_STORE, 'readwrite');
      tx.objectStore(ARTIST_ART_STORE).delete(key);
    }catch(err){ console.warn('Sleeve: could not delete artist thumbnail', err); }
  }

  // ---------- WASM (FLAC) engine state ----------
  let audioCtx = null, gainNode = null, visualizerAnalyser = null;
  let wasmBuffer = null, wasmSource = null;
  let wasmStartCtxTime = 0, wasmOffset = 0, wasmPlaying = false, wasmRAF = null;

  function getCtx(){
    if (!audioCtx){
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            /*
       * Apply the saved Sleeve-only output as soon as the shared
       * AudioContext exists. setSinkId is asynchronous, so playback
       * itself does not wait for this operation.
       */
      if (
        settings &&
        settings.audioOutputId &&
        typeof audioCtx.setSinkId === 'function'
      ){
        audioCtx.setSinkId(settings.audioOutputId).catch(err => {
          console.warn(
            '[Sleeve] Could not restore saved audio output:',
            err
          );
        });
      }
      gainNode = audioCtx.createGain();
      eqLimiterNode = audioCtx.createDynamicsCompressor();
      eqLimiterNode.threshold.value = -18;
      eqLimiterNode.knee.value = 10;
      eqLimiterNode.ratio.value = 4;
      eqLimiterNode.attack.value = 0.01;
      eqLimiterNode.release.value = 0.22;
      gainNode.connect(eqLimiterNode);
      visualizerAnalyser = audioCtx.createAnalyser();
      visualizerAnalyser.fftSize = 2048;
      visualizerAnalyser.smoothingTimeConstant = 0.82;
      // AnalyserNode is a transparent pass-through: it observes the fully
      // processed output without creating a second playback path.
      eqLimiterNode.connect(visualizerAnalyser);
      visualizerAnalyser.connect(audioCtx.destination);
      window.__sleeveAudioAnalysis = {
        getAnalyser: () => visualizerAnalyser,
        getContext: () => audioCtx,
        isPlaying: () => currentEngine === 'stems'
          ? Object.values(stemAudio).some(audio => !audio.paused)
          : (currentEngine === 'wasm' ? wasmPlaying : !!mediaEl && !mediaEl.paused)
      };
      audioCtx.addEventListener('statechange', notifyVisualizerPlaybackState);
      ensureEqFilters(audioCtx);
      rebuildEqGain();
    }
    return audioCtx;
  }

  function notifyVisualizerPlaybackState(){
    window.dispatchEvent(new Event('sleeve-playback-state'));
  }

  let flacDecoderPromise = null;
  function getFlacDecoder(){
    if (!flacDecoderPromise){
      flacDecoderPromise = new Promise((resolve) => {
        const check = () => {
          if (window['flac-decoder'] && window['flac-decoder'].FLACDecoder){
            const d = new window['flac-decoder'].FLACDecoder();
            d.ready.then(() => resolve(d));
          } else {
            setTimeout(check, 60);
          }
        };
        check();
      });
    }
    return flacDecoderPromise;
  }

  async function decodeFlacTrack(track){
    const decoder = await getFlacDecoder();
    const arrayBuffer = await track.file.arrayBuffer();
    const { channelData, samplesDecoded, sampleRate } = await decoder.decodeFile(new Uint8Array(arrayBuffer));
    await decoder.reset();
    if (!samplesDecoded) throw new Error('No audio decoded');
    const ctx = getCtx();
    const buffer = ctx.createBuffer(channelData.length, samplesDecoded, sampleRate);
    channelData.forEach((chan, i) => buffer.getChannelData(i).set(chan));
    return buffer;
  }

  function getWasmCurrentTime(){
    if (!wasmBuffer) return 0;
    if (!wasmPlaying) return wasmOffset;
    const ctx = getCtx();
    return wasmOffset + (ctx.currentTime - wasmStartCtxTime) * currentSpeed;
  }

  function wasmPlay(offsetSeconds){
    const ctx = getCtx();
    if (ctx.state === 'suspended') ctx.resume();
    if (wasmSource){ try{ wasmSource.onended = null; wasmSource.stop(); }catch(e){} }
    const source = ctx.createBufferSource();
    source.buffer = wasmBuffer;
    source.playbackRate.value = currentSpeed;
    wireFlacSource(source);
    wasmOffset = offsetSeconds;
    wasmStartCtxTime = ctx.currentTime;
    source.start(0, offsetSeconds);
    source.onended = () => {
      if (wasmPlaying && getWasmCurrentTime() >= wasmBuffer.duration - 0.08){
        emitPlaybackCompleted(wasmBuffer.duration);
        wasmPlaying = false;
        setPlayingUI(false);
        stopWasmClock();
        if (settings.autoplayNext) playNext();
      }
    };
    wasmSource = source;
    wasmPlaying = true;
    markCurrentTrackPlayed();
    emitPlaybackProgress(getWasmCurrentTime(), true, true);
    setPlayingUI(true);
    notifyVisualizerPlaybackState();
    startWasmClock();
  }

  function wasmPause(){
    if (!wasmPlaying) return;
    wasmOffset = getWasmCurrentTime();
    emitPlaybackProgress(wasmOffset, false);
    wasmPlaying = false;
    if (wasmSource){ wasmSource.onended = null; try{ wasmSource.stop(); }catch(e){} wasmSource = null; }
    setPlayingUI(false);
    notifyVisualizerPlaybackState();
    stopWasmClock();
  }

  function wasmSeek(t){
    t = Math.max(0, Math.min(t, wasmBuffer.duration || 0));
    if (wasmPlaying){ wasmPlay(t); } else { wasmOffset = t; updateTimeDisplay(t, wasmBuffer.duration); }
  }

  function startWasmClock(){
    stopWasmClock();
    const tick = () => {
      if (!wasmPlaying) return;
      const cur = getWasmCurrentTime();
      emitPlaybackProgress(cur, true);
      updateTimeDisplay(cur, wasmBuffer.duration);
      wasmRAF = requestAnimationFrame(tick);
    };
    wasmRAF = requestAnimationFrame(tick);
  }
  function stopWasmClock(){ if (wasmRAF) cancelAnimationFrame(wasmRAF); wasmRAF = null; }

  // ---------- Shared UI ----------
  const fileInput = document.getElementById('fileInput');
  const folderInput = document.getElementById('folderInput');
  const addBtn = document.getElementById('addBtn');
  const addBtnEmpty = document.getElementById('addBtnEmpty');
  const addFolderBtn = document.getElementById('addFolderBtn');
  const addFolderBtnEmpty = document.getElementById('addFolderBtnEmpty');
  const trackListSidebar = document.getElementById('trackListSidebar');
  const emptyShelfSidebar = document.getElementById('emptyShelfSidebar');
  const cardGrid = document.getElementById('cardGrid');
  const emptyMain = document.getElementById('emptyMain');
  const albumDetail = document.getElementById('albumDetail');
  const subhead = document.getElementById('subhead');
  const searchInput = document.getElementById('searchInput');
  const clearLibraryBtn = document.getElementById('clearLibraryBtn');
  const clearThumbsBtn = document.getElementById('clearThumbsBtn');
  const navHome = document.getElementById('navHome');
  const navArtists = document.getElementById('navArtists');
  const navBrowse = document.getElementById('navBrowse');
  const browseSwitch = document.getElementById('browseSwitch');
  const browseSwitchYear = document.getElementById('browseSwitchYear');
  const browseSwitchGenre = document.getElementById('browseSwitchGenre');
  const viewBackBtn = document.getElementById('viewBackBtn');
  const viewBackBtnLabel = document.getElementById('viewBackBtnLabel');
  const musicPlaylistList = document.getElementById('musicPlaylistList');
  const videoPlaylistList = document.getElementById('videoPlaylistList');
  const newMusicPlaylistBtn = document.getElementById('newMusicPlaylistBtn');
  const newVideoPlaylistBtn = document.getElementById('newVideoPlaylistBtn');
  const videoSizeButtons = document.querySelectorAll('[data-video-size]');
  const videoPipBtn = document.getElementById('videoPipBtn');

  // ---------- Paired Sleeve library browsing and playback ----------
  const networkHostStartBtn = document.getElementById('networkHostStartBtn');
  const networkHostStopBtn = document.getElementById('networkHostStopBtn');
  const networkHostStatus = document.getElementById('networkHostStatus');
  const networkPairCodeWrap = document.getElementById('networkPairCodeWrap');
  const networkPairCode = document.getElementById('networkPairCode');
  const networkPairCodeExpiry = document.getElementById('networkPairCodeExpiry');
  const networkPairedDevices = document.getElementById('networkPairedDevices');
  const networkDiscoverBtn = document.getElementById('networkDiscoverBtn');
  const networkDiscoveredSelect = document.getElementById('networkDiscoveredSelect');
  const networkPairCodeInput = document.getElementById('networkPairCodeInput');
  const networkPairBtn = document.getElementById('networkPairBtn');
  const networkPairStatus = document.getElementById('networkPairStatus');
  const networkRemoteServerSelect = document.getElementById('networkRemoteServerSelect');
  const networkRemoteSection = document.getElementById('networkRemoteSection');
  const networkRemoteQuality = document.getElementById('networkRemoteQuality');
  const networkRemoteSearch = document.getElementById('networkRemoteSearch');
  const networkRemoteLoadBtn = document.getElementById('networkRemoteLoadBtn');
  const networkRemoteStatus = document.getElementById('networkRemoteStatus');
  const networkRemoteResults = document.getElementById('networkRemoteResults');
  let networkDiscoveredServers = [];
  let networkPairedServers = [];
  let nextRemoteTrackId = -1000000000;

  function networkStatusText(element, message, isError = false){
    if (!element) return;
    element.textContent = message || '';
    element.style.color = isError ? 'var(--accent-red, #e58b8b)' : '';
  }

  function renderNetworkDevices(devices){
    if (!networkPairedDevices) return;
    networkPairedDevices.replaceChildren();
    if (!devices.length) {
      const empty = document.createElement('div');
      empty.className = 'network-status';
      empty.textContent = 'No devices are paired to this host yet.';
      networkPairedDevices.appendChild(empty);
      return;
    }
    devices.filter(device => !device.revokedAt).forEach(device => {
      const row = document.createElement('div');
      row.className = 'network-device-row';
      const meta = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = device.name || 'Sleeve device';
      const date = document.createElement('small');
      date.textContent = device.lastSeenAt ? 'Last connected ' + new Date(device.lastSeenAt).toLocaleString() : 'Paired ' + new Date(device.pairedAt).toLocaleDateString();
      meta.append(name, date);
      const revoke = document.createElement('button');
      revoke.type = 'button';
      revoke.textContent = 'Revoke';
      revoke.addEventListener('click', async () => {
        try {
          await window.electronAPI.localNetworkRevokeDevice(device.id);
          await refreshNetworkHostStatus();
        } catch (error) { networkStatusText(networkHostStatus, error.message, true); }
      });
      row.append(meta, revoke);
      networkPairedDevices.appendChild(row);
    });
  }

  async function refreshNetworkHostStatus(){
    if (!window.electronAPI?.localNetworkGetHostStatus) return;
    try {
      const status = await window.electronAPI.localNetworkGetHostStatus();
      networkHostStatus.textContent = status.running
        ? 'Sharing at ' + (status.addresses || []).join(', ') + ':' + status.port
        : 'Sharing is off.';
      networkPairCodeWrap.hidden = !status.running || !status.pairingCode;
      networkPairCode.textContent = status.pairingCode || '------';
      networkPairCodeExpiry.textContent = status.pairingCodeExpiresAt
        ? 'Expires ' + new Date(status.pairingCodeExpiresAt).toLocaleTimeString()
        : '';
      networkHostStartBtn.disabled = Boolean(status.running);
      networkHostStopBtn.disabled = !status.running;
      renderNetworkDevices(status.pairedDevices || []);
    } catch (error) { networkStatusText(networkHostStatus, error.message, true); }
  }

  async function refreshPairedNetworkServers(){
    if (!window.electronAPI?.localNetworkGetPairedServers) return;
    try {
      networkPairedServers = await window.electronAPI.localNetworkGetPairedServers();
      const previous = networkRemoteServerSelect.value;
      networkRemoteServerSelect.replaceChildren();
      if (!networkPairedServers.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'No paired libraries';
        networkRemoteServerSelect.appendChild(option);
      } else {
        networkPairedServers.forEach(server => {
          const option = document.createElement('option');
          option.value = server.serverId;
          option.textContent = server.name + ' · ' + server.address;
          networkRemoteServerSelect.appendChild(option);
        });
        if (networkPairedServers.some(server => server.serverId === previous)) networkRemoteServerSelect.value = previous;
      }
    } catch (error) { networkStatusText(networkPairStatus, error.message, true); }
  }

  if (networkHostStartBtn) networkHostStartBtn.addEventListener('click', async () => {
    networkHostStartBtn.disabled = true;
    networkStatusText(networkHostStatus, 'Starting local sharing…');
    try { await window.electronAPI.localNetworkStartHost(); await refreshNetworkHostStatus(); }
    catch (error) { networkStatusText(networkHostStatus, error.message, true); networkHostStartBtn.disabled = false; }
  });
  if (networkHostStopBtn) networkHostStopBtn.addEventListener('click', async () => {
    networkHostStopBtn.disabled = true;
    try { await window.electronAPI.localNetworkStopHost(); await refreshNetworkHostStatus(); }
    catch (error) { networkStatusText(networkHostStatus, error.message, true); networkHostStopBtn.disabled = false; }
  });
  if (networkDiscoverBtn) networkDiscoverBtn.addEventListener('click', async () => {
    networkDiscoverBtn.disabled = true;
    networkStatusText(networkPairStatus, 'Searching this local network…');
    try {
      networkDiscoveredServers = await window.electronAPI.localNetworkDiscover(2200);
      networkDiscoveredSelect.replaceChildren();
      if (!networkDiscoveredServers.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'No Sleeve devices found';
        networkDiscoveredSelect.appendChild(option);
      } else {
        networkDiscoveredServers.forEach((server, index) => {
          const option = document.createElement('option');
          option.value = String(index);
          option.textContent = server.name + ' · ' + server.address;
          networkDiscoveredSelect.appendChild(option);
        });
      }
      networkStatusText(networkPairStatus, networkDiscoveredServers.length
        ? 'Found ' + networkDiscoveredServers.length + ' Sleeve device(s).'
        : 'No devices found. Check that both computers are on the same Wi-Fi and sharing is enabled.');
    } catch (error) { networkStatusText(networkPairStatus, error.message, true); }
    finally { networkDiscoverBtn.disabled = false; }
  });
  if (networkPairBtn) networkPairBtn.addEventListener('click', async () => {
    const server = networkDiscoveredServers[Number(networkDiscoveredSelect.value)];
    const code = networkPairCodeInput.value.trim();
    if (!server) return networkStatusText(networkPairStatus, 'Find and select a Sleeve device first.', true);
    if (!/^\d{6}$/.test(code)) return networkStatusText(networkPairStatus, 'Enter the six-digit code shown on the host.', true);
    networkPairBtn.disabled = true;
    try {
      const paired = await window.electronAPI.localNetworkPair({
        address: server.address, port: server.port, code, deviceName: 'Sleeve desktop'
      });
      networkPairCodeInput.value = '';
      networkStatusText(networkPairStatus, 'Paired with ' + paired.name + '. You can browse its library below.');
      await refreshPairedNetworkServers();
      networkRemoteServerSelect.value = paired.serverId;
    } catch (error) { networkStatusText(networkPairStatus, error.message, true); }
    finally { networkPairBtn.disabled = false; }
  });

  function renderRemoteNetworkRows(items, section, serverId){
    networkRemoteResults.replaceChildren();
    if (!items.length) {
      networkStatusText(networkRemoteStatus, 'No matching items found.');
      return;
    }
    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'network-remote-row';
      const meta = document.createElement('span');
      meta.className = 'network-remote-meta';
      const title = document.createElement('strong');
      title.textContent = typeof item === 'string' ? item : (item.title || item.name || item.artist || 'Untitled');
      const subtitle = document.createElement('small');
      subtitle.textContent = section === 'tracks'
        ? [item.artist, item.album].filter(Boolean).join(' · ')
        : section === 'albums' ? (item.artist || '') + ' · ' + item.trackCount + ' tracks'
        : section === 'artists' ? item.albumCount + ' albums · ' + item.trackCount + ' tracks'
        : section === 'playlists' ? item.trackCount + ' tracks'
        : section === 'genres' ? 'Genre' : '';
      meta.append(title, subtitle);
      row.appendChild(meta);
      const action = document.createElement('button');
      action.type = 'button';
      action.textContent = section === 'tracks' ? 'Play' : 'Open';
      action.className = section === 'tracks' ? 'network-remote-play' : '';
      action.addEventListener('click', async () => {
        action.disabled = true;
        try {
          if (section === 'tracks') await playRemoteNetworkTrack(item, serverId);
          else if (section === 'playlists') {
            const result = await window.electronAPI.localNetworkGetRemotePlaylistTracks({ serverId, playlistId: item.id, options: { limit: 200 } });
            renderRemoteNetworkRows(result.items || [], 'tracks', serverId);
            networkStatusText(networkRemoteStatus, 'Playlist: ' + item.name);
          } else {
            const options = section === 'artists' ? { artist: item.name, limit: 200 }
              : section === 'albums' ? { artist: item.artist, album: item.title, limit: 200 }
              : { genre: item, limit: 200 };
            const result = await window.electronAPI.localNetworkGetRemoteLibrary({ serverId, section: 'tracks', options });
            renderRemoteNetworkRows(result.items || [], 'tracks', serverId);
            networkStatusText(networkRemoteStatus, 'Showing tracks from ' + (typeof item === 'string' ? item : (item.name || item.title || 'selection')));
          }
        } catch (error) { networkStatusText(networkRemoteStatus, error.message, true); }
        finally { action.disabled = false; }
      });
      row.appendChild(action);
      networkRemoteResults.appendChild(row);
    });
    networkStatusText(networkRemoteStatus, 'Loaded ' + items.length + ' item(s).');
  }

  async function playRemoteNetworkTrack(item, serverId){
    const quality = networkRemoteQuality.value || 'original';
    const stream = await window.electronAPI.localNetworkGetRemoteStreamUrl({
      serverId, trackId: item.id, quality
    });
    const track = {
      id: nextRemoteTrackId--,
      title: item.title || 'Untitled',
      artist: item.artist || '',
      album: item.album || '',
      year: item.year || '',
      genre: item.genre || '',
      duration: item.duration || null,
      trackNum: item.trackNum || null,
      kind: 'audio',
      url: stream,
      sourcePath: '',
      thumbUrl: null,
      remoteNetworkTrack: true,
      _playMarkedForSession: false,
      playCount: 0
    };
    playlist.push(track);
    const index = playlist.length - 1;
    networkStatusText(networkRemoteStatus, 'Loading ' + track.title + '…');
    playTrackAt(index, true, [track.id]);
    networkStatusText(networkRemoteStatus, 'Playing ' + track.title + ' from ' + (networkPairedServers.find(server => server.serverId === serverId)?.name || 'paired Sleeve'));
  }

  async function loadRemoteNetworkLibrary(){
    const serverId = networkRemoteServerSelect.value;
    if (!serverId) return networkStatusText(networkRemoteStatus, 'Pair with a Sleeve library first.', true);
    const section = networkRemoteSection.value || 'tracks';
    const options = { limit: 100, offset: 0 };
    if (section === 'tracks' && networkRemoteSearch.value.trim()) options.q = networkRemoteSearch.value.trim();
    networkRemoteLoadBtn.disabled = true;
    networkRemoteResults.replaceChildren();
    networkStatusText(networkRemoteStatus, 'Loading shared ' + section + '…');
    try {
      const result = await window.electronAPI.localNetworkGetRemoteLibrary({ serverId, section, options });
      const items = section === 'genres' ? (result.items || []) : (result.items || []);
      renderRemoteNetworkRows(items, section, serverId);
    } catch (error) { networkStatusText(networkRemoteStatus, error.message, true); }
    finally { networkRemoteLoadBtn.disabled = false; }
  }
  if (networkRemoteLoadBtn) networkRemoteLoadBtn.addEventListener('click', loadRemoteNetworkLibrary);
  if (networkRemoteSearch) networkRemoteSearch.addEventListener('keydown', event => {
    if (event.key === 'Enter') loadRemoteNetworkLibrary();
  });
  if (networkRemoteSection) networkRemoteSection.addEventListener('change', () => {
    networkRemoteSearch.placeholder = networkRemoteSection.value === 'tracks' ? 'Search shared tracks' : 'Search is available in Tracks';
  });
  refreshNetworkHostStatus();
  refreshPairedNetworkServers();

  function setVideoMode(mode){
    const allowed = ['compact', 'standard', 'large', 'wide'];
    const selected = allowed.includes(mode) ? mode : 'standard';
    stagePanel.classList.remove(...allowed.map(value => `video-${value}`));
    stagePanel.classList.add(`video-${selected}`);
    videoSizeButtons.forEach(button => button.classList.toggle('active', button.dataset.videoSize === selected));
    if (settings) settings.videoSize = selected;
  }
  videoSizeButtons.forEach(button => button.addEventListener('click', () => {
    setVideoMode(button.dataset.videoSize);
    saveSettings();
  }));
  videoPipBtn.addEventListener('click', async () => {
    if (!mediaEl || mediaEl.videoWidth === 0 || !document.pictureInPictureEnabled) return;
    try{
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await mediaEl.requestPictureInPicture();
    }catch(e){}
  });
  const greeting = document.getElementById('greeting');

  const stageVisual = document.getElementById('stageVisual');
  const stagePanel = document.getElementById('stagePanel');
  const stageCloseBtn = document.getElementById('stageCloseBtn');
  const stageDisc = document.getElementById('stageDisc');
  if (stageCloseBtn){
    stageCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stagePanel.classList.add('stage-closed');
      document.body.classList.remove('spotify-now-playing');
    });
  }
  const stageTitle = document.getElementById('stageTitle');
  const stageSub = document.getElementById('stageSub');
  const stageBadge = document.getElementById('stageBadge');
  const stageThumb = document.getElementById('stageThumb');
  const stageThumbVideo = document.getElementById('stageThumbVideo');

  const npTitle = document.getElementById('npTitle');
  const npSub = document.getElementById('npSub');
  const npArt = document.getElementById('npArt');
  const npThumb = document.getElementById('npThumb');
  const npThumbVideo = document.getElementById('npThumbVideo');
  const playBtn = document.getElementById('playBtn');
  const playIcon = document.getElementById('playIcon');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const seekBar = document.getElementById('seekBar');
  const curTimeEl = document.getElementById('curTime');
  const durTimeEl = document.getElementById('durTime');
  const volBar = document.getElementById('volBar');
  const disc = document.getElementById('disc');

  const speedSelect = document.getElementById('speedSelect');
  const miniPlayerBtn = document.getElementById('miniPlayerBtn');
  let miniPlayerWindow = null;

  function getMiniPlayerWindowDimensions(){
    const scale = Math.max(15, Math.min(140, Number(settings.miniPlayerScale) || 100));
    return {
      width: Math.round(420 * scale / 100),
      height: Math.round(760 * scale / 100)
    };
  }

  function openMiniPlayerWindow(){
    if (miniPlayerWindow && !miniPlayerWindow.closed) {
      const { width, height } = getMiniPlayerWindowDimensions();
      try {
        miniPlayerWindow.resizeTo(width, height);
      } catch (e) {}
      miniPlayerWindow.focus();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('mini', '1');
    const { width, height } = getMiniPlayerWindowDimensions();
    const features = `width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=no,alwaysRaised=yes,dependent=no`;
    miniPlayerWindow = window.open(url.toString(), 'SleeveMiniPlayer', features);
    if (miniPlayerWindow) {
      try {
        miniPlayerWindow.focus();
        miniPlayerWindow.moveTo(0, 0);
      } catch (e) {}
      const keepOnTop = () => {
        if (!miniPlayerWindow || miniPlayerWindow.closed) return;
        try {
          miniPlayerWindow.focus();
          miniPlayerWindow.moveTo(miniPlayerWindow.screenX, miniPlayerWindow.screenY);
        } catch (e) {}
      };
      clearInterval(window.__sleeveMiniTopper);
      window.__sleeveMiniTopper = setInterval(keepOnTop, 1200);
    }
  }
  miniPlayerBtn.addEventListener('click', openMiniPlayerWindow);
