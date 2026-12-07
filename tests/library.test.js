'use strict';

// Library helpers: stem presets, duplicates and taste analysis.
const test = require('node:test');

// ========== Stem presets ==========
{
const assert = require('node:assert/strict');
const presets = require('../js/renderer/helpers').stemPresets;

test('provides all six required built-in presets', () => {
  assert.deepEqual(presets.BUILT_IN_PRESETS.map((preset) => preset.name), [
    'Original', 'Acapella', 'Instrumental', 'Vocal Focus', 'Drum Focus', 'Bass Focus'
  ]);
  for (const preset of presets.BUILT_IN_PRESETS) {
    assert.deepEqual(Object.keys(preset.volumes).sort(), [...presets.STEM_NAMES].sort());
  }
});

test('normalizes all stem values and clamps them to the mixer range', () => {
  assert.deepEqual(presets.normalizeVolumes({ drums: -2, vocals: 4, bass: '0.5' }), {
    drums: 0, vocals: 2.5, bass: 0.5, guitar: 1, piano: 1, other: 1
  });
});

test('rejects invalid and built-in custom preset records', () => {
  assert.equal(presets.normalizePreset(null), null);
  assert.equal(presets.normalizePreset({ id: 'original', name: 'Override', volumes: {} }), null);
  assert.equal(presets.normalizePreset({ id: 'custom-1', name: '   ', volumes: {} }), null);
  assert.equal(presets.normalizePreset({ id: 'custom-1', name: 'My Mix', volumes: { vocals: 2 } }).volumes.vocals, 2);
});

test('computes mute and solo as temporary effective gain without changing stored volume', () => {
  const volumes = { drums: 1.5, vocals: 0.8, bass: 1, guitar: 1, piano: 1, other: 1 };
  assert.equal(presets.effectiveGain(volumes, 'drums', { muted: true }), 0);
  assert.equal(presets.effectiveGain(volumes, 'vocals', { solo: 'drums' }), 0);
  assert.equal(presets.effectiveGain(volumes, 'drums', { solo: 'drums' }), 1.5);
  assert.equal(volumes.drums, 1.5);
});
}

// ========== Duplicate detection ==========
{
const assert = require('node:assert/strict');
const { normalize, findDuplicateGroups } = require('../js/renderer/helpers').duplicateDetection;

test('normalization handles case, punctuation, and extension consistently', () => {
  assert.equal(normalize('Rise Above This.MP3'), 'rise above this');
  assert.equal(normalize('  BÉYONCÉ—Live  '), 'béyoncé live');
});
test('same title, artist, and close duration are grouped', () => {
  const tracks = [
    {id:1,title:'Duality.mp3',artist:'Slipknot',duration:252},
    {id:2,title:'duality',artist:'SLIPKNOT',duration:253.2},
    {id:3,title:'Duality',artist:'Other Band',duration:252}
  ];
  const groups = findDuplicateGroups(tracks);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].tracks.map(t=>t.id), [1,2]);
});
test('duration mismatch avoids grouping studio and live versions', () => {
  const groups = findDuplicateGroups([
    {id:1,title:'Song',artist:'Artist',duration:180},
    {id:2,title:'Song',artist:'Artist',duration:240}
  ]);
  assert.equal(groups.length, 0);
});
test('untagged tracks need same normalized title and file size', () => {
  const groups = findDuplicateGroups([
    {id:1,title:'Track.wav',size:1000},
    {id:2,title:'track',size:1000},
    {id:3,title:'track',size:1200}
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].tracks.map(t=>t.id), [1,2]);
});
test('ignored keys suppress groups without mutating the library', () => {
  const tracks = [{id:1,title:'Same',size:99},{id:2,title:'same.mp3',size:99}];
  const group = findDuplicateGroups(tracks)[0];
  assert.equal(findDuplicateGroups(tracks, new Set([group.key])).length, 0);
  assert.equal(tracks.length, 2);
});
test('missing titles and missing ids are ignored safely', () => {
  assert.deepEqual(findDuplicateGroups([{}, {id:1,title:''}, {title:'no id',size:4}]), []);
});

