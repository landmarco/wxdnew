import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MAX_SIZE, MIN_SIZE, STICKERS, clampSize, cutSticker, stickerWidth } from '../../lib/stickers'
import trackPointer from '../../lib/trackPointer'
import StickerArt from './StickerArt'

// The sticker editor, drawn as a sliding-blade paper trimmer. The ruler resizes the
// sticker, the protractor turns it, and the red blade slices off whatever hangs
// over the right edge of the mat.

// Positions in here are fractions of the whole editor. BLADE is the mat's right edge.
const BLADE = 0.68
export const MAT_CENTRE = { x: BLADE / 2, y: 0.42 }

const clamp = (n, min, max) => Math.min(Math.max(n, min), max)

// Keeps a sticker's middle where it can be grabbed: not under the ruler or protractor.
export const clampToMat = ({ x, y }) => ({ x: clamp(x, 0.02, 0.98), y: clamp(y, 0.04, x > BLADE ? 0.5 : 0.84) })

const NUDGE = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] }
const SLICE_MS = 280

const stickerStyle = (sticker, { x, y }, scale) => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
  width: `${stickerWidth(sticker) * scale}%`,
  transform: `translate(-50%, -50%) rotate(${sticker.rot}deg)`,
  filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.4))',
})

export default function StickerTrimmer({
  matRef,
  deckRef,
  sticker,
  position,
  isHeld,
  onPointerDown,
  onMove,
  onPutBack,
  onChange,
  onShred,
}) {
  // The turntable's width over the editor's, so stickers are the same size on both.
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const measure = () => setScale(deckRef.current.offsetWidth / matRef.current.offsetWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(matRef.current)
    return () => observer.disconnect()
  }, [deckRef, matRef])

  const [offcut, setOffcut] = useState(null)

  const cut = (animated) => {
    if (!sticker) return
    const pieces = cutSticker(sticker, (BLADE - position.x) / scale)
    if (!pieces) return
    const { offsetWidth, offsetHeight } = matRef.current
    // Trimming moves a sticker's centre, so move it back to where it was lying.
    const shifted = ([dx, dy]) => ({
      x: position.x + dx * scale,
      y: position.y + (dy * scale * offsetWidth) / offsetHeight,
    })
    if (animated) setOffcut({ sticker: pieces.offcut.sticker, position: shifted(pieces.offcut.shift), key: Date.now() })
    if (!pieces.kept) {
      onShred()
      return
    }
    const { cut: shape, x, y } = pieces.kept.sticker
    onChange({ cut: shape, x, y })
    onMove(shifted(pieces.kept.shift))
  }

  return (
    <div ref={matRef} className="relative min-h-0 flex-1 overflow-clip" style={{ containerType: 'size' }}>
      {/* Mat */}
      <div
        className="absolute bottom-5 left-0 top-0 flex items-center justify-center border border-[#17382a] bg-[#2f6b4f]"
        style={{
          width: `${BLADE * 100}%`,
          backgroundImage:
            'linear-gradient(rgba(224,255,5,0.28) 1px, transparent 1px), linear-gradient(90deg, rgba(224,255,5,0.28) 1px, transparent 1px)',
          backgroundSize: '12px 12px',
        }}
      >
        {!sticker && (
          <p className="bg-[#2f6b4f] px-1 text-center leading-tight text-[#e0ff05]">drag a sticker here from the turntable</p>
        )}
      </div>

      {sticker && (
        <button
          type="button"
          aria-label={`${STICKERS[sticker.kind].label} sticker. Arrow keys slide it on the mat, Enter puts it back on the turntable.`}
          title="drag me around the mat, or back to the turntable"
          onPointerDown={onPointerDown}
          // Only from the keyboard: a stray click while lining up a cut shouldn't end it.
          onClick={(e) => e.detail === 0 && onPutBack()}
          onKeyDown={(e) => {
            if (!NUDGE[e.key]) return
            e.preventDefault()
            onMove({ x: position.x + NUDGE[e.key][0], y: position.y + NUDGE[e.key][1] })
          }}
          className={`pointer-events-none absolute cursor-grab touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${isHeld ? 'opacity-0' : ''}`}
          style={stickerStyle(sticker, position, scale)}
        >
          <StickerArt sticker={sticker} />
        </button>
      )}
      {offcut && (
        <div
          key={offcut.key}
          onAnimationEnd={() => setOffcut(null)}
          className="sticker-offcut pointer-events-none absolute [&_*]:pointer-events-none"
          style={stickerStyle(offcut.sticker, offcut.position, scale)}
        >
          <StickerArt sticker={offcut.sticker} />
        </div>
      )}

      {sticker && (
        <span className="pointer-events-none absolute left-px top-px bg-[#2f6b4f] px-1 text-[10px] leading-tight text-[#e0ff05]">
          {Math.round(clampSize(sticker.size ?? 1) * 100)}% {sticker.rot}°
        </span>
      )}

      <Blade onSlice={cut} />

      {/* Ruler */}
      <input
        type="range"
        min={MIN_SIZE * 100}
        max={MAX_SIZE * 100}
        value={Math.round(clampSize(sticker?.size ?? 1) * 100)}
        disabled={!sticker}
        aria-label="Sticker size"
        aria-valuetext={`${Math.round(clampSize(sticker?.size ?? 1) * 100)}%`}
        title="slide to resize"
        onChange={(e) => onChange({ size: Number(e.target.value) / 100 })}
        className="sticker-ruler absolute bottom-0 left-0 h-4"
        style={{ width: `${BLADE * 100}%` }}
      />

      <Protractor rot={sticker?.rot ?? 0} disabled={!sticker} onTurn={(rot) => onChange({ rot })} />
    </div>
  )
}

