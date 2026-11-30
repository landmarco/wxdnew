-- Schema + least-privilege user for stream Shazam recognition.
-- Run once on the MySQL server as an admin user. The iMac recognizer posts
-- matches to /api/shazam, which writes here via the dedicated wxdu_shazam user;
-- /api/shazam and /api/shazam/latest read them back through the same user.
-- Adrenalin's playlist entry page reads the 5 most recent captures directly
-- (see the ALTER note at the bottom if your table predates the `source` column).
-- Set the matching SHAZAM_DB_* values in api/.env (see api/.env.example).
--
-- This table lives in the existing plmanager DB (so adrenalin reads it with its
-- own connection). It is utf8mb4 even though the legacy plmanager tables are
-- latin1 -- charset is per-table in MySQL, so a utf8mb4 table coexists fine and
-- stores Shazam's UTF-8 metadata losslessly.

CREATE TABLE IF NOT EXISTS plmanager.shazamplaying (
  id      INT AUTO_INCREMENT PRIMARY KEY,
  created TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  artist  VARCHAR(255) NOT NULL DEFAULT '',
  song    VARCHAR(255) NOT NULL DEFAULT '',
  album   VARCHAR(255) NOT NULL DEFAULT '',
  label   VARCHAR(255) NOT NULL DEFAULT '',
  -- Which recognizer produced this row: 'shazamio' or 'songrec'. In "both"
  -- mode the two engines each post their own row for the same capture, so one
  -- song can appear twice -- the same artist/song seconds apart. Adrenalin
  -- merges those into a single button and labels it "both".
  source  VARCHAR(20)  NOT NULL DEFAULT 'shazamio'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Supports the ?since= incremental fetch on GET /api/shazam. The newest-first
-- dump and /latest both order by the PRIMARY KEY, so they need no extra index.
CREATE INDEX idx_shazamplaying_created ON plmanager.shazamplaying (created);

-- Makes "how many hits did each engine get" cheap. The table is small, so this
-- is optional, but it costs almost nothing to keep.
CREATE INDEX idx_shazamplaying_source ON plmanager.shazamplaying (source);

-- Replace <strong_password> with a real secret (and use the same value in api/.env).
CREATE USER 'wxdu_shazam'@'localhost' IDENTIFIED BY '<strong_password>';
-- Least privilege: one table, and only the two verbs the API actually uses.
-- SELECT is required by the read endpoints (GET /api/shazam, /api/shazam/latest);
-- INSERT by the ingest endpoint. No UPDATE/DELETE -- the table is an append-only
-- log, so a compromise of this path cannot rewrite history.
GRANT SELECT, INSERT ON plmanager.shazamplaying TO 'wxdu_shazam'@'localhost';
FLUSH PRIVILEGES;

-- If the wxdu_shazam user already exists from an earlier INSERT-only setup,
-- CREATE USER above will fail -- just add the read privilege instead:
--   GRANT SELECT ON plmanager.shazamplaying TO 'wxdu_shazam'@'localhost';
--   FLUSH PRIVILEGES;

-- The adrenalin reader connects as wxdu_pl. If that user has database-level
-- privileges on plmanager (typical), it can already SELECT the new table. If it
-- was granted per-table, add:
--   GRANT SELECT ON plmanager.shazamplaying TO 'wxdu_pl'@'localhost';

-- ---------------------------------------------------------------------------
-- MIGRATING AN EXISTING TABLE
-- ---------------------------------------------------------------------------
-- The CREATE TABLE above is a no-op when the table already exists, so a table
-- created before the SongRec comparison needs this ALTER once instead. It is
-- NOT part of the fresh-install path above: running it after CREATE TABLE would
-- fail with "Duplicate column name".
--
--   ALTER TABLE plmanager.shazamplaying
--     ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'shazamio' AFTER label,
--     ADD INDEX idx_shazamplaying_source (source);
--
-- The DEFAULT backfills existing rows to 'shazamio', which is correct: every row
-- written before this change came from the shazamio recognizer. The column is
-- VARCHAR rather than ENUM so adding another engine later needs no ALTER.
--
-- The wxdu_shazam grants do not change: SELECT and INSERT already cover the new
-- column.
