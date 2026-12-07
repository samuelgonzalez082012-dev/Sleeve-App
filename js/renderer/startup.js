/*
 * App start, shared state and the stem mixer.
 *
 * - Mini player window start-up
 * - Shared playback state
 * - Stem (separated instrument) playback
 */

/**
 * This file is loaded via the <script> tag in the html/index.html file and will
 * be executed in the renderer process for that window. No Node.js APIs are
 * available in this process because `nodeIntegration` is turned off and
 * `contextIsolation` is turned on. Use the contextBridge API in `preload.js`
 * to expose Node.js functionality from the main process.
 */

() => {}
const MINI_STATE_KEY = 'sleeveMiniPlayerState';
const isMiniPlayerWindow = new URLSearchParams(window.location.search).get('mini') === '1';

function readMiniState(){
  try {
    const raw = localStorage.getItem(MINI_STATE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function writeMiniState(state){
  try { localStorage.setItem(MINI_STATE_KEY, JSON.stringify(state)); } catch (e) {}
}

if (isMiniPlayerWindow) {
  const state = readMiniState();

  // Builds the mini player's artist line and a secondary album/year/genre
  // line from whatever metadata the current track has, falling back to
  // the file kind (Audio/Video/FLAC) when no artist tag is present.
  function subAndMeta(s, fallback){
    const subtitleText = s.artist ? s.artist
      : (s.kind ? (s.kind === 'video' ? 'Video' : (s.kind === 'flac' ? 'FLAC audio' : 'Audio')) : fallback);
    const metaParts = [];
    if (s.album) metaParts.push(s.album);
    if (s.year) metaParts.push(String(s.year));
    if (s.genre) metaParts.push(s.genre);
    return { subtitleText, metaText: metaParts.join(' \u2022 ') };
  }

  const art = state.thumbUrl || '';
  const title = state.title || 'Nothing playing';
  const { subtitleText: sub, metaText } = subAndMeta(state, 'Nothing playing');
  const progress = state.duration ? Math.min(100, ((state.currentTime || 0) / state.duration) * 100) : 0;
  document.body.innerHTML = `
    <style>
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 100%; height: 100%; font-family: Inter, system-ui, sans-serif; background: #0a0a0d; color: #f4f7fb; }
      body { display: flex; align-items: center; justify-content: center; }
      .mini-shell {
        position: relative; width: 100vw; height: 100vh; overflow: hidden;
        background: radial-gradient(circle at top, rgba(255,255,255,0.06), transparent 35%), #0b0c0f;
        display: flex; align-items: center; justify-content: center;
      }
      .mini-panel {
        position: absolute; left: 0; top: 0; bottom: 0; width: 190px; background: rgba(9,10,12,0.82); border-right: 1px solid rgba(255,255,255,0.08);
        backdrop-filter: blur(14px); display: flex; flex-direction: column; padding: 14px 10px 12px; transition: transform 0.2s ease, opacity 0.2s ease;
        z-index: 3;
      }
      .mini-panel.collapsed { transform: translateX(-168px); opacity: 0.9; }
      .mini-panel-header {
        display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; padding: 0 4px; color: rgba(255,255,255,0.8);
      }
      .mini-panel-title { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; }
      .mini-panel-tabs { display: flex; gap: 6px; }
      .mini-tab-btn {
        border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); color: rgba(255,255,255,0.6);
        border-radius: 7px; padding: 5px 10px; font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase;
        cursor: pointer; transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
      }
      .mini-tab-btn:hover { color: rgba(255,255,255,0.85); }
      .mini-tab-btn.active { background: rgba(255,255,255,0.14); color: #fff; border-color: rgba(255,255,255,0.22); }
      .mini-panel-breadcrumb {
        display: flex; align-items: center; gap: 6px; padding: 0 4px 10px; font-size: 11px; color: rgba(255,255,255,0.55);
        white-space: nowrap; overflow: hidden;
      }
      .mini-panel-breadcrumb button {
        appearance: none; border: none; background: none; color: rgba(255,255,255,0.75); font-size: 11px; font-weight: 600;
        cursor: pointer; padding: 0; flex-shrink: 0;
      }
      .mini-panel-breadcrumb button:hover { color: #fff; }
      .mini-panel-breadcrumb span { overflow: hidden; text-overflow: ellipsis; }
      .mini-panel-empty { color: rgba(255,255,255,0.55); font-size: 11px; padding: 10px 8px; }
      .mini-panel-toggle { border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.8); border-radius: 8px; width: 24px; height: 24px; cursor: pointer; }
      .mini-playlist-list { display: flex; flex-direction: column; gap: 8px; overflow: auto; padding-right: 2px; }
      .mini-playlist-btn {
        width: 100%; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); color: rgba(255,255,255,0.82); border-radius: 10px;
        padding: 9px 10px; text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 4px; transition: border-color 0.12s ease, background 0.12s ease, transform 0.12s ease;
      }
      .mini-playlist-btn:hover { background: rgba(255,255,255,0.06); }
      .mini-playlist-btn.active { border-color: rgba(255,255,255,0.28); background: rgba(255,255,255,0.09); }
      .mini-playlist-name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .mini-playlist-meta { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255,255,255,0.56); }
      .mini-card {
        position: relative; width: min(100vw, 420px); height: min(100vh, 760px); max-height: 100vh; margin-left: 0;
        border-radius: 22px; overflow: hidden; background: linear-gradient(180deg, rgba(25,25,30,0.98), rgba(9,10,12,0.98));
        box-shadow: 0 24px 70px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(255,255,255,0.06);
        border: 1px solid rgba(255,255,255,0.08);
        display: flex; flex-direction: column;
      }
      .mini-shell.expanded-panel .mini-card { margin-left: 0; }
      .mini-shell:not(.expanded-panel) .mini-card { margin-left: 0; }
      .mini-art-wrap {
        position: relative; flex: 1; min-height: 0; background: #121417;
      }
      .mini-art {
        position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: saturate(1.2) contrast(1.05);
        display: block;
      }
      .mini-art::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0.16), rgba(0,0,0,0.62)); }
      .mini-overlay {
        position: absolute; inset: auto 0 0 0; padding: 18px 18px 14px; background: linear-gradient(180deg, transparent, rgba(4,5,6,0.78) 42%, rgba(4,5,6,0.92));
      }
      .mini-title {
        font-size: clamp(28px, 5vw, 40px); line-height: 0.92; margin: 0; font-weight: 800; letter-spacing: -0.05em;
        font-family: Georgia, 'Times New Roman', serif; color: #f6f7fb; text-shadow: 0 4px 14px rgba(0,0,0,0.45);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .mini-sub {
        margin-top: 8px; display: flex; align-items: center; gap: 8px; font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(255,255,255,0.72);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .mini-sub .dot { width: 4px; height: 4px; border-radius: 50%; background: rgba(255,255,255,0.7); }
      .mini-meta {
        margin-top: 4px; font-size: 11px; letter-spacing: 0.05em; color: rgba(255,255,255,0.52);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .mini-controls {
        display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px 18px; background: rgba(10,10,12,0.92);
      }
      .mini-left, .mini-right { display: flex; align-items: center; gap: 12px; }
      .mini-btn {
        appearance: none; border: none; background: rgba(255,255,255,0.1); color: white; width: 32px; height: 32px; border-radius: 50%;
        display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: transform 0.12s ease, background 0.12s ease;
      }
      .mini-btn:hover { background: rgba(255,255,255,0.18); }
      .mini-btn:active { transform: scale(0.94); }
      .mini-btn svg { width: 16px; height: 16px; }
      .mini-btn.primary { width: 42px; height: 42px; background: #f7f7fb; color: #0c0d0f; }
      .mini-btn.primary:hover { background: #ffffff; }
      .mini-volume {
        width: 100px; accent-color: #efefef; transform: translateY(1px);
      }
      .mini-progress {
        position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,0.18);
      }
      .mini-progress-fill {
        height: 100%; width: ${Math.max(0, Math.min(100, progress))}%; background: linear-gradient(90deg, #c8ced9, #ffffff);
      }
    </style>
    <div class="mini-shell" id="miniShell">
      <aside class="mini-panel" id="miniPanel">
        <div class="mini-panel-header">
          <div class="mini-panel-tabs">
            <button class="mini-tab-btn" id="miniTabPlaylists" type="button">Playlists</button>
            <button class="mini-tab-btn" id="miniTabArtists" type="button">Artists</button>
          </div>
          <button class="mini-panel-toggle" id="miniPanelToggle" type="button" aria-label="Toggle playlist panel">‹</button>
        </div>
        <div class="mini-panel-breadcrumb" id="miniBreadcrumb" style="display:none;"></div>
        <div class="mini-playlist-list" id="miniPlaylistList"></div>
      </aside>
      <div class="mini-card">
        <div class="mini-art-wrap">
          ${art ? `<img class="mini-art" src="${art}" alt="${title}">` : `<div class="mini-art" style="background:linear-gradient(135deg,#20232a,#0c0d0f); display:flex; align-items:center; justify-content:center; font-size:52px; font-weight:700; color:rgba(255,255,255,0.82);">♪</div>`}
          <div class="mini-overlay">
            <h1 class="mini-title">${title}</h1>
            <div class="mini-sub"><span>${sub}</span><span class="dot"></span><span>${state.isPlaying ? 'Playing' : 'Paused'}</span></div>
            <div class="mini-meta" id="miniMeta" style="${metaText ? '' : 'display:none;'}">${metaText}</div>
          </div>
          <div class="mini-progress"><div class="mini-progress-fill"></div></div>
        </div>
        <div class="mini-controls">
          <div class="mini-left">
            <button class="mini-btn" type="button" id="miniPrevBtn" aria-label="Previous track">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zM20 6v12l-10-6z"/></svg>
            </button>
            <button class="mini-btn primary" type="button" id="miniPlayBtn" aria-label="Play or pause">
              <svg id="miniPlayIcon" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            </button>
            <button class="mini-btn" type="button" id="miniNextBtn" aria-label="Next track">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM4 6v12l10-6z"/></svg>
            </button>
          </div>
          <div class="mini-right">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px;opacity:0.8"><path d="M11 5 6 9H2v6h4l5 4zM19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 10 0 0 1 0 7.07"/></svg>
            <input class="mini-volume" id="miniVolume" type="range" min="0" max="1" step="0.01" value="${Math.max(0, Math.min(1, Number(state.volume || 1))) }">
          </div>
        </div>
      </div>
    </div>
  `;

  const playIcon = document.getElementById('miniPlayIcon');
  const miniPanel = document.getElementById('miniPanel');
  const miniList = document.getElementById('miniPlaylistList');
  const miniShell = document.getElementById('miniShell');
  const miniBreadcrumb = document.getElementById('miniBreadcrumb');
  const miniTabPlaylists = document.getElementById('miniTabPlaylists');
  const miniTabArtists = document.getElementById('miniTabArtists');

  function escapeHtmlMini(str){
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 'playlists' | 'artists' | 'albums' | 'songs'
  let miniPanelMode = 'playlists';
  let miniBrowseArtist = null;
  let miniBrowseAlbum = null;

  function miniPanelEmpty(text){
    const empty = document.createElement('div');
    empty.className = 'mini-panel-empty';
    empty.textContent = text;
    miniList.appendChild(empty);
  }

  const syncMiniPanel = () => {
    const opener = window.opener;
    if (!opener || opener.closed) return;
    const api = opener.__sleevePlayerApi;
    if (!api) return;

    miniTabPlaylists.classList.toggle('active', miniPanelMode === 'playlists');
    miniTabArtists.classList.toggle('active', miniPanelMode !== 'playlists');
    miniList.innerHTML = '';
    miniBreadcrumb.innerHTML = '';
    miniBreadcrumb.style.display = 'none';

    if (miniPanelMode === 'playlists'){
      const playlists = api.getPlaylists ? api.getPlaylists() : [];
      const activeId = api.getActivePlaylistId ? api.getActivePlaylistId() : null;
      if (!playlists.length){ miniPanelEmpty('No playlists yet'); return; }
      playlists.forEach(pl => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-playlist-btn' + (activeId === pl.id ? ' active' : '');
        btn.innerHTML = `
          <span class="mini-playlist-name">${escapeHtmlMini(pl.name)}</span>
          <span class="mini-playlist-meta">${pl.trackCount} tracks</span>
        `;
        btn.addEventListener('click', () => {
          if (api.activatePlaylist) api.activatePlaylist(pl.id);
        });
        miniList.appendChild(btn);
      });
      return;
    }

    if (miniPanelMode === 'artists'){
      const artists = api.getArtists ? api.getArtists() : [];
      if (!artists.length){ miniPanelEmpty('No artists found yet'); return; }
      artists.forEach(a => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-playlist-btn';
        btn.innerHTML = `
          <span class="mini-playlist-name">${escapeHtmlMini(a.name)}</span>
          <span class="mini-playlist-meta">${a.trackCount} tracks</span>
        `;
        btn.addEventListener('click', () => {
          miniBrowseArtist = a.name;
          miniPanelMode = 'albums';
          syncMiniPanel();
        });
        miniList.appendChild(btn);
      });
      return;
    }

    if (miniPanelMode === 'albums'){
      miniBreadcrumb.style.display = 'flex';
      miniBreadcrumb.innerHTML = `<button type="button" id="miniBackToArtists">&lsaquo; Artists</button><span>${escapeHtmlMini(miniBrowseArtist)}</span>`;
      document.getElementById('miniBackToArtists').addEventListener('click', () => {
        miniPanelMode = 'artists';
        syncMiniPanel();
      });
      const albums = api.getAlbumsForArtist ? api.getAlbumsForArtist(miniBrowseArtist) : [];
      if (!albums.length){ miniPanelEmpty('No albums found'); return; }
      albums.forEach(al => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-playlist-btn';
        btn.innerHTML = `
          <span class="mini-playlist-name">${escapeHtmlMini(al.name)}</span>
          <span class="mini-playlist-meta">${al.trackCount} tracks</span>
        `;
        btn.addEventListener('click', () => {
          miniBrowseAlbum = al.name;
          miniPanelMode = 'songs';
          syncMiniPanel();
        });
        miniList.appendChild(btn);
      });
      return;
    }

    if (miniPanelMode === 'songs'){
      miniBreadcrumb.style.display = 'flex';
      miniBreadcrumb.innerHTML = `<button type="button" id="miniBackToAlbums">&lsaquo; ${escapeHtmlMini(miniBrowseArtist)}</button><span>${escapeHtmlMini(miniBrowseAlbum)}</span>`;
      document.getElementById('miniBackToAlbums').addEventListener('click', () => {
        miniPanelMode = 'albums';
        syncMiniPanel();
      });
      const tracks = api.getAlbumTracks ? api.getAlbumTracks(miniBrowseArtist, miniBrowseAlbum) : [];
      const current = readMiniState();
      if (!tracks.length){ miniPanelEmpty('No tracks found'); return; }
      tracks.forEach(t => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-playlist-btn' + (current.id === t.id ? ' active' : '');
        btn.innerHTML = `<span class="mini-playlist-name">${t.trackNum ? escapeHtmlMini(t.trackNum) + '. ' : ''}${escapeHtmlMini(t.title)}</span>`;
        btn.addEventListener('click', () => {
          if (api.playAlbumTrack) api.playAlbumTrack(miniBrowseArtist, miniBrowseAlbum, t.id, true);
        });
        miniList.appendChild(btn);
      });
    }
  };

  miniTabPlaylists.addEventListener('click', () => {
    miniPanelMode = 'playlists';
    syncMiniPanel();
  });
  miniTabArtists.addEventListener('click', () => {
    miniPanelMode = 'artists';
    miniBrowseArtist = null;
    miniBrowseAlbum = null;
    syncMiniPanel();
  });

  const updateMiniWindow = () => {
    const current = readMiniState();
    const titleText = current.title || 'Nothing playing';
    const { subtitleText, metaText } = subAndMeta(current, 'No track');
    const artUrl = current.thumbUrl || '';
    const progress = current.duration ? Math.min(100, ((current.currentTime || 0) / current.duration) * 100) : 0;
    document.querySelector('.mini-title').textContent = titleText;
    document.querySelector('.mini-sub').innerHTML = `<span>${subtitleText}</span><span class="dot"></span><span>${current.isPlaying ? 'Playing' : 'Paused'}</span>`;
    const metaNode = document.getElementById('miniMeta');
    if (metaNode){
      metaNode.textContent = metaText;
      metaNode.style.display = metaText ? '' : 'none';
    }
    const artNode = document.querySelector('.mini-art');
    if (artUrl) {
      artNode.src = artUrl;
      artNode.style.background = 'transparent';
    } else {
      artNode.src = '';
      artNode.style.background = 'linear-gradient(135deg,#20232a,#0c0d0f)';
      artNode.textContent = '♪';
    }
    document.querySelector('.mini-progress-fill').style.width = `${progress}%`;
    const iconPath = current.isPlaying ? '<path d="M7 5h3v14H7zm7 0h3v14h-3z"/>' : '<path d="M8 5v14l11-7z"/>';
    if (playIcon) playIcon.innerHTML = iconPath;
    const volumeInput = document.getElementById('miniVolume');
    if (volumeInput) volumeInput.value = String(Math.max(0, Math.min(1, Number(current.volume || 1))));
    syncMiniPanel();
  };

  const emit = (action, value) => {
    const opener = window.opener;
    if (opener && !opener.closed) {
      opener.postMessage({ source: 'sleeve-mini-player', action, value }, window.location.origin);
    }
  };

  document.getElementById('miniPlayBtn').addEventListener('click', () => emit('togglePlay'));
  document.getElementById('miniPrevBtn').addEventListener('click', () => emit('prev'));
  document.getElementById('miniNextBtn').addEventListener('click', () => emit('next'));
  document.getElementById('miniVolume').addEventListener('input', (e) => emit('volume', Number(e.target.value)));
  document.getElementById('miniPanelToggle').addEventListener('click', () => {
    const collapsed = miniPanel.classList.toggle('collapsed');
    miniShell.classList.toggle('expanded-panel', !collapsed);
    const toggle = document.getElementById('miniPanelToggle');
    toggle.textContent = collapsed ? '›' : '‹';
  });
  window.addEventListener('storage', updateMiniWindow);
  window.addEventListener('message', (event) => {
    if (event.data && event.data.source === 'sleeve-main-player') updateMiniWindow();
  });
  updateMiniWindow();
}

