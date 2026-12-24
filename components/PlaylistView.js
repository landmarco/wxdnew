// Shared playlist presentation and the standard way to render a WXDU playlist:
// a show-info card (with an album-art grid pulled from the tracks) plus a dark
// track table. Used by /current (live) and /show (a finished show), and meant to
// be dropped into /listen next. The caller passes the already-rendered DJ
// link/name as `djNode` since /current links out to dj.link while /show links to
// /dj/?id=<id>.
//
// Album art is fetched lazily — after the table has painted — so playlist text
// shows instantly. Covers are deduped/cached by album so live polling on
// /current only fetches genuinely new albums. The grid and the table are wired
// together: clicking an album tile shimmers that album's rows, and clicking a
// row sparkles that album's tile. Rows and tiles are matched by the album key
// ("artist|album").

import { useEffect, useRef, useState } from 'react'
import { AiFillTag } from 'react-icons/ai'
import getCovers from '../lib/getCovers'
import { fixEncoding } from '../lib/fixEncoding'
import { showSubGenre } from '../lib/showFormat'
import AlbumArtGrid from './AlbumArtGrid'

function formatTime(unix) {
	if (!unix) return ''
	return new Date(unix * 1000).toLocaleTimeString([], {
		hour: 'numeric',
		minute: '2-digit',
	})
}

function formatDate(unix) {
	if (!unix) return ''
	return new Date(unix * 1000).toLocaleDateString([], {
		weekday: 'long',
		month: 'long',
		day: 'numeric',
	})
}

