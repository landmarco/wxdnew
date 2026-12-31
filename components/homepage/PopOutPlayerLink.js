import { useAudio } from '../AudioContext'

const PLAYER_URL = '/player/'

// Opens the standalone player (pages/player) in its own small window and stops
// this page's stream, since the pop-out starts its own.
export default function PopOutPlayerLink({ className = '' }) {
  const { pausePlayback } = useAudio()

  const popOut = (e) => {
    // Leave ctrl/cmd/shift-click to the browser.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    pausePlayback()
    // Sized to the player's side-by-side layout (see pages/player). The window name is
    // reused, so a second click doesn't open a second player.
    const popup = window.open(PLAYER_URL, 'wxdu-player', 'popup=yes,width=1000,height=256')
    // Blocked: fall through to the plain link, which opens a tab.
    if (popup) {
      e.preventDefault()
      popup.focus()
    }
  }

  return (
    <div className={`relative z-10 text-center ${className}`}>
      <a
        href={PLAYER_URL}
        target="_blank"
        rel="noreferrer"
        onClick={popOut}
        className="bitcount inline-flex items-center gap-2.5 border-2 border-[#e0ff05] bg-black px-4 py-1.5 text-base uppercase tracking-widest text-[#e0ff05] shadow-[4px_4px_0_0_#e5254b] transition-all duration-100 hover:bg-[#e0ff05] hover:text-black focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 active:translate-x-1 active:translate-y-1 active:shadow-none"
      >
        pop out player
        {/* A window with a smaller one lifting out of its top right corner */}
        <svg viewBox="0 0 24 20" className="h-[1.1em] w-auto" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M9 5H1v14h18v-6" />
          <path d="M11 1h12v9H11z" fill="currentColor" />
        </svg>
      </a>
    </div>
  )
}
