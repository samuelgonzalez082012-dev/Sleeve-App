'use strict';

// Find Music: search, links, imports, downloads and conversion.
const test = require('node:test');

// ========== Shared helpers ==========
test('Shared helpers', () => {
const assert = require('node:assert/strict');
const core = require('../js/main/find-music').core;

assert.deepEqual(
  core.parseReferenceLink('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=test'),
  {
    service: 'Spotify',
    type: 'track',
    id: '4uLU6hMCjMI75M1A2tKUQC',
    url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=test',
    metadataLookup: 'manual-reference'
  }
);

assert.equal(
  core.parseReferenceLink('spotify:album:1A2B3C4D').id,
  '1A2B3C4D'
);
assert.throws(() => core.parseReferenceLink('https://not-spotify.example/track/123'));
assert.throws(() => core.parseReferenceLink('http://open.spotify.com/track/123'));
assert.equal(core.cleanIsrc('us-abc-23-00001'), 'USABC2300001');
assert.throws(() => core.cleanIsrc('not-an-isrc'));
assert.equal(core.normalizeText('Artist feat. Guest!'), 'artist feat guest');
assert.equal(core.baseTitle('Song Name (2011 Remastered)'), 'song name');
assert.ok(core.similarity('Artist feat. Guest', 'Artist ft Guest') > 0.9);

const score = core.scoreRecording(
  { title: 'Song', artist: 'Artist', album: 'Album', durationSec: 200, isrc: 'USABC2300001' },
  { title: 'Song', artist: 'Artist', album: 'Album', durationSec: 200, isrcs: ['USABC2300001'] }
);
assert.equal(score.exactIsrc, true);
assert.ok(score.score >= 0.97);
assert.ok(core.makeProviderLinks({ title: 'Song', artist: 'Artist' }, 'free')[0].id === 'fma');
assert.ok(core.makeProviderLinks({ title: 'Song', artist: 'Artist' }, 'lossless')[0].id === 'qobuz');
assert.ok(core.makeProviderLinks({ title: 'Song', artist: 'Artist' }, 'all').length >= 5);
const providerLinks = core.makeProviderLinks({ title: 'Song', artist: 'Artist' }, 'all');
assert.ok(providerLinks.every((provider) => typeof provider.searchUrl === 'string'));
assert.ok(providerLinks.every((provider) => !Object.hasOwn(provider, 'url')));
assert.deepEqual(structuredClone(providerLinks), providerLinks, 'IPC payload must be structured-cloneable');
});

// ========== MusicBrainz retries and discography ==========
{
const assert = require('node:assert/strict');
const {
  isTransientStatus,
  parseRetryAfterMs,
  requestMusicBrainzJson,
  searchArtistCatalog,
  getArtistDiscography,
  mapReleaseGroup
} = require('../js/main/find-music').search;

test('MusicBrainz retries and discography', async () => {
  for (const status of [429, 500, 502, 503, 504]) assert.equal(isTransientStatus(status), true);
  for (const status of [200, 400, 401, 403, 404]) assert.equal(isTransientStatus(status), false);

  assert.equal(parseRetryAfterMs({ headers: { get: () => '2' } }), 2000);
  assert.equal(parseRetryAfterMs({ headers: { get: () => null } }), 0);

  let calls = 0;
  const fakeFetch = async (_url, options) => {
    calls += 1;
    assert.equal(options.headers['User-Agent'].startsWith('Sleeve/'), true);
    if (calls === 1) {
      return {
        ok: false,
        status: 503,
        headers: { get: () => null }
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ recordings: [{ id: 'test-recording' }] })
    };
  };

  const result = await requestMusicBrainzJson('https://musicbrainz.org/ws/2/recording/?query=test', {
    fetchImpl: fakeFetch,
    minIntervalMs: 0,
    retryBaseMs: 0,
    maxRetries: 2,
    timeoutMs: 1000
  });
  assert.equal(calls, 2, '503 response should be retried instead of immediately failing');
  assert.equal(result.recordings[0].id, 'test-recording');

  const artistName = 'Sleeve Discography Test Artist';
  const artistId = '33333333-3333-4333-8333-333333333333';
  const offsets = [];
  let artistSearchCalls = 0;
  const catalogFetch = async (url, options) => {
    assert.equal(options.headers['User-Agent'].startsWith('Sleeve/'), true);
    const parsed = new URL(url);
    if (parsed.pathname.endsWith('/artist/')) {
      artistSearchCalls += 1;
      assert.equal(parsed.searchParams.get('fmt'), 'json');
      return {
        ok: true, status: 200, headers: { get: () => null },
        json: async () => ({ artists: [
          { id: artistId, name: artistName, score: 100, type: 'Group' },
          { id: '44444444-4444-4444-8444-444444444444', name: 'Sleeve Discography Test Artist (other)', score: 80 }
        ] })
      };
    }
    assert.equal(parsed.pathname.endsWith('/release-group/'), true);
    assert.equal(parsed.searchParams.get('artist'), artistId);
    assert.equal(parsed.searchParams.get('release-group-status'), 'website-default');
    const offset = Number(parsed.searchParams.get('offset') || 0);
    offsets.push(offset);
    const count = 102;
    const size = offset === 0 ? 100 : 2;
    const releaseGroups = Array.from({ length: size }, (_, index) => ({
      id: `release-group-${offset + index}`,
      title: `Catalog Album ${offset + index}`,
      'primary-type': 'Album',
      'secondary-types': offset === 0 && index === 0 ? ['Compilation', 'Live'] : [],
      'first-release-date': '2020-01-01',
      count: 1
    }));
    return {
      ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ 'release-group-count': count, 'release-groups': releaseGroups })
    };
  };

  const artistSearch = await searchArtistCatalog({ artistName }, {
    fetchImpl: catalogFetch, minIntervalMs: 0, timeoutMs: 1000
  });
  assert.equal(artistSearch.artists.length, 2);
  assert.equal(artistSearch.artists[0].exactName, true);
  assert.equal(artistSearch.artists[0].id, artistId);
  await searchArtistCatalog({ artistName, forceRefresh: true }, {
    fetchImpl: catalogFetch, minIntervalMs: 0, timeoutMs: 1000
  });
  assert.equal(artistSearchCalls, 2, 'forceRefresh should bypass the artist search cache');

  const discography = await getArtistDiscography({ artistId }, {
    fetchImpl: catalogFetch, minIntervalMs: 0, timeoutMs: 1000
  });
  assert.deepEqual(offsets, [0, 100], 'release-group browse should page using the number of returned results');
  assert.equal(discography.totalCount, 102);
  assert.equal(discography.fetchedCount, 102);
  assert.equal(discography.truncated, false);
  assert.equal(discography.releaseGroups.length, 102);
  assert.deepEqual(discography.releaseGroups[0].secondaryTypes, ['Compilation', 'Live']);
  assert.ok(discography.releaseGroups[0].coverArtUrl.includes('coverartarchive.org/release-group/'));
  await getArtistDiscography({ artistId, forceRefresh: true }, {
    fetchImpl: catalogFetch, minIntervalMs: 0, timeoutMs: 1000
  });
  assert.deepEqual(offsets, [0, 100, 0, 100], 'forceRefresh should bypass the discography cache');

  const mappedRelease = mapReleaseGroup({
    id: artistId, title: 'Mapped Release', 'primary-type': 'EP',
    'secondary-types': ['Live'], 'first-release-date': '2001-02-03'
  });
  assert.equal(mappedRelease.primaryType, 'EP');
  assert.equal(mappedRelease.firstReleaseDate, '2001-02-03');
  await assert.rejects(
    getArtistDiscography({ artistId: 'not-a-valid-mbid' }),
    /valid MusicBrainz artist/
  );
});
}

