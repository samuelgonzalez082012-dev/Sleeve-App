#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const helpers = require('../js/renderer/helpers');
const radio = helpers.tasteAnalysis;
const views = fs.readFileSync(path.join(root, 'js/renderer/views.js'), 'utf8');

assert.ok(radio && typeof radio.buildArtistRadioMix === 'function');

const library = [
  { id: 1, title: 'First Light', artist: 'Nova', playCount: 8, kind: 'audio' },
  { id: 2, title: 'Blue Hour', artist: 'The Satellites', playCount: 3, kind: 'audio' },
  { id: 3, title: 'Live Visual', artist: 'Nova', kind: 'video' },
  { id: 4, title: 'Another Satellite Song', artist: 'The Satellites', playCount: 1, kind: 'audio' }
];
const similarArtists = [
  { name: 'The Satellites', listenCount: 80 },
  { name: 'Nóva', listenCount: 100 },
  { name: '   ', listenCount: 500 }
];
const discoveries = [
  { title: 'Far Away', artist: 'New Signal', listenCount: 100, spotifyTrackUrl: 'https://open.spotify.com/track/example' },
  { title: 'First Light', artist: 'Nova', listenCount: 90 },
  { title: 'Far Away', artist: 'New Signal', listenCount: 50 }
];

const mix = radio.buildArtistRadioMix(library, 'Nóva', similarArtists, discoveries);
assert.deepEqual(
  mix.map(item => item.kind === 'owned' ? item.track.id : item.track.title),
  [1, 2, 'Far Away', 4],
  'radio should interleave the main artist, owned similar-artist tracks, and one unowned discovery'
);
assert.deepEqual(
  mix.filter(item => item.kind === 'owned').map(item => item.source),
  ['artist', 'similar', 'similar'],
  'owned tracks should retain their source labels'
);
assert.equal(
  radio.buildArtistRadioMix(library, 'Nova', similarArtists, discoveries)
    .some(item => item.kind === 'discovery' && item.track.title === 'First Light'),
  false,
  'a discovery already present in the library must not be recommended again'
);
assert.equal(
  radio.buildArtistRadioMix(library, 'Nova', similarArtists, discoveries)
    .some(item => item.kind === 'owned' && item.track.kind === 'video'),
  false,
  'video entries must never enter an audio radio queue'
);
assert.deepEqual(
  radio.buildArtistRadioMix(library, 'Nova', similarArtists, discoveries, { limit: 2 }).length,
  2,
  'the radio mix limit must be respected'
);
assert.deepEqual(radio.buildArtistRadioMix(library, '   ', similarArtists, discoveries), []);

assert.match(views, /await loadArtistProfile\(artist\.name\)/);
assert.match(views, /buildArtistRadioMix\(\s*playlist, artist\.name, profile\.similarArtists, profile\.radioTracks\s*\)/);
assert.match(views, /const queueIds = radioIds\.length \? radioIds : fallbackIds/);

console.log('[Sleeve tests] Phase 4 Artist Radio regression checks passed.');
