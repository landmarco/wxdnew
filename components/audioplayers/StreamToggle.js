import { FaPause, FaPlay } from "react-icons/fa";
import { useAudio } from "../AudioContext";
import Emerald from "../Emerald";

// Play/pause button with the stream's live status ("Lichenizing",
// "Reconnecting", ...): the left side of the header bar, and the top of the
// pop-out player.
//
// Below the lg breakpoint it drops the waveform and shows status in the label
// instead. `full` keeps the waveform version at every size, for the pop-out.
export default function StreamToggle({ full = false, className = "" }) {
    const { isPlaying, isStalled, isRejoining, isPreloading, qualitySwitch, togglePlayPause, isHighQuality } = useAudio();
    const compactOnly = full ? "hidden" : "lg:hidden";

    // The status label that rides over the oscillation on desktop. Priority: a
    // deliberate quality switch, then a mid-play stall/rejoin, then the initial
    // cold-connect warm-up. Null when the stream is simply playing or paused.
    const overlayText = qualitySwitch
        ? (qualitySwitch === "toHigh" ? "My Emerald!" : "Relinquishing")
        : isStalled || isRejoining
        ? (isRejoining ? "Rejoining" : "Reconnecting")
        : isPreloading && !isStalled
        ? "Lichenizing"
        : null;

    // On mobile there's no oscillation, so the same label temporarily replaces the
    // "Stream Here" text instead — except the initial "Lichenizing" warm-up, which
    // is intentionally silent on mobile.
    const mobileOverlay = overlayText && overlayText !== "Lichenizing" ? overlayText : null;
    const mobileLabel = mobileOverlay || "Stream Here";

    return (
        <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause stream' : 'Play stream'}
            title={isPlaying ? 'Pause stream' : 'Play stream'}
            className={`group flex h-full flex-row items-center gap-2 px-4 transition-colors duration-150 hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${className}`}
        >
            <span className="relative text-[#e0ff05] group-hover:text-yellow-200">
                {isPlaying ? <FaPause size={18} /> : <FaPlay size={18} />}
                {/* Mobile/tablet warm-up indicator: a mossy green ring that
                    creeps round the icon while the stream buffers. Stall/rejoin/
                    quality-switch states surface as the label text on mobile (see
                    below), so they don't need a ring; the cold-connect warm-up is
                    silent on mobile except for this subtle ring. */}
                {isPreloading && !isStalled && (
                    <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute -inset-2 animate-spin rounded-full border-2 border-dashed border-[#6b8e23] ${compactOnly}`}
                        style={{ animationDuration: "3s" }}
                    />
                )}
            </span>

            {/* Desktop: a fixed "Stream Here" label; the oscillation and its
                overlay/emerald sit to the right of it. */}
            <span className={`bitcount whitespace-nowrap text-base uppercase tracking-widest text-[#e0ff05] ${full ? "" : "hidden lg:inline"}`}>
                Stream Here
            </span>

            {/* Mobile: the label doubles as the status readout. Any overlay text
                that rides over the desktop oscillation temporarily replaces
                "Stream Here" here instead (styled like the desktop overlay), and
                the HQ emerald glows behind it — mirroring the desktop emerald
                behind the oscillation. */}
            <span className={`relative items-center ${full ? "hidden" : "flex lg:hidden"}`}>
                {isHighQuality && (
                    <span className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
                        <Emerald size={60} animated={isPlaying} />
                    </span>
                )}
                <span
                    className={`bitcount relative z-10 whitespace-nowrap uppercase text-[#e0ff05] ${
                        mobileOverlay
                            ? "animate-pulse text-xl tracking-tight"
                            : "text-base tracking-widest"
                    }`}
                    style={mobileOverlay ? { textShadow: "0 0 6px #000, 0 0 6px #000" } : undefined}
                >
                    {mobileLabel}
                </span>
            </span>

            <span className={`relative items-center ${full ? "flex min-w-0" : "hidden shrink-0 lg:flex"}`}>
                {isHighQuality && (
                    <span className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
                        <Emerald size={60} animated={isPlaying} />
                    </span>
                )}
                {/* Animated GIF with fixed dimensions; next/image can't optimize
                    GIFs and images are unoptimized in next.config anyway. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={isPlaying ? "/soundwaves.gif" : "/staticsoundwave.gif"}
                    alt=""
                    aria-hidden="true"
                    className="relative z-10"
                    style={{ height: "75px", width: "175px", objectFit: "cover" }}
                />

                {/* A single status label rides over the oscillation: "MY EMERALD!"
                    / "RELINQUISHING" during a quality switch, "RECONNECTING" /
                    "REJOINING" for a mid-play stall or catch-up, "LICHENIZING" for
                    the cold-connect warm-up (see overlayText for the priority). */}
                {overlayText && (
                    <span className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-1">
                        <span
                            className="bitcount animate-pulse whitespace-nowrap text-xl uppercase tracking-tight text-[#e0ff05]"
                            style={{ textShadow: "0 0 6px #000, 0 0 6px #000" }}
                        >
                            {overlayText}
                        </span>
                    </span>
                )}
            </span>
        </button>
    );
}
