/*
 * Pure helper functions (no screen code), so tests can require this file.
 *
 * - Stem presets
 * - Duplicate detection
 * - Music taste analysis
 * - Spotify search links
 * - Playlist CSV / link parsing
 */

// ========== Stem presets ==========

'use strict';

(function attachSleeveStemPresets(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports.stemPresets = api;
  if (root) root.SleeveStemPresets = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createStemPresetCore() {
  const STEM_NAMES = Object.freeze(['drums', 'vocals', 'bass', 'guitar', 'piano', 'other']);
  const STEM_VOLUME_MAX = 2.5;
  const ORIGINAL = Object.freeze({ drums: 1, vocals: 1, bass: 1, guitar: 1, piano: 1, other: 1 });
  const BUILT_IN_PRESETS = Object.freeze([
    Object.freeze({ id: 'original', name: 'Original', isBuiltIn: true, volumes: ORIGINAL }),
    Object.freeze({ id: 'acapella', name: 'Acapella', isBuiltIn: true, volumes: Object.freeze({ drums: 0, vocals: 1, bass: 0, guitar: 0, piano: 0, other: 0 }) }),
    Object.freeze({ id: 'instrumental', name: 'Instrumental', isBuiltIn: true, volumes: Object.freeze({ drums: 1, vocals: 0, bass: 1, guitar: 1, piano: 1, other: 1 }) }),
    Object.freeze({ id: 'vocal-focus', name: 'Vocal Focus', isBuiltIn: true, volumes: Object.freeze({ drums: 0.65, vocals: 1.5, bass: 0.7, guitar: 0.7, piano: 0.7, other: 0.7 }) }),
    Object.freeze({ id: 'drum-focus', name: 'Drum Focus', isBuiltIn: true, volumes: Object.freeze({ drums: 1.6, vocals: 0.7, bass: 0.75, guitar: 0.7, piano: 0.7, other: 0.7 }) }),
    Object.freeze({ id: 'bass-focus', name: 'Bass Focus', isBuiltIn: true, volumes: Object.freeze({ drums: 0.8, vocals: 0.7, bass: 1.6, guitar: 0.7, piano: 0.7, other: 0.7 }) })
  ]);

  function clampVolume(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.min(STEM_VOLUME_MAX, number)) : fallback;
  }

  function normalizeVolumes(input, fallback) {
    const base = fallback || ORIGINAL;
    const result = {};
    STEM_NAMES.forEach((name) => { result[name] = clampVolume(input && input[name], base[name]); });
    return result;
  }

  function normalizePreset(record) {
    if (!record || typeof record !== 'object') return null;
    const id = String(record.id || '').trim();
    const name = String(record.name || '').trim().slice(0, 48);
    if (!id || !name || id.length > 120) return null;
    if (BUILT_IN_PRESETS.some((preset) => preset.id === id)) return null;
    return {
      id,
      name,
      isBuiltIn: false,
      volumes: normalizeVolumes(record.volumes),
      createdAt: Number(record.createdAt) || Date.now(),
      updatedAt: Number(record.updatedAt) || Date.now()
    };
  }

  function effectiveGain(volumes, name, state) {
    const settings = state || {};
    if (settings.muted) return 0;
    if (settings.solo && settings.solo !== name) return 0;
    return clampVolume(volumes && volumes[name], 1);
  }

  return Object.freeze({
    STEM_NAMES,
    STEM_VOLUME_MAX,
    ORIGINAL,
    BUILT_IN_PRESETS,
    clampVolume,
    normalizeVolumes,
    normalizePreset,
    effectiveGain
  });
});

// ========== Duplicate detection ==========

