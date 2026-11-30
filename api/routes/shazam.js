const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const { getShazamPool } = require('../db');

const router = Router();

// The iMac recognizer posts only when the song changes (~ once every few
// minutes), so this is generous headroom while still capping abuse.
const postLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests' },
});

// Every column of shazamplaying, in a fixed order, so the read endpoints are a
// faithful dump of the table rather than a hand-picked subset. Listed
// explicitly (not SELECT *) so adding a column later is a deliberate change
// here rather than a silent change in the API's response shape.
const COLUMNS = 'id, created, artist, song, album, label, source';

// Which recognizer produced a row. The stream-sleuth tool can run shazamio,
// SongRec, or both; in "both" mode each engine posts its own row for the same
// capture. A closed set, so a typo in the source is rejected rather than
// silently polluting the comparison data.
const ALLOWED_SOURCES = new Set(['shazamio', 'songrec']);

// Rows returned by GET / when no ?limit= is given. Roughly three days of
// recognitions — plenty for any "what's been on lately" use — while keeping the
// default response well under a megabyte. ?limit=all lifts it entirely.
const DEFAULT_LIMIT = 1000;

// POST /api/shazam
// Ingest a track recognized on the live stream (from the WXDU iMac recognizer).
// Shared-secret gated; writes to plmanager.shazamplaying via a narrowly-scoped
// MySQL user. Adrenalin's playlist entry page reads the 5 most recent captures
// and merges the per-engine rows into one button per song.
router.post('/', postLimiter, async (req, res) => {
  try {
    const secret = process.env.SHAZAM_INGEST_SECRET;
    if (!secret || req.get('X-Ingest-Secret') !== secret) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const clip = (v) => (v == null ? '' : String(v)).slice(0, 255).trim();
    const artist = clip(req.body.artist);
    const song = clip(req.body.song);
    const album = clip(req.body.album);
    const label = clip(req.body.label);

    if (!artist || !song) {
      return res.status(400).json({ error: 'artist and song are required' });
    }

    // Older recognizers omit `source`; default to shazamio so the ingest path
    // keeps working during a rolling deploy. A present-but-unknown value is a
    // bug worth surfacing, not something to guess at.
    const rawSource = clip(req.body.source).toLowerCase();
    const source = rawSource || 'shazamio';
    if (!ALLOWED_SOURCES.has(source)) {
      return res.status(400).json({
        error: `source must be one of: ${[...ALLOWED_SOURCES].join(', ')}`,
      });
    }

    const pool = getShazamPool();
    await pool.query(
      'INSERT INTO shazamplaying (artist, song, album, label, source) VALUES (?, ?, ?, ?, ?)',
      [artist, song, album, label, source]
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('shazam POST error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/shazam/latest
// The single most recent recognized track, all columns. 404 when the table is
// empty (same shape as /api/nowplaying when off air).
router.get('/latest', async (req, res) => {
  try {
    const pool = getShazamPool();
    const [rows] = await pool.query(
      `SELECT ${COLUMNS} FROM shazamplaying ORDER BY id DESC LIMIT 1`
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'No tracks recognized yet' });
    }

    // The recognizer posts on song change, so this is stale within seconds of a
    // new track — keep the shared cache window short.
    res.set('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    res.json(rows[0]);
  } catch (err) {
    console.error('shazam latest error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/shazam
// Dump of the shazamplaying table, all columns, newest first. Returns the most
// recent DEFAULT_LIMIT rows; ?limit=all opts into the whole table, and
// ?limit=/?offset=/?since= narrow it.
//
// Ordered by id (not created) so rows recognized within the same second still
// come back in a stable, insertion-order sequence — which also makes ?offset=
// paging consistent across requests.
router.get('/', async (req, res) => {
  try {
    // The table is an append-only log that grows ~300 rows/day forever, so an
    // unbounded default would slowly turn a careless `curl` into a multi-hundred
    // -MB response. Both mysql2 (materializing the result set) and res.json
    // (building the whole string) hold that in memory at once, in the same
    // process that serves every other endpoint — so the default is bounded and
    // pulling everything has to be deliberate.
    const rawLimit = req.query.limit;
    let limit;
    if (rawLimit === undefined) {
      limit = DEFAULT_LIMIT;
    } else if (String(rawLimit).trim().toLowerCase() === 'all') {
      limit = null; // explicit opt-in to the unbounded dump
    } else {
      limit = parseInt(rawLimit, 10);
      if (!Number.isFinite(limit) || limit < 1) {
        return res.status(400).json({ error: "limit must be a positive integer or 'all'" });
      }
    }

    const rawOffset = req.query.offset;
    const offset = rawOffset === undefined ? 0 : parseInt(rawOffset, 10);
    if (!Number.isFinite(offset) || offset < 0) {
      return res.status(400).json({ error: 'offset must be a non-negative integer' });
    }

    // Optional incremental fetch: only rows newer than a timestamp. Accepts
    // anything Date can parse — including a `created` value straight out of a
    // previous response.
    //
    // Pass the Date object itself rather than a preformatted string: mysql2
    // renders it in the connection's timezone, which is the same timezone it
    // used to parse `created` into a Date on the way out. Formatting it
    // ourselves (e.g. as UTC) would silently shift the comparison by the
    // server's UTC offset, since `created` is a TIMESTAMP and MySQL compares it
    // in the session timezone.
    const where = [];
    const params = [];
    if (req.query.since !== undefined) {
      const since = new Date(req.query.since);
      if (Number.isNaN(since.getTime())) {
        return res.status(400).json({ error: 'since must be a valid date' });
      }
      where.push('created > ?');
      params.push(since);
    }

    const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';

    // MySQL has no "no limit" keyword, so an unbounded dump uses the documented
    // max-rows sentinel rather than branching the SQL.
    const limitSql = ' LIMIT ? OFFSET ?';
    params.push(limit === null ? 18446744073709551615n : limit, offset);

    const pool = getShazamPool();
    const [rows] = await pool.query(
      `SELECT ${COLUMNS} FROM shazamplaying${whereSql} ORDER BY id DESC${limitSql}`,
      params
    );

    // A bare array gives a client no way to tell "these are all the rows" from
    // "you hit the cap" — both are just N objects. Advertise the effective limit,
    // and flag a full page as probably-truncated so pagination is discoverable
    // rather than something you find out about by missing data.
    //
    // Access-Control-Expose-Headers is required for browser JS to read custom
    // headers on a cross-origin response; the frontend is on a different host.
    res.set('X-Limit', limit === null ? 'all' : String(limit));
    if (limit !== null && rows.length === limit) res.set('X-Truncated', 'true');
    res.set('Access-Control-Expose-Headers', 'X-Limit, X-Truncated');

    res.set('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    res.json(rows);
  } catch (err) {
    console.error('shazam GET error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
