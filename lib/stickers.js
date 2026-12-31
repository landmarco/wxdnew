// Stickers on the vinyl player: what's in the box, and where this visitor has
// stuck them. Placements live in localStorage rather than a cookie, since only
// the browser ever needs them and a cookie would go out with every request.

import { useSyncExternalStore } from 'react'
import stickerBox from '../content/stickers/stickers.json'

// What's in the box, from content/stickers/stickers.json (edited in Tina, see the
// README). Keyed by image file name, which is what saved placements refer to.
// width: percent of the turntable's width, before any resizing.
export const STICKERS = Object.fromEntries(
  (stickerBox.stickers ?? [])
    .filter((s) => s.image)
    .map(({ image, label, width }) => {
      const kind = image.split('/').pop().replace(/\.[^.]+$/, '')
      return [kind, { image, label: label || kind, width: width > 0 ? width : 13 }]
    })
)

const STORAGE_KEY = 'wxdu-stickers'
const MAX_PLACED = 40

// Limits for the editor, as multiples of the width above.
export const MIN_SIZE = 0.6
export const MAX_SIZE = 2

// x/y are the sticker's centre as a fraction of the turntable, so placements
// carry over between the desktop, mobile and pop-out sizes. `size` and `cut` (see Trimming, below) are optional.
const DEFAULTS = [
  { id: 'default-circle', kind: 'circle', x: 0.075, y: 0.3, rot: -12 },
  { id: 'default-tower', kind: 'tower', x: 0.07, y: 0.58, rot: 8 },
  { id: 'default-bolt', kind: 'bolt', x: 0.815, y: 0.66, rot: 10 },
].filter((s) => Object.hasOwn(STICKERS, s.kind))
// Gaps around the record, for stickers added without dragging.
const SPOTS = [
  { x: 0.075, y: 0.3 },
  { x: 0.07, y: 0.58 },
  { x: 0.815, y: 0.66 },
  { x: 0.2, y: 0.07 },
  { x: 0.93, y: 0.46 },
  { x: 0.95, y: 0.88 },
  { x: 0.66, y: 0.05 },
]
const NONE = []

const listeners = new Set()
let placed = null // null until first read

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)

function isValid(s) {
  if (!s || typeof s.id !== 'string' || !Object.hasOwn(STICKERS, s.kind)) return false
  if (![s.x, s.y, s.rot, s.size ?? 1].every(Number.isFinite)) return false
  return !s.cut || (s.cut.aspect > 0 && Array.isArray(s.cut.points) && s.cut.points.length > 2 && s.cut.points.every(isPoint))
}

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (Array.isArray(saved)) return saved.filter(isValid).slice(-MAX_PLACED)
  } catch {
    // storage blocked or unreadable: fall through to the defaults
  }
  return DEFAULTS
}

function getSnapshot() {
  if (!placed) placed = read()
  return placed
}

function save(next) {
  placed = next.slice(-MAX_PLACED)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(placed))
  } catch {
    // storage blocked or full: stickers still work until the page closes
  }
  listeners.forEach((fn) => fn())
}

// Another tab or the pop-out moved a sticker.
function handleStorage(e) {
  if (e.key !== STORAGE_KEY && e.key !== null) return
  placed = null
  listeners.forEach((fn) => fn())
}

function subscribe(fn) {
  if (listeners.size === 0) window.addEventListener('storage', handleStorage)
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
    if (listeners.size === 0) {
      window.removeEventListener('storage', handleStorage)
      placed = null // changes made while nobody listens would be missed
    }
  }
}

export function useStickers() {
  return useSyncExternalStore(subscribe, getSnapshot, () => NONE)
}

// Adds or moves a sticker; either way it ends up on top of the pile.
export function placeSticker(sticker) {
  save([...getSnapshot().filter((s) => s.id !== sticker.id), sticker])
}

// Changes a sticker without disturbing the pile.
export function updateSticker(id, changes) {
  save(getSnapshot().map((s) => (s.id === id ? { ...s, ...changes } : s)))
}

export function removeSticker(id) {
  save(getSnapshot().filter((s) => s.id !== id))
}

