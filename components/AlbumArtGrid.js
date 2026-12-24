// A compact grid of album covers pulled from a playlist's tracks — one tile per
// unique album. Clicking a tile asks the parent to highlight that album's rows;
// when the parent marks an album as the sparkle target, the matching tile briefly
// twinkles. Tiles and rows are matched by the album `key` ("artist|album").
//
// On phones a long grid starts collapsed: three full rows, then a sliver of the
// fourth under an "Expand" button that reveals the rest.

import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { IoIosArrowDown } from 'react-icons/io'

const FILLER_IMAGE = '/CD_1_Filler.jpg'

// Phones, upright (below Tailwind's md) or sideways (wide but very short).
const PHONE_QUERY = '(max-width: 767px), (orientation: landscape) and (max-height: 500px)'

// Collapsed grids show this many full rows, plus PEEK of the next one.
const FULL_ROWS = 3
const PEEK = 0.6

// Glyphs the twinkle draws from; each sparkle picks one at random.
const SPARKLE_GLYPHS = ['✦', '✧', '✶', '✸', '★', '❋']

// One sparkle at the given tile-relative position (percentages), with randomized
// size, delay and glyph. Sizes use cqw (a share of the tile's width) so the
// effect scales with the tiles however big they get.
function makeSparkle(top, left) {
	return {
		top: `${Math.round(top)}%`,
		left: `${Math.round(left)}%`,
		size: `${(14 + Math.random() * 16).toFixed(1)}cqw`, // ~14–30% of tile width
		delay: `${Math.round(Math.random() * 400)}ms`,
		glyph: SPARKLE_GLYPHS[Math.floor(Math.random() * SPARKLE_GLYPHS.length)],
	}
}

// Build a fresh, randomized set of sparkles so no two twinkles look the same.
// Some are guaranteed to sit in the clear space just above, below, and to either
// side of the art (where they stay legible over busy covers); the rest scatter
// over and around the tile.
function makeSparkles() {
	const sparkles = []

	// 3–4 in the dark band above, and 3–4 below, spread across the art's width.
	for (const above of [true, false]) {
		const count = 3 + Math.floor(Math.random() * 2)
		for (let i = 0; i < count; i++) {
			const top = above ? -(10 + Math.random() * 20) : 110 + Math.random() * 20
			sparkles.push(makeSparkle(top, 10 + Math.random() * 80))
		}
	}

	// 3–4 just off the left edge, and 3–4 off the right, spread across the art's height.
	for (const leftSide of [true, false]) {
		const count = 3 + Math.floor(Math.random() * 2)
		for (let i = 0; i < count; i++) {
			const left = leftSide ? -(10 + Math.random() * 20) : 110 + Math.random() * 20
			sparkles.push(makeSparkle(10 + Math.random() * 80, left))
		}
	}

	// 5–8 more scattered over and around the art (some spilling past the edges).
	const overCount = 5 + Math.floor(Math.random() * 4)
	for (let i = 0; i < overCount; i++) {
		sparkles.push(makeSparkle(Math.random() * 120 - 10, Math.random() * 120 - 10))
	}

	return sparkles
}

