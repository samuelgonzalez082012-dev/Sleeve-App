/*
 * Finding, importing and converting music.
 *
 * - Playlist import (Exportify)
 * - Find Music panel
 * - Discover artists
 * - Watched download folder
 * - Open-licensed downloads
 * - Link and CSV import
 * - File conversion
 * - spotDL
 */

// ========== Playlist import (Exportify) ==========

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) api.install(root);
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const DB_NAME = 'sleeveDB';
  const TRACK_STORE = 'tracks';
  const PLAYLIST_STORE = 'playlists';
  const AUDIO_EXTENSIONS = new Set([
    'aac', 'aif', 'aiff', 'alac', 'flac', 'm4a', 'mp3', 'oga', 'ogg',
    'opus', 'wav', 'wave', 'wma', 'caf', 'ape', 'wv', 'mp4', 'm4b'
  ]);

  function normalizeHeader(value) {
    return String(value == null ? '' : value)
      .replace(/^\uFEFF/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  // Small RFC-4180-style parser: quoted commas, escaped quotes, and CRLF are supported.
  function parseCsv(text) {
    if (typeof text !== 'string') throw new TypeError('The CSV contents must be text.');
    const source = text.replace(/^\uFEFF/, '');
    const records = [];
    let record = [];
    let field = '';
    let quoted = false;

    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (quoted) {
        if (char === '"') {
          if (source[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            quoted = false;
          }
        } else {
          field += char;
        }
        continue;
      }

      if (char === '"' && field.length === 0) {
        quoted = true;
      } else if (char === ',') {
        record.push(field);
        field = '';
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && source[i + 1] === '\n') i += 1;
        record.push(field);
        if (record.some((cell) => String(cell).trim() !== '')) records.push(record);
        record = [];
        field = '';
      } else {
        field += char;
      }
    }

    if (quoted) throw new Error('This CSV has an unfinished quoted field. Export it again as CSV and retry.');
    if (field.length || record.length) {
      record.push(field);
      if (record.some((cell) => String(cell).trim() !== '')) records.push(record);
    }
    if (records.length < 2) throw new Error('The CSV does not contain any playlist tracks.');

    const headers = records[0].map((header) => normalizeHeader(header));
    const findColumn = (aliases) => headers.findIndex((header) => aliases.includes(header));
    const titleIndex = findColumn(['trackname', 'tracktitle', 'songname', 'track', 'title', 'name']);
    const artistIndex = findColumn(['artistnames', 'artistname', 'artists', 'artist']);
    const albumIndex = findColumn(['albumname', 'album']);

    if (titleIndex < 0) {
      throw new Error('I could not find a Track Name column. Use the CSV exported by Exportify, not a screenshot or copied webpage.');
    }

    const tracks = [];
    for (let i = 1; i < records.length; i += 1) {
      const cells = records[i];
      const title = String(cells[titleIndex] || '').trim();
      if (!title) continue;
      tracks.push({
        title,
        artist: artistIndex >= 0 ? String(cells[artistIndex] || '').trim() : '',
        album: albumIndex >= 0 ? String(cells[albumIndex] || '').trim() : '',
        rowNumber: i + 1
      });
    }
    if (!tracks.length) throw new Error('No rows with track names were found in this CSV.');
    return tracks;
  }

  function basename(filePath) {
    const cleaned = String(filePath == null ? '' : filePath).replace(/\\/g, '/');
    return cleaned.slice(cleaned.lastIndexOf('/') + 1);
  }

  function removeKnownExtension(value) {
    const match = String(value).match(/\.([a-z0-9]{2,5})$/i);
    if (match && AUDIO_EXTENSIONS.has(match[1].toLowerCase())) {
      return String(value).slice(0, -match[0].length);
    }
    return String(value);
  }

  function normalizeMusicKey(value) {
    return String(value == null ? '' : value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function normalizeTitleText(value) {
    let stem = removeKnownExtension(String(value == null ? '' : value)).trim();

    // Ignore common clean-edition tags in either parentheses or square brackets.
    stem = stem.replace(/\s*\(\s*clean\s*\)\s*/gi, ' ');
    stem = stem.replace(/\s*\[\s*clean\s*\]\s*/gi, ' ');

    // Ignore a leading release year, e.g. (1999) or (2013), before the track number.
    stem = stem.replace(/^\s*\(\s*(?:19|20)\d{2}\s*\)\s*/, '');

    // Covers 02-fake it, 02 - fake it, 02_fake it, 02.fake it, and 02 (sic).
    stem = stem.replace(/^\s*(?:(?:track|disc|disk|cd)\s*)?\d{1,3}\s*(?:[-_.:–—)]\s*|\s+)/i, '');
    return normalizeMusicKey(stem);
  }

  function normalizeTrackTitle(value) {
    return normalizeTitleText(basename(value));
  }

  function splitArtistNames(artist) {
    const whole = normalizeMusicKey(artist);
    const pieces = String(artist || '')
      .split(/\s*,\s*/)
      .map(normalizeMusicKey)
      .filter(Boolean);
    if (whole) pieces.unshift(whole);
    return [...new Set(pieces)];
  }

  function trackTitleKeys(track) {
    const keys = new Set();
    if (track && track.title) {
      const metadataKey = normalizeMusicKey(track.title);
      if (metadataKey) keys.add(metadataKey);
      const strippedKey = normalizeTitleText(track.title);
      if (strippedKey) keys.add(strippedKey);
    }
    const pathCandidates = [
      track && track.sourcePath,
      track && track.file && track.file.name,
      track && track.filename,
      track && track.path
    ];
    pathCandidates.forEach((candidate) => {
      const key = normalizeTrackTitle(candidate);
      if (key) keys.add(key);
    });
    return keys;
  }

  function scoreTrackMatch(row, track) {
    const rowTitle = normalizeTitleText(row.title);
    if (!rowTitle) return null;
    const metadataTitle = normalizeTitleText(track && track.title);
    const fileTitleKeys = trackTitleKeys(track);
    const titleMatchesMetadata = metadataTitle === rowTitle;
    const titleMatchesFilename = fileTitleKeys.has(rowTitle);
    if (!titleMatchesMetadata && !titleMatchesFilename) return null;

    let score = titleMatchesMetadata ? 100 : 85;
    const rowArtist = normalizeMusicKey(row.artist);
    const trackArtist = normalizeMusicKey(track && track.artist);
    let artistMatch = false;
    let artistConflict = false;
    if (rowArtist && trackArtist) {
      const acceptableArtistKeys = splitArtistNames(row.artist);
      artistMatch = acceptableArtistKeys.some((candidate) => candidate === trackArtist)
        || rowArtist === trackArtist;
      artistConflict = !artistMatch;
      score += artistMatch ? 40 : -50;
    }

    const rowAlbum = normalizeMusicKey(row.album);
    const trackAlbum = normalizeMusicKey(track && track.album);
    if (rowAlbum && trackAlbum && rowAlbum === trackAlbum) score += 15;

    return { track, score, artistMatch, artistConflict, titleMatchesMetadata, titleMatchesFilename };
  }

  function matchPlaylistRows(csvRows, libraryTracks) {
    const safeLibrary = (Array.isArray(libraryTracks) ? libraryTracks : [])
      .filter((track) => track && track.kind !== 'video' && track.id != null);

    return (Array.isArray(csvRows) ? csvRows : []).map((row) => {
      const candidates = safeLibrary
        .map((track) => scoreTrackMatch(row, track))
        .filter(Boolean)
        .sort((a, b) => b.score - a.score || String(a.track.title || '').localeCompare(String(b.track.title || '')));
      if (!candidates.length) return { row, candidates: [], match: null, status: 'missing' };

      const top = candidates[0];
      const second = candidates[1];
      const uniqueTopScore = !second || top.score > second.score;
      const artistIsSafe = !normalizeMusicKey(row.artist) || top.artistMatch;
      // Without artist metadata, only auto-match a single title candidate. This avoids
      // silently selecting the wrong version when two songs share a title.
      const titleIsSafe = normalizeMusicKey(row.artist) ? artistIsSafe : candidates.length === 1;
      const confidenceIsHigh = top.titleMatchesMetadata || top.titleMatchesFilename;
      const autoMatch = uniqueTopScore && titleIsSafe && confidenceIsHigh && top.score >= 85;

      return {
        row,
        candidates,
        match: autoMatch ? top.track : null,
        status: autoMatch ? 'matched' : 'review'
      };
    });
  }

  function getTrackLabel(track) {
    const fileName = basename(track && (track.sourcePath || (track.file && track.file.name) || track.filename || ''));
    const title = String(track && track.title || normalizeTrackTitle(fileName) || 'Untitled track').trim();
    const artist = String(track && track.artist || 'Unknown Artist').trim();
    const source = fileName && fileName.toLowerCase() !== title.toLowerCase() ? ` · ${fileName}` : '';
    return `${title} — ${artist}${source}`;
  }

  // Search all useful local-library fields, not only the metadata title. This
  // gives people a reliable manual fallback when automatic matching misses.
  function filterLibraryTracks(query, libraryTracks) {
    const tokens = normalizeMusicKey(query).split(' ').filter(Boolean);
    const safeLibrary = (Array.isArray(libraryTracks) ? libraryTracks : [])
      .filter((track) => track && track.kind !== 'video' && track.id != null);

    return safeLibrary
      .filter((track) => {
        if (!tokens.length) return true;
        const searchableText = normalizeMusicKey([
          track.title,
          track.artist,
          track.album,
          track.sourcePath,
          track.file && track.file.name,
          track.filename,
          track.path
        ].filter(Boolean).join(' '));
        return tokens.every((token) => searchableText.includes(token));
      })
      .sort((a, b) => getTrackLabel(a).localeCompare(getTrackLabel(b)));
  }

  function openDatabase(root) {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) {
        reject(new Error('Browser storage is unavailable, so Sleeve cannot read your local library.'));
        return;
      }
      let request;
      try {
        request = root.indexedDB.open(DB_NAME);
      } catch (error) {
        reject(error);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(TRACK_STORE)) db.createObjectStore(TRACK_STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(PLAYLIST_STORE)) db.createObjectStore(PLAYLIST_STORE, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('albumArt')) db.createObjectStore('albumArt', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('artistArt')) db.createObjectStore('artistArt', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Sleeve could not open its local library database.'));
      request.onblocked = () => reject(new Error('Sleeve storage is busy. Close other Sleeve windows and try again.'));
    });
  }

  async function readLibrary(root) {
    const db = await openDatabase(root);
    try {
      if (!db.objectStoreNames.contains(TRACK_STORE) || !db.objectStoreNames.contains(PLAYLIST_STORE)) {
        throw new Error('Sleeve’s local library database is missing its track or playlist store.');
      }
      return await new Promise((resolve, reject) => {
        const tx = db.transaction([TRACK_STORE, PLAYLIST_STORE], 'readonly');
        const tracksRequest = tx.objectStore(TRACK_STORE).getAll();
        const playlistsRequest = tx.objectStore(PLAYLIST_STORE).getAll();
        let tracks = [];
        let playlists = [];
        tracksRequest.onsuccess = () => { tracks = tracksRequest.result || []; };
        playlistsRequest.onsuccess = () => { playlists = playlistsRequest.result || []; };
        tx.oncomplete = () => resolve({ tracks, playlists });
        tx.onerror = () => reject(tx.error || new Error('Sleeve could not read the local library.'));
        tx.onabort = () => reject(tx.error || new Error('Reading the local library was cancelled.'));
      });
    } finally {
      db.close();
    }
  }

  async function saveImportedPlaylist(root, playlistName, trackIds) {
    const cleanIds = Array.isArray(trackIds) ? trackIds.filter((id) => id != null) : [];
    if (!cleanIds.length) throw new Error('Choose at least one local song before creating the playlist.');
    const cleanName = String(playlistName || '').trim();
    if (!cleanName) throw new Error('Enter a name for the playlist.');

    const db = await openDatabase(root);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(PLAYLIST_STORE, 'readwrite');
        const store = tx.objectStore(PLAYLIST_STORE);
        const readRequest = store.getAll();
        let savedRecord = null;
        readRequest.onsuccess = () => {
          const existing = readRequest.result || [];
          const names = new Set(existing.map((item) => String(item.name || '').trim().toLocaleLowerCase()));
          let finalName = cleanName;
          let suffix = 2;
          while (names.has(finalName.toLocaleLowerCase())) {
            finalName = `${cleanName} (${suffix})`;
            suffix += 1;
          }
          const numericIds = existing.map((item) => Number(item.id)).filter(Number.isFinite);
          const nextId = numericIds.reduce((maxId, id) => Math.max(maxId, id), 0) + 1;
          savedRecord = { id: nextId, name: finalName, type: 'music', trackIds: cleanIds, thumb: null };
          store.put(savedRecord);
        };
        tx.oncomplete = () => resolve(savedRecord);
        tx.onerror = () => reject(tx.error || new Error('Sleeve could not save the imported playlist.'));
        tx.onabort = () => reject(tx.error || new Error('Saving the playlist was cancelled.'));
      });
    } finally {
      db.close();
    }
  }

  function makeElement(document, tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = String(text);
    return element;
  }

  function install(root) {
    if (!root || !root.document || root.location.search.includes('mini=1')) return;
    const document = root.document;
    if (document.getElementById('sleeveExportifyImportButton')) return;

    const actions = document.querySelector('.playlist-section-actions');
    if (!actions) return;

    const trigger = makeElement(document, 'button', 'sp-import-trigger');
    trigger.id = 'sleeveExportifyImportButton';
    trigger.type = 'button';
    trigger.title = 'Import a Spotify / Exportify playlist CSV';
    trigger.setAttribute('aria-label', 'Import a Spotify or Exportify playlist');
    trigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5"/><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>';
    const newPlaylistButton = document.getElementById('newMusicPlaylistBtn');
    if (newPlaylistButton && newPlaylistButton.parentElement === actions) actions.insertBefore(trigger, newPlaylistButton);
    else actions.appendChild(trigger);
    trigger.addEventListener('click', () => openImportDialog(root));
  }

  function openImportDialog(root) {
    const document = root.document;
    if (document.querySelector('.sp-import-backdrop')) return;

    const backdrop = makeElement(document, 'div', 'sp-import-backdrop');
    backdrop.innerHTML = `
      <section class="sp-import-dialog" role="dialog" aria-modal="true" aria-labelledby="spImportTitle">
        <header class="sp-import-header">
          <div class="sp-import-heading">
            <span class="sp-import-eyebrow">PLAYLIST TOOLS</span>
            <h2 id="spImportTitle">Import a playlist</h2>
            <p>Bring an Exportify CSV into Sleeve using songs already in your library.</p>
          </div>
          <button class="sp-import-close" type="button" data-action="close" aria-label="Close import dialog">×</button>
        </header>
        <div class="sp-import-error" data-role="error" hidden></div>
        <section class="sp-import-start" data-role="start">
          <label class="sp-import-dropzone" for="spImportCsvFile">
            <span class="sp-import-upload-icon" aria-hidden="true">↑</span>
            <strong>Choose Exportify CSV</strong>
            <span>CSV file · Track titles and artists are read locally</span>
            <input id="spImportCsvFile" type="file" accept=".csv,text/csv" />
          </label>
          <div class="sp-import-note"><strong>Before you import</strong><span>The songs must already be added to Sleeve as regular local audio files. Spotify’s protected offline downloads are not audio files Sleeve can play.</span></div>
          <p class="sp-import-help">Export the playlist from Exportify, then select its downloaded .csv file here.</p>
        </section>
        <section class="sp-import-preview" data-role="preview" hidden>
          <div class="sp-import-summary" data-role="summary"></div>
          <label class="sp-import-name-label" for="spImportPlaylistName">Playlist name</label>
          <input class="sp-import-name" id="spImportPlaylistName" maxlength="200" type="text" autocomplete="off" />
          <div class="sp-import-list-heading"><span>Tracks in CSV order</span><span data-role="list-count"></span></div>
          <div class="sp-import-track-list" data-role="track-list"></div>
          <p class="sp-import-footnote">Unmatched tracks can be selected manually or left as “Skip this track.” Repeated songs in the CSV keep their original positions.</p>
          <div class="sp-import-actions">
            <button class="sp-import-button sp-import-button-secondary" type="button" data-action="back">Choose another CSV</button>
            <button class="sp-import-button sp-import-button-primary" type="button" data-action="save" disabled>Create playlist</button>
          </div>
        </section>
        <section class="sp-import-complete" data-role="complete" hidden>
          <span class="sp-import-complete-icon" aria-hidden="true">✓</span>
          <h3>Playlist saved</h3>
          <p data-role="complete-message"></p>
          <div class="sp-import-actions">
            <button class="sp-import-button sp-import-button-secondary" type="button" data-action="close">Done for now</button>
            <button class="sp-import-button sp-import-button-primary" type="button" data-action="reload">Reload Sleeve</button>
          </div>
        </section>
      </section>`;

    document.body.appendChild(backdrop);
    const dialog = backdrop.querySelector('.sp-import-dialog');
    const startPanel = backdrop.querySelector('[data-role="start"]');
    const previewPanel = backdrop.querySelector('[data-role="preview"]');
    const completePanel = backdrop.querySelector('[data-role="complete"]');
    const errorBox = backdrop.querySelector('[data-role="error"]');
    const fileInput = backdrop.querySelector('#spImportCsvFile');
    const nameInput = backdrop.querySelector('#spImportPlaylistName');
    const summary = backdrop.querySelector('[data-role="summary"]');
    const listCount = backdrop.querySelector('[data-role="list-count"]');
    const trackList = backdrop.querySelector('[data-role="track-list"]');
    const saveButton = backdrop.querySelector('[data-action="save"]');
    let libraryTracks = [];
    let rows = [];
    let loadedFileName = '';
    let isSaving = false;

    function showError(message) {
      errorBox.hidden = !message;
      errorBox.textContent = message || '';
    }

    function close() {
      root.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    }

    function switchPanel(panel) {
      startPanel.hidden = panel !== 'start';
      previewPanel.hidden = panel !== 'preview';
      completePanel.hidden = panel !== 'complete';
      showError('');
    }

    function matchedTrackForId(id) {
      return libraryTracks.find((track) => String(track.id) === String(id)) || null;
    }

    function updateCounts() {
      const assigned = rows.filter((item) => item.selectedTrack).length;
      const automatic = rows.filter((item) => item.autoMatched && item.selectedTrack).length;
      const unresolved = rows.length - assigned;
      summary.textContent = `${automatic} matched automatically · ${assigned - automatic} selected manually · ${unresolved} to skip`;
      listCount.textContent = `${rows.length} tracks`;
      saveButton.disabled = isSaving || assigned === 0 || !nameInput.value.trim();
      saveButton.textContent = isSaving ? 'Saving…' : `Create playlist (${assigned})`;
    }

    function renderRows() {
      trackList.replaceChildren();
      rows.forEach((item, index) => {
        const row = makeElement(document, 'article', 'sp-import-track');
        const top = makeElement(document, 'div', 'sp-import-track-top');
        const details = makeElement(document, 'div', 'sp-import-track-details');
        details.appendChild(makeElement(document, 'div', 'sp-import-track-title', `${index + 1}. ${item.row.title}`));
        details.appendChild(makeElement(document, 'div', 'sp-import-track-artist', item.row.artist || 'Artist not listed in CSV'));
        top.appendChild(details);

        const status = makeElement(document, 'span', 'sp-import-status');
        const label = item.selectedTrack
          ? (item.autoMatched ? 'Matched' : 'Selected')
          : (item.status === 'missing' ? 'Not found' : 'Needs review');
        status.textContent = label;
        status.classList.add(item.selectedTrack ? 'is-matched' : item.status === 'missing' ? 'is-missing' : 'is-review');
        top.appendChild(status);
        row.appendChild(top);

        if (item.selectedTrack) {
          row.appendChild(makeElement(document, 'div', 'sp-import-match-name', `Sleeve song: ${getTrackLabel(item.selectedTrack)}`));
          const change = makeElement(document, 'button', 'sp-import-change', 'Change match');
          change.type = 'button';
          change.addEventListener('click', () => {
            item.showPicker = !item.showPicker;
            renderRows();
          });
          row.appendChild(change);
        }

        if (!item.selectedTrack || item.showPicker) {
          const picker = makeElement(document, 'div', 'sp-import-picker');
          const searchLabel = makeElement(document, 'label', 'sp-import-search-label', 'Find a song in your library');
          const search = makeElement(document, 'input', 'sp-import-track-search');
          search.type = 'search';
          search.placeholder = 'Search title, artist, album, or filename…';
          search.autocomplete = 'off';
          search.spellcheck = false;
          search.value = item.searchQuery || '';
          search.setAttribute('aria-label', `Search local songs for ${item.row.title}`);
          searchLabel.appendChild(search);
          picker.appendChild(searchLabel);

          const resultHint = makeElement(document, 'div', 'sp-import-search-hint');
          const select = makeElement(document, 'select', 'sp-import-track-select');
          select.setAttribute('aria-label', `Choose a local song for ${item.row.title}`);

          function renderPickerOptions() {
            const filteredTracks = filterLibraryTracks(item.searchQuery || '', libraryTracks);
            select.replaceChildren();

            const skip = makeElement(document, 'option', '', 'Skip this track');
            skip.value = '';
            select.appendChild(skip);

            // Keep the current match visible while searching, even if the search
            // text no longer matches it. Typing does not silently change a choice.
            const selectedId = item.selectedTrack ? String(item.selectedTrack.id) : '';
            const selectedIsInResults = filteredTracks.some((track) => String(track.id) === selectedId);
            if (item.selectedTrack && selectedId && !selectedIsInResults) {
              const currentOption = makeElement(document, 'option', '', `Current selection — ${getTrackLabel(item.selectedTrack)}`);
              currentOption.value = selectedId;
              select.appendChild(currentOption);
            }

            filteredTracks.forEach((track) => {
              const option = makeElement(document, 'option', '', getTrackLabel(track));
              option.value = String(track.id);
              select.appendChild(option);
            });

            select.value = selectedId && (selectedIsInResults || item.selectedTrack) ? selectedId : '';
            resultHint.textContent = item.searchQuery
              ? (filteredTracks.length ? `${filteredTracks.length} matching song${filteredTracks.length === 1 ? '' : 's'}` : 'No songs match that search. Try a title, artist, or filename.')
              : `${filteredTracks.length} local songs available · Type to search`;
          }

          search.addEventListener('input', () => {
            item.searchQuery = search.value;
            renderPickerOptions();
          });
          select.addEventListener('change', () => {
            if (select.value === '__sp_no_search_results__') return;
            item.selectedTrack = select.value ? matchedTrackForId(select.value) : null;
            item.autoMatched = false;
            item.showPicker = false;
            updateCounts();
            renderRows();
          });

          picker.appendChild(resultHint);
          picker.appendChild(select);
          row.appendChild(picker);
          renderPickerOptions();
        }
        trackList.appendChild(row);
      });
      updateCounts();
    }

    async function processSelectedFile(file) {
      if (!file) return;
      showError('');
      fileInput.disabled = true;
      try {
        if (!/\.csv$/i.test(file.name)) throw new Error('Choose a .csv file exported from Exportify.');
        const csvRows = parseCsv(await file.text());
        const library = await readLibrary(root);
        libraryTracks = library.tracks.filter((track) => track && track.kind !== 'video' && track.id != null);
        if (!libraryTracks.length) {
          throw new Error('Sleeve has no saved local audio tracks yet. Add your downloaded audio files to Sleeve, then import this CSV again.');
        }
        const matches = matchPlaylistRows(csvRows, libraryTracks);
        rows = matches.map((match) => ({
          row: match.row,
          status: match.status,
          candidates: match.candidates,
          selectedTrack: match.match,
          autoMatched: Boolean(match.match),
          showPicker: false
        }));
        loadedFileName = file.name.replace(/\.csv$/i, '').trim() || 'Imported Playlist';
        nameInput.value = loadedFileName;
        switchPanel('preview');
        renderRows();
        nameInput.focus();
        nameInput.select();
      } catch (error) {
        switchPanel('start');
        showError(error && error.message ? error.message : 'The CSV could not be imported.');
      } finally {
        fileInput.disabled = false;
        fileInput.value = '';
      }
    }

    async function savePlaylist() {
      if (isSaving) return;
      const trackIds = rows.filter((item) => item.selectedTrack).map((item) => item.selectedTrack.id);
      if (!trackIds.length) {
        showError('Choose at least one local song before creating the playlist.');
        return;
      }
      isSaving = true;
      updateCounts();
      try {
        const saved = await saveImportedPlaylist(root, nameInput.value, trackIds);
        const skipped = rows.length - trackIds.length;
        backdrop.querySelector('[data-role="complete-message"]').textContent = `“${saved.name}” was saved with ${trackIds.length} tracks in CSV order${skipped ? `; ${skipped} unmatched or skipped ${skipped === 1 ? 'track was' : 'tracks were'} left out` : ''}. Reload Sleeve to show it in your playlist list.`;
        switchPanel('complete');
      } catch (error) {
        showError(error && error.message ? error.message : 'Sleeve could not save this playlist.');
        isSaving = false;
        updateCounts();
      }
    }

    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) close();
    });
    backdrop.querySelectorAll('[data-action="close"]').forEach((button) => button.addEventListener('click', close));
    backdrop.querySelector('[data-action="back"]').addEventListener('click', () => {
      switchPanel('start');
      rows = [];
      trackList.replaceChildren();
    });
    saveButton.addEventListener('click', savePlaylist);
    nameInput.addEventListener('input', updateCounts);
    fileInput.addEventListener('change', () => processSelectedFile(fileInput.files && fileInput.files[0]));
    backdrop.querySelector('[data-action="reload"]').addEventListener('click', () => root.location.reload());
    root.addEventListener('keydown', onKeyDown, true);
    fileInput.focus();
  }

  return {
    parseCsv,
    basename,
    normalizeMusicKey,
    normalizeTrackTitle,
    normalizeTitleText,
    scoreTrackMatch,
    matchPlaylistRows,
    getTrackLabel,
    filterLibraryTracks,
    saveImportedPlaylist,
    install
  };
});

