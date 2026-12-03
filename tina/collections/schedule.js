// The weekly DJ schedule, as CSV text inside a one-field YAML document
// (content/schedule/schedule.yaml), read at build time by
// lib/schedule/scheduleParser.js.
//
// It used to be public/uploads/schedule.csv in the Media Manager, but TinaCloud
// won't let an upload overwrite a file that already exists, so saving meant
// deleting the old file first or renaming it. As a document it's saved like any
// page: one commit that replaces the file. Tina has no CSV format, so the CSV
// sits in a YAML block literal, which keeps one schedule row per line in git
// diffs.
//
// Most editors should use the Schedule screen (tina/scheduleScreen.jsx), which
// saves this same document. This form is the fallback for pasting in a CSV
// exported from a spreadsheet.

export default {
	name: 'schedule',
	label: 'Schedule (raw CSV)',
	path: 'content/schedule',
	format: 'yaml',
	match: {include: 'schedule'},
	ui: {
		allowedActions: {create: false, delete: false},
	},
	fields: [
		{
			name: 'csv',
			label: 'Schedule CSV',
			type: 'string',
			required: true,
			ui: {component: 'textarea'},
			description:
				'The whole schedule as CSV: a header row of day names, then one row per hour. ' +
				'Easier: use Schedule in the ☰ menu to edit it as a grid. ' +
				'A malformed CSV fails the site build, and the live site keeps the last good schedule.',
		},
	],
}
