/*
 * Settings and customization.
 *
 * - Themes and app style presets
 * - Audio output device
 * - Settings drawer
 * - Update checks
 * - Icons
 */

  // ---------- Customization settings ----------
  const SETTINGS_KEY = 'sleeveSettings';
  const DEFAULT_SETTINGS = {
    audioOutputId: 'default',
    audioOutputLabel: 'System Default',
    accent: 'cyan',
    accentCustom: null,
    theme: 'navy',
    radius: 10,
    cardStyle: 'normal',
    compactCards: false,
    noCardLift: false,
    atmosphere: false,
    highContrast: false,
    pattern: false,
    nowPlayingThumb: false,
    dynamicArtworkBackground: true,
    visualizerStyle: 'spectrum',
    lyricsVisualizerBackground: false,
    visualizerColor: '#72c8ff',
    visualizerSensitivity: 1.25,
    visualizerBarCount: 48,
    visualizerSpeed: 1,
    artworkBackgroundBlur: 38,
    artworkBackgroundIntensity: 72,
    artworkBackgroundSaturation: 125,
    thumbnailFit: 'cover',
    font: 'serif',
    view: 'grid',
    homeDisplayMode: 'flat',
    homeSortBy: 'title',
    pinnedAlbums: [],
    cardSize: 160,
    cardGap: 18,
    sidebarWidth: 260,
    miniPlayerScale: 100,
    showStage: true,
    autoplayNext: true,
    reduceMotion: false,
    videoSize: 'standard',
    detailedAlbumView: true,
    detailedPlaylistView: true,
    albumTrackOrder: true,
    albumArtAsTrackThumb: true,
    thumbRadius: 10,
    previewRadius: 10,
    uiScale: 100,
    cardShadow: true,
    boldTitles: false,
    hairlines: true,
    activeGlow: false,
    sidebarBlur: false,
    rowDensity: 'comfortable',
    playlistThumbSize: 24,
    libraryThumbSize: 34,
    topPageNavigation: false,
    navPositions: null,
    appPreset: 'sleeve',
    smartCollapsed: {},
    smartRecentlyAdded: true,
    smartRecentlyPlayed: true,
    smartMostPlayed: false,
    smartNeverPlayed: false,
  };

  const ACCENTS = {
    cyan:   { blue: '#1c6fa8', bright: '#17abe8', ice: '#8fd8f7' },
    violet: { blue: '#5b4a95', bright: '#8b6bd8', ice: '#c9b8f2' },
    rose:   { blue: '#9c4062', bright: '#e0658f', ice: '#f5b8cd' },
    green:  { blue: '#1f7a4d', bright: '#3fae72', ice: '#9fe3bd' },
    amber:  { blue: '#a87418', bright: '#d9a441', ice: '#f0d29a' },
    red:    { blue: '#9c3a30', bright: '#d3564a', ice: '#f0a89f' },
    teal:   { blue: '#167d78', bright: '#22b8a7', ice: '#9ae6dd' },
    gold:   { blue: '#9a711c', bright: '#e0b341', ice: '#f4d98b' },
    coral:  { blue: '#a64e43', bright: '#f07862', ice: '#ffc0b2' },
  };

  const THEMES = {
    navy:     { bg: '#0a1526', bgSidebar: '#071019', bgElevated: '#16233a', bgElevated2: '#1e2d47', bgCard: '#121e33', bgCardHover: '#1a2942' },
    charcoal: { bg: '#101012', bgSidebar: '#0a0a0b', bgElevated: '#1c1c1f', bgElevated2: '#26262a', bgCard: '#18181b', bgCardHover: '#222226' },
    plum:     { bg: '#160f22', bgSidebar: '#0f0a18', bgElevated: '#241735', bgElevated2: '#301f45', bgCard: '#1e1430', bgCardHover: '#2a1c3f' },
    forest:   { bg: '#0d1712', bgSidebar: '#08110d', bgElevated: '#16261e', bgElevated2: '#1e3327', bgCard: '#131f19', bgCardHover: '#1c2f24' },
    ocean:    { bg: '#071823', bgSidebar: '#051119', bgElevated: '#0e2b38', bgElevated2: '#154352', bgCard: '#0b222d', bgCardHover: '#123542' },
    sunset:   { bg: '#211416', bgSidebar: '#140b0d', bgElevated: '#3b2020', bgElevated2: '#563027', bgCard: '#2d191b', bgCardHover: '#472426' },
    paper:    { bg: '#d8d8d1', bgSidebar: '#c4c8c5', bgElevated: '#e7e6df', bgElevated2: '#f1f0e9', bgCard: '#eeede5', bgCardHover: '#ffffff', text: '#20252a', textDim: '#566169', textDimmer: '#758087' },
    midnight: { bg: '#07090e', bgSidebar: '#04050a', bgElevated: '#101521', bgElevated2: '#1a2332', bgCard: '#0c111b', bgCardHover: '#151e2c' },
  };

  // App style presets. These are subtle nods to other players' look and
  // feel — built entirely out of settings Sleeve already supports, not a
  // pixel clone — so someone unfamiliar with Sleeve's native look has a
  // more comfortable starting point. Every field below can still be
  // overridden individually afterward; picking a preset just changes the
  // defaults it fills in.
  const APP_PRESETS = {
    sleeve: {
      topPageNavigation: false,
      showStage: true,
    },
    spotify: {
      topPageNavigation: true,
      showStage: true,
    },
    amazonMusic: {
      topPageNavigation: false,
      showStage: true,
    },
};


  function hexToHsl(hex){
    hex = hex.replace('#','');
    const r = parseInt(hex.substr(0,2),16)/255, g = parseInt(hex.substr(2,2),16)/255, b = parseInt(hex.substr(4,2),16)/255;
    const max = Math.max(r,g,b), min = Math.min(r,g,b);
    let h, s, l = (max+min)/2;
    if (max === min){ h = s = 0; }
    else{
      const d = max-min;
      s = l > 0.5 ? d/(2-max-min) : d/(max+min);
      switch(max){
        case r: h = (g-b)/d + (g<b?6:0); break;
        case g: h = (b-r)/d + 2; break;
        default: h = (r-g)/d + 4;
      }
      h /= 6;
    }
    return [h*360, s*100, l*100];
  }
  function hslToHex(h,s,l){
    s/=100; l/=100;
    const c = (1-Math.abs(2*l-1))*s, x = c*(1-Math.abs((h/60)%2-1)), m = l-c/2;
    let r=0,g=0,b=0;
    if (h<60){r=c;g=x;} else if (h<120){r=x;g=c;} else if (h<180){g=c;b=x;}
    else if (h<240){g=x;b=c;} else if (h<300){r=x;b=c;} else {r=c;b=x;}
    const toHex = v => Math.round((v+m)*255).toString(16).padStart(2,'0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }
  function deriveAccentFromCustom(hex){
    const [h,s,l] = hexToHsl(hex);
    // Keep neutral custom colors neutral. Forcing a minimum saturation here
    // assigns achromatic colors (especially white, whose hue is treated as 0)
    // an arbitrary red tint whenever applySettings() runs again.
    return {
      blue: hslToHex(h, s*0.75, Math.max(20, l*0.62)),
      bright: hex,
      ice: hslToHex(h, s*0.5, Math.min(88, l+30)),
    };
  }

  let settings = Object.assign({}, DEFAULT_SETTINGS);
  // ---------- Audio output routing ----------
  //
  // Sleeve controls its own audio destination without changing the
  // Windows system default output device.
  //
  // All normal media, FLAC/WebAudio playback, EQ, and Demucs stems
  // ultimately pass through the shared AudioContext, so changing the
  // AudioContext sink routes Sleeve's audio as one unit.

  let audioOutputDevices = [];
  let audioOutputRefreshTimer = null;

  function supportsAudioOutputSelection(){
    return !!(
      window.AudioContext &&
      AudioContext.prototype &&
      typeof AudioContext.prototype.setSinkId === 'function'
    );
  }

  async function enumerateAudioOutputs(){
    if (!navigator.mediaDevices ||
        typeof navigator.mediaDevices.enumerateDevices !== 'function'){
      audioOutputDevices = [];
      renderAudioOutputDevices();
      return [];
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();

      audioOutputDevices = devices.filter(
        device => device.kind === 'audiooutput'
      );

      renderAudioOutputDevices();
      return audioOutputDevices;
    } catch (err) {
      console.warn('[Sleeve] Could not enumerate audio outputs:', err);
      audioOutputDevices = [];
      renderAudioOutputDevices();
      return [];
    }
  }

  function getAudioOutputLabel(device){
    if (device.deviceId === 'default'){
      return 'System Default';
    }

    return device.label || `Speaker / Output ${audioOutputDevices.indexOf(device) + 1}`;
  }

  async function applyAudioOutputDevice(deviceId, options = {}){
    const requestedId = deviceId || 'default';

    if (!audioCtx){
      try {
        getCtx();
      } catch (err) {
        console.warn('[Sleeve] Could not initialize audio context:', err);
        return false;
      }
    }

    if (!audioCtx ||
        typeof audioCtx.setSinkId !== 'function'){
      console.warn('[Sleeve] This Electron/Chromium build does not support AudioContext.setSinkId().');
      return false;
    }

    try {
      await audioCtx.setSinkId(requestedId);

      const device = audioOutputDevices.find(
        d => d.deviceId === requestedId
      );

      settings.audioOutputId = requestedId;
      settings.audioOutputLabel =
        requestedId === 'default'
          ? 'System Default'
          : getAudioOutputLabel(device || {
              deviceId: requestedId,
              label: ''
            });

      if (!options.skipSave){
        saveSettings();
      }

      syncAudioOutputControls();
      return true;
    } catch (err) {
      console.warn(
        `[Sleeve] Could not switch audio output to "${requestedId}":`,
        err
      );

      // If the selected device vanished, automatically return to the
      // Windows/system default rather than leaving Sleeve silent.
      if (requestedId !== 'default'){
        try {
          await audioCtx.setSinkId('default');

          settings.audioOutputId = 'default';
          settings.audioOutputLabel = 'System Default';

          if (!options.skipSave){
            saveSettings();
          }

          syncAudioOutputControls();
          return true;
        } catch (fallbackErr) {
          console.warn(
            '[Sleeve] Could not fall back to system default output:',
            fallbackErr
          );
        }
      }

      return false;
    }
  }

  function createAudioOutputControls(){
    if (document.getElementById('audioOutputSection')) return;

    const drawerBody = document.querySelector('.drawer-body');
    if (!drawerBody) return;

    const section = document.createElement('section');
    section.id = 'audioOutputSection';
    section.className = 'drawer-section audio-output-section';

    section.innerHTML = `
      <div class="drawer-section-title">Audio Output</div>

      <div class="audio-output-card">
        <div class="audio-output-heading">
          <div>
            <div class="audio-output-label">Output device</div>
            <div class="audio-output-description">
              Choose where Sleeve sends its audio.
            </div>
          </div>
          <span class="audio-output-status" id="audioOutputStatus">Ready</span>
        </div>

        <select
          id="audioOutputSelect"
          class="audio-output-select"
          aria-label="Sleeve audio output device"
        >
          <option value="default">System Default</option>
        </select>

        <div class="audio-output-actions">
          <button
            id="audioOutputRefresh"
            class="audio-output-refresh"
            type="button"
          >
            Refresh devices
          </button>
        </div>

        <div class="audio-output-note">
          This only changes Sleeve's audio output. It does not change
          Windows' default speaker for the rest of your computer.
        </div>
      </div>
    `;

    /*
     * Put audio output near the top of Settings so it is easy to find,
     * rather than burying an important playback setting at the bottom.
     */
    const firstSection = drawerBody.querySelector('.drawer-section');

    if (firstSection){
      drawerBody.insertBefore(section, firstSection);
    } else {
      drawerBody.prepend(section);
    }

    const select = document.getElementById('audioOutputSelect');
    const refresh = document.getElementById('audioOutputRefresh');

    select.addEventListener('change', async () => {
      const deviceId = select.value;

      const status = document.getElementById('audioOutputStatus');
      if (status) status.textContent = 'Switching…';

      const success = await applyAudioOutputDevice(deviceId);

      if (status){
        status.textContent = success ? 'Active' : 'Unavailable';
      }
    });

    refresh.addEventListener('click', async () => {
      await refreshAudioOutputDevices();
    });
  }

  function renderAudioOutputDevices(){
    const select = document.getElementById('audioOutputSelect');
    if (!select) return;

    const currentId = settings.audioOutputId || 'default';

    select.innerHTML = '';

    const defaultOption = document.createElement('option');
    defaultOption.value = 'default';
    defaultOption.textContent = 'System Default';
    select.appendChild(defaultOption);

    const seenIds = new Set(['default']);

    audioOutputDevices.forEach(device => {
      if (!device.deviceId || seenIds.has(device.deviceId)) return;

      seenIds.add(device.deviceId);

      const option = document.createElement('option');
      option.value = device.deviceId;
      option.textContent = getAudioOutputLabel(device);

      select.appendChild(option);
    });

    /*
     * If Windows disconnected the previously saved speaker, don't leave
     * a dead selection in the UI.
     */
    const stillExists =
      currentId === 'default' ||
      audioOutputDevices.some(device => device.deviceId === currentId);

    if (!stillExists){
      settings.audioOutputId = 'default';
      settings.audioOutputLabel = 'System Default';
      saveSettings();
    }

    select.value = stillExists ? currentId : 'default';

    const status = document.getElementById('audioOutputStatus');

    if (status){
      status.textContent = supportsAudioOutputSelection()
        ? 'Ready'
        : 'Not supported';
    }
  }

  function syncAudioOutputControls(){
    createAudioOutputControls();

    const select = document.getElementById('audioOutputSelect');
    if (!select) return;

    renderAudioOutputDevices();

    const desired = settings.audioOutputId || 'default';

    if ([...select.options].some(option => option.value === desired)){
      select.value = desired;
    } else {
      select.value = 'default';
    }
  }

  async function refreshAudioOutputDevices(){
    createAudioOutputControls();

    const status = document.getElementById('audioOutputStatus');

    if (status){
      status.textContent = 'Scanning…';
    }

    await enumerateAudioOutputs();

    /*
     * Re-apply the saved device after enumeration because Chromium can
     * expose the output list asynchronously after the window starts.
     */
    const desired = settings.audioOutputId || 'default';
    const success = await applyAudioOutputDevice(desired, {
      skipSave: true
    });

    if (status){
      status.textContent = success ? 'Active' : 'Unavailable';
    }
  }

  function startAudioOutputMonitoring(){
    if (!navigator.mediaDevices) return;

    if (typeof navigator.mediaDevices.addEventListener === 'function'){
      navigator.mediaDevices.addEventListener(
        'devicechange',
        () => {
          clearTimeout(audioOutputRefreshTimer);

          audioOutputRefreshTimer = setTimeout(() => {
            enumerateAudioOutputs();
          }, 250);
        }
      );
    }

    enumerateAudioOutputs();
  }
  function loadSettings(){
    try{
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) settings = Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
    }catch(e){ settings = Object.assign({}, DEFAULT_SETTINGS); }
  }
  function saveSettings(){
    try{ localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }catch(e){}
    window.dispatchEvent(new CustomEvent('sleeve-settings-updated', { detail: Object.assign({}, settings) }));
  }

  const PLAYBACK_SESSION_KEY = 'sleevePlaybackSession.v1';
  let isRestoringPlaybackSession = false;
  let lastPlaybackSessionWriteAt = 0;

  function savePlaybackState(forceSessionSave = false){
    try {
      const currentTrack = currentIndex >= 0 ? playlist[currentIndex] : null;
      const currentDuration = currentEngine === 'wasm'
        ? (wasmBuffer ? wasmBuffer.duration : 0)
        : currentEngine === 'stems'
          ? (typeof getStemDuration === 'function' ? getStemDuration() : 0)
          : (mediaEl && mediaEl.duration ? mediaEl.duration : 0);
      const currentTime = currentEngine === 'wasm'
        ? (wasmPlaying ? getWasmCurrentTime() : wasmOffset)
        : currentEngine === 'stems'
          ? (typeof getStemTime === 'function' ? getStemTime() : 0)
          : (mediaEl ? mediaEl.currentTime || 0 : 0);
      const isPlaying = currentTrack ? (
        currentEngine === 'wasm' ? !!wasmPlaying
          : currentEngine === 'stems'
            ? Object.values(stemAudio || {}).some(audio => audio && !audio.paused)
            : !!(mediaEl && !mediaEl.paused)
      ) : false;
      const pendingTime = pendingPlaybackRestore && currentTrack
        && String(pendingPlaybackRestore.trackId) === String(currentTrack.id)
        ? Number(pendingPlaybackRestore.currentTime)
        : null;
      const sessionTime = Number.isFinite(pendingTime) && pendingTime >= 0 ? pendingTime : currentTime;
      const payload = {
        id: currentTrack ? currentTrack.id : null,
        title: currentTrack ? currentTrack.title : 'Nothing playing',
        kind: currentTrack ? currentTrack.kind : null,
        artist: currentTrack ? (currentTrack.artist || null) : null,
        album: currentTrack ? (currentTrack.album || null) : null,
        year: currentTrack ? (currentTrack.year || null) : null,
        genre: currentTrack ? (currentTrack.genre || null) : null,
        thumbUrl: currentTrack ? (currentTrack.thumbUrl || (albumArtForTrack(currentTrack) || {}).url || null) : null,
        isPlaying,
        currentTime,
        duration: currentDuration,
        volume: parseFloat(volBar.value) || 0,
        speed: currentSpeed,
        updatedAt: Date.now(),
      };
      localStorage.setItem(MINI_STATE_KEY, JSON.stringify(payload));
      const now = Date.now();
      if (currentTrack && !isRestoringPlaybackSession
        && (forceSessionSave || now - lastPlaybackSessionWriteAt >= 1000)) {
        const session = {
          version: 1,
          trackId: currentTrack.id,
          queueIds: Array.isArray(queueIds) ? queueIds.slice() : [],
          manualQueueIds: Array.isArray(manualQueueIds) ? manualQueueIds.slice() : [],
          shuffleEnabled: !!shuffleEnabled,
          repeatMode,
          currentTime: sessionTime,
          duration: Number(currentDuration) || 0,
          volume: Number.isFinite(Number(volBar.value)) ? Number(volBar.value) : 1,
          speed: Number(currentSpeed) || 1,
          wasPlaying: !!isPlaying,
          updatedAt: now
        };
        localStorage.setItem(PLAYBACK_SESSION_KEY, JSON.stringify(session));
        lastPlaybackSessionWriteAt = now;
      }
      if (miniPlayerWindow && !miniPlayerWindow.closed) {
        try { miniPlayerWindow.postMessage({ source: 'sleeve-main-player' }, window.location.origin); } catch (e) {}
      }
    } catch (e) {}
  }

  window.addEventListener('pagehide', () => savePlaybackState(true));
  window.addEventListener('beforeunload', () => savePlaybackState(true));
  window.setInterval(() => savePlaybackState(), 1000);

  function handleMiniPlayerAction(action, value){
    if (!action) return;
    const track = currentIndex >= 0 ? playlist[currentIndex] : null;
    switch (action){
      case 'togglePlay':
        if (currentIndex === -1){
          const order = getQueueOrder();
          if (order.length > 0) playTrackAt(order[0], true);
        } else {
          playBtn.click();
        }
        break;
      case 'prev':
        if (track) prevBtn.click();
        break;
      case 'next':
        if (track) nextBtn.click();
        break;
      case 'seek':
        if (track && Number.isFinite(Number(value))){
          if (currentEngine === 'wasm') wasmSeek(Number(value));
          else if (currentEngine === 'stems') seekStems(Number(value));
          else mediaEl.currentTime = Number(value);
        }
        break;
      case 'volume':
        if (Number.isFinite(Number(value))) setVolume(Number(value));
        break;
      default:
        break;
    }
  }

  window.addEventListener('message', (event) => {
    if (!event.data || event.data.source !== 'sleeve-mini-player') return;
    handleMiniPlayerAction(event.data.action, event.data.value);
  });

  const root = document.documentElement;

  function getAccentForeground(color){
    const match = String(color || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!match) return '#071019';
    let hex = match[1];
    if (hex.length === 3) hex = hex.split('').map(char => char + char).join('');
    const channels = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
    const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    // Choose whichever of near-black or white has the stronger WCAG contrast.
    return luminance > 0.179 ? '#071019' : '#ffffff';
  }

  function applySettings(){
    const accent = settings.accent === 'custom' && settings.accentCustom
      ? deriveAccentFromCustom(settings.accentCustom)
      : (ACCENTS[settings.accent] || ACCENTS.cyan);
    root.style.setProperty('--accent-blue', accent.blue);
    root.style.setProperty('--accent-blue-bright', accent.bright);
    root.style.setProperty('--accent-ice', accent.ice);
    root.style.setProperty('--on-accent', getAccentForeground(accent.blue));
    root.style.setProperty('--on-accent-bright', getAccentForeground(accent.bright));

    const theme = THEMES[settings.theme] || THEMES.navy;
    root.style.setProperty('--bg', theme.bg);
    root.style.setProperty('--bg-sidebar', theme.bgSidebar);
    root.style.setProperty('--bg-elevated', theme.bgElevated);
    root.style.setProperty('--bg-elevated-2', theme.bgElevated2);
    root.style.setProperty('--bg-card', theme.bgCard);
    root.style.setProperty('--bg-card-hover', theme.bgCardHover);
    root.style.setProperty('--text', theme.text || '#eef1f6');
    root.style.setProperty('--text-dim', theme.textDim || '#93a0b8');
    root.style.setProperty('--text-dimmer', theme.textDimmer || '#5a6b88');

    root.style.setProperty('--radius-card', `${settings.radius}px`);
    root.style.setProperty('--radius-thumb', `${settings.thumbRadius ?? settings.radius}px`);
    root.style.setProperty('--radius-preview', `${settings.previewRadius ?? settings.radius}px`);
    root.style.setProperty('--playlist-thumb-size', `${settings.playlistThumbSize ?? 24}px`);
    root.style.setProperty('--library-thumb-size', `${settings.libraryThumbSize ?? 34}px`);
    root.style.setProperty('--sidebar-width', `${settings.sidebarWidth ?? 260}px`);
    root.style.setProperty('--shadow-card', settings.cardShadow === false ? 'none' : '0 10px 24px rgba(0,0,0,0.35)');
    root.style.setProperty('--shadow-lift', settings.cardShadow === false ? 'none' : '0 18px 36px rgba(0,0,0,0.5)');
    root.style.setProperty('--line', settings.hairlines === false ? 'transparent' : 'rgba(220,230,245,0.08)');
    document.body.style.zoom = (settings.uiScale ?? 100) / 100;

    document.body.classList.toggle('style-glass', settings.cardStyle === 'glass');
    document.body.classList.toggle('style-flat', settings.cardStyle === 'flat');
    document.body.classList.toggle('style-outline', settings.cardStyle === 'outline');
    document.body.classList.toggle('compact-cards', !!settings.compactCards);
    document.body.classList.toggle('no-card-lift', !!settings.noCardLift);
    document.body.classList.toggle('soft-atmosphere', !!settings.atmosphere);
    document.body.classList.toggle('high-contrast', !!settings.highContrast);
    document.body.classList.toggle('no-hairlines', settings.hairlines === false);
    document.body.classList.toggle('patterned-page', !!settings.pattern);
    document.body.classList.toggle('theme-paper', settings.theme === 'paper');
    document.body.classList.toggle('thumbnail-fit', settings.thumbnailFit === 'contain');
    document.body.classList.toggle('font-sans', settings.font === 'sans');
    document.body.classList.toggle('reduce-motion', !!settings.reduceMotion);
    document.body.classList.toggle('row-compact', settings.rowDensity === 'compact');
    document.body.classList.toggle('bold-titles', !!settings.boldTitles);
    document.body.classList.toggle('active-glow', !!settings.activeGlow);
    document.body.classList.toggle('sidebar-blur', !!settings.sidebarBlur);
    document.body.classList.toggle('top-page-navigation', Object.values(settings.navPositions || {}).some(position => position === 'top'));
    
    document.body.classList.toggle('preset-sleeve', settings.appPreset === 'sleeve');
    document.body.classList.toggle('preset-spotify', settings.appPreset === 'spotify');
    document.body.classList.toggle('preset-amazonMusic', settings.appPreset === 'amazonMusic');
    document.documentElement.style.setProperty('--stage-artwork-blur', `${Math.max(0, Math.min(64, Number(settings.artworkBackgroundBlur ?? 38)))}px`);
    document.documentElement.style.setProperty('--stage-artwork-intensity', String(Math.max(0, Math.min(100, Number(settings.artworkBackgroundIntensity ?? 72))) / 100));
    document.documentElement.style.setProperty('--stage-artwork-saturation', `${Math.max(0, Math.min(200, Number(settings.artworkBackgroundSaturation ?? 125)))}%`);
    stagePanel.classList.toggle('artwork-background-enabled', settings.dynamicArtworkBackground !== false && !stagePanel.classList.contains('has-video'));
    document.body.classList.toggle('spotify-now-playing', settings.appPreset === 'spotify' && settings.showStage && !stagePanel.classList.contains('stage-closed'));
    
    cardGrid.classList.toggle('view-list', settings.view === 'list');
    cardGrid.classList.toggle('view-shelf', settings.view === 'shelf');
    if (settings.view === 'grid' || settings.view === 'shelf'){
      cardGrid.style.gridTemplateColumns = settings.view === 'shelf'
        ? ''
        : `repeat(auto-fill, minmax(${settings.cardSize}px, 1fr))`;
    }
    cardGrid.style.gap = `${settings.cardGap}px`;

    stagePanel.style.display = settings.showStage ? '' : 'none';
    setVideoMode(settings.videoSize);
  }

  function syncDrawerControls(){
    document.querySelectorAll('#accentSwatches .swatch').forEach(el => {
      el.classList.toggle('active', settings.accent === el.dataset.accent);
    });
    document.querySelectorAll('#themeSwatches .theme-swatch').forEach(el => {
      el.classList.toggle('active', settings.theme === el.dataset.theme);
    });
    document.getElementById('accentCustom').value = settings.accentCustom || '#17abe8';
    document.getElementById('radiusRange').value = settings.radius;
    document.getElementById('radiusValue').textContent = settings.radius;
    document.getElementById('thumbRadiusRange').value = settings.thumbRadius ?? settings.radius;
    document.getElementById('thumbRadiusValue').textContent = settings.thumbRadius ?? settings.radius;
    document.getElementById('previewRadiusRange').value = settings.previewRadius ?? settings.radius;
    document.getElementById('previewRadiusValue').textContent = settings.previewRadius ?? settings.radius;
    document.getElementById('playlistThumbSizeRange').value = settings.playlistThumbSize ?? 24;
    document.getElementById('playlistThumbSizeValue').textContent = `${settings.playlistThumbSize ?? 24}px`;
    document.getElementById('libraryThumbSizeRange').value = settings.libraryThumbSize ?? 34;
    document.getElementById('libraryThumbSizeValue').textContent = `${settings.libraryThumbSize ?? 34}px`;
    document.getElementById('sizeRange').value = settings.cardSize;
    document.getElementById('sizeValue').textContent = settings.cardSize;
    document.getElementById('gapRange').value = settings.cardGap;
    document.getElementById('gapValue').textContent = settings.cardGap;
    document.getElementById('sidebarWidthRange').value = settings.sidebarWidth ?? 260;
    document.getElementById('sidebarWidthValue').textContent = `${settings.sidebarWidth ?? 260}px`;
    document.getElementById('miniPlayerScaleRange').value = settings.miniPlayerScale ?? 100;
    document.getElementById('miniPlayerScaleValue').textContent = `${settings.miniPlayerScale ?? 100}%`;
    document.querySelectorAll('[data-nav-position]').forEach(select => {
      const id = select.dataset.navPosition;
      select.value = (settings.navPositions && settings.navPositions[id]) || (settings.topPageNavigation ? 'top' : 'bottom');
    });
    document.getElementById('uiScaleRange').value = settings.uiScale ?? 100;
    document.getElementById('uiScaleValue').textContent = `${settings.uiScale ?? 100}%`;
    document.getElementById('toggleStage').checked = settings.showStage;
    document.getElementById('toggleAutoplay').checked = settings.autoplayNext;
    document.getElementById('toggleReduceMotion').checked = settings.reduceMotion;
    document.getElementById('toggleDetailedAlbum').checked = settings.detailedAlbumView;
    document.getElementById('toggleDetailedPlaylist').checked = settings.detailedPlaylistView;
    document.getElementById('toggleAlbumTrackOrder').checked = settings.albumTrackOrder;
    document.getElementById('toggleAlbumArtThumb').checked = settings.albumArtAsTrackThumb;
    document.getElementById('toggleCompactCards').checked = !!settings.compactCards;
    document.getElementById('toggleNoCardLift').checked = !!settings.noCardLift;
    document.getElementById('toggleAtmosphere').checked = !!settings.atmosphere;
    document.getElementById('toggleHighContrast').checked = !!settings.highContrast;
    document.getElementById('togglePattern').checked = !!settings.pattern;
    document.getElementById('toggleNowPlayingThumb').checked = !!settings.nowPlayingThumb;
    document.getElementById('toggleDynamicArtworkBackground').checked = settings.dynamicArtworkBackground !== false;
    document.getElementById('artworkBackgroundBlurRange').value = settings.artworkBackgroundBlur ?? 38;
    document.getElementById('artworkBackgroundBlurValue').textContent = `${settings.artworkBackgroundBlur ?? 38}px`;
    document.getElementById('artworkBackgroundIntensityRange').value = settings.artworkBackgroundIntensity ?? 72;
    document.getElementById('artworkBackgroundIntensityValue').textContent = `${settings.artworkBackgroundIntensity ?? 72}%`;
    document.getElementById('artworkBackgroundSaturationRange').value = settings.artworkBackgroundSaturation ?? 125;
    document.getElementById('artworkBackgroundSaturationValue').textContent = `${settings.artworkBackgroundSaturation ?? 125}%`;
    document.getElementById('visualizerStyleSelect').value = settings.visualizerStyle || 'off';
    document.getElementById('toggleLyricsVisualizerBackground').checked = !!settings.lyricsVisualizerBackground;
    document.getElementById('visualizerColorInput').value = settings.visualizerColor || '#72c8ff';
    document.getElementById('visualizerSensitivityRange').value = settings.visualizerSensitivity ?? 1.25;
    document.getElementById('visualizerSensitivityValue').textContent = `${Number(settings.visualizerSensitivity ?? 1.25).toFixed(2)}×`;
    document.getElementById('visualizerBarCountRange').value = settings.visualizerBarCount ?? 48;
    document.getElementById('visualizerBarCountValue').textContent = String(settings.visualizerBarCount ?? 48);
    document.getElementById('visualizerSpeedRange').value = settings.visualizerSpeed ?? 1;
    document.getElementById('visualizerSpeedValue').textContent = `${Number(settings.visualizerSpeed ?? 1).toFixed(1)}×`;
    document.getElementById('toggleCardShadow').checked = settings.cardShadow !== false;
    document.getElementById('toggleBoldTitles').checked = !!settings.boldTitles;
    document.getElementById('toggleHairlines').checked = settings.hairlines !== false;
    document.getElementById('toggleActiveGlow').checked = !!settings.activeGlow;
    document.getElementById('toggleSidebarBlur').checked = !!settings.sidebarBlur;
    setSegmented('cardStyleSeg', settings.cardStyle);
    setSegmented('fontSeg', settings.font);
    setSegmented('viewSeg', settings.view);
    setSegmented('thumbnailFitSeg', settings.thumbnailFit || 'cover');
    setSegmented('rowDensitySeg', settings.rowDensity || 'comfortable');
    setSegmented('appStyleSeg', settings.appPreset || 'sleeve');
  }

  function setSegmented(id, value){
    document.querySelectorAll(`#${id} button`).forEach(btn => {
      btn.classList.toggle('active', btn.dataset.value === value);
    });
  }

  function updateSetting(patch){
    Object.assign(settings, patch);
    saveSettings();
    applySettings();
  }

  function applyPreset(key){
    const preset = APP_PRESETS[key];
    if (!preset) return;
    if (key === 'amazonMusic'){
      currentView = { type: 'home' };
      amazonHomeFilter = null;
      amazonMusicPage = 1;
    }
    updateSetting(Object.assign({ appPreset: key }, preset));
    applyTopPageNavigation();
    syncDrawerControls();
    updateLyricsToggleVisibility();
    scheduleRender(searchInput.value);
  }

  // Drawer open/close
  const navCustomize = document.getElementById('navCustomize');
  const mainNav = document.querySelector('.sidebar .nav');
  const topPageNav = document.getElementById('topPageNav');
  const topPageNavItems = [
    document.getElementById('navHome'),
    document.getElementById('navArtists'),
    document.getElementById('navBrowse'),
    document.getElementById('navStats'),
    document.getElementById('navHistory')
  ];
  const spotifyLibrarySidebar = document.querySelector('.sidebar');
  document.querySelectorAll('.spotify-library-filter').forEach(button => {
    button.addEventListener('click', () => {
      const selectedSection = button.dataset.librarySection;
      spotifyLibrarySidebar.classList.toggle('spotify-library-tracks', selectedSection === 'tracks');
      spotifyLibrarySidebar.classList.toggle('spotify-library-albums', selectedSection === 'albums');
      document.querySelectorAll('.spotify-library-filter').forEach(filter => {
        const selected = filter === button;
        filter.classList.toggle('active', selected);
        filter.setAttribute('aria-pressed', String(selected));
      });
      if (selectedSection === 'albums') renderSpotifyAlbumList();
    });
  });
  const customizeDrawer = document.getElementById('customizeDrawer');
  const drawerOverlay = document.getElementById('drawerOverlay');
  const drawerClose = document.getElementById('drawerClose');

  const resourceUpdatesCheckBtn = document.getElementById('resourceUpdatesCheckBtn');
  const resourceUpdatesRestartBtn = document.getElementById('resourceUpdatesRestartBtn');
  const resourceUpdatesStatus = document.getElementById('resourceUpdatesStatus');
  const resourceUpdatesAutoCheckToggle = document.getElementById('resourceUpdatesAutoCheckToggle');

  async function refreshResourceAutoCheckPreference() {
    if (!resourceUpdatesAutoCheckToggle || !window.electronAPI?.getResourceAutoCheckPreferences) return;
    try {
      const preferences = await window.electronAPI.getResourceAutoCheckPreferences();
      resourceUpdatesAutoCheckToggle.checked = preferences?.automaticChecks === true;
    } catch (error) {
      console.warn('[Sleeve resources] Could not read automatic check preference:', error);
    }
  }

  if (resourceUpdatesAutoCheckToggle) {
    resourceUpdatesAutoCheckToggle.addEventListener('change', async () => {
      const requestedValue = resourceUpdatesAutoCheckToggle.checked;
      resourceUpdatesAutoCheckToggle.disabled = true;
      try {
        const preferences = await window.electronAPI.setResourceAutoChecks(requestedValue);
        resourceUpdatesAutoCheckToggle.checked = preferences?.automaticChecks === true;
      } catch (error) {
        resourceUpdatesAutoCheckToggle.checked = !requestedValue;
        if (resourceUpdatesStatus) {
          resourceUpdatesStatus.textContent = error?.message || 'Could not save the automatic update setting.';
        }
      } finally {
        resourceUpdatesAutoCheckToggle.disabled = false;
      }
    });
  }

  function formatResourceUpdateBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return value + ' B';
    if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
    return (value / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function renderResourceUpdateStatus(status) {
    if (!resourceUpdatesStatus || !resourceUpdatesRestartBtn) return;
    const current = status && typeof status === 'object' ? status : { status: 'idle' };
    resourceUpdatesRestartBtn.disabled = current.status !== 'staged';

    if (current.status === 'staged') {
      const count = Number(current.fileCount) || 0;
      const noun = count === 1 ? 'file has' : 'files have';
      resourceUpdatesStatus.textContent = count + ' file ' + noun +
        ' been downloaded and verified (' + formatResourceUpdateBytes(current.bytes) +
        '). Restart Sleeve to apply the update.';
    } else if (current.status === 'up-to-date') {
      resourceUpdatesStatus.textContent = 'Sleeve is up to date.';
    } else if (current.status === 'applied') {
      resourceUpdatesStatus.textContent = 'The prepared Sleeve update was installed successfully at startup.';
    } else if (current.status === 'active') {
      resourceUpdatesStatus.textContent = 'Managed Sleeve updates are active.';
    } else if (current.status === 'error') {
      resourceUpdatesStatus.textContent = current.message || 'The Sleeve update check failed. Please try again.';
    } else {
      resourceUpdatesStatus.textContent = 'No Sleeve update check has been completed yet.';
    }
  }

  async function refreshResourceUpdateStatus() {
    if (!window.electronAPI?.getResourceUpdateStatus) return;
    try {
      const status = await window.electronAPI.getResourceUpdateStatus();
      renderResourceUpdateStatus(status);
    } catch (error) {
      renderResourceUpdateStatus({
        status: 'error',
        message: error && error.message ? error.message : 'Could not read Sleeve update status.'
      });
    }
  }

  function showSleeveUpdateDialog({ title = 'Sleeve has an update', message = 'A verified update is ready to install.', changelog = '', install = false } = {}) {
    let overlay = document.getElementById('sleeveUpdateOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'sleeveUpdateOverlay';
      overlay.className = 'sleeve-update-overlay';
      overlay.hidden = true;
      overlay.innerHTML = '<section class="sleeve-update-dialog" role="dialog" aria-modal="true" aria-labelledby="sleeveUpdateTitle"><h2 id="sleeveUpdateTitle"></h2><p class="sleeve-update-message"></p><div class="sleeve-update-changelog" hidden></div><div class="sleeve-update-actions"><button type="button" data-update-dismiss>Close</button><button type="button" class="sleeve-update-install" data-update-install>Install</button></div></section>';
      document.body.appendChild(overlay);
      overlay.querySelector('[data-update-dismiss]').addEventListener('click', () => { overlay.hidden = true; });
      overlay.addEventListener('click', event => { if (event.target === overlay) overlay.hidden = true; });
      overlay.querySelector('[data-update-install]').addEventListener('click', async () => {
        const button = overlay.querySelector('[data-update-install]');
        button.disabled = true;
        button.textContent = 'Restarting…';
        try {
          const result = await window.electronAPI?.restartToApplyResourceUpdates?.();
          if (!result?.ok) throw new Error(result?.error || 'The update could not be installed.');
        } catch (error) {
          button.disabled = false;
          button.textContent = 'Install';
          const messageEl = overlay.querySelector('.sleeve-update-message');
          messageEl.textContent = error?.message || 'Sleeve could not restart.';
        }
      });
    }
    overlay.querySelector('#sleeveUpdateTitle').textContent = title;
    overlay.querySelector('.sleeve-update-message').textContent = message;
    const notes = overlay.querySelector('.sleeve-update-changelog');
    notes.hidden = !changelog;
    notes.textContent = changelog;
    overlay.querySelector('[data-update-dismiss]').textContent = install ? 'Ignore' : 'Close';
    const installButton = overlay.querySelector('[data-update-install]');
    installButton.hidden = !install;
    installButton.disabled = false;
    installButton.textContent = 'Install';
    overlay.hidden = false;
  }

  window.electronAPI?.onResourceUpdateAvailable?.(status => {
    if (status?.status !== 'staged') return;
    showSleeveUpdateDialog({
      title: 'Sleeve has an update',
      message: 'A verified update is ready. Install now or ignore this notification and install later from Settings.',
      changelog: status.changelog || '',
      install: true
    });
    renderResourceUpdateStatus(status);
  });

  window.electronAPI?.consumeAppliedResourceChangelog?.().then(update => {
    if (!update) return;
    showSleeveUpdateDialog({
      title: 'Sleeve has been updated',
      message: 'Sleeve restarted and successfully installed the update.',
      changelog: update.changelog || 'The latest Sleeve application files were installed.',
      install: false
    });
  }).catch(error => console.warn('[Sleeve updater] Could not load update changelog:', error));

  if (resourceUpdatesCheckBtn) {
    resourceUpdatesCheckBtn.addEventListener('click', async () => {
      if (!window.electronAPI?.checkResourceUpdates) {
        renderResourceUpdateStatus({ status: 'error', message: 'Sleeve updates are unavailable in this build.' });
        return;
      }
      resourceUpdatesCheckBtn.disabled = true;
      resourceUpdatesCheckBtn.textContent = 'Checking…';
      resourceUpdatesStatus.textContent = 'Checking GitHub and verifying Sleeve application files…';
      try {
        const result = await window.electronAPI.checkResourceUpdates();
        renderResourceUpdateStatus(result);
        if (result?.status === 'staged') showSleeveUpdateDialog({ title: 'Sleeve has an update', message: 'A verified update is ready. Install now or ignore this notification and install later from Settings.', changelog: result.changelog || '', install: true });
      } catch (error) {
        renderResourceUpdateStatus({
          status: 'error',
          message: error && error.message ? error.message : 'Could not check for Sleeve updates.'
        });
      } finally {
        resourceUpdatesCheckBtn.disabled = false;
        resourceUpdatesCheckBtn.textContent = 'Check for Updates';
      }
    });
  }

  if (resourceUpdatesRestartBtn) {
    resourceUpdatesRestartBtn.addEventListener('click', async () => {
      if (resourceUpdatesRestartBtn.disabled || !window.electronAPI?.restartToApplyResourceUpdates) return;
      resourceUpdatesRestartBtn.disabled = true;
      resourceUpdatesStatus.textContent = 'Restarting Sleeve to apply the prepared resource update…';
      try {
        const result = await window.electronAPI.restartToApplyResourceUpdates();
        if (!result || !result.ok) {
          resourceUpdatesRestartBtn.disabled = false;
          resourceUpdatesStatus.textContent = result?.error || 'Sleeve could not restart to apply the update.';
        }
      } catch (error) {
        resourceUpdatesRestartBtn.disabled = false;
        resourceUpdatesStatus.textContent = error && error.message ? error.message : 'Sleeve could not restart.';
      }
    });
  }

  const repositoryFilesLoadBtn = document.getElementById('repositoryFilesLoadBtn');
  const repositoryFilesSearch = document.getElementById('repositoryFilesSearch');
  const repositoryFilesCount = document.getElementById('repositoryFilesCount');
  const repositoryFilesList = document.getElementById('repositoryFilesList');
  const repositoryFileDetails = document.getElementById('repositoryFileDetails');
  const repositoryFileMeta = document.getElementById('repositoryFileMeta');
  const repositoryFilePreview = document.getElementById('repositoryFilePreview');
  const repositoryFileDownloadBtn = document.getElementById('repositoryFileDownloadBtn');
  let repositoryFiles = [];
  let selectedRepositoryFile = null;

  function renderRepositoryFileList() {
    if (!repositoryFilesList) return;
    repositoryFilesList.replaceChildren();
    const query = (repositoryFilesSearch?.value || '').trim().toLowerCase();
    const matches = repositoryFiles.filter(file => file.path.toLowerCase().includes(query));
    for (const file of matches) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = file.path + '  ·  ' + formatResourceUpdateBytes(file.size) +
        (file.updateSupported ? '' : '  ·  inspection only');
      button.style.cssText = 'display:block;width:100%;text-align:left;padding:7px 9px;border:0;border-radius:6px;background:transparent;color:inherit;cursor:pointer;overflow-wrap:anywhere;';
      button.addEventListener('click', () => inspectRepositoryFile(file));
      repositoryFilesList.appendChild(button);
    }
    if (!matches.length) {
      const empty = document.createElement('div');
      empty.className = 'drawer-hint';
      empty.textContent = 'No matching repository files.';
      repositoryFilesList.appendChild(empty);
    }
  }

  async function inspectRepositoryFile(file) {
    if (!window.electronAPI?.inspectRepositoryFile) return;
    selectedRepositoryFile = file.path;
    repositoryFileDetails.style.display = 'block';
    repositoryFileMeta.textContent = 'Verifying ' + file.path + '…';
    repositoryFilePreview.textContent = '';
    repositoryFileDownloadBtn.disabled = true;
    try {
      const detail = await window.electronAPI.inspectRepositoryFile(file.path);
      repositoryFileMeta.textContent = detail.path + ' · ' + formatResourceUpdateBytes(detail.size) +
        ' · Git blob ' + detail.blobSha + (detail.objectType === 'symlink' ? ' · symbolic-link entry' : '');
      repositoryFilePreview.textContent = detail.isText
        ? detail.preview + (detail.previewTruncated ? '\n\n[Preview truncated at 64,000 characters. Download to inspect the complete file.]' : '')
        : 'This file is binary or larger than the inline preview limit. Download it to inspect its contents.';
      repositoryFileDownloadBtn.disabled = false;
    } catch (error) {
      repositoryFileMeta.textContent = error?.message || 'Could not inspect this repository file.';
    }
  }

  if (repositoryFilesLoadBtn) repositoryFilesLoadBtn.addEventListener('click', async () => {
    repositoryFilesLoadBtn.disabled = true;
    repositoryFilesCount.textContent = 'Loading the complete GitHub repository tree…';
    try {
      const result = await window.electronAPI.listRepositoryFiles();
      repositoryFiles = Array.isArray(result.files) ? result.files : [];
      repositoryFilesCount.textContent = repositoryFiles.length + ' tracked files · commit ' + result.commit.slice(0, 12);
      renderRepositoryFileList();
    } catch (error) {
      repositoryFilesCount.textContent = error?.message || 'Could not load repository files.';
    } finally {
      repositoryFilesLoadBtn.disabled = false;
    }
  });
  if (repositoryFilesSearch) repositoryFilesSearch.addEventListener('input', renderRepositoryFileList);
  if (repositoryFileDownloadBtn) repositoryFileDownloadBtn.addEventListener('click', async () => {
    if (!selectedRepositoryFile || !window.electronAPI?.downloadRepositoryFile) return;
    repositoryFileDownloadBtn.disabled = true;
    repositoryFileMeta.textContent = 'Preparing verified download…';
    try {
      const result = await window.electronAPI.downloadRepositoryFile(selectedRepositoryFile);
      if (result.canceled) repositoryFileMeta.textContent = 'Download canceled.';
      else repositoryFileMeta.textContent = 'Downloaded ' + selectedRepositoryFile + ' (' + formatResourceUpdateBytes(result.size) + ').';
    } catch (error) {
      repositoryFileMeta.textContent = error?.message || 'Download failed.';
    } finally {
      repositoryFileDownloadBtn.disabled = false;
    }
  });

  function initializeSettingsTabs() {
    if (!customizeDrawer || customizeDrawer.dataset.tabsReady === 'true') return;
    const body = customizeDrawer.querySelector('.drawer-body');
    if (!body) return;
    customizeDrawer.dataset.tabsReady = 'true';

    const tabs = [
      { id: 'customization', label: 'Customization' },
      { id: 'library', label: 'Library' },
      { id: 'playback', label: 'Playback' },
      { id: 'updates', label: 'Updates' },
      { id: 'network', label: 'Local Network' },
      { id: 'help', label: 'Help' }
    ];
    const nav = document.createElement('nav');
    nav.className = 'settings-tab-sidebar';
    nav.setAttribute('aria-label', 'Settings sections');
    nav.innerHTML = tabs.map((tab, index) =>
      '<button type="button" class="settings-tab-button' + (index === 0 ? ' active' : '') +
      '" data-settings-tab="' + tab.id + '" aria-selected="' + (index === 0 ? 'true' : 'false') +
      '" role="tab">' + tab.label + '</button>'
    ).join('');

    const help = document.createElement('section');
    help.className = 'settings-help-panel';
    help.dataset.settingsTab = 'help';
    help.hidden = true;
    help.setAttribute('role', 'tabpanel');
    help.innerHTML = `
      <div class="settings-help-intro"><span class="artist-radio-eyebrow">THE SLEEVE GUIDE</span><h2>Welcome to Sleeve</h2><p>A beginner-friendly guide to setting up your music library, finding your way around, and using Sleeve's listening and audio tools.</p></div>
      <details open><summary>1. Start here: add your music</summary><ol><li>Choose <strong>Add media</strong> to pick individual audio or video files, or <strong>Add folder</strong> to import a music folder.</li><li>Wait for Sleeve to read the files and their available track information.</li><li>Your imported items appear in the Home library. Sleeve stores its library information locally so it can remember your collection between launches.</li><li>You can also choose a watched folder to have Sleeve monitor a selected folder for new files. Folder watching is optional and can be stopped from the app.</li></ol><p>Sleeve plays local media files; adding a track to Sleeve does not move or delete the original file.</p></details>
      <details><summary>2. Home and your library</summary><ul><li><strong>Your Library</strong> is the collection of tracks you have added to Sleeve.</li><li>Use the search box to find music by the information Sleeve has indexed.</li><li>Use the sort control to sort by title, artist, album, recently added, or most played.</li><li>Switch between the flat list and grouped library views to browse tracks in different ways.</li><li>Open an album or artist card to browse that part of your collection.</li><li>Pin an album to keep a full album card at the top of Home; select its pinned control again to unpin it.</li><li>Artist Radios create a listening mix around an artist in your library. Open a radio card or use Play radio.</li></ul></details>
      <details><summary>3. Play music and control playback</summary><ul><li>Select a track to start playback. Use the player controls for play or pause, previous, next, and seeking through the track.</li><li>The Now Playing area shows the current track and its artwork or video preview when available.</li><li>Use the volume control to change Sleeve's playback volume.</li><li>Use the output-device setting to choose where Sleeve sends audio, or refresh the available devices if one is missing.</li><li>Video files can play in the player; the video preview includes picture-in-picture where supported by the operating system.</li></ul></details>
      <details><summary>4. Queue and playlists</summary><ul><li>The queue shows what Sleeve is set to play next. Open it from the player controls.</li><li>Shuffle the queue or clear it using the queue actions.</li><li>Adding a track to the queue places it in the upcoming playback list without replacing the current listening context.</li><li>Create playlists from the Playlists area, then add tracks and select a playlist to browse or play it.</li><li>When you start a track from an album or playlist, Sleeve uses that album or playlist as the playback context.</li><li>Playlist tracks can be reordered where drag handles are shown.</li></ul></details>
      <details><summary>5. Artists, albums, Browse, and Find Music</summary><ul><li>Open Artists to browse artists represented in your local library, then select one to see its albums.</li><li>Album pages organize the tracks that belong to an album.</li><li>Browse provides additional ways to explore the music catalog available in your library, including supported year and genre groupings.</li><li>Find Music provides music discovery and catalog search tools. Availability and import options depend on the source and the individual result.</li><li>Artist profiles and radio recommendations may show extra discovery information when Sleeve has retrieved it; local-library information remains available without it.</li></ul></details>
      <details><summary>6. Lyrics and listening history</summary><ul><li>Open the Lyrics view for the current track when lyrics are available or have been added.</li><li>The lyrics tools include editing and timed-line synchronization: use the sync controls to tag a line at the current playback position, restart timing, and save the lyrics.</li><li>Listening History records your listening activity. Use its date filters to view all time, today, this week, or this month.</li><li>Use Clear history only if you want to remove the saved listening-history record.</li></ul></details>
      <details><summary>7. Sound tools: equalizer, visualizers, and stems</summary><ul><li>The equalizer lets you adjust bass, mids, and treble, choose a preset, or reset the EQ.</li><li>Audio visualizers can be turned off or set to spectrum bars, circular, or waveform styles. Their color and sensitivity can be adjusted in Settings.</li><li>Stem separation uses the Demucs engine to split a supported song into vocals, drums, bass, and other. Once stems are available, use the individual stem controls to adjust their levels.</li><li>Stem separation requires the separately installed Python, Demucs, PyTorch, and related dependencies described in the project setup guidance. Processing can take time and generated stems use disk space.</li><li>Audio restoration tools can check and set up the restoration engine, then process a selected audio file when the required dependencies are available.</li></ul></details>
      <details><summary>8. Video playlists and media details</summary><ul><li>Sleeve can import and play supported video files alongside audio.</li><li>Video playlists provide a separate place to organize video items.</li><li>Track and media actions are available from the item's context menu or more-actions button when shown.</li></ul></details>
      <details><summary>9. Statistics and media management</summary><ul><li>Statistics summarizes listening and library information available to Sleeve.</li><li>Use the duplicate-detection scan in Settings → Library to review possible duplicate tracks. Review groups before removing copies; removing an item from Sleeve's library does not delete the original file from your computer.</li><li>Thumbnail tools let you clear cached artwork or thumbnails if you need Sleeve to rebuild them.</li></ul></details>
      <details><summary>10. Share a library with another Sleeve</summary><ol><li>On the computer with the music, open Settings → Local Network and choose Start sharing.</li><li>Use the temporary pairing code shown by Sleeve on the other device to pair it.</li><li>On the other Sleeve, choose Find Sleeve devices, select the host, enter the pairing code, and choose Pair device.</li><li>After pairing, select the shared library to browse its tracks, albums, artists, genres, or playlists.</li><li>Stop sharing when you no longer want this computer to host its library.</li></ol><p>Local network sharing is intended for a trusted private network. The app currently warns that this traffic is not encrypted, so do not use it on an untrusted network.</p></details>
      <details><summary>11. Customize Sleeve</summary><ul><li>Open Settings → Customization to choose a Sleeve, Spotify-inspired, or Amazon Music-inspired preset.</li><li>Choose a theme collection, accent color, background theme, and custom color.</li><li>Adjust thumbnail sizes, corner roundness, card style, compact cards, shadows, title weight, hover effects, glow, blur, divider lines, and background artwork effects.</li><li>Use the layout controls for library view, card size, sidebar width, spacing, video-player size, and overall app scale.</li><li>Changes are applied to the interface; they do not alter your original music files.</li></ul></details>
      <details><summary>12. Updates and repository browser</summary><ul><li>Open Settings → Updates and choose Check for Updates to compare your installed Sleeve files with the project's published repository.</li><li>When Sleeve finds a verified update, it offers Ignore or Install. Ignore dismisses the prompt; it does not delete the staged update.</li><li>Install restarts Sleeve and applies the staged update. The update summary appears after restart.</li><li>Enable Check automatically to let Sleeve check at startup and periodically while it is open.</li><li>The repository file browser can list tracked project files, inspect text files, and download a selected file without installing or executing it.</li></ul></details>
      <details><summary>13. Settings, presets, and troubleshooting</summary><ul><li>Settings is divided into tabs. Choose a tab in the left sidebar to see its controls.</li><li>If a device is missing from the audio-output list, refresh the device list and check that the operating system recognizes it.</li><li>If a feature that uses an optional engine is unavailable, open its section and use the engine's check/setup controls. Follow the setup requirements shown in Sleeve.</li><li>If a library item is missing, check that its original file still exists and re-add the file or folder if necessary.</li></ul></details>
      <p class="settings-help-footnote">This guide describes the features exposed in the current Sleeve interface. Some discovery, lyrics, restoration, and AI-processing capabilities depend on external services, optional engines, or supported media.</p>
    `;

    body.insertBefore(nav, body.firstChild);
    body.appendChild(help);

    let activeTab = 'customization';
    let currentSection = 'customization';
    const sectionTitle = element => {
      const title = element.querySelector('.drawer-section-title');
      return (title?.textContent || element.textContent || '').trim().toLowerCase();
    };
    Array.from(body.children).forEach(element => {
      if (element === nav || element === help) return;
      const heading = element.classList?.contains('settings-customize-heading')
        ? element.textContent.trim().toLowerCase() : '';
      if (heading === 'updates') currentSection = 'updates';
      else if (heading === 'local network') currentSection = 'network';
      else if (heading === 'customize') currentSection = 'customization';
      else {
        const title = sectionTitle(element);
        if (title.includes('duplicate') || title === 'stats') currentSection = 'library';
        else if (title.includes('audio visualizer') || title.includes('audio output') || title === 'behavior') currentSection = 'playback';
        else if (['headings','library view','sidebar row density','card size','video player size','spacing','main sidebar width','overall app scale','mini player size','navigation','navigation placement'].includes(title)) currentSection = 'customization';
      }
      element.dataset.settingsTab = currentSection;
      element.classList.add('settings-tab-content');
    });

    const activateTab = id => {
      activeTab = id;
      nav.querySelectorAll('[data-settings-tab]').forEach(button => {
        const selected = button.dataset.settingsTab === id;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-selected', String(selected));
      });
      body.querySelectorAll(':scope > .settings-tab-content, :scope > .settings-help-panel').forEach(element => {
        element.hidden = element.dataset.settingsTab !== id;
      });
      body.querySelectorAll(':scope > .settings-tab-content').forEach(element => {
        if (element.dataset.settingsTab === id) element.hidden = false;
      });
    };
    nav.addEventListener('click', event => {
      const button = event.target.closest('[data-settings-tab]');
      if (button) activateTab(button.dataset.settingsTab);
    });
    activateTab(activeTab);
  }

  function openDrawer(){
    const mainContent = document.querySelector('.main-content');
    if (mainContent && customizeDrawer.parentElement !== mainContent) mainContent.appendChild(customizeDrawer);
    document.body.classList.add('settings-page-active');
    customizeDrawer.classList.add('open');
    drawerOverlay.classList.remove('open');
    navCustomize.classList.add('active');

    createAudioOutputControls();
    initializeSettingsTabs();
    syncDrawerControls();
    syncAudioOutputControls();

    renderStats();
    refreshResourceUpdateStatus();
    refreshResourceAutoCheckPreference();
}
  function applyTopPageNavigation(){
    if (!mainNav || !topPageNav) return;
    const positions = settings.navPositions && typeof settings.navPositions === 'object' ? settings.navPositions : {};
    // Re-evaluate the complete navigation collection so newly registered tabs
    // (including Find Music) receive the same independent placement control.
    const items = Array.from(document.querySelectorAll('.sidebar .nav .nav-item, .top-page-nav .nav-item'));
    items.forEach(item => {
      const key = item.id || item.dataset.navId;
      const legacyTop = !!settings.topPageNavigation;
      const position = positions[key] || (legacyTop && key !== 'navCustomize' ? 'top' : 'bottom');
      (position === 'top' ? topPageNav : mainNav).appendChild(item);
    });
  }
  window.addEventListener('sleeve:navigation-items-ready', applyTopPageNavigation);
  function closeDrawer(){
    customizeDrawer.classList.remove('open');
    drawerOverlay.classList.remove('open');
    document.body.classList.remove('settings-page-active');
    navCustomize.classList.remove('active');
  }
  navCustomize.addEventListener('click', () => {
    if (document.body.classList.contains('settings-page-active')) closeDrawer(); else openDrawer();
  });
  drawerClose.addEventListener('click', closeDrawer);
  document.addEventListener('click', event => {
    const tab = event.target.closest('.nav-item');
    if (tab && tab.id !== 'navCustomize' && document.body.classList.contains('settings-page-active')) closeDrawer();
  }, true);
  drawerOverlay.addEventListener('click', closeDrawer);

  // App style presets
  document.querySelectorAll('#appStyleSeg button').forEach(btn => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.value));
  });

  // Accent swatches
  document.querySelectorAll('#accentSwatches .swatch').forEach(el => {
    el.addEventListener('click', () => {
      updateSetting({ accent: el.dataset.accent });
      syncDrawerControls();
    });
  });
  document.getElementById('accentCustom').addEventListener('input', (e) => {
    updateSetting({ accent: 'custom', accentCustom: e.target.value });
    syncDrawerControls();
  });

  // Theme swatches
  document.querySelectorAll('#themeSwatches .theme-swatch').forEach(el => {
    el.addEventListener('click', () => {
      updateSetting({ theme: el.dataset.theme });
      syncDrawerControls();
    });
  });

  // Corner roundness
  document.getElementById('radiusRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('radiusValue').textContent = v;
    updateSetting({ radius: v });
  });

  // Card style / font / view segmented controls
  document.querySelectorAll('#cardStyleSeg button').forEach(btn => {
    btn.addEventListener('click', () => { updateSetting({ cardStyle: btn.dataset.value }); setSegmented('cardStyleSeg', btn.dataset.value); });
  });
  document.querySelectorAll('#fontSeg button').forEach(btn => {
    btn.addEventListener('click', () => { updateSetting({ font: btn.dataset.value }); setSegmented('fontSeg', btn.dataset.value); });
  });
  document.querySelectorAll('#viewSeg button').forEach(btn => {
    btn.addEventListener('click', () => { updateSetting({ view: btn.dataset.value }); setSegmented('viewSeg', btn.dataset.value); });
  });
  document.querySelectorAll('#thumbnailFitSeg button').forEach(btn => {
    btn.addEventListener('click', () => {
      updateSetting({ thumbnailFit: btn.dataset.value });
      setSegmented('thumbnailFitSeg', btn.dataset.value);
    });
  });

  // Card size / spacing
  document.getElementById('sizeRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('sizeValue').textContent = v;
    updateSetting({ cardSize: v });
    queueVirtualScrollRender();
  });
  document.getElementById('gapRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('gapValue').textContent = v;
    updateSetting({ cardGap: v });
    queueVirtualScrollRender();
  });
  document.getElementById('sidebarWidthRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('sidebarWidthValue').textContent = `${v}px`;
    updateSetting({ sidebarWidth: v });
    queueVirtualScrollRender();
  });

  // Toggles
  document.getElementById('toggleStage').addEventListener('change', (e) => updateSetting({ showStage: e.target.checked }));
  document.getElementById('toggleAutoplay').addEventListener('change', (e) => updateSetting({ autoplayNext: e.target.checked }));
  document.getElementById('toggleReduceMotion').addEventListener('change', (e) => updateSetting({ reduceMotion: e.target.checked }));
  document.getElementById('toggleDetailedAlbum').addEventListener('change', (e) => {
    updateSetting({ detailedAlbumView: e.target.checked });
    scheduleRender(searchInput.value);
  });
  document.getElementById('toggleDetailedPlaylist').addEventListener('change', (e) => {
    updateSetting({ detailedPlaylistView: e.target.checked });
    scheduleRender(searchInput.value);
  });
  document.getElementById('toggleAlbumTrackOrder').addEventListener('change', (e) => {
    updateSetting({ albumTrackOrder: e.target.checked });
    scheduleRender(searchInput.value);
  });
  document.getElementById('toggleAlbumArtThumb').addEventListener('change', (e) => {
    updateSetting({ albumArtAsTrackThumb: e.target.checked });
    scheduleRender(searchInput.value);
    if (currentIndex >= 0) updateNowPlayingArt(playlist[currentIndex]);
    savePlaybackState();
  });
  document.getElementById('toggleCompactCards').addEventListener('change', (e) => updateSetting({ compactCards: e.target.checked }));
  document.getElementById('toggleNoCardLift').addEventListener('change', (e) => updateSetting({ noCardLift: e.target.checked }));
  document.getElementById('toggleAtmosphere').addEventListener('change', (e) => updateSetting({ atmosphere: e.target.checked }));
  document.getElementById('toggleHighContrast').addEventListener('change', (e) => updateSetting({ highContrast: e.target.checked }));
  document.getElementById('togglePattern').addEventListener('change', (e) => updateSetting({ pattern: e.target.checked }));
  document.getElementById('toggleNowPlayingThumb').addEventListener('change', (e) => {
    updateSetting({ nowPlayingThumb: e.target.checked });
    if (currentIndex !== -1) updateNowPlayingArt(playlist[currentIndex]);
  });
  document.getElementById('toggleDynamicArtworkBackground').addEventListener('change', (e) => {
    updateSetting({ dynamicArtworkBackground: e.target.checked });
    if (currentIndex !== -1) updateNowPlayingArt(playlist[currentIndex]);
    if (currentView.type === 'playlist') scheduleRender(searchInput.value);
  });
  document.getElementById('artworkBackgroundBlurRange').addEventListener('input', (e) => {
    const value = Number(e.target.value);
    document.getElementById('artworkBackgroundBlurValue').textContent = `${value}px`;
    updateSetting({ artworkBackgroundBlur: value });
  });
  document.getElementById('artworkBackgroundIntensityRange').addEventListener('input', (e) => {
    const value = Number(e.target.value);
    document.getElementById('artworkBackgroundIntensityValue').textContent = `${value}%`;
    updateSetting({ artworkBackgroundIntensity: value });
  });
  document.getElementById('artworkBackgroundSaturationRange').addEventListener('input', (e) => {
    const value = Number(e.target.value);
    document.getElementById('artworkBackgroundSaturationValue').textContent = `${value}%`;
    updateSetting({ artworkBackgroundSaturation: value });
  });
  document.getElementById('visualizerStyleSelect').addEventListener('change', (e) => updateSetting({ visualizerStyle: e.target.value }));
  document.getElementById('toggleLyricsVisualizerBackground').addEventListener('change', (e) => updateSetting({ lyricsVisualizerBackground: e.target.checked }));
  document.getElementById('visualizerColorInput').addEventListener('input', (e) => updateSetting({ visualizerColor: e.target.value }));
  document.getElementById('visualizerSensitivityRange').addEventListener('input', (e) => {
    const value = Number(e.target.value);
    document.getElementById('visualizerSensitivityValue').textContent = `${value.toFixed(2)}×`;
    updateSetting({ visualizerSensitivity: value });
  });
  document.getElementById('visualizerBarCountRange').addEventListener('input', (e) => {
    const value = Number(e.target.value);
    document.getElementById('visualizerBarCountValue').textContent = String(value);
    updateSetting({ visualizerBarCount: value });
  });
  document.getElementById('visualizerSpeedRange').addEventListener('input', (e) => {
    const value = Number(e.target.value);
    document.getElementById('visualizerSpeedValue').textContent = `${value.toFixed(1)}×`;
    updateSetting({ visualizerSpeed: value });
  });
  document.getElementById('miniPlayerScaleRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('miniPlayerScaleValue').textContent = `${v}%`;
    updateSetting({ miniPlayerScale: v });
    if (miniPlayerWindow && !miniPlayerWindow.closed) {
      const { width, height } = getMiniPlayerWindowDimensions();
      try { miniPlayerWindow.resizeTo(width, height); } catch (e) {}
    }
  });

  // Thumbnail roundness (separate from overall corner roundness)
  document.getElementById('thumbRadiusRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('thumbRadiusValue').textContent = v;
    updateSetting({ thumbRadius: v });
  });
  document.getElementById('previewRadiusRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('previewRadiusValue').textContent = v;
    updateSetting({ previewRadius: v });
  });

  // Playlist thumbnail size (the small square art next to each playlist in the sidebar)
  document.getElementById('playlistThumbSizeRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('playlistThumbSizeValue').textContent = `${v}px`;
    updateSetting({ playlistThumbSize: v });
  });
  document.getElementById('libraryThumbSizeRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('libraryThumbSizeValue').textContent = `${v}px`;
    updateSetting({ libraryThumbSize: v });
  });

  // Overall app scale (zoom)
  document.getElementById('uiScaleRange').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    document.getElementById('uiScaleValue').textContent = `${v}%`;
    updateSetting({ uiScale: v });
  });

  // More customization toggles
  document.getElementById('toggleCardShadow').addEventListener('change', (e) => updateSetting({ cardShadow: e.target.checked }));
  document.getElementById('toggleBoldTitles').addEventListener('change', (e) => updateSetting({ boldTitles: e.target.checked }));
  document.getElementById('toggleHairlines').addEventListener('change', (e) => updateSetting({ hairlines: e.target.checked }));
  document.getElementById('toggleActiveGlow').addEventListener('change', (e) => updateSetting({ activeGlow: e.target.checked }));
  document.getElementById('toggleSidebarBlur').addEventListener('change', (e) => updateSetting({ sidebarBlur: e.target.checked }));
  document.querySelectorAll('[data-nav-position]').forEach(select => {
    select.addEventListener('change', () => {
      const navPositions = Object.assign({}, settings.navPositions || Object.fromEntries(['navHome','navArtists','navBrowse','navStats','navHistory','sleeveFindMusicButton','navCustomize'].map(id => [id, settings.topPageNavigation && id !== 'navCustomize' ? 'top' : 'bottom'])));
      navPositions[select.dataset.navPosition] = select.value;
      updateSetting({ navPositions, topPageNavigation:false });
      applyTopPageNavigation();
    });
  });

  // Sidebar row density
  document.querySelectorAll('#rowDensitySeg button').forEach(btn => {
    btn.addEventListener('click', () => {
      updateSetting({ rowDensity: btn.dataset.value });
      setSegmented('rowDensitySeg', btn.dataset.value);
    });
  });

  document.getElementById('resetSettingsBtn').addEventListener('click', () => {
    settings = Object.assign({}, DEFAULT_SETTINGS);
    saveSettings();
    applySettings();
    syncDrawerControls();
    applyTopPageNavigation();
  });

 loadSettings();
applySettings();
applyTopPageNavigation();

createAudioOutputControls();
startAudioOutputMonitoring();


  const ICON_PLAY = '<path d="M8 5v14l11-7z"/>';
  const ICON_PAUSE = '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>';
  const NOTE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  const FILM_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>';
  const PERSON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0 1 16 0v1"/></svg>';
  const CALENDAR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
  const GENRE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20.59 13.41 11 3.83A2 2 0 0 0 9.59 3.24L4 3v5.59a2 2 0 0 0 .59 1.41l9.58 9.58a2 2 0 0 0 2.83 0l3.59-3.59a2 2 0 0 0 0-2.83z"/><circle cx="7.5" cy="7.5" r="1.2" fill="currentColor" stroke="none"/></svg>';

  function iconFor(kind){ return kind === 'video' ? FILM_ICON : NOTE_ICON; }

  addBtn.addEventListener('click', () => fileInput.click());
  addBtnEmpty.addEventListener('click', () => fileInput.click());
