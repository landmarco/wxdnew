import { useEffect, useState } from "react";
import { useAudio } from "../components/AudioContext";
import { subscribeNowPlaying, setStreamHold } from "../lib/nowPlaying";
import getCovers from "../lib/getCovers";
import cardinalsFallback from "../images/cardinals.jpg";

// Lock-screen / Android Auto artwork. When false, always use the cardinals cover
// (matching the Recently Played iPod widget's fallback). Flip to true to use each
// track's real cover art (fetched below) and fall back to cardinals when none.
const USE_REAL_COVER_ART = false;

// Ties the stream to the rest of the device: follows the live now-playing data,
// publishes it to the OS (lock screen, car display), and routes the OS's
// play/pause controls back into our player. Whatever owns playback in a window
// calls this exactly once: NavPlayer on the site, pages/player in the pop-out.
//
// Returns the current { artist, song, album, dj }.
export default function useStreamSession() {
    const { isPlaying, togglePlayPause } = useAudio();

    const [nowPlaying, setNowPlaying] = useState({
        artist: null,
        song: null,
        album: null,
        dj: "mystery dj"
    });

    // Cover art for the currently playing track, used for lock-screen / car
    // metadata. Only populated when USE_REAL_COVER_ART is on; otherwise we always
    // show the cardinals fallback below.
    const [nowPlayingCover, setNowPlayingCover] = useState(null);

    // Subscribe to live now-playing updates. This prefers the server's SSE
    // stream (api.wxdu.art / api.wxdu.org), which pushes only when the track or
    // show changes, and transparently falls back to polling if the stream is
    // unavailable. The old /api/now-playing Next route doesn't exist in the
    // static export, so this goes straight to the external API.
    useEffect(() => {
        const unsubscribe = subscribeNowPlaying((data) => {
            setNowPlaying({
                artist: data.artist,
                song: data.song,
                album: data.album,
                dj: data.dj
            });
        });
        return unsubscribe;
    }, []);

    // While the stream is actually playing, keep the now-playing connection alive
    // even with the tab hidden: it feeds navigator.mediaSession below, so dropping
    // it would freeze the lock-screen / car display mid-listen. When playback
    // stops, an idle hidden tab is free to release it again.
    useEffect(() => {
        setStreamHold(isPlaying);
        return () => setStreamHold(false);
    }, [isPlaying]);

    // Look up the current track's cover art (by artist + album) for the OS media
    // metadata. Gated behind USE_REAL_COVER_ART so we don't even hit the API
    // while the cardinals image is forced on.
    useEffect(() => {
        if (!USE_REAL_COVER_ART) return;
        if (!nowPlaying.artist || !nowPlaying.album) {
            setNowPlayingCover(null);
            return;
        }
        let cancelled = false;
        getCovers(nowPlaying.artist, nowPlaying.song || null, nowPlaying.album, "medium").then((url) => {
            if (!cancelled) setNowPlayingCover(url || null);
        });
        return () => {
            cancelled = true;
        };
    }, [nowPlaying.artist, nowPlaying.song, nowPlaying.album]);

    // Publish now-playing metadata to the OS (lock screen, Android Auto, etc.).
    // Artwork is the track's real cover when enabled and found, otherwise the
    // cardinals image — resolved to an absolute URL, which some platforms require.
    useEffect(() => {
        if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;

        const cover = USE_REAL_COVER_ART && nowPlayingCover ? nowPlayingCover : cardinalsFallback.src;
        const artworkUrl =
            cover.startsWith("http") || typeof window === "undefined"
                ? cover
                : window.location.origin + cover;

        navigator.mediaSession.metadata = new MediaMetadata({
            title: nowPlaying.song || "WXDU 88.7 FM",
            artist: nowPlaying.artist || "WXDU",
            album: nowPlaying.album || "Durham, NC",
            artwork: [
                { src: artworkUrl, sizes: "512x512", type: "image/jpeg" },
            ],
        });
    }, [nowPlaying.song, nowPlaying.artist, nowPlaying.album, nowPlayingCover]);

    // Keep the OS playback state in sync and route its play/pause controls back
    // into our single stream toggle.
    useEffect(() => {
        if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;

        navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";

        const onPlay = () => {
            if (!isPlaying) togglePlayPause();
        };
        const onPause = () => {
            if (isPlaying) togglePlayPause();
        };

        const setHandler = (action, handler) => {
            try {
                navigator.mediaSession.setActionHandler(action, handler);
            } catch {
                // some platforms don't support every action — ignore
            }
        };

        setHandler("play", onPlay);
        setHandler("pause", onPause);
        setHandler("stop", onPause);

        return () => {
            setHandler("play", null);
            setHandler("pause", null);
            setHandler("stop", null);
        };
    }, [isPlaying, togglePlayPause]);

    return nowPlaying;
}