// The ref exposes revealTile(key); see below.
const AlbumArtGrid = forwardRef(function AlbumArtGrid(
	{ albums, onAlbumClick, sparkleKey, sparkleNonce },
	ref
) {
	// One randomized pattern per trigger (the nonce changes on every click),
	// reused by whichever tile is currently sparkling. sparkleNonce is the cache
	// key on purpose even though makeSparkles doesn't read it.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const sparkles = useMemo(() => makeSparkles(), [sparkleNonce])

	const gridRef = useRef(null)
	const tileElsRef = useRef(new Map()) // album key -> tile element
	const [expanded, setExpanded] = useState(false)
	// { isPhone, cols, tile, gap }, or null until measured. The column count comes
	// from CSS auto-fill, so it has to be read back from the rendered grid.
	const [layout, setLayout] = useState(null)
	const hasAlbums = !!albums?.length

	// A layout effect so the collapsed grid is in place before the first paint.
	useLayoutEffect(() => {
		const el = gridRef.current
		if (!el) return
		const mq = window.matchMedia(PHONE_QUERY)
		const measure = () => {
			const style = getComputedStyle(el)
			const tracks = style.gridTemplateColumns.split(' ')
			setLayout({
				isPhone: mq.matches,
				cols: tracks.length,
				tile: parseFloat(tracks[0]) || 0,
				gap: parseFloat(style.columnGap) || 0,
			})
		}
		measure()
		const observer = new ResizeObserver(measure)
		observer.observe(el)
		mq.addEventListener('change', measure)
		return () => {
			observer.disconnect()
			mq.removeEventListener('change', measure)
		}
	}, [hasAlbums])

	// Four rows or fewer always show in full.
	const collapsed =
		hasAlbums &&
		!!layout?.isPhone &&
		!expanded &&
		albums.length > layout.cols * (FULL_ROWS + 1)
	const fullyShown = collapsed ? layout.cols * FULL_ROWS : Infinity

	// Returns the album's tile, first expanding the grid if the tile is tucked
	// away. flushSync so the grid is at its final height before the caller
	// measures or scrolls to the tile. Undefined if the album has no cover.
	useImperativeHandle(ref, () => ({
		revealTile(key) {
			const index = albums?.findIndex((a) => a.key === key) ?? -1
			if (index >= fullyShown) flushSync(() => setExpanded(true))
			return tileElsRef.current.get(key)
		},
	}))

	if (!hasAlbums) return null

	// Nothing until measured, and only the rows in view while collapsed, so phones
	// don't download covers they aren't showing.
	const shownAlbums = !layout
		? []
		: collapsed
			? albums.slice(0, layout.cols * (FULL_ROWS + 1))
			: albums
	const peekHeight = collapsed ? layout.tile * PEEK : 0

	const grid = (
		<div
			ref={gridRef}
			className="grid gap-1"
			style={{
				gridTemplateColumns: 'repeat(auto-fill, minmax(123px, 1fr))',
				// Cut off only the bottom edge: plain overflow-hidden would also clip
				// the sparkles that spill past the other three.
				...(collapsed && {
					height: FULL_ROWS * (layout.tile + layout.gap) + peekHeight,
					clipPath: 'inset(-100px -100px 0 -100px)',
				}),
			}}
		>
			{shownAlbums.map((album, i) => {
				const sparkling = sparkleKey === album.key
				return (
					<button
						key={album.key}
						ref={(el) => {
							if (el) tileElsRef.current.set(album.key, el)
							else tileElsRef.current.delete(album.key)
						}}
						type="button"
						// The peeking row sits under the Expand button.
						tabIndex={i >= fullyShown ? -1 : undefined}
						onClick={() => onAlbumClick(album.key)}
						aria-label={`Highlight tracks from ${album.album}`}
						title={`${album.artist} — ${album.album}`}
						// Make the tile a query container so sparkles can size in cqw.
						style={{ containerType: 'inline-size' }}
						// While twinkling, lift the tile above its neighbors so the
						// sparkles that spill past its RIGHT edge (and the scattered ones)
						// paint over the adjacent tile instead of being hidden behind it —
						// later grid siblings otherwise stack on top by DOM order.
						className={`relative aspect-square overflow-visible rounded border-0 bg-transparent p-0 cursor-pointer transition-transform duration-150 hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e0ff05] ${
							sparkling ? 'z-20' : ''
						}`}
					>
						<img
							src={album.cover || FILLER_IMAGE}
							alt={`${album.artist} - ${album.album}`}
							className="h-full w-full rounded object-cover"
						/>

						{sparkling && (
							<span key={sparkleNonce} className="pointer-events-none absolute inset-0" aria-hidden="true">
								{sparkles.map((s, i) => (
									<span
										key={i}
										className="absolute -translate-x-1/2 -translate-y-1/2"
										style={{ top: s.top, left: s.left }}
									>
										<span
											className="animate-sparkle block leading-none text-[#e0ff05] drop-shadow"
											style={{ fontSize: s.size, animationDelay: s.delay }}
										>
											{s.glyph}
										</span>
									</span>
								))}
							</span>
						)}
					</button>
				)
			})}
		</div>
	)

	return (
		<div className="relative">
			{grid}
			{collapsed && (
				<button
					type="button"
					onClick={() => setExpanded(true)}
					aria-label={`Expand to show all ${albums.length} album covers`}
					// 1px over, so rounding can't leave a sliver of art below it.
					style={{ height: peekHeight + 1 }}
					className="kallisto absolute inset-x-0 -bottom-px z-30 flex items-center justify-center gap-2 bg-gradient-to-b from-neutral-900/50 to-neutral-900 text-lg text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e0ff05]"
				>
					Expand
					<IoIosArrowDown size={20} aria-hidden="true" />
				</button>
			)}
		</div>
	)
})

export default AlbumArtGrid
