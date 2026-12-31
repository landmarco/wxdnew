// This is the listen page.

import Link from 'next/link'
import useCurrentPlaylist from '@/hooks/useCurrentPlaylist'
import NowPlayingHeader from "@/components/listenpage/NowPlayingHeader";
import NowPlayingListenPage from "@/components/listenpage/NowPlayingListenPage";
import StreamButton from "@/components/audioplayers/StreamButton";
import LastPlayed from '@/components/listenpage/LastPlayed'
import TodayShows from '@/components/listenpage/TodayShows'
import VinylPlayer from "@/components/homepage/VinylPlayer";
import MobileVinylPlayer from "@/components/homepage/MobileVinylPlayer";
import PopOutPlayerLink from "@/components/homepage/PopOutPlayerLink";
import { useAudio } from "@/components/AudioContext";
import TwitchTakeover from "@/components/homepage/TwitchTakeover";

export default function Listen() {

    const { currentPlaylist, loading } = useCurrentPlaylist();
    const { isPlaying, isHighQuality, setHighQuality, rejoinLive } = useAudio();

    return(
        <div className="min-h-screen text-white pb-2">
            {/* Renders nothing unless we're actually livestreaming. Above the
                vinyl player because it's the same "what's on right now" question
                the rest of this page answers. */}
            <TwitchTakeover />

            <div className="flex flex-col items-center gap-4 px-4 pt-4 pb-6">
                {/* Desktop: current show info sits to the left of the vinyl player.
                    max-w-7xl (was 5xl) makes the vinyl widget ~25% larger. */}
                <div className="hidden w-full max-w-7xl lg:flex lg:items-stretch lg:gap-8">
                    <div className="w-1/3 min-w-0">
                        <NowPlayingListenPage currentPlaylist={currentPlaylist} />
                    </div>
                    <div className="w-2/3">
                        <VinylPlayer />
                        <PopOutPlayerLink className="-mt-[4%]" />
                    </div>
                </div>
                {/* Mobile: current show info stacked above the vinyl player.
                    max-w-[35rem] (was md/28rem) makes the vinyl widget ~25% larger. */}
                <div className="w-full max-w-[35rem] lg:hidden">
                    <NowPlayingHeader currentPlaylist={currentPlaylist} />
                    <div className="mt-4">
                        <MobileVinylPlayer />
                        <PopOutPlayerLink className="mt-4" />
                    </div>
                </div>
            </div>

            <div className="mt-10 flex justify-center">
                <button
                    type="button"
                    onClick={rejoinLive}
                    disabled={!isPlaying}
                    title={isPlaying ? "Resync to the live stream" : "Start the stream to resync"}
                    className="font-courierprime rounded border border-orange-500/60 px-4 py-2 text-sm text-orange-300 transition-colors hover:bg-orange-500/10 hover:text-orange-200 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-orange-300"
                >
                    Resync to the live stream
                </button>
            </div>



            {/* Quality toggle. Rather than disappearing after upgrading, the button
                flips to offer the reverse switch: 320 -> emerald styling, 192 ->
                muted slate. Both go through setHighQuality, which keeps audio
                flowing during the crossover (and starts it if stopped). */}
            <div className="mt-10 flex justify-center pb-6">
                {isHighQuality ? (
                    <button
                        type="button"
                        onClick={() => setHighQuality(false, { startIfStopped: true })}
                        className="font-courierprime rounded border border-slate-400/60 px-4 py-2 text-sm text-slate-300 transition-colors hover:bg-slate-400/10 hover:text-slate-100"
                    >
                        Gimme the 192 kbps stream
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => setHighQuality(true, { startIfStopped: true })}
                        className="font-courierprime rounded border border-emerald-500/60 px-4 py-2 text-sm text-emerald-300 transition-colors hover:bg-emerald-500/10 hover:text-emerald-200"
                    >
                        Gimme the 320 kbps stream
                    </button>
                )}
            </div>

            <div className="grid w-full grid-cols-1 gap-8 px-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<div className="h-auto min-w-0 p-4">
					<LastPlayed currentPlaylist={currentPlaylist} />
				</div>
				<div className="flex h-auto justify-center p-4 md:border-l md:border-gray-700 md:pl-8">
					<TodayShows />
				</div>
			</div>
            
        </div>
    )
}