export function resetStickers() {
  save(DEFAULTS)
}

// --- Geometry ---------------------------------------------------------------
//
// Stickers sit under the record, so one can disappear completely, and then
// nobody could ever grab it again. These work out when that's happened.

// The turntable's width / height, and the record on it: centre as fractions of
// the turntable, radius as a fraction of its width. Measured from vinyl-cd.webp
// as VinylPlayer places it; MobileVinylPlayer uses the same patch of artwork.
const DECK_ASPECT = 1.424
const RECORD = { x: 0.454, y: 0.486, r: 0.324 }

const clamp = (n, min, max) => Math.min(Math.max(n, min), max)
export const clampSize = (size) => clamp(size, MIN_SIZE, MAX_SIZE)

// Percent of the turntable's width the whole image takes up, trimmed or not.
const imageWidth = (s) => STICKERS[s.kind].width * clampSize(s.size ?? 1)

// Points on a sticker are fractions of its image: [0, 0] top left, [1, 1] bottom
// right. `cut.points` is the convex polygon a trimmed sticker has left.
const WHOLE = [[0, 0], [1, 0], [1, 1], [0, 1]]
const shapeOf = (s) => s.cut?.points ?? WHOLE

// The part of the image a sticker still occupies. x/y/rot are about its centre.
export function cropOf(s) {
  const xs = shapeOf(s).map((p) => p[0])
  const ys = shapeOf(s).map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

// Percent of the turntable's width, as shown.
export const stickerWidth = (s) => imageWidth(s) * cropOf(s).w

// Which parts of each image are opaque, on a coarse grid, so a round sticker's
// empty corners don't count as sticking out.
const GRID = 48
const masks = new Map()

export function loadMask(kind) {
  if (masks.has(kind)) return
  masks.set(kind, null)
  const img = new Image()
  img.onload = () => {
    const w = GRID
    const h = Math.max(1, Math.round((w * img.naturalHeight) / img.naturalWidth))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, w, h)
    const { data } = ctx.getImageData(0, 0, w, h)
    const opaque = Array.from({ length: w * h }, (_, i) => data[i * 4 + 3] >= 128)
    masks.set(kind, { w, h, opaque, aspect: img.naturalHeight / img.naturalWidth })
  }
  img.src = STICKERS[kind].image
}

const aspectOf = (s) => s.cut?.aspect ?? masks.get(s.kind)?.aspect ?? 1

// Convex and clockwise, so inside is the same side of every edge.
const isInside = (shape, [x, y]) =>
  shape.every(([ax, ay], i) => {
    const [bx, by] = shape[(i + 1) % shape.length]
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0
  })

// What's left of the artwork, as the centres of its opaque grid cells, and the
// fraction of the whole that is. Remembered per shape.
const remains = new WeakMap()
function remainsOf(s) {
  const mask = masks.get(s.kind)
  if (!mask) return { points: shapeOf(s), left: 1 }
  const key = s.cut ?? mask
  if (remains.has(key)) return remains.get(key)
  const { w, h, opaque } = mask
  const whole = []
  opaque.forEach((isOpaque, i) => {
    if (isOpaque) whole.push([((i % w) + 0.5) / w, (Math.floor(i / w) + 0.5) / h])
  })
  const points = s.cut ? whole.filter((p) => isInside(s.cut.points, p)) : whole
  const result = { points, left: points.length / Math.max(1, whole.length) }
  remains.set(key, result)
  return result
}

// Maps a point on a sticker to its offset from the sticker's centre as it lies,
// resized and turned, in turntable widths.
function placer(s) {
  const crop = cropOf(s)
  const aspect = aspectOf(s)
  const width = imageWidth(s) / 100
  const angle = (s.rot * Math.PI) / 180
  const cos = Math.cos(angle) * width
  const sin = Math.sin(angle) * width
  return ([px, py]) => {
    const x = px - crop.x - crop.w / 2
    const y = (py - crop.y - crop.h / 2) * aspect
    return [x * cos - y * sin, x * sin + y * cos]
  }
}

// Stickers can hang over the edge of the turntable, up to half way.
export function isOnDeck({ x, y }) {
  return x >= 0 && x <= 1 && y >= 0 && y <= 1
}