// ========== Artist discovery ==========
{
const assert = require('node:assert/strict');
const { searchTasteArtists } = require('../js/main/find-music').search;

test('discovers artists for up to three unique genre tags', async () => {
  const requests = [];
  const response = await searchTasteArtists({ genres: ['Rock', 'Jazz', 'rock', '', 'Pop'] }, {
    fetchImpl: async (url, options) => {
      requests.push({ url: new URL(url), options });
      const genre = requests.at(-1).url.searchParams.get('query');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          artists: [{
            id: `mbid-${requests.length}`,
            name: `Artist ${requests.length}`,
            score: 97,
            type: 'Group',
            area: { name: 'United States' },
            'life-span': { begin: '2012' },
            disambiguation: 'Test artist'
          }]
        })
      };
    },
    minIntervalMs: 0,
    maxRetries: 0,
    timeoutMs: 1000
  });

  assert.equal(requests.length, 3);
  assert.deepEqual(response.genres.map((group) => group.genre), ['Rock', 'Jazz', 'Pop']);
  assert.equal(response.resultCount, 3);
  assert.equal(response.genres[0].artists[0].name, 'Artist 1');
  assert.equal(response.genres[0].artists[0].country, 'United States');
  assert.match(response.genres[0].artists[0].musicBrainzUrl, /musicbrainz\.org\/artist\/mbid-1$/);
  assert.equal(requests[0].url.searchParams.get('query'), 'tag:"Rock"');
  assert.equal(requests[0].options.headers['User-Agent'].startsWith('Sleeve/'), true);
});

test('rejects empty discovery genre input', async () => {
  await assert.rejects(
    () => searchTasteArtists({ genres: [' ', '', null] }, { minIntervalMs: 0 }),
    /at least one known genre/
  );
});

test('limits discovery requests to three genres and de-duplicates case-insensitively', async () => {
  let calls = 0;
  const response = await searchTasteArtists({ genres: ['Indie', 'indie', 'Electronic', 'Jazz', 'Metal'] }, {
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, json: async () => ({ artists: [] }) };
    },
    minIntervalMs: 0,
    maxRetries: 0,
    timeoutMs: 1000
  });
  assert.equal(calls, 3);
  assert.deepEqual(response.genres.map((group) => group.genre), ['Indie', 'Electronic', 'Jazz']);
});
}

