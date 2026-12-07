#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const helpers = require('../js/renderer/helpers');
const queue = helpers.playbackQueue;
const views = fs.readFileSync(path.join(root, 'js/renderer/views.js'), 'utf8');
const settings = fs.readFileSync(path.join(root, 'js/renderer/settings.js'), 'utf8');

assert.ok(queue && typeof queue.buildPlaybackQueue === 'function');

const deterministicRandom = () => 0;
assert.deepEqual(
  queue.buildPlaybackQueue([1, 2, 3, 4], 3, true, deterministicRandom),
  [3, 2, 4, 1],
  'shuffle must keep the selected track first and shuffle only the remaining tracks'
);
assert.deepEqual(
  queue.buildPlaybackQueue([1, 2, 3, 4], 3, false, deterministicRandom),
  [1, 2, 3, 4],
  'non-shuffle playback must preserve the context order'
);
assert.deepEqual(
  queue.buildPlaybackQueue([1, 2, 2, 4], 3, true, deterministicRandom),
  [3, 4, 1, 2],
  'queue should add a selected track missing from context and remove duplicate IDs'
);
assert.match(views, /window\.SleevePlaybackQueue\.buildPlaybackQueue\(ids, selectedId, shuffleEnabled\)/);
assert.match(settings, /currentEngine === 'stems'\s*\?\s*\(typeof getStemDuration === 'function' \? getStemDuration\(\) : 0\)/);
assert.match(settings, /currentEngine === 'stems'\s*\?\s*\(typeof getStemTime === 'function' \? getStemTime\(\) : 0\)/);
assert.match(settings, /Object\.values\(stemAudio \|\| \{\}\)\.some\(audio => audio && !audio\.paused\)/);
assert.match(settings, /const isPlaying = currentTrack \?/);

console.log('[Sleeve tests] Phase 3 playback regression checks passed.');
