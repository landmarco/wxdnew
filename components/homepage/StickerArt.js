/* eslint-disable @next/next/no-img-element -- see Stickers.js */
import { STICKERS, cropOf } from '../../lib/stickers'

// A sticker's picture, filling its parent's width (stickerWidth in lib/stickers).
// Only the picture takes pointer events, so the bit that's been cut off doesn't.
export default function StickerArt({ sticker }) {
  const { image } = STICKERS[sticker.kind]
  const { cut } = sticker
  if (!cut) return <img src={image} alt="" draggable={false} className="pointer-events-auto block w-full" />

  const crop = cropOf(sticker)
  return (
    <span className="relative block w-full" style={{ aspectRatio: `${crop.w} / ${crop.h * cut.aspect}` }}>
      <img
        src={image}
        alt=""
        draggable={false}
        className="pointer-events-auto absolute h-auto max-w-none"
        style={{
          width: `${100 / crop.w}%`,
          left: `${(-100 * crop.x) / crop.w}%`,
          top: `${(-100 * crop.y) / crop.h}%`,
          clipPath: `polygon(${cut.points.map(([x, y]) => `${x * 100}% ${y * 100}%`).join(', ')})`,
        }}
      />
    </span>
  )
}