// ========== Find Music panel ==========

/* Sleeve Find Music: catalog discovery + authorized local-file import. */
(() => {
  'use strict';

  if (new URLSearchParams(window.location.search).get('mini') === '1') return;
  if (document.getElementById('sleeveFindMusicButton')) return;

  const api = window.electronAPI;
  if (!api || typeof api.findMusicSearchRecordings !== 'function') {
    console.warn('[Sleeve Find Music] Preload API is missing. Restart Sleeve.');
    return;
  }

  const escapeHtml = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  const nav = document.querySelector('.nav');
  if (!nav) return;

  const navButton = document.createElement('button');
  navButton.type = 'button';
  navButton.className = 'nav-item sleeve-find-music-nav';
  navButton.id = 'sleeveFindMusicButton';
  navButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/><path d="M8 10.8h5.6"/></svg><span>Find Music</span>';
  nav.appendChild(navButton);
  window.dispatchEvent(new CustomEvent('sleeve:navigation-items-ready'));

  const overlay = document.createElement('div');
  overlay.className = 'find-music-overlay';
  overlay.id = 'sleeveFindMusicOverlay';
  overlay.hidden = true;
  overlay.innerHTML = `
    <section class="find-music-panel" role="dialog" aria-modal="true" aria-labelledby="findMusicTitle">
      <header class="find-music-header">
        <div class="find-music-heading">
          <span class="find-music-kicker">SLEEVE LIBRARY TOOLS</span>
          <h2 id="findMusicTitle">Find Music</h2>
          <p>Paste a music link, resolve the track list, then download eligible audio directly into your Sleeve library.</p>
        </div>
        <button class="find-music-close" type="button" aria-label="Close Find Music">×</button>
      </header>

      <div class="find-music-content">
        <section class="find-music-card">
          <h3>1. Identify the recording</h3>
          <label for="fmReferenceUrl">Music link <span class="find-music-optional">optional</span></label>
          <div class="find-music-link-row">
            <input id="fmReferenceUrl" type="url" placeholder="Paste a Spotify, Apple Music, YouTube Music, or store link" autocomplete="off" spellcheck="false">
            <button id="fmInspectLink" class="find-music-secondary" type="button">Check link</button>
          </div>
          <div id="fmLinkStatus" class="find-music-status" aria-live="polite">You can search by title and artist without a link.</div>
          <div class="find-music-fields">
            <div><label for="fmTitle">Track title <span class="find-music-required">required</span></label><input id="fmTitle" type="text" maxlength="240" placeholder="Song title"></div>
            <div><label for="fmArtist">Artist <span class="find-music-required">required unless ISRC is supplied</span></label><input id="fmArtist" type="text" maxlength="240" placeholder="Artist name"></div>
            <div><label for="fmAlbum">Album <span class="find-music-optional">optional</span></label><input id="fmAlbum" type="text" maxlength="240" placeholder="Album title"></div>
            <div><label for="fmDuration">Duration, seconds <span class="find-music-optional">optional</span></label><input id="fmDuration" type="number" min="1" max="86400" step="1" placeholder="e.g. 214"></div>
            <div class="find-music-isrc"><label for="fmIsrc">ISRC <span class="find-music-optional">optional</span></label><input id="fmIsrc" type="text" maxlength="16" placeholder="e.g. USABC2300001" autocapitalize="characters"></div>
          </div>
          <div class="find-music-controls">
            <div class="find-music-preference-wrap"><label for="fmPreference">Prioritize source links</label><select id="fmPreference"><option value="free">Free options first</option><option value="lossless">Lossless stores first</option><option value="cheapest">Lower-cost options first</option><option value="all">Show all options</option></select></div>
            <button id="fmSearchBtn" class="find-music-primary" type="button">Search recording metadata</button>
          </div>
        </section>

        <div id="fmFeedback" class="find-music-feedback" role="status" aria-live="polite" hidden></div>

        <section id="fmMatchesSection" class="find-music-card" hidden>
          <div class="find-music-section-heading"><div><h3>2. Recording matches</h3><p>MusicBrainz results are metadata candidates. Store links are external discovery links; eligible direct-download files are downloaded in Sleeve.</p></div><span id="fmMatchCount" class="find-music-count"></span></div>
          <div id="fmMatches" class="find-music-matches"></div>
        </section>

        <section id="fmSourcesSection" class="find-music-card" hidden>
          <div class="find-music-section-heading"><div><h3>3. Official store links</h3><p>These are discovery links, not direct downloads. They open in your normal external browser; direct open-license audio downloads happen in Sleeve above.</p></div></div>
          <div id="fmSources" class="find-music-sources"></div>
        </section>

        <section class="find-music-card find-music-import-card">
          <div><h3>Already downloaded the file?</h3><p>Import it into Sleeve's existing library. Use a source that permits a permanent download; this feature does not extract audio from streaming links.</p></div>
          <button id="fmImportFiles" class="find-music-secondary" type="button">Import downloaded files</button>
        </section>
        <p class="find-music-footnote">The quick workflow supports Spotify track, album, and playlist metadata plus direct downloads from supported, explicitly licensed sources. Advanced tools remain available below. Sleeve never downloads audio from streaming sessions.</p>
      </div>
    </section>`;
  document.body.appendChild(overlay);

  const get = (id) => document.getElementById(id);
  const referenceInput = get('fmReferenceUrl');
  const linkStatus = get('fmLinkStatus');
  const feedback = get('fmFeedback');
  const matchesSection = get('fmMatchesSection');
  const sourcesSection = get('fmSourcesSection');
  const matchesEl = get('fmMatches');
  const sourcesEl = get('fmSources');
  let currentReference = null;
  let lastSearchPayload = null;
  let busy = false;
  let stateEpoch = 0;

  function setFeedback(message, kind = 'info') {
    feedback.hidden = !message;
    feedback.textContent = message || '';
    feedback.className = `find-music-feedback find-music-feedback-${kind}`;
  }

  function setBusy(value) {
    busy = Boolean(value);
    get('fmSearchBtn').disabled = busy;
    get('fmInspectLink').disabled = busy;
    get('fmSearchBtn').textContent = busy ? 'Searching…' : 'Search recording metadata';
  }

  function openPanel() {
    overlay.hidden = false;
    document.body.classList.add('find-music-open');
    setTimeout(() => referenceInput.focus(), 0);
  }

  function resetPanelState() {
    // Increment the generation so late responses from an older request cannot
    // repaint the UI after the user has closed Find Music.
    stateEpoch += 1;
    currentReference = null;
    lastSearchPayload = null;
    setBusy(false);
    for (const id of ['fmReferenceUrl', 'fmTitle', 'fmArtist', 'fmAlbum', 'fmDuration', 'fmIsrc']) {
      const field = get(id);
      if (field) field.value = '';
    }
    const preference = get('fmPreference');
    if (preference) preference.value = 'free';
    linkStatus.textContent = 'You can search by title and artist without a link.';
    linkStatus.className = 'find-music-status';
    clearResults();
    setFeedback('', 'info');
    // Optional feature modules clear their own inputs, result lists and progress.
    document.dispatchEvent(new CustomEvent('sleeve:find-music-reset'));
  }

  function closePanel(restoreFocus = true) {
    if (!overlay.hidden) resetPanelState();
    overlay.hidden = true;
    document.body.classList.remove('find-music-open');
    if (restoreFocus) navButton.focus();
  }

  function clearResults() {
    matchesSection.hidden = true;
    sourcesSection.hidden = true;
    matchesEl.replaceChildren();
    sourcesEl.replaceChildren();
    get('fmMatchCount').textContent = '';
  }

  function durationLabel(seconds) {
    if (!Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return 'Duration unavailable';
    const value = Math.round(Number(seconds));
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  }

  async function openTrusted(url) {
    try {
      await api.findMusicOpenUrl(url);
    } catch (error) {
      setFeedback(error.message || 'Could not open that link in your browser.', 'error');
    }
  }

  function renderMatches(results) {
    matchesEl.replaceChildren();
    get('fmMatchCount').textContent = `${results.length} result${results.length === 1 ? '' : 's'}`;
    if (!results.length) {
      const empty = document.createElement('div');
      empty.className = 'find-music-empty';
      empty.textContent = 'No matching recording metadata was found. Try correcting the title/artist or add an ISRC.';
      matchesEl.appendChild(empty);
      matchesSection.hidden = false;
      return;
    }

    for (const result of results) {
      const card = document.createElement('article');
      card.className = 'find-music-match';
      const title = document.createElement('div');
      title.className = 'find-music-match-main';
      const h4 = document.createElement('h4');
      h4.textContent = result.title || 'Unknown title';
      const details = document.createElement('p');
      details.textContent = [result.artist, result.album, durationLabel(result.durationSec), result.releaseDate].filter(Boolean).join(' · ');
      title.append(h4, details);
      const badge = document.createElement('span');
      const score = Number(result.matchScore || 0);
      badge.className = `find-music-score ${result.exactIsrc ? 'find-music-score-exact' : ''}`;
      badge.textContent = result.exactIsrc ? 'Exact ISRC' : `${Math.round(score * 100)}% match`;
      const footer = document.createElement('div');
      footer.className = 'find-music-match-footer';
      const notes = document.createElement('span');
      notes.textContent = [result.disambiguation, result.isrcs && result.isrcs.length ? `ISRC: ${result.isrcs.slice(0, 2).join(', ')}` : ''].filter(Boolean).join(' · ');
      footer.appendChild(notes);
      if (result.musicBrainzUrl) {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'find-music-text-button';
        open.textContent = 'View recording';
        open.addEventListener('click', () => openTrusted(result.musicBrainzUrl));
        footer.appendChild(open);
      }
      card.append(title, badge, footer);
      matchesEl.appendChild(card);
    }
    matchesSection.hidden = false;
  }

  function renderSources(providerLinks) {
    sourcesEl.replaceChildren();
    for (const provider of providerLinks || []) {
      const card = document.createElement('article');
      card.className = 'find-music-source';
      const copy = document.createElement('div');
      copy.className = 'find-music-source-copy';
      const name = document.createElement('h4');
      name.textContent = provider.name;
      const description = document.createElement('p');
      description.textContent = provider.description;
      const format = document.createElement('small');
      format.textContent = provider.formatNote;
      copy.append(name, description, format);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'find-music-secondary find-music-store-button';
      button.textContent = 'Open source externally';
      button.addEventListener('click', () => openTrusted(provider.searchUrl));
      card.append(copy, button);
      sourcesEl.appendChild(card);
    }
    sourcesSection.hidden = !(providerLinks && providerLinks.length);
  }

  navButton.addEventListener('click', openPanel);
  // Treat choosing another app navigation item as leaving the Find Music tab.
  nav.addEventListener('click', (event) => {
    const clickedNavItem = event.target && event.target.closest ? event.target.closest('button.nav-item') : null;
    if (clickedNavItem && clickedNavItem !== navButton && !overlay.hidden) closePanel(false);
  });
  overlay.querySelector('.find-music-close').addEventListener('click', () => closePanel(true));
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) closePanel();
  });
  document.addEventListener('keydown', (event) => {
    if (!overlay.hidden && event.key === 'Escape') closePanel();
  });

  get('fmInspectLink').addEventListener('click', async () => {
    const operationEpoch = stateEpoch;
    const raw = referenceInput.value.trim();
    if (!raw) {
      linkStatus.textContent = 'No link supplied. You can search using the title and artist fields.';
      linkStatus.className = 'find-music-status';
      currentReference = null;
      return;
    }
    try {
      const parsedReference = await api.findMusicParseLink(raw);
      if (operationEpoch !== stateEpoch) return;
      currentReference = parsedReference;
      linkStatus.textContent = currentReference.service === 'Spotify' && ['playlist', 'album'].includes(currentReference.type)
        ? `Spotify ${currentReference.type} link recognized. Use the Spotify playlist & album section above to load its track list.`
        : `${currentReference.service} ${currentReference.type} link recognized. Reference ID: ${currentReference.id || '(not detected)'}. Enter or confirm title and artist, then search public recording metadata.`;
      linkStatus.className = 'find-music-status find-music-status-ok';
      const openReference = document.createElement('button');
      openReference.type = 'button';
      openReference.className = 'find-music-text-button';
      openReference.textContent = 'Open original link';
      openReference.addEventListener('click', () => openTrusted(currentReference.url));
      linkStatus.appendChild(document.createTextNode(' '));
      linkStatus.appendChild(openReference);
    } catch (error) {
      if (operationEpoch !== stateEpoch) return;
      currentReference = null;
      linkStatus.textContent = error.message || 'That link could not be validated.';
      linkStatus.className = 'find-music-status find-music-status-error';
    }
  });

  get('fmSearchBtn').addEventListener('click', async () => {
    if (busy) return;
    const operationEpoch = stateEpoch;
    const payload = {
      title: get('fmTitle').value.trim(),
      artist: get('fmArtist').value.trim(),
      album: get('fmAlbum').value.trim(),
      durationSec: Number(get('fmDuration').value) || null,
      isrc: get('fmIsrc').value.trim(),
      preference: get('fmPreference').value
    };
    if (!payload.title && !payload.isrc) {
      setFeedback('Enter a title or an ISRC. A Spotify link alone is kept as a reference in this version.', 'error');
      return;
    }
    if (!payload.isrc && !payload.artist) {
      setFeedback('Enter the artist name to reduce false matches.', 'error');
      return;
    }

    clearResults();
    setBusy(true);
    setFeedback('Searching MusicBrainz for recording metadata. Store availability and file quality are checked on each official site.', 'info');
    try {
      const result = await api.findMusicSearchRecordings(payload);
      if (operationEpoch !== stateEpoch) return;
      lastSearchPayload = payload;
      renderMatches(result.results || []);
      renderSources(result.providerLinks || []);
      const exact = (result.results || []).some((item) => item.exactIsrc);
      setFeedback(
        exact
          ? 'An exact ISRC metadata match was found. Confirm the release version before choosing a store.'
          : `Found ${(result.results || []).length} metadata candidate(s). Review title, artist, duration, and edition before choosing a result.`,
        exact ? 'success' : 'info'
      );
    } catch (error) {
      if (operationEpoch !== stateEpoch) return;
      setFeedback(error.message || 'Search failed. Check your internet connection and try again.', 'error');
    } finally {
      if (operationEpoch === stateEpoch) setBusy(false);
    }
  });

  get('fmImportFiles').addEventListener('click', () => {
    closePanel();
    const addButton = document.getElementById('addBtn');
    if (addButton) addButton.click();
    else setFeedback('Sleeve’s existing Add media button was not found.');
  });

  // When the app is opened with a reference URL passed as a fragment/query,
  // leave it to the user to review rather than silently making assumptions.
  window.SleeveFindMusic = {
    open: openPanel,
    close: closePanel,
    getLastSearch: () => lastSearchPayload
  };
})();

