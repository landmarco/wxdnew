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
//
// beachyhead's Discogs lookup (scripts/discogs-lookup/lib/normalize.js and
// score.js in the beachyhead repo) matches the same library titles against
// Discogs. The two can't share code, so they share a list of edge cases:
// matching-edge-cases.json here and in beachyhead's scripts/discogs-lookup/
// test/. When you find a new one, add it to both and fix whichever fails.

const { coverUrl } = require('./covers');
const { fixEncoding } = require('./fixEncoding');

// ---- normalizing ----

// Letters NFKD doesn't take apart ("GØGGS" is "Goggs"); same table as
// the Discogs lookup's normalize.js.
const LETTERS = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ł': 'l', 'ı': 'i' };

function fold(s) {
  return String(s == null ? '' : s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // accents
    .toLowerCase()
    .replace(/[øæœßđðþłı]/g, (ch) => LETTERS[ch]);
}

// "Cumbia Beat, Vol. 2: Tropical Sounds" -> ['cumbia','beat','vol','2','tropical','sounds']
// The library writes volumes "v.13" and "V.1": those become "vol 13".
function tokens(s) {
  const t = fold(s)
    .replace(/\bv(?:ol)?\.\s*(\d)/g, 'vol $1')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!t) return [];
  return t.split(' ').map((w) => (w === 'volume' ? 'vol' : w));
}

// Format and edition tags the library puts on the end of titles
// ("MIGHT AS WELL 7i", "BLUE EP", "Welcome To My Dream Promo Ep"), the same
// list as the Discogs lookup's normalize.js. Removed repeatedly, but never
// down to nothing: an album called "EP" stays "EP".
const TRAILING_TAGS = [
  /\s*\b(7|10|12)\s*(i|in|inch|"|''|”)(?=\s|$)/i,
  /(?<!\b(?:vol|volume|vols|part|pt|no|chapter|book)\.?\s*|#\s*)\s*\b(7|10|12)(?=\s*$)/i, // not "Vol. 7
  /\s*\b(cd|cdep|cd-?5|cd-?3|cds|cd-single|lp|ep|2xlp|dlp|single|maxi|promo|advance|sampler|ost|vinyl|cassette|cs|mc)\.?$/i,
];

function stripTrailingTags(s) {
  let prev;
  do {
    prev = s;
    for (const re of TRAILING_TAGS) {
      const next = s.replace(re, '').trim();
      if (next) s = next;
    }
  } while (s !== prev);
  return s;
}

// A title as both sides should compare it: "[CD REISSUE FROM 1989]"-style
// notes and trailing format tags removed.
function cleanTitle(s) {
  const t = String(s == null ? '' : s).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  return stripTrailingTags(t) || String(s == null ? '' : s);
}

// Album/title tokens without trailing bracketed extras like "(Remastered)"
// or "[Deluxe Edition]": playlists and the library disagree about those.
function titleTokens(s) {
  const clean = cleanTitle(s);
  const bare = stripTrailingTags(clean.replace(/\s*\([^)]*\)\s*$/, ''));
  const t = arabic(tokens(bare));
  return t.length ? t : arabic(tokens(clean));
}

// Every token of the cleaned title, bracketed extras included.
function fullTokens(s) {
  return arabic(tokens(cleanTitle(s)));
}

// "Through the Soil II" and "Through The Soil 2" compare equal.
// After "vol", a lone I, V or X is a numeral too ("The Kyvu Tapes Vol. I").
function arabic(t) {
  return t.map((w, i) => {
    if (ROMAN[w]) return String(ROMAN[w]);
    if (i > 0 && t[i - 1] === 'vol' && VOL_ROMAN[w]) return String(VOL_ROMAN[w]);
    return w;
  });
}

// Small numbers and Roman numerals in a title (volumes, parts), to keep
// "Vol. 2" from matching "Vol. 1". Disc numbers ("[Disc 2]") don't count;
// years and bigger numbers are written too many ways. As in the Discogs
// lookup, a lone I, V or X is usually a word or a letter.
const ROMAN = { ii: 2, iii: 3, iv: 4, vi: 6, vii: 7, viii: 8, ix: 9 };
const VOL_ROMAN = { i: 1, v: 5, x: 10 };
function smallNumbers(s) {
  const t = String(s == null ? '' : s).replace(/\b(disc|disk|cd)\s*\d+/gi, ' ');
  const out = new Set();
  for (const w of arabic(tokens(t))) {
    if (/^\d{1,2}$/.test(w) && Number(w) <= 30) out.add(Number(w));
  }
  return out;
}

// Do the album and title name different parts of a series? Yes when both
// name a number and none agree ("Vol. 2" vs "Vol. 1"), or when only one
// names a part, and only parts above 1: "King Of The Delta Blues Singers
// (Vol. 2)" is not the library's "King Of The Delta Blues Singers", but
// "Vol. 1" may be. On that one-sided check, a number inside a longer
// bracketed note names a series, not the album: "Hard Travelin' (The Asch
// Recordings Vol. 3)" is the library's "HARD TRAVELIN'".
function partsDiffer(album, title) {
  // format tags first: the 7 in 'Sida 7"' is not a volume
  album = cleanTitle(album);
  title = cleanTitle(title);
  const a = smallNumbers(album);
  const t = smallNumbers(title);
  if (a.size && t.size) return ![...a].some((n) => t.has(n));
  const side = a.size ? album : t.size ? title : null;
  if (!side) return false;
  const own = smallNumbers(String(side).replace(/[([]([^)\]]*)[)\]]/g, (whole, inner) =>
    (/^\s*(vol(ume)?s?\.?\s*)?[\divx]+\s*$/i.test(inner) ? whole : ' ')));
  return own.size > 0 && Math.min(...own) > 1;
}

