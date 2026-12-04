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

assert.match(playlists, /function evaluateSmartPlaylistRules/, 'smart playlists must evaluate saved rules');
assert.match(playlists, /function refreshRuleSmartPlaylists/, 'smart playlists must refresh against the current library');
assert.match(playlists, /function openSmartPlaylistBuilder/, 'users must be able to create and edit rule-based playlists');
assert.match(playlists, /excludeMatches/, 'smart playlists must support excluding matching tracks');
assert.match(playlists, /match === 'any'/, 'smart playlists must support ALL and ANY matching');
assert.match(library, /smartRules: pl\.smartRules \|\| null/, 'smart playlist rules must persist in IndexedDB');
assert.match(views, /isSmart: !!pl\.isSmart, smartRules: pl\.smartRules \|\| null/, 'smart playlist rules must load from IndexedDB');

const smartEngineStart = playlists.indexOf('  const SMART_RULE_FIELDS = [');
const smartEngineEnd = playlists.indexOf('  function createSmartRuleRow', smartEngineStart);
assert.ok(smartEngineStart >= 0 && smartEngineEnd > smartEngineStart, 'smart playlist rule engine must be present');
const smartNow = Date.now();
const smartContext = vm.createContext({ playlist: [
  { id: 1, title: 'Rock Anthem', artist: 'North', genre: 'Rock', playCount: 12, lastPlayedAt: smartNow - 60 * 86400000, addedAt: smartNow - 10 * 86400000, rating: 5 },
  { id: 2, title: 'Pop Song', artist: 'South', genre: 'Pop', playCount: 2, lastPlayedAt: smartNow - 2 * 86400000, addedAt: smartNow - 2 * 86400000, rating: 3 },
  { id: 3, title: 'Quiet Rock', artist: 'West', genre: 'Rock', playCount: 1, lastPlayedAt: smartNow - 120 * 86400000, addedAt: smartNow - 45 * 86400000, rating: 1 }
] });
vm.runInContext(playlists.slice(smartEngineStart, smartEngineEnd) + '\nglobalThis.evaluateSmartPlaylistRules = evaluateSmartPlaylistRules;', smartContext);
const evaluateSmart = smartContext.evaluateSmartPlaylistRules;
assert.deepEqual(Array.from(evaluateSmart({ match: 'all', rules: [{field:'playCount',operator:'greaterThan',value:'5'},{field:'lastPlayedAt',operator:'notWithinDays',value:'30'}] }, 7), track => track.id), [1], 'ALL rules should identify older frequently played tracks');
assert.deepEqual(Array.from(evaluateSmart({ match: 'any', rules: [{field:'genre',operator:'is',value:'Rock'},{field:'playCount',operator:'greaterThan',value:'10'}] }, 7), track => track.id), [1, 3], 'ANY rules should include tracks matching either condition');
assert.deepEqual(Array.from(evaluateSmart({ match: 'all', excludeMatches: true, rules: [{field:'genre',operator:'is',value:'Rock'}] }, 7), track => track.id), [2], 'exclude mode should omit tracks matching the rule set');
assert.deepEqual(Array.from(evaluateSmart({ match: 'all', sort:'mostPlayed', limit:1, rules: [{field:'genre',operator:'is',value:'Rock'}] }, 7), track => track.id), [1], 'smart playlists should sort and apply a track limit');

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

assert.match(tracks, /Sort by album and artist/, 'playlist detail must expose artist/album sorting');
assert.match(tracks, /sortByAlbumArtist = true/, 'playlist sort state must be persisted');
assert.match(tracks, /playlist-track-group-label artist/, 'sorted playlists must visually group artists');
assert.match(tracks, /playlist-track-group-label album/, 'sorted playlists must visually group albums');
assert.match(tracks, /setupReorderHandle\(handle, row, playlistTrackTable, 'table'/, 'detailed playlist rows must support manual reordering');
assert.match(tracks, /mode === 'table' \? '\.playlist-track-row'/, 'table reorder must target detailed playlist rows');
assert.match(css, /\.playlist-track-drag-handle/, 'detailed playlist drag handles must be styled');
assert.match(css, /\.playlist-sort-album-artist/, 'playlist organization control must be styled');

assert.match(tracks, /data-nav="artist"/, 'album and playlist track artists must link to artist pages');
assert.match(tracks, /data-nav="album"/, 'playlist track albums must link to album pages');
assert.match(tracks, /data-nav="genre"/, 'album and playlist track genres must link to genre pages');
assert.match(tracks, /<span>Artist<\/span><span>Album<\/span>/, 'playlist track table must label the album column');
assert.match(tracks, /event\.target\.closest\('\.album-track-more, \.metadata-link'\)/, 'metadata navigation must not trigger track playback');
assert.match(css, /\.album-track-row \.metadata-link/, 'metadata links must have dedicated styling');

assert.match(tracks, /discRaw = String\(discValue \|\| ''\)\.trim\(\)/, 'album tags must preserve disc numbers');
assert.match(tracks, /album-disc-heading/, 'multi-disc albums must be grouped by disc');
assert.match(tracks, /data-disc-play/, 'each disc must be playable independently');
assert.match(tracks, /data-disc-shuffle/, 'each disc must be independently shuffleable');
assert.match(tracks, /album-detail-queue/, 'album pages must add the full album to the queue');
assert.match(tracks, /album-detail-favorite/, 'album pages must support persistent favorites');
assert.match(tracks, /album-track-rating/, 'album tracks must expose saved ratings');
assert.match(tracks, /Apply artwork to tracks/, 'album artwork can be applied to every album track');
assert.match(tracks, /Restore embedded/, 'album artwork can be restored from embedded file art');
assert.match(tracks, /About This Album/, 'album pages must show an album information section');
assert.match(css, /albumDiscSpin/, 'disc graphics must animate with reduced-motion support');
assert.match(playlists, /getAlbumDiscNumber\(a\) - getAlbumDiscNumber\(b\)/, 'album queue order must keep discs in sequence');

assert.match(tracks, /album-has-backdrop/, 'all album presets should use artwork-derived backdrops');
assert.match(tracks, /settings\.dynamicArtworkBackground !== false/, 'album artwork backdrops should respect the dynamic artwork setting');
