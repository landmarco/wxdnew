const { Router } = require('express');
const path = require('path');
const fs = require('fs');
const { ObjectId } = require('mongodb');

let sharp;
try { sharp = require('sharp'); } catch { sharp = null; }
const { getMongo } = require('../db');
const { coverUrl: releaseCoverUrl, resolveCover } = require('../covers');
const { findRelease } = require('../coverMatch');

const router = Router();

const COVER_CACHE_DIR = '/tmp/wxdu-covers';

const SIZES = {
  small:  { width: 300, quality: 80 },
  medium: { width: 600, quality: 85 },
};

if (!fs.existsSync(COVER_CACHE_DIR)) fs.mkdirSync(COVER_CACHE_DIR, { recursive: true });

const RELEASE_PROJECTION = {
  reviewer: 0,
  edits: 0,
  __v: 0,
  alphabetize_by: 0,
  review: 0,
};

const DOWNLOADS_PROJECTION = {
  edits: 0,
  __v: 0,
  origfilename: 0,
  filename: 0,
  rec_alph: 0,
  assignee_id: 0,
  assignee_name: 0,
  checkedoutby_id: 0,
  checkedoutby_name: 0,
  reuploader_id: 0,
  reuploader_name: 0,
  reviewer: 0,
  review: 0,
  'tracks.absolute_path': 0,
  'tracks.itunes_unique_id': 0,
};

// GET /api/releases?limit=20&offset=0&artist=X&title=Y
router.get('/', async (req, res) => {
  try {
    const db = await getMongo();
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = parseInt(req.query.offset) || 0;

    const filter = {};
    // plain-text search: escape regex characters, so "(" or "+" in a title
    // doesn't make the query fail
    const escape = (s) => String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (req.query.artist) filter.artist = { $regex: escape(req.query.artist), $options: 'i' };
    if (req.query.title) filter.title = { $regex: escape(req.query.title), $options: 'i' };

    const releases = await db
      .collection('releases')
      .find(filter, { projection: RELEASE_PROJECTION })
      .sort({ playlist_date: -1 })
      .skip(offset)
      .limit(limit)
      .toArray();

    const downloadsIds = releases
      .filter((r) => r.downloads_db_id)
      .map((r) => new ObjectId(r.downloads_db_id));

    const downloadsMap = {};
    if (downloadsIds.length) {
      const docs = await db
        .collection('downloads')
        .find({ _id: { $in: downloadsIds } }, { projection: { nonaudio: 1, dirname: 1 } })
        .toArray();
      for (const d of docs) downloadsMap[d._id.toString()] = d;
    }

    const result = releases.map((r) => {
      const d = r.downloads_db_id ? downloadsMap[r.downloads_db_id] : null;
      return { ...r, cover_url: releaseCoverUrl(r, d) };
    });

    res.set('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.json(result);
  } catch (err) {
    console.error('releases GET error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/releases/cover-match?artist=X&album=Y&song=Z
// The library release a playlist entry refers to, for its cover art (see
// ../coverMatch.js): { release_id, artist, title, cover_url, score }, or
// null when no release is a clear match. song is optional but helps with
// compilations. Must stay above /:id.
router.get('/cover-match', async (req, res) => {
  try {
    const entry = {
      artist: String(req.query.artist || '').slice(0, 300),
      album: String(req.query.album || '').slice(0, 300),
      song: String(req.query.song || '').slice(0, 300),
    };
    if (!entry.artist || !entry.album) return res.status(400).json({ error: 'artist and album are required' });
    const db = await getMongo();
    const match = await findRelease(db, entry);
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(match);
  } catch (err) {
    console.error('releases/cover-match GET error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/releases/:id
// Supports comma-separated IDs: /api/releases/abc,def,ghi
// Single ID returns an object; multiple IDs return an array.
router.get('/:id', async (req, res) => {
  try {
    const db = await getMongo();
    const parts = req.params.id.split(',').map(s => s.trim());
    const ids = [];
    for (const p of parts) {
      try { ids.push(new ObjectId(p)); }
      catch { return res.status(400).json({ error: `Invalid id: ${p}` }); }
    }

    const releases = await db
      .collection('releases')
      .find({ _id: { $in: ids } }, { projection: RELEASE_PROJECTION })
      .toArray();
    if (!releases.length) return res.status(404).json({ error: 'Not found' });

    const downloadsIds = releases.filter(r => r.downloads_db_id).map(r => new ObjectId(r.downloads_db_id));
    const downloadsMap = {};
    if (downloadsIds.length) {
      const docs = await db
        .collection('downloads')
        .find({ _id: { $in: downloadsIds } }, { projection: DOWNLOADS_PROJECTION })
        .toArray();
      for (const d of docs) downloadsMap[d._id.toString()] = d;
    }

    const result = releases.map(release => {
      const downloads = release.downloads_db_id ? (downloadsMap[release.downloads_db_id] ?? null) : null;
      return { ...release, cover_url: releaseCoverUrl(release, downloads), downloads };
    });

    res.set('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.json(ids.length === 1 ? result[0] : result);
  } catch (err) {
    console.error('releases/:id GET error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/releases/:id/cover
router.get('/:id/cover', async (req, res) => {
  try {
    const db = await getMongo();
    let id;
    try { id = new ObjectId(req.params.id); } catch { return res.status(400).json({ error: 'Invalid id' }); }

    const release = await db
      .collection('releases')
      .findOne({ _id: id }, { projection: { downloads_db_id: 1, cover: 1 } });
    if (!release) return res.status(404).json({ error: 'Not found' });

    let downloads = null;
    if (release.downloads_db_id) {
      downloads = await db
        .collection('downloads')
        .findOne({ _id: new ObjectId(release.downloads_db_id) }, { projection: { nonaudio: 1, dirname: 1 } });
    }

    // Upload art first, then the downloaded Discogs cover (see ../covers.js)
    const cover = resolveCover(release, downloads);
    if (!cover) return res.status(404).json({ error: 'No cover art' });
    const fullPath = path.join(cover.dir, cover.file);

    const size = SIZES[req.query.size];
    // Covers rarely change: let browsers keep them for a day instead of
    // downloading every cover again on every visit (Express's default is
    // max-age=0). A changed Discogs cover also gets a new resize cache key.
    const COVER_MAX_AGE = 24 * 60 * 60 * 1000;
    // Serve original if no size param, or if sharp isn't installed
    if (!size || !sharp) {
      return res.sendFile(cover.file, { root: cover.dir, maxAge: COVER_MAX_AGE }, (err) => {
        if (err && !res.headersSent) {
          console.error(`cover sendFile failed — path: ${fullPath}`, err.message);
          res.status(404).json({ error: 'Cover art not found on disk' });
        }
      });
    }

    // Resized — check disk cache first
    const cacheKey = `${cover.cacheKey}-${req.query.size}.jpg`;
    const cachePath = path.join(COVER_CACHE_DIR, cacheKey);

    if (fs.existsSync(cachePath)) {
      return res.sendFile(cachePath, { maxAge: COVER_MAX_AGE });
    }

    try {
      await sharp(fullPath)
        .resize({ width: size.width, withoutEnlargement: true })
        .jpeg({ quality: size.quality })
        .toFile(cachePath);
      res.sendFile(cachePath, { maxAge: COVER_MAX_AGE });
    } catch (sharpErr) {
      console.error(`cover resize failed — path: ${fullPath}`, sharpErr.message);
      if (!res.headersSent) res.status(404).json({ error: 'Cover art not found on disk' });
    }
  } catch (err) {
    console.error('releases/:id/cover GET error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
