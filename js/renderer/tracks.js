/*
 * Everything about individual songs.
 *
 * - Folder import and tag reading
 * - Thumbnails and metadata editor
 * - Artist / album grouping
 * - Lyrics
 * - Drag-to-reorder
 * - Listening stats
 * - Equalizer
 */

  // ---------- Folder import ----------
  // webkitdirectory makes the browser return every file inside the
  // selected folder, including files in nested subfolders.
  function openFolderPicker(){
    folderInput.value = '';
    folderInput.click();
  }

  addFolderBtn.addEventListener('click', openFolderPicker);
  addFolderBtnEmpty.addEventListener('click', openFolderPicker);

  folderInput.addEventListener('change', (e) => {
    addFiles(e.target.files);
    folderInput.value = '';
  });

  const watchLibraryFolderBtn = document.getElementById('watchLibraryFolderBtn');
  const stopLibraryFolderWatchBtn = document.getElementById('stopLibraryFolderWatchBtn');
  const libraryFolderWatchStatus = document.getElementById('libraryFolderWatchStatus');
  function renderLibraryFolderWatchStatus(status) {
    if (!libraryFolderWatchStatus) return;
    const watching = Boolean(status && status.watching);
    libraryFolderWatchStatus.textContent = watching
      ? 'Watching: ' + String(status.folderPath || '').replace(/\\/g, '/')
      : 'Automatic folder import is off';
    if (watchLibraryFolderBtn) watchLibraryFolderBtn.textContent = watching ? 'Change watched folder' : 'Choose watched folder';
    if (stopLibraryFolderWatchBtn) stopLibraryFolderWatchBtn.hidden = !watching;
  }
  watchLibraryFolderBtn?.addEventListener('click', async () => {
    try {
      const status = await window.electronAPI?.libraryFolderWatchChoose?.();
      if (status && !status.cancelled) renderLibraryFolderWatchStatus(status);
    } catch (error) { alert('Sleeve could not watch that folder: ' + (error.message || error)); }
  });
  stopLibraryFolderWatchBtn?.addEventListener('click', async () => {
    try { renderLibraryFolderWatchStatus(await window.electronAPI?.libraryFolderWatchStop?.()); }
    catch (error) { alert('Sleeve could not stop folder watching: ' + (error.message || error)); }
  });
  window.electronAPI?.libraryFolderWatchOnNewFiles?.(async payload => {
    const entries = Array.isArray(payload?.files) ? payload.files : [];
    for (const entry of entries) {
      try {
        const result = await window.electronAPI.libraryFolderWatchReadFile(entry.path);
        const file = new File([new Uint8Array(result.bytes)], result.name, {
          type: 'audio/' + String(result.name.split('.').pop() || 'mpeg').toLowerCase(),
          lastModified: result.lastModified || Date.now()
        });
        Object.defineProperty(file, '__sleeveSourcePath', { value: result.path });
        addFiles([file]);
      } catch (error) {
        console.warn('[Sleeve folder sync] Could not import ' + entry.name + ':', error.message || error);
      }
    }
  });
  window.electronAPI?.libraryFolderWatchStatus?.().then(renderLibraryFolderWatchStatus).catch(() => {});

  clearThumbsBtn.addEventListener('click', async () => {
    if (!confirm('Remove every thumbnail — from every track, album, and artist? This cannot be undone.')) return;

    // Track thumbnails.
    playlist.forEach(track => {
      if (!track.thumb && !track.thumbUrl) return;
      if (track.thumbUrl){ try{ URL.revokeObjectURL(track.thumbUrl); }catch(err){} }
      track.thumb = null;
      track.thumbUrl = null;
      track.thumbKind = null;
      dbPut(track);
    });

    // Album thumbnails.
    albumThumbs.forEach(entry => {
      if (entry && entry.url){ try{ URL.revokeObjectURL(entry.url); }catch(err){} }
    });
    albumThumbs.clear();
    await dbClearAlbumThumbs();

    // Artist thumbnails.
    artistThumbs.forEach(entry => {
      if (entry && entry.url){ try{ URL.revokeObjectURL(entry.url); }catch(err){} }
    });
    artistThumbs.clear();
    await dbClearArtistThumbs();

    if (currentIndex !== -1) updateNowPlayingArt(playlist[currentIndex]);
    savePlaybackState();
    scheduleRender(searchInput.value);
  });

  clearLibraryBtn.addEventListener('click', async () => {
    if (!confirm('Remove everything from your saved library? This cannot be undone.')) return;
    stopEverything();
    playlist = [];
    currentIndex = -1;
    npTitle.textContent = 'Nothing playing';
    npSub.textContent = '—';
    stageTitle.textContent = 'Nothing playing';
    stageSub.textContent = 'Pick a track from your shelf below';
    stageBadge.style.display = 'none';
    stageVisual.classList.remove('has-video');
    updateNowPlayingArt(null);
    stagePanel.classList.remove('has-video');
    mediaEl.controls = false;
    videoPipBtn.style.display = 'none';
    updateLyricsToggleVisibility();
    if (lyricsPanelOpen) renderLyricsPanel();
    await dbClear();
    scheduleRender(searchInput.value);
  });

  function classifyFile(file){
    const name = file.name.toLowerCase();
    const type = file.type || '';
    if (type.startsWith('video/') || /\.(mp4|m4v|mov|mkv|ogv|avi|webm|3gp|mpeg|mpg|ts|m2ts|wmv|flv)$/.test(name)) return 'video';
    if (type === 'audio/flac' || type === 'audio/x-flac' || /\.flac$/.test(name)) return 'flac';
    return 'audio';
  }

  function addFiles(fileList){
    const files = Array.from(fileList || []).filter(f => {
      const type = f.type || '';
      return type.startsWith('audio/') || type.startsWith('video/') || classifyFile(f) !== 'audio' || /\.(mp3|wav|ogg|oga|m4a|aac|flac|wma|opus|webm|aiff|aif|amr|3gp|mid|midi|mp4|m4v|mov|mkv|ogv|avi|mpeg|mpg|ts|m2ts|wmv|flv)$/i.test(f.name);
    });
    if (files.length === 0) return;
    const newTracks = [];
    files.forEach((file) => {
      const rawName = file.name.replace(/\.[^/.]+$/, '');
      const sourcePath = file.__sleeveSourcePath || (window.electronAPI?.getPathForFile
        ? window.electronAPI.getPathForFile(file)
        : (file.webkitRelativePath || file.path || file.name || ''));
      const normalizedSourcePath = String(sourcePath || '').replace(/\\/g, '/').toLocaleLowerCase();
      if (normalizedSourcePath && playlist.some(existing => String(existing.sourcePath || '').replace(/\\/g, '/').toLocaleLowerCase() === normalizedSourcePath)) return;
      const url = URL.createObjectURL(file);
      const track = {
        id: nextId++,
        file,
        url,
        title: rawName,
        kind: classifyFile(file),
        error: false,
        loading: false,
        wasmBuffer: null,
        thumb: null,
        thumbUrl: null,
        thumbKind: null,
        lyrics: null,
        artist: null,
        album: null,
        year: null,
        genre: null,
        trackNum: null,
        discNum: null,
        recordLabel: null,
        catalogNumber: null,
        duration: null,
        manualMetadata: {},
        metadataScanVersion: 0,
        playCount: 0,
        lastPlayedAt: null,
        addedAt: Date.now(),
        sourcePath
      };
      playlist.push(track);
      newTracks.push(track);
      dbPut(track);
    });
    if (!newTracks.length) return;
    scheduleRender(searchInput.value);
    let cursor = 0;
    const scanBatch = () => {
      const end = Math.min(cursor + 12, newTracks.length);
      for (; cursor < end; cursor++) readTags(newTracks[cursor]);
      if (cursor < newTracks.length) setTimeout(scanBatch, 0);
    };
    scanBatch();
    if (currentIndex === -1 && playlist.length > 0) loadTrack(0, false);
  }

  // Receive user-approved audio files from Find Music's watched-download panel.
  window.addEventListener('sleeve:find-music-import-files', (event) => {
    const detailFiles = event && event.detail && Array.isArray(event.detail.files) ? event.detail.files : [];
    const files = detailFiles.filter((file) => typeof File !== 'undefined' && file instanceof File);
    if (files.length) addFiles(files);
  });

  // Expose a minimal read-only library snapshot to Find Music for duplicate checks.
  // This stays inside the renderer; no library records are sent over Electron IPC.
  window.addEventListener('sleeve:find-music-get-library', (event) => {
    const callback = event && event.detail && event.detail.callback;
    if (typeof callback !== 'function') return;
    try {
      callback(playlist.map((track) => ({
        title: String(track.title || ''), artist: String(track.artist || ''), album: String(track.album || ''),
        duration: Number(track.duration) || null, isrc: String(track.isrc || (track.manualMetadata && track.manualMetadata.isrc) || '')
      })));
    } catch (error) { console.warn('Sleeve: could not provide library metadata to Find Music', error); callback([]); }
  });

  // ---------- Artist/album tag reading ----------
  // Reads ID3 (or similar) tags from the file itself so tracks can be
  // grouped by artist/album without the user typing anything in.
  const TAG_SCAN_VERSION = 1;
  const metadataScanInFlight = new WeakSet();

  function readTags(track, options){
    if (!track || track.kind === 'video') return;
    if (typeof jsmediatags === 'undefined') return;
    const force = !!(options && options.force);
    if (!force && Number(track.metadataScanVersion) >= TAG_SCAN_VERSION) return;
    if (metadataScanInFlight.has(track)) return;
    metadataScanInFlight.add(track);

    const finishScan = () => {
      track.metadataScanVersion = TAG_SCAN_VERSION;
      metadataScanInFlight.delete(track);
      if (!track.remoteNetworkTrack) dbPut(track);
    };

    jsmediatags.read(track.file, {
      onSuccess: (tag) => {
        const tags = (tag && tag.tags) || {};
        const artist = String(tags.artist || '').trim();
        const album = String(tags.album || '').trim();
        const genre = String(tags.genre || '').trim();
        // FLAC/Vorbis commonly stores the release year in DATE rather than YEAR.
        const yearRaw = [
          tags.year, tags.date, tags.originaldate, tags.originalDate,
          tags.releasedate, tags.releaseDate, tags.TDRC
        ].find(value => value != null && String(value).trim()) || '';
        const year = (String(yearRaw).match(/\d{4}/) || [])[0] || null;
        const trackRaw = (tags.track || '').toString().trim();
        const trackNum = trackRaw ? (parseInt(trackRaw, 10) || null) : null;
        const discTag = tags.disk || tags.disc || tags.discnumber || '';
        const discValue = discTag && typeof discTag === 'object' ? (discTag.no || discTag.number || '') : discTag;
        const discRaw = String(discValue || '').trim();
        const discNum = discRaw ? (parseInt((discRaw.match(/\d+/) || [])[0], 10) || null) : null;
        const recordLabel = String(tags.publisher || tags.label || '').trim() || null;
        const catalogNumber = String(tags.catalognumber || tags.catalogNumber || '').trim() || null;
        let changed = false;
        const manual = track.manualMetadata || {};
        if (!manual.artist && artist && artist !== track.artist){ track.artist = artist; changed = true; }
        if (!manual.album && album && album !== track.album){ track.album = album; changed = true; }
        if (!manual.genre && genre && genre !== track.genre){ track.genre = genre; changed = true; }
        if (!manual.year && year && year !== track.year){ track.year = year; changed = true; }
        if (trackNum != null && trackNum !== track.trackNum){ track.trackNum = trackNum; changed = true; }
        if (discNum != null && discNum !== track.discNum){ track.discNum = discNum; changed = true; }
        if (recordLabel && recordLabel !== track.recordLabel){ track.recordLabel = recordLabel; changed = true; }
        if (catalogNumber && catalogNumber !== track.catalogNumber){ track.catalogNumber = catalogNumber; changed = true; }
        finishScan();
        if (changed){
          scheduleDuplicateScan();
          if (currentView.type === 'artists' || currentView.type === 'artistAlbums' || currentView.type === 'album'
            || currentView.type === 'browse' || currentView.type === 'browseGroup'
            || playlists.some(item => item.isSmart)){
            scheduleRender(searchInput.value);
          }
        }
      },
      onError: () => {
        // Record the attempted scan so files without readable tags are not
        // reparsed on every launch. The metadata editor can explicitly retry.
        finishScan();
      }
    });
  }

  // Reads native audio duration without a full decode; cheap probe used
  // to fill in run times on the detailed album page.
  const durationProbeCache = new Set();
  function probeDuration(track){
    if (track.duration != null || track.kind === 'video') return;
    if (durationProbeCache.has(track.id)) return;
    durationProbeCache.add(track.id);
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(probe.duration)){
        track.duration = probe.duration;
        dbPut(track);
        if (currentView.type === 'album' || currentView.type === 'playlist' || playlists.some(item => item.isSmart)) scheduleRender(searchInput.value);
      }
    }, { once: true });
    probe.addEventListener('error', () => {}, { once: true });
    probe.src = track.url;
  }

  // Video duration is read lazily for artist-profile cards. This only
  // loads metadata; it does not start playback or add videos to music counts.
  function probeVideoDuration(track){
    if (!track || track.kind !== 'video' || track.duration != null || durationProbeCache.has(track.id)) return;
    durationProbeCache.add(track.id);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    const releaseProbe = () => {
      probe.removeAttribute('src');
      try{ probe.load(); }catch(err){}
    };
    probe.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0){
        track.duration = probe.duration;
        dbPut(track);
        if (currentView.type === 'artistAlbums'
          && normalizeArtistCredit(currentView.artist) === normalizeArtistCredit(track.artist)){
          scheduleRender(searchInput.value);
        }
      }
      releaseProbe();
    }, { once: true });
    probe.addEventListener('error', releaseProbe, { once: true });
    probe.src = track.url;
  }

  // ---------- Song thumbnails ----------
  const thumbInput = document.getElementById('thumbInput');
  let thumbEditTrackId = null;

  function loadImageFromFile(file){
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  async function makeThumbBlob(file){
    if ((file.type && file.type.startsWith('video/')) || classifyFile(file) === 'video') return file;
    const img = await loadImageFromFile(file);
    const size = 300;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - s) / 2, sy = (img.naturalHeight - s) / 2;
    ctx.drawImage(img, sx, sy, s, s, 0, 0, size, size);
    URL.revokeObjectURL(img.src);
    return new Promise(resolve => canvas.toBlob(b => resolve(b), 'image/jpeg', 0.86));
  }

  function openThumbPicker(trackId){
    thumbEditTrackId = trackId;
    thumbInput.value = '';
    thumbInput.click();
  }

  thumbInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    const trackId = thumbEditTrackId;
    thumbEditTrackId = null;
    if (!file || trackId == null) return;
    const track = playlist.find(t => t.id === trackId);
    if (!track) return;
    try{
      const blob = await makeThumbBlob(file);
      if (track.thumbUrl){ try{ URL.revokeObjectURL(track.thumbUrl); }catch(err){} }
      track.thumb = blob;
      track.thumbUrl = URL.createObjectURL(blob);
      track.thumbKind = ((file.type && file.type.startsWith('video/')) || classifyFile(file) === 'video') ? 'video' : 'image';
      dbPut(track);
      if (currentIndex !== -1 && playlist[currentIndex].id === track.id) updateNowPlayingArt(track);
      scheduleRender(searchInput.value);
    }catch(err){ console.warn('Sleeve: could not set thumbnail', err); }
  });

  function clearTrackThumb(trackId){
    const track = playlist.find(t => t.id === trackId);
    if (!track) return;
    if (track.thumbUrl){ try{ URL.revokeObjectURL(track.thumbUrl); }catch(err){} }
    track.thumb = null;
    track.thumbUrl = null;
    track.thumbKind = null;
    if (currentIndex !== -1 && playlist[currentIndex].id === track.id) updateNowPlayingArt(track);
    dbPut(track);
    scheduleRender(searchInput.value);
  }


  // ---------- Manual metadata editor ----------
  const metadataEditorBackdrop = document.getElementById('metadataEditorBackdrop');
  const metadataEditorFile = document.getElementById('metadataEditorFile');
  const metadataArtist = document.getElementById('metadataArtist');
  const metadataAlbum = document.getElementById('metadataAlbum');
  const metadataGenre = document.getElementById('metadataGenre');
  const metadataYear = document.getElementById('metadataYear');
  const metadataCancelBtn = document.getElementById('metadataCancelBtn');
  const metadataSaveBtn = document.getElementById('metadataSaveBtn');
  let metadataEditTrackId = null;

  function openMetadataEditor(trackId){
    const track = playlist.find(t => t.id === trackId);
    if (!track) return;
    metadataEditTrackId = trackId;
    const manual = track.manualMetadata || {};
    metadataEditorFile.textContent = track.file ? track.file.name : track.title;
    metadataArtist.value = manual.artist ? track.artist || '' : (track.artist || '');
    metadataAlbum.value = manual.album ? track.album || '' : (track.album || '');
    metadataGenre.value = manual.genre ? track.genre || '' : (track.genre || '');
    metadataYear.value = manual.year ? track.year || '' : (track.year || '');
    metadataEditorBackdrop.classList.add('open');
    setTimeout(() => metadataArtist.focus(), 0);
  }

  function closeMetadataEditor(){
    metadataEditorBackdrop.classList.remove('open');
    metadataEditTrackId = null;
  }

  metadataCancelBtn.addEventListener('click', closeMetadataEditor);
  metadataEditorBackdrop.addEventListener('click', (e) => {
    if (e.target === metadataEditorBackdrop) closeMetadataEditor();
  });

  metadataSaveBtn.addEventListener('click', () => {
    const track = playlist.find(t => t.id === metadataEditTrackId);
    if (!track) return;

    const values = {
      artist: metadataArtist.value.trim(),
      album: metadataAlbum.value.trim(),
      genre: metadataGenre.value.trim(),
      year: metadataYear.value.trim()
    };

    if (values.year && !/^\d{4}$/.test(values.year)){
      alert('Year must be exactly four digits, such as 2026.');
      metadataYear.focus();
      return;
    }

    track.manualMetadata = track.manualMetadata || {};

    Object.keys(values).forEach(key => {
      if (values[key]){
        track[key] = values[key];
        track.manualMetadata[key] = true;
      } else {
        // Blank means: remove the manual override and try to restore the file tag.
        delete track.manualMetadata[key];
        track[key] = null;
      }
    });

    dbPut(track);
    closeMetadataEditor();
    scheduleRender(searchInput.value);
    // If a field was cleared, give the real file tag a chance to come back.
    if (!Object.keys(track.manualMetadata).length || Object.keys(values).some(k => !values[k])){
      readTags(track, { force: true });
    }
  });

  [metadataArtist, metadataAlbum, metadataGenre, metadataYear].forEach(input => {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') metadataSaveBtn.click();
      if (e.key === 'Escape') closeMetadataEditor();
    });
  });

  // ---------- Album thumbnails ----------
  const albumThumbInput = document.getElementById('albumThumbInput');
  let albumThumbEditKey = null;

  function openAlbumThumbPicker(key){
    albumThumbEditKey = key;
    albumThumbInput.value = '';
    albumThumbInput.click();
  }

  albumThumbInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    const key = albumThumbEditKey;
    albumThumbEditKey = null;
    if (!file || !key) return;
    try{
      const blob = await makeThumbBlob(file);
      const existing = albumThumbs.get(key);
      if (existing && existing.url){ try{ URL.revokeObjectURL(existing.url); }catch(err){} }
      const kind = ((file.type && file.type.startsWith('video/')) || classifyFile(file) === 'video') ? 'video' : 'image';
      albumThumbs.set(key, { blob, url: URL.createObjectURL(blob), kind });
      dbPutAlbumThumb(key, blob, kind);
      scheduleRender(searchInput.value);
    }catch(err){ console.warn('Sleeve: could not set album thumbnail', err); }
  });

  function clearAlbumThumb(key){
    const existing = albumThumbs.get(key);
    if (existing && existing.url){ try{ URL.revokeObjectURL(existing.url); }catch(err){} }
    albumThumbs.delete(key);
    dbDeleteAlbumThumb(key);
    scheduleRender(searchInput.value);
  }

  function albumArtMarkup(entry, alt){
    if (!entry) return NOTE_ICON;
    return entry.kind === 'video'
      ? `<video src="${entry.url}" muted loop autoplay playsinline aria-label="${escapeHtml(alt || '')}"></video>`
      : `<img src="${entry.url}" alt="${escapeHtml(alt || '')}">`;
  }

  // ---------- Artist thumbnails ----------
  const artistThumbInput = document.getElementById('artistThumbInput');
  let artistThumbEditKey = null;

  function openArtistThumbPicker(artistName){
    artistThumbEditKey = artistName;
    artistThumbInput.value = '';
    artistThumbInput.click();
  }

  artistThumbInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    const key = artistThumbEditKey;
    artistThumbEditKey = null;
    if (!file || !key) return;
    try{
      const blob = await makeThumbBlob(file);
      const existing = artistThumbs.get(key);
      if (existing && existing.url){ try{ URL.revokeObjectURL(existing.url); }catch(err){} }
      artistThumbs.set(key, { blob, url: URL.createObjectURL(blob) });
      dbPutArtistThumb(key, blob);
      scheduleRender(searchInput.value);
    }catch(err){ console.warn('Sleeve: could not set artist thumbnail', err); }
  });

  // Artist banners are stored separately from the artist portrait so users
  // can choose different images for the square identity and wide hero.
  const artistBannerInput = document.getElementById('artistBannerInput');
  let artistBannerEditKey = null;
  function openArtistBannerPicker(artistName){
    artistBannerEditKey = artistName;
    artistBannerInput.value = '';
    artistBannerInput.click();
  }
  artistBannerInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    const artistName = artistBannerEditKey;
    artistBannerEditKey = null;
    if (!file || !artistName) return;
    try{
      const blob = await makeThumbBlob(file);
      const key = 'banner:' + artistName;
      const existing = artistThumbs.get(key);
      if (existing && existing.url){ try{ URL.revokeObjectURL(existing.url); }catch(err){} }
      artistThumbs.set(key, { blob, url: URL.createObjectURL(blob) });
      await dbPutArtistThumb(key, blob);
      scheduleRender(searchInput.value);
    }catch(err){ console.warn('Sleeve: could not set artist banner', err); }
  });
  function clearArtistBanner(artistName){
    const key = 'banner:' + artistName;
    const existing = artistThumbs.get(key);
    if (existing && existing.url){ try{ URL.revokeObjectURL(existing.url); }catch(err){} }
    artistThumbs.delete(key);
    dbDeleteArtistThumb(key);
    scheduleRender(searchInput.value);
  }

  function clearArtistThumb(key){
    const existing = artistThumbs.get(key);
    if (existing && existing.url){ try{ URL.revokeObjectURL(existing.url); }catch(err){} }
    artistThumbs.delete(key);
    dbDeleteArtistThumb(key);
    scheduleRender(searchInput.value);
  }

  // ---------- Artist/album grouping ----------
  function getArtists(){
    const map = new Map();
    playlist.forEach(t => {
      if (t.kind === 'video') return;
      const artist = (t.artist || '').trim() || 'Unknown Artist';
      if (!map.has(artist)) map.set(artist, []);
      map.get(artist).push(t);
    });
    return Array.from(map.entries())
      .map(([name, tracks]) => ({ name, tracks }))
      .sort((a, b) => {
        if (a.name === 'Unknown Artist') return 1;
        if (b.name === 'Unknown Artist') return -1;
        return a.name.localeCompare(b.name);
      });
  }

  function getAlbumsForArtist(artistName){
    const map = new Map();
    playlist.forEach(t => {
      if (t.kind === 'video') return;
      const artist = (t.artist || '').trim() || 'Unknown Artist';
      if (artist !== artistName) return;
      const album = canonicalAlbumName(t.album);
      if (!map.has(album)) map.set(album, []);
      map.get(album).push(t);
    });
    return Array.from(map.entries())
      .map(([name, tracks]) => ({ name, tracks }))
      .sort((a, b) => {
        if (a.name === 'Unknown Album') return 1;
        if (b.name === 'Unknown Album') return -1;
        return a.name.localeCompare(b.name);
      });
  }

  // Match artist credits conservatively: normalize case/spacing, but do not
  // use substring matching or split collaboration text into guessed identities.
  function normalizeArtistCredit(value){
    return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  }

  function getArtistPlaylistAppearances(artistName){
    const targetArtist = normalizeArtistCredit(artistName);
    if (!targetArtist) return [];
    const tracksById = new Map(playlist.map(track => [track.id, track]));
    return playlists
      .filter(pl => (pl.type || 'music') === 'music')
      .map(pl => {
        const tracks = (Array.isArray(pl.trackIds) ? pl.trackIds : [])
          .map(id => tracksById.get(id))
          .filter(track => track && track.kind !== 'video');
        const matchedTracks = tracks.filter(track => normalizeArtistCredit(track.artist) === targetArtist);
        return matchedTracks.length ? { playlist: pl, matchedTracks, totalTrackCount: tracks.length } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.playlist.name.localeCompare(b.playlist.name));
  }

  function getArtistMusicVideos(artistName){
    const targetArtist = normalizeArtistCredit(artistName);
    if (!targetArtist) return [];
    return playlist
      .filter(track => track && track.kind === 'video'
        && normalizeArtistCredit(track.artist) === targetArtist)
      .slice()
      .sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
  }

  const artistDiscographyCache = new Map();

  function normalizeDiscographyTitle(value){
    return String(value || '').normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function getDiscographyCategories(release){
    const secondary = (release.secondaryTypes || []).map(value => String(value).toLocaleLowerCase());
    const primary = String(release.primaryType || '').toLocaleLowerCase();
    const categories = [];
    if (secondary.includes('compilation')) categories.push('compilations');
    if (secondary.includes('live')) categories.push('live');
    if (primary === 'album') categories.push('albums');
    else if (primary === 'single') categories.push('singles');
    else if (primary === 'ep') categories.push('eps');
    return categories.length ? categories : ['other'];
  }

  function getLocalAlbumMatchForRelease(artistName, release, localAlbumIndex){
    const target = normalizeDiscographyTitle(release && release.title);
    if (!target) return null;
    if (localAlbumIndex) return localAlbumIndex.get(target) || null;
    const matches = getAlbumsForArtist(artistName)
      .filter(album => normalizeDiscographyTitle(album.name) === target);
    if (!matches.length) return null;
    return matches.slice().sort((a, b) => b.tracks.length - a.tracks.length)[0];
  }

  function getArtistDiscographyState(artistName){
    return artistDiscographyCache.get(normalizeArtistCredit(artistName)) || { status: 'idle' };
  }

  const artistProfileCache = new Map();

  function getArtistProfileState(artistName){
    const key = normalizeArtistCredit(artistName);
    const current = artistProfileCache.get(key);
    if (current) return current;
    try{
      const raw = localStorage.getItem(`sleeve.artist-profile.v1:${key}`);
      if (raw){
        const saved = JSON.parse(raw);
        if (saved && saved.profile && Date.now() - Number(saved.savedAt || 0) < 7 * 24 * 60 * 60 * 1000){
          const restored = { status: 'loaded', profile: saved.profile, selectedArtist: saved.selectedArtist || null, cached: true };
          artistProfileCache.set(key, restored);
          return restored;
        }
        localStorage.removeItem(`sleeve.artist-profile.v1:${key}`);
      }
    }catch(_){
      // Storage may be disabled or full; the in-memory profile still works.
    }
    return { status: 'idle' };
  }

  function refreshArtistProfileIfVisible(artistName){
    if (['artistAlbums', 'artistRadio'].includes(currentView.type)
      && normalizeArtistCredit(currentView.artist) === normalizeArtistCredit(artistName)){
      scheduleRender(searchInput.value);
    }
  }

  async function fetchArtistProfile(artistName, candidate, forceRefresh = false){
    const key = normalizeArtistCredit(artistName);
    if (!candidate || !candidate.id) return;
    const previous = getArtistProfileState(artistName);
    artistProfileCache.set(key, { status: 'loading', candidates: [], selectedArtist: candidate, profile: previous.profile || null });
    refreshArtistProfileIfVisible(artistName);
    try{
      if (!window.electronAPI || typeof window.electronAPI.findMusicGetArtistProfile !== 'function'){
        throw new Error('Artist profile metadata is unavailable in this version of Sleeve.');
      }
      const result = await window.electronAPI.findMusicGetArtistProfile({ artistId: candidate.id, forceRefresh });
      const loadedState = {
        status: 'loaded',
        selectedArtist: candidate,
        profile: result || {},
        candidates: []
      };
      artistProfileCache.set(key, loadedState);
      try{
        localStorage.setItem(`sleeve.artist-profile.v1:${key}`, JSON.stringify({
          savedAt: Date.now(), selectedArtist: candidate, profile: result || {}
        }));
      }catch(_){
        // A storage quota or privacy setting must not break artist profile loading.
      }
    }catch(error){
      const cachedProfile = previous.profile || null;
      artistProfileCache.set(key, {
        status: cachedProfile ? 'stale' : 'error',
        error: String(error && error.message || 'Could not load verified artist details.'),
        selectedArtist: candidate,
        profile: cachedProfile,
        candidates: []
      });
    }
    refreshArtistProfileIfVisible(artistName);
  }

  async function loadArtistProfile(artistName, forceRefresh = false){
    const key = normalizeArtistCredit(artistName);
    if (!key) return;
    const previous = getArtistProfileState(artistName);
    if (previous && ['searching', 'loading'].includes(previous.status)) return;
    const profileAge = Date.now() - Number(previous && previous.profile && previous.profile.generatedAt || 0);
    if (previous && previous.status === 'loaded' && !forceRefresh && profileAge < 24 * 60 * 60 * 1000) return;
    const catalog = artistDiscographyCache.get(key);
    if (catalog && catalog.selectedArtist && catalog.selectedArtist.id){
      await fetchArtistProfile(artistName, catalog.selectedArtist, forceRefresh);
      return;
    }
    artistProfileCache.set(key, { status: 'searching', candidates: [], profile: previous.profile || null });
    refreshArtistProfileIfVisible(artistName);
    try{
      if (!window.electronAPI || typeof window.electronAPI.findMusicSearchArtistCatalog !== 'function'){
        throw new Error('Artist metadata lookup is unavailable in this version of Sleeve.');
      }
      const result = await window.electronAPI.findMusicSearchArtistCatalog({ artistName, forceRefresh });
      const candidates = Array.isArray(result && result.artists) ? result.artists : [];
      if (!candidates.length){
        artistProfileCache.set(key, { status: 'empty', candidates: [] });
      } else {
        const exactCandidates = candidates.filter(candidate => candidate.exactName);
        if (exactCandidates.length === 1){
          await fetchArtistProfile(artistName, exactCandidates[0], forceRefresh);
          return;
        }
        artistProfileCache.set(key, { status: 'chooseArtist', candidates, forceRefresh });
      }
    }catch(error){
      artistProfileCache.set(key, {
        status: 'error',
        error: String(error && error.message || 'Could not find this artist in MusicBrainz.'),
        candidates: []
      });
    }
    refreshArtistProfileIfVisible(artistName);
  }


  function refreshArtistDiscographyIfVisible(artistName){
    if (currentView.type === 'artistAlbums'
      && normalizeArtistCredit(currentView.artist) === normalizeArtistCredit(artistName)){
      scheduleRender(searchInput.value);
    }
  }

  async function loadArtistDiscography(artistName, forceRefresh = false){
    const key = normalizeArtistCredit(artistName);
    if (!key) return;
    const previous = artistDiscographyCache.get(key);
    if (previous && ['searching', 'loading'].includes(previous.status)) return;
    artistDiscographyCache.set(key, { status: 'searching', candidates: [], selectedArtist: null });
    refreshArtistDiscographyIfVisible(artistName);
    try{
      if (!window.electronAPI || typeof window.electronAPI.findMusicSearchArtistCatalog !== 'function'){
        throw new Error('Artist catalog lookup is unavailable in this version of Sleeve.');
      }
      const result = await window.electronAPI.findMusicSearchArtistCatalog({ artistName, forceRefresh });
      const candidates = Array.isArray(result && result.artists) ? result.artists : [];
      if (!candidates.length){
        artistDiscographyCache.set(key, { status: 'empty', candidates: [] });
        refreshArtistDiscographyIfVisible(artistName);
        return;
      }
      const exactCandidates = candidates.filter(candidate => candidate.exactName);
      if (exactCandidates.length === 1){
        await fetchArtistDiscography(artistName, exactCandidates[0], forceRefresh);
        return;
      }
      artistDiscographyCache.set(key, { status: 'chooseArtist', candidates, forceRefresh });
      refreshArtistDiscographyIfVisible(artistName);
    }catch(error){
      artistDiscographyCache.set(key, {
        status: 'error',
        error: String(error && error.message || 'Could not load artist catalog.'),
        candidates: []
      });
      refreshArtistDiscographyIfVisible(artistName);
    }
  }

  async function fetchArtistDiscography(artistName, candidate, forceRefresh = false){
    const key = normalizeArtistCredit(artistName);
    if (!candidate || !candidate.id) return;
    artistDiscographyCache.set(key, { status: 'loading', candidates: [], selectedArtist: candidate });
    refreshArtistDiscographyIfVisible(artistName);
    try{
      if (!window.electronAPI || typeof window.electronAPI.findMusicGetArtistDiscography !== 'function'){
        throw new Error('Full discography lookup is unavailable in this version of Sleeve.');
      }
      const result = await window.electronAPI.findMusicGetArtistDiscography({ artistId: candidate.id, forceRefresh });
      artistDiscographyCache.set(key, {
        status: 'loaded',
        selectedArtist: candidate,
        releaseGroups: Array.isArray(result && result.releaseGroups) ? result.releaseGroups : [],
        totalCount: Number(result && result.totalCount) || 0,
        fetchedCount: Number(result && result.fetchedCount) || 0,
        truncated: !!(result && result.truncated),
        generatedAt: Number(result && result.generatedAt) || Date.now()
      });
      refreshArtistDiscographyIfVisible(artistName);
    }catch(error){
      artistDiscographyCache.set(key, {
        status: 'error',
        error: String(error && error.message || 'Could not load this artist’s discography.'),
        selectedArtist: candidate,
        candidates: []
      });
      refreshArtistDiscographyIfVisible(artistName);
    }
  }

  function getYears(){
    const map = new Map();
    playlist.forEach(t => {
      if (t.kind === 'video') return;
      const year = (t.year || '').toString().trim() || 'Unknown Year';
      if (!map.has(year)) map.set(year, []);
      map.get(year).push(t);
    });
    return Array.from(map.entries())
      .map(([name, tracks]) => ({ name, tracks }))
      .sort((a, b) => {
        if (a.name === 'Unknown Year') return 1;
        if (b.name === 'Unknown Year') return -1;
        return Number(b.name) - Number(a.name); // youngest (newest) down to oldest
      });
  }

  function getGenres(){
    const map = new Map();
    playlist.forEach(t => {
      if (t.kind === 'video') return;
      const genre = (t.genre || '').trim() || 'Unknown Genre';
      const key = genre === 'Unknown Genre' ? genre : normalizeGenreKey(genre);
      if (!map.has(key)) map.set(key, { name: genre, tracks: [] });
      const group = map.get(key);
      if (genre !== 'Unknown Genre' && genre.localeCompare(group.name) < 0) group.name = genre;
      group.tracks.push(t);
    });
    return Array.from(map.values())
      .sort((a, b) => {
        if (a.name === 'Unknown Genre') return 1;
        if (b.name === 'Unknown Genre') return -1;
        return a.name.localeCompare(b.name);
      });
  }

  // Returns the album's thumbnail entry ({ blob, url, kind }) for this track
  // when the "Use album art as track thumbnail" setting is on, its own
  // explicit thumbnail is unset, and an album thumbnail actually exists.
  function albumArtForTrack(track){
    if (!settings.albumArtAsTrackThumb) return null;
    if (!track || track.kind === 'video' || track.thumbUrl) return null;
    const artist = (track.artist || '').trim() || 'Unknown Artist';
    const album = canonicalAlbumName(track.album);
    return albumThumbs.get(albumKey(artist, album)) || null;
  }

  function canonicalAlbumName(value){
    return window.SleeveLibraryNormalization
      ? window.SleeveLibraryNormalization.canonicalAlbumName(value)
      : (String(value || '').trim() || 'Unknown Album');
  }
  function normalizeGenreKey(value){
    return window.SleeveLibraryNormalization
      ? window.SleeveLibraryNormalization.normalizeGenreKey(value)
      : String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  }
  function normalizeAlbumKey(value){
    return window.SleeveLibraryNormalization
      ? window.SleeveLibraryNormalization.normalizeAlbumKey(value)
      : normalizeGenreKey(canonicalAlbumName(value));
  }

  function getAlbumDiscNumber(track){
    const tagged = Number(track && track.discNum);
    if (Number.isSafeInteger(tagged) && tagged > 0) return tagged;
    const source = [track && track.sourcePath, track && track.title, track && track.album].filter(Boolean).join(' ').replace(/[\\/]+/g, ' ');
    const match = source.match(/(?:^|[\s._(-])(?:cd|disc|disk)[\s._-]*0*(\d+)(?=$|[\s._)-])/i)
      || String(track && track.album || '').match(/^\s*(?:cd|disc|disk)[\s._-]*0*(\d+)\s*[-_.: ]/i);
    return match ? Math.max(1, Number(match[1]) || 1) : 1;
  }

  function renderAlbumDetail(artistName, albumName, visible){
    albumName = canonicalAlbumName(albumName);
    const key = albumKey(artistName, albumName);
    const art = albumThumbs.get(key);
    const spotifyPreset = settings.appPreset === 'spotify';
    const albumTracks = playlist
      .filter(t => t.kind !== 'video'
        && ((t.artist || '').trim() || 'Unknown Artist') === artistName
        && canonicalAlbumName(t.album) === albumName)
      .sort((a, b) => {
        const discA = getAlbumDiscNumber(a), discB = getAlbumDiscNumber(b);
        if (discA !== discB) return discA - discB;
        return settings.albumTrackOrder
          ? (a.trackNum || Number.MAX_SAFE_INTEGER) - (b.trackNum || Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title)
          : playlist.indexOf(a) - playlist.indexOf(b);
      });
    const visibleTracks = visible
      .map(({ t }) => t)
      .sort((a, b) => albumTracks.indexOf(a) - albumTracks.indexOf(b));
    const albumDiscNumbers = Array.from(new Set(albumTracks.map(track => getAlbumDiscNumber(track)))).sort((a, b) => a - b);
    const multiDiscAlbum = albumDiscNumbers.length > 1 || albumDiscNumbers.some(number => number !== 1);
    const albumPlayCount = albumTracks.reduce((sum, track) => sum + Math.max(0, Number(track.playCount) || 0), 0);
    const albumLabels = [...new Set(albumTracks.map(track => String(track.recordLabel || '').trim()).filter(Boolean))];
    const albumCatalogNumbers = [...new Set(albumTracks.map(track => String(track.catalogNumber || '').trim()).filter(Boolean))];
    const albumGenres = [...new Set(albumTracks.map(track => String(track.genre || '').trim()).filter(Boolean))];
    const albumFirstAdded = albumTracks.map(track => Number(track.addedAt) || 0).filter(Boolean).sort((a, b) => a - b)[0] || 0;
    const albumFavoriteKey = key;
    let albumFavorites = new Set();
    try {
      const storedFavorites = JSON.parse(localStorage.getItem('sleeveAlbumFavorites') || '[]');
      if (Array.isArray(storedFavorites)) albumFavorites = new Set(storedFavorites.map(String));
    } catch (error) { albumFavorites = new Set(); }
    const albumIsFavorite = albumFavorites.has(albumFavoriteKey);
    const totalDuration = albumTracks.reduce((sum, track) => sum + (track.duration || 0), 0);
    const years = albumTracks.map(track => track.year).filter(Boolean);
    const genres = albumTracks.map(track => track.genre).filter(Boolean);
    const meta = [years[0] || '', genres[0] || '', `${albumTracks.length} track${albumTracks.length === 1 ? '' : 's'}`, totalDuration ? formatTime(totalDuration) : 'Runtime pending', `${albumPlayCount.toLocaleString()} plays`]
      .filter(Boolean).join('  •  ');
    const artInner = albumArtMarkup(art, albumName);
    const spotifyBackdrop = art && settings.dynamicArtworkBackground !== false
      ? `<div class="spotify-album-backdrop" aria-hidden="true">${art.kind === 'video'
        ? `<video src="${escapeHtml(art.url)}" muted loop autoplay playsinline></video>`
        : `<img src="${escapeHtml(art.url)}" alt="">`}</div>`
      : '';

    albumTracks.forEach(track => probeDuration(track));
    const albumTracksByDisc = new Map();
    albumTracks.forEach(track => {
      const discNumber = getAlbumDiscNumber(track);
      if (!albumTracksByDisc.has(discNumber)) albumTracksByDisc.set(discNumber, []);
      albumTracksByDisc.get(discNumber).push(track);
    });
    const visibleTracksByDisc = new Map();
    visibleTracks.forEach(track => {
      const discNumber = getAlbumDiscNumber(track);
      if (!visibleTracksByDisc.has(discNumber)) visibleTracksByDisc.set(discNumber, []);
      visibleTracksByDisc.get(discNumber).push(track);
    });
    const trackRowsMarkup = Array.from(visibleTracksByDisc.entries()).map(([discNumber, discVisibleTracks]) => {
      const fullDiscTracks = albumTracksByDisc.get(discNumber) || [];
      const discRuntime = fullDiscTracks.reduce((sum, track) => sum + (track.duration || 0), 0);
      const heading = multiDiscAlbum
        ? '<div class="album-disc-heading"><div class="album-disc-heading-main"><span class="album-disc-graphic" aria-hidden="true"></span><span class="album-disc-copy"><strong>Disc ' + discNumber + '</strong><small>' + fullDiscTracks.length + ' tracks' + (discRuntime ? ' · ' + formatTime(discRuntime) : '') + '</small></span></div><div class="album-disc-actions"><button type="button" data-disc-play="' + discNumber + '">Play disc</button><button type="button" data-disc-shuffle="' + discNumber + '">Shuffle</button></div></div>'
        : '';
      const rows = discVisibleTracks.map(track => {
        const number = track.trackNum || fullDiscTracks.indexOf(track) + 1;
        const rating = Math.min(5, Math.max(0, Number(track.rating) || 0));
        return '<div class="album-track-row' + (playlist.indexOf(track) === currentIndex ? ' active' : '') + '" data-track-id="' + track.id + '">'
          + '<span class="album-track-num">' + number + '</span>'
          + '<span class="album-track-title" title="' + escapeHtml(track.title) + '">' + escapeHtml(track.title) + '</span>'
          + '<button class="album-track-artist metadata-link" type="button" data-nav="artist" data-value="' + escapeHtml(track.artist || artistName) + '">' + escapeHtml(track.artist || artistName) + '</button>'
          + '<span class="album-track-year">' + escapeHtml(track.year || '—') + '</span>'
          + '<button class="album-track-genre metadata-link" type="button" data-nav="genre" data-value="' + escapeHtml(track.genre || '') + '" ' + (track.genre ? '' : 'disabled') + '>' + escapeHtml(track.genre || '—') + '</button>'
          + '<button class="album-track-rating" type="button" data-track-rating="' + track.id + '" title="Set rating: ' + rating + ' of 5">' + '★'.repeat(rating) + '☆'.repeat(5-rating) + '</button>'
          + '<span class="album-track-plays">' + Math.max(0, Number(track.playCount) || 0).toLocaleString() + '</span>'
          + '<span class="album-track-duration">' + (track.duration ? formatTime(track.duration) : '--:--') + '</span>'
          + '<button class="album-track-more" type="button" title="More options" aria-label="More options">…</button></div>';
      }).join('');
      return heading + rows;
    }).join('');
    albumDetail.innerHTML = `
      <section class="album-detail-hero${spotifyPreset ? ' spotify-album-hero' : ''}${art && settings.dynamicArtworkBackground !== false ? ' album-has-backdrop' : ''}">
        ${spotifyBackdrop}
        <div class="album-detail-art-wrap">
          <button class="album-detail-art" type="button" title="Set album thumbnail">${artInner}</button>
          <div class="album-art-tools">
            <button type="button" class="album-art-restore">Restore embedded</button>
            <button type="button" class="album-art-apply" ${art && art.blob ? '' : 'disabled'}>Apply artwork to tracks</button>
            ${art ? '<button type="button" class="album-art-remove">Remove artwork</button>' : ''}
          </div>
        </div>
        <div class="album-detail-info">
          ${spotifyPreset ? '<div class="spotify-album-type">Album</div>' : ''}
          <div class="album-detail-title">${escapeHtml(albumName)}</div>
          <button class="album-detail-artist" type="button">${escapeHtml(artistName)}</button>
          <div class="album-detail-metaline">${escapeHtml(meta)}</div>
          <div class="album-detail-actions">
            <button class="album-detail-play album-page-play" type="button"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Play</button>
            <button class="album-detail-shuffle" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg> Shuffle</button>
            <button class="album-detail-queue" type="button">Add to Queue</button>
            <button class="album-detail-favorite${albumIsFavorite ? ' active' : ''}" type="button" aria-pressed="${albumIsFavorite}">${albumIsFavorite ? '♥ Favorited' : '♡ Favorite Album'}</button>
            <button class="album-detail-delete" type="button" title="Remove this album from your library">Delete album</button>
          </div>
        </div>
      </section>
      <section class="album-track-table${spotifyPreset ? ' spotify-album-tracks' : ''}" aria-label="Tracks">
        <div class="album-track-header"><span>#</span><span>Title</span><span>Artist</span><span>Year</span><span>Genre</span><span>Rating</span><span>Plays</span><span>Time</span><span></span></div>
        ${trackRowsMarkup}
      </section>
      <section class="album-about-panel">
        <div class="album-about-heading"><div><span>THE RECORD</span><h3>About This Album</h3></div><small>${multiDiscAlbum ? albumDiscNumbers.length + ' discs' : 'Album details'}</small></div>
        <div class="album-about-grid">
          <div class="album-about-item"><span>Album artist</span><strong>${escapeHtml(artistName)}</strong></div>
          <div class="album-about-item"><span>Release year</span><strong>${escapeHtml(years[0] || 'Not available in file tags')}</strong></div>
          <div class="album-about-item"><span>Genre</span><strong>${escapeHtml(albumGenres.join(', ') || 'Not available in file tags')}</strong></div>
          <div class="album-about-item"><span>Record label</span><strong>${escapeHtml(albumLabels.join(', ') || 'Not available in file tags')}</strong></div>
          <div class="album-about-item"><span>Catalog number</span><strong>${escapeHtml(albumCatalogNumbers.join(', ') || 'Not available in file tags')}</strong></div>
          <div class="album-about-item"><span>Tracks</span><strong>${albumTracks.length}</strong></div>
          <div class="album-about-item"><span>Total runtime</span><strong>${totalDuration ? formatTime(totalDuration) : 'Still being measured'}</strong></div>
          <div class="album-about-item"><span>Lifetime plays</span><strong>${albumPlayCount.toLocaleString()}</strong></div>
          <div class="album-about-item"><span>Added to Sleeve</span><strong>${albumFirstAdded ? new Date(albumFirstAdded).toLocaleDateString() : 'Date unavailable'}</strong></div>
        </div>
      </section>`;

    albumDetail.querySelector('.album-detail-art').addEventListener('click', () => openAlbumThumbPicker(key));
    albumDetail.querySelector('.album-art-restore').addEventListener('click', () => {
      const candidates = albumTracks.filter(track => track.file && track.kind !== 'video');
      if (typeof jsmediatags === 'undefined') { alert('Embedded artwork reading is unavailable.'); return; }
      const inspect = index => {
        if (index >= candidates.length) { alert('No embedded artwork was found in this album’s files.'); return; }
        jsmediatags.read(candidates[index].file, {
          onSuccess: result => {
            const picture = result && result.tags && result.tags.picture;
            if (!picture || !picture.data || !picture.data.length) { inspect(index + 1); return; }
            const mime = String(picture.format || 'image/jpeg').toLowerCase();
            if (!mime.startsWith('image/')) { inspect(index + 1); return; }
            const blob = new Blob([new Uint8Array(picture.data)], { type: mime });
            const previous = albumThumbs.get(key);
            if (previous && previous.url) { try { URL.revokeObjectURL(previous.url); } catch (error) {} }
            albumThumbs.set(key, { blob, url: URL.createObjectURL(blob), kind: 'image' });
            dbPutAlbumThumb(key, blob, 'image');
            scheduleRender(searchInput.value);
          },
          onError: () => inspect(index + 1)
        });
      };
      inspect(0);
    });
    albumDetail.querySelector('.album-art-apply').addEventListener('click', () => {
      const entry = albumThumbs.get(key);
      if (!entry || !entry.blob) return;
      albumTracks.forEach(track => {
        if (track.thumbUrl) { try { URL.revokeObjectURL(track.thumbUrl); } catch (error) {} }
        track.thumb = entry.blob;
        track.thumbUrl = URL.createObjectURL(entry.blob);
        track.thumbKind = entry.kind || 'image';
        dbPut(track);
      });
      scheduleRender(searchInput.value);
    });
    albumDetail.querySelector('.album-art-remove')?.addEventListener('click', () => clearAlbumThumb(key));
    albumDetail.querySelector('.album-detail-artist').addEventListener('click', () => {
      currentView = { type: 'artistAlbums', artist: artistName };
      scheduleRender(searchInput.value);
    });
    const playAlbumSelection = (selectedTracks, shouldShuffle) => {
      const ids = selectedTracks.map(track => track.id);
      if (shouldShuffle) {
        for (let i = ids.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [ids[i], ids[j]] = [ids[j], ids[i]];
        }
      }
      activeQueueIds = ids;
      if (ids.length) playTrackAt(playlist.findIndex(track => track.id === ids[0]), true);
    };
    albumDetail.querySelector('.album-detail-play').addEventListener('click', () => playAlbumSelection(albumTracks, false));
    albumDetail.querySelector('.album-detail-shuffle').addEventListener('click', () => playAlbumSelection(albumTracks, true));
    albumDetail.querySelectorAll('[data-disc-play]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      playAlbumSelection(albumTracksByDisc.get(Number(button.dataset.discPlay)) || [], false);
    }));
    albumDetail.querySelectorAll('[data-disc-shuffle]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      playAlbumSelection(albumTracksByDisc.get(Number(button.dataset.discShuffle)) || [], true);
    }));
    albumDetail.querySelector('.album-detail-queue').addEventListener('click', () => {
      albumTracks.forEach(track => queueTrack(track.id, 'end'));
      alert('Added ' + albumTracks.length + ' album tracks to your queue.');
    });
    albumDetail.querySelector('.album-detail-favorite').addEventListener('click', event => {
      let stored = [];
      try { stored = JSON.parse(localStorage.getItem('sleeveAlbumFavorites') || '[]'); } catch (error) {}
      const next = new Set(Array.isArray(stored) ? stored.map(String) : []);
      if (next.has(albumFavoriteKey)) next.delete(albumFavoriteKey); else next.add(albumFavoriteKey);
      localStorage.setItem('sleeveAlbumFavorites', JSON.stringify(Array.from(next)));
      const active = next.has(albumFavoriteKey);
      event.currentTarget.classList.toggle('active', active);
      event.currentTarget.setAttribute('aria-pressed', String(active));
      event.currentTarget.textContent = active ? '♥ Favorited' : '♡ Favorite Album';
    });
    albumDetail.querySelectorAll('.album-track-rating').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      const track = albumTracks.find(item => String(item.id) === String(button.dataset.trackRating));
      if (!track) return;
      track.rating = event.shiftKey ? 0 : ((Math.max(0, Number(track.rating) || 0)) % 5) + 1;
      dbPut(track);
      scheduleRender(searchInput.value);
    }));
    albumDetail.querySelector('.album-detail-delete').addEventListener('click', async () => {
      if (!confirm('Remove the entire album "' + albumName + '" by ' + artistName + ' from your Sleeve library? The original files on disk will not be deleted.')) return;
      const ids = albumTracks.map(track => track.id);
      let removed = 0;
      for (const id of ids) {
        if (await removeTrackFromLibrary(id, { skipConfirm: true })) removed++;
      }
      clearAlbumThumb(key);
      currentView = { type: 'artistAlbums', artist: artistName };
      scheduleRender(searchInput.value);
      if (removed !== ids.length) alert('Removed ' + removed + ' of ' + ids.length + ' tracks. Some could not be removed.');
    });
    albumDetail.querySelectorAll('.album-track-row').forEach(row => {
      row.draggable = true;
      row.addEventListener('dragstart', event => { event.dataTransfer.setData('text/plain', String(row.dataset.trackId)); event.dataTransfer.effectAllowed = 'copy'; });
      row.querySelector('.album-track-more')?.addEventListener('click', event => { event.stopPropagation(); openTrackActions(Number(row.dataset.trackId), event.currentTarget); });
      row.querySelectorAll('.metadata-link').forEach(link => link.addEventListener('click', event => {
        event.stopPropagation();
        const value = link.dataset.value || '';
        if (link.dataset.nav === 'artist' && value) currentView = { type: 'artistAlbums', artist: value };
        else if (link.dataset.nav === 'album' && value) currentView = { type: 'album', artist: link.dataset.artist || 'Unknown Artist', album: value };
        else if (link.dataset.nav === 'genre' && value) currentView = { type: 'browseGroup', mode: 'genre', value };
        else return;
        scheduleRender(searchInput.value);
      }));
      row.addEventListener('click', event => {
        if (event.target.closest('.album-track-more, .metadata-link, .album-track-rating')) return;
        const id = Number(row.dataset.trackId);
        if (handleTrackSelectionClick(id, event, row)) return;
        activeQueueIds = albumTracks.map(track => track.id);
        playTrackAt(playlist.findIndex(track => track.id === id), true);
      });
    });
  }

  function renderPlaylistDetail(activePlaylist, visible){
    const libraryIndices = new Map(playlist.map((track, index) => [track.id, index]));
    const tracksById = new Map(playlist.map(track => [track.id, track]));
    const playlistTracks = activePlaylist.trackIds
      .map(id => tracksById.get(id))
      .filter(Boolean);
    const playlistTrackNumbers = new Map(playlistTracks.map((track, index) => [track.id, index + 1]));
    const visibleTracks = visible.map(({ t }) => t);

    const visibleTrackMarkup = visibleTracks.map((t, index) => {
      const artist = (t.artist || '').trim() || 'Unknown Artist';
      const album = (t.album || '').trim() || 'Unknown Album';
      const previous = index > 0 ? visibleTracks[index - 1] : null;
      const previousArtist = previous ? ((previous.artist || '').trim() || 'Unknown Artist') : null;
      const previousAlbum = previous ? ((previous.album || '').trim() || 'Unknown Album') : null;
      const groupLabels = activePlaylist.sortByAlbumArtist
        ? (artist !== previousArtist ? '<div class="playlist-track-group-label artist">' + escapeHtml(artist) + '</div>' : '')
          + (artist !== previousArtist || album !== previousAlbum ? '<div class="playlist-track-group-label album">' + escapeHtml(album) + '</div>' : '')
        : '';
      const albumArt = albumThumbs.get(albumKey(artist, album));
      const trackArt = t.thumbUrl
        ? (t.thumbKind === 'video' ? '<video src="' + escapeHtml(t.thumbUrl) + '" muted loop autoplay playsinline preload="metadata"></video>' : '<img src="' + escapeHtml(t.thumbUrl) + '" loading="lazy" decoding="async" alt="">')
        : (albumArt ? albumArtMarkup(albumArt, t.title) : iconFor(t.kind));
      return groupLabels + '<div class="album-track-row playlist-track-row' + (libraryIndices.get(t.id) === currentIndex ? ' active' : '') + '" data-track-id="' + t.id + '">'
        + '<button class="playlist-track-drag-handle" type="button" title="Drag to reorder" aria-label="Drag to reorder">☷</button>'
        + '<span class="playlist-track-cover" aria-hidden="true">' + trackArt + '</span>'
        + '<span class="album-track-num">' + playlistTrackNumbers.get(t.id) + '</span>'
        + '<span class="album-track-title" title="' + escapeHtml(t.title) + '">' + escapeHtml(t.title) + '</span>'
        + '<button class="album-track-artist metadata-link" type="button" data-nav="artist" data-value="' + escapeHtml(artist) + '">' + escapeHtml(t.artist || '—') + '</button>'
        + '<button class="album-track-album metadata-link" type="button" data-nav="album" data-artist="' + escapeHtml(artist) + '" data-value="' + escapeHtml(album) + '">' + escapeHtml(t.album || '—') + '</button>'
        + '<span class="album-track-year">' + escapeHtml(t.year || '—') + '</span>'
        + '<button class="album-track-genre metadata-link" type="button" data-nav="genre" data-value="' + escapeHtml(t.genre || '') + '" ' + (t.genre ? '' : 'disabled') + '>' + escapeHtml(t.genre || '—') + '</button>'
        + '<span class="album-track-duration">' + (t.duration ? formatTime(t.duration) : '--:--') + '</span>'
        + '<button class="album-track-more" type="button" title="More options" aria-label="More options">…</button></div>';
    }).join('');
    const totalDuration = playlistTracks.reduce((sum, track) => sum + (track.duration || 0), 0);
    const meta = [`${playlistTracks.length} track${playlistTracks.length === 1 ? '' : 's'}`, totalDuration ? formatTime(totalDuration) : 'Runtime pending']
      .join('  •  ');
    const artInner = activePlaylist.thumb
      ? `<img src="${escapeHtml(activePlaylist.thumb)}" alt="${escapeHtml(activePlaylist.name)}">`
      : iconFor(activePlaylist.type === 'video' ? 'video' : 'audio');
    const firstArtworkTrack = playlistTracks.find(track => track.kind !== 'video');
    const firstArtworkEntry = firstArtworkTrack
      ? (firstArtworkTrack.thumbUrl && firstArtworkTrack.thumbKind !== 'video'
        ? { url: firstArtworkTrack.thumbUrl, kind: firstArtworkTrack.thumbKind }
        : albumArtForTrack(firstArtworkTrack))
      : null;
    const playlistHeroArtwork = activePlaylist.type !== 'video'
      ? (activePlaylist.thumb || (firstArtworkEntry && firstArtworkEntry.kind !== 'video' ? firstArtworkEntry.url : ''))
      : '';
    const useSpotifyPlaylistBackdrop = settings.appPreset === 'spotify' &&
      settings.dynamicArtworkBackground !== false && !!playlistHeroArtwork;

    playlistTracks.forEach(track => probeDuration(track));
    albumDetail.innerHTML = `
      <section class="album-detail-hero${useSpotifyPlaylistBackdrop ? ' spotify-playlist-artwork-enabled' : ''}">
        ${useSpotifyPlaylistBackdrop ? `<img class="playlist-artwork-backdrop" src="${escapeHtml(playlistHeroArtwork)}" alt="" aria-hidden="true" decoding="async">` : ''}
        <button class="album-detail-art" type="button" title="Set playlist artwork">${artInner}</button>
        <div class="album-detail-info">
          <div class="album-detail-title">${escapeHtml(activePlaylist.name)}</div>
          <div class="album-detail-metaline">${escapeHtml(meta)}</div>
          <div class="album-detail-actions">
            <button class="album-detail-play" type="button"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Play</button>
            <button class="album-detail-shuffle" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg> Shuffle</button>
          </div>
        </div>
      </section>
      <div class="playlist-sort-controls"><button class="playlist-sort-album-artist" type="button">Sort by album and artist</button><span>Artists A–Z, then albums A–Z</span></div>
      <section class="album-track-table playlist-track-table" aria-label="Playlist tracks">
        <div class="album-track-header playlist-track-header"><span aria-hidden="true"></span><span aria-hidden="true"></span><span>#</span><span>Title</span><span>Artist</span><span>Album</span><span>Year</span><span>Genre</span><span>Time</span><span aria-hidden="true"></span></div>
        ${visibleTrackMarkup}
      </section>`;

    const playlistHero = albumDetail.querySelector('.album-detail-hero.spotify-playlist-artwork-enabled');
    const playlistBackdrop = playlistHero && playlistHero.querySelector('.playlist-artwork-backdrop');
    if (playlistBackdrop){
      const applyPlaylistPalette = () => {
        if (playlistBackdrop.isConnected && playlistBackdrop.naturalWidth){
          applyArtworkPalette(playlistBackdrop, playlistHeroArtwork, playlistHero, 'playlist-artwork');
        }
      };
      playlistBackdrop.addEventListener('load', applyPlaylistPalette, { once: true });
      playlistBackdrop.addEventListener('error', () => {
        if (playlistHero.isConnected){
          playlistHero.classList.remove('spotify-playlist-artwork-enabled');
          playlistBackdrop.remove();
          playlistHero.style.removeProperty('--playlist-artwork-color-a');
          playlistHero.style.removeProperty('--playlist-artwork-color-b');
        }
      }, { once: true });
      if (playlistBackdrop.complete && playlistBackdrop.naturalWidth) applyPlaylistPalette();
    }

    albumDetail.querySelector('.playlist-sort-album-artist').addEventListener('click', async () => {
      const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
      activePlaylist.trackIds.sort((leftId, rightId) => {
        const left = tracksById.get(leftId), right = tracksById.get(rightId);
        if (!left || !right) return left ? -1 : right ? 1 : 0;
        const artistOrder = collator.compare((left.artist || '').trim() || 'Unknown Artist', (right.artist || '').trim() || 'Unknown Artist');
        if (artistOrder) return artistOrder;
        const albumOrder = collator.compare((left.album || '').trim() || 'Unknown Album', (right.album || '').trim() || 'Unknown Album');
        if (albumOrder) return albumOrder;
        return (left.trackNum || Number.MAX_SAFE_INTEGER) - (right.trackNum || Number.MAX_SAFE_INTEGER) || collator.compare(left.title || '', right.title || '');
      });
      activePlaylist.sortByAlbumArtist = true;
      await dbPutPlaylist(activePlaylist);
      queueIds = activePlaylist.trackIds.slice();
      if (activeQueueIds) activeQueueIds = activePlaylist.trackIds.slice();
      scheduleRender(searchInput.value);
    });
    albumDetail.querySelector('.album-detail-art').addEventListener('click', () => openPlaylistThumbPicker(activePlaylist));
    albumDetail.querySelector('.album-detail-play').addEventListener('click', () => {
      activeQueueIds = playlistTracks.map(track => track.id);
      if (playlistTracks.length) playTrackAt(libraryIndices.get(playlistTracks[0].id), true);
    });
    albumDetail.querySelector('.album-detail-shuffle').addEventListener('click', () => {
      activeQueueIds = playlistTracks.map(track => track.id);
      for (let i = activeQueueIds.length - 1; i > 0; i--){
        const j = Math.floor(Math.random() * (i + 1));
        [activeQueueIds[i], activeQueueIds[j]] = [activeQueueIds[j], activeQueueIds[i]];
      }
      if (activeQueueIds.length) playTrackAt(libraryIndices.get(activeQueueIds[0]), true);
    });
    const playlistTrackTable = albumDetail.querySelector('.playlist-track-table');
    albumDetail.querySelectorAll('.playlist-track-row').forEach(row => {
      const handle = row.querySelector('.playlist-track-drag-handle');
      handle?.addEventListener('click', event => event.stopPropagation());
      if (handle) setupReorderHandle(handle, row, playlistTrackTable, 'table', Number(row.dataset.trackId), activePlaylist);
      row.draggable = true;
      row.addEventListener('dragstart', event => { event.dataTransfer.setData('text/plain', String(row.dataset.trackId)); event.dataTransfer.effectAllowed = 'copy'; });
      row.querySelector('.album-track-more')?.addEventListener('click', event => { event.stopPropagation(); openTrackActions(Number(row.dataset.trackId), event.currentTarget); });
      row.querySelectorAll('.metadata-link').forEach(link => link.addEventListener('click', event => {
        event.stopPropagation();
        const value = link.dataset.value || '';
        if (link.dataset.nav === 'artist' && value) currentView = { type: 'artistAlbums', artist: value };
        else if (link.dataset.nav === 'album' && value) currentView = { type: 'album', artist: link.dataset.artist || 'Unknown Artist', album: value };
        else if (link.dataset.nav === 'genre' && value) currentView = { type: 'browseGroup', mode: 'genre', value };
        else return;
        scheduleRender(searchInput.value);
      }));
      row.addEventListener('click', event => {
        if (event.target.closest('.album-track-more, .metadata-link')) return;
        const id = Number(row.dataset.trackId);
        if (handleTrackSelectionClick(id, event, row)) return;
        activeQueueIds = playlistTracks.map(track => track.id);
        playTrackAt(libraryIndices.get(id), true);
      });
    });
  }

  fileInput.addEventListener('change', (e) => {
    addFiles(e.target.files);
    fileInput.value = '';
  });

  // ---------- Drag & drop files anywhere onto the app ----------
  const dropOverlay = document.getElementById('dropOverlay');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.add('active');
  });
  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
  });
  window.addEventListener('dragleave', (e) => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.remove('active');
  });
  window.addEventListener('drop', (e) => {
    if (!e.dataTransfer) return;
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove('active');
    addFiles(e.dataTransfer.files);
  });

  function escapeHtml(str){
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  // ---------- Lyrics ----------
  const lyricsToggleBtn = document.getElementById('lyricsToggleBtn');
  const lyricsPanel = document.getElementById('lyricsPanel');
  const lyricsPanelLines = document.getElementById('lyricsPanelLines');
  const lyricsPageBtn = document.getElementById('playerLyricsBtn');
  const lyricsPageTitle = document.getElementById('lyricsPageTitle');
  const lyricsPageArtist = document.getElementById('lyricsPageArtist');
  const mainContent = document.querySelector('.main-content');
  let lyricsFetchAttempts = new Map(); // Track which tracks we've already tried to fetch for

  const lyricsModalOverlay = document.getElementById('lyricsModalOverlay');
  const lyricsModal = document.getElementById('lyricsModal');
  const lyricsModalClose = document.getElementById('lyricsModalClose');
  const lyricsModalTrackName = document.getElementById('lyricsModalTrackName');
  const lyricsTextarea = document.getElementById('lyricsTextarea');
  const lyricsEditPane = document.getElementById('lyricsEditPane');
  const lyricsSyncPane = document.getElementById('lyricsSyncPane');
  const lyricsSaveBtn = document.getElementById('lyricsSaveBtn');
  const lyricsClearBtn = document.getElementById('lyricsClearBtn');
  const lyricsSyncPlayBtn = document.getElementById('lyricsSyncPlayBtn');
  const lyricsSyncPlayIcon = document.getElementById('lyricsSyncPlayIcon');
  const lyricsSyncTime = document.getElementById('lyricsSyncTime');
  const lyricsTagBtn = document.getElementById('lyricsTagBtn');
  const lyricsSyncRestart = document.getElementById('lyricsSyncRestart');
  const lyricsSyncList = document.getElementById('lyricsSyncList');

  let lyricsEditTrackId = null;
  let lyricsPanelOpen = false;
  let lyricsPageOpen = false;
  let syncLines = []; // [{ text, time: null|number }]
  let syncCursor = 0;
  let currentLyricsParsed = null;
  let currentActiveLine = -1;

  const LYRIC_TIME_TAG_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

   // Auto-fetch lyrics from LRCLIB if not already cached.
// Prefers synced LRC lyrics, then falls back to plain lyrics.
async function autoFetchLyrics(track) {
  if (!track || track.lyrics) return;
  if (lyricsFetchAttempts.get(track.id)) return;

  const artist = String(track.artist || '').trim();
  const originalTitle = String(track.title || '').trim();
  const album = String(track.album || '').trim();

  if (!artist || !originalTitle) {
    console.debug('Lyrics auto-fetch skipped: missing artist or title');
    return;
  }

 
const cleanedTitle = originalTitle
  // Remove year at the beginning:
  // "(2004) 02 69 Tea" -> "02 69 Tea"
  .replace(/^\s*\(\s*(?:19|20)\d{2}\s*\)\s*/i, '')

  // Remove track number at the beginning:
  // "02 69 Tea" -> "69 Tea"
  // "02. 69 Tea" -> "69 Tea"
  // "02 - 69 Tea" -> "69 Tea"
  .replace(/^\s*\d{1,3}\s*[-–—.)_:]+\s*/i, '')
  .replace(/^\s*\d{1,3}\s+/i, '')

  // Remove year at the end:
  // "69 Tea (2004)" -> "69 Tea"
  .replace(/\s*\(\s*(?:19|20)\d{2}\s*\)\s*$/i, '')

  // Remove clean tags:
  // "69 Tea (Clean)" -> "69 Tea"
  .replace(/\s*[\[(]\s*clean(?:\s+version)?\s*[\])]\s*$/i, '')

  .trim();

const titleVariants = [...new Set([
  originalTitle,
  cleanedTitle
].filter(Boolean))];

  // Only mark this track as attempted once we have
  // enough information to actually perform a lookup.
  lyricsFetchAttempts.set(track.id, true);

  console.debug('Lyrics auto-fetch:', {
    artist,
    originalTitle,
    titleVariants,
    album,
    duration: track.duration
  });

  for (const title of titleVariants) {
    try {
      const params = new URLSearchParams({
        track_name: title,
        artist_name: artist
      });

      if (album) {
        params.set('album_name', album);
      }

      // LRCLIB expects duration in seconds.
      // Only include it if the track has a sensible numeric duration.
      const duration = Number(track.duration);

      if (Number.isFinite(duration) && duration > 0) {
        params.set('duration', String(Math.round(duration)));
      }

      const url = `https://lrclib.net/api/get?${params.toString()}`;

      console.debug('Lyrics lookup:', url);

      const response = await fetch(url, {
        signal: AbortSignal.timeout(7000),
        headers: {
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        console.debug(
          `Lyrics lookup failed for "${title}": HTTP ${response.status}`
        );
        continue;
      }

      const data = await response.json();

      if (!data) {
        console.debug(
          `Lyrics lookup returned no data for "${title}"`
        );
        continue;
      }

      // Prefer synchronized lyrics because your existing
      // parseLyrics() already understands LRC timestamps.
      const syncedLyrics =
        typeof data.syncedLyrics === 'string'
          ? data.syncedLyrics.trim()
          : '';

      const plainLyrics =
        typeof data.plainLyrics === 'string'
          ? data.plainLyrics.trim()
          : '';

      const lyricsToSave = syncedLyrics || plainLyrics;

      if (!lyricsToSave) {
        console.debug(
          `Lyrics lookup returned no usable lyrics for "${title}"`
        );
        continue;
      }

      // Store the fetched lyrics on the existing track object.
      // We do NOT modify the IndexedDB structure.
      track.lyrics = lyricsToSave;

      // Use Sleeve's existing persistence system.
      // queueTrackWrite() already stores track.lyrics.
      await dbPut(track);

      console.debug(
        `Lyrics found for "${artist} - ${title}"` +
        `${syncedLyrics ? ' (synced LRC)' : ' (plain lyrics)'}` +
        ' and queued for saving.'
      );

      // Refresh the lyrics panel if this is still
      // the currently playing track.
      if (
        currentIndex !== -1 &&
        playlist[currentIndex] &&
        playlist[currentIndex].id === track.id
      ) {
        renderLyricsPanel();
      }

      return;
    } catch (err) {
      console.debug(
        `Lyrics lookup error for "${title}":`,
        err?.message || err
      );
    }
  }

  console.debug(
    `No lyrics found for "${artist} - ${originalTitle}"`
  );
}

  function parseLyrics(raw){
    if (!raw) return { timed: false, lines: [] };
    const rawLines = raw.split(/\r?\n/);
    const parsed = [];
    let anyTimed = false;
    for (const line of rawLines){
      const tags = [...line.matchAll(LYRIC_TIME_TAG_RE)];
      const text = line.replace(LYRIC_TIME_TAG_RE, '').trim();
      if (tags.length > 0){
        anyTimed = true;
        tags.forEach(tag => {
          const min = parseInt(tag[1], 10);
          const sec = parseInt(tag[2], 10);
          const frac = tag[3] ? parseFloat('0.' + tag[3].padEnd(3, '0').slice(0, 3)) : 0;
          parsed.push({ time: min * 60 + sec + frac, text });
        });
      } else if (text){
        parsed.push({ time: null, text });
      }
    }
    if (anyTimed){
      return { timed: true, lines: parsed.filter(p => p.time !== null).sort((a, b) => a.time - b.time) };
    }
    return { timed: false, lines: parsed.filter(p => p.text) };
  }

  function formatLrcTime(t){
    const m = Math.floor(t / 60);
    const s = (t % 60).toFixed(2).padStart(5, '0');
    return `${String(m).padStart(2, '0')}:${s}`;
  }

  function findActiveLyricIndex(lines, t){
    let idx = -1;
    for (let i = 0; i < lines.length; i++){
      if (lines[i].time <= t) idx = i; else break;
    }
    return idx;
  }

  function updateLyricsToggleVisibility(){
    const track = currentIndex !== -1 ? playlist[currentIndex] : null;
    lyricsToggleBtn.style.display = track ? 'inline-block' : 'none';
    lyricsPageBtn.disabled = !track;
    if (!track){
      closeLyricsPage();
      lyricsPanelOpen = false;
      lyricsPanel.classList.remove('open');
      lyricsToggleBtn.classList.remove('active');
    }
  }

  function setLyricsPageOpen(open){
    lyricsPageOpen = open;
    mainContent.classList.toggle('lyrics-page-open', open);
    lyricsPageBtn.classList.toggle('active', open);
    lyricsPageBtn.setAttribute('aria-pressed', String(open));
    lyricsPageBtn.title = open ? 'Hide lyrics' : 'Show lyrics';
    lyricsPageBtn.setAttribute('aria-label', lyricsPageBtn.title);

    lyricsPanelOpen = open;
    lyricsPanel.classList.toggle('open', open);
    lyricsToggleBtn.classList.toggle('active', open);
    if (open) renderLyricsPanel();
  }

  function closeLyricsPage(){
    if (lyricsPageOpen) setLyricsPageOpen(false);
  }

  lyricsPageBtn.addEventListener('click', () => {
    if (currentIndex === -1) return;
    setLyricsPageOpen(!lyricsPageOpen);
  });

  function renderLyricsPanel(){
    const track = currentIndex !== -1 ? playlist[currentIndex] : null;
    currentActiveLine = -1;
    lyricsPageTitle.textContent = track ? track.title : 'Lyrics';
    lyricsPageArtist.textContent = track ? (track.artist || 'Unknown artist') : '';
    lyricsPanelLines.classList.remove('timed');
    if (!track || !track.lyrics){
      currentLyricsParsed = null;
      lyricsPanelLines.innerHTML = `<div class="lyrics-empty">No lyrics yet for this song. <a id="lyricsEmptyAddLink">Add lyrics</a></div>`;
      const link = document.getElementById('lyricsEmptyAddLink');
      if (link && track) link.addEventListener('click', () => openLyricsEditor(track.id));
      return;
    }
    const parsed = parseLyrics(track.lyrics);
    currentLyricsParsed = parsed;
    lyricsPanelLines.classList.toggle('timed', parsed.timed);
    if (parsed.lines.length === 0){
      lyricsPanelLines.innerHTML = `<div class="lyrics-empty">No lyrics yet for this song. <a id="lyricsEmptyAddLink">Add lyrics</a></div>`;
      const link = document.getElementById('lyricsEmptyAddLink');
      if (link) link.addEventListener('click', () => openLyricsEditor(track.id));
      return;
    }
    lyricsPanelLines.innerHTML = parsed.lines.map((l, i) => {
      const seekAttrs = parsed.timed && Number.isFinite(l.time)
        ? ` role="button" tabindex="0" data-time="${l.time}" aria-label="Seek to ${formatLrcTime(l.time)}: ${escapeHtml(l.text)}" title="Jump to ${formatLrcTime(l.time)}"`
        : '';
      return `<div class="lyrics-line"${seekAttrs} data-i="${i}">${escapeHtml(l.text)}</div>`;
    }).join('');
    updateLyricsHighlight(getCurrentTime());
  }

  function updateLyricsHighlight(t){
    if (!lyricsPanelOpen || !currentLyricsParsed || !currentLyricsParsed.timed) return;
    const idx = findActiveLyricIndex(currentLyricsParsed.lines, t);
    if (idx === currentActiveLine) return;
    currentActiveLine = idx;
    const lineEls = lyricsPanelLines.querySelectorAll('.lyrics-line');
    lineEls.forEach(el => el.classList.remove('active'));
    if (idx >= 0 && lineEls[idx]){
      lineEls[idx].classList.add('active');
      lineEls[idx].scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  // Clicking a synced lyric in the main Sleeve lyrics panel seeks the active player.
  // Plain lyrics remain non-interactive because they do not contain timestamps.
  lyricsPanelLines.addEventListener('click', (event) => {
    const line = event.target.closest('.lyrics-line[data-time]');
    if (!line || !lyricsPanelLines.contains(line)) return;
    seekToLyricsLine(line);
  });

  lyricsPanelLines.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const line = event.target.closest('.lyrics-line[data-time]');
    if (!line || !lyricsPanelLines.contains(line)) return;
    event.preventDefault();
    seekToLyricsLine(line);
  });

  function seekToLyricsLine(line){
    if (currentIndex === -1 || !currentLyricsParsed?.timed) return;
    const time = Number(line.dataset.time);
    if (!Number.isFinite(time)) return;
    if (currentEngine === 'wasm') wasmSeek(time);
    else if (currentEngine === 'stems') seekStems(time);
    else mediaEl.currentTime = time;
    updateLyricsHighlight(time);
  }

  lyricsToggleBtn.addEventListener('click', () => {
    lyricsPanelOpen = !lyricsPanelOpen;
    lyricsPanel.classList.toggle('open', lyricsPanelOpen);
    lyricsToggleBtn.classList.toggle('active', lyricsPanelOpen);
    if (lyricsPanelOpen) renderLyricsPanel();
  });

  // ---------- Lyrics editor modal ----------
  function openLyricsEditor(trackId){
    const track = playlist.find(t => t.id === trackId);
    if (!track) return;
    lyricsEditTrackId = trackId;
    lyricsModalTrackName.textContent = track.title;
    lyricsTextarea.value = track.lyrics || '';
    switchLyricsTab('edit');
    lyricsModalOverlay.classList.add('open');
    lyricsModal.classList.add('open');
    setTimeout(() => lyricsTextarea.focus(), 50);
  }

  function closeLyricsEditor(){
    lyricsModalOverlay.classList.remove('open');
    lyricsModal.classList.remove('open');
    lyricsEditTrackId = null;
  }

  lyricsModalClose.addEventListener('click', closeLyricsEditor);
  lyricsModalOverlay.addEventListener('click', closeLyricsEditor);

  function switchLyricsTab(tabName){
    document.querySelectorAll('.lyrics-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    lyricsEditPane.style.display = tabName === 'edit' ? 'block' : 'none';
    lyricsSyncPane.style.display = tabName === 'sync' ? 'block' : 'none';
    if (tabName === 'sync'){
      if (lyricsEditTrackId != null && (currentIndex === -1 || playlist[currentIndex].id !== lyricsEditTrackId)){
        const idx = playlist.findIndex(t => t.id === lyricsEditTrackId);
        if (idx !== -1) loadTrack(idx, false);
      }
      buildSyncList();
    }
  }
  document.querySelectorAll('.lyrics-tab').forEach(btn => {
    btn.addEventListener('click', () => switchLyricsTab(btn.dataset.tab));
  });

  function buildSyncList(){
    const raw = lyricsTextarea.value;
    syncLines = raw.split(/\r?\n/)
      .map(line => line.replace(LYRIC_TIME_TAG_RE, '').trim())
      .filter(text => text.length > 0)
      .map(text => ({ text, time: null }));
    syncCursor = 0;
    renderSyncList();
  }

  function renderSyncList(){
    lyricsSyncList.innerHTML = syncLines.map((l, i) => `
      <div class="lyrics-sync-line${l.time != null ? ' tagged' : ''}${i === syncCursor ? ' current' : ''}" data-i="${i}">
        <span class="lyrics-sync-line-time">${l.time != null ? formatTime(l.time) : '--:--'}</span>
        <span class="lyrics-sync-line-text">${escapeHtml(l.text)}</span>
      </div>
    `).join('');
    const currentEl = lyricsSyncList.querySelector('.lyrics-sync-line.current');
    if (currentEl) currentEl.scrollIntoView({ block: 'nearest' });
  }

  function tagCurrentLine(){
    if (syncCursor >= syncLines.length) return;
    syncLines[syncCursor].time = getCurrentTime();
    syncCursor++;
    renderSyncList();
    if (syncCursor >= syncLines.length) commitSyncToTextarea();
  }

  function commitSyncToTextarea(){
    lyricsTextarea.value = syncLines.map(l => `[${l.time != null ? formatLrcTime(l.time) : '00:00.00'}]${l.text}`).join('\n');
  }

  lyricsTagBtn.addEventListener('click', tagCurrentLine);
  lyricsSyncRestart.addEventListener('click', () => {
    syncLines.forEach(l => { l.time = null; });
    syncCursor = 0;
    renderSyncList();
  });
  lyricsSyncPlayBtn.addEventListener('click', () => playBtn.click());

  lyricsSaveBtn.addEventListener('click', () => {
    if (lyricsEditTrackId == null) return;
    const track = playlist.find(t => t.id === lyricsEditTrackId);
    if (!track) return;
    track.lyrics = lyricsTextarea.value.trim() || null;
    dbPut(track);
    if (currentIndex !== -1 && playlist[currentIndex].id === track.id && lyricsPanelOpen) renderLyricsPanel();
    scheduleRender(searchInput.value);
    closeLyricsEditor();
  });

  lyricsClearBtn.addEventListener('click', () => {
    if (lyricsEditTrackId == null) return;
    const track = playlist.find(t => t.id === lyricsEditTrackId);
    if (!track) return;
    if (track.lyrics && !confirm('Clear lyrics for this song?')) return;
    track.lyrics = null;
    dbPut(track);
    lyricsTextarea.value = '';
    if (currentIndex !== -1 && playlist[currentIndex].id === track.id && lyricsPanelOpen) renderLyricsPanel();
    scheduleRender(searchInput.value);
  });

  // ---------- Drag-to-reorder within a playlist (pointer events: works for mouse + touch) ----------
  function setupReorderHandle(handle, el, container, mode, trackId, activePlaylist){
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const pointerId = e.pointerId;
      try{ handle.setPointerCapture(pointerId); }catch(err){}
      el.classList.add('dragging');

      let indicator = null;
      if (mode === 'list' || mode === 'table'){
        indicator = document.createElement('div');
        indicator.className = 'reorder-line';
        container.appendChild(indicator);
      }

      let currentTarget = null;
      let currentPos = null; // 'top' | 'bottom', list mode only
      let moved = false;
      let rafId = null;
      let lastEvent = null;

      function clearHighlights(){
        container.querySelectorAll('.drag-over').forEach(n => n.classList.remove('drag-over'));
        if (indicator) indicator.classList.remove('visible');
      }

      function positionIndicator(itemEl, pos){
        if (!indicator) return;
        const containerRect = container.getBoundingClientRect();
        const itemRect = itemEl.getBoundingClientRect();
        const y = (pos === 'top' ? itemRect.top : itemRect.bottom) - containerRect.top + container.scrollTop;
        indicator.style.transform = `translateY(${y}px)`;
        indicator.classList.add('visible');
      }

      function itemFromPoint(x, y){
        const under = document.elementFromPoint(x, y);
        if (!under) return null;
        const sel = mode === 'list' ? '.track-item' : (mode === 'table' ? '.playlist-track-row' : '.card');
        const found = under.closest(sel);
        return (found && container.contains(found)) ? found : null;
      }

      function processMove(ev){
        const itemEl = itemFromPoint(ev.clientX, ev.clientY);
        if (itemEl && itemEl !== el){
          currentTarget = itemEl;
          if (mode === 'list' || mode === 'table'){
            const rect = itemEl.getBoundingClientRect();
            const isTop = ev.clientY < rect.top + rect.height / 2;
            currentPos = isTop ? 'top' : 'bottom';
            positionIndicator(itemEl, currentPos);
          } else {
            container.querySelectorAll('.drag-over').forEach(n => { if (n !== itemEl) n.classList.remove('drag-over'); });
            itemEl.classList.add('drag-over');
          }
        } else {
          currentTarget = null;
          clearHighlights();
        }
      }

      function onMove(ev){
        moved = true;
        lastEvent = ev;
        if (rafId === null){
          rafId = requestAnimationFrame(() => {
            rafId = null;
            if (lastEvent) processMove(lastEvent);
          });
        }
      }

      function onUp(){
        try{ handle.releasePointerCapture(pointerId); }catch(err){}
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onCancel);
        if (rafId !== null) cancelAnimationFrame(rafId);
        el.classList.remove('dragging');
        clearHighlights();
        if (indicator) indicator.remove();

        if (moved && currentTarget){
          const toId = parseInt(currentTarget.dataset.trackId, 10);
          if (toId !== trackId){
            const pl = activePlaylist;
            const fromIdx = pl.trackIds.indexOf(trackId);
            let toIdx = pl.trackIds.indexOf(toId);
            if (fromIdx !== -1 && toIdx !== -1){
              pl.trackIds.splice(fromIdx, 1);
              toIdx = pl.trackIds.indexOf(toId);
              let insertAt = toIdx;
              if ((mode === 'list' || mode === 'table') && currentPos === 'bottom') insertAt = toIdx + 1;
              pl.trackIds.splice(insertAt, 0, trackId);
              pl.sortByAlbumArtist = false;
              dbPutPlaylist(pl);
              if (currentView.type === 'playlist' && currentView.id === pl.id){
                queueIds = pl.trackIds.slice();
                activeQueueIds = pl.trackIds.slice();
              } else if (activeQueueIds) activeQueueIds = pl.trackIds.slice();
              scheduleRender(searchInput.value);
            }
          }
        }
      }
      function onCancel(){ onUp(); }

      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onCancel);
    });
  }

  function deleteTrack(id){
    const index = playlist.findIndex(t => t.id === id);
    if (index === -1) return;
    const track = playlist[index];
    if (!confirm(`Delete "${track.title}" from your library? This cannot be undone.`)) return;

    const wasCurrent = index === currentIndex;
    if (wasCurrent) stopEverything();
    if (lyricsEditTrackId === id) closeLyricsEditor();

    try{ URL.revokeObjectURL(track.url); }catch(e){}
    playlist.splice(index, 1);
    dbDeleteTrack(id);

    playlists.forEach(pl => {
      if (pl.trackIds.includes(id)){
        pl.trackIds = pl.trackIds.filter(tid => tid !== id);
        dbPutPlaylist(pl);
      }
    });

    if (wasCurrent || playlist.length === 0){
      currentIndex = -1;
      npTitle.textContent = 'Nothing playing';
      npSub.textContent = '—';
      stageTitle.textContent = 'Nothing playing';
      stageSub.textContent = 'Pick a track from your shelf below';
      stageBadge.style.display = 'none';
      stageVisual.classList.remove('has-video');
      updateNowPlayingArt(null);
      stagePanel.classList.remove('has-video');
      mediaEl.controls = false;
      videoPipBtn.style.display = 'none';
      updateLyricsToggleVisibility();
      if (lyricsPanelOpen) renderLyricsPanel();
    } else if (index < currentIndex){
      currentIndex -= 1;
    }

    scheduleRender(searchInput.value);
  }

  function renameTrack(id, newTitle){
    const track = playlist.find(t => t.id === id);
    if (!track) return;
    const trimmed = (newTitle || '').trim();
    if (!trimmed || trimmed === track.title) return;
    track.title = trimmed;
    dbPut(track);
    if (currentIndex !== -1 && playlist[currentIndex].id === id){
      updateNowPlayingText(track, currentIndex);
    }
    scheduleRender(searchInput.value);
  }

  function startInlineRename(titleEl, track){
    if (titleEl.querySelector('input')) return;
    const original = track.title;
    titleEl.textContent = '';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'rename-input';
    input.value = original;
    input.maxLength = 200;
    titleEl.appendChild(input);
    input.focus();
    input.select();

    let settled = false;
    function commit(){
      if (settled) return;
      settled = true;
      renameTrack(track.id, input.value);
    }
    function cancel(){
      if (settled) return;
      settled = true;
      scheduleRender(searchInput.value);
    }
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter'){ e.preventDefault(); input.blur(); commit(); }
      else if (e.key === 'Escape'){ e.preventDefault(); cancel(); }
    });
    input.addEventListener('blur', commit);
  }


  // ---------- Smart features ----------
  function openStats(){
    if (typeof window.openSleeveStatistics === 'function') window.openSleeveStatistics();
    else { renderStats(); openDrawer(); document.getElementById('settingsStatsSection')?.scrollIntoView({ block:'start' }); }
  }
  document.getElementById('navStats')?.addEventListener('click', openStats);
  function closeStats(){document.getElementById('statsOverlay').classList.remove('open');}
  document.getElementById('statsClose')?.addEventListener('click',closeStats);
  document.getElementById('statsOverlay').addEventListener('click',e=>{if(e.target.id==='statsOverlay')closeStats();});
  function renderStats(){
    const tracks=playlist.filter(t=>t.kind!=='video'), artists=new Set(tracks.map(t=>t.artist||'Unknown Artist')), albums=new Set(tracks.map(t=>t.album||'Unknown Album'));
    const totalPlays=tracks.reduce((n,t)=>n+(t.playCount||0),0), totalDuration=tracks.reduce((n,t)=>n+(Number(t.duration)||0),0);
    const fmt=s=>{const h=Math.floor(s/3600),m=Math.floor((s%3600)/60);return h?`${h}h ${m}m`:`${m}m`};
    document.getElementById('statsGrid').innerHTML=[['Songs',tracks.length],['Artists',artists.size],['Albums',albums.size],['Total plays',totalPlays],['Known runtime',fmt(totalDuration)]].map(x=>`<div class="stat-card"><div class="stat-label">${x[0]}</div><div class="stat-value">${x[1]}</div></div>`).join('');
    const topPlayed=sortedByPlayed(tracks).filter(t=>(t.playCount||0)>0).slice(0,8), topArtists=[...artists].map(a=>({a,n:tracks.filter(t=>(t.artist||'Unknown Artist')===a).reduce((x,t)=>x+(t.playCount||0),0)})).sort((a,b)=>b.n-a.n).slice(0,8);
    const tasteProfile = window.SleeveTasteAnalysis ? window.SleeveTasteAnalysis.analyze(tracks) : null;
    const tasteProfileHtml = tasteProfile ? renderTasteProfileSections(tasteProfile) : '';
    document.getElementById('statsLists').innerHTML=`<div><h4>Most played songs</h4>${topPlayed.length?topPlayed.map(t=>`<div class="stats-list-row"><span>${escapeHtml(t.title)}</span><span>${t.playCount||0}</span></div>`).join(''):'<div class="stats-list-row"><span>Play something to build history.</span><span>—</span></div>'}</div><div><h4>Most played artists</h4>${topArtists.length?topArtists.map(x=>`<div class="stats-list-row"><span>${escapeHtml(x.a)}</span><span>${x.n}</span></div>`).join(''):'<div class="stats-list-row"><span>No play history yet.</span><span>—</span></div>'}</div>` + tasteProfileHtml;
    const settingsStatsGrid = document.getElementById('settingsStatsGrid');
    const settingsStatsLists = document.getElementById('settingsStatsLists');
    if (settingsStatsGrid) settingsStatsGrid.innerHTML = document.getElementById('statsGrid').innerHTML;
    if (settingsStatsLists) {
      const historySection = (title, list, value, empty) => `<div><h4>${title}</h4>${list.length ? list.slice(0, 8).map(t => `<div class="stats-list-row"><span>${escapeHtml(t.title)}</span><span>${value(t)}</span></div>`).join('') : `<div class="stats-list-row"><span>${empty}</span><span>—</span></div>`}</div>`;
      settingsStatsLists.innerHTML =
        historySection('Recently played', sortedByRecent(tracks.filter(t => t.lastPlayedAt)), t => formatRelativeTime(t.lastPlayedAt), 'Nothing has been played yet.') +
        historySection('Most played', sortedByPlayed(tracks.filter(t => (t.playCount || 0) > 0)), t => `${t.playCount || 0} plays`, 'Nothing has been played yet.') +
        historySection('Never played', tracks.filter(t => (t.playCount || 0) === 0).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)), () => 'never', 'Every song has been played.') +
        historySection('Recently added', sortedByAdded(tracks), t => formatRelativeTime(t.addedAt), 'No songs have been added yet.') + tasteProfileHtml;
    }
  }

  function renderTasteProfileSections(profile){
    const basis = profile.rankingBasis === 'plays' ? 'Ranked by total plays' : 'No play history yet — ranked by number of tracks';
    const rows = (items) => items.length
      ? items.map(item => '<div class="stats-list-row"><span>' + escapeHtml(item.name) + '</span><span>' + item.sharePercent + '% · ' + item.trackCount + ' tracks</span></div>').join('')
      : '<div class="stats-list-row"><span>No tagged data available.</span><span>—</span></div>';
    const coverage = profile.metadataCoverage;
    return '<div class="taste-profile-stats"><h4>Music taste profile</h4>' +
      '<div class="stats-list-row"><span>' + basis + '</span><span>' + profile.totalPlays + ' plays</span></div>' +
      '<h4>Top genres</h4>' + rows(profile.genres) +
      '<h4>Top artists</h4>' + rows(profile.artists) +
      '<h4>Library signals</h4>' +
      '<div class="stats-list-row"><span>Genre tags</span><span>' + coverage.genreTaggedTrackCount + '/' + profile.trackCount + ' · ' + coverage.genrePercent + '%</span></div>' +
      '<div class="stats-list-row"><span>Artist tags</span><span>' + coverage.artistTaggedTrackCount + '/' + profile.trackCount + ' · ' + coverage.artistPercent + '%</span></div>' +
      '<div class="stats-list-row"><span>Played in last ' + profile.recentWindowDays + ' days</span><span>' + profile.recentlyPlayedTrackCount + ' tracks</span></div>' +
      '<p class="stats-profile-note">Calculated from your current library. Recent activity counts tracks by their last-played date; Sleeve does not yet store a complete per-play history.</p></div>';
  }

  // ---------- Equalizer ----------
  // Evenly log-spaced frequency bands — the standard consumer graphic-EQ
  // layout. The previous bands (100/1000/8000/180/1800/2400Hz) overlapped
  // badly in the low-mid range — e.g. "Mids" and "Guitar" sat almost on
  // top of each other — while leaving real gaps elsewhere in the spectrum,
  // so two sliders could affect nearly the same frequencies.
  const EQ_GROUPS=[
    {name:'31Hz',frequency:31},{name:'45Hz',frequency:45},{name:'63Hz',frequency:63},
    {name:'90Hz',frequency:90},{name:'125Hz',frequency:125},{name:'180Hz',frequency:180},
    {name:'250Hz',frequency:250},{name:'350Hz',frequency:350},{name:'500Hz',frequency:500},
    {name:'700Hz',frequency:700},{name:'1kHz',frequency:1000},{name:'1.4k',frequency:1400},
    {name:'2kHz',frequency:2000},{name:'2.8k',frequency:2800},{name:'4kHz',frequency:4000},
    {name:'5.6k',frequency:5600},{name:'8kHz',frequency:8000},{name:'11k',frequency:11000},
    {name:'16kHz',frequency:16000}
  ];
  const EQ_PRESETS={
    flat:       Array(19).fill(0),
    bass:       [7,7,6,5,5,4,3,2,1,0,0,0,0,0,0,0,0,0,0],
    treble:     [0,0,0,0,0,0,0,0,0,0,0,1,2,3,4,5,6,7,7],
    vocal:      [-2,-2,-1,0,1,2,3,4,5,5,4,3,3,2,1,0,0,0,0],
    rock:       [5,6,5,4,4,3,2,0,-2,-2,-2,0,2,3,4,4,3,2,2],
    electronic: [7,7,6,5,3,1,-1,-2,-2,-2,-1,0,2,3,4,5,6,7,7],
    acoustic:   [2,2,1,1,1,2,3,3,2,1,0,1,2,3,3,3,2,2,2],
    piano:      [1,1,0,-1,-1,0,1,2,2,2,1,0,1,2,1,0,0,1,1],
    metal:      [5,6,5,3,1,0,-2,-3,-2,0,2,3,2,4,5,4,5,4,3]
  };
  const EQ_MIN_GAIN_DB = -12;
  const EQ_MAX_GAIN_DB = 12;
  const eqState=EQ_GROUPS.map(()=>0); let eqMaster=0; let eqFilters=[]; let mediaSourceNode=null; let eqLimiterNode=null;
  function clampEqValue(value){
    const number = Number.isFinite(value) ? Number(value) : 0;
    return Math.max(EQ_MIN_GAIN_DB, Math.min(EQ_MAX_GAIN_DB, number));
  }
  function ensureEqFilters(ctx){
    if(eqFilters.length)return;
    let prev=null;
    EQ_GROUPS.forEach((g,i)=>{
      const n=ctx.createBiquadFilter(); n.type='peaking'; n.frequency.value=g.frequency; n.Q.value=1.15; n.gain.value=clampEqValue(eqState[i]);
      if(prev)prev.connect(n); prev=n; eqFilters.push({node:n,group:i});
    });
    if(prev)prev.connect(gainNode);
  }
  function rebuildEqGain(){
    if(!audioCtx||!gainNode)return;
    ensureEqFilters(audioCtx);
    const now=audioCtx.currentTime;
    const safeEqState = eqState.map(clampEqValue);
    eqFilters.forEach(x=>{
      const nextValue = clampEqValue(safeEqState[x.group]);
      x.node.gain.cancelScheduledValues(now);
      x.node.gain.setValueAtTime(x.node.gain.value,now);
      x.node.gain.linearRampToValueAtTime(nextValue,now+0.02);
    });
    const volume=Math.max(0,Math.min(1,parseFloat(volBar.value)));
    const peakBoost=Math.max(0,...safeEqState);
    const targetGain=Math.pow(10,(eqMaster-peakBoost)/20)*volume;
    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(gainNode.gain.value,now);
    gainNode.gain.linearRampToValueAtTime(targetGain,now+0.02);
  }
  function wireFlacSource(source){
    ensureEqFilters(getCtx());
    const first=eqFilters[0]?.node; if(first)source.connect(first); else source.connect(gainNode);
  }
  function wireMediaElement(){
    try{
      ensureEqFilters(getCtx());
      if(!mediaSourceNode){mediaSourceNode=audioCtx.createMediaElementSource(mediaEl);}
      mediaSourceNode.disconnect();
      const first=eqFilters[0]?.node; if(first)mediaSourceNode.connect(first); else mediaSourceNode.connect(gainNode);
    }catch(e){}
  }
  function applyEq(){rebuildEqGain();if(currentEngine==='media')wireMediaElement();}
  function updateEqGraph(){
    const curve=document.getElementById('eqCurve'); const fill=document.getElementById('eqCurveFill'); if(!curve)return;
    const width=420; const height=145; const center=72.5;
    const logMin=Math.log10(20), logMax=Math.log10(20000);
    const positions=EQ_GROUPS.map(g=>(Math.log10(g.frequency)-logMin)/(logMax-logMin));
    const points=[];
    for(let x=0;x<=width;x+=4){
      const position=x/width; let response=0;
      EQ_GROUPS.forEach((g,i)=>{ response += eqState[i]*Math.exp(-Math.pow((position-positions[i])/0.065,2)); });
      points.push(`${x},${Math.max(7,Math.min(height-7,center-response*2.15))}`);
    }
    curve.setAttribute('points',points.join(' '));
    if(fill) fill.setAttribute('points',`0,${height} ${points.join(' ')} ${width},${height}`);
  }
  function updateEqUI(){
    document.querySelectorAll('[data-eq-index]').forEach(el=>{
      const index=Number(el.dataset.eqIndex); const v=eqState[index]; el.value=v;
      const valueEl=el.closest('.eq-band')?.querySelector('.eq-band-value');
      if(valueEl){valueEl.textContent=`${v>0?'+':''}${v} dB`;valueEl.classList.toggle('eq-band-value-boost',v>0);valueEl.classList.toggle('eq-band-value-cut',v<0);}
    });
    updateEqGraph();
  }
  function renderEqControls(){
    const grid=document.getElementById('eqGrid'); if(!grid)return;
    grid.innerHTML=EQ_GROUPS.map((g,i)=>`
      <label class="eq-band" title="${g.name} • ${g.frequency} Hz">
        <span class="eq-band-value">${eqState[i]>0?'+':''}${eqState[i]} dB</span>
        <input data-eq-index="${i}" type="range" min="${EQ_MIN_GAIN_DB}" max="${EQ_MAX_GAIN_DB}" step="1" value="${clampEqValue(eqState[i])}" aria-label="${g.name}" title="Drag to adjust; double-click to reset">
        <span class="eq-band-name">${g.name}</span>
      </label>
    `).join('');
    grid.querySelectorAll('[data-eq-index]').forEach(el=>{
      el.addEventListener('input',()=>{
        eqState[Number(el.dataset.eqIndex)]=clampEqValue(parseFloat(el.value)); document.getElementById('eqPreset').value='custom'; applyEq(); updateEqUI(); saveEqState();
      });
      el.addEventListener('dblclick',()=>{
        eqState[Number(el.dataset.eqIndex)]=0; document.getElementById('eqPreset').value='custom'; applyEq(); updateEqUI(); saveEqState();
      });
    });
    document.getElementById('eqPreset').value=eqPresetName(); updateEqUI();
  }
  function saveEqState(){try{localStorage.setItem('sleeveEq',JSON.stringify({eqState}));}catch(e){}}
  function loadEqState(){try{const x=JSON.parse(localStorage.getItem('sleeveEq')||'null');if(x&&Array.isArray(x.eqState)){x.eqState.slice(0,EQ_GROUPS.length).forEach((v,i)=>{eqState[i]=clampEqValue(Number(v)||0);});}}catch(e){}}
  function eqPresetName(){return Object.keys(EQ_PRESETS).find(name=>EQ_PRESETS[name].every((value,i)=>value===clampEqValue(eqState[i])))||'custom';}
  function setEqPreset(name){
    if(name==='custom'){updateEqUI();return;}
    const p=EQ_PRESETS[name]||EQ_PRESETS.flat; p.forEach((v,i)=>eqState[i]=clampEqValue(v));
    document.getElementById('eqPreset').value=name; applyEq();updateEqUI();saveEqState();
  }
  const eqOverlay=document.getElementById('eqOverlay'); const eqTrigger=document.getElementById('eqTrigger');
  function openEq(){eqOverlay.classList.add('open');eqTrigger.classList.add('active');eqTrigger.setAttribute('aria-expanded','true');updateEqUI();}
  function closeEq(){eqOverlay.classList.remove('open');eqTrigger.classList.remove('active');eqTrigger.setAttribute('aria-expanded','false');}
  eqTrigger.addEventListener('click',()=>eqOverlay.classList.contains('open')?closeEq():openEq());
  document.getElementById('eqClose').addEventListener('click',closeEq);
  document.addEventListener('pointerdown',e=>{if(eqOverlay.classList.contains('open')&&!eqOverlay.contains(e.target)&&!eqTrigger.contains(e.target))closeEq();});
  document.getElementById('eqPreset').addEventListener('change',e=>setEqPreset(e.target.value));
  document.getElementById('eqReset').addEventListener('click',()=>setEqPreset('flat'));
  loadEqState(); renderEqControls();