// ========== Spotify search links ==========
{
const assert = require('node:assert/strict');
const links = require('../js/renderer/helpers').spotifyLinks;
const core = require('../js/main/find-music').core;

test('builds Spotify artist and music search links without requiring Spotify API access', () => {
  const result = links.buildArtistLinks('Björk & The Sugarcubes');
  assert.equal(result.artistUrl, 'https://open.spotify.com/search/Bj%C3%B6rk%20%26%20The%20Sugarcubes');
  assert.equal(result.musicUrl, 'https://open.spotify.com/search/Bj%C3%B6rk%20%26%20The%20Sugarcubes%20songs');
  assert.equal(core.isAllowedHost(new URL(result.artistUrl).hostname), true);
  assert.equal(core.isAllowedHost(new URL(result.musicUrl).hostname), true);
});

test('rejects empty artist names and safely encodes search text', () => {
  assert.equal(links.buildArtistLinks('  '), null);
  assert.equal(links.buildSpotifySearchUrl('  '), '');
  const url = new URL(links.buildSpotifySearchUrl('Artist / with ? symbols'));
  assert.equal(url.origin, 'https://open.spotify.com');
  assert.equal(url.pathname, '/search/Artist%20%2F%20with%20%3F%20symbols');
});

test('bounds search input length', () => {
  const url = links.buildSpotifySearchUrl('x'.repeat(500));
  assert.equal(decodeURIComponent(url.split('/search/')[1]).length, 240);
});

test('builds a safe SpotDL launch context for a discovered artist', () => {
  const context = links.buildSpotdlDiscoveryContext('  Björk & The Sugarcubes  ');
  assert.deepEqual(context, {
    artistName: 'Björk & The Sugarcubes',
    artistSearchUrl: 'https://open.spotify.com/search/Bj%C3%B6rk%20%26%20The%20Sugarcubes'
  });
  assert.equal(core.isAllowedHost(new URL(context.artistSearchUrl).hostname), true);
  assert.equal(links.buildSpotdlDiscoveryContext('   '), null);
  assert.equal(links.buildSpotdlDiscoveryContext('x'.repeat(250)).artistName.length, 200);
});

test('distinguishes canonical Spotify content URLs from search URLs', () => {
  assert.equal(links.isSpotifyContentUrl('https://open.spotify.com/artist/abc123'), true);
  assert.equal(links.isSpotifyContentUrl('https://open.spotify.com/intl-en/track/abc123?si=share'), true);
  assert.equal(links.isSpotifyContentUrl('https://spotify.link/shortcode'), true);
  assert.equal(links.isSpotifyContentUrl('https://open.spotify.com/search/Bj%C3%B6rk'), false);
  assert.equal(links.isSpotifyContentUrl('http://open.spotify.com/track/abc123'), false);
  assert.equal(links.isSpotifyContentUrl('https://example.com/track/abc123'), false);
  assert.equal(links.isSpotifyContentUrl('https://open.spotify.com/artist/abc123/extra'), false);
});

test('recognizes only HTTPS Spotify artist-search URLs for the discovery shortcut', () => {
  assert.equal(links.isSpotifySearchUrl('https://open.spotify.com/search/Bj%C3%B6rk'), true);
  assert.equal(links.isSpotifySearchUrl('https://open.spotify.com/search/'), false);
  assert.equal(links.isSpotifySearchUrl('http://open.spotify.com/search/Bjork'), false);
  assert.equal(links.isSpotifySearchUrl('https://example.com/search/Bjork'), false);
});
}

// ========== Download folder watcher ==========
{
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const watch = require('../js/main/find-music').watch;

async function main() {
  assert.equal(watch.isSupportedAudioFile('track.mp3'), true);
  assert.equal(watch.isSupportedAudioFile('album.FLAC'), true);
  assert.equal(watch.isSupportedAudioFile('download.mp3.crdownload'), false);
  assert.equal(watch.isSupportedAudioFile('cover.jpg'), false);
  assert.equal(watch.isPathInside('/tmp/music', '/tmp/music/sub/song.mp3'), true);
  assert.equal(watch.isPathInside('/tmp/music', '/tmp/music-sibling/song.mp3'), false);
  assert.equal(watch.mimeForPath('song.mp3'), 'audio/mpeg');

  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sleeve-find-music-watch-'));
  try {
    await fs.promises.mkdir(path.join(root, 'album'));
    await fs.promises.writeFile(path.join(root, 'song.mp3'), Buffer.from([1, 2, 3]));
    await fs.promises.writeFile(path.join(root, 'album', 'deep.flac'), Buffer.from([4, 5]));
    await fs.promises.writeFile(path.join(root, 'album', 'partial.flac.crdownload'), Buffer.from([6]));
    const entries = await watch.scanAudioFolder(root);
    const names = entries.map((entry) => path.basename(entry.path)).sort();
    assert.deepEqual(names, ['deep.flac', 'song.mp3']);
    assert.equal(entries.every((entry) => entry.size > 0 && Number.isFinite(entry.mtimeMs)), true);

    const cloneable = structuredClone({ bytes: Uint8Array.from([1, 2, 3]), path: entries[0].path });
    assert.deepEqual(Array.from(cloneable.bytes), [1, 2, 3]);
  } finally {
    await fs.promises.rm(root, { recursive: true, force: true });
  }

}

test('Download folder watcher', main);
}

// ========== Public link details ==========
{
const assert = require('node:assert/strict');
const pub = require('../js/main/find-music').publicMetadata;

const ok = (payload, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => payload });