/* Sleeve duplicate detection helpers. CommonJS export for tests; browser-safe API. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports.duplicateDetection = api;
  if (root) root.SleeveDuplicateDetection = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function normalize(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .toLocaleLowerCase('en-US')
      .replace(/\.[a-z0-9]{1,8}$/i, '')
      .replace(/[’‘`]/g, "'")
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }
  function identity(track) {
    const title = normalize(track && (track.title || track.name || track.file && track.file.name));
    if (!title) return null;
    const artist = normalize(track && track.artist);
    const duration = Number(track && track.duration);
    const size = Number(track && (track.size || track.file && track.file.size));
    // Tagged tracks are matched on title + artist + duration; duration tolerates
    // small container/metadata differences. Untagged tracks require equal file size.
    if (artist && Number.isFinite(duration) && duration > 0) {
      return { key: `tagged|${title}|${artist}`, duration, mode: 'tagged' };
    }
    if (Number.isFinite(size) && size > 0) return { key: `file|${title}|${size}`, duration: 0, mode: 'file' };
    return null;
  }
  function findDuplicateGroups(tracks, ignoredKeys) {
    const ignored = ignoredKeys instanceof Set ? ignoredKeys : new Set(ignoredKeys || []);
    const buckets = new Map();
    for (const track of Array.isArray(tracks) ? tracks : []) {
      if (!track || track.id == null) continue;
      const id = identity(track);
      if (!id) continue;
      const bucket = buckets.get(id.key) || [];
      bucket.push({ track, identity: id });
      buckets.set(id.key, bucket);
    }
    const groups = [];
    for (const [key, entries] of buckets) {
      if (entries.length < 2) continue;
      if (entries[0].identity.mode === 'tagged') {
        // Split groups by duration (within 2.5 seconds), avoiding one title's live/studio versions.
        const clusters = [];
        for (const entry of entries.slice().sort((a, b) => a.identity.duration - b.identity.duration)) {
          let cluster = clusters.find(c => Math.abs(c[0].identity.duration - entry.identity.duration) <= 2.5);
          if (!cluster) clusters.push(cluster = []);
          cluster.push(entry);
        }
        for (const cluster of clusters) if (cluster.length > 1) { const group = makeGroup(key, cluster); if (!ignored.has(group.key)) groups.push(group); }
      } else {
        { const group = makeGroup(key, entries); if (!ignored.has(group.key)) groups.push(group); }
      }
    }
    return groups.sort((a, b) => a.title.localeCompare(b.title));
  }
  function makeGroup(key, entries) {
    const groupKey = entries[0].identity.mode === 'tagged'
      ? key + '|duration:' + Math.round(entries.reduce((sum, e) => sum + e.identity.duration, 0) / entries.length)
      : key;
    return {
      key: groupKey,
      title: String(entries[0].track.title || entries[0].track.name || 'Untitled'),
      artist: String(entries[0].track.artist || ''),
      tracks: entries.map(e => e.track)
    };
  }
  return { normalize, findDuplicateGroups };
});

// ========== Music taste analysis ==========

/* Sleeve Phase 4.1: deterministic library taste analysis.
 * Reads existing metadata only; it does not persist a duplicate profile or infer missing tags.
 */
