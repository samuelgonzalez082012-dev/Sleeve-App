/*
 * Find Music: catalog search, watched folder and public link details.
 *
 * - Shared helpers
 * - Catalog search
 * - Watched download folder
 * - Public link details
 */
'use strict';

// ========== Shared helpers ==========

const core = (() => {

const ALLOWED_HOSTS = new Set([
  'open.spotify.com', 'spotify.com', 'www.spotify.com',
  'music.youtube.com', 'youtube.com', 'www.youtube.com', 'youtu.be',
  'music.apple.com', 'apple.com', 'www.apple.com',
  'music.amazon.com', 'amazon.com', 'www.amazon.com',
  'tidal.com', 'www.tidal.com', 'listen.tidal.com',
  'qobuz.com', 'www.qobuz.com',
  'deezer.com', 'www.deezer.com', 'link.deezer.com',
  'bandcamp.com', 'www.bandcamp.com',
  'freemusicarchive.org', 'www.freemusicarchive.org',
  'jamendo.com', 'www.jamendo.com',
  'archive.org', 'www.archive.org',
  '7digital.com', 'www.7digital.com',
  'prostudiomasters.com', 'www.prostudiomasters.com',
  'musicbrainz.org', 'www.musicbrainz.org'
]);

const PROVIDERS = {
  bandcamp: {
    id: 'bandcamp', name: 'Bandcamp',
    description: 'Artist-direct purchases; formats and free/pay-what-you-want options vary by release.',
    formatNote: 'FLAC / ALAC may be offered; check the release page.',
    url: (q) => `https://bandcamp.com/search?q=${encodeURIComponent(q)}`,
    freeRank: 3, losslessRank: 2, cheapRank: 2
  },
  qobuz: {
    id: 'qobuz', name: 'Qobuz Download Store',
    description: 'Paid permanent downloads; availability varies by country and release.',
    formatNote: 'FLAC / high-resolution options may be offered; verify the listing.',
    url: (q) => `https://www.qobuz.com/us-en/search?q=${encodeURIComponent(q)}`,
    freeRank: 5, losslessRank: 1, cheapRank: 4
  },
  fma: {
    id: 'fma', name: 'Free Music Archive',
    description: 'Free catalog with track-specific licenses and restrictions.',
    formatNote: 'Formats and license differ per recording; inspect the page.',
    url: (q) => `https://freemusicarchive.org/search/?quicksearch=${encodeURIComponent(q)}`,
    freeRank: 1, losslessRank: 5, cheapRank: 1
  },
  jamendo: {
    id: 'jamendo', name: 'Jamendo',
    description: 'Independent music; download rights and licenses vary by track.',
    formatNote: 'Check the track page for the permitted download and use.',
    url: (q) => `https://www.jamendo.com/search?q=${encodeURIComponent(q)}`,
    freeRank: 2, losslessRank: 4, cheapRank: 2
  },
  archive: {
    id: 'archive', name: 'Internet Archive Audio',
    description: 'Community collections; item permissions and file formats vary.',
    formatNote: 'Check item details and rights before downloading.',
    url: (q) => `https://archive.org/search?query=${encodeURIComponent(q)}`,
    freeRank: 4, losslessRank: 3, cheapRank: 3
  },
  sevenDigital: {
    id: 'sevenDigital', name: '7digital',
    description: 'Digital music store; region and release availability vary.',
    formatNote: 'Check the listing for actual format and resolution.',
    url: (q) => `https://www.7digital.com/search?q=${encodeURIComponent(q)}`,
    freeRank: 6, losslessRank: 3, cheapRank: 3
  },
  proStudioMasters: {
    id: 'proStudioMasters', name: 'ProStudioMasters',
    description: 'High-resolution download store; catalog varies.',
    formatNote: 'Check the release for actual formats and sample rates.',
    url: (_q) => 'https://www.prostudiomasters.com/',
    freeRank: 7, losslessRank: 2, cheapRank: 5
  }
};

function isAllowedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (ALLOWED_HOSTS.has(host)) return true;
  // Permit only genuine subdomains of explicitly trusted provider domains.
  return [
    'spotify.com', 'youtube.com', 'apple.com', 'amazon.com', 'tidal.com',
    'qobuz.com', 'deezer.com', 'bandcamp.com', 'freemusicarchive.org',
    'jamendo.com', 'archive.org', '7digital.com', 'prostudiomasters.com',
    'musicbrainz.org'
  ].some((domain) => host.endsWith(`.${domain}`));
}

function parseReferenceLink(input) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Paste a supported music link first.');

  const uri = raw.match(/^spotify:(track|album|playlist):([A-Za-z0-9]+)$/i);
  if (uri) {
    return {
      service: 'Spotify',
      type: uri[1].toLowerCase(),
      id: uri[2],
      url: `https://open.spotify.com/${uri[1].toLowerCase()}/${uri[2]}`,
      metadataLookup: 'manual-reference'
    };
  }

  let parsed;
  try { parsed = new URL(raw); }
  catch { throw new Error('That does not look like a valid URL.'); }

  if (parsed.protocol !== 'https:') {
    throw new Error('Use an HTTPS music link.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Links that contain embedded usernames or passwords are not accepted.');
  }
  if (!isAllowedHost(parsed.hostname)) {
    throw new Error('This domain is not on Sleeve’s supported music-link list.');
  }

  const host = parsed.hostname.toLowerCase();
  let service = 'Music service';
  if (host.includes('spotify')) service = 'Spotify';
  else if (host.includes('youtube') || host === 'youtu.be') service = 'YouTube Music / YouTube';
  else if (host.includes('apple')) service = 'Apple Music';
  else if (host.includes('amazon')) service = 'Amazon Music';
  else if (host.includes('tidal')) service = 'TIDAL';
  else if (host.includes('qobuz')) service = 'Qobuz';
  else if (host.includes('deezer')) service = 'Deezer';
  else if (host.includes('bandcamp')) service = 'Bandcamp';
  else if (host.includes('freemusicarchive')) service = 'Free Music Archive';
  else if (host.includes('jamendo')) service = 'Jamendo';
  else if (host.includes('archive.org')) service = 'Internet Archive';
  else if (host.includes('7digital')) service = '7digital';
  else if (host.includes('prostudiomasters')) service = 'ProStudioMasters';
  else if (host.includes('musicbrainz')) service = 'MusicBrainz';

  const pathSegments = parsed.pathname.split('/').filter(Boolean);
  const typeWord = pathSegments.find((part) => /^(track|album|playlist|release|recording|song|artist|channel|watch)$/i.test(part));
  const type = typeWord ? typeWord.toLowerCase() : 'link';
  const id = parsed.searchParams.get('v') || pathSegments[pathSegments.length - 1] || '';

  return {
    service,
    type,
    id: id.slice(0, 160),
    url: parsed.href,
    metadataLookup: service === 'Spotify' ? 'manual-reference' : 'reference-only'
  };
}

