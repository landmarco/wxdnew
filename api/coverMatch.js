// Finds the library release a playlist entry refers to, for its cover art.
//
// Playlists are free text typed by DJs, with no link to the library, so
// "Aniceto Y Sus Fabulosos / Cumbia Beat Vol. 2" has to be matched to the
// release "Various Artists / Cumbia Beat, Vol. 2: Tropical Sounds from
// Peru 1966-1983". Both sides are normalized (case, accents, punctuation,
// "&"/"and", "vol."/"volume"), a playlist album may match the start of a
// longer library title, and compilations are found by title plus the
// song in their tracklist. When no release is a clear match, there is no
// cover: no art is better than the wrong art.
//
// The scoring functions are pure (tested in coverMatch.test.js);
// findRelease() does the database lookup.

const { coverUrl } = require('./covers');
const { fixEncoding } = require('./fixEncoding');

// ---- normalizing ----

function fold(s) {
  return String(s == null ? '' : s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // accents
    .toLowerCase();
}

// "Cumbia Beat, Vol. 2: Tropical Sounds" -> ['cumbia','beat','vol','2','tropical','sounds']
function tokens(s) {
  const t = fold(s).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  if (!t) return [];
  return t.split(' ').map((w) => (w === 'volume' ? 'vol' : w));
}

// Album/title tokens without trailing bracketed extras like "(Remastered)"
// or "[Deluxe Edition]": playlists and the library disagree about those.
function titleTokens(s) {
  const bare = String(s == null ? '' : s).replace(/\s*[([][^)\]]*[)\]]\s*$/, '');
  const t = tokens(bare);
  return t.length ? t : tokens(s);
}

// Artist tokens, ignoring a leading or trailing "the" ("Beatles, The").
function artistTokens(s) {
  const t = tokens(s);
  if (t.length > 1 && t[0] === 'the') t.shift();
  if (t.length > 1 && t[t.length - 1] === 'the') t.pop();
  return t;
}

const COMPILATION_ARTISTS = new Set([
  'various', 'various artists', 'various artist', 'various performers', 'various composers',
  'va', 'v a', 'compilation', 'soundtrack', 'original soundtrack',
  'original motion picture soundtrack', 'ost',
]);

function isCompilationArtist(artist) {
  return COMPILATION_ARTISTS.has(tokens(artist).join(' '));
}

// ---- comparing ----

function startsWith(long, short) {
  if (short.length > long.length) return false;
  return short.every((w, i) => long[i] === w);
}

function containsRun(long, short) {
  for (let i = 0; i + short.length <= long.length; i++) {
    if (startsWith(long.slice(i), short)) return true;
  }
  return false;
}

// How well a playlist album names a library title, 0..1.
// Short albums ("Blue", "Live") must match exactly: as a prefix they'd
// match far too much.
function titleScore(album, title) {
  const a = titleTokens(album);
  const t = titleTokens(title);
  if (!a.length || !t.length) return 0;
  if (a.join(' ') === t.join(' ')) return 1;
  const full = tokens(title);
  if (full.join(' ') === tokens(album).join(' ')) return 1;
  const longEnough = (x) => x.length >= 2 && x.join(' ').length >= 6;
  if (longEnough(a) && (startsWith(t, a) || startsWith(full, a))) return 0.9;
  if (longEnough(t) && startsWith(a, t)) return 0.85;
  if (a.length >= 3 && containsRun(full, a)) return 0.7;
  return 0;
}

// How well a playlist artist names a library artist, 0..1.
function artistScore(playlistArtist, releaseArtist) {
  const p = artistTokens(playlistArtist);
  const r = artistTokens(releaseArtist);
  if (!p.length || !r.length) return 0;
  if (p.join(' ') === r.join(' ')) return 1;
  // "Sun Ra" vs "Sun Ra & His Arkestra", either way round
  const [shorter, longer] = p.length <= r.length ? [p, r] : [r, p];
  if (shorter.join(' ').length >= 4 && containsRun(longer, shorter)) return 0.8;
  return 0;
}

function songInTracks(song, release) {
  const s = titleTokens(song).join(' ');
  if (!s || !Array.isArray(release.tracks)) return false;
  return release.tracks.some((t) => t && titleTokens(t.title).join(' ') === s);
}

// Score one candidate release for a playlist entry, or null if it isn't a
// plausible match. Higher is better.
function isShort(album) {
  const t = titleTokens(album);
  return t.length < 2 || t.join(' ').length < 6;
}

function scoreRelease(entry, release) {
  const title = titleScore(entry.album, release.title);
  if (title < 0.85) return null;
  // the exact title, extras included, beats a near one ("Information
  // (Redacted)" vs "Information", "Vol 1" vs "Vol 2")
  const exact = tokens(entry.album).join(' ') === tokens(release.title).join(' ') ? 0.15 : 0;
  const artist = artistScore(entry.artist, release.artist);
  const song = entry.song ? songInTracks(entry.song, release) : false;
  const comp = isCompilationArtist(release.artist);
  if (artist >= 0.8) return title + exact + artist + (song ? 0.1 : 0);
  // a compilation filed under "Various Artists": the title has to be close,
  // and the song in its tracklist settles it; a one-word title needs the song
  if (comp && (song || (title >= 0.9 && !isShort(entry.album)))) return title + exact + (song ? 0.9 : 0.4);
  // artist spelled differently, but title and song both match
  if (song && title >= 0.9) return title + exact + 0.5;
  return null;
}

