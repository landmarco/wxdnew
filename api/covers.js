// Where a release's cover art lives, in one place for every route.
//
// 1. Art from the release's digital upload (beachyhead's public/media/
//    <dirname>, listed in downloads.nonaudio). It came from the label or
//    artist, so it wins.
// 2. Otherwise the Discogs cover beachyhead downloaded into public/images
//    (named <release id>.jpg; older ones keep Discogs-style names until
//    beachyhead's `scripts/covers.js rename` runs). Only ~7% of releases
//    have an upload, so this is where most covers come from.

const fs = require('fs');
const path = require('path');

const MEDIA_BASE = process.env.COVER_MEDIA_BASE || '/mnt/md1/music-database/public/media';
const IMAGES_BASE = process.env.COVER_IMAGES_BASE || '/mnt/md1/music-database/public/images';

// Smaller than any real cover. beachyhead's old downloader left thousands
// of empty or tiny files in public/images; those must not count as covers.
const MIN_BYTES = 1024;

function pickCoverFile(nonaudio) {
  if (!Array.isArray(nonaudio)) return null;
  const jpgs = nonaudio.filter((f) => /\.jpe?g$/i.test(f));
  const namedCover = jpgs.find((f) => /cover/i.test(f) && f !== 'embeddedcover.jpg');
  if (namedCover) return namedCover;
  if (jpgs.includes('embeddedcover.jpg')) return 'embeddedcover.jpg';
  return jpgs[0] ?? null;
}

function isImage(head) {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return true; // JPEG
  if (head.slice(0, 4).toString('latin1') === '\x89PNG') return true;
  if (head.slice(0, 4).toString('latin1') === 'GIF8') return true;
  if (head.slice(0, 4).toString('latin1') === 'RIFF' && head.slice(8, 12).toString('latin1') === 'WEBP') return true;
  return false;
}

// The release's downloaded Discogs cover, if it's a real image on disk.
// Returns { file, mtimeMs } or null.
function discogsCover(release) {
  if (!release || !release.cover) return null;
  const file = path.basename(String(release.cover)); // no directory traversal
  const full = path.join(IMAGES_BASE, file);
  let fd;
  try {
    const st = fs.statSync(full);
    if (!st.isFile() || st.size < MIN_BYTES) return null;
    fd = fs.openSync(full, 'r');
    const head = Buffer.alloc(12);
    fs.readSync(fd, head, 0, 12, 0);
    return isImage(head) ? { file, mtimeMs: Math.round(st.mtimeMs) } : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Where to read a release's cover from, or null if it has none.
// `downloads` is the release's downloads doc (needs nonaudio and dirname).
// Returns { source: 'upload' | 'discogs', dir, file, cacheKey }.
function resolveCover(release, downloads) {
  const uploadFile = downloads && downloads.dirname ? pickCoverFile(downloads.nonaudio) : null;
  if (uploadFile) {
    return {
      source: 'upload',
      dir: path.join(MEDIA_BASE, downloads.dirname),
      file: path.basename(uploadFile),
      cacheKey: downloads.dirname,
    };
  }
  const d = discogsCover(release);
  if (d) {
    // mtime in the key, so a re-downloaded cover isn't served from a stale resize
    return { source: 'discogs', dir: IMAGES_BASE, file: d.file, cacheKey: `discogs-${d.file}-${d.mtimeMs}` };
  }
  return null;
}

// The public URL for a release's cover, or null.
function coverUrl(release, downloads) {
  return resolveCover(release, downloads) ? `/api/releases/${release._id}/cover` : null;
}

module.exports = { MEDIA_BASE, IMAGES_BASE, MIN_BYTES, pickCoverFile, discogsCover, resolveCover, coverUrl };