function cleanIsrc(value) {
  const isrc = String(value || '').replace(/[-\s]/g, '').toUpperCase();
  if (!isrc) return '';
  if (!/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(isrc)) {
    throw new Error('ISRC should be 12 characters, for example USABC2300001.');
  }
  return isrc;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(featuring|feat\.?|ft\.?)\b/g, ' feat ')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function baseTitle(value) {
  return normalizeText(value)
    .replace(/\s*\b(?:19|20)\d{2}\s+remaster(?:ed)?\b\s*$/i, '')
    .replace(/\s*\bremaster(?:ed)?\b\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function similarity(a, b) {
  const left = normalizeText(a);
  const right = normalizeText(b);
  if (!left || !right) return 0;
  if (left === right) return 1;

  // Dice coefficient over character bigrams; small and dependency-free.
  const grams = (str) => {
    const s = ` ${str} `;
    const out = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const item = s.slice(i, i + 2);
      out.set(item, (out.get(item) || 0) + 1);
    }
    return out;
  };
  const aGrams = grams(left);
  const bGrams = grams(right);
  let overlap = 0;
  for (const [gram, count] of aGrams) {
    overlap += Math.min(count, bGrams.get(gram) || 0);
  }
  const total = [...aGrams.values()].reduce((sum, n) => sum + n, 0)
    + [...bGrams.values()].reduce((sum, n) => sum + n, 0);
  return total ? (2 * overlap) / total : 0;
}

function editionFlags(value) {
  const text = normalizeText(value);
  const markers = {
    live: /\blive\b/,
    remaster: /\bremaster(?:ed)?\b/,
    remix: /\bremix(?:ed)?\b/,
    acoustic: /\bacoustic\b/,
    instrumental: /\binstrumental\b/,
    demo: /\bdemo\b/,
    radioEdit: /\bradio edit\b/,
    spedUp: /\bsped up\b/,
    slowed: /\bslowed\b/,
    karaoke: /\bkaraoke\b/
  };
  return new Set(Object.entries(markers).filter(([, re]) => re.test(text)).map(([name]) => name));
}

function scoreRecording(source, candidate) {
  const sourceIsrc = String(source.isrc || '').toUpperCase().trim();
  const candidateIsrcs = (candidate.isrcs || []).map((x) => String(x).toUpperCase().trim());
  const exactIsrc = !!sourceIsrc && candidateIsrcs.includes(sourceIsrc);

  const titleScore = similarity(baseTitle(source.title), baseTitle(candidate.title));
  const artistScore = similarity(source.artist, candidate.artist);
  const albumScore = (source.album && candidate.album)
    ? similarity(source.album, candidate.album)
    : 0.5;
  const sourceDuration = Number(source.durationSec) || null;
  const candidateDuration = Number(candidate.durationSec) || null;
  let durationScore = 0.5;
  if (sourceDuration && candidateDuration) {
    const tolerance = Math.min(8, Math.max(3, Math.max(sourceDuration, candidateDuration) * 0.02));
    durationScore = Math.max(0, 1 - Math.abs(sourceDuration - candidateDuration) / tolerance);
  }

  let score = 0.45 * titleScore + 0.30 * artistScore + 0.15 * durationScore + 0.10 * albumScore;
  const differences = new Set([...editionFlags(source.title), ...editionFlags(candidate.title)]);
  for (const flag of editionFlags(source.title)) {
    if (editionFlags(candidate.title).has(flag)) differences.delete(flag);
  }
  if (differences.has('remaster') && differences.size === 1) score -= 0.08;
  else if (differences.size) score -= 0.22;
  if (exactIsrc) score = Math.max(score, 0.97);

  return {
    score: Math.max(0, Math.min(1, score)),
    exactIsrc,
    components: { title: titleScore, artist: artistScore, album: albumScore, duration: durationScore }
  };
}

function makeProviderLinks(metadata, preference = 'free') {
  const query = [metadata.title, metadata.artist].filter(Boolean).join(' ').trim();
  const rankKey = preference === 'lossless' ? 'losslessRank'
    : preference === 'cheapest' ? 'cheapRank' : 'freeRank';
  return Object.values(PROVIDERS)
    .map((provider) => ({
      // Return only plain data across Electron IPC. The provider's `url` member
      // is a function used to build the search URL and cannot be structured-cloned.
      id: provider.id,
      name: provider.name,
      description: provider.description,
      formatNote: provider.formatNote,
      searchUrl: provider.url(query),
      ranking: preference === 'all' ? 0 : provider[rankKey]
    }))
    .sort((a, b) => a.ranking - b.ranking || a.name.localeCompare(b.name))
    .map(({ ranking, ...provider }) => provider);
}

return {
  ALLOWED_HOSTS,
  PROVIDERS,
  isAllowedHost,
  parseReferenceLink,
  cleanIsrc,
  normalizeText,
  baseTitle,
  similarity,
  scoreRecording,
  makeProviderLinks
};
})();

// ========== Catalog search ==========

