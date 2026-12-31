const plugin = require('tailwindcss/plugin')

/** @type {import('tailwindcss').Config} */
module.exports = {
	content: [
		'./app/**/*.{js,ts,jsx,tsx,mdx}',
		'./pages/**/*.{js,ts,jsx,tsx,mdx}',
		'./components/**/*.{js,ts,jsx,tsx,mdx}',
	],
	theme: {
		extend: {
			fontFamily: {
				poppins: ['Poppins', 'sans-serif'],
				kallisto: ['kallisto', 'serif'],
				courierprime: ['courier-prime', 'monospace'],
			},
			objectFit: {
				cover: 'cover',
			},
		},
	},
	plugins: [
		require('@tailwindcss/typography'),
		// Window shapes of the pop-out player; see pages/player.
		plugin(({addVariant}) => {
			addVariant('player-wide', '@media (min-aspect-ratio: 2/1), (min-aspect-ratio: 3/2) and (min-width: 900px)')
			addVariant('player-tall', '@media (max-aspect-ratio: 3/4)')
		}),
	],
}
