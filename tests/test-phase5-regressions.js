#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const helpers = require('../js/renderer/helpers');
const sessionCore = helpers.playbackSession;
const settings = fs.readFileSync(path.join(root, 'js/renderer/settings.js'), 'utf8');
const startup = fs.readFileSync(path.join(root, 'js/renderer/startup.js'), 'utf8');
const views = fs.readFileSync(path.join(root, 'js/renderer/views.js'), 'utf8');

assert.ok(sessionCore && typeof sessionCore.normalizePlaybackSession === 'function');

const tracks = [{ id: 1 }, { id: 2 }, { id: 3 }];
const normalized = sessionCore.normalizePlaybackSession({
  trackId: '2',
  queueIds: [2, 2, '3', 99],
  manualQueueIds: [1, 3, 1, 99],
  shuffleEnabled: true,
  repeatMode: 'one',
  currentTime: 99,
  duration: 90,
  volume: 1.5,
  speed: 0.1,
  wasPlaying: true,
  updatedAt: 123
}, tracks);

assert.deepEqual(normalized, {
  version: 1,
  trackId: 2,
  queueIds: [2, 3],
  manualQueueIds: [1],
  shuffleEnabled: true,
  repeatMode: 'one',
  currentTime: 89.9,
  duration: 90,
  volume: 1,
  speed: 0.25,
  wasPlaying: true,
  updatedAt: 123
}, 'session restore should sanitize IDs, queue order, position, volume, speed, and repeat mode');

assert.equal(
  sessionCore.normalizePlaybackSession({ trackId: 404, queueIds: [1] }, tracks),
  null,
  'a session whose current track is no longer in the library must be rejected'
);
assert.equal(
  sessionCore.normalizePlaybackSession({ trackId: 1, currentTime: -10 }, tracks).currentTime,
  0,
  'negative seek positions must be reset'
);
assert.equal(
  sessionCore.normalizePlaybackSession({ trackId: 1, repeatMode: 'invalid' }, tracks).repeatMode,
  'off',
  'unknown repeat modes must fall back to off'
);

assert.match(settings, /const PLAYBACK_SESSION_KEY = 'sleevePlaybackSession\.v1'/);
assert.match(settings, /queueIds: Array\.isArray\(queueIds\) \? queueIds\.slice\(\) : \[\]/);
assert.match(settings, /window\.addEventListener\('pagehide', \(\) => savePlaybackState\(true\)\)/);
assert.match(views, /async function restorePlaybackSession\(\)/);
assert.match(views, /await loadTrack\(trackIndex, false\)/, 'restored tracks must not autoplay on app startup');
assert.match(views, /pendingPlaybackRestore = \{ trackId: session\.trackId, currentTime: session\.currentTime \}/);
assert.match(views, /await restorePlaybackSession\(\)/);
assert.match(views, /applyPendingPlaybackRestore\('media'\)/);
assert.match(startup, /applyPendingPlaybackRestore\('stems'\)/);

console.log('[Sleeve tests] Phase 5 playback session restore regression checks passed.');
