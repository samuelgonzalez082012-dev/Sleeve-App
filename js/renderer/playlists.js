/*
 * Queue and playlists.
 *
 * - Favorites, queue, shuffle and recents
 * - Playlists and smart playlists
 * - Amazon Music style home page
 */

  // ---------- Favorites, queue, shuffle & recents ----------
  function currentViewTrackIds(){
    if (currentView.type === 'playlist'){
      const pl = playlists.find(p => p.id === currentView.id);
      return pl ? pl.trackIds.slice() : [];
    }
    if (currentView.type === 'album'){
      return playlist.filter(t => t.kind !== 'video'
        && ((t.artist || '').trim() || 'Unknown Artist') === currentView.artist
        && ((t.album || '').trim() || 'Unknown Album') === currentView.album)
        .sort((a,b) => settings.albumTrackOrder
          ? (a.trackNum || Number.MAX_SAFE_INTEGER) - (b.trackNum || Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title)
          : playlist.indexOf(a) - playlist.indexOf(b)).map(t => t.id);
    }
    if (currentView.type === 'browseGroup'){
      return playlist.filter(t => t.kind !== 'video' && (currentView.mode === 'year'
        ? ((t.year || '').toString().trim() || 'Unknown Year')
        : ((t.genre || '').trim() || 'Unknown Genre')) === currentView.value).map(t => t.id);
    }
    return playlist.map(t => t.id);
  }

  function getQueueIds(){
    queueIds = queueIds.filter(id => playlist.some(t => t.id === id));
    return queueIds;
  }

  // "Add to queue" — this is the one thing that should NOT get wiped out
  // when you click a track in a different playlist/album/group. It goes
  // into a separate manual queue that getQueueOrder() splices in right
  // after whatever's currently playing, and it sticks around until it's
  // actually been played.
  function queueTrack(id, mode='end'){
    if (!playlist.some(t => t.id === id)) return;
    manualQueueIds = manualQueueIds.filter(qid => qid !== id);
    if (mode === 'next') manualQueueIds.unshift(id);
    else manualQueueIds.push(id);
    renderQueue();
  }

  function removeFromQueue(id){
    manualQueueIds = manualQueueIds.filter(qid => qid !== id);
    queueIds = queueIds.filter(qid => qid !== id);
    renderQueue();
  }

  function shuffleArray(arr){
    for (let i = arr.length - 1; i > 0; i--){
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function setShuffle(on){
    const next = !!on;
    if (next && !shuffleEnabled && queueIds.length > 1){
      const currentId = currentIndex >= 0 ? playlist[currentIndex].id : null;
      const rest = queueIds.filter(id => id !== currentId);
      queueIds = currentId ? [currentId, ...shuffleArray(rest)] : shuffleArray(queueIds.slice());
    }
    shuffleEnabled = next;
    const btn = document.getElementById('shuffleBtn');
    if (btn){ btn.classList.toggle('active', shuffleEnabled); btn.title = shuffleEnabled ? 'Shuffle on' : 'Shuffle off'; }
    renderQueue();
  }

  function setRepeat(mode){
    repeatMode = ['off','all','one'].includes(mode) ? mode : 'off';
    const btn = document.getElementById('repeatBtn');
    if (!btn) return;
    btn.classList.toggle('active', repeatMode !== 'off');
    btn.textContent = repeatMode === 'one' ? '↻1' : '↻';
    btn.title = repeatMode === 'off' ? 'Repeat off' : repeatMode === 'all' ? 'Repeat all' : 'Repeat one';
  }

  function getEffectiveQueueIds(){
    let ids = getQueueIds();
    if (ids.length > 0) return ids.slice();
    ids = currentViewTrackIds();
    return ids.length ? ids : playlist.map(t => t.id);
  }

  function renderQueue(){
    const list = document.getElementById('queueList');
    if (!list) return;
    const manualIds = manualQueueIds.filter(id => playlist.some(t => t.id === id));
    const contextIds = queueIds.filter(id => playlist.some(t => t.id === id));
    list.innerHTML = '';
    if (!manualIds.length && !contextIds.length){ list.innerHTML = '<div class="queue-empty">Nothing queued yet.<br>Add tracks with the <b>+</b> queue button, or start playing a view.</div>'; return; }

    function buildRow(id, isManual){
      const t = playlist.find(x => x.id === id);
      if (!t) return null;
      const row = document.createElement('div');
      row.className = 'queue-row' + (currentIndex !== -1 && playlist[currentIndex].id === id ? ' active' : '');
      row.draggable = true;
      row.dataset.trackId = id;
      const art = t.thumbUrl ? `<img src="${t.thumbUrl}" loading="lazy" decoding="async" alt="">` : iconFor(t.kind);
      row.innerHTML = `<div class="queue-grip">☷</div><div class="queue-row-art">${art}</div><div class="queue-row-meta"><div class="queue-row-title">${escapeHtml(t.title)}</div><div class="queue-row-sub">${escapeHtml(t.artist || (t.kind === 'video' ? 'Video' : 'Unknown Artist'))}</div></div><button class="queue-remove" type="button" title="Remove from queue">×</button>`;
      row.addEventListener('click', e => {
        if (e.target.closest('.queue-remove')) return;
        const idx2 = playlist.findIndex(x => x.id === id);
        if (idx2 !== -1) playTrackAt(idx2, true);
      });
      row.querySelector('.queue-remove').addEventListener('click', e => { e.stopPropagation(); removeFromQueue(id); });
      row.addEventListener('dragstart', () => row.classList.add('dragging'));
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', e => e.preventDefault());
      row.addEventListener('drop', e => {
        e.preventDefault();
        const fromId = parseInt(document.querySelector('.queue-row.dragging')?.dataset.trackId || '', 10);
        const toId = id;
        if (!Number.isFinite(fromId) || fromId === toId) return;
        // Keep drag-reordering within whichever list (manual/context) the row belongs to.
        const arr = isManual ? manualQueueIds : queueIds;
        const from = arr.indexOf(fromId), to = arr.indexOf(toId);
        if (from === -1 || to === -1) return;
        arr.splice(from,1); arr.splice(to,0,fromId); renderQueue();
      });
      return row;
    }

    if (manualIds.length){
      const label = document.createElement('div');
      label.className = 'queue-section-label';
      label.textContent = 'Up next';
      list.appendChild(label);
      manualIds.forEach(id => { const row = buildRow(id, true); if (row) list.appendChild(row); });
    }
    if (contextIds.length){
      if (manualIds.length){
        const label = document.createElement('div');
        label.className = 'queue-section-label';
        label.textContent = 'Playing from this list';
        list.appendChild(label);
      }
      contextIds.forEach(id => { const row = buildRow(id, false); if (row) list.appendChild(row); });
    }
  }

  function openQueue(){ document.getElementById('queuePanel')?.classList.add('open'); renderQueue(); }
  function closeQueue(){ document.getElementById('queuePanel')?.classList.remove('open'); }

  function markPlayed(track){
    if (!track || track._playMarkedForSession) return;
    track._playMarkedForSession = true;
    const startedAt = Date.now();
    track.playCount = (track.playCount || 0) + 1;
    track.lastPlayedAt = startedAt;
    track.playHistory = Array.isArray(track.playHistory) ? track.playHistory : [];
    const event = {
      id: 'play-' + startedAt + '-' + String(track.id),
      trackId: track.id,
      title: track.title || 'Untitled',
      artist: track.artist || 'Unknown Artist',
      album: track.album || 'Unknown Album',
      genre: track.genre || 'Unknown Genre',
      playlistId: currentView && currentView.type === 'playlist' ? currentView.id : null,
      playlistName: currentView && currentView.type === 'playlist' ? (playlists.find(item => item.id === currentView.id)?.name || null) : null,
      year: track.year || null,
      duration: Number(track.duration) || 0,
      startedAt,
      listenedSeconds: 0,
      completed: false
    };
    track.playHistory.push(event);
    if (track.playHistory.length > 500) track.playHistory = track.playHistory.slice(-500);
    track._activePlayHistoryId = event.id;
    if (!track.remoteNetworkTrack) dbPut(track);
    if (typeof refreshStatisticsIfOpen === 'function') refreshStatisticsIfOpen();
  }

  // ---------- Playlists ----------

  // In-app replacement for window.prompt(), which Electron's renderer
  // does not implement (it just returns null instantly).
  function showPrompt(title, defaultValue){
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal-box">
          <h3>${escapeHtml(title)}</h3>
          <input class="modal-input" type="text" maxlength="200">
          <div class="modal-actions">
            <button class="modal-btn" type="button" data-action="cancel">Cancel</button>
            <button class="modal-btn modal-btn-primary" type="button" data-action="ok">OK</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      const input = overlay.querySelector('.modal-input');
      input.value = defaultValue || '';
      input.focus();
      input.select();

      let settled = false;
      function finish(value){
        if (settled) return;
        settled = true;
        overlay.remove();
        document.removeEventListener('keydown', onKeydown, true);
        resolve(value);
      }
      function onKeydown(e){
        e.stopPropagation();
        if (e.key === 'Enter'){ e.preventDefault(); finish(input.value); }
        else if (e.key === 'Escape'){ e.preventDefault(); finish(null); }
      }
      overlay.addEventListener('mousedown', (e) => {
        if (e.target === overlay) finish(null);
      });
      overlay.querySelector('[data-action="cancel"]').addEventListener('click', () => finish(null));
      overlay.querySelector('[data-action="ok"]').addEventListener('click', () => finish(input.value));
      document.addEventListener('keydown', onKeydown, true);
    });
  }

  navHome.addEventListener('click', () => {
    currentView = { type: 'home' };
    scheduleRender(searchInput.value);
  });

  document.getElementById('shuffleBtn').addEventListener('click', () => { setShuffle(!shuffleEnabled); });
  document.getElementById('repeatBtn').addEventListener('click', () => {
    setRepeat(repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off');
  });
  document.getElementById('playerQueueBtn').addEventListener('click', openQueue);
  document.getElementById('queueCloseBtn').addEventListener('click', closeQueue);
  document.getElementById('queueClearBtn').addEventListener('click', () => { queueIds = []; manualQueueIds = []; renderQueue(); });
  document.getElementById('queueShuffleBtn').addEventListener('click', () => { queueIds = shuffleArray(getQueueIds()); setShuffle(true); renderQueue(); });
  document.addEventListener('click', e => {
    const panel = document.getElementById('queuePanel');
    if (!panel || !panel.classList.contains('open')) return;
    if (panel.contains(e.target) || e.target.closest('#playerQueueBtn')) return;
    if (e.target.closest('.queue-panel')) return;
    // Keep the panel open for normal app interaction; Esc or the close button dismisses it.
  });

  navArtists.addEventListener('click', () => {
    currentView = { type: 'artists' };
    scheduleRender(searchInput.value);
  });

  navBrowse.addEventListener('click', () => {
    currentView = { type: 'browse', mode: (currentView.mode === 'genre' ? 'genre' : 'year') };
    scheduleRender(searchInput.value);
  });

  browseSwitchYear.addEventListener('click', () => {
    currentView = { type: 'browse', mode: 'year' };
    scheduleRender(searchInput.value);
  });

  browseSwitchGenre.addEventListener('click', () => {
    currentView = { type: 'browse', mode: 'genre' };
    scheduleRender(searchInput.value);
  });

  newMusicPlaylistBtn.addEventListener('click', async () => {
    const pl = await promptNewPlaylist('music');
    if (pl) scheduleRender(searchInput.value);
  });
  newVideoPlaylistBtn.addEventListener('click', async () => {
    const pl = await promptNewPlaylist('video');
    if (pl) scheduleRender(searchInput.value);
  });

  // Smart/generated playlists: turns "most played", "least played", etc.
  // into a real, ordinary playlist (pinnable, renameable, deletable, just
  // like one you built by hand) instead of a rotating home-page shelf.
  const SMART_PLAYLIST_CRITERIA = [
    { key: 'mostPlayed', title: 'Most Played', sub: 'Your heaviest rotation, in one place' },
    { key: 'leastPlayed', title: 'Least Played', sub: "Songs you own but rarely reach for" },
    { key: 'recentlyAdded', title: 'Recently Added', sub: 'Newest additions to your library' },
    { key: 'random', title: 'Random Mix', sub: 'A shuffled grab-bag for a change of pace' },
    { key: 'yourTaste', title: 'Your Taste Mix', sub: 'A mix built from the genres and artists you already listen to' },
  ];
  const SMART_PLAYLIST_SIZE = 25;

  function showGeneratePlaylistChooser(){
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal-box modal-box-wide">
          <h3>What should this playlist be based on?</h3>
          <div class="modal-option-list">
            ${SMART_PLAYLIST_CRITERIA.map(c => `
              <button class="modal-option-btn" type="button" data-key="${c.key}">
                <span class="modal-option-title">${escapeHtml(c.title)}</span>
                <span class="modal-option-sub">${escapeHtml(c.sub)}</span>
              </button>
            `).join('')}
          </div>
          <div class="modal-actions">
            <button class="modal-btn" type="button" data-action="cancel">Cancel</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      let settled = false;
      function finish(value){
        if (settled) return;
        settled = true;
        overlay.remove();
        document.removeEventListener('keydown', onKeydown, true);
        resolve(value);
      }
      function onKeydown(e){
        e.stopPropagation();
        if (e.key === 'Escape'){ e.preventDefault(); finish(null); }
      }
      overlay.addEventListener('mousedown', (e) => {
        if (e.target === overlay) finish(null);
      });
      overlay.querySelector('[data-action="cancel"]').addEventListener('click', () => finish(null));
      overlay.querySelectorAll('.modal-option-btn').forEach(btn => {
        btn.addEventListener('click', () => finish(btn.dataset.key));
      });
      document.addEventListener('keydown', onKeydown, true);
    });
  }

  function pickTracksForCriterion(criterion){
    const musicTracks = playlist.filter(t => t.kind !== 'video');
    switch (criterion){
      case 'mostPlayed':
        return musicTracks
          .filter(t => (t.playCount || 0) > 0)
          .sort((a, b) => (b.playCount || 0) - (a.playCount || 0))
          .slice(0, SMART_PLAYLIST_SIZE);
      case 'leastPlayed':
        return musicTracks
          .slice()
          .sort((a, b) => (a.playCount || 0) - (b.playCount || 0))
          .slice(0, SMART_PLAYLIST_SIZE);
      case 'recentlyAdded':
        return sortedByAdded(musicTracks).slice(0, SMART_PLAYLIST_SIZE);
      case 'random':
        return shuffleArray(musicTracks.slice()).slice(0, SMART_PLAYLIST_SIZE);
      case 'yourTaste': {
        const profile = window.SleeveTasteAnalysis ? window.SleeveTasteAnalysis.analyze(musicTracks) : null;
        const previousTasteTrackIds = playlists
          .filter(pl => /^Your Taste Mix Mix(?: \d+)?$/.test(pl.name || ''))
          .flatMap(pl => Array.isArray(pl.trackIds) ? pl.trackIds : []);
        return window.SleeveTasteAnalysis ? window.SleeveTasteAnalysis.buildTasteMixTracks(musicTracks, profile, SMART_PLAYLIST_SIZE, { previousTrackIds: previousTasteTrackIds }) : [];
      }
      default:
        return [];
    }
  }

  function uniquePlaylistName(baseName){
    if (!playlists.some(p => p.name === baseName)) return baseName;
    let n = 2;
    while (playlists.some(p => p.name === `${baseName} ${n}`)) n++;
    return `${baseName} ${n}`;
  }

  async function generateSmartPlaylist(){
    const criterion = await showGeneratePlaylistChooser();
    if (!criterion) return null;

    const meta = SMART_PLAYLIST_CRITERIA.find(c => c.key === criterion);
    let picked = pickTracksForCriterion(criterion);
    let externalTracks = [];

    if (criterion === 'yourTaste') {
      const musicTracks = playlist.filter(track => track && track.kind !== 'video');
      const profile = window.SleeveTasteAnalysis
        ? window.SleeveTasteAnalysis.analyze(musicTracks) : null;
      if (profile && window.electronAPI && typeof window.electronAPI.findMusicTasteRecommendations === 'function') {
        try {
          const discovery = await window.electronAPI.findMusicTasteRecommendations({
            genres: (profile.genres || []).slice(0, 3).map(item => ({ name: item.name, sharePercent: item.sharePercent })),
            artists: (profile.artists || []).slice(0, 5).map(item => ({ name: item.name, sharePercent: item.sharePercent }))
          });
          externalTracks = Array.isArray(discovery && discovery.tracks) ? discovery.tracks : [];
        } catch (error) {
          console.warn('[Sleeve Taste Mix] Discovery lookup failed:', error);
        }
      }
      if (!picked.length && !externalTracks.length) {
        alert("Sleeve couldn't build a Taste Mix yet. Add some music and play a few songs so Sleeve can learn your artist and genre preferences, then try again.");
        return null;
      }
    } else if (!picked.length) {
      alert("There isn't enough listening history yet to build that playlist.");
      return null;
    }

    const pl = {
      id: nextPlaylistId++,
      name: uniquePlaylistName(`${meta.title} Mix`),
      type: 'music',
      trackIds: picked.map(t => t.id),
      externalTracks: externalTracks.slice(0, Math.max(0, SMART_PLAYLIST_SIZE - picked.length))
    };
    playlists.push(pl);
    dbPutPlaylist(pl);
    scheduleRender(searchInput.value);
    return pl;
  }

  document.getElementById('generateSmartPlaylistBtn').addEventListener('click', generateSmartPlaylist);

  async function promptNewPlaylist(type, prefillTrackId){
    if (typeof type !== 'string'){
      prefillTrackId = type;
      type = 'music';
    }
    const name = await showPrompt(`${type === 'video' ? 'Video' : 'Music'} playlist name:`, '');
    if (!name || !name.trim()) return null;
    const pl = { id: nextPlaylistId++, name: name.trim(), type, trackIds: prefillTrackId != null ? [prefillTrackId] : [] };
    playlists.push(pl);
    dbPutPlaylist(pl);
    return pl;
  }

  function togglePlaylistTrack(playlistId, trackId, add){
    const pl = playlists.find(p => p.id === playlistId);
    const track = playlist.find(item => item.id === trackId);
    if (!pl) return;
    if (track && (pl.type || 'music') !== (track.kind === 'video' ? 'video' : 'music')) return;
    if (add){
      if (!pl.trackIds.includes(trackId)) pl.trackIds.push(trackId);
    } else {
      pl.trackIds = pl.trackIds.filter(id => id !== trackId);
    }
    dbPutPlaylist(pl);
    scheduleRender(searchInput.value);
  }

  // Shift-click track selection. Selection is shared across cards and detailed rows.
  const selectedTrackIds = new Set();
  let selectionAnchorTrackId = null;
  let selectionBar = null;
  let selectedPlaylistMenu = null;
  let selectedPlaylistMenuDismiss = null;

  function clearTrackSelection(){
    selectedTrackIds.clear();
    selectionAnchorTrackId = null;
    renderTrackSelection();
  }

  function renderTrackSelection(){
    document.querySelectorAll('[data-track-id]').forEach(element => {
      const id = Number(element.dataset.trackId);
      element.classList.toggle('track-selected', selectedTrackIds.has(id));
      element.setAttribute('aria-selected', selectedTrackIds.has(id) ? 'true' : 'false');
    });
    if (!selectionBar){
      selectionBar = document.createElement('div');
      selectionBar.className = 'track-selection-bar';
      selectionBar.innerHTML = '<span class="track-selection-count"></span><button class="track-selection-add" type="button">Add to playlist</button><button class="track-selection-edit" type="button">Edit details</button><button class="track-selection-delete" type="button">Delete selected</button><button class="track-selection-clear" type="button" aria-label="Clear selection" title="Clear selection">×</button>';
      selectionBar.querySelector('.track-selection-add').addEventListener('click', e => openSelectedTracksPlaylistMenu(e.currentTarget));
      selectionBar.querySelector('.track-selection-edit').addEventListener('click', openBatchMetadataEditor);
      selectionBar.querySelector('.track-selection-delete').addEventListener('click', deleteSelectedTracks);
      selectionBar.querySelector('.track-selection-clear').addEventListener('click', clearTrackSelection);
      document.body.appendChild(selectionBar);
    }
    selectionBar.querySelector('.track-selection-count').textContent = selectedTrackIds.size + (selectedTrackIds.size === 1 ? ' song selected' : ' songs selected');
    selectionBar.querySelector('.track-selection-edit').disabled = selectedTrackIds.size === 0;
    selectionBar.querySelector('.track-selection-delete').disabled = selectedTrackIds.size === 0;
    selectionBar.classList.toggle('visible', selectedTrackIds.size > 0);
  }


  function openBatchMetadataEditor(){
    const ids = Array.from(selectedTrackIds).filter(id => playlist.some(track => track.id === id));
    if (!ids.length) return;
    const backdrop = document.getElementById('batchMetadataBackdrop');
    document.getElementById('batchMetadataCount').textContent = String(ids.length);
    ['batchArtist', 'batchAlbum', 'batchGenre', 'batchYear'].forEach(id => { document.getElementById(id).value = ''; });
    backdrop.classList.add('open');
    document.getElementById('batchArtist').focus();
  }

  function closeBatchMetadataEditor(){
    document.getElementById('batchMetadataBackdrop').classList.remove('open');
  }

  function applyBatchMetadata(){
    const values = {
      artist: document.getElementById('batchArtist').value.trim(),
      album: document.getElementById('batchAlbum').value.trim(),
      genre: document.getElementById('batchGenre').value.trim(),
      year: document.getElementById('batchYear').value.trim()
    };
    if (values.year && !/^\d{4}$/.test(values.year)) {
      alert('Year must be exactly four digits, such as 2026.');
      document.getElementById('batchYear').focus();
      return;
    }
    const fields = Object.keys(values).filter(key => values[key]);
    if (!fields.length) { closeBatchMetadataEditor(); return; }
    let changed = 0;
    Array.from(selectedTrackIds).forEach(id => {
      const track = playlist.find(item => item.id === id);
      if (!track) return;
      track.manualMetadata = track.manualMetadata || {};
      fields.forEach(key => {
        track[key] = values[key];
        track.manualMetadata[key] = true;
      });
      dbPut(track);
      changed++;
    });
    closeBatchMetadataEditor();
    clearTrackSelection();
    scheduleRender(searchInput.value);
    if (changed) console.info('[Sleeve] Updated metadata on ' + changed + ' selected tracks.');
  }

  async function deleteSelectedTracks(){
    const ids = Array.from(selectedTrackIds).filter(id => playlist.some(track => track.id === id));
    if (!ids.length) return;
    if (!confirm('Remove ' + ids.length + ' selected ' + (ids.length === 1 ? 'song' : 'songs') + ' from your Sleeve library? The original files on disk will not be deleted.')) return;
    let removed = 0;
    for (const id of ids) {
      if (await removeTrackFromLibrary(id, { skipConfirm: true })) removed++;
    }
    clearTrackSelection();
    if (removed !== ids.length) alert('Removed ' + removed + ' of ' + ids.length + ' songs. Some could not be removed.');
  }

  document.getElementById('batchMetadataCancelBtn')?.addEventListener('click', closeBatchMetadataEditor);
  document.getElementById('batchMetadataSaveBtn')?.addEventListener('click', applyBatchMetadata);
  document.getElementById('batchMetadataBackdrop')?.addEventListener('click', event => {
    if (event.target === event.currentTarget) closeBatchMetadataEditor();
  });

  function handleTrackSelectionClick(trackId, event, row){
    if (!event || event.button !== 0) return false;
    const additive = event.ctrlKey || event.metaKey;
    if (!event.shiftKey && !additive){
      selectedTrackIds.clear();
      selectionAnchorTrackId = trackId;
      renderTrackSelection();
      return false;
    }

    event.preventDefault();
    event.stopPropagation();
    const scope = row?.closest('.album-track-table, #trackListSidebar, #cardGrid') || row?.parentElement;
    const scopeIds = scope ? Array.from(scope.querySelectorAll('[data-track-id]'))
      .map(element => Number(element.dataset.trackId)).filter(Number.isFinite) : [trackId];
    if (event.shiftKey && selectionAnchorTrackId != null){
      const start = scopeIds.indexOf(selectionAnchorTrackId);
      const end = scopeIds.indexOf(trackId);
      if (start !== -1 && end !== -1){
        const range = scopeIds.slice(Math.min(start, end), Math.max(start, end) + 1);
        if (!additive) selectedTrackIds.clear();
        range.forEach(id => selectedTrackIds.add(id));
      } else selectedTrackIds.add(trackId);
    } else if (selectedTrackIds.has(trackId)) selectedTrackIds.delete(trackId);
    else selectedTrackIds.add(trackId);
    selectionAnchorTrackId = trackId;
    renderTrackSelection();
    return true;
  }

  function closeSelectedTracksPlaylistMenu(){
    if (selectedPlaylistMenu){ selectedPlaylistMenu.remove(); selectedPlaylistMenu = null; }
    if (selectedPlaylistMenuDismiss){ document.removeEventListener('pointerdown', selectedPlaylistMenuDismiss, true); selectedPlaylistMenuDismiss = null; }
  }

  function openSelectedTracksPlaylistMenu(anchor){
    closeSelectedTracksPlaylistMenu();
    const tracks = Array.from(selectedTrackIds).map(id => playlist.find(track => track.id === id)).filter(Boolean);
    if (!tracks.length) return;
    const types = new Set(tracks.map(track => track.kind === 'video' ? 'video' : 'music'));
    const compatible = playlists.filter(pl => types.has(pl.type || 'music'));
    const menu = document.createElement('div');
    menu.className = 'playlist-menu selected-playlist-menu';
    menu.innerHTML = compatible.map(pl => '<button class="playlist-menu-new selected-playlist-option" type="button" data-pid="' + pl.id + '">Add to ' + escapeHtml(pl.name) + '</button>').join('')
      + '<button class="playlist-menu-new" type="button" data-new>+ New playlist with selection</button>';
    document.body.appendChild(menu);
    const rect = anchor.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 270)) + 'px';
    menu.style.top = Math.max(8, Math.min(rect.top - menu.offsetHeight - 8, window.innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.querySelectorAll('[data-pid]').forEach(button => button.addEventListener('click', async () => {
      const target = playlists.find(pl => pl.id === Number(button.dataset.pid));
      if (!target) return;
      const kind = target.type || 'music';
      tracks.filter(track => (track.kind === 'video' ? 'video' : 'music') === kind).forEach(track => {
        if (!target.trackIds.includes(track.id)) target.trackIds.push(track.id);
      });
      await dbPutPlaylist(target);
      closeSelectedTracksPlaylistMenu();
      clearTrackSelection();
      scheduleRender(searchInput.value);
    }));
    menu.querySelector('[data-new]').addEventListener('click', async () => {
      closeSelectedTracksPlaylistMenu();
      const kind = tracks.every(track => track.kind === 'video') ? 'video' : 'music';
      const name = await showPrompt('Playlist name:', '');
      if (!name || !name.trim()) return;
      const ids = tracks.filter(track => (track.kind === 'video' ? 'video' : 'music') === kind).map(track => track.id);
      const pl = { id: nextPlaylistId++, name: uniquePlaylistName(name.trim()), type: kind, trackIds: ids };
      playlists.push(pl);
      await dbPutPlaylist(pl);
      clearTrackSelection();
      scheduleRender(searchInput.value);
    });
    selectedPlaylistMenu = menu;
    selectedPlaylistMenuDismiss = function closeSelectedMenu(e){
      if (!selectedPlaylistMenu || selectedPlaylistMenu.contains(e.target) || e.target === anchor) return;
      closeSelectedTracksPlaylistMenu();
    };
    setTimeout(() => {
      if (selectedPlaylistMenuDismiss) document.addEventListener('pointerdown', selectedPlaylistMenuDismiss, true);
    }, 0);
  }

  let menuEl = null;
  function closePlaylistMenu(){
    if (menuEl){ menuEl.remove(); menuEl = null; }
    document.removeEventListener('mousedown', onDocClickCloseMenu, true);
  }
  function onDocClickCloseMenu(e){
    if (menuEl && !menuEl.contains(e.target)) closePlaylistMenu();
  }

  function openPlaylistMenu(trackId, anchorEl){
    closePlaylistMenu();
    const track = playlist.find(item => item.id === trackId);
    const playlistType = track && track.kind === 'video' ? 'video' : 'music';
    const compatiblePlaylists = playlists.filter(pl => (pl.type || 'music') === playlistType);
    const menu = document.createElement('div');
    menu.className = 'playlist-menu';
    const rows = compatiblePlaylists.map(pl => {
      const checked = pl.trackIds.includes(trackId);
      return `<label class="playlist-menu-item">
        <input type="checkbox" data-pid="${pl.id}" ${checked ? 'checked' : ''}>
        <span>${escapeHtml(pl.name)}</span>
      </label>`;
    }).join('');
    menu.innerHTML = `
      ${compatiblePlaylists.length ? rows : `<div class="playlist-menu-empty">No ${playlistType} playlists yet</div>`}
      <button class="playlist-menu-new" id="playlistMenuNew" type="button">+ New ${playlistType} playlist</button>
    `;
    document.body.appendChild(menu);
    const rect = anchorEl.getBoundingClientRect();
    const top = Math.min(rect.bottom + 4, window.innerHeight - 60);
    const left = Math.min(rect.left, window.innerWidth - 244);
    menu.style.top = `${top}px`;
    menu.style.left = `${Math.max(8, left)}px`;

    menu.querySelectorAll('input[type=checkbox]').forEach(cb => {
      cb.addEventListener('change', () => {
        togglePlaylistTrack(parseInt(cb.dataset.pid, 10), trackId, cb.checked);
      });
    });
    menu.querySelector('#playlistMenuNew').addEventListener('click', async () => {
      closePlaylistMenu();
      const pl = await promptNewPlaylist(playlistType, trackId);
      if (pl) scheduleRender(searchInput.value);
    });

    menuEl = menu;
    setTimeout(() => document.addEventListener('mousedown', onDocClickCloseMenu, true), 0);
  }


  let trackActionsMenu = null;
  let trackActionsDismissBound = false;
  function closeTrackActions(){
    if (trackActionsMenu){
      trackActionsMenu.remove();
      trackActionsMenu = null;
    }
    if (trackActionsDismissBound){
      document.removeEventListener('pointerdown', closeActionsOnDoc, true);
      document.removeEventListener('wheel', closeTrackActions, true);
      window.removeEventListener('resize', closeTrackActions);
      window.removeEventListener('scroll', closeTrackActions, true);
      trackActionsDismissBound = false;
    }
  }
  function openTrackActions(trackId, anchor){
    closeTrackActions();
    const t=playlist.find(x=>x.id===trackId); if(!t)return;
    const menu=document.createElement('div'); menu.className='track-actions-menu';
    menu.setAttribute('role','menu');
    menu.innerHTML = `<button class="track-actions-close" type="button" title="Close" aria-label="Close menu">×</button>`;
    const items=[
      ['Play',()=>playTrackAt(playlist.indexOf(t),true)],
      ['Play next',()=>queueTrack(t.id,'next')],
      ['Add to queue',()=>queueTrack(t.id,'end')],
      ['Add to playlist',()=>openPlaylistMenu(t.id, anchor)],
      ['Edit metadata',()=>openMetadataEditor(t.id)],
      ['Rename song',()=>startInlineRename(findTrackTitleElement(t.id),t)],
      ['Source / reveal location',()=>showTrackSource(t)],
      ['Remove from library',()=>removeTrackFromLibrary(t.id),true]
    ];
    menu.insertAdjacentHTML('beforeend', items.map((it,i)=>`<button class="track-action-item${it[2]?' danger':''}" data-i="${i}" type="button" role="menuitem">${it[0]}</button>`).join(''));
    const closeMenuBtn = menu.querySelector('.track-actions-close');
    const closeMenuNow = (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeTrackActions();
    };
    closeMenuBtn.addEventListener('pointerdown', closeMenuNow, true);
    closeMenuBtn.addEventListener('mousedown', closeMenuNow, true);
    closeMenuBtn.addEventListener('click', closeMenuNow, true);
    document.body.appendChild(menu);
    items.forEach((it,i)=>menu.querySelector(`[data-i="${i}"]`).addEventListener('click',()=>{closeTrackActions();it[1]();}));
    const rect=anchor.getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-228))+'px';
    menu.style.top=Math.max(8,Math.min(rect.bottom+4,window.innerHeight-380))+'px';
    trackActionsMenu=menu;
    trackActionsDismissBound = true;
    setTimeout(()=>document.addEventListener('pointerdown',closeActionsOnDoc,true),0);
    document.addEventListener('wheel', closeTrackActions, true);
    window.addEventListener('resize', closeTrackActions);
    window.addEventListener('scroll', closeTrackActions, true);
  }
  function closeActionsOnDoc(e){
    if(trackActionsMenu && !trackActionsMenu.contains(e.target)) closeTrackActions();
  }
  function findTrackTitleElement(trackId){
    return document.querySelector(`[data-track-id="${trackId}"] .card-title, [data-track-id="${trackId}"] .track-title`) || document.body;
  }
  function showTrackSource(t){
    const p=t.sourcePath || t.file?.webkitRelativePath || t.file?.path || t.file?.name || 'Unknown source';
    if(window.electronAPI?.showItemInFolder && t.file?.path) { window.electronAPI.showItemInFolder(t.file.path); return; }
    alert(`Source:\n${p}\n\nIn a browser, the original folder cannot be opened directly. Electron can reveal it when the app exposes a file-location API.`);
  }
  async function removeTrackFromLibrary(id, options = {}){
    const t = playlist.find(x => x.id === id);
    if (!t) return false;
    if (!options.skipConfirm && !confirm(`Remove "${t.title}" from your library?`)) return false;
    if (t.sourcePath && window.electronAPI?.libraryFolderWatchExcludePath) {
      try { await window.electronAPI.libraryFolderWatchExcludePath(t.sourcePath); } catch (error) { console.warn('Sleeve: could not save folder-sync exclusion', error); }
    }
    try {
      const deleted = await dbDeleteTrack(id);
      if (!deleted) throw new Error('Library storage is unavailable.');
    } catch (error) {
      console.warn('Sleeve: could not remove track from the library', error);
      alert('Sleeve could not remove this song from its library database. Please try again.');
      return false;
    }

    const index = playlist.indexOf(t);
    const wasCurrent = index === currentIndex;
    if (wasCurrent) stopEverything();
    else if (index < currentIndex) currentIndex -= 1;
    if (typeof lyricsEditTrackId !== 'undefined' && lyricsEditTrackId === id && typeof closeLyricsEditor === 'function') closeLyricsEditor();
    try { if (t.url && String(t.url).startsWith('blob:')) URL.revokeObjectURL(t.url); } catch (error) {}

    playlists.forEach(pl => {
      if (pl.trackIds.includes(id)) {
        pl.trackIds = pl.trackIds.filter(trackId => trackId !== id);
        dbPutPlaylist(pl);
      }
    });
    queueIds = queueIds.filter(trackId => trackId !== id);
    activeQueueIds = (activeQueueIds || []).filter(trackId => trackId !== id);
    manualQueueIds = manualQueueIds.filter(trackId => trackId !== id);
    selectedTrackIds.delete(id);
    playlist = playlist.filter(track => track.id !== id);
    if (wasCurrent) currentIndex = -1;
    renderTrackSelection();
    scheduleRender(searchInput.value);
    renderQueue();
    return true;
  }


  const playlistThumbInput=document.getElementById('playlistThumbInput');
  let playlistThumbTarget=null;
  function openPlaylistThumbPicker(pl){ playlistThumbTarget=pl; playlistThumbInput.value=''; playlistThumbInput.click(); }
  playlistThumbInput.addEventListener('change',()=>{
    const file=playlistThumbInput.files?.[0]; const pl=playlistThumbTarget; playlistThumbTarget=null; if(!file||!pl)return;
    const fr=new FileReader(); fr.onload=async()=>{pl.thumb=fr.result; await dbPutPlaylist(pl); scheduleRender(searchInput.value);}; fr.readAsDataURL(file);
  });

  function renderSpotifyAlbumList(){
    const container = document.getElementById('spotifyAlbumList');
    if (!container) return;
    if (settings.appPreset !== 'spotify' || !spotifyLibrarySidebar.classList.contains('spotify-library-albums')){
      container.innerHTML = '';
      return;
    }
    container.innerHTML = '';

    const albums = new Map();
    playlist.forEach(track => {
      if (track.kind === 'video') return;
      const artist = (track.artist || '').trim() || 'Unknown Artist';
      const name = (track.album || '').trim() || 'Unknown Album';
      const key = albumKey(artist, name);
      if (!albums.has(key)) albums.set(key, { artist, name, tracks: [] });
      albums.get(key).tracks.push(track);
    });

    Array.from(albums.values())
      .sort((a, b) => a.name.localeCompare(b.name) || a.artist.localeCompare(b.artist))
      .forEach(album => {
        const art = albumThumbs.get(albumKey(album.artist, album.name));
        const fallbackTrack = album.tracks.find(track => track.thumbUrl);
        const artUrl = art ? art.url : (fallbackTrack ? fallbackTrack.thumbUrl : '');
        const artKind = art ? art.kind : (fallbackTrack ? fallbackTrack.thumbKind : '');
        const artMarkup = !artUrl
          ? NOTE_ICON
          : (artKind === 'video'
            ? `<video src="${escapeHtml(artUrl)}" muted loop playsinline preload="metadata"></video>`
            : `<img src="${escapeHtml(artUrl)}" loading="lazy" decoding="async" alt="">`);
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'spotify-album-item'
          + (currentView.type === 'album' && currentView.artist === album.artist && currentView.album === album.name ? ' active' : '');
        item.innerHTML = `
          <span class="spotify-album-thumb">${artMarkup}</span>
          <span class="spotify-album-meta">
            <span class="spotify-album-name">${escapeHtml(album.name)}</span>
            <span class="spotify-album-artist">${escapeHtml(album.artist)} · ${album.tracks.length} track${album.tracks.length === 1 ? '' : 's'}</span>
          </span>`;
        item.addEventListener('click', () => {
          currentView = { type: 'album', artist: album.artist, album: album.name };
          scheduleRender(searchInput.value);
        });
        container.appendChild(item);
      });

    if (albums.size === 0){
      const empty = document.createElement('div');
      empty.className = 'empty-shelf';
      empty.textContent = 'No albums found yet.';
      container.appendChild(empty);
    }
  }

  function renderPlaylistList(){
    renderSpotifyAlbumList();
    navHome.classList.toggle('active', currentView.type === 'home');
    navArtists.classList.toggle('active', currentView.type === 'artists' || currentView.type === 'artistAlbums' || currentView.type === 'album');
    navBrowse.classList.toggle('active', currentView.type === 'browse' || currentView.type === 'browseGroup');
    function renderGroup(container, type){
      container.innerHTML = '';
      const group = playlists.filter(pl => (pl.type || 'music') === type);
      if (group.length === 0){
        const d = document.createElement('div');
        d.className = 'empty-shelf';
        d.textContent = `No ${type} playlists yet.`;
        container.appendChild(d);
        return;
      }
      group.forEach(pl => {
      const item = document.createElement('button');
      item.className = 'nav-item playlist-item' + (currentView.type === 'playlist' && currentView.id === pl.id ? ' active' : '');
      item.innerHTML = `
        <div class="playlist-thumb-wrap">${pl.thumb ? `<img src="${pl.thumb}" loading="lazy" decoding="async" alt="">` : (type === 'video' ? '<span>▣</span>' : '<span>♫</span>')}<button class="playlist-thumb-btn" type="button" title="Set playlist artwork">✎</button></div>
        <span class="playlist-item-name">${escapeHtml(pl.name)}</span>
        <span class="playlist-item-count">${pl.trackIds.length}</span>
        <button class="playlist-rename-btn" type="button" title="Rename playlist">&#9998;</button>
        <button class="playlist-delete-btn" type="button" title="Delete playlist">&times;</button>
      `;
      
      item.addEventListener('click', (e) => {
        if (e.target.closest('.playlist-thumb-btn') || e.target.closest('.playlist-rename-btn') || e.target.closest('.playlist-delete-btn')) return;
        currentView = { type: 'playlist', id: pl.id };
        // A playlist's stored trackIds are its source of truth for playback order.
        // Clear the previous view/queue so an older library/import order cannot leak in.
        queueIds = pl.trackIds.slice();
        activeQueueIds = queueIds.slice();
        if (shuffleEnabled) queueIds = shuffleArray(queueIds);
        scheduleRender(searchInput.value);
      });
      item.querySelector('.playlist-thumb-btn').addEventListener('click', (e) => { e.stopPropagation(); openPlaylistThumbPicker(pl); });
      item.addEventListener('dragover', e => { e.preventDefault(); item.classList.add('drag-target'); });
      item.addEventListener('dragleave', () => item.classList.remove('drag-target'));
      item.addEventListener('drop', e => { e.preventDefault(); item.classList.remove('drag-target'); const id=Number(e.dataTransfer.getData('text/plain')); if(Number.isFinite(id)) togglePlaylistTrack(pl.id,id,true); });
      item.querySelector('.playlist-rename-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        const name = await showPrompt('Rename playlist:', pl.name);
        if (!name || !name.trim() || name.trim() === pl.name) return;
        pl.name = name.trim();
        await dbPutPlaylist(pl);
        scheduleRender(searchInput.value);
      });
      item.querySelector('.playlist-delete-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`Delete playlist "${pl.name}"? Your tracks will stay in your library.`)) return;
        playlists = playlists.filter(p => p.id !== pl.id);
        await dbDeletePlaylist(pl.id);
        if (currentView.type === 'playlist' && currentView.id === pl.id) currentView = { type: 'home' };
        scheduleRender(searchInput.value);
      });
      container.appendChild(item);
      });
    }
    renderGroup(musicPlaylistList, 'music');
    renderGroup(videoPlaylistList, 'video');
  }


  function matchesTrackQuery(t, query){
    if (!query) return true;
    const q = query.toLowerCase();
    return [t.title,t.artist,t.album,t.genre,t.year,t.kind].some(v => String(v || '').toLowerCase().includes(q));
  }

  function sortedByRecent(list){ return list.slice().sort((a,b)=>(b.lastPlayedAt||0)-(a.lastPlayedAt||0)); }
  function sortedByAdded(list){ return list.slice().sort((a,b)=>(b.addedAt||0)-(a.addedAt||0)); }
  function sortedByPlayed(list){ return list.slice().sort((a,b)=>(b.playCount||0)-(a.playCount||0)); }

  function renderSmartHome(query){
    let wrap = document.getElementById('smartHomeWrap');
    if (wrap) wrap.remove();
    if (currentView.type !== 'home' || query) return;
    const sections=[];
    const tracks=playlist.filter(t=>t.kind!=='video');
    const section=(title,list,statFn,label)=>{
      if(!list.length)return;
      const el=document.createElement('section');
      el.className='smart-section';
      const top=list.slice(0,6);
      const collapsed=!!(settings.smartCollapsed && settings.smartCollapsed[label]);
      if(collapsed) el.classList.add('collapsed');
      const head=document.createElement('div');
      head.className='smart-section-head';
      const toggle=document.createElement('button');
      toggle.type='button';
      toggle.className='smart-section-toggle';
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      toggle.innerHTML=`<span class="smart-section-chevron">▾</span><span class="smart-section-title">${title}</span>`;
      toggle.addEventListener('click', (e)=>{
        e.preventDefault();
        const isCollapsed=el.classList.toggle('collapsed');
        settings.smartCollapsed=settings.smartCollapsed || {};
        settings.smartCollapsed[label]=isCollapsed;
        toggle.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        saveSettings();
      });
      head.appendChild(toggle);
      el.appendChild(head);
      const body=document.createElement('div');
      body.className='smart-section-body';
      top.forEach(t=>{const row=document.createElement('div');row.className='smart-track-row';row.dataset.trackId=t.id;row.draggable=true;row.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',String(t.id));e.dataTransfer.effectAllowed='copy';});const art=t.thumbUrl?`<img src="${t.thumbUrl}" loading="lazy" decoding="async" alt="">`:iconFor(t.kind);row.innerHTML=`<div class="smart-track-art">${art}</div><div class="smart-track-meta"><div class="smart-track-title">${escapeHtml(t.title)}</div><div class="smart-track-sub">${escapeHtml(t.artist||'Unknown Artist')} · ${escapeHtml(t.album||'Unknown Album')}</div></div><div class="smart-track-stat">${statFn(t)}</div>`;row.addEventListener('click',e=>{if(handleTrackSelectionClick(t.id,e,row))return;playTrackAt(playlist.indexOf(t),true);});body.appendChild(row);});
      el.appendChild(body); sections.push(el);
    };
    if(settings.smartRecentlyAdded!==false) section('Recently Added',sortedByAdded(tracks),t=>formatRelativeTime(t.addedAt),'added');
    if(settings.smartRecentlyPlayed!==false) section('Recently Played',sortedByRecent(tracks.filter(t=>t.lastPlayedAt)),t=>formatRelativeTime(t.lastPlayedAt),'played');
    if(settings.smartMostPlayed) section('Most Played',sortedByPlayed(tracks.filter(t=>(t.playCount||0)>0)),t=>`${t.playCount||0} plays`,'plays');
    if(settings.smartNeverPlayed) section('Never Played',tracks.filter(t=>(t.playCount||0)===0).sort((a,b)=>(b.addedAt||0)-(a.addedAt||0)),()=> 'new','never');
    if(!sections.length)return;
    wrap=document.createElement('div');wrap.id='smartHomeWrap';wrap.className='smart-home-wrap';sections.forEach(x=>wrap.appendChild(x));
    cardGrid.parentElement.insertBefore(wrap,cardGrid);
  }
  function formatRelativeTime(ts){
    if(!ts)return '—'; const d=Math.max(0,Date.now()-ts),m=Math.floor(d/60000),h=Math.floor(m/60),day=Math.floor(h/24);
    if(m<1)return 'just now'; if(m<60)return `${m}m ago`; if(h<24)return `${h}h ago`; if(day<30)return `${day}d ago`; return new Date(ts).toLocaleDateString();
  }

  // ---------- Amazon Music preset home ----------
  let amazonHomeFilter = null;
  let amazonMusicPage = 1;
  const AMAZON_MUSIC_PAGE_SIZE = 50;

  function renderAmazonMusicHome(query){
    const oldWrap = document.getElementById('amazonHomeWrap');
    if (oldWrap) oldWrap.remove();

    const active = settings.appPreset === 'amazonMusic';
    document.body.classList.toggle('amazon-home-active', active);
    if (!active) return;

    const mainContent = cardGrid?.parentElement;
    if (!mainContent) return;

    const musicTracks = playlist.filter(track => track.kind !== 'video');
    const matchesQuery = track => !query || matchesTrackQuery(track, query);
    const filterTracks = (tracks) => tracks
      .filter(matchesQuery)
      .filter(track => {
        if (!amazonHomeFilter) return true;
        const artist = (track.artist || '').trim() || 'Unknown Artist';
        const album = (track.album || '').trim();
        const genre = (track.genre || '').trim() || 'Unknown Genre';
        const year = (track.year || '').toString().trim() || 'Unknown Year';
        if (amazonHomeFilter.type === 'artist') return artist === amazonHomeFilter.value;
        if (amazonHomeFilter.type === 'album') {
          return artist === amazonHomeFilter.artist && album === amazonHomeFilter.value;
        }
        if (amazonHomeFilter.type === 'genre') return genre === amazonHomeFilter.value;
        if (amazonHomeFilter.type === 'year') return year === amazonHomeFilter.value;
        if (amazonHomeFilter.type === 'playlist') {
          return (amazonHomeFilter.trackIds || []).includes(track.id);
        }
        return true;
      });

    const wrap = document.createElement('div');
    wrap.id = 'amazonHomeWrap';
    wrap.className = 'amazon-home-wrap';

    const tools = document.createElement('div');
    tools.className = 'amazon-home-tools';
    tools.innerHTML = `
      <div>
        <h1>Your Music</h1>
        <p>Artists, albums, and your collection in one place.</p>
      </div>
      <div class="amazon-home-actions">
        <button type="button" class="amazon-action-btn" data-action="add-media">Add media</button>
        <button type="button" class="amazon-action-btn" data-action="add-folder">Add folder</button>
        <button type="button" class="amazon-action-btn amazon-settings-btn" data-action="settings" aria-label="Settings" title="Settings">Settings</button>
      </div>
    `;
    tools.querySelector('[data-action="add-media"]').addEventListener('click', () => fileInput.click());
    tools.querySelector('[data-action="add-folder"]').addEventListener('click', () => folderInput.click());
    tools.querySelector('[data-action="settings"]').addEventListener('click', openDrawer);
    wrap.appendChild(tools);

    const addSection = (title, label, className, buildContent) => {
      const section = document.createElement('section');
      section.className = `amazon-home-section ${className || ''}`;

      const heading = document.createElement('div');
      heading.className = 'amazon-home-heading';
      heading.innerHTML = `<h2>${escapeHtml(title)}</h2><span>${escapeHtml(label)}</span>`;
      section.appendChild(heading);

      buildContent(section);
      wrap.appendChild(section);
    };

    const setFilter = (filter) => {
      amazonHomeFilter = filter;
      amazonMusicPage = 1;
      renderAmazonMusicHome(searchInput.value.trim().toLowerCase());
      document.getElementById('amazonYourMusic')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const filterButton = (type, value, label, extra = {}, chip = true) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = chip ? 'amazon-filter-chip' : '';
      button.textContent = label;
      button.setAttribute('aria-pressed', String(
        amazonHomeFilter?.type === type
        && amazonHomeFilter.value === value
        && (type !== 'album' || amazonHomeFilter.artist === extra.artist)
      ));
      button.addEventListener('click', () => setFilter({ type, value, ...extra }));
      return button;
    };

    const artists = getArtists()
      .map(artist => ({
        ...artist,
        plays: artist.tracks.reduce((total, track) => total + (track.playCount || 0), 0)
      }))
      .filter(artist => !query || artist.name.toLowerCase().includes(query) || artist.tracks.some(matchesQuery))
      .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));

    addSection('Artists', `${artists.length} artists`, 'amazon-artists-section', (section) => {
      const row = document.createElement('div');
      row.className = 'amazon-artist-row';

      artists.forEach(({ name, tracks, plays }) => {
        const card = filterButton('artist', name, '', { artist: name }, false);
        card.classList.add('amazon-artist-card');

        const entry = artistThumbs.get(name);
        const art = entry
          ? albumArtMarkup(entry, name)
          : `<div class="amazon-artist-placeholder">${PERSON_ICON}</div>`;

        card.innerHTML = `${art}<span class="name">${escapeHtml(name)}</span><span class="meta">${plays} plays</span>`;

        row.appendChild(card);
      });

      if (!artists.length){
        row.innerHTML = `<div class="empty-shelf">${musicTracks.length ? 'No artists match your search.' : 'No artists yet.'}</div>`;
      }

      section.appendChild(row);
    });

    const albumArtist = amazonHomeFilter?.type === 'artist'
      ? amazonHomeFilter.value
      : (amazonHomeFilter?.type === 'album' ? amazonHomeFilter.artist : null);
    const albumSource = albumArtist
      ? musicTracks.filter(track => ((track.artist || '').trim() || 'Unknown Artist') === albumArtist)
      : musicTracks;
    const albumMap = new Map();
    albumSource.forEach(track => {
      const artist = (track.artist || '').trim() || 'Unknown Artist';
      const name = (track.album || '').trim();
      if (!name) return;
      const key = albumKey(artist, name);
      if (!albumMap.has(key)) albumMap.set(key, { name, artist, tracks: [] });
      albumMap.get(key).tracks.push(track);
    });
    const albums = Array.from(albumMap.values())
      .map(album => ({
        ...album,
        plays: album.tracks.reduce((total, track) => total + (track.playCount || 0), 0)
      }))
      .filter(album => !query || album.name.toLowerCase().includes(query)
        || album.artist.toLowerCase().includes(query)
        || album.tracks.some(matchesQuery))
      .sort((a, b) => b.plays - a.plays
        || a.artist.localeCompare(b.artist)
        || a.name.localeCompare(b.name));

    addSection('Albums', `${albums.length} albums`, 'amazon-albums-section', (section) => {
      const row = document.createElement('div');
      row.className = 'amazon-album-row';

      albums.forEach(album => {
        const card = filterButton('album', album.name, '', { artist: album.artist }, false);
        card.classList.add('amazon-album-card');
        const albumArtwork = albumThumbs.get(albumKey(album.artist, album.name));
        const trackArtwork = album.tracks.find(track => track.thumbUrl);
        const artEntry = albumArtwork
          || (trackArtwork ? { url: trackArtwork.thumbUrl, kind: trackArtwork.thumbKind } : null)
          || albumArtForTrack(album.tracks[0]);
        const art = artEntry
          ? albumArtMarkup(artEntry, album.name)
          : `<div class="amazon-album-placeholder">♫</div>`;
        card.innerHTML = `
          <div class="amazon-album-art">${art}</div>
          <span class="name">${escapeHtml(album.name)}</span>
          <span class="meta">${escapeHtml(album.artist)} · ${album.plays} plays</span>
        `;
        row.appendChild(card);
      });

      if (!albums.length) row.innerHTML = `<div class="empty-shelf">${musicTracks.length ? 'No albums match your search.' : 'No albums found yet.'}</div>`;
      section.appendChild(row);
    });

    const musicPlaylists = playlists
      .filter(pl => (pl.type || 'music') === 'music')
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));

    addSection('Playlists', `${musicPlaylists.length} playlists`, 'amazon-playlists-section', (section) => {
      const row = document.createElement('div');
      row.className = 'amazon-playlist-row';

      musicPlaylists.forEach(pl => {
        const card = filterButton('playlist', pl.name, '', { trackIds: pl.trackIds.slice() }, false);
        card.classList.add('amazon-playlist-card');
        const firstTrack = pl.trackIds
          .map(id => playlist.find(track => track.id === id))
          .find(Boolean);
        const artEntry = firstTrack?.thumbUrl
          ? { url: firstTrack.thumbUrl, kind: firstTrack.thumbKind }
          : (firstTrack ? albumArtForTrack(firstTrack) : null);
        const art = artEntry
          ? albumArtMarkup(artEntry, pl.name)
          : `<div class="amazon-playlist-placeholder">♫</div>`;

        card.innerHTML = `
          <div class="amazon-playlist-art">${art}</div>
          <span class="name">${escapeHtml(pl.name)}</span>
          <span class="meta">${pl.trackIds.length} track${pl.trackIds.length === 1 ? '' : 's'}</span>
        `;
        row.appendChild(card);
      });

      if (!musicPlaylists.length) row.innerHTML = '<div class="empty-shelf">No playlists yet.</div>';
      section.appendChild(row);
    });

    const songs = filterTracks(musicTracks)
      .slice()
      .sort((a, b) => (a.title || '').localeCompare(b.title || '')
        || (a.artist || '').localeCompare(b.artist || ''));
    const songIds = songs.map(track => track.id);
    const totalMusicPages = Math.max(1, Math.ceil(songs.length / AMAZON_MUSIC_PAGE_SIZE));
    amazonMusicPage = Math.min(amazonMusicPage, totalMusicPages);
    const pageStart = (amazonMusicPage - 1) * AMAZON_MUSIC_PAGE_SIZE;
    const pageSongs = songs.slice(pageStart, pageStart + AMAZON_MUSIC_PAGE_SIZE);

    addSection('Your Music', `${songs.length} songs · Page ${amazonMusicPage} of ${totalMusicPages}`, 'amazon-library-section', (section) => {
      section.id = 'amazonYourMusic';
      const activeFilter = amazonHomeFilter;
      if (activeFilter){
        const filterLabel = activeFilter.type === 'album'
          ? `${activeFilter.artist} · ${activeFilter.value}`
          : activeFilter.value;
        const filterBar = document.createElement('div');
        filterBar.className = 'amazon-active-filter';
        filterBar.innerHTML = `<span>Filtered by ${escapeHtml(filterLabel)}</span><button type="button">Clear filter</button>`;
        filterBar.querySelector('button').addEventListener('click', () => setFilter(null));
        section.appendChild(filterBar);
      }

      const list = document.createElement('div');
      list.className = 'amazon-library';

      pageSongs.forEach((track) => {
        const row = document.createElement('div');
        row.className = 'amazon-library-row';

        const artEntry = track.thumbUrl
          ? { url: track.thumbUrl, kind: track.thumbKind }
          : albumArtForTrack(track);
        const art = artEntry ? albumArtMarkup(artEntry, track.title) : iconFor(track.kind);

        row.innerHTML = `
          <div class="amazon-library-art">${art}</div>
          <div class="amazon-library-title">${escapeHtml(track.title)}</div>
          <div class="amazon-library-sub">${escapeHtml(track.artist || 'Unknown Artist')} · ${escapeHtml(track.album || 'Unknown Album')}</div>
          <div class="amazon-library-meta">${escapeHtml([track.year, track.genre].filter(Boolean).join(' · ') || (track.kind === 'flac' ? 'FLAC' : 'Audio'))}</div>
        `;

        row.addEventListener('click', () => {
          const index = playlist.indexOf(track);
          if (index !== -1) playTrackAt(index, true, songIds);
        });

        list.appendChild(row);
      });

      if (!songs.length){
        list.innerHTML = musicTracks.length
          ? '<div class="empty-shelf">No songs match your search or filter.</div>'
          : '<div class="empty-shelf">Nothing added to your library yet.</div>';
      }

      section.appendChild(list);

      if (songs.length > AMAZON_MUSIC_PAGE_SIZE){
        const pagination = document.createElement('nav');
        pagination.className = 'amazon-music-pagination';
        pagination.setAttribute('aria-label', 'Your Music pages');

        const previous = document.createElement('button');
        previous.type = 'button';
        previous.textContent = 'Previous';
        previous.disabled = amazonMusicPage === 1;
        previous.addEventListener('click', () => {
          amazonMusicPage -= 1;
          renderAmazonMusicHome(searchInput.value.trim().toLowerCase());
          document.getElementById('amazonYourMusic')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        const pageLabel = document.createElement('span');
        const first = pageStart + 1;
        const last = Math.min(pageStart + AMAZON_MUSIC_PAGE_SIZE, songs.length);
        pageLabel.textContent = `${first}–${last} of ${songs.length}`;

        const next = document.createElement('button');
        next.type = 'button';
        next.textContent = 'Next';
        next.disabled = amazonMusicPage === totalMusicPages;
        next.addEventListener('click', () => {
          amazonMusicPage += 1;
          renderAmazonMusicHome(searchInput.value.trim().toLowerCase());
          document.getElementById('amazonYourMusic')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        pagination.append(previous, pageLabel, next);
        section.appendChild(pagination);
      }
    });

    const addFacetSection = (title, facets, type) => {
      addSection(title, `${facets.length} ${title.toLowerCase()}`, `amazon-${type}-section`, section => {
        const row = document.createElement('div');
        row.className = 'amazon-facet-row';
        facets
          .filter(facet => !query || facet.name.toLowerCase().includes(query) || facet.tracks.some(matchesQuery))
          .forEach(facet => {
            row.appendChild(filterButton(type, facet.name, `${facet.name} · ${facet.tracks.length}`));
          });
        if (!row.childElementCount) row.innerHTML = `<div class="empty-shelf">No ${title.toLowerCase()} found.</div>`;
        section.appendChild(row);
      });
    };

    addFacetSection('Genres', getGenres(), 'genre');
    addFacetSection('Years', getYears(), 'year');

    mainContent.insertBefore(wrap, cardGrid);
  }