(function attachSleeveTasteAnalysis(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports.tasteAnalysis = api;
  if (root) root.SleeveTasteAnalysis = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createTasteAnalysis() {
  'use strict';
  const DEFAULT_RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  const UNKNOWN_LABELS = new Set(['', 'unknown', 'unknown genre', 'unknown artist', 'n/a', 'none']);
  function normalizeLabel(value) {
    return String(value == null ? '' : value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  }
  function cleanLabel(value, fallback) {
    const label = String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
    return UNKNOWN_LABELS.has(normalizeLabel(label)) ? fallback : label;
  }
  function toCount(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }
  function toTimestamp(value) {
    if (value == null || value === '') return 0;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  function buildBreakdown(tracks, field, fallback, usePlays, limit, now, recentWindowMs) {
    const buckets = new Map();
    for (const track of tracks) {
      const label = cleanLabel(track[field], fallback);
      if (label === fallback) continue;
      const key = normalizeLabel(label);
      let bucket = buckets.get(key);
      if (!bucket) { bucket = { name: label, trackCount: 0, plays: 0, tasteWeight: 0, recentTrackCount: 0, latestPlayedAt: 0 }; buckets.set(key, bucket); }
      bucket.trackCount += 1;
      const plays = toCount(track.playCount);
      const lastPlayedAt = toTimestamp(track.lastPlayedAt);
      const age = now - lastPlayedAt;
      const freshness = lastPlayedAt > 0 && age >= 0 && age <= recentWindowMs && recentWindowMs > 0
        ? 1 - (age / recentWindowMs)
        : 0;
      bucket.plays += plays;
      bucket.tasteWeight += usePlays ? plays : 1;
      if (freshness > 0) {
        bucket.recentTrackCount += 1;
        bucket.latestPlayedAt = Math.max(bucket.latestPlayedAt, lastPlayedAt);
        bucket.tasteWeight += 10 * freshness;
      }
    }
    const rows = Array.from(buckets.values());
    const totalWeight = rows.reduce((sum, row) => sum + row.tasteWeight, 0);
    rows.forEach((row) => { row.sharePercent = totalWeight ? Math.round((row.tasteWeight / totalWeight) * 100) : 0; });
    rows.sort((a, b) => b.tasteWeight - a.tasteWeight || b.latestPlayedAt - a.latestPlayedAt || a.name.localeCompare(b.name));
    return { items: rows.slice(0, limit) };
  }
  function analyze(inputTracks, options) {
    const opts = options || {};
    const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now();
    const recentWindowMs = Number.isFinite(Number(opts.recentWindowMs)) ? Math.max(0, Number(opts.recentWindowMs)) : DEFAULT_RECENT_WINDOW_MS;
    const limit = Number.isFinite(Number(opts.limit)) ? Math.max(1, Math.min(50, Math.floor(Number(opts.limit)))) : 8;
    const tracks = (Array.isArray(inputTracks) ? inputTracks : []).filter((track) => track && track.kind !== 'video');
    const totalPlays = tracks.reduce((sum, track) => sum + toCount(track.playCount), 0);
    const usePlays = totalPlays > 0;
    const genres = buildBreakdown(tracks, 'genre', 'Unknown Genre', usePlays, limit, now, recentWindowMs).items;
    const artists = buildBreakdown(tracks, 'artist', 'Unknown Artist', usePlays, limit, now, recentWindowMs).items;
    const genreTaggedTrackCount = tracks.filter((track) => cleanLabel(track.genre, 'Unknown Genre') !== 'Unknown Genre').length;
    const artistTaggedTrackCount = tracks.filter((track) => cleanLabel(track.artist, 'Unknown Artist') !== 'Unknown Artist').length;
    const recentlyPlayedTrackCount = tracks.filter((track) => {
      const lastPlayedAt = toTimestamp(track.lastPlayedAt);
      return lastPlayedAt > 0 && lastPlayedAt <= now && (now - lastPlayedAt) <= recentWindowMs;
    }).length;
    const percent = (count) => tracks.length ? Math.round((count / tracks.length) * 100) : 0;
    return {
      generatedAt: now, trackCount: tracks.length, totalPlays,
      rankingBasis: usePlays ? 'plays' : 'track-count',
      recentlyPlayedTrackCount, recentWindowDays: Math.round(recentWindowMs / (24 * 60 * 60 * 1000)),
      metadataCoverage: { genreTaggedTrackCount, genrePercent: percent(genreTaggedTrackCount), artistTaggedTrackCount, artistPercent: percent(artistTaggedTrackCount) },
      genres, artists
    };
  }
  function buildTasteMixTracks(inputTracks, profile, limit, options) {
    const maxTracks = Number.isFinite(Number(limit)) ? Math.max(1, Math.min(100, Math.floor(Number(limit)))) : 25;
    if (!profile) return [];
    const opts = options || {};
    const random = typeof opts.random === 'function' ? opts.random : Math.random;
    const previousTrackIds = new Set(Array.isArray(opts.previousTrackIds) ? opts.previousTrackIds.map(String) : []);
    const sourceTracks = (Array.isArray(inputTracks) ? inputTracks : [])
      .filter((track) => track && track.kind !== 'video' && track.id != null);
    if (!sourceTracks.length) return [];

    // Prefer genre matches, then artist matches. This keeps recommendations
    // useful for libraries with incomplete genre tags instead of returning an
    // empty mix even though the taste profile has strong artist signals.
    let groups = (Array.isArray(profile.genres) ? profile.genres : []).slice(0, 5).map((genre) => ({
      name: cleanLabel(genre && genre.name, 'Unknown Genre'),
      weight: Math.max(1, toCount(genre && genre.sharePercent)),
      field: 'genre'
    })).filter((group) => group.name !== 'Unknown Genre');
    let candidates = groups.flatMap((group) => sourceTracks
      .filter((track) => normalizeLabel(cleanLabel(track.genre, 'Unknown Genre')) === normalizeLabel(group.name))
      .map((track) => ({ track, tasteWeight: group.weight })));

    if (!candidates.length) {
      groups = (Array.isArray(profile.artists) ? profile.artists : []).slice(0, 8).map((artist) => ({
        name: cleanLabel(artist && artist.name, 'Unknown Artist'),
        weight: Math.max(1, toCount(artist && artist.sharePercent)),
        field: 'artist'
      })).filter((group) => group.name !== 'Unknown Artist');
      candidates = groups.flatMap((group) => sourceTracks
        .filter((track) => normalizeLabel(cleanLabel(track.artist, 'Unknown Artist')) === normalizeLabel(group.name))
        .map((track) => ({ track, tasteWeight: group.weight })));
    }

    // Last fallback: use actual listening signals when the library has neither
    // usable genre nor artist tags. Never fabricate taste from unplayed files.
    if (!candidates.length) {
      candidates = sourceTracks.filter((track) => toCount(track.playCount) > 0 || toTimestamp(track.lastPlayedAt) > 0)
        .map((track) => {
          const played = toCount(track.playCount);
          const lastPlayedAt = toTimestamp(track.lastPlayedAt);
          const referenceTime = toTimestamp(profile.generatedAt) || Date.now();
          const ageDays = lastPlayedAt > 0 ? Math.max(0, (referenceTime - lastPlayedAt) / 86400000) : 365;
          return { track, tasteWeight: Math.max(1, played) + (lastPlayedAt > 0 ? 5 / (1 + ageDays / 7) : 0) };
        });
    }
    if (!candidates.length) return [];

    const selected = [];
    const selectedIds = new Set();
    const artistCounts = new Map();
    while (selected.length < maxTracks && candidates.length) {
      let totalWeight = 0;
      const weighted = candidates.map((candidate) => {
        const id = String(candidate.track.id);
        const artist = normalizeLabel(cleanLabel(candidate.track.artist, 'Unknown Artist'));
        const artistCount = artistCounts.get(artist) || 0;
        const repeatPenalty = previousTrackIds.has(id) ? 0.12 : 1;
        const artistPenalty = 1 / (1 + artistCount * 1.5);
        const randomFactor = 0.5 + Math.max(0, Math.min(0.999999, Number(random()) || 0));
        const weight = candidate.tasteWeight * repeatPenalty * artistPenalty * randomFactor;
        totalWeight += weight;
        return { candidate, weight };
      });
      if (!(totalWeight > 0)) break;
      let roll = Math.max(0, Math.min(0.999999, Number(random()) || 0)) * totalWeight;
      let chosen = weighted[weighted.length - 1].candidate;
      for (const item of weighted) {
        roll -= item.weight;
        if (roll <= 0) { chosen = item.candidate; break; }
      }
      const id = String(chosen.track.id);
      const artist = normalizeLabel(cleanLabel(chosen.track.artist, 'Unknown Artist'));
      if (!selectedIds.has(id)) {
        selected.push(chosen.track);
        selectedIds.add(id);
        artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
      }
      const index = candidates.findIndex((candidate) => String(candidate.track.id) === id);
      if (index >= 0) candidates.splice(index, 1);
    }
    return selected;
  }
  function normalizeRadioKey(value) {
    return String(value == null ? '' : value).normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function buildArtistRadioMix(inputTracks, artistName, similarArtists, discoveries, options) {
    const opts = options || {};
    const maxTracks = Number.isFinite(Number(opts.limit))
      ? Math.max(1, Math.min(150, Math.floor(Number(opts.limit)))) : 100;
    const mainArtistKey = normalizeRadioKey(artistName);
    if (!mainArtistKey) return [];
    const library = (Array.isArray(inputTracks) ? inputTracks : [])
      .filter(track => track && track.id != null && track.kind !== 'video');
    const similar = (Array.isArray(similarArtists) ? similarArtists : [])
      .filter(item => item && item.name).slice()
      .sort((a, b) => toCount(b.listenCount) - toCount(a.listenCount)).slice(0, 8);
    const similarByKey = new Map();
    similar.forEach(item => {
      const key = normalizeRadioKey(item.name);
      if (key && key !== mainArtistKey && !similarByKey.has(key)) similarByKey.set(key, item);
    });
    const primaryTracks = library
      .filter(track => normalizeRadioKey(track.artist) === mainArtistKey)
      .slice().sort((a, b) => toCount(b.playCount) - toCount(a.playCount)
        || String(a.title || '').localeCompare(String(b.title || ''))).slice(0, 35);
    const relatedBuckets = new Map();
    library.forEach(track => {
      const key = normalizeRadioKey(track.artist);
      if (!similarByKey.has(key)) return;
      if (!relatedBuckets.has(key)) relatedBuckets.set(key, []);
      relatedBuckets.get(key).push(track);
    });
    const relatedTracks = [];
    similarByKey.forEach((artist, key) => {
      (relatedBuckets.get(key) || []).slice()
        .sort((a, b) => toCount(b.playCount) - toCount(a.playCount)
          || String(a.title || '').localeCompare(String(b.title || '')))
        .slice(0, 5).forEach(track => relatedTracks.push({ track, artistName: artist.name }));
    });
    relatedTracks.sort((a, b) => {
      const aa = similarByKey.get(normalizeRadioKey(a.track.artist));
      const ba = similarByKey.get(normalizeRadioKey(b.track.artist));
      return toCount(ba && ba.listenCount) - toCount(aa && aa.listenCount)
        || toCount(b.track.playCount) - toCount(a.track.playCount);
    });
    const ownedKeys = new Set();
    library.forEach(track => {
      const title = normalizeRadioKey(track.title), artist = normalizeRadioKey(track.artist);
      if (title && artist) ownedKeys.add(title + '|' + artist);
    });
    const seenDiscoveryKeys = new Set();
    const discoveryTracks = (Array.isArray(discoveries) ? discoveries : []).filter(track => {
      const title = normalizeRadioKey(track && track.title), artist = normalizeRadioKey(track && track.artist);
      if (!title || !artist) return false;
      const key = title + '|' + artist;
      if (ownedKeys.has(key) || seenDiscoveryKeys.has(key)) return false;
      seenDiscoveryKeys.add(key);
      return true;
    }).slice().sort((a, b) => toCount(b.listenCount) - toCount(a.listenCount)).slice(0, 40);
    const queues = [
      primaryTracks.map(track => ({ kind: 'owned', track, source: 'artist' })),
      relatedTracks.map(item => ({ kind: 'owned', track: item.track, source: 'similar' })),
      discoveryTracks.map(track => ({ kind: 'discovery', track, source: 'discovery' }))
    ];
    const limits = [35, 35, 40], result = [], seenIds = new Set(), cursors = [0, 0, 0];
    while (result.length < maxTracks && queues.some((queue, i) => cursors[i] < Math.min(queue.length, limits[i]))) {
      for (let i = 0; i < queues.length && result.length < maxTracks; i += 1) {
        const queue = queues[i];
        while (cursors[i] < Math.min(queue.length, limits[i])) {
          const item = queue[cursors[i]++];
          if (item.kind === 'owned') {
            const id = String(item.track.id);
            if (seenIds.has(id)) continue;
            seenIds.add(id);
          }
          result.push(item);
          break;
        }
      }
    }
    return result;
  }

  return { analyze, buildTasteMixTracks, buildArtistRadioMix };
});

// ========== Spotify search links ==========

/* Phase 4.4: safe Spotify web-search links for discovered artists. */
(function attachSleeveSpotifyLinks(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports.spotifyLinks = api;
  if (root) root.SleeveSpotifyLinks = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createSpotifyLinks() {
  'use strict';

  const SPOTIFY_SEARCH_BASE = 'https://open.spotify.com/search/';

  function buildSpotifySearchUrl(query) {
    const value = String(query == null ? '' : query).trim().slice(0, 240);
    if (!value) return '';
    return SPOTIFY_SEARCH_BASE + encodeURIComponent(value);
  }

  function buildArtistLinks(artistName) {
    const name = String(artistName == null ? '' : artistName).trim().slice(0, 200);
    if (!name) return null;
    return {
      artistUrl: buildSpotifySearchUrl(name),
      musicUrl: buildSpotifySearchUrl(name + ' songs')
    };
  }

  function isSpotifyContentUrl(value) {
    try {
      const url = new URL(String(value || '').trim());
      const host = url.hostname.toLowerCase();
      const hosts = ['open.spotify.com', 'spotify.com', 'www.spotify.com', 'spotify.link'];
      if (url.protocol !== 'https:' || !hosts.includes(host)) return false;
      if (host === 'spotify.link') return url.pathname.length > 1;
      const parts = url.pathname.split('/').filter(Boolean);
      const typeIndex = parts.findIndex((part) => ['track', 'album', 'playlist', 'artist'].includes(part));
      return typeIndex >= 0 && Boolean(parts[typeIndex + 1]) && parts.length === typeIndex + 2;
    } catch (_) {
      return false;
    }
  }

  function isSpotifySearchUrl(value) {
    try {
      const url = new URL(String(value || '').trim());
      return url.protocol === 'https:' &&
        url.hostname.toLowerCase() === 'open.spotify.com' &&
        url.pathname.startsWith('/search/') &&
        url.pathname.length > '/search/'.length;
    } catch (_) {
      return false;
    }
  }

  function buildSpotdlDiscoveryContext(artistName) {
    const name = String(artistName == null ? '' : artistName).trim().slice(0, 200);
    if (!name) return null;
    return { artistName: name, artistSearchUrl: buildSpotifySearchUrl(name) };
  }

  return { buildSpotifySearchUrl, buildArtistLinks, buildSpotdlDiscoveryContext, isSpotifyContentUrl, isSpotifySearchUrl };
});

// ========== Playlist CSV / link parsing ==========

(function (root) {
  'use strict';

  const MAX_CSV_BYTES = 10 * 1024 * 1024;
  const MAX_TRACKS = 200;

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’']/g, '')
      .toLowerCase()
      .replace(/\b(featuring|feat\.?|ft\.?)\b/g, ' feat ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function normalizeHeader(value) {
    return normalizeText(value).replace(/[^a-z0-9]/g, '');
  }

  function parseCsvRows(text) {
    const input = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;

    for (let i = 0; i < input.length; i += 1) {
      const ch = input[i];
      if (quoted) {
        if (ch === '"' && input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else if (ch === '"') {
          quoted = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"' && cell.length === 0) {
        quoted = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && input[i + 1] === '\n') i += 1;
        row.push(cell);
        if (row.some((value) => String(value).trim() !== '')) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    if (quoted) throw new Error('The CSV has an unclosed quoted field. Re-export it as UTF-8 CSV and try again.');
    row.push(cell);
    if (row.some((value) => String(value).trim() !== '')) rows.push(row);
    return rows;
  }

  const ALIASES = {
    title: ['trackname', 'title', 'tracktitle', 'song', 'track', 'songtitle', 'name'],
    artist: ['artistnames', 'artistname', 'artists', 'artist', 'trackartist', 'performer', 'performers'],
    album: ['albumname', 'album', 'albumtitle', 'collectionname', 'release'],
    isrc: ['isrc', 'trackisrc', 'internationalstandardrecordingcode'],
    duration: ['trackdurationms', 'durationms', 'trackduration', 'duration', 'length', 'durationseconds'],
    trackUri: ['trackuri', 'spotifytrackuri'],
    albumUri: ['albumuri', 'spotifyalbumuri'],
    popularity: ['popularity', 'trackpopularity'],
    trackNumber: ['tracknumber', 'trackno', 'tracknum'],
    coverUrl: ['albumimageurl', 'albumartworkurl', 'artworkurl', 'imageurl']
  };

  function findColumn(headers, key) {
    const aliases = ALIASES[key] || [];
    return headers.findIndex((header) => aliases.includes(normalizeHeader(header)));
  }

  function parseDuration(value, header = '') {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return null;
    if (/^\d+(?:\.\d+)?\s*:\s*\d{1,2}(?::\d{1,2})?$/.test(raw)) {
      const parts = raw.split(':').map(Number);
      return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    const number = Number(raw.replace(/\s*(ms|milliseconds|seconds|secs|s)\s*$/i, ''));
    if (!Number.isFinite(number) || number <= 0) return null;
    if (/ms|millisecond/i.test(header) || number > 1000) return number / 1000;
    if (/second|secs|\(s\)|durationseconds/i.test(header)) return number;
    return number;
  }

  function parseExportifyCsv(text, options = {}) {
    if (typeof text !== 'string') throw new TypeError('Please select a CSV playlist export.');
    if (BufferLikeByteLength(text) > MAX_CSV_BYTES) throw new Error('This CSV is larger than 10 MB. Export a smaller playlist and try again.');
    const rows = parseCsvRows(text);
    if (rows.length < 2) throw new Error('The CSV contains a header but no track rows.');
    const headers = rows[0].map((header) => String(header || '').trim());
    const columns = Object.fromEntries(Object.keys(ALIASES).map((key) => [key, findColumn(headers, key)]));
    if (columns.title < 0 || columns.artist < 0) {
      throw new Error('Sleeve could not identify the track-title and artist columns. Use an Exportify track CSV or a CSV with Title and Artist columns.');
    }

    const tracks = [];
    for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      const value = (column) => column >= 0 ? String(row[column] == null ? '' : row[column]).trim() : '';
      const title = value(columns.title);
      const artist = value(columns.artist);
      if (!title || !artist) continue;
      tracks.push({
        sourceIndex: tracks.length,
        title: title.slice(0, 240),
        artist: artist.slice(0, 240),
        album: value(columns.album).slice(0, 240),
        isrc: value(columns.isrc).replace(/[\s-]/g, '').toUpperCase(),
        durationSec: parseDuration(value(columns.duration), columns.duration >= 0 ? headers[columns.duration] : ''),
        trackUri: value(columns.trackUri),
        albumUri: value(columns.albumUri),
        popularity: Number(value(columns.popularity)) || null,
        trackNumber: Number(value(columns.trackNumber)) || null,
        coverUrl: value(columns.coverUrl),
        status: 'pending',
        message: ''
      });
      if (tracks.length > MAX_TRACKS) throw new Error(`This CSV contains more than ${MAX_TRACKS} tracks. Split the playlist into smaller exports.`);
    }
    if (!tracks.length) throw new Error('No rows contained both a track title and artist. Check the selected CSV.');
    const collectionName = String(options.fileName || 'Imported Playlist').replace(/\.[^.]+$/, '').replace(/[\r\n]/g, ' ').trim().slice(0, 120) || 'Imported Playlist';
    return { collectionName, total: tracks.length, tracks };
  }

  function BufferLikeByteLength(value) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(value).length;
    return unescape(encodeURIComponent(value)).length;
  }

  function normalizeISRC(value) {
    return String(value || '').replace(/[\s-]/g, '').toUpperCase();
  }

  function trackAlreadyInLibrary(source, libraryTrack) {
    const titleA = normalizeText(source && source.title);
    const titleB = normalizeText(libraryTrack && (libraryTrack.title || libraryTrack.name));
    const artistA = normalizeText(source && source.artist);
    const artistB = normalizeText(libraryTrack && (libraryTrack.artist || libraryTrack.artistText));
    if (!titleA || !titleB || !artistA || !artistB || titleA !== titleB || artistA !== artistB) return false;

    const sourceISRC = normalizeISRC(source && source.isrc);
    const libraryISRC = normalizeISRC(libraryTrack && (libraryTrack.isrc || (libraryTrack.manualMetadata && libraryTrack.manualMetadata.isrc)));
    if (sourceISRC && libraryISRC) return sourceISRC === libraryISRC;

    const sourceDuration = Number(source && source.durationSec) || null;
    const libraryDuration = Number(libraryTrack && libraryTrack.duration) || Number(libraryTrack && libraryTrack.durationSec) || null;
    if (sourceDuration && libraryDuration && Math.abs(sourceDuration - libraryDuration) > 8) return false;
    return true;
  }

  function markAlreadyOwned(tracks, libraryTracks) {
    const library = Array.isArray(libraryTracks) ? libraryTracks : [];
    const seenInImport = [];
    return (Array.isArray(tracks) ? tracks : []).map((track, index) => {
      const copy = { ...track, sourceIndex: Number.isInteger(track.sourceIndex) ? track.sourceIndex : index };
      const existing = library.find((entry) => trackAlreadyInLibrary(copy, entry));
      if (existing) {
        copy.status = 'already-have';
        copy.message = 'Already in your Sleeve library';
        copy.libraryMatchTitle = String(existing.title || existing.name || copy.title);
        return copy;
      }
      if (seenInImport.some((prior) => trackAlreadyInLibrary(copy, prior))) {
        copy.status = 'duplicate-in-playlist';
        copy.message = 'Duplicate of another entry in this import; only one download is needed';
        return copy;
      }
      seenInImport.push(copy);
      copy.status = 'missing';
      copy.message = 'Not found in your Sleeve library';
      return copy;
    });
  }

  const api = { MAX_CSV_BYTES, MAX_TRACKS, parseCsvRows, parseExportifyCsv, normalizeText, normalizeISRC, trackAlreadyInLibrary, markAlreadyOwned, parseDuration };
  if (typeof module !== 'undefined' && module.exports) module.exports.importCore = api;
  if (root) root.SleeveFindMusicImportCore = api;
})(typeof window !== 'undefined' ? window : globalThis);


/* Shared library label normalization for album, genre, Statistics and History grouping. */
(function attachSleeveLibraryNormalization(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports.libraryNormalization = api;
  if (root) root.SleeveLibraryNormalization = api;
})(typeof window !== 'undefined' ? window : globalThis, function createLibraryNormalization() {
  function canonicalAlbumName(value) {
    const raw = String(value || '').trim() || 'Unknown Album';
    if (raw === 'Unknown Album') return raw;
    const canonical = raw
      .replace(/^\s*(?:cd|disc|disk)\s*[-_.# ]*0*\d+\s*[-_.: ]+\s*/i, '')
      .replace(/\s*[\[(（]?\s*(?:cd|disc|disk)\s*[-_.#]?\s*0*\d+\s*[\])）]?\s*$/i, '')
      .replace(/[\s._-]+$/, '')
      .trim();
    return canonical || raw;
  }
  function normalizeLabel(value) {
    return String(value || '').normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .normalize('NFKC')
      .trim()
      .replace(/\s+/g, ' ')
      .toLocaleLowerCase();
  }
  function normalizeAlbumKey(value) {
    return normalizeLabel(canonicalAlbumName(value));
  }
  function normalizeGenreKey(value) {
    return normalizeLabel(value);
  }
  function extractReleaseYear(tags) {
    const source = tags || {};
    const raw = [
      source.year, source.date, source.DATE, source.originaldate, source.originalDate,
      source.ORIGINALDATE, source.releasedate, source.releaseDate, source.RELEASEDATE,
      source.date_recorded, source.TDRC, source.TYER
    ].find(value => value != null && String(value).trim()) || '';
    return (String(raw).match(/\d{4}/) || [])[0] || null;
  }
  return { canonicalAlbumName, normalizeLabel, normalizeAlbumKey, normalizeGenreKey, extractReleaseYear };
});


/* Deterministic queue builder shared by playback and regression tests. */
(function attachSleevePlaybackQueue(root) {
  function buildPlaybackQueue(ids, selectedId, shuffle, random) {
    const base = Array.from(new Set((Array.isArray(ids) ? ids : []).filter(id => id != null)));
    if (selectedId != null && !base.includes(selectedId)) base.unshift(selectedId);
    if (!shuffle || selectedId == null) return base;
    const rest = base.filter(id => id !== selectedId);
    const rand = typeof random === 'function' ? random : Math.random;
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return [selectedId, ...rest];
  }
  const api = { buildPlaybackQueue };
  if (typeof module === 'object' && module.exports) module.exports.playbackQueue = api;
  if (root) root.SleevePlaybackQueue = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* Playback session validation shared by startup and regression tests. */
(function attachSleevePlaybackSession(root) {
  function normalizePlaybackSession(raw, tracks) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(tracks)) return null;
    const validIds = new Map(tracks.filter(track => track && track.id != null).map(track => [String(track.id), track.id]));
    if (!validIds.has(String(raw.trackId))) return null;

    const trackId = validIds.get(String(raw.trackId));
    const normalizeIds = (values) => {
      const seen = new Set();
      return (Array.isArray(values) ? values : []).reduce((result, value) => {
        const key = String(value);
        if (!validIds.has(key) || seen.has(key)) return result;
        seen.add(key);
        result.push(validIds.get(key));
        return result;
      }, []);
    };

    const queueIds = normalizeIds(raw.queueIds);
    if (!queueIds.some(id => String(id) === String(trackId))) queueIds.unshift(trackId);
    const queueSet = new Set(queueIds.map(String));
    const manualQueueIds = normalizeIds(raw.manualQueueIds).filter(id => !queueSet.has(String(id)));
    const duration = Number(raw.duration);
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    let currentTime = Number(raw.currentTime);
    if (!Number.isFinite(currentTime) || currentTime < 0) currentTime = 0;
    if (safeDuration > 0) currentTime = Math.min(currentTime, Math.max(0, safeDuration - 0.1));

    const volume = Number(raw.volume);
    const speed = Number(raw.speed);
    return {
      version: 1,
      trackId,
      queueIds,
      manualQueueIds,
      shuffleEnabled: raw.shuffleEnabled === true,
      repeatMode: ['off', 'all', 'one'].includes(raw.repeatMode) ? raw.repeatMode : 'off',
      currentTime,
      duration: safeDuration,
      volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1,
      speed: Number.isFinite(speed) ? Math.max(0.25, Math.min(4, speed)) : 1,
      wasPlaying: raw.wasPlaying === true,
      updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0
    };
  }

  const api = { normalizePlaybackSession };
  if (typeof module === 'object' && module.exports) module.exports.playbackSession = api;
  if (root) root.SleevePlaybackSession = api;
})(typeof window !== 'undefined' ? window : globalThis);
