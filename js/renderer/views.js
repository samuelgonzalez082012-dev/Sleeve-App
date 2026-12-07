/*
 * Drawing the screen and playing tracks.
 *
 * - Duplicate review
 * - Large-library rendering
 * - renderAll
 * - Playback controls
 * - Fullscreen
 * - Restore saved library on start
 */

  // ---------- Home library layout and sorting controls ----------
  const libraryViewControls = document.getElementById('libraryViewControls');
  const librarySortSelect = document.getElementById('librarySortSelect');
  const libraryModeToggle = document.getElementById('libraryModeToggle');
  function syncLibraryViewControls(){
    if (!libraryViewControls || !librarySortSelect || !libraryModeToggle) return;
    const grouped = settings.homeDisplayMode === 'grouped';
    librarySortSelect.value = settings.homeSortBy || 'title';
    libraryModeToggle.setAttribute('aria-pressed', grouped ? 'true' : 'false');
    libraryModeToggle.querySelectorAll('.library-mode-option').forEach(option => {
      option.classList.toggle('active', option.dataset.mode === (grouped ? 'grouped' : 'flat'));
    });
  }
  librarySortSelect?.addEventListener('change', () => {
    settings.homeSortBy = librarySortSelect.value;
    saveSettings();
    scheduleRender(searchInput.value);
  });
  libraryModeToggle?.addEventListener('click', () => {
    settings.homeDisplayMode = settings.homeDisplayMode === 'grouped' ? 'flat' : 'grouped';
    saveSettings();
    syncLibraryViewControls();
    scheduleRender(searchInput.value);
  });

  // Pinned albums are stored by the same stable key used for album artwork.
  function isAlbumPinned(artist, album){
    const key = albumKey(artist, album);
    return Array.isArray(settings.pinnedAlbums) && settings.pinnedAlbums.includes(key);
  }
  function togglePinnedAlbum(artist, album){
    const key = albumKey(artist, album);
    const pinned = Array.isArray(settings.pinnedAlbums) ? settings.pinnedAlbums.slice() : [];
    settings.pinnedAlbums = pinned.includes(key) ? pinned.filter(item => item !== key) : [...pinned, key];
    saveSettings();
    scheduleRender(searchInput.value);
  }

  // ---------- Performance: coalesce expensive UI renders ----------
  let renderFramePending = false;
  let pendingRenderQuery = null;
  let pendingSkipSidebar = true;

    // SLEEVE_DUPLICATE_DETECTION_INTEGRATED
  const ignoredDuplicateKeys = new Set();
  let duplicateGroupsCache = [];
  let duplicateScanQueued = false;
  let duplicateBannerDismissed = false;
  function refreshDuplicateDetection(){
    if (!window.SleeveDuplicateDetection) return;
    duplicateGroupsCache = window.SleeveDuplicateDetection.findDuplicateGroups(playlist, ignoredDuplicateKeys);
    const banner = document.getElementById('dupeBanner');
    const label = document.getElementById('dupeBannerText');
    if (!banner || !label) return;
    const copies = duplicateGroupsCache.reduce((n, group) => n + group.tracks.length - 1, 0);
    banner.hidden = duplicateGroupsCache.length === 0 || duplicateBannerDismissed;
    label.textContent = duplicateGroupsCache.length ? duplicateGroupsCache.length + ' possible duplicate group' + (duplicateGroupsCache.length === 1 ? '' : 's') + ' — ' + copies + ' extra cop' + (copies === 1 ? 'y' : 'ies') + ' found. Review before removing anything.' : '';
  }
  function scheduleDuplicateScan(){
    if (duplicateScanQueued) return;
    duplicateScanQueued = true;
    requestAnimationFrame(() => { duplicateScanQueued = false; refreshDuplicateDetection(); });
  }

  
