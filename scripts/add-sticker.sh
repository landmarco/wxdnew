#!/usr/bin/env bash
# Turn an image into a sticker for the vinyl player's sticker box: trimmed,
# shrunk, given a white die-cut border, saved to public/uploads/stickers/<name>.webp
# and added to content/stickers/stickers.json.
#
#   scripts/add-sticker.sh path/to/image.png my-sticker
#
# Images with a transparent background get a border that follows their shape.
# Needs ImageMagick. Uploading through Tina does the same thing in the browser
# (tina/makeSticker.js): keep the numbers in the two in step.
#
# Optional third argument: how big a gap in the artwork to fill with white
# (default 9). Raise it for line drawings, so they read as one solid sticker.
set -euo pipefail

if [[ $# -lt 2 || ! $2 =~ ^[a-z0-9-]+$ ]]; then
	echo "usage: $0 <image> <name: lowercase letters, numbers, dashes> [gap]" >&2
	exit 1
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/public/uploads/stickers/$2.webp"

convert "$1[0]" -auto-orient -background none -fuzz 3% -trim +fuzz +repage -resize '380x380>' \
	-bordercolor none -border 50 \
	\( +clone -alpha extract -morphology Close "Disk:${3:-9}" -morphology Dilate Disk:8 -background white -alpha shape \) \
	+swap -background none -compose over -flatten -trim +repage -strip \
	-quality 85 -define webp:method=6 "$out"

identify -format 'wrote %f, %wx%h, %b\n' "$out"

node -e '
	const fs = require("fs")
	const [file, name] = process.argv.slice(1)
	const box = JSON.parse(fs.readFileSync(file, "utf8"))
	const image = `/uploads/stickers/${name}.webp`
	if (box.stickers.some((s) => s.image === image)) {
		console.log("already in the box, so just the image was replaced")
	} else {
		box.stickers.push({image, label: name.replace(/-/g, " "), width: 13})
		fs.writeFileSync(file, JSON.stringify(box, null, 2) + "\n")
		console.log(`added to ${file}: edit its label and width there (width is a % of the turntable; 10-19 looks right)`)
	}
' "$root/content/stickers/stickers.json" "$2"