// "S/T", "[s/t]", "Self-Titled", "Self Titled LP", "Eponymous": the album
// is named after the artist (Astaron's "Self-Titled" is "Astaron"). Same
// list as the Discogs lookup's normalize.js.
const SELF_TITLED = /^[([]?\s*(s\s*\/\s*t|self[\s-]*titled|eponymous|st)\s*[)\]]?$/i;
function selfTitled(title, artist) {
  if (!artist || isCompilationArtist(artist)) return title;
  const t = stripTrailingTags(String(title == null ? '' : title).replace(/\s+/g, ' ').trim());
  return SELF_TITLED.test(t) ? String(artist) : title;
}

// "Jack Teagarden: Jazz Great" by Jack Teagarden -> "Jazz Great".
function stripArtistPrefix(title, artist) {
  const t = String(title == null ? '' : title);
  const a = artistTokens(artist);
  if (!a.length || isCompilationArtist(artist)) return t;
  const m = t.match(/^(.+?)\s*[:\-–]\s+(.+)$/);
  if (m && artistTokens(m[1]).join(' ') === a.join(' ')) return m[2];
  // "Sunwatchers II" by Sunwatchers -> "II" (both sides get the same
  // treatment, so "Black Sabbath Vol. 4" still matches itself)
  const words = tokens(cleanTitle(t));
  if (words.length > a.length && a.every((w, i) => words[i] === w)) return words.slice(a.length).join(' ');
  return t;
}

// The title to compare, as the artist's own record would read it.
function titleFor(title, artist) {
  return stripArtistPrefix(selfTitled(title, artist), artist);
}

// Artist tokens, ignoring a leading or trailing "the" ("Beatles, The",
// the library's "Beatles~The").
function artistTokens(s) {
  const t = tokens(String(s == null ? '' : s).replace(/~/g, ' '));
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

// The part of a title before its subtitle or B-side: "Fenfo - Something
// To Say", "Somedays / Annalisa", "Colors: A Sensuous Listening
// Experience" -> the first part.
function headTokens(s) {
  const m = cleanTitle(s).match(/^(.+?)\s*(?::\s+|\s[-–/]\s)/);
  return m ? arabic(tokens(m[1])) : null;
}

// How well a playlist album names a library title, 0..1.
// Short albums ("Blue", "Live") must match exactly: as a prefix they'd
// match far too much.
function titleScore(album, title) {
  const a = titleTokens(album);
  const t = titleTokens(title);
  if (!a.length || !t.length) return 0;
  if (partsDiffer(album, title)) return 0;
  if (a.join(' ') === t.join(' ')) return 1;
  const full = fullTokens(title);
  if (full.join(' ') === fullTokens(album).join(' ')) return 1;
  const longEnough = (x) => x.length >= 2 && x.join(' ').length >= 6;
  if (longEnough(a) && (startsWith(t, a) || startsWith(full, a))) return 0.9;
  if (longEnough(t) && startsWith(a, t)) return 0.85;
  // one side is the other without its subtitle or B-side, however short
  const ah = headTokens(album);
  const th = headTokens(title);
  if ((ah && ah.join(' ') === t.join(' ')) || (th && th.join(' ') === a.join(' '))) return 0.85;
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
  const album = titleFor(entry.album, entry.artist);
  const releaseTitle = titleFor(release.title, release.artist);
  const title = titleScore(album, releaseTitle);
  if (title < 0.85) return null;
  // the exact title, extras included, beats a near one ("Information
  // (Redacted)" vs "Information")
  const exact = fullTokens(album).join(' ') === fullTokens(releaseTitle).join(' ') ? 0.15 : 0;
  const artist = artistScore(entry.artist, release.artist);
  const song = entry.song ? songInTracks(entry.song, release) : false;
  const comp = isCompilationArtist(release.artist);
  if (artist >= 0.8) return title + exact + artist + (song ? 0.1 : 0);
  // a compilation filed under "Various Artists": the title has to be close,
  // and the song in its tracklist settles it; a one-word title needs the song
  if (comp && (song || (title >= 0.9 && !isShort(album)))) return title + exact + (song ? 0.9 : 0.4);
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
  const name = (r) => titleTokens(titleFor(r.title, r.artist)).join(' ');
  // as good as the best, but a different album: can't tell which was meant
  const rival = scored.find((x) => x !== best && x.score >= best.score - 0.011 && name(x.release) !== name(best.release));
  return rival ? null : best;
}

// ---- database ----

// Library titles are looked up through an index that compares them the
// way people read them: case, accents and punctuation (spaces included)
// don't count, so "Don't Think I've Forgotten" and "dont think ive
// forgotten" are the same, and "Cumbia Beat, Vol. 2: ..." starts with
// "cumbia beat". beachyhead creates it (utils/create-title-fold-index.js
// in that repo); a query must use exactly this collation to be served by
// it. Without the index the same query still works, reading every release.
const TITLE_COLLATION = { locale: 'en', strength: 1, alternate: 'shifted' };

// Ways a title token can be written in the library, as the index sees it.
// "&" is punctuation to the index, so "and" may also be nothing.
function spellings(w) {
  if (w === 'and') return ['and', ''];
  if (w === 'vol') return ['vol', 'volume', 'v'];
  const roman = Object.keys(ROMAN).find((k) => String(ROMAN[k]) === w);
  if (roman) return [w, roman];
  return [w];
}

// Every combination of the tokens' spellings, as prefixes to look up.
function prefixes(words) {
  let out = [''];
  for (const w of words) {
    const next = [];
    for (const p of out) for (const s of spellings(w)) next.push(s ? (p ? `${p} ${s}` : s) : p);
    out = [...new Set(next)].slice(0, 16);
  }
  return out.filter(Boolean);
}

// The album's own text up to its n-th word, lowercased. The index ignores
// punctuation and spaces but not symbols ("Cold + Liquid") or non-Latin
// letters ("для FOR"), which tokens() drops, so the album's own spelling
// is looked up too.
function ownPrefix(album, n) {
  const text = cleanTitle(album).toLowerCase();
  const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)].slice(0, n);
  if (!words.length) return null;
  const last = words[words.length - 1];
  return text.slice(words[0].index, last.index + last[0].length);
}