test('ignoring one duration cluster does not hide another version group', () => {
  const tracks = [
    {id:1,title:'Song',artist:'Artist',duration:180},
    {id:2,title:'Song',artist:'Artist',duration:181},
    {id:3,title:'Song',artist:'Artist',duration:240},
    {id:4,title:'Song',artist:'Artist',duration:241}
  ];
  const groups = findDuplicateGroups(tracks);
  assert.equal(groups.length, 2);
  assert.notEqual(groups[0].key, groups[1].key);
  assert.equal(findDuplicateGroups(tracks, new Set([groups[0].key])).length, 1);
});
}

// ========== Music taste analysis ==========
{
const assert = require('node:assert/strict');
const { analyze } = require('../js/renderer/helpers').tasteAnalysis;
test('uses play counts to rank genres and artists when history exists', () => {
  const profile = analyze([
    { kind: 'audio', artist: 'Artist One', genre: 'Rock', playCount: 8 },
    { kind: 'audio', artist: 'Artist One', genre: 'Rock', playCount: 2 },
    { kind: 'audio', artist: 'Artist Two', genre: 'Jazz', playCount: 4 },
    { kind: 'video', artist: 'Video Artist', genre: 'Pop', playCount: 100 }
  ], { now: 1000 });
  assert.equal(profile.trackCount, 3);
  assert.equal(profile.totalPlays, 14);
  assert.equal(profile.rankingBasis, 'plays');
  assert.equal(profile.genres[0].name, 'Rock');
  assert.equal(profile.genres[0].sharePercent, 71);
  assert.equal(profile.artists[0].name, 'Artist One');
  assert.equal(profile.artists[0].sharePercent, 71);
});
test('falls back to library composition when no play history exists', () => {
  const profile = analyze([{ artist: 'A', genre: 'Rock' }, { artist: 'B', genre: 'Rock' }, { artist: 'C', genre: 'Jazz' }], { now: 1000 });
  assert.equal(profile.rankingBasis, 'track-count');
  assert.equal(profile.genres[0].name, 'Rock');
  assert.equal(profile.genres[0].sharePercent, 67);
});
test('reports metadata coverage and recent tracks without inventing tags', () => {
  const profile = analyze([{ artist: 'Artist', genre: 'Unknown Genre', lastPlayedAt: 950 }, { artist: '', genre: 'Metal', lastPlayedAt: 500 }], { now: 1000, recentWindowMs: 100 });
  assert.equal(profile.metadataCoverage.genreTaggedTrackCount, 1);
  assert.equal(profile.metadataCoverage.artistTaggedTrackCount, 1);
  assert.equal(profile.recentlyPlayedTrackCount, 1);
  assert.deepEqual(profile.genres.map((item) => item.name), ['Metal']);
});
test('handles empty and malformed input safely', () => {
  const profile = analyze(null, { now: 1000 });
  assert.equal(profile.trackCount, 0);
  assert.equal(profile.totalPlays, 0);
  assert.deepEqual(profile.genres, []);
  assert.deepEqual(profile.artists, []);
  assert.equal(profile.metadataCoverage.genrePercent, 0);
});
test('builds a taste mix from the top genres using only local audio tracks', () => {
  const tracks = [
    { id: 1, title: 'Rock One', genre: 'Rock', playCount: 10 },
    { id: 2, title: 'Rock Two', genre: 'Rock', playCount: 8 },
    { id: 3, title: 'Jazz One', genre: 'Jazz', playCount: 5 },
    { id: 4, title: 'Pop One', genre: 'Pop', playCount: 2 },
    { id: 5, title: 'Video', genre: 'Rock', kind: 'video', playCount: 100 },
    { title: 'No ID', genre: 'Rock', playCount: 50 }
  ];
  const profile = analyze(tracks, { now: 1000 });
  const mix = require('../js/renderer/helpers').tasteAnalysis.buildTasteMixTracks(tracks, profile, 4);
  assert.equal(mix.length, 4);
  assert.deepEqual(mix.map((track) => track.id).sort(), [1, 2, 3, 4]);
});

test('returns no taste mix when there is no genre metadata and respects limits', () => {
  const api = require('../js/renderer/helpers').tasteAnalysis;
  const tracks = [{ id: 1, genre: 'Rock' }, { id: 2, genre: 'Rock' }, { id: 3, genre: 'Jazz' }];
  assert.deepEqual(api.buildTasteMixTracks(tracks, { genres: [] }, 25), []);
  const profile = api.analyze(tracks, { now: 1000 });
  assert.equal(api.buildTasteMixTracks(tracks, profile, 1).length, 1);
});
test('recent listening gives newly explored genres a place in the Taste Mix', () => {
  const api = require('../js/renderer/helpers').tasteAnalysis;
  const now = 1000000000;
  const tracks = [
    { id: 1, title: 'Old Rock', artist: 'Rock Artist', genre: 'Rock', playCount: 20, lastPlayedAt: now - 60 * 86400000 },
    { id: 2, title: 'Old Jazz', artist: 'Jazz Artist', genre: 'Jazz', playCount: 2, lastPlayedAt: now - 60 * 86400000 },
    { id: 3, title: 'New Electronic', artist: 'Electronic Artist', genre: 'Electronic', playCount: 1, lastPlayedAt: now - 86400000 }
  ];
  const profile = api.analyze(tracks, { now });
  assert.equal(profile.genres[0].name, 'Rock');
  assert.equal(profile.genres[1].name, 'Electronic');
  const mix = api.buildTasteMixTracks(tracks, profile, 3);
  assert.equal(mix.length, 3);
  assert.deepEqual(mix.map((track) => track.id).sort(), [1, 2, 3]);
});

test('Taste Mix uses fresh weighted picks and reduces repeats from earlier mixes', () => {
  const api = require('../js/renderer/helpers').tasteAnalysis;
  const tracks = Array.from({ length: 8 }, (_, index) => ({
    id: index + 1, title: 'Track ' + (index + 1), artist: 'Artist ' + (index + 1),
    genre: 'Electronic', playCount: 1
  }));
  const profile = { genres: [{ name: 'Electronic', sharePercent: 100 }] };
  const first = api.buildTasteMixTracks(tracks, profile, 4, { random: () => 0.25 });
  const second = api.buildTasteMixTracks(tracks, profile, 4, { random: () => 0.75 });
  assert.equal(new Set(first.map((track) => track.id)).size, 4);
  assert.equal(new Set(second.map((track) => track.id)).size, 4);
  assert.notDeepEqual(first.map((track) => track.id), second.map((track) => track.id));
  const refreshed = api.buildTasteMixTracks(tracks, profile, 4, {
    random: () => 0.5,
    previousTrackIds: first.map((track) => track.id)
  });
  assert.equal(new Set(refreshed.map((track) => track.id)).size, 4);
  assert.ok(refreshed.some((track) => !first.some((oldTrack) => oldTrack.id === track.id)));
});

test('falls back to top taste-profile artists when genre tags are missing', () => {
  const api = require('../js/renderer/helpers').tasteAnalysis;
  const tracks = [
    { id: 11, title: 'Artist A song 1', artist: 'Artist A', genre: '' },
    { id: 12, title: 'Artist A song 2', artist: ' artist a ', genre: null },
    { id: 13, title: 'Artist B song', artist: 'Artist B', genre: 'Unknown Genre' },
    { id: 14, title: 'Unrelated song', artist: 'Artist C', genre: '' },
    { id: 15, title: 'Video', artist: 'Artist A', genre: '', kind: 'video' }
  ];
  const profile = api.analyze(tracks, { now: 1000 });
  const mix = api.buildTasteMixTracks(tracks, profile, 10, { random: () => 0.5 });
  assert.equal(mix.length, 4);
  assert.ok(mix.some(track => track.artist.trim().toLocaleLowerCase() === 'artist a'));
  assert.ok(mix.every(track => track.kind !== 'video'));
});

test('falls back to listening history when both genre and artist tags are unavailable', () => {
  const api = require('../js/renderer/helpers').tasteAnalysis;
  const now = 1000000000;
  const tracks = [
    { id: 21, title: 'Played a lot', playCount: 20 },
    { id: 22, title: 'Played recently', playCount: 1, lastPlayedAt: now - 3600000 },
    { id: 23, title: 'Never played', playCount: 0 },
    { id: 24, title: 'Video history', kind: 'video', playCount: 100 }
  ];
  const profile = api.analyze(tracks, { now });
  const mix = api.buildTasteMixTracks(tracks, profile, 10, { random: () => 0.5 });
  assert.equal(mix.length, 2);
  assert.ok(mix.every(track => track.playCount > 0 || track.lastPlayedAt));
  assert.ok(mix.every(track => track.kind !== 'video'));
});

test('normalizes case and repeated whitespace when matching genre labels', () => {
  const api = require('../js/renderer/helpers').tasteAnalysis;
  const tracks = [
    { id: 31, title: 'Rock', artist: 'A', genre: '  HARD   ROCK ' },
    { id: 32, title: 'Metal', artist: 'B', genre: 'metal' }
  ];
  const profile = { genres: [{ name: 'hard rock', sharePercent: 70 }] };
  const mix = api.buildTasteMixTracks(tracks, profile, 5, { random: () => 0.5 });
  assert.deepEqual(mix.map(track => track.id), [31]);
});

test('Artist Radio mixes owned similar-artist songs with new discoveries and skips owned duplicates', () => {
  const api = require('../js/renderer/helpers').tasteAnalysis;
  const library = [
    { id: 1, title: 'Main Song', artist: 'Main Artist', playCount: 10 },
    { id: 2, title: 'Related Song', artist: 'Related Artist', playCount: 8 },
    { id: 3, title: 'Another Related Song', artist: 'RELATED ARTIST', playCount: 3 },
    { id: 4, title: 'Unrelated Song', artist: 'Other Artist', playCount: 50 },
    { id: 5, title: 'Music Video', artist: 'Related Artist', kind: 'video' }
  ];
  const similar = [{ name: 'Related Artist', listenCount: 100 }];
  const discoveries = [
    { title: 'Main Song', artist: 'Main Artist', spotifyTrackUrl: 'https://open.spotify.com/search/main' },
    { title: 'Related Song', artist: 'Related Artist', spotifyTrackUrl: 'https://open.spotify.com/search/owned' },
    { title: 'New Song', artist: 'New Artist', album: 'New Album', coverArtUrl: 'https://coverartarchive.org/release/11111111-1111-4111-8111-111111111111/front-250' }
  ];
  const mix = api.buildArtistRadioMix(library, 'Main Artist', similar, discoveries);
  assert.deepEqual(mix.map(item => item.kind), ['owned', 'owned', 'discovery', 'owned']);
  assert.deepEqual(mix.filter(item => item.kind === 'owned').map(item => item.track.id), [1, 2, 3]);
  assert.equal(mix[2].track.title, 'New Song');
  assert.ok(mix.every(item => item.track.id !== 4 && item.track.kind !== 'video'));
});
}