const search = (() => {


const MUSICBRAINZ_URL = 'https://musicbrainz.org/ws/2/recording/';
const USER_AGENT = 'Sleeve/1.0.2 (https://github.com/samuelgonzalez082012-dev/Sleeve-App)';
const DEFAULT_REQUEST_INTERVAL_MS = 1100;
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_BASE_MS = 1200;
const MAX_AUTOMATIC_RETRY_AFTER_MS = 15000;

let lastMusicBrainzRequestAt = 0;
let musicBrainzQueue = Promise.resolve();
let musicBrainzCooldownUntil = 0;
const successfulSearchCache = new Map();
const inFlightSearches = new Map();
const SEARCH_CACHE_TTL_MS = 30000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function escapeLucene(value) {
  return String(value || '').replace(/[+\-!(){}\[\]^"~*?:\\/]/g, '\\$&').trim();
}

function artistCreditName(credit) {
  if (!Array.isArray(credit)) return '';
  return credit.map((item) => {
    if (typeof item === 'string') return item;
    if (!item || typeof item !== 'object') return '';
    const name = item.name || (item.artist && item.artist.name) || '';
    return `${name}${item.joinphrase || ''}`;
  }).join('').trim();
}

function mapRecording(recording, source) {
  const releases = Array.isArray(recording.releases) ? recording.releases : [];
  const firstRelease = releases[0] || null;
  const candidate = {
    id: recording.id || '',
    title: recording.title || 'Unknown title',
    artist: artistCreditName(recording['artist-credit']) || 'Unknown artist',
    durationSec: Number.isFinite(recording.length) ? recording.length / 1000 : null,
    isrcs: Array.isArray(recording.isrcs) ? recording.isrcs : [],
    album: firstRelease && firstRelease.title ? firstRelease.title : '',
    releaseDate: (firstRelease && firstRelease.date) || recording['first-release-date'] || '',
    disambiguation: recording.disambiguation || '',
    musicBrainzUrl: recording.id ? `https://musicbrainz.org/recording/${encodeURIComponent(recording.id)}` : ''
  };
  const match = core.scoreRecording(source, candidate);
  return { ...candidate, matchScore: match.score, exactIsrc: match.exactIsrc, matchComponents: match.components };
}

function isTransientStatus(status) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function parseRetryAfterMs(response) {
  try {
    const value = response && response.headers && response.headers.get
      ? response.headers.get('retry-after')
      : null;
    if (!value) return 0;
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
    const dateMs = Date.parse(value);
    if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  } catch (_) {
    // Some test doubles and non-standard fetch implementations omit Headers.
  }
  return 0;
}

function rateLimitError(waitMs, status) {
  const waitSeconds = Math.max(1, Math.ceil(Number(waitMs || 15000) / 1000));
  const statusText = status ? ` (HTTP ${status})` : '';
  return new Error(
    `MusicBrainz is temporarily busy or rate-limiting requests${statusText}. Sleeve is respecting a cooldown. Wait about ${waitSeconds} seconds, then try again.`
  );
}

function isRetryableNetworkError(error) {
  return Boolean(error && (
    error.name === 'AbortError' ||
    error.name === 'TimeoutError' ||
    error.name === 'TypeError' ||
    /network|fetch failed|timed? ?out|temporar/i.test(String(error.message || ''))
  ));
}

async function requestMusicBrainzJsonQueued(url, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const minIntervalMs = Number.isFinite(options.minIntervalMs) ? Math.max(0, options.minIntervalMs) : DEFAULT_REQUEST_INTERVAL_MS;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(1, options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const maxRetries = Number.isInteger(options.maxRetries) ? Math.max(0, options.maxRetries) : DEFAULT_MAX_RETRIES;
  const retryBaseMs = Number.isFinite(options.retryBaseMs) ? Math.max(0, options.retryBaseMs) : DEFAULT_RETRY_BASE_MS;

  if (typeof fetchImpl !== 'function') throw new Error('This version of Node/Electron does not provide fetch. Update Electron or enable a supported fetch implementation.');

  if (musicBrainzCooldownUntil > Date.now()) {
    throw rateLimitError(musicBrainzCooldownUntil - Date.now());
  }

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const waitForSlot = Math.max(0, minIntervalMs - (Date.now() - lastMusicBrainzRequestAt));
    if (waitForSlot) await sleep(waitForSlot);
    lastMusicBrainzRequestAt = Date.now();

    let response;
    try {
      const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
      response = await fetchImpl(url, {
        headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' },
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      if (attempt < maxRetries && isRetryableNetworkError(error)) {
        await sleep(Math.min(8000, retryBaseMs * (2 ** attempt)));
        continue;
      }
      if (isRetryableNetworkError(error)) {
        musicBrainzCooldownUntil = Date.now() + 5000;
        throw new Error('MusicBrainz could not be reached after automatic retries. Check your internet connection, wait a few seconds, and try again.');
      }
      throw error;
    }

    if (response && response.ok) {
      musicBrainzCooldownUntil = 0;
      try {
        return await response.json();
      } catch (_) {
        throw new Error('MusicBrainz responded, but its response was not valid JSON. Try again in a moment.');
      }
    }

    const status = response && Number(response.status) || 0;
    if (isTransientStatus(status)) {
      const retryAfterMs = parseRetryAfterMs(response);
      if (attempt < maxRetries && retryAfterMs <= MAX_AUTOMATIC_RETRY_AFTER_MS) {
        const backoffMs = Math.min(8000, retryBaseMs * (2 ** attempt));
        await sleep(Math.max(backoffMs, retryAfterMs));
        continue;
      }

      const cooldownMs = Math.max(15000, retryAfterMs);
      musicBrainzCooldownUntil = Date.now() + cooldownMs;
      throw rateLimitError(cooldownMs, status);
    }

    throw new Error(`MusicBrainz request failed (HTTP ${status || 'unknown'}). Check your connection and try again.`);
  }

  // The loop always returns or throws, but keep this branch explicit for static analysis.
  throw new Error('MusicBrainz search failed after automatic retries. Please try again later.');
}

function requestMusicBrainzJson(url, options = {}) {
  // Serialize requests across all renderer windows so concurrent searches can't
  // accidentally exceed MusicBrainz's public API request rate.
  const task = musicBrainzQueue.catch(() => {}).then(() => requestMusicBrainzJsonQueued(url, options));
  musicBrainzQueue = task.then(() => undefined, () => undefined);
  return task;
}

async function performSearch({ query, title, artist, album, durationSec, isrc, preference }) {
  const params = new URLSearchParams({ query, fmt: 'json', limit: '12', inc: 'isrcs+releases+artist-credits' });
  const json = await requestMusicBrainzJson(`${MUSICBRAINZ_URL}?${params.toString()}`);
  const recordings = Array.isArray(json.recordings) ? json.recordings : [];
  const source = { title, artist, album, durationSec, isrc };
  const results = recordings.map((recording) => mapRecording(recording, source));
  results.sort((a, b) => Number(b.exactIsrc) - Number(a.exactIsrc) || b.matchScore - a.matchScore);
  return {
    query,
    results,
    providerLinks: core.makeProviderLinks({ title, artist, album }, preference)
  };
}

async function searchMusicBrainz(payload) {
  const title = String(payload.title || '').trim().slice(0, 240);
  const artist = String(payload.artist || '').trim().slice(0, 240);
  const album = String(payload.album || '').trim().slice(0, 240);
  const durationSec = Number(payload.durationSec) || null;
  const isrc = core.cleanIsrc(payload.isrc || '');
  const preference = String(payload.preference || 'free');

  if (!isrc && !title) {
    throw new Error('Enter a track title or a valid ISRC before searching.');
  }
  if (!isrc && !artist) {
    throw new Error('Enter the artist name to improve match accuracy.');
  }

  let query;
  if (isrc) {
    query = `isrc:${isrc}`;
  } else {
    const terms = [`recording:"${escapeLucene(title)}"`];
    if (artist) terms.push(`artist:"${escapeLucene(artist)}"`);
    if (album) terms.push(`release:"${escapeLucene(album)}"`);
    query = terms.join(' AND ');
  }

  const cacheKey = JSON.stringify({ query, durationSec, isrc, preference });
  const now = Date.now();
  const cached = successfulSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.value;
  if (cached) successfulSearchCache.delete(cacheKey);
  if (inFlightSearches.has(cacheKey)) return inFlightSearches.get(cacheKey);

  const promise = performSearch({ query, title, artist, album, durationSec, isrc, preference })
    .then((result) => {
      successfulSearchCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, value: result });
      if (successfulSearchCache.size > 40) {
        const oldestKey = successfulSearchCache.keys().next().value;
        if (oldestKey !== undefined) successfulSearchCache.delete(oldestKey);
      }
      return result;
    })
    .finally(() => inFlightSearches.delete(cacheKey));
  inFlightSearches.set(cacheKey, promise);
  return promise;
}


const MUSICBRAINZ_ARTIST_URL = 'https://musicbrainz.org/ws/2/artist/';
const MUSICBRAINZ_RELEASE_GROUP_URL = 'https://musicbrainz.org/ws/2/release-group/';
const ARTIST_CATALOG_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ARTIST_RELEASE_GROUPS = 500;
const artistCatalogSearchCache = new Map();
const artistCatalogSearchInFlight = new Map();
const artistDiscographyCache = new Map();
const artistDiscographyInFlight = new Map();

function normalizeCatalogName(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function mapCatalogArtist(artist, requestedName) {
  const mapped = mapDiscoveredArtist(artist, '');
  return {
    ...mapped,
    exactName: normalizeCatalogName(mapped.name) === normalizeCatalogName(requestedName)
  };
}

function mapReleaseGroup(releaseGroup) {
  const id = String(releaseGroup && releaseGroup.id || '');
  const secondaryTypes = Array.isArray(releaseGroup && releaseGroup['secondary-types'])
    ? releaseGroup['secondary-types'].map(value => String(value || '').trim()).filter(Boolean)
    : [];
  return {
    id,
    title: String(releaseGroup && releaseGroup.title || '').trim(),
    firstReleaseDate: String(releaseGroup && releaseGroup['first-release-date'] || '').trim(),
    primaryType: String(releaseGroup && releaseGroup['primary-type'] || '').trim(),
    secondaryTypes,
    releaseCount: Math.max(0, Number(releaseGroup && releaseGroup.count) || 0),
    disambiguation: String(releaseGroup && releaseGroup.disambiguation || '').trim(),
    coverArtUrl: id ? `https://coverartarchive.org/release-group/${encodeURIComponent(id)}/front-250` : '',
    musicBrainzUrl: id ? `https://musicbrainz.org/release-group/${encodeURIComponent(id)}` : ''
  };
}

function readTimedCache(cache, key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function writeTimedCache(cache, key, value) {
  cache.set(key, { value, expiresAt: Date.now() + ARTIST_CATALOG_CACHE_TTL_MS });
  return value;
}

async function searchArtistCatalog(payload, options = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid artist catalog search.');
  const artistName = String(payload.artistName || '').trim().slice(0, 240);
  if (!artistName) throw new Error('Enter an artist name to search the music catalog.');
  const cacheKey = normalizeCatalogName(artistName);
  const cached = payload.forceRefresh === true ? null : readTimedCache(artistCatalogSearchCache, cacheKey);
  if (cached) return cached;
  if (artistCatalogSearchInFlight.has(cacheKey)) return artistCatalogSearchInFlight.get(cacheKey);

  const promise = (async () => {
    const params = new URLSearchParams({
      query: `artist:"${escapeLucene(artistName)}"`,
      fmt: 'json',
      limit: '10'
    });
    const json = await requestMusicBrainzJson(`${MUSICBRAINZ_ARTIST_URL}?${params.toString()}`, options);
    const artists = (Array.isArray(json && json.artists) ? json.artists : [])
      .map(artist => mapCatalogArtist(artist, artistName))
      .filter(artist => artist.id && artist.name)
      .sort((a, b) => Number(b.exactName) - Number(a.exactName)
        || b.score - a.score || a.name.localeCompare(b.name));
    return writeTimedCache(artistCatalogSearchCache, cacheKey, {
      provider: 'MusicBrainz',
      requestedName: artistName,
      generatedAt: Date.now(),
      artists
    });
  })().finally(() => artistCatalogSearchInFlight.delete(cacheKey));
  artistCatalogSearchInFlight.set(cacheKey, promise);
  return promise;
}

const artistProfileCache = new Map();
const ARTIST_PROFILE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MUSICBRAINZ_ARTIST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function artistProfileCacheRead(artistId) {
  const entry = artistProfileCache.get(artistId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    artistProfileCache.delete(artistId);
    return null;
  }
  return entry.value;
}

function artistProfileCacheWrite(artistId, value) {
  artistProfileCache.set(artistId, { value, expiresAt: Date.now() + ARTIST_PROFILE_CACHE_TTL_MS });
  if (artistProfileCache.size > 100) artistProfileCache.delete(artistProfileCache.keys().next().value);
  return value;
}

async function fetchArtistProfileJson(url, serviceName, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error(`This version of Sleeve cannot reach ${serviceName}.`);
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(options.timeoutMs || 12000) : undefined;
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      ...(signal ? { signal } : {})
    });
  } catch (error) {
    if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new Error(`${serviceName} took too long to respond.`);
    }
    throw new Error(`Could not reach ${serviceName}. Check your internet connection.`);
  }
  if (!response || !response.ok) {
    const status = response && Number(response.status) || 0;
    if (status === 404) return null;
    throw new Error(`${serviceName} request failed (HTTP ${status || 'unknown'}).`);
  }
  return response.json();
}

function artistProfileWikipediaUrl(artist) {
  const relations = Array.isArray(artist && artist.relations) ? artist.relations : [];
  const relation = relations.find(item => {
    const type = String(item && item.type || '').toLowerCase();
    const resource = String(item && item.url && item.url.resource || '');
    return type === 'wikipedia' && /^https:\/\/(?:[a-z-]+\.)?wikipedia\.org\/wiki\//i.test(resource);
  });
  return relation && relation.url ? String(relation.url.resource) : '';
}

async function getArtistProfile(payload, options = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid artist profile request.');
  const artistId = String(payload.artistId || '').trim().toLowerCase();
  if (!MUSICBRAINZ_ARTIST_ID_RE.test(artistId)) throw new Error('Choose a valid MusicBrainz artist before loading profile details.');
  if (payload.forceRefresh !== true) {
    const cached = artistProfileCacheRead(artistId);
    if (cached) return cached;
  }

  const artist = await requestMusicBrainzJson(
    `${MUSICBRAINZ_ARTIST_URL}${encodeURIComponent(artistId)}?fmt=json&inc=url-rels+tags`,
    options
  );
  if (!artist || String(artist.id || '').toLowerCase() !== artistId) {
    throw new Error('MusicBrainz returned a different artist than the selected profile.');
  }

  const lifeSpan = artist['life-span'] && typeof artist['life-span'] === 'object' ? artist['life-span'] : {};
  const area = artist.area && typeof artist.area === 'object' ? artist.area : {};
  const beginArea = artist['begin-area'] && typeof artist['begin-area'] === 'object' ? artist['begin-area'] : {};
  let country = '';
  const countryCode = String(artist.country || area['iso-3166-1-codes'] && area['iso-3166-1-codes'][0] || '').toUpperCase();
  if (countryCode && typeof Intl !== 'undefined' && Intl.DisplayNames) {
    try { country = new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode) || ''; } catch (_) {}
  }
  const origin = String(area.name || beginArea.name || '').trim();

  let biography = '';
  let biographyUrl = artistProfileWikipediaUrl(artist);
  if (biographyUrl) {
    try {
      const pageName = decodeURIComponent(new URL(biographyUrl).pathname.split('/wiki/')[1] || '');
      const summary = await fetchArtistProfileJson(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageName)}`,
        'Wikipedia',
        options
      );
      if (summary && summary.type !== 'disambiguation' && summary.extract) {
        biography = String(summary.extract).trim().slice(0, 2400);
        if (summary.content_urls && summary.content_urls.desktop && summary.content_urls.desktop.page) {
          biographyUrl = summary.content_urls.desktop.page;
        }
      }
    } catch (_) {
      // Profile facts remain useful when Wikipedia is unavailable.
    }
  }

  let similarArtists = [];
  let radioResponse = null;
  let radioError = '';
  try {
    const params = new URLSearchParams({
      mode: 'easy', max_similar_artists: '12', max_recordings_per_artist: '5',
      pop_begin: '0', pop_end: '100'
    });
    radioResponse = await fetchArtistProfileJson(
      `https://api.listenbrainz.org/1/lb-radio/artist/${encodeURIComponent(artistId)}?${params.toString()}`,
      'ListenBrainz',
      options
    );
    if (radioResponse && typeof radioResponse === 'object' && radioResponse.error) {
      radioError = String(radioResponse.error.message || radioResponse.error || 'ListenBrainz could not generate this artist radio.');
      radioResponse = null;
    }
    if (radioResponse && typeof radioResponse === 'object') {
      similarArtists = Object.entries(radioResponse)
        .filter(([id, recordings]) => id !== artistId && Array.isArray(recordings) && recordings.length)
        .map(([id, recordings]) => ({
          id,
          name: String(recordings[0] && recordings[0].similar_artist_name || '').trim(),
          listenCount: Math.max(0, ...recordings.map(item => Number(item && item.total_listen_count) || 0)),
          musicBrainzUrl: `https://musicbrainz.org/artist/${encodeURIComponent(id)}`
        }))
        .filter(item => item.name && MUSICBRAINZ_ARTIST_ID_RE.test(item.id))
        .sort((a, b) => b.listenCount - a.listenCount)
        .slice(0, 8);
    }
  } catch (error) {
    // Keep verified artist facts available, but preserve the provider failure so
    // the UI can explain why recommendations are temporarily missing.
    radioError = String(error && error.message || 'ListenBrainz recommendations are temporarily unavailable.');
  }

  // ListenBrainz Artist Radio returns recording MBIDs, not display-ready titles.
  // Resolve the returned IDs in one MusicBrainz search request instead of
  // assuming recording_name/title fields that the Artist Radio API does not send.
  const radioTrackKeys = new Set();
  const radioTracks = [];
  const radioRecordingSeeds = [];
  const radioArtistNames = new Map();
  let radioMetadataError = '';
  if (radioResponse && typeof radioResponse === 'object' && !Array.isArray(radioResponse) && !radioResponse.error) {
    Object.entries(radioResponse).filter(([, recordings]) => Array.isArray(recordings))
      .forEach(([recordingArtistId, recordings]) => recordings.forEach(recording => {
        const recordingMbid = String(recording && recording.recording_mbid || '').trim().toLowerCase();
        if (!MUSICBRAINZ_ARTIST_ID_RE.test(recordingArtistId) || !MUSICBRAINZ_ARTIST_ID_RE.test(recordingMbid)) return;
        const suggestedArtistName = recordingArtistId === artistId
          ? String(artist.name || '').trim()
          : String(recording && recording.similar_artist_name || '').trim();
        if (suggestedArtistName && recordingArtistId !== artistId) {
          radioArtistNames.set(recordingArtistId, suggestedArtistName);
        }
        radioRecordingSeeds.push({
          recordingMbid,
          recordingArtistId,
          suggestedArtistName,
          listenCount: Math.max(0, Number(recording && recording.total_listen_count) || 0)
        });
      }));
  }

  const recordingMbids = [...new Set(radioRecordingSeeds.map(item => item.recordingMbid))].slice(0, 60);
  if (recordingMbids.length) {
    try {
      // MusicBrainz supports searching by multiple recording IDs in one Lucene
      // query (rid), which keeps this lookup within its public API rate limits.
      const params = new URLSearchParams({
        query: `rid:(${recordingMbids.join(' OR ')})`,
        fmt: 'json',
        limit: '100',
        inc: 'releases+artist-credits'
      });
      const metadata = await requestMusicBrainzJson(`${MUSICBRAINZ_URL}?${params.toString()}`, options);
      const recordingsById = new Map(
        (Array.isArray(metadata && metadata.recordings) ? metadata.recordings : [])
          .filter(recording => recording && MUSICBRAINZ_ARTIST_ID_RE.test(String(recording.id || '')))
          .map(recording => [String(recording.id).toLowerCase(), recording])
      );

      radioRecordingSeeds.forEach(seed => {
        const recording = recordingsById.get(seed.recordingMbid);
        if (!recording) return;
        const title = String(recording.title || '').trim();
        const artistCredit = artistCreditName(recording['artist-credit']);
        const recordingArtist = artistCredit || seed.suggestedArtistName
          || radioArtistNames.get(seed.recordingArtistId)
          || (seed.recordingArtistId === artistId ? String(artist.name || '').trim() : '');
        const key = (title + '|' + recordingArtist).toLocaleLowerCase();
        if (!title || !recordingArtist || radioTrackKeys.has(key)) return;
        radioTrackKeys.add(key);
        const releases = Array.isArray(recording.releases) ? recording.releases : [];
        const release = releases[0] || {};
        const album = String(release.title || '').trim();
        const releaseGroupId = String(release['release-group'] && release['release-group'].id || '').trim();
        const releaseId = String(release.id || '').trim();
        const coverArtId = releaseGroupId || releaseId;
        const coverArtKind = releaseGroupId ? 'release-group' : 'release';
        const coverArtUrl = /^[0-9a-f-]{36}$/i.test(coverArtId)
          ? `https://coverartarchive.org/${coverArtKind}/${encodeURIComponent(coverArtId)}/front-250`
          : '';
        const trackQuery = encodeURIComponent(title + ' ' + recordingArtist);
        const albumQuery = encodeURIComponent((album || title) + ' ' + recordingArtist);
        radioTracks.push({
          recordingMbid: seed.recordingMbid,
          title,
          artist: recordingArtist,
          album,
          coverArtUrl,
          listenCount: seed.listenCount,
          spotifyTrackUrl: `https://open.spotify.com/search/${trackQuery}`,
          spotifyAlbumUrl: `https://open.spotify.com/search/${albumQuery}`,
          spotifyArtistUrl: `https://open.spotify.com/search/${encodeURIComponent(recordingArtist)}`
        });
      });
      if (!radioTracks.length) {
        radioMetadataError = 'ListenBrainz returned recording IDs, but MusicBrainz could not resolve their song details.';
      }
    } catch (error) {
      radioMetadataError = String(error && error.message || 'Could not resolve recommended recording details from MusicBrainz.');
    }
  }

  const profile = {
    provider: 'MusicBrainz',
    artistId,
    name: String(artist.name || ''),
    type: String(artist.type || ''),
    country,
    origin,
    beginDate: String(lifeSpan.begin || ''),
    endDate: String(lifeSpan.end || ''),
    ended: lifeSpan.ended === true,
    biography,
    biographyUrl,
    musicBrainzUrl: `https://musicbrainz.org/artist/${encodeURIComponent(artistId)}`,
    similarArtists,
    radioTracks: radioTracks.slice(0, 40),
    radioError,
    radioMetadataError,
    generatedAt: Date.now()
  };
  return artistProfileCacheWrite(artistId, profile);
}

