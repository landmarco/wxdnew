import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import useStreamSession from "../../hooks/useStreamSession";
import StreamToggle from "./StreamToggle";

const NavPlayer = () => {
    // refs for measuring available ticker width vs text width
    const tickerContainerRef = useRef(null);
    const tickerTextRef = useRef(null);

    // computed scroll distance for ping-pong ticker animation
    const [tickerDistance, setTickerDistance] = useState(0);
    const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

    // live track info, plus lock-screen / car controls for the stream
    const nowPlaying = useStreamSession();

    // only show track info when artist/song/album are all present
    const currentTrack =
        nowPlaying.artist && nowPlaying.song
            ? `${nowPlaying.artist} — ${nowPlaying.song}`
            : "it's a secret... tune in to find out";

    // measure text and container widths so animation distance is exact
    useEffect(() => {
        function measureTicker() {
            const containerWidth = tickerContainerRef.current?.getBoundingClientRect().width || 0;
            const textWidth = tickerTextRef.current?.getBoundingClientRect().width || 0;
            setTickerDistance(Math.ceil(Math.max(textWidth - containerWidth, 0)));
        }

        measureTicker();
        window.addEventListener("resize", measureTicker);
        return () => window.removeEventListener("resize", measureTicker);
    }, [currentTrack, nowPlaying.dj]);

    // check if reduced motion is on...and will disable the ticker if so
    useEffect(() => {
        const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        setPrefersReducedMotion(mediaQuery.matches);

        const handleChange = (event) => {
            setPrefersReducedMotion(event.matches);
        };

        if (mediaQuery.addEventListener) {
            mediaQuery.addEventListener('change', handleChange);
        } else if (mediaQuery.addListener) {
            mediaQuery.addListener(handleChange);
        }

        return () => {
            if (mediaQuery.removeEventListener) {
                mediaQuery.removeEventListener('change', handleChange);
            } else if (mediaQuery.removeListener) {
                mediaQuery.removeListener(handleChange);
            }
        };
    }, []);

    // only animate if text overflows horizontally and motion is not reduced
    const shouldScrollTicker = tickerDistance > 0 && !prefersReducedMotion;

    return (
        <div className="fixed left-0 top-0 z-50 flex h-16 w-full flex-row items-center overflow-hidden border-b-2 border-[#e0ff05] bg-black">
            {/* The whole left box toggles the stream: from the page's left edge,
                across the label and waveform, up to the dividing border. */}
            <StreamToggle className="shrink-0 border-r border-[#e0ff05]" />

            {/* The rest of the bar — all the blank space around the ticker —
                opens the /current page, not just the text. */}
            <Link href="/current" legacyBehavior>
                <a
                    className="group flex h-full min-w-0 flex-1 items-center overflow-hidden cursor-pointer transition-colors duration-150 hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                    aria-label="Open currently playing page"
                    title="Open currently playing page"
                    onClick={(event) => {
                        event.currentTarget.blur();
                    }}
                >
                    <div ref={tickerContainerRef} className="w-full overflow-hidden">
                        <div
                            className={`inline-block whitespace-nowrap ${
                                shouldScrollTicker ? "animate-ticker-pingpong" : ""
                            }`}
                            style={{
                                "--ticker-distance": `${tickerDistance}px`
                            }}
                        >
                            <span
                                ref={tickerTextRef}
                                className="px-4 text-sm font-semibold tracking-widest text-[#e0ff05] group-hover:text-white group-hover:underline group-focus:text-white group-focus:underline md:px-8 md:text-base"
                            >
                                <span className="inline md:hidden">Now: </span>
                                <span className="hidden md:inline">Currently Playing: </span>
                                {currentTrack} &nbsp;&nbsp;&nbsp;&nbsp; DJ ON AIR: {nowPlaying.dj}
                            </span>
                        </div>
                    </div>
                </a>
            </Link>
        </div>
    );
};

export default NavPlayer;