// "Titles starting with p" as a range in the index (U+FFFF sorts last).
const startsWithRange = (p) => ({ title: { $gte: p, $lt: `${p}\uffff` } });

// The library's spellings of a self-titled album, with format tags.
const SELF_TITLED_SPELLINGS = ['st', 'self titled', 'eponymous']
  .flatMap((t) => ['', ' lp', ' ep', ' cd', ' 7', ' 7i', ' 7in', ' 10', ' 12', ' 12i'].map((tag) => t + tag));

// The query for library titles that could match the album, as
// { filter, limit, collation }. Only titles that start like the album can
// score high enough: those starting with its first two words (the album
// may be longer or shorter than the title), or with all its words for a
// short album, which must match whole; with all the words before a
// one-word album's subtitle. Also titles that start with the
// artist's name ("Artist: Title"), and "S/T" titles when the album is
// named after the artist. pickBest() decides among what comes back.
function titleQuery(album, artist) {
  album = titleFor(album, artist);
  const t = titleTokens(album);
  if (!t.length) return null;
  const short = isShort(album);
  const words = short ? t : t.slice(0, 2);
  const starts = prefixes(words);
  const own = ownPrefix(album, short ? Infinity : 2);
  if (own && !starts.includes(own)) starts.push(own);
  const ranges = starts.map(startsWithRange);
  // the album without its subtitle or B-side ("Fenfo - Something To Say"
  // is the library's "Fenfo")
  const head = headTokens(album);
  if (head && head.length < 2) ranges.push(...prefixes(head).map(startsWithRange));
  const a = artist && !isCompilationArtist(artist) ? artistTokens(artist) : [];
  if (a.length) {
    ranges.push(...prefixes(a).map(startsWithRange));
    if (t.join(' ') === a.join(' ')) ranges.push({ title: { $in: SELF_TITLED_SPELLINGS } });
  }
  // a short album's first word starts hundreds of titles ("Live"): look
  // further so the exact one isn't cut off
  return { filter: ranges.length === 1 ? ranges[0] : { $or: ranges }, limit: short ? 3000 : 500, collation: TITLE_COLLATION };
}

const PROJECTION = { _id: 1, artist: 1, title: 1, cover: 1, downloads_db_id: 1, 'tracks.title': 1 };

// Results are cached in memory: playlist pages ask for the same albums over
// and over.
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
  const query = titleQuery(entry.album, entry.artist);
  if (query) {
    const candidates = await db.collection('releases')
      .find(query.filter, { projection: PROJECTION, collation: query.collation })
      .limit(query.limit)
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
  tokens, titleTokens, artistTokens, isCompilationArtist, cleanTitle, smallNumbers, partsDiffer, titleFor,
  titleScore, artistScore, songInTracks, scoreRelease, pickBest, titleQuery, TITLE_COLLATION, findRelease,
};