async function getArtistDiscography(payload, options = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid artist discography request.');
  const artistId = String(payload.artistId || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(artistId)) {
    throw new Error('Choose a valid MusicBrainz artist before loading its discography.');
  }
  const cached = payload.forceRefresh === true ? null : readTimedCache(artistDiscographyCache, artistId);
  if (cached) return cached;
  if (artistDiscographyInFlight.has(artistId)) return artistDiscographyInFlight.get(artistId);

  const promise = (async () => {
    const releaseGroups = [];
    let totalCount = 0;
    let offset = 0;
    const pageSize = 100;
    while (releaseGroups.length < MAX_ARTIST_RELEASE_GROUPS) {
      const params = new URLSearchParams({
        artist: artistId,
        fmt: 'json',
        limit: String(pageSize),
        offset: String(offset),
        'release-group-status': 'website-default'
      });
      const json = await requestMusicBrainzJson(`${MUSICBRAINZ_RELEASE_GROUP_URL}?${params.toString()}`, options);
      const batch = Array.isArray(json && json['release-groups']) ? json['release-groups'] : [];
      totalCount = Math.max(totalCount, Number(json && json['release-group-count']) || 0);
      if (!batch.length) break;
      releaseGroups.push(...batch.map(mapReleaseGroup).filter(item => item.id && item.title));
      offset += batch.length;
      if (offset >= totalCount || batch.length < pageSize) break;
    }
    releaseGroups.sort((a, b) => {
      const dateOrder = (a.firstReleaseDate || '9999').localeCompare(b.firstReleaseDate || '9999');
      return dateOrder || a.title.localeCompare(b.title);
    });
    return writeTimedCache(artistDiscographyCache, artistId, {
      provider: 'MusicBrainz',
      artistId,
      generatedAt: Date.now(),
      totalCount: totalCount || releaseGroups.length,
      fetchedCount: releaseGroups.length,
      truncated: releaseGroups.length < totalCount ? releaseGroups.length >= MAX_ARTIST_RELEASE_GROUPS : false,
      releaseGroups
    });
  })().finally(() => artistDiscographyInFlight.delete(artistId));
  artistDiscographyInFlight.set(artistId, promise);
  return promise;
}