// Pick the release a playlist entry refers to from scored candidates, or
// null. Duplicates of the same album (CD and vinyl copies) are fine, so ties
// only matter between different titles; then nothing is chosen.
function pickBest(entry, candidates) {
  const scored = [];
  for (const r of candidates) {
    const s = scoreRelease(entry, r);
    if (s !== null) scored.push({ release: r, score: s + (r._hasCover ? 0.01 : 0) });
  }
  if (!scored.length) return null;
  scored.sort((x, y) => y.score - x.score);
  const best = scored[0];
  const name = (r) => titleTokens(r.title).join(' ');
  // as good as the best, but a different album: can't tell which was meant
  const rival = scored.find((x) => x !== best && x.score >= best.score - 0.011 && name(x.release) !== name(best.release));
  return rival ? null : best;
}

// ---- database ----

const ACCENTS = {
  a: 'aàáâãäåā', e: 'eèéêëē', i: 'iìíîïī', o: 'oòóôõöøō', u: 'uùúûüū',
  c: 'cç', n: 'nñ', y: 'yýÿ', s: 'sš', z: 'zž',
};

function tokenPattern(w) {
  if (w === 'and') return '(?:and|&)';
  if (w === 'vol') return 'vol(?:ume)?';
  return w.split('').map((ch) => (ACCENTS[ch] ? `[${ACCENTS[ch]}]` : ch)).join('');
}

// A case-insensitive regex for library titles that could match the album.
// Only titles that start like the album can score high enough, so it's
// anchored at the start: the album's first two tokens, anything
// non-alphanumeric between them (the album may be longer or shorter than
// the title). Short albums must match whole, all tokens.
function titleRegex(album) {
  const t = titleTokens(album);
  if (!t.length) return null;
  const sep = '[^a-z0-9]*';
  if (isShort(album)) return `^${sep}${t.map(tokenPattern).join(sep)}${sep}(?:[([].*)?$`;
  return `^${sep}${t.slice(0, 2).map(tokenPattern).join(sep)}`;
}

const PROJECTION = { _id: 1, artist: 1, title: 1, cover: 1, downloads_db_id: 1, 'tracks.title': 1 };

// Results are cached in memory: playlist pages ask for the same albums over
// and over, and each lookup scans the releases collection.
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 5000;
const cache = new Map();

function cacheKey(entry) {
  return [entry.artist, entry.album, entry.song || ''].map((s) => tokens(s).join(' ')).join('|');
}

// Find the release a playlist entry { artist, album, song } refers to.
// Resolves with { release_id, artist, title, cover_url, score } (cover_url
// null if that release has no art) or null.
async function findRelease(db, entry) {
  if (!entry || !entry.artist || !entry.album) return null;
  // playlist text from MySQL can be double-encoded ("JosÃ©"); repair it first
  entry = { artist: fixEncoding(entry.artist), album: fixEncoding(entry.album), song: entry.song ? fixEncoding(entry.song) : '' };
  const key = cacheKey(entry);
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  let value = null;
  const regex = titleRegex(entry.album);
  if (regex) {
    const candidates = await db.collection('releases')
      .find({ title: { $regex: regex, $options: 'i' } }, { projection: PROJECTION })
      .limit(500)
      .toArray();

    // which candidates have art (upload art needs the downloads doc)
    const ids = [...new Set(candidates.map((r) => r.downloads_db_id).filter(Boolean))];
    const downloads = {};
    if (ids.length) {
      const { ObjectId } = require('mongodb');
      const oids = ids.map((id) => { try { return new ObjectId(String(id).trim()); } catch { return null; } }).filter(Boolean);
      const docs = await db.collection('downloads')
        .find({ _id: { $in: oids } }, { projection: { nonaudio: 1, dirname: 1 } })
        .toArray();
      for (const d of docs) downloads[d._id.toString()] = d;
    }
    for (const r of candidates) {
      r._coverUrl = coverUrl(r, r.downloads_db_id ? downloads[String(r.downloads_db_id).trim()] : null);
      r._hasCover = Boolean(r._coverUrl);
    }

    const best = pickBest(entry, candidates);
    if (best) {
      value = {
        release_id: String(best.release._id),
        artist: best.release.artist,
        title: best.release.title,
        cover_url: best.release._coverUrl,
        score: Math.round(best.score * 100) / 100,
      };
    }
  }

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
  return value;
}

module.exports = {
  tokens, titleTokens, artistTokens, isCompilationArtist,
  titleScore, artistScore, songInTracks, scoreRelease, pickBest, titleRegex, findRelease,
};