const mediaEl = document.getElementById('mediaEl');
mediaEl.volume = 1;

// Shared playback telemetry keeps per-play history consistent across the
// HTMLMediaElement, FLAC/WASM decoder, and synchronized stem audio elements.
function emitPlaybackProgress(currentTime, playing, reset = false){
  const track = typeof currentIndex === 'number' && currentIndex >= 0
    ? playlist[currentIndex]
    : null;
  if (!track) return;
  window.dispatchEvent(new CustomEvent('sleeve-playback-progress', {
    detail: {
      trackId: track.id,
      currentTime: Number(currentTime) || 0,
      playing: Boolean(playing),
      reset: Boolean(reset)
    }
  }));
}

function emitPlaybackCompleted(duration){
  const track = typeof currentIndex === 'number' && currentIndex >= 0
    ? playlist[currentIndex]
    : null;
  if (!track) return;
  window.dispatchEvent(new CustomEvent('sleeve-playback-completed', {
    detail: { trackId: track.id, duration: Number(duration) || 0 }
  }));
}

  let playlist = []; // { id, file, url, title, kind, error, loading, wasmBuffer }
  let currentIndex = -1;
  let activeQueueIds = null; // array of track ids defining the current playback order, or null = whole library
  let queueIds = []; // the "context" queue — auto-derived from whatever playlist/album/group you're playing from; replaced whenever you click a track in a different context
  let manualQueueIds = []; // the "Up Next" queue — tracks explicitly added via "Add to queue"; survives context changes until actually played
  let shuffleEnabled = false;
  let repeatMode = 'off'; // off | all | one
  let nextId = 1;
  let currentSpeed = 1;
  let seeking = false;
  let currentEngine = 'media';
  let pendingAutoplayId = null;
  let pendingPlaybackRestore = null;