function mapDiscoveredArtist(artist, genre) {
  const lifeSpan = artist && artist['life-span'] && typeof artist['life-span'] === 'object'
    ? artist['life-span'] : {};
  const area = artist && (artist.area || artist['begin-area']) || {};
  return {
    id: String(artist && artist.id || ''),
    name: String(artist && artist.name || '').trim(),
    genre,
    score: Math.max(0, Math.min(100, Number(artist && artist.score) || 0)),
    type: String(artist && artist.type || ''),
    country: String(area.name || ''),
    beginDate: String(lifeSpan.begin || ''),
    endDate: String(lifeSpan.end || ''),
    disambiguation: String(artist && artist.disambiguation || ''),
    musicBrainzUrl: artist && artist.id
      ? `https://musicbrainz.org/artist/${encodeURIComponent(artist.id)}`
      : ''
  };
}

async function searchArtistsForGenre(genre, options = {}) {
  const params = new URLSearchParams({
    query: `tag:"${escapeLucene(genre)}"`,
    fmt: 'json',
    limit: '20'
  });
  const json = await requestMusicBrainzJson(`${MUSICBRAINZ_ARTIST_URL}?${params.toString()}`, options);
  const artists = Array.isArray(json && json.artists) ? json.artists : [];
  return artists
    .map((artist) => mapDiscoveredArtist(artist, genre))
    .filter((artist) => artist.id && artist.name)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 15);
}

async function searchTasteRecommendations(payload, options = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid Taste Mix discovery request.');
  const genres = (Array.isArray(payload.genres) ? payload.genres : [])
    .map(item => String(item && item.name || item || '').trim()).filter(Boolean).slice(0, 3);
  const seedArtists = (Array.isArray(payload.artists) ? payload.artists : [])
    .map(item => String(item && item.name || item || '').trim()).filter(Boolean).slice(0, 5);
  const candidates = new Map();
  for (const genre of genres) {
    try {
      const found = await searchArtistsForGenre(genre, options);
      found.slice(0, 5).forEach(artist => {
        if (artist.name && artist.id) candidates.set(artist.id, { ...artist, discoveryGenre: genre });
      });
    } catch (_) {}
  }
  for (const name of seedArtists) {
    try {
      const catalog = await searchArtistCatalog({ artistName: name }, options);
      const match = catalog.artists && catalog.artists[0];
      if (!match || !match.id) continue;
      const profile = await getArtistProfile({ artistId: match.id }, options);
      (profile.similarArtists || []).slice(0, 4).forEach(artist => {
        if (artist.id && artist.name && !candidates.has(artist.id)) {
          candidates.set(artist.id, { ...artist, discoveryGenre: '' });
        }
      });
    } catch (_) {}
  }
  const excluded = new Set(seedArtists.map(name => name.toLocaleLowerCase()));
  const artists = Array.from(candidates.values())
    .filter(artist => !excluded.has(artist.name.toLocaleLowerCase())).slice(0, 10);
  const tracks = [];
  for (const artist of artists.slice(0, 8)) {
    try {
      const params = new URLSearchParams({
        query: `artist:"${escapeLucene(artist.name)}"`,
        fmt: 'json', limit: '5', inc: 'isrcs+releases+artist-credits'
      });
      const json = await requestMusicBrainzJson(`${MUSICBRAINZ_URL}?${params.toString()}`, options);
      (Array.isArray(json.recordings) ? json.recordings : []).slice(0, 3).forEach(recording => {
        const mapped = mapRecording(recording, { title: '', artist: artist.name });
        if (!mapped.title || !mapped.artist) return;
        tracks.push({
          title: mapped.title, artist: mapped.artist, album: mapped.album || '',
          durationSec: mapped.durationSec || null, source: 'discovery',
          discoveryGenre: artist.discoveryGenre || '',
          spotifyUrl: `https://open.spotify.com/search/${encodeURIComponent(mapped.title + ' ' + mapped.artist)}`
        });
      });
    } catch (_) {}
  }
  const seen = new Set();
  const uniqueTracks = tracks.filter(track => {
    const key = (track.title + '|' + track.artist).toLocaleLowerCase();
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 18);
  return { provider: 'MusicBrainz + ListenBrainz', generatedAt: Date.now(), artists, tracks: uniqueTracks };
}

async function searchTasteArtists(payload, options = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid music discovery request.');
  const inputGenres = Array.isArray(payload.genres) ? payload.genres : [];
  const seen = new Set();
  const genres = inputGenres.map((value) => String(value == null ? '' : value).trim().slice(0, 80))
    .filter((genre) => {
      const key = genre.toLocaleLowerCase();
      if (!genre || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 3);
  if (!genres.length) throw new Error('Sleeve needs at least one known genre to discover new artists.');

  const results = [];
  // MusicBrainz asks clients to stay at or below one request per second.
  // Reuse the same serialized request queue as recording searches.
  for (const genre of genres) {
    results.push({ genre, artists: await searchArtistsForGenre(genre, options) });
  }
  return {
    provider: 'MusicBrainz',
    generatedAt: Date.now(),
    genres: results,
    resultCount: results.reduce((sum, group) => sum + group.artists.length, 0)
  };
}

function registerFindMusicHandlers({ ipcMain, shell }) {
  if (!ipcMain || !shell) throw new TypeError('ipcMain and shell are required');

  ipcMain.handle('find-music:parse-link', async (_event, rawUrl) => {
    return core.parseReferenceLink(rawUrl);
  });

  ipcMain.handle('find-music:search-artist-catalog', async (_event, payload) => {
    return searchArtistCatalog(payload);
  });

  ipcMain.handle('find-music:get-artist-discography', async (_event, payload) => {
    return getArtistDiscography(payload);
  });

  ipcMain.handle('find-music:get-artist-profile', async (_event, payload) => {
    return getArtistProfile(payload);
  });

  ipcMain.handle('find-music:discover-by-taste', async (_event, payload) => {
    return searchTasteArtists(payload);
  });

  ipcMain.handle('find-music:search-recordings', async (_event, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid search request.');
    return searchMusicBrainz(payload);
  });

  ipcMain.handle('find-music:open-url', async (_event, rawUrl) => {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'https:' || !core.isAllowedHost(parsed.hostname)) {
      throw new Error('Sleeve blocked opening an untrusted external URL.');
    }
    await shell.openExternal(parsed.href);
    return { opened: true };
  });
}

return {
  registerFindMusicHandlers,
  searchMusicBrainz,
  searchTasteArtists,
  searchArtistsForGenre,
  searchArtistCatalog,
  getArtistDiscography,
  getArtistProfile,
  mapReleaseGroup,
  mapDiscoveredArtist,
  mapRecording,
  artistCreditName,
  escapeLucene,
  isTransientStatus,
  parseRetryAfterMs,
  requestMusicBrainzJson
};
})();

// ========== Watched download folder ==========

