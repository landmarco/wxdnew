// The stickers in the vinyl player's sticker box (lib/stickers.js reads the file
// at build time). Images uploaded here are cut into stickers in the browser on
// their way up: see tina/makeSticker.js.

import {STICKER_FOLDER} from '../makeSticker.js'

export default {
	name: 'stickers',
	label: 'Stickers',
	path: 'content/stickers',
	format: 'json',
	match: {include: 'stickers'},
	ui: {
		allowedActions: {create: false, delete: false},
	},
	fields: [
		{
			name: 'stickers',
			label: 'Stickers',
			type: 'object',
			list: true,
			description:
				"What's in the vinyl player's sticker box, in order. Removing one also takes it off the player of anyone who has used it.",
			ui: {
				itemProps: (item) => ({label: item?.label || 'New sticker'}),
				defaultItem: {width: 13},
			},
			fields: [
				{
					name: 'image',
					label: 'Image',
					type: 'image',
					required: true,
					description:
						'Upload a new image here and it gets trimmed and given a white sticker border. Transparent backgrounds work best: the border follows the shape.',
					uploadDir: () => STICKER_FOLDER,
					ui: {
						validate: (value) => {
							if (value && !value.includes(`/${STICKER_FOLDER}/`)) {
								return 'Upload the image here instead of picking one from another folder, so it gets its sticker border.'
							}
						},
					},
				},
				{
					name: 'label',
					label: 'Description',
					type: 'string',
					required: true,
					description: 'Shown on hover and read out by screen readers.',
				},
				{
					name: 'width',
					label: 'Size',
					type: 'number',
					description:
						"Starting width, as a percent of the turntable's. 10 to 19 looks right: smaller for tall images, bigger for wide ones.",
					ui: {
						validate: (value) => {
							if (value !== undefined && value !== '' && !(value >= 5 && value <= 25)) {
								return 'Pick a size from 5 to 25.'
							}
						},
					},
				},
			],
		},
	],
}