// A track's play time arrives as an ISO string (`songstart`), unlike the show's
// unix `starttime`. Render it in the same short clock format.
function formatTrackTime(songstart) {
	if (!songstart) return ''
	const d = new Date(songstart)
	if (Number.isNaN(d.getTime())) return ''
	return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

// The upstream `comments` field is a JSON-serialised Node Buffer
// ({ type: "Buffer", data: [...] }) — or occasionally a plain string. Decode to
// trimmed text, or null when empty. Mirrors normaliseComments in lib/nowPlaying.
function decodeComments(raw) {
	if (typeof raw === 'string') return fixEncoding(raw.trim()) || null
	if (raw && typeof raw === 'object' && raw.type === 'Buffer' && Array.isArray(raw.data)) {
		try {
			return fixEncoding(new TextDecoder().decode(new Uint8Array(raw.data)).trim()) || null
		} catch {
			return null
		}
	}
	return null
}

// Columns of the stacked (below-lg) playlist row and its header, which must
// match so the header lines up: 2 on phones, 3 from sm, 4 from md.
const STACKED_GRID = 'grid grid-cols-2 gap-x-4 sm:grid-cols-3 md:grid-cols-4'

const albumKey = (t) => (t?.artist && t?.album ? `${t.artist}|${t.album}` : null)

// The fixed NavPlayer bar overlaps the top of the page; treat content beneath it
// as "off screen" and offset scroll targets so they aren't hidden under it.
const HEADER_OFFSET = 80
// A smooth scroll counts as finished once the page has held still this long...
const SCROLL_SETTLED_MS = 120
// ...and we stop waiting for that after this long.
const SCROLL_MAX_WAIT_MS = 2500

const isFullyOnScreen = (el) => {
	const r = el.getBoundingClientRect()
	return r.top >= HEADER_OFFSET && r.bottom <= window.innerHeight
}

// Calls back once scrolling stops. Scroll time varies with distance and browser,
// so watch the position rather than guess a delay. Returns a cancel function.
function onScrollSettled(callback) {
	const start = performance.now()
	let lastY = window.scrollY
	let lastMoved = start
	let frame = requestAnimationFrame(function check() {
		const now = performance.now()
		if (window.scrollY !== lastY) {
			lastY = window.scrollY
			lastMoved = now
		}
		if (now - lastMoved >= SCROLL_SETTLED_MS || now - start >= SCROLL_MAX_WAIT_MS) {
			callback()
		} else {
			frame = requestAnimationFrame(check)
		}
	})
	return () => cancelAnimationFrame(frame)
}

export default function PlaylistView({ show, tracks, djNode, djName }) {
	// Untitled shows fall back to "<DJ name>'s show" (matching the DJ shown in
	// "with …" below); only when there's no DJ at all do we land on "Playlist".
	const showTitle =
		show?.title || show?.othergenre || (djName ? `${djName}'s show` : 'Playlist')
	const endTime = show?.duration ? show.starttime + show.duration * 3600 : null

	// Free-text sub-genre, blank when it would add nothing (see showSubGenre).
	// showTitle is passed because untitled shows already fall back to it above.
	const subGenre = showSubGenre(show, showTitle)

	const visibleTracks = tracks?.filter((t) => t.artist !== '*****') ?? []

	// Only surface the comments column when this show actually has some.
	const hasComments = visibleTracks.some((t) => decodeComments(t.comments))

	// Deferred album-art lookup. coverCacheRef persists across renders/polls so a
	// given album is only fetched once; coverMap is the render-visible snapshot.
	const coverCacheRef = useRef(new Map())
	const [coverMap, setCoverMap] = useState(new Map())

	// Element refs so a click can scroll its counterpart into view first.
	const gridRef = useRef(null) // AlbumArtGrid's { revealTile }
	const rowElsRef = useRef(new Map()) // rowId -> <tr> element

	useEffect(() => {
		let cancelled = false
		const cache = coverCacheRef.current

		// Unique album keys we haven't looked up yet.
		const pending = []
		const seen = new Set()
		for (const t of tracks ?? []) {
			if (t.artist === '*****') continue
			const key = albumKey(t)
			if (!key || seen.has(key)) continue
			seen.add(key)
			// the album's first song helps find compilations
			if (!cache.has(key)) pending.push({ key, artist: t.artist, album: t.album, song: t.song })
		}

		if (pending.length === 0) return

		;(async () => {
			const entries = await Promise.all(
				pending.map(async (p) => [p.key, await getCovers(p.artist, p.song, p.album)])
			)
			if (cancelled) return
			for (const [key, url] of entries) cache.set(key, url)
			setCoverMap(new Map(cache))
		})()

		return () => {
			cancelled = true
		}
	}, [tracks])

	// One tile per unique album that actually resolved a cover, in playlist order.
	const albums = []
	const seenAlbum = new Set()
	for (const t of visibleTracks) {
		const key = albumKey(t)
		if (!key || seenAlbum.has(key)) continue
		seenAlbum.add(key)
		const cover = coverMap.get(key)
		if (cover) albums.push({ key, cover, artist: t.artist, album: t.album })
	}

	// Brief, replayable highlight animations. The nonce changes every trigger so
	// re-clicking the same album restarts the animation (via React key remount).
	const [shimmer, setShimmer] = useState({ key: null, nonce: 0 })
	const [sparkle, setSparkle] = useState({ key: null, nonce: 0 })
	const shimmerTimer = useRef(null)
	const sparkleTimer = useRef(null)
	const cancelPendingRef = useRef(null) // cancels a highlight awaiting its scroll

	const triggerShimmer = (key) => {
		setShimmer((s) => ({ key, nonce: s.nonce + 1 }))
		if (shimmerTimer.current) clearTimeout(shimmerTimer.current)
		shimmerTimer.current = setTimeout(
			() => setShimmer((s) => ({ key: null, nonce: s.nonce })),
			2300
		)
	}

	const triggerSparkle = (key) => {
		setSparkle((s) => ({ key, nonce: s.nonce + 1 }))
		if (sparkleTimer.current) clearTimeout(sparkleTimer.current)
		sparkleTimer.current = setTimeout(
			() => setSparkle((s) => ({ key: null, nonce: s.nonce })),
			2300
		)
	}

	useEffect(
		() => () => {
			;[shimmerTimer, sparkleTimer].forEach((r) => {
				if (r.current) clearTimeout(r.current)
			})
			cancelPendingRef.current?.()
		},
		[]
	)

	// Highlight something that may be off screen: if none of the candidate elements
	// is fully in view, bring the first to the center and wait for the scroll to
	// finish, so the animation isn't over before it can be seen.
	const bringIntoViewThen = (els, highlight) => {
		cancelPendingRef.current?.()
		cancelPendingRef.current = null
		if (els.length === 0) return
		if (els.some(isFullyOnScreen)) {
			highlight()
			return
		}
		els[0].scrollIntoView({ behavior: 'smooth', block: 'center' })
		cancelPendingRef.current = onScrollSettled(highlight)
	}

	// Clicking an album tile shimmers that album's rows.
	const handleAlbumClick = (key) => {
		const els = visibleTracks
			.map((t, i) => (albumKey(t) === key ? rowElsRef.current.get(t.ID ?? i) : null))
			.filter(Boolean)
		bringIntoViewThen(els, () => triggerShimmer(key))
	}

	// Clicking a track row sparkles its album's tile. Albums without a cover have
	// no tile, so nothing happens.
	const handleRowClick = (key) => {
		const tile = gridRef.current?.revealTile(key)
		bringIntoViewThen(tile ? [tile] : [], () => triggerSparkle(key))
	}

	return (
		<>
			{/* Show info + album grid */}
			<div className="mb-8 rounded-lg bg-neutral-900 px-6 py-5">
				<div className="flex flex-col gap-4 md:flex-row md:items-start">
					<div className="shrink-0 md:max-w-sm">
						<h2 className="kallisto text-2xl lg:text-3xl">{showTitle}</h2>
						{show?.subtitle && (
							<p className="mt-1 text-neutral-400 italic">{show.subtitle}</p>
						)}
						{subGenre && (
							<p className="mt-2">
								<span className="inline-flex items-center rounded-full border border-neutral-600 py-1 pl-1 pr-3 text-sm text-neutral-200">
									<AiFillTag size={16} className="mr-2" />
									{subGenre}
								</span>
							</p>
						)}
						{djNode && (
							<p className="mt-2 text-lg text-neutral-300">with {djNode}</p>
						)}
						{show?.starttime && (
							<p className="mt-1 text-sm text-neutral-500">
								{formatDate(show.starttime)} &middot; {formatTime(show.starttime)}
								{endTime && <> &ndash; {formatTime(endTime)}</>}
							</p>
						)}
					</div>

					{albums.length > 0 && (
						<div className="w-full min-w-0 flex-1">
							<AlbumArtGrid
								ref={gridRef}
								albums={albums}
								onAlbumClick={handleAlbumClick}
								sparkleKey={sparkle.key}
								sparkleNonce={sparkle.nonce}
							/>
						</div>
					)}
				</div>
			</div>

			{/* Track list */}
			{visibleTracks.length === 0 ? (
				<p className="text-neutral-400">No tracks logged yet.</p>
			) : (
				// The negative margin + equal padding keep the table in place (aligned with the show-info card above) while extending this wrapper's box into the left page gutter, so the first/last tracks' play times render in that open black space instead of being clipped by overflow-x. Disabled on mobile, where the gutter is too narrow and the times are hidden.
				<div className="overflow-x-auto md:-ml-16 md:pl-16">
					<table className="w-full text-left text-sm">
						<thead>
							<tr className="border-b border-neutral-700 text-neutral-400">
								{/* Below lg, one full-width cell per track (see the row below). */}
								<th className="pb-2 font-normal lg:hidden">
									<div className={STACKED_GRID}>
										<span>Artist</span>
										<span>Song</span>
										<span className="hidden sm:block">Album</span>
										<span className="hidden md:block">Label</span>
									</div>
								</th>
								<th className="hidden pb-2 pr-6 font-normal lg:table-cell">Artist</th>
								<th className="hidden pb-2 pr-6 font-normal lg:table-cell">Song</th>
								<th className="hidden pb-2 pr-6 font-normal lg:table-cell">Album</th>
								<th className="hidden pb-2 pr-6 font-normal lg:table-cell">Label</th>
								{hasComments && (
									<th className="hidden pb-2 font-normal lg:table-cell">Comments</th>
								)}
							</tr>
						</thead>
						<tbody>
							{visibleTracks.map((t, i) => {
								const key = albumKey(t)
								const base = t.ID ?? i
								const isShimmering = shimmer.key != null && key === shimmer.key
								// Show the play time, tucked into the open space left of the
								// table, for the first and last tracks of the show only.
								const showPlayTime = i === 0 || i === visibleTracks.length - 1
								const playTime = showPlayTime ? formatTrackTime(t.songstart) : ''
								const comment = hasComments ? decodeComments(t.comments) : null
								return (
									<tr
										key={isShimmering ? `${base}-${shimmer.nonce}` : base}
										ref={(el) => {
											if (el) rowElsRef.current.set(base, el)
											else rowElsRef.current.delete(base)
										}}
										onClick={key ? () => handleRowClick(key) : undefined}
										className={`border-b border-neutral-800 hover:bg-neutral-900 ${
											key ? 'cursor-pointer' : ''
										} ${isShimmering ? 'animate-shimmer' : ''}`}
									>
										{/* Below lg the table is too narrow for a comments column, so
										    this single cell puts comments on a second line under the
										    track, with the other fields as columns above it: artist/song
										    on phones upright, + album from sm (640px, most phones
										    sideways), + label from md (768px). The separate cells
										    below take over from lg. */}
										<td className="relative py-2 lg:hidden">
											{playTime && <PlayTime className="top-2 leading-5">{playTime}</PlayTime>}
											<div className={STACKED_GRID}>
												<span>{t.artist}</span>
												<span>{t.song}</span>
												<span className="hidden text-neutral-400 sm:block">{t.album}</span>
												<span className="hidden text-neutral-400 md:block">{t.label}</span>
											</div>
											{comment && (
												// Labelled because, without column headers, a bare second
												// line doesn't say what it is.
												<div className="mt-1 text-xs">
													<MobileDetail label="Comments">{comment}</MobileDetail>
												</div>
											)}
										</td>
										<td className="relative hidden py-2 pr-6 lg:table-cell">
											{playTime && <PlayTime className="top-1/2 -translate-y-1/2">{playTime}</PlayTime>}
											{t.artist}
										</td>
										<td className="hidden py-2 pr-6 lg:table-cell">{t.song}</td>
										<td className="hidden py-2 pr-6 text-neutral-400 lg:table-cell">
											{t.album}
										</td>
										<td className="hidden py-2 pr-6 text-neutral-400 lg:table-cell">
											{t.label}
										</td>
										{hasComments && (
											<td className="hidden py-2 text-neutral-400 lg:table-cell">
												{comment}
											</td>
										)}
									</tr>
								)
							})}
						</tbody>
					</table>
					{/* Album is hidden below sm (see STACKED_GRID); most phones pass
					    that width when turned sideways. */}
					<p className="mt-6 text-center text-sm text-neutral-400 sm:hidden">
						Turn sideways to show album info
					</p>
				</div>
			)}
		</>
	)
}

// One labelled line under a track on phones, e.g. "COMMENTS  from the 1969 session". The
// small-caps label matches the desktop column header it stands in for.
function MobileDetail({ label, children }) {
	return (
		<div className="text-neutral-300">
			<span className="mr-1.5 text-[0.65rem] uppercase tracking-wider text-neutral-500">
				{label}
			</span>
			{children}
		</div>
	)
}

// A first/last track's play time, hung in the page gutter left of the table
// (see the wrapper's negative margin). Only from md: below that the gutter is
// too narrow. `className` sets the vertical placement for the cell it's in.
function PlayTime({ className, children }) {
	return (
		<span
			className={`pointer-events-none absolute right-full hidden whitespace-nowrap pr-2 text-xs text-neutral-400 md:block ${className}`}
		>
			{children}
		</span>
	)
}
