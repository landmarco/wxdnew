// Turns an uploaded image into a sticker: trimmed, shrunk, and given a white
// die-cut border that follows its shape. The same recipe as
// scripts/add-sticker.sh, redone on a canvas because Tina uploads go straight from
// the editor's browser into git, with no server in between to run ImageMagick.
// Keep the numbers in the two in step.

export const STICKER_FOLDER = 'stickers' // within public/uploads

const MAX_EDGE = 380 // before the border
const GAP = 9 // gaps in the artwork up to about twice this get filled with white
const BORDER = 8
const PADDING = 50 // room to grow the border into; more than GAP + BORDER
const QUALITY = 0.85

export const isStickerFolder = (directory) =>
	(directory || '').replace(/^\/+|\/+$/g, '') === STICKER_FOLDER

function newCanvas(width, height) {
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	const ctx = canvas.getContext('2d', {willReadFrequently: true})
	ctx.imageSmoothingQuality = 'high'
	return {canvas, ctx}
}

// An <img> rather than createImageBitmap because it also handles SVG.
async function decode(file) {
	const url = URL.createObjectURL(file)
	try {
		const img = new Image()
		img.src = url
		await img.decode()
		if (!img.naturalWidth) throw new Error('no size')
		return img
	} catch (e) {
		throw new Error(
			`Couldn't read "${file.name}" as an image. Try a PNG, JPG or WebP.`
		)
	} finally {
		URL.revokeObjectURL(url)
	}
}

// The box left after removing edges that are all one colour (or all transparent).
function trimBox({data, width, height}) {
	const differs = (x, y) => {
		const i = (y * width + x) * 4
		if (data[i + 3] < 8 && data[3] < 8) return false
		return [0, 1, 2, 3].some((c) => Math.abs(data[i + c] - data[c]) > 8)
	}
	let left = width
	let top = height
	let right = 0
	let bottom = 0
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			if (!differs(x, y)) continue
			left = Math.min(left, x)
			right = Math.max(right, x + 1)
			top = Math.min(top, y)
			bottom = Math.max(bottom, y + 1)
		}
	}
	if (right <= left) return {x: 0, y: 0, w: width, h: height}
	return {x: left, y: top, w: right - left, h: bottom - top}
}

// Distance from every pixel to the nearest one that's set, exactly, by the usual
// two passes of lower envelopes of parabolas (Felzenszwalb & Huttenlocher).
function distances(isSet, width, height) {
	const FAR = 1e9
	const grid = Float64Array.from(isSet, (v) => (v ? 0 : FAR))
	const pass = (count, length, at) => {
		const f = new Float64Array(length)
		const v = new Int32Array(length)
		const z = new Float64Array(length + 1)
		for (let line = 0; line < count; line++) {
			for (let i = 0; i < length; i++) f[i] = grid[at(line, i)]
			let k = 0
			v[0] = 0
			z[0] = -Infinity
			z[1] = Infinity
			for (let q = 1; q < length; q++) {
				const meet = () =>
					(f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])
				let s = meet()
				while (s <= z[k]) {
					k--
					s = meet()
				}
				k++
				v[k] = q
				z[k] = s
				z[k + 1] = Infinity
			}
			k = 0
			for (let q = 0; q < length; q++) {
				while (z[k + 1] < q) k++
				grid[at(line, q)] = (q - v[k]) ** 2 + f[v[k]]
			}
		}
	}
	pass(width, height, (x, y) => y * width + x)
	pass(height, width, (y, x) => y * width + x)
	return grid.map(Math.sqrt)
}

export async function makeSticker(file) {
	const img = await decode(file)

	// Trim, at a size that's quick to scan, then shrink.
	const first = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
	const source = newCanvas(
		Math.max(1, Math.round(img.naturalWidth * first)),
		Math.max(1, Math.round(img.naturalHeight * first))
	)
	source.ctx.drawImage(img, 0, 0, source.canvas.width, source.canvas.height)
	const box = trimBox(
		source.ctx.getImageData(0, 0, source.canvas.width, source.canvas.height)
	)
	const scale = Math.min(1, MAX_EDGE / Math.max(box.w, box.h))
	const w = Math.max(1, Math.round(box.w * scale))
	const h = Math.max(1, Math.round(box.h * scale))
	const width = w + PADDING * 2
	const height = h + PADDING * 2
	const art = newCanvas(width, height)
	art.ctx.drawImage(source.canvas, box.x, box.y, box.w, box.h, PADDING, PADDING, w, h)

	// The backing: grow the artwork's shape by GAP and shrink it back, which fills
	// small gaps, then grow it by BORDER.
	const {data} = art.ctx.getImageData(0, 0, width, height)
	const opaque = Array.from({length: width * height}, (_, i) => data[i * 4 + 3] >= 128)
	const outsideGrown = Array.from(distances(opaque, width, height), (d) => d > GAP)
	const closed = Array.from(distances(outsideGrown, width, height), (d) => d > GAP)
	const toShape = distances(closed, width, height)

	const backing = newCanvas(width, height)
	const pixels = backing.ctx.createImageData(width, height)
	pixels.data.fill(255)
	toShape.forEach((d, i) => {
		pixels.data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, BORDER + 0.5 - d))
	})
	backing.ctx.putImageData(pixels, 0, 0)
	backing.ctx.drawImage(art.canvas, 0, 0)

	const cut = trimBox(backing.ctx.getImageData(0, 0, width, height))
	const out = newCanvas(cut.w, cut.h)
	out.ctx.drawImage(backing.canvas, -cut.x, -cut.y)
	const blob = await new Promise((resolve) =>
		out.canvas.toBlob(resolve, 'image/webp', QUALITY)
	)
	if (!blob) throw new Error(`Couldn't make a sticker from "${file.name}".`)

	// Browsers that can't write WebP (Safari) hand back a PNG instead.
	const extension = blob.type === 'image/webp' ? '.webp' : '.png'
	const name = file.name.replace(/\.[^.]+$/, '') + extension
	return new File([blob], name, {type: blob.type})
}