test('Public link details', async () => {
  const valid = pub.spotifyReference('https://open.spotify.com/track/1234567890123456789012?si=example');
  assert.equal(valid.type, 'track');
  assert.equal(valid.url, 'https://open.spotify.com/track/1234567890123456789012');
  assert.throws(() => pub.spotifyReference('https://evil.example/track/1234567890123456789012'), /domain|supported music-link/i);

  const playlist = await pub.resolvePublicSpotifyLink({ url: 'https://open.spotify.com/playlist/1234567890123456789012' }, { fetchImpl: async () => { throw new Error('playlist lookup must not call Spotify API'); } });
  assert.equal(playlist.requiresCsv, true);
  assert.match(playlist.message, /Exportify CSV/i);

  const trackResponses = [
    { title: 'Paper Planes', thumbnail_url: 'https://i.scdn.co/image/example', provider_name: 'Spotify' },
    { resultCount: 2, results: [
      { wrapperType: 'track', kind: 'song', trackId: 1, collectionId: 101, trackName: 'Paper Planes', artistName: 'M.I.A.', collectionName: 'Kala', trackTimeMillis: 205000, trackNumber: 5, artworkUrl100: 'https://is.example/cover.jpg' },
      { wrapperType: 'track', kind: 'song', trackId: 2, collectionId: 202, trackName: 'Paper Planes', artistName: 'Another Artist', collectionName: 'Other Album', trackTimeMillis: 205000 }
    ] }
  ];
  const track = await pub.resolvePublicSpotifyLink({ url: 'https://open.spotify.com/track/1234567890123456789012' }, { fetchImpl: async (url) => ok(trackResponses.shift()) });
  assert.equal(track.kind, 'track');
  assert.equal(track.ambiguous, true);
  assert.equal(track.candidates.length, 2);
  assert.equal(track.track, null);

  const albumResponses = [
    { title: 'Kind of Blue', thumbnail_url: 'https://i.scdn.co/image/example' },
    { resultCount: 1, results: [{ wrapperType: 'collection', collectionId: 12345, collectionName: 'Kind of Blue', artistName: 'Miles Davis', trackCount: 2, releaseDate: '1959-08-17', artworkUrl100: 'https://is.example/cover.jpg' }] },
    { resultCount: 3, results: [
      { wrapperType: 'collection', collectionId: 12345, collectionName: 'Kind of Blue', artistName: 'Miles Davis', trackCount: 2, artworkUrl100: 'https://is.example/cover.jpg' },
      { wrapperType: 'track', kind: 'song', trackId: 101, collectionId: 12345, collectionName: 'Kind of Blue', artistName: 'Miles Davis', trackName: 'So What', trackNumber: 1, trackTimeMillis: 545000 },
      { wrapperType: 'track', kind: 'song', trackId: 102, collectionId: 12345, collectionName: 'Kind of Blue', artistName: 'Miles Davis', trackName: 'Freddie Freeloader', trackNumber: 2, trackTimeMillis: 589000 }
    ] }
  ];
  const album = await pub.resolvePublicSpotifyLink({ url: 'https://open.spotify.com/album/1234567890123456789012' }, { fetchImpl: async () => ok(albumResponses.shift()) });
  assert.equal(album.kind, 'album');
  assert.equal(album.ambiguous, false);
  assert.equal(album.collection.artist, 'Miles Davis');
  assert.equal(album.collection.tracks.length, 2);
  assert.equal(album.collection.tracks[0].title, 'So What');
  assert.equal(album.collection.tracks[0].durationSec, 545);

  await assert.rejects(() => pub.fetchJson('https://example.com', 'Public metadata', { fetchImpl: async () => ok({}, 403) }), /HTTP 403/);
});
}

// ========== YouTube references ==========
{
const assert = require('node:assert/strict');
const pub = require('../js/main/find-music').publicMetadata;

const ok = (payload, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => payload });