// A clear rail along the mat's edge, with a red carriage that runs down it and back.
function Blade({ onSlice }) {
  const carriageRef = useRef(null)
  const timerRef = useRef(null)
  // The cut lands partway through the animation; use whatever's on the mat by then.
  const onSliceRef = useRef(onSlice)
  useEffect(() => {
    onSliceRef.current = onSlice
  })
  useEffect(() => () => clearTimeout(timerRef.current), [])

  const slice = () => {
    if (timerRef.current) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onSlice(false)
      return
    }
    carriageRef.current.animate(
      [{ top: '0%' }, { top: 'calc(100% - 1.75rem)', offset: 0.45 }, { top: 'calc(100% - 1.75rem)', offset: 0.6 }, { top: '0%' }],
      { duration: SLICE_MS / 0.45, easing: 'ease-in-out' }
    )
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      onSliceRef.current(true)
    }, SLICE_MS)
  }

  return (
    <div
      className="pointer-events-none absolute bottom-5 top-0 w-2 -translate-x-px border border-[#6d737a] bg-gradient-to-r from-white/80 via-white/30 to-white/60"
      style={{ left: `${BLADE * 100}%` }}
    >
      <button
        ref={carriageRef}
        type="button"
        aria-label="Slice off the part of the sticker past the edge of the mat"
        title="slice off whatever hangs over the edge"
        onClick={slice}
        // The invisible ::before gives fingers a bigger target.
        className="pointer-events-auto absolute left-1/2 top-0 h-7 w-5 -translate-x-1/2 touch-manipulation before:absolute before:-inset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      >
        <svg viewBox="0 0 20 28" className="block h-full w-full" aria-hidden="true">
          <path d="M6 20h7l-6 8z" fill="#dfe4e8" stroke="#4b5056" strokeWidth="0.8" />
          <rect x="0.5" y="0.5" width="19" height="21" rx="4" fill="#d81f3f" stroke="#5e0a1b" />
          <rect x="3" y="2.5" width="14" height="4" rx="2" fill="#ff7088" opacity="0.8" />
          <path d="M5 10h10M5 13h10M5 16h10" stroke="#8f1029" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}

const normalise = (degrees) => ((((Math.round(degrees) + 180) % 360) + 360) % 360) - 180
const TURN_KEYS = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }
const TICKS = Array.from({ length: 36 }, (_, i) => i * 10)

// A clear round protractor that spins with the sticker.
function Protractor({ rot, disabled, onTurn }) {
  const ref = useRef(null)
  const stopRef = useRef(null)
  useEffect(() => () => stopRef.current?.(), [])

  const pointerAngle = (e) => {
    const r = ref.current.getBoundingClientRect()
    return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI
  }
  const startTurn = (e) => {
    if (disabled || e.button !== 0 || stopRef.current) return
    // Turn from wherever it was grabbed, without a jump.
    const offset = pointerAngle(e) - rot
    stopRef.current = trackPointer(e.pointerId, {
      onMove: (ev) => onTurn(normalise(pointerAngle(ev) - offset)),
      onEnd: () => {
        stopRef.current = null
      },
    })
  }

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Sticker rotation"
      aria-disabled={disabled}
      aria-valuemin={-180}
      aria-valuemax={180}
      aria-valuenow={rot}
      aria-valuetext={`${rot} degrees`}
      title="spin to rotate"
      onPointerDown={startTurn}
      onKeyDown={(e) => {
        if (disabled || !TURN_KEYS[e.key]) return
        e.preventDefault()
        onTurn(normalise(rot + TURN_KEYS[e.key]))
      }}
      className={`absolute bottom-0 right-0 aspect-square touch-none select-none rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${disabled ? 'opacity-60' : 'cursor-grab active:cursor-grabbing'}`}
      style={{ width: 'min(29cqw, 46cqh)' }}
    >
      <svg viewBox="-100 -100 200 200" className="block h-full w-full" style={{ transform: `rotate(${rot}deg)` }} aria-hidden="true">
        {/* A ring of clear plastic with two half-moon windows */}
        <path
          fillRule="evenodd"
          d="M-98 0a98 98 0 1 0 196 0a98 98 0 1 0-196 0zM-42-7a42 42 0 0 1 84 0zM-42 7a42 42 0 0 0 84 0z"
          fill="rgba(214,240,255,0.72)"
          stroke="#1f3d55"
          strokeWidth="3"
        />
        {TICKS.map((a) => (
          <path key={a} d={`M0-96V${a % 30 ? -84 : -76}`} stroke="#1f3d55" strokeWidth={a % 30 ? 2 : 4} transform={`rotate(${a})`} />
        ))}
        {[90, 180, 270].map((a) => (
          <text key={a} y="-50" textAnchor="middle" fontSize="24" fontWeight="bold" fill="#1f3d55" transform={`rotate(${a})`}>
            {a}
          </text>
        ))}
        {/* Zero mark: points up when the sticker's straight */}
        <path d="M0-97-13-62h26z" fill="#d81f3f" />
      </svg>
    </div>
  )
}
