// Finds the album cover for a playlist entry (artist + album, and the song
// when known), from the station's library via the public WXDU API.
//
// /api/releases/cover-match does the matching server-side (normalized
// titles, compilations filed under "Various Artists", no cover unless the
// album is clearly in the library; see api/coverMatch.js). Results are cached
// per page load, since the same albums come up again and again.
//
// size: 'small' (300 px, for thumbnails), 'medium' (600 px) or null for the
// original file. Never throws: callers can fall back with
// (await getCovers(...)) || FILLER_IMAGE.
import { apiFetch, getApiBase } from "./api";

const cache = new Map();

export default async function getCovers(artist, song, album, size = "small") {
    if (!artist || !album) return null;

    const key = [artist, album, song || "", size || ""].join("||");
    if (cache.has(key)) return cache.get(key);

    try {
        const params = new URLSearchParams({ artist, album });
        if (song) params.set("song", song);
        const match = await apiFetch(`/api/releases/cover-match?${params}`);
        const coverUrl = match?.cover_url; // e.g. "/api/releases/<id>/cover"
        const resolved = coverUrl ? `${getApiBase()}${coverUrl}${size ? `?size=${size}` : ""}` : null;
        cache.set(key, resolved);
        return resolved;
    } catch (e) {
        // network failures, non-2xx (apiFetch throws), or parse errors: no
        // cover, and not cached, so a later call can retry
        console.error("[getCovers]", e);
        return null;
    }
}