// ========== Shared library label normalization ==========
{
const assert = require('node:assert/strict');
const normalization = require('../js/renderer/helpers').libraryNormalization;

test('groups multi-disc album labels under one canonical album key', () => {
  assert.equal(normalization.canonicalAlbumName('Disc 1 - The Record'), 'The Record');
  assert.equal(normalization.normalizeAlbumKey('The Record (CD 2)'), normalization.normalizeAlbumKey('Disc 1 - The Record'));
  assert.equal(normalization.normalizeAlbumKey('THE RECORD'), normalization.normalizeAlbumKey('The Record'));
});

test('normalizes genre case, accents and repeated whitespace without changing displayed source labels', () => {
  assert.equal(normalization.normalizeGenreKey('  HARD   ROCK '), normalization.normalizeGenreKey('hard rock'));
  assert.equal(normalization.normalizeGenreKey('Électronique'), normalization.normalizeGenreKey('electronique'));
  assert.equal(normalization.normalizeGenreKey('Jazz'), 'jazz');
});

test('extracts FLAC/Vorbis release years from DATE-style fields', () => {
  assert.equal(normalization.extractReleaseYear({ date: '2024-04-03' }), '2024');
  assert.equal(normalization.extractReleaseYear({ originaldate: '1998-11-04' }), '1998');
  assert.equal(normalization.extractReleaseYear({ DATE: '2001' }), '2001');
  assert.equal(normalization.extractReleaseYear({ title: 'No release date' }), null);
});

test('extracts FLAC/Vorbis release years from DATE-style fields', () => {
  assert.equal(normalization.extractReleaseYear({ date: '2024-04-03' }), '2024');
  assert.equal(normalization.extractReleaseYear({ originaldate: '1998-11-04' }), '1998');
  assert.equal(normalization.extractReleaseYear({ DATE: '2001' }), '2001');
  assert.equal(normalization.extractReleaseYear({ title: 'No release date' }), null);
});
}