test('YouTube references', async () => {
  const normal = pub.youtubeReference('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijk');
  assert.equal(normal.type, 'video');
  assert.equal(normal.id, 'dQw4w9WgXcQ');
  assert.equal(normal.url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(normal.playlistId, 'PLabcdefghijk');
  assert.equal(pub.youtubeReference('https://youtu.be/dQw4w9WgXcQ').id, 'dQw4w9WgXcQ');
  assert.equal(pub.youtubeReference('https://music.youtube.com/playlist?list=PLabcdefghijk').type, 'playlist');
  assert.throws(() => pub.youtubeReference('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'), /YouTube/i);
  assert.throws(() => pub.youtubeReference('http://youtube.com/watch?v=dQw4w9WgXcQ'), /HTTPS/i);
  assert.deepEqual(pub.parseYouTubeTrackTitle('M.I.A. - Paper Planes (Official Music Video)', 'M.I.A. - Topic'), {
    title: 'Paper Planes', artist: 'M.I.A.', originalTitle: 'M.I.A. - Paper Planes (Official Music Video)'
  });
  assert.equal(pub.parseYouTubeTrackTitle('Paper Planes - M.I.A. (Official Audio)', 'M.I.A.').title, 'Paper Planes');

  const playlist = await pub.resolvePublicYouTubeLink({ url: 'https://www.youtube.com/playlist?list=PLabcdefghijk' }, {
    fetchImpl: async () => { throw new Error('playlist handling must not try to fetch video oEmbed'); }
  });
  assert.equal(playlist.requiresCsv, true);
  assert.match(playlist.message, /CSV track list/i);

  const queue = [
    { title: 'M.I.A. - Paper Planes (Official Music Video)', author_name: 'M.I.A. - Topic', thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' },
    { resultCount: 2, results: [
      { wrapperType: 'track', kind: 'song', trackId: 1, collectionId: 101, trackName: 'Paper Planes', artistName: 'M.I.A.', collectionName: 'Kala', trackTimeMillis: 205000, trackNumber: 5, artworkUrl100: 'https://is.example/cover.jpg' },
      { wrapperType: 'track', kind: 'song', trackId: 2, collectionId: 202, trackName: 'Paper Planes', artistName: 'Another Artist', collectionName: 'Other Album', trackTimeMillis: 205000 }
    ] }
  ];
  const result = await pub.resolvePublicLink({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, {
    fetchImpl: async (url) => {
      assert.ok(url.startsWith('https://www.youtube.com/oembed?') || url.startsWith('https://itunes.apple.com/search?'));
      return ok(queue.shift());
    }
  });
  assert.equal(result.kind, 'track');
  assert.equal(result.sourceService, 'YouTube');
  assert.equal(result.track.title, 'Paper Planes');
  assert.equal(result.track.artist, 'M.I.A.');
  assert.match(result.message, /will not download or extract YouTube audio/i);

});
}

// ========== Playlist CSV import ==========
test('Playlist CSV import', () => {
const assert = require('node:assert/strict');
const core = require('../js/renderer/helpers').importCore;

const csv = '\uFEFFTrack URI,Track Name,Artist Name(s),Album Name,Track Duration (ms),ISRC,Album URI\r\n' +
  'spotify:track:1234567890123456789012,"Hello, world",Example Artist,"First, Album",185000,USABC2300001,spotify:album:1234567890123456789012\r\n' +
  'spotify:track:2234567890123456789012,"A ""quoted"" title",Another Artist,Second Album,210000,,spotify:album:2234567890123456789012\r\n';
const parsed = core.parseExportifyCsv(csv, { fileName: 'My Playlist.csv' });
assert.equal(parsed.collectionName, 'My Playlist');
assert.equal(parsed.tracks.length, 2);
assert.equal(parsed.tracks[0].title, 'Hello, world');
assert.equal(parsed.tracks[0].album, 'First, Album');
assert.equal(parsed.tracks[0].durationSec, 185);
assert.equal(parsed.tracks[0].isrc, 'USABC2300001');
assert.equal(parsed.tracks[0].albumUri, 'spotify:album:1234567890123456789012');
assert.equal(parsed.tracks[1].title, 'A "quoted" title');

assert.throws(() => core.parseExportifyCsv('Name,Artist\nOnly title,', { fileName: 'bad.csv' }), /No rows|title and artist/i);
assert.throws(() => core.parseExportifyCsv('Track Name,Album\nSong,Album', {}), /track-title and artist columns/i);
assert.throws(() => core.parseCsvRows('Track Name,Artist\n"Unclosed,Artist'), /unclosed quoted field/i);

const tracks = [
  { sourceIndex: 0, title: 'Hello, world', artist: 'Example Artist', album: 'First Album', durationSec: 185, status: 'pending' },
  { sourceIndex: 1, title: 'Local Song', artist: 'Local Artist', durationSec: 100, status: 'pending' },
  { sourceIndex: 2, title: 'local song', artist: 'Local Artist', durationSec: 100, status: 'pending' }
];
const owned = core.markAlreadyOwned(tracks, [
  { title: 'Hello, world', artist: 'Example Artist', duration: 185 },
  { title: 'Local Song', artist: 'Local Artist', duration: 100 }
]);
assert.equal(owned[0].status, 'already-have');
assert.equal(owned[1].status, 'already-have');
assert.equal(owned[2].status, 'already-have');
const duplicateOnly = core.markAlreadyOwned([
  { title: 'Song A', artist: 'Artist A' }, { title: 'Song A', artist: 'Artist A' }
], []);
assert.equal(duplicateOnly[0].status, 'missing');
assert.equal(duplicateOnly[1].status, 'duplicate-in-playlist');
assert.equal(core.normalizeText('Beyoncé feat. Artist'), 'beyonce feat artist');
});

// ========== Import screen wiring ==========
test('Import screen wiring', () => {
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'js/renderer/find-music.js'), 'utf8');
const core = fs.readFileSync(path.join(root, 'js/renderer/helpers.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/find-music.css'), 'utf8');
assert.match(ui, /Paste a link\. Download audio\./);
assert.match(ui, /Choose CSV file/);
assert.match(ui, /Download Audio/);
assert.match(ui, /Fetch Whole Album/);
assert.match(ui, /sleeve:find-music-get-library/);
assert.match(ui, /sleeve:find-music-reset/);
assert.match(ui, /findMusicResolvePublicLink/);
assert.doesNotMatch(ui, /findMusicSpotifyExchangeCode|findMusicSpotifyGetPlaylist|spotifyLogin/);
assert.match(core, /trackdurationms/);
assert.match(core, /markAlreadyOwned/);
assert.match(css, /fm-import-workflow/);
});