// ========== Discover artists ==========

/* Sleeve Phase 4.3: genre-led artist discovery inside the existing Find Music panel. */
(() => {
  'use strict';
  if (new URLSearchParams(window.location.search).get('mini') === '1') return;

  function install() {
    const overlay = document.getElementById('sleeveFindMusicOverlay');
    const content = overlay && overlay.querySelector('.find-music-content');
    if (!content || document.getElementById('fmTasteDiscoverySection')) return;

    const api = window.electronAPI;
    if (!api || typeof api.findMusicDiscoverByTaste !== 'function') return;

    const section = document.createElement('section');
    section.id = 'fmTasteDiscoverySection';
    section.className = 'find-music-card fm-taste-discovery';
    section.innerHTML = `
      <div class="find-music-section-heading">
        <div>
          <h3>Discover artists from your taste</h3>
          <p>Use your most-listened genres to find artists you don't already have in your library, then explore them on Spotify.</p>
        </div>
        <span id="fmTasteGenreCount" class="find-music-count">Uses your top genres</span>
      </div>
      <div class="fm-taste-discovery-actions">
        <button id="fmTasteDiscoverButton" class="find-music-primary" type="button">Discover new artists</button>
        <span class="fm-taste-privacy-note">Only genre labels are sent to MusicBrainz. Your library artist list stays on this device.</span>
      </div>
      <div id="fmTasteDiscoveryStatus" class="find-music-status" role="status" aria-live="polite">Sleeve will use up to three genres from your library taste profile.</div>
      <div id="fmTasteDiscoveryResults" class="fm-taste-discovery-results" hidden></div>
      <p class="fm-taste-disclaimer">Suggestions use MusicBrainz community tags and catalog matches. Spotify opens search results; SpotDL opens the existing downloader for a selected artist. Downloads are never automatic and require you to confirm you have permission.</p>
    `;

    content.insertBefore(section, content.firstElementChild || null);

    const button = section.querySelector('#fmTasteDiscoverButton');
    const status = section.querySelector('#fmTasteDiscoveryStatus');
    const results = section.querySelector('#fmTasteDiscoveryResults');
    const genreCount = section.querySelector('#fmTasteGenreCount');
    let requestEpoch = 0;
    let searching = false;

    function setStatus(message, kind) {
      status.textContent = message || '';
      status.className = 'find-music-status' + (kind === 'error' ? ' find-music-status-error' : kind === 'success' ? ' find-music-status-ok' : '');
    }

    function normalizeArtist(value) {
      return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    }

    function makeText(tag, className, value) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      node.textContent = value == null ? '' : String(value);
      return node;
    }

    function renderGroups(groups, knownArtists) {
      results.replaceChildren();
      const seen = new Set();
      let visibleCount = 0;
      for (const group of Array.isArray(groups) ? groups : []) {
        const genre = String(group && group.genre || 'Your genres');
        const candidates = (Array.isArray(group && group.artists) ? group.artists : [])
          .filter((artist) => artist && artist.id && artist.name)
          .filter((artist) => !knownArtists.has(normalizeArtist(artist.name)))
          .filter((artist) => {
            const key = String(artist.id);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .slice(0, 6);
        if (!candidates.length) continue;

        const groupNode = document.createElement('section');
        groupNode.className = 'fm-taste-genre-group';
        groupNode.appendChild(makeText('h4', 'fm-taste-genre-title', genre));
        const list = document.createElement('div');
        list.className = 'fm-taste-artist-list';

        for (const artist of candidates) {
          visibleCount += 1;
          const card = document.createElement('article');
          card.className = 'fm-taste-artist-card';
          const details = document.createElement('div');
          details.className = 'fm-taste-artist-details';
          details.appendChild(makeText('strong', '', artist.name));
          const meta = [artist.type, artist.country, artist.beginDate ? (artist.endDate ? `${artist.beginDate}–${artist.endDate}` : `Since ${artist.beginDate}`) : '', artist.disambiguation]
            .filter(Boolean).join(' · ');
          details.appendChild(makeText('small', '', meta || 'Artist in the MusicBrainz catalog'));
          const actions = document.createElement('div');
          actions.className = 'fm-taste-artist-actions';

          const open = document.createElement('button');
          open.type = 'button';
          open.className = 'find-music-secondary fm-taste-artist-open';
          open.textContent = 'View MusicBrainz';
          open.addEventListener('click', async () => {
            try { await api.findMusicOpenUrl(artist.musicBrainzUrl); }
            catch (error) { setStatus(error && error.message ? error.message : 'Could not open the artist profile.', 'error'); }
          });
          actions.appendChild(open);

          const spotifyLinks = window.SleeveSpotifyLinks &&
            typeof window.SleeveSpotifyLinks.buildArtistLinks === 'function'
            ? window.SleeveSpotifyLinks.buildArtistLinks(artist.name)
            : null;
          if (spotifyLinks) {
            const spotifyArtist = document.createElement('button');
            spotifyArtist.type = 'button';
            spotifyArtist.className = 'find-music-secondary fm-taste-artist-open fm-taste-spotify-link';
            spotifyArtist.textContent = 'Spotify artist';
            spotifyArtist.addEventListener('click', async () => {
              try { await api.findMusicOpenUrl(spotifyLinks.artistUrl); }
              catch (error) { setStatus(error && error.message ? error.message : 'Could not open Spotify search.', 'error'); }
            });

            const spotifyMusic = document.createElement('button');
            spotifyMusic.type = 'button';
            spotifyMusic.className = 'find-music-secondary fm-taste-artist-open fm-taste-spotify-link';
            spotifyMusic.textContent = 'Spotify music';
            spotifyMusic.addEventListener('click', async () => {
              try { await api.findMusicOpenUrl(spotifyLinks.musicUrl); }
              catch (error) { setStatus(error && error.message ? error.message : 'Could not open Spotify search.', 'error'); }
            });
            actions.append(spotifyArtist, spotifyMusic);

            if (window.SleeveSpotdl && typeof window.SleeveSpotdl.openDialog === 'function' &&
                window.SleeveSpotifyLinks && typeof window.SleeveSpotifyLinks.buildSpotdlDiscoveryContext === 'function') {
              const downloadContext = window.SleeveSpotifyLinks.buildSpotdlDiscoveryContext(artist.name);
              if (downloadContext) {
                const spotdlButton = document.createElement('button');
                spotdlButton.type = 'button';
                spotdlButton.className = 'find-music-secondary fm-taste-artist-open fm-taste-spotify-link';
                spotdlButton.textContent = 'Download with SpotDL';
                spotdlButton.addEventListener('click', () => window.SleeveSpotdl.openDialog(downloadContext));
                actions.appendChild(spotdlButton);
              }
            }
          }
          card.append(details, actions);
          list.appendChild(card);
        }

        groupNode.appendChild(list);
        results.appendChild(groupNode);
      }

      results.hidden = false;
      if (!visibleCount) {
        results.appendChild(makeText('div', 'find-music-empty', 'No new artists were found for these genres. Your library may already cover the catalog matches, or MusicBrainz may have limited tags for these genres.'));
      }
      return visibleCount;
    }

    button.addEventListener('click', async () => {
      if (searching) return;
      const playerApi = window.__sleevePlayerApi;
      const profile = playerApi && typeof playerApi.getTasteProfile === 'function' ? playerApi.getTasteProfile() : null;
      const genres = profile && Array.isArray(profile.genres)
        ? profile.genres.slice(0, 3).map((item) => String(item && item.name || '').trim()).filter(Boolean)
        : [];
      if (!genres.length) {
        setStatus('Sleeve could not find genre tags in your library yet. Add or update genre metadata, then try again.', 'error');
        results.hidden = true;
        return;
      }

      const knownArtists = new Set(
        playerApi && typeof playerApi.getLibraryArtistNames === 'function'
          ? playerApi.getLibraryArtistNames().map(normalizeArtist).filter(Boolean)
          : (profile && Array.isArray(profile.artists) ? profile.artists.map((item) => normalizeArtist(item && item.name)).filter(Boolean) : [])
      );
      const currentEpoch = ++requestEpoch;
      searching = true;
      button.disabled = true;
      button.textContent = 'Discovering…';
      genreCount.textContent = `${genres.length} genres`;
      results.replaceChildren();
      results.hidden = true;
      setStatus(`Searching MusicBrainz for artists tagged with ${genres.join(', ')}. This may take a few seconds.`);
      try {
        const response = await api.findMusicDiscoverByTaste({ genres });
        if (currentEpoch !== requestEpoch || overlay.hidden) return;
        const count = renderGroups(response && response.genres, knownArtists);
        setStatus(count
          ? `Found ${count} artist suggestion${count === 1 ? '' : 's'} outside your local library.`
          : 'Search completed, but no new artist suggestions matched. Try refreshing your genre tags later.', count ? 'success' : 'info');
      } catch (error) {
        if (currentEpoch !== requestEpoch || overlay.hidden) return;
        setStatus(error && error.message ? error.message : 'Artist discovery failed. Check your connection and try again.', 'error');
      } finally {
        if (currentEpoch === requestEpoch) {
          searching = false;
          button.disabled = false;
          button.textContent = 'Discover new artists';
        }
      }
    });

    document.addEventListener('sleeve:find-music-reset', () => {
      requestEpoch += 1;
      searching = false;
      button.disabled = false;
      button.textContent = 'Discover new artists';
      genreCount.textContent = 'Uses your top genres';
      results.replaceChildren();
      results.hidden = true;
      setStatus('Sleeve will use up to three genres from your library taste profile.');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})();

// ========== Watched download folder ==========

/* Optional watched-download import UI for Sleeve Find Music. */
(() => {
  'use strict';

  if (new URLSearchParams(window.location.search).get('mini') === '1') return;
  if (document.getElementById('fmWatchDownloads')) return;

  const api = window.electronAPI;
  const overlay = document.getElementById('sleeveFindMusicOverlay');
  const content = overlay && overlay.querySelector('.find-music-content');
  if (!api || !content || typeof api.findMusicWatchSelectFolder !== 'function') {
    console.warn('[Sleeve Find Music] Download watcher API is missing. Run the updated installer.');
    return;
  }

  const section = document.createElement('section');
  section.className = 'find-music-card find-music-watch-card';
  section.innerHTML = `
    <div class="find-music-section-heading">
      <div><h3>Auto-detect new downloads</h3><p>Watch a folder such as Downloads. Sleeve waits for a new audio file to stop changing, then lets you review and import it.</p></div>
    </div>
    <div class="find-music-watch-actions">
      <button id="fmWatchDownloads" class="find-music-secondary" type="button">Choose download folder</button>
      <button id="fmStopWatching" class="find-music-text-button" type="button" disabled>Stop watching</button>
    </div>
    <div id="fmWatchStatus" class="find-music-status" role="status" aria-live="polite">Not watching a folder. Select one to detect future downloads.</div>
    <div id="fmDetectedFiles" class="find-music-detected-list" hidden></div>
    <div class="find-music-watch-footer">
      <span id="fmDetectedCount" class="find-music-count">No new files detected</span>
      <button id="fmImportDetected" class="find-music-primary" type="button" disabled>Import selected files</button>
    </div>
    <p class="find-music-watch-note">Watching is opt-in and runs while Sleeve is open. Existing files are not added automatically. New files are read into Sleeve's library only after you click Import; original downloads are left in place. Auto-import is limited to 300 MB per file.</p>
  `;
  const footnote = content.querySelector('.find-music-footnote');
  if (footnote) content.insertBefore(section, footnote);
  else content.appendChild(section);

  const get = (id) => document.getElementById(id);
  const status = get('fmWatchStatus');
  const list = get('fmDetectedFiles');
  const count = get('fmDetectedCount');
  const chooseButton = get('fmWatchDownloads');
  const stopButton = get('fmStopWatching');
  const importButton = get('fmImportDetected');
  const detected = new Map();
  let watching = false;
  let importing = false;
  let unsubscribe = null;

  function formatSize(bytes) {
    if (!Number.isFinite(Number(bytes)) || Number(bytes) < 0) return 'Size unknown';
    const value = Number(bytes);
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }

  function updateControls() {
    const selected = Array.from(detected.values()).filter((file) => file.selected).length;
    count.textContent = detected.size
      ? `${detected.size} detected · ${selected} selected`
      : 'No new files detected';
    importButton.disabled = importing || selected === 0;
    importButton.textContent = importing ? 'Importing…' : `Import selected files${selected ? ` (${selected})` : ''}`;
    chooseButton.disabled = importing;
    stopButton.disabled = importing || !watching;
    list.hidden = detected.size === 0;
  }

  function renderDetected() {
    list.replaceChildren();
    for (const file of detected.values()) {
      const row = document.createElement('label');
      row.className = 'find-music-detected-row';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = file.selected;
      checkbox.disabled = importing;
      checkbox.addEventListener('change', () => {
        file.selected = checkbox.checked;
        updateControls();
      });
      const details = document.createElement('span');
      details.className = 'find-music-detected-details';
      const name = document.createElement('strong');
      name.textContent = file.name;
      const path = document.createElement('small');
      path.textContent = `${formatSize(file.size)} · ${file.path}`;
      details.append(name, path);
      row.append(checkbox, details);
      list.appendChild(row);
    }
    updateControls();
  }

  function onNewFiles(payload) {
    const files = Array.isArray(payload && payload.files) ? payload.files : [];
    for (const file of files) {
      if (!file || typeof file.path !== 'string' || typeof file.name !== 'string') continue;
      if (!detected.has(file.path)) {
        detected.set(file.path, { path: file.path, name: file.name, size: Number(file.size) || 0, selected: true });
      } else {
        const existing = detected.get(file.path);
        existing.name = file.name;
        existing.size = Number(file.size) || existing.size;
      }
    }
    if (files.length) {
      status.textContent = `${files.length} new audio file${files.length === 1 ? '' : 's'} ready to review. Select the ones you want, then import them.`;
      status.className = 'find-music-status find-music-status-ok';
    }
    renderDetected();
  }

  if (typeof api.findMusicOnNewFiles === 'function') {
    unsubscribe = api.findMusicOnNewFiles(onNewFiles);
  }

  chooseButton.addEventListener('click', async () => {
    chooseButton.disabled = true;
    status.textContent = 'Choose the folder to watch. The dialog starts in your Downloads folder.';
    status.className = 'find-music-status';
    try {
      const result = await api.findMusicWatchSelectFolder();
      if (!result || result.cancelled) {
        status.textContent = watching ? `Still watching ${result.folderPath || 'the selected folder'}.` : 'Folder selection cancelled.';
        return;
      }
      detected.clear();
      watching = Boolean(result.watching);
      status.textContent = `Watching ${result.folderPath}. Existing audio files (${Number(result.existingAudioCount) || 0}) were left alone; only new or changed downloads will be offered.`;
      status.className = 'find-music-status find-music-status-ok';
      renderDetected();
    } catch (error) {
      status.textContent = error.message || 'Could not start watching that folder.';
      status.className = 'find-music-status find-music-status-error';
    } finally {
      chooseButton.disabled = false;
      updateControls();
    }
  });

  stopButton.addEventListener('click', async () => {
    try {
      const result = await api.findMusicWatchStop();
      watching = false;
      status.textContent = `Stopped watching ${result && result.folderPath ? result.folderPath : 'the folder'}. Detected files already listed can still be imported.`;
      status.className = 'find-music-status';
    } catch (error) {
      status.textContent = error.message || 'Could not stop the watcher.';
      status.className = 'find-music-status find-music-status-error';
    }
    updateControls();
  });

  importButton.addEventListener('click', async () => {
    if (importing) return;
    const selected = Array.from(detected.values()).filter((file) => file.selected);
    if (!selected.length) return;
    importing = true;
    status.textContent = `Preparing ${selected.length} file${selected.length === 1 ? '' : 's'} for Sleeve's library…`;
    status.className = 'find-music-status';
    updateControls();
    let importedCount = 0;
    const failures = [];

    for (const entry of selected) {
      try {
        const record = await api.findMusicReadImportFile(entry.path);
        if (!record || !record.bytes || typeof record.name !== 'string') throw new Error('Sleeve received an invalid file response.');
        const file = new File([record.bytes], record.name, {
          type: record.type || 'application/octet-stream',
          lastModified: Number(record.lastModified) || Date.now()
        });
        Object.defineProperty(file, '__sleeveSourcePath', { value: record.path, enumerable: false });
        window.dispatchEvent(new CustomEvent('sleeve:find-music-import-files', { detail: { files: [file] } }));
        detected.delete(entry.path);
        importedCount += 1;
        renderDetected();
      } catch (error) {
        failures.push(`${entry.name}: ${error.message || 'import failed'}`);
      }
    }

    importing = false;
    renderDetected();
    if (failures.length) {
      status.textContent = `${importedCount} file${importedCount === 1 ? '' : 's'} imported. ${failures.join(' · ')}`;
      status.className = 'find-music-status find-music-status-error';
    } else {
      status.textContent = `Imported ${importedCount} file${importedCount === 1 ? '' : 's'} into Sleeve. The original downloads remain in their folder.`;
      status.className = 'find-music-status find-music-status-ok';
    }
    updateControls();
  });

  window.addEventListener('beforeunload', () => {
    if (typeof unsubscribe === 'function') unsubscribe();
  }, { once: true });
})();

// ========== Open-licensed downloads ==========

/* Fully in-app direct download integration for openly licensed audio. No embedded browser. */
(() => {
  'use strict';

  if (new URLSearchParams(window.location.search).get('mini') === '1') return;
  if (document.getElementById('fmOpenAudioSection')) return;

  const api = window.electronAPI;
  const overlay = document.getElementById('sleeveFindMusicOverlay');
  const content = overlay && overlay.querySelector('.find-music-content');
  if (!api || !content || typeof api.findMusicSearchOpenAudio !== 'function') {
    console.warn('[Sleeve Find Music] In-app download API is missing. Run the updated installer.');
    return;
  }

  const section = document.createElement('section');
  section.id = 'fmOpenAudioSection';
  section.className = 'find-music-card find-music-open-audio-card';
  section.innerHTML = `
    <div class="find-music-section-heading">
      <div>
        <h3>4. Download eligible music directly in Sleeve</h3>
        <p>Search Internet Archive for audio with an explicitly declared Creative Commons or public-domain license. Use the in-app Download &amp; add button for a direct audio file; no embedded browser is used.</p>
      </div>
    </div>
    <div class="find-music-open-audio-actions">
      <button id="fmSearchOpenAudio" class="find-music-primary" type="button">Search downloadable music</button>
      <span id="fmOpenAudioCount" class="find-music-count">No search yet</span>
    </div>
    <div id="fmOpenAudioFeedback" class="find-music-status" role="status" aria-live="polite">Directly downloaded audio is saved in Music → Sleeve Downloads and added to your library automatically.</div>
    <div id="fmOpenAudioResults" class="find-music-open-audio-results" hidden></div>
    <p class="find-music-watch-note">Only files offered by the source are downloaded. Sleeve doesn’t rip streams. Internet Archive license metadata is supplied by uploaders, so check each item’s rights information; no result is a guarantee that every underlying recording was uploaded correctly.</p>
  `;

  const footnote = content.querySelector('.find-music-footnote');
  const importCard = content.querySelector('.find-music-import-card');
  if (importCard) content.insertBefore(section, importCard);
  else if (footnote) content.insertBefore(section, footnote);
  else content.appendChild(section);

  const get = (id) => document.getElementById(id);
  const feedback = get('fmOpenAudioFeedback');
  const results = get('fmOpenAudioResults');
  const count = get('fmOpenAudioCount');
  const searchButton = get('fmSearchOpenAudio');
  let searching = false;
  let operationEpoch = 0;
  const importingDownloadedPaths = new Set();

  function setStatus(message, kind = 'info') {
    feedback.textContent = message || '';
    feedback.className = `find-music-status${kind === 'success' ? ' find-music-status-ok' : kind === 'error' ? ' find-music-status-error' : ''}`;
  }

  function formatSize(bytes) {
    const value = Number(bytes);
    if (!Number.isFinite(value) || value <= 0) return 'Size unknown';
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function prettyFileFormat(file) {
    const ext = String(file.name || '').split('.').pop().toUpperCase();
    const format = String(file.format || ext).trim();
    return `${format} · ${formatSize(file.size)}`;
  }

  function makeText(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value == null ? '' : String(value);
    return element;
  }

  async function importDownloadedPath(filePath) {
    if (!filePath || importingDownloadedPaths.has(filePath)) return false;
    importingDownloadedPaths.add(filePath);
    try {
      const record = await api.findMusicReadDownloadedFile(filePath);
      if (!record || !record.bytes || typeof record.name !== 'string') throw new Error('Sleeve received an invalid downloaded file.');
      const file = new File([record.bytes], record.name, {
        type: record.type || 'application/octet-stream',
        lastModified: Number(record.lastModified) || Date.now()
      });
      Object.defineProperty(file, '__sleeveSourcePath', { value: record.path, enumerable: false });
      window.dispatchEvent(new CustomEvent('sleeve:find-music-import-files', { detail: { files: [file] } }));
      return true;
    } finally {
      importingDownloadedPaths.delete(filePath);
    }
  }

  async function downloadFile(item, file, button) {
    if (button.disabled) return;
    const actionEpoch = operationEpoch;
    button.disabled = true;
    const oldText = button.textContent;
    button.textContent = 'Downloading and importing…';
    setStatus(`Downloading ${file.name} from Internet Archive.`, 'info');
    try {
      const downloaded = await api.findMusicDownloadOpenAudio({ identifier: item.identifier, fileName: file.name });
      await importDownloadedPath(downloaded.path);
      if (actionEpoch === operationEpoch && !overlay.hidden) {
        setStatus(`Downloaded and added “${downloaded.name}” to Sleeve. Saved under Music → Sleeve Downloads. License listed by source: ${downloaded.licenseLabel}.`, 'success');
        button.textContent = 'Downloaded ✓';
      }
    } catch (error) {
      if (actionEpoch === operationEpoch && !overlay.hidden) {
        setStatus(error && error.message ? error.message : 'The download failed. Try another file or source.', 'error');
        button.textContent = oldText;
        button.disabled = false;
      }
    }
  }

  function renderResults(items) {
    results.replaceChildren();
    count.textContent = `${items.length} downloadable item${items.length === 1 ? '' : 's'}`;
    if (!items.length) {
      results.appendChild(makeText('div', 'find-music-empty', 'No explicitly licensed, directly downloadable audio items matched. Try a shorter title, the artist name alone, or another source below.'));
      results.hidden = false;
      return;
    }

    for (const item of items) {
      const card = document.createElement('article');
      card.className = 'find-music-open-audio-result';
      const header = document.createElement('div');
      header.className = 'find-music-open-audio-result-header';
      const heading = document.createElement('div');
      heading.className = 'find-music-open-audio-result-heading';
      heading.appendChild(makeText('h4', '', item.title || 'Untitled audio item'));
      heading.appendChild(makeText('p', '', [item.creator, item.year].filter(Boolean).join(' · ') || 'Creator or date not supplied'));
      const license = makeText('span', 'find-music-license-pill', item.licenseLabel || 'License metadata unavailable');
      header.append(heading, license);
      card.appendChild(header);

      const fileList = document.createElement('div');
      fileList.className = 'find-music-open-audio-files';
      for (const file of Array.isArray(item.files) ? item.files : []) {
        const row = document.createElement('div');
        row.className = 'find-music-open-audio-file';
        const fileDetails = document.createElement('div');
        fileDetails.className = 'find-music-open-audio-file-details';
        fileDetails.appendChild(makeText('strong', '', file.name));
        fileDetails.appendChild(makeText('small', '', prettyFileFormat(file)));
        const download = document.createElement('button');
        download.type = 'button';
        download.className = 'find-music-secondary';
        download.textContent = 'Download & add';
        download.addEventListener('click', () => downloadFile(item, file, download));
        row.append(fileDetails, download);
        fileList.appendChild(row);
      }
      card.appendChild(fileList);
      const sourceNote = makeText('p', 'find-music-source-note', `Direct source: ${item.itemUrl || 'Internet Archive'} · License URL: ${item.licenseUrl || 'not supplied'}`);
      card.appendChild(sourceNote);
      results.appendChild(card);
    }
    results.hidden = false;
  }

  searchButton.addEventListener('click', async () => {
    if (searching) return;
    const searchEpoch = operationEpoch;
    const title = document.getElementById('fmTitle')?.value.trim() || '';
    const artist = document.getElementById('fmArtist')?.value.trim() || '';
    const album = document.getElementById('fmAlbum')?.value.trim() || '';
    if (!title && !artist) {
      setStatus('Enter a title or artist in step 1 first.', 'error');
      return;
    }
    searching = true;
    searchButton.disabled = true;
    searchButton.textContent = 'Searching open-license catalog…';
    count.textContent = 'Searching…';
    results.hidden = true;
    results.replaceChildren();
    setStatus('Searching Internet Archive metadata and verifying each item’s declared license and audio files.', 'info');
    try {
      const response = await api.findMusicSearchOpenAudio({ title, artist, album });
      if (searchEpoch !== operationEpoch || overlay.hidden) return;
      renderResults(response.results || []);
      setStatus(response.note || 'Search complete.', (response.results || []).length ? 'success' : 'info');
    } catch (error) {
      if (searchEpoch !== operationEpoch || overlay.hidden) return;
      count.textContent = 'Search failed';
      setStatus(error && error.message ? error.message : 'Could not search Internet Archive. Check your connection and retry.', 'error');
    } finally {
      if (searchEpoch === operationEpoch) {
        searching = false;
        searchButton.disabled = false;
        searchButton.textContent = 'Search downloadable music';
      }
    }
  });

  document.addEventListener('sleeve:find-music-reset', () => {
    operationEpoch += 1;
    searching = false;
    results.replaceChildren();
    results.hidden = true;
    count.textContent = 'No search yet';
    setStatus('Directly downloaded audio is saved in Music → Sleeve Downloads and added to your library automatically.', 'info');
    searchButton.disabled = false;
    searchButton.textContent = 'Search downloadable music';
  });


})();

// ========== Link and CSV import ==========

/* Sleeve Find Music: premium-free link metadata + Exportify CSV import.
 * No authenticated Spotify Web API calls are made by this workflow. */
(() => {
  'use strict';
  if (new URLSearchParams(window.location.search).get('mini') === '1') return;
  if (document.getElementById('fmImportWorkflow')) return;

  const api = window.electronAPI;
  const core = window.SleeveFindMusicImportCore;
  const overlay = document.getElementById('sleeveFindMusicOverlay');
  const content = overlay && overlay.querySelector('.find-music-content');
  if (!api || !core || !content || typeof api.findMusicResolvePublicLink !== 'function' ||
      typeof api.findMusicGetPublicAlbumTracks !== 'function' ||
      typeof api.findMusicDownloadOpenAudioCollection !== 'function') {
    console.warn('[Sleeve Find Music] Premium-free import module missing. Re-run the current installer.');
    return;
  }

  const section = document.createElement('section');
  section.id = 'fmImportWorkflow';
  section.className = 'find-music-card fm-import-workflow';
  section.innerHTML = `
    <div class="fm-import-hero">
      <div class="fm-import-icon" aria-hidden="true"><span></span><span></span><span></span></div>
      <div class="fm-import-hero-copy">
        <span class="fm-import-eyebrow">SLEEVE · FIND MUSIC</span>
        <h3>Paste a link. Download audio.</h3>
        <p>Resolve a Spotify link or YouTube video reference, or import an playlist CSV. Sleeve skips songs already in your library and packages eligible missing tracks into one download.</p>
      </div>
    </div>
    <div class="fm-import-input-block">
      <label for="fmImportLink">Spotify track/album or YouTube video link</label>
      <div class="fm-import-link-row">
        <input id="fmImportLink" type="url" maxlength="1000" spellcheck="false" autocomplete="off" placeholder="Paste a Spotify link or YouTube video URL">
        <button id="fmImportResolve" class="find-music-primary" type="button">Resolve</button>
      </div>
      <p class="fm-import-help">No Spotify login or Premium subscription is used by this workflow. Playlist links need an Exportify CSV because a public link preview doesn't include the full track list.</p>
    </div>
    <div class="fm-import-or"><span>OR</span></div>
    <div class="fm-import-csv-row">
      <div><strong>Import a playlist CSV</strong><p>Choose an Exportify export or a CSV with Title and Artist columns. Track order and available ISRC/duration data are preserved.</p></div>
      <button id="fmImportCsvButton" class="find-music-secondary" type="button">Choose CSV file</button>
      <input id="fmImportCsvFile" type="file" accept=".csv,text/csv,text/plain" hidden>
    </div>
    <div id="fmImportStatus" class="find-music-status" role="status" aria-live="polite">Ready. Paste a Spotify track/album or YouTube video link, or import a playlist CSV.</div>
    <div id="fmImportCandidateArea" class="fm-import-candidates" hidden></div>
    <div id="fmImportProgressWrap" class="fm-import-progress" hidden>
      <div class="fm-import-progress-label"><span id="fmImportProgressText">Working…</span><span id="fmImportProgressNumber"></span></div>
      <progress id="fmImportProgress" max="100" value="0"></progress>
      <button id="fmImportCancel" class="find-music-text-button" type="button">Cancel</button>
    </div>
    <div id="fmImportCollection" class="fm-import-collection" hidden>
      <div id="fmImportCollectionHeader" class="fm-import-collection-header"></div>
      <div id="fmImportStats" class="fm-import-stats"></div>
      <div id="fmImportTracks" class="fm-import-track-list"></div>
      <div class="fm-import-download-row">
        <div><strong id="fmImportDownloadSummary">No missing tracks yet</strong><p id="fmImportDownloadHint">Only eligible direct audio downloads will be included.</p></div>
        <button id="fmImportDownload" class="fm-import-download-button" type="button"><span aria-hidden="true">↓</span> Download Audio</button>
      </div>
      <div id="fmImportZipArea" class="fm-import-zip-area" hidden></div>
    </div>
    <p class="fm-import-legal">Sleeve downloads audio only when a supported source provides a direct file with a supported public-domain or open-license declaration. It does not copy Spotify streams or bypass store checkout. Public catalog matches identify recordings; they don't guarantee that a downloadable copy exists.</p>
  `;

  // Keep every legacy Find Music tool available, but collapse it below the focused flow.
  const legacyNodes = Array.from(content.children);
  const advanced = document.createElement('details');
  advanced.className = 'fm-import-advanced';
  advanced.innerHTML = '<summary>Advanced search and import tools</summary>';
  const advancedBody = document.createElement('div');
  advancedBody.className = 'fm-import-advanced-body';
  for (const node of legacyNodes) advancedBody.appendChild(node);
  advanced.appendChild(advancedBody);
  content.replaceChildren(section, advanced);

  const $ = (id) => document.getElementById(id);
  const linkInput = $('fmImportLink');
  const resolveButton = $('fmImportResolve');
  const csvButton = $('fmImportCsvButton');
  const csvInput = $('fmImportCsvFile');
  const statusEl = $('fmImportStatus');
  const candidateArea = $('fmImportCandidateArea');
  const progressWrap = $('fmImportProgressWrap');
  const progress = $('fmImportProgress');
  const progressText = $('fmImportProgressText');
  const progressNumber = $('fmImportProgressNumber');
  const cancelButton = $('fmImportCancel');
  const collectionArea = $('fmImportCollection');
  const collectionHeader = $('fmImportCollectionHeader');
  const statsEl = $('fmImportStats');
  const tracksEl = $('fmImportTracks');
  const downloadButton = $('fmImportDownload');
  const downloadSummary = $('fmImportDownloadSummary');
  const downloadHint = $('fmImportDownloadHint');
  const zipArea = $('fmImportZipArea');

  let generation = 0;
  let collection = null;
  let collectionRequestId = null;
  let busy = false;
  let currentFile = null;
  let pasteTimer = null;
  const statuses = new Map();
  const downloadRequestId = () => `fm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  function setStatus(message, kind = 'info') {
    statusEl.textContent = message || '';
    statusEl.className = `find-music-status${kind === 'success' ? ' find-music-status-ok' : kind === 'error' ? ' find-music-status-error' : ''}`;
  }
  function setBusy(value) {
    busy = Boolean(value);
    resolveButton.disabled = busy;
    csvButton.disabled = busy;
    resolveButton.textContent = busy ? 'Resolving…' : 'Resolve';
  }
  function showProgress(message, done = 0, total = 0) {
    progressWrap.hidden = false;
    progressText.textContent = message || 'Working…';
    progressNumber.textContent = total > 0 ? `${Math.max(0, Math.min(total, done))} / ${total}` : '';
    progress.value = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
  }
  function hideProgress() { progressWrap.hidden = true; progress.value = 0; progressNumber.textContent = ''; }
  function safeText(value) { return String(value == null ? '' : value); }
  function formatDuration(seconds) {
    if (!Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return 'Duration unknown';
    const s = Math.round(Number(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = String(text);
    return el;
  }

  function getLibraryTracks() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Sleeve did not respond with its current library. Restart Sleeve and try again.'));
      }, 2500);
      const callback = (tracks) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(Array.isArray(tracks) ? tracks : []);
      };
      window.dispatchEvent(new CustomEvent('sleeve:find-music-get-library', { detail: { callback } }));
    });
  }

  async function importDownloadedPath(filePath) {
    const record = await api.findMusicReadDownloadedFile(filePath);
    if (!record || !record.bytes || !record.name) throw new Error('Sleeve received an invalid downloaded audio file.');
    const bytes = record.bytes instanceof Uint8Array ? record.bytes : new Uint8Array(record.bytes);
    const file = new File([bytes], record.name, { type: record.type || 'application/octet-stream', lastModified: Number(record.lastModified) || Date.now() });
    file.__sleeveSourcePath = record.path || filePath;
    window.dispatchEvent(new CustomEvent('sleeve:find-music-import-files', { detail: { files: [file] } }));
  }

  function clearCollection() {
    collection = null;
    currentFile = null;
    statuses.clear();
    collectionArea.hidden = true;
    collectionHeader.replaceChildren();
    statsEl.replaceChildren();
    tracksEl.replaceChildren();
    zipArea.hidden = true;
    zipArea.replaceChildren();
    downloadButton.disabled = true;
    downloadSummary.textContent = 'No missing tracks yet';
    downloadHint.textContent = 'Only eligible direct audio downloads will be included.';
    candidateArea.hidden = true;
    candidateArea.replaceChildren();
  }

  async function applyCollection(next, options = {}) {
    const localGeneration = generation;
    candidateArea.hidden = true;
    candidateArea.replaceChildren();
    if (!next || !Array.isArray(next.tracks) || !next.tracks.length) throw new Error('No tracks were returned for this collection.');
    if (next.tracks.length > core.MAX_TRACKS) throw new Error(`Sleeve currently supports up to ${core.MAX_TRACKS} tracks per import.`);
    showProgress('Checking your Sleeve library…', 0, next.tracks.length);
    const library = await getLibraryTracks();
    if (localGeneration !== generation) return;
    const owned = core.markAlreadyOwned(next.tracks, library);
    collection = {
      name: safeText(next.collectionName || (next.kind === 'track' ? next.tracks[0].title : 'Imported Playlist')).trim() || 'Imported Playlist',
      artist: safeText(next.artist || '').trim(),
      artworkUrl: /^https:\/\//i.test(next.artworkUrl || '') ? next.artworkUrl : '',
      referenceUrl: next.referenceUrl || '',
      kind: next.kind || 'playlist',
      tracks: owned
    };
    hideProgress();
    renderCollection();
    const have = owned.filter((t) => t.status === 'already-have').length;
    const duplicates = owned.filter((t) => t.status === 'duplicate-in-playlist').length;
    const missing = owned.filter((t) => t.status === 'missing').length;
    setStatus(`Loaded ${owned.length} tracks · ${have} already in your library · ${missing} missing${duplicates ? ` · ${duplicates} duplicate entries skipped` : ''}.`, 'success');
    if (options.autoDownload && missing > 0) setStatus('Metadata resolved. Review the missing-track count, then click Download Audio when ready.', 'success');
  }

  function renderCandidateChoices(result) {
    candidateArea.replaceChildren();
    candidateArea.hidden = false;
    const heading = make('div', 'fm-import-candidate-heading', result.kind === 'album' ? 'Choose the correct album' : 'Choose the correct recording');
    const explain = make('p', 'fm-import-candidate-explain', 'The public link preview does not identify the artist clearly enough to choose automatically. Pick the matching result to avoid a wrong version.');
    candidateArea.append(heading, explain);
    (result.candidates || []).forEach((candidate) => {
      const button = make('button', 'fm-import-candidate', '');
      button.type = 'button';
      if (candidate.artworkUrl) {
        const image = document.createElement('img');
        image.src = candidate.artworkUrl;
        image.alt = '';
        image.loading = 'lazy';
        button.appendChild(image);
      }
      const copy = make('span', 'fm-import-candidate-copy');
      copy.appendChild(make('strong', '', candidate.title || candidate.name || 'Unknown title'));
      copy.appendChild(make('small', '', [candidate.artist, candidate.album, candidate.trackCount ? `${candidate.trackCount} tracks` : ''].filter(Boolean).join(' · ')));
      button.appendChild(copy);
      button.addEventListener('click', async () => {
        const localGeneration = generation;
        try {
          setBusy(true);
          if (result.kind === 'album') {
            showProgress('Loading album track list…', 0, candidate.trackCount || 0);
            const fetched = await api.findMusicGetPublicAlbumTracks(candidate.collectionId);
            if (localGeneration !== generation) return;
            await applyCollection({ ...fetched, kind: 'album', artworkUrl: fetched.artworkUrl || candidate.artworkUrl, artist: fetched.artist || candidate.artist, referenceUrl: result.referenceUrl });
          } else {
            const track = {
              sourceIndex: 0, title: candidate.title, artist: candidate.artist, album: candidate.album,
              isrc: candidate.isrc || '', durationSec: candidate.durationSec || null, trackNumber: candidate.trackNumber || 1,
              collectionId: candidate.collectionId || null, albumUri: '', artworkUrl: candidate.artworkUrl || '', status: 'pending'
            };
            await applyCollection({ kind: 'track', collectionName: track.title, artist: track.artist, artworkUrl: track.artworkUrl, referenceUrl: result.referenceUrl, tracks: [track] });
          }
        } catch (error) {
          if (localGeneration === generation) setStatus(error && error.message || 'Could not load that public catalog match.', 'error');
        } finally {
          if (localGeneration === generation) { hideProgress(); setBusy(false); }
        }
      });
      candidateArea.appendChild(button);
    });
  }

  async function resolveLink() {
    const raw = linkInput.value.trim();
    if (!raw) { setStatus('Paste a Spotify link or YouTube video URL first, or import a playlist CSV.', 'error'); return; }
    const localGeneration = ++generation;
    clearCollection();
    setBusy(true);
    showProgress('Reading public link metadata…');
    setStatus('No Spotify account connection is needed. Resolving public metadata…');
    try {
      const result = await api.findMusicResolvePublicLink({ url: raw });
      if (localGeneration !== generation) return;
      if (result.requiresCsv) {
        hideProgress();
        setStatus(result.message || 'This is a playlist link. Import a CSV track list to load the songs without connecting a music account.', 'info');
        csvButton.classList.add('fm-import-attention');
        csvButton.focus();
        return;
      }
      if (result.ambiguous) {
        renderCandidateChoices(result);
        hideProgress();
        setStatus(result.message || 'Choose the matching public catalog result.', 'info');
        return;
      }
      if (result.kind === 'track' && result.track) {
        await applyCollection({
          kind: 'track', collectionName: result.track.title, artist: result.track.artist,
          artworkUrl: result.track.artworkUrl || result.thumbnailUrl, referenceUrl: result.referenceUrl,
          tracks: [{ ...result.track, sourceIndex: 0, status: 'pending' }]
        });
      } else if (result.kind === 'album' && result.collection) {
        await applyCollection({ ...result.collection, kind: 'album', artworkUrl: result.collection.artworkUrl || result.thumbnailUrl, referenceUrl: result.referenceUrl });
      }
      if (localGeneration === generation && result.message) setStatus(result.message, 'success');
    } catch (error) {
      if (localGeneration !== generation) return;
      hideProgress();
      setStatus(error && error.message || 'Could not resolve that link. Try an Exportify CSV or manual search.', 'error');
    } finally {
      if (localGeneration === generation) setBusy(false);
    }
  }

  async function importCsvFile(file) {
    if (!file) return;
    if (file.size > core.MAX_CSV_BYTES) { setStatus('CSV is larger than 10 MB. Export a smaller playlist and try again.', 'error'); csvInput.value = ''; return; }
    const localGeneration = ++generation;
    clearCollection();
    setBusy(true);
    showProgress('Reading playlist CSV…');
    try {
      const text = await file.text();
      if (localGeneration !== generation) return;
      const parsed = core.parseExportifyCsv(text, { fileName: file.name });
      linkInput.value = linkInput.value.trim();
      csvButton.classList.remove('fm-import-attention');
      await applyCollection({ ...parsed, kind: 'playlist', artist: '', referenceUrl: linkInput.value.trim() });
    } catch (error) {
      if (localGeneration === generation) {
        hideProgress();
        setStatus(error && error.message || 'Could not read the playlist CSV.', 'error');
      }
    } finally {
      if (localGeneration === generation) setBusy(false);
      csvInput.value = '';
    }
  }

  function countByStatus(status) { return collection ? collection.tracks.filter((t) => t.status === status).length : 0; }

  function renderCollection() {
    if (!collection) return;
    collectionArea.hidden = false;
    collectionHeader.replaceChildren();
    if (collection.artworkUrl) {
      const img = document.createElement('img');
      img.className = 'fm-import-cover';
      img.src = collection.artworkUrl;
      img.alt = '';
      img.loading = 'lazy';
      collectionHeader.appendChild(img);
    }
    const heading = make('div', 'fm-import-album-copy');
    heading.appendChild(make('h4', '', collection.name));
    if (collection.artist) heading.appendChild(make('p', '', collection.artist));
    heading.appendChild(make('span', 'fm-import-source-note', collection.kind === 'playlist' ? 'Imported playlist metadata' : collection.kind === 'album' ? 'Public album metadata' : 'Public track metadata'));
    collectionHeader.appendChild(heading);

    const owned = countByStatus('already-have');
    const duplicates = countByStatus('duplicate-in-playlist');
    const missing = collection.tracks.filter((track) => ['missing', 'not-found', 'error', 'cancelled'].includes(track.status)).length;
    const downloaded = countByStatus('downloaded');
    statsEl.replaceChildren();
    [[collection.tracks.length, 'tracks'], [owned, 'in library'], [missing, 'to download'], [duplicates, 'duplicates']].forEach(([number, label]) => {
      if (label === 'duplicates' && !number) return;
      const tile = make('div', 'fm-import-stat');
      tile.append(make('strong', '', number), make('span', '', label));
      statsEl.appendChild(tile);
    });

    tracksEl.replaceChildren();
    collection.tracks.forEach((track, index) => {
      const row = make('article', 'fm-import-track');
      row.dataset.sourceIndex = String(track.sourceIndex);
      const number = make('span', 'fm-import-track-number', String(index + 1).padStart(2, '0'));
      const text = make('div', 'fm-import-track-copy');
      text.appendChild(make('strong', '', track.title));
      text.appendChild(make('small', '', [track.artist, track.album, formatDuration(track.durationSec)].filter(Boolean).join(' · ')));
      const statusValue = statuses.get(track.sourceIndex) || track.status;
      const label = statusValue === 'already-have' ? 'In library'
        : statusValue === 'duplicate-in-playlist' ? 'Duplicate'
          : statusValue === 'downloaded' ? 'Downloaded'
            : statusValue === 'downloaded-not-zipped' ? 'Downloaded · no ZIP'
              : statusValue === 'not-found' ? 'Not found'
                : statusValue === 'error' ? 'Failed'
                  : statusValue === 'cancelled' ? 'Cancelled'
                    : statusValue === 'size-limit' ? 'ZIP size limit' : 'Missing';
      const badge = make('span', `fm-import-track-status fm-import-status-${statusValue}`, label);
      const actions = make('div', 'fm-import-track-actions');
      if (track.collectionId || track.albumUri) {
        const albumButton = make('button', 'find-music-text-button fm-import-album-button', 'Fetch Whole Album');
        albumButton.type = 'button';
        albumButton.addEventListener('click', () => fetchWholeAlbum(track));
        actions.appendChild(albumButton);
      }
      row.append(number, text, badge, actions);
      tracksEl.appendChild(row);
    });

    const retryableCount = missing;
    downloadSummary.textContent = `${retryableCount} track${retryableCount === 1 ? '' : 's'} ready to download`;
    downloadHint.textContent = owned + duplicates > 0
      ? `${owned} already in your library and ${duplicates} duplicate playlist entries will be skipped.`
      : 'Only high-confidence matches with supported direct-download and license information will be included.';
    downloadButton.disabled = retryableCount === 0 || Boolean(collectionRequestId);
    downloadButton.innerHTML = collectionRequestId ? '<span aria-hidden="true">◌</span> Downloading…' : '<span aria-hidden="true">↓</span> Download Audio';
  }

  async function fetchWholeAlbum(track) {
    const localGeneration = ++generation;
    setBusy(true);
    showProgress('Resolving the album…');
    try {
      if (track.collectionId) {
        const result = await api.findMusicGetPublicAlbumTracks(track.collectionId);
        if (localGeneration !== generation) return;
        await applyCollection({ ...result, kind: 'album', artworkUrl: track.artworkUrl, referenceUrl: track.albumUri || '' });
      } else if (track.albumUri) {
        linkInput.value = spotifyUriToHttps(track.albumUri);
        await resolveLink();
      } else {
        throw new Error('This track does not include a public album identifier.');
      }
    } catch (error) {
      if (localGeneration === generation) { hideProgress(); setStatus(error && error.message || 'Could not resolve this album.', 'error'); }
    } finally {
      if (localGeneration === generation) setBusy(false);
    }
  }

  function spotifyUriToHttps(value) {
    const raw = String(value || '').trim();
    const match = raw.match(/^spotify:album:([A-Za-z0-9]{10,64})$/i);
    if (match) return `https://open.spotify.com/album/${match[1]}`;
    return raw;
  }

  async function downloadMissing() {
    if (!collection || collectionRequestId) return;
    const retryableStatuses = new Set(['missing', 'not-found', 'error', 'cancelled']);
    const missing = collection.tracks.filter((track) => retryableStatuses.has(track.status));
    if (!missing.length) { setStatus('Everything in this collection is already in your library, or there are no eligible missing entries.', 'info'); return; }
    const requestId = downloadRequestId();
    const localGeneration = generation;
    collectionRequestId = requestId;
    setBusy(true);
    renderCollection();
    showProgress('Preparing audio matches…', 0, missing.length);
    setStatus(`Resolving and downloading ${missing.length} missing track${missing.length === 1 ? '' : 's'}…`);
    try {
      const result = await api.findMusicDownloadOpenAudioCollection({
        requestId,
        collectionName: collection.name,
        tracks: missing.map((track) => ({
          sourceIndex: track.sourceIndex,
          title: track.title,
          artist: track.artist,
          album: track.album,
          isrc: track.isrc,
          durationSec: track.durationSec
        }))
      });
      if (localGeneration !== generation || collectionRequestId !== requestId) return;
      let imported = 0;
      for (const item of result.results || []) {
        statuses.set(item.index, item.status);
        if (item.path && ['downloaded', 'downloaded-not-zipped'].includes(item.status)) {
          try {
            await importDownloadedPath(item.path);
            imported += 1;
          } catch (error) {
            statuses.set(item.index, 'error');
          }
        }
      }
      collection.tracks = collection.tracks.map((track) => {
        const state = statuses.get(track.sourceIndex);
        if (!state) return track;
        return { ...track, status: state, message: (result.results || []).find((item) => item.index === track.sourceIndex)?.message || track.message };
      });
      renderCollection();
      if (result.zipPath) {
        zipArea.replaceChildren();
        zipArea.hidden = false;
        zipArea.appendChild(make('strong', '', `${result.packagedCount} tracks packaged into ${result.zipName}`));
        zipArea.appendChild(make('span', '', `${formatBytes(result.zipSize)} · saved in Music/Sleeve Downloads`));
        const reveal = make('button', 'find-music-secondary', 'Show ZIP in folder');
        reveal.type = 'button';
        reveal.addEventListener('click', () => {
          if (typeof api.showItemInFolder === 'function') api.showItemInFolder(result.zipPath);
          else setStatus(`ZIP saved at: ${result.zipPath}`, 'info');
        });
        zipArea.appendChild(reveal);
      }
      setStatus(`${result.note || 'Download finished.'}${imported ? ` Imported ${imported} file${imported === 1 ? '' : 's'} into your library.` : ''}`, result.downloadedCount ? 'success' : 'info');
    } catch (error) {
      if (localGeneration === generation) setStatus(error && error.message || 'The download job failed.', 'error');
    } finally {
      if (collectionRequestId === requestId) collectionRequestId = null;
      if (localGeneration === generation) {
        hideProgress();
        setBusy(false);
        renderCollection();
      }
    }
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  function reset() {
    generation += 1;
    if (collectionRequestId) api.findMusicCancelOpenAudioCollection(collectionRequestId).catch(() => {});
    collectionRequestId = null;
    clearCollection();
    linkInput.value = '';
    csvInput.value = '';
    csvButton.classList.remove('fm-import-attention');
    setBusy(false);
    hideProgress();
    setStatus('Ready. Paste a Spotify track/album or YouTube video link, or import a playlist CSV.');
    if (pasteTimer) window.clearTimeout(pasteTimer);
    pasteTimer = null;
  }

  resolveButton.addEventListener('click', resolveLink);
  linkInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') resolveLink(); });
  linkInput.addEventListener('paste', () => {
    if (pasteTimer) window.clearTimeout(pasteTimer);
    pasteTimer = window.setTimeout(() => {
      if (/spotify(?:\.com\/|:)(?:track|album|playlist)/i.test(linkInput.value.trim()) || /(?:youtube\.com\/(?:watch|shorts|embed|live|playlist)|youtu\.be\/)/i.test(linkInput.value.trim())) resolveLink();
    }, 80);
  });
  csvButton.addEventListener('click', () => csvInput.click());
  csvInput.addEventListener('change', () => importCsvFile(csvInput.files && csvInput.files[0]));
  downloadButton.addEventListener('click', downloadMissing);
  cancelButton.addEventListener('click', () => {
    generation += 1;
    if (collectionRequestId) api.findMusicCancelOpenAudioCollection(collectionRequestId).catch(() => {});
    collectionRequestId = null;
    hideProgress();
    setBusy(false);
    renderCollection();
    setStatus('The current operation was cancelled where possible. Any completed downloads remain in Sleeve Downloads.', 'info');
  });
  if (typeof api.findMusicOnOpenAudioCollectionProgress === 'function') {
    api.findMusicOnOpenAudioCollectionProgress((payload) => {
      if (!payload || payload.requestId !== collectionRequestId) return;
      showProgress(payload.message || 'Downloading…', payload.processed, payload.total);
    });
  }
  document.addEventListener('sleeve:find-music-reset', reset);
})();

// ========== File conversion ==========

/* Sleeve Find Music: local media conversion with FFmpeg.
 * Link URLs are used for identification/reference only. The converter accepts
 * a user-selected local media file; it does not extract YouTube streams. */
(() => {
  'use strict';
  if (new URLSearchParams(window.location.search).get('mini') === '1') return;
  if (document.getElementById('fmConvertCard')) return;

  const api = window.electronAPI;
  const parent = document.getElementById('fmImportWorkflow');
  if (!api || !parent || typeof api.findMusicConvertPickSource !== 'function' ||
      typeof api.findMusicConvertRun !== 'function') {
    console.warn('[Sleeve Find Music] Local media converter is unavailable. Re-run the current installer.');
    return;
  }

  const card = document.createElement('section');
  card.id = 'fmConvertCard';
  card.className = 'find-music-card fm-convert-card';
  card.innerHTML = `
    <div class="fm-convert-head">
      <div class="fm-convert-icon" aria-hidden="true"><span></span><span></span></div>
      <div><span class="fm-import-eyebrow">LOCAL MEDIA TOOLS</span><h3>Make an MP3 or MP4</h3>
      <p>Use a media file you own or are authorized to convert. Paste a Spotify link above to identify a track, or a YouTube URL to identify a video.</p></div>
    </div>
    <div class="fm-convert-reference-row">
      <button id="fmConvertFindVideo" class="find-music-secondary" type="button">Find YouTube reference</button>
      <span class="fm-convert-muted">Opens the regular browser only when clicked.</span>
    </div>
    <div class="fm-convert-source-row">
      <button id="fmConvertPickSource" class="find-music-secondary" type="button">Choose media file…</button>
      <div class="fm-convert-source-info"><strong id="fmConvertSourceName">No file selected</strong><span id="fmConvertSourceDetails">Choose an audio or video file from your computer.</span></div>
    </div>
    <div class="fm-convert-actions">
      <label class="fm-convert-format-wrap" for="fmConvertFormat"><span>Output format</span>
        <select id="fmConvertFormat"><option value="mp3">MP3 · audio only</option><option value="mp4">MP4 · video</option></select>
      </label>
      <button id="fmConvertRun" class="fm-import-download-button" type="button" disabled>Convert &amp; Import</button>
    </div>
    <div class="fm-convert-ffmpeg-row"><span id="fmConvertFfmpegStatus" role="status">Checking FFmpeg…</span><button id="fmConvertPickFfmpeg" class="find-music-text-button" type="button">Locate FFmpeg</button></div>
    <div id="fmConvertProgressWrap" class="fm-import-progress" hidden>
      <div class="fm-import-progress-label"><span id="fmConvertProgressText">Converting…</span><span id="fmConvertProgressNumber"></span></div>
      <progress id="fmConvertProgress" max="100" value="0"></progress>
      <button id="fmConvertCancel" class="find-music-text-button" type="button">Cancel conversion</button>
    </div>
    <div id="fmConvertStatus" class="find-music-status" role="status" aria-live="polite">Ready. Select a media file to convert it locally.</div>
    <p class="fm-convert-footnote">A Spotify or YouTube URL identifies media; it is not itself a local media file. Sleeve does not extract streams from YouTube. For a video you uploaded, use YouTube Studio’s official download, then select that MP4 here. Large outputs are saved to Music/Sleeve Converted and can be revealed in Explorer.</p>
  `;
  parent.after(card);

  const $ = (id) => document.getElementById(id);
  const linkInput = $('fmImportLink');
  const pickSourceButton = $('fmConvertPickSource');
  const sourceName = $('fmConvertSourceName');
  const sourceDetails = $('fmConvertSourceDetails');
  const formatSelect = $('fmConvertFormat');
  const runButton = $('fmConvertRun');
  const pickFfmpegButton = $('fmConvertPickFfmpeg');
  const ffmpegStatus = $('fmConvertFfmpegStatus');
  const status = $('fmConvertStatus');
  const progressWrap = $('fmConvertProgressWrap');
  const progress = $('fmConvertProgress');
  const progressText = $('fmConvertProgressText');
  const progressNumber = $('fmConvertProgressNumber');
  const cancelButton = $('fmConvertCancel');
  const findVideoButton = $('fmConvertFindVideo');

  let selectedSource = null;
  let currentJobId = null;
  let busy = false;
  let ffmpegAvailable = false;

  function setStatus(message, kind = 'info') {
    status.textContent = message || '';
    status.className = `find-music-status${kind === 'success' ? ' find-music-status-ok' : kind === 'error' ? ' find-music-status-error' : ''}`;
  }
  function setBusy(value) {
    busy = Boolean(value);
    pickSourceButton.disabled = busy;
    pickFfmpegButton.disabled = busy;
    findVideoButton.disabled = busy;
    formatSelect.disabled = busy;
    runButton.disabled = busy || !selectedSource || !ffmpegAvailable;
  }
  function setProgress(message, percent) {
    progressWrap.hidden = false;
    progressText.textContent = message || 'Converting…';
    if (Number.isFinite(percent)) {
      progress.value = Math.max(0, Math.min(100, percent));
      progress.removeAttribute('data-indeterminate');
      progressNumber.textContent = `${Math.round(progress.value)}%`;
    } else {
      progress.value = 0;
      progress.setAttribute('data-indeterminate', 'true');
      progressNumber.textContent = '';
    }
  }
  function hideProgress() {
    progressWrap.hidden = true;
    progress.value = 0;
    progress.removeAttribute('data-indeterminate');
    progressNumber.textContent = '';
  }
  function formatBytes(value) {
    const n = Number(value) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }
  async function refreshFfmpegStatus() {
    try {
      const result = await api.findMusicConvertStatus();
      ffmpegStatus.textContent = result && result.message || 'FFmpeg status unavailable.';
      ffmpegAvailable = Boolean(result && result.available);
      ffmpegStatus.classList.toggle('is-ready', ffmpegAvailable);
      ffmpegStatus.classList.toggle('is-missing', !ffmpegAvailable);
      if (!ffmpegAvailable) setStatus('FFmpeg is required for conversion. Install it or use Locate FFmpeg to select its executable.');
      refreshActions();
    } catch (error) {
      ffmpegStatus.textContent = 'Could not check FFmpeg.';
      ffmpegStatus.classList.add('is-missing');
      setStatus(error && error.message || 'Could not check FFmpeg.', 'error');
    }
  }
  function videoLikeSource() { return Boolean(selectedSource && selectedSource.kind === 'video'); }
  function refreshActions() {
    const mp4 = formatSelect.value === 'mp4';
    const mp4Option = formatSelect.querySelector('option[value="mp4"]');
    if (mp4Option) mp4Option.disabled = Boolean(selectedSource && selectedSource.kind !== 'video');
    if (mp4 && selectedSource && selectedSource.kind !== 'video') formatSelect.value = 'mp3';
    runButton.disabled = busy || !selectedSource || !ffmpegAvailable;
  }

  pickSourceButton.addEventListener('click', async () => {
    try {
      const result = await api.findMusicConvertPickSource();
      if (!result || result.cancelled) return;
      selectedSource = result;
      sourceName.textContent = result.name;
      sourceDetails.textContent = `${formatBytes(result.size)} · ${result.kind === 'video' ? 'Video/audio source' : 'Audio source'}`;
      formatSelect.value = result.kind === 'video' ? 'mp3' : 'mp3';
      refreshActions();
      setStatus(result.kind === 'video'
        ? 'Video selected. Choose MP3 to extract its audio, or MP4 to convert the video.'
        : 'Audio selected. MP3 output is available; MP4 requires a video source.');
    } catch (error) { setStatus(error && error.message || 'Could not select that media file.', 'error'); }
  });

  pickFfmpegButton.addEventListener('click', async () => {
    try {
      const result = await api.findMusicConvertPickFfmpeg();
      if (!result || result.cancelled) return;
      ffmpegAvailable = true;
      ffmpegStatus.textContent = result.message || 'FFmpeg ready.';
      ffmpegStatus.classList.add('is-ready');
      ffmpegStatus.classList.remove('is-missing');
      refreshActions();
      setStatus('FFmpeg is configured. Select a media file and click Convert & Import.');
    } catch (error) { setStatus(error && error.message || 'Could not configure FFmpeg.', 'error'); }
  });

  formatSelect.addEventListener('change', () => {
    refreshActions();
    if (formatSelect.value === 'mp4' && selectedSource && selectedSource.kind !== 'video') setStatus('MP4 output requires a video file. Choose a video, or select MP3 to extract audio.');
  });

  findVideoButton.addEventListener('click', async () => {
    const raw = String(linkInput && linkInput.value || '').trim();
    if (!raw) { setStatus('Paste a Spotify track/album link or YouTube video URL above first.', 'error'); return; }
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'].includes(host)) {
        await api.findMusicOpenUrl(parsed.href);
        setStatus('Opened the YouTube video in your normal browser. To convert it, select a media file you are allowed to use.', 'success');
        return;
      }
    } catch (_) {}
    try {
      setBusy(true);
      setStatus('Reading the Spotify link to build a YouTube reference search…');
      const result = await api.findMusicResolvePublicLink({ url: raw });
      let query = '';
      if (result && result.track) query = [result.track.title, result.track.artist, 'official audio'].filter(Boolean).join(' ');
      else if (result && result.collection) {
        const first = (result.collection.tracks || [])[0];
        query = [result.collection.name, result.collection.artist || (first && first.artist), 'official audio'].filter(Boolean).join(' ');
      } else if (result && Array.isArray(result.candidates) && result.candidates.length) {
        const first = result.candidates[0];
        query = [first.title, first.artist, 'official audio'].filter(Boolean).join(' ');
      }
      if (!query) throw new Error(result && result.message || 'Sleeve could not build a track search from this link. Import an Exportify CSV for playlists.');
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
      await api.findMusicOpenUrl(searchUrl);
      setStatus('Opened a YouTube search for the identified recording in your normal browser. This is a reference only; the URL is not downloaded by Sleeve.', 'success');
    } catch (error) {
      setStatus(error && error.message || 'Could not create a YouTube reference search.', 'error');
    } finally { setBusy(false); }
  });

  runButton.addEventListener('click', async () => {
    if (!selectedSource || busy) return;
    if (formatSelect.value === 'mp4' && !videoLikeSource()) {
      setStatus('MP4 output requires a video source. Choose a video or select MP3.', 'error');
      return;
    }
    currentJobId = `convert-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const jobId = currentJobId;
    setBusy(true);
    setProgress('Starting FFmpeg…', 0);
    setStatus('Converting your selected media locally…');
    try {
      const result = await api.findMusicConvertRun({ selectionToken: selectedSource.selectionToken, format: formatSelect.value, jobId });
      if (currentJobId !== jobId) return;
      hideProgress();
      if (result.autoImport) {
        const record = await api.findMusicConvertReadOutput(result.outputToken);
        if (!record || !record.bytes || !record.name) throw new Error('The converted output could not be read for library import.');
        const bytes = record.bytes instanceof Uint8Array ? record.bytes : new Uint8Array(record.bytes);
        const file = new File([bytes], record.name, { type: record.type || 'application/octet-stream', lastModified: Number(record.lastModified) || Date.now() });
        file.__sleeveSourcePath = record.path;
        window.dispatchEvent(new CustomEvent('sleeve:find-music-import-files', { detail: { files: [file] } }));
        setStatus(`Converted ${result.name} (${formatBytes(result.size)}) and added it to Sleeve. Saved in Music/Sleeve Converted.`, 'success');
      } else {
        setStatus(`Converted ${result.name} (${formatBytes(result.size)}). It exceeds the 300 MB auto-import limit, so it was saved to Music/Sleeve Converted. Click Show file to reveal it.`, 'success');
      }
      const reveal = document.createElement('button');
      reveal.type = 'button';
      reveal.className = 'find-music-secondary fm-convert-reveal';
      reveal.textContent = 'Show file';
      reveal.addEventListener('click', async () => {
        try { await api.findMusicConvertRevealOutput(result.outputToken); }
        catch (error) { setStatus(error && error.message || 'Could not reveal the converted file.', 'error'); }
      });
      status.appendChild(document.createTextNode(' '));
      status.appendChild(reveal);
    } catch (error) {
      if (currentJobId === jobId) {
        hideProgress();
        setStatus(error && error.message || 'Conversion failed. Check FFmpeg and the selected file.', 'error');
      }
    } finally {
      if (currentJobId === jobId) currentJobId = null;
      setBusy(false);
      refreshActions();
    }
  });

  cancelButton.addEventListener('click', async () => {
    if (!currentJobId) return;
    const job = currentJobId;
    try { await api.findMusicConvertCancel(job); } catch (_) {}
    setStatus('Cancellation requested. Any partial output will be removed.');
  });

  if (typeof api.findMusicConvertOnProgress === 'function') {
    api.findMusicConvertOnProgress((payload) => {
      if (!payload || payload.jobId !== currentJobId) return;
      setProgress(payload.message || 'Converting…', payload.percent);
      if (payload.stage === 'complete') setProgress('Finishing…', 100);
    });
  }

  document.addEventListener('sleeve:find-music-reset', async () => {
    if (currentJobId) {
      const job = currentJobId;
      currentJobId = null;
      try { await api.findMusicConvertCancel(job); } catch (_) {}
    }
    selectedSource = null;
    sourceName.textContent = 'No file selected';
    sourceDetails.textContent = 'Choose an audio or video file from your computer.';
    formatSelect.value = 'mp3';
    setBusy(false);
    refreshActions();
    hideProgress();
    setStatus('Ready. Select a media file to convert it locally.');
  });

  refreshFfmpegStatus();
  refreshActions();
})();

// ========== spotDL ==========

/* Sleeve spotDL UI.
 * CSS is bundled into this file so the feature no longer needs a separate stylesheet.
 * The privileged downloader remains in js/main/app.js and is exposed through preload.js.
 */
(() => {
  'use strict';

  if (window.__sleeveSpotdlInstalled) return;
  window.__sleeveSpotdlInstalled = true;

  const API = window.electronAPI;
  let overlay = null;
  let stopProgressListener = null;
  let running = false;
  let enhancing = false;
  let lastDownloadDir = '';
  let spotdlAvailable = false;
  let rightsConfirmed = false;

  const FORMAT_LABELS = {
    m4a: 'M4A — best available, avoid extra bitrate conversion',
    opus: 'Opus — efficient, avoid extra bitrate conversion',
    mp3: 'MP3 — broad compatibility'
  };

  function installStyles() {
    if (document.getElementById('sleeveSpotdlStyles')) return;
    const style = document.createElement('style');
    style.id = 'sleeveSpotdlStyles';
    style.textContent = String.raw`
      .sdl-launch-button{display:flex;align-items:center;justify-content:flex-start;gap:10px}
      .sdl-launch-button svg{width:18px;height:18px;flex:0 0 18px}
      .sdl-overlay{position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:24px;overflow-y:auto;background:rgba(5,8,15,.72);backdrop-filter:blur(8px)}
      .sdl-dialog{width:min(640px,100%);max-height:min(88vh,900px);overflow-y:auto;padding:24px;border:1px solid rgba(150,165,190,.24);border-radius:18px;color:var(--text-primary,#f4f6fb);background:var(--panel-bg,#141923);box-shadow:0 24px 80px rgba(0,0,0,.45)}
      .sdl-header{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;margin-bottom:14px}
      .sdl-header h2{margin:4px 0 0;font-size:24px;line-height:1.2}
      .sdl-eyebrow{color:var(--accent,#8ba8ff);font-size:11px;font-weight:750;letter-spacing:.14em}
      .sdl-icon-button{flex:0 0 auto;width:34px;height:34px;border:1px solid rgba(150,165,190,.22);border-radius:9px;color:inherit;background:transparent;font-size:24px;cursor:pointer}
      .sdl-description{color:var(--text-secondary,#b2bac9);font-size:13px;line-height:1.55;margin:0 0 18px}
      .sdl-label{display:block;margin:13px 0 7px;font-size:12px;font-weight:700}
      .sdl-url-input,.sdl-format-select{display:block;width:100%;box-sizing:border-box;min-height:43px;border:1px solid rgba(150,165,190,.32);border-radius:10px;padding:11px 12px;color:inherit;background:var(--panel-bg,#141923);outline:none}
      .sdl-url-input:focus,.sdl-format-select:focus{border-color:var(--accent,#8ba8ff);box-shadow:0 0 0 3px rgba(139,168,255,.14)}
      .sdl-helper{margin-top:8px;color:var(--text-secondary,#aab2c1);font-size:11px;line-height:1.5}
      .sdl-quality-note{margin-top:12px;padding:11px 12px;border:1px solid rgba(150,165,190,.18);border-radius:10px;background:rgba(150,165,190,.055);font-size:11px;line-height:1.55;color:var(--text-secondary,#b2bac9)}
      .sdl-artist-context{margin:12px 0;padding:12px;border:1px solid rgba(30,215,96,.25);border-radius:10px;background:rgba(30,215,96,.055);font-size:12px;line-height:1.5}
      .sdl-artist-context p{margin:6px 0 10px;color:var(--text-secondary,#b2bac9)}
      .sdl-artist-context[hidden]{display:none!important}
      .sdl-rights-confirm{display:flex;align-items:flex-start;gap:9px;margin-top:14px;padding:12px;border:1px solid rgba(232,177,67,.28);border-radius:10px;background:rgba(232,177,67,.055);font-size:11px;line-height:1.5}
      .sdl-rights-confirm input{flex:0 0 auto;margin:2px 0 0;accent-color:var(--accent,#8ba8ff)}
      .sdl-find-music-card{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
      .sdl-find-music-card h3{margin:0 0 5px}
      .sdl-find-music-card p{margin:0;color:var(--text-secondary,#aab2c1);font-size:12px;line-height:1.5}
      .sdl-enhance-offer{display:flex;flex-direction:column;gap:9px;margin-top:12px;padding:12px;border:1px solid rgba(150,165,190,.22);border-radius:10px;background:rgba(150,165,190,.055)}
      .sdl-enhance-offer p{margin:0;font-size:11px;line-height:1.5;color:var(--text-secondary,#aab2c1)}
      .sdl-find-music-card .sdl-launch-button{flex:0 0 auto}
      @media(max-width:560px){.sdl-find-music-card .sdl-launch-button{width:100%;justify-content:center}}
      .sdl-status{margin-top:15px;padding:11px 12px;border:1px solid rgba(150,165,190,.2);border-radius:10px;background:rgba(150,165,190,.07);font-size:12px;line-height:1.5;overflow-wrap:anywhere}
      .sdl-status[data-kind="success"]{border-color:rgba(77,190,132,.32)}
      .sdl-status[data-kind="warning"]{border-color:rgba(232,177,67,.35)}
      .sdl-status[data-kind="error"]{border-color:rgba(230,97,97,.4)}
      .sdl-setup{margin-top:12px;padding:14px;border:1px solid rgba(232,177,67,.25);border-radius:10px;background:rgba(232,177,67,.06);font-size:12px;line-height:1.5}
      .sdl-setup-title,.sdl-complete-title{font-weight:750;margin-bottom:6px}
      .sdl-setup p,.sdl-complete p{margin:6px 0 10px;color:var(--text-secondary,#bac2d0)}
      .sdl-setup code{display:block;padding:10px;border-radius:8px;overflow-wrap:anywhere;background:rgba(0,0,0,.2);font-size:11px;line-height:1.8}
      .sdl-setup a{display:inline-block;margin:5px 12px 0 0;color:var(--accent,#9bb5ff)}
      .sdl-log{max-height:155px;overflow:auto;margin-top:12px;padding:9px 11px;border-radius:9px;background:rgba(0,0,0,.22);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;line-height:1.55;color:#c8d0df;overflow-wrap:anywhere}
      .sdl-log:empty{display:none}.sdl-log-line+.sdl-log-line{margin-top:3px}
      .sdl-complete{margin-top:12px;padding:13px;border:1px solid rgba(77,190,132,.28);border-radius:10px;background:rgba(77,190,132,.06);font-size:12px;line-height:1.5;overflow-wrap:anywhere}
      .sdl-actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:20px}
      .sdl-actions-secondary{justify-content:flex-start;margin-top:12px}
      .sdl-button{min-height:37px;padding:8px 13px;border:1px solid transparent;border-radius:9px;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
      .sdl-button:disabled{opacity:.5;cursor:not-allowed}.sdl-primary-button{color:#fff;background:var(--accent,#4569c9)}
      .sdl-secondary-button{color:inherit;background:rgba(150,165,190,.09);border-color:rgba(150,165,190,.22)}
      .sdl-button[hidden],.sdl-setup[hidden],.sdl-complete[hidden]{display:none!important}
      @media(max-width:560px){.sdl-overlay{padding:10px}.sdl-dialog{padding:17px;border-radius:14px}.sdl-header h2{font-size:21px}.sdl-actions{justify-content:stretch}.sdl-actions .sdl-button{flex:1 1 125px}}
    `;
    document.head.appendChild(style);
  }

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function appendLog(message) {
    if (!overlay) return;
    const log = overlay.querySelector('#sleeveSpotdlLog');
    if (!log || !message) return;
    const line = String(message).trim();
    if (!line) return;
    const row = make('div', 'sdl-log-line', line.slice(0, 280));
    log.appendChild(row);
    while (log.children.length > 7) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
  }

  function setStatus(message, kind = 'normal') {
    if (!overlay) return;
    const status = overlay.querySelector('#sleeveSpotdlStatus');
    if (!status) return;
    status.textContent = message;
    status.dataset.kind = kind;
  }

  function setBusy(busy) {
    running = busy;
    if (!overlay) return;
    const start = overlay.querySelector('#sleeveSpotdlStart');
    const cancel = overlay.querySelector('#sleeveSpotdlCancel');
    const input = overlay.querySelector('#sleeveSpotdlUrl');
    const format = overlay.querySelector('#sleeveSpotdlFormat');
    const rights = overlay.querySelector('#sleeveSpotdlRights');
    if (start) start.disabled = busy || !spotdlAvailable || !rightsConfirmed;
    if (cancel) cancel.hidden = !busy;
    if (input) input.disabled = busy;
    if (format) format.disabled = busy;
    if (rights) rights.disabled = busy;
    if (start) start.textContent = busy ? 'Downloading…' : 'Download';
  }

  function closeDialog() {
    if (running || enhancing) return;
    if (typeof stopProgressListener === 'function') stopProgressListener();
    stopProgressListener = null;
    if (overlay) overlay.remove();
    overlay = null;
  }

  let addUiAttempts = 0;
  function addUI() {
    if (document.getElementById('sleeveSpotdlButton')) return;
    const content = document.querySelector('#sleeveFindMusicOverlay .find-music-content');
    if (!content) {
      if (addUiAttempts++ < 30) setTimeout(addUI, 100);
      else console.warn('[Sleeve spotDL] Find Music content was not available; downloader UI was not attached.');
      return;
    }

    const section = make('section', 'find-music-card sdl-find-music-card');
    section.innerHTML = `
      <div class="sdl-find-music-copy">
        <h3>Spotify link downloader</h3>
        <p>Download a track, album, or playlist into Sleeve Downloads. Choose a format and optionally create normalized copies after download.</p>
      </div>
      <button id="sleeveSpotdlButton" class="find-music-primary sdl-launch-button" type="button">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5v14l11-7z"/><path d="M3 4v16"/></svg>
        <span>Download from Spotify link</span>
      </button>`;
    content.appendChild(section);
    section.querySelector('#sleeveSpotdlButton').addEventListener('click', openDialog);
  }

  function openDialog(options = {}) {
    if (overlay) return;
    rightsConfirmed = false;
    spotdlAvailable = false;
    installStyles();
    overlay = make('div', 'sdl-overlay');
    overlay.id = 'sleeveSpotdlOverlay';
    overlay.innerHTML = `
      <section class="sdl-dialog" role="dialog" aria-modal="true" aria-labelledby="sleeveSpotdlTitle">
        <header class="sdl-header">
          <div><div class="sdl-eyebrow">SLEEVE DOWNLOADS</div><h2 id="sleeveSpotdlTitle">Download music</h2></div>
          <button class="sdl-icon-button" id="sleeveSpotdlClose" type="button" aria-label="Close dialog">×</button>
        </header>
        <p class="sdl-description">Paste a Spotify track, album, or playlist link. spotDL looks for a matching audio source and saves the result to your local music folder.</p>
        <label class="sdl-label" for="sleeveSpotdlUrl">Spotify link</label>
        <input id="sleeveSpotdlUrl" class="sdl-url-input" type="url" inputmode="url" autocomplete="url" placeholder="https://open.spotify.com/track/…">
        <label class="sdl-label" for="sleeveSpotdlFormat">Output format</label>
        <select id="sleeveSpotdlFormat" class="sdl-format-select">
          <option value="m4a" selected>M4A — recommended, skip unnecessary conversion</option>
          <option value="opus">Opus — efficient, skip unnecessary conversion</option>
          <option value="mp3">MP3 — broad compatibility</option>
        </select>
        <div class="sdl-helper">M4A and Opus use spotDL’s bitrate-disable option to skip an extra conversion where supported. The output format cannot restore quality missing from the source.</div>
        <div class="sdl-quality-note"><strong>Quality note:</strong> changing the output format cannot improve a low-quality source. spotDL documents a typical 128 kbps ceiling for standard sources; its documented YouTube Music Premium route can reach up to 256 kbps M4A when properly configured. The format name alone does not guarantee a particular bitrate.</div>
        <div id="sleeveSpotdlArtistContext" class="sdl-artist-context" hidden>
          <strong id="sleeveSpotdlArtistName"></strong>
          <p>Choose the correct artist or track on Spotify, then copy its actual Spotify page URL into the field above. Search-result URLs are not download links.</p>
          <button id="sleeveSpotdlOpenArtistSearch" class="sdl-button sdl-secondary-button" type="button">Open Spotify artist search</button>
        </div>
        <label class="sdl-rights-confirm"><input id="sleeveSpotdlRights" type="checkbox"><span>I confirm that I own this recording or have permission to download it, and that my use complies with the source terms and applicable law.</span></label>
        <div id="sleeveSpotdlStatus" class="sdl-status" role="status" aria-live="polite">Checking spotDL installation…</div>
        <div id="sleeveSpotdlSetup" class="sdl-setup" hidden>
          <div class="sdl-setup-title">spotDL is not detected</div>
          <p>Install Python if needed, then run these commands in PowerShell:</p>
          <code>python -m pip install --user --upgrade spotdl<br>python -m spotdl --download-ffmpeg<br>python -m spotdl --download-deno</code>
          <p>If <code>python</code> is not recognized but <code>py</code> works, replace <code>python</code> with <code>py</code>. Close and reopen Sleeve after setup.</p>
          <a href="https://www.python.org/downloads/windows/" target="_blank" rel="noreferrer">Python for Windows</a>
          <a href="https://spotdl.github.io/spotify-downloader/installation/" target="_blank" rel="noreferrer">Official installation guide</a>
        </div>
        <div id="sleeveSpotdlLog" class="sdl-log" aria-label="Download output" aria-live="polite"></div>
        <div id="sleeveSpotdlComplete" class="sdl-complete" hidden>
          <div class="sdl-complete-title">Download finished</div>
          <p id="sleeveSpotdlCompleteText"></p>
          <div id="sleeveSpotdlEnhanceOffer" class="sdl-enhance-offer" hidden>
            <strong>Create enhanced copies?</strong>
            <p>FFmpeg can apply loudness normalization and peak limiting. This creates separate files in the Enhanced folder; your original downloads stay untouched.</p>
            <button id="sleeveSpotdlEnhanceButton" class="sdl-button sdl-primary-button" type="button">Create enhanced copies</button>
          </div>
          <div class="sdl-actions sdl-actions-secondary">
            <button id="sleeveSpotdlOpenFolder" class="sdl-button sdl-secondary-button" type="button">Open download folder</button>
            <button id="sleeveSpotdlImport" class="sdl-button sdl-secondary-button" type="button">Import into Sleeve</button>
          </div>
        </div>
        <footer class="sdl-actions">
          <button id="sleeveSpotdlCancel" class="sdl-button sdl-secondary-button" type="button" hidden>Cancel download</button>
          <button id="sleeveSpotdlDone" class="sdl-button sdl-secondary-button" type="button">Close</button>
          <button id="sleeveSpotdlStart" class="sdl-button sdl-primary-button" type="button" disabled>Download</button>
        </footer>
      </section>`;
    document.body.appendChild(overlay);

    const rightsCheckbox = overlay.querySelector('#sleeveSpotdlRights');
    const startButton = overlay.querySelector('#sleeveSpotdlStart');
    rightsCheckbox.addEventListener('change', () => {
      rightsConfirmed = rightsCheckbox.checked === true;
      if (startButton) startButton.disabled = running || !spotdlAvailable || !rightsConfirmed;
    });

    const artistContext = overlay.querySelector('#sleeveSpotdlArtistContext');
    const artistName = String(options && options.artistName || '').trim().slice(0, 200);
    const artistSearchUrl = String(options && options.artistSearchUrl || '').trim();
    if (artistName && window.SleeveSpotifyLinks && window.SleeveSpotifyLinks.isSpotifySearchUrl(artistSearchUrl)) {
      artistContext.hidden = false;
      overlay.querySelector('#sleeveSpotdlArtistName').textContent = `Discovered artist: ${artistName}`;
      overlay.querySelector('#sleeveSpotdlOpenArtistSearch').addEventListener('click', async () => {
        try {
          if (!API || typeof API.findMusicOpenUrl !== 'function') throw new Error('Spotify link opening is unavailable.');
          await API.findMusicOpenUrl(artistSearchUrl);
        } catch (error) {
          setStatus(error && error.message ? error.message : 'Could not open Spotify artist search.', 'error');
        }
      });
    }

    overlay.querySelector('#sleeveSpotdlClose').addEventListener('click', closeDialog);
    overlay.querySelector('#sleeveSpotdlDone').addEventListener('click', closeDialog);
    overlay.addEventListener('click', (event) => { if (event.target === overlay && !enhancing) closeDialog(); });
    overlay.querySelector('#sleeveSpotdlStart').addEventListener('click', startDownload);
    overlay.querySelector('#sleeveSpotdlUrl').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !running) startDownload();
      if (event.key === 'Escape' && !running) closeDialog();
    });
    overlay.querySelector('#sleeveSpotdlCancel').addEventListener('click', cancelDownload);
    overlay.querySelector('#sleeveSpotdlOpenFolder').addEventListener('click', openDownloadFolder);
    overlay.querySelector('#sleeveSpotdlEnhanceButton').addEventListener('click', enhanceDownloadedCopies);
    overlay.querySelector('#sleeveSpotdlImport').addEventListener('click', () => {
      closeDialog();
      const picker = document.getElementById('addFolderBtn');
      if (picker) picker.click();
    });

    if (API && typeof API.onSpotdlProgress === 'function') {
      stopProgressListener = API.onSpotdlProgress((payload) => {
        if (!payload) return;
        if (payload.message) appendLog(payload.message);
        if (payload.status === 'running') setStatus('Working… downloader output appears below.');
        if (payload.status === 'enhancing') setStatus(payload.message || 'Creating enhanced copies. Original downloads remain untouched.');
        if (payload.status === 'cancelling') setStatus('Cancellation requested…');
        if (payload.status === 'cancelled') {
          setBusy(false);
          setStatus('Download cancelled.', 'warning');
        }
        if (payload.status === 'done') {
          setBusy(false);
          enhancing = false;
          lastDownloadDir = payload.downloadDir || lastDownloadDir;
          const complete = overlay && overlay.querySelector('#sleeveSpotdlComplete');
          if (complete) complete.hidden = false;
          const completeText = overlay && overlay.querySelector('#sleeveSpotdlCompleteText');
          const selectedFormat = overlay && overlay.querySelector('#sleeveSpotdlFormat')?.value;
          const offer = overlay && overlay.querySelector('#sleeveSpotdlEnhanceOffer');
          const enhanceButton = overlay && overlay.querySelector('#sleeveSpotdlEnhanceButton');
          if (offer) offer.hidden = !payload.enhancementAvailable;
          if (enhanceButton) { enhanceButton.disabled = false; enhanceButton.textContent = 'Create enhanced copies'; }
          if (completeText) {
            const countText = Number(payload.newFileCount) === 1 ? '1 new audio file' : `${Number(payload.newFileCount) || 0} new audio files`;
            const offerText = payload.enhancementAvailable ? ` Found ${countText}. You can optionally create enhanced copies below.` : ' No new audio files were detected for enhancement.';
            completeText.textContent = `Files are saved in ${lastDownloadDir || 'your Sleeve Downloads folder'}. Output format selected: ${(FORMAT_LABELS[selectedFormat] || selectedFormat || 'default')}.${offerText} Use “Import into Sleeve” to select the download folder in Sleeve’s existing import flow.`;
          }
          setStatus('Download completed. You can now choose whether to create separate enhanced copies.', 'success');
        }
        if (payload.status === 'enhancing') {
          enhancing = true;
          const button = overlay && overlay.querySelector('#sleeveSpotdlEnhanceButton');
          if (button) { button.disabled = true; button.textContent = 'Enhancing…'; }
          setStatus(payload.message || 'Creating separate enhanced copies…');
        }
        if (payload.status === 'enhance-done') {
          enhancing = false;
          const offer = overlay && overlay.querySelector('#sleeveSpotdlEnhanceOffer');
          const button = overlay && overlay.querySelector('#sleeveSpotdlEnhanceButton');
          if (offer) offer.hidden = true;
          if (button) { button.disabled = false; button.textContent = 'Create enhanced copies'; }
          setStatus(`Created ${payload.enhancedCount || 0} enhanced copy/copies. Original downloads remain unchanged.`, 'success');
          const completeText = overlay && overlay.querySelector('#sleeveSpotdlCompleteText');
          if (completeText) completeText.textContent += ` Created ${payload.enhancedCount || 0} separate enhanced copy/copies in the Enhanced subfolder.`;
        }
        if (payload.status === 'enhance-error') {
          enhancing = false;
          const button = overlay && overlay.querySelector('#sleeveSpotdlEnhanceButton');
          if (button) { button.disabled = false; button.textContent = 'Try enhanced copies again'; }
          setStatus(payload.message || 'Could not create enhanced copies. Original downloads remain unchanged.', 'warning');
        }
        if (payload.status === 'error') {
          setBusy(false);
          setStatus(payload.message || 'The download failed. See the output below.', 'error');
        }
      });
    }

    overlay.querySelector('#sleeveSpotdlUrl').focus();
    checkInstallation();
  }

  async function checkInstallation() {
    if (!API || typeof API.checkSpotdl !== 'function') {
      setStatus('Sleeve’s spotDL bridge is not installed. Apply the Sleeve audio-quality update from the project folder.', 'error');
      const start = overlay && overlay.querySelector('#sleeveSpotdlStart');
      if (start) start.disabled = true;
      return;
    }
    try {
      const result = await API.checkSpotdl();
      if (!overlay) return;
      lastDownloadDir = result.downloadDir || '';
      spotdlAvailable = result.available === true;
      if (spotdlAvailable) {
        const start = overlay.querySelector('#sleeveSpotdlStart');
        if (start) start.disabled = !rightsConfirmed;
        setStatus(`spotDL is ready${result.version ? ` (${result.version})` : ''}. Downloads are saved to: ${lastDownloadDir}`, 'success');
      } else {
        spotdlAvailable = false;
        setStatus(`spotDL was not found. Downloads are saved to: ${lastDownloadDir}`, 'warning');
        overlay.querySelector('#sleeveSpotdlSetup').hidden = false;
        overlay.querySelector('#sleeveSpotdlStart').disabled = true;
      }
    } catch (error) {
      setStatus(error && error.message ? error.message : 'Could not check the spotDL installation.', 'error');
    }
  }

  function isAllowedSpotifyLink(value) {
    return Boolean(window.SleeveSpotifyLinks &&
      typeof window.SleeveSpotifyLinks.isSpotifyContentUrl === 'function' &&
      window.SleeveSpotifyLinks.isSpotifyContentUrl(value));
  }

  async function startDownload() {
    if (running || !overlay) return;
    if (!rightsConfirmed) {
      setStatus('Confirm that you have the rights or permission to download this recording before continuing.', 'warning');
      return;
    }
    const input = overlay.querySelector('#sleeveSpotdlUrl');
    const formatControl = overlay.querySelector('#sleeveSpotdlFormat');
    const url = input.value.trim();
    const format = formatControl ? formatControl.value : 'm4a';
    if (!isAllowedSpotifyLink(url)) {
      setStatus('Paste a valid HTTPS Spotify track, album, playlist, or artist link.', 'error');
      input.focus();
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(FORMAT_LABELS, format)) {
      setStatus('Choose a supported output format.', 'error');
      return;
    }
    if (!API || typeof API.startSpotdlDownload !== 'function') {
      setStatus('The spotDL bridge is missing. Apply the Sleeve audio-quality update from the project folder.', 'error');
      return;
    }
    overlay.querySelector('#sleeveSpotdlSetup').hidden = true;
    overlay.querySelector('#sleeveSpotdlComplete').hidden = true;
    overlay.querySelector('#sleeveSpotdlLog').replaceChildren();
    setBusy(true);
    setStatus(`Starting spotDL using ${format.toUpperCase()} output…`);
    try {
      const result = await API.startSpotdlDownload(url, { format });
      if (!overlay) return;
      if (!result || !result.ok) {
        setBusy(false);
        if (result && result.cancelled) setStatus('Download cancelled.', 'warning');
        else setStatus((result && result.error) || 'Could not start the download.', 'error');
      }
    } catch (error) {
      setBusy(false);
      setStatus(error && error.message ? error.message : 'The download failed to start.', 'error');
    }
  }

  async function enhanceDownloadedCopies() {
    if (running || enhancing || !overlay || !API || typeof API.enhanceSpotdlDownload !== 'function') return;
    enhancing = true;
    const button = overlay.querySelector('#sleeveSpotdlEnhanceButton');
    if (button) { button.disabled = true; button.textContent = 'Enhancing…'; }
    setStatus('Starting FFmpeg enhancement. The original downloaded files will not be changed.');
    try {
      const result = await API.enhanceSpotdlDownload();
      if (!result || !result.ok) {
        enhancing = false;
        if (button) { button.disabled = false; button.textContent = 'Try enhanced copies again'; }
        setStatus((result && result.error) || 'Could not create enhanced copies. Originals are unchanged.', 'warning');
      }
    } catch (error) {
      enhancing = false;
      if (button) { button.disabled = false; button.textContent = 'Try enhanced copies again'; }
      setStatus(error && error.message ? error.message : 'Enhancement failed. Original downloads are unchanged.', 'warning');
    }
  }

  async function cancelDownload() {
    if (!running || !API || typeof API.cancelSpotdlDownload !== 'function') return;
    try {
      const result = await API.cancelSpotdlDownload();
      setStatus(result && result.ok ? 'Cancellation requested…' : ((result && result.error) || 'No active download.'), 'warning');
    } catch (error) {
      setStatus(error && error.message ? error.message : 'Could not cancel the download.', 'error');
    }
  }

  async function openDownloadFolder() {
    if (!API || typeof API.openSpotdlFolder !== 'function') return;
    try {
      const result = await API.openSpotdlFolder();
      if (!result || !result.ok) setStatus((result && result.error) || 'Could not open the download folder.', 'error');
    } catch (error) {
      setStatus(error && error.message ? error.message : 'Could not open the download folder.', 'error');
    }
  }

  window.SleeveSpotdl = Object.freeze({ openDialog });

  installStyles();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addUI, { once: true });
  else addUI();
})();
