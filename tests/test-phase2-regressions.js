#!/usr/bin/env node
'use strict';

// Source-level regression checks for Phase 2 renderer integrations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const tracks = read('js/renderer/tracks.js');
const views = read('js/renderer/views.js');
const helpers = read('js/renderer/helpers.js');
const library = read('js/renderer/library.js');

assert.match(tracks, /const TAG_SCAN_VERSION = 1/);
assert.match(tracks, /Number\(track\.metadataScanVersion\) >= TAG_SCAN_VERSION/);
assert.match(tracks, /metadataScanVersion: 0/);
assert.match(tracks, /extractReleaseYear\(tags\)/);
assert.match(helpers, /source\.DATE/);
assert.match(helpers, /source\.originaldate/);
assert.match(tracks, /readTags\(track, \{ force: true \}\)/);
assert.match(views, /metadataScanVersion: rec\.metadataScanVersion \|\| 0/);
assert.match(library, /metadataScanVersion: track\.metadataScanVersion \|\| 0/);
assert.match(library, /discNum: track\.discNum \|\| null/);
assert.match(views, /discNum: rec\.discNum \|\| null/);

assert.match(helpers, /function normalizeAlbumKey\(value\)/);
assert.match(helpers, /function normalizeGenreKey\(value\)/);
assert.match(tracks, /const key = genre === 'Unknown Genre' \? genre : normalizeGenreKey\(genre\)/);
assert.match(views, /mode === 'genre' \? normalizeGenreKey\(name\) : name/);
assert.match(views, /normalizeAlbumKey\(e\.album\)/);
assert.match(views, /normalizeGenreKey\(e\.genre\)/);
assert.match(views, /albumThumbs\.get\(albumKey\(artist, album\)\)/);
assert.match(views, /normalizeAlbumKey\(item\.album\) === normalizeAlbumKey\(card\.name\)/);

console.log('[Sleeve tests] Phase 2 regression checks passed.');