const watch = (() => {

const fs = require('node:fs');
const path = require('node:path');

const AUDIO_EXTENSIONS = new Set([
  '.mp3', '.wav', '.wave', '.ogg', '.oga', '.opus', '.m4a', '.m4b', '.aac',
  '.flac', '.alac', '.wma', '.aiff', '.aif', '.ape', '.wv', '.dsf', '.dff',
  '.mpc', '.mid', '.midi'
]);
const MAX_WALK_DEPTH = 3;
const MAX_DISCOVERED_FILES = 5000;
const MAX_IMPORT_BYTES = 300 * 1024 * 1024;
const POLL_INTERVAL_MS = 2500;
const STABLE_ROUNDS_REQUIRED = 3;

function isSupportedAudioFile(filePath) {
  return AUDIO_EXTENSIONS.has(path.extname(String(filePath || '')).toLowerCase());
}

function isPathInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function signature(entry) {
  return `${entry.size}:${entry.mtimeMs}`;
}

function mimeForPath(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.wave': 'audio/wav',
    '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg',
    '.m4a': 'audio/mp4', '.m4b': 'audio/mp4', '.aac': 'audio/aac',
    '.flac': 'audio/flac', '.alac': 'audio/mp4', '.wma': 'audio/x-ms-wma',
    '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.ape': 'audio/ape',
    '.wv': 'audio/wavpack', '.dsf': 'audio/dsd', '.dff': 'audio/dsd',
    '.mpc': 'audio/musepack', '.mid': 'audio/midi', '.midi': 'audio/midi'
  };
  return types[ext] || 'application/octet-stream';
}

async function scanAudioFolder(root, maxDepth = MAX_WALK_DEPTH) {
  const results = [];
  async function walk(dir, depth) {
    if (results.length >= MAX_DISCOVERED_FILES) return;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const item of entries) {
      if (results.length >= MAX_DISCOVERED_FILES) return;
      if (item.name.startsWith('.')) continue;
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (depth < maxDepth) await walk(fullPath, depth + 1);
        continue;
      }
      if (!item.isFile() || !isSupportedAudioFile(fullPath)) continue;
      try {
        const stat = await fs.promises.stat(fullPath);
        if (!stat.isFile() || stat.size <= 0) continue;
        results.push({
          path: path.resolve(fullPath),
          name: item.name,
          size: stat.size,
          mtimeMs: stat.mtimeMs
        });
      } catch (_) {
        // A download may be moving or deleting this file; retry on the next scan.
      }
    }
  }
  await walk(root, 0);
  return results;
}

function registerFindMusicWatchHandlers({ ipcMain, app, BrowserWindow }) {
  if (!ipcMain || !app || !BrowserWindow) {
    throw new TypeError('ipcMain, app, and BrowserWindow are required');
  }
  const { dialog } = require('electron');

  let activeFolder = null;
  let timer = null;
  let scanning = false;
  let known = new Map();
  let pending = new Map();
  let reported = new Map();
  const importedPaths = new Set();

  function emitNewFiles(files) {
    if (!files.length) return;
    const payload = {
      files: files.map((entry) => ({
        path: entry.path,
        name: entry.name,
        size: entry.size,
        lastModified: entry.mtimeMs
      }))
    };
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('find-music:watch:new-files', payload);
    }
  }

  function stopPolling() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  async function pollFolder() {
    if (!activeFolder || scanning) return;
    scanning = true;
    try {
      const entries = await scanAudioFolder(activeFolder);
      const currentlyFound = new Set(entries.map((entry) => entry.path));
      const discovered = [];

      for (const entry of entries) {
        const filePath = entry.path;
        const currentSignature = signature(entry);
        if (importedPaths.has(filePath)) {
          known.set(filePath, currentSignature);
          pending.delete(filePath);
          reported.delete(filePath);
          continue;
        }

        const existingReport = reported.get(filePath);
        if (existingReport && signature(existingReport) !== currentSignature) {
          // The file changed after appearing in the list; wait for it to settle again.
          reported.delete(filePath);
          pending.set(filePath, { sig: currentSignature, stableRounds: 0, entry });
        }

        const previousSignature = known.get(filePath);
        const pendingEntry = pending.get(filePath);
        if (!pendingEntry && previousSignature === currentSignature) continue;

        let nextPending = pendingEntry;
        if (!nextPending || nextPending.sig !== currentSignature) {
          nextPending = { sig: currentSignature, stableRounds: 0, entry };
          pending.set(filePath, nextPending);
        } else {
          nextPending.stableRounds += 1;
          nextPending.entry = entry;
        }
        known.set(filePath, currentSignature);

        if (nextPending.stableRounds >= STABLE_ROUNDS_REQUIRED && !reported.has(filePath)) {
          pending.delete(filePath);
          reported.set(filePath, entry);
          discovered.push(entry);
        }
      }

      // Clear stale inventory for files that disappeared, so a later re-download
      // using the same filename can be detected as a new arrival.
      for (const filePath of pending.keys()) {
        if (!currentlyFound.has(filePath)) pending.delete(filePath);
      }
      for (const filePath of known.keys()) {
        if (!currentlyFound.has(filePath)) {
          known.delete(filePath);
          importedPaths.delete(filePath);
          reported.delete(filePath);
        }
      }
      for (const filePath of reported.keys()) {
        if (!currentlyFound.has(filePath)) reported.delete(filePath);
      }

      emitNewFiles(discovered);
    } catch (error) {
      console.warn('[Sleeve Find Music] Download-folder scan failed:', error.message);
    } finally {
      scanning = false;
    }
  }

  ipcMain.handle('find-music:watch-select-folder', async () => {
    const defaultPath = app.getPath('downloads');
    const options = {
      title: 'Choose the folder Sleeve should watch for new music downloads',
      defaultPath,
      properties: ['openDirectory']
    };
    const focused = BrowserWindow.getFocusedWindow();
    const result = focused
      ? await dialog.showOpenDialog(focused, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths || !result.filePaths[0]) {
      return { cancelled: true, watching: Boolean(timer), folderPath: activeFolder || '' };
    }

    stopPolling();
    const selectedPath = path.resolve(result.filePaths[0]);
    const root = await fs.promises.realpath(selectedPath);
    const stat = await fs.promises.stat(root);
    if (!stat.isDirectory()) throw new Error('Please choose a folder, not a file.');

    activeFolder = root;
    pending = new Map();
    reported = new Map();
    known = new Map();
    for (const entry of await scanAudioFolder(root)) known.set(entry.path, signature(entry));

    timer = setInterval(() => { void pollFolder(); }, POLL_INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
    return {
      cancelled: false,
      watching: true,
      folderPath: root,
      existingAudioCount: known.size,
      pollIntervalMs: POLL_INTERVAL_MS
    };
  });

  ipcMain.handle('find-music:watch-stop', async () => {
    stopPolling();
    return { watching: false, folderPath: activeFolder || '' };
  });

  ipcMain.handle('find-music:read-import-file', async (_event, rawPath) => {
    if (!activeFolder) throw new Error('Choose a download folder first.');
    if (typeof rawPath !== 'string' || !rawPath.trim()) throw new Error('Invalid detected file path.');
    const filePath = path.resolve(rawPath);
    if (!isPathInside(activeFolder, filePath) || !isSupportedAudioFile(filePath)) {
      throw new Error('Sleeve blocked importing a file outside the watched music folder.');
    }
    const reportedEntry = reported.get(filePath);
    if (!reportedEntry) throw new Error('That file is no longer in the detected-download list. Choose the folder again and wait for the file to be detected.');

    const realFilePath = await fs.promises.realpath(filePath);
    if (!isPathInside(activeFolder, realFilePath)) throw new Error('The detected file resolves outside the watched folder.');
    const stat = await fs.promises.stat(realFilePath);
    if (!stat.isFile() || stat.size <= 0) throw new Error('The detected file is empty or is no longer available.');
    if (stat.size > MAX_IMPORT_BYTES) {
      throw new Error(`This file is ${Math.round(stat.size / (1024 * 1024))} MB. The auto-import limit is 300 MB per file; use Sleeve's regular Add Media picker for larger files.`);
    }
    if (stat.size !== reportedEntry.size || stat.mtimeMs !== reportedEntry.mtimeMs) {
      throw new Error('This download is still changing. Wait a few seconds for it to finish, then try again.');
    }

    const buffer = await fs.promises.readFile(realFilePath);
    if (buffer.length !== stat.size) throw new Error('The file changed while Sleeve was reading it. Try again after the download finishes.');

    // Typed arrays are structured-cloneable; do not send functions or Node streams through Electron IPC.
    const response = {
      path: realFilePath,
      name: path.basename(realFilePath),
      type: mimeForPath(realFilePath),
      lastModified: stat.mtimeMs,
      bytes: Uint8Array.from(buffer)
    };
    reported.delete(filePath);
    importedPaths.add(filePath);
    return response;
  });

  app.on('before-quit', stopPolling);
  return { stop: stopPolling, isSupportedAudioFile, scanAudioFolder };
}

return {
  registerFindMusicWatchHandlers,
  isSupportedAudioFile,
  isPathInside,
  signature,
  mimeForPath,
  scanAudioFolder
};
})();

// ========== Public link details ==========