async function deleteAllDetectedDuplicateCopies(button) {
  // Re-check every group against the current library.
  const deleteIds = new Set();
  let groupsToClean = 0;

  for (const group of duplicateGroupsCache) {
    const currentTracks = group.tracks.filter(
      candidate => playlist.some(track => track.id === candidate.id)
    );

    if (currentTracks.length < 2) continue;

    groupsToClean++;

    // Keep the first track in each group; remove all the rest.
    for (const track of currentTracks.slice(1)) {
      deleteIds.add(track.id);
    }
  }

  const ids = [...deleteIds];

  if (ids.length === 0) {
    refreshDuplicateDetection();
    openDuplicateReview();
    return;
  }

  if (!confirm(
    `Remove ${ids.length} extra duplicate copies across ` +
    `${groupsToClean} groups?\n\n` +
    `Sleeve will keep one copy per group. Original music files ` +
    `on your computer will NOT be deleted.`
  )) {
    return;
  }

  button.disabled = true;
  const previousLabel = button.textContent;
  button.textContent = 'Removing duplicates…';

  const idsToRemove = new Set(ids);
  const currentTrackId =
    currentIndex >= 0 && playlist[currentIndex]
      ? playlist[currentIndex].id
      : null;

  try {
    const db = await openDB();

    if (!db) {
      throw new Error('Sleeve could not open its library database.');
    }

    // Finish queued saves first, so they cannot overwrite these deletions.
    while (pendingTrackWrites.size > 0 || trackWriteFlushPromise) {
      if (trackWriteTimer) {
        clearTimeout(trackWriteTimer);
        trackWriteTimer = null;
      }

      await flushTrackWrites();

      if (trackWriteFlushPromise) {
        await trackWriteFlushPromise;
      }
    }

    // Delete every extra copy in one IndexedDB transaction.
    await new Promise((resolve, reject) => {
      let tx;

      try {
        tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);

        for (const id of ids) {
          store.delete(id);
        }

        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          reject(tx.error || new Error('The database transaction failed.'));
        };
        tx.onabort = () => {
          reject(tx.error || new Error('The database transaction was aborted.'));
        };
      } catch (error) {
        reject(error);
      }
    });

    // Prevent queued track saves from restoring deleted records.
    for (const id of ids) {
      pendingTrackWrites.delete(id);
    }

    if (trackWriteTimer && pendingTrackWrites.size === 0) {
      clearTimeout(trackWriteTimer);
      trackWriteTimer = null;
    }

    // Stop playback only if the current track is being removed.
    if (currentTrackId !== null && idsToRemove.has(currentTrackId)) {
      stopEverything();
    }

    // Remove extra copies from the live library.
    playlist = playlist.filter(
      track => !idsToRemove.has(track.id)
    );

    // Remove deleted IDs from saved playlists.
    playlists.forEach(pl => {
      pl.trackIds = (Array.isArray(pl.trackIds) ? pl.trackIds : [])
        .filter(id => !idsToRemove.has(id));

      dbPutPlaylist(pl);
    });

    // Clean up playback queues.
    queueIds = queueIds.filter(id => !idsToRemove.has(id));

    if (activeQueueIds !== null) {
      activeQueueIds = activeQueueIds.filter(
        id => !idsToRemove.has(id)
      );
    }

    manualQueueIds = manualQueueIds.filter(
      id => !idsToRemove.has(id)
    );

    // Preserve the current track's position if it was kept.
    currentIndex = currentTrackId === null || idsToRemove.has(currentTrackId)
      ? -1
      : playlist.findIndex(track => track.id === currentTrackId);

    refreshDuplicateDetection();
    scheduleRender(searchInput.value);
    renderQueue();
    openDuplicateReview();

    alert(
      `Removed ${ids.length} extra copies across ${groupsToClean} groups. ` +
      `One copy per group was kept. Your music files were not deleted.`
    );
  } catch (error) {
    console.error('[Sleeve] Delete all duplicates failed:', error);

    button.disabled = false;
    button.textContent = previousLabel;

    alert(
      'Sleeve could not remove all duplicates. ' +
      'Check the developer console for the error before trying again.'
    );
  }
}
  function openDuplicateReview(){
    const overlay = document.getElementById('dupeModalOverlay');
    const list = document.getElementById('dupeGroupList');
    if (!overlay || !list) return;
    list.innerHTML = '';

    const extraCopyCount = duplicateGroupsCache.reduce(
      (total, group) => total + Math.max(0, group.tracks.length - 1),
      0
    );

    const bulkDeleteButton = document.createElement('button');
    bulkDeleteButton.type = 'button';
    bulkDeleteButton.className = 'dupe-remove-btn dupe-delete-all-btn';
    bulkDeleteButton.textContent =
      extraCopyCount > 0
        ? `Delete All Duplicates (${extraCopyCount} extra copies)`
        : 'No duplicate copies to delete';
    bulkDeleteButton.disabled = extraCopyCount === 0;

    bulkDeleteButton.addEventListener('click', () => {
      deleteAllDetectedDuplicateCopies(bulkDeleteButton);
    });

    list.appendChild(bulkDeleteButton);
    if (!duplicateGroupsCache.length) { const p=document.createElement('p'); p.textContent='No possible duplicates found.'; list.appendChild(p); }
    duplicateGroupsCache.forEach(group => {
      const section=document.createElement('section'); section.className='dupe-group';
      const heading=document.createElement('h4'); heading.textContent=group.title + (group.artist ? ' — ' + group.artist : ''); section.appendChild(heading);
      group.tracks.forEach((track,index) => {
        const row=document.createElement('div'); row.className='dupe-track-row';
        const details=document.createElement('div'); details.className='dupe-track-details';
        const title=document.createElement('strong'); title.textContent=track.title || track.file && track.file.name || 'Untitled'; details.appendChild(title);
        const meta=document.createElement('small'); meta.textContent=[track.artist,track.album,track.sourcePath].filter(Boolean).join(' • ') || 'No artist or path metadata'; details.appendChild(meta); row.appendChild(details);
        const actions=document.createElement('div'); actions.className='dupe-track-actions';
        if (index===0) { const keep=document.createElement('span'); keep.className='dupe-keep-label'; keep.textContent='Keep'; actions.appendChild(keep); }
        else {
          const remove=document.createElement('button'); remove.type='button'; remove.className='dupe-remove-btn'; remove.textContent='Remove copy';
          remove.addEventListener('click', async () => {
            if (typeof removeTrackFromLibrary !== 'function') { alert('Removal is not available in this view.'); return; }
            await removeTrackFromLibrary(track.id);
            refreshDuplicateDetection(); openDuplicateReview();
          });
          actions.appendChild(remove);
        }
        row.appendChild(actions); section.appendChild(row);
      });
      
      // Delete every track in this duplicate group.
      const deleteAll = document.createElement('button');
      deleteAll.type = 'button';
      deleteAll.className = 'dupe-remove-btn dupe-delete-all-btn';
      deleteAll.textContent = 'Delete all copies';
      deleteAll.title =
        'Remove every track in this group from Sleeve, not from disk';

      deleteAll.addEventListener('click', async () => {
        const duplicateIds = group.tracks.map(track => track.id);

        if (duplicateIds.length === 0) return;

        const confirmed = confirm(
          `Delete all ${duplicateIds.length} copies of "${group.title}" ` +
          `from Sleeve's library? This will NOT delete the music files ` +
          `from your computer.`
        );

        if (!confirmed) return;

        deleteAll.disabled = true;

        try {
          // Stop playback first if the current track is being removed.
          const currentTrack =
            currentIndex >= 0 ? playlist[currentIndex] : null;

          if (currentTrack && duplicateIds.includes(currentTrack.id)) {
            stopEverything();
          }

          // Skip individual confirmations; the group was confirmed above.
          for (const id of duplicateIds) {
            await removeTrackFromLibrary(id, { skipConfirm: true });
          }

          // Refresh the banner and rebuild the review list.
          refreshDuplicateDetection();
          openDuplicateReview();
        } catch (error) {
          console.error(
            '[Sleeve] Failed to delete all duplicate copies:',
            error
          );

          refreshDuplicateDetection();
          deleteAll.disabled = false;

          alert(
            'Sleeve could not finish removing every copy. ' +
            'Please review the group again.'
          );
        }
      });

      section.appendChild(deleteAll);
      const ignore=document.createElement('button'); ignore.type='button'; ignore.className='dupe-ignore-btn'; ignore.textContent='Ignore this group';
      ignore.addEventListener('click', () => { ignoredDuplicateKeys.add(group.key); refreshDuplicateDetection(); openDuplicateReview(); });
      section.appendChild(ignore); list.appendChild(section);
    });
    overlay.hidden=false; overlay.setAttribute('aria-hidden','false');
  }
  function closeDuplicateReview(){ const overlay=document.getElementById('dupeModalOverlay'); if(overlay){overlay.hidden=true;overlay.setAttribute('aria-hidden','true');} }
  document.getElementById('dupeReviewBtn')?.addEventListener('click', openDuplicateReview);
  document.getElementById('dupeBannerDismiss')?.addEventListener('click', () => {
    duplicateBannerDismissed = true;
    const banner = document.getElementById('dupeBanner');
    if (banner) banner.hidden = true;
  });
  document.getElementById('scanDuplicatesBtn')?.addEventListener('click', () => {
    ignoredDuplicateKeys.clear();
    duplicateBannerDismissed = false;
    refreshDuplicateDetection();
    openDuplicateReview();
  });
  document.getElementById('dupeModalClose')?.addEventListener('click', closeDuplicateReview);
  document.getElementById('dupeModalOverlay')?.addEventListener('click', event => { if(event.target.id==='dupeModalOverlay') closeDuplicateReview(); });

  function scheduleRender(query, opts){
    scheduleDuplicateScan();
    pendingRenderQuery = query == null ? searchInput.value : query;
    const wantsSkipSidebar = !!(opts && opts.skipSidebar);
    if (!renderFramePending){
      pendingSkipSidebar = wantsSkipSidebar;
    } else if (!wantsSkipSidebar){
      // If any queued call in this animation frame needs a full render,
      // the whole batch gets a full render — skipping is only safe when
      // every pending caller agrees the sidebar doesn't need rebuilding.
      pendingSkipSidebar = false;
    }
    if (renderFramePending) return;
    renderFramePending = true;
    requestAnimationFrame(() => {
      renderFramePending = false;
      const q = pendingRenderQuery;
      const skip = pendingSkipSidebar;
      pendingRenderQuery = null;
      pendingSkipSidebar = true;
      renderAll(q, { skipSidebar: skip });
    });
  }

  // ---------- Large-library virtualization ----------
  const virtualMain = document.querySelector('.main');
  let virtualRenderQueued = false;
  let virtualLastWindowStart = -1;
  let virtualLastWindowEnd = -1;
  let virtualLastMode = '';
  let lastRenderIsVirtualizable = false;
  let lastRenderVisibleCount = 0;

  function getVirtualWindow(total, itemHeight, gap){
  if (paginationInitialized && total > ITEMS_PER_PAGE) {
    return { start:0, end:total, before:0, after:0, enabled:false };
  }
  if (!virtualMain || total < 80 || settings.view === 'list') return { start:0, end:total, before:0, after:0, enabled:false };
  const gridTop = cardGrid.getBoundingClientRect().top + virtualMain.scrollTop - virtualMain.getBoundingClientRect().top;
    const viewportTop = Math.max(0, virtualMain.scrollTop - gridTop);
    const viewportHeight = Math.max(400, virtualMain.clientHeight);
    const columns = Math.max(1, Math.floor((Math.max(1, cardGrid.clientWidth) + settings.cardGap) / (Math.max(120, settings.cardSize) + settings.cardGap)));
    const rowSpan = Math.max(170, itemHeight + settings.cardGap);
    const firstRow = Math.max(0, Math.floor(viewportTop / rowSpan) - 2);
    const lastRow = Math.min(Math.ceil(total / columns), Math.ceil((viewportTop + viewportHeight) / rowSpan) + 2);
    const start = firstRow * columns;
    const end = Math.min(total, lastRow * columns);
    return { start, end, before:firstRow, after:Math.max(0, Math.ceil(total/columns)-lastRow), columns, rowSpan, enabled:true };
  }

  function queueVirtualScrollRender(){
    // Nothing to do unless the page currently showing is actually the
    // virtualized flat track grid, and it's big enough to matter — this
    // stops Artists, Browse, and small lists
    // from ever being re-rendered just because the user scrolled.
    if (!lastRenderIsVirtualizable || lastRenderVisibleCount < 80) return;
    if (virtualRenderQueued) return;
    virtualRenderQueued = true;
    requestAnimationFrame(() => {
      virtualRenderQueued = false;
      if (!lastRenderIsVirtualizable || lastRenderVisibleCount < 80) return;
      if (!virtualMain || virtualMain.scrollHeight <= virtualMain.clientHeight) return;
      const mode = `${currentView.type}|${settings.view}|${settings.cardSize}|${settings.cardGap}`;
      const probe = getVirtualWindow(lastRenderVisibleCount, 220, settings.cardGap);
      if (!probe.enabled) return;
      if (probe.start === virtualLastWindowStart && probe.end === virtualLastWindowEnd && mode === virtualLastMode) return;
      scheduleRender(searchInput.value, { skipSidebar: true });
    });
  }

  if (virtualMain) virtualMain.addEventListener('scroll', queueVirtualScrollRender, { passive:true });
  // Window resizes (or a sidebar/card-size change reflowing the grid) can
  // change how many columns fit per row, which the virtual window's
  // start/end indices depend on — recheck so they don't go stale.
  window.addEventListener('resize', () => queueVirtualScrollRender(), { passive:true });



  function renderAll(query, opts){
    if (settings.appPreset === 'amazonMusic') currentView = { type: 'home' };
    renderPlaylistList();
    const skipSidebar = !!(opts && opts.skipSidebar);
    query = (query || '').toLowerCase();

    let activePlaylist = currentView.type === 'playlist' ? playlists.find(p => p.id === currentView.id) : null;
    if (currentView.type === 'playlist' && !activePlaylist) currentView = { type: 'home' };

    if (currentView.type === 'artistRadio' && !getArtists().some(artist => artist.name === currentView.artist)) {
      currentView = { type: 'home' };
    }
    const isArtistRadio = currentView.type === 'artistRadio';
    const radioArtist = isArtistRadio ? getArtists().find(artist => artist.name === currentView.artist) : null;
    const isArtists = currentView.type === 'artists';
    const isArtistAlbums = currentView.type === 'artistAlbums';
    const isAlbum = currentView.type === 'album';
    const isBrowse = currentView.type === 'browse';
    const isBrowseGroup = currentView.type === 'browseGroup';

    let artistsData = null, albumsData = null;
    if (isArtists){
      artistsData = getArtists().filter(a => !query || a.name.toLowerCase().includes(query));
    } else if (isArtistAlbums){
      // Guard against a stale view if every track from this artist was deleted.
      if (getArtists().every(a => a.name !== currentView.artist)) currentView = { type: 'artists' };
      else {
        const allArtistAlbums = getAlbumsForArtist(currentView.artist)
          .filter(a => a.name !== 'Unknown Album');
        const releaseFilter = currentView.artistReleaseFilter || 'popular';
        const releaseStats = album => ({
          plays: album.tracks.reduce((sum, track) => sum + Math.max(0, Number(track.playCount) || 0), 0),
          year: album.tracks.map(track => Number(track.year)).filter(year => Number.isFinite(year) && year > 0).sort((a, b) => b - a)[0] || null
        });
        const sortedAlbums = allArtistAlbums.slice().sort((a, b) => {
          const aStats = releaseStats(a), bStats = releaseStats(b);
          if (releaseFilter === 'popular') return bStats.plays - aStats.plays || a.name.localeCompare(b.name);
          if (releaseFilter === 'singles') return a.tracks.length - b.tracks.length || a.name.localeCompare(b.name);
          return (bStats.year || 0) - (aStats.year || 0) || a.name.localeCompare(b.name);
        });
        albumsData = sortedAlbums.filter(album => {
          if (releaseFilter === 'singles' && album.tracks.length > 6) return false;
          return !query || album.name.toLowerCase().includes(query);
        });
      }
    }

    let browseData = null;
    if (isBrowse){
      if (currentView.mode !== 'year' && currentView.mode !== 'genre') currentView.mode = 'year';
      browseData = (currentView.mode === 'year' ? getYears() : getGenres())
        .filter(g => !query || g.name.toLowerCase().includes(query));
    }

    const baseIndices = activePlaylist
      ? activePlaylist.trackIds.map(id => playlist.findIndex(t => t.id === id)).filter(i => i !== -1)
      : (isAlbum
          ? playlist.map((t, i) => ({ t, i }))
              .filter(({ t }) => t.kind !== 'video'
                && ((t.artist || '').trim() || 'Unknown Artist') === currentView.artist
                && canonicalAlbumName(t.album) === canonicalAlbumName(currentView.album))
              .map(({ i }) => i)
          : (isBrowseGroup
              ? playlist.map((t, i) => ({ t, i }))
                  .filter(({ t }) => t.kind !== 'video' && (currentView.mode === 'year'
                    ? ((t.year || '').toString().trim() || 'Unknown Year')
                    : normalizeGenreKey(t.genre || 'Unknown Genre')) === (currentView.mode === 'year' ? currentView.value : normalizeGenreKey(currentView.value)))
                  .map(({ i }) => i)
              : playlist.map((_, i) => i)));

    const visible = baseIndices
      .map(i => ({ t: playlist[i], i }))
      .filter(({ t }) => matchesTrackQuery(t, query));

    // A new tab, search, or library change starts pagination on its first page.
    const nextPaginationViewKey = JSON.stringify({
      view: currentView,
      query,
      ids: visible.map(({ t }) => t.id)
    });
    if (nextPaginationViewKey !== paginationViewKey) {
      paginationViewKey = nextPaginationViewKey;
      currentPage = 1;
    }

    // Back-link (breadcrumb) above the grid for the nested artist/album/browse views.
    if (isArtistRadio) {
      viewBackBtn.style.display = 'inline-flex';
      viewBackBtnLabel.textContent = currentView.artist;
      viewBackBtn.onclick = () => { currentView = { type: 'artistAlbums', artist: currentView.artist }; scheduleRender(searchInput.value); };
    } else if (isArtistAlbums){
      viewBackBtn.style.display = 'inline-flex';
      viewBackBtnLabel.textContent = 'All artists';
      viewBackBtn.onclick = () => { currentView = { type: 'artists' }; scheduleRender(searchInput.value); };
    } else if (isAlbum){
      viewBackBtn.style.display = 'inline-flex';
      viewBackBtnLabel.textContent = currentView.artist;
      viewBackBtn.onclick = () => { currentView = { type: 'artistAlbums', artist: currentView.artist }; scheduleRender(searchInput.value); };
    } else if (isBrowseGroup){
      viewBackBtn.style.display = 'inline-flex';
      viewBackBtnLabel.textContent = currentView.mode === 'year' ? 'All years' : 'All genres';
      viewBackBtn.onclick = () => { currentView = { type: 'browse', mode: currentView.mode }; scheduleRender(searchInput.value); };
    } else {
      viewBackBtn.style.display = 'none';
      viewBackBtn.onclick = null;
    }

    if (libraryViewControls) libraryViewControls.style.display = currentView.type === 'home' ? 'flex' : 'none';
    syncLibraryViewControls();

    // Filter-by switch, only shown on the top-level browse page.
    browseSwitch.style.display = isBrowse ? 'inline-flex' : 'none';
    if (isBrowse){
      browseSwitchYear.classList.toggle('active', currentView.mode === 'year');
      browseSwitchGenre.classList.toggle('active', currentView.mode === 'genre');
    }

    if (isArtistRadio) {
      greeting.textContent = currentView.artist + ' Radio';
    } else if (isArtists){
      greeting.textContent = 'Artists';
    } else if (isArtistAlbums){
      greeting.textContent = currentView.artist;
    } else if (isAlbum){
      greeting.textContent = currentView.album;
    } else if (isBrowse){
      greeting.textContent = 'Browse';
    } else if (isBrowseGroup){
      greeting.textContent = currentView.value;
    } else {
      greeting.textContent = activePlaylist ? activePlaylist.name : 'Your shelf';
    }

    const hasAnyInView = isArtistRadio ? !!radioArtist
      : isArtists ? artistsData.length > 0
      : isArtistAlbums ? getArtists().some(artist => artist.name === currentView.artist)
      : isBrowse ? browseData.length > 0
      : (baseIndices.length > 0 || !!(activePlaylist && Array.isArray(activePlaylist.externalTracks) && activePlaylist.externalTracks.length));

    const useDetailedAlbum = isAlbum && settings.detailedAlbumView && baseIndices.length > 0;
    const useDetailedPlaylist = !!(activePlaylist && settings.detailedPlaylistView && baseIndices.length > 0);
    const useDetailedPage = useDetailedAlbum || useDetailedPlaylist || isArtistRadio;

    greeting.style.display = useDetailedPage ? 'none' : '';
    subhead.style.display = useDetailedPage ? 'none' : '';
    albumDetail.style.display = useDetailedPage ? 'flex' : 'none';
    emptyMain.style.display = useDetailedPage ? 'none' : (hasAnyInView ? 'none' : 'block');
    cardGrid.style.display = useDetailedPage ? 'none' : (hasAnyInView ? 'grid' : 'none');

    if (isArtistRadio) {
      const localCount = radioArtist ? radioArtist.tracks.filter(track => track.kind !== 'video').length : 0;
      const recommendedCount = (getArtistProfileState(currentView.artist).profile?.radioTracks || []).length;
      subhead.textContent = `${localCount + recommendedCount} songs · ${localCount} in your library · ${recommendedCount} discoveries`;
    } else if (isArtists){
      subhead.textContent = artistsData.length
        ? `${artistsData.length} artist${artistsData.length === 1 ? '' : 's'} in your library`
        : 'Artist names are read automatically from your files\u2019 tags';
    } else if (isArtistAlbums){
      const artistCatalog = getArtistDiscographyState(currentView.artist);
      subhead.textContent = artistCatalog.status === 'loaded'
        ? `${artistCatalog.totalCount || artistCatalog.fetchedCount} releases in the public catalog`
        : albumsData.length
          ? `${albumsData.length} album${albumsData.length === 1 ? '' : 's'} by ${currentView.artist}`
          : `No named albums in your library yet · Load the full discography below`;
    } else if (isAlbum){
      subhead.textContent = `${baseIndices.length} track${baseIndices.length === 1 ? '' : 's'} \u2022 ${currentView.artist}`;
    } else if (isBrowse){
      const label = currentView.mode === 'year' ? 'year' : 'genre';
      subhead.textContent = browseData.length
        ? `${browseData.length} ${label}${browseData.length === 1 ? '' : 's'} found in your library`
        : `No ${label} tags found yet \u2014 most MP3s already include this in their metadata`;
    } else if (isBrowseGroup){
      subhead.textContent = `${baseIndices.length} track${baseIndices.length === 1 ? '' : 's'}`;
    } else {
      subhead.textContent = hasAnyInView
        ? `${baseIndices.length + (activePlaylist && Array.isArray(activePlaylist.externalTracks) ? activePlaylist.externalTracks.length : 0)} item${baseIndices.length + (activePlaylist && Array.isArray(activePlaylist.externalTracks) ? activePlaylist.externalTracks.length : 0) === 1 ? '' : 's'}${activePlaylist ? ' in this playlist' : ' on your shelf'}`
        : (activePlaylist ? 'This playlist is empty — use the + button on any track to add it here.' : 'Add audio or video files from your computer to start playing');
    }

    if (isArtistRadio) {
      emptyMain.querySelector('h3').textContent = 'Artist Radio unavailable';
      emptyMain.querySelector('p').textContent = 'Add this artist’s music to your library to build a radio.';
    } else if (isArtists){
      emptyMain.querySelector('h3').textContent = 'No artists found yet';
      emptyMain.querySelector('p').textContent = 'Add some music with artist tags — most MP3s already have them — and they\u2019ll show up here automatically.';
    } else if (isArtistAlbums){
      const releaseFilter = currentView.artistReleaseFilter || 'popular';
      emptyMain.querySelector('h3').textContent = releaseFilter === 'singles' ? 'No short releases found' : 'No albums found';
      emptyMain.querySelector('p').textContent = releaseFilter === 'singles'
        ? 'No releases with six or fewer tracks were found in this artist’s local collection.'
        : `None of ${currentView.artist}'s tracks have a named album tag yet.`;
    } else if (isBrowse){
      emptyMain.querySelector('h3').textContent = currentView.mode === 'year' ? 'No years found yet' : 'No genres found yet';
      emptyMain.querySelector('p').textContent = 'Add some music with year/genre tags — most MP3s already have them — and they\u2019ll show up here automatically.';
    } else {
      emptyMain.querySelector('h3').textContent = activePlaylist ? 'This playlist is empty' : 'Nothing on the shelf yet';
      emptyMain.querySelector('p').textContent = activePlaylist
        ? 'Add tracks to this playlist using the + button that appears on any track in your library.'
        : 'Almost any audio or video file works — MP3, WAV, FLAC, AAC, M4A, OGG, MP4, WebM, MOV, and more. Everything you add is saved in this browser automatically.';
    }
    emptyMain.querySelector('.add-btn').style.display = (activePlaylist || isArtistRadio || isArtistAlbums || isAlbum || isBrowse || isBrowseGroup) ? 'none' : 'inline-flex';

    if (!skipSidebar) {
    trackListSidebar.innerHTML = '';

    if (baseIndices.length === 0){
      const d = document.createElement('div');
      d.className = 'empty-shelf';
      d.textContent = activePlaylist ? 'No tracks in this playlist yet.' : 'Nothing added yet.';
      trackListSidebar.appendChild(d);
    } else if (visible.length === 0){
      const d = document.createElement('div');
      d.className = 'empty-shelf';
      d.textContent = 'No matches.';
      trackListSidebar.appendChild(d);
    } else {
      visible.forEach(({ t, i }, visIdx) => {
        const item = document.createElement('div');
        item.className = 'track-item' + (i === currentIndex ? ' active' : '');
        item.dataset.trackId = t.id;
        const inPlaylist = !!activePlaylist;
        let sub = t.kind === 'video' ? 'Video' : (t.kind === 'flac' ? 'FLAC' : 'Track ' + (i + 1));
        if (t.loading) sub = 'Decoding…';
        if (t.error) sub = 'Could not play this file';
        const handleHtml = inPlaylist
          ? `<span class="drag-handle" title="Drag to reorder"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg></span>`
          : '';
        const albumArtEntry = albumArtForTrack(t);
        const thumbHtml = t.thumbUrl
          ? `${t.thumbKind === 'video' ? `<video src="${t.thumbUrl}" muted loop autoplay playsinline preload="metadata"></video>` : `<img src="${t.thumbUrl}" loading="lazy" decoding="async" alt="">`}`
          : (albumArtEntry ? albumArtMarkup(albumArtEntry, t.title) : iconFor(t.kind));
        item.innerHTML = `
          ${handleHtml}
          <div class="track-thumb" title="Set thumbnail">${thumbHtml}</div>
          <div class="track-meta">
            <div class="track-title" title="Double-click to rename">${escapeHtml(t.title)}</div>
            <div class="track-sub">${sub}</div>
          </div>
          <button class="track-row-more" type="button" title="More options">…</button>
          `;
        item.addEventListener('click', (e) => { if (handleTrackSelectionClick(t.id, e, item)) return; playTrackAt(i, true); });
        item.querySelector('.track-thumb').addEventListener('click', (e) => {
          if (e.target.closest('.track-thumb-clear')) return;
          e.stopPropagation();
          openThumbPicker(t.id);
        });
        const titleEl = item.querySelector('.track-title');
        titleEl.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          startInlineRename(titleEl, t);
        });
        const rowMore = item.querySelector('.track-row-more');
        if (rowMore) rowMore.addEventListener('click', (e) => { e.stopPropagation(); openTrackActions(t.id, e.currentTarget); });
        item.addEventListener('contextmenu', (e) => { e.preventDefault(); openTrackActions(t.id, e.currentTarget); });
        item.draggable = true; item.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', String(t.id)); });
        if (inPlaylist){
          const handle = item.querySelector('.drag-handle');
          handle.addEventListener('click', (e) => e.stopPropagation());
          setupReorderHandle(handle, item, trackListSidebar, 'list', t.id, activePlaylist);
        }
        trackListSidebar.appendChild(item);
      });
    }
    }

    cardGrid.innerHTML = '';
    albumDetail.innerHTML = '';
    const homeLibraryHeading = document.getElementById('homeLibraryHeading');
    if (homeLibraryHeading) homeLibraryHeading.hidden = currentView.type !== 'home' || !!activePlaylist || playlist.length === 0;

    // Pinned albums are a quick-access shelf above Artist Radio.
    const pinnedAlbumsHome = document.getElementById('pinnedAlbumsHome');
    const pinnedAlbumsHomeGrid = document.getElementById('pinnedAlbumsHomeGrid');
    if (pinnedAlbumsHome && pinnedAlbumsHomeGrid) {
      const showPinnedAlbums = currentView.type === 'home' && !activePlaylist;
      pinnedAlbumsHome.hidden = !showPinnedAlbums;
      pinnedAlbumsHomeGrid.innerHTML = '';
      if (showPinnedAlbums) {
        const availableAlbums = new Map();
        getArtists().forEach(artist => {
          getAlbumsForArtist(artist.name).forEach(album => {
            if (!album.name || album.name === 'Unknown Album') return;
            const key = albumKey(artist.name, album.name);
            if (!availableAlbums.has(key)) availableAlbums.set(key, { ...album, artist: artist.name, key });
          });
        });
        const pinnedAlbums = (Array.isArray(settings.pinnedAlbums) ? settings.pinnedAlbums : [])
          .map(key => availableAlbums.get(key)).filter(Boolean);
        pinnedAlbumsHome.hidden = pinnedAlbums.length === 0;
        pinnedAlbums.forEach(album => {
          const leadTrack = album.tracks.find(track => track.thumbUrl) || album.tracks[0];
          const artEntry = albumThumbs.get(album.key) || (leadTrack ? albumArtForTrack(leadTrack) : null);
          const card = document.createElement('div');
          card.className = 'card pinned-album-card';
          card.innerHTML = `
            <div class="card-art">${albumArtMarkup(artEntry, album.name)}</div>
            <button class="album-pin-toggle" type="button" aria-label="Unpin ${escapeHtml(album.name)}" title="Unpin album">★ Pinned</button>
            <div class="card-title">${escapeHtml(album.name)}</div>
            <div class="card-sub">${escapeHtml(album.artist)} · ${album.tracks.length} track${album.tracks.length === 1 ? '' : 's'}</div>
          `;
          card.addEventListener('click', (event) => {
            if (event.target.closest('.album-pin-toggle')) return;
            currentView = { type: 'album', artist: album.artist, album: album.name };
            scheduleRender(searchInput.value);
          });
          card.querySelector('.album-pin-toggle').addEventListener('click', (event) => {
            event.stopPropagation();
            togglePinnedAlbum(album.artist, album.name);
          });
          pinnedAlbumsHomeGrid.appendChild(card);
        });
      }
    }

    // Artist Radio is a home-only discovery shelf; it stays outside the track grid
    // so existing track sorting, pagination, and virtualization remain unchanged.
    const artistRadioHome = document.getElementById('artistRadioHome');
    const artistRadioHomeGrid = document.getElementById('artistRadioHomeGrid');
    if (artistRadioHome && artistRadioHomeGrid) {
      const showArtistRadios = currentView.type === 'home' && !activePlaylist;
      artistRadioHome.hidden = !showArtistRadios;
      artistRadioHomeGrid.innerHTML = '';
      if (showArtistRadios) {
        const radioArtists = getArtists().map(artist => ({
          ...artist,
          totalPlays: artist.tracks.reduce((sum, track) => sum + Math.max(0, Number(track.playCount) || 0), 0)
        })).sort((a, b) => b.totalPlays - a.totalPlays || b.tracks.length - a.tracks.length || a.name.localeCompare(b.name));
        artistRadioHome.hidden = radioArtists.length === 0;
        radioArtists.forEach(artist => {
          const thumb = artistThumbs.get(artist.name);
          const leadTrack = artist.tracks.slice().sort((a, b) => (Number(b.playCount) || 0) - (Number(a.playCount) || 0))[0];
          const cover = thumb && thumb.url ? thumb.url : (leadTrack && leadTrack.thumbUrl ? leadTrack.thumbUrl : '');
          const profileState = getArtistProfileState(artist.name);
          const similar = profileState.profile && Array.isArray(profileState.profile.similarArtists)
            ? profileState.profile.similarArtists.slice(0, 2).map(item => item.name).filter(Boolean).join(' · ')
            : '';
          const card = document.createElement('article');
          card.className = 'artist-radio-card';
          card.innerHTML = `
            <button class="artist-radio-card-art" type="button" data-radio-open-artist aria-label="Open ${escapeHtml(artist.name)} Radio">
              ${cover ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async">` : '<span class="artist-radio-art-monogram" aria-hidden="true">♪</span>'}
              <span class="artist-radio-art-shade" aria-hidden="true"></span>
              <span class="artist-radio-art-label">ARTIST RADIO</span>
              <strong>${escapeHtml(artist.name)}</strong>
            </button>
            <div class="artist-radio-card-meta"><span>${artist.tracks.length} library tracks</span><span>${artist.totalPlays.toLocaleString()} plays</span></div>
            <p class="artist-radio-card-similar">${escapeHtml(similar || 'Your artist mix · refreshed daily')}</p>
            <button class="artist-radio-card-play" type="button" data-radio-play-artist>▶ <span>Play radio</span></button>`;
          card.querySelector('[data-radio-open-artist]').addEventListener('click', () => {
            currentView = { type: 'artistRadio', artist: artist.name };
            scheduleRender(searchInput.value);
          });
          card.querySelector('[data-radio-play-artist]').addEventListener('click', async (event) => {
            const playButton = event.currentTarget;
            const originalLabel = playButton.innerHTML;
            playButton.disabled = true;
            playButton.innerHTML = '… <span>Building radio</span>';
            try {
              // Fetch the artist profile on demand so the Home-page shortcut
              // uses the same similar-artist mix as the full radio page.
              let profileState = getArtistProfileState(artist.name);
              if (!profileState.profile && profileState.status === 'idle') {
                await loadArtistProfile(artist.name);
                profileState = getArtistProfileState(artist.name);
              }
              const profile = profileState.profile || {};
              const radioMix = window.SleeveTasteAnalysis
                && typeof window.SleeveTasteAnalysis.buildArtistRadioMix === 'function'
                ? window.SleeveTasteAnalysis.buildArtistRadioMix(
                    playlist, artist.name, profile.similarArtists, profile.radioTracks
                  )
                : [];
              const radioIds = radioMix
                .filter(item => item.kind === 'owned' && item.track)
                .map(item => item.track.id);
              const fallbackIds = artist.tracks
                .filter(track => track.kind !== 'video')
                .map(track => track.id);
              const queueIds = radioIds.length ? radioIds : fallbackIds;
              const firstId = queueIds[0];
              const index = playlist.findIndex(track => String(track.id) === String(firstId));
              if (index !== -1) playTrackAt(index, true, queueIds);
            } finally {
              playButton.disabled = false;
              playButton.innerHTML = originalLabel;
            }
          });
          artistRadioHomeGrid.appendChild(card);
        });
      }
    }

    if (!isBrowse){
      cardGrid.classList.remove('browse-grid');
      if (settings.view === 'grid' || settings.view === 'shelf'){
        cardGrid.style.gridTemplateColumns = settings.view === 'shelf'
          ? ''
          : `repeat(auto-fill, minmax(${settings.cardSize}px, 1fr))`;
      }
      cardGrid.style.gap = `${settings.cardGap}px`;
    }

    // Track whether the page currently on screen is even one that uses
    // the virtualized flat track-card grid (home/playlist/album/browseGroup)
    // — Artists, Browse's own top-level list, and album/playlist/artist detail
    // pages never go through that path, so scroll on those pages should
    // never trigger a virtualization re-render at all.
    const isFlatTrackView = !useDetailedPage && !isArtists && !isArtistAlbums && !isBrowse;

    // Home can optionally be organized into sections (by album, date
    // added, artist, or genre) instead of one flat list. Grouped mode
    // shows every section inline on one page, so it bypasses pagination
    // and virtualization (both assume one uniform flat sequence of cards,
    // which section headers break) and just renders everything directly.
    const isGroupedHome = isFlatTrackView && currentView.type === 'home' && !activePlaylist
      && settings.homeGrouping && settings.homeGrouping !== 'none';

    // Whichever list this render will actually build cards from gets
    // paginated down to ITEMS_PER_PAGE *before* any DOM is built. Since a
    // page is always well under the virtualization threshold, windowed
    // scrolling naturally stays dormant within a single page — the two
    // systems no longer fight over the same cards.
    let paginationSource = null;
    if (isArtists) paginationSource = artistsData;
    else if (isArtistAlbums) paginationSource = albumsData;
    else if (isBrowse) paginationSource = browseData;
    else if (isFlatTrackView && !isGroupedHome) paginationSource = visible;
    const pagedItems = paginationSource ? pageItems(paginationSource) : null;

    lastRenderIsVirtualizable = isFlatTrackView && !isGroupedHome;
    lastRenderVisibleCount = (isFlatTrackView && !isGroupedHome && pagedItems) ? pagedItems.length : 0;

    // Builds one track card — used by the normal flat/virtualized list and
    // by grouped Home sections alike, so thumbnails, queueing, lyrics,
    // rename, drag-reorder etc. behave identically either way. When
    // queueContextIds is given (a specific group's track ids), clicking
    // the card queues just that group instead of the whole view.
    function buildFlatTrackCard(t, i, inPlaylist, queueContextIds){
      const card = document.createElement('div');
      card.className = 'card virtual-track-card' + (i === currentIndex ? ' active' : '');
      card.dataset.trackId = t.id;
      let statusHtml = '';
      if (t.loading) statusHtml = '<div class="card-loading">Decoding…</div>';
      else if (t.error) statusHtml = '<div class="card-error">Format not supported by this browser</div>';
      const cardHandleHtml = inPlaylist
        ? `<button class="card-drag-handle" type="button" title="Drag to reorder"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg></button>`
        : '';
      const albumArtEntry = albumArtForTrack(t);
      const cardArtInner = t.thumbUrl
        ? (t.thumbKind === 'video' ? `<video src="${t.thumbUrl}" muted loop autoplay playsinline preload="metadata"></video>` : `<img src="${t.thumbUrl}" loading="lazy" decoding="async" alt="">`)
        : (albumArtEntry ? albumArtMarkup(albumArtEntry, t.title) : iconFor(t.kind));
      const thumbClearHtml = t.thumbUrl
        ? `<button class="card-thumb-clear-btn" type="button" title="Remove thumbnail">&times;</button>`
        : '';
      card.innerHTML = `
        <div class="card-art">
          ${cardArtInner}
          <div class="card-play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></div>
        </div>
        ${cardHandleHtml}
        <button class="card-add-btn" type="button" title="Add to playlist">+</button>
        <button class="queue-add-btn" type="button" title="Add to queue">☷</button>
        <button class="track-more-btn" type="button" title="More options">…</button>
        <button class="card-lyrics-btn${t.lyrics ? ' has-lyrics' : ''}" type="button" title="Lyrics"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h10M4 18h7"/></svg></button>
        <button class="card-thumb-btn" type="button" title="Set thumbnail"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>
        ${thumbClearHtml}
        <div class="card-title" title="Double-click to rename">${escapeHtml(t.title)}</div>
        <div class="card-sub">${t.kind === 'video' ? 'Video' : (t.kind === 'flac' ? 'FLAC audio' : 'Audio')}</div>
        ${statusHtml}
      `;
      card.addEventListener('click', (e) => { if (handleTrackSelectionClick(t.id, e, card)) return; playTrackAt(i, true, queueContextIds); });
      card.querySelector('.card-add-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openPlaylistMenu(t.id, e.currentTarget);
      });
      card.querySelector('.queue-add-btn').addEventListener('click', (e) => { e.stopPropagation(); queueTrack(t.id); openQueue(); });
      card.querySelector('.track-more-btn').addEventListener('click', (e) => { e.stopPropagation(); openTrackActions(t.id, e.currentTarget); });
      card.addEventListener('contextmenu', (e) => { e.preventDefault(); openTrackActions(t.id, e.currentTarget); });
      card.draggable = true; card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', String(t.id)); });
      card.querySelector('.card-lyrics-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openLyricsEditor(t.id);
      });
      card.querySelector('.card-thumb-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openThumbPicker(t.id);
      });
      const clearBtn = card.querySelector('.card-thumb-clear-btn');
      if (clearBtn) clearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        clearTrackThumb(t.id);
      });
      const cardTitleEl = card.querySelector('.card-title');
      cardTitleEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        startInlineRename(cardTitleEl, t);
      });
      if (inPlaylist){
        const handle = card.querySelector('.card-drag-handle');
        handle.addEventListener('click', (e) => e.stopPropagation());
        setupReorderHandle(handle, card, cardGrid, 'grid', t.id, activePlaylist);
      }
      return card;
    }

    // Buckets `visible` into named, sorted sections for grouped Home view.
    function groupVisibleForHome(entries, mode){
      const groups = new Map();
      function bucketName(t){
        if (mode === 'album') return (t.album || '').trim() || 'Unknown Album';
        if (mode === 'artist') return (t.artist || '').trim() || 'Unknown Artist';
        if (mode === 'genre') return (t.genre || '').trim() || 'Unknown Genre';
        if (mode === 'date'){
          if (!t.addedAt) return 'Unknown Date';
          return new Date(t.addedAt).toLocaleString(undefined, { month: 'long', year: 'numeric' });
        }
        return '';
      }
      entries.forEach(entry => {
        const name = bucketName(entry.t);
        const key = mode === 'genre' ? normalizeGenreKey(name) : name;
        if (!groups.has(key)) groups.set(key, { name, items: [] });
        const group = groups.get(key);
        if (mode === 'genre' && name !== 'Unknown Genre' && name.localeCompare(group.name) < 0) group.name = name;
        group.items.push(entry);
      });
      let out = Array.from(groups.values());
      const unknownNames = ['Unknown Album', 'Unknown Artist', 'Unknown Genre', 'Unknown Date'];
      if (mode === 'date'){
        out.sort((a, b) => {
          const aMax = Math.max(...a.items.map(e => e.t.addedAt || 0));
          const bMax = Math.max(...b.items.map(e => e.t.addedAt || 0));
          return bMax - aMax;
        });
        out.forEach(g => g.items.sort((a, b) => (b.t.addedAt || 0) - (a.t.addedAt || 0)));
      } else {
        out.sort((a, b) => {
          if (unknownNames.includes(a.name)) return 1;
          if (unknownNames.includes(b.name)) return -1;
          return a.name.localeCompare(b.name);
        });
        if (mode === 'album'){
          out.forEach(g => g.items.sort((a, b) =>
            (a.t.trackNum || Number.MAX_SAFE_INTEGER) - (b.t.trackNum || Number.MAX_SAFE_INTEGER) || a.t.title.localeCompare(b.t.title)));
        }
      }
      return out;
    }

    if (useDetailedAlbum){
      renderAlbumDetail(currentView.artist, currentView.album, visible);
    } else if (useDetailedPlaylist){
      renderPlaylistDetail(activePlaylist, visible);
    } else if (isArtists){
      pagedItems.forEach(({ name, tracks }) => {
        const entry = artistThumbs.get(name);
        const thumbUrl = entry ? entry.url : null;
        const card = document.createElement('div');
        card.className = 'card artist-card';
        const cardArtInner = thumbUrl ? `<img src="${thumbUrl}" loading="lazy" decoding="async" alt="">` : PERSON_ICON;
        const thumbClearHtml = thumbUrl
          ? `<button class="card-thumb-clear-btn" type="button" title="Remove thumbnail">&times;</button>`
          : '';
        card.innerHTML = `
          <div class="card-art card-art-round">${cardArtInner}</div>
          <button class="card-thumb-btn" type="button" title="Set artist thumbnail"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>
          ${thumbClearHtml}
          <div class="card-title">${escapeHtml(name)}</div>
          <div class="card-sub">${tracks.length} track${tracks.length === 1 ? '' : 's'}</div>
          <div class="artist-release-card-meta">${tracks.map(track => Number(track.year)).filter(year => Number.isFinite(year) && year > 0).sort((a, b) => b - a)[0] || 'Year unavailable'} <span>·</span> ${tracks.reduce((sum, track) => sum + Math.max(0, Number(track.playCount) || 0), 0).toLocaleString()} plays</div>
        `;
        card.addEventListener('click', (e) => {
          if (e.target.closest('.card-thumb-btn') || e.target.closest('.card-thumb-clear-btn')) return;
          currentView = { type: 'artistAlbums', artist: name };
          scheduleRender();
        });
        card.querySelector('.card-thumb-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          openArtistThumbPicker(name);
        });
        const artistClearBtn = card.querySelector('.card-thumb-clear-btn');
        if (artistClearBtn) artistClearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          clearArtistThumb(name);
        });
        cardGrid.appendChild(card);
      });
    } else if (isArtistAlbums){
      // Phase 6.1: artist profile header. Only show facts derived from the
      // local library; biography/origin/similar-artist data needs a metadata
      // provider and is intentionally not fabricated here.
      const profileArtist = getArtists().find(a => a.name === currentView.artist);
      const profileCatalogState = getArtistDiscographyState(currentView.artist);
      const profileState = getArtistProfileState(currentView.artist);
      const profileData = profileState.profile || {};
      const profileTracks = profileArtist ? profileArtist.tracks : [];
      const profileAlbums = getAlbumsForArtist(currentView.artist);
      const profileAlbumCount = profileAlbums.filter(album => album.name !== 'Unknown Album').length;
      const profileThumb = artistThumbs.get(currentView.artist);
      const profileGenreMap = new Map();
      profileTracks.forEach(track => {
        const genre = String(track.genre || '').trim();
        if (!genre) return;
        const key = genre.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/\s+/g, ' ');
        const existing = profileGenreMap.get(key) || { name: genre, count: 0 };
        existing.count += 1;
        if (genre.localeCompare(existing.name) < 0) existing.name = genre;
        profileGenreMap.set(key, existing);
      });
      const profileGenres = Array.from(profileGenreMap.values()).sort((a, b) => a.name.localeCompare(b.name));
      const profileLocalYears = profileTracks.map(track => Number(track.year)).filter(year => Number.isInteger(year) && year >= 1000 && year <= 9999);
      const localYearRange = profileLocalYears.length
        ? [Math.min(...profileLocalYears), Math.max(...profileLocalYears)]
        : [];
      const profilePlays = profileTracks.reduce((total, track) => total + Math.max(0, Number(track.playCount) || 0), 0);
      const timelineReleases = (Array.isArray(profileCatalogState.releaseGroups) ? profileCatalogState.releaseGroups : [])
        .filter(release => ['album', 'single'].includes(String(release.primaryType || '').toLowerCase()))
        .slice()
        .sort((a, b) => {
          const aDate = String(a.firstReleaseDate || '');
          const bDate = String(b.firstReleaseDate || '');
          if (!aDate && !bDate) return String(a.title || '').localeCompare(String(b.title || ''));
          if (!aDate) return 1;
          if (!bDate) return -1;
          return aDate.localeCompare(bDate) || String(a.title || '').localeCompare(String(b.title || ''));
        });
      const timelineMarkup = profileCatalogState.status === 'loaded'
        ? (timelineReleases.length
          ? `<div class="artist-full-timeline" aria-label="Chronological albums and singles">
              <div class="artist-full-timeline-track">${timelineReleases.map((release, index) => {
                const releaseDate = String(release.firstReleaseDate || '').trim();
                const localMatch = getLocalAlbumMatchForRelease(currentView.artist, release);
                const type = String(release.primaryType || 'Release');
                return `<article class="artist-timeline-release" tabindex="0" data-timeline-date="${escapeHtml(releaseDate || 'Date unavailable')}" title="${escapeHtml([releaseDate || 'Date unavailable', release.title, type].join(' · '))}">
                  <span class="artist-timeline-marker" aria-hidden="true"></span>
                  <div class="artist-timeline-release-card">
                    <div class="artist-timeline-release-art">${release.coverArtUrl ? `<img src="${escapeHtml(release.coverArtUrl)}" alt="" loading="lazy" decoding="async">` : '<span aria-hidden="true">♫</span>'}</div>
                    <strong>${escapeHtml(release.title || 'Untitled release')}</strong>
                    <span class="artist-timeline-date-chip">${escapeHtml(releaseDate || 'Date unavailable')}</span>
                    <span>${escapeHtml(type)}</span>
                    <small>${localMatch ? 'In your library' : 'Not in your library'}</small>
                  </div>
                </article>`;
              }).join('')}</div>
              <div class="artist-timeline-hover-date" aria-live="polite">Hover over a release to see its date</div>
              ${profileCatalogState.truncated ? '<p class="artist-profile-muted">MusicBrainz marked this catalog as larger than the 500-release display limit, so this timeline shows the first 500 catalog entries returned.</p>' : ''}
            </div>`
          : '<p class="artist-profile-muted">No album or single release groups were found in this catalog.</p>')
        : `<p class="artist-profile-muted">Load the artist catalog to build a complete timeline of albums and singles.</p><button class="artist-profile-inline-action" type="button" data-timeline-load>Load full timeline</button>`;
      const profilePopularTracks = profileTracks
        .filter(track => Math.max(0, Number(track.playCount) || 0) > 0)
        .slice()
        .sort((a, b) => (Number(b.playCount) || 0) - (Number(a.playCount) || 0)
          || String(a.title || '').localeCompare(String(b.title || '')))
        .slice(0, 5);
      const radioMix = window.SleeveTasteAnalysis && typeof window.SleeveTasteAnalysis.buildArtistRadioMix === 'function'
        ? window.SleeveTasteAnalysis.buildArtistRadioMix(playlist, currentView.artist, profileData.similarArtists, profileData.radioTracks, { limit: 12 })
        : profileTracks.filter(track => track.kind !== 'video').slice(0, 12).map(track => ({ kind: 'owned', source: 'artist', track }));
      const radioQueueIds = radioMix.filter(item => item.kind === 'owned').map(item => item.track.id);
      const profileRadioLeadTrack = profileTracks.slice()
        .sort((a, b) => (Number(b.playCount) || 0) - (Number(a.playCount) || 0))[0];
      const profileRadioCover = profileThumb && profileThumb.url
        ? profileThumb.url
        : (profileRadioLeadTrack && profileRadioLeadTrack.thumbUrl ? profileRadioLeadTrack.thumbUrl : '');
      const profileRadioSimilar = Array.isArray(profileData.similarArtists)
        ? profileData.similarArtists.slice(0, 2).map(item => item.name).filter(Boolean).join(' · ')
        : '';
      const profileRadioMarkup = `
        <div class="artist-radio-profile-grid">
          <article class="artist-radio-card artist-radio-profile-home-card">
            <button class="artist-radio-card-art" type="button" data-radio-open-page aria-label="Open ${escapeHtml(currentView.artist)} Radio">
              ${profileRadioCover ? `<img src="${escapeHtml(profileRadioCover)}" alt="" loading="lazy" decoding="async">` : '<span class="artist-radio-art-monogram" aria-hidden="true">♪</span>'}
              <span class="artist-radio-art-shade" aria-hidden="true"></span>
              <span class="artist-radio-art-label">ARTIST RADIO</span>
              <strong>${escapeHtml(currentView.artist)}</strong>
            </button>
            <div class="artist-radio-card-meta"><span>${profileTracks.length} library tracks</span><span>${profilePlays.toLocaleString()} plays</span></div>
            <p class="artist-radio-card-similar">${escapeHtml(profileRadioSimilar || 'Your artist mix · refreshed daily')}</p>
            <button class="artist-radio-card-play" type="button" data-radio-play>▶ <span>Play radio</span></button>
          </article>
        </div>`
      const profileBanner = artistThumbs.get('banner:' + currentView.artist) || null;
      const profileBannerPosition = (() => {
        try {
          const stored = localStorage.getItem('sleeveArtistBannerPosition:' + currentView.artist);
          if (stored === 'top') return 0;
          if (stored === 'center') return 50;
          if (stored === 'bottom') return 100;
          const value = Number(stored ?? 50);
          return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 50;
        } catch (_) { return 50; }
      })();
      const bannerImage = profileBanner && profileBanner.url ? profileBanner : profileThumb;
      const profileBackdrop = bannerImage && bannerImage.url
        ? `<img class="artist-profile-backdrop-image" style="object-position:center ${profileBannerPosition}%" src="${escapeHtml(bannerImage.url)}" alt="" loading="lazy" decoding="async">`
        : '';
      const profile = document.createElement('section');
      profile.className = 'artist-profile';
      profile.setAttribute('aria-label', `${currentView.artist} artist profile`);
      profile.innerHTML = `
        <header class="artist-profile-hero${profileBackdrop ? ' has-artist-image' : ''}">
          ${profileBackdrop}
          <div class="artist-profile-hero-shade" aria-hidden="true"></div>
          <div class="artist-profile-heading">
            <div class="artist-profile-identity">
              <div class="artist-profile-avatar">${profileThumb && profileThumb.url ? `<img src="${escapeHtml(profileThumb.url)}" alt="" loading="lazy" decoding="async">` : '<span class="artist-profile-avatar-placeholder" aria-hidden="true">♪</span>'}</div>
              <div><div class="artist-profile-eyebrow"><span class="artist-profile-eyebrow-mark" aria-hidden="true">♪</span> ARTIST</div>
              <h2>${escapeHtml(currentView.artist)}</h2></div>
            </div>
            <p>${profileTracks.length.toLocaleString()} tracks <span aria-hidden="true">·</span> ${profileAlbumCount.toLocaleString()} albums in your library</p>
            <div class="artist-profile-actions">
              <button class="artist-profile-action artist-profile-photo-btn" type="button">${profileThumb ? 'Change artist portrait' : 'Add artist portrait'}</button>
              <button class="artist-profile-action artist-profile-edit-banner-btn" type="button" aria-expanded="false">Edit banner</button>
              ${profileThumb ? '<button class="artist-profile-action artist-profile-remove-photo" type="button">Remove portrait</button>' : ''}
            </div>
            <div class="artist-profile-banner-editor" hidden>
              <div class="artist-profile-banner-editor-actions">
                <button class="artist-profile-action artist-profile-banner-btn" type="button">${profileBanner ? 'Change banner image' : 'Add banner image'}</button>
                ${profileBanner ? '<button class="artist-profile-action artist-profile-remove-banner" type="button">Remove banner</button>' : ''}
              </div>
              <label class="artist-profile-banner-focus" for="artistBannerFocusRange">
                <span>Banner framing</span>
                <input id="artistBannerFocusRange" type="range" min="0" max="100" step="1" value="${profileBannerPosition}" aria-label="Adjust banner vertical focus">
                <output id="artistBannerFocusValue">${profileBannerPosition}%</output>
              </label>
            </div>
          </div>
        </header>
        <section class="artist-popular" aria-label="Popular tracks">
          <div class="artist-section-heading">
            <div><span class="artist-profile-eyebrow">YOUR LISTENING HISTORY</span><h3>Popular tracks</h3></div>
            <span class="artist-popular-caption">Most played in your library</span>
          </div>
          <div class="artist-popular-list">
            ${profilePopularTracks.length ? profilePopularTracks.map((track, rank) => {
              const artEntry = albumArtForTrack(track);
              const artMarkup = track.thumbUrl
                ? `<img src="${escapeHtml(track.thumbUrl)}" alt="" loading="lazy" decoding="async">`
                : (artEntry ? albumArtMarkup(artEntry, track.album || track.title) : '<span class="artist-popular-art-placeholder" aria-hidden="true">♪</span>');
              return `<button class="artist-popular-row" type="button" data-track-id="${escapeHtml(String(track.id))}" aria-label="Play ${escapeHtml(track.title)}">
                <span class="artist-popular-rank">${rank + 1}</span>
                <span class="artist-popular-art">${artMarkup}</span>
                <span class="artist-popular-track-meta"><strong>${escapeHtml(track.title || 'Untitled track')}</strong><span>${escapeHtml((track.album || '').trim() || 'Unknown Album')}</span></span>
                <span class="artist-popular-plays">${Math.max(0, Number(track.playCount) || 0).toLocaleString()} <small>plays</small></span>
                <span class="artist-popular-duration">${Number(track.duration) > 0 ? formatTime(Number(track.duration)) : '—'}</span>
                <span class="artist-popular-play-icon" aria-hidden="true">▶</span>
              </button>`;
            }).join('') : '<p class="artist-popular-empty">Your most-played tracks will appear here as you listen to this artist.</p>'}
          </div>
        </section>
        ${profileRadioMarkup}
        <div class="artist-profile-stats" aria-label="Collection statistics">
          <div class="artist-profile-stat"><strong>${profileAlbumCount}</strong><span>Albums in library</span></div>
          <div class="artist-profile-stat"><strong>${profileTracks.length}</strong><span>Tracks</span></div>
          <div class="artist-profile-stat"><strong>${profilePlays.toLocaleString()}</strong><span>Plays</span></div>
        </div>
        <div class="artist-profile-details">
          <section class="artist-profile-panel artist-profile-about">
            <div class="artist-profile-panel-heading">About</div>
            ${profileState.status === 'loading' || profileState.status === 'searching'
              ? '<p class="artist-profile-muted" role="status">Finding verified artist information…</p>'
              : profileState.status === 'chooseArtist'
                ? `<p class="artist-profile-muted">Choose the matching artist entry so Sleeve uses the right biography and dates.</p><div class="artist-profile-candidates">${(profileState.candidates || []).map(candidate => `<button class="artist-profile-candidate" type="button" data-profile-artist-id="${escapeHtml(candidate.id)}"><strong>${escapeHtml(candidate.name)}</strong><span>${escapeHtml([candidate.type, candidate.country, candidate.disambiguation].filter(Boolean).join(' · ') || 'MusicBrainz artist')}</span></button>`).join('')}</div>`
                : profileState.status === 'error'
                  ? `<p class="artist-profile-muted">${escapeHtml(profileState.error || 'Artist details are unavailable right now.')}</p><button class="artist-profile-inline-action" type="button" data-profile-retry>Retry metadata lookup</button>`
                  : profileState.status === 'empty'
                    ? '<p class="artist-profile-muted">No matching verified MusicBrainz artist profile was found. Sleeve will not guess profile details.</p>'
                    : `<div class="artist-profile-facts">${profileState.status === 'stale' ? '<p class="artist-profile-muted">Showing saved profile details while offline. Reconnect and refresh to update them.</p>' : ''}${profileData.country ? `<span><strong>Country</strong>${escapeHtml(profileData.country)}</span>` : ''}${profileData.origin ? `<span><strong>Origin</strong>${escapeHtml(profileData.origin)}</span>` : ''}</div>${profileData.biography ? `<p class="artist-profile-biography">${escapeHtml(profileData.biography)}</p>${profileData.biographyUrl ? `<a class="artist-profile-source" href="${escapeHtml(profileData.biographyUrl)}" target="_blank" rel="noopener noreferrer">Biography source · Wikipedia</a>` : ''}` : '<p class="artist-profile-muted">No linked biography is available for this artist. Verified location and timeline details are shown when available.</p>'}${currentView.artist ? `<a class="artist-profile-source" href="https://open.spotify.com/search/${encodeURIComponent(currentView.artist)}" data-open-spotify-artist target="_blank" rel="noopener noreferrer">Find artist on Spotify</a>` : ''}`}
          </section>
          <section class="artist-profile-panel">
            <div class="artist-profile-panel-heading">Genres in your library</div>
            <div class="artist-profile-tags">${profileGenres.length
              ? profileGenres.slice(0, 8).map(item => `<span class="artist-profile-tag" title="${item.count} track${item.count === 1 ? '' : 's'}">${escapeHtml(item.name)}<small>${item.count}</small></span>`).join('')
              : '<span class="artist-profile-muted">No genre tags found in this artist’s tracks yet.</span>'}</div>
          </section>
          <section class="artist-profile-panel artist-profile-timeline-panel">
            <div class="artist-profile-panel-heading artist-timeline-heading"><span>Artist timeline</span>${profileCatalogState.status === 'loaded' ? `<div class="artist-timeline-actions"><label class="artist-timeline-theme-label">Timeline theme<select class="artist-timeline-theme-select" data-timeline-theme-preset aria-label="Artist timeline theme">${(window.SleeveThemeStudio?.listThemes() || []).map(theme => `<option value="${escapeHtml(theme.id)}" ${theme.id === settings.theme ? 'selected' : ''}>${escapeHtml(theme.name)}</option>`).join('')}</select></label><button class="artist-profile-inline-action artist-timeline-fullscreen" type="button" data-timeline-fullscreen>View full screen</button><button class="artist-profile-inline-action artist-timeline-close" type="button" data-timeline-close aria-label="Close full screen timeline">Close ✕</button></div>` : ''}</div>
            ${(profileState.status === 'loaded' || profileState.status === 'stale') && (profileData.beginDate || profileData.endDate)
              ? `<div class="artist-profile-timeline"><strong>${escapeHtml([profileData.beginDate, profileData.endDate].filter(Boolean).map(value => value.slice(0, 4)).join(' – ') || 'Dates unavailable')}</strong><span>${profileData.endDate ? (profileData.ended ? 'Career dates recorded as ended' : 'Recorded end date') : 'Active since recorded start date'}</span></div>`
              : localYearRange.length
                ? `<div class="artist-profile-timeline"><strong>${localYearRange[0] === localYearRange[1] ? localYearRange[0] : `${localYearRange[0]} – ${localYearRange[1]}`}</strong><span>Your library release years · not the artist’s active years</span></div>`
                : '<p class="artist-profile-muted">Artist active years will appear when verified dates are available.</p>'}
            ${timelineMarkup}
          </section>
          <section class="artist-profile-panel artist-profile-similar">
            <div class="artist-profile-panel-heading">Similar artists</div>
            ${(profileState.status === 'loaded' || profileState.status === 'stale') && profileData.similarArtists && profileData.similarArtists.length
              ? `<div class="artist-profile-similar-list">${profileData.similarArtists.map(artist => {
                  const spotifyUrl = `https://open.spotify.com/search/${encodeURIComponent(artist.name)}`;
                  return `<button class="artist-profile-similar-artist" type="button" data-similar-artist="${escapeHtml(artist.name)}" data-similar-url="${escapeHtml(spotifyUrl)}"><span>${escapeHtml(artist.name)}</span><small>Spotify</small></button>`;
                }).join('')}</div><p class="artist-profile-muted artist-profile-provider-note">Recommendations from ListenBrainz</p>`
              : profileState.status === 'loading' || profileState.status === 'searching'
                ? '<p class="artist-profile-muted">Finding related artists…</p>'
                : profileData.radioError
                  ? `<p class="artist-profile-muted">${escapeHtml(profileData.radioError)}</p>`
                  : '<p class="artist-profile-muted">No similar-artist recommendations are available for this artist yet.</p>'}
          </section>
        </div>
        <section class="artist-discography" aria-label="Artist collection">
          <div class="artist-profile-discography-heading">
            <div><span class="artist-profile-eyebrow">YOUR COLLECTION</span><h3>Albums in your library</h3></div>
            <span>${profileAlbumCount} release${profileAlbumCount === 1 ? '' : 's'}</span>
          </div>
          <p class="artist-release-filter-note">${profileCatalogState.status === 'loaded' ? 'Your owned releases are marked in the full discography below.' : 'Load the full discography to compare your local albums with the artist’s catalog.'}</p>
        </section>
      `;
      profile.querySelector('.artist-profile-photo-btn').addEventListener('click', () => openArtistThumbPicker(currentView.artist));
      const bannerEditor = profile.querySelector('.artist-profile-banner-editor');
      const editBannerButton = profile.querySelector('.artist-profile-edit-banner-btn');
      editBannerButton.addEventListener('click', () => {
        const opening = bannerEditor.hidden;
        bannerEditor.hidden = !opening;
        editBannerButton.setAttribute('aria-expanded', String(opening));
      });
      profile.querySelector('.artist-profile-banner-btn').addEventListener('click', () => openArtistBannerPicker(currentView.artist));
      const bannerFocusRange = profile.querySelector('#artistBannerFocusRange');
      bannerFocusRange.addEventListener('input', () => {
        const focus = Math.max(0, Math.min(100, Number(bannerFocusRange.value)));
        try { localStorage.setItem('sleeveArtistBannerPosition:' + currentView.artist, String(focus)); } catch (_) {}
        const backdrop = profile.querySelector('.artist-profile-backdrop-image');
        if (backdrop) backdrop.style.objectPosition = 'center ' + focus + '%';
        profile.querySelector('#artistBannerFocusValue').textContent = focus + '%';
      });
      const removeBannerButton = profile.querySelector('.artist-profile-remove-banner');
      if (removeBannerButton) removeBannerButton.addEventListener('click', () => clearArtistBanner(currentView.artist));
      const radioOpenPageButton = profile.querySelector('[data-radio-open-page]');
      if (radioOpenPageButton) radioOpenPageButton.addEventListener('click', () => {
        currentView = { type: 'artistRadio', artist: currentView.artist };
        scheduleRender(searchInput.value);
      });
      const radioPlayButton = profile.querySelector('[data-radio-play]');
      if (radioPlayButton) radioPlayButton.addEventListener('click', () => {
        const firstId = radioQueueIds[0];
        const index = firstId == null ? -1 : playlist.findIndex(track => String(track.id) === String(firstId));
        if (index !== -1) playTrackAt(index, true, radioQueueIds);
      });
      const radioRefreshButton = profile.querySelector('[data-radio-refresh]');
      if (radioRefreshButton) radioRefreshButton.addEventListener('click', () => loadArtistProfile(currentView.artist, true));
      profile.querySelectorAll('[data-radio-local-track]').forEach(button => button.addEventListener('click', () => {
        const index = playlist.findIndex(track => String(track.id) === button.dataset.radioLocalTrack);
        if (index !== -1) playTrackAt(index, true, radioQueueIds);
      }));
      profile.querySelectorAll('[data-radio-cover]').forEach(image => image.addEventListener('error', () => {
        image.remove();
        const art = image.closest('.artist-radio-mixed-art');
        if (art) art.textContent = '♫';
      }, { once: true }));
      profile.querySelectorAll('[data-radio-url]').forEach(button => button.addEventListener('click', () => {
        const url = button.dataset.radioUrl;
        if (url && window.electronAPI && typeof window.electronAPI.findMusicOpenUrl === 'function') {
          window.electronAPI.findMusicOpenUrl(url).catch(error => console.warn('Could not open Spotify discovery link:', error));
        }
      }));
      const removePhotoButton = profile.querySelector('.artist-profile-remove-photo');
      if (removePhotoButton) removePhotoButton.addEventListener('click', () => clearArtistThumb(currentView.artist));
      profile.querySelectorAll('[data-profile-artist-id]').forEach(button => {
        button.addEventListener('click', () => {
          const candidate = (profileState.candidates || []).find(item => item.id === button.dataset.profileArtistId);
          if (candidate) fetchArtistProfile(currentView.artist, candidate, profileState.forceRefresh === true);
        });
      });
      const profileRetryButton = profile.querySelector('[data-profile-retry]');
      if (profileRetryButton) profileRetryButton.addEventListener('click', () => loadArtistProfile(currentView.artist, true));
      const timelineLoadButton = profile.querySelector('[data-timeline-load]');
      if (timelineLoadButton) timelineLoadButton.addEventListener('click', () => loadArtistDiscography(currentView.artist));
      const timelinePanel = profile.querySelector('.artist-profile-timeline-panel');
      const timelineFullscreenButton = profile.querySelector('[data-timeline-fullscreen]');
      const timelineCloseButton = profile.querySelector('[data-timeline-close]');
      const timelineThemeSelect = profile.querySelector('[data-timeline-theme-preset]');
      const applyTimelineTheme = themeId => {
        const theme = (window.SleeveThemeStudio?.listThemes() || []).find(item => item.id === themeId);
        if (!timelinePanel || !theme) return;
        const palette = theme.palette;
        const vars = {
          '--bg': palette.bg,
          '--bg-elevated': palette.bgElevated,
          '--bg-elevated-2': palette.bgElevated2,
          '--bg-card': palette.bgCard,
          '--text': palette.text,
          '--text-dim': palette.textDim,
          '--text-dimmer': palette.textDimmer,
          '--timeline-accent': palette.accent,
          '--timeline-accent-soft': 'color-mix(in srgb, ' + palette.accent + ' 16%, transparent)'
        };
        Object.entries(vars).forEach(([name, value]) => timelinePanel.style.setProperty(name, value));
        timelinePanel.dataset.timelineTheme = themeId;
      };
      if (timelineThemeSelect) {
        applyTimelineTheme(timelineThemeSelect.value || settings.theme);
        timelineThemeSelect.addEventListener('change', () => applyTimelineTheme(timelineThemeSelect.value));
      }
      const exitTimelineFullscreen = async () => {
        if (!timelinePanel) return;
        if (document.fullscreenElement === timelinePanel && document.exitFullscreen) {
          try { await document.exitFullscreen(); } catch (error) { console.warn('Could not exit timeline fullscreen:', error); }
        }
        timelinePanel.classList.remove('is-expanded');
      };
      if (timelineFullscreenButton) timelineFullscreenButton.addEventListener('click', async () => {
        if (!timelinePanel) return;
        try {
          if (timelinePanel.requestFullscreen) await timelinePanel.requestFullscreen();
          else timelinePanel.classList.add('is-expanded');
        } catch (error) {
          timelinePanel.classList.add('is-expanded');
          console.warn('Timeline fullscreen is unavailable:', error);
        }
      });
      if (timelineCloseButton) timelineCloseButton.addEventListener('click', exitTimelineFullscreen);
      const timelineContainer = profile.querySelector('.artist-full-timeline');
      if (timelineContainer) {
        const hoverDate = timelineContainer.querySelector('.artist-timeline-hover-date');
        const showTimelineDate = item => {
          if (!hoverDate || !item) return;
          hoverDate.textContent = item.dataset.timelineDate || 'Date unavailable';
          hoverDate.classList.add('is-active');
        };
        timelineContainer.addEventListener('pointerover', event => {
          const item = event.target.closest('.artist-timeline-release');
          if (item && timelineContainer.contains(item)) showTimelineDate(item);
        });
        timelineContainer.addEventListener('focusin', event => {
          const item = event.target.closest('.artist-timeline-release');
          if (item) showTimelineDate(item);
        });
        timelineContainer.addEventListener('pointerleave', () => {
          if (hoverDate) {
            hoverDate.textContent = 'Hover over a release to see its date';
            hoverDate.classList.remove('is-active');
          }
        });
        timelineContainer.querySelectorAll('.artist-timeline-release-art img').forEach(image => image.addEventListener('error', () => { image.hidden = true; }, { once: true }));
      }
      const openSpotifyExternally = async url => {
        if (!url || !window.electronAPI || typeof window.electronAPI.findMusicOpenUrl !== 'function') return;
        try { await window.electronAPI.findMusicOpenUrl(url); }
        catch (error) { console.warn('Could not open Spotify link:', error); }
      };
      profile.querySelectorAll('[data-open-spotify-artist]').forEach(link => {
        link.addEventListener('click', event => {
          event.preventDefault();
          openSpotifyExternally(link.href);
        });
      });
      profile.querySelectorAll('[data-similar-artist]').forEach(button => {
        button.addEventListener('click', () => openSpotifyExternally(button.dataset.similarUrl || ''));
      });
      profile.querySelectorAll('.artist-release-filter:not(:disabled)').forEach(button => {
        const filter = button.dataset.releaseFilter;
        button.classList.toggle('active', (currentView.artistReleaseFilter || 'popular') === filter);
        button.setAttribute('aria-pressed', String((currentView.artistReleaseFilter || 'popular') === filter));
        button.addEventListener('click', () => {
          currentView.artistReleaseFilter = filter;
          scheduleRender(searchInput.value);
        });
      });
      profile.querySelectorAll('.artist-popular-row').forEach(row => {
        row.addEventListener('click', () => {
          const trackIndex = playlist.findIndex(track => String(track.id) === row.dataset.trackId);
          if (trackIndex !== -1) playTrackAt(trackIndex, true, profileTracks.map(track => track.id));
        });
      });
      cardGrid.appendChild(profile);
      const radioIsDue = profileState.profile && Date.now() - Number(profileState.profile.generatedAt || 0) >= 24 * 60 * 60 * 1000;
      if (profileState.status === 'idle' || radioIsDue) loadArtistProfile(currentView.artist, Boolean(radioIsDue));

      // Phase 6.2 — compare the full MusicBrainz release-group catalog with local albums.
      const catalogState = profileCatalogState;
      const catalogSection = document.createElement('section');
      catalogSection.className = 'artist-catalog-section';
      catalogSection.setAttribute('aria-label', 'Full artist discography');
      const catalogReleases = Array.isArray(catalogState.releaseGroups) ? catalogState.releaseGroups : [];
      const localAlbumIndex = new Map();
      getAlbumsForArtist(currentView.artist).forEach(album => {
        const titleKey = normalizeDiscographyTitle(album.name);
        if (!titleKey) return;
        const existing = localAlbumIndex.get(titleKey);
        if (!existing || album.tracks.length > existing.tracks.length) localAlbumIndex.set(titleKey, album);
      });
      const ownedCatalogCount = catalogState.status === 'loaded'
        ? catalogReleases.filter(release => getLocalAlbumMatchForRelease(currentView.artist, release, localAlbumIndex)).length
        : 0;
      const missingCatalogCount = catalogState.status === 'loaded' ? catalogReleases.length - ownedCatalogCount : 0;
      let catalogContent = '';

      if (catalogState.status === 'idle'){
        catalogContent = `
          <div class="artist-catalog-intro">
            <p>Browse albums, singles, EPs, compilations, and live releases from the public music catalog. Sleeve will compare release titles with the albums in your library.</p>
            <button class="artist-catalog-primary" type="button" data-catalog-load>Load full discography</button>
          </div>`;
      } else if (catalogState.status === 'searching'){
        catalogContent = '<p class="artist-catalog-status" role="status">Finding the matching artist in MusicBrainz…</p>';
      } else if (catalogState.status === 'chooseArtist'){
        catalogContent = `
          <p class="artist-catalog-status">Choose the correct artist entry before loading releases. This prevents mixing up artists with similar names.</p>
          <div class="artist-catalog-candidates">
            ${(catalogState.candidates || []).map(candidate => `
              <button class="artist-catalog-candidate" type="button" data-catalog-artist-id="${escapeHtml(candidate.id)}">
                <strong>${escapeHtml(candidate.name)}</strong>
                <span>${escapeHtml([candidate.type, candidate.country, candidate.disambiguation].filter(Boolean).join(' · ') || 'Artist entry')}</span>
                <small>${candidate.score ? `Match score ${candidate.score}` : 'Catalog artist'}</small>
              </button>`).join('')}
          </div>`;
      } else if (catalogState.status === 'loading'){
        catalogContent = `<p class="artist-catalog-status" role="status">Loading releases for ${escapeHtml(catalogState.selectedArtist && catalogState.selectedArtist.name || currentView.artist)}…</p>`;
      } else if (catalogState.status === 'error'){
        catalogContent = `
          <p class="artist-catalog-error" role="alert">${escapeHtml(catalogState.error || 'The discography could not be loaded.')}</p>
          <button class="artist-catalog-primary" type="button" data-catalog-retry>${catalogState.selectedArtist ? 'Retry loading releases' : 'Try again'}</button>`;
      } else if (catalogState.status === 'empty'){
        catalogContent = `
          <p class="artist-catalog-status">No matching artist entry was found. Check the artist name in your local track metadata.</p>
          <button class="artist-catalog-primary" type="button" data-catalog-load>Search again</button>`;
      } else if (catalogState.status === 'loaded'){
        const filter = currentView.artistCatalogFilter || 'all';
        const filterLabels = [
          ['all', 'All'], ['albums', 'Albums'], ['singles', 'Singles'], ['eps', 'EPs'],
          ['compilations', 'Compilations'], ['live', 'Live'], ['other', 'Other']
        ];
        const filteredReleases = catalogReleases.filter(release => filter === 'all' || getDiscographyCategories(release).includes(filter));
        const categoryCount = category => catalogReleases.filter(release => category === 'all' || getDiscographyCategories(release).includes(category)).length;
        const releaseCards = filteredReleases.map(release => {
          const localMatch = getLocalAlbumMatchForRelease(currentView.artist, release, localAlbumIndex);
          const year = String(release.firstReleaseDate || '').slice(0, 4);
          const typeLabel = [release.primaryType, ...(release.secondaryTypes || [])].filter(Boolean).join(' · ') || 'Release';
          const spotifySearchUrl = `https://open.spotify.com/search/${encodeURIComponent(`${currentView.artist} ${release.title}`)}`;
          return `
            <article class="artist-catalog-release${localMatch ? ' is-owned' : ' is-missing'}">
              <div class="artist-catalog-art">
                ${release.coverArtUrl ? `<img src="${escapeHtml(release.coverArtUrl)}" alt="" loading="lazy" decoding="async">` : ''}
                <span class="artist-catalog-art-fallback" ${release.coverArtUrl ? 'hidden' : ''} aria-hidden="true">♫</span>
              </div>
              <div class="artist-catalog-release-meta">
                <strong title="${escapeHtml(release.title)}">${escapeHtml(release.title)}</strong>
                <span>${escapeHtml([year, typeLabel].filter(Boolean).join(' · '))}</span>
                <span class="artist-catalog-ownership">${localMatch ? `In your library · ${localMatch.tracks.length} track${localMatch.tracks.length === 1 ? '' : 's'}` : 'Not in your library'}</span>
              </div>
              ${localMatch
                ? `<button class="artist-catalog-open-local" type="button" data-open-local-album="${escapeHtml(localMatch.name)}">Open album</button>`
                : `<button class="artist-catalog-open-external" type="button" data-open-catalog-release="${escapeHtml(spotifySearchUrl)}">View release on Spotify</button>`}
            </article>`;
        }).join('');
        catalogContent = `
          <div class="artist-catalog-summary">
            <span>${catalogReleases.length} releases</span>
            <span class="artist-catalog-owned-count">${ownedCatalogCount} in your library</span>
            <span class="artist-catalog-missing-count">${missingCatalogCount} missing</span>
          </div>
          <div class="artist-catalog-filters" role="group" aria-label="Filter full discography">
            ${filterLabels.map(([value, label]) => `
              <button class="artist-catalog-filter${filter === value ? ' active' : ''}" type="button" data-catalog-filter="${value}" aria-pressed="${filter === value}">
                ${label}<span>${categoryCount(value)}</span>
              </button>`).join('')}
          </div>
          <div class="artist-catalog-grid">
            ${releaseCards || '<p class="artist-catalog-status">There are no releases in this category.</p>'}
          </div>
          ${catalogState.truncated ? '<p class="artist-catalog-status">This artist has a very large catalog. The first 500 release groups are shown.</p>' : ''}
          <div class="artist-catalog-footer">
            <span>MusicBrainz catalog · Matches use artist and normalized album title; alternate editions may appear separately.</span>
            <button class="artist-catalog-refresh" type="button" data-catalog-refresh>Refresh catalog</button>
          </div>`;
      }

      const selectedCatalogArtist = catalogState.selectedArtist;
      catalogSection.innerHTML = `
        <div class="artist-catalog-heading">
          <div><span class="artist-profile-eyebrow">ARTIST CATALOG</span><h3>Full discography</h3></div>
          ${catalogState.status === 'loaded' && selectedCatalogArtist ? `<span class="artist-catalog-provider-name">${escapeHtml(selectedCatalogArtist.name)}</span>` : ''}
        </div>
        ${catalogContent}
      `;
      const catalogLoadButton = catalogSection.querySelector('[data-catalog-load]');
      if (catalogLoadButton) catalogLoadButton.addEventListener('click', () => loadArtistDiscography(currentView.artist));
      catalogSection.querySelectorAll('[data-catalog-artist-id]').forEach(button => {
        button.addEventListener('click', () => {
          const candidate = (catalogState.candidates || []).find(item => item.id === button.dataset.catalogArtistId);
          if (candidate) fetchArtistDiscography(currentView.artist, candidate, catalogState.forceRefresh === true);
        });
      });
      const catalogRetryButton = catalogSection.querySelector('[data-catalog-retry]');
      if (catalogRetryButton) catalogRetryButton.addEventListener('click', () => {
        if (selectedCatalogArtist) fetchArtistDiscography(currentView.artist, selectedCatalogArtist);
        else loadArtistDiscography(currentView.artist);
      });
      catalogSection.querySelectorAll('[data-catalog-filter]').forEach(button => {
        button.addEventListener('click', () => {
          currentView.artistCatalogFilter = button.dataset.catalogFilter;
          scheduleRender(searchInput.value);
        });
      });
      catalogSection.querySelectorAll('[data-open-local-album]').forEach(button => {
        button.addEventListener('click', () => {
          currentView = { type: 'album', artist: currentView.artist, album: button.dataset.openLocalAlbum };
          scheduleRender(searchInput.value);
        });
      });
      catalogSection.querySelectorAll('[data-open-catalog-release]').forEach(button => {
        button.addEventListener('click', async () => {
          const url = button.dataset.openCatalogRelease;
          if (!url || !window.electronAPI || typeof window.electronAPI.findMusicOpenUrl !== 'function') return;
          try { await window.electronAPI.findMusicOpenUrl(url); }
          catch (error) { console.warn('Could not open Spotify release search:', error); }
        });
      });
      const catalogRefreshButton = catalogSection.querySelector('[data-catalog-refresh]');
      if (catalogRefreshButton) catalogRefreshButton.addEventListener('click', () => loadArtistDiscography(currentView.artist, true));
      catalogSection.querySelectorAll('.artist-catalog-art img').forEach(image => {
        image.addEventListener('error', () => {
          image.hidden = true;
          const fallback = image.parentElement.querySelector('.artist-catalog-art-fallback');
          if (fallback) fallback.hidden = false;
        }, { once: true });
      });
      cardGrid.appendChild(catalogSection);

      pagedItems.forEach(({ name, tracks }) => {
        if (catalogState.status === 'loaded') return;
        const key = albumKey(currentView.artist, name);
        const entry = albumThumbs.get(key);
        const thumbUrl = entry ? entry.url : null;
        const card = document.createElement('div');
        card.className = 'card';
        const cardArtInner = albumArtMarkup(entry, name);
        const thumbClearHtml = thumbUrl
          ? `<button class="card-thumb-clear-btn" type="button" title="Remove thumbnail">&times;</button>`
          : '';
        card.innerHTML = `
          <div class="card-art">${cardArtInner}</div>
          <button class="card-thumb-btn" type="button" title="Set album thumbnail"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>
          <button class="album-pin-toggle" type="button" aria-pressed="${isAlbumPinned(currentView.artist, name)}" title="${isAlbumPinned(currentView.artist, name) ? 'Unpin album' : 'Pin album'}">${isAlbumPinned(currentView.artist, name) ? '★ Pinned' : '☆ Pin album'}</button>
          ${thumbClearHtml}
          <div class="card-title">${escapeHtml(name)}</div>
          <div class="card-sub">${tracks.length} track${tracks.length === 1 ? '' : 's'}</div>
        `;
        card.addEventListener('click', (e) => {
          if (e.target.closest('.card-thumb-btn') || e.target.closest('.card-thumb-clear-btn') || e.target.closest('.album-pin-toggle')) return;
          currentView = { type: 'album', artist: currentView.artist, album: name };
          scheduleRender();
        });
        card.querySelector('.card-thumb-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          openAlbumThumbPicker(key);
        });
        card.querySelector('.album-pin-toggle').addEventListener('click', (e) => {
          e.stopPropagation();
          togglePinnedAlbum(currentView.artist, name);
        });
        const albumClearBtn = card.querySelector('.card-thumb-clear-btn');
        if (albumClearBtn) albumClearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          clearAlbumThumb(key);
        });
        cardGrid.appendChild(card);
      });

      // Phase 6.1.4 — local playlist appearances and locally imported music videos.
      // These sections use existing playlist IDs and media tracks as their source of truth.
      const artistPlaylists = getArtistPlaylistAppearances(currentView.artist);
      const artistVideos = getArtistMusicVideos(currentView.artist);
      const visibleArtistVideos = currentView.artistVideosExpanded
        ? artistVideos
        : artistVideos.slice(0, 4);
      visibleArtistVideos.forEach(probeVideoDuration);
      const relatedSections = document.createElement('section');
      relatedSections.className = 'artist-related-sections';
      relatedSections.setAttribute('aria-label', 'Artist playlists and music videos');
      relatedSections.innerHTML = `
        <section class="artist-related-section" aria-label="Featuring this artist">
          <div class="artist-related-heading">
            <div><span class="artist-profile-eyebrow">IN YOUR PLAYLISTS</span><h3>Featuring this artist</h3></div>
            <span class="artist-related-count">${artistPlaylists.length} playlist${artistPlaylists.length === 1 ? '' : 's'}</span>
          </div>
          <div class="artist-featured-playlists">
            ${artistPlaylists.length ? artistPlaylists.map(({ playlist: pl, matchedTracks, totalTrackCount }) => {
              const firstTrack = matchedTracks[0];
              const artEntry = pl.thumb
                ? { url: pl.thumb, kind: 'image' }
                : (firstTrack.thumbUrl
                  ? { url: firstTrack.thumbUrl, kind: firstTrack.thumbKind || 'image' }
                  : albumArtForTrack(firstTrack));
              const artMarkup = artEntry && artEntry.url
                ? (artEntry.kind === 'video'
                  ? `<video src="${escapeHtml(artEntry.url)}" muted playsinline preload="metadata" aria-hidden="true"></video>`
                  : `<img src="${escapeHtml(artEntry.url)}" alt="" loading="lazy" decoding="async">`)
                : '<span aria-hidden="true">♫</span>';
              return `<button class="artist-featured-playlist" type="button" data-playlist-id="${escapeHtml(String(pl.id))}" aria-label="Open playlist ${escapeHtml(pl.name)}">
                <span class="artist-featured-playlist-art">${artMarkup}</span>
                <span class="artist-featured-playlist-meta"><strong>${escapeHtml(pl.name)}</strong><span>${matchedTracks.length} song${matchedTracks.length === 1 ? '' : 's'} by this artist · ${totalTrackCount} total</span></span>
                <span class="artist-featured-playlist-open" aria-hidden="true">›</span>
              </button>`;
            }).join('') : '<p class="artist-related-empty">Music playlists containing this artist’s tracks will appear here.</p>'}
          </div>
        </section>
        <section class="artist-related-section" aria-label="Music videos">
          <div class="artist-related-heading">
            <div><span class="artist-profile-eyebrow">YOUR LOCAL MEDIA</span><h3>Music Videos</h3></div>
            <span class="artist-related-count">${artistVideos.length} video${artistVideos.length === 1 ? '' : 's'}</span>
          </div>
          <div class="artist-music-videos">
            ${artistVideos.length ? visibleArtistVideos.map(track => {
              const artMarkup = track.thumbUrl
                ? (track.thumbKind === 'video'
                  ? `<video src="${escapeHtml(track.thumbUrl)}" muted loop autoplay playsinline preload="metadata" aria-hidden="true"></video>`
                  : `<img src="${escapeHtml(track.thumbUrl)}" alt="" loading="lazy" decoding="async">`)
                : '<span class="artist-video-placeholder" aria-hidden="true">▣</span>';
              return `<button class="artist-video-card" type="button" data-video-track-id="${escapeHtml(String(track.id))}" aria-label="Play video ${escapeHtml(track.title || 'Untitled video')}">
                <span class="artist-video-art">${artMarkup}<span class="artist-video-play" aria-hidden="true">▶</span></span>
                <span class="artist-video-meta"><strong>${escapeHtml(track.title || 'Untitled video')}</strong><span>${track.duration > 0 ? formatTime(track.duration) : 'Local video'}</span></span>
              </button>`;
            }).join('') : '<p class="artist-related-empty">No local videos are tagged with this artist yet. Add a video, then set its Artist in Edit metadata to show it here.</p>'}
          </div>
          ${artistVideos.length > 4 ? `<button class="artist-videos-toggle" type="button" data-artist-videos-toggle>${currentView.artistVideosExpanded ? 'Show fewer' : `Show all ${artistVideos.length} videos`}</button>` : ''}
        </section>
      `;
      relatedSections.querySelectorAll('.artist-featured-playlist').forEach(button => {
        button.addEventListener('click', () => {
          const targetPlaylist = playlists.find(pl => String(pl.id) === button.dataset.playlistId);
          if (!targetPlaylist) return;
          currentView = { type: 'playlist', id: targetPlaylist.id };
          queueIds = targetPlaylist.trackIds.slice();
          activeQueueIds = queueIds.slice();
          if (shuffleEnabled) queueIds = shuffleArray(queueIds);
          scheduleRender(searchInput.value);
        });
      });
      relatedSections.querySelectorAll('.artist-video-card').forEach(button => {
        button.addEventListener('click', () => {
          const trackId = Number(button.dataset.videoTrackId);
          const trackIndex = playlist.findIndex(track => track.id === trackId && track.kind === 'video');
          if (trackIndex === -1) return;
          const artistVideoIds = artistVideos.map(track => track.id);
          playTrackAt(trackIndex, true, artistVideoIds);
        });
      });
      const videosToggle = relatedSections.querySelector('[data-artist-videos-toggle]');
      if (videosToggle) videosToggle.addEventListener('click', () => {
        currentView.artistVideosExpanded = !currentView.artistVideosExpanded;
        scheduleRender(searchInput.value);
      });
      cardGrid.appendChild(relatedSections);
    } else if (isArtistRadio) {
      const profileState = getArtistProfileState(currentView.artist);
      const profileData = profileState.profile || {};
      const radioMix = window.SleeveTasteAnalysis && typeof window.SleeveTasteAnalysis.buildArtistRadioMix === 'function'
        ? window.SleeveTasteAnalysis.buildArtistRadioMix(playlist, currentView.artist, profileData.similarArtists, profileData.radioTracks)
        : (radioArtist ? radioArtist.tracks : []).filter(track => track.kind !== 'video').map(track => ({ kind: 'owned', source: 'artist', track }));
      const localTracks = radioMix.filter(item => item.kind === 'owned').map(item => item.track);
      const discoveries = radioMix.filter(item => item.kind === 'discovery').map(item => item.track);
      const artistThumb = artistThumbs.get(currentView.artist);
      const leadTrack = localTracks[0];
      const coverUrl = artistThumb && artistThumb.url ? artistThumb.url : (leadTrack && leadTrack.thumbUrl || '');
      const page = document.createElement('section');
      page.className = 'artist-radio-page';
      page.setAttribute('aria-label', currentView.artist + ' Radio playlist');
      const localIds = localTracks.map(track => track.id);
      const totalSeconds = localTracks.reduce((sum, track) => sum + Math.max(0, Number(track.duration) || 0), 0);
      const durationLabel = totalSeconds > 0 ? formatTime(totalSeconds) : '';
      page.innerHTML = `
        <header class="artist-radio-page-hero"${coverUrl ? ` style="--artist-radio-page-image:url('${escapeHtml(coverUrl)}')"` : ''}>
          <div class="artist-radio-page-cover">${coverUrl ? `<img src="${escapeHtml(coverUrl)}" alt="" loading="lazy" decoding="async">` : '<span aria-hidden="true">♫</span>'}</div>
          <div class="artist-radio-page-heading">
            <span class="artist-radio-eyebrow">SLEEVE PRESENTS · ARTIST RADIO</span>
            <h2>${escapeHtml(currentView.artist)} Radio</h2>
            <p>Your artist, similar artists from your library and fresh discoveries</p>
            <span class="artist-radio-page-meta">${radioMix.length} songs · ${localTracks.length} in your library · ${discoveries.length} discoveries${durationLabel ? ' · ' + durationLabel : ''}</span>
          </div>
        </header>
        <div class="artist-radio-page-toolbar">
          <button class="artist-radio-primary artist-radio-page-play" type="button" data-radio-page-play ${localIds.length ? '' : 'disabled'}>▶ Play library tracks</button>
          <button class="artist-radio-secondary" type="button" data-radio-page-shuffle ${localIds.length ? '' : 'disabled'}>⇄ Shuffle</button>
          <button class="artist-radio-secondary" type="button" data-radio-page-refresh>↻ Refresh</button>
          <span class="artist-radio-refresh-note">${profileData.generatedAt ? 'Updated ' + new Date(profileData.generatedAt).toLocaleDateString() : 'Building your daily mix'}</span>
        </div>
        <div class="artist-radio-page-list-wrap">
          <div class="artist-radio-page-list-head"><span>#</span><span>Title</span><span>Album</span><span>Source</span><span>Length / Links</span></div>
          <div class="artist-radio-page-list">
            ${radioMix.map((item, index) => {
              const track = item.track;
              if (item.kind === 'owned') {
                const art = track.thumbUrl ? `<img src="${escapeHtml(track.thumbUrl)}" alt="" loading="lazy" decoding="async">`
                  : (albumArtForTrack(track) ? albumArtMarkup(albumArtForTrack(track), track.album || track.title) : '<span>♫</span>');
                return `<button class="artist-radio-page-row is-owned${playlist[currentIndex] && playlist[currentIndex].id === track.id ? ' is-playing' : ''}" type="button" data-radio-page-local="${escapeHtml(String(track.id))}">
                  <span class="artist-radio-page-number">${index + 1}</span>
                  <span class="artist-radio-page-track"><span class="artist-radio-page-thumb">${art}</span><span><strong>${escapeHtml(track.title || 'Untitled')}</strong><small>${escapeHtml(track.artist || currentView.artist)}</small></span></span>
                  <span class="artist-radio-page-album">${escapeHtml(track.album || 'Unknown Album')}</span>
                  <span class="artist-radio-page-source">${item.source === 'similar' ? 'Similar artist · In your library' : 'In your library'}</span>
                  <span class="artist-radio-page-duration">${Number(track.duration) > 0 ? formatTime(Number(track.duration)) : '—'}</span>
                </button>`;
              }
              const art = track.coverArtUrl
                ? `<img data-radio-cover src="${escapeHtml(track.coverArtUrl)}" alt="" loading="lazy" decoding="async">`
                : '<span>♫</span>';
              return `<article class="artist-radio-page-row is-discovery">
                <span class="artist-radio-page-number">${index + 1}</span>
                <span class="artist-radio-page-track"><span class="artist-radio-page-thumb artist-radio-page-discovery-art">${art}</span><span><strong>${escapeHtml(track.title || 'Untitled')}</strong><small>${escapeHtml(track.artist || 'Related artist')}</small></span></span>
                <span class="artist-radio-page-album">${escapeHtml(track.album || 'Recommended')}</span>
                <span class="artist-radio-page-source">New discovery</span>
                <span class="artist-radio-page-links">
                  <button type="button" data-radio-page-url="${escapeHtml(track.spotifyTrackUrl || '')}" aria-label="Open track on Spotify">Track</button>
                  <button type="button" data-radio-page-url="${escapeHtml(track.spotifyAlbumUrl || '')}" aria-label="Open album on Spotify">Album</button>
                  <button type="button" data-radio-page-url="${escapeHtml(track.spotifyArtistUrl || '')}" aria-label="Open artist on Spotify">Artist</button>
                </span>
              </article>`;
            }).join('')}
          </div>
          ${!radioMix.length ? '<p class="artist-radio-page-empty">Your Artist Radio is being prepared. Check back after Sleeve finds recommendations.</p>' : ''}
        </div>
        <p class="artist-radio-disclaimer">Sleeve plays tracks from your library. New discoveries are shown with album art when available and open in Spotify.</p>`;
      const playRadio = ids => {
        const firstId = ids[0];
        const index = playlist.findIndex(track => String(track.id) === String(firstId));
        if (index !== -1) playTrackAt(index, true, ids);
      };
      page.querySelector('[data-radio-page-play]')?.addEventListener('click', () => playRadio(localIds));
      page.querySelector('[data-radio-page-shuffle]')?.addEventListener('click', () => {
        const shuffled = localIds.slice();
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        playRadio(shuffled);
      });
      page.querySelector('[data-radio-page-refresh]')?.addEventListener('click', () => loadArtistProfile(currentView.artist, true));
      page.querySelectorAll('[data-radio-page-local]').forEach(row => row.addEventListener('click', () => {
        const index = playlist.findIndex(track => String(track.id) === row.dataset.radioPageLocal);
        if (index !== -1) playTrackAt(index, true, localIds);
      }));
      page.querySelectorAll('[data-radio-cover]').forEach(image => image.addEventListener('error', () => {
        image.remove();
        const art = image.closest('.artist-radio-page-thumb');
        if (art) art.textContent = '♫';
      }, { once: true }));
      page.querySelectorAll('[data-radio-page-url]').forEach(button => button.addEventListener('click', async () => {
        const url = button.dataset.radioPageUrl;
        if (url && window.electronAPI && typeof window.electronAPI.findMusicOpenUrl === 'function') {
          try { await window.electronAPI.findMusicOpenUrl(url); }
          catch (error) { console.warn('Could not open Spotify discovery:', error); }
        }
      }));
      albumDetail.appendChild(page);
      const radioIsDue = profileData.generatedAt && Date.now() - Number(profileData.generatedAt) >= 24 * 60 * 60 * 1000;
      if (profileState.status === 'idle' || radioIsDue) loadArtistProfile(currentView.artist, Boolean(radioIsDue));
    } else if (isBrowse){
      cardGrid.classList.add('browse-grid');
      cardGrid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(200px, 1fr))';
      cardGrid.style.gap = '10px';
      const icon = currentView.mode === 'year' ? CALENDAR_ICON : GENRE_ICON;
      pagedItems.forEach(({ name, tracks }) => {
        const card = document.createElement('div');
        card.className = 'browse-card';
        card.innerHTML = `
          <div class="browse-card-icon">${icon}</div>
          <div class="browse-card-text">
            <div class="browse-card-title">${escapeHtml(name)}</div>
            <div class="browse-card-sub">${tracks.length} track${tracks.length === 1 ? '' : 's'}</div>
          </div>
        `;
        card.addEventListener('click', () => {
          currentView = { type: 'browseGroup', mode: currentView.mode, value: name };
          scheduleRender();
        });
        cardGrid.appendChild(card);
      });
    } else if (isGroupedHome){
      cardGrid.classList.remove('virtual-track-grid');
      cardGrid.style.paddingTop = '';
      cardGrid.style.paddingBottom = '';
      virtualLastWindowStart = -1;
      virtualLastWindowEnd = -1;
      virtualLastMode = '';
      const sections = groupVisibleForHome(visible, 'artist');
      sections.forEach(section => {
        const header = document.createElement('div');
        header.className = 'card-grid-section-header';
        header.innerHTML = `<span>${escapeHtml(section.name)}</span><span class="card-grid-section-count">${section.items.length} song${section.items.length === 1 ? '' : 's'}</span>`;
        cardGrid.appendChild(header);
        const groupIds = section.items.map(({ t }) => t.id);
        section.items.forEach(({ t, i }) => {
          cardGrid.appendChild(buildFlatTrackCard(t, i, false, groupIds));
        });
      });
    } else {
    const virtual = getVirtualWindow(pagedItems.length, 220, settings.cardGap);
    cardGrid.classList.toggle('virtual-track-grid', virtual.enabled);
    cardGrid.classList.toggle('no-entrance-anim', skipSidebar);
    if (virtual.enabled) {
      cardGrid.style.paddingTop = `${virtual.before * virtual.rowSpan}px`;
      cardGrid.style.paddingBottom = `${virtual.after * virtual.rowSpan}px`;
      virtualLastWindowStart = virtual.start;
      virtualLastWindowEnd = virtual.end;
      virtualLastMode = `${currentView.type}|${settings.view}|${settings.cardSize}|${settings.cardGap}`;
    } else {
      cardGrid.style.paddingTop = '';
      cardGrid.style.paddingBottom = '';
      virtualLastWindowStart = -1;
      virtualLastWindowEnd = -1;
      virtualLastMode = '';
    }
    const renderVisible = virtual.enabled ? pagedItems.slice(virtual.start, virtual.end) : pagedItems;
    renderVisible.forEach(({ t, i }) => {
      cardGrid.appendChild(buildFlatTrackCard(t, i, !!activePlaylist));
    });
    }

    if (activePlaylist && Array.isArray(activePlaylist.externalTracks) && activePlaylist.externalTracks.length) {
      const discoverySection = document.createElement('section');
      discoverySection.className = 'taste-discovery-tracks';
      discoverySection.setAttribute('aria-label', 'Discovered songs');
      discoverySection.innerHTML = '<div class="artist-section-heading"><div><span class="artist-profile-eyebrow">NEW DISCOVERIES</span><h3>Recommended for your taste</h3></div><span class="artist-popular-caption">Opens in Spotify</span></div>';
      activePlaylist.externalTracks.forEach(track => {
        if (!track || !track.title || !track.artist) return;
        const row = document.createElement('div');
        row.className = 'artist-popular-row taste-discovery-row';
        const meta = document.createElement('span');
        meta.className = 'artist-popular-track-meta';
        const title = document.createElement('strong');
        title.textContent = track.title;
        const artist = document.createElement('span');
        artist.textContent = [track.artist, track.album].filter(Boolean).join(' · ');
        meta.append(title, artist);
        const source = document.createElement('span');
        source.className = 'artist-popular-duration';
        source.textContent = 'Discovery';
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'artist-profile-inline-action';
        open.textContent = 'Play on Spotify ↗';
        open.addEventListener('click', async event => {
          event.stopPropagation();
          const url = track.spotifyUrl || 'https://open.spotify.com/search/' + encodeURIComponent(track.title + ' ' + track.artist);
          if (window.electronAPI && typeof window.electronAPI.findMusicOpenUrl === 'function') {
            try { await window.electronAPI.findMusicOpenUrl(url); }
            catch (error) { console.warn('[Sleeve Taste Mix] Could not open Spotify:', error); }
          }
        });
        row.append(meta, source, open);
        discoverySection.appendChild(row);
      });
      cardGrid.appendChild(discoverySection);
      cardGrid.style.display = 'grid';
      emptyMain.style.display = 'none';
    }

    renderPlaylistList();
    if (typeof window.updatePaginationControls === 'function') {
      window.updatePaginationControls(paginationSource ? paginationSource.length : 0);
    }
    renderAmazonMusicHome(query);
    renderTrackSelection();
  }

  let searchDebounceTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounceTimer);
    if (settings.appPreset === 'amazonMusic') amazonMusicPage = 1;
    searchDebounceTimer = setTimeout(() => scheduleRender(searchInput.value), 70);
  });

  function setPlayingUI(isPlaying){
    playIcon.innerHTML = isPlaying ? ICON_PAUSE : ICON_PLAY;
    disc.classList.toggle('spinning', isPlaying);
    stageDisc.classList.toggle('spinning', isPlaying);
    if (lyricsSyncPlayIcon) lyricsSyncPlayIcon.innerHTML = isPlaying ? ICON_PAUSE : ICON_PLAY;
  }

  function updateTimeDisplay(cur, dur){
    if (!seeking){
      seekBar.max = dur || 0;
      seekBar.value = cur || 0;
      curTimeEl.textContent = formatTime(cur);
      durTimeEl.textContent = formatTime(dur);
      setRangeProgress(seekBar);
    }
    updateLyricsHighlight(cur);
    if (lyricsModal.classList.contains('open') && lyricsSyncPane.style.display !== 'none'){
      lyricsSyncTime.textContent = formatTime(cur);
    }
  }

  function setRangeProgress(el){
    const max = parseFloat(el.max) || 0;
    const pct = max > 0 ? (parseFloat(el.value) / max) * 100 : 0;
    el.style.setProperty('--range-progress', `${pct}%`);
  }

  function formatTime(sec){
    if (!isFinite(sec) || isNaN(sec)) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2,'0')}`;
  }

  function stopEverything(){
    stopStemPlayback();
    if (currentEngine === 'wasm') wasmPause();
    else { try{ mediaEl.pause(); }catch(e){} }
    setPlayingUI(false);
  }

  function updateNowPlayingText(track, index){
    npTitle.textContent = track.title;
    npSub.textContent = `${index + 1} of ${playlist.length}`;
    stageTitle.textContent = track.title;
    stageSub.textContent = settings.appPreset === 'spotify'
      ? ((track.artist || '').trim() || (track.kind === 'video' ? 'Video' : 'Unknown artist'))
      : `${index + 1} of ${playlist.length}`;
    stageBadge.style.display = 'inline-block';
    stageBadge.textContent = track.kind === 'video' ? 'Video' : (track.kind === 'flac' ? 'FLAC · decoded in-browser' : 'Audio');
    updateNowPlayingArt(track);
    updateLyricsToggleVisibility();
    if (lyricsPanelOpen) renderLyricsPanel();
    savePlaybackState();
  }

  // Dynamic artwork backgrounds are presentation-only: they never touch the
  // media element or Web Audio graph. Palette work is deliberately small and
  // cached in memory so rapid track changes do not repeatedly sample images.
  const artworkPaletteCache = new Map();
  const stageArtworkBackdrop = document.getElementById('stageArtworkBackdrop');

  function applyArtworkPalette(image, cacheKey, targetElement = stagePanel, variablePrefix = 'stage-artwork'){
    if (!image || !image.naturalWidth || !image.naturalHeight) return;
    let palette = artworkPaletteCache.get(cacheKey);
    if (!palette){
      try{
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0, 24, 24);
        const pixels = context.getImageData(0, 0, 24, 24).data;
        let totalR = 0, totalG = 0, totalB = 0, totalWeight = 0;
        let vividR = 0, vividG = 0, vividB = 0, vividWeight = 0;
        for (let i = 0; i < pixels.length; i += 4){
          const alpha = pixels[i + 3] / 255;
          if (alpha < 0.35) continue;
          const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
          const max = Math.max(red, green, blue), min = Math.min(red, green, blue);
          const saturation = max ? (max - min) / max : 0;
          const weight = alpha * (0.35 + saturation);
          totalR += red * alpha; totalG += green * alpha; totalB += blue * alpha; totalWeight += alpha;
          if (saturation > 0.22 && max > 35){
            vividR += red * weight; vividG += green * weight; vividB += blue * weight; vividWeight += weight;
          }
        }
        if (!totalWeight) return;
        const average = [totalR, totalG, totalB].map(value => Math.round(value / totalWeight));
        const vivid = vividWeight
          ? [vividR, vividG, vividB].map(value => Math.round(value / vividWeight))
          : average;
        const toCss = rgb => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
        palette = { primary: toCss(vivid), secondary: toCss(average) };
        artworkPaletteCache.set(cacheKey, palette);
        if (artworkPaletteCache.size > 48) artworkPaletteCache.delete(artworkPaletteCache.keys().next().value);
      }catch(error){
        // Some remote artwork servers do not allow canvas pixel access.
        // The image can still be displayed; the stage simply keeps its theme fallback.
        return;
      }
    }
    targetElement.style.setProperty(`--${variablePrefix}-color-a`, palette.primary);
    targetElement.style.setProperty(`--${variablePrefix}-color-b`, palette.secondary);
  }

  function updateArtworkBackground(track, artworkUrl, isVideoThumb){
    const enabled = settings.dynamicArtworkBackground !== false &&
      settings.appPreset !== 'spotify' && track && track.kind !== 'video' &&
      artworkUrl && !isVideoThumb;
    stagePanel.classList.toggle('artwork-background-enabled', !!enabled);
    if (!enabled){
      if (stageArtworkBackdrop.getAttribute('src')) stageArtworkBackdrop.removeAttribute('src');
      stageArtworkBackdrop.style.opacity = '';
      stagePanel.style.removeProperty('--stage-artwork-color-a');
      stagePanel.style.removeProperty('--stage-artwork-color-b');
      return;
    }
    if (stageArtworkBackdrop.getAttribute('src') === artworkUrl){
      if (stageArtworkBackdrop.complete) applyArtworkPalette(stageArtworkBackdrop, artworkUrl);
      return;
    }
    stageArtworkBackdrop.style.opacity = '0';
    stageArtworkBackdrop.onload = () => {
      if (stageArtworkBackdrop.getAttribute('src') === artworkUrl) {
        applyArtworkPalette(stageArtworkBackdrop, artworkUrl);
        stageArtworkBackdrop.style.opacity = '';
      }
    };
    stageArtworkBackdrop.onerror = () => {
      if (stageArtworkBackdrop.getAttribute('src') !== artworkUrl) return;
      stageArtworkBackdrop.style.opacity = '0';
      stagePanel.style.removeProperty('--stage-artwork-color-a');
      stagePanel.style.removeProperty('--stage-artwork-color-b');
    };
    stageArtworkBackdrop.src = artworkUrl;
    if (stageArtworkBackdrop.complete && stageArtworkBackdrop.naturalWidth){
      applyArtworkPalette(stageArtworkBackdrop, artworkUrl);
      stageArtworkBackdrop.style.opacity = '';
    }
  }

  function updateNowPlayingArt(track){
    const spotifyAlbumArt = settings.appPreset === 'spotify' && settings.nowPlayingThumb && track && track.kind !== 'video'
      ? albumThumbs.get(albumKey((track.artist || '').trim() || 'Unknown Artist', (track.album || '').trim() || 'Unknown Album'))
      : null;
    const albumArtEntry = spotifyAlbumArt || albumArtForTrack(track);
    const effectiveUrl = (track && track.thumbUrl) ? track.thumbUrl : (albumArtEntry ? albumArtEntry.url : '');
    const useThumb = !!(settings.nowPlayingThumb && track && track.kind !== 'video' && effectiveUrl);
    const isVideoThumb = useThumb && ((track.thumbUrl && track.thumbKind === 'video') || (!track.thumbUrl && albumArtEntry && albumArtEntry.kind === 'video'));
    npArt.classList.toggle('has-thumb', useThumb && !isVideoThumb);
    npArt.classList.toggle('has-thumb-video', isVideoThumb);
    stageVisual.classList.toggle('has-thumb', useThumb && !isVideoThumb);
    stageVisual.classList.toggle('has-thumb-video', isVideoThumb);
    stageThumb.src = useThumb && !isVideoThumb ? effectiveUrl : '';
    npThumb.src = useThumb && !isVideoThumb ? effectiveUrl : '';
    updateArtworkBackground(track, effectiveUrl, isVideoThumb);
    const videoUrl = isVideoThumb ? effectiveUrl : '';
    if (stageThumbVideo.src !== videoUrl){ stageThumbVideo.src = videoUrl; }
    if (npThumbVideo.src !== videoUrl){ npThumbVideo.src = videoUrl; }
    if (isVideoThumb){ stageThumbVideo.play().catch(() => {}); npThumbVideo.play().catch(() => {}); }
    else { stageThumbVideo.pause(); npThumbVideo.pause(); }
  }

  function restoreMediaAudio(){
    const volume = Math.max(0, Math.min(1, parseFloat(volBar.value)));
    mediaEl.volume = mediaSourceNode ? 1 : (Number.isFinite(volume) ? volume : 1);
    mediaEl.defaultMuted = false;
    mediaEl.muted = mediaEl.volume === 0;
  }

 async function loadTrack(index, autoplay){
  if (index < 0 || index >= playlist.length) return;

  stopEverything();
  stopStemPlayback();

  currentIndex = index;
    currentIndex = index;
    const track = playlist[index];
    // Reset the per-load play marker. The marker is set only by an engine
    // after playback really starts, never merely by loading/selecting a song.
    track._playMarkedForLoad = false;
    // Once a manually-queued ("Add to queue") track actually starts
    // playing, it's done its job — drop it so it doesn't keep reappearing
    // in the queue every time the order gets recomputed.
    if (manualQueueIds.includes(track.id)) manualQueueIds = manualQueueIds.filter(id => id !== track.id);
    renderQueue();
    const isVideo = track.kind === 'video';
    stagePanel.classList.remove('stage-closed');
    document.body.classList.toggle('spotify-now-playing', settings.appPreset === 'spotify' && settings.showStage);
    stagePanel.classList.toggle('has-video', isVideo);
    mediaEl.controls = isVideo;
    restoreMediaAudio();
    videoPipBtn.style.display = isVideo ? 'inline-block' : 'none';
    updateNowPlayingText(track, index);
    savePlaybackState();
    scheduleRender(searchInput.value);

    // Auto-fetch lyrics if missing (non-blocking)
    autoFetchLyrics(track);

    if (track.kind === 'flac'){
      // If this FLAC has already been converted+split before, load the
      // saved stems instead of falling back to raw wasm playback. This
      // check previously lived further down inside the "else" branch of
      // this very if-statement, so it could never actually run for a
      // FLAC track and the stem mixer never came back after reopening
      // the app on a FLAC file that had already been split.
      if (!track.stems && track.sourcePath) {
        try {
          track.stems = await window.electronAPI.findExistingStemsForSource(track.sourcePath) || null;
          if (track.stems) dbPut(track);
        } catch (e) {}
      }

      if (track.stems) {
        const stemsOk = await window.electronAPI.verifyStems(track.stems);
        if (!stemsOk) {
          track.stems = null;
          dbPut(track);
        }
      }

      if (track.stems) {
        const loaded = await loadStemTrack(track);
        if (loaded) {
          if (autoplay) await playStems();
          return;
        }
      }

      currentEngine = 'wasm';
      stagePanel.classList.remove('has-video');
      stageVisual.classList.remove('has-video');
      try{ mediaEl.pause(); mediaEl.removeAttribute('src'); mediaEl.load(); }catch(e){}

      if (track.wasmBuffer){
        wasmBuffer = track.wasmBuffer;
        wasmOffset = 0;
        updateTimeDisplay(0, wasmBuffer.duration);
        if (autoplay) wasmPlay(0);
        return;
      }

      track.loading = true;
      pendingAutoplayId = autoplay ? track.id : null;
      scheduleRender(searchInput.value);
      try{
        const buffer = await decodeFlacTrack(track);
        track.wasmBuffer = buffer;
        track.loading = false;
        if (currentIndex === index){
          wasmBuffer = buffer;
          wasmOffset = 0;
          updateTimeDisplay(0, buffer.duration);
          if (pendingAutoplayId === track.id) wasmPlay(0);
        }
      } catch(err){
        track.loading = false;
        track.error = true;
        if (currentIndex === index) stageSub.textContent = 'This FLAC file could not be decoded';
      }
      scheduleRender(searchInput.value);
    } else {

  if (!track.stems && track.sourcePath) {
  try {
    // track.kind is never 'flac' here — FLAC tracks are handled entirely
    // in the `if (track.kind === 'flac')` branch above.
    track.stems =
      await window.electronAPI.findExistingStems(track.sourcePath) || null;

    if (track.stems) dbPut(track);
  } catch (e) {}
}

  if (track.stems) {
    const stemsOk = await window.electronAPI.verifyStems(track.stems);
    if (!stemsOk) {
      track.stems = null;
      dbPut(track);
    }
  }

  if (track.stems) {
    const loaded = await loadStemTrack(track);

    if (loaded) {
      if (autoplay) {
        await playStems();
      }

      return;
    }
  }

  currentEngine = 'media';
      // Reset the media element before assigning the new object URL. This
      // prevents a previous source/load state from swallowing the first play.
      try{ mediaEl.pause(); mediaEl.removeAttribute('src'); mediaEl.load(); }catch(e){}
      if (track.remoteNetworkTrack) mediaEl.setAttribute('crossorigin', 'anonymous');
      else mediaEl.removeAttribute('crossorigin');
      mediaEl.src = track.url;
      mediaEl.load();
      try{
        const ctx = getCtx();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      }catch(e){}
      wireMediaElement();
      mediaEl.playbackRate = currentSpeed;
      restoreMediaAudio();
      if (autoplay){
        const playPromise = mediaEl.play();
        if (playPromise && typeof playPromise.catch === 'function'){
          playPromise.catch(() => {
            track.error = true;
            npSub.textContent = 'This file format could not be played in your browser';
            scheduleRender(searchInput.value);
          });
        }
      }
    }
  }

  mediaEl.addEventListener('loadedmetadata', () => {
    restoreMediaAudio();
    applyPendingPlaybackRestore('media');
    stageVisual.classList.toggle('has-video', mediaEl.videoWidth > 0);
    stagePanel.classList.toggle('has-video', mediaEl.videoWidth > 0);
    videoPipBtn.style.display = mediaEl.videoWidth > 0 ? 'inline-block' : 'none';
    updateTimeDisplay(mediaEl.currentTime, mediaEl.duration);
    savePlaybackState();
  });
  mediaEl.addEventListener('timeupdate', () => {
    updateTimeDisplay(mediaEl.currentTime, mediaEl.duration);
    emitPlaybackProgress(mediaEl.currentTime, true);
    savePlaybackState();
  });
  mediaEl.addEventListener('play', () => {
    if (currentEngine === 'media') markCurrentTrackPlayed();
    emitPlaybackProgress(mediaEl.currentTime, true, true);
    restoreMediaAudio(); setPlayingUI(true); savePlaybackState(); notifyVisualizerPlaybackState();
  });
  mediaEl.addEventListener('pause', () => {
    emitPlaybackProgress(mediaEl.currentTime, false);
    setPlayingUI(false); savePlaybackState(); notifyVisualizerPlaybackState();
  });
  mediaEl.addEventListener('ended', () => {
    emitPlaybackCompleted(mediaEl.duration);
    if (settings.autoplayNext) playNext(); else setPlayingUI(false);
    savePlaybackState();
  });

  // ---------- Fullscreen for music videos ----------
  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const ICON_EXPAND = '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/>';
  const ICON_COMPRESS = '<path d="M9 3v3a2 2 0 0 1-2 2H4M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>';

  function isFullscreen(){
    return !!(document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement);
  }
  function enterFullscreen(){
    const req = stageVisual.requestFullscreen || stageVisual.webkitRequestFullscreen || stageVisual.msRequestFullscreen;
    if (req){ req.call(stageVisual).catch(() => {}); }
    else if (mediaEl.webkitEnterFullscreen){ mediaEl.webkitEnterFullscreen(); }
  }
  function exitFullscreen(){
    const exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
    if (exit) exit.call(document).catch(() => {});
  }
  fullscreenBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isFullscreen()) exitFullscreen(); else enterFullscreen();
  });
  stageVisual.addEventListener('dblclick', () => {
    if (!stageVisual.classList.contains('has-video')) return;
    if (isFullscreen()) exitFullscreen(); else enterFullscreen();
  });
  ['fullscreenchange', 'webkitfullscreenchange', 'msfullscreenchange'].forEach(evt => {
    document.addEventListener(evt, () => {
      const fs = isFullscreen();
      mediaEl.controls = fs;
      fullscreenBtn.innerHTML = fs ? ICON_COMPRESS : ICON_EXPAND;
      fullscreenBtn.title = fs ? 'Exit fullscreen' : 'Fullscreen';
    });
  });

  mediaEl.addEventListener('error', () => {
    if (currentIndex !== -1 && currentEngine === 'media'){
      playlist[currentIndex].error = true;
      npSub.textContent = 'This file format could not be played in your browser';
      scheduleRender(searchInput.value);
    }
  });

  playBtn.addEventListener('click', () => {
    if (currentIndex === -1){
      const viewQueue = computeQueueForView();
      const order = viewQueue
        ? viewQueue.map(id => playlist.findIndex(t => t.id === id)).filter(i => i !== -1)
        : playlist.map((_, i) => i);
      if (order.length > 0) playTrackAt(order[0], true);
      return;
    }
    const track = playlist[currentIndex];
    if (currentEngine === 'wasm'){
      if (!wasmBuffer){ pendingAutoplayId = track.id; return; }
      if (wasmPlaying) wasmPause(); else wasmPlay(wasmOffset);
   } else if (currentEngine === 'stems') {

  const stemPaused = stemAudio.drums.paused;

  if (stemPaused) {
    playStems();
  } else {
    pauseStems();
  }

} else {

  if (mediaEl.paused){
    mediaEl.play().catch(() => {
      track.error = true;
      scheduleRender(searchInput.value);
    });
  } else {
    mediaEl.pause();
  }
}
    savePlaybackState();
  });

  // The full track-id list for whatever context you're currently viewing
  // (playlist/album/browse group/home/etc). currentViewTrackIds() already
  // implements this per-view logic and falls back to the whole library —
  // this used to duplicate that logic with a narrower set of view types
  // and a `null` fallback, which is why clicking a track outside a
  // playlist/album/browseGroup never properly reset the queue.
  function computeQueueForView(){
    const ids = currentViewTrackIds();
    return (ids && ids.length) ? ids : null;
  }

  // Returns the full playback order as an array of playlist indices.
  // The "context" queue (queueIds — whatever playlist/album/group you
  // started playing from) provides the base sequence; any manually
  // queued tracks (manualQueueIds — from "Add to queue") get spliced in
  // right after wherever the currently-playing track sits, so they play
  // next without disturbing — or being wiped out by — the context.
  function getQueueOrder(){
    let contextIds = queueIds.filter(id => playlist.some(t => t.id === id));
    if (!contextIds.length){
      const viewQueue = computeQueueForView();
      contextIds = (viewQueue && viewQueue.length) ? viewQueue.slice() : playlist.map(t => t.id);
      queueIds = contextIds.slice();
      activeQueueIds = contextIds.slice();
    }

    const validManualIds = manualQueueIds.filter(id => playlist.some(t => t.id === id));
    if (validManualIds.length !== manualQueueIds.length) manualQueueIds = validManualIds;
    if (!validManualIds.length){
      return contextIds.map(id => playlist.findIndex(t => t.id === id)).filter(i => i !== -1);
    }

    const currentId = currentIndex >= 0 && playlist[currentIndex] ? playlist[currentIndex].id : null;
    const currentPos = currentId ? contextIds.indexOf(currentId) : -1;
    const insertAt = currentPos === -1 ? 0 : currentPos + 1;
    const merged = contextIds.slice(0, insertAt)
      .concat(validManualIds)
      .concat(contextIds.slice(insertAt).filter(id => !validManualIds.includes(id)));

    return merged.map(id => playlist.findIndex(t => t.id === id)).filter(i => i !== -1);
  }

  function playTrackAt(index, autoplay, queueContextIds){
    if (index < 0 || index >= playlist.length) return;

    // The context queue always rebuilds to match wherever this track was
    // clicked from — a playlist, an album, a browse group, a grouped Home
    // section (via the explicit queueContextIds override), or otherwise
    // the current view's full track list. This used to only happen for
    // playlists, or when the queue was already empty, so picking a song
    // from a different album while something was still queued silently
    // kept playing through the old context instead of switching to it.
    const selectedId = playlist[index].id;
    const buildQueue = (ids) => window.SleevePlaybackQueue
      ? window.SleevePlaybackQueue.buildPlaybackQueue(ids, selectedId, shuffleEnabled)
      : (shuffleEnabled
        ? [selectedId, ...shuffleArray(ids.filter(id => id !== selectedId))]
        : (ids.includes(selectedId) ? ids.slice() : [selectedId, ...ids]));
    const viewIds = (queueContextIds && queueContextIds.length) ? queueContextIds.slice() : computeQueueForView();
    if (viewIds && viewIds.length){
      queueIds = buildQueue(viewIds);
    } else if (!queueIds.length){
      const ids = currentViewTrackIds();
      queueIds = buildQueue(ids && ids.length ? ids : playlist.map(t => t.id));
    }
    activeQueueIds = queueIds.slice();
    loadTrack(index, autoplay);
    renderQueue();
  }

  function playNext(){
    if (playlist.length === 0) return;
    const order = getQueueOrder();
    const pos = order.indexOf(currentIndex);
    if (repeatMode === 'one' && currentIndex !== -1){ loadTrack(currentIndex, true); return; }
    if (pos === -1){ loadTrack(order[0], true); return; }
    if (pos >= order.length - 1){
      if (repeatMode !== 'all') { setPlayingUI(false); return; }
      loadTrack(order[0], true); return;
    }
    let nextPos = pos + 1;
    loadTrack(order[nextPos], true);
  }
  function playPrev(){
    if (playlist.length === 0) return;
    const wasPlaying =
  currentEngine === 'wasm'
    ? wasmPlaying
    : currentEngine === 'stems'
      ? !stemAudio.drums.paused
      : !mediaEl.paused;
    const order = getQueueOrder();
    const pos = order.indexOf(currentIndex);
    const prevPos = pos === -1 ? 0 : (pos - 1 + order.length) % order.length;
    loadTrack(order[prevPos], wasPlaying);
  }
  prevBtn.addEventListener('click', playPrev);
  nextBtn.addEventListener('click', playNext);

  seekBar.addEventListener('input', () => {
    seeking = true;
    curTimeEl.textContent = formatTime(parseFloat(seekBar.value));
    setRangeProgress(seekBar);
  });
seekBar.addEventListener('change', () => {
  const t = parseFloat(seekBar.value);

  if (currentEngine === 'wasm') {
    wasmSeek(t);
  } else if (currentEngine === 'stems') {
    seekStems(t);
  } else {
    mediaEl.currentTime = t;
  }

  seeking = false;
  savePlaybackState();
});

  const muteBtn = document.getElementById('muteBtn');
  const volIcon = document.getElementById('volIcon');
  const ICON_VOL = '<path d="M11 5 6 9H2v6h4l5 4zM19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 10 0 0 1 0 7.07"/>';
  const ICON_MUTE = '<path d="M11 5 6 9H2v6h4l5 4zM23 9l-6 6M17 9l6 6"/>';
  let lastVolume = 1;

  function setVolume(v){
    v = Math.max(0, Math.min(1, v));
    volBar.value = v;
    restoreMediaAudio();
    if (gainNode) rebuildEqGain();
    volIcon.innerHTML = v === 0 ? ICON_MUTE : ICON_VOL;
    setRangeProgress(volBar);
    savePlaybackState();
  }

  volBar.addEventListener('input', () => {
    const v = parseFloat(volBar.value);
    if (v > 0) lastVolume = v;
    setVolume(v);
  });
  setRangeProgress(volBar);

  muteBtn.addEventListener('click', () => {
    if (parseFloat(volBar.value) > 0){
      lastVolume = parseFloat(volBar.value);
      setVolume(0);
    } else {
      setVolume(lastVolume || 1);
    }
  });

  speedSelect.addEventListener('change', () => {
    currentSpeed = parseFloat(speedSelect.value);
    if (currentEngine === 'wasm'){
      if (wasmSource) wasmSource.playbackRate.value = currentSpeed;
      if (wasmPlaying){
        const t = getWasmCurrentTime();
        wasmOffset = t;
        wasmStartCtxTime = getCtx().currentTime;
      }
    } else {
      mediaEl.playbackRate = currentSpeed;
    }
    savePlaybackState();
  });

  function getCurrentTime(){
    return currentEngine === 'wasm' ? getWasmCurrentTime() : mediaEl.currentTime;
  }
  function getDuration(){
    return currentEngine === 'wasm' ? (wasmBuffer ? wasmBuffer.duration : 0) : mediaEl.duration;
  }
  function seekBy(delta){
    if (currentIndex === -1) return;

    const dur = getDuration() || 0;
    const t = Math.max(
      0,
      Math.min(getCurrentTime() + delta, dur)
    );

    if (currentEngine === 'wasm'){
      wasmSeek(t);
    } else if (currentEngine === 'stems'){
      seekStems(t);
    } else {
      mediaEl.currentTime = t;
    }
}

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement.tagName;
    const isTyping = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || document.activeElement.isContentEditable;

    if (e.key === 'Escape'){
      if (lyricsModal.classList.contains('open')) closeLyricsEditor();
      if (customizeDrawer.classList.contains('open')) closeDrawer();
      closePlaylistMenu();
      closeQueue();
      if (metadataEditorBackdrop.classList.contains('open')) closeMetadataEditor();
      return;
    }

    // Leave browser, operating-system, and Electron accelerator combinations
    // alone; Sleeve's single-key shortcuts must not shadow Ctrl/Cmd shortcuts.
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (lyricsModal.classList.contains('open') && lyricsSyncPane.style.display !== 'none' && e.code === 'Space' && tag !== 'TEXTAREA'){
      e.preventDefault();
      tagCurrentLine();
      return;
    }

    if (isTyping){
      if (e.key === 'Escape' && document.activeElement === searchInput) searchInput.blur();
      return;
    }

    if (e.code === 'Space'){
      e.preventDefault();
      playBtn.click();
    } else if (e.key === '/'){
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === 'ArrowRight'){
      e.preventDefault();
      seekBy(5);
    } else if (e.key === 'ArrowLeft'){
      e.preventDefault();
      seekBy(-5);
    } else if (e.key === 'ArrowUp'){
      e.preventDefault();
      const v = parseFloat(volBar.value);
      if (v > 0) lastVolume = v;
      setVolume(v + 0.05);
    } else if (e.key === 'ArrowDown'){
      e.preventDefault();
      const v = parseFloat(volBar.value);
      if (v > 0) lastVolume = v;
      setVolume(v - 0.05);
    } else if (e.key.toLowerCase() === 'n'){
      nextBtn.click();
    } else if (e.key.toLowerCase() === 'p'){
      prevBtn.click();
    } else if (e.key.toLowerCase() === 'm'){
      muteBtn.click();
    } else if (e.key.toLowerCase() === 'q'){
      openQueue();
    } else if (e.key.toLowerCase() === 's'){
      setShuffle(!shuffleEnabled);
    } else if (e.key.toLowerCase() === 'r'){
      setRepeat(repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off');
    } else if (e.key.toLowerCase() === 'e'){
      openEq();
    } else if (e.key.toLowerCase() === 'f' && currentIndex !== -1){
      openStats();
    }
  });

  function applyPendingPlaybackRestore(engine) {
    const pending = pendingPlaybackRestore;
    const track = currentIndex >= 0 ? playlist[currentIndex] : null;
    if (!pending || !track || String(track.id) !== String(pending.trackId)) return false;
    const target = Math.max(0, Number(pending.currentTime) || 0);
    try {
      if (engine === 'media' && currentEngine === 'media') {
        if (mediaEl.readyState < 1) return false;
        mediaEl.currentTime = target;
      } else if (engine === 'stems' && currentEngine === 'stems') {
        if (!Number.isFinite(stemAudio.drums.duration)) return false;
        setAllStemTimes(target);
      } else {
        return false;
      }
      pendingPlaybackRestore = null;
      updateTimeDisplay(target, engine === 'stems' ? getStemDuration() : mediaEl.duration);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function restorePlaybackSession() {
    let raw = null;
    try {
      const stored = localStorage.getItem(PLAYBACK_SESSION_KEY);
      raw = stored ? JSON.parse(stored) : null;
    } catch (_) {}
    const session = window.SleevePlaybackSession
      ? window.SleevePlaybackSession.normalizePlaybackSession(raw, playlist)
      : null;
    if (!session) {
      if (raw) {
        try { localStorage.removeItem(PLAYBACK_SESSION_KEY); } catch (_) {}
      }
      if (playlist.length) await loadTrack(0, false);
      return;
    }

    const trackIndex = playlist.findIndex(track => String(track.id) === String(session.trackId));
    if (trackIndex < 0) {
      if (playlist.length) await loadTrack(0, false);
      return;
    }

    isRestoringPlaybackSession = true;
    try {
      queueIds = session.queueIds.length ? session.queueIds.slice() : [session.trackId];
      activeQueueIds = queueIds.slice();
      manualQueueIds = session.manualQueueIds.slice();
      shuffleEnabled = session.shuffleEnabled;
      repeatMode = session.repeatMode;
      currentSpeed = session.speed;
      speedSelect.value = String(session.speed);
      setVolume(session.volume);
      setShuffle(session.shuffleEnabled);
      setRepeat(session.repeatMode);
      pendingPlaybackRestore = { trackId: session.trackId, currentTime: session.currentTime };
      await loadTrack(trackIndex, false);

      if (currentEngine === 'wasm') {
        wasmOffset = session.currentTime;
        pendingPlaybackRestore = null;
        updateTimeDisplay(session.currentTime, wasmBuffer ? wasmBuffer.duration : session.duration);
      } else if (currentEngine === 'stems') {
        setAllStemTimes(session.currentTime);
        applyPendingPlaybackRestore('stems');
      } else {
        applyPendingPlaybackRestore('media');
      }
    } finally {
      isRestoringPlaybackSession = false;
    }
    savePlaybackState(true);
    renderQueue();
  }

  // ---------- Restore saved library on load ----------
  (async function init(){
    const saveNote = document.getElementById('saveNote');
    const stored = await dbGetAll();
    if (stored === null || stored === undefined){
      // shouldn't happen, dbGetAll resolves [] on failure
    }
    if (!window.indexedDB){
      saveNote.innerHTML = "<strong>Not saved</strong> — your browser doesn't support local storage, so your shelf will reset next time.";
    } else if (stored.length === 0){
      // nothing stored yet, keep default note
    }
    stored
      .sort((a, b) => a.id - b.id)
      .forEach(rec => {
        const url = URL.createObjectURL(rec.file);
        const thumbUrl = rec.thumb ? URL.createObjectURL(rec.thumb) : null;
        const thumbKind = rec.thumbKind || (rec.thumb && rec.thumb.type && rec.thumb.type.startsWith('video/') ? 'video' : (rec.thumb ? 'image' : null));
        const track = { id: rec.id, file: rec.file, url, title: rec.title, kind: rec.kind, error: false, loading: false, wasmBuffer: null, thumb: rec.thumb || null, thumbUrl, thumbKind, lyrics: rec.lyrics || null, artist: rec.artist || null, album: rec.album || null, year: rec.year || null, genre: rec.genre || null, trackNum: rec.trackNum || null, discNum: rec.discNum || null, duration: rec.duration || null, manualMetadata: rec.manualMetadata || {}, metadataScanVersion: rec.metadataScanVersion || 0, playCount: rec.playCount || 0, lastPlayedAt: rec.lastPlayedAt || null, playHistory: Array.isArray(rec.playHistory) ? rec.playHistory.slice(-500) : [], addedAt: rec.addedAt || Date.now(), sourcePath: rec.sourcePath || rec.file?.webkitRelativePath || rec.file?.path || rec.file?.name || '', stems: rec.stems || null };
        playlist.push(track);
        nextId = Math.max(nextId, rec.id + 1);
        // Backfill file tags without replacing any manual Sleeve overrides.
        if ((!track.artist && !track.album) || (!track.year && !track.genre) || Object.keys(track.manualMetadata).length === 0) readTags(track);
      });

    const storedPlaylists = await dbGetAllPlaylists();
    storedPlaylists
      .sort((a, b) => a.id - b.id)
      .forEach(pl => {
        const trackIds = pl.trackIds || [];
        const firstTrack = playlist.find(track => track.id === trackIds[0]);
        playlists.push({
          id: pl.id, name: pl.name,
          type: pl.type || (firstTrack && firstTrack.kind === 'video' ? 'video' : 'music'),
          trackIds, thumb: pl.thumb || null,
          isSmart: !!pl.isSmart, smartRules: pl.smartRules || null
        });
        nextPlaylistId = Math.max(nextPlaylistId, pl.id + 1);
      });

    const storedAlbumThumbs = await dbGetAllAlbumThumbs();
    storedAlbumThumbs.forEach(rec => {
      if (!rec || !rec.thumb) return;
      albumThumbs.set(rec.key, { blob: rec.thumb, url: URL.createObjectURL(rec.thumb) });
    });

    const storedArtistThumbs = await dbGetAllArtistThumbs();
    storedArtistThumbs.forEach(rec => {
      if (!rec || !rec.thumb) return;
      artistThumbs.set(rec.key, { blob: rec.thumb, url: URL.createObjectURL(rec.thumb) });
    });

    scheduleRender();
    scheduleLocalNetworkLibrarySync();
    await restorePlaybackSession();
  })();
;
console.log("SLEEVE RENDERER LOADED");


/* Statistics dashboard is intentionally embedded in the updater-managed views.js source. */
/* Sleeve Statistics: persistent per-play listening history and interactive discovery dashboard. */
(function () {
  'use strict';
  const DAY = 86400000;
  let range = '30d';
  let customFrom = '';
  let customTo = '';
  let lastProgressTime = null;
  let lastPersistAt = 0;
  let activeTrackId = null;

  function statEscape(value) {
    return String(value == null ? '' : value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function statTracks() { return (Array.isArray(playlist) ? playlist : []).filter(t => t && t.kind !== 'video'); }
  function statEvents() {
    return statTracks().flatMap(track => (Array.isArray(track.playHistory) ? track.playHistory : []).map(event => ({
      ...event, trackId: event.trackId == null ? track.id : event.trackId,
      title: event.title || track.title || 'Untitled',
      artist: event.artist || track.artist || 'Unknown Artist',
      album: canonicalAlbumName(event.album || track.album || 'Unknown Album'),
      genre: event.genre || track.genre || 'Unknown Genre',
      duration: Number(event.duration || track.duration) || 0,
      listenedSeconds: Math.max(0, Number(event.listenedSeconds) || 0),
      startedAt: Number(event.startedAt) || 0
    })).filter(event => event.startedAt > 0));
  }
  function statRangeBounds() {
    const now = new Date();
    if (range === 'all') return { from: 0, to: Date.now() };
    if (range === 'custom') {
      const from = customFrom ? new Date(customFrom + 'T00:00:00').getTime() : 0;
      const to = customTo ? new Date(customTo + 'T23:59:59').getTime() : Date.now();
      return { from, to };
    }
    if (range === 'year') return { from: new Date(now.getFullYear(),0,1).getTime(), to: Date.now() };
    const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;
    return { from: Date.now() - days * DAY, to: Date.now() };
  }
  function statFilteredEvents() {
    const bounds = statRangeBounds();
    return statEvents().filter(event => event.startedAt >= bounds.from && event.startedAt <= bounds.to);
  }
  function statDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(s/3600), m = Math.floor((s%3600)/60);
    return h ? h + 'h ' + m + 'm' : m + 'm';
  }
  function statDate(ts, options) { return new Date(ts).toLocaleDateString(undefined, options || { month:'short', day:'numeric' }); }
  function statGroup(events, keyFn, labelFn) {
    const map = new Map();
    events.forEach(event => {
      const key = keyFn(event);
      let row = map.get(key);
      if (!row) {
        row = { key, name: labelFn ? labelFn(event) : key, plays:0, listened:0, tracks:new Set(), artists:new Set(), albums:new Set(), latest:0, events:[] };
        map.set(key,row);
      } else if (labelFn) {
        const label = labelFn(event);
        if (label && label.localeCompare(row.name) < 0) row.name = label;
      }
      row.plays++; row.listened += event.listenedSeconds; row.tracks.add(String(event.trackId));
      row.artists.add(event.artist); row.albums.add(event.album); row.latest=Math.max(row.latest,event.startedAt); row.events.push(event);
    });
    return Array.from(map.values()).sort((a,b)=>b.plays-a.plays || b.listened-a.listened || a.name.localeCompare(b.name));
  }
  // Earlier Sleeve versions kept lifetime play totals per track without per-play timestamps.
  // Subtract detailed records already present so lifetime totals are never double-counted.
  function statLegacyPlaysForTrack(track) {
    const recorded = Array.isArray(track.playHistory) ? track.playHistory.length : 0;
    return Math.max(0, (Number(track.playCount) || 0) - recorded);
  }
  function statGroupWithLegacy(events, tracks, keyFn, labelFn) {
    const rows = new Map(statGroup(events, keyFn, labelFn).map(row => {
      row.legacyPlays = 0;
      return [row.key, row];
    }));
    tracks.forEach(track => {
      const count = statLegacyPlaysForTrack(track);
      if (!count) return;
      const event = {
        trackId: track.id, title: track.title || 'Untitled',
        artist: track.artist || 'Unknown Artist', album: canonicalAlbumName(track.album),
        genre: track.genre || 'Unknown Genre', listenedSeconds: 0, startedAt: 0
      };
      const key = keyFn(event);
      let row = rows.get(key);
      if (!row) {
        row = { key, name: labelFn ? labelFn(event) : key, plays: 0, listened: 0, tracks: new Set(), artists: new Set(),
          albums: new Set(), latest: 0, events: [], legacyPlays: 0 };
        rows.set(key, row);
      }
      row.plays += count;
      row.legacyPlays += count;
      row.tracks.add(String(track.id));
      row.artists.add(event.artist);
      row.albums.add(event.album);
    });
    return Array.from(rows.values()).sort((a,b)=>b.plays-a.plays || b.listened-a.listened || a.name.localeCompare(b.name));
  }
  function statSessions(events) {
    const ordered=events.slice().sort((a,b)=>a.startedAt-b.startedAt), sessions=[];
    ordered.forEach(event=>{
      let session=sessions[sessions.length-1];
      if(!session||event.startedAt-session.lastPlayedAt>30*60*1000){session={events:[],startedAt:event.startedAt,lastPlayedAt:event.startedAt,listened:0,artists:new Set(),genres:new Map()};sessions.push(session);}
      session.events.push(event);session.lastPlayedAt=event.startedAt;session.listened+=event.listenedSeconds;session.artists.add(event.artist);if(event.genre&&event.genre!=='Unknown Genre')session.genres.set(normalizeGenreKey(event.genre), event.genre);
    });
    return sessions;
  }
  function statGenrePairs(events) {
    const pairs=new Map();
    statSessions(events).forEach(session=>{
      const names=Array.from(session.genres.values()).sort();
      for(let i=0;i<names.length;i++)for(let j=i+1;j<names.length;j++){
        const key=names[i]+' + '+names[j];pairs.set(key,(pairs.get(key)||0)+1);
      }
    });
    return Array.from(pairs,([name,sessions])=>({name,sessions})).sort((a,b)=>b.sessions-a.sessions).slice(0,8);
  }
  function statArtistMomentum(events) {
    if(!events.length)return [];
    const ordered=events.slice().sort((a,b)=>a.startedAt-b.startedAt), midpoint=ordered[Math.floor(ordered.length/2)].startedAt;
    const map=new Map();
    ordered.forEach(e=>{let row=map.get(e.artist);if(!row)map.set(e.artist,row={name:e.artist,earlier:0,recent:0,first:e.startedAt,last:e.startedAt,plays:0});row.plays++;row.last=e.startedAt;row.first=Math.min(row.first,e.startedAt);if(e.startedAt<midpoint)row.earlier++;else row.recent++;});
    return Array.from(map.values()).sort((a,b)=>(b.recent-b.earlier)-(a.recent-a.earlier)).slice(0,6);
  }
  function statTopTracks(events) {
    return statGroup(events, e => e.title + ' · ' + e.artist).map(row => ({...row, title:row.name.split(' · ')[0], artist:row.name.split(' · ').slice(1).join(' · ')}));
  }
  function statRangeLabel() {
    return ({'7d':'Last 7 days','30d':'Last 30 days','90d':'Last 3 months','year':'This year','all':'All time','custom':'Custom range'})[range] || 'Selected range';
  }
  function statBars(rows, kind, formatter) {
    if (!rows.length) return '<div class="statistics-empty">Not enough listening history yet. New listening sessions will appear here.</div>';
    const max = Math.max(1,...rows.map(r=>r.plays));
    return '<div class="statistics-bars">' + rows.slice(0,10).map((row,i)=>'<button type="button" class="statistics-bar-row" data-stat-detail="'+kind+'" data-stat-value="'+statEscape(row.name)+'"><span class="statistics-bar-label">'+statEscape(row.name)+'</span><span class="statistics-bar-track"><i style="width:'+Math.max(3,Math.round(row.plays/max*100))+'%"></i></span><strong>'+statEscape(formatter ? formatter(row) : row.plays+' plays')+'</strong></button>').join('') + '</div>';
  }
  function statDonut(rows) {
    if (!rows.length) return '<div class="statistics-empty">Genre insights will appear as you listen to tagged music.</div>';
    const total = rows.reduce((n,r)=>n+r.plays,0) || 1;
    let cursor=0;
    const stops=rows.slice(0,8).map((r,i)=>{const start=cursor;cursor+=r.plays/total*100;return 'var(--stat-color-'+(i%8)+') '+start+'% '+cursor+'%';});
    return '<div class="statistics-donut-layout"><div class="statistics-donut" style="background:conic-gradient('+stops.join(',')+')"><div><strong>'+total+'</strong><span>plays</span></div></div><div class="statistics-legend">'+rows.slice(0,8).map((r,i)=>'<button type="button" data-stat-detail="genre" data-stat-value="'+statEscape(r.name)+'"><i style="background:var(--stat-color-'+(i%8)+')"></i><span>'+statEscape(r.name)+'</span><strong>'+Math.round(r.plays/total*100)+'%</strong></button>').join('')+'</div></div>';
  }
  function statActivity(events) {
    if (!events.length) return '<div class="statistics-empty">Your activity timeline will build as Sleeve records plays.</div>';
    const buckets=new Map();
    events.forEach(e=>{const d=new Date(e.startedAt);const key=range==='all'||range==='year'?d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'):d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');buckets.set(key,(buckets.get(key)||0)+1);});
    let rows=Array.from(buckets,([name,plays])=>({name,plays})).sort((a,b)=>a.name.localeCompare(b.name));
    if(rows.length>36) rows=rows.slice(-36);
    const max=Math.max(1,...rows.map(r=>r.plays));
    return '<div class="statistics-activity-chart">'+rows.map(r=>'<button type="button" class="statistics-activity-column" data-stat-detail="period" data-stat-value="'+r.name+'" title="'+statEscape(r.name)+': '+r.plays+' plays"><i style="height:'+Math.max(4,r.plays/max*100)+'%"></i><span>'+statEscape(r.name.slice(-2))+'</span></button>').join('')+'</div><div class="statistics-chart-caption">Each column represents '+(range==='all'||range==='year'?'a month':'a day')+'. Select one to inspect its listening report.</div>';
  }
  function statInsights(events, tracks) {
    const insights=[];
    const genres=statGroup(events,e=>normalizeGenreKey(e.genre),e=>e.genre).filter(r=>r.name!=='Unknown Genre');
    const artists=statGroup(events,e=>e.artist).filter(r=>r.name!=='Unknown Artist');
    const albums=statGroup(events,e=>normalizeAlbumKey(e.album),e=>canonicalAlbumName(e.album)).filter(r=>r.name!=='Unknown Album');
    const hours=Array(24).fill(0); events.forEach(e=>hours[new Date(e.startedAt).getHours()]++);
    const peakHour=hours.indexOf(Math.max(0,...hours));
    const days=Array(7).fill(0);events.forEach(e=>days[new Date(e.startedAt).getDay()]++);
    const peakDay=days.indexOf(Math.max(0,...days));
    if(events.length && artists.length) insights.push({title:'Your current repeat favorite',body:artists[0].name+' leads this period with '+artists[0].plays+' recorded plays.'});
    if(events.length && genres.length) insights.push({title:'The sound of this period',body:genres[0].name+' is your most-played tagged genre, representing '+Math.round(genres[0].plays/events.length*100)+'% of recorded plays.'});
    if(events.length) insights.push({title:'Your listening rhythm',body:'You started the most tracks on '+['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][peakDay]+'s, with the busiest hour around '+new Date(2000,0,1,peakHour).toLocaleTimeString([], {hour:'numeric'})+'.'});
    if(albums.length>1) insights.push({title:'Album explorer',body:'You visited '+albums.length+' different albums in this period. '+albums[0].name+' was the most revisited.'});
    const never=tracks.filter(t=>(Number(t.playCount)||0)===0 && !(Array.isArray(t.playHistory)&&t.playHistory.length));
    if(never.length) insights.push({title:'Still waiting to be discovered',body:never.length+' tracks in your library have no recorded play yet.'});
    const unplayedAlbums=new Set(never.map(t=>t.album||'Unknown Album'));
    if(unplayedAlbums.size) insights.push({title:'Unexplored album shelf',body:unplayedAlbums.size+' album names still have at least one track with no recorded play.'});
    if(events.length<5) insights.push({title:'More discoveries are on the way',body:'A few more listening sessions will make patterns and comparisons more meaningful. Sleeve only reports signals it has actually recorded.'});
    return insights;
  }
  function renderStatisticsPage() {
    const root=document.getElementById('statisticsContent'); if(!root) return;
    const tracks=statTracks(), events=statFilteredEvents(), allEvents=statEvents();
    const legacyPlays=tracks.reduce((n,t)=>n+Math.max(Number(t.playCount)||0,Array.isArray(t.playHistory)?t.playHistory.length:0),0);
    const useLifetimeTotals=range==='all';
    const plays=useLifetimeTotals?legacyPlays:events.length;
    const listened=events.reduce((n,e)=>n+e.listenedSeconds,0);
    const uniqueTracks=useLifetimeTotals
      ? new Set(tracks.filter(t=>(Number(t.playCount)||0)>0 || (Array.isArray(t.playHistory)&&t.playHistory.length)).map(t=>String(t.id)))
      : new Set(events.map(e=>String(e.trackId)));
    const artists=useLifetimeTotals?statGroupWithLegacy(events,tracks,e=>e.artist):statGroup(events,e=>e.artist);
    const albums=useLifetimeTotals
      ? statGroupWithLegacy(events,tracks,e=>normalizeAlbumKey(e.album),e=>canonicalAlbumName(e.album))
      : statGroup(events,e=>normalizeAlbumKey(e.album),e=>canonicalAlbumName(e.album));
    const genres=useLifetimeTotals
      ? statGroupWithLegacy(events,tracks,e=>normalizeGenreKey(e.genre),e=>e.genre)
      : statGroup(events,e=>normalizeGenreKey(e.genre),e=>e.genre);
    const topTracks=useLifetimeTotals
      ? statGroupWithLegacy(events,tracks,e=>e.title+' · '+e.artist).map(row=>({...row,title:row.name.split(' · ')[0],artist:row.name.split(' · ').slice(1).join(' · ')}))
      : statTopTracks(events);
    const topArtist=artists[0], topAlbum=albums[0], topTrack=topTracks[0];
    const historyReady=allEvents.length>0;
    const hourBuckets=Array(24).fill(0), dayBuckets=Array(7).fill(0);
    events.forEach(e=>{hourBuckets[new Date(e.startedAt).getHours()]++;dayBuckets[new Date(e.startedAt).getDay()]++;});
    const peakHour=hourBuckets.indexOf(Math.max(0,...hourBuckets)), peakDay=dayBuckets.indexOf(Math.max(0,...dayBuckets));
    const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const playedIds=new Set(tracks.filter(t=>(Number(t.playCount)||0)>0 || (Array.isArray(t.playHistory)&&t.playHistory.length)).map(t=>String(t.id)));
    const unplayed=tracks.filter(t=>!playedIds.has(String(t.id)));
    const albumMap=new Map();tracks.forEach(t=>{const artist=(t.artist||'Unknown Artist').trim()||'Unknown Artist';const album=canonicalAlbumName(t.album);const key=normalizeArtistCredit(artist)+' · '+normalizeAlbumKey(album);let a=albumMap.get(key);if(!a)albumMap.set(key,a={name:artist+' · '+album,total:0,played:0});a.total++;if(playedIds.has(String(t.id)))a.played++;});
    const partialAlbums=Array.from(albumMap.values()).filter(a=>a.played>0&&a.played<a.total).sort((a,b)=>(b.played/b.total)-(a.played/a.total));
    const fullyExplored=Array.from(albumMap.values()).filter(a=>a.total>0&&a.played===a.total).length;
    const discoveries=statInsights(events,tracks);
    const sessions=statSessions(events), averageSession=sessions.length?sessions.reduce((n,x)=>n+x.listened,0)/sessions.length:0;
    const averageTracksPerSession=sessions.length?sessions.reduce((n,x)=>n+x.events.length,0)/sessions.length:0;
    const completed=events.filter(e=>e.completed).length;
    const partialAlbumsForRange=statGroup(events,e=>e.artist+' · '+e.album).map(row=>({name:row.name,plays:row.plays,tracks:row.tracks.size,completed:row.events.filter(e=>e.completed).length}));
    const crossovers=statGenrePairs(events), momentum=statArtistMomentum(events);
    const maxHour=Math.max(1,...hourBuckets);
    const hourChart='<div class="statistics-hour-grid">'+hourBuckets.map((n,i)=>'<button type="button" data-stat-detail="hour" data-stat-value="'+i+'" title="'+new Date(2000,0,1,i).toLocaleTimeString([], {hour:'numeric'})+': '+n+' plays"><i style="height:'+Math.max(3,n/maxHour*100)+'%"></i><span>'+i+'</span></button>').join('')+'</div>';
    root.innerHTML=
      '<div class="statistics-data-note">'+(useLifetimeTotals
        ? 'All-time totals include your existing lifetime play counters from earlier Sleeve versions, combined with detailed records from this update. Older plays have no recoverable dates or listening durations.'
        : (historyReady?'This date range uses timestamped play records collected from this update onward. Older lifetime totals are included in All time, because they do not have recoverable dates.':'Detailed play timelines start with this update. Switch to All time to include your existing lifetime play counters.'))+'</div>'+
      '<div class="statistics-metric-grid">'+
        '<article><span>LISTENING TIME</span><strong>'+statDuration(listened)+'</strong><small>'+(useLifetimeTotals?'Measured time from detailed records only':'Measured playback time in this range')+'</small></article>'+
        '<article><span>TRACK STARTS</span><strong>'+plays.toLocaleString()+'</strong><small>'+(useLifetimeTotals?'Lifetime plays, including older versions':'Timestamped play starts in this range')+'</small></article>'+
        '<article><span>UNIQUE TRACKS</span><strong>'+uniqueTracks.size.toLocaleString()+'</strong><small>Different tracks played</small></article>'+
        '<article><span>ARTISTS DISCOVERED</span><strong>'+artists.length.toLocaleString()+'</strong><small>Artists heard in this range</small></article>'+
      '</div>'+
      '<div class="statistics-section-grid">'+
        '<section class="statistics-panel statistics-panel-wide"><div class="statistics-panel-head"><div><span>THE BIG PICTURE</span><h3>Listening activity</h3></div><small>'+statEscape(statRangeLabel())+'</small></div>'+statActivity(events)+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>YOUR SOUND</span><h3>Genre distribution</h3></div><small>By recorded plays</small></div>'+statDonut(genres)+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>YOUR FAVORITES</span><h3>Top artists</h3></div><small>'+(useLifetimeTotals?'Lifetime plays':'Tap to explore')+'</small></div>'+statBars(artists,'artist',r=>r.plays+' plays')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>ON REPEAT</span><h3>Top tracks</h3></div><small>'+(useLifetimeTotals?'Lifetime plays':'Tap to explore')+'</small></div>'+statBars(topTracks,'track',r=>r.plays+' plays')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>ALBUM JOURNEYS</span><h3>Most revisited albums</h3></div><small>'+(useLifetimeTotals?'Lifetime plays':'Tap to explore')+'</small></div>'+statBars(albums,'album',r=>r.plays+' plays')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>WHEN YOU LISTEN</span><h3>Time of day</h3></div><small>Starts by local hour</small></div>'+hourChart+'<div class="statistics-chart-caption">Most active hour: '+new Date(2000,0,1,peakHour).toLocaleTimeString([], {hour:'numeric'})+'</div></section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>WEEKLY RHYTHM</span><h3>Your most active days</h3></div><small>Recorded starts</small></div><div class="statistics-day-grid">'+dayBuckets.map((n,i)=>'<button type="button" data-stat-detail="weekday" data-stat-value="'+i+'"><strong>'+n+'</strong><span>'+dayNames[i]+'</span></button>').join('')+'</div><div class="statistics-chart-caption">Most active day: '+dayNames[peakDay]+'</div></section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>LIBRARY EXPLORATION</span><h3>How much have you explored?</h3></div></div><div class="statistics-explore-number">'+playedIds.size+' <small>of '+tracks.length+' tracks played at least once</small></div><div class="statistics-progress"><i style="width:'+(tracks.length?playedIds.size/tracks.length*100:0)+'%"></i></div><div class="statistics-explore-stats"><span>'+unplayed.length+' never played</span><span>'+fullyExplored+' fully explored albums</span><span>'+partialAlbums.length+' partly explored albums</span></div><button class="statistics-text-action" type="button" data-stat-detail="unplayed" data-stat-value="all">Explore unplayed tracks</button></section>'+
      '</div>'+
      '<section class="statistics-panel statistics-insights"><div class="statistics-panel-head"><div><span>THINGS YOU MIGHT NOT HAVE NOTICED</span><h3>Listening discoveries</h3></div><small>Based on your actual library data</small></div><div class="statistics-insight-grid">'+discoveries.map((x,i)=>'<article><span>0'+(i+1)+'</span><h4>'+statEscape(x.title)+'</h4><p>'+statEscape(x.body)+'</p></article>').join('')+'</div></section>'+
      '<section class="statistics-panel statistics-library-detail"><div class="statistics-panel-head"><div><span>YOUR COLLECTION</span><h3>Library exploration</h3></div></div><div class="statistics-library-columns"><div><strong>'+unplayed.length+'</strong><span>Tracks never played</span><button type="button" data-stat-detail="unplayed" data-stat-value="all">See tracks</button></div><div><strong>'+partialAlbums.length+'</strong><span>Albums partly explored</span><button type="button" data-stat-detail="partialAlbums" data-stat-value="all">See albums</button></div><div><strong>'+legacyPlays.toLocaleString()+'</strong><span>Lifetime play counter</span><small>Includes older plays that do not have individual timestamps</small></div><div><strong>'+allEvents.length.toLocaleString()+'</strong><span>Detailed play records</span><small>Recorded since this Statistics update</small></div></div></section>'+
      '<div class="statistics-section-grid">'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>HOW YOU LISTEN</span><h3>Listening sessions</h3></div><small>30-minute gaps define a new session</small></div><div class="statistics-session-metrics"><div><strong>'+sessions.length+'</strong><span>Sessions</span></div><div><strong>'+averageTracksPerSession.toFixed(1)+'</strong><span>Tracks per session</span></div><div><strong>'+statDuration(averageSession)+'</strong><span>Measured time per session</span></div></div><div class="statistics-chart-caption">A session groups nearby play starts. This is a useful estimate, not a claim that every track was played continuously.</div></section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>GENRE CROSSOVERS</span><h3>Sounds you combine</h3></div><small>Genres heard in the same session</small></div>'+(crossovers.length?crossovers.map(x=>'<div class="statistics-detail-row"><span>'+statEscape(x.name)+'</span><strong>'+x.sessions+' sessions</strong></div>').join(''):'<div class="statistics-empty">More sessions with multiple tagged genres are needed to find crossovers.</div>')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>ARTIST MOMENTUM</span><h3>Who is rising lately?</h3></div><small>Earlier half vs. recent half of this range</small></div>'+(momentum.length?momentum.map(x=>'<div class="statistics-detail-row"><span>'+statEscape(x.name)+'<small>'+x.earlier+' earlier · '+x.recent+' recent</small></span><strong>'+(x.recent>x.earlier?'↑ gaining':x.recent<x.earlier?'↓ quieter':'→ steady')+'</strong></div>').join(''):'<div class="statistics-empty">Artist momentum appears after a few plays.</div>')+'</section>'+
        '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>TRACK COMPLETION</span><h3>Finished listens</h3></div><small>Only full playback endings count</small></div><div class="statistics-explore-number">'+completed+' <small>of '+plays+' recorded starts completed</small></div><div class="statistics-progress"><i style="width:'+(events.length?completed/events.length*100:0)+'%"></i></div><div class="statistics-chart-caption">Sleeve records completion when playback reaches the end. A manual stop or skip is not treated as a completed listen.</div></section>'+
      '</div>'+
      '<section class="statistics-panel"><div class="statistics-panel-head"><div><span>DATA TRANSPARENCY</span><h3>What Sleeve can and cannot know yet</h3></div></div><div class="statistics-data-capabilities"><div><strong>Recorded</strong><span>Play start time, track/artist/album/genre snapshot, measured playback progress, and natural completion.</span></div><div><strong>Not reconstructed</strong><span>Older play dates, past listening durations, and historical skip reasons are not available from the old lifetime counters.</span></div><div><strong>Skip analysis</strong><span>Skip-specific patterns are not shown as facts yet. A track change can happen for several reasons, so Sleeve avoids guessing why.</span></div></div></section>';
    root.querySelectorAll('[data-stat-range]').forEach(btn=>btn.classList.toggle('active',btn.dataset.statRange===range));
    const custom=document.getElementById('statisticsCustomRange'); if(custom) custom.hidden=range!=='custom';
  }
  function showStatisticsDrilldown(kind,value) {
    const panel=document.getElementById('statisticsDrilldown'), title=document.getElementById('statisticsDrilldownTitle'), content=document.getElementById('statisticsDrilldownContent');
    if(!panel||!content) return;
    const events=statFilteredEvents(), tracks=statTracks();
    let selected=[], heading=value, intro='';
    if(kind==='genre'||kind==='artist'||kind==='album') selected=events.filter(e=>String(e[kind]||'')===value);
    else if(kind==='track') selected=events.filter(e=>(e.title+' · '+e.artist)===value);
    else if(kind==='hour'){selected=events.filter(e=>new Date(e.startedAt).getHours()===Number(value));heading=new Date(2000,0,1,Number(value)).toLocaleTimeString([], {hour:'numeric'});intro='Tracks started around this hour.';}
    else if(kind==='weekday'){selected=events.filter(e=>new Date(e.startedAt).getDay()===Number(value));heading=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][Number(value)];intro='Listening sessions that began on this weekday.';}
    else if(kind==='period'){selected=events.filter(e=>{const d=new Date(e.startedAt);const key=range==='all'||range==='year'?d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'):d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');return key===value;});heading=value;intro='A closer look at this activity period.';}
    else if(kind==='unplayed'){const rows=tracks.filter(t=>(Number(t.playCount)||0)===0 && !(Array.isArray(t.playHistory)&&t.playHistory.length));heading='Tracks not yet played';intro=rows.length+' tracks have no recorded play counter.';content.innerHTML=statTrackRows(rows);panel.hidden=false;panel.scrollIntoView({behavior:'smooth',block:'start'});title.textContent=heading;return;}
    else if(kind==='partialAlbums'){const groups=new Map();tracks.forEach(t=>{const k=(t.artist||'Unknown Artist')+' · '+(t.album||'Unknown Album');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(t);});const rows=Array.from(groups,([name,items])=>({name,items,played:items.filter(t=>(Number(t.playCount)||0)>0).length})).filter(x=>x.played>0&&x.played<x.items.length);heading='Partly explored albums';content.innerHTML=rows.length?rows.map(x=>'<div class="statistics-detail-row"><strong>'+statEscape(x.name)+'</strong><span>'+x.played+' / '+x.items.length+' tracks played</span></div>').join(''):'<div class="statistics-empty">No partly explored albums found.</div>';panel.hidden=false;panel.scrollIntoView({behavior:'smooth',block:'start'});title.textContent=heading;return;}
    const legacySelected = range==='all' && ['genre','artist','album','track'].includes(kind)
      ? tracks.filter(track => {
          if (kind==='track') return (track.title+' · '+(track.artist||'Unknown Artist'))===value;
          return String(track[kind] || (kind==='artist'?'Unknown Artist':kind==='album'?'Unknown Album':'Unknown Genre'))===value;
        })
      : [];
    const legacyCount=legacySelected.reduce((n,t)=>n+statLegacyPlaysForTrack(t),0);
    const listened=selected.reduce((n,e)=>n+e.listenedSeconds,0);
    const uniqueArtists=new Set([...selected.map(e=>e.artist),...legacySelected.map(t=>t.artist||'Unknown Artist')]);
    const uniqueAlbums=new Set([...selected.map(e=>e.album),...legacySelected.map(t=>t.album||'Unknown Album')]);
    const top=range==='all'
      ? statGroupWithLegacy(selected,legacySelected,e=>e.title+' · '+e.artist).map(row=>({...row,title:row.name.split(' · ')[0],artist:row.name.split(' · ').slice(1).join(' · ')})).slice(0,12)
      : statTopTracks(selected).slice(0,12);
    const recent=selected.slice().sort((a,b)=>b.startedAt-a.startedAt).slice(0,12);
    content.innerHTML='<p class="statistics-drilldown-intro">'+statEscape(intro||('A detailed report for '+heading+'.'))+'</p><div class="statistics-drilldown-metrics"><div><strong>'+selected.length+'</strong><span>Play starts</span></div><div><strong>'+statDuration(listened)+'</strong><span>Measured listening</span></div><div><strong>'+uniqueArtists.size+'</strong><span>Artists</span></div><div><strong>'+uniqueAlbums.size+'</strong><span>Albums</span></div></div><h4>Most played tracks</h4>'+(top.length?top.map((e,i)=>'<div class="statistics-detail-row"><span><b>'+(i+1)+'.</b> '+statEscape(e.title)+'<small>'+statEscape(e.artist)+'</small></span><strong>'+e.plays+' plays</strong></div>').join(''):'<div class="statistics-empty">No track records in this selection.</div>')+'<p class="statistics-chart-caption">'+(legacyCount?legacyCount.toLocaleString()+' older lifetime plays are included in these totals; their individual dates are unavailable.':'')+'</p><h4>Recent recorded plays</h4>'+(recent.length?recent.map(e=>'<div class="statistics-detail-row"><span>'+statEscape(e.title)+'<small>'+statEscape(e.artist)+' · '+statEscape(e.album)+'</small></span><strong>'+statDate(e.startedAt,{month:'short',day:'numeric',year:'numeric'})+' · '+new Date(e.startedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})+'</strong></div>').join(''):'<div class="statistics-empty">No recent plays in this selection.</div>');
    panel.hidden=false; title.textContent=heading; panel.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function statTrackRows(rows) {
    return rows.length?rows.slice(0,100).map(t=>'<div class="statistics-detail-row"><span>'+statEscape(t.title)+'<small>'+statEscape(t.artist||'Unknown Artist')+' · '+statEscape(t.album||'Unknown Album')+'</small></span><strong>Never played</strong></div>').join(''):'<div class="statistics-empty">Every track has a recorded play.</div>';
  }
  function openStatisticsPage() {
    closeListeningHistoryPage();
    document.body.classList.add('statistics-page-active');
    document.getElementById('statisticsPage').hidden=false;
    document.getElementById('navStats')?.classList.add('active');
    document.querySelectorAll('.nav-item').forEach(btn=>{if(btn.id!=='navStats')btn.classList.remove('active');});
    renderStatisticsPage();
  }
  function closeStatisticsPage() {
    document.body.classList.remove('statistics-page-active');
    document.getElementById('statisticsPage').hidden=true;
    document.getElementById('navStats')?.classList.remove('active');
    document.getElementById('navHome')?.classList.add('active');
  }
  function refreshStatisticsIfOpen() { if(document.body.classList.contains('statistics-page-active')) renderStatisticsPage(); }
  document.getElementById('statisticsClose')?.addEventListener('click',closeStatisticsPage);
  document.getElementById('statisticsDrilldownClose')?.addEventListener('click',()=>{document.getElementById('statisticsDrilldown').hidden=true;});
  document.getElementById('navHome')?.addEventListener('click',closeStatisticsPage);
  document.querySelectorAll('.nav-item:not(#navStats)').forEach(btn=>btn.addEventListener('click',()=>{if(document.body.classList.contains('statistics-page-active'))closeStatisticsPage();}));
  document.addEventListener('click', event => {
    if (event.target.closest('#musicPlaylistList, #videoPlaylistList, #spotifyAlbumList, #trackListSidebar')) closeStatisticsPage();
  }, true);
  document.getElementById('statisticsPage')?.addEventListener('click',event=>{
    const rangeBtn=event.target.closest('[data-stat-range]');
    if(rangeBtn){range=rangeBtn.dataset.statRange;renderStatisticsPage();return;}
    const detail=event.target.closest('[data-stat-detail]');
    if(detail)showStatisticsDrilldown(detail.dataset.statDetail,detail.dataset.statValue);
  });
  document.getElementById('statisticsDateFrom')?.addEventListener('change',event=>{customFrom=event.target.value;renderStatisticsPage();});
  document.getElementById('statisticsDateTo')?.addEventListener('change',event=>{customTo=event.target.value;renderStatisticsPage();});
  function findActivePlayEvent(track){
    if (!track || !Array.isArray(track.playHistory)) return null;
    return track.playHistory.findLast
      ? track.playHistory.findLast(item => item.id === track._activePlayHistoryId)
      : track.playHistory.slice().reverse().find(item => item.id === track._activePlayHistoryId);
  }

  // All playback engines report through this event so FLAC/WASM and stem
  // playback contribute to the same per-play history as regular audio.
  window.addEventListener('sleeve-playback-progress', event => {
    const detail = event.detail || {};
    const track = playlist.find(item => String(item.id) === String(detail.trackId));
    if (!track) return;
    const playEvent = findActivePlayEvent(track);
    const now = Math.max(0, Number(detail.currentTime) || 0);

    if (detail.reset || activeTrackId !== track.id) {
      lastProgressTime = now;
      activeTrackId = track.id;
    } else if (lastProgressTime !== null) {
      const delta = now - lastProgressTime;
      if (delta > 0 && delta <= 4 && playEvent) {
        // Keep fractional seconds between frequent WASM animation-frame ticks.
        playEvent.listenedSeconds = Math.max(0, Number(playEvent.listenedSeconds) || 0) + delta;
      }
      lastProgressTime = now;
    }

    if (detail.playing === false) {
      if (!track.remoteNetworkTrack) dbPut(track);
      lastProgressTime = null;
      activeTrackId = null;
      refreshStatisticsIfOpen();
      return;
    }

    if (Date.now() - lastPersistAt > 15000) {
      lastPersistAt = Date.now();
      if (!track.remoteNetworkTrack) dbPut(track);
      refreshStatisticsIfOpen();
    }
  });

  window.addEventListener('sleeve-playback-completed', event => {
    const detail = event.detail || {};
    const track = playlist.find(item => String(item.id) === String(detail.trackId));
    if (!track) return;
    const playEvent = findActivePlayEvent(track);
    if (playEvent) {
      playEvent.completed = true;
      playEvent.listenedSeconds = Math.max(
        Number(playEvent.listenedSeconds) || 0,
        Number(detail.duration) || Number(track.duration) || 0
      );
      if (!track.remoteNetworkTrack) dbPut(track);
    }
    lastProgressTime = null;
    activeTrackId = null;
    refreshStatisticsIfOpen();
  });

  // Listening History is built from the same per-play records used by Statistics.
  // Older lifetime counters remain available in Statistics but have no timestamps,
  // so they are intentionally not presented as dated history entries.
  let historyRange = 'all';
  let historySearch = '';

  function historyFilteredEvents() {
    const now = new Date();
    let from = 0;
    if (historyRange === 'today') from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    else if (historyRange === 'week') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      from = start.getTime();
    } else if (historyRange === 'month') from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const query = historySearch.trim().toLocaleLowerCase();
    return statEvents()
      .filter(event => event.startedAt >= from)
      .filter(event => !query || [event.title,event.artist,event.album,event.genre,event.playlistName].some(value => String(value || '').toLocaleLowerCase().includes(query)))
      .sort((a,b) => b.startedAt - a.startedAt);
  }

  function historyArtwork(track) {
    if (track && track.thumbUrl && track.thumbKind !== 'video') {
      return '<img src="'+statEscape(track.thumbUrl)+'" alt="" loading="lazy">';
    }
    if (track) {
      const artist = (track.artist || '').trim() || 'Unknown Artist';
      const album = canonicalAlbumName(track.album);
      const art = albumThumbs.get(albumKey(artist, album));
      if (art && art.url && art.kind !== 'video') {
        return '<img src="'+statEscape(art.url)+'" alt="" loading="lazy">';
      }
    }
    const label = track && (track.album || track.title) || '♪';
    return '<span class="history-art-fallback">'+statEscape(String(label).trim().charAt(0).toUpperCase() || '♪')+'</span>';
  }

  function historyTrackButton(event, label) {
    return '<button type="button" class="history-play-icon" data-history-play-track="'+statEscape(event.trackId)+'" aria-label="'+statEscape(label || ('Play '+event.title))+'">▶</button>';
  }

  function historyDuration(seconds) {
    const value = Math.max(0, Math.round(Number(seconds) || 0));
    if (value < 60) return value+'s';
    const minutes = Math.floor(value/60), remainder = value%60;
    return minutes+'m'+(remainder ? ' '+remainder+'s' : '');
  }

  function renderListeningHistoryPage() {
    const root = document.getElementById('listeningHistoryContent');
    if (!root) return;
    const events = historyFilteredEvents();
    const tracks = statTracks();
    const trackById = new Map(tracks.map(track => [String(track.id), track]));
    const allEvents = statEvents();
    const datedHistoryCount = allEvents.length;

    const albums = new Map();
    const listenedPlaylists = new Map();
    events.forEach(event => {
      const track = trackById.get(String(event.trackId));
      const artist = event.artist || 'Unknown Artist';
      const album = canonicalAlbumName(event.album);
      const albumKey = normalizeArtistCredit(artist)+' · '+normalizeAlbumKey(album);
      if (!albums.has(albumKey)) albums.set(albumKey, {name:album,artist,events:[],last:event,track});
      albums.get(albumKey).events.push(event);
      if (event.playlistId && event.playlistName) {
        const key = String(event.playlistId);
        if (!listenedPlaylists.has(key)) listenedPlaylists.set(key,{id:event.playlistId,name:event.playlistName,events:[],last:event});
        listenedPlaylists.get(key).events.push(event);
      }
    });
    const albumCards = Array.from(albums.values()).sort((a,b)=>b.last.startedAt-a.last.startedAt).slice(0,8);
    const playlistCards = Array.from(listenedPlaylists.values()).sort((a,b)=>b.last.startedAt-a.last.startedAt).slice(0,4);
    const sessions = [];
    events.slice().sort((a,b)=>a.startedAt-b.startedAt).forEach(event => {
      let session = sessions[sessions.length-1];
      if (!session || event.startedAt-session.lastAt > 30*60*1000) {
        session = {events:[],firstAt:event.startedAt,lastAt:event.startedAt,seconds:0,genres:new Map()};
        sessions.push(session);
      }
      session.events.push(event);
      session.lastAt = event.startedAt;
      session.seconds += event.listenedSeconds;
      const genre = event.genre || 'Unknown Genre';
      const genreKey = normalizeGenreKey(genre);
      const currentGenre = session.genres.get(genreKey) || { name: genre, count: 0 };
      currentGenre.count++;
      if (genre.localeCompare(currentGenre.name) < 0) currentGenre.name = genre;
      session.genres.set(genreKey,currentGenre);
    });
    sessions.reverse();
    const recent = events.slice(0,100);

    const albumMarkup = albumCards.length ? albumCards.map(card => {
      const ids = [...new Set(card.events.slice().sort((a,b)=>a.startedAt-b.startedAt).map(e=>String(e.trackId)))];
      const last = card.last;
      const track = card.track;
      const totalTracks = tracks.filter(item => normalizeArtistCredit(item.artist || 'Unknown Artist') === normalizeArtistCredit(card.artist) && normalizeAlbumKey(item.album) === normalizeAlbumKey(card.name)).length;
      const progress = totalTracks ? Math.max(0,Math.min(100,new Set(card.events.map(e=>String(e.trackId))).size/totalTracks*100)) : 0;
      return '<article class="history-continue-card"><div class="history-art">'+historyArtwork(track)+'</div><div class="history-continue-copy"><strong>'+statEscape(card.name)+'</strong><span>'+statEscape(card.artist)+'</span><small>Last played '+statDate(last.startedAt,{month:'short',day:'numeric'})+'</small>'+(progress>0&&progress<100?'<i class="history-progress"><b style="width:'+progress+'%"></b></i>':'')+'</div><button type="button" class="history-card-play" data-history-play-collection="'+statEscape(ids.join(','))+'" aria-label="Play '+statEscape(card.name)+'">▶</button></article>';
    }).join('') : '<div class="history-empty">Albums you play will appear here.</div>';
    const playlistMarkup = playlistCards.map(card => {
      const ids = [...new Set(card.events.slice().sort((a,b)=>a.startedAt-b.startedAt).map(e=>String(e.trackId)))];
      const firstTrack = trackById.get(String(card.events[card.events.length-1].trackId));
      return '<article class="history-continue-card history-playlist-card"><div class="history-art">'+historyArtwork(firstTrack)+'</div><div class="history-continue-copy"><strong>'+statEscape(card.name)+'</strong><span>Playlist · '+ids.length+' tracks heard</span><small>Last played '+statDate(card.last.startedAt,{month:'short',day:'numeric'})+'</small></div><button type="button" class="history-card-play" data-history-play-collection="'+statEscape(ids.join(','))+'" aria-label="Play '+statEscape(card.name)+'">▶</button></article>';
    }).join('');

    const recentMarkup = recent.length ? '<div class="history-track-table"><div class="history-track-header"><span>Track</span><span>Album</span><span>Date played</span><span>Duration</span><span></span></div>'+recent.map(event => {
      const track = trackById.get(String(event.trackId));
      return '<div class="history-track-row" data-history-row="'+statEscape(event.trackId)+'"><div class="history-track-main"><div class="history-track-art">'+historyArtwork(track)+'</div><div><strong>'+statEscape(event.title)+'</strong><small>'+statEscape(event.artist)+'</small></div></div><span class="history-track-album">'+statEscape(event.album)+'</span><span class="history-track-date">'+statDate(event.startedAt,{month:'short',day:'numeric',year:'numeric'})+' · '+new Date(event.startedAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+'</span><span class="history-track-duration">'+(event.listenedSeconds ? historyDuration(event.listenedSeconds) : '—')+'</span>'+historyTrackButton(event,'Play '+event.title)+'</div>';
    }).join('')+'</div>' : '<div class="history-empty">No dated plays match this filter yet. Older lifetime play counts are still included in Statistics, but they do not contain individual dates.</div>';

    const sessionMarkup = sessions.length ? sessions.slice(0,12).map((session,index) => {
      const genre = Array.from(session.genres.values()).sort((a,b)=>b.count-a.count)[0]?.name;
      const ids = [...new Set(session.events.map(e=>String(e.trackId)))];
      const day = statDate(session.firstAt,{weekday:'long',month:'long',day:'numeric'});
      const sameDay = new Date(session.firstAt).toDateString() === new Date(session.lastAt).toDateString();
      const time = new Date(session.firstAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
      const endTime = new Date(session.lastAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
      return '<article class="history-session-card"><div class="history-session-date"><span>'+statEscape(day)+'</span><strong>'+(index===0?'MOST RECENT':'SESSION')+'</strong></div><div class="history-session-main"><h4>'+statEscape(sameDay ? time+' listening' : time+' – '+endTime)+'</h4><p>'+session.events.length+' plays · '+historyDuration(session.seconds)+(genre && genre!=='Unknown Genre'?' · Mostly '+statEscape(genre):'')+'</p><div class="history-session-tracks">'+session.events.slice(0,5).map(e=>'<span>'+statEscape(e.title)+'</span>').join('')+(session.events.length>5?'<span>+'+(session.events.length-5)+' more</span>':'')+'</div></div><button type="button" class="history-session-play" data-history-play-collection="'+statEscape(ids.join(','))+'">Play session</button></article>';
    }).join('') : '<div class="history-empty">Listening sessions will appear after Sleeve records dated plays.</div>';

    root.innerHTML =
      '<div class="history-data-note">'+datedHistoryCount.toLocaleString()+' dated play records available. Your older lifetime counters remain preserved in Statistics; Sleeve cannot reconstruct dates for those plays.</div>'+
      '<section class="history-section"><div class="history-section-heading"><div><span>BACK INTO THE GROOVE</span><h3>Continue Listening</h3></div><small>Albums and playlists you have played recently</small></div><div class="history-continue-grid">'+albumMarkup+playlistMarkup+'</div></section>'+
      '<section class="history-section"><div class="history-section-heading"><div><span>YOUR RECENT ACTIVITY</span><h3>Recently Played</h3></div><small>Newest first · up to 100 plays</small></div>'+recentMarkup+'</section>'+
      '<section class="history-section"><div class="history-section-heading"><div><span>THE BIG PICTURE</span><h3>Your Listening Sessions</h3></div><small>A new session starts after a 30-minute gap</small></div><div class="history-session-list">'+sessionMarkup+'</div></section>';

    document.querySelectorAll('[data-history-range]').forEach(button=>button.classList.toggle('active',button.dataset.historyRange===historyRange));
  }

  function playHistoryCollection(rawIds) {
    const ids = String(rawIds || '').split(',').filter(Boolean);
    const indices = ids.map(id=>playlist.findIndex(track=>String(track.id)===id)).filter(index=>index>=0);
    if (!indices.length) return;
    playTrackAt(indices[0],true,indices.map(index=>playlist[index].id));
  }

  function openListeningHistoryPage() {
    closeStatisticsPage();
    currentView = { type: 'home' };
    document.body.classList.add('listening-history-page-active');
    const page=document.getElementById('listeningHistoryPage');
    if(page) page.hidden=false;
    document.getElementById('navHistory')?.classList.add('active');
    document.querySelectorAll('.nav-item').forEach(button=>{if(button.id!=='navHistory')button.classList.remove('active');});
    renderListeningHistoryPage();
  }

  function closeListeningHistoryPage() {
    document.body.classList.remove('listening-history-page-active');
    const page=document.getElementById('listeningHistoryPage');
    if(page) page.hidden=true;
    document.getElementById('navHistory')?.classList.remove('active');
    document.getElementById('navHome')?.classList.add('active');
  }

  document.getElementById('navHistory')?.addEventListener('click',openListeningHistoryPage);
  document.getElementById('historyClose')?.addEventListener('click',closeListeningHistoryPage);
  document.getElementById('navHome')?.addEventListener('click',closeListeningHistoryPage);
  document.querySelectorAll('.nav-item:not(#navHistory)').forEach(button=>button.addEventListener('click',()=>{if(document.body.classList.contains('listening-history-page-active'))closeListeningHistoryPage();}));
  document.addEventListener('click', event => {
    if (event.target.closest('#musicPlaylistList, #videoPlaylistList, #spotifyAlbumList, #trackListSidebar')) closeListeningHistoryPage();
  }, true);
  document.getElementById('historySearch')?.addEventListener('input',event=>{historySearch=event.target.value||'';renderListeningHistoryPage();const input=document.getElementById('historySearch');if(input){input.focus();input.setSelectionRange(input.value.length,input.value.length);}});
  document.getElementById('listeningHistoryPage')?.addEventListener('click',event=>{
    const rangeButton=event.target.closest('[data-history-range]');
    if(rangeButton){historyRange=rangeButton.dataset.historyRange;renderListeningHistoryPage();return;}
    const trackButton=event.target.closest('[data-history-play-track]');
    if(trackButton){const index=playlist.findIndex(track=>String(track.id)===String(trackButton.dataset.historyPlayTrack));if(index>=0)playTrackAt(index,true);return;}
    const trackRow=event.target.closest('[data-history-row]');
    if(trackRow){const index=playlist.findIndex(track=>String(track.id)===String(trackRow.dataset.historyRow));if(index>=0)playTrackAt(index,true);return;}
    const collectionButton=event.target.closest('[data-history-play-collection]');
    if(collectionButton){playHistoryCollection(collectionButton.dataset.historyPlayCollection);return;}
  });
  document.getElementById('historyClear')?.addEventListener('click',()=>{
    const confirmed=confirm('Clear all dated listening history and lifetime play counters? This cannot be undone. Your music files and playlists will stay in your library.');
    if(!confirmed)return;
    statTracks().forEach(track=>{track.playHistory=[];track.playCount=0;track.lastPlayedAt=null;delete track._activePlayHistoryId;delete track._playMarkedForSession;if(!track.remoteNetworkTrack)dbPut(track);});
    historySearch='';
    const search=document.getElementById('historySearch');if(search)search.value='';
    renderListeningHistoryPage();
    if(typeof refreshRuleSmartPlaylists==='function' && refreshRuleSmartPlaylists()) scheduleRender(searchInput.value);
    if(typeof refreshStatisticsIfOpen==='function')refreshStatisticsIfOpen();
  });
  window.openSleeveListeningHistory = openListeningHistoryPage;

  window.openSleeveStatistics = openStatisticsPage;
})();