// ========== In-app downloads ==========
{
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {
  isArchiveHost,
  isSafeArchiveIdentifier,
  isExplicitlyOpenLicense,
  licenseLabel,
  isAudioFilename,
  sanitizeFileName,
  searchOpenLicensedAudio,
  extractZipAudioBuffers,
  crc32,
  downloadOpenLicensedAudio
} = require('../js/main/downloads').download;


function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.bytes);
    const compressed = zlib.deflateRawSync(raw);
    const checksum = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034B50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014B50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuffer, eocd]);
}

test('In-app downloads', async () => {
  assert.equal(isArchiveHost('archive.org'), true);
  assert.equal(isArchiveHost('ia801.us.archive.org'), true);
  assert.equal(isArchiveHost('notarchive.org'), false);
  assert.equal(isSafeArchiveIdentifier('artist_album-2024'), true);
  assert.equal(isSafeArchiveIdentifier('../outside'), false);
  assert.equal(isExplicitlyOpenLicense('https://creativecommons.org/licenses/by/4.0/'), true);
  assert.equal(isExplicitlyOpenLicense('http://creativecommons.org/licenses/by-nc/3.0/'), true);
  assert.equal(isExplicitlyOpenLicense('https://example.com/free'), false);
  assert.equal(licenseLabel('https://creativecommons.org/licenses/by-nc-nd/4.0/'), 'Creative Commons BY-NC-ND 4.0');
  assert.equal(licenseLabel('https://creativecommons.org/publicdomain/zero/1.0/'), 'CC0 1.0 Public Domain Dedication');
  assert.equal(isAudioFilename('song.FLAC'), true);
  assert.equal(isAudioFilename('receipt.pdf'), false);
  assert.equal(sanitizeFileName('../../CON.mp3').includes('..'), false);

  const zip = makeZip([
    { name: 'Album/01 - Song.mp3', bytes: Buffer.from('ID3 test data') },
    { name: 'Album/cover.jpg', bytes: Buffer.from('image data') },
    { name: '../escape.flac', bytes: Buffer.from('bad path') }
  ]);
  const extracted = extractZipAudioBuffers(zip);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].name, '01 - Song.mp3');
  assert.deepEqual(extracted[0].bytes, Buffer.from('ID3 test data'));

  let requests = 0;
  const fakeFetch = async (url, options = {}) => {
    assert.equal(options.redirect, 'manual');
    assert.equal(isArchiveHost(new URL(url).hostname), true);
    requests += 1;
    const parsed = new URL(url);
    if (parsed.pathname === '/advancedsearch.php') {
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({ response: { docs: [{ identifier: 'open-song-1', title: 'Test Tune', creator: 'Sample Artist', mediatype: 'audio' }] } })
      };
    }
    if (parsed.pathname === '/metadata/open-song-1') {
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({
          metadata: { identifier: 'open-song-1', mediatype: 'audio', title: 'Test Tune', creator: 'Sample Artist', year: '2023', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' },
          files: [{ name: 'test-tune.mp3', format: 'MP3', size: '12' }]
        })
      };
    }
    if (parsed.pathname === '/download/open-song-1/test-tune.mp3') {
      const bytes = Buffer.from('mock-audio-bytes');
      return {
        ok: true, status: 200,
        headers: { get: (name) => ({ 'content-type': 'audio/mpeg', 'content-length': String(bytes.length) }[String(name).toLowerCase()] || null) },
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const search = await searchOpenLicensedAudio({ title: 'Test Tune', artist: 'Sample Artist' }, { fetchImpl: fakeFetch });
  assert.equal(search.results.length, 1);
  assert.equal(search.results[0].licenseLabel, 'Creative Commons BY 4.0');
  assert.equal(search.results[0].files[0].name, 'test-tune.mp3');
  assert.equal(requests, 2);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sleeve-download-test-'));
  try {
    const downloads = new Set();
    const result = await downloadOpenLicensedAudio({ identifier: 'open-song-1', fileName: 'test-tune.mp3' }, {
      app: { getPath: () => tempDir },
      completedDownloads: downloads,
      fetchImpl: fakeFetch
    });
    assert.equal(fs.existsSync(result.path), true);
    assert.equal(downloads.has(result.path), true);
    assert.equal(fs.readFileSync(result.path, 'utf8'), 'mock-audio-bytes');
    assert.equal(result.licenseLabel, 'Creative Commons BY 4.0');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

});
}

// ========== Collection ZIP downloads ==========
{
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  resolveOpenLicensedTrack,
  scoreOpenLicensedTrack,
  downloadOpenAudioCollection,
  extractZipAudioBuffers
} = require('../js/main/downloads').download;

