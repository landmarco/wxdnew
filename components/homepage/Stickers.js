/* eslint-disable @next/next/no-img-element -- sized by percentage, like the
   turntable layers they sit among; images are unoptimized in next.config anyway. */
import { useEffect, useRef, useState } from 'react'
import {
  STICKERS,
  findSpot,
  isHidden,
  isOnDeck,
  loadMask,
  nudge,
  placeSticker,
  removeSticker,
  resetStickers,
  slideOut,
  stickerWidth,
  updateSticker,
  useStickers,
} from '../../lib/stickers'
import trackPointer from '../../lib/trackPointer'
import StickerArt from './StickerArt'
import StickerTrimmer, { MAT_CENTRE, clampToMat } from './StickerTrimmer'

// Movable stickers for the vinyl widgets. They sit under the record but are
// handled above everything, so it's two components sharing one board:
//
//   const board = useStickerBoard()
//   <StickerDeck board={board} />    before the record in the markup
//   <StickerTools board={board} />   last: sticker in hand, box, editor
//
// Stickers can hang over the turntable's edge, where they're cut off from view.
// Dropping one more than half way over, or completely out of sight, peels it.

// Pointer travel (px) before a press counts as a drag rather than a click.
const DRAG_THRESHOLD = 4
const NUDGE = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }

const newSticker = (kind) => ({
  id: `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  kind,
  rot: Math.round(Math.random() * 30 - 15),
})

// Letting go of a drag can fire a click on whatever's underneath, or on the
// sticker itself. Swallow it.
function suppressNextClick() {
  const swallow = (e) => e.stopPropagation()
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
}

const contains = (el, ev) => {
  if (!el) return false
  const r = el.getBoundingClientRect()
  return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom
}

export function useStickerBoard() {
  const placed = useStickers()
  const [view, setView] = useState(null) // null (closed), 'box' or 'editor'
  const [drag, setDrag] = useState(null) // the sticker in hand, at its live position
  // The sticker in the editor, as { id, x, y } with its centre as a fraction of the
  // editor. It keeps its place on the turntable in storage, so closing the editor or
  // the page puts it back where it was.
  const [mat, setMat] = useState(null)
  const deckRef = useRef(null)
  const matRef = useRef(null)
  const stopDragRef = useRef(null)
  useEffect(() => () => stopDragRef.current?.(), [])
  useEffect(() => placed.forEach((s) => loadMask(s.kind)), [placed])

  const onMat = placed.find((s) => s.id === mat?.id)

  const putOnMat = (id, position = MAT_CENTRE) => {
    // Trimming can leave a sticker with nothing showing from where it was.
    if (onMat && onMat.id !== id && (isHidden(onMat) || !isOnDeck(onMat))) placeSticker(slideOut(onMat))
    setMat(id && { id, ...clampToMat(position) })
  }

  const show = (next) => {
    putOnMat(null)
    setView(next)
  }

  const startDrag = (e, sticker) => {
    if (e.button !== 0 || stopDragRef.current) return
    loadMask(sticker.kind)
    const { pointerId, clientX: startX, clientY: startY } = e
    // Measured per event: the page can scroll or resize mid-drag.
    const toDeck = (ev) => {
      const r = deckRef.current.getBoundingClientRect()
      return { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height }
    }
    // Hold a sticker where it was grabbed, but one from the box by its centre.
    const isNew = sticker.x === undefined
    const held = e.currentTarget.getBoundingClientRect()
    const grab = toDeck(e)
    const centre = toDeck({ clientX: held.left + held.width / 2, clientY: held.top + held.height / 2 })
    const offset = isNew ? { x: 0, y: 0 } : { x: centre.x - grab.x, y: centre.y - grab.y }
    let current = null

    const onMove = (ev) => {
      if (!current && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return
      const p = toDeck(ev)
      current = { ...sticker, x: p.x + offset.x, y: p.y + offset.y }
      const kept = contains(matRef.current, ev) || (isOnDeck(current) && !isHidden(current))
      setDrag({ ...current, peeling: !kept })
    }
    const onEnd = (ev) => {
      stopDragRef.current = null
      setDrag(null)
      if (!ev || !current) return
      suppressNextClick()
      if (contains(matRef.current, ev)) {
        const deck = deckRef.current.getBoundingClientRect()
        const m = matRef.current.getBoundingClientRect()
        if (isNew) placeSticker(findSpot(current))
        putOnMat(current.id, {
          x: (deck.left + current.x * deck.width - m.left) / m.width,
          y: (deck.top + current.y * deck.height - m.top) / m.height,
        })
        return
      }
      if (current.id === mat?.id) setMat(null)
      if (isOnDeck(current) && !isHidden(current)) placeSticker(current)
      else removeSticker(current.id)
    }
    stopDragRef.current = trackPointer(pointerId, { onMove, onEnd })
  }

  return { placed, view, show, drag, mat, onMat, putOnMat, startDrag, deckRef, matRef }
}

function handleKeyDown(e, sticker) {
  if (NUDGE[e.key]) {
    e.preventDefault()
    const [dx, dy] = NUDGE[e.key]
    // Keep going if a step lands under the record, so arrows can cross it.
    let next = sticker
    for (let i = 0; i < 60; i++) {
      const step = nudge(next, dx, dy)
      if (step.x === next.x && step.y === next.y) return
      next = step
      if (!isHidden(next)) {
        updateSticker(sticker.id, { x: next.x, y: next.y })
        return
      }
    }
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault()
    removeSticker(sticker.id)
  }
}

const stickerStyle = (s) => ({
  left: `${s.x * 100}%`,
  top: `${s.y * 100}%`,
  width: `${stickerWidth(s)}%`,
  transform: `translate(-50%, -50%) rotate(${s.rot}deg)`,
})

// The grid that gives `count` stickers the most room in a box of this shape.
function gridFor(count, aspect) {
  let best = { cell: 0 }
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns)
    const cell = Math.min(aspect / columns, 1 / rows)
    if (cell > best.cell) best = { cell, columns, rows }
  }
  return {
    gridTemplateColumns: `repeat(${best.columns ?? 1}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${best.rows ?? 1}, minmax(0, 1fr))`,
  }
}

// `style` places the turntable surface. Stickers are clipped to it; pass a clipPath
// if the visible turntable is a different size.
export function StickerDeck({ board, style }) {
  const { placed, view, drag, onMat, putOnMat, startDrag } = board
  return (
    <div data-no-swipe className="pointer-events-none absolute isolate" style={{ clipPath: 'inset(0)', ...style }}>
      {placed.map(
        (s) =>
          s.id !== onMat?.id && (
            <button
              key={s.id}
              type="button"
              aria-label={`${STICKERS[s.kind].label} sticker. Arrow keys move it, Delete peels it off${view === 'editor' ? ', Enter puts it in the editor' : ''}.`}
              title="drag me around, or off the turntable to peel me"
              onPointerDown={(e) => startDrag(e, s)}
              onClick={() => view === 'editor' && putOnMat(s.id)}
              onKeyDown={(e) => handleKeyDown(e, s)}
              // Stays mounted but invisible while in hand (StickerTools draws it):
              // removing the pressed element would end a touch drag.
              className={`absolute cursor-grab touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${drag?.id === s.id ? 'opacity-0' : ''}`}
              style={{ ...stickerStyle(s), filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.4))' }}
            >
              <StickerArt sticker={s} />
            </button>
          )
      )}
    </div>
  )
}

// `deck` and `tray` are styles placing the turntable surface and the open box
// within the parent, and `trayAspect` is roughly the open box's width / height.
export function StickerTools({ board, deck, tray, trayAspect }) {
  const { view, show, drag, mat, onMat, putOnMat, startDrag, deckRef, matRef } = board
  const isOpen = view !== null
  const linkClass = 'underline hover:no-underline'

  return (
    <>
      <div ref={deckRef} className="pointer-events-none absolute z-30" style={deck}>
        {drag && (
          <div
            className={`absolute ${drag.peeling ? 'opacity-50' : ''}`}
            style={{ ...stickerStyle(drag), filter: 'drop-shadow(0 5px 5px rgba(0,0,0,0.45))' }}
          >
            <StickerArt sticker={drag} />
          </div>
        )}
        <button
          type="button"
          aria-expanded={isOpen}
          aria-label={isOpen ? 'Close the sticker box' : 'Open the sticker box'}
          title="sticker box"
          onClick={() => show(isOpen ? null : 'box')}
          // The invisible ::before gives fingers a bigger target.
          className="pointer-events-auto absolute w-[8.5%] -translate-x-1/2 -translate-y-1/2 transition-transform before:absolute before:-inset-2 hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          style={{ left: '74.5%', top: '91%' }}
        >
          <svg viewBox="0 0 40 34" className="block w-full" aria-hidden="true">
            <circle cx="14" cy="11" r="7" fill="#e5254b" stroke="#fff" strokeWidth="2" />
            <rect x="20" y="3" width="12" height="14" rx="1" fill="#e0ff05" stroke="#fff" strokeWidth="2" transform="rotate(14 26 10)" />
            <path d="M4 14h32v18H4z" fill="#c4935a" />
            <path d="M4 14 0 20h15l3-6zM36 14l4 6H25l-3-6z" fill="#dcb07a" />
            <path d="M4 14h32v18H4z" fill="none" stroke="#5b3d1e" strokeWidth="1" />
          </svg>
        </button>
      </div>

      {isOpen && (
        <div
          data-no-swipe
          role="group"
          aria-label={view === 'editor' ? 'Sticker editor' : 'Sticker box'}
          className="absolute z-20 flex flex-col gap-1 border-2 border-[#5b3d1e] bg-[#c4935a] p-1.5 font-courierprime text-xs text-[#2a1717]"
          style={tray}
        >
          <div className="flex justify-between gap-2 leading-none">
            <button
              type="button"
              onClick={() => {
                putOnMat(null)
                resetStickers()
              }}
              className={linkClass}
            >
              start over
            </button>
            <button type="button" onClick={() => show(view === 'editor' ? 'box' : 'editor')} className={linkClass}>
              {view === 'editor' ? 'stickers' : 'editor'}
            </button>
            <button type="button" onClick={() => show(null)} className={linkClass}>
              close
            </button>
          </div>
          {view === 'editor' ? (
            <StickerTrimmer
              matRef={matRef}
              deckRef={deckRef}
              sticker={onMat}
              position={mat}
              isHeld={Boolean(onMat) && drag?.id === onMat.id}
              onPointerDown={(e) => startDrag(e, onMat)}
              onMove={(position) => putOnMat(onMat.id, position)}
              onPutBack={() => putOnMat(null)}
              onChange={(changes) => updateSticker(onMat.id, changes)}
              onShred={() => {
                putOnMat(null)
                removeSticker(onMat.id)
              }}
            />
          ) : (
            <div className="grid min-h-0 flex-1 gap-1" style={gridFor(Object.keys(STICKERS).length, trayAspect)}>
              {Object.entries(STICKERS).map(([kind, { label, image }]) => (
                <button
                  key={kind}
                  type="button"
                  aria-label={`Add ${label} sticker`}
                  title={label}
                  onPointerDown={(e) => startDrag(e, newSticker(kind))}
                  onClick={() => placeSticker(findSpot(newSticker(kind)))}
                  className="flex min-h-0 min-w-0 cursor-grab touch-none select-none items-center justify-center transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <img src={image} alt="" draggable={false} className="max-h-full max-w-full object-contain" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}