const publicMetadata = (() => {


const SPOTIFY_OEMBED = 'https://open.spotify.com/oembed';
const YOUTUBE_OEMBED = 'https://www.youtube.com/oembed';
const ITUNES_SEARCH = 'https://itunes.apple.com/search';
const ITUNES_LOOKUP = 'https://itunes.apple.com/lookup';
const REQUEST_TIMEOUT_MS = 12000;
const MAX_ALBUM_CANDIDATES = 8;
const MAX_TRACK_CANDIDATES = 8;

function safeText(value, max = 240) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function youtubeReference(rawUrl) {
  let parsed;
  try { parsed = new URL(String(rawUrl || '').trim()); }
  catch (_) { throw new Error('Paste a valid YouTube video or playlist URL.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Use a safe HTTPS YouTube link without embedded credentials.');
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'].includes(host)) {
    throw new Error('Paste a YouTube or YouTube Music link.');
  }
  let videoId = parsed.searchParams.get('v') || '';
  const pathParts = parsed.pathname.split('/').filter(Boolean);
  if (!videoId && host === 'youtu.be') videoId = pathParts[0] || '';
  if (!videoId && ['shorts', 'embed', 'live'].includes((pathParts[0] || '').toLowerCase())) videoId = pathParts[1] || '';
  if (videoId) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw new Error('That YouTube link does not contain a valid video ID.');
    return { service: 'YouTube', type: 'video', id: videoId, url: `https://www.youtube.com/watch?v=${videoId}`, playlistId: safeText(parsed.searchParams.get('list') || '', 120) };
  }
  const listId = safeText(parsed.searchParams.get('list') || '', 120);
  if (listId && /^[A-Za-z0-9_-]{8,120}$/.test(listId)) {
    return { service: 'YouTube', type: 'playlist', id: listId, url: `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}` };
  }
  throw new Error('Paste a YouTube video URL. YouTube playlist URLs need a track-list export; this workflow does not download audio from YouTube.');
}

function spotifyReference(rawUrl) {
  const reference = core.parseReferenceLink(rawUrl);
  if (reference.service !== 'Spotify' || !['track', 'album', 'playlist'].includes(reference.type)) {
    throw new Error('Paste a Spotify track, album, or playlist link.');
  }
  if (!/^[A-Za-z0-9]{10,64}$/.test(reference.id || '')) throw new Error('That Spotify link does not contain a valid item ID.');
  return { ...reference, url: `https://open.spotify.com/${reference.type}/${reference.id}` };
}

async function fetchJson(url, serviceName, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('This version of Electron does not provide fetch. Update Electron to use public metadata lookup.');
  let response;
  try {
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(options.timeoutMs || REQUEST_TIMEOUT_MS)
      : undefined;
    response = await fetchImpl(url, { headers: { Accept: 'application/json' }, ...(signal ? { signal } : {}) });
  } catch (error) {
    if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) throw new Error(`${serviceName} took too long to respond. Check your connection and try again.`);
    throw new Error(`Could not reach ${serviceName}. Check your internet connection and try again.`);
  }
  if (!response || !response.ok) {
    const status = response && Number(response.status) || 0;
    if (status === 429 || status >= 500) throw new Error(`${serviceName} is temporarily busy (HTTP ${status}). Wait a moment and retry.`);
    if (status === 404) throw new Error(`${serviceName} could not find metadata for this link.`);
    throw new Error(`${serviceName} request failed (HTTP ${status || 'unknown'}).`);
  }
  try { return await response.json(); }
  catch (_) { throw new Error(`${serviceName} returned an unreadable response. Try again.`); }
}

async function fetchYouTubeOEmbed(reference, options = {}) {
  const url = `${YOUTUBE_OEMBED}?url=${encodeURIComponent(reference.url)}&format=json`;
  const data = await fetchJson(url, 'YouTube public video metadata', options);
  const title = safeText(data.title, 240);
  if (!title) throw new Error('YouTube returned no public title for this video.');
  const thumbnailUrl = typeof data.thumbnail_url === 'string' && /^https:\/\/i.ytimg.com\//i.test(data.thumbnail_url)
    ? data.thumbnail_url : '';
  return {
    title,
    authorName: safeText(data.author_name || '', 240),
    authorUrl: typeof data.author_url === 'string' && /^https:\/\/(?:www\.)?youtube\.com\//i.test(data.author_url) ? data.author_url : '',
    thumbnailUrl,
    providerName: 'YouTube'
  };
}

function parseYouTubeTrackTitle(rawTitle, authorName = '') {
  let title = safeText(rawTitle, 240)
    .replace(/\s*[([]\s*(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?|visuali[sz]er|lyric video|hd|4k|mv|performance|remaster(?:ed)?)[^\])]*[)\]]/ig, ' ')
    .replace(/\s*[-|–—]?\s*(?:official music video|official audio|lyrics video|lyric video|visuali[sz]er|official video|official lyrics|full song|hd audio|4k video)\s*$/ig, ' ')
    .replace(/\s+/g, ' ').trim();
  const author = safeText(authorName, 240).replace(/\s*-\s*Topic$/i, '').trim();
  let artist = '';
  const parts = title.split(/\s+(?:-|–|—)\s+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const left = parts[0];
    const right = parts.slice(1).join(' - ');
    const authorLeft = author ? core.similarity(author, left) : 0;
    const authorRight = author ? core.similarity(author, right) : 0;
    if (authorLeft >= 0.55 || (!author && parts.length === 2)) { artist = left; title = right; }
    else if (authorRight >= 0.55) { artist = right; title = left; }
    else { artist = left; title = right; }
  }
  if (!artist && author && core.similarity(author, title) < 0.75) artist = author;
  return { title: safeText(title, 240), artist: safeText(artist || author, 240), originalTitle: safeText(rawTitle, 240) };
}

async function fetchOEmbed(reference, options = {}) {
  const url = `${SPOTIFY_OEMBED}?url=${encodeURIComponent(reference.url)}`;
  const data = await fetchJson(url, 'Spotify public link metadata', options);
  const title = safeText(data.title, 240);
  if (!title) throw new Error('Spotify returned no public title for this link.');
  const thumbnailUrl = typeof data.thumbnail_url === 'string' && /^https:\/\/i\.scdn\.co\//i.test(data.thumbnail_url)
    ? data.thumbnail_url : '';
  return { title, thumbnailUrl, providerName: safeText(data.provider_name || 'Spotify', 40) };
}

function buildItunesSearchUrl(term, entity, limit = 25) {
  const params = new URLSearchParams({ term: safeText(term, 240), entity, limit: String(limit), country: 'us' });
  return `${ITUNES_SEARCH}?${params.toString()}`;
}

function resultArtist(result) {
  return safeText(result.artistName || result.collectionArtistName || '', 240);
}

function itunesTrackCandidate(result, spotifyTitle) {
  const title = safeText(result.trackName || '', 240);
  const artist = resultArtist(result);
  const album = safeText(result.collectionName || '', 240);
  const score = core.similarity(spotifyTitle, title);
  return {
    source: 'Apple public catalog',
    trackId: Number(result.trackId) || null,
    collectionId: Number(result.collectionId) || null,
    title,
    artist,
    album,
    durationSec: Number(result.trackTimeMillis) > 0 ? Number(result.trackTimeMillis) / 1000 : null,
    trackNumber: Number(result.trackNumber) || null,
    trackCount: Number(result.trackCount) || null,
    artworkUrl: safeText(result.artworkUrl100 || result.artworkUrl60 || '', 500),
    isrc: safeText(result.isrc || '', 20).toUpperCase(),
    titleScore: score,
    matchScore: Math.round(score * 100),
    storeUrl: safeText(result.trackViewUrl || '', 1000)
  };
}

function albumCandidate(result, spotifyTitle) {
  const title = safeText(result.collectionName || result.trackName || '', 240);
  const artist = resultArtist(result);
  return {
    collectionId: Number(result.collectionId) || null,
    title,
    artist,
    trackCount: Number(result.trackCount) || null,
    releaseDate: safeText(result.releaseDate || '', 40).slice(0, 10),
    artworkUrl: safeText(result.artworkUrl100 || result.artworkUrl60 || '', 500),
    storeUrl: safeText(result.collectionViewUrl || '', 1000),
    titleScore: core.similarity(spotifyTitle, title)
  };
}

function selectClearTop(items, scoreKey = 'titleScore') {
  if (!items.length) return { selected: null, ambiguous: false };
  const sorted = [...items].sort((a, b) => Number(b[scoreKey] || 0) - Number(a[scoreKey] || 0));
  const first = sorted[0];
  if (Number(first[scoreKey] || 0) < 0.90) return { selected: null, ambiguous: true, candidates: sorted };
  const close = sorted.filter((item) => Number(first[scoreKey] || 0) - Number(item[scoreKey] || 0) <= 0.04);
  const distinctArtists = new Set(close.map((item) => core.normalizeText(item.artist)).filter(Boolean));
  if (distinctArtists.size > 1) return { selected: null, ambiguous: true, candidates: sorted };
  return { selected: first, ambiguous: false, candidates: sorted };
}

async function searchItunesTracks(title, options = {}, searchTerm = title, expectedArtist = '') {
  const json = await fetchJson(buildItunesSearchUrl(searchTerm, 'song', 30), 'Public music metadata', options);
  const expected = safeText(expectedArtist, 240);
  const results = (Array.isArray(json.results) ? json.results : [])
    .filter((row) => row && row.wrapperType === 'track' && row.kind === 'song')
    .map((row) => {
      const candidate = itunesTrackCandidate(row, title);
      const artistScore = expected ? core.similarity(expected, candidate.artist) : 1;
      candidate.artistScore = artistScore;
      candidate.combinedScore = expected ? (candidate.titleScore * 0.80 + artistScore * 0.20) : candidate.titleScore;
      candidate.matchScore = Math.round(candidate.combinedScore * 100);
      return candidate;
    })
    .filter((row) => row.title && row.artist && row.titleScore >= 0.60)
    .sort((a, b) => b.combinedScore - a.combinedScore);
  const trimmed = results.slice(0, MAX_TRACK_CANDIDATES);
  const selection = selectClearTop(trimmed, 'combinedScore');
  return { candidates: trimmed, ...selection };
}

