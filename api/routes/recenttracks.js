const { Router } = require('express');
const { getPool, getMongo } = require('../db');
const { findRelease } = require('../coverMatch');

const router = Router();

// GET /api/recenttracks?limit=10
// Returns the most recently played tracks across all shows, with cover art resolved from MongoDB.
router.get('/', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 10, 50);

    // Step 1: fetch recent tracks from MySQL
    const pool = getPool();
    const [tracks] = await pool.query(
      `SELECT p.artist, p.song, p.album, p.label, p.songstart

        FROM playlist p

        WHERE p.artist IS NOT NULL 
          AND p.artist != '' 
          AND p.artist != '*****' 
          AND p.songstart <= CURRENT_TIMESTAMP

        ORDER BY p.songstart DESC, p.orderkey DESC
        
        LIMIT ?`,
      [limit]
    );

    if (!tracks.length) {
      return res.json([]);
    }

    // Step 2: find each track's release and its cover (../coverMatch.js:
    // the same matching as the site's playlists; no cover unless the album
    // is clearly in the library, never another album by the same artist)
    const db = await getMongo();
    const result = await Promise.all(tracks.map(async (track) => {
      const match = await findRelease(db, { artist: track.artist, album: track.album, song: track.song });
      return { artist: track.artist, song: track.song, album: track.album, label: track.label, songstart: track.songstart, cover_url: match ? match.cover_url : null };
    }));

    res.set('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    res.json(result);
  } catch (err) {
    console.error('recenttracks error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
