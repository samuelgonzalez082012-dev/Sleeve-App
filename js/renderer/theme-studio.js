/*
 * Sleeve Theme Studio
 *
 * Themes are structured design tokens, never executable CSS or HTML.
 * Individual appearance settings remain editable after a theme is selected.
 */
(function initSleeveThemeStudio() {
  const BUILTIN_THEMES = {
    obsidian: {
      name: 'Obsidian', description: 'Quiet graphite, ink-black layers and a violet signal.',
      palette: { bg:'#101014', bgSidebar:'#09090d', bgElevated:'#1a1a22', bgElevated2:'#252530', bgCard:'#17171e', bgCardHover:'#22222c', text:'#f2f0f8', textDim:'#aaa6b8', textDimmer:'#777386', accent:'#a78bfa' },
      design: { font:'sans', heading:'editorial', radius:14, spacing:18, playback:'pill' }
    },
    atelier: {
      name: 'Atelier', description: 'Warm paper, espresso ink and a record-shop editorial feel.',
      palette: { bg:'#e9e3d8', bgSidebar:'#d8d0c3', bgElevated:'#f2ede4', bgElevated2:'#fffaf1', bgCard:'#f5f0e8', bgCardHover:'#fffaf4', text:'#28231f', textDim:'#655b52', textDimmer:'#887c70', accent:'#9a6846' },
      design: { font:'sans', heading:'editorial', radius:8, spacing:22, playback:'soft' }
    },
    afterhours: {
      name: 'Afterhours', description: 'Midnight navy, icy cyan and subtle luminous surfaces.',
      palette: { bg:'#081321', bgSidebar:'#050d18', bgElevated:'#102238', bgElevated2:'#17324c', bgCard:'#0d1d30', bgCardHover:'#16304a', text:'#edf7ff', textDim:'#9eb7ca', textDimmer:'#66849c', accent:'#55d6f5' },
      design: { font:'sans', heading:'rounded', radius:16, spacing:18, playback:'pill' }
    },
    nocturne: {
      name: 'Nocturne', description: 'Plum shadows, oxblood warmth and muted rose highlights.',
      palette: { bg:'#1a111b', bgSidebar:'#100b12', bgElevated:'#291a2b', bgElevated2:'#38233a', bgCard:'#211522', bgCardHover:'#322034', text:'#f7edf3', textDim:'#c0a9b8', textDimmer:'#8e7182', accent:'#d982a5' },
      design: { font:'sans', heading:'editorial', radius:12, spacing:19, playback:'soft' }
    },
    lucent: {
      name: 'Lucent', description: 'Airy porcelain, soft silver and a calm periwinkle accent.',
      palette: { bg:'#edf0f5', bgSidebar:'#e0e5ed', bgElevated:'#f7f8fb', bgElevated2:'#ffffff', bgCard:'#f8f9fc', bgCardHover:'#ffffff', text:'#202633', textDim:'#596477', textDimmer:'#818b9a', accent:'#667bdc' },
      design: { font:'sans', heading:'rounded', radius:18, spacing:22, playback:'pill' }
    },
    analog: {
      name: 'Analog', description: 'Warm hi-fi black, smoked panels and amber hardware lights.',
      palette: { bg:'#171511', bgSidebar:'#0e0d0a', bgElevated:'#26231c', bgElevated2:'#363025', bgCard:'#201e18', bgCardHover:'#302c22', text:'#f2ead9', textDim:'#b9ad95', textDimmer:'#887b63', accent:'#e4ad54' },
      design: { font:'sans', heading:'mono', radius:5, spacing:16, playback:'square' }
    },
    evergreen: {
      name: 'Evergreen', description: 'Forest-green panels, sage details and warm natural neutrals.',
      palette: { bg:'#101a15', bgSidebar:'#09120e', bgElevated:'#1b2a21', bgElevated2:'#263b2e', bgCard:'#15231b', bgCardHover:'#21352a', text:'#edf3e9', textDim:'#afc1ae', textDimmer:'#788f7c', accent:'#91c69b' },
      design: { font:'sans', heading:'editorial', radius:13, spacing:20, playback:'soft' }
    },
    spotify: {
      name: 'Spotify', description: 'Pure black, charcoal panels and a vivid listening-green accent.',
      palette: { bg:'#000000', bgSidebar:'#000000', bgElevated:'#121212', bgElevated2:'#242424', bgCard:'#121212', bgCardHover:'#1f1f1f', text:'#ffffff', textDim:'#b3b3b3', textDimmer:'#777777', accent:'#1ed760' },
      design: { font:'sans', heading:'sans', radius:14, spacing:18, playback:'pill' }
    },
    deezer: {
      name: 'Deezer', description: 'Black and purple-gray surfaces with playful periwinkle highlights.',
      palette: { bg:'#000000', bgSidebar:'#121216', bgElevated:'#1c1c22', bgElevated2:'#292832', bgCard:'#18181f', bgCardHover:'#24242d', text:'#ffffff', textDim:'#b9b8c5', textDimmer:'#858493', accent:'#99b5fc' },
      design: { font:'sans', heading:'rounded', radius:15, spacing:19, playback:'soft' }
    },
    tidal: {
      name: 'Tidal', description: 'Near-pure black, restrained gray surfaces and crisp white controls.',
      palette: { bg:'#000000', bgSidebar:'#000000', bgElevated:'#171717', bgElevated2:'#242424', bgCard:'#151515', bgCardHover:'#242424', text:'#ffffff', textDim:'#b7b7b7', textDimmer:'#777777', accent:'#ffffff' },
      design: { font:'sans', heading:'sans', radius:5, spacing:16, playback:'square' }
    },
    qobuz: {
      name: 'Qobuz', description: 'Audiophile near-black surfaces with understated gold hardware details.',
      palette: { bg:'#141414', bgSidebar:'#111111', bgElevated:'#1d1d1d', bgElevated2:'#292929', bgCard:'#191919', bgCardHover:'#252525', text:'#ffffff', textDim:'#b7b7b7', textDimmer:'#858078', accent:'#d6a84f' },
      design: { font:'sans', heading:'editorial', radius:8, spacing:17, playback:'square' }
    },
    aurora: {
      name: 'Aurora', description: 'Deep neutral glass with a vivid orchid-to-cyan atmosphere.',
      palette: { bg:'#11121c', bgSidebar:'#090b13', bgElevated:'#1c2030', bgElevated2:'#292e43', bgCard:'#171a29', bgCardHover:'#252b40', text:'#f3f4ff', textDim:'#b0b5d0', textDimmer:'#777f9e', accent:'#b28cff' },
      design: { font:'sans', heading:'rounded', radius:17, spacing:20, playback:'pill' }
    },
    kinetic: {
      name: 'Kinetic', description: 'Modern graphite surfaces, crisp mint accents and clean rounded controls.',
      palette: { bg:'#111820', bgSidebar:'#0b1118', bgElevated:'#1a2630', bgElevated2:'#243541', bgCard:'#16222b', bgCardHover:'#20313d', text:'#f1f7f6', textDim:'#a8bbb9', textDimmer:'#718985', accent:'#65e6c2' },
      design: { font:'sans', heading:'sans', radius:18, spacing:21, playback:'pill' }
    }
  };

  const COLOR_KEYS = ['bg','bgSidebar','bgElevated','bgElevated2','bgCard','bgCardHover','text','textDim','textDimmer','accent'];
  const FONT_STACKS = {
    sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    rounded: '"Arial Rounded MT Bold", "Trebuchet MS", sans-serif',
    editorial: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
    mono: '"SFMono-Regular", Consolas, "Liberation Mono", monospace'
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  const validColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  const clamp = (value, min, max) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : min;
  };

  function ensureThemeSettings() {
    if (!Array.isArray(settings.customThemes)) settings.customThemes = [];
    const legacyThemes = { navy:'afterhours', charcoal:'obsidian', plum:'nocturne', forest:'evergreen', ocean:'afterhours', sunset:'analog', paper:'atelier', midnight:'obsidian' };
    if (legacyThemes[settings.theme]) settings.theme = legacyThemes[settings.theme];
    settings.customThemes = settings.customThemes
      .filter(theme => theme && typeof theme.id === 'string' && /^theme-[a-z0-9]+$/i.test(theme.id) &&
        theme.palette && COLOR_KEYS.every(key => validColor(theme.palette[key])) && theme.design && typeof theme.design === 'object')
      .map(theme => ({
        id:theme.id,
        name:typeof theme.name === 'string' ? theme.name.slice(0,32) : 'My Theme',
        description:typeof theme.description === 'string' ? theme.description.slice(0,100) : 'A custom Sleeve look',
        palette:Object.fromEntries(COLOR_KEYS.map(key => [key, theme.palette[key]])),
        design:{
          font:['sans','rounded','editorial','mono'].includes(theme.design.font) ? theme.design.font : 'sans',
          heading:['sans','rounded','editorial','mono'].includes(theme.design.heading) ? theme.design.heading : 'editorial',
          radius:clamp(theme.design.radius,0,28),
          spacing:clamp(theme.design.spacing,8,36),
          playback:['pill','soft','square'].includes(theme.design.playback) ? theme.design.playback : 'soft'
        }
      }));
    Object.values(BUILTIN_THEMES).forEach((theme, index) => {
      const key = Object.keys(BUILTIN_THEMES)[index];
      THEMES[key] = {
        bg:theme.palette.bg, bgSidebar:theme.palette.bgSidebar, bgElevated:theme.palette.bgElevated,
        bgElevated2:theme.palette.bgElevated2, bgCard:theme.palette.bgCard, bgCardHover:theme.palette.bgCardHover,
        text:theme.palette.text, textDim:theme.palette.textDim, textDimmer:theme.palette.textDimmer
      };
    });
    settings.customThemes.forEach(theme => {
      if (theme && typeof theme.id === 'string' && theme.palette && COLOR_KEYS.every(key => validColor(theme.palette[key]))) {
        THEMES['custom-' + theme.id] = {
          bg:theme.palette.bg, bgSidebar:theme.palette.bgSidebar, bgElevated:theme.palette.bgElevated,
          bgElevated2:theme.palette.bgElevated2, bgCard:theme.palette.bgCard, bgCardHover:theme.palette.bgCardHover,
          text:theme.palette.text, textDim:theme.palette.textDim, textDimmer:theme.palette.textDimmer
        };
      }
    });
  }

  function selectedDesign() {
    const custom = settings.customThemes.find(theme => 'custom-' + theme.id === settings.theme);
    return custom || BUILTIN_THEMES[settings.theme] || BUILTIN_THEMES.obsidian;
  }

  function applyThemeDesign() {
    ensureThemeSettings();
    const design = selectedDesign();
    const palette = design.palette;
    const root = document.documentElement;
    const accent = palette.accent;
    root.style.setProperty('--accent-blue', accent);
    root.style.setProperty('--accent-blue-bright', accent);
    root.style.setProperty('--accent-ice', accent);
    root.style.setProperty('--sans', FONT_STACKS[design.design.font] || FONT_STACKS.sans);
    root.style.setProperty('--serif', FONT_STACKS[design.design.heading] || FONT_STACKS.editorial);
    root.style.setProperty('--theme-space', clamp(design.design.spacing, 8, 36) + 'px');
    root.style.setProperty('--theme-control-radius', design.design.playback === 'pill' ? '999px' : (design.design.playback === 'square' ? '5px' : '10px'));
    document.body.classList.toggle('player-controls-pill', design.design.playback === 'pill');
    document.body.classList.toggle('player-controls-square', design.design.playback === 'square');
    document.body.classList.toggle('player-controls-soft', design.design.playback === 'soft');
    document.body.classList.toggle('theme-light', parseInt(palette.bg.slice(1,3),16) * 0.299 + parseInt(palette.bg.slice(3,5),16) * 0.587 + parseInt(palette.bg.slice(5,7),16) * 0.114 > 150);
    document.body.classList.toggle('theme-tidal', settings.theme === 'tidal');
    root.style.setProperty('--radius-card', clamp(settings.radius ?? design.design.radius, 0, 28) + 'px');
    root.style.setProperty('--theme-editorial-weight', design.design.heading === 'mono' ? '600' : '700');
  }

  function createThemePicker() {
    const host = document.getElementById('themeStudioThemeGrid');
    if (!host) return;
    host.replaceChildren();
    const all = Object.entries(BUILTIN_THEMES).map(([id, theme]) => ({ id, ...theme }))
      .concat(settings.customThemes.map(theme => ({ id:'custom-' + theme.id, ...theme })));
    all.forEach(theme => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'studio-theme-card';
      button.dataset.theme = theme.id;
      button.setAttribute('aria-pressed', String(settings.theme === theme.id));
      const swatches = document.createElement('span');
      swatches.className = 'studio-theme-swatches';
      [theme.palette.bg,theme.palette.bgElevated,theme.palette.accent].forEach(color => {
        const dot = document.createElement('i');
        dot.style.backgroundColor = color;
        swatches.appendChild(dot);
      });
      const name = document.createElement('strong');
      name.textContent = theme.name;
      const description = document.createElement('small');
      description.textContent = theme.description || 'Your custom Sleeve look';
      button.append(swatches,name,description);
      button.addEventListener('click', () => selectTheme(theme.id));
      host.appendChild(button);
    });
  }

  function selectTheme(id) {
    ensureThemeSettings();
    const theme = id.startsWith('custom-')
      ? settings.customThemes.find(item => 'custom-' + item.id === id)
      : BUILTIN_THEMES[id];
    if (!theme) return;
    settings.theme = id;
    settings.accent = 'custom';
    settings.accentCustom = theme.palette.accent;
    settings.radius = clamp(theme.design.radius, 0, 28);
    settings.font = theme.design.font === 'sans' || theme.design.font === 'rounded' ? 'sans' : 'serif';
    settings.cardGap = clamp(theme.design.spacing, 5, 50);
    settings.cardStyle = theme.design.playback === 'pill' ? 'glass' : (theme.design.playback === 'square' ? 'flat' : 'normal');
    settings.themeStudioPlayback = theme.design.playback;
    saveSettings();
    applySettings();
    applyThemeDesign();
    if (typeof syncDrawerControls === 'function') syncDrawerControls();
    createThemePicker();
  }

  function buildStudioDialog() {
    if (document.getElementById('themeStudioDialog')) return;
    const dialog = document.createElement('div');
    dialog.id = 'themeStudioDialog';
    dialog.className = 'theme-studio-backdrop';
    dialog.hidden = true;
    dialog.innerHTML = `
      <section class="theme-studio-modal" role="dialog" aria-modal="true" aria-labelledby="themeStudioTitle">
        <header class="theme-studio-header">
          <div><span class="theme-studio-eyebrow">SLEEVE APPEARANCE LAB</span><h2 id="themeStudioTitle">Theme Studio</h2><p>Build a look that feels like your listening space.</p></div>
          <button type="button" class="theme-studio-close" id="themeStudioClose" aria-label="Close Theme Studio">×</button>
        </header>
        <div class="theme-studio-layout">
          <div class="theme-studio-fields">
            <label class="theme-studio-field">Theme name<input id="studioName" maxlength="32" value="My Theme"></label>
            <div class="theme-studio-group"><h3>Color system</h3><div class="theme-studio-color-grid">
              ${COLOR_KEYS.map(key => `<label class="theme-studio-color"><span>${key.replace(/[A-Z]/g, m => ' ' + m).replace(/^./,m=>m.toUpperCase())}</span><input type="color" id="studio-${key}"></label>`).join('')}
            </div></div>
            <div class="theme-studio-group"><h3>Typography</h3>
              <label class="theme-studio-field">Interface font<select id="studioFont"><option value="sans">Modern sans</option><option value="rounded">Rounded</option><option value="editorial">Editorial serif</option><option value="mono">Technical mono</option></select></label>
              <label class="theme-studio-field">Heading font<select id="studioHeading"><option value="editorial">Editorial serif</option><option value="sans">Modern sans</option><option value="rounded">Rounded</option><option value="mono">Technical mono</option></select></label>
            </div>
            <div class="theme-studio-group"><h3>Shape & rhythm</h3>
              <label class="theme-studio-field">Corner roundness <output id="studioRadiusValue">14 px</output><input id="studioRadius" type="range" min="0" max="28" value="14"></label>
              <label class="theme-studio-field">Spacing <output id="studioSpacingValue">18 px</output><input id="studioSpacing" type="range" min="8" max="36" value="18"></label>
              <label class="theme-studio-field">Playback controls<select id="studioPlayback"><option value="pill">Pill · soft and rounded</option><option value="soft">Soft · balanced corners</option><option value="square">Square · hi-fi hardware</option></select></label>
            </div>
          </div>
          <aside class="theme-studio-preview" id="themeStudioPreview">
            <span class="theme-studio-eyebrow">LIVE PREVIEW</span>
            <div class="studio-preview-window"><div class="studio-preview-sidebar"><b>SLEEVE</b><span>◉ &nbsp; Home</span><span>♫ &nbsp; Library</span><span>▤ &nbsp; Playlists</span></div>
              <div class="studio-preview-main"><small>YOUR LIBRARY</small><h3>Late night listening</h3><div class="studio-preview-album"><span>✦</span></div><b>Midnight drive</b><small>Curated for you</small><div class="studio-preview-player"><button type="button">Ⅱ</button><span><i></i></span><button type="button">♫</button></div></div>
            </div>
            <p>Changes preview here before you save.</p>
          </aside>
        </div>
        <footer class="theme-studio-footer">
          <button type="button" class="studio-secondary" id="studioExport">Export JSON</button>
          <button type="button" class="studio-secondary" id="studioImport">Import JSON</button>
          <input type="file" id="studioImportFile" accept="application/json,.json" hidden>
          <span id="studioStatus" role="status"></span>
          <button type="button" class="studio-primary" id="studioSave">Save as my theme</button>
        </footer>
      </section>`;
    document.body.appendChild(dialog);
    dialog.addEventListener('click', event => { if (event.target === dialog) closeStudio(); });
    document.getElementById('themeStudioClose').addEventListener('click', closeStudio);
    COLOR_KEYS.forEach(key => document.getElementById('studio-' + key).addEventListener('input', previewStudio));
    ['studioFont','studioHeading','studioRadius','studioSpacing','studioPlayback','studioName'].forEach(id => {
      document.getElementById(id).addEventListener('input', previewStudio);
    });
    document.getElementById('studioRadius').addEventListener('input', () => {
      document.getElementById('studioRadiusValue').textContent = document.getElementById('studioRadius').value + ' px';
    });
    document.getElementById('studioSpacing').addEventListener('input', () => {
      document.getElementById('studioSpacingValue').textContent = document.getElementById('studioSpacing').value + ' px';
    });
    document.getElementById('studioSave').addEventListener('click', saveCustomTheme);
    document.getElementById('studioExport').addEventListener('click', exportCustomTheme);
    document.getElementById('studioImport').addEventListener('click', () => document.getElementById('studioImportFile').click());
    document.getElementById('studioImportFile').addEventListener('change', importCustomTheme);
  }

  function readStudioForm() {
    const palette = {};
    COLOR_KEYS.forEach(key => { palette[key] = document.getElementById('studio-' + key).value; });
    return {
      name: document.getElementById('studioName').value.trim().slice(0,32) || 'My Theme',
      description: 'A custom look made in Sleeve Theme Studio',
      palette,
      design: {
        font:document.getElementById('studioFont').value,
        heading:document.getElementById('studioHeading').value,
        radius:clamp(document.getElementById('studioRadius').value,0,28),
        spacing:clamp(document.getElementById('studioSpacing').value,8,36),
        playback:document.getElementById('studioPlayback').value
      }
    };
  }

  function fillStudioForm(theme) {
    document.getElementById('studioName').value = theme.name || 'My Theme';
    COLOR_KEYS.forEach(key => { document.getElementById('studio-' + key).value = theme.palette[key]; });
    document.getElementById('studioFont').value = theme.design.font;
    document.getElementById('studioHeading').value = theme.design.heading;
    document.getElementById('studioRadius').value = theme.design.radius;
    document.getElementById('studioSpacing').value = theme.design.spacing;
    document.getElementById('studioPlayback').value = theme.design.playback;
    document.getElementById('studioRadiusValue').textContent = theme.design.radius + ' px';
    document.getElementById('studioSpacingValue').textContent = theme.design.spacing + ' px';
    previewStudio();
  }

  function previewStudio() {
    const theme = readStudioForm();
    const preview = document.getElementById('themeStudioPreview');
    if (!preview) return;
    preview.style.setProperty('--preview-bg',theme.palette.bg);
    preview.style.setProperty('--preview-sidebar',theme.palette.bgSidebar);
    preview.style.setProperty('--preview-panel',theme.palette.bgElevated);
    preview.style.setProperty('--preview-card',theme.palette.bgCard);
    preview.style.setProperty('--preview-text',theme.palette.text);
    preview.style.setProperty('--preview-muted',theme.palette.textDim);
    preview.style.setProperty('--preview-accent',theme.palette.accent);
    preview.style.setProperty('--preview-radius',theme.design.radius + 'px');
    preview.style.setProperty('--preview-space',theme.design.spacing + 'px');
    preview.style.setProperty('--preview-font',FONT_STACKS[theme.design.font]);
    preview.style.setProperty('--preview-heading',FONT_STACKS[theme.design.heading]);
    preview.dataset.playback = theme.design.playback;
  }

  function saveCustomTheme() {
    const theme = readStudioForm();
    if (!theme.name) return;
    const id = 'theme-' + Date.now().toString(36);
    const stored = { id, ...theme };
    settings.customThemes.push(stored);
    settings.theme = 'custom-' + id;
    settings.accent = 'custom';
    settings.accentCustom = theme.palette.accent;
    settings.radius = theme.design.radius;
    settings.font = theme.design.font === 'sans' || theme.design.font === 'rounded' ? 'sans' : 'serif';
    settings.cardGap = theme.design.spacing;
    settings.themeStudioPlayback = theme.design.playback;
    saveSettings();
    applySettings();
    applyThemeDesign();
    createThemePicker();
    document.getElementById('studioStatus').textContent = 'Saved and applied.';
    closeStudio();
  }

  function exportCustomTheme() {
    const theme = readStudioForm();
    const blob = new Blob([JSON.stringify({ format:'sleeve-theme', version:1, ...theme }, null, 2)], { type:'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (theme.name.toLowerCase().replace(/[^a-z0-9]+/g,'-') || 'sleeve-theme') + '.json';
    link.click();
    URL.revokeObjectURL(url);
    document.getElementById('studioStatus').textContent = 'Theme exported.';
  }

  async function importCustomTheme(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 128 * 1024) throw new Error('Theme file is too large.');
      const data = JSON.parse(await file.text());
      const palette = data.palette;
      const design = data.design;
      if (data.format !== 'sleeve-theme' || data.version !== 1 || !palette || !design ||
          !COLOR_KEYS.every(key => validColor(palette[key])) ||
          !['sans','rounded','editorial','mono'].includes(design.font) ||
          !['sans','rounded','editorial','mono'].includes(design.heading) ||
          !['pill','soft','square'].includes(design.playback)) {
        throw new Error('That file is not a valid Sleeve theme.');
      }
      fillStudioForm({
        name:typeof data.name === 'string' ? data.name.slice(0,32) : 'Imported Theme',
        palette, design:{
          font:design.font, heading:design.heading, playback:design.playback,
          radius:clamp(design.radius,0,28), spacing:clamp(design.spacing,8,36)
        }
      });
      document.getElementById('studioStatus').textContent = 'Imported. Review it, then save.';
    } catch (error) {
      document.getElementById('studioStatus').textContent = error.message || 'Could not import theme.';
    } finally {
      event.target.value = '';
    }
  }

  function openStudio() {
    buildStudioDialog();
    const current = selectedDesign();
    fillStudioForm(clone(current));
    document.getElementById('themeStudioDialog').hidden = false;
  }
  function closeStudio() {
    const dialog = document.getElementById('themeStudioDialog');
    if (dialog) dialog.hidden = true;
  }

  ensureThemeSettings();
  // Register the saved theme palette before applying persisted settings.
  // settings.js runs earlier in the bundle, so its first applySettings() call
  // cannot resolve Theme Studio themes yet; reapply now that THEMES is ready.
  applySettings();
  createThemePicker();
  buildStudioDialog();
  document.getElementById('themeStudioOpen')?.addEventListener('click', openStudio);
  window.addEventListener('sleeve-settings-updated', () => {
    ensureThemeSettings();
    applyThemeDesign();
    createThemePicker();
  });
  applyThemeDesign();
  // Expose safe, read-only theme metadata so other views (such as the
  // fullscreen artist timeline) can offer the same built-in and custom themes.
  window.SleeveThemeStudio = {
    listThemes() {
      return Object.entries(BUILTIN_THEMES).map(([id, theme]) => ({ id, name:theme.name, palette:clone(theme.palette) }))
        .concat(settings.customThemes.map(theme => ({
          id:'custom-' + theme.id,
          name:theme.name,
          palette:clone(theme.palette)
        })));
    }
  };
})();
