#!/usr/bin/env node
'use strict';

// Source-level regression checks for the cross-file Electron renderer.
// These assertions protect the integration points that caused the reported bugs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const playlists = read('js/renderer/playlists.js');
const views = read('js/renderer/views.js');
const startup = read('js/renderer/startup.js');
const library = read('js/renderer/library.js');
const settings = read('js/renderer/settings.js');
const presetCss = read('css/Preset-overide.css');
const mainCss = read('css/Main.css');
const studioCss = read('css/theme-studio.css');

assert.match(playlists, /function markPlayed\(track\)[\s\S]*?_playMarkedForLoad/);
assert.doesNotMatch(playlists, /_playMarkedForSession/);
assert.match(playlists, /function markCurrentTrackPlayed\(\)/);
const loadTrack = views.slice(views.indexOf('async function loadTrack'), views.indexOf("mediaEl.addEventListener('loadedmetadata'"));
assert.doesNotMatch(loadTrack, /markPlayed\(track\)/);
assert.match(loadTrack, /_playMarkedForLoad = false/);
assert.match(views, /e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey/);

assert.match(views, /sleeve-playback-progress/);
assert.match(views, /sleeve-playback-completed/);
assert.match(library, /markCurrentTrackPlayed\(\)/);
assert.match(library, /emitPlaybackProgress\(cur, true\)/);
assert.match(library, /emitPlaybackCompleted\(wasmBuffer\.duration\)/);
assert.match(startup, /markCurrentTrackPlayed\(\)/);
assert.match(startup, /emitPlaybackProgress\(stemAudio\[name\]\.currentTime, true\)/);
assert.match(startup, /emitPlaybackCompleted\(getStemDuration\(\)\)/);

assert.match(startup, /await showPrompt\('Name this stem preset:'\)/);
assert.match(startup, /await showPrompt\('Name the duplicated preset:'/);
assert.doesNotMatch(startup, /\bprompt\s*\(/);

assert.match(settings, /--on-accent/);
assert.match(settings, /--on-accent-bright/);
assert.match(presetCss, /color: var\(--on-accent, #071019\)/);
assert.match(mainCss, /color:var\(--on-accent-bright,#071019\)/);
assert.match(studioCss, /color:var\(--on-accent,#071019\)/);

console.log('[Sleeve tests] Phase 1 regression checks passed.');