async function searchItunesAlbums(title, options = {}) {
  const json = await fetchJson(buildItunesSearchUrl(title, 'album', 30), 'Public album metadata', options);
  const results = (Array.isArray(json.results) ? json.results : [])
    .filter((row) => row && row.wrapperType === 'collection' && row.collectionId)
    .map((row) => albumCandidate(row, title))
    .filter((row) => row.title && row.artist && row.titleScore >= 0.65)
    .sort((a, b) => b.titleScore - a.titleScore);
  const trimmed = results.slice(0, MAX_ALBUM_CANDIDATES);
  const selection = selectClearTop(trimmed);
  return { candidates: trimmed, ...selection };
}

async function getItunesAlbumTracks(collectionId, options = {}) {
  const id = String(collectionId || '');
  if (!/^\d{1,16}$/.test(id)) throw new Error('The selected album has an invalid public catalog ID.');
  const url = `${ITUNES_LOOKUP}?id=${encodeURIComponent(id)}&entity=song&country=us`;
  const data = await fetchJson(url, 'Public album track list', options);
  const all = Array.isArray(data.results) ? data.results : [];
  const album = all.find((row) => row && row.wrapperType === 'collection');
  const trackRows = all.filter((row) => row && row.wrapperType === 'track' && row.kind === 'song' && row.trackId);
  if (!trackRows.length) throw new Error('The public catalog did not return any playable album tracks for this release.');
  if (trackRows.length > 500) throw new Error('This album has an unusually large track list and cannot be imported safely.');
  const baseAlbum = album ? safeText(album.collectionName, 240) : '';
  return {
    collectionName: baseAlbum || safeText(trackRows[0].collectionName, 240) || 'Album',
    artist: album ? resultArtist(album) : resultArtist(trackRows[0]),
    artworkUrl: album ? safeText(album.artworkUrl100 || album.artworkUrl60 || '', 500) : safeText(trackRows[0].artworkUrl100 || '', 500),
    storeUrl: album ? safeText(album.collectionViewUrl || '', 1000) : '',
    total: trackRows.length,
    tracks: trackRows.map((row, index) => itunesTrackCandidate(row, row.trackName)).map((track, index) => ({
      sourceIndex: index,
      title: track.title,
      artist: track.artist,
      album: track.album || baseAlbum,
      isrc: track.isrc,
      durationSec: track.durationSec,
      trackNumber: track.trackNumber || index + 1,
      trackUri: '',
      status: 'pending',
      message: ''
    }))
  };
}

async function resolvePublicSpotifyLink(payload, options = {}) {
  const reference = spotifyReference(payload && payload.url);
  if (reference.type === 'playlist') {
    return {
      requiresCsv: true,
      kind: 'playlist',
      referenceUrl: reference.url,
      title: 'Spotify playlist',
      message: 'To avoid Spotify Web API login and Premium-dependent access, import this playlist’s Exportify CSV. Paste the playlist link only as an optional reference.'
    };
  }

  const oembed = await fetchOEmbed(reference, options);
  if (reference.type === 'track') {
    const selection = await searchItunesTracks(oembed.title, options);
    if (!selection.candidates.length) {
      throw new Error(`Spotify identifies this track as “${oembed.title}”, but the public music catalog could not find a matching track. You can import a playlist CSV or use manual search.`);
    }
    const track = selection.selected;
    return {
      kind: 'track',
      referenceUrl: reference.url,
      spotifyTitle: oembed.title,
      thumbnailUrl: oembed.thumbnailUrl,
      ambiguous: !track,
      candidates: track ? [] : selection.candidates,
      track: track ? {
        sourceIndex: 0,
        title: track.title,
        artist: track.artist,
        album: track.album,
        isrc: track.isrc,
        durationSec: track.durationSec,
        trackNumber: track.trackNumber || 1,
        trackUri: '',
        collectionId: track.collectionId,
        artworkUrl: track.artworkUrl || oembed.thumbnailUrl,
        status: 'pending',
        message: ''
      } : null,
      message: track ? 'Resolved public track metadata. Sleeve will look for a permitted audio download.' : 'This title has multiple plausible public-catalog matches. Choose the right artist to avoid downloading the wrong recording.'
    };
  }

  const selection = await searchItunesAlbums(oembed.title, options);
  if (!selection.candidates.length) {
    throw new Error(`Spotify identifies this album as “${oembed.title}”, but no sufficiently close public catalog album was found.`);
  }
  const chosen = selection.selected;
  const album = chosen ? await getItunesAlbumTracks(chosen.collectionId, options) : null;
  return {
    kind: 'album',
    referenceUrl: reference.url,
    spotifyTitle: oembed.title,
    thumbnailUrl: oembed.thumbnailUrl,
    ambiguous: !chosen,
    candidates: chosen ? [] : selection.candidates,
    collection: album ? {
      ...album,
      artworkUrl: album.artworkUrl || chosen.artworkUrl || oembed.thumbnailUrl,
      tracks: album.tracks
    } : null,
    message: album ? `Loaded ${album.total} tracks from the closest public catalog album match.` : 'Several albums have similar titles. Choose the matching artist/release to continue.'
  };
}

async function resolvePublicYouTubeLink(payload, options = {}) {
  const reference = youtubeReference(payload && payload.url);
  if (reference.type === 'playlist') {
    return {
      requiresCsv: true,
      kind: 'playlist',
      referenceUrl: reference.url,
      title: 'YouTube playlist',
      message: 'YouTube playlist link recognized. This version can read individual public video metadata, but it does not enumerate/download playlist audio from YouTube. Import a CSV track list to resolve the songs through supported download sources.'
    };
  }
  const oembed = await fetchYouTubeOEmbed(reference, options);
  const parsed = parseYouTubeTrackTitle(oembed.title, oembed.authorName);
  const searchTerm = [parsed.artist, parsed.title, oembed.authorName].filter(Boolean).join(' ');
  const selection = await searchItunesTracks(parsed.title || oembed.title, options, searchTerm, parsed.artist);
  if (!selection.candidates.length) {
    throw new Error(`YouTube identifies this video as “${oembed.title}”, but the public music catalog could not find a plausible recording. Try a cleaner official-audio/video URL or manual search.`);
  }
  const track = selection.selected;
  return {
    kind: 'track',
    referenceUrl: reference.url,
    sourceService: 'YouTube',
    youtubeTitle: oembed.title,
    thumbnailUrl: oembed.thumbnailUrl,
    ambiguous: !track,
    candidates: track ? [] : selection.candidates,
    track: track ? {
      sourceIndex: 0,
      title: track.title,
      artist: track.artist,
      album: track.album,
      isrc: track.isrc,
      durationSec: track.durationSec,
      trackNumber: track.trackNumber || 1,
      trackUri: '',
      collectionId: track.collectionId,
      artworkUrl: track.artworkUrl || oembed.thumbnailUrl,
      status: 'pending',
      message: ''
    } : null,
    message: track
      ? 'Matched YouTube video metadata to a public music-catalog recording. Download Audio will only use a separately supported source with eligible download rights; it will not download or extract YouTube audio.'
      : 'Several public-catalog recordings may match this video. Choose the correct artist before resolving an eligible audio source.'
  };
}

async function resolvePublicLink(payload, options = {}) {
  const raw = String(payload && payload.url || '').trim();
  if (/^(?:https:\/\/)?(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)\//i.test(raw)) {
    return resolvePublicYouTubeLink(payload, options);
  }
  return resolvePublicSpotifyLink(payload, options);
}

function registerFindMusicPublicMetadataHandlers({ ipcMain }) {
  if (!ipcMain) throw new TypeError('ipcMain is required');
  ipcMain.handle('find-music:resolve-public-link', async (_event, payload) => resolvePublicLink(payload));
  ipcMain.handle('find-music:get-public-album-tracks', async (_event, collectionId) => getItunesAlbumTracks(collectionId));
}

return {
  spotifyReference,
  youtubeReference,
  fetchJson,
  fetchOEmbed,
  fetchYouTubeOEmbed,
  parseYouTubeTrackTitle,
  searchItunesTracks,
  searchItunesAlbums,
  getItunesAlbumTracks,
  resolvePublicSpotifyLink,
  resolvePublicYouTubeLink,
  resolvePublicLink,
  registerFindMusicPublicMetadataHandlers,
  selectClearTop,
  itunesTrackCandidate,
  albumCandidate,
  buildItunesSearchUrl
};
})();

module.exports = { core, search, watch, publicMetadata };
