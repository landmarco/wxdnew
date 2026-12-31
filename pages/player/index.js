// Standalone pop-out player, on the 320 kbps stream: the header bar's play/status
// button, the Now Playing card and the vinyl widget. Opened by PopOutPlayerLink.
// `standalone` below tells _app.js to leave off the site chrome and start the
// audio provider in high quality.

import { useEffect, useRef } from 'react'
import Head from 'next/head'
import StreamToggle from '@/components/audioplayers/StreamToggle'
import NowPlayingHeader from '@/components/listenpage/NowPlayingHeader'
import VinylPlayer from '@/components/homepage/VinylPlayer'
import MobileVinylPlayer from '@/components/homepage/MobileVinylPlayer'
import { useAudio } from '@/components/AudioContext'
import useCurrentPlaylist from '@/hooks/useCurrentPlaylist'
import useStreamSession from '@/hooks/useStreamSession'

// Scales the inner element to fill the outer one without overflowing it, so the
// player never scrolls whatever the window size or the length of a track title.
function useFitToWindow() {
    const outerRef = useRef(null)
    const innerRef = useRef(null)
    useEffect(() => {
        const outer = outerRef.current
        const inner = innerRef.current
        const fit = () => {
            // offsetWidth/Height ignore the transform, so this can't feed back.
            const scale = Math.min(
                outer.clientWidth / inner.offsetWidth,
                outer.clientHeight / inner.offsetHeight
            )
            inner.style.transform = `scale(${scale})`
        }
        fit()
        const observer = new ResizeObserver(fit)
        observer.observe(outer)
        observer.observe(inner)
        return () => observer.disconnect()
    }, [])
    return { outerRef, innerRef }
}

export default function Player() {
    const { togglePlayPause } = useAudio()
    const { currentPlaylist } = useCurrentPlaylist()
    const { outerRef, innerRef } = useFitToWindow()
    useStreamSession()

    // Start playing on open, like the old site's pop-out. If the browser's
    // autoplay policy refuses, the widget just shows its play button.
    const startedRef = useRef(false)
    useEffect(() => {
        if (startedRef.current) return
        startedRef.current = true
        togglePlayPause()
    }, [togglePlayPause])

    // Three layouts, by window shape (the player-* variants in tailwind.config.js):
    //   wide (the pop-up)   play button and Now Playing left of the vinyl
    //   in between          everything stacked, wide vinyl widget
    //   tall (phones)       everything stacked, tall vinyl widget
    // overflow-clip rather than -hidden: focusing a cropped button would scroll the latter.
    return (
        <main ref={outerRef} className="fixed inset-0 flex items-center justify-center overflow-clip bg-black font-courierprime text-white">
            <Head>
                <title>WXDU 88.7 FM player</title>
                <meta name="robots" content="noindex" />
            </Head>
            <div
                ref={innerRef}
                className="flex w-screen max-w-[35rem] shrink-0 flex-col items-center gap-1 player-wide:max-w-[64rem] player-wide:flex-row"
            >
                <div className="w-full player-tall:w-[92%] player-wide:w-[38%]">
                    <div className="mb-1 h-16 overflow-hidden border-b-2 border-[#e0ff05]">
                        <StreamToggle full className="w-full justify-center" />
                    </div>
                    <NowPlayingHeader currentPlaylist={currentPlaylist} standalone />
                </div>
                {/* The wide widget's box has empty space around what it draws
                    (about an eighth top and bottom, 3% on the right). Crop it. */}
                <div className="w-full overflow-clip player-tall:hidden player-wide:w-[62%]">
                    <div className="-mb-[6.65%] -mt-[6.75%] w-[103%]">
                        <VinylPlayer />
                    </div>
                </div>
                {/* Same for the tall one, which is only empty at the top. */}
                <div className="hidden w-full overflow-clip player-tall:block">
                    <div className="-mt-[8.6%]">
                        <MobileVinylPlayer />
                    </div>
                </div>
            </div>
        </main>
    )
}

Player.standalone = true
