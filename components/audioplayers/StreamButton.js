import React from 'react'
import { FaPlay, FaPause } from 'react-icons/fa'
import { useAudio } from '../AudioContext'

const StreamButton = ({ textClass = 'text-[3vw] lg:text-[15px]' }) => {
    const { isPlaying, togglePlayPause } = useAudio()

    return (
        <button
            onClick={(e) => {
                e.stopPropagation()
                togglePlayPause()
            }}
            className={`flex w-full items-center justify-center gap-2 rounded-lg bg-red-700 hover:bg-red-600 py-[3%] font-courierprime text-[#white] transition-opacity hover:opacity-80 ${textClass}`}>
                {isPlaying ? <FaPause size={18} className="text-white" /> : <FaPlay size={18} className="text-white pl-0.5" />}
                {isPlaying ? 'pause' : 'stream here'}
        </button>
    )
}

export default StreamButton