// ---------- Demucs stem playback ----------

let stemMode = false;

const stemAudio = {
  drums: new Audio(),
  vocals: new Audio(),
  bass: new Audio(),
  guitar: new Audio(),
  piano: new Audio(),
  other: new Audio()
};

const stemSourceNodes = {
  drums: null,
  vocals: null,
  bass: null,
  guitar: null,
  piano: null,
  other: null
};

// Native <audio>.volume is spec-capped at 1.0, so boosting a stem above
// 100% has to happen via a Web Audio GainNode (gain.value has no upper
// cap) sitting between each stem's source node and the rest of the graph.
const stemGainNodes = {
  drums: null,
  vocals: null,
  bass: null,
  guitar: null,
  piano: null,
  other: null
};

const stemPresetCore = window.SleeveStemPresets;
const STEM_VOLUME_MAX = stemPresetCore.STEM_VOLUME_MAX;

const stemVolumes = stemPresetCore.normalizeVolumes(stemPresetCore.ORIGINAL);
const stemMuted = { drums: false, vocals: false, bass: false, guitar: false, piano: false, other: false };
let soloStemName = null;
let stemMixTrack = null;
let stemCustomPresets = [];
let stemPresetsLoaded = false;
let stemPresetLoadPromise = null;
let selectedStemPresetId = 'original';

