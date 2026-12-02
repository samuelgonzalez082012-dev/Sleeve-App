'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const playlists = read('js/renderer/playlists.js');
const views = read('js/renderer/views.js');
const tracks = read('js/renderer/tracks.js');
const library = read('js/renderer/library.js');
const css = read('css/Main.css');
const build = read('scripts/build.js');

for (const [name, source] of Object.entries({ playlists, views, tracks, library })) {
  new vm.Script(source, { filename: name + '.js' });
}

assert.match(playlists, /const selectedTrackIds = new Set\(\)/, 'multi-select state must exist');
assert.match(playlists, /event\.shiftKey/, 'shift-click must select a range');
assert.match(playlists, /scopeIds\.slice\(Math\.min\(start, end\), Math\.max\(start, end\) \+ 1\)/, 'range selection must include every track between the anchor and clicked track');
assert.match(playlists, /openSelectedTracksPlaylistMenu/, 'selection toolbar must offer add-to-playlist');
assert.match(playlists, /async function removeTrackFromLibrary\(id, options = \{\}\)/, 'remove handler must define its options argument');
assert.match(playlists, /await dbDeleteTrack\(id\)/, 'removal must await persistent track deletion');
assert.match(playlists, /item\.addEventListener\('drop'/, 'sidebar playlists must accept dropped tracks');
assert.match(views, /handleTrackSelectionClick\(t\.id, e, card\)/, 'track cards must support multi-select');
assert.match(views, /handleTrackSelectionClick\(t\.id, e, item\)/, 'track list rows must support multi-select');
assert.match(tracks, /class="album-track-more"/, 'detailed album and playlist rows must expose quick actions');
assert.match(tracks, /openTrackActions\(Number\(row\.dataset\.trackId\), event\.currentTarget\)/, 'detailed rows must open the track action menu');
assert.match(tracks, /row\.addEventListener\('dragstart'/, 'detailed rows must be draggable into playlists');
assert.match(tracks, /handleTrackSelectionClick\(id, event, row\)/, 'detailed rows must support multi-select');
assert.match(library, /tx\.oncomplete = \(\) => \{ scheduleLocalNetworkLibrarySync\(\); resolve\(true\); \}/, 'track deletion must resolve after the IndexedDB transaction completes');
assert.match(css, /\.track-selection-bar\.visible/, 'selection toolbar styles must be present');
assert.match(css, /\.album-track-more/, 'detailed row action button styles must be present');
assert.match(build, /'playlists\.js'[\s\S]*'views\.js'/, 'shared selection helpers must load before view event wiring');

console.log('[Track actions] Multi-select, playlist drag/drop, detailed quick actions, and persistent removal checks passed.');