// Nothing showing: every bit is under the record or past the edge, give or take a
// sliver too thin to grab.
export function isHidden(s) {
  const place = placer(s)
  return remainsOf(s).points.every((p) => {
    const [px, py] = place(p)
    const x = s.x + px
    const y = s.y + py * DECK_ASPECT
    return !isOnDeck({ x, y }) || Math.hypot(x - RECORD.x, (y - RECORD.y) / DECK_ASPECT) < RECORD.r * 1.015
  })
}

// Move a sticker so none of it hangs over the edge.
function settle(s) {
  const half = imageWidth(s) / 200
  const crop = cropOf(s)
  const halfW = Math.min(0.5, half * crop.w)
  const halfH = Math.min(0.5, half * crop.h * aspectOf(s) * DECK_ASPECT)
  return { ...s, x: clamp(s.x, halfW, 1 - halfW), y: clamp(s.y, halfH, 1 - halfH) }
}

// One keyboard step, stopping where the next would be more than half way off.
export const nudge = (s, dx, dy) => ({ ...s, x: clamp(s.x + dx, 0, 1), y: clamp(s.y + dy, 0, 1) })

// Slide a hidden sticker straight out from under the record until it shows.
export function slideOut(s) {
  const dx = s.x - RECORD.x
  const dy = (s.y - RECORD.y) / DECK_ASPECT
  const distance = Math.hypot(dx, dy)
  // Dead centre has no direction; go left, where there's the most room.
  const [ux, uy] = distance > 0.001 ? [dx / distance, dy / distance] : [-1, 0]
  let next = settle(s)
  for (let i = 1; i <= 50 && isHidden(next); i++) {
    next = settle({ ...s, x: s.x + ux * 0.01 * i, y: s.y + uy * 0.01 * i * DECK_ASPECT })
  }
  return next
}

// Somewhere visible for a new sticker: the first empty gap, or any once they fill up.
export function findSpot(s) {
  const taken = getSnapshot()
  const isFree = (spot) => !taken.some((t) => Math.abs(t.x - spot.x) < 0.1 && Math.abs(t.y - spot.y) < 0.14)
  const spot = SPOTS.find(isFree) ?? SPOTS[Math.floor(Math.random() * SPOTS.length)]
  return slideOut({ ...s, ...spot })
}

// --- Trimming ---------------------------------------------------------------

// The part of a shape where side(point) <= 0. `side` has to be linear.
function clip(shape, side) {
  return shape.flatMap((a, i) => {
    const b = shape[(i + 1) % shape.length]
    const da = side(a)
    const db = side(b)
    const kept = da <= 0 ? [a] : []
    if (da < 0 !== db < 0 && da !== 0 && db !== 0) {
      const t = da / (da - db)
      kept.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
    return kept
  })
}

// Less of the artwork than this is a scrap, too small to pick up.
const SCRAP = 0.02

// Cuts a sticker along a vertical line `at` turntable widths right of its centre.
// Returns null if there's nothing to the right to cut off, or else the pieces to
// the left (`kept`, null if only a scrap) and right (`offcut`). Each is
// { sticker, shift }: shift is how far its centre is from the original's, in
// turntable widths.
export function cutSticker(s, at) {
  if (!masks.get(s.kind)) return null // not loaded, so its proportions aren't known
  const place = placer(s)
  const piece = (side) => {
    const shape = clip(shapeOf(s), side)
    if (shape.length < 3) return null
    const points = shape.map((p) => p.map((n) => Math.round(n * 1e4) / 1e4))
    const sticker = { ...s, cut: { aspect: aspectOf(s), points } }
    if (remainsOf(sticker).left < SCRAP) return null
    const crop = cropOf(sticker)
    const shift = place([crop.x + crop.w / 2, crop.y + crop.h / 2])
    return { sticker: { ...sticker, x: s.x + shift[0], y: s.y + shift[1] * DECK_ASPECT }, shift }
  }
  const offcut = piece((p) => at - place(p)[0])
  return offcut && { kept: piece((p) => place(p)[0] - at), offcut }
}