function stemPathToUrl(filePath) {
  if (!filePath) return '';

  // Windows absolute path -> file:/// URL
  if (/^[A-Za-z]:[\\/]/.test(filePath)) {
    return encodeURI(
      'file:///' + filePath.replace(/\\/g, '/')
    ).replace(/#/g, '%23');
  }

  return filePath;
}

function ensureStemAudioGraph() {
  const ctx = getCtx();
  ensureEqFilters(ctx);

  const first = eqFilters[0]?.node || gainNode;

  Object.keys(stemAudio).forEach((name) => {
    if (!stemSourceNodes[name]) {
      try {
        stemSourceNodes[name] =
          ctx.createMediaElementSource(stemAudio[name]);

        stemGainNodes[name] = ctx.createGain();
        stemGainNodes[name].gain.value = stemVolumes[name];

        stemSourceNodes[name].connect(stemGainNodes[name]);
        stemGainNodes[name].connect(first);
      } catch (err) {
        console.warn(
          `[Sleeve] Could not connect ${name} stem:`,
          err
        );
      }
    }
  });
}

function stopStemPlayback() {
  Object.values(stemAudio).forEach((audio) => {
    try {
      audio.pause();
      audio.currentTime = 0;
      audio.removeAttribute('src');
      audio.load();
    } catch (e) {}
  });

  // Note: we deliberately do NOT disconnect/null stemSourceNodes here.
  // A MediaElementAudioSourceNode can only ever be created once per
  // <audio> element for its whole lifetime — disconnecting and nulling
  // it out used to make ensureStemAudioGraph() try to recreate it the
  // next time a stems track loaded, which throws (silently, into a
  // caught warning) and leaves that stem permanently disconnected from
  // any audio output. Leaving the nodes connected (just silent, since
  // the underlying <audio> elements are paused) is what lets a stems
  // track be played again after you've navigated away from it.

  stemMode = false;
  hideStemMixerUI();
}

function syncStemMixerPlacement(expandSidebar = false) {
  const mixer = document.getElementById('stemMixer');
  if (!mixer) return;

  const useSpotifySidebar = document.body.classList.contains('preset-spotify');
  let section = document.getElementById('spotifyStemMixerSection');

  if (useSpotifySidebar) {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;
    if (!section) {
      section = document.createElement('section');
      section.id = 'spotifyStemMixerSection';
      section.className = 'spotify-stem-mixer-section';
      section.innerHTML = `
        <button type="button" class="spotify-stem-mixer-toggle" id="spotifyStemMixerToggle"
          aria-expanded="true" aria-controls="spotifyStemMixerContent">
          <span class="spotify-stem-mixer-title"><span class="spotify-stem-mixer-dot"></span>Stem Mixer</span>
          <span class="spotify-stem-mixer-chevron" aria-hidden="true">⌄</span>
        </button>
        <div class="spotify-stem-mixer-content" id="spotifyStemMixerContent"></div>
      `;
      const toggle = section.querySelector('#spotifyStemMixerToggle');
      const content = section.querySelector('#spotifyStemMixerContent');
      toggle.addEventListener('click', () => {
        const opening = content.hidden;
        content.hidden = !opening;
        toggle.setAttribute('aria-expanded', String(opening));
      });
      const addButton = document.getElementById('addBtn');
      if (addButton && addButton.parentElement === sidebar) sidebar.insertBefore(section, addButton);
      else sidebar.appendChild(section);
    }
    const content = section.querySelector('#spotifyStemMixerContent');
    if (mixer.parentElement !== content) content.appendChild(mixer);
    if (expandSidebar) {
      content.hidden = false;
      section.querySelector('#spotifyStemMixerToggle').setAttribute('aria-expanded', 'true');
    }
    mixer.style.width = '100%';
    mixer.style.maxWidth = 'none';
    mixer.style.flexBasis = 'auto';
    mixer.style.marginTop = '0';
    mixer.style.padding = '12px';
  } else {
    const stage = document.getElementById('stagePanel') || document.body;
    if (mixer.parentElement !== stage) stage.appendChild(mixer);
    if (section) section.remove();
    mixer.style.width = 'min(100%,560px)';
    mixer.style.maxWidth = '560px';
    mixer.style.flexBasis = '100%';
    mixer.style.marginTop = '14px';
    mixer.style.padding = '16px';
  }
}

function showStemMixerUI() {
  const mixer = document.getElementById('stemMixer');
  if (mixer) {
    syncStemMixerPlacement(true);
    mixer.style.display = '';
  }
}

function hideStemMixerUI() {
  const mixer = document.getElementById('stemMixer');
  if (mixer) mixer.style.display = 'none';
}

// Keep the mixer attached to the active layout when the user changes appearance
// presets while a separated track is already loaded.
if (document.body && window.MutationObserver) {
  const stemMixerThemeObserver = new MutationObserver(() => syncStemMixerPlacement());
  stemMixerThemeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

function updateStemGain(name) {
  if (!stemPresetCore.STEM_NAMES.includes(name)) return;
  const gain = stemPresetCore.effectiveGain(stemVolumes, name, {
    muted: stemMuted[name],
    solo: soloStemName
  });
  if (stemGainNodes[name]) stemGainNodes[name].gain.value = gain;
  const muteButton = document.querySelector(`[data-stem-mute="${name}"]`);
  const soloButton = document.querySelector(`[data-stem-solo="${name}"]`);
  if (muteButton) {
    muteButton.classList.toggle('active', stemMuted[name]);
    muteButton.setAttribute('aria-pressed', String(stemMuted[name]));
  }
  if (soloButton) {
    const active = soloStemName === name;
    soloButton.classList.toggle('active', active);
    soloButton.setAttribute('aria-pressed', String(active));
  }
}

function persistActiveStemMix() {
  if (!stemMixTrack) return;
  stemMixTrack.stemMix = stemPresetCore.normalizeVolumes(stemVolumes);
  if (!stemMixTrack.remoteNetworkTrack) dbPut(stemMixTrack);
}

function setStemVolume(name, value, options = {}) {
  if (!stemPresetCore.STEM_NAMES.includes(name)) return;
  const v = stemPresetCore.clampVolume(value, stemVolumes[name]);
  stemVolumes[name] = v;

  const slider = document.querySelector(`[data-stem-volume="${name}"]`);
  const valueLabel = document.querySelector(`[data-stem-value="${name}"]`);
  if (slider) slider.value = String(v);
  if (valueLabel) {
    valueLabel.textContent = `${Math.round(v * 100)}%`;
    valueLabel.style.color = v > 1 ? '#f5a524' : '';
  }

  updateStemGain(name);
  if (options.markCustom !== false) {
    const select = document.getElementById('stemPresetSelect');
    if (select) select.value = 'custom';
    updateStemPresetActions();
  }
  if (options.persist !== false) persistActiveStemMix();
}

function applyStemMix(volumes, options = {}) {
  const normalized = stemPresetCore.normalizeVolumes(volumes);
  stemPresetCore.STEM_NAMES.forEach((name) => {
    setStemVolume(name, normalized[name], { persist: false, markCustom: false });
  });
  if (options.clearTransient !== false) {
    stemPresetCore.STEM_NAMES.forEach((name) => { stemMuted[name] = false; });
    soloStemName = null;
    stemPresetCore.STEM_NAMES.forEach(updateStemGain);
  }
  if (options.presetId) selectedStemPresetId = options.presetId;
  if (options.persist !== false) persistActiveStemMix();
  const select = document.getElementById('stemPresetSelect');
  if (select) select.value = selectedStemPresetId;
  updateStemPresetActions();
}

function toggleStemMute(name) {
  stemMuted[name] = !stemMuted[name];
  updateStemGain(name);
}

function toggleStemSolo(name) {
  soloStemName = soloStemName === name ? null : name;
  stemPresetCore.STEM_NAMES.forEach(updateStemGain);
}

function getStemTime() {
  return stemAudio.drums?.currentTime || 0;
}

function getStemDuration() {
  const durations = Object.values(stemAudio)
    .map(audio => audio.duration)
    .filter(Number.isFinite);

  return durations.length ? Math.max(...durations) : 0;
}

function setAllStemTimes(time) {
  Object.values(stemAudio).forEach((audio) => {
    try {
      if (Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(
          Math.max(0, time),
          audio.duration
        );
      } else {
        audio.currentTime = Math.max(0, time);
      }
    } catch (e) {}
  });
}

function playAllStems() {
  const playPromises = Object.values(stemAudio).map((audio) => {
    try {
      return audio.play();
    } catch (e) {
      return null;
    }
  });

  Promise.allSettled(playPromises);
  setPlayingUI(true);
  notifyVisualizerPlaybackState();
}

function pauseAllStems() {
  Object.values(stemAudio).forEach((audio) => {
    try {
      audio.pause();
    } catch (e) {}
  });

  setPlayingUI(false);
  notifyVisualizerPlaybackState();
}

function getStemPresetById(id) {
  return stemPresetCore.BUILT_IN_PRESETS.find((preset) => preset.id === id)
    || stemCustomPresets.find((preset) => preset.id === id)
    || null;
}

function findStemPresetIdForVolumes(volumes) {
  const normalized = stemPresetCore.normalizeVolumes(volumes);
  const presets = stemPresetCore.BUILT_IN_PRESETS.concat(stemCustomPresets);
  const match = presets.find((preset) => stemPresetCore.STEM_NAMES.every((name) =>
    Math.abs(preset.volumes[name] - normalized[name]) < 0.005
  ));
  return match ? match.id : 'custom';
}

function renderStemPresetOptions() {
  const select = document.getElementById('stemPresetSelect');
  if (!select) return;
  select.replaceChildren();
  const builtInGroup = document.createElement('optgroup');
  builtInGroup.label = 'Built-in presets';
  stemPresetCore.BUILT_IN_PRESETS.forEach((preset) => {
    const option = document.createElement('option');
    option.value = preset.id;
    option.textContent = preset.name;
    builtInGroup.appendChild(option);
  });
  select.appendChild(builtInGroup);

  if (stemCustomPresets.length) {
    const customGroup = document.createElement('optgroup');
    customGroup.label = 'My presets';
    stemCustomPresets.forEach((preset) => {
      const option = document.createElement('option');
      option.value = preset.id;
      option.textContent = preset.name;
      customGroup.appendChild(option);
    });
    select.appendChild(customGroup);
  }
  const customOption = document.createElement('option');
  customOption.value = 'custom';
  customOption.textContent = 'Current mix';
  select.appendChild(customOption);
  select.value = selectedStemPresetId;
}

function updateStemPresetActions() {
  const selected = getStemPresetById(selectedStemPresetId);
  const isCustom = Boolean(selected && !selected.isBuiltIn);
  const update = document.getElementById('stemPresetUpdate');
  const duplicate = document.getElementById('stemPresetDuplicate');
  const remove = document.getElementById('stemPresetDelete');
  if (update) update.disabled = !isCustom;
  if (duplicate) duplicate.disabled = !selected;
  if (remove) remove.disabled = !isCustom;
}

async function loadStemPresetLibrary() {
  if (stemPresetsLoaded) return stemCustomPresets;
  if (stemPresetLoadPromise) return stemPresetLoadPromise;
  stemPresetLoadPromise = (async () => {
    try {
      const records = await dbGetAllStemPresets();
      stemCustomPresets = records.map(stemPresetCore.normalizePreset).filter(Boolean);
    } catch (error) {
      console.warn('[Sleeve] Could not load stem presets:', error);
      stemCustomPresets = [];
    }
    stemPresetsLoaded = true;
    renderStemPresetOptions();
    updateStemPresetActions();
    return stemCustomPresets;
  })();
  return stemPresetLoadPromise;
}

async function saveCustomStemPreset(name, volumes, existingId) {
  const cleanName = String(name || '').trim().slice(0, 48);
  if (!cleanName) return false;
  const now = Date.now();
  const existing = existingId ? stemCustomPresets.find((preset) => preset.id === existingId) : null;
  const record = stemPresetCore.normalizePreset({
    id: existing ? existing.id : `stem-custom-${now}-${Math.random().toString(36).slice(2, 8)}`,
    name: cleanName,
    volumes: stemPresetCore.normalizeVolumes(volumes),
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now
  });
  if (!record) return false;
  await dbPutStemPreset(record);
  const index = stemCustomPresets.findIndex((preset) => preset.id === record.id);
  if (index === -1) stemCustomPresets.push(record);
  else stemCustomPresets[index] = record;
  selectedStemPresetId = record.id;
  renderStemPresetOptions();
  updateStemPresetActions();
  return true;
}

function createStemMixerUI() {
  if (document.getElementById('stemMixer')) return;

  const mixer = document.createElement('div');
  mixer.id = 'stemMixer';
  mixer.style.cssText = 'flex-basis:100%;margin-top:14px;padding:16px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);width:min(100%,560px);box-sizing:border-box;';
  mixer.innerHTML = `
    <div class="stem-mix-heading"><span>Stem Mixer</span><span class="stem-mix-engine">DEMUCS · 6 STEMS</span></div>
    <div class="stem-preset-toolbar">
      <label class="stem-preset-field"><span>Mix preset</span><select id="stemPresetSelect" aria-label="Stem mix preset"></select></label>
      <button type="button" id="stemPresetSave">Save as</button>
      <button type="button" id="stemPresetUpdate" disabled>Update</button>
      <button type="button" id="stemPresetDuplicate" disabled>Duplicate</button>
      <button type="button" id="stemPresetDelete" disabled>Delete</button>
      <button type="button" id="stemPresetReset">Reset</button>
    </div>
    <div class="stem-mix-list">
      ${stemPresetCore.STEM_NAMES.map((name) => `
        <div class="stem-mix-row" data-stem-row="${name}">
          <span class="stem-mix-name">${name[0].toUpperCase() + name.slice(1)}</span>
          <input type="range" min="0" max="2.5" step="0.01" value="1" data-stem-volume="${name}" aria-label="${name} volume">
          <span class="stem-mix-value" data-stem-value="${name}">100%</span>
          <button type="button" class="stem-mix-toggle" data-stem-mute="${name}" aria-label="Mute ${name}" aria-pressed="false">Mute</button>
          <button type="button" class="stem-mix-toggle" data-stem-solo="${name}" aria-label="Solo ${name}" aria-pressed="false">Solo</button>
        </div>`).join('')}
    </div>
    <div class="stem-mix-footnote">Mute and solo are temporary. Volume levels are saved with this track.</div>
  `;

  const style = document.createElement('style');
  style.textContent = `
    #stemMixer .stem-mix-heading{font-size:14px;font-weight:650;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center}
    #stemMixer .stem-mix-engine{font-size:10px;letter-spacing:.08em;opacity:.55}
    #stemMixer .stem-preset-toolbar{display:grid;grid-template-columns:minmax(130px,1fr) repeat(5,auto);gap:6px;align-items:end;margin-bottom:15px}
    #stemMixer .stem-preset-field{display:flex;flex-direction:column;gap:5px;min-width:0;font-size:10px;opacity:.8}
    #stemMixer .stem-preset-field select,#stemMixer .stem-preset-toolbar button{height:30px;min-width:0;padding:0 8px;border:1px solid var(--line-bright);border-radius:7px;background:var(--bg-elevated);color:var(--text);font-size:10px}
    #stemMixer .stem-preset-toolbar button{cursor:pointer}
    #stemMixer .stem-preset-toolbar button:disabled{opacity:.35;cursor:not-allowed}
    #stemMixer .stem-mix-row{display:grid;grid-template-columns:64px minmax(60px,1fr) 42px 48px 48px;align-items:center;gap:8px;margin:10px 0}
    #stemMixer .stem-mix-name{font-size:12px;opacity:.85}
    #stemMixer .stem-mix-value{font:11px var(--mono);text-align:right;opacity:.75}
    #stemMixer input[type=range]{width:100%;accent-color:var(--accent-blue-bright)}
    #stemMixer .stem-mix-toggle{height:25px;padding:0 6px;border:1px solid var(--line);border-radius:6px;background:var(--bg-elevated);color:var(--text-dim);font-size:10px;cursor:pointer}
    #stemMixer .stem-mix-toggle.active{border-color:var(--accent-blue-bright);background:color-mix(in srgb,var(--accent-blue) 35%,var(--bg-elevated));color:var(--text)}
    #stemMixer .stem-mix-footnote{font-size:10px;color:var(--text-dimmer);margin-top:12px}
    body.preset-spotify .spotify-stem-mixer-section{flex:0 0 auto;margin:4px 0 8px;padding:10px 0;border-top:1px solid rgba(255,255,255,.08);border-bottom:1px solid rgba(255,255,255,.08)}
    body.preset-spotify .spotify-stem-mixer-toggle{width:100%;display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:#fff;font:600 13px var(--sans);cursor:pointer}
    body.preset-spotify .spotify-stem-mixer-toggle:hover{background:rgba(255,255,255,.08)}
    body.preset-spotify .spotify-stem-mixer-title{display:flex;align-items:center;gap:9px}
    body.preset-spotify .spotify-stem-mixer-dot{width:8px;height:8px;border-radius:50%;background:#1ed760;box-shadow:0 0 9px rgba(30,215,96,.45)}
    body.preset-spotify .spotify-stem-mixer-chevron{font-size:17px;color:#b3b3b3;transition:transform .15s ease}
    body.preset-spotify .spotify-stem-mixer-toggle[aria-expanded="false"] .spotify-stem-mixer-chevron{transform:rotate(-90deg)}
    body.preset-spotify .spotify-stem-mixer-content{min-width:0;padding:4px 0 0}
    body.preset-spotify #stemMixer{background:#202020!important;border:1px solid rgba(255,255,255,.08)!important;border-radius:10px!important;color:#fff;overflow:hidden}
    body.preset-spotify #stemMixer .stem-mix-heading{color:#fff}
    body.preset-spotify #stemMixer .stem-preset-toolbar{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    body.preset-spotify #stemMixer .stem-preset-field{grid-column:1/-1}
    body.preset-spotify #stemMixer .stem-preset-field select{width:100%;height:34px;background:#282828;color:#fff;border-color:rgba(255,255,255,.12)}
    body.preset-spotify #stemMixer .stem-preset-toolbar button{height:30px;background:#282828;color:#fff;border-color:rgba(255,255,255,.12)}
    body.preset-spotify #stemMixer .stem-preset-toolbar button:hover:not(:disabled){background:#333}
    body.preset-spotify #stemMixer .stem-mix-row{grid-template-columns:48px minmax(35px,1fr) 34px 38px 38px;gap:4px;margin:12px 0}
    body.preset-spotify #stemMixer .stem-mix-name{font-size:11px;color:#eee}
    body.preset-spotify #stemMixer .stem-mix-value{font-size:10px;color:#b3b3b3}
    body.preset-spotify #stemMixer input[type=range]{accent-color:#1ed760;min-width:0}
    body.preset-spotify #stemMixer .stem-mix-toggle{height:25px;padding:0 3px;background:#282828;border-color:rgba(255,255,255,.12);color:#b3b3b3}
    body.preset-spotify #stemMixer .stem-mix-toggle.active{background:rgba(30,215,96,.16);border-color:#1ed760;color:#1ed760}
    body.preset-spotify #stemMixer .stem-mix-footnote{color:#b3b3b3;line-height:1.4}
    @media(max-width:560px){#stemMixer .stem-preset-toolbar{grid-template-columns:1fr 1fr 1fr}#stemMixer .stem-preset-field{grid-column:1/-1}#stemMixer .stem-mix-row{grid-template-columns:55px minmax(45px,1fr) 38px 42px 42px;gap:5px}}
  `;
  document.head.appendChild(style);
  const parent = document.getElementById('stagePanel') || document.body;
  parent.appendChild(mixer);
  syncStemMixerPlacement();

  mixer.querySelectorAll('[data-stem-volume]').forEach((slider) => {
    slider.addEventListener('input', (event) => {
      setStemVolume(event.currentTarget.dataset.stemVolume, Number(event.currentTarget.value));
    });
  });
  mixer.querySelectorAll('[data-stem-mute]').forEach((button) => {
    button.addEventListener('click', () => toggleStemMute(button.dataset.stemMute));
  });
  mixer.querySelectorAll('[data-stem-solo]').forEach((button) => {
    button.addEventListener('click', () => toggleStemSolo(button.dataset.stemSolo));
  });

  document.getElementById('stemPresetSelect').addEventListener('change', (event) => {
    const preset = getStemPresetById(event.target.value);
    if (preset) applyStemMix(preset.volumes, { presetId: preset.id });
  });
  document.getElementById('stemPresetSave').addEventListener('click', async () => {
    const name = await showPrompt('Name this stem preset:');
    if (name === null) return;
    try {
      if (!await saveCustomStemPreset(name, stemVolumes)) alert('Enter a valid preset name.');
    } catch (error) { alert('Sleeve could not save this preset: ' + error.message); }
  });
  document.getElementById('stemPresetUpdate').addEventListener('click', async () => {
    const preset = getStemPresetById(selectedStemPresetId);
    if (!preset || preset.isBuiltIn) return;
    try {
      await saveCustomStemPreset(preset.name, stemVolumes, preset.id);
    } catch (error) { alert('Sleeve could not update this preset: ' + error.message); }
  });
  document.getElementById('stemPresetDuplicate').addEventListener('click', async () => {
    const preset = getStemPresetById(selectedStemPresetId);
    if (!preset) return;
    const name = await showPrompt('Name the duplicated preset:', preset.name + ' Copy');
    if (name === null) return;
    try {
      if (!await saveCustomStemPreset(name, stemVolumes)) alert('Enter a valid preset name.');
    } catch (error) { alert('Sleeve could not duplicate this preset: ' + error.message); }
  });
  document.getElementById('stemPresetDelete').addEventListener('click', async () => {
    const preset = getStemPresetById(selectedStemPresetId);
    if (!preset || preset.isBuiltIn || !confirm(`Delete the "${preset.name}" preset?`)) return;
    try {
      await dbDeleteStemPreset(preset.id);
      stemCustomPresets = stemCustomPresets.filter((item) => item.id !== preset.id);
      applyStemMix(stemPresetCore.ORIGINAL, { presetId: 'original' });
      renderStemPresetOptions();
    } catch (error) { alert('Sleeve could not delete this preset: ' + error.message); }
  });
  document.getElementById('stemPresetReset').addEventListener('click', () => {
    applyStemMix(stemPresetCore.ORIGINAL, { presetId: 'original' });
  });

  renderStemPresetOptions();
  updateStemPresetActions();
}

async function loadStemTrack(track) {
  if (!track?.stems) return false;

  const stems = track.stems;
  if (!stemPresetCore.STEM_NAMES.every((name) => stems[name])) return false;

  stopStemPlayback();
  stemMixTrack = track;
  stemPresetCore.STEM_NAMES.forEach((name) => { stemMuted[name] = false; });
  soloStemName = null;
  await loadStemPresetLibrary();
  selectedStemPresetId = track.stemMix ? findStemPresetIdForVolumes(track.stemMix) : 'original';
  applyStemMix(track.stemMix || stemPresetCore.ORIGINAL, { presetId: selectedStemPresetId, persist: false });
  createStemMixerUI();
  stemPresetCore.STEM_NAMES.forEach((name) => {
    setStemVolume(name, stemVolumes[name], { persist: false, markCustom: false });
  });
  renderStemPresetOptions();
  updateStemPresetActions();
  showStemMixerUI();

  stemMode = true;
  currentEngine = 'stems';
  ensureStemAudioGraph();

  stemPresetCore.STEM_NAMES.forEach((name) => {
    const audio = stemAudio[name];
    audio.preload = 'auto';
    audio.src = stemPathToUrl(stems[name]);
    audio.volume = 1;
    audio.playbackRate = currentSpeed;
    audio.load();
    if (stemGainNodes[name]) stemGainNodes[name].gain.value = stemPresetCore.effectiveGain(stemVolumes, name, { muted: stemMuted[name], solo: soloStemName });
  });

  setAllStemTimes(0);
  return true;
}

async function playStems() {
  if (!stemMode) return;

  const currentTime = getStemTime();
  setAllStemTimes(currentTime);

  await Promise.allSettled(
    Object.values(stemAudio).map((audio) => audio.play())
  );

  const playing = !stemAudio.drums.paused;
  setPlayingUI(playing);
  if (playing) {
    markCurrentTrackPlayed();
    emitPlaybackProgress(getStemTime(), true, true);
  }
  notifyVisualizerPlaybackState();
}

function pauseStems() {
  const currentTime = getStemTime();
  Object.values(stemAudio).forEach((audio) => {
    try {
      audio.pause();
    } catch (e) {}
  });

  emitPlaybackProgress(currentTime, false);
  setPlayingUI(false);
  notifyVisualizerPlaybackState();
}

function seekStems(time) {
  setAllStemTimes(Number(time) || 0);
}

Object.keys(stemAudio).forEach((name) => {
  stemAudio[name].addEventListener('play', notifyVisualizerPlaybackState);
  stemAudio[name].addEventListener('pause', notifyVisualizerPlaybackState);
  stemAudio[name].addEventListener('timeupdate', () => {
    if (!stemMode || name !== 'drums') return;

    emitPlaybackProgress(stemAudio[name].currentTime, true);
    updateTimeDisplay(
      stemAudio[name].currentTime,
      getStemDuration()
    );

    if (!seeking) {
      seekBar.value = stemAudio[name].currentTime;
      setRangeProgress(seekBar);
    }
  });

  stemAudio[name].addEventListener('loadedmetadata', () => {
    if (!stemMode || name !== 'drums') return;

    if (typeof applyPendingPlaybackRestore === 'function') applyPendingPlaybackRestore('stems');
    updateTimeDisplay(
      stemAudio[name].currentTime,
      getStemDuration()
    );
  });
});

stemAudio.drums.addEventListener('ended', () => {
  if (!stemMode) return;

  emitPlaybackCompleted(getStemDuration());
  Object.values(stemAudio).forEach((audio) => {
    try {
      audio.pause();
    } catch (e) {}
  });

  if (settings.autoplayNext) {
    playNext();
  } else {
    setPlayingUI(false);
  }
});