test('Collection ZIP downloads', async () => {
  assert.equal(scoreOpenLicensedTrack(
    { title: 'Test Tune', artist: 'Sample Artist' },
    { title: 'Test Tune', creator: 'Sample Artist', files: [{ name: 'test-tune.mp3' }] },
    { name: '01 - Test Tune.mp3' }
  ).accepted, true);
  assert.equal(scoreOpenLicensedTrack(
    { title: 'Test Tune', artist: 'Sample Artist' },
    { title: 'Different Song', creator: 'Unrelated Band', files: [{ name: 'different-song.mp3' }] },
    { name: 'different-song.mp3' }
  ).accepted, false, 'A weak title/artist candidate must be rejected');

  const requests = [];
  const fakeFetch = async (url, options = {}) => {
    assert.equal(options.redirect, 'manual');
    const parsed = new URL(url);
    requests.push(parsed.href);
    if (parsed.pathname === '/advancedsearch.php') {
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({ response: { docs: [{ identifier: 'open-song-1', title: 'Test Tune', creator: 'Sample Artist', mediatype: 'audio' }] } })
      };
    }
    if (parsed.pathname === '/metadata/open-song-1') {
      return {
        ok: true, status: 200,
        headers: { get: () => null },
        json: async () => ({
          metadata: { identifier: 'open-song-1', mediatype: 'audio', title: 'Test Tune', creator: 'Sample Artist', year: '2024', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' },
          files: [{ name: 'test-tune.mp3', format: 'MP3', size: '15' }]
        })
      };
    }
    if (parsed.pathname === '/download/open-song-1/test-tune.mp3') {
      const bytes = Buffer.from('mock-audio-file');
      return {
        ok: true, status: 200,
        headers: { get: (name) => ({ 'content-type': 'audio/mpeg', 'content-length': String(bytes.length) }[String(name).toLowerCase()] || null) },
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      };
    }
    throw new Error(`Unexpected test URL: ${parsed.href}`);
  };

  const match = await resolveOpenLicensedTrack({ title: 'Test Tune', artist: 'Sample Artist' }, { fetchImpl: fakeFetch });
  assert.ok(match, 'Should return a single reliable open-license match');
  assert.equal(match.file.name, 'test-tune.mp3');
  assert.ok(Math.round(match.score * 100) >= 95);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sleeve-inapp-collection-'));
  try {
    const jobs = new Map();
    const progress = [];
    const result = await downloadOpenAudioCollection({
      requestId: 'job-test-01',
      collectionName: 'Sample Playlist',
      tracks: [{ sourceIndex: 4, title: 'Test Tune', artist: 'Sample Artist', album: 'Sample EP' }]
    }, {
      app: { getPath: () => tempDir },
      completedDownloads: new Set(),
      collectionJobs: jobs,
      fetchImpl: fakeFetch,
      onCollectionProgress: (payload) => progress.push(payload)
    });

    assert.equal(result.downloadedCount, 1);
    assert.equal(result.packagedCount, 1);
    assert.equal(result.results[0].index, 4, 'Original playlist row index is preserved, including duplicate/unavailable rows');
    assert.equal(result.results[0].status, 'downloaded');
    assert.ok(result.zipPath && fs.existsSync(result.zipPath), 'ZIP should be saved locally');
    assert.ok(progress.some((payload) => payload.phase === 'resolving'));
    assert.ok(progress.some((payload) => payload.phase === 'downloading'));
    assert.ok(progress.some((payload) => payload.phase === 'packaging'));

    const entries = extractZipAudioBuffers(fs.readFileSync(result.zipPath));
    assert.equal(entries.length, 1);
    assert.equal(entries[0].name, '01 - Test Tune.mp3');
    assert.equal(entries[0].bytes.toString('utf8'), 'mock-audio-file');

    const noMatch = await scoreOpenLicensedTrack(
      { title: 'Test Tune', artist: 'Sample Artist' },
      { title: 'Different Song', creator: 'Unrelated Band', files: [{ name: 'different-song.mp3' }] },
      { name: 'different-song.mp3' }
    );
    assert.equal(noMatch.accepted, false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

});
}

// ========== File conversion ==========
test('File conversion', () => {
const assert = require('node:assert/strict');
const path = require('node:path');
const converter = require('../js/main/downloads').convert;

assert.equal(converter.validFormat('mp3'), 'mp3');
assert.equal(converter.validFormat('MP4'), 'mp4');
assert.throws(() => converter.validFormat('wav'), /Choose MP3 audio or MP4 video/);
assert.equal(converter.sourceKind('C:\\Songs\\video.mkv'), 'video');
assert.equal(converter.sourceKind('/home/me/track.FLAC'), 'audio');
assert.equal(converter.sourceKind('/home/me/not-media.txt'), '');
assert.equal(converter.sanitizeBaseName('../../Song: Title?.mp3'), 'Song Title .mp3');
assert.equal(converter.sanitizeBaseName('C:\\Users\\Me\\My Video.mp4'), 'My Video.mp4');
const mp3 = converter.buildFfmpegArgs('input.mp4', 'output.mp3', 'mp3');
assert.deepEqual(mp3.slice(mp3.indexOf('-i'), mp3.indexOf('-i') + 2), ['-i', 'input.mp4']);
assert.ok(mp3.includes('libmp3lame'));
assert.ok(mp3.includes('-vn'));
assert.ok(!mp3.includes('libx264'));
const mp4 = converter.buildFfmpegArgs('input.mov', 'output.mp4', 'mp4');
assert.ok(mp4.includes('libx264'));
assert.ok(mp4.includes('aac'));
assert.ok(mp4.includes('0:v:0'));
assert.throws(() => converter.buildFfmpegArgs('in.mp4', 'out.avi', 'avi'), /Choose MP3 audio or MP4 video/);
assert.equal(converter.parseProgressTime('out_time_ms=3000000'), 3);
assert.equal(converter.parseProgressTime('frame=250'), null);
assert.equal(converter.progressPercent(50, 100), 50);
assert.equal(converter.progressPercent(100, 100), 99);
assert.equal(converter.progressPercent(10, null), null);
const files = new Set([path.join('out', 'Song (Sleeve).mp3')]);
assert.equal(converter.uniqueOutputPath('out', 'Song (Sleeve)', 'mp3', p => files.has(p)), path.join('out', 'Song (Sleeve) (2).mp3'));
});


// ========== Artist profile metadata ==========
test('loads verified artist facts, similar artists, and Artist Radio discoveries', async () => {
  const assert = require('node:assert/strict');
  const { getArtistProfile } = require('../js/main/find-music').search;
  const artistId = '55555555-5555-4555-8555-555555555555';
  const similarId = '66666666-6666-4666-8666-666666666666';
  const seedRecordingId = '77777777-7777-4777-8777-777777777777';
  const relatedRecordingId = '88888888-8888-4888-8888-888888888888';
  const calls = [];
  const result = await getArtistProfile({ artistId, forceRefresh: true }, {
    minIntervalMs: 0,
    timeoutMs: 1000,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), headers: options.headers });
      if (String(url).includes('/ws/2/artist/')) {
        return {
          ok: true, status: 200, json: async () => ({
            id: artistId, name: 'Profile Test Artist', country: 'US',
            area: { name: 'New York' },
            'life-span': { begin: '1998', end: '', ended: false },
            relations: [{ type: 'wikipedia', url: { resource: 'https://en.wikipedia.org/wiki/Profile_Test_Artist' } }]
          })
        };
      }
      if (String(url).includes('en.wikipedia.org/api/rest_v1/page/summary/')) {
        return {
          ok: true, status: 200, json: async () => ({
            type: 'standard', extract: 'A short verified biography.',
            content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Profile_Test_Artist' } }
          })
        };
      }
      if (String(url).includes('api.listenbrainz.org/1/lb-radio/artist/')) {
        return {
          ok: true, status: 200, json: async () => ({
            [artistId]: [{ recording_mbid: seedRecordingId, similar_artist_mbid: artistId, similar_artist_name: 'Profile Test Artist', total_listen_count: 50 }],
            [similarId]: [{ recording_mbid: relatedRecordingId, similar_artist_mbid: similarId, similar_artist_name: 'Related Test Artist', total_listen_count: 42 }]
          })
        };
      }
      if (String(url).includes('/ws/2/recording/')) {
        const parsed = new URL(String(url));
        assert.match(parsed.searchParams.get('query'), /rid:\(/);
        assert.match(parsed.searchParams.get('query'), new RegExp(seedRecordingId));
        assert.match(parsed.searchParams.get('query'), new RegExp(relatedRecordingId));
        return {
          ok: true, status: 200, json: async () => ({
            recordings: [
              { id: seedRecordingId, title: 'Seed Artist Song', 'artist-credit': [{ name: 'Profile Test Artist', joinphrase: '' }], releases: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Seed Artist Album' }] },
              { id: relatedRecordingId, title: 'Related Test Song', 'artist-credit': [{ name: 'Related Test Artist', joinphrase: '' }], releases: [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', title: 'Related Test Album' }] }
            ]
          })
        };
      }
      throw new Error('Unexpected metadata URL: ' + url);
    }
  });
  assert.equal(result.name, 'Profile Test Artist');
  assert.equal(result.country, 'United States');
  assert.equal(result.origin, 'New York');
  assert.equal(result.beginDate, '1998');
  assert.equal(result.biography, 'A short verified biography.');
  assert.equal(result.similarArtists[0].name, 'Related Test Artist');
  assert.equal(result.radioError, '');
  assert.equal(result.radioMetadataError, '');
  assert.ok(result.radioTracks.some(track => track.recordingMbid === seedRecordingId && track.title === 'Seed Artist Song' && track.artist === 'Profile Test Artist' && track.album === 'Seed Artist Album'));
  assert.ok(result.radioTracks.some(track => track.recordingMbid === relatedRecordingId && track.title === 'Related Test Song' && track.artist === 'Related Test Artist' && track.album === 'Related Test Album'));
  assert.equal(result.radioTracks.find(track => track.recordingMbid === seedRecordingId).coverArtUrl,
    'https://coverartarchive.org/release/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/front-250');
  assert.match(result.radioTracks[0].spotifyTrackUrl, /^https:\/\/open\.spotify\.com\/search\//);
  assert.match(result.radioTracks[0].spotifyAlbumUrl, /^https:\/\/open\.spotify\.com\/search\//);
  assert.match(result.radioTracks[0].spotifyArtistUrl, /^https:\/\/open\.spotify\.com\/search\//);
  assert.equal(calls.length, 4);
  await assert.rejects(
    getArtistProfile({ artistId: 'not-a-valid-mbid' }),
    /valid MusicBrainz artist/
  );
});
